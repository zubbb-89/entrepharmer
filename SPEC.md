# EntrePharmer — Master Engineering Specification
> Life Sciences & Pharmaceutical AI Lead Platform: AI-Powered Lead Qualification, Intelligent Assignment, and Opportunity Acceleration

You are an expert full-stack, ML, and AI engineer building **EntrePharmer** as a complete, end-to-end, bug-free working prototype for a 24-hour software-only hackathon. Every button, filter, chart, modal, and API route must work cleanly with **zero dead controls, zero broken stubs, and zero hardcoded secrets**.

---

## 1. BRANDING, COMPLIANCE, PRIVACY & RELIABILITY RULES
1. **Consistent Branding:** Name the application **EntrePharmer** everywhere—UI navbar/logo (with the clear subtitle *"Life Sciences & Pharmaceutical AI Lead Platform"*), browser page title, FastAPI Swagger title, SQLite database file (`entrepharmer.db`), disclaimer text, and `README.md`.
2. **Synthetic B2B Data Only:** Use 100% synthetic B2B Life Sciences & Pharma records (hospitals, clinics, diagnostic labs, pharmacies, distributors, research institutions, HCPs). Zero real patient data or real personal PII.
3. **Mandatory Non-Clinical Disclaimer:** Display a subtle, persistent footer across the app and in `README.md`:
   *"EntrePharmer is a B2B commercial CRM prototype powered by synthetic data. It is not a medical tool and is not a substitute for clinical advice."*
4. **Strict Secret Hygiene:** Create `.gitignore` first (ignoring `.env`, `.env.local`, `node_modules/`, `__pycache__/`, `.venv/`, `dist/`, `*.db`, `*.sqlite3`). Commit `.env.example` only—never real API keys, tokens, or passwords.
5. **Zero-Crash AI Resilience (3-Tier Fallback):**
   - Tier 1: Google Gemini API via official `google-genai` SDK (`GEMINI_API_KEY`, default `gemini-2.5-flash`).
   - Tier 2: Local Ollama endpoint if `OLLAMA_BASE_URL` is configured (e.g., `http://localhost:11434`, model `qwen2.5:7b`).
   - Tier 3: Rich, deterministic rule/NLP engine that returns realistic structured JSON, summaries, meeting briefs, Next Best Actions, and pipeline Q&A answers even completely offline.
   - **Rule:** GenAI endpoints must NEVER return HTTP 500 if Wi-Fi drops or an API key is absent.

---

## 2. TECH STACK & REPOSITORY STRUCTURE
- **Backend:** Python 3.10+, FastAPI, Uvicorn, SQLite (`sqlite3`), `scikit-learn`, `pandas`, `numpy`, `rapidfuzz`, `python-multipart`, `pydantic`, `pypdf`, `Pillow`, `google-genai`, `python-dotenv`, `httpx`.
- **Frontend:** React 18+, Vite, Tailwind CSS, `lucide-react`, `recharts`, `axios`.

```text
entrepharmer/
├── .gitignore
├── .env.example
├── README.md
├── SPEC.md
├── docs/
│   ├── ARCHITECTURE.md
│   └── API_DOCS.md
├── data/
│   └── historical_pharma_leads.csv       # Auto-generated 500-row synthetic ML training set
├── demo/
│   ├── sample_leads.csv                  # 6 leads (includes 1 intentional near-duplicate)
│   ├── sample_inquiry_bengaluru.txt      # Bengaluru Oncology Hospital inquiry for live demo
│   └── sample_conference_card.txt        # Medical conference contact text for live demo
├── backend/
│   ├── requirements.txt
│   ├── main.py                           # FastAPI app, CORS, startup seed & ML model load
│   ├── database.py                       # SQLite tables + 10 reps + 45 synthetic leads
│   ├── schemas.py                        # Pydantic models
│   ├── enrichment.py                     # Multimodal AI/NLP extraction + fuzzy deduplication
│   ├── ml_engine.py                      # Real scikit-learn model + XAI + configurable weights
│   ├── assignment.py                     # 6-factor Smart Rep Matcher + XAI assignment rationale
│   ├── genai_copilot.py                  # Summaries, briefs, NBA, consent-gated emails, Q&A chat
│   └── analytics.py                      # Executive KPIs, funnel, territories, rep workload, stalled
└── frontend/
    ├── package.json
    ├── vite.config.js
    └── src/
        ├── App.jsx                       # Sidebar, RBAC Switcher (Manager/Rep), Notification Bell
        ├── api/client.js                 # Axios client with baseURL from VITE_API_URL
        ├── components/
        │   ├── ScoreExplanationChart.jsx # Visual Explainable AI factor contribution bar chart
        │   ├── DuplicateModal.jsx        # Merge vs Override modal when duplicate detected
        │   ├── CopilotChatWidget.jsx     # Floating "Ask Pipeline Copilot" assistant
        │   └── NotificationDrawer.jsx    # Slide-out alerts for assignments/stalled/compliance
        └── pages/
            ├── Dashboard.jsx             # Module 5 & 6: Executive Management Dashboard
            ├── LeadCapture.jsx           # Module 1: Omnichannel Form + CSV + AI Card/Doc Parser
            ├── Pipeline.jsx              # Opportunity Funnel (Table + Kanban) & Stalled Alerts
            ├── LeadDetail.jsx            # Lead 360: XAI Score, Top-3 Rep Match, GenAI Copilot
            ├── Representatives.jsx       # Territory Matrix, Specialties & Workload Balancing
            ├── ScoringConfig.jsx         # Live Configurable Business Scoring & Assignment Weights
            └── ComplianceAudit.jsx       # Consent Registry, Promotional Blocks & Audit Trail
```

---

## 3. MODULE 1: OMNICHANNEL LEAD CAPTURE, ENRICHMENT & DEDUPLICATION
1. **Omnichannel Ingestion:**
   - **Web Form:** Structured lead entry (Organization Name, Contact Name, Role, Email, Phone, Territory/City, Segment, Therapeutic Area, Source Channel, Estimated Deal Value, Consent Status, Inquiry Notes).
   - **CSV Bulk Import:** Upload `.csv` files (`multipart/form-data`), parse rows, run duplicate detection per row, and return a batch summary (inserted, duplicates flagged, errors).
   - **Multimodal Business Card / Document AI Extractor (`POST /api/leads/extract`):** Accepts raw text, `.txt`, `.pdf` (via `pypdf`), or image files (`.png`, `.jpg`, `.jpeg`, `.webp` via `Pillow` / Gemini Vision), extracting structured lead fields using the 3-tier AI resilience engine (Gemini -> Ollama -> deterministic regex/keyword NLP).
2. **Fuzzy Duplicate Detection & Merge (`rapidfuzz`):**
   - Compare incoming leads against existing leads in SQLite using `rapidfuzz.fuzz.token_sort_ratio` on normalized `organization_name` + `contact_name` + exact/fuzzy `email` & `phone` matching.
   - If similarity >= `75` (configurable threshold) or exact email/phone match is found, flag `is_duplicate: true` with `matched_lead` details and similarity score.
   - **Merge Endpoint (`POST /api/leads/{id}/merge`):** Merges new inquiry notes, updates missing fields, increments interaction count, recalculates ML score, and logs `LEAD_MERGED` in `audit_logs`.
   - **Override:** User can force-create a new lead (`force_create=true`) when a near-duplicate is actually a distinct branch/department.

---

## 4. MODULE 2: REAL ML CONVERSION SCORING & EXPLAINABLE AI (XAI)
1. **Synthetic Training Dataset (`data/historical_pharma_leads.csv`):**
   - Auto-generated 500-row synthetic Life Sciences & Pharma B2B historical dataset if not already present on disk.
   - Features include: `segment`, `therapeutic_area`, `source_channel`, `estimated_value_lakhs`, `org_size_beds`, `urgency_score`, `engagement_score`, `decision_maker_level`, `consent_opted_in`, `days_since_inquiry`, and binary target `converted`.
2. **ML Model (`backend/ml_engine.py`):**
   - Trained at startup (or loaded) using `scikit-learn` (`Pipeline` with `StandardScaler` + `LogisticRegression` / `GradientBoostingClassifier`) on the 500-row dataset, exposing real evaluation metrics (`accuracy`, `roc_auc`, `precision`, `recall`, `f1`, `training_samples`, `feature_importances`) via `GET /api/ml/metrics`.
3. **7-Parameter Explainable AI (XAI) Scoring:**
   - Every lead receives a `conversion_score` (0–100), `priority_tier` (`Hot` >= 75, `Warm` 45–74, `Cold` < 45), and a 7-factor breakdown summing to the weighted score:
     1. `ml_propensity` (ML model predicted probability)
     2. `deal_value_fit` (Estimated deal value vs segment benchmark)
     3. `therapeutic_demand` (Strategic priority of Oncology, Cardiology, Biologics, Diagnostics, etc.)
     4. `decision_maker_authority` (C-Suite / Medical Director / Procurement Head / HOD)
     5. `engagement_urgency` (Inquiry urgency keywords, response velocity, touchpoints)
     6. `segment_fit` (Hospital, Diagnostic Lab, Pharmacy Chain, Distributor, Research Inst.)
     7. `compliance_readiness` (Opted-In consent & verified B2B contact completeness)
4. **Live Configurable Weights (`GET/PUT /api/config/scoring`):**
   - Managers can adjust both the 7 lead-scoring weights and the 6 rep-assignment weights in real time; updating weights immediately persists to SQLite and rescores active leads.

---

## 5. MODULE 3: 6-FACTOR SMART REP ASSIGNMENT & WORKLOAD BALANCING
1. **10 Seeded Life Sciences Representatives (`sales_reps`):**
   - Realistic Indian Life Sciences territories (Bengaluru, Mumbai, Delhi NCR, Hyderabad, Chennai, Pune, Kolkata, Ahmedabad) with specialties (Oncology, Cardiology, Diagnostics, Biologics, Hospital Procurement, Generics).
   - Includes **2 Bengaluru Oncology representatives at different workloads** (e.g., one near capacity and one with high headroom) to demonstrate live workload-aware Smart Rep Matching.
2. **6-Factor Smart Rep Matcher (`backend/assignment.py`):**
   - Evaluates all active reps for a lead across 6 weighted factors (0–100 each):
     1. `territory_proximity` (Exact city/region match vs adjacent hub)
     2. `therapeutic_specialty` (Match on Oncology, Cardiology, Diagnostics, etc.)
     3. `segment_expertise` (Experience with Hospitals, Labs, Pharmacies, Distributors)
     4. `workload_headroom` (Available capacity: `(max_capacity - active_leads) / max_capacity` + availability status)
     5. `prior_relationship` (Existing account/org familiarity or past touchpoints)
     6. `win_rate` (Historical conversion win rate)
   - Returns **Top 3 Recommended Reps** (`GET /api/leads/{id}/recommendations`) with per-factor scores, total match score, and human-readable XAI assignment rationale.
   - `POST /api/leads/{id}/assign` assigns the chosen rep, updates rep `active_leads` count, creates a notification, and logs `LEAD_ASSIGNED` in `audit_logs`.

---

## 6. MODULE 4: GENAI SALES COPILOT & HARD COMPLIANCE LOCK
1. **3-Tier Zero-Crash AI Engine (`backend/genai_copilot.py`):**
   - Tier 1: `google-genai` (`GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`).
   - Tier 2: Local Ollama (`OLLAMA_BASE_URL`, `OLLAMA_MODEL=qwen2.5:7b`) via `httpx`.
   - Tier 3: Deterministic NLP/Rule Engine (always available offline; never raises HTTP 500).
   - Every response includes `ai_provider` (`gemini`, `ollama`, or `offline-nlp`) so the UI can display provenance transparently.
2. **Copilot Capabilities:**
   - **Lead Summary & Qualification Brief (`POST /api/leads/{id}/copilot/summary`):** Concise executive summary, key pain points, and buying signals.
   - **Pre-Call Meeting Brief (`POST /api/leads/{id}/copilot/brief`):** Agenda, discovery questions, objection handlers, and regulatory talking points.
   - **Next Best Action (`POST /api/leads/{id}/copilot/nba`):** Prioritized action plan with channel, timing, and rationale.
   - **Consent-Gated Email Draft (`POST /api/leads/{id}/copilot/email`):**
     - **HARD COMPLIANCE LOCK:** Whenever `lead.consent_status != "Opted-In"` (e.g., `Pending`, `Opted-Out`, `Transactional-Only`), promotional email drafting is **strictly blocked**.
     - Returns `HTTP 200` with `blocked: true`, `compliance_reason`, and **logs `PROMO_EMAIL_BLOCKED` (status `BLOCKED`) in `audit_logs`** and creates a compliance notification.
     - When `consent_status == "Opted-In"`, generates a tailored B2B pharma email draft and logs `PROMO_EMAIL_GENERATED` (`ALLOWED`).
   - **Pipeline Q&A Chat (`POST /api/copilot/chat`):** Natural-language Q&A over live SQLite pipeline metrics, stalled deals, top leads, and rep capacity.

---

## 7. MODULES 5 & 6: EXECUTIVE ANALYTICS, RBAC, NOTIFICATIONS & AUDIT TRAIL
1. **Executive Analytics (`backend/analytics.py`):**
   - `GET /api/analytics/overview`: Total leads, pipeline value (INR Lakhs), weighted conversion probability, average conversion score, overall conversion rate, stalled deals count (`days_in_stage >= 10`), and compliance opt-in rate.
   - Funnel breakdown by stage (`New`, `Qualified`, `Proposal`, `Negotiation`, `Closed Won`, `Closed Lost`).
   - Territory performance (lead count, pipeline value, avg score by city/region).
   - Rep workload vs capacity (`active_leads` vs `max_capacity`, utilization %).
   - Source channel effectiveness (Web Form, Conference, Referral, Partner, Email Inquiry, Cold Outreach).
   - Stalled deals list (`days_in_stage >= 10` and not closed).
2. **RBAC & Notifications:**
   - Role header/switcher (`Sales Manager` vs `Sales Representative`) supporting manager-wide visibility vs rep-scoped views.
   - Persistent `notifications` table (`GET /api/notifications`, `POST /api/notifications/{id}/read`) for new assignments, stalled deal alerts, and compliance blocks.
3. **Immutable Audit Trail (`GET /api/audit-logs`):**
   - Append-only `audit_logs` table recording `timestamp`, `actor_role`, `action`, `entity_type`, `entity_id`, `status` (`ALLOWED`, `BLOCKED`, `INFO`), and `details`.

---

## 8. SQLITE SCHEMA & CORE API ENDPOINTS
- **SQLite Database:** `entrepharmer.db`
  - Tables: `sales_reps`, `leads`, `scoring_config`, `audit_logs`, `notifications`
- **Core API Routes:**
  - `GET /health`
  - `GET /api/leads`, `POST /api/leads`, `GET /api/leads/{id}`, `PATCH /api/leads/{id}`
  - `POST /api/leads/extract`, `POST /api/leads/import-csv`, `POST /api/leads/{id}/merge`
  - `GET /api/leads/{id}/recommendations`, `POST /api/leads/{id}/assign`
  - `POST /api/leads/{id}/copilot/summary`, `POST /api/leads/{id}/copilot/brief`, `POST /api/leads/{id}/copilot/nba`, `POST /api/leads/{id}/copilot/email`
  - `POST /api/copilot/chat`
  - `GET /api/reps`, `PATCH /api/reps/{id}`
  - `GET /api/ml/metrics`, `POST /api/ml/retrain`
  - `GET /api/config/scoring`, `PUT /api/config/scoring`
  - `GET /api/analytics/overview`
  - `GET /api/notifications`, `POST /api/notifications/{id}/read`
  - `GET /api/audit-logs`
