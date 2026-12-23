"""PostgreSQL-only regression test: concurrent schema initialization.

Two independent pooled connections run ensure_schema_upgrades() at the same
time against a database without mobile_sessions. The advisory lock must let
both operations succeed.

Requires a dedicated test database (never production):
    $env:FILEORA_TEST_DATABASE_URL="postgresql://user:pass@host/db"
    $env:FILEORA_DB_SSLMODE="require"
    python -m pytest tests/test_postgres_schema_concurrency.py -v
"""

from __future__ import annotations

import os
import sys
import tempfile
import threading
import unittest
import uuid
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PG_URL = os.environ.get("FILEORA_TEST_DATABASE_URL", "").strip()


@unittest.skipUnless(PG_URL, "Set FILEORA_TEST_DATABASE_URL to run PostgreSQL concurrency tests")
class PostgresSchemaConcurrencyTests(unittest.TestCase):
    ROUNDS = 5

    @classmethod
    def setUpClass(cls):
        import psycopg

        from fileora import create_app
        from fileora.config import DevelopmentConfig
        from fileora.db import connect_db

        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-concurrency-")
        base = Path(cls.tmp.name)
        parts = urlsplit(PG_URL)
        if parts.scheme not in {"postgres", "postgresql"}:
            raise unittest.SkipTest("FILEORA_TEST_DATABASE_URL must be a postgresql:// URL")

        # A uniquely named sibling database keeps this test away from every
        # other test's records. It is dropped in tearDownClass.
        cls.base_url = PG_URL
        cls.db_name = f"fileora_concurrency_{uuid.uuid4().hex[:12]}"
        cls.test_url = urlunsplit(
            (parts.scheme, parts.netloc, f"/{cls.db_name}", parts.query, parts.fragment)
        )
        try:
            with psycopg.connect(PG_URL, autocommit=True, connect_timeout=10) as conn:
                conn.execute(f'CREATE DATABASE "{cls.db_name}"')
        except Exception as exc:  # noqa: BLE001
            raise unittest.SkipTest(f"Cannot create an isolated test database: {exc}")

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "schema-concurrency-test-secret"
            FILEORA_ENV = "development"
            DATABASE = str(base / "unused.db")
            DATABASE_URL = cls.test_url
            DB_SSLMODE = os.environ.get("FILEORA_DB_SSLMODE", "").strip()
            DB_POOL_MIN = 1
            DB_POOL_MAX = 4
            DB_POOL_TIMEOUT = 2
            PROXY_COUNT = 0
            FILEORA_UPLOAD_ROOT = str(base / "files")
            JOB_WORKERS = 1
            JOB_POLL_SECONDS = 0.2

        cls.app = create_app(TestConfig)

        # Simulate a database from before Stage 1: base schema exists, the new
        # mobile_sessions table does not.
        with cls.app.app_context():
            conn = connect_db()
            try:
                conn.execute("DROP TABLE IF EXISTS mobile_sessions")
                conn.commit()
            finally:
                conn.close()

    @classmethod
    def tearDownClass(cls):
        import psycopg

        try:
            cls.app.extensions["job_manager"].stop()
            if "db_pool" in cls.app.extensions:
                cls.app.extensions["db_pool"].close()
        finally:
            try:
                with psycopg.connect(cls.base_url, autocommit=True, connect_timeout=10) as conn:
                    try:
                        conn.execute(f'DROP DATABASE IF EXISTS "{cls.db_name}" WITH (FORCE)')
                    except Exception:
                        conn.execute(f'DROP DATABASE IF EXISTS "{cls.db_name}"')
            finally:
                cls.tmp.cleanup()

    def test_concurrent_ensure_schema_upgrades_succeeds(self):
        from fileora.db import connect_db, ensure_schema_upgrades, query_one

        for round_no in range(1, self.ROUNDS + 1):
            with self.app.app_context():
                conn = connect_db()
                try:
                    conn.execute("DROP TABLE IF EXISTS mobile_sessions")
                    conn.commit()
                finally:
                    conn.close()

            barrier = threading.Barrier(2)
            results: list = []

            def worker() -> None:
                with self.app.app_context():
                    try:
                        barrier.wait(timeout=15)
                        ensure_schema_upgrades()
                        results.append(None)
                    except BaseException as exc:  # noqa: BLE001
                        results.append(exc)

            threads = [
                threading.Thread(target=worker, name=f"migration-{round_no}-{index}")
                for index in range(2)
            ]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=60)

            self.assertFalse(any(thread.is_alive() for thread in threads),
                             f"round {round_no}: migration deadlocked")
            self.assertEqual(len(results), 2, f"round {round_no}: workers did not finish")
            errors = [result for result in results if result is not None]
            self.assertEqual(errors, [], f"round {round_no}: {errors}")

        with self.app.app_context():
            conn = connect_db()
            try:
                row = query_one(
                    conn,
                    "SELECT COUNT(*) AS n FROM information_schema.tables "
                    "WHERE table_schema=current_schema() AND table_name='mobile_sessions'",
                )
            finally:
                conn.close()
        self.assertEqual(row["n"], 1)


if __name__ == "__main__":
    unittest.main()
