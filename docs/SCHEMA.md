# EntrePharmer — Database Schema & Synthetic Seed Architecture

> **Database Engine:** SQLite 3 (`entrepharmer.db`, configurable via `DATABASE_PATH`)  
> **Foreign Keys:** Enabled (`PRAGMA foreign_keys = ON;`)  
> **Initialized & Seeded By:** `backend/database.py` (`init_db()` & `seed_database()`)

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    sales_reps ||--o{ leads : "assigned_rep_id"
    leads ||--o{ audit_logs : "entity_id (lead)"
    leads ||--o{ notifications : "entity_id"
    scoring_config {
        INTEGER id PK "Fixed id = 1"
        TEXT scoring_weights
        TEXT assignment_weights
        INTEGER duplicate_threshold
        TEXT updated_at
    }
```

---

## 2. Tables & Columns

### 2.1 `sales_reps`
Stores territory coverage, therapeutic specialties, segment expertise, capacity thresholds, and win-rate telemetry for Life Sciences & Pharma commercial representatives.

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Unique representative ID |
| `name` | `TEXT` | `NOT NULL` | Full display name (synthetic) |
| `email` | `TEXT` | `NOT NULL UNIQUE` | Synthetic corporate email (`@entrepharmer.example`) |
| `territory` | `TEXT` | `NOT NULL` | Primary city hub (e.g., `Bengaluru`, `Mumbai`, `Delhi NCR`) |
| `region` | `TEXT` | `NOT NULL` | Macro region (`South`, `West`, `North`, `East`) |
| `therapeutic_specialties` | `TEXT` | `NOT NULL` | JSON array of specialties (`Oncology`, `Biologics`, `Cardiology`, etc.) |
| `segment_expertise` | `TEXT` | `NOT NULL` | JSON array of segments (`Hospital`, `Diagnostic Lab`, etc.) |
| `active_leads` | `INTEGER` | `NOT NULL DEFAULT 0` | Current count of active assigned leads |
| `max_capacity` | `INTEGER` | `NOT NULL DEFAULT 12` | Maximum recommended concurrent lead load |
| `win_rate` | `REAL` | `NOT NULL DEFAULT 0.65` | Historical win rate (`0.0` to `1.0`) |
| `availability_status` | `TEXT` | `NOT NULL DEFAULT 'Available'` | `Available`, `Busy`, or `On Leave` |
| `familiar_accounts` | `TEXT` | `NOT NULL DEFAULT '[]'` | JSON array of existing/familiar B2B account names |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 UTC timestamp |

---

### 2.2 `leads`
Stores omnichannel B2B Life Sciences opportunities, ML propensity scores, 7-factor Explainable AI (XAI) score breakdowns, consent compliance state, and assigned representative linkage.

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Unique lead ID |
| `organization_name` | `TEXT` | `NOT NULL` | B2B hospital, lab, clinic, pharmacy, distributor, or research org |
| `contact_name` | `TEXT` | `NOT NULL` | Primary commercial stakeholder |
| `contact_role` | `TEXT` | `NOT NULL` | Stakeholder designation/title |
| `email` | `TEXT` | `NOT NULL DEFAULT ''` | Synthetic B2B email address |
| `phone` | `TEXT` | `NOT NULL DEFAULT ''` | Synthetic Indian business phone |
| `territory` | `TEXT` | `NOT NULL` | City hub |
| `region` | `TEXT` | `NOT NULL` | Geographic region (`South`, `West`, `North`, `East`) |
| `segment` | `TEXT` | `NOT NULL` | `Hospital`, `Diagnostic Lab`, `Pharmacy Chain`, `Distributor`, `Research Institution`, `Specialty Clinic` |
| `therapeutic_area` | `TEXT` | `NOT NULL` | `Oncology`, `Cardiology`, `Biologics`, `Diagnostics`, `Immunology`, `Generics` |
| `source_channel` | `TEXT` | `NOT NULL` | `Web Form`, `Conference`, `Referral`, `Partner`, `Email Inquiry`, `Cold Outreach`, `CSV Import` |
| `estimated_value_lakhs` | `REAL` | `NOT NULL DEFAULT 25.0` | Expected commercial deal value in INR Lakhs |
| `org_size_beds` | `INTEGER` | `NOT NULL DEFAULT 200` | Facility scale / bed count proxy |
| `urgency_score` | `REAL` | `NOT NULL DEFAULT 0.6` | Normalized urgency (`0.0`–`1.0`) |
| `engagement_score` | `REAL` | `NOT NULL DEFAULT 0.6` | Normalized engagement (`0.0`–`1.0`) |
| `decision_maker_level` | `INTEGER` | `NOT NULL DEFAULT 2` | `1` (Staff), `2` (HOD/Manager), `3` (C-Suite/Director) |
| `consent_status` | `TEXT` | `NOT NULL DEFAULT 'Pending'` | `Opted-In`, `Pending`, `Opted-Out`, or `Transactional-Only` |
| `suppression_until` | `TEXT` | `NOT NULL DEFAULT ''` | ISO-8601 UTC expiry (+90 days) when DPDP Opt-Out suppression is active |
| `stage` | `TEXT` | `NOT NULL DEFAULT 'New'` | `New`, `Qualified`, `Assigned`, `Proposal`, `Negotiation`, `Closed Won`, `Closed Lost` |
| `days_in_stage` | `INTEGER` | `NOT NULL DEFAULT 1` | Days elapsed in current stage (`>= 10` flags stalled risk) |
| `inquiry_notes` | `TEXT` | `NOT NULL DEFAULT ''` | Unstructured commercial notes & merged inquiry history |
| `conversion_score` | `REAL` | `NOT NULL DEFAULT 50.0` | Weighted 7-factor XAI score (`0`–`100`) |
| `ml_probability` | `REAL` | `NOT NULL DEFAULT 0.5` | `scikit-learn` predicted conversion probability (`0.0`–`1.0`) |
| `priority_tier` | `TEXT` | `NOT NULL DEFAULT 'Warm'` | `Hot` (`>= 75`), `Warm` (`45–74.9`), or `Cold` (`< 45`) |
| `score_breakdown` | `TEXT` | `NOT NULL DEFAULT '{}'` | JSON map of 7 factors (`raw_score`, `weight`, `contribution`, `reason`) |
| `assigned_rep_id` | `INTEGER` | `FOREIGN KEY -> sales_reps(id)` | Nullable FK to assigned representative |
| `assignment_rationale` | `TEXT` | `NOT NULL DEFAULT ''` | Human-readable Smart Rep Matcher explanation |
| `interaction_count` | `INTEGER` | `NOT NULL DEFAULT 1` | Increments when duplicate inquiries are merged |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 UTC timestamp |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 UTC timestamp |

---

### 2.3 `scoring_config`
Singleton configuration row (`id = 1`) persisting live business scoring weights, rep assignment weights, and RapidFuzz deduplication threshold.

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY CHECK (id = 1)` | Enforces single active configuration row |
| `scoring_weights` | `TEXT` | `NOT NULL` | JSON object of 7 lead qualification weights (default sum = `1.00`) |
| `assignment_weights` | `TEXT` | `NOT NULL` | JSON object of 6 rep assignment weights (default sum = `1.00`) |
| `duplicate_threshold` | `INTEGER` | `NOT NULL DEFAULT 75` | Similarity threshold (`50`–`100`) for RapidFuzz deduplication |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 UTC timestamp |

---

### 2.4 `audit_logs`
Append-only compliance and operational governance trail.

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Log entry ID |
| `timestamp` | `TEXT` | `NOT NULL` | ISO-8601 UTC timestamp |
| `actor_role` | `TEXT` | `NOT NULL` | Role from `x-user-role` (`Sales Manager`, `Sales Representative`, `System`) |
| `action` | `TEXT` | `NOT NULL` | e.g., `LEAD_CREATED`, `LEAD_MERGED`, `LEAD_ASSIGNED`, `PROMO_EMAIL_BLOCKED`, `PROMO_EMAIL_GENERATED`, `SCORING_CONFIG_UPDATED`, `ML_MODEL_RETRAINED` |
| `entity_type` | `TEXT` | `NOT NULL` | `lead`, `sales_rep`, `scoring_config`, `ml_engine`, `database` |
| `entity_id` | `INTEGER` | Nullable | ID of affected record |
| `status` | `TEXT` | `NOT NULL` | `ALLOWED`, `BLOCKED`, or `INFO` |
| `details` | `TEXT` | `NOT NULL` | Human-readable audit description |

---

### 2.5 `notifications`
In-app notification feed surfaced in the top-bar Notification Drawer.

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Notification ID |
| `title` | `TEXT` | `NOT NULL` | Short alert title |
| `message` | `TEXT` | `NOT NULL` | Descriptive notification message |
| `category` | `TEXT` | `NOT NULL` | `assignment`, `compliance`, `stalled`, or `system` |
| `entity_id` | `INTEGER` | Nullable | Optional related lead ID |
| `is_read` | `INTEGER` | `NOT NULL DEFAULT 0` | `0` = unread, `1` = read |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 UTC timestamp |

---

## 3. Synthetic Seed & ML Training Datasets

1. **10 Seeded Sales Representatives (`sales_reps`):**
   - Covers `Bengaluru`, `Mumbai`, `Delhi NCR`, `Chennai`, `Hyderabad`, `Pune`, and `Kolkata`.
   - Includes **two Bengaluru Oncology specialists** at contrasting workloads (`Dr. Kavitha Rao` at `4/12` `Available`, `win_rate=0.76` vs. `Rohan Deshmukh` at `11/12` `Busy`, `win_rate=0.71`) to demonstrate live workload-aware rep assignment.
2. **45 Seeded Synthetic B2B Leads (`leads`):**
   - Spans all 6 segments, 6 therapeutic areas, all pipeline stages (`New`, `Qualified`, `Proposal`, `Negotiation`, `Closed Won`, `Closed Lost`), and all 4 consent states (`Opted-In`, `Pending`, `Transactional-Only`, `Opted-Out`).
   - Includes multiple active opportunities with `days_in_stage >= 10` to trigger stalled-deal alerts immediately on first launch.
3. **500-Row Synthetic ML Dataset (`data/historical_pharma_leads.csv`):**
   - Auto-generated on first startup by `backend/ml_engine.py` (`seed=42`) if absent on disk.
   - Trains a `scikit-learn` `Pipeline(StandardScaler, LogisticRegression)` with an 80/20 stratified split (`400` train / `100` test samples).
