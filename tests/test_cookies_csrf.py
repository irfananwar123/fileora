"""Phase 1: secure session cookies, expiry, CSRF enforcement and token rotation."""

from __future__ import annotations

import os
import re
import sys
import tempfile
import unittest
import uuid
from datetime import timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig, ProductionConfig  # noqa: E402
from fileora.db import connect_db, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402

CSRF_META = re.compile(r'name="csrf-token" content="([^"]+)"')


class CookieAndCsrfTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-csrf-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "csrf-test-secret-0123456789abcdefghij"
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
        self.client = self.app.test_client()
        self.email = f"csrf-{uuid.uuid4().hex[:10]}@fileora.test"
        self.user_id = uuid.uuid4().hex
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
                    (self.user_id, "CSRF Tester", self.email, hash_password(self.password), "user", "Free", utcnow()),
                )
                conn.commit()
            finally:
                conn.close()

    def tearDown(self):
        reset_rate_limits()
        self.app.config["SESSION_COOKIE_SECURE"] = False

    def db_one(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_one(conn, sql, params)
            finally:
                conn.close()

    def page_csrf(self, client=None) -> str:
        client = client or self.client
        page = client.get("/login")
        match = CSRF_META.search(page.text)
        self.assertIsNotNone(match, "CSRF meta tag missing on /login")
        return match.group(1)

    def web_login(self, client=None):
        client = client or self.client
        token = self.page_csrf(client)
        return client.post(
            "/login",
            data={"csrf_token": token, "email": self.email, "password": self.password},
        )

    def api_csrf(self, client=None) -> str:
        client = client or self.client
        response = client.get("/api/session")
        self.assertEqual(response.status_code, 200)
        return response.get_json()["csrfToken"]

    @staticmethod
    def session_cookie_header(response) -> str:
        for header in response.headers.getlist("Set-Cookie"):
            if header.startswith("session="):
                return header
        raise AssertionError(f"session cookie not found in {response.headers.getlist('Set-Cookie')}")

    # --- cookies ----------------------------------------------------------
    def test_production_cookie_policy_is_secure(self):
        self.assertTrue(ProductionConfig.SESSION_COOKIE_HTTPONLY)
        self.assertTrue(ProductionConfig.SESSION_COOKIE_SECURE)
        self.assertEqual(ProductionConfig.SESSION_COOKIE_SAMESITE, "Lax")
        self.assertLessEqual(ProductionConfig.PERMANENT_SESSION_LIFETIME, timedelta(hours=12))
        self.assertTrue(DevelopmentConfig.SESSION_COOKIE_HTTPONLY)
        self.assertEqual(DevelopmentConfig.SESSION_COOKIE_SAMESITE, "Lax")

    def test_auth_cookie_has_httponly_secure_samesite_and_expiry(self):
        # Build the login response with the production Secure flag enabled.
        self.app.config["SESSION_COOKIE_SECURE"] = True
        response = self.web_login()
        self.assertEqual(response.status_code, 302)
        header = self.session_cookie_header(response)
        self.assertIn("HttpOnly", header)
        self.assertIn("Secure", header)
        self.assertIn("SameSite=Lax", header)
        self.assertIn("Path=/", header)
        self.assertTrue("Expires=" in header or "Max-Age=" in header, header)

    def test_dev_cookie_is_not_secure_but_keeps_other_flags(self):
        response = self.web_login()
        self.assertEqual(response.status_code, 302)
        header = self.session_cookie_header(response)
        self.assertIn("HttpOnly", header)
        self.assertNotIn("Secure", header)
        self.assertIn("SameSite=Lax", header)
        self.assertTrue("Expires=" in header or "Max-Age=" in header, header)

    def test_admin_simulator_cookie_is_flags_protected(self):
        admin_id = uuid.uuid4().hex
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
                    (admin_id, "Sim Admin", f"sim-{uuid.uuid4().hex[:8]}@fileora.test",
                     hash_password(self.password), "admin", "Team", utcnow()),
                )
                conn.commit()
            finally:
                conn.close()
        admin = self.app.test_client()
        with admin.session_transaction() as session:
            session["uid"] = admin_id
            session.permanent = True
        token = self.api_csrf(admin)
        self.app.config["SESSION_COOKIE_SECURE"] = True
        response = admin.post(
            "/api/admin/simulate-tier",
            json={"planTier": "PRO_10"},
            headers={"X-CSRF-Token": token},
        )
        self.assertEqual(response.status_code, 200)
        sim_headers = [h for h in response.headers.getlist("Set-Cookie") if h.startswith("fileora_sim_tier=")]
        self.assertEqual(len(sim_headers), 1)
        self.assertIn("HttpOnly", sim_headers[0])
        self.assertIn("Secure", sim_headers[0])
        self.assertIn("SameSite=Lax", sim_headers[0])
        self.assertIn("Path=/", sim_headers[0])

    # --- CSRF -------------------------------------------------------------
    def test_csrf_rejects_missing_wrong_origin_and_wrong_token(self):
        self.assertEqual(self.web_login().status_code, 302)
        token = self.api_csrf()
        before = self.db_one("SELECT name,email FROM users WHERE id=?", (self.user_id,))
        payload = {"name": "Changed Name", "email": self.email}

        missing = self.client.post("/api/account/profile", json=payload)
        self.assertEqual(missing.status_code, 403)

        wrong_token = self.client.post(
            "/api/account/profile", json=payload, headers={"X-CSRF-Token": "not-the-token"}
        )
        self.assertEqual(wrong_token.status_code, 403)

        cross_origin = self.client.post(
            "/api/account/profile",
            json=payload,
            headers={"X-CSRF-Token": token, "Origin": "https://evil.example"},
        )
        self.assertEqual(cross_origin.status_code, 403)

        null_origin = self.client.post(
            "/api/account/profile",
            json=payload,
            headers={"X-CSRF-Token": token, "Origin": "null"},
        )
        self.assertEqual(null_origin.status_code, 403)

        after = self.db_one("SELECT name,email FROM users WHERE id=?", (self.user_id,))
        self.assertEqual((after["name"], after["email"]), (before["name"], before["email"]))

        same_origin = self.client.post(
            "/api/account/profile",
            json=payload,
            headers={"X-CSRF-Token": token, "Origin": "http://localhost"},
        )
        self.assertEqual(same_origin.status_code, 200)
        self.assertEqual(self.db_one("SELECT name FROM users WHERE id=?", (self.user_id,))["name"], "Changed Name")

    def test_csrf_rejects_missing_token_on_html_forms(self):
        self.assertEqual(self.web_login().status_code, 302)
        logout = self.client.post("/logout")
        self.assertEqual(logout.status_code, 403)
        # The session is still active because the forged logout was rejected.
        self.assertIsNotNone(self.client.get("/api/session").get_json()["user"])
        token = self.api_csrf()
        ok = self.client.post("/logout", headers={"X-CSRF-Token": token})
        self.assertEqual(ok.status_code, 302)

    def test_csrf_token_rotates_on_login_and_logout(self):
        pre_login_token = self.page_csrf()
        login = self.client.post(
            "/login",
            data={"csrf_token": pre_login_token, "email": self.email, "password": self.password},
        )
        self.assertEqual(login.status_code, 302)
        # The pre-login token belongs to the cleared session and is now invalid.
        stale = self.client.post(
            "/api/account/profile",
            json={"name": "Stale Token", "email": self.email},
            headers={"X-CSRF-Token": pre_login_token},
        )
        self.assertEqual(stale.status_code, 403)
        self.assertEqual(self.db_one("SELECT name FROM users WHERE id=?", (self.user_id,))["name"], "CSRF Tester")

        fresh_token = self.api_csrf()
        self.assertNotEqual(fresh_token, pre_login_token)
        accepted = self.client.post(
            "/api/account/profile",
            json={"name": "Fresh Token", "email": self.email},
            headers={"X-CSRF-Token": fresh_token},
        )
        self.assertEqual(accepted.status_code, 200)

        logged_out = self.client.post("/logout", headers={"X-CSRF-Token": fresh_token})
        self.assertEqual(logged_out.status_code, 302)
        self.assertIsNone(self.client.get("/api/me").get_json()["user"])
        dashboard = self.client.get("/dashboard")
        self.assertEqual(dashboard.status_code, 302)
        self.assertIn("/login", dashboard.headers["Location"])

    def test_only_the_billing_webhook_endpoint_is_exempt_from_csrf(self):
        webhook = self.client.post(
            "/api/webhooks/billing", data=b"{}", content_type="application/json"
        )
        # Reaches the provider signature check instead of failing CSRF.
        self.assertEqual(webhook.status_code, 400)
        self.assertEqual(webhook.get_json()["error"], "Missing billing signature.")

        mobile = self.client.post(
            "/api/mobile/auth/login", json={"email": self.email, "password": "wrong-password"}
        )
        self.assertEqual(mobile.status_code, 401)

        # Any other unsigned POST is blocked by CSRF before reaching a route.
        unrelated = self.client.post("/api/account/profile", json={"name": "x", "email": self.email})
        self.assertEqual(unrelated.status_code, 403)

    def test_security_headers_present_on_auth_and_api(self):
        for path in ("/login", "/api/me"):
            response = self.client.get(path)
            self.assertEqual(response.headers.get("X-Content-Type-Options"), "nosniff")
            self.assertEqual(response.headers.get("X-Frame-Options"), "SAMEORIGIN")
            self.assertEqual(response.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin")
            self.assertIn("no-store", response.headers.get("Cache-Control", ""))


if __name__ == "__main__":
    unittest.main()
