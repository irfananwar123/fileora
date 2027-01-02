"""Mobile authentication, token rotation, CORS and migration tests.

Run on SQLite (default):
    python -m pytest tests/test_mobile_auth.py -v

Run on PostgreSQL as well:
    $env:FILEORA_TEST_DATABASE_URL="postgresql://user:pass@host/db"
    $env:FILEORA_DB_SSLMODE="require"
    python -m pytest tests/test_mobile_auth.py -v
"""

from __future__ import annotations

import hashlib
import os
import sys
import tempfile
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from werkzeug.security import generate_password_hash

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, ensure_schema_upgrades, query_one  # noqa: E402
from fileora.mobile_auth import reset_rate_limits  # noqa: E402


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


class MobileAuthTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-mobile-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "mobile-test-secret-key"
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
            MOBILE_AUTH_RATE_LIMIT = 10
            MOBILE_AUTH_RATE_WINDOW = 300

        cls.app = create_app(TestConfig)
        cls.password = "MobilePass123!"

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()
        self.client = self.app.test_client()
        self._saved_config = {
            key: self.app.config.get(key)
            for key in (
                "MOBILE_ACCESS_TTL",
                "MOBILE_REFRESH_TTL",
                "MOBILE_AUTH_RATE_LIMIT",
                "MOBILE_AUTH_RATE_WINDOW",
                "REGISTER_RATE_LIMIT",
                "REGISTER_RATE_WINDOW",
                "CORS_ALLOWED_ORIGINS",
            )
        }
        self.email = f"mobile-{uuid.uuid4().hex[:10]}@fileora.test"
        self.user_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            (self.user_id, "Mobile Tester", self.email,
             generate_password_hash(self.password), "user", "Free",
             datetime.now(timezone.utc).isoformat(timespec="seconds")),
        )

    def tearDown(self):
        reset_rate_limits()
        for key, value in self._saved_config.items():
            self.app.config[key] = value

    # --- helpers ---------------------------------------------------------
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

    def login(self, password: str | None = None, email: str | None = None):
        return self.client.post(
            "/api/mobile/auth/login",
            json={"email": email or self.email, "password": password or self.password,
                  "deviceName": "Test phone"},
        )

    def login_tokens(self) -> dict:
        response = self.login()
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        return response.get_json()

    def refresh(self, token: str):
        return self.client.post("/api/mobile/auth/refresh", json={"refreshToken": token})

    def me(self, access: str | None, origin: str | None = None):
        headers = {}
        if access is not None:
            headers["Authorization"] = f"Bearer {access}"
        if origin:
            headers["Origin"] = origin
        return self.client.get("/api/mobile/auth/me", headers=headers)

    def preflight(self, origin: str):
        return self.client.options(
            "/api/mobile/auth/login",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )

    # --- login -----------------------------------------------------------
    def test_login_returns_bearer_pair_and_stores_only_a_hash(self):
        response = self.login()
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        data = response.get_json()
        self.assertEqual(data["tokenType"], "Bearer")
        self.assertTrue(data["accessToken"])
        self.assertTrue(data["refreshToken"])
        self.assertEqual(data["expiresIn"], self.app.config["MOBILE_ACCESS_TTL"])
        self.assertEqual(data["user"]["email"], self.email)
        self.assertEqual(data["user"]["role"], "user")
        self.assertNotIn("password", response.get_data(as_text=True).lower())
        self.assertNotIn("Set-Cookie", response.headers)

        row = self.db_one("SELECT * FROM mobile_sessions WHERE user_id=?", (self.user_id,))
        self.assertIsNotNone(row)
        self.assertEqual(row["refresh_token_hash"], sha256(data["refreshToken"]))
        self.assertNotEqual(row["refresh_token_hash"], data["refreshToken"])
        self.assertIsNone(row["previous_refresh_token_hash"])
        self.assertIsNone(row["revoked_at"])
        user = self.db_one("SELECT last_login_at FROM users WHERE id=?", (self.user_id,))
        self.assertIsNotNone(user["last_login_at"])
        event = self.db_one(
            "SELECT type FROM events WHERE user_id=? ORDER BY id DESC LIMIT 1", (self.user_id,)
        )
        self.assertEqual(event["type"], "mobile_login")

    def test_login_rejects_wrong_password_and_unknown_email_identically(self):
        wrong = self.login(password="definitely-wrong")
        unknown = self.login(email=f"missing-{uuid.uuid4().hex[:8]}@fileora.test")
        self.assertEqual(wrong.status_code, 401)
        self.assertEqual(unknown.status_code, 401)
        self.assertEqual(wrong.get_json()["error"], unknown.get_json()["error"])
        self.assertIsNone(self.db_one("SELECT id FROM mobile_sessions WHERE user_id=?", (self.user_id,)))

    def test_login_requires_email_and_password(self):
        self.assertEqual(self.client.post("/api/mobile/auth/login", json={}).status_code, 400)
        self.assertEqual(
            self.client.post("/api/mobile/auth/login", json={"email": self.email}).status_code, 400
        )

    def test_login_is_rate_limited(self):
        self.app.config["MOBILE_AUTH_RATE_LIMIT"] = 3
        reset_rate_limits()
        for _ in range(3):
            self.assertEqual(self.login(password="wrong").status_code, 401)
        limited = self.login(password="wrong")
        self.assertEqual(limited.status_code, 429)
        self.assertIn("Retry-After", limited.headers)
        self.assertEqual(self.login().status_code, 429)

    # --- register --------------------------------------------------------
    def new_email(self) -> str:
        return f"signup-{uuid.uuid4().hex[:10]}@fileora.test"

    def register(self, **overrides):
        payload = {
            "name": "New Mobile User",
            "email": self.new_email(),
            "password": "StrongPass123!",
            "deviceName": "Test phone",
        }
        payload.update(overrides)
        return self.client.post("/api/mobile/auth/register", json=payload)

    def test_register_creates_argon2id_account_and_returns_token_pair(self):
        email = self.new_email()
        response = self.register(email=email)
        self.assertEqual(response.status_code, 201, response.get_data(as_text=True))
        data = response.get_json()
        self.assertEqual(data["tokenType"], "Bearer")
        self.assertTrue(data["accessToken"])
        self.assertTrue(data["refreshToken"])
        self.assertEqual(data["user"]["email"], email)
        self.assertEqual(data["user"]["name"], "New Mobile User")
        self.assertEqual(data["user"]["role"], "user")
        self.assertEqual(data["user"]["plan"], "Free")
        body = response.get_data(as_text=True).lower()
        self.assertNotIn("password_hash", body)
        self.assertNotIn("strongpass123", body)
        self.assertNotIn("Set-Cookie", response.headers)

        user = self.db_one("SELECT * FROM users WHERE email=?", (email,))
        self.assertIsNotNone(user)
        self.assertTrue(user["password_hash"].startswith("$argon2id$"))
        self.assertNotIn("StrongPass123!", user["password_hash"])
        session = self.db_one("SELECT * FROM mobile_sessions WHERE user_id=?", (user["id"],))
        self.assertIsNotNone(session)
        self.assertEqual(session["refresh_token_hash"], sha256(data["refreshToken"]))
        event = self.db_one(
            "SELECT type FROM events WHERE user_id=? ORDER BY id DESC LIMIT 1", (user["id"],)
        )
        self.assertEqual(event["type"], "registered")
        self.assertEqual(self.me(data["accessToken"]).status_code, 200)

        login = self.login(password="StrongPass123!", email=email)
        self.assertEqual(login.status_code, 200, login.get_data(as_text=True))

    def test_register_rejects_duplicate_email_case_insensitively(self):
        first = self.register(email="dupe-mobile@fileora.test")
        self.assertEqual(first.status_code, 201, first.get_data(as_text=True))
        duplicate = self.register(email="DUPE-MOBILE@fileora.test")
        self.assertEqual(duplicate.status_code, 409)
        self.assertIn("already exists", duplicate.get_json()["error"])
        count = self.db_one(
            "SELECT COUNT(*) AS n FROM users WHERE LOWER(email)=?", ("dupe-mobile@fileora.test",)
        )
        self.assertEqual(count["n"], 1)

    def test_register_validates_name_email_and_password(self):
        self.assertEqual(self.register(name=" ").status_code, 400)
        self.assertEqual(self.register(email="not-an-email").status_code, 400)
        weak = self.register(password="short")
        self.assertEqual(weak.status_code, 400)
        self.assertIn("at least", weak.get_json()["error"])
        no_digit = self.register(password="onlylettershere")
        self.assertEqual(no_digit.status_code, 400)
        self.assertEqual(self.register(password=12345678).status_code, 400)

    def test_register_is_rate_limited_per_ip(self):
        self.app.config["REGISTER_RATE_LIMIT"] = 2
        reset_rate_limits()
        self.assertEqual(self.register().status_code, 201)
        self.assertEqual(self.register().status_code, 201)
        limited = self.register()
        self.assertEqual(limited.status_code, 429)
        self.assertIn("Retry-After", limited.headers)

    def test_register_cors_preflight_is_allowed_for_android_origin(self):
        response = self.client.options(
            "/api/mobile/auth/register",
            headers={
                "Origin": "https://localhost",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], "https://localhost")
        blocked = self.client.post(
            "/api/mobile/auth/register",
            json={"name": "Evil", "email": self.new_email(), "password": "StrongPass123!"},
            headers={"Origin": "https://evil.example"},
        )
        self.assertEqual(blocked.status_code, 403)

    # --- access token ----------------------------------------------------
    def test_access_token_authenticates_mobile_me(self):
        data = self.login_tokens()
        response = self.me(data["accessToken"])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["user"]["id"], self.user_id)
        self.assertNotIn("Set-Cookie", response.headers)

    def test_missing_or_invalid_bearer_is_rejected(self):
        data = self.login_tokens()
        self.assertEqual(self.me(None).status_code, 401)
        self.assertEqual(self.me("not-a-token").status_code, 401)
        self.assertEqual(self.me(data["accessToken"][:-2] + "xx").status_code, 401)

    def test_bearer_does_not_authenticate_the_website_session(self):
        data = self.login_tokens()
        response = self.client.get(
            "/api/me", headers={"Authorization": f"Bearer {data['accessToken']}"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.get_json()["user"])

    def test_mobile_bearer_authenticates_server_job_and_billing_apis(self):
        data = self.login_tokens()
        headers = {"Authorization": f"Bearer {data['accessToken']}"}

        # Website-session payloads stay cookie based.
        session = self.client.get("/api/session", headers=headers)
        self.assertEqual(session.status_code, 200)
        self.assertIsNone(session.get_json()["user"])

        # Native server jobs and billing authenticate with the Bearer token and
        # do not need a cookie CSRF token.
        jobs = self.client.get("/api/me/jobs", headers=headers)
        self.assertEqual(jobs.status_code, 200)
        orders = self.client.get("/api/billing/orders", headers=headers)
        self.assertEqual(orders.status_code, 200)
        created = self.client.post(
            "/api/jobs", headers=headers, data={"tool_id": "merge-pdf"}
        )
        self.assertEqual(created.status_code, 400)
        self.assertIn("Select at least one file.", created.get_json()["error"])

        # Invalid tokens still fail authentication.
        rejected = self.client.get(
            "/api/me/jobs", headers={"Authorization": "Bearer invalid"}
        )
        self.assertEqual(rejected.status_code, 401)

    def test_website_csrf_is_unchanged(self):
        self.assertEqual(self.client.post("/logout").status_code, 403)

    def test_access_token_expiry_is_enforced(self):
        data = self.login_tokens()
        self.assertEqual(self.me(data["accessToken"]).status_code, 200)
        self.app.config["MOBILE_ACCESS_TTL"] = -1
        self.assertEqual(self.me(data["accessToken"]).status_code, 401)

    def test_session_expiry_invalidates_access_and_refresh(self):
        data = self.login_tokens()
        past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat(timespec="seconds")
        self.db_execute("UPDATE mobile_sessions SET expires_at=? WHERE user_id=?", (past, self.user_id))
        self.assertEqual(self.me(data["accessToken"]).status_code, 401)
        self.assertEqual(self.refresh(data["refreshToken"]).status_code, 401)

    def test_role_is_validated_against_the_database(self):
        data = self.login_tokens()
        self.assertEqual(self.me(data["accessToken"]).get_json()["user"]["role"], "user")
        self.db_execute("UPDATE users SET role='admin' WHERE id=?", (self.user_id,))
        self.assertEqual(self.me(data["accessToken"]).get_json()["user"]["role"], "admin")
        self.db_execute("UPDATE users SET role='user' WHERE id=?", (self.user_id,))
        self.assertEqual(self.me(data["accessToken"]).get_json()["user"]["role"], "user")

    def test_deleted_user_invalidates_the_session(self):
        data = self.login_tokens()
        self.db_execute("DELETE FROM users WHERE id=?", (self.user_id,))
        self.assertEqual(self.me(data["accessToken"]).status_code, 401)
        self.assertEqual(self.refresh(data["refreshToken"]).status_code, 401)

    # --- refresh / rotation / reuse --------------------------------------
    def test_refresh_rotates_and_detects_reuse(self):
        data = self.login_tokens()
        old_refresh = data["refreshToken"]
        old_access = data["accessToken"]

        rotated = self.refresh(old_refresh)
        self.assertEqual(rotated.status_code, 200, rotated.get_data(as_text=True))
        new = rotated.get_json()
        self.assertNotEqual(new["refreshToken"], old_refresh)

        row = self.db_one("SELECT * FROM mobile_sessions WHERE user_id=?", (self.user_id,))
        self.assertEqual(row["previous_refresh_token_hash"], sha256(old_refresh))
        self.assertEqual(row["refresh_token_hash"], sha256(new["refreshToken"]))

        replay = self.refresh(old_refresh)
        self.assertEqual(replay.status_code, 401)
        row = self.db_one("SELECT * FROM mobile_sessions WHERE user_id=?", (self.user_id,))
        self.assertIsNotNone(row["revoked_at"])
        self.assertEqual(row["revoked_reason"], "refresh_reuse")

        self.assertEqual(self.refresh(new["refreshToken"]).status_code, 401)
        self.assertEqual(self.me(old_access).status_code, 401)

    def test_refresh_rejects_unknown_missing_and_oversized_tokens(self):
        self.assertEqual(self.refresh("unknown-token").status_code, 401)
        self.assertEqual(
            self.client.post("/api/mobile/auth/refresh", json={}).status_code, 400
        )
        self.assertEqual(self.refresh("x" * 600).status_code, 401)

    def test_refresh_is_rate_limited_per_session(self):
        self.app.config["MOBILE_AUTH_RATE_LIMIT"] = 2
        reset_rate_limits()
        data = self.login_tokens()
        first = self.refresh(data["refreshToken"])
        self.assertEqual(first.status_code, 200)
        second = self.refresh(first.get_json()["refreshToken"])
        self.assertEqual(second.status_code, 200)
        third = self.refresh(second.get_json()["refreshToken"])
        self.assertEqual(third.status_code, 429)

    # --- logout / revoke -------------------------------------------------
    def test_logout_with_bearer_revokes_the_session(self):
        data = self.login_tokens()
        response = self.client.post(
            "/api/mobile/auth/logout",
            headers={"Authorization": f"Bearer {data['accessToken']}"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["revoked"])
        self.assertEqual(self.me(data["accessToken"]).status_code, 401)
        self.assertEqual(self.refresh(data["refreshToken"]).status_code, 401)
        again = self.client.post(
            "/api/mobile/auth/logout",
            headers={"Authorization": f"Bearer {data['accessToken']}"},
        )
        self.assertEqual(again.status_code, 200)
        self.assertFalse(again.get_json()["revoked"])

    def test_revoke_with_refresh_token_is_idempotent(self):
        data = self.login_tokens()
        first = self.client.post(
            "/api/mobile/auth/revoke", json={"refreshToken": data["refreshToken"]}
        )
        self.assertEqual(first.status_code, 200)
        self.assertTrue(first.get_json()["revoked"])
        second = self.client.post(
            "/api/mobile/auth/revoke", json={"refreshToken": data["refreshToken"]}
        )
        self.assertEqual(second.status_code, 200)
        self.assertFalse(second.get_json()["revoked"])
        self.assertEqual(self.refresh(data["refreshToken"]).status_code, 401)

    def test_logout_without_credentials_is_rejected(self):
        self.assertEqual(self.client.post("/api/mobile/auth/logout", json={}).status_code, 400)

    # --- CORS ------------------------------------------------------------
    def test_cors_preflight_allows_only_the_exact_android_origin(self):
        response = self.preflight("https://localhost")
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], "https://localhost")
        self.assertNotIn("Access-Control-Allow-Credentials", response.headers)
        self.assertIn("Authorization", response.headers["Access-Control-Allow-Headers"])
        self.assertIn("Content-Type", response.headers["Access-Control-Allow-Headers"])
        self.assertIn("POST", response.headers["Access-Control-Allow-Methods"])
        self.assertIn("Origin", response.headers.get("Vary", ""))

    def test_cors_rejects_unknown_origins(self):
        for origin in ("https://evil.example", "https://localhost/", "http://localhost", "null"):
            response = self.preflight(origin)
            self.assertEqual(response.status_code, 403, origin)
            self.assertNotIn("Access-Control-Allow-Origin", response.headers)
        blocked = self.client.post(
            "/api/mobile/auth/login",
            json={"email": self.email, "password": self.password},
            headers={"Origin": "https://evil.example"},
        )
        self.assertEqual(blocked.status_code, 403)
        self.assertIsNone(self.db_one("SELECT id FROM mobile_sessions WHERE user_id=?", (self.user_id,)))

    def test_cors_headers_are_added_to_allowed_mobile_responses_only(self):
        data = self.login_tokens()
        response = self.me(data["accessToken"], origin="https://localhost")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], "https://localhost")
        self.assertNotIn("Access-Control-Allow-Credentials", response.headers)

        health = self.client.get("/health", headers={"Origin": "https://localhost"})
        self.assertNotIn("Access-Control-Allow-Origin", health.headers)

    def test_cors_covers_server_tool_api_routes_without_credentials(self):
        preflight = self.client.options(
            "/api/jobs",
            headers={
                "Origin": "https://localhost",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
        self.assertEqual(preflight.status_code, 204)
        self.assertEqual(preflight.headers["Access-Control-Allow-Origin"], "https://localhost")
        self.assertNotIn("Access-Control-Allow-Credentials", preflight.headers)
        self.assertIn("POST", preflight.headers["Access-Control-Allow-Methods"])
        self.assertIn("Authorization", preflight.headers["Access-Control-Allow-Headers"])
        self.assertIn("X-CSRF-Token", preflight.headers["Access-Control-Allow-Headers"])

        session = self.client.get("/api/session", headers={"Origin": "https://localhost"})
        self.assertEqual(session.status_code, 200)
        self.assertEqual(session.headers["Access-Control-Allow-Origin"], "https://localhost")
        self.assertNotIn("Access-Control-Allow-Credentials", session.headers)

        blocked = self.client.options(
            "/api/jobs",
            headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
        )
        self.assertEqual(blocked.status_code, 403)
        self.assertNotIn("Access-Control-Allow-Origin", blocked.headers)

    def test_native_requests_without_origin_still_work(self):
        self.assertEqual(self.login().status_code, 200)

    # --- server file purge for native bearer requests --------------------
    def insert_completed_job(self, user_id: str):
        job_id = uuid.uuid4().hex
        uploads = Path(self.app.config["UPLOAD_ROOT"])
        job_dir = uploads / job_id
        (job_dir / "output").mkdir(parents=True, exist_ok=True)
        output = job_dir / "output" / "result.pdf"
        output.write_bytes(b"%PDF-1.4\n%test\n")
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        self.db_execute(
            "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,"
            "output_name,output_path,output_bytes,progress,message,options,created_at,completed_at,heartbeat_at,attempts) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (job_id, user_id, "merge-pdf", "COMPLETED", '["in.pdf"]', 1, 10,
             "result.pdf", str(output), 16, 100, "Done", "{}", now, now, now, 1),
        )
        return job_id, output

    def test_native_bearer_can_purge_server_files_via_files_alias(self):
        data = self.login_tokens()
        access = {"Authorization": f"Bearer {data['accessToken']}"}
        job_id, output = self.insert_completed_job(self.user_id)
        job_dir = output.parent.parent

        other_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            (other_id, "Other", f"other-{uuid.uuid4().hex[:8]}@fileora.test",
             generate_password_hash(self.password), "user", "Free",
             datetime.now(timezone.utc).isoformat(timespec="seconds")),
        )
        foreign_job, foreign_output = self.insert_completed_job(other_id)
        self.assertEqual(
            self.client.delete(f"/api/files/{foreign_job}/purge", headers=access).status_code, 404
        )
        self.assertTrue(foreign_output.exists())

        response = self.client.delete(f"/api/files/{job_id}/purge", headers=access)
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertTrue(response.get_json()["purged"])
        self.assertFalse(job_dir.exists())
        row = self.db_one("SELECT output_path FROM jobs WHERE id=?", (job_id,))
        self.assertIsNone(row["output_path"])

        # The GET download route must no longer expose the deleted output.
        self.assertEqual(
            self.client.get(f"/api/jobs/{job_id}/download", headers=access).status_code, 404
        )

    def test_native_bearer_purge_requires_a_valid_token(self):
        data = self.login_tokens()
        job_id, output = self.insert_completed_job(self.user_id)
        # Missing browser CSRF and invalid bearer tokens must never purge files.
        anonymous = self.client.delete(f"/api/files/{job_id}/purge")
        self.assertIn(anonymous.status_code, (401, 403))
        invalid = self.client.delete(
            f"/api/files/{job_id}/purge", headers={"Authorization": "Bearer invalid"}
        )
        self.assertIn(invalid.status_code, (401, 403))
        self.assertTrue(output.exists())

    # --- database migration ---------------------------------------------
    def test_mobile_sessions_migration_is_idempotent_and_preserves_data(self):
        self.login_tokens()
        user_sql = "SELECT id,name,email,password_hash,role,plan,created_at FROM users WHERE id=?"
        session_sql = (
            "SELECT id,user_id,refresh_token_hash,previous_refresh_token_hash,created_at,"
            "expires_at,revoked_at,device_name FROM mobile_sessions WHERE user_id=?"
        )
        before_user = dict(self.db_one(user_sql, (self.user_id,)))
        before_session = dict(self.db_one(session_sql, (self.user_id,)))
        tables = ("users", "jobs", "events", "settings", "mobile_sessions")
        before_counts = {
            table: self.db_one(f"SELECT COUNT(*) AS n FROM {table}")["n"] for table in tables
        }

        with self.app.app_context():
            ensure_schema_upgrades()
            ensure_schema_upgrades()

        after_counts = {
            table: self.db_one(f"SELECT COUNT(*) AS n FROM {table}")["n"] for table in tables
        }
        self.assertEqual(after_counts, before_counts)
        self.assertEqual(dict(self.db_one(user_sql, (self.user_id,))), before_user)
        self.assertEqual(dict(self.db_one(session_sql, (self.user_id,))), before_session)


if __name__ == "__main__":
    unittest.main()
