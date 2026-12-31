"""Database access for SQLite (local development) and PostgreSQL (production).

All application SQL keeps SQLite's ``?`` parameter style. The PostgreSQL adapter
translates placeholders to psycopg's ``%s`` style and exposes dict-like rows so
query helpers, transactions and callers work identically on both engines.
"""

from __future__ import annotations

import logging
import os
import re
import sqlite3
import threading
import time
from contextlib import closing
from datetime import datetime, timezone
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from flask import g, current_app, has_app_context, has_request_context, request

logger = logging.getLogger(__name__)


class DatabaseUnavailable(RuntimeError):
    """Raised when recent connection attempts failed; callers should fail fast."""


class ConnectionLeases:
    """Per-process registry of checked-out connections for safe diagnostics."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._leases: dict[int, dict[str, Any]] = {}

    def register(self, connection: Any, label: str, thread: str) -> None:
        with self._lock:
            self._leases[id(connection)] = {
                "label": label, "thread": thread, "pid": os.getpid(), "since": time.monotonic(),
            }

    def release(self, connection: Any) -> None:
        with self._lock:
            self._leases.pop(id(connection), None)

    def snapshot(self) -> list[str]:
        now = time.monotonic()
        with self._lock:
            items = sorted(self._leases.values(), key=lambda item: item["since"])
            return [
                f"{item['label']} thread={item['thread']} pid={item['pid']} held={now - item['since']:.1f}s"
                for item in items
            ]


class ConnectionBreaker:
    """Short per-process circuit breaker so an outage does not stall every request."""
    def __init__(self, max_delay: float = 30.0) -> None:
        self._lock = threading.Lock()
        self._failures = 0
        self._until = 0.0
        self._max_delay = max(0.0, max_delay)

    def check(self) -> None:
        with self._lock:
            remaining = self._until - time.monotonic()
        if remaining > 0:
            raise DatabaseUnavailable("The database is temporarily unavailable. Please retry shortly.")

    def success(self) -> None:
        with self._lock:
            recovered = self._failures > 0
            self._failures = 0
            self._until = 0.0
        if recovered:
            logger.info("Database connection restored.")

    def failure(self) -> None:
        if self._max_delay <= 0:
            return
        with self._lock:
            self._failures = min(self._failures + 1, 6)
            delay = min(self._max_delay, 2.0 ** (self._failures - 1))
            self._until = time.monotonic() + delay
            first = self._failures == 1
        if first:
            logger.warning("Database connection failed; failing fast for %.0f s.", delay)

    def reset(self) -> None:
        with self._lock:
            self._failures = 0
            self._until = 0.0


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


SCHEMA_SQLITE = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
    plan TEXT NOT NULL DEFAULT 'Free',
    pro_expires_at TEXT,
    plan_tier TEXT NOT NULL DEFAULT 'FREE',
    subscription_status TEXT NOT NULL DEFAULT 'INACTIVE',
    current_period_start TEXT,
    current_period_end TEXT,
    auto_renew INTEGER NOT NULL DEFAULT 0,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    provider_subscription_id TEXT,
    next_billing_at TEXT,
    created_at TEXT NOT NULL,
    last_login_at TEXT,
    session_version INTEGER NOT NULL DEFAULT 0,
    is_banned INTEGER NOT NULL DEFAULT 0,
    banned_at TEXT,
    ban_reason TEXT,
    banned_by TEXT,
    daily_tasks_consumed INTEGER NOT NULL DEFAULT 0,
    daily_tasks_reset_at TEXT,
    subscription_verified INTEGER NOT NULL DEFAULT 0,
    subscription_source TEXT,
    fake_subscription_detected INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tool_id TEXT NOT NULL,
    status TEXT NOT NULL,
    source_names TEXT NOT NULL,
    source_count INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    output_name TEXT,
    output_path TEXT,
    output_bytes INTEGER,
    error TEXT,
    message TEXT,
    progress INTEGER NOT NULL DEFAULT 0,
    cancel_requested INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    priority INTEGER NOT NULL DEFAULT 0,
    options TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT,
    heartbeat_at TEXT,
    next_attempt_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_user_created ON jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_queue ON jobs(status, priority, created_at);
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    type TEXT NOT NULL,
    message TEXT NOT NULL,
    ip TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at DESC);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""

SCHEMA_POSTGRES = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
    plan TEXT NOT NULL DEFAULT 'Free',
    pro_expires_at TEXT,
    plan_tier TEXT NOT NULL DEFAULT 'FREE',
    subscription_status TEXT NOT NULL DEFAULT 'INACTIVE',
    current_period_start TEXT,
    current_period_end TEXT,
    auto_renew INTEGER NOT NULL DEFAULT 0,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
    provider_subscription_id TEXT,
    next_billing_at TEXT,
    created_at TEXT NOT NULL,
    last_login_at TEXT,
    session_version INTEGER NOT NULL DEFAULT 0,
    is_banned INTEGER NOT NULL DEFAULT 0,
    banned_at TEXT,
    ban_reason TEXT,
    banned_by TEXT,
    daily_tasks_consumed INTEGER NOT NULL DEFAULT 0,
    daily_tasks_reset_at TEXT,
    subscription_verified INTEGER NOT NULL DEFAULT 0,
    subscription_source TEXT,
    fake_subscription_detected INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tool_id TEXT NOT NULL,
    status TEXT NOT NULL,
    source_names TEXT NOT NULL,
    source_count INTEGER NOT NULL DEFAULT 0,
    total_bytes BIGINT NOT NULL DEFAULT 0,
    output_name TEXT,
    output_path TEXT,
    output_bytes BIGINT,
    error TEXT,
    message TEXT,
    progress INTEGER NOT NULL DEFAULT 0,
    cancel_requested INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    priority INTEGER NOT NULL DEFAULT 0,
    options TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT,
    heartbeat_at TEXT,
    next_attempt_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_user_created ON jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_queue ON jobs(status, priority, created_at);
CREATE TABLE IF NOT EXISTS events (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT,
    type TEXT NOT NULL,
    message TEXT NOT NULL,
    ip TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at DESC);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""


# Additive mobile authentication storage. Only hashed refresh tokens are kept.
# Rollback (only if the feature is ever removed): DROP TABLE IF EXISTS mobile_sessions;
# It never touches users, jobs, events or settings.
MOBILE_SESSIONS_SCHEMA = """
CREATE TABLE IF NOT EXISTS mobile_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash TEXT NOT NULL,
    previous_refresh_token_hash TEXT,
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    revoked_reason TEXT,
    device_name TEXT,
    ip TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_sessions_refresh ON mobile_sessions(refresh_token_hash);
CREATE INDEX IF NOT EXISTS idx_mobile_sessions_previous ON mobile_sessions(previous_refresh_token_hash);
CREATE INDEX IF NOT EXISTS idx_mobile_sessions_user ON mobile_sessions(user_id);
"""

# File to PDF's own payment orders. Deliberately separate from any other product
# sharing the Cashfree merchant account: plans are only fulfilled for order IDs
# recorded here, never from an email or an unverified webhook payload.
BILLING_ORDERS_SCHEMA = """
CREATE TABLE IF NOT EXISTS billing_orders (
    order_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'cashfree',
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL DEFAULT 'Pro',
    amount_paise INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    duration_days INTEGER NOT NULL DEFAULT 30,
    status TEXT NOT NULL DEFAULT 'CREATED',
    payment_session_id TEXT,
    provider_payment_id TEXT,
    idempotency_key TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_billing_orders_user_created ON billing_orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_billing_orders_provider_payment ON billing_orders(provider, provider_payment_id);
"""

# Verified billing webhook receipts, keyed by provider + payload digest, so a
# captured signed webhook cannot be replayed to extend a subscription forever.
BILLING_EVENTS_SCHEMA = """
CREATE TABLE IF NOT EXISTS billing_events (
    event_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""

SUBSCRIPTION_AUDIT_SCHEMA = """
CREATE TABLE IF NOT EXISTS subscription_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    plan_tier TEXT,
    details TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscription_audit_user_created ON subscription_audit_log(user_id, created_at DESC);
"""

# Persistent daily usage counter — independent of the jobs table so that
# deleting conversion history can never reset or bypass daily limits.
USER_DAILY_USAGE_SCHEMA = """
CREATE TABLE IF NOT EXISTS user_daily_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    usage_date TEXT NOT NULL,
    tasks_count INTEGER NOT NULL DEFAULT 0,
    high_tools_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_daily_usage_user_date ON user_daily_usage(user_id, usage_date);
CREATE INDEX IF NOT EXISTS idx_user_daily_usage_date ON user_daily_usage(usage_date);
"""

# Ban audit trail — records every ban/unban action for admin review.
BANNED_USERS_SCHEMA = """
CREATE TABLE IF NOT EXISTS banned_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    banned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    banned_at TEXT NOT NULL,
    reason TEXT,
    unbanned_at TEXT,
    unbanned_by TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_banned_users_user_id ON banned_users(user_id);
CREATE INDEX IF NOT EXISTS idx_banned_users_banned_at ON banned_users(banned_at);
"""

# Developer API keys. Only a SHA-256 digest of the secret is stored; the full
# key is shown once when it is created. Additive-only schema.
API_KEYS_SCHEMA = """
CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    scopes TEXT NOT NULL DEFAULT 'jobs:read,jobs:write,files:purge',
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    expires_at TEXT,
    revoked_at TEXT,
    revoked_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
"""

# External identity providers (currently Google Sign-In). Kept separate from
# users so adding federated login stays additive and never changes password
# accounts or the mobile session tables.
OAUTH_IDENTITIES_SCHEMA = """
CREATE TABLE IF NOT EXISTS oauth_identities (
    provider TEXT NOT NULL,
    subject TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (provider, subject)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_identities_provider_user ON oauth_identities(provider, user_id);
CREATE INDEX IF NOT EXISTS idx_oauth_identities_user ON oauth_identities(user_id);
"""

# Forgot-password one-time codes. Only a keyed, salted digest of the 6-digit
# code is stored; the plaintext code exists only in the outgoing email.
# Additive-only schema: existing accounts, jobs, events and sessions are kept.
PASSWORD_RESET_OTPS_SCHEMA = """
CREATE TABLE IF NOT EXISTS password_reset_otps (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    otp_hash TEXT NOT NULL,
    otp_salt TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    consumed_at TEXT,
    invalidated_at TEXT,
    created_at TEXT NOT NULL,
    request_ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_reset_otps_user_created ON password_reset_otps(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_password_reset_otps_user_active ON password_reset_otps(user_id, consumed_at, invalidated_at);
"""

# Stable application-wide key for PostgreSQL advisory locks around schema DDL.
# Never reuse this value for another purpose.
SCHEMA_MIGRATION_LOCK_KEY = 0x46494C4F5241


def _neon_direct_host(hostname: str) -> str:
    """Use the direct Neon endpoint for session state instead of its pooler.

    File to PDF already maintains a small connection pool per process, while Neon's
    pooled endpoint runs PgBouncer in transaction mode and does not reliably
    support session-level SET commands or long-lived session state.
    """
    if not hostname or not hostname.endswith(".neon.tech"):
        return hostname
    labels = hostname.split(".")
    if labels[0].endswith("-pooler"):
        labels[0] = labels[0][: -len("-pooler")]
    return ".".join(labels)


def build_dsn(url: str, sslmode: str = "") -> str:
    """Normalize a PostgreSQL URL without discarding credentials or query options."""
    if not url:
        return ""
    parsed = urlparse(url)
    params = parse_qsl(parsed.query, keep_blank_values=True)
    if sslmode and not any(key == "sslmode" for key, _ in params):
        params.append(("sslmode", sslmode))
    host = parsed.hostname or ""
    direct_host = _neon_direct_host(host)
    if direct_host != host:
        userinfo, at, hostport = parsed.netloc.rpartition("@")
        host_part = hostport.split(":", 1)[0]
        rewritten = direct_host + hostport[len(host_part):]
        parsed = parsed._replace(netloc=f"{userinfo}{at}{rewritten}")
    return urlunparse(parsed._replace(query=urlencode(params)))


def to_psycopg_sql(sql: str) -> str:
    """Convert ``?`` placeholders to ``%s`` and escape literal ``%`` for psycopg3."""
    out: list[str] = []
    index = 0
    length = len(sql)
    while index < length:
        char = sql[index]
        if char == "'":
            out.append("'")
            index += 1
            while index < length:
                inner = sql[index]
                out.append("%%" if inner == "%" else inner)
                index += 1
                if inner == "'":
                    if index < length and sql[index] == "'":
                        out.append("'")
                        index += 1
                    else:
                        break
            continue
        elif char == "%":
            out.append("%%")
        elif char == "?":
            out.append("%s")
        else:
            out.append(char)
        index += 1
    return "".join(out)


class PostgresConnection:
    """Thin DB-API-compatible wrapper over a pooled psycopg3 connection.

    psycopg3 exposes ``executemany`` on cursors, not on connections. This wrapper
    manages cursors explicitly, detects lost connections, and never raises a
    second exception while cleaning up a broken transaction.
    """

    def __init__(
        self,
        raw: Any,
        pool: Any,
        leases: ConnectionLeases | None = None,
        label: str = "database",
        statement_timeout_ms: int = 0,
        idle_tx_timeout_ms: int = 0,
    ) -> None:
        self._raw = raw
        self._pool = pool
        self._leases = leases
        self._label = label
        self._statement_timeout_ms = max(0, int(statement_timeout_ms))
        self._idle_tx_timeout_ms = max(0, int(idle_tx_timeout_ms))
        self._cursors: list[Any] = []
        self._returned = False
        self._acquired_at = time.monotonic()
        self._thread_name = threading.current_thread().name
        if self._leases is not None:
            self._leases.register(self, self._label, self._thread_name)

    def _apply_local_timeouts(self) -> None:
        """Set transaction-local timeouts; poolers reject session/startup SETs."""
        if self._statement_timeout_ms <= 0 and self._idle_tx_timeout_ms <= 0:
            return
        from psycopg.pq import TransactionStatus

        if self._raw.info.transaction_status != TransactionStatus.IDLE:
            return
        with self._raw.cursor() as setup:
            setup.execute(
                "SELECT set_config('statement_timeout', %s, true), "
                "set_config('idle_in_transaction_session_timeout', %s, true)",
                (str(self._statement_timeout_ms), str(self._idle_tx_timeout_ms)),
            )

    def is_broken(self) -> bool:
        """True when the connection cannot be reused for another transaction."""
        try:
            from psycopg.pq import TransactionStatus

            return bool(self._raw.closed or self._raw.broken
                        or self._raw.info.transaction_status == TransactionStatus.UNKNOWN)
        except Exception:
            return True

    def _discard(self) -> None:
        try:
            self._raw.close()
        except Exception:
            pass

    def _safe_rollback(self) -> bool:
        """Best-effort rollback that never raises; discards unusable connections."""
        if self.is_broken():
            self._discard()
            return False
        try:
            self._raw.rollback()
            return True
        except Exception:
            logger.exception("Rollback failed; discarding the database connection")
            self._discard()
            return False

    def _close_cursors(self) -> None:
        for cursor in self._cursors:
            try:
                if not cursor.closed:
                    cursor.close()
            except Exception:
                pass
        self._cursors.clear()

    def _run(self, operation: str, sql: str, params) -> Any:
        cursor = self._raw.cursor()
        self._cursors.append(cursor)
        try:
            self._apply_local_timeouts()
            if operation == "many":
                cursor.executemany(to_psycopg_sql(sql), params)
            else:
                cursor.execute(to_psycopg_sql(sql), params)
            return cursor
        except BaseException:
            try:
                cursor.close()
            finally:
                self._cursors.remove(cursor)
            self._safe_rollback()
            raise

    def execute(self, sql: str, params: tuple | list = ()) -> Any:
        return self._run("one", sql, params)

    def executemany(self, sql: str, param_seq) -> Any:
        # psycopg3.Connection has no executemany(); it is a cursor method.
        return self._run("many", sql, param_seq)

    def commit(self) -> None:
        try:
            self._raw.commit()
        except BaseException:
            self._safe_rollback()
            raise

    def rollback(self) -> None:
        self._safe_rollback()

    def close(self) -> None:
        if self._returned:
            return
        self._returned = True
        try:
            self._close_cursors()
            if not self.is_broken():
                from psycopg.pq import TransactionStatus

                status = self._raw.info.transaction_status
                held = time.monotonic() - self._acquired_at
                if status not in (TransactionStatus.IDLE,) and (held > 2.0 or status.name in {"INERROR", "UNKNOWN"}):
                    logger.warning(
                        "Closing %s connection held %.1fs by thread %s; rollback may block.",
                        status.name, held, self._thread_name,
                    )
                if status != TransactionStatus.IDLE:
                    self._raw.rollback()
        except Exception:
            logger.exception("Discarding database connection after failed cleanup")
            self._discard()
        finally:
            held = time.monotonic() - self._acquired_at
            if self._leases is not None:
                self._leases.release(self)
            if held > 2.0:
                logger.warning("Database connection held for %.1fs by thread %s (%s).",
                               held, self._thread_name, self._label)
            try:
                self._pool.putconn(self._raw)
            except Exception:
                logger.exception("Could not return the database connection to the pool")


def is_postgres(app=None) -> bool:
    app = app or current_app
    return bool(app and app.config.get("DATABASE_URL"))


def _lock_schema_migration(conn) -> None:
    """Serialize schema DDL across PostgreSQL workers; no-op on SQLite.

    The lock is transaction-scoped, so it is released automatically on commit
    or rollback and can never leak back into the connection pool.
    """
    if is_postgres():
        conn.execute("SELECT pg_advisory_xact_lock(?)", (SCHEMA_MIGRATION_LOCK_KEY,))


def init_pool(app) -> None:
    """Create one bounded PostgreSQL pool per Gunicorn worker process."""
    dsn = build_dsn(app.config["DATABASE_URL"], app.config.get("DB_SSLMODE", ""))
    try:
        from psycopg import rows
        from psycopg_pool import ConnectionPool
    except ImportError as exc:
        raise RuntimeError("PostgreSQL requires psycopg[binary] and psycopg-pool in requirements.txt") from exc

    pool = ConnectionPool(
        conninfo=dsn,
        name="fileora",
        min_size=app.config.get("DB_POOL_MIN", 1),
        max_size=app.config.get("DB_POOL_MAX", 5),
        timeout=app.config.get("DB_POOL_TIMEOUT", 3),
        max_idle=app.config.get("DB_MAX_IDLE", 300),
        max_lifetime=app.config.get("DB_MAX_LIFETIME", 1800),
        reconnect_timeout=app.config.get("DB_RECONNECT_TIMEOUT", 30),
        check=ConnectionPool.check_connection,
        kwargs={
            "row_factory": rows.dict_row,
            "connect_timeout": 10,
            "application_name": "fileora",
            # Detect half-open SSL sockets instead of discovering them mid-query.
            "keepalives": 1,
            "keepalives_idle": 10,
            "keepalives_interval": 5,
            "keepalives_count": 3,
            "tcp_user_timeout": 30000,
        },
        open=True,
    )
    app.extensions["db_pool"] = pool
    app.extensions["db_dsn"] = dsn
    app.extensions["db_breaker"] = ConnectionBreaker(float(app.config.get("DB_FAIL_FAST_SECONDS", 30)))
    app.extensions["db_leases"] = ConnectionLeases()
    target = urlparse(dsn)
    original_host = urlparse(app.config["DATABASE_URL"]).hostname or ""
    if original_host != target.hostname:
        logger.info(
            "Using Neon direct host %s instead of the transaction pooler (application-managed pool).",
            target.hostname,
        )
    logger.info(
        "Database pool configured: host=%s port=%s dbname=%s max_size=%s sslmode=%s.",
        target.hostname, target.port or 5432, target.path.lstrip("/") or "postgres",
        app.config.get("DB_POOL_MAX"), app.config.get("DB_SSLMODE") or "require",
    )
    import atexit

    atexit.register(pool.close)


def _default_db_label() -> str:
    if has_request_context():
        return f"request:{request.endpoint or request.path}"
    return getattr(g, "_db_label", None) or "background"


def connect_db(label: str | None = None) -> Any:
    if not has_app_context():
        raise RuntimeError("Database access requires a Flask application context.")
    if is_postgres():
        breaker = current_app.extensions.get("db_breaker")
        if breaker is not None:
            breaker.check()
        pool = current_app.extensions["db_pool"]
        started = time.monotonic()
        try:
            raw = pool.getconn()
        except Exception:
            elapsed = time.monotonic() - started
            stats = pool.get_stats()
            leases = current_app.extensions.get("db_leases")
            logger.warning(
                "Database acquire failed after %.2fs; pool=%s; checked out: %s",
                elapsed, stats, leases.snapshot() if leases else [],
            )
            if breaker is not None:
                breaker.failure()
            raise
        elapsed = time.monotonic() - started
        if elapsed > 1.0:
            stats = pool.get_stats()
            logger.warning("Slow database acquire %.2fs; pool=%s.", elapsed, stats)
        try:
            if breaker is not None:
                breaker.success()
            leases = current_app.extensions.get("db_leases")
            return PostgresConnection(
                raw,
                pool,
                leases=leases,
                label=label or _default_db_label(),
                statement_timeout_ms=current_app.config.get("DB_STATEMENT_TIMEOUT_MS", 60000),
                idle_tx_timeout_ms=current_app.config.get("DB_IDLE_TX_TIMEOUT_MS", 60000),
            )
        except BaseException:
            # Never lose a raw connection if wrapper creation fails.
            try:
                pool.putconn(raw)
            except Exception:
                logger.exception("Could not return the database connection to the pool")
            raise
    conn = sqlite3.connect(current_app.config["DATABASE"], timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")
    return conn


def get_db(label: str | None = None) -> Any:
    conn = getattr(g, "db", None)
    if conn is not None and getattr(conn, "is_broken", lambda: False)():
        # Never reuse a connection lost to a Supabase/SSL disconnect.
        try:
            conn.close()
        except Exception:
            pass
        g.pop("db", None)
        conn = None
    if conn is None:
        g.db = connect_db(label)
    return g.db


def close_db(_error=None) -> None:
    conn = g.pop("db", None)
    if conn is None:
        return
    try:
        if _error is None:
            conn.commit()
        else:
            conn.rollback()
    except Exception:
        current_app.logger.exception("Database transaction cleanup failed")
        try:
            conn.rollback()
        except Exception:
            pass
    finally:
        conn.close()


def _statements(schema: str) -> list[str]:
    return [part.strip() for part in schema.split(";") if part.strip()]


def _pg_upgrade_statement(statement: str) -> str:
    """Translate SQLite-only DDL to PostgreSQL-safe DDL for additive upgrades.

    Existing tables/data are never dropped or rewritten; this only makes CREATE
    TABLE/INDEX upgrade statements executable on PostgreSQL.
    """
    translated = re.sub(
        r"\binteger\s+primary\s+key\s+autoincrement\b",
        "BIGSERIAL PRIMARY KEY",
        statement,
        flags=re.IGNORECASE,
    )
    return translated


def init_db() -> None:
    deferred_indexes: list[str] = []
    with closing(connect_db()) as conn:
        _lock_schema_migration(conn)
        if is_postgres():
            for statement in _statements(SCHEMA_POSTGRES):
                upper = statement.lstrip().upper()
                try:
                    conn.execute(statement)
                    conn.commit()
                except Exception:
                    # The wrapper rolled this statement's transaction back.
                    # Defer indexes that reference columns added by later upgrades.
                    if upper.startswith("CREATE INDEX"):
                        logger.warning(
                            "Deferring index until after schema upgrades: %s",
                            statement[:160],
                        )
                        deferred_indexes.append(statement)
                        continue
                    raise
        else:
            conn.execute("PRAGMA journal_mode = WAL")
            try:
                conn.executescript(SCHEMA_SQLITE)
            except Exception:
                conn.rollback()
                # Existing DBs may lack columns referenced by a new index.
                ensure_schema_upgrades()
                with closing(connect_db()) as retry:
                    _lock_schema_migration(retry)
                    for statement in _statements(SCHEMA_SQLITE):
                        if statement.lstrip().upper().startswith("CREATE INDEX"):
                            try:
                                retry.execute(statement)
                            except Exception:
                                logger.warning(
                                    "Index still unavailable after upgrades: %s",
                                    statement[:160],
                                )
                    retry.commit()
                return
            conn.commit()
    ensure_schema_upgrades()
    if deferred_indexes:
        with closing(connect_db()) as conn:
            _lock_schema_migration(conn)
            for statement in deferred_indexes:
                try:
                    conn.execute(statement)
                    conn.commit()
                except Exception:
                    logger.exception("Deferred index creation failed: %s", statement[:160])


def ensure_schema_upgrades() -> None:
    """Apply additive upgrades to databases created by earlier releases.

    Upgrades are CREATE/ALTER ... IF NOT EXISTS only. No existing table is
    dropped, reset or recreated, so existing users, jobs, events and settings
    are preserved on both SQLite and PostgreSQL.
    """
    with closing(connect_db()) as conn:
        _lock_schema_migration(conn)
        upgrade_statements = (
            _statements(MOBILE_SESSIONS_SCHEMA)
            + _statements(BILLING_ORDERS_SCHEMA)
            + _statements(BILLING_EVENTS_SCHEMA)
            + _statements(SUBSCRIPTION_AUDIT_SCHEMA)
            + _statements(USER_DAILY_USAGE_SCHEMA)
            + _statements(API_KEYS_SCHEMA)
            + _statements(BANNED_USERS_SCHEMA)
            + _statements(OAUTH_IDENTITIES_SCHEMA)
            + _statements(PASSWORD_RESET_OTPS_SCHEMA)
        )
        if is_postgres():
            upgrade_statements = upgrade_statements + [
                "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS heartbeat_at TEXT",
                "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS next_attempt_at TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS pro_expires_at TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_tier TEXT NOT NULL DEFAULT 'FREE'",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_status TEXT NOT NULL DEFAULT 'INACTIVE'",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS current_period_start TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS current_period_end TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_renew INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS cancel_at_period_end INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS provider_subscription_id TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS next_billing_at TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_banned INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS banned_at TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS ban_reason TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS banned_by TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_tasks_consumed INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_tasks_reset_at TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_verified INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_source TEXT",
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS fake_subscription_detected INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE billing_orders ADD COLUMN IF NOT EXISTS idempotency_key TEXT",
                "CREATE INDEX IF NOT EXISTS idx_jobs_queue ON jobs(status, priority, created_at)",
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_orders_idem ON billing_orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL",
            ]
            for statement in upgrade_statements:
                statement = _pg_upgrade_statement(statement)
                try:
                    conn.execute(statement)
                    conn.commit()
                except Exception:
                    # Wrapper already rolled this statement back.
                    if statement.lstrip().upper().startswith("CREATE INDEX"):
                        logger.warning("Upgrade index skipped (will retry on next start): %s", statement[:160])
                        continue
                    raise
            return
        for statement in upgrade_statements:
            conn.execute(statement)
        columns = {row["name"] for row in conn.execute("PRAGMA table_info(jobs)").fetchall()}
        if "heartbeat_at" not in columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN heartbeat_at TEXT")
        if "attempts" not in columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0")
        if "priority" not in columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN priority INTEGER NOT NULL DEFAULT 0")
        if "next_attempt_at" not in columns:
            conn.execute("ALTER TABLE jobs ADD COLUMN next_attempt_at TEXT")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_jobs_queue ON jobs(status, priority, created_at)")
        order_columns = {row["name"] for row in conn.execute("PRAGMA table_info(billing_orders)").fetchall()}
        if "idempotency_key" not in order_columns:
            conn.execute("ALTER TABLE billing_orders ADD COLUMN idempotency_key TEXT")
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_orders_idem "
            "ON billing_orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL"
        )
        user_columns = {row["name"] for row in conn.execute("PRAGMA table_info(users)").fetchall()}
        if "pro_expires_at" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN pro_expires_at TEXT")
        if "plan_tier" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN plan_tier TEXT NOT NULL DEFAULT 'FREE'")
        if "subscription_status" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'INACTIVE'")
        if "current_period_start" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN current_period_start TEXT")
        if "current_period_end" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN current_period_end TEXT")
        if "auto_renew" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN auto_renew INTEGER NOT NULL DEFAULT 0")
        if "cancel_at_period_end" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN cancel_at_period_end INTEGER NOT NULL DEFAULT 0")
        if "provider_subscription_id" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN provider_subscription_id TEXT")
        if "next_billing_at" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN next_billing_at TEXT")
        if "session_version" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0")
        if "is_banned" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0")
        if "banned_at" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN banned_at TEXT")
        if "ban_reason" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN ban_reason TEXT")
        if "banned_by" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN banned_by TEXT")
        if "daily_tasks_consumed" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN daily_tasks_consumed INTEGER NOT NULL DEFAULT 0")
        if "daily_tasks_reset_at" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN daily_tasks_reset_at TEXT")
        if "subscription_verified" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN subscription_verified INTEGER NOT NULL DEFAULT 0")
        if "subscription_source" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN subscription_source TEXT")
        if "fake_subscription_detected" not in user_columns:
            conn.execute("ALTER TABLE users ADD COLUMN fake_subscription_detected INTEGER NOT NULL DEFAULT 0")
        conn.commit()


def query_one(conn: Any, sql: str, params: tuple = ()) -> Any | None:
    with closing(conn.execute(sql, params)) as cursor:
        return cursor.fetchone()


def query_all(conn: Any, sql: str, params: tuple = ()) -> list[Any]:
    with closing(conn.execute(sql, params)) as cursor:
        return cursor.fetchall()


def log_event(conn: Any, event_type: str, message: str, user_id: str | None = None, ip: str | None = None) -> None:
    conn.execute(
        "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
        (user_id, event_type, message[:400], ip, utcnow()),
    )
    conn.commit()


def setting(conn: Any, key: str, default: str) -> str:
    row = query_one(conn, "SELECT value FROM settings WHERE key=?", (key,))
    return row["value"] if row else default
