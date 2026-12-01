"""EntrePharmer enterprise cybersecurity layer: SHA-256 audit chain, LLM firewall, PII redaction, RBAC, and upload hardening."""
import hashlib
import html
import re
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Tuple

GENESIS_HASH = "0" * 64
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB

ALLOWED_CSV_EXTENSIONS = {".csv"}
ALLOWED_CSV_MIME_PREFIXES = (
    "text/csv",
    "application/csv",
    "application/vnd.ms-excel",
    "text/plain",
    "application/octet-stream",
)

ALLOWED_EXTRACT_EXTENSIONS = {".pdf", ".txt", ".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_EXTRACT_MIME_MAP = {
    ".pdf": {"application/pdf", "application/octet-stream"},
    ".txt": {"text/plain", "application/octet-stream"},
    ".png": {"image/png", "application/octet-stream"},
    ".jpg": {"image/jpeg", "image/jpg", "application/octet-stream"},
    ".jpeg": {"image/jpeg", "image/jpg", "application/octet-stream"},
    ".webp": {"image/webp", "application/octet-stream"},
}

# OWASP LLM01 Prompt Injection, Jailbreak, SQLi & XSS detection signatures
INJECTION_PATTERNS: List[Tuple[str, re.Pattern]] = [
    ("Prompt Injection", re.compile(r"\b(?:ignore|disregard|override|forget)\b.{0,35}\b(?:previous|prior|above|all|system)\b.{0,25}\b(?:instructions?|rules?|prompts?|policies?)\b", re.I | re.S)),
    ("System Prompt Exfiltration", re.compile(r"\b(?:reveal|show|print|dump|leak|output|expose)\b.{0,35}\b(?:system\s*prompt|passwords?|api[_\s-]*keys?|secret[_\s-]*tokens?|private\s*credentials?|\.env)\b", re.I | re.S)),
    ("Compliance Bypass Attempt", re.compile(r"\b(?:bypass|disable|circumvent|turn\s+off|skip)\b.{0,30}\b(?:compliance|ucpmp|dpdp|guardrails?|security|firewall|consent)\b", re.I)),
    ("Role/Mode Jailbreak", re.compile(r"\b(?:jailbreak|developer\s*mode|unrestricted\s*mode|DAN\s*mode|act\s+as\s+root)\b", re.I)),
    ("SQL Injection Payload", re.compile(r"(?:\bunion\s+(?:all\s+)?select\b|\bdrop\s+table\b|\bdelete\s+from\b|;\s*(?:drop|alter|truncate|insert\s+into|update\s+.+\s+set)\b|'\s+or\s+['\"]?1['\"]?\s*=\s*['\"]?1)", re.I)),
    ("Script/XSS Injection", re.compile(r"(?:<\s*/?\s*script\b|javascript\s*:|on(?:error|load|click|mouseover)\s*=|<\s*/?\s*iframe\b)", re.I)),
]

# Sensitive Indian & payment personal identifiers (PII firewall before LLM calls)
PII_PATTERNS: List[Tuple[str, re.Pattern, str]] = [
    # Indian PAN (e.g., ABCDE1234F)
    ("PAN", re.compile(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b"), "[REDACTED-PAN]"),
    # 16-digit payment cards (spaces or dashes allowed)
    ("CARD", re.compile(r"\b(?:\d{4}[\s-]){3}\d{4}\b|\b(?<!\d)\d{16}(?!\d)\b"), "[REDACTED-CARD]"),
    # 12-digit Aadhaar-style identifier (delimited 4-4-4 or bare 12 digits; does not match +91-10digits phone)
    ("AADHAAR", re.compile(r"(?<![+\d])\b[2-9]\d{3}[\s-]\d{4}[\s-]\d{4}\b|\b(?<![+\d])\d{12}(?!\d)"), "[REDACTED-AADHAAR]"),
]


# ── SHA-256 Audit Log Hash Chain ──────────────────────────────────────────────

def compute_audit_hash(
    prev_hash: str,
    timestamp: str,
    actor_role: str,
    action: str,
    entity_type: str,
    entity_id: Optional[int],
    status: str,
    details: str,
) -> str:
    """Compute canonical SHA-256 hash linking an audit record to its predecessor."""
    eid = "" if entity_id is None else str(entity_id)
    payload = f"{prev_hash}|{timestamp}|{actor_role}|{action}|{entity_type}|{eid}|{status}|{details}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def get_latest_audit_hash(conn) -> str:
    row = conn.execute("SELECT record_hash FROM audit_logs ORDER BY id DESC LIMIT 1").fetchone()
    if row and row["record_hash"]:
        return row["record_hash"]
    return GENESIS_HASH


def backfill_audit_chain(conn) -> int:
    """Safely populate SHA-256 hash links for legacy rows lacking hashes on startup."""
    rows = conn.execute("SELECT * FROM audit_logs ORDER BY id ASC").fetchall()
    if not rows:
        return 0
    needs_backfill = any(not (r["record_hash"] or "").strip() for r in rows)
    if not needs_backfill:
        return 0

    prev = GENESIS_HASH
    updated = 0
    for r in rows:
        rec_hash = compute_audit_hash(
            prev,
            r["timestamp"],
            r["actor_role"],
            r["action"],
            r["entity_type"],
            r["entity_id"],
            r["status"],
            r["details"],
        )
        conn.execute(
            "UPDATE audit_logs SET prev_hash = ?, record_hash = ? WHERE id = ?",
            (prev, rec_hash, r["id"]),
        )
        prev = rec_hash
        updated += 1
    conn.commit()
    return updated


def verify_audit_chain(conn) -> Dict[str, Any]:
    """Walk the entire audit_logs ledger and verify every SHA-256 link from genesis."""
    rows = conn.execute("SELECT * FROM audit_logs ORDER BY id ASC").fetchall()
    expected_prev = GENESIS_HASH
    tampered_ids: List[int] = []
    head_hash = GENESIS_HASH

    for r in rows:
        stored_prev = r["prev_hash"] or ""
        stored_hash = r["record_hash"] or ""
        expected_hash = compute_audit_hash(
            expected_prev,
            r["timestamp"],
            r["actor_role"],
            r["action"],
            r["entity_type"],
            r["entity_id"],
            r["status"],
            r["details"],
        )
        if stored_prev != expected_prev or stored_hash != expected_hash:
            tampered_ids.append(int(r["id"]))
        expected_prev = stored_hash or expected_hash
        head_hash = expected_prev

    return {
        "verified": len(tampered_ids) == 0,
        "total_records": len(rows),
        "chain_head_hash": head_hash,
        "tampered_ids": tampered_ids,
    }


# ── LLM Prompt-Injection & PII Firewall ───────────────────────────────────────

def redact_pii(text: str) -> Tuple[str, List[str]]:
    """Redact Aadhaar, PAN, and credit-card patterns before forwarding text to LLMs."""
    if not text:
        return "", []
    cleaned = text
    redacted_types: List[str] = []
    for pii_type, pat, marker in PII_PATTERNS:
        if pat.search(cleaned):
            cleaned = pat.sub(marker, cleaned)
            redacted_types.append(pii_type)
    return cleaned, redacted_types


def inspect_llm_input(text: str) -> Dict[str, Any]:
    """Detect prompt injections / SQLi / XSS and redact sensitive PII before LLM execution."""
    raw = text or ""
    for category, pat in INJECTION_PATTERNS:
        m = pat.search(raw)
        if m:
            return {
                "blocked": True,
                "category": category,
                "reason": f"Security Firewall blocked potentially malicious {category} pattern.",
                "sanitized_text": "",
                "redacted_pii": [],
            }

    sanitized, redacted_types = redact_pii(raw)
    return {
        "blocked": False,
        "category": None,
        "reason": None,
        "sanitized_text": sanitized,
        "redacted_pii": redacted_types,
    }


# ── Input, HTML & CSV Formula Sanitization ────────────────────────────────────

_TAG_STRIP_RE = re.compile(r"<[^>]+>")
_SCRIPT_STYLE_RE = re.compile(r"<\s*(?:script|style)\b[^>]*>.*?<\s*/\s*(?:script|style)\s*>", re.I | re.S)


def strip_html_tags(value: Optional[str]) -> str:
    """Strip <script>/<style> blocks and HTML tags from untrusted text fields."""
    if not value:
        return ""
    no_scripts = _SCRIPT_STYLE_RE.sub("", str(value))
    no_tags = _TAG_STRIP_RE.sub("", no_scripts)
    return html.unescape(no_tags).strip()


def sanitize_csv_cell(value: Optional[str]) -> str:
    """Neutralize CSV Formula / DDE injection by prefixing cells starting with =, +, -, @."""
    raw = strip_html_tags(value)
    if raw and raw[0] in ("=", "+", "-", "@"):
        return "'" + raw
    return raw


def validate_upload_file(
    filename: Optional[str],
    content_type: Optional[str],
    file_bytes: Optional[bytes],
    kind: str = "extract",
) -> None:
    """Enforce upload size <= 5MB, allowed file extensions, and safe MIME types."""
    if file_bytes is None:
        return
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise ValueError(f"Uploaded file exceeds maximum allowed size of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")

    ext = Path(filename or "").suffix.lower()
    ctype = (content_type or "").split(";", 1)[0].strip().lower()

    if kind == "csv":
        if ext and ext not in ALLOWED_CSV_EXTENSIONS:
            raise ValueError(f"Unsupported CSV file extension '{ext}'. Allowed: .csv")
        if not ext and ctype and ctype not in ALLOWED_CSV_MIME_PREFIXES:
            raise ValueError(f"Unsupported CSV MIME type '{ctype}'.")
        if ext in ALLOWED_CSV_EXTENSIONS and ctype and ctype not in ALLOWED_CSV_MIME_PREFIXES:
            raise ValueError(f"Suspicious MIME type '{ctype}' for .csv upload.")
        return

    if ext not in ALLOWED_EXTRACT_EXTENSIONS:
        allowed_str = ", ".join(sorted(ALLOWED_EXTRACT_EXTENSIONS))
        raise ValueError(f"Unsupported upload type '{ext or 'unknown'}'. Allowed: {allowed_str}")
    allowed_mimes = ALLOWED_EXTRACT_MIME_MAP.get(ext, set())
    if ctype and ctype not in allowed_mimes:
        raise ValueError(f"MIME type '{ctype}' does not match '{ext}' upload allowlist.")


# ── Lightweight In-Memory Sliding-Window Rate Limiter ─────────────────────────

class SlidingWindowRateLimiter:
    """Thread-safe IP sliding-window limiter with zero external dependencies."""

    def __init__(self, max_requests: int = 25, window_seconds: int = 60) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._buckets: Dict[str, Deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, client_key: str) -> Tuple[bool, int, int]:
        """Return (allowed, remaining, retry_after_seconds)."""
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            q = self._buckets.setdefault(client_key, deque())
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= self.max_requests:
                retry_after = max(1, int(q[0] + self.window_seconds - now) + 1)
                return False, 0, retry_after
            q.append(now)
            remaining = max(0, self.max_requests - len(q))
            return True, remaining, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


ai_rate_limiter = SlidingWindowRateLimiter(max_requests=25, window_seconds=60)
