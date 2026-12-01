import json
import os
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx

from database import create_notification, log_audit

try:
    from google import genai
    from google.genai import types as genai_types
except Exception:
    genai = None
    genai_types = None


def _get_gemini_client():
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or genai is None:
        return None
    try:
        return genai.Client(api_key=api_key)
    except Exception:
        return None


def _call_llm_text(prompt: str, system_instruction: str = "") -> Tuple[str, str]:
    """3-Tier Zero-Crash AI caller: Gemini -> Ollama -> offline-nlp."""
    # Tier 1: Google Gemini API
    client = _get_gemini_client()
    if client is not None:
        try:
            model_name = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
            config = None
            if system_instruction and genai_types is not None:
                config = genai_types.GenerateContentConfig(system_instruction=system_instruction)
            resp = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=config,
            )
            text = getattr(resp, "text", None)
            if text and text.strip():
                return text.strip(), "gemini"
        except Exception:
            pass

    # Tier 2: Local Ollama
    ollama_url = os.getenv("OLLAMA_BASE_URL", "").strip().rstrip("/")
    if ollama_url:
        try:
            ollama_model = os.getenv("OLLAMA_MODEL", "qwen2.5:7b").strip() or "qwen2.5:7b"
            full_prompt = f"{system_instruction}\n\n{prompt}".strip() if system_instruction else prompt
            with httpx.Client(timeout=8.0) as http:
                r = http.post(
                    f"{ollama_url}/api/generate",
                    json={"model": ollama_model, "prompt": full_prompt, "stream": False},
                )
                if r.status_code == 200:
                    data = r.json()
                    if data.get("response"):
                        return str(data["response"]).strip(), "ollama"
        except Exception:
            pass

    return "", "offline-nlp"


def _call_gemini_vision_extract(image_bytes: bytes, mime_type: str) -> Optional[Dict[str, Any]]:
    client = _get_gemini_client()
    if client is None or genai_types is None:
        return None
    try:
        model_name = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
        prompt = (
            "Extract B2B Life Sciences / Pharma lead fields from this business card or document image. "
            "Return ONLY valid JSON with keys: organization_name, contact_name, contact_role, email, phone, "
            "territory, segment, therapeutic_area, estimated_value_lakhs, inquiry_notes."
        )
        part = genai_types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
        resp = client.models.generate_content(model=model_name, contents=[prompt, part])
        text = (getattr(resp, "text", "") or "").strip()
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if match:
            return json.loads(match.group(0))
    except Exception:
        return None
    return None


def generate_lead_summary(lead: Dict[str, Any]) -> Dict[str, Any]:
    prompt = (
        f"Summarize this B2B Life Sciences lead in 3 concise bullet points (Organization Profile, "
        f"Commercial Opportunity, Key Risk/Urgency):\n{json.dumps(lead, default=str)}"
    )
    text, provider = _call_llm_text(
        prompt,
        "You are EntrePharmer Copilot, a B2B pharmaceutical commercial operations assistant.",
    )
    if not text:
        score = lead.get("conversion_score", 50)
        tier = lead.get("priority_tier", "Warm")
        text = (
            f"• **Account Profile:** {lead['organization_name']} ({lead['segment']}, {lead['territory']}) "
            f"represented by {lead['contact_name']} ({lead['contact_role']}).\n"
            f"• **Commercial Opportunity:** {lead['therapeutic_area']} portfolio valued at "
            f"₹{lead['estimated_value_lakhs']:.1f}L; AI Conversion Score is {score}/100 ({tier} tier).\n"
            f"• **Compliance & Stage:** Currently in `{lead['stage']}` ({lead['days_in_stage']} days); "
            f"Consent status is `{lead['consent_status']}`."
        )
    return {
        "lead_id": lead["id"],
        "summary": text,
        "ai_provider": provider,
    }


def generate_meeting_brief(lead: Dict[str, Any]) -> Dict[str, Any]:
    prompt = (
        f"Create a structured pre-call B2B pharma meeting brief (Agenda, 3 Discovery Questions, "
        f"Objection Handling) for:\n{json.dumps(lead, default=str)}"
    )
    text, provider = _call_llm_text(
        prompt,
        "You are EntrePharmer Copilot. Keep responses practical, non-clinical, and B2B commercial.",
    )
    if not text:
        text = (
            f"### Pre-Call Meeting Brief: {lead['organization_name']}\n"
            f"**Stakeholder:** {lead['contact_name']} ({lead['contact_role']}) | **Territory:** {lead['territory']}\n\n"
            f"**1. Recommended Agenda (20 mins)**\n"
            f"- Validate {lead['therapeutic_area']} formulary/procurement timeline for {lead['segment']}.\n"
            f"- Review cold-chain / SLA & volume pricing for ₹{lead['estimated_value_lakhs']:.1f}L opportunity.\n"
            f"- Confirm P&T / procurement committee milestones.\n\n"
            f"**2. Discovery Questions**\n"
            f"- What are your current supplier lead-time gaps in {lead['therapeutic_area']}?\n"
            f"- Which regulatory/quality dossiers (COA, stability data) are required for onboarding?\n"
            f"- What is your target go-live quarter for this ₹{lead['estimated_value_lakhs']:.1f}L allocation?\n\n"
            f"**3. Key Context**\n"
            f"- Notes: {lead.get('inquiry_notes') or 'Standard B2B commercial inquiry.'}"
        )
    return {
        "lead_id": lead["id"],
        "brief": text,
        "ai_provider": provider,
    }


def generate_next_best_action(lead: Dict[str, Any]) -> Dict[str, Any]:
    prompt = (
        f"Recommend the single best Next Best Action (channel, timing, action, rationale) for this B2B pharma lead:\n"
        f"{json.dumps(lead, default=str)}"
    )
    text, provider = _call_llm_text(prompt, "You are EntrePharmer Copilot.")
    consent = lead.get("consent_status", "Pending")
    days = int(lead.get("days_in_stage", 1))
    channel = "Consultative Call / In-Person Visit" if consent != "Opted-In" else "Personalized Email + Discovery Call"

    if not text:
        urgency_note = (
            f"Deal has been stalled for {days} days in {lead['stage']} — escalate with commercial SLA proposal."
            if days >= 10
            else f"Maintain momentum in {lead['stage']} with {lead['therapeutic_area']} value dossier."
        )
        compliance_note = (
            "Promotional email is locked due to non-Opted-In consent; use direct phone or transactional follow-up."
            if consent != "Opted-In"
            else "Consent verified (Opted-In); cleared for digital product dossier & email outreach."
        )
        text = (
            f"**Recommended Channel:** {channel}\n"
            f"**Timing:** Within 24 hours\n"
            f"**Action:** Engage {lead['contact_name']} ({lead['contact_role']}) on {lead['therapeutic_area']} "
            f"commercial terms (₹{lead['estimated_value_lakhs']:.1f}L).\n"
            f"**Rationale:** {urgency_note} {compliance_note}"
        )

    return {
        "lead_id": lead["id"],
        "recommended_channel": channel,
        "next_best_action": text,
        "ai_provider": provider,
    }


def generate_email_draft(
    conn,
    lead: Dict[str, Any],
    purpose: str = "Product Introduction & Discovery",
    tone: str = "Professional & Consultative",
    actor_role: str = "Sales Manager",
) -> Dict[str, Any]:
    from compliance import is_dpdp_suppressed, scan_promotional_text

    consent = lead.get("consent_status", "Pending")
    suppressed = is_dpdp_suppressed(lead)
    suppression_until = (lead.get("suppression_until") or "").strip()

    if consent != "Opted-In" or suppressed:
        dpdp_note = (
            f" DPDP Act 90-day suppression active until {suppression_until[:10]}."
            if suppressed and suppression_until
            else ""
        )
        reason = (
            f"HARD COMPLIANCE LOCK: Promotional email drafting is blocked because consent_status is "
            f"'{consent}' (requires 'Opted-In').{dpdp_note}"
        )
        log_audit(
            conn,
            actor_role,
            "PROMO_EMAIL_BLOCKED",
            "lead",
            lead["id"],
            "BLOCKED",
            f"Blocked promotional email for {lead['organization_name']} (consent_status={consent}{'; DPDP 90-day suppression' if suppressed else ''}).",
        )
        create_notification(
            conn,
            "Compliance Block Triggered",
            f"Promotional email blocked for {lead['organization_name']} ({consent}).",
            "compliance",
            lead["id"],
        )
        conn.commit()
        return {
            "lead_id": lead["id"],
            "blocked": True,
            "consent_status": consent,
            "dpdp_suppressed": suppressed,
            "suppression_until": suppression_until,
            "compliance_reason": reason,
            "subject": None,
            "body": None,
            "ai_provider": "compliance-guardrail",
        }

    prompt = (
        f"Draft a concise B2B pharmaceutical commercial email.\n"
        f"Recipient: {lead['contact_name']} ({lead['contact_role']}) at {lead['organization_name']}\n"
        f"Therapeutic Area: {lead['therapeutic_area']} | Territory: {lead['territory']}\n"
        f"Purpose: {purpose} | Tone: {tone}\n"
        f"Return Subject and Body clearly."
    )
    text, provider = _call_llm_text(prompt, "You are EntrePharmer Copilot. Write compliant B2B pharma outreach.")

    if text:
        lines = text.splitlines()
        subject = f"EntrePharmer {lead['therapeutic_area']} Partnership — {lead['organization_name']}"
        body_lines = []
        for ln in lines:
            if ln.lower().startswith("subject:"):
                subject = ln.split(":", 1)[1].strip()
            else:
                body_lines.append(ln)
        body = "\n".join(body_lines).strip() or text
    else:
        subject = f"{lead['therapeutic_area']} Supply & Commercial Partnership — {lead['organization_name']}"
        body = (
            f"Dear {lead['contact_name']},\n\n"
            f"Thank you for your interest in EntrePharmer's {lead['therapeutic_area']} commercial portfolio "
            f"for {lead['organization_name']}.\n\n"
            f"Based on your {lead['segment']} requirements in {lead['territory']}, we would welcome a brief "
            f"15-minute commercial discussion regarding supply reliability, cold-chain SLAs, and volume pricing "
            f"for your upcoming cycle.\n\n"
            f"Please let us know a convenient time this week.\n\n"
            f"Best regards,\nEntrePharmer Commercial Team"
        )

    log_audit(
        conn,
        actor_role,
        "PROMO_EMAIL_GENERATED",
        "lead",
        lead["id"],
        "ALLOWED",
        f"Generated '{purpose}' email draft for {lead['organization_name']} via {provider}.",
    )
    conn.commit()

    ucpmp_scan = scan_promotional_text(f"{subject}\n\n{body}", lead)

    return {
        "lead_id": lead["id"],
        "blocked": False,
        "consent_status": consent,
        "dpdp_suppressed": False,
        "suppression_until": "",
        "compliance_reason": "Consent verified: Opted-In.",
        "subject": subject,
        "body": body,
        "ucpmp_scan": ucpmp_scan,
        "ai_provider": provider,
    }


def answer_pipeline_question(
    conn,
    question: str,
    role: str = "Sales Manager",
    rep_id: Optional[int] = None,
) -> Dict[str, Any]:
    where_clause = ""
    params: Tuple[Any, ...] = ()
    if role == "Sales Representative" and rep_id is not None:
        where_clause = "WHERE assigned_rep_id = ?"
        params = (rep_id,)

    leads = [dict(r) for r in conn.execute(f"SELECT * FROM leads {where_clause}", params).fetchall()]
    reps = [dict(r) for r in conn.execute("SELECT * FROM sales_reps").fetchall()]

    total = len(leads)
    hot = [l for l in leads if l["priority_tier"] == "Hot"]
    stalled = [l for l in leads if l["days_in_stage"] >= 10 and l["stage"] not in ("Closed Won", "Closed Lost")]
    total_val = round(sum(l["estimated_value_lakhs"] for l in leads), 1)
    opted_in = sum(1 for l in leads if l["consent_status"] == "Opted-In")

    unassigned_hot = [
        l for l in hot
        if l["assigned_rep_id"] is None and l["stage"] not in ("Closed Won", "Closed Lost")
    ]
    on_leave_reps = [r for r in reps if r["availability_status"] == "On Leave"]

    context = {
        "role": role,
        "total_leads": total,
        "hot_leads": len(hot),
        "unassigned_hot_count": len(unassigned_hot),
        "on_leave_reps": [f"{r['name']} ({r['territory']})" for r in on_leave_reps],
        "stalled_deals_count": len(stalled),
        "stalled_orgs": [f"{l['organization_name']} ({l['days_in_stage']}d in {l['stage']})" for l in stalled[:5]],
        "total_pipeline_lakhs": total_val,
        "opted_in_count": opted_in,
        "top_hot_leads": [
            f"{l['organization_name']} ({l['territory']}, ₹{l['estimated_value_lakhs']}L, score {l['conversion_score']})"
            for l in sorted(hot, key=lambda x: x["conversion_score"], reverse=True)[:5]
        ],
        "rep_capacities": [
            f"{r['name']} ({r['territory']}, {r['availability_status']}): {r['active_leads']}/{r['max_capacity']}"
            for r in reps
        ],
    }

    prompt = (
        f"Answer the user's question about the EntrePharmer B2B pharma pipeline using ONLY this live data:\n"
        f"{json.dumps(context)}\n\nQuestion: {question}"
    )
    text, provider = _call_llm_text(prompt, "You are EntrePharmer Pipeline Copilot. Be concise and data-driven.")

    if not text:
        q = question.lower()
        if "leave" in q or "absent" in q or "handoff" in q:
            leave_str = ", ".join(context["on_leave_reps"]) or "None"
            text = (
                f"**{len(on_leave_reps)} rep(s) On Leave:** {leave_str}. "
                f"There are currently **{len(unassigned_hot)} unassigned Hot lead(s)**; "
                f"use Leave Continuity & Priority Dispatch on the Representatives page to reassign."
            )
        elif "stall" in q or "risk" in q or "stuck" in q:
            orgs = ", ".join(context["stalled_orgs"]) or "None"
            text = (
                f"There are **{len(stalled)} stalled opportunities** (10+ days in stage). "
                f"Top stalled accounts: {orgs}."
            )
        elif "hot" in q or "top" in q or "best" in q or "priority" in q:
            tops = "; ".join(context["top_hot_leads"]) or "No hot leads yet."
            text = (
                f"You have **{len(hot)} Hot leads** ({len(unassigned_hot)} unassigned) out of {total} total "
                f"(₹{total_val}L pipeline). Top leads: {tops}."
            )
        elif "rep" in q or "workload" in q or "capacity" in q:
            caps = "; ".join(context["rep_capacities"][:5])
            text = f"Current rep workload snapshot: {caps}."
        elif "consent" in q or "compliance" in q:
            text = (
                f"**{opted_in}/{total} leads** are Opted-In for promotional outreach. "
                f"The remaining {total - opted_in} leads have promotional email drafting locked."
            )
        else:
            text = (
                f"Pipeline Snapshot ({role}): **{total} leads** worth **₹{total_val}L** | "
                f"**{len(hot)} Hot** | **{len(stalled)} Stalled (10+ days)** | "
                f"**{opted_in} Opted-In** for promotional outreach."
            )

    return {
        "answer": text,
        "ai_provider": provider,
        "metrics_snapshot": {
            "total_leads": total,
            "hot_leads": len(hot),
            "stalled_deals": len(stalled),
            "pipeline_value_lakhs": total_val,
        },
    }
