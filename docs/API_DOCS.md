# EntrePharmer — REST API Reference

> **Base URL:** `http://localhost:8000`  
> **Interactive Swagger UI:** [`http://localhost:8000/docs`](http://localhost:8000/docs)  
> **OpenAPI JSON:** [`http://localhost:8000/openapi.json`](http://localhost:8000/openapi.json)  
> **RBAC Header:** Pass `x-user-role: Sales Manager` (default) or `x-user-role: Sales Representative` on requests for role-scoped filtering and audit attribution.

---

## 1. Health Check

### `GET /health`
Returns service readiness and whether the `scikit-learn` conversion model is loaded.

```json
{
  "status": "ok",
  "service": "EntrePharmer",
  "subtitle": "Life Sciences & Pharmaceutical AI Lead Platform",
  "ml_model_ready": true
}
```

---

## 2. Lead Capture, Deduplication & Lifecycle

### `GET /api/leads`
List leads ordered by `conversion_score DESC`.
- **Query Params:** `stage`, `territory`, `priority_tier`, `consent_status`, `rep_id`, `stalled_only` (`bool`), `search`
- **Headers:** `x-user-role`

### `POST /api/leads`
Create a new lead, run fuzzy duplicate detection (`rapidfuzz`), score via ML + 7-factor XAI, and log `LEAD_CREATED`.
- **Request Body (`LeadCreate`):**
```json
{
  "organization_name": "Apollo MedTech Multispecialty Hospital",
  "contact_name": "Dr. Kavitha Rao",
  "contact_role": "Head of Oncology Diagnostics",
  "email": "kavitha.diagnostics@apollomedtech-blr.example.in",
  "phone": "+91-9845011223",
  "territory": "Bengaluru",
  "segment": "Hospital",
  "therapeutic_area": "Oncology",
  "source_channel": "Email Inquiry",
  "estimated_value_lakhs": 45.0,
  "org_size_beds": 480,
  "urgency_score": 0.85,
  "engagement_score": 0.80,
  "decision_maker_level": 3,
  "consent_status": "Opted-In",
  "inquiry_notes": "Requesting Oncology Diagnostics Analyzer demo.",
  "force_create": false
}
```
- **Response (Created):** `{ "created": true, "duplicate_detected": false, "lead": { ... } }`
- **Response (Duplicate Flagged):** `{ "created": false, "duplicate_detected": true, "similarity_score": 92.1, "match_reason": "...", "matched_lead": { ... } }`

### `POST /api/leads/extract`
Multimodal AI/NLP lead field extractor. Accepts either:
- `application/json`: `{ "raw_text": "..." }`
- `multipart/form-data`: `file` (`.txt`, `.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp`) + optional `raw_text`
- **Response:** `{ "extracted": { ... }, "ai_provider": "gemini | gemini-vision | ollama | offline-nlp" }`

### `POST /api/leads/import-csv`
Bulk upload `.csv` (`multipart/form-data`, field `file`), score non-duplicates, flag duplicates, and log `CSV_BULK_IMPORT`.
- **Response:**
```json
{
  "inserted_count": 5,
  "duplicate_count": 1,
  "error_count": 0,
  "inserted": [...],
  "duplicates": [
    {
      "row": 1,
      "incoming": {...},
      "similarity_score": 89.2,
      "match_reason": "Fuzzy organization/contact similarity (89.2% >= 75%)",
      "matched_lead": {...}
    }
  ],
  "errors": []
}
```

### `GET /api/leads/{lead_id}`
Fetch full Lead 360 record including `score_breakdown` and `assigned_rep_name`.

### `PATCH /api/leads/{lead_id}`
Update lead attributes (e.g., `consent_status`, `stage`, `days_in_stage`, `estimated_value_lakhs`), automatically recalculate ML & XAI score, and log `LEAD_UPDATED`.

### `POST /api/leads/{lead_id}/merge`
Merge an incoming duplicate inquiry into existing lead `lead_id`, append inquiry notes, increment `interaction_count`, boost engagement, recalculate score, and log `LEAD_MERGED`.

---

## 3. Smart Rep Assignment & Representatives

### `GET /api/leads/{lead_id}/recommendations`
Evaluate all active (non-`On Leave`) reps across 6 weighted factors and return Top `top_n` (default `3`, `1..10`) recommendations with XAI rationale, plus `excluded_on_leave_reps` metadata.
- **Response:**
```json
{
  "lead_id": 46,
  "organization_name": "Apollo MedTech Multispecialty Hospital",
  "recommendations": [
    {
      "rep_id": 1,
      "name": "Dr. Kavitha Rao",
      "territory": "Bengaluru",
      "active_leads": 4,
      "max_capacity": 12,
      "availability_status": "Available",
      "win_rate": 0.76,
      "match_score": 85.6,
      "factors": {
        "territory_proximity": { "raw_score": 100.0, "weight": 0.25, "note": "Exact city match (Bengaluru)" },
        "therapeutic_specialty": { "raw_score": 100.0, "weight": 0.25, "note": "Primary specialty in Oncology" },
        "segment_expertise": { "raw_score": 100.0, "weight": 0.15, "note": "Proven Hospital expertise" },
        "workload_headroom": { "raw_score": 66.7, "weight": 0.15, "note": "4/12 active leads (Available)" },
        "prior_relationship": { "raw_score": 30.0, "weight": 0.10, "note": "Net-new account" },
        "win_rate": { "raw_score": 76.0, "weight": 0.10, "note": "76% historical win rate" }
      },
      "rationale": "Dr. Kavitha Rao (85.6% match): Exact city match (Bengaluru); Primary specialty in Oncology; 4/12 active leads (Available); 76% historical win rate."
    }
  ]
}
```

### `POST /api/leads/{lead_id}/assign`
Assign representative `rep_id` to `lead_id`, update `active_leads` counts, create a notification, and log `LEAD_ASSIGNED`. Rejects `On Leave` representatives with HTTP `400` and logs `LEAD_ASSIGNMENT_BLOCKED`.
- **Request Body:** `{ "rep_id": 1, "rationale": "..." }`

### `POST /api/leads/auto-assign-priority`
Automatically assign unassigned open high-priority leads (`priority_tiers`, default `["Hot"]`) ordered by `conversion_score DESC` to the highest-scoring active representatives (strictly excluding `On Leave` reps), updating workloads and logging `HIGH_PRIORITY_LEAD_AUTO_ASSIGNED`.
- **Request Body:** `{ "priority_tiers": ["Hot"], "min_score": null, "dry_run": false }`

### `GET /api/reps`
List all 10 sales representatives with parsed specialties, segment expertise, capacity, and win rates.

### `PATCH /api/reps/{rep_id}`
Update representative `availability_status` and/or `max_capacity`, logging `REP_UPDATED`. When `availability_status` becomes `"On Leave"` and `auto_reassign_on_leave` is `true` (default), automatically hands off that representative's active leads (prioritizing `Hot` leads first) to suitable active specialists.

### `POST /api/reps/handle-leave`
End-to-end leave continuity & high-priority dispatch workflow: marks specified `rep_ids` as `On Leave` (or detects reps already `On Leave`), reassigns their open leads (ordered `Hot` -> `Warm` -> `Cold`) to suitable active specialists using 6-factor scoring with cross-region fallback, and optionally auto-assigns unassigned high-priority (`Hot`) leads. Supports `dry_run: true` preview mode.
- **Request Body:** `{ "rep_ids": [1, 5], "reassign_tiers": ["Hot", "Warm", "Cold"], "assign_unassigned_priority_tiers": ["Hot"], "dry_run": false }`

### `POST /api/reps/rebalance`
Identify `On Leave` representatives with open leads and representatives above `threshold_pct` (default `85%`) capacity, preview (`dry_run: true`) or execute (`dry_run: false`) lead reassignments to suitable active specialists, and log `LEAVE_HANDOFF_REASSIGNED` / `WORKLOAD_REBALANCED`.
- **Request Body:** `{ "threshold_pct": 85, "dry_run": false }`

---

## 4. GenAI Sales Copilot, UCPMP Scanner & DPDP Compliance Guardrails

All copilot and compliance AI endpoints implement the **3-tier zero-crash fallback** (`gemini` → `ollama` → `offline-nlp`) and never return HTTP 500 when external LLM keys or network access are unavailable.

### `POST /api/compliance/scan-text`
Scan any promotional email or outreach text against Indian UCPMP 2024/2025 rules (unqualified safety claims, rival brand disparagement, gifts > ₹1,000, free sample limits > 12 packs/year), returning `status` (`Pass` / `Warning` / `Violation`), `score`, `flagged_phrases` with remediation hints, and optional `fixed_text` when `auto_fix: true`.
- **Request Body:** `{ "text": "...", "lead_id": 47, "auto_fix": true }`

### `POST /api/leads/{lead_id}/request-reconsent`
Check or initiate a consent verification request. Strictly blocked (`blocked: true`, logged as `DPDP_RECONSENT_BLOCKED`) whenever the lead is under active 90-day DPDP Opt-Out suppression.

### `POST /api/leads/{lead_id}/copilot/summary`
Generate a 3-bullet commercial qualification summary.

### `POST /api/leads/{lead_id}/copilot/brief`
Generate a structured pre-call meeting brief (agenda, discovery questions, context).

### `POST /api/leads/{lead_id}/copilot/nba`
Recommend the Next Best Action (channel, timing, action, compliance-aware rationale).

### `POST /api/leads/{lead_id}/copilot/email`
Consent-gated promotional email generator.
- **Request Body:** `{ "purpose": "Product Introduction & Discovery", "tone": "Professional & Consultative" }`
- **Hard Compliance Lock:** If `consent_status != "Opted-In"`, returns HTTP `200` with `blocked: true`, logs `PROMO_EMAIL_BLOCKED` (`status: "BLOCKED"`) in `audit_logs`, and creates a compliance notification:
```json
{
  "lead_id": 4,
  "blocked": true,
  "consent_status": "Opted-Out",
  "compliance_reason": "HARD COMPLIANCE LOCK: Promotional email drafting is blocked because consent_status is 'Opted-Out' (requires 'Opted-In').",
  "subject": null,
  "body": null,
  "ai_provider": "compliance-guardrail"
}
```

### `POST /api/copilot/chat`
Natural-language Pipeline Q&A assistant over live SQLite pipeline metrics.
- **Request Body:** `{ "question": "Which deals are stalled?", "role": "Sales Manager", "rep_id": null }`

---

## 5. ML Engine & Scoring Configuration

### `GET /api/ml/metrics`
Return `scikit-learn` evaluation telemetry (`accuracy`, `roc_auc`, `precision`, `recall`, `f1`, `training_samples`, `test_samples`, `feature_importances`).

### `POST /api/ml/retrain`
Retrain the `LogisticRegression` pipeline, rescore all leads, and log `ML_MODEL_RETRAINED`.

### `GET /api/config/scoring`
Retrieve active 7-factor lead scoring weights, 6-factor rep assignment weights, and `duplicate_threshold`.

### `PUT /api/config/scoring`
Persist updated weights/threshold, immediately rescore all leads in SQLite, and log `SCORING_CONFIG_UPDATED`.

---

## 6. Executive Analytics, Notifications & Audit Trail

### `GET /api/analytics/overview`
- **Query / Header:** `rep_id`, `x-user-role`
- **Response:** `{ "kpis": {...}, "funnel": [...], "territories": [...], "rep_workload": [...], "sources": [...], "stalled_deals": [...] }`

### `GET /api/notifications` & `POST /api/notifications/{notif_id}/read`
List the latest 50 notifications or mark one as read.

### `GET /api/audit-logs`
- **Query Params:** `status` (`ALLOWED`, `BLOCKED`, `INFO`), `limit` (`1..500`, default `100`)
- **Response:** Array of immutable audit entries ordered newest-first.
