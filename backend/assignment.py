import json
from typing import Any, Dict, List, Optional

from database import DEFAULT_ASSIGNMENT_WEIGHTS, create_notification, log_audit, utc_now


def get_assignment_weights(conn) -> Dict[str, float]:
    row = conn.execute("SELECT assignment_weights FROM scoring_config WHERE id = 1").fetchone()
    if row:
        return json.loads(row["assignment_weights"])
    return dict(DEFAULT_ASSIGNMENT_WEIGHTS)


def recommend_reps_for_lead(conn, lead_id: int, top_n: int = 3) -> Optional[Dict[str, Any]]:
    lead_row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
    if not lead_row:
        return None
    lead = dict(lead_row)
    weights = get_assignment_weights(conn)
    total_w = sum(weights.values()) or 1.0
    norm_w = {k: v / total_w for k, v in weights.items()}

    reps = [dict(r) for r in conn.execute("SELECT * FROM sales_reps").fetchall()]
    scored_reps: List[Dict[str, Any]] = []

    for rep in reps:
        specialties = json.loads(rep["therapeutic_specialties"])
        segments = json.loads(rep["segment_expertise"])
        familiar = json.loads(rep["familiar_accounts"])

        # 1. Territory / proximity
        if rep["territory"].lower() == lead["territory"].lower():
            territory_score = 100.0
            territory_note = f"Exact city match ({rep['territory']})"
        elif rep["region"].lower() == lead["region"].lower():
            territory_score = 65.0
            territory_note = f"Same region ({rep['region']})"
        else:
            territory_score = 25.0
            territory_note = f"Cross-region ({rep['territory']})"

        # 2. Therapeutic specialty
        if lead["therapeutic_area"] in specialties:
            ta_score = 100.0
            ta_note = f"Primary specialty in {lead['therapeutic_area']}"
        else:
            ta_score = 35.0
            ta_note = f"Adjacent therapeutic coverage ({', '.join(specialties[:2])})"

        # 3. Segment expertise
        if lead["segment"] in segments:
            seg_score = 100.0
            seg_note = f"Proven {lead['segment']} expertise"
        else:
            seg_score = 45.0
            seg_note = f"Generalist across {', '.join(segments[:2])}"

        # 4. Workload headroom & availability
        max_cap = max(1, int(rep["max_capacity"]))
        active = int(rep["active_leads"])
        headroom_ratio = max(0.0, (max_cap - active) / max_cap)
        avail = rep["availability_status"]
        avail_mult = 1.0 if avail == "Available" else (0.70 if avail == "Busy" else 0.15)
        workload_score = round(headroom_ratio * 100.0 * avail_mult, 1)
        workload_note = f"{active}/{max_cap} active leads ({avail})"

        # 5. Prior relationship
        org_lower = lead["organization_name"].lower()
        has_rel = any(acc.lower() in org_lower or org_lower in acc.lower() for acc in familiar)
        rel_score = 100.0 if has_rel else 30.0
        rel_note = "Existing account familiarity" if has_rel else "Net-new account"

        # 6. Win rate (scaled relative to 50% enterprise B2B benchmark)
        win_score = round(min(100.0, (float(rep["win_rate"]) / 0.50) * 100.0), 1)
        win_note = f"{rep['win_rate'] * 100:.0f}% historical win rate"

        factors = {
            "territory_proximity": {"raw_score": territory_score, "weight": round(norm_w.get("territory_proximity", 0), 4), "note": territory_note},
            "therapeutic_specialty": {"raw_score": ta_score, "weight": round(norm_w.get("therapeutic_specialty", 0), 4), "note": ta_note},
            "segment_expertise": {"raw_score": seg_score, "weight": round(norm_w.get("segment_expertise", 0), 4), "note": seg_note},
            "workload_headroom": {"raw_score": workload_score, "weight": round(norm_w.get("workload_headroom", 0), 4), "note": workload_note},
            "prior_relationship": {"raw_score": rel_score, "weight": round(norm_w.get("prior_relationship", 0), 4), "note": rel_note},
            "win_rate": {"raw_score": win_score, "weight": round(norm_w.get("win_rate", 0), 4), "note": win_note},
        }

        total_match = round(
            sum(f["raw_score"] * f["weight"] for f in factors.values()), 1
        )
        rationale = (
            f"{rep['name']} ({total_match}% match): {territory_note}; {ta_note}; "
            f"{workload_note}; {win_note}."
        )

        scored_reps.append(
            {
                "rep_id": rep["id"],
                "name": rep["name"],
                "email": rep["email"],
                "territory": rep["territory"],
                "region": rep["region"],
                "active_leads": active,
                "max_capacity": max_cap,
                "availability_status": avail,
                "win_rate": rep["win_rate"],
                "match_score": total_match,
                "factors": factors,
                "rationale": rationale,
            }
        )

    scored_reps.sort(key=lambda x: x["match_score"], reverse=True)
    return {
        "lead_id": lead_id,
        "organization_name": lead["organization_name"],
        "recommendations": scored_reps[:top_n],
    }


def assign_rep_to_lead(
    conn,
    lead_id: int,
    rep_id: int,
    rationale: Optional[str] = None,
    actor_role: str = "Sales Manager",
) -> Optional[Dict[str, Any]]:
    lead_row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
    rep_row = conn.execute("SELECT * FROM sales_reps WHERE id = ?", (rep_id,)).fetchone()
    if not lead_row or not rep_row:
        return None

    old_rep_id = lead_row["assigned_rep_id"]
    if old_rep_id and old_rep_id != rep_id:
        conn.execute(
            "UPDATE sales_reps SET active_leads = MAX(0, active_leads - 1) WHERE id = ?",
            (old_rep_id,),
        )
    if old_rep_id != rep_id:
        conn.execute(
            "UPDATE sales_reps SET active_leads = active_leads + 1 WHERE id = ?",
            (rep_id,),
        )

    final_rationale = rationale or f"Assigned to {rep_row['name']} ({rep_row['territory']}) via Smart Rep Matcher."
    new_stage = "Qualified" if lead_row["stage"] == "New" else lead_row["stage"]

    conn.execute(
        """
        UPDATE leads
        SET assigned_rep_id = ?, assignment_rationale = ?, stage = ?, updated_at = ?
        WHERE id = ?
        """,
        (rep_id, final_rationale, new_stage, utc_now(), lead_id),
    )

    create_notification(
        conn,
        "Lead Assigned",
        f"{lead_row['organization_name']} assigned to {rep_row['name']} ({rep_row['territory']}).",
        "assignment",
        lead_id,
    )
    log_audit(
        conn,
        actor_role,
        "LEAD_ASSIGNED",
        "lead",
        lead_id,
        "ALLOWED",
        f"Assigned {lead_row['organization_name']} to {rep_row['name']} (rep_id={rep_id}).",
    )
    conn.commit()
    return dict(conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone())


def rebalance_overloaded_territories(
    conn,
    threshold_pct: int = 85,
    dry_run: bool = False,
    actor_role: str = "Sales Manager",
) -> Dict[str, Any]:
    """Identify reps above threshold_pct capacity and move active leads to available specialists."""
    reps = [dict(r) for r in conn.execute("SELECT * FROM sales_reps ORDER BY id ASC").fetchall()]
    rep_map = {r["id"]: dict(r) for r in reps}

    overloaded = [
        r for r in reps
        if (r["active_leads"] / max(1, r["max_capacity"])) * 100.0 > threshold_pct
    ]

    moves: List[Dict[str, Any]] = []
    for src_rep in overloaded:
        src_leads = [
            dict(r)
            for r in conn.execute(
                """
                SELECT * FROM leads
                WHERE assigned_rep_id = ?
                  AND stage NOT IN ('Closed Won', 'Closed Lost')
                ORDER BY days_in_stage DESC, conversion_score DESC
                """,
                (src_rep["id"],),
            ).fetchall()
        ]

        # Move enough active leads to bring source rep <= threshold_pct (at least 1 if available)
        while (rep_map[src_rep["id"]]["active_leads"] / max(1, src_rep["max_capacity"])) * 100.0 > threshold_pct and src_leads:
            lead = src_leads.pop(0)
            candidates = []
            for cand in rep_map.values():
                if cand["id"] == src_rep["id"]:
                    continue
                if cand["availability_status"] != "Available":
                    continue
                cand_util = (cand["active_leads"] / max(1, cand["max_capacity"])) * 100.0
                if cand_util >= 80.0:
                    continue
                same_territory = cand["territory"].lower() == lead["territory"].lower()
                same_region = cand["region"].lower() == lead["region"].lower()
                if not (same_territory or same_region):
                    continue
                specialties = json.loads(cand["therapeutic_specialties"])
                ta_match = lead["therapeutic_area"] in specialties
                score = (100 if same_territory else 60) + (50 if ta_match else 10) + (80 - cand_util)
                candidates.append((score, cand))

            if not candidates:
                break

            candidates.sort(key=lambda x: x[0], reverse=True)
            target = candidates[0][1]

            from_util = round((rep_map[src_rep["id"]]["active_leads"] / max(1, src_rep["max_capacity"])) * 100.0, 1)
            to_util = round((target["active_leads"] / max(1, target["max_capacity"])) * 100.0, 1)
            rationale = (
                f"Auto-rebalanced from {src_rep['name']} ({from_util}% load) to {target['name']} "
                f"({to_util}% load, {target['territory']} / {lead['therapeutic_area']} specialist)."
            )

            moves.append(
                {
                    "lead_id": lead["id"],
                    "organization_name": lead["organization_name"],
                    "territory": lead["territory"],
                    "therapeutic_area": lead["therapeutic_area"],
                    "stage": lead["stage"],
                    "from_rep_id": src_rep["id"],
                    "from_rep_name": src_rep["name"],
                    "from_utilization_pct": from_util,
                    "to_rep_id": target["id"],
                    "to_rep_name": target["name"],
                    "to_utilization_pct": to_util,
                    "rationale": rationale,
                }
            )

            # Update in-memory capacities for preview and multi-move planning
            rep_map[src_rep["id"]]["active_leads"] = max(0, rep_map[src_rep["id"]]["active_leads"] - 1)
            rep_map[target["id"]]["active_leads"] += 1

            if not dry_run:
                conn.execute(
                    "UPDATE sales_reps SET active_leads = MAX(0, active_leads - 1) WHERE id = ?",
                    (src_rep["id"],),
                )
                conn.execute(
                    "UPDATE sales_reps SET active_leads = active_leads + 1 WHERE id = ?",
                    (target["id"],),
                )
                conn.execute(
                    "UPDATE leads SET assigned_rep_id = ?, assignment_rationale = ?, updated_at = ? WHERE id = ?",
                    (target["id"], rationale, utc_now(), lead["id"]),
                )
                log_audit(
                    conn,
                    actor_role,
                    "WORKLOAD_REBALANCED",
                    "lead",
                    lead["id"],
                    "ALLOWED",
                    rationale,
                )
                create_notification(
                    conn,
                    "Territory Rebalanced",
                    f"{lead['organization_name']} moved from {src_rep['name']} to {target['name']}.",
                    "assignment",
                    lead["id"],
                )

    if not dry_run and moves:
        conn.commit()

    return {
        "dry_run": dry_run,
        "threshold_pct": threshold_pct,
        "overloaded_reps_count": len(overloaded),
        "moves_count": len(moves),
        "moves": moves,
    }
