"""Forgot-password flow: emailed OTP, expiry, attempts, cooldown and atomic reset."""

from __future__ import annotations

import contextlib
import io
import os
import re
import sys
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_all, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import (  # noqa: E402
    check_stored_password,
    hash_password,
    issue_mobile_access_token,
)

CSRF_META = re.compile(r'name="csrf-token" content="([^"]+)"')
OTP_RE = re.compile(r"verification code is:\s*(\d{6})")
TEST_RESEND_KEY = "re_test_secret_key_value_12345"
TEST_FROM = "Fileora <security@fileora.test>"


class FakeResendResponse:
    def __init__(self, status_code: int = 200) -> None:
        self.status_code = status_code


class PasswordResetTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-reset-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "password-reset-test-secret-0123456789abcdef"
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
            RESEND_API_KEY = TEST_RESEND_KEY
            FILEORA_EMAIL_FROM = TEST_FROM
            PUBLIC_BASE_URL = "https://fileora.test"
            PASSWORD_RESET_OTP_TTL = 600
            PASSWORD_RESET_MAX_ATTEMPTS = 5
            PASSWORD_RESET_RESEND_COOLDOWN = 60

        cls.app = create_app(TestConfig)
        cls.old_password = "OldPassword123!"

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()
        self.client = self.app.test_client()
        self.email = f"reset-{uuid.uuid4().hex[:10]}@fileora.test"
        self.user_id = uuid.uuid4().hex
        self.resend_calls: list[dict] = []
        self.resend_status = 200
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
                    "VALUES (?,?,?,?,?,?,?)",
                    (
                        self.user_id,
                        "Reset Tester",
                        self.email,
                        hash_password(self.old_password),
                        "user",
                        "Free",
                        utcnow(),
                    ),
                )
                conn.commit()
            finally:
                conn.close()
        self.resend_patcher = patch(
            "fileora.password_reset.requests.post", side_effect=self._fake_resend
        )
        self.mock_resend = self.resend_patcher.start()

    def tearDown(self):
        self.resend_patcher.stop()
        reset_rate_limits()

    def _fake_resend(self, url, headers=None, json=None, timeout=None):
        self.resend_calls.append(
            {
                "url": url,
                "headers": dict(headers or {}),
                "json": json or {},
                "timeout": timeout,
            }
        )
        return FakeResendResponse(self.resend_status)

    # --- helpers ---------------------------------------------------------
    def db_one(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_one(conn, sql, params)
            finally:
                conn.close()

    def db_all(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_all(conn, sql, params)
            finally:
                conn.close()

    def db_execute(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(sql, params)
                conn.commit()
            finally:
                conn.close()

    def csrf(self, client=None, path="/forgot-password") -> str:
        client = client or self.client
        page = client.get(path)
        self.assertEqual(page.status_code, 200)
        match = CSRF_META.search(page.text)
        self.assertIsNotNone(match, f"CSRF meta tag missing on {path}")
        return match.group(1)

    def post_forgot(self, client, email, token=None, follow=False):
        token = token or self.csrf(client, "/forgot-password")
        return client.post(
            "/forgot-password",
            data={"csrf_token": token, "email": email},
            follow_redirects=follow,
        )

    def post_verify(self, client, email, otp, password, confirm=None, token=None):
        token = token or self.csrf(client, "/forgot-password/verify")
        data = {
            "csrf_token": token,
            "email": email,
            "otp": otp,
            "password": password,
        }
        if confirm is not None:
            data["confirm_password"] = confirm
        return client.post("/forgot-password/verify", data=data)

    def request_code(self, client=None, email=None):
        client = client or self.client
        email = email or self.email
        response = self.post_forgot(client, email)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/forgot-password/verify?sent=1")
        return response

    def otp_calls(self) -> list[dict]:
        return [
            call
            for call in self.resend_calls
            if call["json"].get("subject") == "Your Fileora password reset code"
        ]

    def latest_otp(self) -> str:
        calls = self.otp_calls()
        self.assertTrue(calls, "no OTP email was sent")
        match = OTP_RE.search(calls[-1]["json"]["text"])
        self.assertIsNotNone(match, "OTP missing from email text")
        return match.group(1)

    def otp_rows(self):
        return self.db_all(
            "SELECT * FROM password_reset_otps WHERE user_id=? ORDER BY created_at ASC, id ASC",
            (self.user_id,),
        )

    def verify_password_login(self, client, password, email=None):
        token = self.csrf(client, "/login")
        return client.post(
            "/login",
            data={"csrf_token": token, "email": email or self.email, "password": password},
        )

    # --- pages, enumeration and delivery --------------------------------
    def test_pages_and_login_link(self):
        login = self.client.get("/login")
        self.assertEqual(login.status_code, 200)
        self.assertIn("/forgot-password", login.text)
        self.assertIn("Forgot password?", login.text)

        self.assertIn("data-password-shell", login.text)
        self.assertIn("data-password-input", login.text)
        self.assertIn("auth-password__beam", login.text)
        self.assertIn("data-toggle-password", login.text)

        page = self.client.get("/forgot-password")
        self.assertEqual(page.status_code, 200)
        self.assertEqual(page.headers.get("Cache-Control"), "no-store")
        self.assertIn("Reset your password", page.text)

        verify = self.client.get("/forgot-password/verify")
        self.assertEqual(verify.status_code, 200)
        self.assertEqual(verify.headers.get("Cache-Control"), "no-store")
        self.assertIn("Enter your reset code", verify.text)
        # Advanced segmented OTP entry and strength/match password system.
        self.assertIn("data-otp", verify.text)
        self.assertEqual(verify.text.count("data-otp-digit"), 6)
        self.assertIn('name="otp"', verify.text)
        self.assertIn("data-otp-value", verify.text)
        self.assertIn("auth-otp__box", verify.text)
        self.assertIn("data-strength", verify.text)
        self.assertIn("data-strength-for=\"password\"", verify.text)
        self.assertIn("data-rule=\"length\"", verify.text)
        self.assertIn("data-password-match=\"password\"", verify.text)

        register = self.client.get("/register")
        self.assertEqual(register.status_code, 200)
        self.assertIn("data-password-shell", register.text)
        self.assertIn("data-strength", register.text)
        self.assertIn("data-rule=\"case\"", register.text)
        self.assertIn("Password strength", register.text)

    def test_reset_pages_disable_caching_and_never_expose_otp(self):
        self.request_code()
        otp = self.latest_otp()
        verify = self.client.get("/forgot-password/verify?sent=1")
        self.assertEqual(verify.status_code, 200)
        for header, expected in (
            ("Cache-Control", "no-store"),
            ("Pragma", "no-cache"),
            ("Referrer-Policy", "no-referrer"),
            ("X-Robots-Tag", "noindex, nofollow"),
        ):
            self.assertEqual(verify.headers.get(header), expected)
        self.assertNotIn(otp, verify.text)
        self.assertIn("data-resend-form", verify.text)
        self.assertIn('data-cooldown="60"', verify.text)
        self.assertIn('data-start-cooldown="true"', verify.text)
        self.assertIn("data-resend-status", verify.text)
        self.assertEqual(verify.text.count("data-otp-digit"), 6)
        call = self.otp_calls()[-1]
        key = call["headers"].get("Idempotency-Key", "")
        self.assertTrue(key.startswith("password-reset-"))
        self.assertNotIn(otp, key)
        # The request page also never carries the code and disables caching.
        page = self.client.get("/forgot-password")
        self.assertEqual(page.headers.get("Cache-Control"), "no-store")
        self.assertNotIn(otp, page.text)

    def test_csrf_required_on_reset_endpoints(self):
        response = self.client.post("/forgot-password", data={"email": self.email})
        self.assertEqual(response.status_code, 403)
        response = self.client.post(
            "/forgot-password/verify",
            data={"email": self.email, "otp": "123456", "password": "StrongPass123!"},
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.resend_calls, [])

    def test_no_referrer_reset_forms_accept_null_origin_with_valid_csrf(self):
        # The reset pages send Referrer-Policy: no-referrer, which makes
        # browsers send Origin: null for same-origin HTML form submissions.
        token = self.csrf(self.client, "/forgot-password")
        response = self.client.post(
            "/forgot-password",
            data={"csrf_token": token, "email": self.email},
            headers={"Origin": "null"},
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/forgot-password/verify?sent=1")

        verify_token = self.csrf(self.client, "/forgot-password/verify")
        missing_otp = self.client.post(
            "/forgot-password/verify",
            data={
                "csrf_token": verify_token,
                "email": self.email,
                "otp": "000000",
                "password": "NewStrongPass456!",
                "confirm_password": "NewStrongPass456!",
            },
            headers={"Origin": "null"},
        )
        self.assertEqual(missing_otp.status_code, 400)
        self.assertIn("invalid or has expired", missing_otp.text)
        self.assertNotIn("unexpected origin", missing_otp.text.lower())

        # Null origin without the CSRF token is still rejected by the token check.
        no_token = self.client.post(
            "/forgot-password",
            data={"email": self.email},
            headers={"Origin": "null"},
        )
        self.assertEqual(no_token.status_code, 403)
        self.assertIn("security token expired", no_token.text.lower())

        # A real cross-site origin is still rejected even with a valid token.
        cross_site = self.client.post(
            "/forgot-password",
            data={"csrf_token": verify_token, "email": self.email},
            headers={"Origin": "https://evil.example"},
        )
        self.assertEqual(cross_site.status_code, 403)
        self.assertIn("unexpected origin", cross_site.text.lower())

    def test_request_sends_branded_email_and_stores_only_hash(self):
        response = self.request_code()
        self.assertEqual(response.status_code, 302)
        calls = self.resend_calls
        self.assertEqual(len(calls), 1)
        call = calls[0]
        self.assertEqual(call["url"], "https://api.resend.com/emails")
        self.assertEqual(call["headers"]["Authorization"], f"Bearer {TEST_RESEND_KEY}")
        self.assertEqual(call["json"]["from"], TEST_FROM)
        self.assertEqual(call["json"]["to"], [self.email])
        self.assertEqual(call["json"]["subject"], "Your Fileora password reset code")
        self.assertIn("Fileora", call["json"]["html"])
        self.assertIsNotNone(call["timeout"])

        otp = self.latest_otp()
        self.assertRegex(otp, r"^\d{6}$")
        self.assertIn(otp, call["json"]["html"])
        self.assertIn("10 minutes", call["json"]["html"])

        rows = self.otp_rows()
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual(row["attempts"], 0)
        self.assertIsNone(row["consumed_at"])
        self.assertIsNone(row["invalidated_at"])
        self.assertEqual(len(row["otp_salt"]), 32)
        self.assertEqual(len(row["otp_hash"]), 64)
        self.assertNotEqual(row["otp_hash"], otp)
        self.assertNotIn(otp, row["otp_hash"])
        # Plaintext code appears nowhere in the stored record.
        for key in row.keys():
            self.assertNotIn(otp, str(row[key]), f"OTP leaked into column {key}")

    def test_unknown_email_gets_identical_generic_response_and_no_email(self):
        unknown = f"missing-{uuid.uuid4().hex[:8]}@fileora.test"
        response = self.post_forgot(self.client, unknown)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/forgot-password/verify?sent=1")
        self.assertEqual(self.resend_calls, [])
        rows = self.db_all(
            "SELECT o.id FROM password_reset_otps o JOIN users u ON u.id=o.user_id "
            "WHERE LOWER(u.email)=LOWER(?)",
            (unknown,),
        )
        self.assertEqual(rows, [])
        page = self.client.get("/forgot-password/verify?sent=1")
        self.assertIn("If an account matches that email", page.text)

        # A registered address lands on the exact same page (apart from
        # per-session CSRF tokens and the address the visitor typed).
        known_client = self.app.test_client()
        self.request_code(known_client, self.email)
        known_page = known_client.get("/forgot-password/verify?sent=1").text

        def normalize(markup: str, address: str) -> str:
            markup = markup.replace(address, "<email>")
            markup = re.sub(
                r'(name="csrf-token" content=")[^"]+', r"\1<token>", markup
            )
            return re.sub(r'(name="csrf_token" value=")[^"]+', r"\1<token>", markup)

        self.assertEqual(normalize(page.text, unknown), normalize(known_page, self.email))

    def test_resend_cooldown_and_replacement_invalidates_previous_code(self):
        with patch("fileora.password_reset.generate_otp", side_effect=["111111", "222222"]):
            self.request_code()
            # Immediate resend is silently skipped but returns the same response.
            second = self.post_forgot(self.client, self.email)
            self.assertEqual(second.status_code, 302)
            self.assertEqual(second.headers["Location"], "/forgot-password/verify?sent=1")
            self.assertEqual(len(self.otp_calls()), 1)

            # Move the first code outside the cooldown window and resend.
            old_created = (
                datetime.now(timezone.utc) - timedelta(seconds=120)
            ).isoformat(timespec="seconds")
            self.db_execute(
                "UPDATE password_reset_otps SET created_at=? WHERE user_id=?",
                (old_created, self.user_id),
            )
            third = self.post_forgot(self.client, self.email)
            self.assertEqual(third.status_code, 302)
            self.assertEqual(len(self.otp_calls()), 2)

        rows = self.otp_rows()
        self.assertEqual(len(rows), 2)
        active = [row for row in rows if row["invalidated_at"] is None]
        self.assertEqual(len(active), 1)
        self.assertEqual(len(rows) - len(active), 1)

        response = self.post_verify(self.client, self.email, "111111", "NewStrongPass456!")
        self.assertEqual(response.status_code, 400)
        self.assertIn("invalid or has expired", response.text)
        row = self.db_one("SELECT password_hash FROM users WHERE id=?", (self.user_id,))
        self.assertTrue(check_stored_password(row["password_hash"], self.old_password))

        response = self.post_verify(
            self.client, self.email, "222222", "NewStrongPass456!", "NewStrongPass456!"
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/login?reset=1")
        row = self.db_one("SELECT password_hash FROM users WHERE id=?", (self.user_id,))
        self.assertTrue(check_stored_password(row["password_hash"], "NewStrongPass456!"))

    def test_expired_code_is_rejected_and_invalidated(self):
        self.request_code()
        otp = self.latest_otp()
        past = (datetime.now(timezone.utc) - timedelta(seconds=5)).isoformat(timespec="seconds")
        self.db_execute(
            "UPDATE password_reset_otps SET expires_at=? WHERE user_id=?", (past, self.user_id)
        )
        response = self.post_verify(
            self.client, self.email, otp, "NewStrongPass456!", "NewStrongPass456!"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("invalid or has expired", response.text)
        row = self.otp_rows()[0]
        self.assertIsNone(row["consumed_at"])
        self.assertIsNotNone(row["invalidated_at"])
        user = self.db_one("SELECT password_hash, session_version FROM users WHERE id=?", (self.user_id,))
        self.assertTrue(check_stored_password(user["password_hash"], self.old_password))
        self.assertEqual(user["session_version"], 0)
        self.assertEqual(len(self.resend_calls), 1)

    def test_five_incorrect_attempts_invalidate_code(self):
        self.request_code()
        otp = self.latest_otp()
        wrong = "000000" if otp != "000000" else "999999"
        for attempt in range(1, 6):
            response = self.post_verify(
                self.client, self.email, wrong, "NewStrongPass456!", "NewStrongPass456!"
            )
            self.assertEqual(response.status_code, 400)
            self.assertIn("invalid or has expired", response.text)
            row = self.otp_rows()[0]
            self.assertEqual(row["attempts"], attempt)
            if attempt < 5:
                self.assertIsNone(row["invalidated_at"])
            else:
                self.assertIsNotNone(row["invalidated_at"])

        response = self.post_verify(
            self.client, self.email, otp, "NewStrongPass456!", "NewStrongPass456!"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("invalid or has expired", response.text)
        user = self.db_one("SELECT password_hash FROM users WHERE id=?", (self.user_id,))
        self.assertTrue(check_stored_password(user["password_hash"], self.old_password))

    def test_weak_password_rejected_without_consuming_attempt(self):
        self.request_code()
        otp = self.latest_otp()
        response = self.post_verify(self.client, self.email, otp, "short", "short")
        self.assertEqual(response.status_code, 400)
        self.assertNotIn("invalid or has expired", response.text)
        row = self.otp_rows()[0]
        self.assertEqual(row["attempts"], 0)
        self.assertIsNone(row["consumed_at"])
        self.assertIsNone(row["invalidated_at"])

        mismatch = self.post_verify(
            self.client, self.email, otp, "NewStrongPass456!", "DifferentPass789!"
        )
        self.assertEqual(mismatch.status_code, 400)
        self.assertIn("do not match", mismatch.text)
        row = self.otp_rows()[0]
        self.assertEqual(row["attempts"], 0)
        self.assertIsNone(row["consumed_at"])

    def test_same_password_does_not_consume_code(self):
        self.request_code()
        otp = self.latest_otp()
        response = self.post_verify(
            self.client, self.email, otp, self.old_password, self.old_password
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("different from your current one", response.text)
        row = self.otp_rows()[0]
        self.assertIsNone(row["consumed_at"])
        self.assertEqual(row["attempts"], 0)

        # The same valid code still works for a genuinely new password.
        response = self.post_verify(
            self.client, self.email, otp, "NewStrongPass456!", "NewStrongPass456!"
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/login?reset=1")

    def test_resend_failure_is_generic_and_never_logs_secrets(self):
        self.resend_status = 500
        captured = io.StringIO()
        with contextlib.redirect_stderr(captured):
            response = self.post_forgot(self.client, self.email)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/forgot-password/verify?sent=1")
        self.assertEqual(len(self.resend_calls), 1)
        otp = self.latest_otp()
        row = self.otp_rows()[0]
        self.assertIsNotNone(row["invalidated_at"])
        self.assertIsNone(row["consumed_at"])

        with contextlib.redirect_stderr(captured):
            verify = self.post_verify(
                self.client, self.email, otp, "NewStrongPass456!", "NewStrongPass456!"
            )
        self.assertEqual(verify.status_code, 400)
        logs = captured.getvalue()
        self.assertNotIn(TEST_RESEND_KEY, logs)
        self.assertNotIn(otp, logs)
        self.assertNotIn("NewStrongPass456!", logs)
        self.assertNotIn(self.old_password, logs)
        events = self.db_all("SELECT message FROM events WHERE user_id=?", (self.user_id,))
        for event in events:
            self.assertNotIn(otp, event["message"])
            self.assertNotIn(TEST_RESEND_KEY, event["message"])
            self.assertNotIn("NewStrongPass456!", event["message"])

    def test_rate_limits_cover_email_and_ip(self):
        original = {
            "PASSWORD_RESET_REQUEST_EMAIL_LIMIT": self.app.config["PASSWORD_RESET_REQUEST_EMAIL_LIMIT"],
            "PASSWORD_RESET_REQUEST_IP_LIMIT": self.app.config["PASSWORD_RESET_REQUEST_IP_LIMIT"],
            "PASSWORD_RESET_VERIFY_IP_LIMIT": self.app.config["PASSWORD_RESET_VERIFY_IP_LIMIT"],
            "PASSWORD_RESET_REQUEST_IP_WINDOW": self.app.config["PASSWORD_RESET_REQUEST_IP_WINDOW"],
            "PASSWORD_RESET_REQUEST_EMAIL_WINDOW": self.app.config["PASSWORD_RESET_REQUEST_EMAIL_WINDOW"],
            "PASSWORD_RESET_VERIFY_IP_WINDOW": self.app.config["PASSWORD_RESET_VERIFY_IP_WINDOW"],
        }
        try:
            self.app.config["PASSWORD_RESET_REQUEST_EMAIL_LIMIT"] = 1
            first = self.post_forgot(self.client, self.email)
            self.assertEqual(first.status_code, 302)
            second = self.post_forgot(self.client, self.email)
            self.assertEqual(second.status_code, 429)
            self.assertIn("Retry-After", second.headers)

            reset_rate_limits()
            self.app.config["PASSWORD_RESET_REQUEST_IP_LIMIT"] = 1
            self.app.config["PASSWORD_RESET_REQUEST_EMAIL_LIMIT"] = 100
            first = self.post_forgot(self.client, f"a-{uuid.uuid4().hex[:6]}@fileora.test")
            self.assertEqual(first.status_code, 302)
            second = self.post_forgot(self.client, f"b-{uuid.uuid4().hex[:6]}@fileora.test")
            self.assertEqual(second.status_code, 429)
            self.assertIn("Retry-After", second.headers)

            reset_rate_limits()
            self.app.config["PASSWORD_RESET_VERIFY_IP_LIMIT"] = 1
            token = self.csrf(self.client, "/forgot-password/verify")
            first = self.post_verify(
                self.client, self.email, "123456", "NewStrongPass456!", "NewStrongPass456!", token
            )
            self.assertEqual(first.status_code, 400)
            second = self.post_verify(
                self.client, self.email, "123456", "NewStrongPass456!", "NewStrongPass456!", token
            )
            self.assertEqual(second.status_code, 429)
            self.assertIn("Retry-After", second.headers)
        finally:
            for key, value in original.items():
                self.app.config[key] = value

    def test_successful_reset_revokes_web_mobile_sessions_and_is_single_use(self):
        web_one = self.app.test_client()
        web_two = self.app.test_client()
        self.assertEqual(self.verify_password_login(web_one, self.old_password).status_code, 302)
        self.assertEqual(self.verify_password_login(web_two, self.old_password).status_code, 302)

        mobile_session_id = uuid.uuid4().hex
        expires = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(timespec="seconds")
        self.db_execute(
            "INSERT INTO mobile_sessions "
            "(id,user_id,refresh_token_hash,created_at,last_used_at,expires_at) "
            "VALUES (?,?,?,?,?,?)",
            (mobile_session_id, self.user_id, uuid.uuid4().hex, utcnow(), utcnow(), expires),
        )
        with self.app.app_context():
            access_token = issue_mobile_access_token(mobile_session_id, self.user_id)
        auth_headers = {"Authorization": f"Bearer {access_token}"}
        self.assertEqual(web_one.get("/api/me").get_json()["user"]["id"], self.user_id)
        mobile_before = self.client.get("/api/mobile/auth/me", headers=auth_headers)
        self.assertEqual(mobile_before.status_code, 200)

        self.request_code()
        otp = self.latest_otp()
        new_password = "NewStrongPass456!"
        response = self.post_verify(
            self.client, self.email, otp, new_password, new_password
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/login?reset=1")

        # Password hash updated with Argon2id and session version bumped.
        user = self.db_one(
            "SELECT password_hash, session_version FROM users WHERE id=?", (self.user_id,)
        )
        self.assertTrue(user["password_hash"].startswith("$argon2id$"))
        self.assertTrue(check_stored_password(user["password_hash"], new_password))
        self.assertFalse(check_stored_password(user["password_hash"], self.old_password))
        self.assertEqual(user["session_version"], 1)

        # OTP is single-use.
        row = self.otp_rows()[0]
        self.assertIsNotNone(row["consumed_at"])
        reused = self.post_verify(
            self.client, self.email, otp, "AnotherPass789!", "AnotherPass789!"
        )
        self.assertEqual(reused.status_code, 400)
        self.assertIn("invalid or has expired", reused.text)
        still = self.db_one("SELECT password_hash FROM users WHERE id=?", (self.user_id,))
        self.assertTrue(check_stored_password(still["password_hash"], new_password))

        # Existing website sessions are stale; mobile sessions are revoked.
        for web in (web_one, web_two):
            self.assertIsNone(web.get("/api/me").get_json()["user"])
            dashboard = web.get("/dashboard")
            self.assertEqual(dashboard.status_code, 302)
            self.assertIn("/login", dashboard.headers["Location"])
        mobile_row = self.db_one(
            "SELECT revoked_at, revoked_reason FROM mobile_sessions WHERE id=?",
            (mobile_session_id,),
        )
        self.assertIsNotNone(mobile_row["revoked_at"])
        self.assertEqual(mobile_row["revoked_reason"], "password_reset")
        mobile_after = self.client.get("/api/mobile/auth/me", headers=auth_headers)
        self.assertEqual(mobile_after.status_code, 401)

        # Password-changed notification sent, with no password or OTP inside.
        self.assertEqual(len(self.resend_calls), 2)
        notice = self.resend_calls[1]
        self.assertEqual(notice["json"]["subject"], "Your Fileora password was changed")
        self.assertEqual(notice["json"]["to"], [self.email])
        for field in ("html", "text"):
            body = notice["json"][field]
            self.assertNotIn(new_password, body)
            self.assertNotIn(otp, body)
            self.assertIn("Fileora", body)

        # Old password no longer logs in; the new one does and the reset notice shows.
        fresh = self.app.test_client()
        self.assertEqual(self.verify_password_login(fresh, self.old_password).status_code, 401)
        login_response = self.verify_password_login(fresh, new_password)
        self.assertEqual(login_response.status_code, 302)
        self.assertEqual(login_response.headers["Location"], "/")
        self.assertEqual(fresh.get("/dashboard").status_code, 200)
        login_page = self.app.test_client().get("/login?reset=1")
        self.assertIn("Your password has been changed", login_page.text)

        # Unused resend after success still works normally.
        self.assertEqual(web_one.get("/login").status_code, 200)

    def test_failure_during_hash_rolls_back_verification_atomically(self):
        self.request_code()
        otp = self.latest_otp()
        with patch(
            "fileora.password_reset.hash_password", side_effect=RuntimeError("boom")
        ):
            response = self.post_verify(
                self.client, self.email, otp, "NewStrongPass456!", "NewStrongPass456!"
            )
        self.assertEqual(response.status_code, 503)
        row = self.otp_rows()[0]
        self.assertIsNone(row["consumed_at"])
        self.assertIsNone(row["invalidated_at"])
        self.assertEqual(row["attempts"], 0)
        user = self.db_one(
            "SELECT password_hash, session_version FROM users WHERE id=?", (self.user_id,)
        )
        self.assertTrue(check_stored_password(user["password_hash"], self.old_password))
        self.assertEqual(user["session_version"], 0)
        self.assertEqual(len(self.resend_calls), 1)

        # The same code still works once the failure is resolved.
        response = self.post_verify(
            self.client, self.email, otp, "NewStrongPass456!", "NewStrongPass456!"
        )
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.headers["Location"], "/login?reset=1")


if __name__ == "__main__":
    unittest.main()
