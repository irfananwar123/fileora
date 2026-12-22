# Fileora — Development & Deployment Status

## Completed work

### Application
- Full Flask application with strict monochrome white design system, responsive pages, command palette, navigation, conversion workspace, user dashboard and admin console.
- 19 real server-side conversion tools (PDF, image, Office) with file signature validation, real job states, cancellation, output verification and download checks.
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

### Verification performed
- `gunicorn app:app --bind 0.0.0.0:$PORT --check-config` and `gunicorn.util.import_app("app:app")` pass (with local POSIX shims on Windows; Gunicorn itself requires Linux, as on Render).
- `/health` is registered at the root URL (`/health`, GET) in development and production. The live Render URL currently returns HTTP 200 `{"database":"ok","ok":true,"service":"fileora"}`.
- Cross-engine test suite passed on **SQLite** and on a real **PostgreSQL 18.6** instance: `create_app()` completes, seeding succeeds, repeated startup does not duplicate records, `executemany()` works with literal `%` and quotes, aborted transactions are cleaned up, registration/login/admin login work, dashboard and admin APIs respond, a real conversion downloads its output, and pool connections are returned idle.
- `/health` returns 200 when healthy; it returned 503 both with a forced query failure and with the PostgreSQL server actually stopped (broken connection discarded by the pool).
- Admin/auth/security suite passed on PostgreSQL: bootstrap created the admin, correct login succeeded, wrong password was rejected, session cookie was `HttpOnly; Secure; SameSite=Lax`, normal users were redirected from `/admin` and got 403 from admin APIs, unchanged demo accounts were refused in production, an existing admin password was not changed without `FILEORA_ADMIN_SYNC`, explicit sync applied the new password, `manage_admin.py status` reported match/role without leaking the email or password, `set-password` worked, and data persisted across restarts.
- All 19 conversion tools, invalid-input rejection and `FAILED` job state verified end-to-end against both SQLite and PostgreSQL.
- SQLite → PostgreSQL migration script tested twice (initial copy and idempotent rerun) against a real local PostgreSQL instance: users 2, jobs 73, events 236, settings 3, with no orphan jobs.

## Remaining deployment steps (external)
1. Deploy the latest `main` commit to Render, then confirm `/health` returns 200 and the sign-in page source contains no demo credentials.
2. Set or verify these Render environment variables: `FILEORA_ENV=production` (recommended explicitly), `FILEORA_SECRET_KEY` (32+ random characters), `DATABASE_URL` (Supabase URI), `FILEORA_ADMIN_EMAIL`, `FILEORA_ADMIN_PASSWORD`, and `FILEORA_UPLOAD_ROOT`.
3. To repair an existing administrator, run `python scripts/manage_admin.py status` in the Render shell; then use `FILEORA_ADMIN_SYNC=1` for one restart, or `python scripts/manage_admin.py set-password`. Update `FILEORA_ADMIN_PASSWORD` in Render when using sync.
4. Run `python scripts/migrate_sqlite_to_postgres.py` with `DATABASE_URL` set to import any existing SQLite data before switching traffic; otherwise `init_db()` creates the schema on first boot.
5. For multi-instance or persistent file storage, move uploaded/generated files from local disk to object storage (e.g., Supabase Storage or S3); current conversion files live under `FILEORA_UPLOAD_ROOT`.

> Supabase itself has not been connected from this machine. PostgreSQL connectivity, schema initialization, transactions, seeding, migrations and all database operations were verified against a local PostgreSQL 18.6 server, not a live Supabase instance. Persistence was verified across application restarts on that server.
