"""Bounded in-process rate limiting and abuse-delay helpers.

The limiter is deliberately small and dependency-free. It is a speed bump in
front of expensive work (password hashing, database queries, file uploads), not
an authorization decision. Keys are capped so a bot using random emails/IPs
cannot grow memory without bound.
"""

from __future__ import annotations

import threading
import time


class SlidingWindowLimiter:
    """Thread-safe sliding-window limiter with a hard cap on stored keys."""

    def __init__(self, max_keys: int = 8192) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, tuple[list[float], int]] = {}
        self._max_keys = max(64, int(max_keys))
        self._last_cleanup = 0.0

    def hit(self, key: str, limit: int, window: int) -> int | None:
        """Record one attempt; return Retry-After seconds when over the limit."""
        now = time.monotonic()
        limit = max(1, int(limit))
        window = max(1, int(window))
        with self._lock:
            entry = self._hits.get(key)
            hits = [stamp for stamp in (entry[0] if entry else []) if now - stamp < window]
            if len(hits) >= limit:
                self._hits[key] = (hits, window)
                self._cleanup(now)
                return max(1, int(window - (now - hits[0])) + 1)
            hits.append(now)
            self._hits[key] = (hits, window)
            self._cleanup(now)
        return None

    def _cleanup(self, now: float) -> None:
        if now - self._last_cleanup > 60:
            self._last_cleanup = now
            for item in [
                key for key, (stamps, window) in self._hits.items()
                if not stamps or now - stamps[-1] > window * 2
            ]:
                self._hits.pop(item, None)
        if len(self._hits) <= self._max_keys:
            return
        # Still too many live keys (e.g. distributed random emails). Drop the
        # oldest inserted keys; dict preserves insertion order.
        for stale in list(self._hits.keys())[: len(self._hits) - self._max_keys]:
            self._hits.pop(stale, None)

    def clear(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
            self._last_cleanup = 0.0


limiter = SlidingWindowLimiter()


def reset_rate_limits() -> None:
    """Test/support helper: forget all rate-limit windows."""
    limiter.reset()


def retry_after_for(scope: str, key: str, limit: int, window: int) -> int | None:
    return limiter.hit(f"{scope}|{key}", limit, window)


def clear_scope_key(scope: str, key: str) -> None:
    limiter.clear(f"{scope}|{key}")


def user_retry_after(config, scope: str, user_id: str, limit: int, window: int) -> int | None:
    """Per-authenticated-user limit. Tests stay fast unless limits are forced."""
    if config.get("TESTING") and not config.get("FORCE_RATE_LIMITS"):
        return None
    return retry_after_for(scope, str(user_id), limit, window)


def sleep_auth_delay(config, attempt: int = 1) -> None:
    """Small delay after failed credentials to slow bots without tying up workers."""
    try:
        base_ms = int((getattr(config, "config", config) or {}).get("AUTH_FAILURE_DELAY_MS", 200))
    except Exception:
        base_ms = 200
    if base_ms <= 0:
        return
    delay = min(2.0, (base_ms / 1000.0) * max(1, min(4, int(attempt))))
    if delay > 0:
        time.sleep(delay)
