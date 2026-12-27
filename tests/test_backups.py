"""Phase 2: verified database backups, retention, restores and CLI workflow."""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.backups import (  # noqa: E402
    BACKUP_PREFIX,
    PRERESTORE_PREFIX,
    TABLE_ORDER,
    BackupError,
    create_backup,
    prune_backups,
    restore_backup,
    verify_backup,
)
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, utcnow  # noqa: E402
from fileora.security import hash_password  # noqa: E402

PLAINTEXT_PASSWORD = "BackupPass123!"


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class BackupRestoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-backups-")
        base = Path(cls.tmp.name)
        cls.seed_db = base / "seed.db"

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "backup-test-secret"
            FILEORA_ENV = "development"
            DATABASE = str(cls.seed_db)
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = ""
            DB_POOL_MIN = 1
            DB_POOL_MAX = 2
            DB_POOL_TIMEOUT = 1
            PROXY_COUNT = 0
            JOB_WORKERS = 1
            JOB_POLL_SECONDS = 0.2
            AUTH_FAILURE_DELAY_MS = 0

        cls.app = create_app(TestConfig)
        cls._seed_database()
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()

        # Copy through SQLite's backup API so committed WAL rows are included.
        cls.base_db = base / "base.db"
        source = sqlite3.connect(str(cls.seed_db), timeout=30)
        target = sqlite3.connect(str(cls.base_db))
        try:
            source.backup(target)
        finally:
            target.close()
            source.close()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    @classmethod
    def _seed_database(cls):
        user_a = "u-backup-a"
        user_b = "u-backup-b"
        password_hash = hash_password(PLAINTEXT_PASSWORD)
        now = utcnow()
        with cls.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,pro_expires_at,plan_tier,"
                    "subscription_status,current_period_start,current_period_end,auto_renew,cancel_at_period_end,"
                    "provider_subscription_id,next_billing_at,created_at,last_login_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        user_a, "Backup User", "backup-user@fileora.test", password_hash, "user", "Pro",
                        "2027-01-01T00:00:00Z", "PRO", "ACTIVE", "2026-12-01T00:00:00Z",
                        "2026-12-31T00:00:00Z", 1, 0, "sub_backup_1", "2026-12-31T00:00:00Z",
                        now, now,
                    ),
                )
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
                    (user_b, "Backup Admin", "backup-admin@fileora.test", password_hash, "admin", "Team", now),
                )
                conn.execute(
                    "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,"
                    "output_name,output_path,output_bytes,error,message,progress,cancel_requested,attempts,"
                    "priority,options,created_at,started_at,completed_at,heartbeat_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        "job-backup-1", user_a, "merge-pdf", "COMPLETED", '["a.pdf","b.pdf"]', 2, 2048,
                        "merged.pdf", "/tmp/does-not-need-to-exist/merged.pdf", 4096, None, "Done", 100,
                        0, 1, 5, '{"pages":"all"}', now, now, now, now,
                    ),
                )
                conn.execute(
                    "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
                    (user_a, "login", "Signed in", "203.0.113.10", now),
                )
                conn.execute(
                    "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
                    (user_b, "admin", "Opened admin console", "203.0.113.11", now),
                )
                for key, value in (("retention_hours", "24"), ("site_name", "Fileora")):
                    conn.execute(
                        "INSERT INTO settings (key,value,updated_at) VALUES (?,?,?) "
                        "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
                        (key, value, now),
                    )
                conn.execute(
                    "INSERT INTO mobile_sessions (id,user_id,refresh_token_hash,previous_refresh_token_hash,"
                    "created_at,last_used_at,expires_at,revoked_at,revoked_reason,device_name,ip) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        "mobile-backup-1", user_a, "hash-new", "hash-old", now, now,
                        "2027-01-01T00:00:00Z", None, None, "Test Phone", "203.0.113.10",
                    ),
                )
                conn.execute(
                    "INSERT INTO billing_orders (order_id,provider,user_id,plan,amount_paise,currency,"
                    "duration_days,status,payment_session_id,provider_payment_id,paid_at,created_at,updated_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        "fileora_backup_order_1", "cashfree", user_a, "Pro", 99900, "INR", 30, "PAID",
                        "session_1", "pay_1", now, now, now,
                    ),
                )
                conn.execute(
                    "INSERT INTO billing_events (event_key,provider,created_at) VALUES (?,?,?)",
                    ("cashfree:webhook:backup-1", "cashfree", now),
                )
                conn.execute(
                    "INSERT INTO subscription_audit_log (user_id,action,plan_tier,details,created_at) "
                    "VALUES (?,?,?,?,?)",
                    (user_a, "payment_verified", "PRO", '{"order":"fileora_backup_order_1"}', now),
                )
                conn.commit()
            finally:
                conn.close()

    def setUp(self):
        self.work = Path(tempfile.mkdtemp(prefix="case-", dir=self.tmp.name))
        self.db = self.work / "fileora.db"
        shutil.copy2(self.base_db, self.db)
        self.backups = self.work / "backups"

    def tearDown(self):
        # Close any lingering sqlite handle Windows may keep briefly, then clean.
        shutil.rmtree(self.work, ignore_errors=True)

    def query_one(self, sql: str, params: tuple = ()):
        conn = sqlite3.connect(str(self.db), timeout=30)
        conn.row_factory = sqlite3.Row
        try:
            return conn.execute(sql, params).fetchone()
        finally:
            conn.close()

    def query_all(self, sql: str, params: tuple = ()) -> list:
        conn = sqlite3.connect(str(self.db), timeout=30)
        conn.row_factory = sqlite3.Row
        try:
            return conn.execute(sql, params).fetchall()
        finally:
            conn.close()

    def execute(self, sql: str, params: tuple = ()) -> None:
        conn = sqlite3.connect(str(self.db), timeout=30)
        try:
            conn.execute(sql, params)
            conn.commit()
        finally:
            conn.close()

    def table_counts(self, path: Path | None = None) -> dict[str, int]:
        conn = sqlite3.connect(str(path or self.db), timeout=30)
        try:
            return {
                table: conn.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0]
                for table in TABLE_ORDER
            }
        finally:
            conn.close()

    # --- creation and verification ---------------------------------------
    def test_create_backup_is_verified_complete_and_has_no_plaintext_password(self):
        result = create_backup(self.backups, sqlite_path=self.db)
        path = Path(result["path"])
        sidecar = Path(result["sidecar"])
        self.assertTrue(path.is_file())
        self.assertTrue(sidecar.is_file())
        self.assertTrue(path.name.startswith(BACKUP_PREFIX))
        self.assertEqual(result["source"], "sqlite")
        self.assertEqual(result["missing_tables"], [])
        self.assertEqual(result["pruned"], [])
        self.assertEqual(result["row_counts"], self.table_counts())
        self.assertEqual(len(result["row_counts"]), len(TABLE_ORDER))

        digest = _sha256(path.read_bytes())
        self.assertEqual(result["sha256"], digest)
        self.assertEqual(sidecar.read_text(encoding="utf-8"), f"{digest}  {path.name}\n")

        payload = verify_backup(path)
        self.assertEqual(payload["format"], 1)
        self.assertEqual(payload["row_counts"], self.table_counts())
        self.assertEqual(set(payload["tables"]), set(TABLE_ORDER))
        user_columns = payload["tables"]["users"]["columns"]
        user_names = {
            row[user_columns.index("id")]: row[user_columns.index("name")]
            for row in payload["tables"]["users"]["rows"]
        }
        self.assertEqual(user_names["u-backup-b"], "Backup Admin")

        uncompressed = gzip.decompress(path.read_bytes()).decode("utf-8")
        self.assertNotIn(PLAINTEXT_PASSWORD, uncompressed)
        self.assertIn("$argon2id$", uncompressed)

    def test_tampering_and_corruption_are_detected(self):
        result = create_backup(self.backups, sqlite_path=self.db)
        path = Path(result["path"])
        sidecar = Path(result["sidecar"])

        # 1. Sidecar checksum does not match the actual file bytes.
        sidecar.write_text("0" * 64 + f"  {path.name}\n", encoding="utf-8")
        with self.assertRaisesRegex(BackupError, "sidecar"):
            verify_backup(path)

        # 2. Recompressed payload with a valid outer checksum but altered body.
        payload = json.loads(gzip.decompress(path.read_bytes()).decode("utf-8"))
        payload["tables"]["users"]["rows"][0][1] = "Tampered User"
        tampered = gzip.compress(json.dumps(payload).encode("utf-8"), mtime=0)
        path.write_bytes(tampered)
        sidecar.write_text(f"{_sha256(tampered)}  {path.name}\n", encoding="utf-8")
        with self.assertRaisesRegex(BackupError, "content checksum mismatch"):
            verify_backup(path)

        # 3. Valid checksum sidecar for bytes that are not a gzip archive.
        garbage = b"this is not a backup"
        path.write_bytes(garbage)
        sidecar.write_text(f"{_sha256(garbage)}  {path.name}\n", encoding="utf-8")
        with self.assertRaisesRegex(BackupError, "not a valid gzip"):
            verify_backup(path)

    def test_corrupt_backup_is_never_restored(self):
        result = create_backup(self.backups, sqlite_path=self.db)
        path = Path(result["path"])
        payload = json.loads(gzip.decompress(path.read_bytes()).decode("utf-8"))
        payload["tables"]["users"]["rows"][0][1] = "Tampered User"
        tampered = gzip.compress(json.dumps(payload).encode("utf-8"), mtime=0)
        path.write_bytes(tampered)
        sidecar = Path(result["sidecar"])
        sidecar.write_text(f"{_sha256(tampered)}  {path.name}\n", encoding="utf-8")

        self.execute("UPDATE users SET name=? WHERE id=?", ("Current Name", "u-backup-a"))
        safety_dir = self.work / "safety"
        with self.assertRaisesRegex(BackupError, "content checksum mismatch"):
            restore_backup(path, sqlite_path=self.db, safety_dir=safety_dir)
        self.assertEqual(self.query_one("SELECT name FROM users WHERE id=?", ("u-backup-a",))["name"], "Current Name")
        self.assertFalse(safety_dir.exists(), "verification must fail before any safety snapshot or write")

    # --- retention --------------------------------------------------------
    def test_retention_prunes_oldest_backups_and_sidecars_only(self):
        directory = self.backups
        directory.mkdir(parents=True)
        created: list[Path] = []
        for day in range(1, 6):
            path = directory / f"{BACKUP_PREFIX}2026010{day}T000000000000Z.json.gz"
            path.write_bytes(b"backup-" + str(day).encode())
            path.with_name(path.name + ".sha256").write_text("digest\n", encoding="utf-8")
            created.append(path)
        safety = directory / f"{PRERESTORE_PREFIX}20260101T000000000000Z.json.gz"
        safety.write_bytes(b"safety")
        safety.with_name(safety.name + ".sha256").write_text("digest\n", encoding="utf-8")
        unrelated = directory / "notes.txt"
        unrelated.write_text("keep me", encoding="utf-8")

        removed = prune_backups(directory, keep=2)

        self.assertEqual(removed, [path.name for path in created[:3]])
        for path in created[:3]:
            self.assertFalse(path.exists())
            self.assertFalse(path.with_name(path.name + ".sha256").exists())
        for path in created[3:]:
            self.assertTrue(path.exists())
            self.assertTrue(path.with_name(path.name + ".sha256").exists())
        self.assertTrue(safety.exists())
        self.assertTrue(safety.with_name(safety.name + ".sha256").exists())
        self.assertTrue(unrelated.exists())

    def test_create_backup_with_keep_prunes_to_requested_count(self):
        for _ in range(3):
            create_backup(self.backups, sqlite_path=self.db)
        files = sorted(self.backups.glob(f"{BACKUP_PREFIX}*.json.gz"))
        self.assertEqual(len(files), 3)
        result = create_backup(self.backups, sqlite_path=self.db, keep=2)
        self.assertEqual(len(result["pruned"]), 2)
        remaining = sorted(self.backups.glob(f"{BACKUP_PREFIX}*.json.gz"))
        self.assertEqual(len(remaining), 2)
        self.assertEqual(
            sorted(path.name + ".sha256" for path in remaining),
            sorted(path.name for path in self.backups.glob(f"{BACKUP_PREFIX}*.sha256")),
        )
        self.assertEqual(sorted(result["pruned"]), sorted(path.name for path in files[:2]))

    # --- restore ----------------------------------------------------------
    def test_restore_roundtrip_is_exact_and_takes_undoable_safety_backup(self):
        backup = create_backup(self.backups, sqlite_path=self.db)
        baseline_counts = self.table_counts()
        baseline_user = dict(self.query_one("SELECT * FROM users WHERE id=?", ("u-backup-a",)))

        # Mutate the live database after the backup.
        self.execute("UPDATE users SET name=?, plan=? WHERE id=?", ("Mutated Name", "Free", "u-backup-a"))
        self.execute("DELETE FROM events")
        self.execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            ("u-extra", "Extra User", "extra@fileora.test", "hash", "user", "Free", utcnow()),
        )
        self.execute("UPDATE settings SET value=? WHERE key=?", ("48", "retention_hours"))
        mutated_counts = self.table_counts()
        self.assertNotEqual(mutated_counts, baseline_counts)

        safety_dir = self.work / "safety"
        result = restore_backup(backup["path"], sqlite_path=self.db, safety_dir=safety_dir)

        self.assertEqual(result["source"], "sqlite")
        self.assertEqual(result["tables"], baseline_counts)
        self.assertEqual(result["row_counts"], sum(baseline_counts.values()))
        self.assertEqual(self.table_counts(), baseline_counts)
        self.assertEqual(dict(self.query_one("SELECT * FROM users WHERE id=?", ("u-backup-a",))), baseline_user)
        self.assertIsNone(self.query_one("SELECT id FROM users WHERE id=?", ("u-extra",)))
        self.assertEqual(self.query_one("SELECT value FROM settings WHERE key=?", ("retention_hours",))["value"], "24")

        # The safety snapshot must contain the state that was replaced.
        safety_path = Path(result["safety_backup"])
        self.assertTrue(safety_path.is_file())
        self.assertTrue(safety_path.name.startswith(PRERESTORE_PREFIX))
        self.assertEqual(_sha256(safety_path.read_bytes()), result["safety_backup_sha256"])
        safety_payload = verify_backup(safety_path)
        self.assertEqual(safety_payload["row_counts"], mutated_counts)
        safety_users = {
            row[safety_payload["tables"]["users"]["columns"].index("id")]:
            row[safety_payload["tables"]["users"]["columns"].index("name")]
            for row in safety_payload["tables"]["users"]["rows"]
        }
        self.assertEqual(safety_users["u-backup-a"], "Mutated Name")
        self.assertEqual(safety_users["u-extra"], "Extra User")
        self.assertEqual(safety_payload["tables"]["events"]["rows"], [])

        # Restoring the safety snapshot undoes the restore itself.
        undo = restore_backup(safety_path, sqlite_path=self.db, safety_dir=self.work / "safety-undo")
        self.assertEqual(self.table_counts(), mutated_counts)
        self.assertEqual(undo["tables"], mutated_counts)
        self.assertEqual(self.query_one("SELECT name FROM users WHERE id=?", ("u-backup-a",))["name"], "Mutated Name")

    def test_restore_refuses_targets_missing_schema_or_columns(self):
        backup = create_backup(self.backups, sqlite_path=self.db)

        empty_db = self.work / "empty.db"
        sqlite3.connect(str(empty_db)).close()
        with self.assertRaisesRegex(BackupError, "missing table 'users'"):
            restore_backup(backup["path"], sqlite_path=empty_db, safety_dir=self.work / "safety-empty")
        conn = sqlite3.connect(str(empty_db))
        try:
            tables = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        finally:
            conn.close()
        self.assertEqual(tables, [])

        # A target database with an older/incompatible schema is rejected
        # before any row is deleted.
        old_db = self.work / "old-schema.db"
        shutil.copy2(self.base_db, old_db)
        baseline_users = self.table_counts()["users"]
        conn = sqlite3.connect(str(old_db), timeout=30)
        try:
            conn.execute("ALTER TABLE users DROP COLUMN next_billing_at")
            conn.commit()
            conn.execute("UPDATE users SET name=? WHERE id=?", ("Old Schema User", "u-backup-a"))
            conn.commit()
        finally:
            conn.close()
        with self.assertRaisesRegex(BackupError, "missing columns: next_billing_at"):
            restore_backup(backup["path"], sqlite_path=old_db, safety_dir=self.work / "safety-old")
        conn = sqlite3.connect(str(old_db), timeout=30)
        try:
            name = conn.execute("SELECT name FROM users WHERE id=?", ("u-backup-a",)).fetchone()[0]
            count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        finally:
            conn.close()
        self.assertEqual(name, "Old Schema User")
        self.assertEqual(count, baseline_users)

    def test_failed_restore_rolls_back_all_changes(self):
        backup = create_backup(self.backups, sqlite_path=self.db)
        self.execute("UPDATE users SET name=? WHERE id=?", ("Target Before Failed Restore", "u-backup-a"))
        self.execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            ("u-target-extra", "Target Extra", "target-extra@fileora.test", "hash", "user", "Free", utcnow()),
        )
        self.execute("DELETE FROM events WHERE user_id=?", ("u-backup-b",))
        before_counts = self.table_counts()
        self.execute(
            "CREATE TRIGGER fail_jobs_insert BEFORE INSERT ON jobs "
            "BEGIN SELECT RAISE(ABORT, 'simulated failure'); END"
        )

        with self.assertRaisesRegex(BackupError, "SQLite restore failed"):
            restore_backup(backup["path"], sqlite_path=self.db, safety_dir=self.work / "safety")

        self.assertEqual(self.table_counts(), before_counts)
        self.assertEqual(
            self.query_one("SELECT name FROM users WHERE id=?", ("u-backup-a",))["name"],
            "Target Before Failed Restore",
        )
        self.assertIsNotNone(self.query_one("SELECT id FROM users WHERE id=?", ("u-target-extra",)))
        self.assertEqual(
            self.query_one("SELECT COUNT(*) AS n FROM events WHERE user_id=?", ("u-backup-b",))["n"], 0
        )

    # --- CLI workflow -----------------------------------------------------
    def run_script(self, script: str, *args: str) -> subprocess.CompletedProcess:
        env = os.environ.copy()
        env.pop("DATABASE_URL", None)
        env.pop("FILEORA_BACKUP_DIR", None)
        env.pop("FILEORA_SQLITE_PATH", None)
        env.pop("FILEORA_DB_SSLMODE", None)
        return subprocess.run(
            [sys.executable, str(ROOT / "scripts" / script), *args],
            cwd=str(ROOT),
            env=env,
            capture_output=True,
            text=True,
            timeout=120,
        )

    def test_cli_backup_dry_run_confirm_and_refuse_corrupt(self):
        out_dir = self.work / "cli-backups"
        created = self.run_script(
            "backup.py", "--sqlite-path", str(self.db), "--output-dir", str(out_dir), "--keep", "1"
        )
        self.assertEqual(created.returncode, 0, created.stderr)
        meta = json.loads(created.stdout)
        backup_path = Path(meta["path"])
        self.assertTrue(backup_path.is_file())
        self.assertEqual(meta["source"], "sqlite")
        self.assertEqual(meta["row_counts"], self.table_counts())

        # A second run exercises retention from the CLI.
        second = self.run_script(
            "backup.py", "--sqlite-path", str(self.db), "--output-dir", str(out_dir), "--keep", "1"
        )
        self.assertEqual(second.returncode, 0, second.stderr)
        second_meta = json.loads(second.stdout)
        self.assertEqual(len(second_meta["pruned"]), 1)
        self.assertEqual(len(list(out_dir.glob(f"{BACKUP_PREFIX}*.json.gz"))), 1)
        backup_path = Path(second_meta["path"])

        baseline_name = self.query_one("SELECT name FROM users WHERE id=?", ("u-backup-a",))["name"]
        dry = self.run_script("restore.py", str(backup_path), "--sqlite-path", str(self.db), "--dry-run")
        self.assertEqual(dry.returncode, 0, dry.stderr)
        dry_meta = json.loads(dry.stdout)
        self.assertTrue(dry_meta["dryRun"])
        self.assertEqual(dry_meta["row_counts"], self.table_counts())
        self.assertEqual(self.query_one("SELECT name FROM users WHERE id=?", ("u-backup-a",))["name"], baseline_name)

        self.execute("UPDATE users SET name=? WHERE id=?", ("Changed Through App", "u-backup-a"))
        refused = self.run_script("restore.py", str(backup_path), "--sqlite-path", str(self.db))
        self.assertEqual(refused.returncode, 2)
        self.assertIn("--yes", refused.stderr)
        self.assertEqual(
            self.query_one("SELECT name FROM users WHERE id=?", ("u-backup-a",))["name"], "Changed Through App"
        )

        safety_dir = self.work / "cli-safety"
        restored = self.run_script(
            "restore.py",
            str(backup_path),
            "--sqlite-path",
            str(self.db),
            "--safety-dir",
            str(safety_dir),
            "--yes",
        )
        self.assertEqual(restored.returncode, 0, restored.stderr)
        restored_meta = json.loads(restored.stdout)
        self.assertEqual(restored_meta["tables"], self.table_counts())
        self.assertTrue(Path(restored_meta["safety_backup"]).is_file())
        self.assertTrue(Path(restored_meta["safety_backup"]).name.startswith(PRERESTORE_PREFIX))
        self.assertEqual(self.query_one("SELECT name FROM users WHERE id=?", ("u-backup-a",))["name"], baseline_name)

        # Corrupt the backup and confirm restore refuses before touching data.
        payload = json.loads(gzip.decompress(backup_path.read_bytes()).decode("utf-8"))
        payload["tables"]["users"]["rows"][0][1] = "Injected"
        tampered = gzip.compress(json.dumps(payload).encode("utf-8"), mtime=0)
        backup_path.write_bytes(tampered)
        backup_path.with_name(backup_path.name + ".sha256").write_text(
            f"{_sha256(tampered)}  {backup_path.name}\n", encoding="utf-8"
        )
        bad = self.run_script("restore.py", str(backup_path), "--sqlite-path", str(self.db), "--dry-run")
        self.assertEqual(bad.returncode, 1)
        self.assertIn("Restore refused", bad.stderr)
        self.assertEqual(self.query_one("SELECT name FROM users WHERE id=?", ("u-backup-a",))["name"], baseline_name)


if __name__ == "__main__":
    unittest.main()
