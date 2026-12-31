"""Tests for the Developer API-key studio and bearer /api/v1 surface.

Run with:
    python -m unittest discover -s tests -p "test_developer_api.py"
"""

from __future__ import annotations

import hashlib
import io
import json
import re
import tempfile
import time
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image

from fileora import create_app
from fileora.config import DevelopmentConfig
from fileora.db import connect_db, query_all, query_one, utcnow
from fileora.rate_limit import reset_rate_limits
from fileora.security import hash_password


def png_bytes(size: tuple[int, int] = (40, 30)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, (30, 120, 200)).save(buffer, "PNG")
    return buffer.getvalue()


class DeveloperApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-devapi-tests-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "test-secret"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = ""
            DB_SSLMODE = ""
            DB_POOL_MIN = 1
            DB_POOL_MAX = 3
            DB_POOL_TIMEOUT = 1
            PROXY_COUNT = 0
            JOB_WORKERS = 2
            JOB_MAX_ATTEMPTS = 1
            JOB_POLL_SECONDS = 0.1
            MAX_PENDING_JOBS = 50
            PLAN_ENFORCEMENT = False
            API_KEY_RATE_LIMIT = 120
            API_KEY_RATE_WINDOW = 60

        cls.app = create_app(TestConfig)
        cls.other_email = f"api-other-{uuid.uuid4().hex[:8]}@example.test"
        cls.other_password = "OtherPass123!"
        with cls.app.app_context():
            conn = connect_db()
            try:
                admin = query_one(conn, "SELECT id FROM users WHERE email=?", ("admin@fileora.app",))
                cls.admin_id = admin["id"]
                demo = query_one(conn, "SELECT id FROM users WHERE email=?", ("demo@fileora.app",))
                cls.demo_id = demo["id"]
                future = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(timespec="seconds")
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,plan_tier,"
                    "subscription_status,subscription_verified,subscription_source,"
                    "current_period_start,current_period_end,created_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (uuid.uuid4().hex, "API Other", cls.other_email, hash_password(cls.other_password),
                     "user", "Pro", "PRO_10", "ACTIVE", 1, "CASHFREE",
                     utcnow(), future, utcnow()),
                )
                cls.other_id = query_one(conn, "SELECT id FROM users WHERE email=?", (cls.other_email,))["id"]
                conn.commit()
            finally:
                conn.close()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self) -> None:
        self.app.config["PLAN_ENFORCEMENT"] = False
        self.app.config["TESTING"] = True
        self.app.config["FORCE_RATE_LIMITS"] = False
        self.app.config["API_KEY_RATE_LIMIT"] = 120
        self.app.config["API_KEY_RATE_WINDOW"] = 60
        reset_rate_limits()
        self.client = self.login_client("admin@fileora.app", "admin12345")

    def tearDown(self) -> None:
        self.app.config["PLAN_ENFORCEMENT"] = False
        self.app.config["FORCE_RATE_LIMITS"] = False
        self.app.config["API_KEY_RATE_LIMIT"] = 120
        reset_rate_limits()
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute("DELETE FROM api_keys")
                conn.commit()
            finally:
                conn.close()

    @staticmethod
    def csrf_from(response) -> str:
        match = re.search(r'name="csrf-token" content="([^"]+)"', response.text)
        assert match, response.text[:300]
        return match.group(1)

    def login_client(self, email: str, password: str):
        client = self.app.test_client()
        token = self.csrf_from(client.get("/login"))
        response = client.post(
            "/login",
            data={"csrf_token": token, "email": email, "password": password},
            follow_redirects=False,
        )
        assert response.status_code == 302, response.text[:300]
        return client

    def csrf(self, client=None, path: str = "/") -> str:
        return self.csrf_from((client or self.client).get(path))

    def create_key(self, name: str = "Test key", scopes=None, expires: str | None = None, client=None):
        client = client or self.client
        payload = {"name": name, "scopes": scopes or ["jobs:read", "jobs:write", "files:purge"]}
        if expires is not None:
            payload["expires_in_days"] = expires
        response = client.post(
            "/api/developer/keys",
            json=payload,
            headers={"X-CSRF-Token": self.csrf(client)},
        )
        return response

    def bearer(self, token: str) -> dict:
        return {"Authorization": f"Bearer {token}"}

    def db_key(self, key_id: str):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_one(conn, "SELECT * FROM api_keys WHERE id=?", (key_id,))
            finally:
                conn.close()

    def test_key_lifecycle_requires_session_csrf_and_never_stores_secret(self) -> None:
        anonymous = self.app.test_client()
        self.assertEqual(anonymous.get("/api/developer/keys").status_code, 401)

        overview = self.client.get("/api/developer/keys")
        self.assertEqual(overview.status_code, 200, overview.text)
        data = overview.json
        self.assertEqual(data["scopes"], ["jobs:read", "jobs:write", "files:purge"])
        paths = {item["path"] for item in data["endpoints"]}
        self.assertIn("/api/v1/jobs", paths)
        self.assertIn("/api/v1/jobs/{id}/purge", paths)
        self.assertEqual(data["rateLimit"]["limit"], 120)
        self.assertIn(data["rateLimit"]["backend"], {"redis", "in-process"})

        # Session-authenticated state changes still require the CSRF header.
        no_csrf = self.client.post("/api/developer/keys", json={"name": "No CSRF"})
        self.assertEqual(no_csrf.status_code, 403)

        created = self.create_key("CI deploy", ["jobs:read", "jobs:write"], "30")
        self.assertEqual(created.status_code, 201, created.text)
        key = created.json["key"]
        secret = key["secret"]
        self.assertTrue(secret.startswith("ftp_live_"))
        self.assertEqual(key["scopes"], ["jobs:read", "jobs:write"])
        self.assertTrue(key["active"])
        self.assertIsNotNone(key["expires_at"])
        self.assertIn("shown once", key["warning"])
        self.assertNotIn("secret", self.client.get("/api/developer/keys").json["keys"][0])

        row = self.db_key(key["id"])
        self.assertEqual(row["key_hash"], hashlib.sha256(secret.encode("utf-8")).hexdigest())
        self.assertEqual(row["prefix"], secret[:16])
        for value in dict(row).values():
            self.assertNotEqual(str(value), secret)

        rotated = self.client.post(
            f"/api/developer/keys/{key['id']}/rotate",
            json={},
            headers={"X-CSRF-Token": self.csrf(self.client)},
        )
        self.assertEqual(rotated.status_code, 201, rotated.text)
        new_key = rotated.json["key"]
        self.assertNotEqual(new_key["secret"], secret)
        self.assertTrue(new_key["active"])
        self.assertTrue(self.db_key(key["id"])["revoked_at"])
        self.assertIn("old key was revoked", new_key["warning"])
        self.assertEqual(self.app.test_client().get("/api/v1/tools", headers=self.bearer(secret)).status_code, 401)
        self.assertEqual(self.app.test_client().get("/api/v1/tools", headers=self.bearer(new_key["secret"])).status_code, 200)

        revoked = self.client.post(
            f"/api/developer/keys/{new_key['id']}/revoke",
            json={},
            headers={"X-CSRF-Token": self.csrf(self.client)},
        )
        self.assertEqual(revoked.status_code, 200, revoked.text)
        self.assertTrue(revoked.json["revoked"])
        self.assertEqual(self.app.test_client().get("/api/v1/tools", headers=self.bearer(new_key["secret"])).status_code, 401)
        listed = self.client.get("/api/developer/keys").json["keys"]
        statuses = {item["id"]: item["active"] for item in listed}
        self.assertFalse(statuses[new_key["id"]])

    def test_key_input_validation_and_active_key_cap(self) -> None:
        self.assertEqual(self.create_key("").status_code, 400)
        self.assertEqual(self.create_key("Bad scopes", ["admin:all"]).status_code, 400)
        self.assertEqual(self.create_key("Bad expiry", expires="-3").status_code, 400)
        self.assertEqual(self.create_key("Bad expiry", expires="5000").status_code, 400)
        self.assertEqual(self.create_key("No expiry", expires="never").json["key"]["expires_at"], None)

        # Insert 20 active keys directly to exercise the cap cheaply.
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute("DELETE FROM api_keys WHERE user_id=?", (self.admin_id,))
                now = utcnow()
                for index in range(20):
                    conn.execute(
                        "INSERT INTO api_keys (id,user_id,name,prefix,key_hash,scopes,created_at) "
                        "VALUES (?,?,?,?,?,?,?)",
                        (uuid.uuid4().hex, self.admin_id, f"bulk-{index}", f"ftp_live_bulk{index:04d}",
                         hashlib.sha256(f"bulk-{index}-{uuid.uuid4().hex}".encode()).hexdigest(),
                         json.dumps(["jobs:read"]), now),
                    )
                conn.commit()
            finally:
                conn.close()
        capped = self.create_key("One too many")
        self.assertEqual(capped.status_code, 400, capped.text)
        self.assertIn("20 active API keys", capped.json["error"])

        # An expired key does not count towards the cap.
        with self.app.app_context():
            conn = connect_db()
            try:
                expired_hash = hashlib.sha256(f"expired-{uuid.uuid4().hex}".encode()).hexdigest()
                conn.execute(
                    "INSERT INTO api_keys (id,user_id,name,prefix,key_hash,scopes,created_at,expires_at) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (uuid.uuid4().hex, self.admin_id, "expired", "ftp_live_expired", expired_hash,
                     json.dumps(["jobs:read"]), utcnow(),
                     (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()),
                )
                conn.commit()
                # Revoke one active key so a slot is available again.
                first = query_one(
                    conn,
                    "SELECT id FROM api_keys WHERE user_id=? AND name LIKE 'bulk-%' AND revoked_at IS NULL LIMIT 1",
                    (self.admin_id,),
                )
                conn.execute("UPDATE api_keys SET revoked_at=? WHERE id=?", (utcnow(), first["id"]))
                conn.commit()
            finally:
                conn.close()
        self.assertEqual(self.create_key("Fits after revoke").status_code, 201)

    def test_v1_tools_schema_auth_scopes_and_expiry(self) -> None:
        client = self.app.test_client()
        no_auth = client.get("/api/v1/tools")
        self.assertEqual(no_auth.status_code, 401)
        self.assertIn("Bearer", no_auth.headers.get("WWW-Authenticate", ""))
        self.assertEqual(client.get("/api/v1/tools", headers=self.bearer("ftp_live_wrong")).status_code, 401)

        created = self.create_key("Read only", ["jobs:read"])
        self.assertEqual(created.status_code, 201, created.text)
        token = created.json["key"]["secret"]

        response = client.get("/api/v1/tools", headers=self.bearer(token))
        self.assertEqual(response.status_code, 200, response.text)
        tools = {tool["id"]: tool for tool in response.json["tools"]}
        self.assertIn("cmyk-preflight", tools)
        self.assertIn("resume-ats-check", tools)
        self.assertNotIn("developer-api", tools)
        self.assertEqual(tools["cmyk-preflight"]["output"], ".zip")
        self.assertEqual(tools["cmyk-preflight"]["requiredTier"], "PRO_10")
        self.assertEqual(
            [option["key"] for option in tools["cmyk-preflight"]["options"]],
            ["action", "profile"],
        )
        self.assertEqual(tools["contract-diff-ledger"]["multiple"], True)
        self.assertEqual(tools["batch-auto-rename"]["requiredTier"], "PLUS_5")

        denied = client.post(
            "/api/v1/jobs",
            data={"tool_id": "resize-image"},
            headers=self.bearer(token),
        )
        self.assertEqual(denied.status_code, 403)
        self.assertIn("jobs:write", denied.json["error"])

        # last_used_at is tracked on successful bearer auth.
        row = self.db_key(created.json["key"]["id"])
        self.assertIsNotNone(row["last_used_at"])

        expired = self.create_key("Will expire", ["jobs:read"]).json["key"]
        past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute("UPDATE api_keys SET expires_at=? WHERE id=?", (past, expired["id"]))
                conn.commit()
            finally:
                conn.close()
        expired_response = client.get("/api/v1/tools", headers=self.bearer(expired["secret"]))
        self.assertEqual(expired_response.status_code, 401)
        self.assertIn("expired", expired_response.json["error"].lower())

    def test_v1_job_lifecycle_download_purge_and_ownership(self) -> None:
        created = self.create_key("Full access").json["key"]
        token = created["secret"]
        client = self.app.test_client()

        missing_file = client.post(
            "/api/v1/jobs",
            data={"tool_id": "resize-image"},
            headers=self.bearer(token),
        )
        self.assertEqual(missing_file.status_code, 400)

        account_tool = client.post(
            "/api/v1/jobs",
            data={"tool_id": "developer-api", "files": (io.BytesIO(png_bytes()), "x.png")},
            headers=self.bearer(token),
        )
        self.assertEqual(account_tool.status_code, 400)
        self.assertIn("account-management", account_tool.json["error"])

        unknown_tool = client.post(
            "/api/v1/jobs",
            data={"tool_id": "no-such-tool", "files": (io.BytesIO(png_bytes()), "x.png")},
            headers=self.bearer(token),
        )
        self.assertEqual(unknown_tool.status_code, 400)

        # Note: no X-CSRF-Token header is sent on /api/v1 even though this test
        # client holds an admin session cookie; the bearer surface is exempt.
        submitted = client.post(
            "/api/v1/jobs",
            data={
                "tool_id": "resize-image",
                "options": json.dumps({"width": "20"}),
                "files": (io.BytesIO(png_bytes()), "photo.png"),
            },
            headers=self.bearer(token),
        )
        self.assertEqual(submitted.status_code, 202, submitted.text)
        job_id = submitted.json["id"]

        job = None
        for _ in range(300):
            response = client.get(f"/api/v1/jobs/{job_id}", headers=self.bearer(token))
            self.assertEqual(response.status_code, 200, response.text)
            job = response.json
            if job["status"] in {"COMPLETED", "FAILED", "CANCELLED"}:
                break
            time.sleep(0.05)
        self.assertIsNotNone(job)
        self.assertEqual(job["status"], "COMPLETED", job)
        self.assertEqual(job["retention_hours"], 24)
        self.assertIsNotNone(job["expires_at"])
        self.assertIsNotNone(job["server_time"])
        self.assertFalse(job["purged"])
        self.assertTrue(job["can_download"])

        download = client.get(f"/api/v1/jobs/{job_id}/download", headers=self.bearer(token))
        self.assertEqual(download.status_code, 200)
        self.assertIn("no-store", download.headers.get("Cache-Control", ""))
        with Image.open(io.BytesIO(download.data)) as resized:
            self.assertEqual(resized.width, 20)
        download.close()

        # A different non-admin user must never see or purge another user's job.
        previous_payments = self.app.config.get("ENABLE_PAYMENTS")
        self.app.config["ENABLE_PAYMENTS"] = True
        self.addCleanup(self.app.config.update, {"ENABLE_PAYMENTS": previous_payments})
        other_client = self.login_client(self.other_email, self.other_password)
        other_key = self.create_key("Other user", client=other_client)
        self.assertEqual(other_key.status_code, 201, other_key.text)
        other_token = other_key.json["key"]["secret"]
        self.assertEqual(client.get(f"/api/v1/jobs/{job_id}", headers=self.bearer(other_token)).status_code, 404)
        self.assertEqual(client.get(f"/api/v1/jobs/{job_id}/download", headers=self.bearer(other_token)).status_code, 404)
        self.assertEqual(client.post(f"/api/v1/jobs/{job_id}/purge", headers=self.bearer(other_token)).status_code, 404)

        # Scope enforcement on purge: a read-only key is rejected.
        read_only = self.create_key("Read only purge test", ["jobs:read"]).json["key"]
        denied = client.post(f"/api/v1/jobs/{job_id}/purge", headers=self.bearer(read_only["secret"]))
        self.assertEqual(denied.status_code, 403)
        self.assertIn("files:purge", denied.json["error"])

        purged = client.post(f"/api/v1/jobs/{job_id}/purge", headers=self.bearer(token))
        self.assertEqual(purged.status_code, 200, purged.text)
        self.assertTrue(purged.json["purged"])
        job_dir = Path(self.app.config["UPLOAD_ROOT"]) / job_id
        self.assertFalse(job_dir.exists())
        after = client.get(f"/api/v1/jobs/{job_id}", headers=self.bearer(token)).json
        self.assertTrue(after["purged"])
        self.assertFalse(after["can_download"])
        self.assertIsNone(after["download_url"])
        self.assertIn("deleted", after["message"].lower())
        self.assertEqual(client.get(f"/api/v1/jobs/{job_id}/download", headers=self.bearer(token)).status_code, 404)

    def test_plan_enforcement_gates_developer_studio(self) -> None:
        demo_client = self.login_client("demo@fileora.app", "demo12345")
        self.app.config["PLAN_ENFORCEMENT"] = True
        try:
            denied = demo_client.get("/api/developer/keys")
            self.assertEqual(denied.status_code, 403, denied.text)
            self.assertEqual(denied.json["requiredTier"], "PRO_10")
            self.assertEqual(
                demo_client.post(
                    "/api/developer/keys",
                    json={"name": "Should fail"},
                    headers={"X-CSRF-Token": self.csrf(demo_client)},
                ).status_code,
                403,
            )
            # Admins resolve to PRO_10 and keep access.
            self.assertEqual(self.client.get("/api/developer/keys").status_code, 200)
            self.assertEqual(self.create_key("Admin while enforced").status_code, 201)
        finally:
            self.app.config["PLAN_ENFORCEMENT"] = False

    def test_unverified_or_free_users_cannot_access_keys_even_when_enforcement_off(self) -> None:
        demo_client = self.login_client("demo@fileora.app", "demo12345")
        future = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(timespec="seconds")
        self.app.config["PLAN_ENFORCEMENT"] = False
        self.app.config["ENABLE_PAYMENTS"] = True
        try:
            denied = demo_client.get("/api/developer/keys")
            self.assertEqual(denied.status_code, 403, denied.text)
            denied_create = demo_client.post(
                "/api/developer/keys",
                json={"name": "Should fail"},
                headers={"X-CSRF-Token": self.csrf(demo_client)},
            )
            self.assertEqual(denied_create.status_code, 403, denied_create.text)

            # Self-assigned paid-looking fields without verification still fail.
            with self.app.app_context():
                conn = connect_db()
                try:
                    conn.execute(
                        "UPDATE users SET plan='Pro', plan_tier='PRO_10', "
                        "subscription_status='ACTIVE', subscription_verified=0, "
                        "subscription_source='CASHFREE', current_period_start=?, "
                        "current_period_end=?, pro_expires_at=? WHERE id=?",
                        (utcnow(), future, future, self.demo_id),
                    )
                    conn.commit()
                finally:
                    conn.close()
            self.assertEqual(demo_client.get("/api/developer/keys").status_code, 403)

            with self.app.app_context():
                conn = connect_db()
                try:
                    conn.execute(
                        "UPDATE users SET subscription_verified=1 WHERE id=?", (self.demo_id,)
                    )
                    conn.commit()
                finally:
                    conn.close()
            allowed = demo_client.get("/api/developer/keys")
            self.assertEqual(allowed.status_code, 200, allowed.text)
        finally:
            self.app.config["ENABLE_PAYMENTS"] = False
            self.app.config["PLAN_ENFORCEMENT"] = False
            with self.app.app_context():
                conn = connect_db()
                try:
                    conn.execute(
                        "UPDATE users SET plan='Free', plan_tier='FREE', pro_expires_at=NULL, "
                        "subscription_status='INACTIVE', subscription_verified=0, "
                        "subscription_source=NULL, current_period_start=NULL, "
                        "current_period_end=NULL, fake_subscription_detected=0 WHERE id=?",
                        (self.demo_id,),
                    )
                    conn.commit()
                finally:
                    conn.close()

    def test_api_key_denied_and_revoked_when_owner_downgrades_or_is_flagged(self) -> None:
        self.app.config["ENABLE_PAYMENTS"] = True
        self.app.config["PLAN_ENFORCEMENT"] = False
        future = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(timespec="seconds")
        try:
            other_client = self.login_client(self.other_email, self.other_password)
            created = self.create_key("Downgrade test", client=other_client)
            self.assertEqual(created.status_code, 201, created.text)
            token = created.json["key"]["secret"]
            anon = self.app.test_client()
            self.assertEqual(anon.get("/api/v1/tools", headers=self.bearer(token)).status_code, 200)

            with self.app.app_context():
                conn = connect_db()
                try:
                    conn.execute(
                        "UPDATE users SET subscription_status='CANCELED' WHERE id=?",
                        (self.other_id,),
                    )
                    conn.commit()
                finally:
                    conn.close()
            denied = anon.get("/api/v1/tools", headers=self.bearer(token))
            self.assertEqual(denied.status_code, 403, denied.text)
            with self.app.app_context():
                conn = connect_db()
                try:
                    row = query_one(
                        conn, "SELECT revoked_at,revoked_reason FROM api_keys WHERE id=?",
                        (created.json["key"]["id"],),
                    )
                    self.assertTrue(row["revoked_at"])
                    self.assertIn("subscription", row["revoked_reason"].lower())
                finally:
                    conn.close()

            # Restore the paid owner, issue a fresh key, then flag the subscription fake.
            with self.app.app_context():
                conn = connect_db()
                try:
                    conn.execute(
                        "UPDATE users SET subscription_status='ACTIVE', plan='Pro', "
                        "plan_tier='PRO_10', subscription_verified=1, "
                        "subscription_source='CASHFREE', current_period_end=?, "
                        "pro_expires_at=?, fake_subscription_detected=0 WHERE id=?",
                        (future, future, self.other_id),
                    )
                    conn.commit()
                finally:
                    conn.close()
            created2 = self.create_key("Fake flag test", client=other_client)
            self.assertEqual(created2.status_code, 201, created2.text)
            token2 = created2.json["key"]["secret"]
            with self.app.app_context():
                conn = connect_db()
                try:
                    conn.execute(
                        "UPDATE users SET fake_subscription_detected=1, subscription_verified=0 "
                        "WHERE id=?", (self.other_id,),
                    )
                    conn.commit()
                finally:
                    conn.close()
            denied_fake = anon.get("/api/v1/tools", headers=self.bearer(token2))
            self.assertEqual(denied_fake.status_code, 403, denied_fake.text)
            with self.app.app_context():
                conn = connect_db()
                try:
                    row = query_one(
                        conn, "SELECT revoked_at,revoked_reason FROM api_keys WHERE id=?",
                        (created2.json["key"]["id"],),
                    )
                    self.assertTrue(row["revoked_at"])
                    self.assertIn("fake", row["revoked_reason"].lower())
                finally:
                    conn.close()
        finally:
            self.app.config["ENABLE_PAYMENTS"] = False
            self.app.config["PLAN_ENFORCEMENT"] = False
            with self.app.app_context():
                conn = connect_db()
                try:
                    conn.execute(
                        "UPDATE users SET plan='Pro', plan_tier='PRO_10', "
                        "subscription_status='ACTIVE', subscription_verified=1, "
                        "subscription_source='CASHFREE', fake_subscription_detected=0, "
                        "current_period_end=?, pro_expires_at=? WHERE id=?",
                        (future, future, self.other_id),
                    )
                    conn.commit()
                finally:
                    conn.close()

    def test_bearer_rate_limit_returns_429_and_retry_after(self) -> None:
        token = self.create_key("Rate limited", ["jobs:read"]).json["key"]["secret"]
        client = self.app.test_client()
        self.app.config["TESTING"] = True
        self.app.config["FORCE_RATE_LIMITS"] = True
        self.app.config["API_KEY_RATE_LIMIT"] = 2
        self.app.config["API_KEY_RATE_WINDOW"] = 60
        reset_rate_limits()
        try:
            self.assertEqual(client.get("/api/v1/tools", headers=self.bearer(token)).status_code, 200)
            self.assertEqual(client.get("/api/v1/tools", headers=self.bearer(token)).status_code, 200)
            limited = client.get("/api/v1/tools", headers=self.bearer(token))
            self.assertEqual(limited.status_code, 429, limited.text)
            self.assertGreater(int(limited.headers.get("Retry-After", "0")), 0)
            self.assertEqual(limited.headers.get("X-RateLimit-Limit"), "2")
        finally:
            self.app.config["FORCE_RATE_LIMITS"] = False
            self.app.config["API_KEY_RATE_LIMIT"] = 120
            reset_rate_limits()

    def test_native_mobile_bearer_can_use_developer_studio(self) -> None:
        mobile = self.app.test_client()
        login = mobile.post(
            "/api/mobile/auth/login",
            json={"email": "admin@fileora.app", "password": "admin12345", "deviceName": "Unit test"},
        )
        self.assertEqual(login.status_code, 200, login.text)
        access = login.json["accessToken"]
        headers = self.bearer(access)
        overview = mobile.get("/api/developer/keys", headers=headers)
        self.assertEqual(overview.status_code, 200, overview.text)
        created = mobile.post(
            "/api/developer/keys",
            json={"name": "Native key", "scopes": ["jobs:read"]},
            headers=headers,
        )
        self.assertEqual(created.status_code, 201, created.text)
        self.assertTrue(created.json["key"]["secret"].startswith("ftp_live_"))
        # Clean up the mobile session row created by the login.
        refresh = login.json.get("refreshToken")
        if refresh:
            mobile.post("/api/mobile/auth/logout", json={"refreshToken": refresh}, headers=headers)


if __name__ == "__main__":
    unittest.main()
