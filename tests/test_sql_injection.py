"""Phase 1: SQL-injection regression tests and PostgreSQL placeholder translation."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_one, to_psycopg_sql, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402

PAYLOADS = (
    "' OR '1'='1",
    "' OR 1=1 --",
    "admin'--",
    "\" OR \"\"=\"",
    "'; DROP TABLE users; --",
    "1 UNION SELECT password_hash FROM users --",
)


class SqlInjectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-sqli-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "sqli-test-secret"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = os.environ.get("FILEORA_TEST_DATABASE_URL", "").strip()
            DB_POOL_MIN = 1
            DB_POOL_MAX = 3
            DB_POOL_TIMEOUT = 1
            PROXY_COUNT = 0
            JOB_WORKERS = 1
            JOB_POLL_SECONDS = 0.2
            AUTH_FAILURE_DELAY_MS = 0

        cls.app = create_app(TestConfig)
        cls.password = "StrongPass123!"

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()

    def db_execute(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                cursor = conn.execute(sql, params)
                conn.commit()
                return cursor
            finally:
                conn.close()

    def db_one(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_one(conn, sql, params)
            finally:
                conn.close()

    def create_user(self, *, role: str = "user", name: str = "SQL Tester") -> tuple[str, str]:
        user_id = uuid.uuid4().hex
        email = f"sqli-{uuid.uuid4().hex[:10]}@fileora.test"
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            (user_id, name, email, hash_password(self.password), role, "Free", utcnow()),
        )
        return user_id, email

    def signed_in_client(self, user_id: str):
        client = self.app.test_client()
        with client.session_transaction() as session:
            session["uid"] = user_id
            session.permanent = True
        return client

    def insert_job(self, user_id: str, source_name: str, *, status: str = "COMPLETED") -> str:
        job_id = uuid.uuid4().hex
        now = utcnow()
        self.db_execute(
            "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,"
            "progress,message,options,created_at,heartbeat_at,attempts) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (job_id, user_id, "merge-pdf", status, f'["{source_name}"]', 1, 10, 100,
             "Done", "{}", now, now, 1),
        )
        return job_id

    def test_login_email_injection_does_not_bypass_authentication(self):
        self.create_user()
        for index, payload in enumerate(PAYLOADS):
            client = self.app.test_client()
            page = client.get("/login")
            import re

            token = re.search(r'name="csrf-token" content="([^"]+)"', page.text).group(1)
            response = client.post(
                "/login",
                data={"csrf_token": token, "email": payload, "password": "wrong-password-123"},
            )
            self.assertEqual(response.status_code, 401, payload)
            self.assertEqual(client.get("/api/admin/summary").status_code, 401, payload)

    def test_mobile_and_api_login_injection_is_treated_as_data(self):
        for payload in PAYLOADS:
            response = self.app.test_client().post(
                "/api/mobile/auth/login", json={"email": payload, "password": "wrong-password-123"}
            )
            self.assertEqual(response.status_code, 401, payload)

    def test_job_search_and_status_filters_are_parameterized(self):
        owner_id, _ = self.create_user(name="Owner")
        other_id, _ = self.create_user(name="Other")
        own_job = self.insert_job(owner_id, "alpha-report.pdf")
        other_job = self.insert_job(other_id, "secret-report.pdf")
        client = self.signed_in_client(owner_id)

        baseline = client.get("/api/me/jobs")
        self.assertEqual(baseline.status_code, 200)
        self.assertEqual([job["id"] for job in baseline.get_json()["jobs"]], [own_job])

        for payload in PAYLOADS:
            response = client.get("/api/me/jobs", query_string={"q": payload})
            self.assertEqual(response.status_code, 200, payload)
            body = response.get_json()
            self.assertEqual(body["total"], 0, payload)
            self.assertEqual(body["jobs"], [], payload)

            status = client.get("/api/me/jobs", query_string={"status": payload})
            self.assertEqual(status.status_code, 200, payload)
            ids = [job["id"] for job in status.get_json()["jobs"]]
            self.assertEqual(ids, [own_job], payload)
            self.assertNotIn(other_job, ids)

        # A normal substring query still works.
        found = client.get("/api/me/jobs", query_string={"q": "alpha"})
        self.assertEqual(found.status_code, 200)
        self.assertEqual([job["id"] for job in found.get_json()["jobs"]], [own_job])

    def test_admin_filters_are_parameterized(self):
        admin_id, _ = self.create_user(role="admin", name="Admin")
        target_id, target_email = self.create_user(name="Target")
        client = self.signed_in_client(admin_id)
        for payload in PAYLOADS:
            users = client.get("/api/admin/users", query_string={"q": payload})
            self.assertEqual(users.status_code, 200, payload)
            self.assertEqual(users.get_json()["total"], 0, payload)
            self.assertEqual(users.get_json()["users"], [], payload)

            jobs = client.get("/api/admin/jobs", query_string={"q": payload})
            self.assertEqual(jobs.status_code, 200, payload)
            self.assertEqual(jobs.get_json()["total"], 0, payload)

            events = client.get("/api/admin/events", query_string={"q": payload})
            self.assertEqual(events.status_code, 200, payload)
            body = events.get_json()
            # Failed-login events may legitimately contain the literal payload;
            # the filter must never return unrelated rows via injected SQL.
            for event in body["events"]:
                text = f"{event.get('type', '')} {event.get('message', '')}".lower()
                self.assertIn(payload.lower(), text, payload)

            by_role = client.get("/api/admin/users", query_string={"role": payload})
            self.assertEqual(by_role.status_code, 200, payload)
            self.assertGreaterEqual(by_role.get_json()["total"], 2, payload)

        exact = client.get("/api/admin/users", query_string={"q": target_email})
        self.assertEqual(exact.status_code, 200)
        self.assertEqual([u["id"] for u in exact.get_json()["users"]], [target_id])

    def test_admin_write_paths_are_parameterized(self):
        admin_id, _ = self.create_user(role="admin")
        target_id, _ = self.create_user(role="user")
        client = self.signed_in_client(admin_id)
        token = client.get("/api/session").get_json()["csrfToken"]
        headers = {"X-CSRF-Token": token}
        payload = "' OR '1'='1"
        response = client.post(
            f"/api/admin/users/{payload}/role", json={"role": "admin"}, headers=headers
        )
        self.assertEqual(response.status_code, 404)
        response = client.post(
            f"/api/admin/users/{payload}/plan", json={"plan": "pro"}, headers=headers
        )
        self.assertEqual(response.status_code, 404)
        row = self.db_one("SELECT role,plan FROM users WHERE id=?", (target_id,))
        self.assertEqual((row["role"], row["plan"]), ("user", "Free"))

    def test_table_still_exists_after_injection_attempts(self):
        row = self.db_one("SELECT COUNT(*) AS n FROM users")
        self.assertGreaterEqual(row["n"], 1)

    def test_pagination_tolerates_invalid_values(self):
        owner_id, _ = self.create_user()
        client = self.signed_in_client(owner_id)
        for query in ({"per_page": "abc"}, {"page": "abc"}, {"per_page": "-5"}, {"per_page": "99999"}, {"page": "0"}):
            response = client.get("/api/me/jobs", query_string=query)
            self.assertEqual(response.status_code, 200, query)
            body = response.get_json()
            self.assertGreaterEqual(body["page"], 1, query)
            self.assertGreaterEqual(body["perPage"], 1, query)
            self.assertLessEqual(body["perPage"], 100, query)

    def test_postgres_placeholder_translation_ignores_quoted_text(self):
        sql = "SELECT '100%' AS p FROM t WHERE a=? AND b='it''s ?' AND c LIKE ?"
        self.assertEqual(
            to_psycopg_sql(sql),
            "SELECT '100%%' AS p FROM t WHERE a=%s AND b='it''s ?' AND c LIKE %s",
        )


if __name__ == "__main__":
    unittest.main()
