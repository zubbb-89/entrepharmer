# EntrePharmer — Life Sciences & Pharmaceutical AI Lead Platform

> **AI-Powered Lead Qualification, Intelligent Assignment, and Opportunity Acceleration**

EntrePharmer is an end-to-end B2B commercial CRM and AI lead intelligence prototype purpose-built for **Life Sciences, Pharmaceutical, Diagnostics, and MedTech commercial teams**. It unifies omnichannel lead intake, fuzzy deduplication, real `scikit-learn` conversion scoring with Explainable AI (XAI), workload-aware 6-factor sales rep matching, a consent-gated GenAI Sales Copilot, and executive pipeline analytics with role-based access control (RBAC) and an immutable audit trail.

> **Mandatory Non-Clinical Disclaimer:**  
> *EntrePharmer is a B2B commercial CRM prototype powered by synthetic data. It is not a medical tool and is not a substitute for clinical advice.*

---

## Problem Statement Alignment

Life Sciences commercial teams struggle with fragmented inquiries (web forms, medical conferences, PDFs, business cards, spreadsheets), duplicate hospital/clinic accounts, opaque lead prioritization, uneven territory workload distribution, stalled high-value evaluations, and strict regulatory compliance requirements around promotional outreach.

**EntrePharmer solves this end-to-end by providing:**
1. **Zero-friction omnichannel capture** with multimodal AI/NLP extraction and instant duplicate detection/merging.
2. **Transparent ML qualification** combining a trained `scikit-learn` classifier with a 7-parameter Explainable AI breakdown and live manager weight tuning.
3. **Workload-aware intelligent routing** across 6 weighted factors so hot hospital/lab leads go to the right specialist with open capacity.
4. **Hard compliance guardrails** that enforce consent verification before any promotional email can be drafted, backed by an immutable audit trail.
5. **Zero-crash 3-tier AI resilience** (Google Gemini -> Local Ollama -> Deterministic Offline NLP) so demos and field teams never experience HTTP 500 outages.

---

## System Architecture

```mermaid
flowchart LR
    UI["React 19 + Vite + Tailwind UI\n(7 Pages + Copilot + RBAC Switcher)"] -->|Axios + x-user-role| API["FastAPI REST API\n(uvicorn :8000)"]
    API --> M1["enrichment.py\nMultimodal Extract + RapidFuzz Dedup"]
    API --> M2["ml_engine.py\nscikit-learn Pipeline + 7-Factor XAI"]
    API --> M3["assignment.py\n6-Factor Smart Rep Matcher"]
    API --> M4["genai_copilot.py\n3-Tier AI + Hard Consent Lock"]
    API --> M5["analytics.py\nKPIs, Funnel, Stalled Deals"]
    M1 & M2 & M3 & M4 & M5 --> DB[("SQLite: entrepharmer.db\nsales_reps, leads, scoring_config,\naudit_logs, notifications")]
    M2 -.-> CSV["data/historical_pharma_leads.csv\n(500 Synthetic Training Rows)"]
    M4 -->|Tier 1| GEM["Google Gemini API\n(google-genai)"]
    M4 -->|Tier 2| OLL["Local Ollama\n(qwen2.5:7b)"]
    M4 -->|Tier 3| NLP["Deterministic Offline NLP Engine"]
```

---

## Core Modules (All 6 Implemented End-to-End)

### Module 1: Omnichannel Lead Capture, AI Extraction & Fuzzy Deduplication
- **3 Intake Workflows:** Structured Web/Field Lead Form, Bulk CSV Upload (`POST /api/leads/import-csv`) with row-level duplicate summary, and Multimodal Business Card / Document AI Extractor (`POST /api/leads/extract`) supporting raw text, `.txt`, `.pdf` (`pypdf`), and images (`.png`, `.jpg`, `.jpeg`, `.webp` via `Pillow` + Gemini Vision).
- **RapidFuzz Deduplication & Merge:** Uses `token_sort_ratio` plus exact email/phone matching against SQLite. Flags matches above the configurable threshold (default `75%`) in a side-by-side `DuplicateModal` allowing **Merge & Enrich Existing Lead** (`POST /api/leads/{id}/merge`) or **Create Separate Lead** (`force_create=true`).

### Module 2: Real ML Conversion Scoring & Explainable AI (XAI)
- **Trained `scikit-learn` Pipeline:** Auto-generates `data/historical_pharma_leads.csv` (500 synthetic Life Sciences leads) and trains `StandardScaler + LogisticRegression`, exposing live `accuracy`, `roc_auc`, `precision`, `recall`, `f1`, and `feature_importances` via `GET /api/ml/metrics`.
- **7-Parameter XAI Breakdown:** Every lead receives a `conversion_score` (`0–100`), `priority_tier` (`Hot >= 75`, `Warm 45–74`, `Cold < 45`), and interactive horizontal bar chart (`ScoreExplanationChart`) explaining:
  1. `ml_propensity`
  2. `deal_value_fit`
  3. `therapeutic_demand`
  4. `decision_maker_authority`
  5. `engagement_urgency`
  6. `segment_fit`
  7. `compliance_readiness`
- **Live Weight Tuning:** Managers can adjust weights in real time (`PUT /api/config/scoring`) and immediately rescore all pipeline leads.

### Module 3: 6-Factor Smart Rep Assignment & Workload Balancing
- Evaluates 10 seeded Indian Life Sciences sales reps across `territory_proximity`, `therapeutic_specialty`, `segment_expertise`, `workload_headroom`, `prior_relationship`, and `win_rate`.
- Returns Top-3 recommendations (`GET /api/leads/{id}/recommendations`) with per-factor breakdowns and human-readable rationale (e.g., routing Bengaluru Oncology leads to `Dr. Kavitha Rao` at `4/12` capacity ahead of `Rohan Deshmukh` at `11/12` `Busy`).

### Module 4: Consent-Gated GenAI Sales Copilot & Hard Compliance Lock
- **3-Tier Zero-Crash Engine:** Automatically cascades from **Google Gemini (`gemini-2.5-flash`)** -> **Local Ollama** -> **Offline Deterministic NLP** with transparent `ai_provider` tagging.
- **Capabilities:** Lead Summary, Pre-Call Meeting Brief, Next Best Action, Floating Pipeline Q&A Copilot Chat, and Email Drafts.
- **Hard Compliance Lock:** Promotional email generation (`POST /api/leads/{id}/copilot/email`) is strictly blocked whenever `consent_status != "Opted-In"`, returning a clear compliance banner, writing `PROMO_EMAIL_BLOCKED` (`status: "BLOCKED"`) to `audit_logs`, and raising an alert in `notifications`.

### Module 5: Opportunity Pipeline & Stalled Deal Detection
- Dual **Searchable/Filterable Table** and **Stage Kanban Board** (`New` -> `Qualified` -> `Assigned` -> `Proposal` -> `Negotiation` -> `Closed Won` / `Closed Lost`).
- Automatically highlights **Stalled Risk** opportunities (`days_in_stage >= 10` and not closed) and supports instant stage progression on Lead 360.

### Module 6: Executive Analytics, RBAC, Notifications & Audit Trail
- **Executive Dashboard:** KPIs (Total Leads, Qualified Rate, Expected Pipeline Value in INR Lakhs, Conversion Forecast, Avg Assignment Time, Stalled Deals), ML Telemetry Badge, 4 Recharts visualizations (Lead Funnel, Territory Performance, Rep Workload vs Capacity, Source Effectiveness), and **"Run Stalled Opportunity Check"**.
- **RBAC Switcher:** Toggle seamlessly between `Sales Manager` (full visibility, assignment, weight tuning, ML retraining) and `Sales Representative` (rep-scoped leads & analytics, read-only weights/capacity).
- **Notifications & Immutable Audit Trail:** Real-time `NotificationDrawer` and filterable `ComplianceAudit` ledger (`COMPLIANT`/`ALLOWED`, `BLOCKED`, `WARNING`/`INFO`).

---

## Repository Structure

```text
entrepharmer/
├── .gitignore
├── .env.example
├── README.md
├── SPEC.md
├── demo/
│   ├── sample_inquiry_bengaluru.txt      # Hospital inquiry for AI Extractor & Rep Match demo
│   ├── sample_conference_card.txt        # Unstructured conference badge text
│   └── sample_leads.csv                  # 6 leads (row 1 = intentional Bengaluru duplicate)
├── docs/
│   ├── API_DOCS.md                       # Full REST API documentation
│   ├── SCHEMA.md                         # SQLite schema & seed data reference
│   └── screenshots/                      # Judging & walkthrough screenshots folder
├── data/
│   └── historical_pharma_leads.csv       # Auto-generated 500-row synthetic ML training dataset
├── backend/
│   ├── requirements.txt
│   ├── main.py                           # FastAPI entry point, CORS, routes, startup lifespan
│   ├── database.py                       # SQLite schema + 10 reps + 45 synthetic leads
│   ├── schemas.py                        # Pydantic v2 models
│   ├── enrichment.py                     # Multimodal extractor + RapidFuzz deduplication/merge
│   ├── ml_engine.py                      # scikit-learn LogisticRegression + 7-factor XAI
│   ├── assignment.py                     # 6-factor Smart Rep Matcher + workload updates
│   ├── genai_copilot.py                  # 3-tier AI copilot + Hard Compliance Lock
│   └── analytics.py                      # KPIs, funnel, territories, rep workload, stalled deals
└── frontend/
    ├── package.json
    ├── vite.config.js
    └── src/
        ├── App.jsx                       # Enterprise shell, RBAC Switcher, Notification Bell
        ├── api/client.js                 # Axios client configured via VITE_API_URL
        ├── components/                   # ScoreExplanationChart, DuplicateModal, CopilotChatWidget, NotificationDrawer
        └── pages/                        # Dashboard, LeadCapture, Pipeline, LeadDetail, Representatives, ScoringConfig, ComplianceAudit
```

---

## Local Windows Setup & Run Commands

### Prerequisites
- **Python 3.10+** (verified on Python 3.14)
- **Node.js 18+ & npm**

### 1. Configure Environment (`.env`)
Copy `.env.example` to `.env` in the repository root (optional — the platform runs cleanly offline even with `GEMINI_API_KEY=` left blank):
```powershell
Copy-Item .env.example .env
```
Environment variables in `.env.example`:
- `GEMINI_API_KEY=` *(optional; leave empty to use offline deterministic NLP fallback, or add your Gemini API key)*
- `GEMINI_MODEL=gemini-2.5-flash`
- `OLLAMA_BASE_URL=` *(optional local LLM endpoint, e.g. `http://localhost:11434`)*
- `OLLAMA_MODEL=qwen2.5:7b`
- `DATABASE_PATH=entrepharmer.db`
- `CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173`
- `VITE_API_URL=http://localhost:8000`

### 2. Start the Backend (Terminal 1 — PowerShell)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
- Backend API: `http://127.0.0.1:8000`
- Interactive Swagger Docs: `http://127.0.0.1:8000/docs`

### 3. Start the Frontend (Terminal 2 — PowerShell)
```powershell
cd frontend
npm install
npm run dev
```
- Frontend App: `http://localhost:5173`

---

## Screenshots & Demo Walkthrough

> Capture screenshots during live judging into `docs/screenshots/` (see [docs/screenshots/.gitkeep](docs/screenshots/.gitkeep)).

### 4-Minute Live Judge Demo Script (Using `demo/` Assets)
1. **Executive Overview (`/`)**: Inspect the 6 KPI cards, `scikit-learn` model accuracy/ROC-AUC badge, 4 pipeline visualizations, and click **Run Stalled Opportunity Check**.
2. **AI Lead Extraction & Smart Routing (`/capture` -> AI Extractor)**: Paste or upload [`demo/sample_inquiry_bengaluru.txt`](demo/sample_inquiry_bengaluru.txt), click **Extract Lead Fields with AI**, create the lead, open its **Lead 360** page, view the **XAI Score Breakdown**, and open **Rep Match** to observe **Dr. Kavitha Rao** (`4/12`, `Available`) recommended #1 ahead of **Rohan Deshmukh** (`11/12`, `Busy`).
3. **Conference Card & Fuzzy Deduplication (`/capture` -> CSV Import)**: Upload [`demo/sample_leads.csv`](demo/sample_leads.csv) (or test [`demo/sample_conference_card.txt`](demo/sample_conference_card.txt)). Observe Row 1 (`Apex Oncology Institute Bengaluru`) automatically flagged as a duplicate of seeded `Apex Oncology Institute`, and click **Resolve** to inspect `DuplicateModal` (`Merge & Enrich` vs `Create Separate`).
4. **Hard Compliance Lock (`/leads/:id` -> Copilot & `/compliance`)**: Switch any lead's consent status to `Opted-Out` and attempt **Draft Email**. Observe the red **COMPLIANCE LOCK** block and verify the newly recorded `PROMO_EMAIL_BLOCKED` (`BLOCKED`) entry inside **Compliance & Audit**.
5. **Live Weight Tuning & RBAC (`/scoring` + Top Bar Switcher)**: Adjust qualification weights and click **Save Weights & Recalculate All Leads**, then switch the top-bar role to **Sales Representative** to verify scoped pipeline visibility and read-only governance protection.

---

## Documentation Index
- **[`docs/SCHEMA.md`](docs/SCHEMA.md)** — Complete SQLite schema, ER diagram, and synthetic seed structure.
- **[`docs/API_DOCS.md`](docs/API_DOCS.md)** — Full REST endpoint reference with JSON payloads.
- **[`SPEC.md`](SPEC.md)** — Master engineering specification.

---

## Attributions, Synthetic Data & Compliance Disclosures

- **100% Synthetic B2B Data:** All organizations, hospital profiles, HCP/stakeholder names, emails, phone numbers, sales representatives, and historical conversion records (`entrepharmer.db` & `data/historical_pharma_leads.csv`) are **100% synthetically generated** for this hackathon prototype. Zero real patient records, clinical data, or personal PII are used.
- **Non-Clinical Disclaimer:** *EntrePharmer is a B2B commercial CRM prototype powered by synthetic data. It is not a medical tool and is not a substitute for clinical advice.*
- **Open-Source Frameworks & Libraries:**
  - Backend: [FastAPI](https://fastapi.tiangolo.com/), [Uvicorn](https://www.uvicorn.org/), [scikit-learn](https://scikit-learn.org/), [pandas](https://pandas.pydata.org/), [NumPy](https://numpy.org/), [RapidFuzz](https://github.com/rapidfuzz/RapidFuzz), [Pydantic](https://docs.pydantic.dev/), [pypdf](https://pypdf.readthedocs.io/), [Pillow](https://python-pillow.org/), [httpx](https://www.python-httpx.org/).
  - Frontend: [React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [Recharts](https://recharts.org/), [Lucide Icons](https://lucide.dev/), [Axios](https://axios-http.com/).
- **AI Platforms & Developer Tooling:**
  - **Google Antigravity** (agentic engineering workflow and prototyping assistance).
  - **Google Gemini API (`google-genai`)** for Tier-1 multimodal extraction and copilot generation, paired with optional local **Ollama** and an offline deterministic NLP engine.
