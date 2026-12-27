"""Small, dependency-free helpers for timeouts, retries and backoff.

Outbound provider calls use the retry policy here only when the operation is
safe to repeat (read-only HTTP methods). Non-idempotent calls such as creating
a payment order must still have a timeout but are never retried automatically,
so a slow provider response cannot create duplicate orders or charges.

Backoff is exponential with equal jitter: the delay is between half and the
full capped exponential value, which avoids synchronized retries from many
workers without making the first retry needlessly slow.
"""

from __future__ import annotations

import random
import re
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

# Transient upstream HTTP statuses that are safe to retry for idempotent calls.
RETRYABLE_HTTP_STATUSES = frozenset({408, 425, 429, 500, 502, 503, 504})
IDEMPOTENT_HTTP_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def retry_delay(
    attempt: int,
    *,
    base_seconds: float,
    max_seconds: float,
    rng=random.uniform,
) -> float:
    """Return the delay before retry number ``attempt`` (1-based).

    ``attempt=1`` is the wait after the first failed try. The result is in
    ``[raw / 2, raw]`` where ``raw = min(max_seconds, base_seconds * 2 **
    (attempt - 1))``, so it is always bounded and cannot grow unboundedly.
    """
    try:
        number = max(1, int(attempt))
    except (TypeError, ValueError):
        number = 1
    base = max(0.0, float(base_seconds or 0.0))
    cap = max(0.0, float(max_seconds or 0.0))
    if base <= 0.0 or cap <= 0.0:
        return 0.0
    raw = min(cap, base * (2 ** (number - 1)))
    jitter = rng(0.0, 0.5) if raw > 0 else 0.0
    return min(cap, max(0.0, raw * (0.5 + jitter)))


def parse_retry_after(value: object) -> float | None:
    """Parse an HTTP ``Retry-After`` header (seconds or HTTP-date).

    Returns a non-negative number of seconds, or ``None`` when the header is
    absent/invalid. Very large values are preserved so callers can decide not
    to block a request for an unreasonable amount of time.
    """
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    if re.fullmatch(r"\d+(?:\.\d+)?", text):
        try:
            return max(0.0, min(float(text), 86400.0))
        except ValueError:
            return None
    try:
        moment = parsedate_to_datetime(text)
        if moment is None:
            return None
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        delta = (moment - datetime.now(timezone.utc)).total_seconds()
        return max(0.0, min(delta, 86400.0))
    except (TypeError, ValueError, OverflowError):
        return None


def future_utc_iso(seconds: float) -> str:
    """Timestamp for durable delayed work, with millisecond precision."""
    moment = datetime.now(timezone.utc) + timedelta(seconds=max(0.0, float(seconds or 0.0)))
    return moment.isoformat(timespec="milliseconds")
