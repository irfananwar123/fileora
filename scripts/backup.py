"""Create a verified Fileora database backup.

Usage:
    python scripts/backup.py --output-dir instance/backups --keep 14

Target selection:
    DATABASE_URL set   -> PostgreSQL logical backup (DATABASE_URL / FILEORA_DB_SSLMODE)
    DATABASE_URL empty -> SQLite file (--sqlite-path or FILEORA_SQLITE_PATH or instance/fileora.db)

Exit codes: 0 success, 1 failure. Output is JSON metadata; no credentials are printed.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora.backups import BackupError, create_backup  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Create a Fileora database backup.")
    parser.add_argument("--output-dir", default="", help="Directory for backup files (default: instance/backups).")
    parser.add_argument("--keep", type=int, default=14, help="Keep this many newest backups (0 disables pruning).")
    parser.add_argument("--database-url", default=None, help="PostgreSQL URL (default: DATABASE_URL env).")
    parser.add_argument("--sqlite-path", default="", help="SQLite file when DATABASE_URL is not used.")
    parser.add_argument("--sslmode", default="", help="PostgreSQL sslmode (default: FILEORA_DB_SSLMODE).")
    args = parser.parse_args(argv)

    database_url = (
        args.database_url if args.database_url is not None else os.environ.get("DATABASE_URL", "")
    ).strip()
    output_dir = (
        args.output_dir
        or os.environ.get("FILEORA_BACKUP_DIR", "").strip()
        or str(ROOT / "instance" / "backups")
    )
    sqlite_path = (
        args.sqlite_path
        or os.environ.get("FILEORA_SQLITE_PATH", "").strip()
        or str(ROOT / "instance" / "fileora.db")
    )
    sslmode = args.sslmode or os.environ.get("FILEORA_DB_SSLMODE", "").strip()

    try:
        result = create_backup(
            output_dir,
            database_url=database_url,
            sqlite_path=sqlite_path,
            sslmode=sslmode,
            keep=args.keep if args.keep > 0 else None,
        )
    except BackupError as exc:
        print(f"Backup failed: {exc}", file=sys.stderr)
        return 1
    except Exception as exc:  # never print credentials or connection strings
        print(f"Backup failed unexpectedly: {type(exc).__name__}", file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
