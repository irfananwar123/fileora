"""Live-first Cashfree configuration and checkout readiness tests."""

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

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import billing, create_app  # noqa: E402
from fileora import entitlements  # noqa: E402
from fileora.billing import BillingConfigError  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402


def live_config(**overrides):
    config = {
        "FILEORA_ENV": "production",
        "ENABLE_PAYMENTS": True,
        "CASHFREE_ENV": "production",
        "CASHFREE_APP_ID": "live-app-id",
        "CASHFREE_SECRET_KEY": "live-secret-key",
        "PUBLIC_BASE_URL": "https://fileora.example",
    }
    config.update(overrides)
    return config


class CashfreeModeTests(unittest.TestCase):
    def test_unset_env_defaults_to_live_in_production_like_environments(self):
        for env in ("production", "staging", "prod"):
            with self.subTest(env=env):
                config = {"FILEORA_ENV": env}
                self.assertEqual(billing.cashfree_mode(config), "production")
                self.assertEqual(billing.cashfree_base_url(config), billing.CASHFREE_PRODUCTION_BASE)

    def test_unset_env_defaults_to_sandbox_in_development(self):
        self.assertEqual(billing.cashfree_mode({"FILEORA_ENV": "development"}), "sandbox")
        self.assertEqual(billing.cashfree_mode({}), "sandbox")
        self.assertEqual(
            billing.cashfree_base_url({"FILEORA_ENV": "development"}),
            billing.CASHFREE_SANDBOX_BASE,
        )

    def test_explicit_mode_aliases(self):
        for value in ("production", "prod", "live", " PRODUCTION "):
            with self.subTest(value=value):
                config = {"FILEORA_ENV": "development", "CASHFREE_ENV": value}
                self.assertEqual(billing.cashfree_mode(config), "production")
                self.assertEqual(billing.cashfree_base_url(config), billing.CASHFREE_PRODUCTION_BASE)
        for value in ("sandbox", "test"):
            with self.subTest(value=value):
                config = {"FILEORA_ENV": "development", "CASHFREE_ENV": value}
                self.assertEqual(billing.cashfree_mode(config), "sandbox")
                self.assertEqual(billing.cashfree_base_url(config), billing.CASHFREE_SANDBOX_BASE)

    def test_production_rejects_sandbox_and_unknown_values(self):
        for value in ("sandbox", "test", "staging", "live-sandbox", "bogus"):
            with self.subTest(value=value):
                with self.assertRaises(BillingConfigError):
                    billing.cashfree_mode({"FILEORA_ENV": "production", "CASHFREE_ENV": value})

    def test_unknown_value_is_rejected_in_development_too(self):
        with self.assertRaises(BillingConfigError):
            billing.cashfree_mode({"FILEORA_ENV": "development", "CASHFREE_ENV": "bogus"})


class PaymentsReadinessTests(unittest.TestCase):
    def test_ready_requires_flag_credentials_and_public_https_url(self):
        self.assertTrue(entitlements.payments_enabled(live_config()))
        self.assertFalse(entitlements.payments_enabled(live_config(ENABLE_PAYMENTS=False)))
        self.assertFalse(entitlements.payments_enabled(live_config(CASHFREE_APP_ID="")))
        self.assertFalse(entitlements.payments_enabled(live_config(CASHFREE_SECRET_KEY="")))
        self.assertFalse(entitlements.payments_enabled(live_config(PUBLIC_BASE_URL="")))
        for url in (
            "http://fileora.example",
            "https://localhost",
            "https://127.0.0.1",
            "https://fileora.local",
            "https://fileora.example/path?x=1",
        ):
            with self.subTest(url=url):
                self.assertFalse(entitlements.payments_enabled(live_config(PUBLIC_BASE_URL=url)))

    def test_fileora_public_url_alias_is_accepted(self):
        config = live_config()
        config.pop("PUBLIC_BASE_URL")
        config["FILEORA_PUBLIC_URL"] = "https://fileora.example"
        self.assertTrue(entitlements.payments_enabled(config))

    def test_production_rejects_sandbox_as_not_ready(self):
        for value in ("sandbox", "test", "bogus"):
            with self.subTest(value=value):
                self.assertFalse(
                    entitlements.payments_enabled(live_config(CASHFREE_ENV=value))
                )
                self.assertIsNotNone(billing.cashfree_configuration_error(live_config(CASHFREE_ENV=value)))

    def test_sandbox_is_ready_in_development_with_credentials(self):
        config = {
            "FILEORA_ENV": "development",
            "ENABLE_PAYMENTS": True,
            "CASHFREE_ENV": "sandbox",
            "CASHFREE_APP_ID": "test-app",
            "CASHFREE_SECRET_KEY": "test-secret",
        }
        self.assertTrue(entitlements.payments_enabled(config))
        self.assertFalse(entitlements.payments_enabled({**config, "CASHFREE_SECRET_KEY": ""}))

    def test_paid_users_keep_access_if_checkout_config_temporarily_breaks(self):
        future = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat(timespec="seconds")
        paid = {
            "role": "user", "plan": "Pro", "pro_expires_at": future,
            "plan_tier": "PRO_10", "subscription_status": "ACTIVE",
            "subscription_verified": 1, "subscription_source": "CASHFREE",
            "current_period_end": future,
        }
        broken = live_config(CASHFREE_SECRET_KEY="")
        self.assertFalse(entitlements.payments_enabled(broken))
        self.assertEqual(entitlements.effective_plan(paid, broken), "PRO")
        self.assertEqual(entitlements.effective_plan({**paid, "subscription_verified": 0}, broken), "FREE")


class LiveCheckoutApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-live-payments-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "live-payments-test-secret-0123456789abcdef"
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

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()
        self.client = self.app.test_client()
        self.saved = {
            key: self.app.config.get(key)
            for key in (
                "FILEORA_ENV",
                "ENABLE_PAYMENTS",
                "CASHFREE_ENV",
                "CASHFREE_APP_ID",
                "CASHFREE_SECRET_KEY",
                "CASHFREE_WEBHOOK_SECRET",
                "CASHFREE_API_VERSION",
                "CASHFREE_TIMEOUT_SECONDS",
                "PUBLIC_BASE_URL",
                "PRO_PRICE_INR",
            )
        }
        self.user_id = uuid.uuid4().hex
        self.email = f"live-{uuid.uuid4().hex[:10]}@fileora.test"
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
                    "VALUES (?,?,?,?,?,?,?)",
                    (
                        self.user_id,
                        "Live Tester",
                        self.email,
                        hash_password("StrongPass123!"),
                        "user",
                        "Free",
                        utcnow(),
                    ),
                )
                conn.commit()
            finally:
                conn.close()
        with self.client.session_transaction() as session:
            session["uid"] = self.user_id
            session.permanent = True

    def tearDown(self):
        reset_rate_limits()
        for key, value in self.saved.items():
            self.app.config[key] = value

    def db_one(self, sql, params=()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_one(conn, sql, params)
            finally:
                conn.close()

    def api_csrf(self):
        response = self.client.get("/api/session")
        self.assertEqual(response.status_code, 200)
        return response.get_json()["csrfToken"]

    @staticmethod
    def fake_response(payload: dict):
        class FakeResponse:
            status = 200

            def __init__(self, value: dict):
                self.body = json.dumps(value).encode("utf-8")

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self, *_args):
                return self.body

        return FakeResponse(payload)

    def test_production_checkout_defaults_to_live_api_and_reports_production_mode(self):
        self.app.config.update(
            {
                "FILEORA_ENV": "production",
                "ENABLE_PAYMENTS": True,
                "CASHFREE_ENV": "",
                "CASHFREE_APP_ID": "live-app-id",
                "CASHFREE_SECRET_KEY": "live-secret-key",
                "CASHFREE_WEBHOOK_SECRET": "",
                "CASHFREE_API_VERSION": "2026-01-01",
                "CASHFREE_TIMEOUT_SECONDS": 5,
                "PUBLIC_BASE_URL": "https://fileora.example",
                "PRO_PRICE_INR": 999,
            }
        )
        csrf = self.api_csrf()
        session = self.client.get("/api/session").get_json()
        self.assertTrue(session["plan"]["paymentsEnabled"])

        requests = []

        def fake_urlopen(req, timeout=0):
            requests.append(req)
            payload = json.loads(req.data.decode("utf-8"))
            return self.fake_response(
                {"order_id": payload["order_id"], "payment_session_id": "session_live_123"}
            )

        with patch("fileora.billing.urllib.request.urlopen", side_effect=fake_urlopen):
            response = self.client.post(
                "/api/billing/checkout",
                json={"provider": "cashfree"},
                headers={"X-CSRF-Token": csrf},
            )

        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        data = response.get_json()
        self.assertEqual(data["mode"], "production")
        self.assertEqual(data["paymentSessionId"], "session_live_123")
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0].get_method(), "POST")
        self.assertEqual(requests[0].full_url, "https://api.cashfree.com/pg/orders")
        provider_payload = json.loads(requests[0].data.decode("utf-8"))
        self.assertEqual(
            provider_payload["order_meta"]["return_url"],
            f"https://fileora.example/pricing?order_id={data['orderId']}",
        )
        row = self.db_one(
            "SELECT status,user_id FROM billing_orders WHERE order_id=?",
            (data["orderId"],),
        )
        self.assertEqual(row["status"], "PENDING")
        self.assertEqual(row["user_id"], self.user_id)

    def test_production_rejects_sandbox_checkout_without_creating_order(self):
        self.app.config.update(
            {
                "FILEORA_ENV": "production",
                "ENABLE_PAYMENTS": True,
                "CASHFREE_ENV": "sandbox",
                "CASHFREE_APP_ID": "live-app-id",
                "CASHFREE_SECRET_KEY": "live-secret-key",
                "PUBLIC_BASE_URL": "https://fileora.example",
            }
        )
        csrf = self.api_csrf()
        session = self.client.get("/api/session").get_json()
        self.assertFalse(session["plan"]["paymentsEnabled"])

        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            response = self.client.post(
                "/api/billing/checkout",
                json={"provider": "cashfree"},
                headers={"X-CSRF-Token": csrf},
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("sandbox", response.get_json()["error"].lower())
        mocked.assert_not_called()
        self.assertIsNone(
            self.db_one("SELECT order_id FROM billing_orders WHERE user_id=?", (self.user_id,))
        )

    def test_production_missing_or_insecure_public_url_blocks_checkout(self):
        csrf = self.api_csrf()
        for public_url in ("", "http://fileora.example", "https://localhost"):
            with self.subTest(public_url=public_url):
                self.app.config.update(
                    {
                        "FILEORA_ENV": "production",
                        "ENABLE_PAYMENTS": True,
                        "CASHFREE_ENV": "production",
                        "CASHFREE_APP_ID": "live-app-id",
                        "CASHFREE_SECRET_KEY": "live-secret-key",
                        "PUBLIC_BASE_URL": public_url,
                    }
                )
                session = self.client.get("/api/session").get_json()
                self.assertFalse(session["plan"]["paymentsEnabled"])
                with patch("fileora.billing.urllib.request.urlopen") as mocked:
                    response = self.client.post(
                        "/api/billing/checkout",
                        json={"provider": "cashfree"},
                        headers={"X-CSRF-Token": csrf},
                    )
                self.assertEqual(response.status_code, 503)
                mocked.assert_not_called()
                self.assertIsNone(
                    self.db_one(
                        "SELECT order_id FROM billing_orders WHERE user_id=?",
                        (self.user_id,),
                    )
                )

    def test_live_session_hides_checkout_when_credentials_missing_but_keeps_paid_plan(self):
        future = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat(timespec="seconds")
        with self.app.app_context():
            conn = connect_db()
            try:
                start = datetime.now(timezone.utc).isoformat(timespec="seconds")
                conn.execute(
                    "UPDATE users SET plan='Pro', pro_expires_at=?, plan_tier='PRO_10', "
                    "subscription_status='ACTIVE', subscription_verified=1, "
                    "subscription_source='CASHFREE', current_period_start=?, "
                    "current_period_end=? WHERE id=?",
                    (future, start, future, self.user_id),
                )
                conn.commit()
            finally:
                conn.close()
        self.app.config.update(
            {
                "FILEORA_ENV": "production",
                "ENABLE_PAYMENTS": True,
                "CASHFREE_ENV": "production",
                "CASHFREE_APP_ID": "live-app-id",
                "CASHFREE_SECRET_KEY": "",
                "PUBLIC_BASE_URL": "https://fileora.example",
            }
        )
        session = self.client.get("/api/session").get_json()
        self.assertEqual(session["plan"]["effective"], "PRO")
        self.assertFalse(session["plan"]["paymentsEnabled"])


if __name__ == "__main__":
    unittest.main()
