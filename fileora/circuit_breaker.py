"""Small, dependency-free circuit breaker for outbound provider calls.

The breaker is per worker process. It protects request threads from hammering
a provider that is already failing: after ``failure_threshold`` consecutive
transient failures it opens, calls fail fast for ``reset_seconds``, then one
half-open probe decides whether to close again.

It is deliberately separate from retries in ``fileora.resilience``: retries
handle a single blip, the breaker handles a sustained provider outage.
"""

from __future__ import annotations

import threading
import time

CLOSED = "closed"
OPEN = "open"
HALF_OPEN = "half_open"


class CircuitOpenError(RuntimeError):
    """Raised when a call is rejected because the breaker is open."""

    def __init__(self, name: str, retry_after: float = 0.0) -> None:
        self.name = name
        self.retry_after = max(0.0, float(retry_after or 0.0))
        super().__init__(f"Circuit '{name}' is open; retry in {self.retry_after:.1f}s")


class CircuitBreaker:
    def __init__(
        self,
        name: str = "provider",
        *,
        failure_threshold: int = 5,
        reset_seconds: float = 30.0,
        clock=time.monotonic,
    ) -> None:
        self.name = name
        self._clock = clock
        self._lock = threading.Lock()
        self._failure_threshold = max(1, int(failure_threshold))
        self._reset_seconds = max(1.0, float(reset_seconds))
        self._state = CLOSED
        self._failures = 0
        self._opened_at = 0.0
        self._half_open_in_flight = False

    def configure(self, *, failure_threshold: int | None = None, reset_seconds: float | None = None) -> None:
        with self._lock:
            if failure_threshold is not None:
                self._failure_threshold = max(1, int(failure_threshold))
            if reset_seconds is not None:
                self._reset_seconds = max(1.0, float(reset_seconds))

    def reset(self) -> None:
        with self._lock:
            self._state = CLOSED
            self._failures = 0
            self._opened_at = 0.0
            self._half_open_in_flight = False

    @property
    def state(self) -> str:
        with self._lock:
            return self._state

    @property
    def failures(self) -> int:
        with self._lock:
            return self._failures

    def allow(self) -> bool:
        """Return True if a call may proceed; reserves the half-open probe."""
        now = self._clock()
        with self._lock:
            if self._state == CLOSED:
                return True
            if self._state == OPEN:
                if now - self._opened_at < self._reset_seconds:
                    return False
                self._state = HALF_OPEN
                self._half_open_in_flight = True
                return True
            # HALF_OPEN: only one probe at a time.
            if self._half_open_in_flight:
                return False
            self._half_open_in_flight = True
            return True

    def retry_after(self) -> float:
        now = self._clock()
        with self._lock:
            if self._state != OPEN:
                return 0.0
            return max(0.0, self._reset_seconds - (now - self._opened_at))

    def record_success(self) -> None:
        with self._lock:
            self._state = CLOSED
            self._failures = 0
            self._opened_at = 0.0
            self._half_open_in_flight = False

    def record_failure(self) -> None:
        now = self._clock()
        with self._lock:
            if self._state == HALF_OPEN:
                self._state = OPEN
                self._opened_at = now
                self._half_open_in_flight = False
                return
            self._failures += 1
            if self._failures >= self._failure_threshold:
                self._state = OPEN
                self._opened_at = now
                self._half_open_in_flight = False


# Shared per-process breaker for Cashfree API calls.
cashfree_breaker = CircuitBreaker("cashfree", failure_threshold=5, reset_seconds=30.0)
