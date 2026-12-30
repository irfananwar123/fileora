# Fileora — Development & Deployment Status

## Completed work

### Application
- Full Flask application with strict monochrome white design system, responsive pages, command palette, navigation, conversion workspace, user dashboard and admin console.
- 21 real server-side conversion tools (PDF, image, Office including PPTX text/PDF) with file signature validation, real job states, cancellation, output verification and download checks.
- Session authentication, password hashing, CSRF enforcement, account-scoped jobs, security event logging and security response headers.

### Production / Render deployment preparation
- `requirements.txt` pins `gunicorn==23.0.0` (fixes `bash: line 1: gunicorn: command not found` on Render), plus `psycopg[binary]` and `psycopg-pool` for PostgreSQL.
- `app.py` exposes the Flask instance as `app` and binds `0.0.0.0` using `PORT` (falls back to `FILEORA_PORT` / `5000`) with `debug=False`.
- `Procfile` and `render.yaml` use `gunicorn app:app --bind 0.0.0.0:$PORT`; `gunicorn.conf.py` sets gthread workers, threads, timeout and graceful shutdown.
- `fileora/config.py` separates development and production config: `FILEORA_ENV=production` disables debug, enables secure session cookies, HSTS, ProxyFix and 12-hour session lifetime.
- `fileora/__init__.py` refuses to start in production without a strong `FILEORA_SECRET_KEY` and `DATABASE_URL`; demo accounts are seeded only in development. Production admin can be bootstrapped via `FILEORA_ADMIN_EMAIL` / `FILEORA_ADMIN_PASSWORD`.
- `GET /health` checks the database connection and returns `200 {"ok": true, "service": "fileora", "database": "ok"}` or `503` on database failure.
- `fileora/db.py` supports both SQLite (local development) and PostgreSQL via `DATABASE_URL` with a bounded connection pool, `?` → `%s` SQL translation, dict rows, case-insensitive email lookups and compatible schema/transactions.
- `scripts/migrate_sqlite_to_postgres.py` performs an idempotent schema creation and data copy from an existing SQLite database with row-count and foreign-key verification.

### Psycopg 3 startup crash fix (`executemany`)
- Root cause: the PostgreSQL wrapper forwarded `executemany()` to `psycopg.Connection`, but Psycopg 3 only implements it on cursors, so `create_app()` crashed while seeding users.
- `fileora/db.py` now creates an explicit cursor for `execute()` and `executemany()`, converts `?` placeholders to `%s`, returns the cursor, and closes tracked cursors when the connection is released (never closing the pooled connection itself).
- Failed statements reset an aborted transaction (`INERROR` / `UNKNOWN`) without masking the original error; `commit()` rolls back on failure; `close()` returns the connection to the pool and lets the pool discard connections that can no longer be reset.
- `close_db()` commits successful requests, rolls back failed ones, logs cleanup failures, and always closes the connection.
- `_seed()` uses `ON CONFLICT DO NOTHING`, so repeated startups and concurrent Gunicorn workers cannot duplicate settings or seeded users.

### Production environment, admin bootstrap and credential exposure fix
- Root cause of the failed admin login: `FILEORA_ENV` was not set on the Render service, so the app ran in development configuration. The production admin bootstrap never ran, secure cookies/HSTS were off, and demo accounts could be seeded. The live service sent no HSTS header, which current code only adds in production, confirming this.
- `fileora/config.py` now resolves the environment explicitly: `FILEORA_ENV` wins; if unset on Render (`RENDER` present), the app runs as production. Local development stays development.
- `_bootstrap_admin()` creates the configured administrator when missing and, only with the explicit `FILEORA_ADMIN_SYNC=1` flag, synchronizes its role and password. Without the flag it never changes an existing password and logs a safe warning instead. No email, password, hash or connection string is logged.
- `scripts/manage_admin.py` provides a safe diagnostic and repair CLI: `status` (masked email, account match, role, whether `FILEORA_ADMIN_PASSWORD` matches), `promote` (role only) and `set-password` (hidden prompt or environment variable, optional `--create`). It never prints secrets or complete emails.
- The sign-in page no longer displays any demo or admin credentials. No template, HTML or JavaScript contains demo passwords, admin passwords or `FILEORA_ADMIN_*` values.
- Unchanged legacy demo accounts are refused at sign-in in production without deleting users or resetting passwords; rows and conversion history are preserved. Demo accounts are still seeded only in development.

### Conversion engine repair, job lifecycle and free-first architecture
- Image Resize: fixed CMYK/palette/16-bit modes that failed with `cannot write mode CMYK as PNG`; EXIF orientation is applied; alpha is preserved for PNG; aspect ratio is preserved by default and can be disabled; width/height are validated with friendly errors.
- Image safety: 40 MP decode limit, decompression-bomb handling, 80 MP batch limit for Image to PDF, real content/format validation (not just extensions), and friendly 400 responses for corrupt or oversized images.
- Job lifecycle: `QUEUED → VALIDATING → PROCESSING → FINALIZING → COMPLETED/FAILED/CANCELLED` with the client-side `UPLOADING` state. Progress is stage-based plus real converter milestones; failed jobs keep their actual stage progress (never 10%).
- Reliability: atomic job claiming prevents duplicate processing across Gunicorn workers; `heartbeat_at` plus startup recovery marks jobs interrupted by Render restarts as `FAILED` with a retry message; cancellation works for queued jobs; stale transactions are cleaned before pool check-in.
- Frontend: applies final progress for every state, adds request timeouts, polling backoff/deadline, connection-loss handling, retry button, duplicate-submit guards and keeps the UI responsive.
- Output verification: PDFs are reopened and checked for pages; images are decoded; OOXML archives are checked for required content; empty/corrupt outputs never become `COMPLETED`.
- Free-first architecture: no paid conversion APIs, queues or infrastructure. `python-pptx` (MIT) was added for PPTX text/PDF. Tesseract OCR and LibreOffice are **not** added because Render native runtimes cannot install system packages; they are documented as blocked, not faked.
- Licence audit: all dependencies are free/open source. PyMuPDF is AGPL-3.0/commercial dual-licensed and requires a business decision (commercial licence or AGPL compliance); full table in `TOOL_REGISTRY.md`.
- Tools: 21 registered tools documented in `TOOL_REGISTRY.md`, including requested-but-not-implemented tools and infrastructure limitations.

### Database-backed job queue (`Queued / 15%` fix)
- Root cause: the job queue was an in-memory `queue.Queue` inside each Gunicorn process. A Render restart/recycle discarded queued job IDs, so the database row stayed `QUEUED` at 15% forever, and each worker process ran its own competing worker threads.
- The database is now the queue: workers poll PostgreSQL for `QUEUED` jobs and claim them atomically with `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED) RETURNING id` (SQLite uses a process lock for local development). Two workers can never process the same job.
- Every claim increments `attempts`; transient failures are retried up to `FILEORA_JOB_MAX_ATTEMPTS` and deterministic validation failures are not. A job-level time limit (`FILEORA_JOB_TIMEOUT`, default 480 s) stops long conversions at the next processing checkpoint.
- Interrupted jobs are recovered on startup and every minute: stale `VALIDATING/PROCESSING/FINALIZING` rows are requeued while attempts remain, otherwise marked `FAILED`. `QUEUED` rows need no recovery because workers read them directly from the database.
- Bounded capacity: `MAX_PENDING_JOBS` (default 25) returns HTTP 503 with `Retry-After` when the service is saturated; `FILEORA_JOB_WORKERS` (default 1 per process) limits concurrent conversions.
- Structured lifecycle logs (accepted, started, completed, failed, retried, cancelled, recovered) are written without file names, credentials or paths.

### PostgreSQL/Supabase connection reliability
- Root cause: the pool handed out idle connections that Supabase had already closed (SSL EOF), and the connection wrapper's rollback path could raise a second `OperationalError` while cleaning up the first one. That escaped `_recover_interrupted_jobs`, killing the maintenance thread, and escaped the claim loop, killing worker threads.
- `PostgresConnection` now detects closed/broken/`UNKNOWN` connections, attempts rollback only on usable connections, discards broken ones, never raises from rollback cleanup, and always returns the raw connection to the pool (which discards unusable ones).
- `get_db()` replaces a broken request connection with a fresh pooled one. `connect_db()` now requires a Flask app context, so it cannot silently fall back to SQLite in production.
- Pool configuration: checkout health check, `max_idle=300 s`, `max_lifetime=1800 s`, acquire timeout 10 s, `reconnect_timeout=30 s`, TCP keepalives, `statement_timeout=60 s` and `idle_in_transaction_session_timeout=60 s`. Per Gunicorn worker: `DB_POOL_MAX` connections (Render sets 3), so 2 workers use at most 6 Supabase connections.
- Maintenance and worker loops catch disconnects at the operation boundary, use exponential backoff with jitter, retry on fresh connections, and keep running. Permanent errors are still logged and not retried forever. Maintenance is a single thread per process, so runs do not overlap within a process.
- `/health` runs `SELECT 1` with a 5 s statement timeout, returns 200 on success and safe 503 JSON on failure, and never crashes the app or workers.

### Connection pool exhaustion and homepage HTTP 500
- Root cause: conversion workers kept a pooled connection checked out for the entire conversion. With `DB_POOL_MAX=3` per Gunicorn process, long conversions occupied pool slots while request threads and maintenance also needed connections, producing `psycopg_pool.PoolTimeout: couldn't get a connection after 10.00 sec`. No connection leak was found in the request teardown path: connections were returned, but held too long.
- `_process()` now performs each database operation (claim state, progress, finalize, complete, failure) through a short-lived connection and runs the converter itself outside any database connection. A conversion no longer occupies a pool slot while it computes.
- `current_user()` handles database unavailability by continuing anonymously (never authenticated) and caching the result for the request.
- The 500 handler renders a standalone minimal page directly through the Jinja environment, bypassing Flask context processors, so an error page never queries the database or recurses.
- Login and registration return HTTP 503 with a safe, meaningful message when the database is unavailable; upload returns 503 JSON instead of pretending to succeed.
- `/health` retries once with a fresh connection after a mass disconnect, then returns 503 with safe JSON.
- SQLite: WAL is enabled once at initialization and each connection sets `busy_timeout`, avoiding lock contention from short-lived connections.

### Frontend performance and UI polish
- Removed the render-blocking Google Fonts stylesheet; the existing Inter → system font stack is used. In a real browser, local TTFB fell from 716 ms to 497 ms and full load from 2121 ms to 1227 ms.
- Fixed the oversized search control: `.nav__search svg` had no size rule and rendered at the SVG default 300×150 px, overlapping the header. It is now 15×15 px and the search button shrank from 479 px to 180 px wide.
- Added in-process gzip compression for HTML, CSS, JS, JSON and SVG (design-system.css: 46,660 → 8,240 bytes) plus one-hour static asset caching.
- UI refinements: animated nav underline, refined button hover/press states, input focus ring, monochrome custom scrollbar, back-to-top control, mobile drawer search, and a single shared passive scroll listener.

### Request-level connection lifetime
- `current_user()` now uses a short-lived pooled connection instead of pinning `g.db` for the entire request, so long uploads/inspections do not exhaust the pool.
- Download responses release their database connection before streaming the file.
- The pasted `PoolTimeout` in `current_user()` is consistent with connections being held by long-running work; both long-hold paths (conversion workers, request-lifetime `current_user`) are now removed.
- Fast-fail during outages: a per-process `ConnectionBreaker` makes requests fail immediately for 1 s (doubling to a 30 s cap) after a pool acquire fails, instead of every request waiting the full pool timeout. It resets after a successful connection.
- `/health` now performs at most one pool wait, then up to two quick query attempts on fresh connections; it returns 503 with safe JSON instead of hanging.

### Degraded startup when the database is unreachable
- Root cause of the failed deploy: Supabase rejected repeated authentication attempts with `(ECIRCUITBREAKER) too many authentication failures, new connections are temporarily blocked`. This is caused by an incorrect password/username in `DATABASE_URL` (including a literal placeholder or an unencoded special character), not by application code.
- Previously, a database outage at boot made `init_db()` raise and Gunicorn exited, taking the whole site down.
- `create_app()` now calls `initialize_database()`: on failure it logs safely and starts in degraded mode. Public pages render, `/health` returns 503, login/register show the temporary service message, and the maintenance loop retries initialization every 60 seconds until the database returns.
- `/health` now verifies the application schema (`settings` table), not only that the server answers `SELECT 1`.

### Verification performed
- `gunicorn app:app --bind 0.0.0.0:$PORT --check-config` and `gunicorn.util.import_app("app:app")` pass (with local POSIX shims on Windows; Gunicorn itself requires Linux, as on Render).
- `/health` is registered at the root URL (`/health`, GET) in development and production. The live Render URL currently returns HTTP 200 `{"database":"ok","ok":true,"service":"fileora"}`.
- Cross-engine test suite passed on **SQLite** and on a real **PostgreSQL 18.6** instance: `create_app()` completes, seeding succeeds, repeated startup does not duplicate records, `executemany()` works with literal `%` and quotes, aborted transactions are cleaned up, registration/login/admin login work, dashboard and admin APIs respond, a real conversion downloads its output, and pool connections are returned idle.
- `/health` returns 200 when healthy; it returned 503 both with a forced query failure and with the PostgreSQL server actually stopped (broken connection discarded by the pool).
- Admin/auth/security suite passed on PostgreSQL: bootstrap created the admin, correct login succeeded, wrong password was rejected, session cookie was `HttpOnly; Secure; SameSite=Lax`, normal users were redirected from `/admin` and got 403 from admin APIs, unchanged demo accounts were refused in production, an existing admin password was not changed without `FILEORA_ADMIN_SYNC`, explicit sync applied the new password, `manage_admin.py status` reported match/role without leaking the email or password, `set-password` worked, and data persisted across restarts.
- `tests/test_regressions.py` (14 tests) passes on **SQLite** and on **PostgreSQL 18.6**, including the queued-job regression (a job inserted directly as `QUEUED` with no in-memory queue entry completes), interrupted-job recovery, bounded retries, queued cancellation, monotonic progress (100 only when completed), concurrent jobs, real JPEG/CMYK/PNG-alpha/palette/WebP/BMP resize, aspect-ratio modes, corrupt and oversized rejection, PPTX text/PDF, health and cross-user download denial.
- All 21 tools verified with real files over HTTP on SQLite and PostgreSQL after the queue rewrite (PPTX via the regression suite), with real downloads, invalid-input rejection and `FAILED` job states.
- Local timing on real files: queue pickup 92–143 ms; 1600×1200 JPEG resize 0.24 s; 5-page PDF→PNG at 150 DPI 0.56 s; 5-slide PPTX→PDF 0.22 s. These are local measurements, not Render benchmarks.
- PostgreSQL resilience suite (`tests/test_postgres_resilience.py`, 7 tests) passes on real PostgreSQL 18.6: normal connection, connection killed during a query, rollback after loss without a second exception, broken connection discarded, fresh connection works, maintenance survives a disconnect, worker survives and completes a job exactly once, health 200 after reconnect, health 503 when unavailable, and existing data unchanged.
- Real outage test with the final code: `/health` 200 → PostgreSQL stopped → 503 `{"database":"unavailable"}` → PostgreSQL restarted → 200 `{"database":"ok"}`.
- Full discovery: 29 tests pass on PostgreSQL; 29 tests pass on SQLite with the 12 PostgreSQL-only tests skipped.
- Pool exhaustion regression: with all `DB_POOL_MAX` connections deliberately held by another thread, the homepage still returns 200 (previously it would raise the pool timeout into template rendering), and the pool is fully available again afterwards.
- Additional PostgreSQL tests pass: repeated requests return connections, failed requests return connections, concurrent requests (12 across 6 threads), login shows a temporary service error during a database outage, the 500 page renders with `current_user` patched to raise, and a per-test tearDown asserts no connection remains checked out.
- All 21 conversion tools pass over HTTP on SQLite and PostgreSQL with the short-lived connection architecture.
- Browser measurements after the UI changes: search icon 15×15 px, no header overlap from 390 px to 1440 px, no external font request, HTML and CSS served gzip-compressed with `Cache-Control: public, max-age=3600`.
- Playwright interaction tests pass with no console or page errors: mobile drawer → search opens the palette and closes the drawer, Escape closes it, back-to-top appears after scrolling and returns to the top, and command-palette search + Enter navigates to the tool.
- Real PostgreSQL outage with the final code: `/health` 200 → server stopped → first request 503 in 5.01 s, immediate retry 503 in 0.00 s (circuit breaker) → server restarted → 200.
- Resize reproduction matrix (13 real cases) passes: RGB/CMYK JPEG, RGBA/LA palette/gray PNG, WebP, BMP, EXIF-rotated JPEG, truncated JPEG, corrupt PNG, empty file, fake WebP, renamed PNG, 50 MP and 400 MP images.
- Lifecycle suite passes on SQLite and PostgreSQL: stale job recovery, exact vs preserved aspect ratio, failure progress, cancellation paths and ownership checks.
- All 21 tools verified with real files: 19 through the HTTP API on both engines, PPTX tools through the regression suite.
- SQLite → PostgreSQL migration script tested twice (initial copy and idempotent rerun) against a real local PostgreSQL instance: users 2, jobs 73, events 236, settings 3, with no orphan jobs.

### Latest addition: advanced organise/edit/convert tools
- Added 18 tools: delete pages, add blank pages, reverse page order, split odd/even, duplicate pages, crop pages, clean PDF, add text, annotate PDF, add bookmarks, header/footer, flatten PDF, PDF to HTML, PDF to EPUB, PDF to social images, compare PDF, extract form data, and permissions PDF. Total registered tools: 59.
- Implemented in `fileora/converters.py` and registered in `fileora/tools.py`; catalogue, category and icon wiring is in `web/lib/tools.ts`, `web/lib/tools-config.ts`, `web/app/tools/page.tsx` and `web/components/ui/ToolGlyph.tsx`.
- `tests/test_advanced_tools.py` has 20 tests; all pass. An end-to-end smoke run submitted all 18 new tools through `/api/jobs`, polled to COMPLETED, downloaded and validated the outputs (PDF page counts, ZIP members, EPUB/HTML markers, encrypted permissions), and returned 200 for both `/<tool>` and `/tools/<tool>`.
- Fixed a logging leak: Flask's lazy plain `StreamHandler` on `app.logger` could emit unredacted secrets to stderr. `configure_logging` now routes `app.logger` through the JSON handler with `propagate=False`; the redaction test and full suite pass.
- `TOOL_REGISTRY.md` updated to 59 tools and accurate "not implemented" limits.

Verification: full suite 288 tests OK (13 skipped), `npm run typecheck` OK, 18-tool API smoke OK.

## Remaining deployment steps (external)
1. Deploy the latest `main` commit to Render, then confirm `/health` returns 200 and the sign-in page source contains no demo credentials.
2. Set or verify these Render environment variables: `FILEORA_ENV=production` (recommended explicitly), `FILEORA_SECRET_KEY` (32+ random characters), `DATABASE_URL` (Supabase URI), `FILEORA_ADMIN_EMAIL`, `FILEORA_ADMIN_PASSWORD`, and `FILEORA_UPLOAD_ROOT`.
3. To repair an existing administrator, run `python scripts/manage_admin.py status` in the Render shell; then use `FILEORA_ADMIN_SYNC=1` for one restart, or `python scripts/manage_admin.py set-password`. Update `FILEORA_ADMIN_PASSWORD` in Render when using sync.
4. Run `python scripts/migrate_sqlite_to_postgres.py` with `DATABASE_URL` set to import any existing SQLite data before switching traffic; otherwise `init_db()` creates the schema on first boot.
5. For multi-instance or persistent file storage, move uploaded/generated files from local disk to object storage (e.g., Supabase Storage or S3); current conversion files live under `FILEORA_UPLOAD_ROOT`.

> Supabase itself has not been connected from this machine. PostgreSQL connectivity, schema initialization, transactions, seeding, migrations and all database operations were verified against a local PostgreSQL 18.6 server, not a live Supabase instance. Persistence was verified across application restarts on that server.
