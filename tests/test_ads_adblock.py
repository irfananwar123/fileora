"""AdSense delivery, paid suppression and ad-block guard wiring.

Covers the server half of the ads/ad-block feature:

* the canonical publisher ID is always available to free/guest sessions;
* paid/admin sessions receive no AdSense script and no blocker gate;
* Jinja auth/tool pages ship the exact Auto Ads loader plus the advanced
  guard markup/hooks;
* the shared guard script is served and contains the multi-signal detector.
"""

from __future__ import annotations

import os
import re
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.ads import DEFAULT_ADSENSE_CLIENT, adsense_loader_src  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402

CSRF_META = re.compile(r'name="csrf-token" content="([^"]+)"')
PUBLISHER = "ca-pub-9399625968173273"
ADSENSE_HOST = "pagead2.googlesyndication.com"


class AdsAndAdBlockTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-ads-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "ads-test-secret-0123456789abcdefghij"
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
        self.email = f"ads-{uuid.uuid4().hex[:10]}@fileora.test"
        self.user_id = uuid.uuid4().hex
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
                    "VALUES (?,?,?,?,?,?,?)",
                    (self.user_id, "Ads Tester", self.email, hash_password(self.password), "user", "Free", utcnow()),
                )
                conn.commit()
            finally:
                conn.close()

    def tearDown(self):
        reset_rate_limits()

    # ------------------------------------------------------------------ helpers

    def csrf_token(self, path: str = "/login") -> str:
        page = self.client.get(path)
        match = CSRF_META.search(page.text)
        self.assertIsNotNone(match, f"CSRF meta missing on {path}")
        return match.group(1)

    def login(self, role: str = "user"):
        if role != "user":
            with self.app.app_context():
                conn = connect_db()
                try:
                    conn.execute("UPDATE users SET role=?, plan=? WHERE id=?", (role, "Team", self.user_id))
                    conn.commit()
                finally:
                    conn.close()
        token = self.csrf_token()
        response = self.client.post(
            "/login",
            data={"csrf_token": token, "email": self.email, "password": self.password},
        )
        self.assertEqual(response.status_code, 302, response.get_data(as_text=True)[:400])
        return response

    # ------------------------------------------------------------- API contract

    def test_default_publisher_constant_and_loader_url(self):
        self.assertEqual(DEFAULT_ADSENSE_CLIENT, PUBLISHER)
        self.assertEqual(
            adsense_loader_src(),
            f"https://{ADSENSE_HOST}/pagead/js/adsbygoogle.js?client={PUBLISHER}",
        )

    def test_guest_ads_api_returns_default_client(self):
        data = self.client.get("/api/ads").get_json()
        self.assertTrue(data["showAds"])
        self.assertEqual(data["reason"], "free")
        self.assertEqual(data["adsenseClient"], PUBLISHER)

    def test_free_user_ads_api_returns_ads(self):
        self.login()
        data = self.client.get("/api/ads").get_json()
        self.assertTrue(data["showAds"])
        self.assertEqual(data["adsenseClient"], PUBLISHER)

    def test_admin_ads_api_is_ad_free(self):
        self.login(role="admin")
        data = self.client.get("/api/ads").get_json()
        self.assertFalse(data["showAds"])
        self.assertEqual(data["reason"], "ad-free")
        self.assertNotIn("adsenseClient", data)

    # ------------------------------------------------------- Jinja page injection

    def test_login_page_shows_exact_adsense_loader_and_gate(self):
        html = self.client.get("/login").get_data(as_text=True)
        expected_tag = (
            '<script async src="https://pagead2.googlesyndication.com/pagead/js/'
            f'adsbygoogle.js?client={PUBLISHER}" crossorigin="anonymous"></script>'
        )
        self.assertIn(expected_tag, html)
        self.assertIn('id="fileora-ad-config"', html)
        self.assertIn('"showAds": true', html)
        self.assertIn('/static/js/fileora-guard.js', html)
        self.assertIn('data-access-gate', html)
        self.assertIn('data-guard-recheck', html)
        self.assertIn('data-guard-browser-tip', html)
        # The email form is explicitly protected by the capture-phase guard.
        self.assertIn('data-adblock-protect', html)
        self.assertIn('action="/login"', html)

    def test_register_and_forgot_pages_include_guard(self):
        for path, action in (("/register", "/register"), ("/forgot-password", "/forgot-password")):
            html = self.client.get(path).get_data(as_text=True)
            with self.subTest(path=path):
                self.assertIn(f"adsbygoogle.js?client={PUBLISHER}", html)
                self.assertIn("fileora-guard.js", html)
                self.assertIn("data-access-gate", html)
                self.assertIn("data-adblock-protect", html)
                self.assertIn(f'action="{action}"', html)

    def test_guard_script_asset_contains_advanced_detection(self):
        response = self.client.get("/static/js/fileora-guard.js")
        self.assertEqual(response.status_code, 200)
        body = response.get_data(as_text=True)
        # Public API + multi-signal detector pieces.
        for needle in (
            "window.FileoraGuard",
            "window.FileoraAds",
            "data-access-gate",
            "data-guard-recheck",
            "adsbygoogle",
            "generate_204",
            "cosmetic",
            "uninitialized",
            "MutationObserver",
            "data-adblock-protect",
            "Recheck",
        ):
            self.assertIn(needle, body, f"guard script missing {needle!r}")

    def test_workspace_template_is_protected(self):
        # The legacy Jinja tool workspace opts into the guard surface.
        template = (ROOT / "fileora" / "templates" / "tool.html").read_text(encoding="utf-8")
        self.assertIn("data-workspace data-adblock-protect", template)
        workspace_js = (ROOT / "fileora" / "static" / "js" / "workspace.js").read_text(encoding="utf-8")
        self.assertIn("FileoraGuard.ensure", workspace_js)

    # --------------------------------------------------- paid suppression in HTML

    def test_admin_dashboard_has_no_adsense_or_gate(self):
        self.login(role="admin")
        html = self.client.get("/dashboard").get_data(as_text=True)
        self.assertNotIn(ADSENSE_HOST, html)
        self.assertNotIn("adsbygoogle", html)
        self.assertNotIn("fileora-guard.js", html)
        self.assertNotIn("data-access-gate", html)
        self.assertNotIn("fileora-ad-config", html)

    def test_free_dashboard_includes_adsense_and_gate(self):
        self.login(role="user")
        html = self.client.get("/dashboard").get_data(as_text=True)
        self.assertIn(f"adsbygoogle.js?client={PUBLISHER}", html)
        self.assertIn("fileora-guard.js", html)
        self.assertIn("data-access-gate", html)

    def test_login_page_does_not_render_gate_when_ad_free_context(self):
        # Directly exercise the context helper for an admin user.
        from fileora.ads import ad_context

        with self.app.test_request_context("/login"):
            admin = {"id": "a", "role": "admin", "plan": "Team"}
            context = ad_context(admin)
        self.assertTrue(context["ad_free"])
        self.assertFalse(context["show_ads"])
        self.assertEqual(context["adsense_client"], "")
        self.assertEqual(context["adsense_src"], "")

        with self.app.test_request_context("/login"):
            guest_context = ad_context(None)
        self.assertFalse(guest_context["ad_free"])
        self.assertTrue(guest_context["show_ads"])
        self.assertEqual(guest_context["adsense_client"], PUBLISHER)


if __name__ == "__main__":
    unittest.main()
