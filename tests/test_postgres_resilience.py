"""PostgreSQL resilience tests: connection loss, rollback, reconnect and health.

Requires a dedicated PostgreSQL test database:
    $env:FILEORA_TEST_DATABASE_URL="postgresql://user:pass@host/db"
    $env:FILEORA_DB_SSLMODE="require"
    python -m unittest tests.test_postgres_resilience -v

Connections are killed with pg_terminate_backend, which safely simulates the
SSL/EOF disconnect seen in production without touching other databases.
"""

from __future__ import annotations

import io
import os
import re
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PG_URL = os.environ.get("FILEORA_TEST_DATABASE_URL", "").strip()


@unittest.skipUnless(PG_URL, "Set FILEORA_TEST_DATABASE_URL to run PostgreSQL resilience tests")
class PostgresResilienceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import psycopg

        from fileora import create_app
        from fileora.config import DevelopmentConfig
        from fileora.db import build_dsn

        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-pg-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "test-secret"
            FILEORA_ENV = "development"
            DATABASE_URL = PG_URL
            DB_SSLMODE = os.environ.get("FILEORA_DB_SSLMODE", "").strip()
            DB_POOL_MIN = 1
            DB_POOL_MAX = 3
            DB_POOL_TIMEOUT = 2
            DB_MAX_IDLE = 60
            DB_MAX_LIFETIME = 300
            DB_RECONNECT_TIMEOUT = 10
            PROXY_COUNT = 0
            FILEORA_UPLOAD_ROOT = str(base / "files")
            JOB_WORKERS = 2
            JOB_POLL_SECONDS = 0.2
            JOB_MAX_ATTEMPTS = 2

        cls.app = create_app(TestConfig)
        cls.app.add_url_rule("/boom-test", "boom_test", lambda: (_ for _ in ()).throw(RuntimeError("boom")))
        cls.client = cls.app.test_client()
        cls.dsn = build_dsn(PG_URL, os.environ.get("FILEORA_DB_SSLMODE", "").strip())
        cls.psycopg = psycopg

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def terminate_app_connections(self) -> None:
        with self.psycopg.connect(self.dsn, autocommit=True, connect_timeout=10) as admin:
            admin.execute(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                "WHERE datname = current_database() AND pid <> pg_backend_pid()"
            )

    def csrf(self, path="/login") -> str:
        return re.search(r'name="csrf-token" content="([^"]+)"', self.client.get(path).text).group(1)

    def logout(self) -> None:
        self.client.post("/logout", data={"csrf_token": self.csrf("/")})

    def ensure_user(self) -> None:
        if self.client.get("/api/me").json["user"]:
            return
        email = f"session-{uuid.uuid4().hex[:8]}@fileora.test"
        token = self.csrf("/register")
        response = self.client.post("/register", data={"csrf_token": token, "name": "Session User",
                                                       "email": email, "password": "SessionPass123!"},
                                    follow_redirects=False)
        self.assertEqual(response.status_code, 302)

    def tearDown(self):
        pool = self.app.extensions.get("db_pool")
        if pool is not None:
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                stats = pool.get_stats()
                if stats["pool_available"] == stats["pool_size"]:
                    break
                time.sleep(0.05)
            stats = pool.get_stats()
            self.assertEqual(stats["pool_available"], stats["pool_size"],
                             f"connection leak after {self._testMethodName}: {stats}")
        breaker = self.app.extensions.get("db_breaker")
        if breaker is not None:
            breaker.reset()
        leases = self.app.extensions.get("db_leases")
        if leases is not None:
            self.assertEqual(leases.snapshot(), [], f"connection lease leak after {self._testMethodName}")

    def test_normal_connection(self):
        from fileora.db import connect_db, query_one

        with self.app.app_context():
            conn = connect_db()
            try:
                self.assertEqual(query_one(conn, "SELECT 1 AS ok")["ok"], 1)
            finally:
                conn.close()

    def test_connection_loss_safe_rollback_and_discard(self):
        from fileora.db import connect_db, query_one

        with self.app.app_context():
            conn = connect_db()
            try:
                pid = query_one(conn, "SELECT pg_backend_pid() AS pid")["pid"]
                with self.psycopg.connect(self.dsn, autocommit=True) as admin:
                    admin.execute("SELECT pg_terminate_backend(%s)", (pid,))
                with self.assertRaises(Exception):
                    conn.execute("SELECT 1")
                conn.rollback()  # Must not raise a second exception.
                conn.close()     # Must never return a broken connection for reuse.
            finally:
                try:
                    conn.close()
                except Exception:
                    pass

        with self.app.app_context():
            conn = connect_db()
            try:
                self.assertEqual(query_one(conn, "SELECT 1 AS ok")["ok"], 1)
            finally:
                conn.close()

    def test_maintenance_survives_disconnect(self):
        manager = self.app.extensions["job_manager"]
        maintenance = next(thread for thread in manager.threads if thread.name == "fileora-maintenance")
        self.terminate_app_connections()
        manager._recover_interrupted_jobs()  # Must log, not raise.
        manager._recover_interrupted_jobs()  # Fresh connection succeeds.
        self.assertTrue(maintenance.is_alive(), "maintenance thread must survive a disconnect")

    def test_health_reconnects_after_disconnect(self):
        self.terminate_app_connections()
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200, response.data[:300])
        self.assertEqual(response.json["database"], "ok")

    def test_health_returns_503_when_unavailable(self):
        with patch("fileora.routes.query_one", side_effect=Exception("database unavailable")):
            response = self.client.get("/health")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json, {"ok": False, "service": "fileora", "database": "unavailable"})

    def test_homepage_renders_when_pool_exhausted(self):
        from concurrent.futures import ThreadPoolExecutor

        from fileora.db import connect_db

        self.ensure_user()
        started = time.monotonic()
        with self.app.app_context():
            held = [connect_db() for _ in range(self.app.config["DB_POOL_MAX"])]
            try:
                with ThreadPoolExecutor(max_workers=1) as executor:
                    response = executor.submit(self.client.get, "/").result(timeout=20)
            finally:
                for conn in held:
                    conn.close()
        elapsed = time.monotonic() - started
        self.assertEqual(response.status_code, 200, response.data[:300])
        self.assertLess(elapsed, 6, "homepage must not wait indefinitely for the pool")
        self.logout()

    def test_connections_returned_after_success_and_failure(self):
        self.ensure_user()
        pool = self.app.extensions["db_pool"]
        for _ in range(10):
            self.assertEqual(self.client.get("/health").status_code, 200)
        self.assertEqual(self.client.get("/api/jobs/missing-job").status_code, 404)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            stats = pool.get_stats()
            if stats["pool_available"] == stats["pool_size"]:
                break
            time.sleep(0.05)
        stats = pool.get_stats()
        self.assertEqual(stats["pool_available"], stats["pool_size"], stats)

    def test_error_page_does_not_touch_database(self):
        previous = self.app.config.get("PROPAGATE_EXCEPTIONS")
        self.app.config["PROPAGATE_EXCEPTIONS"] = False
        try:
            with patch("fileora.security.current_user",
                       side_effect=AssertionError("the error page must not call current_user")):
                response = self.client.get("/boom-test")
        finally:
            self.app.config["PROPAGATE_EXCEPTIONS"] = previous
        self.assertEqual(response.status_code, 500)
        self.assertIn(b"Something went wrong", response.data)

    def test_login_reports_service_unavailable(self):
        fresh = self.app.test_client()
        token = re.search(r'name="csrf-token" content="([^"]+)"', fresh.get("/login").text).group(1)
        with patch("fileora.routes.get_db", side_effect=RuntimeError("database unavailable")):
            response = fresh.post("/login", data={"csrf_token": token, "email": "user@example.test",
                                                  "password": "whatever"})
        self.assertEqual(response.status_code, 503)
        self.assertIn(b"temporarily unavailable", response.data)

    def test_concurrent_requests(self):
        from concurrent.futures import ThreadPoolExecutor

        def hit(_index):
            return self.app.test_client().get("/health").status_code

        with ThreadPoolExecutor(max_workers=6) as executor:
            codes = list(executor.map(hit, range(12)))
        self.assertEqual(set(codes), {200})

    def test_worker_survives_disconnect_and_processes_once(self):
        self.logout()
        email = f"resilience-{uuid.uuid4().hex[:8]}@fileora.test"
        token = self.csrf("/register")
        response = self.client.post("/register", data={"csrf_token": token, "name": "Resilience User",
                                                       "email": email, "password": "ResiliencePass123!"},
                                    follow_redirects=False)
        self.assertEqual(response.status_code, 302)

        self.terminate_app_connections()

        buffer = io.BytesIO()
        Image.new("RGB", (400, 300), (90, 90, 90)).save(buffer, format="PNG")
        token = self.csrf("/tools/resize-image")
        response = self.client.post("/api/jobs", data={
            "tool_id": "resize-image", "options": '{"width":"120"}', "csrf_token": token,
            "files": (io.BytesIO(buffer.getvalue()), "resilience.png", "image/png"),
        })
        self.assertEqual(response.status_code, 202, response.data[:300])
        job_id = response.json["id"]
        job = {}
        for _ in range(600):
            job = self.client.get("/api/jobs/" + job_id).json
            if job["status"] in {"COMPLETED", "FAILED", "CANCELLED"}:
                break
            time.sleep(0.05)
        self.assertEqual(job["status"], "COMPLETED", job)
        self.assertEqual(job["progress"], 100)

        from fileora.db import connect_db, query_one

        with self.app.app_context():
            conn = connect_db()
            try:
                row = query_one(conn, "SELECT attempts,status FROM jobs WHERE id=?", (job_id,))
            finally:
                conn.close()
        self.assertEqual(row["status"], "COMPLETED")
        self.assertEqual(row["attempts"], 1, "the job must be processed exactly once")

    def test_existing_data_remains_intact(self):
        from fileora.db import connect_db, query_one

        with self.app.app_context():
            conn = connect_db()
            try:
                before = {table: query_one(conn, f"SELECT COUNT(*) AS n FROM {table}")["n"]
                          for table in ("users", "jobs", "settings")}
            finally:
                conn.close()
        self.terminate_app_connections()
        with self.app.app_context():
            conn = connect_db()
            try:
                after = {table: query_one(conn, f"SELECT COUNT(*) AS n FROM {table}")["n"]
                         for table in ("users", "jobs", "settings")}
            finally:
                conn.close()
        self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main(verbosity=2)
