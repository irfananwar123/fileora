"""Database access for SQLite (local development) and PostgreSQL (production).

All application SQL keeps SQLite's ``?`` parameter style. The PostgreSQL adapter
translates placeholders to psycopg's ``%s`` style and exposes dict-like rows so
query helpers, transactions and callers work identically on both engines.
"""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

from flask import g, current_app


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
    created_at TEXT NOT NULL,
    last_login_at TEXT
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
    options TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_user_created ON jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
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
    created_at TEXT NOT NULL,
    last_login_at TEXT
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
    options TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_user_created ON jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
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


def build_dsn(url: str, sslmode: str = "") -> str:
    """Normalize a PostgreSQL URL without discarding credentials or query options."""
    if not url:
        return ""
    parsed = urlparse(url)
    params = parse_qsl(parsed.query, keep_blank_values=True)
    if sslmode and not any(key == "sslmode" for key, _ in params):
        params.append(("sslmode", sslmode))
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
    """Thin DB-API-compatible wrapper over a pooled psycopg3 connection."""

    def __init__(self, raw: Any, pool: Any) -> None:
        self._raw = raw
        self._pool = pool
        self._returned = False

    def execute(self, sql: str, params: tuple | list = ()) -> Any:
        return self._raw.execute(to_psycopg_sql(sql), params)

    def executemany(self, sql: str, param_seq) -> Any:
        return self._raw.executemany(to_psycopg_sql(sql), param_seq)

    def commit(self) -> None:
        self._raw.commit()

    def rollback(self) -> None:
        self._raw.rollback()

    def close(self) -> None:
        if not self._returned:
            self._returned = True
            self._pool.putconn(self._raw)


def is_postgres(app=None) -> bool:
    app = app or current_app
    return bool(app and app.config.get("DATABASE_URL"))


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
        min_size=app.config.get("DB_POOL_MIN", 1),
        max_size=app.config.get("DB_POOL_MAX", 5),
        kwargs={"row_factory": rows.dict_row, "connect_timeout": 10},
        open=True,
    )
    app.extensions["db_pool"] = pool
    app.extensions["db_dsn"] = dsn
    import atexit

    atexit.register(pool.close)


def connect_db() -> Any:
    if is_postgres():
        pool = current_app.extensions["db_pool"]
        return PostgresConnection(pool.getconn(), pool)
    conn = sqlite3.connect(current_app.config["DATABASE"] if current_app else "instance/fileora.db", timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def get_db() -> Any:
    if "db" not in g:
        g.db = connect_db()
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
    finally:
        conn.close()


def _statements(schema: str) -> list[str]:
    return [part.strip() for part in schema.split(";") if part.strip()]


def init_db() -> None:
    with closing(connect_db()) as conn:
        if is_postgres():
            for statement in _statements(SCHEMA_POSTGRES):
                conn.execute(statement)
            conn.commit()
        else:
            conn.executescript(SCHEMA_SQLITE)
            conn.commit()


def query_one(conn: Any, sql: str, params: tuple = ()) -> Any | None:
    return conn.execute(sql, params).fetchone()


def query_all(conn: Any, sql: str, params: tuple = ()) -> list[Any]:
    return conn.execute(sql, params).fetchall()


def log_event(conn: Any, event_type: str, message: str, user_id: str | None = None, ip: str | None = None) -> None:
    conn.execute(
        "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
        (user_id, event_type, message[:400], ip, utcnow()),
    )
    conn.commit()


def setting(conn: Any, key: str, default: str) -> str:
    row = query_one(conn, "SELECT value FROM settings WHERE key=?", (key,))
    return row["value"] if row else default
