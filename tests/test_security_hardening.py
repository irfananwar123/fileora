"""Security hardening regression tests: guest gating, auth limits and plans."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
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

    def create_user(self, *, role: str = "user", plan: str = "Free", expires: str | None = None) -> str:
        user_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,pro_expires_at,created_at) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (user_id, "Security Tester", self.email, generate_password_hash(self.password),
             role, plan, expires, utcnow()),
        )
        return user_id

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
        self.assertTrue(response.headers["Location"].endswith("/dashboard"))

    def test_mobile_auth_reports_effective_plan_not_raw_stored_plan(self):
        future = (datetime.now(timezone.utc) + timedelta(days=10)).isoformat(timespec="seconds")
        self.create_user(plan="Pro", expires=future)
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
        paid = {"role": "user", "plan": "Pro", "pro_expires_at": future}
        self.assertEqual(effective_plan(paid, disabled), "FREE")
        self.assertEqual(effective_plan(paid, enabled), "PRO")
        for bad in (None, "", "not-a-date", past):
            user = {"role": "user", "plan": "Pro", "pro_expires_at": bad}
            self.assertEqual(effective_plan(user, enabled), "FREE")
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
