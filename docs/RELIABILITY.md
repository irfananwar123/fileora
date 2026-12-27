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

## Provider circuit breaker (Phase 5)

`fileora/circuit_breaker.py` adds a small dependency-free per-worker circuit
breaker used by Cashfree calls in `fileora/billing.py`:

- After `CASHFREE_CIRCUIT_FAILURE_THRESHOLD` (default `5`) consecutive failed
  outbound calls (network errors, timeouts, HTTP 408/425/429/5xx, or a
  non-JSON/unexpected provider response), the breaker opens.
- While open, calls fail fast with HTTP `503` ("payment provider is temporarily
  unavailable") without contacting Cashfree, protecting request threads during
  an outage.
- After `CASHFREE_CIRCUIT_RESET_SECONDS` (default `30`), one half-open probe is
  allowed through. Success closes the breaker; failure reopens it.
- HTTP 4xx responses mean the provider is reachable and do not trip the
  breaker; a successful call resets the failure count.

The breaker is per process (like the metrics buffer); with multiple Gunicorn
workers each worker opens independently after its own threshold. It is
configured through `CASHFREE_CIRCUIT_FAILURE_THRESHOLD` and
`CASHFREE_CIRCUIT_RESET_SECONDS` (also settable via `app.config`).

## Dead-letter queue and admin requeue

Jobs that exhaust `JOB_MAX_ATTEMPTS` retries (or are recovered as stale after
exhausting attempts) remain `FAILED` and emit a `job_dead_letter` audit event.
The failed jobs form the dead-letter queue:

- `GET /api/admin/dlq` - bounded list (50 most recent `FAILED` jobs) with
  attempt counts and owner email.
- `POST /api/admin/jobs/<job_id>/requeue` - admin-only, CSRF-protected; resets
  the job to `QUEUED`, clears `error`/timestamps and `attempts`, wakes the
  worker, and writes a `job_requeued` event. Only `FAILED` jobs can be
  requeued (`409` otherwise, `404` when missing).
- The admin Jobs table renders a "Requeue" button for `FAILED` rows.

No new table is needed; the queue is the existing `jobs` table filtered by
status, so there is no migration for DLQ support.

## Checkout idempotency keys

`POST /api/billing/checkout` accepts an optional `Idempotency-Key` header
(8-128 characters of `[A-Za-z0-9._:-]`). The web client sends a generated key
per checkout attempt.

- The key is stored on the order (`billing_orders.idempotency_key`) with a
  unique partial index on `(user_id, idempotency_key)`.
- Replaying the same key with the same plan/amount returns the original
  `orderId`/`paymentSessionId` with `Idempotency-Replayed: true` and does not
  call Cashfree again.
- Reusing a key with different checkout details, or after a `FAILED`/expired
  attempt or `PAID` order, returns `409` and does not create a new provider
  order. Clients should start a fresh checkout with a new key.
- Requests without the header still work (backward compatible).

### Schema migration and rollback plan (idempotency)

```sql
ALTER TABLE billing_orders ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_orders_idem
  ON billing_orders(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
```

Applied automatically and idempotently by `ensure_schema_upgrades()` on startup
(PostgreSQL `ADD COLUMN IF NOT EXISTS`, SQLite `PRAGMA table_info` check). The
column is nullable and additive; existing orders keep working.

**Rollback:** deploy the previous application version (it ignores the column).
Optionally, after reverting code, run
`DROP INDEX IF EXISTS idx_billing_orders_idem;` and
`ALTER TABLE billing_orders DROP COLUMN IF EXISTS idempotency_key;` on
PostgreSQL (SQLite 3.35+ supports `DROP COLUMN` for the column after dropping
the index). Leaving the column/index in place is safe. Take a logical backup
with `python scripts/backup.py` before deploying if a restore path is desired.

### Verification

`tests/test_fast_scalable.py` covers circuit-breaker state transitions,
fast-fail without provider calls, 4xx not tripping the breaker, checkout key
replay/conflict/failed/paid cases and the DLQ list/requeue flow.
