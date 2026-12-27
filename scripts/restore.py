"""Restore a verified Fileora database backup.

Usage:
    python scripts/restore.py instance/backups/fileora-backup-....json.gz --dry-run
    python scripts/restore.py instance/backups/fileora-backup-....json.gz --yes

The restore validates checksums first, requires --yes to write, creates an
automatic pre-restore safety backup, and runs in a single transaction (any
failure rolls back completely). Run the app's migrations before restoring an
older backup into a newer schema.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora.backups import BackupError, restore_backup, verify_backup  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Restore a Fileora database backup.")
    parser.add_argument("backup_file", help="Path to a fileora-backup-*.json.gz file.")
    parser.add_argument("--dry-run", action="store_true", help="Verify and summarize without changing the target.")
    parser.add_argument("--yes", action="store_true", help="Confirm the destructive restore.")
    parser.add_argument("--database-url", default=None, help="PostgreSQL URL (default: DATABASE_URL env).")
    parser.add_argument("--sqlite-path", default="", help="SQLite file when DATABASE_URL is not used.")
    parser.add_argument("--sslmode", default="", help="PostgreSQL sslmode (default: FILEORA_DB_SSLMODE).")
    parser.add_argument("--safety-dir", default="", help="Directory for the pre-restore safety backup.")
    args = parser.parse_args(argv)

    database_url = (
        args.database_url if args.database_url is not None else os.environ.get("DATABASE_URL", "")
    ).strip()
    sqlite_path = (
        args.sqlite_path
        or os.environ.get("FILEORA_SQLITE_PATH", "").strip()
        or str(ROOT / "instance" / "fileora.db")
    )
    sslmode = args.sslmode or os.environ.get("FILEORA_DB_SSLMODE", "").strip()
    safety_dir = (
        args.safety_dir
        or os.environ.get("FILEORA_BACKUP_DIR", "").strip()
        or str(ROOT / "instance" / "backups")
    )
    engine = "PostgreSQL" if database_url else f"SQLite ({sqlite_path})"

    try:
        payload = verify_backup(args.backup_file)
    except BackupError as exc:
        print(f"Restore refused: {exc}", file=sys.stderr)
        return 1

    summary = {
        "backup": args.backup_file,
        "backup_created_at": payload.get("created_at"),
        "backup_source": payload.get("source"),
        "target": engine,
        "row_counts": payload.get("row_counts", {}),
        "missing_tables": payload.get("missing_tables", []),
    }
    if args.dry_run:
        summary["dryRun"] = True
        print(json.dumps(summary, indent=2))
        return 0
    if not args.yes:
        print("Restore is destructive and replaces data in the tables listed above.", file=sys.stderr)
        print("Re-run with --yes after reviewing --dry-run output.", file=sys.stderr)
        return 2

    mode = "PostgreSQL" if database_url else "SQLite"
    print(
        f"WARNING: restoring into {mode}. Stop writers / put the service in maintenance first.",
        file=sys.stderr,
    )
    try:
        result = restore_backup(
            args.backup_file,
            database_url=database_url,
            sqlite_path=sqlite_path,
            sslmode=sslmode,
            safety_dir=safety_dir,
        )
    except BackupError as exc:
        print(f"Restore failed (no changes committed): {exc}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"Restore failed unexpectedly (no changes committed): {type(exc).__name__}", file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
