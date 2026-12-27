"""Phase 1: per-user rate limits on expensive endpoints return 429 + Retry-After."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402


class ExpensiveEndpointRateLimitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-limits-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            FORCE_RATE_LIMITS = True  # exercise counters without 5-minute auth windows
            SECRET_KEY = "limits-test-secret"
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
            # Keep the generic per-IP ceilings out of the way of per-user tests.
            API_RATE_LIMIT = 100000
            PAGE_RATE_LIMIT = 100000
            STATIC_RATE_LIMIT = 100000
            INSPECT_RATE_LIMIT = 2
            INSPECT_RATE_WINDOW = 60
            DOWNLOAD_RATE_LIMIT = 2
            DOWNLOAD_RATE_WINDOW = 60
            BILLING_CHECKOUT_RATE_LIMIT = 1
            BILLING_CHECKOUT_RATE_WINDOW = 300
            BILLING_STATUS_RATE_LIMIT = 1
            BILLING_STATUS_RATE_WINDOW = 60
            PASSWORD_CHANGE_RATE_LIMIT = 2
            PASSWORD_CHANGE_RATE_WINDOW = 300

        cls.app = create_app(TestConfig)

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()
        self.client = self.app.test_client()
        self.saved = {key: self.app.config.get(key) for key in ("ENABLE_PAYMENTS", "CASHFREE_APP_ID", "CASHFREE_SECRET_KEY")}

    def tearDown(self):
        reset_rate_limits()
        for key, value in self.saved.items():
            self.app.config[key] = value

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

    def create_user(self) -> tuple[str, str]:
        user_id = uuid.uuid4().hex
        email = f"limits-{uuid.uuid4().hex[:10]}@fileora.test"
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            (user_id, "Limit Tester", email, hash_password("StrongPass123!"), "user", "Free", utcnow()),
        )
        return user_id, email

    def signed_in_client(self, user_id: str):
        client = self.app.test_client()
        with client.session_transaction() as session:
            session["uid"] = user_id
            session.permanent = True
        return client

    def api_csrf(self, client) -> str:
        response = client.get("/api/session")
        self.assertEqual(response.status_code, 200)
        return response.get_json()["csrfToken"]

    def insert_job(self, user_id: str) -> str:
        job_id = uuid.uuid4().hex
        uploads = Path(self.app.config["UPLOAD_ROOT"])
        output_dir = uploads / job_id / "output"
        output_dir.mkdir(parents=True, exist_ok=True)
        output = output_dir / "result.pdf"
        output.write_bytes(b"%PDF-1.4\n%limit-test\n")
        now = utcnow()
        self.db_execute(
            "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,"
            "output_name,output_path,output_bytes,progress,message,options,created_at,completed_at,heartbeat_at,attempts) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (job_id, user_id, "merge-pdf", "COMPLETED", '["in.pdf"]', 1, 10,
             "result.pdf", str(output), 22, 100, "Done", "{}", now, now, now, 1),
        )
        return job_id

    def assert_rate_limited(self, response, message_fragment: str):
        self.assertEqual(response.status_code, 429, response.get_data(as_text=True)[:300])
        retry = response.headers.get("Retry-After")
        self.assertIsNotNone(retry)
        self.assertGreaterEqual(int(retry), 1)
        self.assertIn(message_fragment, response.get_json()["error"])

    # --- password change --------------------------------------------------
    def test_password_change_is_rate_limited_per_user(self):
        user_id, _ = self.create_user()
        other_id, _ = self.create_user()
        before = self.db_one("SELECT password_hash FROM users WHERE id=?", (user_id,))["password_hash"]
        client = self.signed_in_client(user_id)
        headers = {"X-CSRF-Token": self.api_csrf(client)}
        for _ in range(2):
            response = client.post(
                "/api/account/password", json={"current": "wrong", "new": "NewStrong123!"}, headers=headers
            )
            self.assertEqual(response.status_code, 400)
        third = client.post(
            "/api/account/password", json={"current": "wrong", "new": "NewStrong123!"}, headers=headers
        )
        self.assert_rate_limited(third, "password change")
        self.assertEqual(
            self.db_one("SELECT password_hash FROM users WHERE id=?", (user_id,))["password_hash"], before
        )

        other = self.signed_in_client(other_id)
        other_headers = {"X-CSRF-Token": self.api_csrf(other)}
        not_limited = other.post(
            "/api/account/password", json={"current": "wrong", "new": "NewStrong123!"}, headers=other_headers
        )
        self.assertEqual(not_limited.status_code, 400)

    # --- file inspection --------------------------------------------------
    def test_file_inspection_is_rate_limited_per_user(self):
        user_id, _ = self.create_user()
        other_id, _ = self.create_user()
        client = self.signed_in_client(user_id)
        headers = {"X-CSRF-Token": self.api_csrf(client)}
        for _ in range(2):
            response = client.post("/api/files/inspect", data={}, headers=headers)
            self.assertEqual(response.status_code, 400)
        limited = client.post("/api/files/inspect", data={}, headers=headers)
        self.assert_rate_limited(limited, "file inspections")

        other = self.signed_in_client(other_id)
        other_headers = {"X-CSRF-Token": self.api_csrf(other)}
        self.assertEqual(other.post("/api/files/inspect", data={}, headers=other_headers).status_code, 400)

    # --- job downloads ----------------------------------------------------
    def test_job_downloads_are_rate_limited_per_user(self):
        user_id, _ = self.create_user()
        other_id, _ = self.create_user()
        job_id = self.insert_job(user_id)
        other_job = self.insert_job(other_id)
        client = self.signed_in_client(user_id)
        for _ in range(2):
            response = client.get(f"/api/jobs/{job_id}/download")
            self.assertEqual(response.status_code, 200)
            response.close()
        limited = client.get(f"/api/jobs/{job_id}/download")
        self.assert_rate_limited(limited, "Too many downloads")

        other = self.signed_in_client(other_id)
        allowed = other.get(f"/api/jobs/{other_job}/download")
        self.assertEqual(allowed.status_code, 200)
        allowed.close()

    # --- billing checkout -------------------------------------------------
    def test_billing_checkout_is_rate_limited_per_user(self):
        user_id, _ = self.create_user()
        self.app.config["ENABLE_PAYMENTS"] = True
        self.app.config["CASHFREE_APP_ID"] = ""
        self.app.config["CASHFREE_SECRET_KEY"] = ""
        client = self.signed_in_client(user_id)
        headers = {"X-CSRF-Token": self.api_csrf(client)}
        first = client.post("/api/billing/checkout", json={"provider": "cashfree"}, headers=headers)
        self.assertNotEqual(first.status_code, 429)
        second = client.post("/api/billing/checkout", json={"provider": "cashfree"}, headers=headers)
        self.assert_rate_limited(second, "checkout")

    def test_billing_checkout_does_not_consume_limit_when_payments_disabled(self):
        user_id, _ = self.create_user()
        self.app.config["ENABLE_PAYMENTS"] = False
        client = self.signed_in_client(user_id)
        headers = {"X-CSRF-Token": self.api_csrf(client)}
        for _ in range(3):
            response = client.post("/api/billing/checkout", json={"provider": "cashfree"}, headers=headers)
            self.assertEqual(response.status_code, 403)
            self.assertTrue(response.get_json()["adminOnly"])

    # --- billing provider status verification -----------------------------
    def test_billing_provider_status_checks_are_rate_limited(self):
        user_id, _ = self.create_user()
        order_id = f"fileora_limits_{uuid.uuid4().hex[:12]}"
        now = utcnow()
        self.db_execute(
            "INSERT INTO billing_orders "
            "(order_id,provider,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?)",
            (order_id, "cashfree", user_id, "Pro", 99900, "INR", 30, "PENDING", now, now),
        )
        provider_payload = {
            "order_id": order_id,
            "order_amount": 999.0,
            "order_currency": "INR",
            "order_status": "ACTIVE",
        }
        client = self.signed_in_client(user_id)
        with patch("fileora.api.fetch_cashfree_order", return_value=provider_payload) as fetch:
            first = client.get(f"/api/billing/orders/{order_id}")
            self.assertEqual(first.status_code, 200)
            self.assertEqual(fetch.call_count, 1)
            second = client.get(f"/api/billing/orders/{order_id}")
            self.assert_rate_limited(second, "payment status checks")
            self.assertEqual(fetch.call_count, 1, "rate-limited request must not call the provider")


if __name__ == "__main__":
    unittest.main()
