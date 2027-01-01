"""Dashboard insights, account activity and session revocation security."""

from __future__ import annotations

import os
import re
import sys
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_all, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402
from fileora.tools import TOOL_MAP  # noqa: E402

CSRF_META = re.compile(r'name="csrf-token" content="([^"]+)"')


class DashboardSecurityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-dashboard-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "dashboard-test-secret-0123456789abcdef"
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
            PLAN_ENFORCEMENT = False
            ENABLE_PAYMENTS = False
            SESSION_REVOKE_RATE_LIMIT = 2
            SESSION_REVOKE_RATE_WINDOW = 300
            FORCE_RATE_LIMITS = True

        cls.app = create_app(TestConfig)
        cls.password = "DashboardPass123!"

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()
        self.user_id = uuid.uuid4().hex
        self.other_id = uuid.uuid4().hex
        self.email = f"dash-{self.user_id[:8]}@fileora.test"
        self.other_email = f"other-{self.user_id[:8]}@fileora.test"
        self._insert_user(self.user_id, "Dashboard Tester", self.email)
        self._insert_user(self.other_id, "Other Tester", self.other_email)
        self.client = self.app.test_client()

    def _insert_user(self, user_id: str, name: str, email: str) -> None:
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
                    "VALUES (?,?,?,?,?,?,?)",
                    (
                        user_id,
                        name,
                        email,
                        hash_password(self.password),
                        "user",
                        "Free",
                        utcnow(),
                    ),
                )
                conn.commit()
            finally:
                conn.close()

    def _db_one(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_one(conn, sql, params)
            finally:
                conn.close()

    def _db_all(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_all(conn, sql, params)
            finally:
                conn.close()

    def _db_execute(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(sql, params)
                conn.commit()
            finally:
                conn.close()

    def _insert_job(self, user_id: str, tool_id: str, status: str, created_at: str, *,
                    output_bytes: int = 0, total_bytes: int = 0) -> None:
        self._db_execute(
            "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,"
            "total_bytes,output_name,output_bytes,created_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?)",
            (
                uuid.uuid4().hex,
                user_id,
                tool_id,
                status,
                '["sample.pdf"]',
                1,
                total_bytes,
                "sample-output.pdf" if status == "COMPLETED" else None,
                output_bytes,
                created_at,
            ),
        )

    def _insert_event(self, user_id: str | None, event_type: str, message: str,
                      ip: str | None, created_at: str) -> None:
        self._db_execute(
            "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
            (user_id, event_type, message, ip, created_at),
        )

    def _signed_in_client(self, user_id: str):
        client = self.app.test_client()
        session = client.get("/api/session").get_json()
        with client.session_transaction() as flask_session:
            flask_session["uid"] = user_id
        return client, session["csrfToken"]

    def _now(self) -> datetime:
        return datetime.now(timezone.utc)

    def _iso(self, moment: datetime) -> str:
        return moment.isoformat(timespec="seconds")

    # --- stats insights ---------------------------------------------------
    def test_stats_include_success_rate_tools_and_seven_day_activity(self):
        client, _ = self._signed_in_client(self.user_id)
        now = self._now()
        self._insert_job(self.user_id, "merge-pdf", "COMPLETED", self._iso(now), output_bytes=1000)
        self._insert_job(self.user_id, "merge-pdf", "COMPLETED", self._iso(now), output_bytes=500)
        self._insert_job(self.user_id, "merge-pdf", "FAILED", self._iso(now))
        self._insert_job(self.user_id, "merge-pdf", "QUEUED", self._iso(now))
        self._insert_job(self.user_id, "pdf-to-text", "COMPLETED", self._iso(now - timedelta(days=2)))
        self._insert_job(self.user_id, "pdf-to-text", "COMPLETED", self._iso(now - timedelta(days=10)))
        # Another account's jobs must never leak into this user's insights.
        self._insert_job(self.other_id, "merge-pdf", "COMPLETED", self._iso(now))

        response = client.get("/api/me/stats")
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["total"], 6)
        self.assertEqual(data["completed"], 4)
        self.assertEqual(data["failed"], 1)
        self.assertEqual(data["active"], 1)
        self.assertEqual(data["successRate"], 80)
        self.assertEqual(data["outputBytes"], 1500)

        self.assertEqual(len(data["byTool"]), 2)
        top = data["byTool"][0]
        self.assertEqual(top["toolId"], "merge-pdf")
        self.assertEqual(top["name"], TOOL_MAP["merge-pdf"]["name"])
        self.assertEqual(top["total"], 4)
        self.assertEqual(top["completed"], 2)
        self.assertEqual(data["byTool"][1]["toolId"], "pdf-to-text")

        daily = data["daily"]
        self.assertEqual(len(daily), 7)
        self.assertEqual(daily[-1]["date"], now.date().isoformat())
        # Today's four jobs (3 finished + 1 active) plus the 2-day-old job.
        self.assertEqual(sum(day["total"] for day in daily), 5)
        today = daily[-1]
        self.assertEqual(today["completed"], 2)
        self.assertEqual(today["failed"], 1)
        dated = {day["date"]: day for day in daily}
        two_days_ago = (now - timedelta(days=2)).date().isoformat()
        self.assertEqual(dated[two_days_ago]["total"], 1)
        self.assertEqual(dated[two_days_ago]["completed"], 1)

    def test_stats_requires_authentication(self):
        self.assertEqual(self.client.get("/api/me/stats").status_code, 401)

    # --- account activity -------------------------------------------------
    def test_activity_is_scoped_limited_and_masks_ip_addresses(self):
        client, _ = self._signed_in_client(self.user_id)
        base = self._now() - timedelta(minutes=30)
        for index in range(17):
            moment = self._iso(base + timedelta(minutes=index))
            ip = "203.0.113.55" if index % 2 == 0 else "2001:db8:85a3::8a2e:370:7334"
            self._insert_event(
                self.user_id,
                "login" if index % 2 == 0 else "security_note",
                f"Event number {index}",
                ip,
                moment,
            )
        self._insert_event(
            self.other_id, "login", "Someone else's event", "198.51.100.9", self._iso(self._now())
        )

        response = client.get("/api/me/activity")
        self.assertEqual(response.status_code, 200)
        events = response.get_json()["events"]
        self.assertEqual(len(events), 15)
        self.assertEqual(events[0]["message"], "Event number 16")
        self.assertEqual(events[-1]["message"], "Event number 2")
        self.assertNotIn("Someone else's event", [item["message"] for item in events])
        for item in events:
            self.assertNotIn("203.0.113.55", item["ip"])
            self.assertNotIn("2001:db8:85a3", item["ip"])
        ips = {item["ip"] for item in events}
        self.assertIn("203.0.113.*", ips)
        self.assertIn("2001:db8:*", ips)

    def test_activity_requires_authentication(self):
        self.assertEqual(self.client.get("/api/me/activity").status_code, 401)

    # --- session revocation ----------------------------------------------
    def test_revoke_sessions_keeps_current_browser_and_drops_all_others(self):
        current, csrf = self._signed_in_client(self.user_id)
        other, _ = self._signed_in_client(self.user_id)
        self.assertEqual(current.get("/api/me").get_json()["user"]["id"], self.user_id)
        self.assertEqual(other.get("/api/me").get_json()["user"]["id"], self.user_id)

        mobile = self.app.test_client()
        login = mobile.post(
            "/api/mobile/auth/login",
            json={"email": self.email, "password": self.password, "device": "Test phone"},
        )
        self.assertEqual(login.status_code, 200)
        tokens = login.get_json()
        access = tokens.get("accessToken") or tokens.get("access_token")
        self.assertTrue(access)
        bearer = {"Authorization": f"Bearer {access}"}
        self.assertEqual(mobile.get("/api/mobile/auth/me", headers=bearer).status_code, 200)

        # CSRF is mandatory for the state-changing endpoint.
        self.assertEqual(current.post("/api/account/sessions/revoke").status_code, 403)
        self.assertEqual(self._db_one("SELECT session_version FROM users WHERE id=?", (self.user_id,))["session_version"], 0)

        revoked = current.post(
            "/api/account/sessions/revoke", headers={"X-CSRF-Token": csrf}
        )
        self.assertEqual(revoked.status_code, 200)
        payload = revoked.get_json()
        self.assertTrue(payload["ok"])
        self.assertTrue(payload["revokedAt"])

        # Current browser stays signed in; every other cookie is invalidated.
        self.assertEqual(current.get("/api/me").get_json()["user"]["id"], self.user_id)
        self.assertIsNone(other.get("/api/me").get_json()["user"])
        self.assertEqual(other.get("/api/me/stats").status_code, 401)
        self.assertEqual(other.get("/api/me/activity").status_code, 401)

        # Mobile sessions are revoked immediately too.
        self.assertEqual(mobile.get("/api/mobile/auth/me", headers=bearer).status_code, 401)
        row = self._db_one(
            "SELECT session_version FROM users WHERE id=?", (self.user_id,)
        )
        self.assertEqual(row["session_version"], 1)
        sessions = self._db_all(
            "SELECT revoked_at,revoked_reason FROM mobile_sessions WHERE user_id=?",
            (self.user_id,),
        )
        self.assertEqual(len(sessions), 1)
        self.assertIsNotNone(sessions[0]["revoked_at"])
        self.assertEqual(sessions[0]["revoked_reason"], "sessions_revoked")

        # The revocation itself is recorded in account activity.
        events = current.get("/api/me/activity").get_json()["events"]
        self.assertTrue(any(item["type"] == "sessions_revoked" for item in events))

    def test_revoke_sessions_is_rate_limited(self):
        current, csrf = self._signed_in_client(self.user_id)
        headers = {"X-CSRF-Token": csrf}
        self.assertEqual(current.post("/api/account/sessions/revoke", headers=headers).status_code, 200)
        self.assertEqual(current.post("/api/account/sessions/revoke", headers=headers).status_code, 200)
        limited = current.post("/api/account/sessions/revoke", headers=headers)
        self.assertEqual(limited.status_code, 429)
        self.assertIn("Retry-After", limited.headers)

    def test_revoke_requires_authentication(self):
        client = self.app.test_client()
        token = CSRF_META.search(client.get("/login").text).group(1)
        response = client.post(
            "/api/account/sessions/revoke", headers={"X-CSRF-Token": token}
        )
        self.assertEqual(response.status_code, 401)

    # --- dashboard markup and static assets ------------------------------
    def test_dashboard_markup_uses_normal_controls_and_real_feature_hooks(self):
        client, _ = self._signed_in_client(self.user_id)
        page = client.get("/dashboard")
        self.assertEqual(page.status_code, 200)
        html = page.text
        self.assertNotIn("dash-close", html)
        self.assertNotIn('aria-label="Close dashboard', html)
        for hook in (
            "data-dashboard-refresh",
            "data-activity-chart",
            "data-top-tools",
            "data-activity-list",
            "data-week-total",
            "data-success-rate",
            "data-history-search",
            "data-history-status",
            "data-history-export",
            "data-profile-form",
            "data-password-form",
            "data-revoke-sessions",
            "data-revoke-status",
            "data-orders-body",
        ):
            self.assertIn(hook, html, f"missing dashboard hook {hook}")
        # The huge close X and related CSS are gone; new normal-size controls exist.
        css = (ROOT / "fileora" / "static" / "css" / "app.css").read_text(encoding="utf-8")
        self.assertNotIn("dash-close", css)
        self.assertNotIn("\ufffd", css)
        self.assertIn("dash-chart", css)
        self.assertIn("dash-activity__item", css)
        js = (ROOT / "fileora" / "static" / "js" / "dashboard.js").read_text(encoding="utf-8")
        self.assertIn("/api/me/activity", js)
        self.assertIn("/api/account/sessions/revoke", js)
        self.assertIn("/api/me/stats", js)
        self.assertIn("text/csv", js)
        self.assertNotIn("console.", js)

    def test_auth_scripts_never_log_codes_or_expose_console_output(self):
        for name in ("auth.js", "dashboard.js", "app.js"):
            source = (ROOT / "fileora" / "static" / "js" / name).read_text(encoding="utf-8")
            self.assertNotRegex(source, r"console\.(log|debug|info|warn|error)")


if __name__ == "__main__":
    unittest.main()
