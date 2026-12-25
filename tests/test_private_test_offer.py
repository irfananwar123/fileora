"""Restricted private ₹10 Starter test-offer regression tests."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from werkzeug.security import generate_password_hash

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402


class PrivateTestOfferTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-test-offer-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "test-offer-secret"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = os.environ.get("FILEORA_TEST_DATABASE_URL", "").strip()
            DB_SSLMODE = os.environ.get("FILEORA_DB_SSLMODE", "").strip()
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
        self.client = self.app.test_client()
        self.saved = {k: self.app.config.get(k) for k in (
            "ENABLE_PAYMENTS", "CASHFREE_APP_ID", "CASHFREE_SECRET_KEY", "CASHFREE_ENV",
            "CASHFREE_WEBHOOK_SECRET", "CASHFREE_API_VERSION", "CASHFREE_WEBHOOK_MAX_AGE_SECONDS",
            "PUBLIC_BASE_URL", "FILEORA_TEST_OFFER_USER_IDS", "FILEORA_TEST_OFFER_ONE_TIME",
        )}
        self.email = f"offer-{uuid.uuid4().hex[:10]}@fileora.test"
        self.app.config["FILEORA_TEST_OFFER_USER_IDS"] = ""
        self.app.config["FILEORA_TEST_OFFER_ONE_TIME"] = True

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

    def db_one(self, sql, params=()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_one(conn, sql, params)
            finally:
                conn.close()

    def create_user(self, *, email=None):
        user_id = uuid.uuid4().hex
        email = email or self.email
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,pro_expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)",
            (user_id, "Offer Tester", email, generate_password_hash(self.password), "user", "Free", None, utcnow()),
        )
        return user_id

    def api_csrf(self):
        r = self.client.get("/api/session")
        self.assertEqual(r.status_code, 200)
        return r.get_json()["csrfToken"]

    def web_login(self, email=None):
        csrf = self.api_csrf()
        r = self.client.post("/login", data={"email": email or self.email, "password": self.password, "csrf_token": csrf}, headers={"X-CSRF-Token": csrf}, follow_redirects=False)
        self.assertIn(r.status_code, (302, 303))

    def enable_cashfree(self):
        self.app.config.update({
            "ENABLE_PAYMENTS": True,
            "CASHFREE_APP_ID": "PROD_TEST_APP",
            "CASHFREE_SECRET_KEY": "PROD_TEST_SECRET",
            "CASHFREE_ENV": "production",
            "CASHFREE_WEBHOOK_SECRET": "",
            "PUBLIC_BASE_URL": "https://fileora.example",
        })

    def fake_response(self, payload):
        body = json.dumps(payload).encode("utf-8")

        class _Resp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return body

        return _Resp()

    def test_non_eligible_cannot_see_or_use_offer(self):
        user_id = self.create_user()
        other = self.create_user(email=f"other-{uuid.uuid4().hex[:8]}@fileora.test")
        self.app.config["FILEORA_TEST_OFFER_USER_IDS"] = other
        self.web_login()
        session = self.client.get("/api/session").get_json()
        self.assertIsNone(session.get("testOffer"))
        self.enable_cashfree()
        csrf = self.api_csrf()
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            r = self.client.post("/api/billing/checkout", json={"provider": "cashfree", "offerCode": "starter_test_10_30d"}, headers={"X-CSRF-Token": csrf})
        self.assertEqual(r.status_code, 404)
        mocked.assert_not_called()
        row = self.db_one("SELECT COUNT(*) AS n FROM billing_orders WHERE user_id=?", (user_id,))
        self.assertEqual(int(row["n"]), 0)

    def test_eligible_checkout_creates_real_10_inr_starter_order(self):
        user_id = self.create_user()
        self.app.config["FILEORA_TEST_OFFER_USER_IDS"] = user_id
        self.web_login()
        session = self.client.get("/api/session").get_json()
        offer = session["testOffer"]
        self.assertEqual((offer["amountInr"], offer["planTier"], offer["durationDays"], offer["used"]), (10, "STARTER_3", 30, False))
        self.enable_cashfree()
        csrf = self.api_csrf()
        reqs = []

        def fake(req, timeout=0):
            reqs.append(req)
            payload = json.loads(req.data.decode("utf-8"))
            return self.fake_response({"order_id": payload["order_id"], "payment_session_id": "sess_test10", "order_status": "ACTIVE"})

        with patch("fileora.billing.urllib.request.urlopen", side_effect=fake):
            r = self.client.post("/api/billing/checkout", json={"provider": "cashfree", "offerCode": "starter_test_10_30d", "amount": 1, "planTier": "PRO_10"}, headers={"X-CSRF-Token": csrf})
        self.assertEqual(r.status_code, 200)
        payload = json.loads(reqs[0].data.decode("utf-8"))
        self.assertEqual(payload["order_amount"], 10)
        row = self.db_one("SELECT amount_paise,plan,duration_days,offer_code,status FROM billing_orders WHERE user_id=?", (user_id,))
        self.assertEqual((row["amount_paise"], row["plan"], row["duration_days"], row["offer_code"], row["status"]), (1000, "Starter", 30, "starter_test_10_30d", "PENDING"))

    def test_one_time_offer_rejected_after_paid_use(self):
        user_id = self.create_user()
        self.app.config["FILEORA_TEST_OFFER_USER_IDS"] = user_id
        self.db_execute(
            "INSERT INTO billing_orders (order_id,provider,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at,offer_code,paid_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            ("fileora_paidtest", "cashfree", user_id, "Starter", 1000, "INR", 30, "PAID", utcnow(), utcnow(), "starter_test_10_30d", utcnow()),
        )
        self.web_login()
        session = self.client.get("/api/session").get_json()
        self.assertTrue(session["testOffer"]["used"])
        self.enable_cashfree()
        csrf = self.api_csrf()
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            r = self.client.post("/api/billing/checkout", json={"provider": "cashfree", "offerCode": "starter_test_10_30d"}, headers={"X-CSRF-Token": csrf})
        self.assertEqual(r.status_code, 409)
        mocked.assert_not_called()

    def test_verified_paid_status_activates_starter_for_30_days(self):
        user_id = self.create_user()
        self.app.config["FILEORA_TEST_OFFER_USER_IDS"] = user_id
        self.db_execute(
            "INSERT INTO billing_orders (order_id,provider,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at,offer_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            ("fileora_test10order", "cashfree", user_id, "Starter", 1000, "INR", 30, "PENDING", utcnow(), utcnow(), "starter_test_10_30d"),
        )
        self.web_login()
        self.enable_cashfree()

        def fake(req, timeout=0):
            return self.fake_response({"order_id": "fileora_test10order", "order_amount": 10.0, "order_currency": "INR", "order_status": "PAID"})

        with patch("fileora.billing.urllib.request.urlopen", side_effect=fake):
            r = self.client.get("/api/billing/orders/fileora_test10order")
        self.assertEqual(r.status_code, 200)
        data = r.get_json()
        self.assertTrue(data["paid"])
        user = self.db_one("SELECT plan,plan_tier,subscription_status,pro_expires_at,current_period_end FROM users WHERE id=?", (user_id,))
        self.assertEqual(user["plan"], "Starter")
        self.assertEqual(user["plan_tier"], "STARTER_3")
        self.assertEqual(user["subscription_status"], "ACTIVE")
        expiry = datetime.fromisoformat(str(user["current_period_end"]).replace("Z", "+00:00"))
        delta = expiry - datetime.now(timezone.utc)
        self.assertGreater(delta.days, 28)
        self.assertLessEqual(delta.days, 31)

    def test_expired_test_subscription_returns_to_free(self):
        from fileora.billing import sweep_expired_subscriptions

        user_id = self.create_user()
        past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(timespec="seconds")
        self.db_execute("UPDATE users SET plan='Starter', plan_tier='STARTER_3', subscription_status='ACTIVE', pro_expires_at=?, current_period_end=? WHERE id=?", (past, past, user_id))
        with self.app.app_context():
            conn = connect_db()
            try:
                sweep_expired_subscriptions(conn)
                conn.commit()
            finally:
                conn.close()
        user = self.db_one("SELECT plan,plan_tier,subscription_status,pro_expires_at,current_period_end FROM users WHERE id=?", (user_id,))
        self.assertEqual((user["plan"], user["plan_tier"], user["subscription_status"]), ("Free", "FREE", "EXPIRED"))
        self.assertIsNone(user["pro_expires_at"])
