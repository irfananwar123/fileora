"""Regression: private test-offer checkout must not exist."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

from werkzeug.security import generate_password_hash

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402


class NoPrivateOfferTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-no-offer-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "no-offer-secret"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = os.environ.get("FILEORA_TEST_DATABASE_URL", "").strip()
            DB_SSLMODE = os.environ.get("FILEORA_DB_SSLMODE", "").strip()
            DB_POOL_MIN = 1
            DB_POOL_MAX = 3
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
        self.client = self.app.test_client()
        self.saved = {k: self.app.config.get(k) for k in ("ENABLE_PAYMENTS", "CASHFREE_APP_ID", "CASHFREE_SECRET_KEY", "CASHFREE_ENV", "PUBLIC_BASE_URL")}
        self.email = f"nooffer-{uuid.uuid4().hex[:10]}@fileora.test"

    def tearDown(self):
        reset_rate_limits()
        for k, v in self.saved.items():
            self.app.config[k] = v

    def db_execute(self, sql, params=()):
        with self.app.app_context():
            conn = connect_db()
            try:
                cur = conn.execute(sql, params)
                conn.commit()
                return cur
            finally:
                conn.close()

    def create_user(self):
        user_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,pro_expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)",
            (user_id, "Tester", self.email, generate_password_hash(self.password), "user", "Free", None, utcnow()),
        )
        return user_id

    def api_csrf(self):
        r = self.client.get("/api/session")
        self.assertEqual(r.status_code, 200)
        return r.get_json()["csrfToken"]

    def web_login(self):
        csrf = self.api_csrf()
        r = self.client.post("/login", data={"email": self.email, "password": self.password, "csrf_token": csrf}, headers={"X-CSRF-Token": csrf}, follow_redirects=False)
        self.assertIn(r.status_code, (302, 303))

    def test_session_has_no_test_offer_and_offer_code_rejected(self):
        self.create_user()
        self.web_login()
        session = self.client.get("/api/session").get_json()
        self.assertNotIn("testOffer", session)

        self.app.config.update({
            "ENABLE_PAYMENTS": True,
            "CASHFREE_APP_ID": "PROD_TEST_APP",
            "CASHFREE_SECRET_KEY": "PROD_TEST_SECRET",
            "CASHFREE_ENV": "production",
            "PUBLIC_BASE_URL": "https://fileora.example",
        })
        csrf = self.api_csrf()
        # Unknown/removed offer must not create a discounted checkout.
        r = self.client.post("/api/billing/checkout", json={"provider": "cashfree", "offerCode": "starter_test_10_30d"}, headers={"X-CSRF-Token": csrf})
        self.assertEqual(r.status_code, 400)
        self.assertNotIn("paymentSessionId", r.get_json() or {})
