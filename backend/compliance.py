import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from genai_copilot import _call_llm_text

COMPETITOR_BRANDS = [
    "herceptin",
    "keytruda",
    "opdivo",
    "avastin",
    "humira",
    "eliquis",
    "xarelto",
    "lipitor",
    "crestor",
    "revlimid",
    "imbruvica",
]

SAFE_REWRITE_MAP = [
    (re.compile(r"\b100%\s*safe\b", re.I), "backed by clinical safety monitoring per approved label"),
    (re.compile(r"\bno\s+side\s+effects\b", re.I), "a well-characterized safety profile per prescribing information"),
    (re.compile(r"\bzero\s+side\s+effects\b", re.I), "documented safety tolerances in clinical studies"),
    (re.compile(r"\bzero\s+risk\b", re.I), "managed clinical risk profile"),
    (re.compile(r"\bcompletely\s+safe\b", re.I), "evaluated for safety under standard clinical protocols"),
    (re.compile(r"\bguaranteed\s+cure\b", re.I), "targeted therapeutic option"),
    (re.compile(r"\bmiracle\s+cure\b", re.I), "evidence-based therapy"),
    (re.compile(r"\b100%\s*effective\b", re.I), "demonstrated clinical efficacy in pivotal trials"),
    (re.compile(r"\brisk-free\b", re.I), "clinically monitored"),
]


def scan_promotional_text(text: str, lead: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Scan promotional outreach text for Indian UCPMP 2024/2025 and DPDP Act violations."""
    raw = text or ""
    flagged: List[Dict[str, Any]] = []

    def add_flag(phrase: str, category: str, severity: str, remediation: str, start: int, end: int):
        flagged.append(
            {
                "phrase": phrase,
                "category": category,
                "severity": severity,
                "remediation": remediation,
                "start": start,
                "end": end,
            }
        )

    # 1. Unqualified Safety / Efficacy Claims (UCPMP Clause 4/5)
    safety_patterns = [
        r"\b100%\s*safe\b",
        r"\bno\s+side\s+effects\b",
        r"\bzero\s+side\s+effects\b",
        r"\bzero\s+risk\b",
        r"\bcompletely\s+safe\b",
        r"\bguaranteed\s+cure\b",
        r"\bmiracle\s+cure\b",
        r"\b100%\s*effective\b",
        r"\brisk-free\b",
        r"\bfree\s+of\s+adverse\s+effects\b",
    ]
    for pat in safety_patterns:
        for m in re.finditer(pat, raw, re.I):
            add_flag(
                m.group(0),
                "Unqualified Safety / Efficacy Claim (UCPMP Clause 4)",
                "Violation",
                "Remove absolute safety/cure claims; state only approved indication and reference full prescribing information.",
                m.start(),
                m.end(),
            )

    # 2. Competitor Brand Disparagement / Unauthorized Rival Naming (UCPMP Clause 6)
    disparage_patterns = [
        r"\b(?:inferior|toxic|useless|obsolete|dangerous|substandard)\b(?:\s+(?:to|than|compared\s+to)\s+[A-Za-z0-9\-]+)?",
        r"\bfails\s+(?:against|compared\s+to)\b",
    ]
    for pat in disparage_patterns:
        for m in re.finditer(pat, raw, re.I):
            add_flag(
                m.group(0),
                "Competitor Disparagement (UCPMP Clause 6)",
                "Violation",
                "UCPMP prohibits disparaging rival pharmaceutical brands or therapies. Focus strictly on verified product attributes.",
                m.start(),
                m.end(),
            )

    for brand in COMPETITOR_BRANDS:
        for m in re.finditer(rf"\b{re.escape(brand)}\b", raw, re.I):
            add_flag(
                m.group(0),
                "Competitor Brand Reference (UCPMP Clause 6)",
                "Warning",
                f"Naming rival brand '{m.group(0)}' requires peer-reviewed comparative clinical data and prior medical-legal approval.",
                m.start(),
                m.end(),
            )

    # 3. Prohibited HCP Gifting / Hospitality Inducements (UCPMP Clause 7/8 — ₹1,000 cap)
    gift_patterns = [
        r"\b(?:cash|gift\s*card|gift\s*voucher|shopping\s*voucher|gold\s*coin|personal\s*travel|vacation|resort\s*stay|paid\s*holiday|luxury\s*gift|spouse\s*travel)\b",
        r"\b(?:free\s+hotel|complimentary\s+flight|sponsored\s+trip|dinner\s+cruise|entertainment\s+ticket)\b",
    ]
    for pat in gift_patterns:
        for m in re.finditer(pat, raw, re.I):
            add_flag(
                m.group(0),
                "Prohibited HCP Gift / Hospitality (UCPMP Clause 7)",
                "Violation",
                "UCPMP 2024 strictly bans cash, gift cards, personal travel, and hospitality for HCPs or family members.",
                m.start(),
                m.end(),
            )

    # Gift/brand reminder value > ₹1,000
    for m in re.finditer(r"(?:gift|reminder|hamper|merchandise|token)[^.\n]{0,40}?(?:rs\.?|inr|₹)\s*([\d,]+)", raw, re.I):
        num_str = m.group(1).replace(",", "")
        try:
            amt = float(num_str)
            if amt > 1000:
                add_flag(
                    m.group(0),
                    "Brand Reminder Exceeds ₹1,000 Cap (UCPMP Clause 7)",
                    "Violation",
                    f"Declared item value ₹{int(amt):,} exceeds the UCPMP ₹1,000 brand reminder ceiling.",
                    m.start(),
                    m.end(),
                )
        except ValueError:
            pass

    # 4. Free Sample Rules (≤12 packs/drug/HCP/year + signed HCP request required)
    for m in re.finditer(r"(\d+)\s*(?:free\s+)?(?:sample|packs?|boxes|vials)\b", raw, re.I):
        qty = int(m.group(1))
        context_slice = raw[max(0, m.start() - 35):min(len(raw), m.end() + 35)].lower()
        if ("sample" in context_slice or "free" in context_slice or "complimentary" in context_slice) and qty > 12:
            add_flag(
                m.group(0),
                "Free Sample Limit Exceeded (>12 packs/year, UCPMP Clause 5)",
                "Violation",
                f"Sample offer of {qty} packs exceeds the UCPMP limit of 12 packs per drug per HCP per year.",
                m.start(),
                m.end(),
            )

    if re.search(r"\b(?:free\s+samples?|complimentary\s+samples?|starter\s+packs?)\b", raw, re.I):
        if not re.search(r"\bsigned\s+(?:hcp\s+)?request\b", raw, re.I):
            m = re.search(r"\b(?:free\s+samples?|complimentary\s+samples?|starter\s+packs?)\b", raw, re.I)
            add_flag(
                m.group(0),
                "Free Sample Missing Signed HCP Request (UCPMP Clause 5)",
                "Warning",
                "Include confirmation that free samples are dispatched only against a signed written HCP request (≤12 packs/year).",
                m.start(),
                m.end(),
            )

    violations = sum(1 for f in flagged if f["severity"] == "Violation")
    warnings = sum(1 for f in flagged if f["severity"] == "Warning")

    if violations > 0:
        status = "Violation"
        score = max(15, 100 - violations * 28 - warnings * 10)
    elif warnings > 0:
        status = "Warning"
        score = max(65, 100 - warnings * 15)
    else:
        status = "Pass"
        score = 100

    dpdp_suppressed = False
    suppression_until = ""
    if lead:
        sup_raw = (lead.get("suppression_until") or "").strip()
        if lead.get("consent_status") == "Opted-Out" and sup_raw:
            suppression_until = sup_raw
            try:
                dt = datetime.fromisoformat(sup_raw.replace("Z", "+00:00"))
                if dt > datetime.now(timezone.utc):
                    dpdp_suppressed = True
            except Exception:
                dpdp_suppressed = True

    summary = (
        "All UCPMP 2024/2025 promotional guardrails passed."
        if status == "Pass"
        else f"Detected {violations} violation(s) and {warnings} warning(s) under UCPMP 2024/2025."
    )

    return {
        "status": status,
        "score": score,
        "summary": summary,
        "violations_count": violations,
        "warnings_count": warnings,
        "flagged_phrases": flagged,
        "dpdp_suppressed": dpdp_suppressed,
        "suppression_until": suppression_until,
    }


def fix_ucpmp_violations(text: str, scan_result: Dict[str, Any]) -> Dict[str, Any]:
    """Rewrite flagged promotional text into UCPMP 2024/2025 compliant B2B pharma copy."""
    if scan_result.get("status") == "Pass":
        return {"fixed_text": text, "provider": "no-change", "ai_provider": "no-change"}

    prompt = (
        "Rewrite the following B2B pharmaceutical email/note to be 100% compliant with Indian UCPMP 2024/2025:\n"
        "- Remove absolute safety/cure claims ('100% safe', 'no side effects', 'guaranteed cure').\n"
        "- Remove competitor brand names or disparagement.\n"
        "- Remove any cash, gift cards, hospitality, or gifts above ₹1,000.\n"
        "- Keep sample offers strictly <=12 packs/year only against a signed HCP request (or remove non-compliant offers).\n"
        "- Preserve professional commercial tone.\n\n"
        f"Flagged issues: {[f['category'] for f in scan_result.get('flagged_phrases', [])]}\n\n"
        f"Original text:\n{text}"
    )
    ai_text, provider = _call_llm_text(
        prompt,
        "You are an Indian Pharmaceutical Regulatory & UCPMP 2024 Compliance Reviewer. Return only the compliant rewritten text.",
    )
    if ai_text:
        return {"fixed_text": ai_text, "provider": provider, "ai_provider": provider}

    # Deterministic safe rewrite fallback
    fixed = text
    for pat, repl in SAFE_REWRITE_MAP:
        fixed = pat.sub(repl, fixed)

    for brand in COMPETITOR_BRANDS:
        fixed = re.sub(rf"\b{re.escape(brand)}\b", "existing standard-of-care alternatives", fixed, flags=re.I)

    fixed = re.sub(
        r"\b(?:inferior|toxic|useless|obsolete|dangerous|substandard)\s+(?:to|than|compared\s+to)?\s*[A-Za-z0-9\-]*",
        "differentiated from standard alternatives",
        fixed,
        flags=re.I,
    )
    fixed = re.sub(
        r"[^\n.]*\b(?:cash|gift\s*card|gift\s*voucher|shopping\s*voucher|gold\s*coin|personal\s*travel|vacation|resort\s*stay|paid\s*holiday|luxury\s*gift|spouse\s*travel|free\s+hotel|complimentary\s+flight|sponsored\s+trip|dinner\s+cruise)\b[^\n.]*[.\n]?",
        "We would be pleased to share peer-reviewed scientific dossiers and commercial SLA documentation. ",
        fixed,
        flags=re.I,
    )
    fixed = re.sub(
        r"[^\n.]*(?:gift|reminder|hamper|merchandise|token)[^.\n]{0,40}?(?:rs\.?|inr|₹)\s*[\d,]+[^\n.]*[.\n]?",
        "",
        fixed,
        flags=re.I,
    )
    fixed = re.sub(
        r"(\d+)\s*(?:free\s+)?(sample|packs?|boxes|vials)\b",
        lambda m: "up to 12 sample packs (subject to a signed HCP request)" if int(m.group(1)) > 12 else f"{m.group(1)} {m.group(2)} (subject to a signed HCP request)",
        fixed,
        flags=re.I,
    )
    if re.search(r"\b(?:free\s+samples?|complimentary\s+samples?|starter\s+packs?)\b", fixed, re.I) and not re.search(r"\bsigned\s+(?:hcp\s+)?request\b", fixed, re.I):
        fixed = re.sub(
            r"\b(free\s+samples?|complimentary\s+samples?|starter\s+packs?)\b",
            r"\1 (up to 12 packs/year upon signed HCP request)",
            fixed,
            flags=re.I,
        )

    return {"fixed_text": fixed.strip(), "provider": "offline-nlp", "ai_provider": "offline-nlp"}


def compute_suppression_until(days: int = 90) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def is_dpdp_suppressed(lead: Dict[str, Any]) -> bool:
    if lead.get("consent_status") != "Opted-Out":
        return False
    sup = (lead.get("suppression_until") or "").strip()
    if not sup:
        return True
    try:
        dt = datetime.fromisoformat(sup.replace("Z", "+00:00"))
        return dt > datetime.now(timezone.utc)
    except Exception:
        return True
