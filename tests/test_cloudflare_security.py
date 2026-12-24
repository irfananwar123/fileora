"""Cloudflare proxy security regressions: signed client IP and private downloads."""

from __future__ import annotations

import re
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path

from werkzeug.datastructures import Headers
from werkzeug.security import generate_password_hash

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.client_ip import (  # noqa: E402
    CLIENT_IP_HEADER,
    CLIENT_IP_SIGNATURE_HEADER,
    CLIENT_IP_TIMESTAMP_HEADER,
    client_ip_signature,
    verify_signed_client_ip,
)
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402


class CloudflareProxySecurityTests(unittest.TestCase):
    PROXY_SECRET = "cloudflare-test-proxy-secret-0123456789abcdef"

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-cloudflare-security-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "cloudflare-security-test-secret-0123456789"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = ""
            PROXY_COUNT = 0
            JOB_WORKERS = 1
            JOB_POLL_SECONDS = 0.2
            AUTH_FAILURE_DELAY_MS = 0
            CLOUDFLARE_PROXY_SECRET = cls.PROXY_SECRET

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
                "CLOUDFLARE_PROXY_SECRET",
                "CLOUDFLARE_CLIENT_IP_MAX_AGE_SECONDS",
                "API_RATE_LIMIT",
                "API_RATE_WINDOW",
                "FORCE_RATE_LIMITS",
            )
        }
        self.email = f"cf-{uuid.uuid4().hex[:10]}@fileora.test"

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

    def create_user(self, *, plan: str = "Free") -> str:
        user_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                user_id,
                "Cloudflare Tester",
                self.email,
                generate_password_hash(self.password),
                "user",
                plan,
                utcnow(),
            ),
        )
        return user_id

    def login(self, client=None):
        client = client or self.client
        page = client.get("/login")
        token = re.search(
            r'name="csrf-token" content="([^"]+)"', page.text
        ).group(1)
        response = client.post(
            "/login",
            data={
                "csrf_token": token,
                "email": self.email,
                "password": self.password,
            },
        )
        self.assertEqual(response.status_code, 302, response.text)

    @staticmethod
    def signed_headers(
        ip: str,
        *,
        secret: str = PROXY_SECRET,
        timestamp: int | str | None = None,
        signature: str | None = None,
    ):
        stamp = str(int(time.time()) if timestamp is None else timestamp)
        sig = signature if signature is not None else client_ip_signature(secret, stamp, ip)
        return {
            CLIENT_IP_HEADER: ip,
            CLIENT_IP_TIMESTAMP_HEADER: stamp,
            CLIENT_IP_SIGNATURE_HEADER: sig,
        }

    def test_signed_client_ip_helper_rejects_invalid_and_expired_headers(self):
        now = 1_800_000_000
        valid = self.signed_headers("203.0.113.10", timestamp=now)
        self.assertEqual(
            verify_signed_client_ip(Headers(valid), self.PROXY_SECRET, now=now),
            "203.0.113.10",
        )

        cases = []
        wrong_secret = self.signed_headers("203.0.113.10", timestamp=now, secret="x" * 48)
        cases.append(("wrong secret", wrong_secret, now))
        tampered = self.signed_headers("203.0.113.10", timestamp=now)
        tampered[CLIENT_IP_SIGNATURE_HEADER] = "0" * 64
        cases.append(("tampered signature", tampered, now))
        expired = self.signed_headers("203.0.113.10", timestamp=now)
        cases.append(("expired timestamp", expired, now + 121))
        future = self.signed_headers("203.0.113.10", timestamp=now + 31)
        cases.append(("far-future timestamp", future, now))
        changed_ip = self.signed_headers("203.0.113.10", timestamp=now)
        changed_ip[CLIENT_IP_HEADER] = "203.0.113.11"
        cases.append(("changed IP", changed_ip, now))
        missing_timestamp = self.signed_headers("203.0.113.10", timestamp=now)
        missing_timestamp.pop(CLIENT_IP_TIMESTAMP_HEADER)
        cases.append(("missing timestamp", missing_timestamp, now))
        missing_signature = self.signed_headers("203.0.113.10", timestamp=now)
        missing_signature.pop(CLIENT_IP_SIGNATURE_HEADER)
        cases.append(("missing signature", missing_signature, now))
        invalid_ip = self.signed_headers("999.1.1.1", timestamp=now)
        cases.append(("invalid IP", invalid_ip, now))

        for label, headers, check_now in cases:
            with self.subTest(label=label):
                self.assertIsNone(
                    verify_signed_client_ip(Headers(headers), self.PROXY_SECRET, now=check_now)
                )
        self.assertIsNone(
            verify_signed_client_ip(Headers(valid), "too-short-secret", now=now)
        )
        self.assertIsNone(
            verify_signed_client_ip(
                Headers(valid), "y" * 48, now=now
            )
        )

    def test_valid_signed_client_ip_is_used_for_per_ip_rate_limits(self):
        self.app.config["FORCE_RATE_LIMITS"] = True
        self.app.config["API_RATE_LIMIT"] = 1
        self.app.config["API_RATE_WINDOW"] = 60
        reset_rate_limits()
        client = self.app.test_client()

        first_ip = self.signed_headers("203.0.113.20")
        first = client.get("/api/session", headers=first_ip)
        self.assertEqual(first.status_code, 200)
        second = client.get("/api/session", headers=first_ip)
        self.assertEqual(second.status_code, 429)
        self.assertIn("Retry-After", second.headers)

        other_ip = self.signed_headers("203.0.113.21")
        third = client.get("/api/session", headers=other_ip)
        self.assertEqual(third.status_code, 200)

    def test_spoofed_or_invalid_client_ip_headers_are_ignored(self):
        self.app.config["FORCE_RATE_LIMITS"] = True
        self.app.config["API_RATE_LIMIT"] = 1
        self.app.config["API_RATE_WINDOW"] = 60
        reset_rate_limits()
        client = self.app.test_client()

        spoiled_a = self.signed_headers("198.51.100.1", signature="0" * 64)
        spoiled_a["X-Forwarded-For"] = "198.51.100.1"
        first = client.get("/api/session", headers=spoiled_a)
        self.assertEqual(first.status_code, 200)

        # A different spoofed IP must not get a fresh bucket: the invalid
        # signatures were ignored and both requests used the same real peer IP.
        spoiled_b = self.signed_headers("198.51.100.2", signature="f" * 64)
        spoiled_b["X-Forwarded-For"] = "198.51.100.2"
        second = client.get("/api/session", headers=spoiled_b)
        self.assertEqual(second.status_code, 429)

    def test_private_job_download_is_private_no_store_and_still_owner_only(self):
        user_id = self.create_user()
        self.login()
        job_id = uuid.uuid4().hex
        output_dir = Path(self.app.config["UPLOAD_ROOT"]) / "results"
        output_dir.mkdir(parents=True, exist_ok=True)
        output_path = output_dir / f"{job_id}.pdf"
        output_path.write_bytes(b"%PDF-1.4\n% private output\n")
        now = utcnow()
        self.db_execute(
            "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,"
            "output_name,output_path,output_bytes,progress,message,options,created_at,completed_at,heartbeat_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                job_id,
                user_id,
                "merge-pdf",
                "COMPLETED",
                '["source.pdf"]',
                1,
                16,
                "merged.pdf",
                str(output_path),
                29,
                100,
                "Completed.",
                "{}",
                now,
                now,
                now,
            ),
        )

        response = self.client.get(f"/api/jobs/{job_id}/download")
        try:
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.data.startswith(b"%PDF"))
            self.assertEqual(
                response.headers.get("Cache-Control"), "private, no-store, max-age=0"
            )
            self.assertEqual(response.headers.get("Pragma"), "no-cache")
            self.assertNotIn("ETag", response.headers)
            self.assertNotIn("Last-Modified", response.headers)
            self.assertEqual(response.headers.get("X-Content-Type-Options"), "nosniff")
        finally:
            response.close()

        anonymous = self.app.test_client().get(f"/api/jobs/{job_id}/download")
        self.assertEqual(anonymous.status_code, 401)
        self.assertEqual(
            anonymous.headers.get("Cache-Control"), "no-store"
        )

        other_email = f"other-{uuid.uuid4().hex[:8]}@fileora.test"
        other_id = uuid.uuid4().hex
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                other_id,
                "Other Tester",
                other_email,
                generate_password_hash(self.password),
                "user",
                "Free",
                utcnow(),
            ),
        )
        other_client = self.app.test_client()
        page = other_client.get("/login")
        token = re.search(r'name="csrf-token" content="([^"]+)"', page.text).group(1)
        other_login = other_client.post(
            "/login",
            data={
                "csrf_token": token,
                "email": other_email,
                "password": self.password,
            },
        )
        self.assertEqual(other_login.status_code, 302)
        other_download = other_client.get(f"/api/jobs/{job_id}/download")
        self.assertEqual(other_download.status_code, 404)
        other_download.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
