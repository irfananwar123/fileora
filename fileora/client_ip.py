"""Verify the Cloudflare Worker's signed original-client-IP headers.

The Worker is the only party that knows the HMAC shared secret. Direct
requests to Render cannot produce a valid signature, so they keep using the
normal ``ProxyFix``/``REMOTE_ADDR`` path unchanged. Client-supplied
``X-Forwarded-For`` or ``X-File to PDF-*`` headers are never trusted here unless
the HMAC and timestamp verify against the shared secret.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import time

CLIENT_IP_HEADER = "X-File to PDF-Client-IP"
CLIENT_IP_TIMESTAMP_HEADER = "X-File to PDF-Client-IP-Timestamp"
CLIENT_IP_SIGNATURE_HEADER = "X-File to PDF-Client-IP-Signature"
SIGNATURE_VERSION = "fileora-client-ip-v1"
MIN_SECRET_BYTES = 32
DEFAULT_MAX_AGE_SECONDS = 120
MAX_FUTURE_SKEW_SECONDS = 30


def client_ip_signature(secret: str, timestamp: str, client_ip: str) -> str:
    """Return the lowercase hex HMAC for a signed client-IP header set."""
    message = f"{SIGNATURE_VERSION}\n{timestamp}\n{client_ip}".encode("utf-8")
    return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()


def verify_signed_client_ip(
    headers,
    secret: str,
    *,
    now: int | None = None,
    max_age: int = DEFAULT_MAX_AGE_SECONDS,
) -> str | None:
    """Return the verified client IP, or ``None`` when anything is invalid.

    The timestamp is part of the signed message and must be within the allowed
    skew/window. All three headers are required; a partial, malformed, expired,
    or wrongly signed header set is ignored rather than partially trusted.
    """
    if not isinstance(secret, str):
        return None
    secret = secret.strip()
    if len(secret.encode("utf-8")) < MIN_SECRET_BYTES:
        return None

    raw_ip = str(headers.get(CLIENT_IP_HEADER) or "").strip()
    timestamp_raw = str(headers.get(CLIENT_IP_TIMESTAMP_HEADER) or "").strip()
    supplied_signature = str(headers.get(CLIENT_IP_SIGNATURE_HEADER) or "").strip().lower()
    if not raw_ip or not timestamp_raw or not supplied_signature:
        return None
    if len(raw_ip) > 45 or len(timestamp_raw) > 20 or len(supplied_signature) != 64:
        return None
    if any(ord(char) < 33 or ord(char) > 126 for char in raw_ip):
        return None
    if not timestamp_raw.isdigit():
        return None
    try:
        ip = ipaddress.ip_address(raw_ip)
    except ValueError:
        return None

    timestamp = int(timestamp_raw)
    current = int(time.time()) if now is None else int(now)
    age = current - timestamp
    if age > max(1, int(max_age)) or age < -MAX_FUTURE_SKEW_SECONDS:
        return None
    expected = client_ip_signature(secret, timestamp_raw, raw_ip)
    if not hmac.compare_digest(expected, supplied_signature):
        return None
    return str(ip)
