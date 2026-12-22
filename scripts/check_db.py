"""Test a fresh PostgreSQL connection outside the web pool.

Usage (Render shell):
    python scripts/check_db.py

Prints only the host, port, SSL mode, IPv4/IPv6 resolution and a short,
credential-redacted reason. It never prints the password or full URL.
"""

from __future__ import annotations

import os
import socket
import sys
from pathlib import Path
from urllib.parse import parse_qsl, urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora.config import Config  # noqa: E402
from fileora.db import build_dsn  # noqa: E402


def redact(text: str, parsed) -> str:
    for secret in (parsed.password, parsed.username):
        if secret and len(secret) >= 4:
            text = text.replace(secret, "***")
    return text.splitlines()[0][:200] if text else ""


def main() -> int:
    url = (Config.DATABASE_URL or "").strip()
    if not url:
        print("DATABASE_URL is not set; the app uses SQLite.")
        return 1
    parsed = urlparse(url)
    host = parsed.hostname or "(unknown)"
    port = parsed.port or 5432
    params = dict(parse_qsl(parsed.query))
    print(f"Target: {host}:{port} sslmode={params.get('sslmode') or Config.DB_SSLMODE or 'require (default)'} "
          f"dbname={parsed.path.lstrip('/') or 'postgres'}")
    if host.endswith(".supabase.co"):
        print("Note: direct Supabase host; Render needs the Session pooler (IPv4).")
    try:
        families = {entry[0] for entry in socket.getaddrinfo(host, port)}
    except OSError as exc:
        print(f"DNS failed: {type(exc).__name__}")
        return 2
    labels = {socket.AF_INET: "IPv4", socket.AF_INET6: "IPv6"}
    print("Resolves to:", ", ".join(labels.get(family, str(family)) for family in sorted(families)))

    try:
        import psycopg
    except ImportError:
        print("psycopg is not installed.")
        return 2
    try:
        dsn = build_dsn(url, Config.DB_SSLMODE)
        with psycopg.connect(dsn, connect_timeout=10) as conn:
            with conn.cursor() as cursor:
                cursor.execute("SELECT 1")
                value = cursor.fetchone()[0]
        print("Fresh SELECT 1:", "ok" if value == 1 else "unexpected result")
        return 0
    except Exception as exc:
        print(f"Fresh connection failed: {type(exc).__name__}")
        reason = redact(str(exc), parsed)
        if reason:
            print("Reason:", reason)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
