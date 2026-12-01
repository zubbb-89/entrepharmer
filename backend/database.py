import json
import os
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from security import backfill_audit_chain, compute_audit_hash, get_latest_audit_hash

ROOT_DIR = Path(__file__).resolve().parent.parent


def get_db_path() -> str:
    raw = os.getenv("DATABASE_PATH", "entrepharmer.db")
    p = Path(raw)
    if not p.is_absolute():
        p = ROOT_DIR / p
    return str(p)


DEFAULT_SCORING_WEIGHTS: Dict[str, float] = {
    "ml_propensity": 0.30,
    "deal_value_fit": 0.15,
    "therapeutic_demand": 0.15,
    "decision_maker_authority": 0.12,
    "engagement_urgency": 0.12,
    "segment_fit": 0.08,
    "compliance_readiness": 0.08,
}

DEFAULT_ASSIGNMENT_WEIGHTS: Dict[str, float] = {
    "territory_proximity": 0.25,
    "therapeutic_specialty": 0.25,
    "segment_expertise": 0.15,
    "workload_headroom": 0.15,
    "prior_relationship": 0.10,
    "win_rate": 0.10,
}

TERRITORY_REGION_MAP: Dict[str, str] = {
    "Bengaluru": "South",
    "Hyderabad": "South",
    "Chennai": "South",
    "Mumbai": "West",
    "Pune": "West",
    "Ahmedabad": "West",
    "Delhi NCR": "North",
    "Kolkata": "East",
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(get_db_path(), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def log_audit(
    conn: sqlite3.Connection,
    actor_role: str,
    action: str,
    entity_type: str,
    entity_id: Optional[int],
    status: str,
    details: str,
) -> None:
    ts = utc_now()
    prev_hash = get_latest_audit_hash(conn)
    record_hash = compute_audit_hash(prev_hash, ts, actor_role, action, entity_type, entity_id, status, details)
    conn.execute(
        """
        INSERT INTO audit_logs (timestamp, actor_role, action, entity_type, entity_id, status, details, prev_hash, record_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (ts, actor_role, action, entity_type, entity_id, status, details, prev_hash, record_hash),
    )


def create_notification(
    conn: sqlite3.Connection,
    title: str,
    message: str,
    category: str = "system",
    entity_id: Optional[int] = None,
) -> None:
    conn.execute(
        """
        INSERT INTO notifications (title, message, category, entity_id, is_read, created_at)
        VALUES (?, ?, ?, ?, 0, ?)
        """,
        (title, message, category, entity_id, utc_now()),
    )


def init_db() -> None:
    conn = get_connection()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS sales_reps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                territory TEXT NOT NULL,
                region TEXT NOT NULL,
                therapeutic_specialties TEXT NOT NULL,
                segment_expertise TEXT NOT NULL,
                active_leads INTEGER NOT NULL DEFAULT 0,
                max_capacity INTEGER NOT NULL DEFAULT 12,
                win_rate REAL NOT NULL DEFAULT 0.65,
                availability_status TEXT NOT NULL DEFAULT 'Available',
                familiar_accounts TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS leads (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                organization_name TEXT NOT NULL,
                contact_name TEXT NOT NULL,
                contact_role TEXT NOT NULL,
                email TEXT NOT NULL DEFAULT '',
                phone TEXT NOT NULL DEFAULT '',
                territory TEXT NOT NULL,
                region TEXT NOT NULL,
                segment TEXT NOT NULL,
                therapeutic_area TEXT NOT NULL,
                source_channel TEXT NOT NULL,
                estimated_value_lakhs REAL NOT NULL DEFAULT 25.0,
                org_size_beds INTEGER NOT NULL DEFAULT 200,
                urgency_score REAL NOT NULL DEFAULT 0.6,
                engagement_score REAL NOT NULL DEFAULT 0.6,
                decision_maker_level INTEGER NOT NULL DEFAULT 2,
                consent_status TEXT NOT NULL DEFAULT 'Pending',
                suppression_until TEXT NOT NULL DEFAULT '',
                stage TEXT NOT NULL DEFAULT 'New',
                days_in_stage INTEGER NOT NULL DEFAULT 1,
                inquiry_notes TEXT NOT NULL DEFAULT '',
                conversion_score REAL NOT NULL DEFAULT 50.0,
                ml_probability REAL NOT NULL DEFAULT 0.5,
                priority_tier TEXT NOT NULL DEFAULT 'Warm',
                score_breakdown TEXT NOT NULL DEFAULT '{}',
                assigned_rep_id INTEGER,
                assignment_rationale TEXT NOT NULL DEFAULT '',
                interaction_count INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (assigned_rep_id) REFERENCES sales_reps(id)
            );

            CREATE TABLE IF NOT EXISTS scoring_config (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                scoring_weights TEXT NOT NULL,
                assignment_weights TEXT NOT NULL,
                duplicate_threshold INTEGER NOT NULL DEFAULT 75,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                actor_role TEXT NOT NULL,
                action TEXT NOT NULL,
                entity_type TEXT NOT NULL,
                entity_id INTEGER,
                status TEXT NOT NULL,
                details TEXT NOT NULL,
                prev_hash TEXT NOT NULL DEFAULT '',
                record_hash TEXT NOT NULL DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS notifications (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                category TEXT NOT NULL,
                entity_id INTEGER,
                is_read INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );
            """
        )

        row = conn.execute("SELECT id FROM scoring_config WHERE id = 1").fetchone()
        if not row:
            conn.execute(
                """
                INSERT INTO scoring_config (id, scoring_weights, assignment_weights, duplicate_threshold, updated_at)
                VALUES (1, ?, ?, 75, ?)
                """,
                (
                    json.dumps(DEFAULT_SCORING_WEIGHTS),
                    json.dumps(DEFAULT_ASSIGNMENT_WEIGHTS),
                    utc_now(),
                ),
            )

        # Safe migration for existing databases lacking suppression_until
        cols = [r["name"] for r in conn.execute("PRAGMA table_info(leads)").fetchall()]
        if "suppression_until" not in cols:
            conn.execute("ALTER TABLE leads ADD COLUMN suppression_until TEXT NOT NULL DEFAULT ''")
        default_sup = (datetime.now(timezone.utc) + timedelta(days=90)).isoformat()
        conn.execute(
            "UPDATE leads SET suppression_until = ? WHERE consent_status = 'Opted-Out' AND (suppression_until IS NULL OR suppression_until = '')",
            (default_sup,),
        )

        # Safe migration for existing databases lacking audit hash chain columns
        audit_cols = [r["name"] for r in conn.execute("PRAGMA table_info(audit_logs)").fetchall()]
        if "prev_hash" not in audit_cols:
            conn.execute("ALTER TABLE audit_logs ADD COLUMN prev_hash TEXT NOT NULL DEFAULT ''")
        if "record_hash" not in audit_cols:
            conn.execute("ALTER TABLE audit_logs ADD COLUMN record_hash TEXT NOT NULL DEFAULT ''")
        conn.commit()
        backfill_audit_chain(conn)
    finally:
        conn.close()


def seed_database() -> None:
    conn = get_connection()
    try:
        rep_count = conn.execute("SELECT COUNT(*) FROM sales_reps").fetchone()[0]
        if rep_count > 0:
            return

        now = utc_now()
        reps_data = [
            # Two Bengaluru Oncology reps at different workloads (key demo scenario)
            (
                "Dr. Kavitha Rao",
                "kavitha.rao@entrepharmer.example",
                "Bengaluru",
                "South",
                json.dumps(["Oncology", "Biologics", "Immunology"]),
                json.dumps(["Hospital", "Specialty Clinic", "Research Institution"]),
                4,
                12,
                0.43,
                "Available",
                json.dumps(["Apex Oncology Institute", "Aster CMI Bengaluru", "BioVeda Research"]),
                now,
            ),
            (
                "Rohan Deshmukh",
                "rohan.deshmukh@entrepharmer.example",
                "Bengaluru",
                "South",
                json.dumps(["Oncology", "Hospital Procurement", "Diagnostics"]),
                json.dumps(["Hospital", "Diagnostic Lab"]),
                9,
                10,
                0.38,
                "Busy",
                json.dumps(["Manipal Specialty Care", "Sankara Cancer Center"]),
                now,
            ),
            (
                "Ananya Sharma",
                "ananya.sharma@entrepharmer.example",
                "Mumbai",
                "West",
                json.dumps(["Cardiology", "Generics", "Biologics"]),
                json.dumps(["Hospital", "Pharmacy Chain", "Distributor"]),
                6,
                12,
                0.39,
                "Available",
                json.dumps(["Kokilaben MedTech", "Sahyadri Heart Institute"]),
                now,
            ),
            (
                "Vikramaditya Nair",
                "vikram.nair@entrepharmer.example",
                "Mumbai",
                "West",
                json.dumps(["Biologics", "Oncology", "Immunology"]),
                json.dumps(["Research Institution", "Hospital", "Specialty Clinic"]),
                5,
                10,
                0.35,
                "Available",
                json.dumps(["Tata Memorial Collaborative", "Reliance Life Sciences Hub"]),
                now,
            ),
            (
                "Priya Malhotra",
                "priya.malhotra@entrepharmer.example",
                "Delhi NCR",
                "North",
                json.dumps(["Diagnostics", "Oncology", "Cardiology"]),
                json.dumps(["Diagnostic Lab", "Hospital"]),
                7,
                12,
                0.41,
                "Available",
                json.dumps(["Medanta Diagnostics", "Max Healthcare NCR"]),
                now,
            ),
            (
                "Siddharth Verma",
                "siddharth.verma@entrepharmer.example",
                "Delhi NCR",
                "North",
                json.dumps(["Immunology", "Generics", "Biologics"]),
                json.dumps(["Distributor", "Pharmacy Chain", "Hospital"]),
                4,
                10,
                0.31,
                "Available",
                json.dumps(["Apollo Pharmacy North", "Fortis Escorts"]),
                now,
            ),
            (
                "Meenakshi Iyer",
                "meenakshi.iyer@entrepharmer.example",
                "Chennai",
                "South",
                json.dumps(["Cardiology", "Diagnostics", "Generics"]),
                json.dumps(["Hospital", "Diagnostic Lab", "Specialty Clinic"]),
                5,
                11,
                0.36,
                "Available",
                json.dumps(["MIOT International", "Kauvery Heart Center"]),
                now,
            ),
            (
                "Arjun Reddy",
                "arjun.reddy@entrepharmer.example",
                "Hyderabad",
                "South",
                json.dumps(["Biologics", "Oncology", "Diagnostics"]),
                json.dumps(["Research Institution", "Hospital", "Distributor"]),
                6,
                12,
                0.40,
                "Available",
                json.dumps(["Yashoda Cancer Care", "Genome Valley Labs"]),
                now,
            ),
            (
                "Sneha Kulkarni",
                "sneha.kulkarni@entrepharmer.example",
                "Pune",
                "West",
                json.dumps(["Generics", "Cardiology", "Diagnostics"]),
                json.dumps(["Pharmacy Chain", "Distributor", "Diagnostic Lab"]),
                3,
                10,
                0.28,
                "Available",
                json.dumps(["Ruby Hall Clinic", "Deenanath Pharmacy"]),
                now,
            ),
            (
                "Debashish Sen",
                "debashish.sen@entrepharmer.example",
                "Kolkata",
                "East",
                json.dumps(["Diagnostics", "Oncology", "Generics"]),
                json.dumps(["Hospital", "Diagnostic Lab", "Distributor"]),
                4,
                10,
                0.33,
                "Available",
                json.dumps(["AMRI Oncology", "Peerless Diagnostics"]),
                now,
            ),
        ]

        conn.executemany(
            """
            INSERT INTO sales_reps (
                name, email, territory, region, therapeutic_specialties,
                segment_expertise, active_leads, max_capacity, win_rate,
                availability_status, familiar_accounts, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            reps_data,
        )

        # 45 realistic synthetic B2B Life Sciences & Pharma leads (~30% Hot, ~45% Warm, ~25% Cold)
        leads_seed: List[Dict[str, Any]] = [
            {"org": "Apex Oncology Institute", "contact": "Dr. Arvind Kulkarni", "role": "Chief Medical Oncologist", "city": "Bengaluru", "seg": "Hospital", "ta": "Oncology", "src": "Conference", "val": 92.0, "beds": 520, "urg": 0.90, "eng": 0.88, "dm": 3, "consent": "Opted-In", "stage": "Negotiation", "days": 4, "rep": 1, "notes": "Seeking targeted immunotherapy formulary supply for Q3 oncology wing expansion."},
            {"org": "Cytecare Specialty Hospital", "contact": "Sunita Hegde", "role": "VP Procurement", "city": "Bengaluru", "seg": "Hospital", "ta": "Oncology", "src": "Web Form", "val": 64.0, "beds": 300, "urg": 0.72, "eng": 0.68, "dm": 2, "consent": "Opted-In", "stage": "Proposal", "days": 14, "rep": 2, "notes": "Stalled awaiting revised cold-chain SLA terms for biologic infusion kits."},
            {"org": "BioVeda Research Foundation", "contact": "Dr. Nandini Murthy", "role": "Director Clinical Trials", "city": "Bengaluru", "seg": "Research Institution", "ta": "Biologics", "src": "Referral", "val": 105.0, "beds": 220, "urg": 0.88, "eng": 0.90, "dm": 3, "consent": "Opted-In", "stage": "Qualified", "days": 3, "rep": 1, "notes": "Phase III biosimilar comparator sourcing for 14-site India trial."},
            {"org": "Indiranagar Diagnostic Hub", "contact": "Prakash Shetty", "role": "Lab Coordinator", "city": "Bengaluru", "seg": "Diagnostic Lab", "ta": "Diagnostics", "src": "Email Inquiry", "val": 18.0, "beds": 60, "urg": 0.42, "eng": 0.38, "dm": 1, "consent": "Pending", "stage": "New", "days": 2, "rep": None, "notes": "Early-stage inquiry about automated IHC biomarker assay reagents."},
            {"org": "Sankara Cancer Center", "contact": "Dr. Ramesh Bhat", "role": "Medical Superintendent", "city": "Bengaluru", "seg": "Specialty Clinic", "ta": "Oncology", "src": "Partner", "val": 52.0, "beds": 220, "urg": 0.68, "eng": 0.64, "dm": 2, "consent": "Transactional-Only", "stage": "Proposal", "days": 12, "rep": 2, "notes": "Requested oncology formulary pricing; transactional consent only."},
            {"org": "Kokilaben MedTech Center", "contact": "Dr. Farhan Merchant", "role": "Head of Cardiology", "city": "Mumbai", "seg": "Hospital", "ta": "Cardiology", "src": "Conference", "val": 88.0, "beds": 680, "urg": 0.88, "eng": 0.84, "dm": 3, "consent": "Opted-In", "stage": "Negotiation", "days": 5, "rep": 3, "notes": "Evaluating next-gen anticoagulant & lipid-lowering hospital contract."},
            {"org": "Sahyadri Heart & Vascular", "contact": "Meera Joshi", "role": "Chief Pharmacist", "city": "Mumbai", "seg": "Hospital", "ta": "Cardiology", "src": "Web Form", "val": 42.0, "beds": 280, "urg": 0.58, "eng": 0.54, "dm": 2, "consent": "Opted-In", "stage": "Qualified", "days": 6, "rep": 3, "notes": "Annual cardiology tender pre-qualification."},
            {"org": "Reliance Life Sciences Hub", "contact": "Dr. Sameer Parekh", "role": "VP Biologics", "city": "Mumbai", "seg": "Research Institution", "ta": "Biologics", "src": "Referral", "val": 120.0, "beds": 400, "urg": 0.92, "eng": 0.88, "dm": 3, "consent": "Opted-In", "stage": "Proposal", "days": 11, "rep": 4, "notes": "High-value monoclonal antibody bulk supply agreement; legal review stalled."},
            {"org": "Western Pharma Distributors", "contact": "Rajeshwari Sawant", "role": "Operations Lead", "city": "Mumbai", "seg": "Distributor", "ta": "Generics", "src": "Cold Outreach", "val": 24.0, "beds": 50, "urg": 0.35, "eng": 0.30, "dm": 2, "consent": "Opted-Out", "stage": "Qualified", "days": 16, "rep": 3, "notes": "Distributor declined promotional emails; phone follow-up only."},
            {"org": "Breach Candy Specialty Care", "contact": "Dr. Zubin Tata", "role": "Immunology Lead", "city": "Mumbai", "seg": "Specialty Clinic", "ta": "Immunology", "src": "Web Form", "val": 48.0, "beds": 180, "urg": 0.62, "eng": 0.58, "dm": 2, "consent": "Pending", "stage": "New", "days": 1, "rep": None, "notes": "Autoimmune biologics formulary inquiry."},
            {"org": "Medanta Diagnostics NCR", "contact": "Dr. Alok Bansal", "role": "Chief Pathologist", "city": "Delhi NCR", "seg": "Diagnostic Lab", "ta": "Diagnostics", "src": "Conference", "val": 82.0, "beds": 540, "urg": 0.84, "eng": 0.82, "dm": 3, "consent": "Opted-In", "stage": "Negotiation", "days": 3, "rep": 5, "notes": "NGS oncology companion diagnostic panel rollout across 8 NCR labs."},
            {"org": "Max Healthcare Saket", "contact": "Neha Kapoor", "role": "Director Supply Chain", "city": "Delhi NCR", "seg": "Hospital", "ta": "Oncology", "src": "Referral", "val": 96.0, "beds": 600, "urg": 0.89, "eng": 0.86, "dm": 3, "consent": "Opted-In", "stage": "Closed Won", "days": 2, "rep": 5, "notes": "Signed 24-month oncology & supportive care supply contract."},
            {"org": "Fortis Escorts Heart Inst.", "contact": "Dr. Vivek Tandon", "role": "Senior Cardiologist", "city": "Delhi NCR", "seg": "Hospital", "ta": "Cardiology", "src": "Partner", "val": 64.0, "beds": 380, "urg": 0.66, "eng": 0.62, "dm": 2, "consent": "Opted-In", "stage": "Proposal", "days": 13, "rep": 5, "notes": "Awaiting P&T committee sign-off on dual antiplatelet therapy."},
            {"org": "Apollo Pharmacy North", "contact": "Gaurav Arora", "role": "Category Head", "city": "Delhi NCR", "seg": "Pharmacy Chain", "ta": "Generics", "src": "Email Inquiry", "val": 45.0, "beds": 100, "urg": 0.54, "eng": 0.56, "dm": 2, "consent": "Opted-In", "stage": "Qualified", "days": 5, "rep": 6, "notes": "200-store chronic care generics replenishment contract."},
            {"org": "Sir Ganga Ram Immunology", "contact": "Dr. Ritu Sethi", "role": "HOD Rheumatology", "city": "Delhi NCR", "seg": "Hospital", "ta": "Immunology", "src": "Conference", "val": 44.0, "beds": 320, "urg": 0.56, "eng": 0.52, "dm": 2, "consent": "Pending", "stage": "Qualified", "days": 19, "rep": 6, "notes": "Stalled on pharmacovigilance documentation."},
            {"org": "MIOT International", "contact": "Dr. Karthik Subramanian", "role": "Director Cardiology", "city": "Chennai", "seg": "Hospital", "ta": "Cardiology", "src": "Web Form", "val": 76.0, "beds": 600, "urg": 0.80, "eng": 0.79, "dm": 3, "consent": "Opted-In", "stage": "Negotiation", "days": 4, "rep": 7, "notes": "Finalizing pricing tier for acute cardiac care portfolio."},
            {"org": "Kauvery Heart Center", "contact": "Lakshmi Narayanan", "role": "Procurement Manager", "city": "Chennai", "seg": "Hospital", "ta": "Cardiology", "src": "Referral", "val": 38.0, "beds": 260, "urg": 0.55, "eng": 0.52, "dm": 2, "consent": "Opted-In", "stage": "Closed Won", "days": 1, "rep": 7, "notes": "Closed Q2 cardiac generics bundle."},
            {"org": "Neuberg Ehrlich Labs", "contact": "Dr. Senthil Kumar", "role": "Head Molecular Dx", "city": "Chennai", "seg": "Diagnostic Lab", "ta": "Diagnostics", "src": "Conference", "val": 52.0, "beds": 140, "urg": 0.65, "eng": 0.60, "dm": 2, "consent": "Opted-In", "stage": "Proposal", "days": 7, "rep": 7, "notes": "Liquid biopsy reagent evaluation underway."},
            {"org": "Adyar Cancer Clinic", "contact": "Dr. Padma Venkat", "role": "Associate Oncologist", "city": "Chennai", "seg": "Specialty Clinic", "ta": "Oncology", "src": "Cold Outreach", "val": 18.0, "beds": 80, "urg": 0.34, "eng": 0.28, "dm": 1, "consent": "Opted-Out", "stage": "Closed Lost", "days": 8, "rep": 7, "notes": "Selected incumbent regional supplier."},
            {"org": "Yashoda Cancer Care", "contact": "Dr. Srinivas Rao", "role": "Chief Oncologist", "city": "Hyderabad", "seg": "Hospital", "ta": "Oncology", "src": "Conference", "val": 94.0, "beds": 560, "urg": 0.88, "eng": 0.86, "dm": 3, "consent": "Opted-In", "stage": "Negotiation", "days": 3, "rep": 8, "notes": "Expanding targeted biologic therapy across 3 Hyderabad campuses."},
            {"org": "Genome Valley BioLabs", "contact": "Dr. Pallavi Deshpande", "role": "CSO", "city": "Hyderabad", "seg": "Research Institution", "ta": "Biologics", "src": "Partner", "val": 110.0, "beds": 350, "urg": 0.90, "eng": 0.88, "dm": 3, "consent": "Opted-In", "stage": "Proposal", "days": 6, "rep": 8, "notes": "Co-development & clinical supply partnership."},
            {"org": "Deccan Pharma Distributors", "contact": "Venkatesh Goud", "role": "Operations Supervisor", "city": "Hyderabad", "seg": "Distributor", "ta": "Generics", "src": "Web Form", "val": 25.0, "beds": 60, "urg": 0.38, "eng": 0.36, "dm": 1, "consent": "Transactional-Only", "stage": "Qualified", "days": 15, "rep": 8, "notes": "Stalled awaiting credit limit approval."},
            {"org": "AIG Specialty Hospital", "contact": "Dr. Nageshwar Gupta", "role": "VP Medical Affairs", "city": "Hyderabad", "seg": "Hospital", "ta": "Immunology", "src": "Email Inquiry", "val": 58.0, "beds": 450, "urg": 0.64, "eng": 0.58, "dm": 2, "consent": "Pending", "stage": "New", "days": 2, "rep": None, "notes": "GI immunology biologics evaluation."},
            {"org": "Ruby Hall Clinic", "contact": "Dr. Abhijit Joshi", "role": "Pharmacy Director", "city": "Pune", "seg": "Hospital", "ta": "Cardiology", "src": "Referral", "val": 49.0, "beds": 340, "urg": 0.60, "eng": 0.58, "dm": 2, "consent": "Opted-In", "stage": "Proposal", "days": 5, "rep": 9, "notes": "Cardiology & diabetes chronic care formulary."},
            {"org": "Deenanath Pharmacy Network", "contact": "Supriya Gokhale", "role": "Chief Buyer", "city": "Pune", "seg": "Pharmacy Chain", "ta": "Generics", "src": "Web Form", "val": 34.0, "beds": 75, "urg": 0.50, "eng": 0.52, "dm": 2, "consent": "Opted-In", "stage": "Closed Won", "days": 2, "rep": 9, "notes": "Won annual generics replenishment tender."},
            {"org": "Sahyadri Diagnostics Pune", "contact": "Dr. Milind Patwardhan", "role": "Lab Supervisor", "city": "Pune", "seg": "Diagnostic Lab", "ta": "Diagnostics", "src": "Cold Outreach", "val": 16.0, "beds": 45, "urg": 0.28, "eng": 0.24, "dm": 1, "consent": "Pending", "stage": "Closed Lost", "days": 21, "rep": 9, "notes": "Low engagement; discontinued after sample kit evaluation."},
            {"org": "AMRI Oncology Kolkata", "contact": "Dr. Subir Chatterjee", "role": "HOD Medical Oncology", "city": "Kolkata", "seg": "Hospital", "ta": "Oncology", "src": "Conference", "val": 78.0, "beds": 460, "urg": 0.84, "eng": 0.80, "dm": 3, "consent": "Opted-In", "stage": "Proposal", "days": 4, "rep": 10, "notes": "Evaluating biosimilar trastuzumab & supportive care."},
            {"org": "Peerless Diagnostics East", "contact": "Anirban Bose", "role": "Procurement Lead", "city": "Kolkata", "seg": "Diagnostic Lab", "ta": "Diagnostics", "src": "Email Inquiry", "val": 31.0, "beds": 65, "urg": 0.48, "eng": 0.44, "dm": 2, "consent": "Opted-In", "stage": "Qualified", "days": 11, "rep": 10, "notes": "Stalled awaiting instrument lease quotation."},
            {"org": "Medica Superspecialty", "contact": "Dr. Rituparna Roy", "role": "Chief Cardiologist", "city": "Kolkata", "seg": "Hospital", "ta": "Cardiology", "src": "Partner", "val": 54.0, "beds": 320, "urg": 0.62, "eng": 0.58, "dm": 2, "consent": "Transactional-Only", "stage": "New", "days": 3, "rep": None, "notes": "Inquired about cardiac ICU injectables."},
            {"org": "Sterling Hospitals Ahmedabad", "contact": "Dr. Bhavin Patel", "role": "Medical Director", "city": "Ahmedabad", "seg": "Hospital", "ta": "Oncology", "src": "Web Form", "val": 59.0, "beds": 300, "urg": 0.66, "eng": 0.62, "dm": 2, "consent": "Opted-In", "stage": "Qualified", "days": 6, "rep": 4, "notes": "Expanding West-zone oncology day-care center."},
            {"org": "Zydus Partner Diagnostics", "contact": "Krunal Shah", "role": "Operations Coordinator", "city": "Ahmedabad", "seg": "Diagnostic Lab", "ta": "Diagnostics", "src": "Referral", "val": 29.0, "beds": 90, "urg": 0.46, "eng": 0.42, "dm": 1, "consent": "Pending", "stage": "Proposal", "days": 8, "rep": 4, "notes": "High-throughput PCR & oncology panel evaluation."},
            {"org": "Gujarat MedChain Distributors", "contact": "Hitesh Mehta", "role": "Purchasing Clerk", "city": "Ahmedabad", "seg": "Distributor", "ta": "Generics", "src": "Cold Outreach", "val": 19.0, "beds": 40, "urg": 0.30, "eng": 0.26, "dm": 1, "consent": "Opted-Out", "stage": "Closed Lost", "days": 14, "rep": 3, "notes": "Price mismatch on Tier-2 generics."},
            {"org": "Manipal Specialty Whitefield", "contact": "Dr. Shashank Rao", "role": "Director Oncology", "city": "Bengaluru", "seg": "Hospital", "ta": "Oncology", "src": "Conference", "val": 94.0, "beds": 520, "urg": 0.91, "eng": 0.87, "dm": 3, "consent": "Opted-In", "stage": "Negotiation", "days": 2, "rep": 1, "notes": "Ready for commercial contract signature."},
            {"org": "Narayana Health City", "contact": "Dr. Devi Shetty Office", "role": "Formulary Chair", "city": "Bengaluru", "seg": "Hospital", "ta": "Cardiology", "src": "Partner", "val": 115.0, "beds": 900, "urg": 0.88, "eng": 0.86, "dm": 3, "consent": "Opted-In", "stage": "Closed Won", "days": 1, "rep": 1, "notes": "Enterprise cardiac & ICU formulary partnership signed."},
            {"org": "St. Johns Medical College", "contact": "Dr. Thomas Mathew", "role": "Chief Pharmacist", "city": "Bengaluru", "seg": "Hospital", "ta": "Biologics", "src": "Email Inquiry", "val": 47.0, "beds": 350, "urg": 0.56, "eng": 0.52, "dm": 2, "consent": "Pending", "stage": "Qualified", "days": 17, "rep": 2, "notes": "Stalled pending ethics & formulary committee meeting."},
            {"org": "MedPlus South Hub", "contact": "Suresh Reddy", "role": "VP Sourcing", "city": "Hyderabad", "seg": "Pharmacy Chain", "ta": "Generics", "src": "Referral", "val": 62.0, "beds": 120, "urg": 0.64, "eng": 0.62, "dm": 2, "consent": "Opted-In", "stage": "Proposal", "days": 4, "rep": 8, "notes": "South-zone pharmacy chain chronic therapy rollout."},
            {"org": "Rainbow Specialty Clinics", "contact": "Dr. Anjali Rao", "role": "Clinical Coordinator", "city": "Hyderabad", "seg": "Specialty Clinic", "ta": "Immunology", "src": "Web Form", "val": 21.0, "beds": 90, "urg": 0.36, "eng": 0.34, "dm": 1, "consent": "Pending", "stage": "New", "days": 1, "rep": None, "notes": "Initial pediatric immunology & biologics inquiry."},
            {"org": "Jaslok Hospital Mumbai", "contact": "Dr. Cyrus Cooper", "role": "Medical Director", "city": "Mumbai", "seg": "Hospital", "ta": "Oncology", "src": "Conference", "val": 86.0, "beds": 460, "urg": 0.85, "eng": 0.84, "dm": 3, "consent": "Opted-In", "stage": "Proposal", "days": 5, "rep": 4, "notes": "Targeted oncology biologics evaluation."},
            {"org": "Metropolis Healthcare West", "contact": "Dr. Aparna Kulkarni", "role": "VP Pathology", "city": "Mumbai", "seg": "Diagnostic Lab", "ta": "Diagnostics", "src": "Partner", "val": 76.0, "beds": 320, "urg": 0.82, "eng": 0.80, "dm": 3, "consent": "Opted-In", "stage": "Closed Won", "days": 3, "rep": 3, "notes": "Multi-city molecular diagnostic reagent contract won."},
            {"org": "Artemis Hospital Gurugram", "contact": "Vikramjit Gill", "role": "Procurement Officer", "city": "Delhi NCR", "seg": "Hospital", "ta": "Cardiology", "src": "Web Form", "val": 42.0, "beds": 240, "urg": 0.54, "eng": 0.50, "dm": 2, "consent": "Transactional-Only", "stage": "Qualified", "days": 12, "rep": 5, "notes": "Stalled on commercial rebate structure."},
            {"org": "Dr. Lal PathLabs Reference", "contact": "Dr. Vandana Arora", "role": "Lab Director", "city": "Delhi NCR", "seg": "Diagnostic Lab", "ta": "Diagnostics", "src": "Referral", "val": 89.0, "beds": 420, "urg": 0.86, "eng": 0.84, "dm": 3, "consent": "Opted-In", "stage": "Negotiation", "days": 4, "rep": 5, "notes": "National reference lab oncology biomarker supply."},
            {"org": "Kovai Medical Center", "contact": "Dr. Palanisamy N", "role": "Pharmacy Buyer", "city": "Chennai", "seg": "Hospital", "ta": "Oncology", "src": "Email Inquiry", "val": 24.0, "beds": 180, "urg": 0.36, "eng": 0.32, "dm": 1, "consent": "Pending", "stage": "Closed Lost", "days": 9, "rep": 7, "notes": "Postponed oncology biosimilars tender to next fiscal."},
            {"org": "Apollo Gleneagles East", "contact": "Dr. Debjani Sen", "role": "Pharmacy Head", "city": "Kolkata", "seg": "Hospital", "ta": "Biologics", "src": "Conference", "val": 69.0, "beds": 420, "urg": 0.70, "eng": 0.66, "dm": 2, "consent": "Opted-In", "stage": "Negotiation", "days": 6, "rep": 10, "notes": "Cold-chain biologics distribution agreement."},
            {"org": "Noble Hospital Pune", "contact": "Dr. Prasad Kulkarni", "role": "Administrator", "city": "Pune", "seg": "Hospital", "ta": "Cardiology", "src": "Cold Outreach", "val": 16.0, "beds": 120, "urg": 0.26, "eng": 0.22, "dm": 1, "consent": "Opted-Out", "stage": "Closed Lost", "days": 10, "rep": 9, "notes": "Budget frozen until next fiscal year."},
            {"org": "HCG Oncology Bengaluru", "contact": "Dr. Vishal Rao", "role": "Regional Director", "city": "Bengaluru", "seg": "Specialty Clinic", "ta": "Oncology", "src": "Referral", "val": 98.0, "beds": 420, "urg": 0.93, "eng": 0.91, "dm": 3, "consent": "Opted-In", "stage": "Qualified", "days": 2, "rep": 1, "notes": "High-priority precision oncology immunotherapy requirement."},
            {"org": "Deccan Care Clinics", "contact": "Sandeep Kulkarni", "role": "Clinic Manager", "city": "Pune", "seg": "Specialty Clinic", "ta": "Generics", "src": "Cold Outreach", "val": 14.0, "beds": 45, "urg": 0.25, "eng": 0.22, "dm": 1, "consent": "Pending", "stage": "Closed Lost", "days": 12, "rep": 9, "notes": "Deferred regional generics contract."},
            {"org": "Eastern Diagnostics Hub", "contact": "Dr. Mousumi Roy", "role": "Lab Supervisor", "city": "Kolkata", "seg": "Diagnostic Lab", "ta": "Diagnostics", "src": "Cold Outreach", "val": 17.0, "beds": 55, "urg": 0.28, "eng": 0.25, "dm": 1, "consent": "Pending", "stage": "Closed Lost", "days": 11, "rep": 10, "notes": "No budget allocation in current quarter."},
        ]

        for idx, item in enumerate(leads_seed, start=1):
            city = item["city"]
            region = TERRITORY_REGION_MAP.get(city, "South")
            email_slug = item["contact"].lower().replace("dr. ", "").replace(" ", ".")
            org_slug = item["org"].lower().split()[0].replace(".", "")
            email = f"{email_slug}@{org_slug}.example.in"
            phone = f"+91-98{10000000 + idx * 13791:08d}"[:14]

            # Initial baseline score; ml_engine will rescore all leads at startup
            base_score = round(
                min(
                    98.0,
                    max(
                        18.0,
                        item["urg"] * 35 + item["eng"] * 30 + (item["dm"] * 8) + min(item["val"] / 8.0, 15.0),
                    ),
                ),
                1,
            )
            tier = "Hot" if base_score >= 75 else ("Warm" if base_score >= 45 else "Cold")
            rationale = (
                f"Matched on {city} territory & {item['ta']} specialty."
                if item["rep"]
                else ""
            )

            conn.execute(
                """
                INSERT INTO leads (
                    organization_name, contact_name, contact_role, email, phone,
                    territory, region, segment, therapeutic_area, source_channel,
                    estimated_value_lakhs, org_size_beds, urgency_score, engagement_score,
                    decision_maker_level, consent_status, stage, days_in_stage,
                    inquiry_notes, conversion_score, ml_probability, priority_tier,
                    score_breakdown, assigned_rep_id, assignment_rationale,
                    interaction_count, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    item["org"],
                    item["contact"],
                    item["role"],
                    email,
                    phone,
                    city,
                    region,
                    item["seg"],
                    item["ta"],
                    item["src"],
                    item["val"],
                    item["beds"],
                    item["urg"],
                    item["eng"],
                    item["dm"],
                    item["consent"],
                    item["stage"],
                    item["days"],
                    item["notes"],
                    base_score,
                    round(base_score / 100.0, 3),
                    tier,
                    json.dumps({}),
                    item["rep"],
                    rationale,
                    2 if item["rep"] else 1,
                    now,
                    now,
                ),
            )

        create_notification(
            conn,
            "Stalled Deals Alert",
            "8 active opportunities have been in their current stage for 10+ days and require follow-up.",
            "stalled",
            None,
        )
        create_notification(
            conn,
            "Compliance Guardrail Active",
            "Promotional email drafting is automatically locked for leads without Opted-In consent.",
            "compliance",
            None,
        )
        log_audit(
            conn,
            "System",
            "SYSTEM_SEEDED",
            "database",
            None,
            "INFO",
            "Seeded 10 Indian Life Sciences reps and 45 synthetic B2B leads into entrepharmer.db.",
        )
        conn.commit()
    finally:
        conn.close()
