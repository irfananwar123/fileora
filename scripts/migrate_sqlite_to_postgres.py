"""Migrate an existing Fileora SQLite database to PostgreSQL (Supabase).

Usage:
    $env:DATABASE_URL="postgresql://..."
    python scripts/migrate_sqlite_to_postgres.py

Optional:
    FILEORA_SQLITE_PATH=instance/fileora.db
    FILEORA_DB_SSLMODE=require

The migration is idempotent: existing rows are left untouched (ON CONFLICT DO NOTHING)
and all four tables are created if they do not yet exist.
"""

from __future__ import annotations

import os
import sqlite3
import sys
from pathlib import Path

from psycopg import rows
from psycopg_pool import ConnectionPool

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora.db import SCHEMA_POSTGRES, build_dsn  # noqa: E402

TABLES = {
    "users": ("id", "name", "email", "password_hash", "role", "plan", "created_at", "last_login_at"),
    "jobs": (
        "id", "user_id", "tool_id", "status", "source_names", "source_count", "total_bytes",
        "output_name", "output_path", "output_bytes", "error", "message", "progress",
        "cancel_requested", "options", "created_at", "started_at", "completed_at",
    ),
    "events": ("id", "user_id", "type", "message", "ip", "created_at"),
    "settings": ("key", "value", "updated_at"),
}


def main() -> int:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        print("ERROR: DATABASE_URL is required.", file=sys.stderr)
        return 1
    sqlite_path = Path(os.environ.get("FILEORA_SQLITE_PATH") or (ROOT / "instance" / "fileora.db"))
    if not sqlite_path.is_file():
        print(f"ERROR: SQLite database not found at {sqlite_path}", file=sys.stderr)
        return 1

    dsn = build_dsn(url, os.environ.get("FILEORA_DB_SSLMODE", "require").strip())
    source = sqlite3.connect(str(sqlite_path))
    source.row_factory = sqlite3.Row
    pool = ConnectionPool(conninfo=dsn, min_size=1, max_size=2, kwargs={"row_factory": rows.dict_row}, open=True)
    try:
        with pool.connection() as target:
            for statement in [part.strip() for part in SCHEMA_POSTGRES.split(";") if part.strip()]:
                target.execute(statement)
            target.commit()
            print("PostgreSQL schema: ready")

            for table, columns in TABLES.items():
                source_rows = source.execute(f"SELECT {', '.join(columns)} FROM {table}").fetchall()
                placeholders = ", ".join(["%s"] * len(columns))
                sql = (
                    f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({placeholders}) "
                    "ON CONFLICT DO NOTHING"
                )
                before = target.execute(f"SELECT COUNT(*) AS n FROM {table}").fetchone()["n"]
                with target.cursor() as cursor:
                    cursor.executemany(sql, [tuple(row[col] for col in columns) for row in source_rows])
                target.commit()
                after = target.execute(f"SELECT COUNT(*) AS n FROM {table}").fetchone()["n"]
                print(f"{table}: {len(source_rows)} in SQLite, {after - before} inserted, {before} already present")

            target.execute(
                "SELECT setval(pg_get_serial_sequence('events','id'), "
                "COALESCE((SELECT MAX(id) FROM events), 0) + 1, false)"
            )
            target.commit()

            orphans = target.execute(
                "SELECT COUNT(*) AS n FROM jobs j LEFT JOIN users u ON u.id=j.user_id WHERE u.id IS NULL"
            ).fetchone()["n"]
            if orphans:
                print(f"ERROR: {orphans} job(s) reference missing users; migration aborted.", file=sys.stderr)
                return 1
            counts = {table: target.execute(f"SELECT COUNT(*) AS n FROM {table}").fetchone()["n"] for table in TABLES}
            print("Verification passed. PostgreSQL row counts:", counts)
        return 0
    finally:
        source.close()
        pool.close()


if __name__ == "__main__":
    raise SystemExit(main())
