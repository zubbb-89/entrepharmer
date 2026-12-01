import csv
import io
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import Body, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from analytics import get_analytics_overview
from assignment import (
    RepUnavailableError,
    assign_rep_to_lead,
    auto_assign_priority_leads,
    handle_reps_on_leave,
    rebalance_overloaded_territories,
    recommend_reps_for_lead,
)
from compliance import (
    compute_suppression_until,
    fix_ucpmp_violations,
    is_dpdp_suppressed,
    scan_promotional_text,
)
from database import (
    TERRITORY_REGION_MAP,
    create_notification,
    get_connection,
    init_db,
    log_audit,
    seed_database,
    utc_now,
)
from enrichment import detect_duplicate, extract_lead_from_input, merge_lead
from genai_copilot import (
    answer_pipeline_question,
    generate_email_draft,
    generate_lead_summary,
    generate_meeting_brief,
    generate_next_best_action,
    load_backend_env,
)
from ml_engine import get_scoring_weights, ml_engine, rescore_all_leads
from security import (
    ai_rate_limiter,
    inspect_llm_input,
    sanitize_csv_cell,
    strip_html_tags,
    validate_upload_file,
    verify_audit_chain,
)
from schemas import (
    AssignRepRequest,
    AutoAssignPriorityRequest,
    ComplianceScanRequest,
    CopilotChatRequest,
    EmailDraftRequest,
    ExtractTextRequest,
    HandleLeaveRequest,
    LeadCreate,
    LeadMergeRequest,
    LeadUpdate,
    RebalanceRequest,
    RepUpdateRequest,
    ScoringConfigUpdate,
)

load_backend_env()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    seed_database()
    conn = get_connection()
    try:
        rescore_all_leads(conn)
    finally:
        conn.close()
    yield


app = FastAPI(
    title="EntrePharmer — Life Sciences & Pharmaceutical AI Lead Platform",
    description="AI-Powered Lead Qualification, Intelligent Assignment, and Opportunity Acceleration",
    version="1.0.0",
    lifespan=lifespan,
)


def _is_ai_rate_limited_route(method: str, path: str) -> bool:
    if method != "POST":
        return False
    if path in ("/api/leads/extract", "/api/copilot/chat", "/api/compliance/scan-text"):
        return True
    return path.startswith("/api/leads/") and (
        "/copilot/" in path or path.endswith("/draft-email")
    )


def _attach_security_headers(response) -> None:
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"


@app.middleware("http")
async def security_and_rate_limit_middleware(request: Request, call_next):
    rl_headers: Dict[str, str] = {}
    if _is_ai_rate_limited_route(request.method, request.url.path):
        client_ip = request.client.host if request.client else "unknown"
        allowed, remaining, retry_after = ai_rate_limiter.check(client_ip)
        rl_headers = {
            "X-RateLimit-Limit": str(ai_rate_limiter.max_requests),
            "X-RateLimit-Remaining": str(remaining),
        }
        if not allowed:
            rl_headers["Retry-After"] = str(retry_after)
            resp = JSONResponse(
                status_code=429,
                content={
                    "detail": (
                        f"Rate limit exceeded ({ai_rate_limiter.max_requests} AI requests per "
                        f"{ai_rate_limiter.window_seconds}s). Please wait {retry_after}s before retrying."
                    )
                },
                headers=rl_headers,
            )
            _attach_security_headers(resp)
            return resp

    response = await call_next(request)
    for k, v in rl_headers.items():
        response.headers[k] = v
    _attach_security_headers(response)
    return response


cors_raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
origins = [o.strip() for o in cors_raw.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _enforce_manager_role(conn, actor_role: str, action: str, entity_type: str, entity_id: Optional[int] = None) -> None:
    role_clean = (actor_role or "Sales Manager").strip()
    if role_clean.lower() != "sales manager":
        log_audit(
            conn,
            role_clean,
            "RBAC_VIOLATION_BLOCKED",
            entity_type,
            entity_id,
            "BLOCKED",
            f"Denied {action}: role '{role_clean}' lacks Sales Manager privileges.",
        )
        conn.commit()
        raise HTTPException(
            status_code=403,
            detail=f"RBAC Forbidden: '{role_clean}' cannot perform {action}. Sales Manager role required.",
        )


def _format_lead(row) -> Dict[str, Any]:
    d = dict(row)
    try:
        d["score_breakdown"] = json.loads(d.get("score_breakdown") or "{}")
    except Exception:
        d["score_breakdown"] = {}
    return d


def _format_rep(row) -> Dict[str, Any]:
    d = dict(row)
    for col in ("therapeutic_specialties", "segment_expertise", "familiar_accounts"):
        try:
            d[col] = json.loads(d.get(col) or "[]")
        except Exception:
            d[col] = []
    return d


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "EntrePharmer",
        "subtitle": "Life Sciences & Pharmaceutical AI Lead Platform",
        "ml_model_ready": ml_engine.pipeline is not None,
    }


@app.get("/api/leads")
def list_leads(
    stage: Optional[str] = None,
    territory: Optional[str] = None,
    priority_tier: Optional[str] = None,
    consent_status: Optional[str] = None,
    rep_id: Optional[int] = None,
    stalled_only: bool = False,
    search: Optional[str] = None,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        query = """
            SELECT l.*, r.name AS assigned_rep_name, r.availability_status AS assigned_rep_status
            FROM leads l
            LEFT JOIN sales_reps r ON l.assigned_rep_id = r.id
            WHERE 1=1
        """
        params: List[Any] = []
        if x_user_role == "Sales Representative" and rep_id is not None:
            query += " AND l.assigned_rep_id = ?"
            params.append(rep_id)
        elif rep_id is not None:
            query += " AND l.assigned_rep_id = ?"
            params.append(rep_id)

        if stage:
            query += " AND l.stage = ?"
            params.append(stage)
        if territory:
            query += " AND l.territory = ?"
            params.append(territory)
        if priority_tier:
            query += " AND l.priority_tier = ?"
            params.append(priority_tier)
        if consent_status:
            query += " AND l.consent_status = ?"
            params.append(consent_status)
        if stalled_only:
            query += " AND l.days_in_stage >= 10 AND l.stage NOT IN ('Closed Won', 'Closed Lost')"
        if search:
            query += " AND (LOWER(l.organization_name) LIKE ? OR LOWER(l.contact_name) LIKE ? OR LOWER(l.therapeutic_area) LIKE ?)"
            like = f"%{search.lower()}%"
            params.extend([like, like, like])

        query += " ORDER BY l.conversion_score DESC, l.id DESC"
        rows = conn.execute(query, params).fetchall()
        return [_format_lead(r) for r in rows]
    finally:
        conn.close()


@app.post("/api/leads")
def create_lead(
    payload: LeadCreate,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        lead_dict = payload.model_dump()
        for str_key in ("organization_name", "contact_name", "contact_role", "email", "phone", "inquiry_notes"):
            if str_key in lead_dict and isinstance(lead_dict[str_key], str):
                lead_dict[str_key] = strip_html_tags(lead_dict[str_key])
        if not payload.force_create:
            dup = detect_duplicate(conn, lead_dict)
            if dup["is_duplicate"]:
                return {
                    "created": False,
                    "duplicate_detected": True,
                    "similarity_score": dup["similarity_score"],
                    "match_reason": dup["match_reason"],
                    "matched_lead": _format_lead(dup["matched_lead"]),
                }

        region = lead_dict.get("region") or TERRITORY_REGION_MAP.get(lead_dict["territory"], "South")
        lead_dict["region"] = region
        weights = get_scoring_weights(conn)
        score, prob, tier, breakdown = ml_engine.score_lead(lead_dict, weights)
        now = utc_now()
        sup_until = compute_suppression_until(90) if lead_dict["consent_status"] == "Opted-Out" else ""

        cur = conn.execute(
            """
            INSERT INTO leads (
                organization_name, contact_name, contact_role, email, phone,
                territory, region, segment, therapeutic_area, source_channel,
                estimated_value_lakhs, org_size_beds, urgency_score, engagement_score,
                decision_maker_level, consent_status, suppression_until, stage, days_in_stage,
                inquiry_notes, conversion_score, ml_probability, priority_tier,
                score_breakdown, assigned_rep_id, assignment_rationale,
                interaction_count, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '', 1, ?, ?)
            """,
            (
                lead_dict["organization_name"],
                lead_dict["contact_name"],
                lead_dict["contact_role"],
                lead_dict["email"],
                lead_dict["phone"],
                lead_dict["territory"],
                region,
                lead_dict["segment"],
                lead_dict["therapeutic_area"],
                lead_dict["source_channel"],
                lead_dict["estimated_value_lakhs"],
                lead_dict["org_size_beds"],
                lead_dict["urgency_score"],
                lead_dict["engagement_score"],
                lead_dict["decision_maker_level"],
                lead_dict["consent_status"],
                sup_until,
                lead_dict["stage"],
                lead_dict["days_in_stage"],
                lead_dict["inquiry_notes"],
                score,
                prob,
                tier,
                json.dumps(breakdown),
                now,
                now,
            ),
        )
        lead_id = cur.lastrowid
        log_audit(
            conn,
            x_user_role,
            "LEAD_CREATED",
            "lead",
            lead_id,
            "ALLOWED",
            f"Created lead {payload.organization_name} ({payload.territory}, {payload.therapeutic_area}, score={score}).",
        )
        create_notification(
            conn,
            "New Lead Captured",
            f"{payload.organization_name} ({tier} — {score}/100) added to pipeline.",
            "system",
            lead_id,
        )
        conn.commit()
        row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
        return {"created": True, "duplicate_detected": False, "lead": _format_lead(row)}
    finally:
        conn.close()


@app.post("/api/leads/extract")
async def extract_lead(
    request: Request,
    file: Optional[UploadFile] = File(default=None),
    raw_text: str = Form(default=""),
    x_user_role: str = Header(default="Sales Manager"),
):
    content_type = request.headers.get("content-type", "")
    if "application/json" in content_type:
        body = await request.json()
        parsed = ExtractTextRequest(**body)
        result = extract_lead_from_input(raw_text=parsed.raw_text)
    else:
        file_bytes = await file.read() if file is not None else None
        if file is not None:
            try:
                validate_upload_file(file.filename, file.content_type, file_bytes, kind="extract")
            except ValueError as exc:
                msg = str(exc)
                status_code = 413 if "exceeds maximum" in msg else 400
                raise HTTPException(status_code=status_code, detail=msg)
        result = extract_lead_from_input(
            raw_text=raw_text,
            file_bytes=file_bytes,
            filename=file.filename if file else None,
            content_type=file.content_type if file else None,
        )

    conn = get_connection()
    try:
        if result.get("blocked"):
            log_audit(
                conn,
                x_user_role,
                "SECURITY_BLOCKED",
                "lead_extract",
                None,
                "BLOCKED",
                f"Firewall blocked /api/leads/extract ({result.get('category')}): {result.get('reason')}",
            )
            conn.commit()
            return result

        if result.get("redacted_pii"):
            log_audit(
                conn,
                x_user_role,
                "PII_REDACTED",
                "lead_extract",
                None,
                "INFO",
                f"Redacted PII categories {result['redacted_pii']} before LLM extraction.",
            )

        org = (result.get("extracted") or {}).get("organization_name", "Unknown Org")
        log_audit(
            conn,
            x_user_role,
            "LEAD_EXTRACT",
            "lead",
            None,
            "ALLOWED",
            f"Extracted B2B lead '{org}' via provider={result.get('provider')}.",
        )
        conn.commit()
    finally:
        conn.close()
    return result


@app.post("/api/leads/import-csv")
async def import_leads_csv(
    file: UploadFile = File(...),
    x_user_role: str = Header(default="Sales Manager"),
):
    raw = await file.read()
    try:
        validate_upload_file(file.filename, file.content_type, raw, kind="csv")
    except ValueError as exc:
        msg = str(exc)
        status_code = 413 if "exceeds maximum" in msg else 400
        raise HTTPException(status_code=status_code, detail=msg)

    text = raw.decode("utf-8-sig", errors="ignore")
    reader = csv.DictReader(io.StringIO(text))

    conn = get_connection()
    inserted: List[Dict[str, Any]] = []
    duplicates: List[Dict[str, Any]] = []
    errors: List[str] = []

    try:
        weights = get_scoring_weights(conn)
        now = utc_now()
        for idx, row in enumerate(reader, start=1):
            org = sanitize_csv_cell(row.get("organization_name"))
            contact = sanitize_csv_cell(row.get("contact_name"))
            if not org or not contact:
                errors.append(f"Row {idx}: missing organization_name or contact_name")
                continue

            territory = sanitize_csv_cell(row.get("territory") or "Bengaluru") or "Bengaluru"
            try:
                est_val = float(row.get("estimated_value_lakhs") or 35.0)
                beds = int(float(row.get("org_size_beds") or 200))
                urg = float(row.get("urgency_score") or 0.65)
                eng = float(row.get("engagement_score") or 0.65)
                dm = int(float(row.get("decision_maker_level") or 2))
            except ValueError:
                errors.append(f"Row {idx}: invalid numeric field value (possible formula or malformed number)")
                continue

            lead_dict = {
                "organization_name": org,
                "contact_name": contact,
                "contact_role": sanitize_csv_cell(row.get("contact_role") or "Procurement Head") or "Procurement Head",
                "email": sanitize_csv_cell(row.get("email")),
                "phone": sanitize_csv_cell(row.get("phone")),
                "territory": territory,
                "region": TERRITORY_REGION_MAP.get(territory, "South"),
                "segment": sanitize_csv_cell(row.get("segment") or "Hospital") or "Hospital",
                "therapeutic_area": sanitize_csv_cell(row.get("therapeutic_area") or "Oncology") or "Oncology",
                "source_channel": sanitize_csv_cell(row.get("source_channel") or "CSV Import") or "CSV Import",
                "estimated_value_lakhs": est_val,
                "org_size_beds": beds,
                "urgency_score": urg,
                "engagement_score": eng,
                "decision_maker_level": dm,
                "consent_status": sanitize_csv_cell(row.get("consent_status") or "Pending") or "Pending",
                "stage": "New",
                "days_in_stage": 1,
                "inquiry_notes": sanitize_csv_cell(row.get("inquiry_notes")),
            }

            dup = detect_duplicate(conn, lead_dict)
            if dup["is_duplicate"]:
                duplicates.append(
                    {
                        "row": idx,
                        "incoming": lead_dict,
                        "similarity_score": dup["similarity_score"],
                        "match_reason": dup["match_reason"],
                        "matched_lead": _format_lead(dup["matched_lead"]),
                    }
                )
                continue

            score, prob, tier, breakdown = ml_engine.score_lead(lead_dict, weights)
            cur = conn.execute(
                """
                INSERT INTO leads (
                    organization_name, contact_name, contact_role, email, phone,
                    territory, region, segment, therapeutic_area, source_channel,
                    estimated_value_lakhs, org_size_beds, urgency_score, engagement_score,
                    decision_maker_level, consent_status, stage, days_in_stage,
                    inquiry_notes, conversion_score, ml_probability, priority_tier,
                    score_breakdown, assigned_rep_id, assignment_rationale,
                    interaction_count, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '', 1, ?, ?)
                """,
                (
                    lead_dict["organization_name"],
                    lead_dict["contact_name"],
                    lead_dict["contact_role"],
                    lead_dict["email"],
                    lead_dict["phone"],
                    lead_dict["territory"],
                    lead_dict["region"],
                    lead_dict["segment"],
                    lead_dict["therapeutic_area"],
                    lead_dict["source_channel"],
                    lead_dict["estimated_value_lakhs"],
                    lead_dict["org_size_beds"],
                    lead_dict["urgency_score"],
                    lead_dict["engagement_score"],
                    lead_dict["decision_maker_level"],
                    lead_dict["consent_status"],
                    lead_dict["stage"],
                    lead_dict["days_in_stage"],
                    lead_dict["inquiry_notes"],
                    score,
                    prob,
                    tier,
                    json.dumps(breakdown),
                    now,
                    now,
                ),
            )
            inserted_row = conn.execute("SELECT * FROM leads WHERE id = ?", (cur.lastrowid,)).fetchone()
            inserted.append(_format_lead(inserted_row))

        log_audit(
            conn,
            x_user_role,
            "CSV_BULK_IMPORT",
            "lead",
            None,
            "ALLOWED",
            f"CSV import: {len(inserted)} inserted, {len(duplicates)} duplicates flagged, {len(errors)} errors.",
        )
        conn.commit()
        return {
            "inserted_count": len(inserted),
            "duplicate_count": len(duplicates),
            "error_count": len(errors),
            "inserted": inserted,
            "duplicates": duplicates,
            "errors": errors,
        }
    finally:
        conn.close()


@app.post("/api/leads/auto-assign-priority")
def auto_assign_priority_endpoint(
    payload: AutoAssignPriorityRequest,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        return auto_assign_priority_leads(
            conn,
            priority_tiers=payload.priority_tiers,
            min_score=payload.min_score,
            dry_run=payload.dry_run,
            actor_role=x_user_role,
        )
    finally:
        conn.close()


@app.get("/api/leads/{lead_id}")
def get_lead(lead_id: int):
    conn = get_connection()
    try:
        row = conn.execute(
            """
            SELECT l.*, r.name AS assigned_rep_name, r.availability_status AS assigned_rep_status
            FROM leads l
            LEFT JOIN sales_reps r ON l.assigned_rep_id = r.id
            WHERE l.id = ?
            """,
            (lead_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Lead not found")
        return _format_lead(row)
    finally:
        conn.close()


@app.patch("/api/leads/{lead_id}")
def update_lead(
    lead_id: int,
    payload: LeadUpdate,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        existing = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Lead not found")

        merged = dict(existing)
        updates = payload.model_dump(exclude_unset=True)
        for str_key in ("organization_name", "contact_name", "contact_role", "email", "phone", "inquiry_notes"):
            if str_key in updates and isinstance(updates[str_key], str):
                updates[str_key] = strip_html_tags(updates[str_key])

        # DPDP Act 90-day suppression guard against re-consent spam (Opted-Out -> Pending / Transactional-Only)
        if (
            "consent_status" in updates
            and existing["consent_status"] == "Opted-Out"
            and is_dpdp_suppressed(merged)
            and updates["consent_status"] in ("Pending", "Transactional-Only")
        ):
            sup_until = merged.get("suppression_until", "")
            log_audit(
                conn,
                x_user_role,
                "DPDP_RECONSENT_BLOCKED",
                "lead",
                lead_id,
                "BLOCKED",
                f"Blocked re-consent request to '{updates['consent_status']}' for {merged['organization_name']} during 90-day DPDP suppression (until {sup_until[:10]}).",
            )
            create_notification(
                conn,
                "DPDP Suppression Enforced",
                f"Blocked re-consent change for {merged['organization_name']} until {sup_until[:10]}.",
                "compliance",
                lead_id,
            )
            conn.commit()
            raise HTTPException(
                status_code=403,
                detail=f"DPDP Act 90-Day Suppression Active until {sup_until[:10]}: re-consent requests are blocked.",
            )

        merged.update(updates)
        if "consent_status" in updates:
            if updates["consent_status"] == "Opted-Out":
                merged["suppression_until"] = compute_suppression_until(90)
                log_audit(
                    conn,
                    x_user_role,
                    "DPDP_SUPPRESSION_ACTIVATED",
                    "lead",
                    lead_id,
                    "INFO",
                    f"DPDP 90-day opt-out suppression activated for {merged['organization_name']} until {merged['suppression_until'][:10]}.",
                )
                create_notification(
                    conn,
                    "DPDP 90-Day Suppression Activated",
                    f"{merged['organization_name']} suppressed until {merged['suppression_until'][:10]}.",
                    "compliance",
                    lead_id,
                )
            elif updates["consent_status"] == "Opted-In":
                merged["suppression_until"] = ""

        if "territory" in updates and "region" not in updates:
            merged["region"] = TERRITORY_REGION_MAP.get(merged["territory"], merged["region"])

        weights = get_scoring_weights(conn)
        score, prob, tier, breakdown = ml_engine.score_lead(merged, weights)

        conn.execute(
            """
            UPDATE leads
            SET organization_name = ?, contact_name = ?, contact_role = ?, email = ?, phone = ?,
                territory = ?, region = ?, segment = ?, therapeutic_area = ?, source_channel = ?,
                estimated_value_lakhs = ?, org_size_beds = ?, urgency_score = ?, engagement_score = ?,
                decision_maker_level = ?, consent_status = ?, suppression_until = ?, stage = ?, days_in_stage = ?,
                inquiry_notes = ?, conversion_score = ?, ml_probability = ?, priority_tier = ?,
                score_breakdown = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                merged["organization_name"],
                merged["contact_name"],
                merged["contact_role"],
                merged["email"],
                merged["phone"],
                merged["territory"],
                merged["region"],
                merged["segment"],
                merged["therapeutic_area"],
                merged["source_channel"],
                merged["estimated_value_lakhs"],
                merged["org_size_beds"],
                merged["urgency_score"],
                merged["engagement_score"],
                merged["decision_maker_level"],
                merged["consent_status"],
                merged.get("suppression_until", ""),
                merged["stage"],
                merged["days_in_stage"],
                merged["inquiry_notes"],
                score,
                prob,
                tier,
                json.dumps(breakdown),
                utc_now(),
                lead_id,
            ),
        )
        log_audit(
            conn,
            x_user_role,
            "LEAD_UPDATED",
            "lead",
            lead_id,
            "ALLOWED",
            f"Updated lead {merged['organization_name']}: fields={list(updates.keys())}",
        )
        conn.commit()
        row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
        return _format_lead(row)
    finally:
        conn.close()


@app.post("/api/leads/{lead_id}/merge")
def merge_lead_endpoint(
    lead_id: int,
    payload: LeadMergeRequest,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        merged = merge_lead(conn, lead_id, payload.model_dump(exclude_unset=True), x_user_role)
        if not merged:
            raise HTTPException(status_code=404, detail="Target lead not found")
        return {"merged": True, "lead": _format_lead(merged)}
    finally:
        conn.close()


@app.get("/api/leads/{lead_id}/recommendations")
def get_rep_recommendations(lead_id: int, top_n: int = Query(default=3, ge=1, le=10)):
    conn = get_connection()
    try:
        res = recommend_reps_for_lead(conn, lead_id, top_n=top_n)
        if not res:
            raise HTTPException(status_code=404, detail="Lead not found")
        return res
    finally:
        conn.close()


@app.post("/api/leads/{lead_id}/assign")
def assign_rep_endpoint(
    lead_id: int,
    payload: AssignRepRequest,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        try:
            updated = assign_rep_to_lead(conn, lead_id, payload.rep_id, payload.rationale, x_user_role)
        except RepUnavailableError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        if not updated:
            raise HTTPException(status_code=404, detail="Lead or Sales Rep not found")
        row = conn.execute(
            """
            SELECT l.*, r.name AS assigned_rep_name, r.availability_status AS assigned_rep_status
            FROM leads l
            LEFT JOIN sales_reps r ON l.assigned_rep_id = r.id
            WHERE l.id = ?
            """,
            (lead_id,),
        ).fetchone()
        return {"assigned": True, "lead": _format_lead(row or updated)}
    finally:
        conn.close()


def _run_lead_copilot_action(lead_id: int, generator_fn, action_name: str, actor_role: str) -> Dict[str, Any]:
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Lead not found")
        res = generator_fn(_format_lead(row))
        log_audit(
            conn,
            actor_role,
            action_name,
            "lead",
            lead_id,
            "ALLOWED",
            f"Executed {action_name} for {row['organization_name']} via provider={res.get('provider')}.",
        )
        conn.commit()
        return res
    finally:
        conn.close()


@app.post("/api/leads/{lead_id}/copilot/summary")
def copilot_summary(lead_id: int, x_user_role: str = Header(default="Sales Manager")):
    return _run_lead_copilot_action(lead_id, generate_lead_summary, "COPILOT_SUMMARY", x_user_role)


@app.post("/api/leads/{lead_id}/copilot/brief")
def copilot_brief(lead_id: int, x_user_role: str = Header(default="Sales Manager")):
    return _run_lead_copilot_action(lead_id, generate_meeting_brief, "COPILOT_BRIEF", x_user_role)


@app.post("/api/leads/{lead_id}/copilot/nba")
def copilot_nba(lead_id: int, x_user_role: str = Header(default="Sales Manager")):
    return _run_lead_copilot_action(lead_id, generate_next_best_action, "COPILOT_NBA", x_user_role)


@app.post("/api/leads/{lead_id}/copilot/email")
@app.post("/api/leads/{lead_id}/draft-email")
def copilot_email(
    lead_id: int,
    payload: Optional[EmailDraftRequest] = Body(default=None),
    x_user_role: str = Header(default="Sales Manager"),
):
    req = payload or EmailDraftRequest()
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Lead not found")
        return generate_email_draft(
            conn,
            _format_lead(row),
            purpose=req.purpose,
            tone=req.tone,
            actor_role=x_user_role,
        )
    finally:
        conn.close()


@app.post("/api/copilot/chat")
def copilot_chat(
    payload: CopilotChatRequest,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        actor = payload.role or x_user_role
        inspection = inspect_llm_input(payload.question)
        if inspection["blocked"]:
            log_audit(
                conn,
                actor,
                "SECURITY_BLOCKED",
                "copilot",
                None,
                "BLOCKED",
                f"Firewall blocked /api/copilot/chat ({inspection['category']}): {inspection['reason']}",
            )
            conn.commit()
            return {
                "blocked": True,
                "security_blocked": True,
                "category": inspection["category"],
                "reason": inspection["reason"],
                "answer": f"Security Firewall Blocked ({inspection['category']}): {inspection['reason']}",
                "provider": "security-firewall",
                "ai_provider": "security-firewall",
                "metrics_snapshot": {},
            }

        if inspection["redacted_pii"]:
            log_audit(
                conn,
                actor,
                "PII_REDACTED",
                "copilot",
                None,
                "INFO",
                f"Redacted PII categories {inspection['redacted_pii']} before Copilot chat query.",
            )

        res = answer_pipeline_question(conn, inspection["sanitized_text"], actor, payload.rep_id)
        if inspection["redacted_pii"]:
            res["redacted_pii"] = inspection["redacted_pii"]
        log_audit(
            conn,
            actor,
            "COPILOT_CHAT",
            "copilot",
            None,
            "ALLOWED",
            f"Answered Copilot pipeline query via provider={res.get('provider')}.",
        )
        conn.commit()
        return res
    finally:
        conn.close()


@app.get("/api/compliance/verify-integrity")
def verify_compliance_integrity():
    conn = get_connection()
    try:
        return verify_audit_chain(conn)
    finally:
        conn.close()


@app.post("/api/compliance/scan-text")
def compliance_scan_text(
    payload: ComplianceScanRequest,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        lead = None
        if payload.lead_id is not None:
            row = conn.execute("SELECT * FROM leads WHERE id = ?", (payload.lead_id,)).fetchone()
            if row:
                lead = _format_lead(row)
        scan = scan_promotional_text(payload.text, lead)
        fixed_result = None
        provider_suffix = ""
        if payload.auto_fix:
            fixed_result = fix_ucpmp_violations(payload.text, scan)
            re_scan = scan_promotional_text(fixed_result["fixed_text"], lead)
            scan["fixed_text"] = fixed_result["fixed_text"]
            scan["fixed_ai_provider"] = fixed_result["ai_provider"]
            scan["fixed_provider"] = fixed_result.get("provider", fixed_result["ai_provider"])
            scan["re_scan"] = re_scan
            provider_suffix = f", rewrite_provider={scan['fixed_provider']}"

        audit_status = "BLOCKED" if scan["status"] == "Violation" else ("INFO" if scan["status"] == "Warning" else "ALLOWED")
        log_audit(
            conn,
            x_user_role,
            "UCPMP_COMPLIANCE_SCAN",
            "lead" if payload.lead_id else "compliance",
            payload.lead_id,
            audit_status,
            f"UCPMP scan result: {scan['status']} (score={scan['score']}, violations={scan['violations_count']}, warnings={scan['warnings_count']}{provider_suffix}).",
        )
        conn.commit()
        return scan
    finally:
        conn.close()


@app.post("/api/leads/{lead_id}/request-reconsent")
def request_lead_reconsent(
    lead_id: int,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Lead not found")
        lead = _format_lead(row)
        if lead["consent_status"] == "Opted-Out" and is_dpdp_suppressed(lead):
            sup_until = lead.get("suppression_until", "")
            log_audit(
                conn,
                x_user_role,
                "DPDP_RECONSENT_BLOCKED",
                "lead",
                lead_id,
                "BLOCKED",
                f"Blocked re-consent outreach for {lead['organization_name']} under DPDP 90-day suppression (until {sup_until[:10]}).",
            )
            create_notification(
                conn,
                "DPDP Re-Consent Blocked",
                f"Re-consent spam blocked for {lead['organization_name']} until {sup_until[:10]}.",
                "compliance",
                lead_id,
            )
            conn.commit()
            return {
                "blocked": True,
                "lead_id": lead_id,
                "suppression_until": sup_until,
                "reason": f"DPDP Act 90-Day Suppression Active until {sup_until[:10]}: re-consent requests are strictly blocked.",
            }
        log_audit(
            conn,
            x_user_role,
            "RECONSENT_REQUESTED",
            "lead",
            lead_id,
            "ALLOWED",
            f"Logged compliant consent verification request for {lead['organization_name']}.",
        )
        conn.commit()
        return {
            "blocked": False,
            "lead_id": lead_id,
            "message": f"Consent verification link queued for {lead['organization_name']}.",
        }
    finally:
        conn.close()


@app.post("/api/reps/handle-leave")
def handle_reps_leave_endpoint(
    payload: HandleLeaveRequest,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        try:
            return handle_reps_on_leave(
                conn,
                rep_ids=payload.rep_ids,
                reassign_tiers=payload.reassign_tiers,
                assign_unassigned_priority_tiers=payload.assign_unassigned_priority_tiers,
                dry_run=payload.dry_run,
                actor_role=x_user_role,
            )
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc))
    finally:
        conn.close()


@app.post("/api/reps/rebalance")
def rebalance_reps_endpoint(
    payload: RebalanceRequest,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        _enforce_manager_role(conn, x_user_role, "REBALANCE_TERRITORIES", "sales_rep")
        return rebalance_overloaded_territories(
            conn,
            threshold_pct=payload.threshold_pct,
            dry_run=payload.dry_run,
            actor_role=x_user_role,
        )
    finally:
        conn.close()


@app.get("/api/reps")
def list_reps():
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM sales_reps ORDER BY id ASC").fetchall()
        return [_format_rep(r) for r in rows]
    finally:
        conn.close()


@app.patch("/api/reps/{rep_id}")
def update_rep(
    rep_id: int,
    payload: RepUpdateRequest,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM sales_reps WHERE id = ?", (rep_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Sales Rep not found")
        avail = payload.availability_status or row["availability_status"]
        if avail not in ("Available", "Busy", "On Leave"):
            raise HTTPException(status_code=400, detail="availability_status must be Available, Busy, or On Leave")
        cap = payload.max_capacity if payload.max_capacity is not None else row["max_capacity"]
        conn.execute(
            "UPDATE sales_reps SET availability_status = ?, max_capacity = ? WHERE id = ?",
            (avail, cap, rep_id),
        )
        log_audit(
            conn,
            x_user_role,
            "REP_UPDATED",
            "sales_rep",
            rep_id,
            "ALLOWED",
            f"Updated {row['name']}: availability={avail}, max_capacity={cap}",
        )
        conn.commit()

        reassignment_summary = None
        if avail == "On Leave" and payload.auto_reassign_on_leave:
            reassignment_summary = handle_reps_on_leave(
                conn,
                rep_ids=[rep_id],
                reassign_tiers=["Hot", "Warm", "Cold"],
                assign_unassigned_priority_tiers=[],
                dry_run=False,
                actor_role=x_user_role,
            )

        updated = conn.execute("SELECT * FROM sales_reps WHERE id = ?", (rep_id,)).fetchone()
        res = _format_rep(updated)
        if reassignment_summary is not None:
            res["reassignment_summary"] = reassignment_summary
        return res
    finally:
        conn.close()


@app.get("/api/ml/metrics")
def get_ml_metrics():
    return ml_engine.metrics


@app.post("/api/ml/retrain")
def retrain_ml(x_user_role: str = Header(default="Sales Manager")):
    conn = get_connection()
    try:
        _enforce_manager_role(conn, x_user_role, "ML_RETRAIN", "ml_engine")
        metrics = ml_engine.train()
        count = rescore_all_leads(conn)
        log_audit(
            conn,
            x_user_role,
            "ML_MODEL_RETRAINED",
            "ml_engine",
            None,
            "ALLOWED",
            f"Retrained ML model (accuracy={metrics['accuracy']}) and rescored {count} leads.",
        )
        conn.commit()
        return {"retrained": True, "rescored_leads": count, "metrics": metrics}
    finally:
        conn.close()


@app.get("/api/config/scoring")
def get_scoring_config():
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM scoring_config WHERE id = 1").fetchone()
        return {
            "scoring_weights": json.loads(row["scoring_weights"]),
            "assignment_weights": json.loads(row["assignment_weights"]),
            "duplicate_threshold": row["duplicate_threshold"],
            "updated_at": row["updated_at"],
        }
    finally:
        conn.close()


@app.put("/api/config/scoring")
def update_scoring_config(
    payload: ScoringConfigUpdate,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        _enforce_manager_role(conn, x_user_role, "UPDATE_SCORING_CONFIG", "scoring_config", 1)
        conn.execute(
            """
            UPDATE scoring_config
            SET scoring_weights = ?, assignment_weights = ?, duplicate_threshold = ?, updated_at = ?
            WHERE id = 1
            """,
            (
                json.dumps(payload.scoring_weights),
                json.dumps(payload.assignment_weights),
                payload.duplicate_threshold,
                utc_now(),
            ),
        )
        rescored = rescore_all_leads(conn)
        log_audit(
            conn,
            x_user_role,
            "SCORING_CONFIG_UPDATED",
            "scoring_config",
            1,
            "ALLOWED",
            f"Updated scoring/assignment weights and rescored {rescored} leads.",
        )
        conn.commit()
        return {
            "updated": True,
            "rescored_leads": rescored,
            "scoring_weights": payload.scoring_weights,
            "assignment_weights": payload.assignment_weights,
            "duplicate_threshold": payload.duplicate_threshold,
        }
    finally:
        conn.close()


@app.get("/api/analytics/overview")
def analytics_overview(
    rep_id: Optional[int] = None,
    x_user_role: str = Header(default="Sales Manager"),
):
    conn = get_connection()
    try:
        return get_analytics_overview(conn, role=x_user_role, rep_id=rep_id)
    finally:
        conn.close()


@app.get("/api/notifications")
def list_notifications():
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM notifications ORDER BY id DESC LIMIT 50").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


@app.post("/api/notifications/{notif_id}/read")
def mark_notification_read(notif_id: int):
    conn = get_connection()
    try:
        conn.execute("UPDATE notifications SET is_read = 1 WHERE id = ?", (notif_id,))
        conn.commit()
        return {"ok": True, "id": notif_id}
    finally:
        conn.close()


@app.get("/api/audit-logs")
def list_audit_logs(status: Optional[str] = None, limit: int = Query(default=100, ge=1, le=500)):
    conn = get_connection()
    try:
        if status:
            rows = conn.execute(
                "SELECT * FROM audit_logs WHERE status = ? ORDER BY id DESC LIMIT ?",
                (status, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


# ── Serve Built React Frontend in Single-Service Production (Render/Docker) ──
STATIC_DIR = Path(__file__).resolve().parent / "static"
if not STATIC_DIR.exists():
    STATIC_DIR = Path.cwd() / "static"

if STATIC_DIR.is_dir():
    assets_dir = STATIC_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        first_seg = full_path.split("/", 1)[0]
        if first_seg in ("api", "docs", "openapi.json", "health", "redoc"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (STATIC_DIR / full_path).resolve()
        try:
            if full_path and candidate.is_file() and str(candidate).startswith(str(STATIC_DIR.resolve())):
                return FileResponse(str(candidate))
        except Exception:
            pass
        index_file = STATIC_DIR / "index.html"
        if index_file.is_file():
            return FileResponse(str(index_file))
        raise HTTPException(status_code=404, detail="Frontend bundle not found")
