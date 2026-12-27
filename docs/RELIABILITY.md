# Reliability: timeouts, retries and backoff

This document describes how Fileora bounds slow dependencies and retries
transient failures without duplicating side effects.

## Outbound HTTP calls (Cashfree)

All Cashfree calls go through `fileora.billing._request_json`:

| Protection | Behaviour |
| --- | --- |
| Socket timeout | Every call passes `CASHFREE_TIMEOUT_SECONDS` (default 15s, range 1-60s) to `urlopen`, so a stalled provider cannot hold a Gunicorn thread indefinitely. |
| Safe retries | Only idempotent methods (`GET`, `HEAD`, `OPTIONS`) are retried. `POST /orders` (checkout creation) is attempted once; a timeout never creates a duplicate order automatically. |
| Retryable failures | Network errors, socket timeouts, invalid/truncated JSON on a safe GET, and HTTP `408`, `425`, `429`, `500`, `502`, `503`, `504`. Other `4xx` responses (for example `400`, `401`, `404`) fail immediately. |
| Backoff | Exponential with equal jitter: delay is between half and the full capped exponential value (`base * 2^(attempt-1)`). Defaults: base 0.5s, cap 8s, 2 retries (3 attempts total). |
| `Retry-After` | For `429`/`5xx`, an integer/date `Retry-After` header is honoured when it fits inside the configured retry cap. If the provider asks for longer than the cap, Fileora stops retrying instead of blocking a request thread. |
| Tracing | One child `CLIENT` span represents the whole logical provider call; `fileora.retry.attempts` records how many tries were needed. Only method, host, path and status are recorded — never headers, query strings or bodies. |
| Logging | Retry warnings contain only method, HTTP status/exception type, delay and attempt count. Final provider error bodies are redacted and truncated before logging. |

Order creation (`POST`) still uses a hard timeout but is never auto-retried by
Fileora. If the user retries checkout, a new Fileora order ID is generated and
the previous local order is marked failed on error.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CASHFREE_TIMEOUT_SECONDS` | `15` | Socket timeout per provider attempt (1-60s) |
| `CASHFREE_MAX_RETRIES` | `2` | Extra attempts for idempotent GET calls (0-5) |
| `CASHFREE_RETRY_BASE_SECONDS` | `0.5` | Initial exponential backoff base |
| `CASHFREE_RETRY_MAX_SECONDS` | `8` | Maximum backoff and Retry-After cap |

Set `CASHFREE_MAX_RETRIES=0` to disable retries immediately (for example
during a provider incident). The timeout still applies.

## Database timeouts

Existing protections in `fileora/db.py`:

- PostgreSQL pool acquire timeout `DB_POOL_TIMEOUT` (default 3s) and per-worker
  bounded pool (`DB_POOL_MIN`/`DB_POOL_MAX`).
- PostgreSQL connect timeout 10s, TCP keepalives, and transaction-local
  `statement_timeout` / `idle_in_transaction_session_timeout` (default 60s).
- Per-process fail-fast circuit breaker (`DB_FAIL_FAST_SECONDS`, default 30s)
  with exponential delay while the database is unreachable.
- SQLite `busy_timeout` 30s in development.
- Worker claim backoff (1s doubling to 30s) and maintenance loop backoff
  (5s doubling to 120s) with jitter when the database is unavailable.

## Conversion job retries

Temporary conversion failures (I/O, transient worker errors) are retried up to
`JOB_MAX_ATTEMPTS` (default 3 total attempts). Backoff is persisted in the
database so restarts and multiple workers cannot bypass it:

- `jobs.next_attempt_at` stores the earliest time a `QUEUED` job may be
  claimed. Workers atomically claim only jobs with `next_attempt_at IS NULL OR
  next_attempt_at <= now`.
- `JOB_RETRY_BASE_SECONDS` (default 2s) and `JOB_RETRY_MAX_SECONDS` (default
  30s) control exponential backoff with jitter.
- Non-retryable validation errors (`ValueError`) and processing timeouts
  (`ProcessingTimeout`) fail immediately. Cancellation is terminal.
- Interrupted jobs recovered after a crash are requeued immediately (their
  original attempt was already counted); jobs that exhausted attempts are
  marked failed.
- Retry events are written to `events` (`job_retry`) with the attempt number
  and delay; user-facing job messages show `Retry` and the attempt count.

### Schema migration and rollback plan

The only schema change in this item is one nullable column:

```sql
ALTER TABLE jobs ADD COLUMN next_attempt_at TEXT;
```

- **Migration:** applied automatically and idempotently by
  `ensure_schema_upgrades()` on startup — `ADD COLUMN IF NOT EXISTS` on
  PostgreSQL and a `PRAGMA table_info(jobs)` check on SQLite. It is additive;
  existing rows keep their data and get `NULL` (meaning immediately eligible).
- **Rollback (code):** deploy the previous application version. Old code
  ignores `next_attempt_at`; no data migration is required, and retries fall
  back to immediate requeue.
- **Rollback (optional column removal):** only after reverting code, run
  `ALTER TABLE jobs DROP COLUMN IF EXISTS next_attempt_at;` on PostgreSQL, or
  `ALTER TABLE jobs DROP COLUMN next_attempt_at;` on SQLite 3.35+. Leaving the
  column in place is also safe and avoids a destructive DDL step.
- Take a pre-deploy logical backup with `python scripts/backup.py` before
  deploying if you want the standard restore path described in
  [docs/BACKUPS.md](BACKUPS.md).

## Inbound payment webhooks

Cashfree/Stripe/Razorpay retries are handled by the provider. Fileora does not
synchronously retry webhook processing; instead verified events are inserted
into `billing_events` in the same transaction as the plan update, so a failed
update rolls back both and a provider retry can apply it exactly once
(idempotent replay receipt).

## Verification

- `tests/test_retries_timeouts.py` covers backoff bounds, `Retry-After`
  parsing, GET retry vs POST no-retry, non-retryable 4xx, timeout propagation,
  retry log secret safety, durable delayed job claims, temporary vs terminal
  worker failures, unexpected-worker retries, recovery clearing delays, and
  the SQLite upgrade path from an old schema.
- `tests/test_regressions.py::test_bounded_retries_on_temporary_failure`
  verifies end-to-end bounded retries.
- `tests/test_security_hardening.py` verifies existing Cashfree billing flows
  still pass with timeouts/retry wiring.
