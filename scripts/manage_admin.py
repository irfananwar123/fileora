"""Safely inspect and repair the Fileora administrator account.

Usage:
    python scripts/manage_admin.py status
    python scripts/manage_admin.py promote
    python scripts/manage_admin.py set-password
    python scripts/manage_admin.py set-password --create

Email: --email or FILEORA_ADMIN_EMAIL.
Password: FILEORA_ADMIN_PASSWORD or a hidden interactive prompt.

The script never prints passwords, password hashes, connection strings or
complete email addresses.
"""

from __future__ import annotations

import argparse
import getpass
import os
import socket
import sys
from pathlib import Path
from urllib.parse import parse_qsl, urlparse

from flask import Flask
from werkzeug.security import check_password_hash, generate_password_hash

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora.config import Config, DevelopmentConfig, ProductionConfig  # noqa: E402
from fileora.db import connect_db, init_pool, query_one, utcnow  # noqa: E402
from fileora.demo import LEGACY_DEMO_CREDENTIALS  # noqa: E402

PRODUCTION = {"production", "staging", "prod"}


def mask_email(email: str) -> str:
    email = (email or "").strip()
    if "@" not in email:
        return "(not set)"
    local, domain = email.split("@", 1)
    return f"{local[:1] or '*'}***@{domain}"


def build_app() -> Flask:
    app = Flask("fileora-admin")
    config_class = ProductionConfig if Config.FILEORA_ENV in PRODUCTION else DevelopmentConfig
    app.config.from_object(config_class)
    if app.config.get("DATABASE_URL"):
        init_pool(app)
    else:
        app.config["DATABASE"] = str(ROOT / "instance" / "fileora.db")
    return app


def configured_email(args) -> str:
    return (args.email or os.environ.get("FILEORA_ADMIN_EMAIL") or "").strip().lower()


def read_password(args) -> str:
    password = os.environ.get("FILEORA_ADMIN_PASSWORD") or ""
    if password:
        return password
    if not sys.stdin.isatty():
        print("Set FILEORA_ADMIN_PASSWORD or run interactively.", file=sys.stderr)
        return ""
    first = getpass.getpass("New administrator password: ")
    second = getpass.getpass("Repeat new administrator password: ")
    if first != second:
        print("Passwords do not match.", file=sys.stderr)
        return ""
    return first


def describe_target() -> None:
    """Print host/port/SSL/db only; never user, password or the full URL."""
    url = Config.DATABASE_URL
    if not url:
        print("Database target: SQLite (DATABASE_URL not set)")
        return
    parsed = urlparse(url)
    host = parsed.hostname or "(unknown)"
    port = parsed.port or 5432
    params = dict(parse_qsl(parsed.query))
    print(f"Database target: {host}:{port} sslmode={params.get('sslmode', 'require (default)')} "
          f"dbname={parsed.path.lstrip('/') or 'postgres'}")
    if host.endswith(".supabase.co"):
        print("Note: direct Supabase host. Render cannot reach IPv6-only direct connections; use the Session pooler.")
    elif host.endswith(".pooler.supabase.com"):
        print("Note: Supabase pooler host detected.")
    try:
        families = {entry[0] for entry in socket.getaddrinfo(host, port)}
        labels = {socket.AF_INET: "IPv4", socket.AF_INET6: "IPv6"}
        print("Resolves to:", ", ".join(labels.get(family, str(family)) for family in sorted(families)))
    except OSError as exc:
        print(f"DNS lookup failed: {type(exc).__name__}")


def status(conn, args) -> int:
    email = configured_email(args)
    password = os.environ.get("FILEORA_ADMIN_PASSWORD") or ""
    print(f"Environment: {Config.FILEORA_ENV}")
    print(f"Database: {'PostgreSQL' if Config.DATABASE_URL else 'SQLite'}")
    describe_target()
    print(f"Configured email: {mask_email(email)}")
    if not email:
        print("Account found: no (configure FILEORA_ADMIN_EMAIL or pass --email)")
        return 1
    row = query_one(conn, "SELECT role,password_hash FROM users WHERE LOWER(email)=LOWER(?)", (email,))
    print(f"Account found: {'yes' if row else 'no'}")
    if row:
        print(f"Role: {row['role']}")
        if password:
            matches = check_password_hash(row["password_hash"], password)
            print(f"Password matches FILEORA_ADMIN_PASSWORD: {'yes' if matches else 'no'}")
        else:
            print("Password matches FILEORA_ADMIN_PASSWORD: (not checked, variable not set)")
    for demo_email, demo_password in LEGACY_DEMO_CREDENTIALS.items():
        demo = query_one(conn, "SELECT password_hash FROM users WHERE LOWER(email)=LOWER(?)", (demo_email,))
        if demo is None:
            state = "absent"
        elif check_password_hash(demo["password_hash"], demo_password):
            state = "present with unchanged demo password (refused in production)"
        else:
            state = "present with a changed password"
        print(f"Legacy demo account {mask_email(demo_email)}: {state}")
    return 0


def promote(conn, args) -> int:
    email = configured_email(args)
    if not email:
        print("FILEORA_ADMIN_EMAIL or --email is required.", file=sys.stderr)
        return 1
    row = query_one(conn, "SELECT id,role FROM users WHERE LOWER(email)=LOWER(?)", (email,))
    if row is None:
        print("No account exists for the configured email; use set-password --create.", file=sys.stderr)
        return 1
    if row["role"] == "admin":
        print("The configured account is already an administrator.")
        return 0
    conn.execute("UPDATE users SET role='admin' WHERE id=?", (row["id"],))
    conn.commit()
    print("Administrator role granted. No password was changed.")
    return 0


def set_password(conn, args) -> int:
    email = configured_email(args)
    if not email:
        print("FILEORA_ADMIN_EMAIL or --email is required.", file=sys.stderr)
        return 1
    password = read_password(args)
    if len(password) < 8:
        print("A password of at least 8 characters is required.", file=sys.stderr)
        return 1
    row = query_one(conn, "SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,))
    if row is None:
        if not args.create:
            print("No account exists for the configured email; rerun with --create.", file=sys.stderr)
            return 1
        conn.execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            (os.urandom(16).hex(), "Fileora Admin", email, generate_password_hash(password), "admin", "Team", utcnow()),
        )
        conn.commit()
        print("Administrator account created and password stored as a hash.")
        return 0
    conn.execute("UPDATE users SET password_hash=? WHERE id=?", (generate_password_hash(password), row["id"]))
    conn.commit()
    print("Administrator password updated (stored as a hash).")
    if os.environ.get("FILEORA_ADMIN_SYNC", "").strip().lower() in {"1", "true", "yes", "on"}:
        print("Note: FILEORA_ADMIN_SYNC is enabled; update FILEORA_ADMIN_PASSWORD in the environment too.")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--email", help="Account email (defaults to FILEORA_ADMIN_EMAIL)")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status", help="Show whether the account exists, its role and (optionally) whether the env password matches")
    sub.add_parser("promote", help="Grant the administrator role without changing the password")
    reset = sub.add_parser("set-password", help="Set a new administrator password")
    reset.add_argument("--create", action="store_true", help="Create the administrator account if it does not exist")

    args = parser.parse_args(argv)
    try:
        app = build_app()
    except Exception as exc:  # Never echo connection details or DSNs.
        print(f"Could not initialize the database connection ({type(exc).__name__}).", file=sys.stderr)
        return 2

    with app.app_context():
        conn = connect_db()
        try:
            return {"status": status, "promote": promote, "set-password": set_password}[args.command](conn, args)
        except Exception as exc:  # Never echo SQL or driver messages.
            print(f"Database operation failed ({type(exc).__name__}). Verify DATABASE_URL and the schema.", file=sys.stderr)
            return 2
        finally:
            conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
