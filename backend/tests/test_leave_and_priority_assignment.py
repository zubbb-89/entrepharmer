import os
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


class LeaveAndPriorityAssignmentTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._orig_db_env = os.environ.get("DATABASE_PATH")
        self._orig_gemini_env = os.environ.get("GEMINI_API_KEY")
        os.environ["DATABASE_PATH"] = str(Path(self._tmpdir.name) / "test_entrepharmer.db")
        os.environ["GEMINI_API_KEY"] = ""

        import database
        import main
        from ml_engine import rescore_all_leads

        database.init_db()
        database.seed_database()
        conn = database.get_connection()
        try:
            rescore_all_leads(conn)
        finally:
            conn.close()

        self.database = database
        self.client = TestClient(main.app)

    def tearDown(self) -> None:
        if self._orig_db_env is None:
            os.environ.pop("DATABASE_PATH", None)
        else:
            os.environ["DATABASE_PATH"] = self._orig_db_env
        if self._orig_gemini_env is None:
            os.environ.pop("GEMINI_API_KEY", None)
        else:
            os.environ["GEMINI_API_KEY"] = self._orig_gemini_env
        self._tmpdir.cleanup()

    def _create_hot_unassigned_lead(self, org: str, territory: str, therapeutic_area: str) -> int:
        res = self.client.post(
            "/api/leads",
            json={
                "organization_name": org,
                "contact_name": "Dr. Test Director",
                "contact_role": "Chief Medical Director",
                "email": f"director@{org.lower().replace(' ', '')}.example.in",
                "phone": "+91-9845099900",
                "territory": territory,
                "segment": "Hospital",
                "therapeutic_area": therapeutic_area,
                "source_channel": "Referral",
                "estimated_value_lakhs": 110.0,
                "org_size_beds": 600,
                "urgency_score": 0.95,
                "engagement_score": 0.92,
                "decision_maker_level": 3,
                "consent_status": "Opted-In",
                "inquiry_notes": f"Urgent {therapeutic_area} procurement tender in {territory}.",
                "force_create": True,
            },
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["created"])
        self.assertEqual(data["lead"]["priority_tier"], "Hot")
        return data["lead"]["id"]

    def test_handle_two_reps_on_leave_and_assign_unassigned_hot_leads(self) -> None:
        # Ensure we also have a fresh unassigned Hot lead in Bengaluru & Kolkata
        hot_blr_id = self._create_hot_unassigned_lead("BGS Global Cancer Care", "Bengaluru", "Oncology")
        hot_kol_id = self._create_hot_unassigned_lead("Tata Medical Center East", "Kolkata", "Biologics")

        # 1. Dry-run simulation with 2 reps going on leave:
        #    rep 1 (Dr. Kavitha Rao, Bengaluru - multi-rep region) & rep 10 (Debashish Sen, Kolkata - single-rep East region)
        dry_res = self.client.post(
            "/api/reps/handle-leave",
            json={
                "rep_ids": [1, 10],
                "reassign_tiers": ["Hot", "Warm", "Cold"],
                "assign_unassigned_priority_tiers": ["Hot"],
                "dry_run": True,
            },
        )
        self.assertEqual(dry_res.status_code, 200)
        dry_data = dry_res.json()
        self.assertTrue(dry_data["dry_run"])
        self.assertEqual(dry_data["on_leave_reps_count"], 2)
        self.assertGreaterEqual(dry_data["reassigned_count"], 5)
        self.assertGreaterEqual(dry_data["auto_assigned_count"], 2)
        self.assertEqual(dry_data["unassigned_hot_remaining"], 0)

        # Verify dry_run did NOT mutate DB
        conn = self.database.get_connection()
        try:
            avail_1 = conn.execute("SELECT availability_status FROM sales_reps WHERE id = 1").fetchone()[0]
            avail_10 = conn.execute("SELECT availability_status FROM sales_reps WHERE id = 10").fetchone()[0]
            self.assertEqual(avail_1, "Available")
            self.assertEqual(avail_10, "Available")
            self.assertIsNone(conn.execute("SELECT assigned_rep_id FROM leads WHERE id = ?", (hot_blr_id,)).fetchone()[0])
        finally:
            conn.close()

        # 2. Execute live dispatch
        exec_res = self.client.post(
            "/api/reps/handle-leave",
            json={
                "rep_ids": [1, 10],
                "reassign_tiers": ["Hot", "Warm", "Cold"],
                "assign_unassigned_priority_tiers": ["Hot"],
                "dry_run": False,
            },
        )
        self.assertEqual(exec_res.status_code, 200)
        exec_data = exec_res.json()
        self.assertFalse(exec_data["dry_run"])
        self.assertEqual(exec_data["on_leave_reps_count"], 2)
        self.assertEqual(exec_data["unassigned_hot_remaining"], 0)
        self.assertEqual(exec_data["unassigned_handoff_remaining"], 0)

        # Hot leads must be prioritized first in reassigned_leads
        tiers = [m["priority_tier"] for m in exec_data["reassigned_leads"]]
        rank_map = {"Hot": 1, "Warm": 2, "Cold": 3}
        self.assertEqual([rank_map[t] for t in tiers], sorted(rank_map[t] for t in tiers))

        # No reassigned or auto-assigned lead can go to an On Leave rep
        for move in exec_data["reassigned_leads"]:
            self.assertNotIn(move["to_rep_id"], (1, 10))
        for item in exec_data["auto_assigned_leads"]:
            self.assertNotIn(item["to_rep_id"], (1, 10))

        # Verify database state & audit logs
        conn = self.database.get_connection()
        try:
            for rid in (1, 10):
                rep = conn.execute("SELECT availability_status, active_leads FROM sales_reps WHERE id = ?", (rid,)).fetchone()
                self.assertEqual(rep["availability_status"], "On Leave")
                self.assertGreaterEqual(rep["active_leads"], 0)
                open_cnt = conn.execute(
                    "SELECT COUNT(*) FROM leads WHERE assigned_rep_id = ? AND stage NOT IN ('Closed Won', 'Closed Lost')",
                    (rid,),
                ).fetchone()[0]
                self.assertEqual(open_cnt, 0)

            hot_unassigned = conn.execute(
                "SELECT COUNT(*) FROM leads WHERE assigned_rep_id IS NULL AND priority_tier = 'Hot' AND stage NOT IN ('Closed Won', 'Closed Lost')"
            ).fetchone()[0]
            self.assertEqual(hot_unassigned, 0)

            # Check Kolkata unassigned Hot lead got cross-region coverage
            kol_lead = conn.execute("SELECT assigned_rep_id, stage FROM leads WHERE id = ?", (hot_kol_id,)).fetchone()
            self.assertIsNotNone(kol_lead["assigned_rep_id"])
            self.assertNotIn(kol_lead["assigned_rep_id"], (1, 10))
            self.assertEqual(kol_lead["stage"], "Qualified")

            audit_actions = {
                r[0]
                for r in conn.execute("SELECT DISTINCT action FROM audit_logs").fetchall()
            }
            self.assertIn("REP_MARKED_ON_LEAVE", audit_actions)
            self.assertIn("LEAVE_HANDOFF_REASSIGNED", audit_actions)
            self.assertIn("HIGH_PRIORITY_LEAD_AUTO_ASSIGNED", audit_actions)
        finally:
            conn.close()

    def test_recommend_excludes_on_leave_and_assign_blocks_on_leave(self) -> None:
        # Mark rep 3 (Ananya Sharma, Mumbai) On Leave without auto-reassigning first
        patch_res = self.client.patch(
            "/api/reps/3",
            json={"availability_status": "On Leave", "auto_reassign_on_leave": False},
        )
        self.assertEqual(patch_res.status_code, 200)

        # Lead #6 is Kokilaben MedTech Center (Mumbai Cardiology)
        rec_res = self.client.get("/api/leads/6/recommendations?top_n=10")
        self.assertEqual(rec_res.status_code, 200)
        rec_data = rec_res.json()
        rec_ids = [r["rep_id"] for r in rec_data["recommendations"]]
        self.assertNotIn(3, rec_ids)
        self.assertEqual(rec_data["excluded_on_leave_count"], 1)
        self.assertEqual(rec_data["excluded_on_leave_reps"][0]["rep_id"], 3)

        # Attempting manual assignment to On Leave rep 3 must be rejected (400) and audited
        assign_res = self.client.post("/api/leads/6/assign", json={"rep_id": 3})
        self.assertEqual(assign_res.status_code, 400)

        conn = self.database.get_connection()
        try:
            blocked = conn.execute(
                "SELECT status, details FROM audit_logs WHERE action = 'LEAD_ASSIGNMENT_BLOCKED' ORDER BY id DESC LIMIT 1"
            ).fetchone()
            self.assertIsNotNone(blocked)
            self.assertEqual(blocked["status"], "BLOCKED")
        finally:
            conn.close()

    def test_patch_rep_on_leave_auto_reassigns_open_leads(self) -> None:
        patch_res = self.client.patch(
            "/api/reps/5",
            json={"availability_status": "On Leave"},
        )
        self.assertEqual(patch_res.status_code, 200)
        data = patch_res.json()
        self.assertEqual(data["availability_status"], "On Leave")
        self.assertIn("reassignment_summary", data)
        self.assertGreater(data["reassignment_summary"]["reassigned_count"], 0)

        conn = self.database.get_connection()
        try:
            remaining = conn.execute(
                "SELECT COUNT(*) FROM leads WHERE assigned_rep_id = 5 AND stage NOT IN ('Closed Won', 'Closed Lost')"
            ).fetchone()[0]
            self.assertEqual(remaining, 0)
        finally:
            conn.close()

    def test_auto_assign_priority_leads_only_assigns_requested_tier(self) -> None:
        hot_id = self._create_hot_unassigned_lead("Fortis Precision Oncology", "Mumbai", "Oncology")
        cold_res = self.client.post(
            "/api/leads",
            json={
                "organization_name": "Small Rural Generic Store",
                "contact_name": "Ramesh Clerk",
                "contact_role": "Buyer",
                "territory": "Pune",
                "segment": "Distributor",
                "therapeutic_area": "Generics",
                "source_channel": "Cold Outreach",
                "estimated_value_lakhs": 12.0,
                "org_size_beds": 30,
                "urgency_score": 0.2,
                "engagement_score": 0.2,
                "decision_maker_level": 1,
                "consent_status": "Pending",
                "force_create": True,
            },
        )
        self.assertEqual(cold_res.status_code, 200)
        cold_id = cold_res.json()["lead"]["id"]
        self.assertEqual(cold_res.json()["lead"]["priority_tier"], "Cold")

        assign_res = self.client.post(
            "/api/leads/auto-assign-priority",
            json={"priority_tiers": ["Hot"], "dry_run": False},
        )
        self.assertEqual(assign_res.status_code, 200)
        res_data = assign_res.json()
        assigned_ids = [a["lead_id"] for a in res_data["assignments"]]
        self.assertIn(hot_id, assigned_ids)
        self.assertNotIn(cold_id, assigned_ids)

        cold_get = self.client.get(f"/api/leads/{cold_id}")
        self.assertIsNone(cold_get.json()["assigned_rep_id"])

    def test_rebalance_catches_on_leave_and_overloaded_reps(self) -> None:
        # Mark rep 8 (Hyderabad) On Leave without immediate auto-reassign
        self.client.patch("/api/reps/8", json={"availability_status": "On Leave", "auto_reassign_on_leave": False})

        reb_res = self.client.post("/api/reps/rebalance", json={"threshold_pct": 85, "dry_run": False})
        self.assertEqual(reb_res.status_code, 200)
        reb_data = reb_res.json()
        self.assertEqual(reb_data["on_leave_reps_count"], 1)
        self.assertGreaterEqual(reb_data["overloaded_reps_count"], 1)
        reason_types = {m["reason_type"] for m in reb_data["moves"]}
        self.assertIn("on_leave", reason_types)
        self.assertIn("overloaded", reason_types)
        for m in reb_data["moves"]:
            self.assertNotEqual(m["to_rep_id"], 8)

    def test_copilot_answers_leave_question(self) -> None:
        self.client.patch("/api/reps/1", json={"availability_status": "On Leave"})
        chat_res = self.client.post(
            "/api/copilot/chat",
            json={"question": "Who is on leave and how many unassigned hot leads do we have?", "role": "Sales Manager"},
        )
        self.assertEqual(chat_res.status_code, 200)
        self.assertIn("Dr. Kavitha Rao", chat_res.json()["answer"])


if __name__ == "__main__":
    unittest.main()
