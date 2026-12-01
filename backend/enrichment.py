import io
import json
import re
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image
from pypdf import PdfReader
from rapidfuzz import fuzz

from database import DEFAULT_SCORING_WEIGHTS, TERRITORY_REGION_MAP, log_audit, utc_now
from genai_copilot import _call_gemini_vision_extract, _call_llm_text, load_backend_env
from ml_engine import get_scoring_weights, ml_engine
from security import inspect_llm_input, strip_html_tags

load_backend_env()

CITIES = list(TERRITORY_REGION_MAP.keys()) + ["Bangalore", "Delhi", "Gurugram", "Noida"]
CITY_NORMALIZE = {
    "bangalore": "Bengaluru",
    "bengaluru": "Bengaluru",
    "delhi": "Delhi NCR",
    "delhi ncr": "Delhi NCR",
    "gurugram": "Delhi NCR",
    "noida": "Delhi NCR",
    "mumbai": "Mumbai",
    "hyderabad": "Hyderabad",
    "chennai": "Chennai",
    "pune": "Pune",
    "kolkata": "Kolkata",
    "ahmedabad": "Ahmedabad",
}

THERAPEUTIC_KEYWORDS = {
    "Oncology": ["oncology", "cancer", "tumor", "immunotherapy", "chemotherapy", "car-t"],
    "Cardiology": ["cardiology", "cardiac", "heart", "vascular", "anticoagulant", "stent"],
    "Biologics": ["biologic", "biosimilar", "monoclonal", "mab", "cold-chain", "cold chain"],
    "Diagnostics": ["diagnostic", "pathology", "ngs", "biomarker", "assay", "pcr", "ihc", "lab"],
    "Immunology": ["immunology", "autoimmune", "rheumatology", "inflammatory"],
    "Generics": ["generic", "chronic care", "replenishment", "oral solid"],
}

SEGMENT_KEYWORDS = {
    "Hospital": ["hospital", "medical center", "healthcare", "medical college", "institute"],
    "Diagnostic Lab": ["diagnostic", "pathology", "pathlab", "lab"],
    "Pharmacy Chain": ["pharmacy", "chemist", "medplus", "apollo pharmacy"],
    "Distributor": ["distributor", "wholesaler", "stockist", "supply chain"],
    "Research Institution": ["research", "clinical trial", "biotech", "foundation"],
    "Specialty Clinic": ["clinic", "cancer center", "specialty care"],
}


def _deterministic_extract(raw_text: str) -> Dict[str, Any]:
    text = raw_text.strip()
    lower = text.lower()

    email_match = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", text)
    phone_match = re.search(r"(?:\+91[-\s]?)?[6-9]\d{9}|\+91[-\s]?\d{2,4}[-\s]?\d{6,8}", text)

    territory = "Bengaluru"
    for city_key, norm in CITY_NORMALIZE.items():
        if city_key in lower:
            territory = norm
            break

    therapeutic_area = "Oncology"
    for ta, kws in THERAPEUTIC_KEYWORDS.items():
        if any(k in lower for k in kws):
            therapeutic_area = ta
            break

    segment = "Hospital"
    for seg, kws in SEGMENT_KEYWORDS.items():
        if any(k in lower for k in kws):
            segment = seg
            break

    # Extract deal value in lakhs if mentioned
    val_match = re.search(r"(?:rs\.?|inr|₹)\s*(\d+(?:\.\d+)?)\s*(?:l|lakh|lakhs)", lower)
    est_val = float(val_match.group(1)) if val_match else 48.0

    # Heuristic line parsing for organization, contact, role
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    org_name = "Life Sciences Partner Org"
    contact_name = "Dr. A. Nair"
    contact_role = "Procurement Head"

    for ln in lines:
        if any(k in ln.lower() for k in ["hospital", "institute", "labs", "diagnostics", "clinic", "pharma", "center", "research", "foundation"]):
            org_name = re.sub(r"^(?:organization|company|hospital|org)\s*:\s*", "", ln, flags=re.I).strip()
            break
    for ln in lines:
        if re.search(r"\b(?:dr\.?|prof\.?|mr\.?|ms\.?)\s+[a-z]+", ln, re.I) or ln.lower().startswith("name:") or ln.lower().startswith("contact:"):
            cleaned = re.sub(r"^(?:name|contact)\s*:\s*", "", ln, flags=re.I).strip()
            contact_name = cleaned.split(",")[0].split("|")[0].strip()
            break
    for ln in lines:
        if any(r in ln.lower() for r in ["director", "head", "vp", "chief", "manager", "oncologist", "pharmacist", "officer"]):
            cleaned = re.sub(r"^(?:role|title|designation)\s*:\s*", "", ln, flags=re.I).strip()
            contact_role = cleaned[:60]
            break

    consent_status = "Opted-In" if any(k in lower for k in ["opt-in", "opted-in", "opted in", "consent given", "agreed to receive"]) else "Pending"

    return {
        "organization_name": org_name[:100],
        "contact_name": contact_name[:80],
        "contact_role": contact_role[:80],
        "email": email_match.group(0) if email_match else "",
        "phone": phone_match.group(0) if phone_match else "",
        "territory": territory,
        "region": TERRITORY_REGION_MAP.get(territory, "South"),
        "segment": segment,
        "therapeutic_area": therapeutic_area,
        "source_channel": "Conference" if "conference" in lower or "card" in lower else "Email Inquiry",
        "estimated_value_lakhs": est_val,
        "consent_status": consent_status,
        "inquiry_notes": text[:500],
    }


def _sanitize_extracted_fields(data: Dict[str, Any]) -> Dict[str, Any]:
    cleaned: Dict[str, Any] = {}
    for k, v in data.items():
        if isinstance(v, str):
            cleaned[k] = strip_html_tags(v)
        else:
            cleaned[k] = v
    return cleaned


def extract_lead_from_input(
    raw_text: str = "",
    file_bytes: Optional[bytes] = None,
    filename: Optional[str] = None,
    content_type: Optional[str] = None,
) -> Dict[str, Any]:
    extracted_text = raw_text.strip()
    ai_provider = "offline-nlp"
    redacted_pii: List[str] = []

    if file_bytes:
        fname = (filename or "").lower()
        ctype = (content_type or "").lower()
        if fname.endswith(".pdf") or "pdf" in ctype:
            try:
                reader = PdfReader(io.BytesIO(file_bytes))
                pdf_text = "\n".join((page.extract_text() or "") for page in reader.pages).strip()
                extracted_text = f"{extracted_text}\n{pdf_text}".strip()
            except Exception:
                pass
        elif any(fname.endswith(ext) for ext in [".png", ".jpg", ".jpeg", ".webp"]) or ctype.startswith("image/"):
            # Validate raw text companion notes first if present
            if extracted_text:
                pre_check = inspect_llm_input(extracted_text)
                if pre_check["blocked"]:
                    return {
                        "blocked": True,
                        "security_blocked": True,
                        "category": pre_check["category"],
                        "reason": pre_check["reason"],
                        "message": pre_check["reason"],
                        "extracted": {},
                        "provider": "security-firewall",
                        "ai_provider": "security-firewall",
                    }
                redacted_pii.extend(pre_check["redacted_pii"])
                extracted_text = pre_check["sanitized_text"]

            # Validate image integrity via Pillow and try Gemini Vision
            try:
                img = Image.open(io.BytesIO(file_bytes))
                img.verify()
            except Exception:
                pass
            vision_data = _call_gemini_vision_extract(file_bytes, content_type or "image/png")
            if vision_data:
                base = _deterministic_extract(extracted_text or filename or "")
                base.update({k: v for k, v in vision_data.items() if v not in (None, "")})
                base["region"] = TERRITORY_REGION_MAP.get(base.get("territory", "Bengaluru"), "South")
                return {
                    "blocked": False,
                    "extracted": _sanitize_extracted_fields(base),
                    "redacted_pii": redacted_pii,
                    "provider": "gemini",
                    "ai_provider": "gemini",
                }
            if not extracted_text:
                extracted_text = f"Business card image uploaded ({filename or 'card.png'}). "
        else:
            try:
                decoded = file_bytes.decode("utf-8", errors="ignore").strip()
                extracted_text = f"{extracted_text}\n{decoded}".strip()
            except Exception:
                pass

    if extracted_text:
        inspection = inspect_llm_input(extracted_text)
        if inspection["blocked"]:
            return {
                "blocked": True,
                "security_blocked": True,
                "category": inspection["category"],
                "reason": inspection["reason"],
                "message": inspection["reason"],
                "extracted": {},
                "provider": "security-firewall",
                "ai_provider": "security-firewall",
            }
        extracted_text = inspection["sanitized_text"]
        redacted_pii.extend(p for p in inspection["redacted_pii"] if p not in redacted_pii)

        prompt = (
            "Extract structured B2B Life Sciences lead fields from this text. Return ONLY valid JSON with keys: "
            "organization_name, contact_name, contact_role, email, phone, territory, segment, therapeutic_area, "
            "source_channel, estimated_value_lakhs, consent_status, inquiry_notes.\n\nText:\n"
            f"{extracted_text}"
        )
        llm_resp, provider = _call_llm_text(prompt, "You are a structured B2B pharma lead parser.")
        if llm_resp:
            cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", llm_resp.strip(), flags=re.I)
            match = re.search(r"\{.*\}", cleaned, re.DOTALL)
            if match:
                try:
                    parsed = json.loads(match.group(0))
                    ai_provider = provider
                    base = _deterministic_extract(extracted_text)
                    base.update({k: v for k, v in parsed.items() if v not in (None, "")})
                    base["region"] = TERRITORY_REGION_MAP.get(base.get("territory", "Bengaluru"), "South")
                    return {
                        "blocked": False,
                        "extracted": _sanitize_extracted_fields(base),
                        "redacted_pii": redacted_pii,
                        "provider": ai_provider,
                        "ai_provider": ai_provider,
                    }
                except Exception:
                    pass

    return {
        "blocked": False,
        "extracted": _sanitize_extracted_fields(_deterministic_extract(extracted_text or "Bengaluru Oncology Hospital inquiry")),
        "redacted_pii": redacted_pii,
        "provider": ai_provider,
        "ai_provider": ai_provider,
    }


def detect_duplicate(conn, lead_data: Dict[str, Any]) -> Dict[str, Any]:
    row = conn.execute("SELECT duplicate_threshold FROM scoring_config WHERE id = 1").fetchone()
    threshold = int(row["duplicate_threshold"]) if row else 75

    existing = conn.execute("SELECT * FROM leads").fetchall()
    in_org = (lead_data.get("organization_name") or "").strip().lower()
    in_contact = (lead_data.get("contact_name") or "").strip().lower()
    in_email = (lead_data.get("email") or "").strip().lower()
    in_phone = re.sub(r"\D", "", lead_data.get("phone") or "")

    best_match = None
    best_score = 0.0

    for r in existing:
        ex_email = (r["email"] or "").strip().lower()
        ex_phone = re.sub(r"\D", "", r["phone"] or "")

        if in_email and ex_email and in_email == ex_email:
            return {
                "is_duplicate": True,
                "similarity_score": 100.0,
                "matched_lead": dict(r),
                "match_reason": "Exact email match",
            }
        if in_phone and len(in_phone) >= 8 and ex_phone and in_phone[-10:] == ex_phone[-10:]:
            return {
                "is_duplicate": True,
                "similarity_score": 98.0,
                "matched_lead": dict(r),
                "match_reason": "Exact phone match",
            }

        org_sim = fuzz.token_sort_ratio(in_org, (r["organization_name"] or "").lower())
        contact_sim = fuzz.token_sort_ratio(in_contact, (r["contact_name"] or "").lower())
        combined = round(0.65 * org_sim + 0.35 * contact_sim, 1)
        if org_sim >= 85 and combined < org_sim:
            combined = round(org_sim, 1)

        if combined > best_score:
            best_score = combined
            best_match = dict(r)

    if best_match and best_score >= threshold:
        return {
            "is_duplicate": True,
            "similarity_score": best_score,
            "matched_lead": best_match,
            "match_reason": f"Fuzzy organization/contact similarity ({best_score}% >= {threshold}%)",
        }

    return {"is_duplicate": False, "similarity_score": best_score, "matched_lead": None, "match_reason": None}


def merge_lead(conn, target_id: int, merge_data: Dict[str, Any], actor_role: str = "Sales Manager") -> Optional[Dict[str, Any]]:
    row = conn.execute("SELECT * FROM leads WHERE id = ?", (target_id,)).fetchone()
    if not row:
        return None
    existing = dict(row)

    new_notes = (merge_data.get("inquiry_notes") or "").strip()
    combined_notes = existing["inquiry_notes"]
    if new_notes and new_notes not in combined_notes:
        combined_notes = f"{combined_notes}\n[Merged Inquiry]: {new_notes}".strip()

    updated = {
        "email": existing["email"] or merge_data.get("email") or "",
        "phone": existing["phone"] or merge_data.get("phone") or "",
        "contact_role": merge_data.get("contact_role") or existing["contact_role"],
        "estimated_value_lakhs": max(
            float(existing["estimated_value_lakhs"]),
            float(merge_data.get("estimated_value_lakhs") or 0),
        ),
        "consent_status": (
            "Opted-In"
            if merge_data.get("consent_status") == "Opted-In"
            else existing["consent_status"]
        ),
        "inquiry_notes": combined_notes,
        "interaction_count": int(existing["interaction_count"]) + 1,
        "engagement_score": min(0.99, float(existing["engagement_score"]) + 0.08),
    }

    merged_for_score = {**existing, **updated}
    weights = get_scoring_weights(conn)
    score, prob, tier, breakdown = ml_engine.score_lead(merged_for_score, weights)

    conn.execute(
        """
        UPDATE leads
        SET email = ?, phone = ?, contact_role = ?, estimated_value_lakhs = ?,
            consent_status = ?, inquiry_notes = ?, interaction_count = ?,
            engagement_score = ?, conversion_score = ?, ml_probability = ?,
            priority_tier = ?, score_breakdown = ?, updated_at = ?
        WHERE id = ?
        """,
        (
            updated["email"],
            updated["phone"],
            updated["contact_role"],
            updated["estimated_value_lakhs"],
            updated["consent_status"],
            updated["inquiry_notes"],
            updated["interaction_count"],
            updated["engagement_score"],
            score,
            prob,
            tier,
            json.dumps(breakdown),
            utc_now(),
            target_id,
        ),
    )
    log_audit(
        conn,
        actor_role,
        "LEAD_MERGED",
        "lead",
        target_id,
        "ALLOWED",
        f"Merged duplicate inquiry into {existing['organization_name']} (interaction_count={updated['interaction_count']}).",
    )
    conn.commit()
    return dict(conn.execute("SELECT * FROM leads WHERE id = ?", (target_id,)).fetchone())
