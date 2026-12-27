# Scaling, load balancing and resilience

This document covers Phase 5 (SCALABLE) for the current free-tier stack
(Render free web service + managed PostgreSQL/Supabase + Cloudflare Pages
frontend). Nothing here requires a paid add-on; paid-only options are listed
separately so the trade-off is explicit.

## Current topology

- **Frontend:** static Next.js export (`web/out`) mirrored to
  `fileora/static/studio_app` and served by the Flask app / Cloudflare Pages.
  It is stateless and cacheable at the edge.
- **Backend:** one Gunicorn service (`app:app`) on Render free with
  `WEB_CONCURRENCY=2` workers and `THREADS=4` per worker. Requests are handled
  in-process; uploads and outputs live under `FILEORA_UPLOAD_ROOT` on the
  instance's local disk (`/tmp/fileora-files` on Render free).
- **Database:** PostgreSQL (Supabase) via `DATABASE_URL`; SQLite is only for
  local development/tests.
- **Jobs:** the `jobs` table is the durable queue. Workers claim rows
  atomically (`status='QUEUED'` and due `next_attempt_at`), so any worker
  process can process any job and jobs survive restarts. Retries use bounded
  exponential backoff with jitter; exhausted jobs remain `FAILED` as the
  dead-letter queue.
- **Billing:** Cashfree checkout + webhook; `POST /api/billing/checkout`
  supports `Idempotency-Key`, and paid activation is idempotent via
  `billing_events` receipt dedupe.
- **Health:** `GET /health` returns JSON used by Render's `healthCheckPath`
  and any external load balancer; `render.yaml` gates deploys on it.

## Statelessness: what is and is not shared

Stateless (safe on any worker/instance behind a load balancer):

- Session cookie is signed with `SECRET_KEY`; CSRF tokens and mobile access
  tokens are validated from the request/cookie/token, not from in-memory state.
- Rate limits: `Flask-Limiter` uses the configured storage; when no shared
  Redis is configured, limits are per process/memory (see below).
- Job claims, retries, progress and results live in the database.
- Checkout idempotency keys and billing receipts live in the database.
- Metrics and circuit-breaker state are per worker process; they degrade
  gracefully (independent windows) rather than breaking requests.

Not shared across instances on the free stack:

- **User uploads/outputs** are on local disk. The free Render instance has an
  ephemeral filesystem: a restart or redeploy loses files, and a second
  instance would not see the first instance's files. The database row still
  exists (jobs show as no longer downloadable after restart), which is why the
  app exposes purge buttons and docs describe backup/cleanup.
- **In-memory rate limits** (`Flask-Limiter memory://` default) are counted per
  worker/instance. That is acceptable for casual abuse but is not a strict
  global quota.
- **In-process metrics ring buffer** and **circuit breaker** are per worker.
  `/metrics` and `/api/admin/metrics` describe the serving worker. Scrape
  `/metrics` from each worker/instance for fleet-wide visibility.
- **Job worker threads** start in each Gunicorn worker; the atomic DB claim
  prevents double-processing, but more workers mean more polling threads.
  Keep `WEB_CONCURRENCY` modest on the free tier (1 GB RAM total).

## Load balancing and health checks

- Render terminates TLS and load-balances requests to the service. `GET /health`
  is the load-balancer/Render health endpoint; deploy is gated on it (see
  `docs/DEPLOYMENT.md`).
- `/health` checks database reachability and returns `200` when ready, `503`
  otherwise. It is excluded from request metrics sampling.
- If placing another proxy/load balancer in front of the app, forward
  `X-Forwarded-For`/`X-Forwarded-Proto` and configure `PROXY_COUNT` /
  `TRUSTED_PROXIES` accordingly (see `fileora/config.py`), and use `/health`
  for active health checks.
- `GET /metrics` can be scraped by Prometheus-compatible collectors; protect it
  with `FILEORA_METRICS_TOKEN` if the endpoint is reachable from outside your
  monitoring network. Alerts can be delivered to a Slack/Discord-style incoming
  webhook via `FILEORA_ALERT_WEBHOOK_URL` (free).

## Horizontal scaling options and paid-only pieces

| Need | Free/current-stack approach | Paid/managed alternative |
| --- | --- | --- |
| Multiple app instances | Supported for stateless API/auth/billing once `SECRET_KEY` and `DATABASE_URL` are shared; the DB-backed job queue coordinates workers | Render paid instance count (free tier is one instance) |
| Shared uploaded files | Keep one instance, or add object storage yourself | S3/R2/Supabase Storage (R2 has a free tier; paid beyond) |
| Shared rate-limit counters | Per-worker memory limits (current), or Postgres-backed limiter storage | Managed Redis (Upstash/Render Redis; free tiers exist but are a new external dependency) |
| Shared hot cache | None needed today: tool catalogue and images are static/CDN-cached; API responses are small DB reads | Managed Redis (only worth it once DB traffic is measured as a bottleneck) |
| Metrics retention/aggregation | `/metrics` per worker + JSON logs; scrape with any free Prometheus/Grafana-compatible stack | Hosted APM/metrics service |
| Managed job queue | Existing `jobs` table + retries + DLQ requeue | Celery/RQ + Redis/SQS (heavier dependency; not needed at current volume) |

**Not implemented deliberately:** a Redis cache layer. The app has no shared
hot server-side dataset that justifies it: the tool directory is static and
shipped to the browser, tool artwork is static SVG served with cache headers,
and per-user job/order reads are indexed SQL. Adding Redis would introduce a new
network dependency/secret and a paid add-on or another free-tier account to
manage, with no measured win. Revisit only with profiling evidence (for example
repeated identical heavy queries) and a shared-cache design.

## Resilience controls

- **Timeouts** on every outbound Cashfree call (`CASHFREE_TIMEOUT_SECONDS`) and
  DB connect/statement (`FILEORA_DB_*`).
- **Safe retries** with exponential backoff + jitter for idempotent provider
  calls only; POST order creation is never retried automatically.
- **Circuit breaker** (`fileora/circuit_breaker.py`) fails fast for
  `CASHFREE_CIRCUIT_RESET_SECONDS` after
  `CASHFREE_CIRCUIT_FAILURE_THRESHOLD` consecutive provider failures.
- **Job retries** with persisted `next_attempt_at`, `JOB_MAX_ATTEMPTS`, and
  stale-job recovery; exhausted jobs become the dead-letter queue with admin
  requeue (`GET /api/admin/dlq`, `POST /api/admin/jobs/<id>/requeue`).
- **Payment idempotency:** `Idempotency-Key` on checkout (unique per user,
  replays return the original order) and webhook event dedupe by event key.

## Verification

- `tests/test_fast_scalable.py` - Brotli/gzip negotiation, cursor pagination
  with query-count (N+1) guards, circuit breaker, checkout idempotency and DLQ.
- `tests/test_retries_timeouts.py` - retries/backoff and job retry recovery.
- `tests/test_integration_journeys.py` - end-to-end job/payment/admin journeys
  including webhook idempotency.
- `tests/test_metrics.py` - metrics and alerting endpoints.
