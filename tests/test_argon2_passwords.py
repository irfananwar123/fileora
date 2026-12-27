"""Phase 1: Argon2id password hashing with lazy migration of legacy hashes."""

from __future__ import annotations

import os
import re
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

from werkzeug.security import generate_password_hash

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import (  # noqa: E402
    check_stored_password,
    hash_password,
    password_needs_rehash,
    verify_password,
)


class Argon2PasswordTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-argon2-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "argon2-test-secret"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = os.environ.get("FILEORA_TEST_DATABASE_URL", "").strip()
            DB_POOL_MIN = 1
            DB_POOL_MAX = 2
            DB_POOL_TIMEOUT = 1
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
        self.password = "StrongPass123!"
        self.email = f"argon2-{uuid.uuid4().hex[:10]}@fileora.test"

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

    def create_legacy_user(self, email: str | None = None) -> tuple[str, str]:
        user_id = uuid.uuid4().hex
        user_email = email or self.email
        legacy_hash = generate_password_hash(self.password)  # Werkzeug scrypt
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            (user_id, "Legacy User", user_email, legacy_hash, "user", "Free", utcnow()),
        )
        return user_id, legacy_hash

    def csrf(self) -> str:
        page = self.client.get("/login")
        match = re.search(r'name="csrf-token" content="([^"]+)"', page.text)
        self.assertIsNotNone(match, "CSRF meta tag missing on /login")
        return match.group(1)

    def test_new_hashes_are_argon2id_and_verify(self):
        stored = hash_password(self.password)
        self.assertTrue(stored.startswith("$argon2id$"))
        self.assertFalse(stored == self.password)
        self.assertTrue(verify_password({"password_hash": stored}, self.password))
        self.assertFalse(verify_password({"password_hash": stored}, "wrong-password"))
        self.assertFalse(password_needs_rehash(stored))
        self.assertTrue(check_stored_password(stored, self.password))
        self.assertFalse(check_stored_password("not-a-hash", self.password))
        self.assertFalse(check_stored_password("", self.password))

    def test_legacy_werkzeug_hash_still_verifies(self):
        _, legacy_hash = self.create_legacy_user()
        self.assertFalse(legacy_hash.startswith("$argon2id$"))
        self.assertTrue(check_stored_password(legacy_hash, self.password))
        self.assertTrue(password_needs_rehash(legacy_hash))
        self.assertTrue(verify_password({"password_hash": legacy_hash}, self.password))
        self.assertFalse(verify_password({"password_hash": legacy_hash}, "wrong-password"))

    def test_web_login_upgrades_legacy_hash_to_argon2id(self):
        user_id, legacy_hash = self.create_legacy_user()
        token = self.csrf()
        response = self.client.post(
            "/login",
            data={"csrf_token": token, "email": self.email, "password": self.password},
        )
        self.assertEqual(response.status_code, 302)
        row = self.db_one("SELECT password_hash FROM users WHERE id=?", (user_id,))
        self.assertTrue(row["password_hash"].startswith("$argon2id$"))
        self.assertNotEqual(row["password_hash"], legacy_hash)
        self.assertTrue(check_stored_password(row["password_hash"], self.password))

    def test_failed_login_leaves_legacy_hash_unchanged(self):
        user_id, legacy_hash = self.create_legacy_user()
        token = self.csrf()
        response = self.client.post(
            "/login",
            data={"csrf_token": token, "email": self.email, "password": "WrongPass123!"},
        )
        self.assertEqual(response.status_code, 401)
        row = self.db_one("SELECT password_hash FROM users WHERE id=?", (user_id,))
        self.assertEqual(row["password_hash"], legacy_hash)

    def test_mobile_login_upgrades_legacy_hash_to_argon2id(self):
        user_id, legacy_hash = self.create_legacy_user()
        response = self.client.post(
            "/api/mobile/auth/login",
            json={"email": self.email, "password": self.password},
        )
        self.assertEqual(response.status_code, 200)
        row = self.db_one("SELECT password_hash FROM users WHERE id=?", (user_id,))
        self.assertTrue(row["password_hash"].startswith("$argon2id$"))
        self.assertNotEqual(row["password_hash"], legacy_hash)
        self.assertTrue(check_stored_password(row["password_hash"], self.password))


if __name__ == "__main__":
    unittest.main()
