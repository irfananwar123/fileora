"""Security hardening regression tests: guest gating, auth limits and plans."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import sys
import tempfile
import time
import unittest
import urllib.error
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
from fileora.entitlements import effective_plan, is_admin  # noqa: E402
from fileora.rate_limit import SlidingWindowLimiter, reset_rate_limits  # noqa: E402


class SecurityHardeningTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-security-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "security-test-secret"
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
        cls.saved = {}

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
                "AUTH_RATE_LIMIT", "AUTH_FAILURE_DELAY_MS", "REGISTER_RATE_LIMIT",
                "API_RATE_LIMIT", "FORCE_RATE_LIMITS", "ADMIN_EMAILS",
                "RAZORPAY_WEBHOOK_SECRET", "ENABLE_PAYMENTS",
                "CASHFREE_APP_ID", "CASHFREE_SECRET_KEY", "CASHFREE_ENV",
                "CASHFREE_WEBHOOK_SECRET", "CASHFREE_API_VERSION",
                "CASHFREE_WEBHOOK_MAX_AGE_SECONDS", "CASHFREE_DEFAULT_CUSTOMER_PHONE",
                "PUBLIC_BASE_URL", "PRO_PRICE_INR", "STRIPE_WEBHOOK_SECRET",
            )
        }
        self.email = f"secure-{uuid.uuid4().hex[:10]}@fileora.test"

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

    def create_user(self, *, role: str = "user", plan: str = "Free", expires: str | None = None,
                    email: str | None = None) -> str:
        user_id = uuid.uuid4().hex
        user_email = email or self.email
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,pro_expires_at,created_at) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (user_id, "Security Tester", user_email, generate_password_hash(self.password),
             role, plan, expires, utcnow()),
        )
        return user_id

    def api_csrf(self) -> str:
        session = self.client.get("/api/session")
        self.assertEqual(session.status_code, 200)
        return session.get_json()["csrfToken"]

    def insert_cashfree_order(self, user_id: str, *, order_id: str | None = None,
                              amount_paise: int = 99900, status: str = "PENDING") -> str:
        order_id = order_id or f"fileora_{uuid.uuid4().hex}"
        now = utcnow()
        self.db_execute(
            "INSERT INTO billing_orders "
            "(order_id,provider,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?)",
            (order_id, "cashfree", user_id, "Pro", amount_paise, "INR", 30, status, now, now),
        )
        return order_id

    @staticmethod
    def fake_response(payload: dict):
        class FakeResponse:
            def __init__(self, value: dict):
                self.body = json.dumps(value).encode("utf-8")

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self, *_args):
                return self.body

        return FakeResponse(payload)

    @staticmethod
    def cashfree_headers(body: bytes, secret: str, *, timestamp: str | None = None) -> dict:
        stamp = timestamp if timestamp is not None else str(int(time.time() * 1000))
        signature = base64.b64encode(
            hmac.new(secret.encode(), stamp.encode() + body, hashlib.sha256).digest()
        ).decode()
        return {
            "x-webhook-signature": signature,
            "x-webhook-timestamp": stamp,
            "Content-Type": "application/json",
        }

    @staticmethod
    def cashfree_get_order_payload(order_id: str, *, amount: float = 999.0, currency: str = "INR",
                                   status: str = "PAID") -> dict:
        return {
            "order_id": order_id,
            "order_amount": amount,
            "order_currency": currency,
            "order_status": status,
        }

    def enable_cashfree(self, *, env: str = "sandbox", public_url: str = "https://fileora.test",
                        secret: str = "PROD_TEST_SECRET") -> None:
        self.app.config["ENABLE_PAYMENTS"] = True
        self.app.config["CASHFREE_APP_ID"] = "PROD_TEST_APP"
        self.app.config["CASHFREE_SECRET_KEY"] = secret
        self.app.config["CASHFREE_ENV"] = env
        self.app.config["CASHFREE_WEBHOOK_SECRET"] = ""
        self.app.config["CASHFREE_API_VERSION"] = "2026-01-01"
        self.app.config["CASHFREE_WEBHOOK_MAX_AGE_SECONDS"] = 3600
        self.app.config["PUBLIC_BASE_URL"] = public_url
        self.app.config["PRO_PRICE_INR"] = 999

    @staticmethod
    def csrf(response) -> str:
        match = re.search(r'name="csrf-token" content="([^"]+)"', response.text)
        if not match:
            raise AssertionError("CSRF meta tag missing")
        return match.group(1)

    def web_login(self, client=None, password: str | None = None):
        client = client or self.client
        token = self.csrf(client.get("/login"))
        return client.post("/login", data={
            "csrf_token": token, "email": self.email, "password": password or self.password,
        })

    # --- guest gating ----------------------------------------------------
    def test_guest_can_use_only_allowlisted_tools(self):
        self.assertEqual(self.client.get("/tools/merge-pdf").status_code, 200)
        self.assertEqual(self.client.get("/tools/split-pdf").status_code, 200)
        self.assertEqual(self.client.get("/tools/compress-pdf").status_code, 200)
        blocked = self.client.get("/tools/protect-pdf")
        self.assertEqual(blocked.status_code, 302)
        self.assertIn("/login", blocked.headers["Location"])
        self.assertIn("locked=1", blocked.headers["Location"])
        self.assertIn("next=/tools/protect-pdf", blocked.headers["Location"])

    def test_guest_cannot_open_gated_exported_page_directly(self):
        blocked = self.client.get("/static/studio_app/tools/protect-pdf.html")
        self.assertEqual(blocked.status_code, 302)
        self.assertIn("/login", blocked.headers["Location"])
        allowed = self.client.get("/static/studio_app/tools/merge-pdf.html")
        self.assertEqual(allowed.status_code, 200)

    def test_session_and_tools_payloads_expose_guest_allowlist(self):
        session = self.client.get("/api/session").get_json()
        self.assertIsNone(session["user"])
        self.assertEqual(session["plan"]["effective"], "FREE")
        self.assertEqual(set(session["guestTools"]), {"merge-pdf", "split-pdf", "compress-pdf"})

        tools = self.client.get("/api/tools").get_json()
        flags = {tool["id"]: tool["guest"] for tool in tools["tools"]}
        self.assertTrue(flags["merge-pdf"])
        self.assertTrue(flags["split-pdf"])
        self.assertTrue(flags["compress-pdf"])
        self.assertFalse(flags["protect-pdf"])
        self.assertEqual(set(tools["guestTools"]), {"merge-pdf", "split-pdf", "compress-pdf"})

    def test_guest_cannot_submit_server_jobs(self):
        token = self.csrf(self.client.get("/tools/merge-pdf"))
        response = self.client.post("/api/jobs", data={"tool_id": "merge-pdf"},
                                    headers={"X-CSRF-Token": token})
        self.assertEqual(response.status_code, 401)

    # --- authentication hardening ---------------------------------------
    def test_login_rate_limit_blocks_brute_force(self):
        self.create_user()
        self.app.config["AUTH_RATE_LIMIT"] = 2
        self.app.config["AUTH_FAILURE_DELAY_MS"] = 0
        reset_rate_limits()
        self.assertEqual(self.web_login(password="wrong-pass-1").status_code, 401)
        self.assertEqual(self.web_login(password="wrong-pass-2").status_code, 401)
        blocked = self.web_login(password="wrong-pass-3")
        self.assertEqual(blocked.status_code, 429)
        self.assertIn("Retry-After", blocked.headers)
        self.assertIn("Too many sign-in attempts", blocked.text)

    def test_register_requires_strong_password_and_is_rate_limited(self):
        token = self.csrf(self.client.get("/register"))
        weak = self.client.post("/register", data={
            "csrf_token": token, "name": "Weak User", "email": self.email, "password": "password",
        })
        self.assertIn("too common", weak.text)
        self.assertIsNone(self.db_one("SELECT id FROM users WHERE email=?", (self.email,)))

        self.app.config["REGISTER_RATE_LIMIT"] = 1
        reset_rate_limits()
        first_client = self.app.test_client()
        token = self.csrf(first_client.get("/register"))
        first = first_client.post("/register", data={
            "csrf_token": token, "name": "New User", "email": self.email, "password": "GoodPass123!",
        })
        self.assertEqual(first.status_code, 302)
        second_client = self.app.test_client()
        token = self.csrf(second_client.get("/register"))
        second = second_client.post("/register", data={
            "csrf_token": token, "name": "Another User",
            "email": f"another-{uuid.uuid4().hex[:8]}@fileora.test", "password": "GoodPass123!",
        })
        self.assertEqual(second.status_code, 429)
        self.assertIn("Retry-After", second.headers)

    def test_register_honors_safe_next_and_blocks_external_redirect(self):
        reset_rate_limits()
        client = self.app.test_client()
        token = self.csrf(client.get("/register?next=/tools/protect-pdf"))
        response = client.post("/register", data={
            "csrf_token": token, "name": "Next User", "email": self.email,
            "password": "GoodPass123!", "next": "/tools/protect-pdf",
        })
        self.assertEqual(response.status_code, 302)
        self.assertTrue(response.headers["Location"].endswith("/tools/protect-pdf"))

        other = self.app.test_client()
        token = self.csrf(other.get("/register"))
        response = other.post("/register", data={
            "csrf_token": token, "name": "Safe User",
            "email": f"safe-{uuid.uuid4().hex[:8]}@fileora.test",
            "password": "GoodPass123!", "next": "//evil.example/phish",
        })
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/")

    def test_mobile_auth_reports_effective_plan_not_raw_stored_plan(self):
        future = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat(timespec="seconds")
        user_id = self.create_user(plan="Pro", expires=future)
        self.db_execute(
            "UPDATE users SET plan_tier='PRO_10', subscription_status='ACTIVE', "
            "subscription_verified=1, subscription_source='CASHFREE', "
            "current_period_start=?, current_period_end=? WHERE id=?",
            (utcnow(), future, user_id),
        )
        self.app.config["ENABLE_PAYMENTS"] = False
        reset_rate_limits()
        login = self.client.post("/api/mobile/auth/login", json={"email": self.email, "password": self.password})
        self.assertEqual(login.status_code, 200)
        user = login.get_json()["user"]
        self.assertEqual(user["plan"], "Pro")
        self.assertEqual(user["effectivePlan"], "FREE")
        self.assertFalse(user["adFree"])

        self.app.config["ENABLE_PAYMENTS"] = True
        reset_rate_limits()
        login = self.client.post("/api/mobile/auth/login", json={"email": self.email, "password": self.password})
        self.assertEqual(login.status_code, 200)
        user = login.get_json()["user"]
        self.assertEqual(user["effectivePlan"], "PRO")
        self.assertTrue(user["adFree"])

        # Stored plan fields without verification are not enough even when billing is on.
        self.db_execute(
            "UPDATE users SET subscription_verified=0, subscription_source=NULL WHERE id=?",
            (user_id,),
        )
        reset_rate_limits()
        login = self.client.post("/api/mobile/auth/login", json={"email": self.email, "password": self.password})
        self.assertEqual(login.status_code, 200)
        user = login.get_json()["user"]
        self.assertEqual(user["effectivePlan"], "FREE")
        self.assertFalse(user["adFree"])

    def test_admin_emails_setting_never_grants_admin(self):
        self.create_user(role="user")
        self.app.config["ADMIN_EMAILS"] = self.email
        self.assertFalse(is_admin({"role": "user", "email": self.email}, self.app.config))
        login = self.web_login()
        self.assertEqual(login.status_code, 302)
        self.assertEqual(self.client.get("/api/admin/summary").status_code, 403)
        row = self.db_one("SELECT role FROM users WHERE LOWER(email)=LOWER(?)", (self.email,))
        self.assertEqual(row["role"], "user")

        self.db_execute("UPDATE users SET role='admin' WHERE LOWER(email)=LOWER(?)", (self.email,))
        self.assertEqual(self.client.get("/api/admin/summary").status_code, 200)

    # --- subscription hardening -----------------------------------------
    def test_paid_plan_needs_billing_enabled_and_valid_future_expiry(self):
        future = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat(timespec="seconds")
        past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(timespec="seconds")
        disabled = {"ENABLE_PAYMENTS": False}
        enabled = {"ENABLE_PAYMENTS": True}
        paid = {
            "role": "user", "plan": "Pro", "pro_expires_at": future,
            "plan_tier": "PRO_10", "subscription_status": "ACTIVE",
            "subscription_verified": 1, "subscription_source": "CASHFREE",
            "current_period_end": future,
        }
        self.assertEqual(effective_plan(paid, disabled), "FREE")
        self.assertEqual(effective_plan(paid, enabled), "PRO")
        for bad in (None, "", "not-a-date", past):
            user = {"role": "user", "plan": "Pro", "pro_expires_at": bad}
            self.assertEqual(effective_plan(user, enabled), "FREE")
        # Unverified, missing-source, mismatched and flagged subscriptions never grant PRO.
        for override in (
            {"subscription_verified": 0},
            {"subscription_verified": None},
            {"subscription_source": None},
            {"subscription_source": "SELF_ASSIGNED"},
            {"subscription_status": "CANCELED"},
            {"subscription_status": "ACTIVE", "current_period_end": past},
            {"fake_subscription_detected": 1},
            {"is_banned": 1},
            {"plan_tier": "FREE"},
            {"subscription_status": "ACTIVE", "current_period_end": None},
        ):
            user = {**paid, **override}
            self.assertEqual(effective_plan(user, enabled), "FREE", override)
        # Legacy plan/pro_expires_at without verification does not grant paid access.
        legacy = {"role": "user", "plan": "Pro", "pro_expires_at": future}
        self.assertEqual(effective_plan(legacy, enabled), "FREE")
        # Self-assigned higher tiers without verified subscription are denied.
        for tier, plan in (("STARTER_3", "Starter"), ("PLUS_5", "Plus")):
            claim = {"role": "user", "plan": plan, "plan_tier": tier,
                     "pro_expires_at": future, "current_period_end": future}
            self.assertEqual(effective_plan(claim, enabled), "FREE")
        self.assertEqual(effective_plan({"role": "admin", "plan": "Free"}, disabled), "PRO")

    def test_webhook_replay_cannot_re_extend_subscription(self):
        user_id = self.create_user(plan="Free")
        secret = "whsec_test_secret"
        self.app.config["RAZORPAY_WEBHOOK_SECRET"] = secret
        body = json.dumps({
            "event": "payment.captured",
            "payload": {"payment": {"entity": {"email": self.email}}},
        }).encode()
        signature = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        headers = {"X-Razorpay-Signature": signature, "Content-Type": "application/json"}
        first = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(first.status_code, 200)
        self.assertTrue(first.get_json().get("updated"))
        first_row = self.db_one("SELECT plan,pro_expires_at FROM users WHERE id=?", (user_id,))
        self.assertEqual(first_row["plan"], "Pro")
        self.assertTrue(first_row["pro_expires_at"])

        marker = "2030-01-01T00:00:00+00:00"
        self.db_execute("UPDATE users SET pro_expires_at=? WHERE id=?", (marker, user_id))
        replay = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(replay.status_code, 200)
        self.assertTrue(replay.get_json().get("duplicate"))
        self.assertEqual(
            self.db_one("SELECT pro_expires_at FROM users WHERE id=?", (user_id,))["pro_expires_at"],
            marker,
        )

    def test_webhook_rolls_back_receipt_when_plan_update_fails(self):
        user_id = self.create_user(plan="Free")
        secret = "whsec_atomic_secret"
        self.app.config["RAZORPAY_WEBHOOK_SECRET"] = secret
        body = json.dumps({
            "event": "payment.captured",
            "payload": {"payment": {"entity": {"email": self.email}}},
        }).encode()
        signature = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        headers = {"X-Razorpay-Signature": signature, "Content-Type": "application/json"}

        with patch("fileora.api._apply_plan", side_effect=RuntimeError("boom")):
            failed = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(failed.status_code, 503)
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")
        event_key = hashlib.sha256(("razorpay|").encode() + body).hexdigest()
        self.assertIsNone(self.db_one("SELECT event_key FROM billing_events WHERE event_key=?", (event_key,)))

        retried = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(retried.status_code, 200)
        self.assertTrue(retried.get_json().get("updated"))
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Pro")

    # --- Cashfree checkout and order isolation ----------------------------
    def test_cashfree_checkout_persists_pending_order_with_production_config(self):
        user_id = self.create_user(plan="Free")
        self.web_login()
        self.enable_cashfree(env="production", public_url="https://fileora.example")
        csrf = self.api_csrf()
        requests = []

        def fake_urlopen(req, timeout=0):
            requests.append(req)
            payload = json.loads(req.data.decode("utf-8"))
            return self.fake_response({
                "order_id": payload["order_id"],
                "payment_session_id": "session_test_123",
                "order_status": "ACTIVE",
            })

        with patch("fileora.billing.urllib.request.urlopen", side_effect=fake_urlopen):
            response = self.client.post(
                "/api/billing/checkout",
                json={"provider": "cashfree"},
                headers={"X-CSRF-Token": csrf},
            )

        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["provider"], "cashfree")
        self.assertEqual(data["mode"], "production")
        self.assertEqual(data["paymentSessionId"], "session_test_123")
        self.assertNotIn("PROD_TEST_SECRET", response.get_data(as_text=True))
        self.assertEqual(len(requests), 1)
        request = requests[0]
        self.assertEqual(request.full_url, "https://api.cashfree.com/pg/orders")
        self.assertEqual(request.get_method(), "POST")
        headers = {key.lower(): value for key, value in request.headers.items()}
        self.assertEqual(headers["x-client-id"], "PROD_TEST_APP")
        self.assertEqual(headers["x-client-secret"], "PROD_TEST_SECRET")
        self.assertEqual(headers["x-api-version"], "2026-01-01")
        payload = json.loads(request.data.decode("utf-8"))
        order_id = payload["order_id"]
        self.assertEqual(order_id, data["orderId"])
        self.assertTrue(order_id.startswith("fileora_"))
        self.assertLessEqual(len(order_id), 45)
        self.assertEqual(payload["order_amount"], 999)
        self.assertEqual(payload["order_currency"], "INR")
        self.assertEqual(payload["customer_details"]["customer_id"], user_id)
        self.assertEqual(payload["customer_details"]["customer_email"], self.email)
        self.assertEqual(payload["customer_details"]["customer_phone"], "9999999999")
        self.assertEqual(
            payload["order_meta"]["return_url"],
            f"https://fileora.example/pricing?order_id={order_id}",
        )
        row = self.db_one(
            "SELECT user_id,amount_paise,currency,status,payment_session_id,duration_days "
            "FROM billing_orders WHERE order_id=?",
            (order_id,),
        )
        self.assertIsNotNone(row)
        self.assertEqual(row["user_id"], user_id)
        self.assertEqual(row["amount_paise"], 99900)
        self.assertEqual(row["currency"], "INR")
        self.assertEqual(row["status"], "PENDING")
        self.assertEqual(row["payment_session_id"], "session_test_123")
        self.assertEqual(row["duration_days"], 30)
        user = self.db_one("SELECT plan,pro_expires_at FROM users WHERE id=?", (user_id,))
        self.assertEqual(user["plan"], "Free")
        self.assertIsNone(user["pro_expires_at"])

    def test_cashfree_production_checkout_requires_https_public_url(self):
        user_id = self.create_user(plan="Free")
        self.web_login()
        csrf = self.api_csrf()
        for public_url in ("", "http://fileora.example", "http://localhost:5000"):
            with self.subTest(public_url=public_url):
                self.enable_cashfree(env="production", public_url=public_url)
                with patch("fileora.billing.urllib.request.urlopen") as mocked:
                    response = self.client.post(
                        "/api/billing/checkout",
                        json={"provider": "cashfree"},
                        headers={"X-CSRF-Token": csrf},
                    )
                self.assertEqual(response.status_code, 503)
                mocked.assert_not_called()
                self.assertIsNone(
                    self.db_one("SELECT order_id FROM billing_orders WHERE user_id=?", (user_id,))
                )

    def test_cashfree_checkout_missing_credentials_and_provider_failure(self):
        user_id = self.create_user(plan="Free")
        self.web_login()
        self.enable_cashfree(secret="")
        csrf = self.api_csrf()
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            missing = self.client.post(
                "/api/billing/checkout",
                json={"provider": "cashfree"},
                headers={"X-CSRF-Token": csrf},
            )
        self.assertEqual(missing.status_code, 503)
        mocked.assert_not_called()
        self.assertIsNone(self.db_one("SELECT order_id FROM billing_orders WHERE user_id=?", (user_id,)))

        self.enable_cashfree()
        with patch("fileora.billing.urllib.request.urlopen", side_effect=urllib.error.URLError("offline")):
            failed = self.client.post(
                "/api/billing/checkout",
                json={"provider": "cashfree"},
                headers={"X-CSRF-Token": csrf},
            )
        self.assertEqual(failed.status_code, 503)
        row = self.db_one(
            "SELECT status FROM billing_orders WHERE user_id=? ORDER BY created_at DESC",
            (user_id,),
        )
        self.assertEqual(row["status"], "FAILED")
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")

    def test_cashfree_checkout_disabled_cannot_create_order(self):
        user_id = self.create_user(plan="Free")
        self.web_login()
        self.enable_cashfree()
        self.app.config["ENABLE_PAYMENTS"] = False
        csrf = self.api_csrf()
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            response = self.client.post(
                "/api/billing/checkout",
                json={"provider": "cashfree"},
                headers={"X-CSRF-Token": csrf},
            )
        self.assertEqual(response.status_code, 403)
        mocked.assert_not_called()
        self.assertIsNone(self.db_one("SELECT order_id FROM billing_orders WHERE user_id=?", (user_id,)))

    def test_cashfree_status_verifies_paid_order_then_activates_pro(self):
        user_id = self.create_user(plan="Free")
        order_id = self.insert_cashfree_order(user_id)
        self.web_login()
        self.enable_cashfree()
        requests = []

        def fake_urlopen(req, timeout=0):
            requests.append(req)
            return self.fake_response(self.cashfree_get_order_payload(order_id))

        with patch("fileora.billing.urllib.request.urlopen", side_effect=fake_urlopen):
            response = self.client.get(f"/api/billing/orders/{order_id}")

        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertTrue(data["paid"])
        self.assertEqual(data["status"], "PAID")
        self.assertEqual(data["orderId"], order_id)
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0].get_method(), "GET")
        self.assertEqual(
            requests[0].full_url,
            f"https://sandbox.cashfree.com/pg/orders/{order_id}",
        )
        user = self.db_one("SELECT plan,pro_expires_at FROM users WHERE id=?", (user_id,))
        self.assertEqual(user["plan"], "Pro")
        self.assertTrue(user["pro_expires_at"])
        expires = datetime.fromisoformat(user["pro_expires_at"])
        self.assertGreater(expires, datetime.now(timezone.utc) + timedelta(days=29))
        row = self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))
        self.assertEqual(row["status"], "PAID")

        # A second status request is served from the local verified record and
        # never extends the subscription again.
        marker = "2030-01-01T00:00:00+00:00"
        self.db_execute("UPDATE users SET pro_expires_at=? WHERE id=?", (marker, user_id))
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            again = self.client.get(f"/api/billing/orders/{order_id}")
        self.assertEqual(again.status_code, 200)
        self.assertTrue(again.get_json()["paid"])
        mocked.assert_not_called()
        self.assertEqual(
            self.db_one("SELECT pro_expires_at FROM users WHERE id=?", (user_id,))["pro_expires_at"],
            marker,
        )

    def test_cashfree_status_rejects_mismatch_and_other_users_order(self):
        user_id = self.create_user(plan="Free")
        order_id = self.insert_cashfree_order(user_id)
        self.web_login()
        self.enable_cashfree()
        for payload in (
            self.cashfree_get_order_payload(order_id, amount=1),
            self.cashfree_get_order_payload(order_id, currency="USD"),
            self.cashfree_get_order_payload("fileora_other_order"),
        ):
            with self.subTest(payload=payload):
                with patch(
                    "fileora.billing.urllib.request.urlopen",
                    return_value=self.fake_response(payload),
                ):
                    response = self.client.get(f"/api/billing/orders/{order_id}")
                self.assertEqual(response.status_code, 502)
                self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")
                self.assertEqual(
                    self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
                    "PENDING",
                )

        third_party_id = self.create_user(plan="Free", email=f"other-{uuid.uuid4().hex[:8]}@fileora.test")
        other_order = self.insert_cashfree_order(third_party_id)
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            response = self.client.get(f"/api/billing/orders/{other_order}")
        self.assertEqual(response.status_code, 404)
        mocked.assert_not_called()
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (other_order,))["status"],
            "PENDING",
        )

    def test_cashfree_status_pending_does_not_activate_pro(self):
        user_id = self.create_user(plan="Free")
        order_id = self.insert_cashfree_order(user_id)
        self.web_login()
        self.enable_cashfree()
        with patch(
            "fileora.billing.urllib.request.urlopen",
            return_value=self.fake_response(self.cashfree_get_order_payload(order_id, status="ACTIVE")),
        ):
            response = self.client.get(f"/api/billing/orders/{order_id}")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertFalse(data["paid"])
        self.assertEqual(data["status"], "PENDING")
        self.assertEqual(data["providerStatus"], "ACTIVE")
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "PENDING",
        )

        with patch(
            "fileora.billing.urllib.request.urlopen",
            return_value=self.fake_response(self.cashfree_get_order_payload(order_id, status="EXPIRED")),
        ):
            expired = self.client.get(f"/api/billing/orders/{order_id}")
        self.assertEqual(expired.status_code, 200)
        self.assertFalse(expired.get_json()["paid"])
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "FAILED",
        )
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")
        self.assertEqual(self.client.get("/api/billing/orders").get_json()["orders"], [])

    # --- Cashfree webhook verification and isolation ----------------------
    def test_cashfree_webhook_verifies_with_get_order_and_blocks_replay(self):
        user_id = self.create_user(plan="Free")
        order_id = self.insert_cashfree_order(user_id)
        self.enable_cashfree(secret="PROD_WEBHOOK_SECRET")
        body = json.dumps({
            "type": "PAYMENT_SUCCESS_WEBHOOK",
            "data": {
                "order": {"order_id": order_id, "order_amount": 999.0, "order_currency": "INR"},
                "payment": {
                    "cf_payment_id": "cfpay_123",
                    "payment_status": "SUCCESS",
                    "payment_amount": 999.0,
                    "payment_currency": "INR",
                },
            },
        }).encode("utf-8")
        headers = self.cashfree_headers(body, "PROD_WEBHOOK_SECRET")
        requests = []

        def fake_urlopen(req, timeout=0):
            requests.append(req)
            return self.fake_response(self.cashfree_get_order_payload(order_id))

        with patch("fileora.billing.urllib.request.urlopen", side_effect=fake_urlopen):
            response = self.client.post("/api/webhooks/billing", data=body, headers=headers)
            self.assertEqual(response.status_code, 200)
            data = response.get_json()
            self.assertTrue(data["updated"])
            self.assertFalse(data.get("duplicate", False))
            self.assertEqual(len(requests), 1)
            self.assertEqual(requests[0].get_method(), "GET")
            user = self.db_one("SELECT plan,pro_expires_at FROM users WHERE id=?", (user_id,))
            self.assertEqual(user["plan"], "Pro")
            self.assertTrue(user["pro_expires_at"])
            row = self.db_one(
                "SELECT status,provider_payment_id FROM billing_orders WHERE order_id=?",
                (order_id,),
            )
            self.assertEqual(row["status"], "PAID")
            self.assertEqual(row["provider_payment_id"], "cfpay_123")

            marker = "2030-01-01T00:00:00+00:00"
            self.db_execute("UPDATE users SET pro_expires_at=? WHERE id=?", (marker, user_id))
            replay = self.client.post("/api/webhooks/billing", data=body, headers=headers)
            self.assertEqual(replay.status_code, 200)
            self.assertTrue(replay.get_json().get("duplicate"))
            self.assertEqual(
                self.db_one("SELECT pro_expires_at FROM users WHERE id=?", (user_id,))["pro_expires_at"],
                marker,
            )
            self.assertEqual(
                self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
                "PAID",
            )

    def test_cashfree_webhook_ignores_unrelated_orders_and_rejects_bad_requests(self):
        user_id = self.create_user(plan="Free")
        self.enable_cashfree(secret="PROD_WEBHOOK_SECRET")

        unrelated = json.dumps({
            "type": "PAYMENT_SUCCESS_WEBHOOK",
            "data": {
                "order": {"order_id": "grocery_order_001", "order_amount": 500, "order_currency": "INR"},
                "payment": {
                    "cf_payment_id": "grocery_pay_1",
                    "payment_status": "SUCCESS",
                    "payment_amount": 500,
                    "payment_currency": "INR",
                },
            },
        }).encode("utf-8")
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            response = self.client.post(
                "/api/webhooks/billing",
                data=unrelated,
                headers=self.cashfree_headers(unrelated, "PROD_WEBHOOK_SECRET"),
            )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.get_json().get("updated"))
        mocked.assert_not_called()
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")

        order_id = self.insert_cashfree_order(user_id)
        body = json.dumps({
            "type": "PAYMENT_SUCCESS_WEBHOOK",
            "data": {
                "order": {"order_id": order_id, "order_amount": 999.0, "order_currency": "INR"},
                "payment": {
                    "cf_payment_id": "cfpay_bad",
                    "payment_status": "SUCCESS",
                    "payment_amount": 1.0,
                    "payment_currency": "INR",
                },
            },
        }).encode("utf-8")
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            mismatch = self.client.post(
                "/api/webhooks/billing",
                data=body,
                headers=self.cashfree_headers(body, "PROD_WEBHOOK_SECRET"),
            )
        self.assertEqual(mismatch.status_code, 400)
        mocked.assert_not_called()
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")

        bad_signature = self.cashfree_headers(body, "WRONG_SECRET")
        invalid = self.client.post("/api/webhooks/billing", data=body, headers=bad_signature)
        self.assertEqual(invalid.status_code, 400)

        stale_headers = self.cashfree_headers(
            body, "PROD_WEBHOOK_SECRET", timestamp=str(int((time.time() - 7200) * 1000))
        )
        stale = self.client.post("/api/webhooks/billing", data=body, headers=stale_headers)
        self.assertEqual(stale.status_code, 400)

        missing_timestamp_headers = self.cashfree_headers(body, "PROD_WEBHOOK_SECRET")
        missing_timestamp_headers.pop("x-webhook-timestamp")
        missing = self.client.post("/api/webhooks/billing", data=body, headers=missing_timestamp_headers)
        self.assertEqual(missing.status_code, 400)
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "PENDING",
        )
        self.assertNotEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Pro")

    def test_cashfree_webhook_needs_provider_paid_status_and_rolls_back_on_failure(self):
        user_id = self.create_user(plan="Free")
        order_id = self.insert_cashfree_order(user_id)
        self.enable_cashfree(secret="PROD_WEBHOOK_SECRET")
        body = json.dumps({
            "type": "PAYMENT_SUCCESS_WEBHOOK",
            "data": {
                "order": {"order_id": order_id, "order_amount": 999.0, "order_currency": "INR"},
                "payment": {
                    "cf_payment_id": "cfpay_retry",
                    "payment_status": "SUCCESS",
                    "payment_amount": 999.0,
                    "payment_currency": "INR",
                },
            },
        }).encode("utf-8")
        headers = self.cashfree_headers(body, "PROD_WEBHOOK_SECRET")

        with patch(
            "fileora.billing.urllib.request.urlopen",
            return_value=self.fake_response(self.cashfree_get_order_payload(order_id, status="ACTIVE")),
        ):
            not_paid = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(not_paid.status_code, 409)
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "PENDING",
        )

        with patch(
            "fileora.billing.urllib.request.urlopen",
            return_value=self.fake_response(self.cashfree_get_order_payload(order_id, amount=1)),
        ):
            mismatch = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(mismatch.status_code, 400)
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")

        with patch(
            "fileora.billing.urllib.request.urlopen",
            return_value=self.fake_response(self.cashfree_get_order_payload(order_id)),
        ), patch("fileora.api.activate_paid_order", side_effect=RuntimeError("boom")):
            failed = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(failed.status_code, 503)
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "PENDING",
        )

        with patch(
            "fileora.billing.urllib.request.urlopen",
            return_value=self.fake_response(self.cashfree_get_order_payload(order_id)),
        ):
            retried = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(retried.status_code, 200)
        self.assertTrue(retried.get_json().get("updated"))
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Pro")
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "PAID",
        )

    def test_cashfree_refund_revokes_only_for_successful_full_refund(self):
        user_id = self.create_user(plan="Free")
        order_id = self.insert_cashfree_order(user_id, status="PAID")
        future = (datetime.now(timezone.utc) + timedelta(days=20)).isoformat(timespec="seconds")
        self.db_execute("UPDATE users SET plan='Pro', pro_expires_at=? WHERE id=?", (future, user_id))
        self.enable_cashfree(secret="PROD_WEBHOOK_SECRET")

        partial = json.dumps({
            "type": "REFUND_STATUS_WEBHOOK",
            "data": {"refund": {
                "order_id": order_id,
                "refund_id": "rfnd_partial",
                "refund_status": "SUCCESS",
                "refund_amount": 100.0,
                "refund_currency": "INR",
            }},
        }).encode("utf-8")
        partial_response = self.client.post(
            "/api/webhooks/billing",
            data=partial,
            headers=self.cashfree_headers(partial, "PROD_WEBHOOK_SECRET"),
        )
        self.assertEqual(partial_response.status_code, 200)
        self.assertFalse(partial_response.get_json().get("updated"))
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Pro")
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "PAID",
        )

        full = json.dumps({
            "type": "REFUND_STATUS_WEBHOOK",
            "data": {"refund": {
                "order_id": order_id,
                "refund_id": "rfnd_full",
                "refund_status": "SUCCESS",
                "refund_amount": 999.0,
                "refund_currency": "INR",
            }},
        }).encode("utf-8")
        full_response = self.client.post(
            "/api/webhooks/billing",
            data=full,
            headers=self.cashfree_headers(full, "PROD_WEBHOOK_SECRET"),
        )
        self.assertEqual(full_response.status_code, 200)
        self.assertTrue(full_response.get_json().get("updated"))
        self.assertTrue(full_response.get_json().get("revoked"))
        self.assertEqual(self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free")
        self.assertIsNone(self.db_one("SELECT pro_expires_at FROM users WHERE id=?", (user_id,))["pro_expires_at"])
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "REFUNDED",
        )

    # --- admin subscription review & fake detection ----------------------
    def _admin_client(self):
        admin_email = f"admin-{uuid.uuid4().hex[:10]}@fileora.test"
        admin_id = self.create_user(role="admin", plan="Free", email=admin_email)
        client = self.app.test_client()
        token = self.csrf(client.get("/login"))
        login = client.post(
            "/login",
            data={"csrf_token": token, "email": admin_email, "password": self.password},
        )
        self.assertEqual(login.status_code, 302)
        csrf = self.csrf(client.get("/admin"))
        return admin_id, client, csrf

    def _insert_api_key(self, user_id: str, *, name: str = "Test key") -> str:
        key_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO api_keys (id,user_id,name,prefix,key_hash,scopes,created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (key_id, user_id, name, "ftp_live_test", uuid.uuid4().hex,
             '["jobs:read"]', utcnow()),
        )
        return key_id

    def test_admin_subscription_verify_flag_unflag_grant_and_revoke_flow(self):
        future = (datetime.now(timezone.utc) + timedelta(days=20)).isoformat(timespec="seconds")
        target_id = self.create_user(plan="Pro", expires=future)
        self.db_execute(
            "UPDATE users SET plan_tier='PRO_10', subscription_status='ACTIVE', "
            "subscription_verified=0, subscription_source=NULL, current_period_end=? WHERE id=?",
            (future, target_id),
        )
        _admin_id, admin, csrf = self._admin_client()
        headers = {"X-CSRF-Token": csrf}

        verify = admin.post(f"/api/admin/subscriptions/{target_id}/verify", json={}, headers=headers)
        self.assertEqual(verify.status_code, 200, verify.get_data(as_text=True))
        row = self.db_one(
            "SELECT subscription_verified,subscription_source,plan_tier,subscription_status "
            "FROM users WHERE id=?", (target_id,)
        )
        self.assertEqual((row["subscription_verified"], row["subscription_source"]), (1, "MANUAL"))
        self.assertEqual((row["plan_tier"], row["subscription_status"]), ("PRO_10", "ACTIVE"))
        self.assertIsNotNone(self.db_one(
            "SELECT id FROM subscription_audit_log WHERE user_id=? AND action='subscription_verified'",
            (target_id,),
        ))

        key1 = self._insert_api_key(target_id, name="Before flag")
        flag = admin.post(
            f"/api/admin/subscriptions/{target_id}/flag-fake",
            json={"reason": "no payment evidence"}, headers=headers,
        )
        self.assertEqual(flag.status_code, 200, flag.get_data(as_text=True))
        self.assertEqual(flag.get_json()["revokedApiKeys"], 1)
        row = self.db_one(
            "SELECT plan,plan_tier,pro_expires_at,subscription_status,subscription_verified,"
            "subscription_source,fake_subscription_detected FROM users WHERE id=?", (target_id,)
        )
        self.assertEqual(row["plan"], "Free")
        self.assertEqual(row["plan_tier"], "FREE")
        self.assertIsNone(row["pro_expires_at"])
        self.assertEqual(row["subscription_status"], "INACTIVE")
        self.assertEqual(row["subscription_verified"], 0)
        self.assertIsNone(row["subscription_source"])
        self.assertEqual(row["fake_subscription_detected"], 1)
        key_row = self.db_one("SELECT revoked_at,revoked_reason FROM api_keys WHERE id=?", (key1,))
        self.assertTrue(key_row["revoked_at"])
        self.assertIn("fake", key_row["revoked_reason"].lower())
        self.assertIsNotNone(self.db_one(
            "SELECT id FROM subscription_audit_log WHERE user_id=? AND action='flagged_fake'",
            (target_id,),
        ))

        unflag = admin.post(
            f"/api/admin/subscriptions/{target_id}/unflag",
            json={"reason": "reviewed"}, headers=headers,
        )
        self.assertEqual(unflag.status_code, 200, unflag.get_data(as_text=True))
        row = self.db_one(
            "SELECT plan,plan_tier,fake_subscription_detected FROM users WHERE id=?", (target_id,)
        )
        self.assertEqual((row["plan"], row["plan_tier"], row["fake_subscription_detected"]),
                         ("Free", "FREE", 0))
        self.assertIsNotNone(self.db_one(
            "SELECT id FROM subscription_audit_log WHERE user_id=? AND action='unflagged_fake'",
            (target_id,),
        ))

        grant = admin.post(
            f"/api/admin/users/{target_id}/plan", json={"plan": "pro"}, headers=headers
        )
        self.assertEqual(grant.status_code, 200, grant.get_data(as_text=True))
        row = self.db_one(
            "SELECT plan_tier,subscription_status,subscription_verified,subscription_source "
            "FROM users WHERE id=?", (target_id,)
        )
        self.assertEqual(
            (row["plan_tier"], row["subscription_status"], row["subscription_verified"],
             row["subscription_source"]),
            ("PRO_10", "ACTIVE", 1, "ADMIN_GRANTED"),
        )
        self.assertIsNotNone(self.db_one(
            "SELECT id FROM subscription_audit_log WHERE user_id=? AND action='admin_granted'",
            (target_id,),
        ))

        key2 = self._insert_api_key(target_id, name="Before revoke")
        revoke = admin.post(
            f"/api/admin/subscriptions/{target_id}/revoke",
            json={"reason": "support request"}, headers=headers,
        )
        self.assertEqual(revoke.status_code, 200, revoke.get_data(as_text=True))
        row = self.db_one(
            "SELECT plan_tier,subscription_status,subscription_verified,subscription_source,"
            "fake_subscription_detected FROM users WHERE id=?", (target_id,)
        )
        self.assertEqual(
            (row["plan_tier"], row["subscription_status"], row["subscription_verified"],
             row["subscription_source"], row["fake_subscription_detected"]),
            ("FREE", "INACTIVE", 0, None, 0),
        )
        key_row = self.db_one("SELECT revoked_at,revoked_reason FROM api_keys WHERE id=?", (key2,))
        self.assertTrue(key_row["revoked_at"])
        self.assertIn("administrator", key_row["revoked_reason"].lower())

        # Banning an account also revokes any remaining API keys.
        admin.post(f"/api/admin/users/{target_id}/plan", json={"plan": "pro"}, headers=headers)
        key3 = self._insert_api_key(target_id, name="Before ban")
        banned = admin.post(
            f"/api/admin/users/{target_id}/ban",
            json={"reason": "abuse"}, headers=headers,
        )
        self.assertEqual(banned.status_code, 200, banned.get_data(as_text=True))
        self.assertEqual(banned.get_json()["revokedApiKeys"], 1)
        key_row = self.db_one("SELECT revoked_at,revoked_reason FROM api_keys WHERE id=?", (key3,))
        self.assertTrue(key_row["revoked_at"])
        self.assertIn("banned", key_row["revoked_reason"].lower())

    def test_detect_fake_subscriptions_flags_without_payment_and_commits(self):
        future = (datetime.now(timezone.utc) + timedelta(days=20)).isoformat(timespec="seconds")
        fake_id = self.create_user(
            plan="Pro", expires=future,
            email=f"fake-{uuid.uuid4().hex[:10]}@fileora.test",
        )
        self.db_execute(
            "UPDATE users SET plan_tier='PRO_10', subscription_status='ACTIVE', "
            "subscription_verified=1, subscription_source='CASHFREE', current_period_end=? "
            "WHERE id=?", (future, fake_id),
        )
        key_id = self._insert_api_key(fake_id, name="Fake owner key")

        genuine_id = self.create_user(
            plan="Pro", expires=future,
            email=f"genuine-{uuid.uuid4().hex[:10]}@fileora.test",
        )
        self.db_execute(
            "UPDATE users SET plan_tier='PRO_10', subscription_status='ACTIVE', "
            "subscription_verified=0, subscription_source='CASHFREE', current_period_end=? "
            "WHERE id=?", (future, genuine_id),
        )
        order_id = self.insert_cashfree_order(genuine_id, amount_paise=99900, status="PAID")

        _admin_id, admin, csrf = self._admin_client()
        response = admin.post(
            "/api/admin/subscriptions/detect-fakes", json={}, headers={"X-CSRF-Token": csrf}
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        data = response.get_json()
        flagged_ids = {item["id"] for item in data["flagged"]}
        self.assertIn(fake_id, flagged_ids)
        self.assertNotIn(genuine_id, flagged_ids)

        row = self.db_one(
            "SELECT plan,plan_tier,pro_expires_at,subscription_status,subscription_verified,"
            "subscription_source,fake_subscription_detected FROM users WHERE id=?", (fake_id,)
        )
        self.assertEqual(row["fake_subscription_detected"], 1)
        self.assertEqual(row["plan"], "Free")
        self.assertEqual(row["plan_tier"], "FREE")
        self.assertIsNone(row["pro_expires_at"])
        self.assertEqual(row["subscription_status"], "INACTIVE")
        self.assertEqual(row["subscription_verified"], 0)
        self.assertIsNone(row["subscription_source"])
        key_row = self.db_one("SELECT revoked_at,revoked_reason FROM api_keys WHERE id=?", (key_id,))
        self.assertTrue(key_row["revoked_at"], "flagged user's API key must be revoked")
        self.assertIsNotNone(self.db_one(
            "SELECT id FROM subscription_audit_log WHERE user_id=? AND action='flagged_fake_auto'",
            (fake_id,),
        ))

        genuine = self.db_one(
            "SELECT plan_tier,subscription_status,subscription_verified,subscription_source,"
            "fake_subscription_detected FROM users WHERE id=?", (genuine_id,)
        )
        self.assertEqual(
            (genuine["plan_tier"], genuine["subscription_status"], genuine["subscription_verified"],
             genuine["subscription_source"], genuine["fake_subscription_detected"]),
            ("PRO_10", "ACTIVE", 1, "CASHFREE", 0),
        )
        self.assertIsNotNone(order_id)
        self.assertIsNotNone(self.db_one(
            "SELECT id FROM subscription_audit_log WHERE user_id=? AND action='auto_verified'",
            (genuine_id,),
        ))

    # --- abuse limits ----------------------------------------------------
    def test_global_api_rate_limit_returns_429_with_retry_after(self):
        self.app.config["FORCE_RATE_LIMITS"] = True
        self.app.config["API_RATE_LIMIT"] = 2
        reset_rate_limits()
        self.assertEqual(self.client.get("/api/session").status_code, 200)
        self.assertEqual(self.client.get("/api/session").status_code, 200)
        blocked = self.client.get("/api/session")
        self.assertEqual(blocked.status_code, 429)
        self.assertIn("Retry-After", blocked.headers)
        self.assertIn("Too many requests", blocked.get_json()["error"])

    def test_sliding_window_limiter_bounds_memory(self):
        limiter = SlidingWindowLimiter(max_keys=64)
        for index in range(300):
            limiter.hit(f"key-{index}", 2, 60)
        self.assertLessEqual(len(limiter._hits), 64)
        self.assertIsNone(limiter.hit("same", 2, 60))
        self.assertIsNone(limiter.hit("same", 2, 60))
        self.assertIsNotNone(limiter.hit("same", 2, 60))


if __name__ == "__main__":
    unittest.main(verbosity=2)
