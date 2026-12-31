"""Google Sign-In verification, account resolution and session regression tests."""

from __future__ import annotations

import os
import re
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from google.auth.exceptions import TransportError

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402

CSRF_META = re.compile(r'name="csrf-token" content="([^"]+)"')
GOOGLE_NONCE = re.compile(r'data-google-nonce="([^"]*)"')


class GoogleAuthTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-google-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "google-auth-test-secret-0123456789abcdef"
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
            GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com"

        cls.app = create_app(TestConfig)
        cls.client_id = TestConfig.GOOGLE_CLIENT_ID

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()
        self.client = self.app.test_client()
        self.app.config["GOOGLE_CLIENT_ID"] = self.client_id

    def tearDown(self):
        reset_rate_limits()
        self.app.config["GOOGLE_CLIENT_ID"] = self.client_id

    def db_one(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_one(conn, sql, params)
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

    def tokens(self, client=None, path="/login"):
        client = client or self.client
        page = client.get(path)
        self.assertEqual(page.status_code, 200)
        csrf = CSRF_META.search(page.text)
        nonce = GOOGLE_NONCE.search(page.text)
        self.assertIsNotNone(csrf, f"CSRF meta missing on {path}")
        self.assertIsNotNone(nonce, f"Google nonce missing on {path}")
        return csrf.group(1), nonce.group(1)

    def claims(self, page_nonce: str, **overrides):
        now = int(time.time())
        data = {
            "iss": "https://accounts.google.com",
            "aud": self.client_id,
            "sub": f"google-{uuid.uuid4().hex}",
            "email": f"google-{uuid.uuid4().hex[:10]}@example.com",
            "email_verified": True,
            "name": "Google Tester",
            "iat": now,
            "exp": now + 3600,
            "nonce": page_nonce,
        }
        data.update(overrides)
        return data

    def post_google(
        self,
        client,
        csrf: str,
        nonce: str,
        claims: dict | None = None,
        *,
        credential: str = "google-id-token",
        side_effect=None,
        next_value: str = "/dashboard",
        remember: bool = True,
        send_csrf: bool = True,
    ):
        if claims is None:
            claims = self.claims(nonce)
        headers = {}
        if send_csrf:
            headers["X-CSRF-Token"] = csrf
        kwargs = {"side_effect": side_effect} if side_effect is not None else {"return_value": claims}
        with patch(
            "fileora.google_auth.google_id_token.verify_oauth2_token",
            **kwargs,
        ) as verify:
            response = client.post(
                "/auth/google",
                json={
                    "credential": credential,
                    "next": next_value,
                    "remember": remember,
                },
                headers=headers,
            )
        return response, verify

    def test_login_and_register_pages_expose_public_google_button(self):
        for path in ("/login", "/register"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200)
            self.assertIn("data-google-auth", response.text)
            self.assertIn(self.client_id, response.text)
            self.assertIn("accounts.google.com/gsi/client", response.text)
            self.assertNotIn("GOOGLE_CLIENT_SECRET", response.text)
            self.assertNotEqual(GOOGLE_NONCE.search(response.text).group(1), "")

    def test_successful_new_google_account_creates_user_and_website_session(self):
        csrf, nonce = self.tokens()
        email = f"new-google-{uuid.uuid4().hex[:10]}@example.com"
        subject = f"sub-{uuid.uuid4().hex}"
        claims = self.claims(nonce, sub=subject, email=email, name="New Google User")

        response, verify = self.post_google(self.client, csrf, nonce, claims)

        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(response.get_json()["ok"])
        self.assertEqual(response.get_json()["redirect"], "/dashboard")
        verify.assert_called_once()
        args, kwargs = verify.call_args
        self.assertEqual(args[0], "google-id-token")
        self.assertEqual(kwargs["audience"], self.client_id)

        row = self.db_one("SELECT * FROM users WHERE LOWER(email)=LOWER(?)", (email,))
        self.assertIsNotNone(row)
        self.assertEqual(row["name"], "New Google User")
        self.assertEqual(row["password_hash"], "")
        self.assertEqual(row["role"], "user")
        self.assertEqual(row["plan"], "Free")
        identity = self.db_one(
            "SELECT * FROM oauth_identities WHERE provider='google' AND subject=?",
            (subject,),
        )
        self.assertIsNotNone(identity)
        self.assertEqual(identity["user_id"], row["id"])

        session = self.client.get("/api/session")
        self.assertEqual(session.status_code, 200)
        self.assertEqual(session.get_json()["user"]["id"], row["id"])
        self.assertEqual(self.client.get("/dashboard").status_code, 200)

    def test_google_login_without_next_redirects_home(self):
        csrf, nonce = self.tokens()
        email = f"home-google-{uuid.uuid4().hex[:10]}@example.com"
        claims = self.claims(nonce, email=email)
        response, _ = self.post_google(self.client, csrf, nonce, claims, next_value="")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(response.get_json()["ok"])
        self.assertEqual(response.get_json()["redirect"], "/")
        self.assertIsNotNone(self.client.get("/api/session").get_json()["user"])

    def test_returning_google_account_reuses_existing_user_without_duplicate(self):
        csrf, nonce = self.tokens()
        email = f"returning-google-{uuid.uuid4().hex[:10]}@example.com"
        subject = f"sub-{uuid.uuid4().hex}"
        first_claims = self.claims(nonce, sub=subject, email=email)
        first, _ = self.post_google(self.client, csrf, nonce, first_claims)
        self.assertEqual(first.status_code, 200, first.text)
        user = self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,))

        second_client = self.app.test_client()
        csrf2, nonce2 = self.tokens(second_client)
        second_claims = self.claims(
            nonce2,
            sub=subject,
            email=email,
            name="Updated Google Name",
        )
        second, _ = self.post_google(second_client, csrf2, nonce2, second_claims)
        self.assertEqual(second.status_code, 200, second.text)
        self.assertEqual(second.get_json()["redirect"], "/dashboard")
        session = second_client.get("/api/session").get_json()
        self.assertEqual(session["user"]["id"], user["id"])
        count = self.db_one(
            "SELECT COUNT(*) AS n FROM users WHERE LOWER(email)=LOWER(?)", (email,)
        )["n"]
        self.assertEqual(count, 1)
        identities = self.db_one(
            "SELECT COUNT(*) AS n FROM oauth_identities WHERE subject=?", (subject,)
        )["n"]
        self.assertEqual(identities, 1)

    def test_existing_password_account_links_google_and_both_login_methods_work(self):
        email = f"password-{uuid.uuid4().hex[:10]}@example.com"
        email_mixed_case = f"Password-{uuid.uuid4().hex[:10]}@Example.com"
        password = "StrongPass123!"
        user_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (user_id, "Password User", email_mixed_case, hash_password(password), "user", "Free", utcnow()),
        )

        csrf, nonce = self.tokens()
        subject = f"sub-{uuid.uuid4().hex}"
        # Google returns the email in lowercase; matching must be case-insensitive.
        claims = self.claims(nonce, sub=subject, email=email_mixed_case.lower())
        response, _ = self.post_google(self.client, csrf, nonce, claims)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(response.get_json()["ok"])
        self.assertEqual(response.get_json()["redirect"], "/dashboard")

        # The Google identity is linked to the existing account, not duplicated.
        identity = self.db_one(
            "SELECT user_id FROM oauth_identities WHERE provider='google' AND subject=?",
            (subject,),
        )
        self.assertIsNotNone(identity)
        self.assertEqual(identity["user_id"], user_id)
        count = self.db_one(
            "SELECT COUNT(*) AS n FROM users WHERE LOWER(email)=LOWER(?)", (email_mixed_case,)
        )["n"]
        self.assertEqual(count, 1)
        self.assertEqual(self.client.get("/api/session").get_json()["user"]["id"], user_id)
        self.assertEqual(self.client.get("/dashboard").status_code, 200)

        # Returning Google sign-in keeps using the same linked account.
        google_again = self.app.test_client()
        csrf3, nonce3 = self.tokens(google_again)
        again, _ = self.post_google(
            google_again, csrf3, nonce3, self.claims(nonce3, sub=subject, email=email)
        )
        self.assertEqual(again.status_code, 200, again.text)
        self.assertEqual(google_again.get("/api/session").get_json()["user"]["id"], user_id)

        # Email/password sign-in for the same account still works unchanged.
        password_client = self.app.test_client()
        csrf2, _ = self.tokens(password_client)
        login = password_client.post(
            "/login",
            data={"csrf_token": csrf2, "email": email_mixed_case, "password": password},
        )
        self.assertEqual(login.status_code, 302)
        self.assertEqual(password_client.get("/api/session").get_json()["user"]["id"], user_id)

    def test_unverified_google_email_does_not_link_existing_password_account(self):
        email = f"unverified-link-{uuid.uuid4().hex[:10]}@example.com"
        user_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (user_id, "Password User", email, hash_password("StrongPass123!"), "user", "Free", utcnow()),
        )

        csrf, nonce = self.tokens()
        subject = f"sub-{uuid.uuid4().hex}"
        claims = self.claims(nonce, sub=subject, email=email, email_verified=False)
        response, _ = self.post_google(self.client, csrf, nonce, claims)
        self.assertEqual(response.status_code, 403, response.text)
        self.assertIsNone(
            self.db_one(
                "SELECT subject FROM oauth_identities WHERE provider='google' AND subject=?",
                (subject,),
            )
        )
        self.assertIsNone(self.client.get("/api/session").get_json()["user"])

    def test_banned_password_account_google_sign_in_does_not_link_identity(self):
        email = f"banned-link-{uuid.uuid4().hex[:10]}@example.com"
        user_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at,is_banned) "
            "VALUES (?,?,?,?,?,?,?,1)",
            (user_id, "Banned User", email, hash_password("StrongPass123!"), "user", "Free", utcnow()),
        )

        csrf, nonce = self.tokens()
        subject = f"sub-{uuid.uuid4().hex}"
        response, _ = self.post_google(
            self.client, csrf, nonce, self.claims(nonce, sub=subject, email=email)
        )
        self.assertEqual(response.status_code, 403, response.text)
        self.assertIn("banned", response.get_json()["error"].lower())
        self.assertIsNone(
            self.db_one(
                "SELECT subject FROM oauth_identities WHERE provider='google' AND subject=?",
                (subject,),
            )
        )
        self.assertIsNone(self.client.get("/api/session").get_json()["user"])

    def test_google_created_account_cannot_be_accessed_with_password_login(self):
        csrf, nonce = self.tokens()
        email = f"google-only-{uuid.uuid4().hex[:10]}@example.com"
        claims = self.claims(nonce, email=email)
        response, _ = self.post_google(self.client, csrf, nonce, claims)
        self.assertEqual(response.status_code, 200, response.text)

        other = self.app.test_client()
        csrf2, _ = self.tokens(other)
        login = other.post(
            "/login",
            data={"csrf_token": csrf2, "email": email, "password": "AnyPassword123!"},
        )
        self.assertEqual(login.status_code, 401)
        self.assertIsNone(other.get("/api/session").get_json()["user"])

    def test_banned_google_account_is_rejected(self):
        csrf, nonce = self.tokens()
        email = f"banned-google-{uuid.uuid4().hex[:10]}@example.com"
        subject = f"sub-{uuid.uuid4().hex}"
        first, _ = self.post_google(self.client, csrf, nonce, self.claims(nonce, sub=subject, email=email))
        self.assertEqual(first.status_code, 200, first.text)
        self.db_execute("UPDATE users SET is_banned=1, ban_reason='test' WHERE LOWER(email)=LOWER(?)", (email,))

        second_client = self.app.test_client()
        csrf2, nonce2 = self.tokens(second_client)
        second, _ = self.post_google(
            second_client,
            csrf2,
            nonce2,
            self.claims(nonce2, sub=subject, email=email),
        )
        self.assertEqual(second.status_code, 403, second.text)
        self.assertIn("banned", second.get_json()["error"].lower())
        self.assertIsNone(second_client.get("/api/session").get_json()["user"])

    def test_wrong_issuer_is_rejected(self):
        csrf, nonce = self.tokens()
        email = f"issuer-{uuid.uuid4().hex[:10]}@example.com"
        claims = self.claims(nonce, email=email, iss="https://evil.example")
        response, _ = self.post_google(self.client, csrf, nonce, claims)
        self.assertEqual(response.status_code, 401, response.text)
        self.assertIsNone(self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)))
        self.assertIsNone(self.client.get("/api/session").get_json()["user"])

    def test_wrong_audience_is_rejected(self):
        csrf, nonce = self.tokens()
        email = f"audience-{uuid.uuid4().hex[:10]}@example.com"
        claims = self.claims(nonce, email=email, aud="some-other-client-id")
        response, _ = self.post_google(self.client, csrf, nonce, claims)
        self.assertEqual(response.status_code, 401, response.text)
        self.assertIsNone(self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)))
        self.assertIsNone(self.client.get("/api/session").get_json()["user"])

    def test_expired_token_is_rejected(self):
        csrf, nonce = self.tokens()
        email = f"expired-{uuid.uuid4().hex[:10]}@example.com"
        claims = self.claims(nonce, email=email, exp=int(time.time()) - 5)
        response, _ = self.post_google(self.client, csrf, nonce, claims)
        self.assertEqual(response.status_code, 401, response.text)
        self.assertIn("expired", response.get_json()["error"].lower())
        self.assertIsNone(self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)))

    def test_invalid_signature_from_google_library_is_rejected(self):
        csrf, nonce = self.tokens()
        email = f"signature-{uuid.uuid4().hex[:10]}@example.com"
        claims = self.claims(nonce, email=email)
        response, _ = self.post_google(
            self.client,
            csrf,
            nonce,
            claims,
            side_effect=ValueError("Invalid token signature"),
        )
        self.assertEqual(response.status_code, 401, response.text)
        self.assertIsNone(self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)))

    def test_google_transport_failure_returns_temporarily_unavailable(self):
        csrf, nonce = self.tokens()
        response, _ = self.post_google(
            self.client,
            csrf,
            nonce,
            side_effect=TransportError("network unavailable"),
        )
        self.assertEqual(response.status_code, 503, response.text)

    def test_unverified_email_is_rejected(self):
        csrf, nonce = self.tokens()
        email = f"unverified-{uuid.uuid4().hex[:10]}@example.com"
        claims = self.claims(nonce, email=email, email_verified=False)
        response, _ = self.post_google(self.client, csrf, nonce, claims)
        self.assertEqual(response.status_code, 403, response.text)
        self.assertIsNone(self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)))

    def test_nonce_mismatch_is_rejected(self):
        csrf, nonce = self.tokens()
        email = f"nonce-{uuid.uuid4().hex[:10]}@example.com"
        claims = self.claims(nonce, email=email, nonce="different-nonce")
        response, _ = self.post_google(self.client, csrf, nonce, claims)
        self.assertEqual(response.status_code, 400, response.text)
        self.assertIsNone(self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)))

    def test_missing_credential_is_rejected_without_calling_google(self):
        csrf, nonce = self.tokens()
        response, verify = self.post_google(self.client, csrf, nonce, credential="")
        self.assertEqual(response.status_code, 400, response.text)
        verify.assert_not_called()

    def test_missing_csrf_is_rejected(self):
        csrf, nonce = self.tokens()
        email = f"csrf-{uuid.uuid4().hex[:10]}@example.com"
        response, verify = self.post_google(
            self.client,
            csrf,
            nonce,
            self.claims(nonce, email=email),
            send_csrf=False,
        )
        self.assertEqual(response.status_code, 403)
        verify.assert_not_called()
        self.assertIsNone(self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)))

    def test_missing_google_client_id_returns_configuration_error(self):
        csrf, nonce = self.tokens()
        self.app.config["GOOGLE_CLIENT_ID"] = ""
        response, verify = self.post_google(
            self.client,
            csrf,
            nonce,
            self.claims(nonce),
        )
        self.assertEqual(response.status_code, 503, response.text)
        verify.assert_not_called()

    def test_email_password_registration_still_works(self):
        client = self.app.test_client()
        csrf, _ = self.tokens(client, path="/register")
        email = f"register-{uuid.uuid4().hex[:10]}@example.com"
        response = client.post(
            "/register",
            data={
                "csrf_token": csrf,
                "name": "Password Register",
                "email": email,
                "password": "StrongPass123!",
            },
        )
        self.assertEqual(response.status_code, 302)
        session = client.get("/api/session").get_json()
        self.assertEqual(session["user"]["email"], email)
        self.assertIsNotNone(
            self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,))
        )


if __name__ == "__main__":
    unittest.main()
