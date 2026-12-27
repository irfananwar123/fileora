"""Phase 2: structured JSON logs, request/user correlation and redaction."""

from __future__ import annotations

import io
import json
import logging
import os
import re
import sys
import tempfile
import unittest
import uuid
from contextlib import redirect_stderr
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, utcnow  # noqa: E402
from fileora.logging_config import (  # noqa: E402
    JsonLogFormatter,
    redact_text,
    register_config_secrets,
    set_request_context,
)
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402

APP_SECRET = "logging-test-secret-0123456789abcdef"
DB_PASSWORD = "DbSecretPass98765"
PROBE_SECRET = "hunter2-probe-password"
BEARER_TOKEN = "eyJhbGciOiJIUzI1NiJ9.probe-payload.signature"
BASIC_TOKEN = "dXNlcjpwYXNzd29yZA=="
EXCEPTION_SECRET = "inside-exception-secret"


class StructuredLoggingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-logs-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = APP_SECRET
            LOG_LEVEL = "INFO"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = ""
            DB_POOL_MIN = 1
            DB_POOL_MAX = 2
            DB_POOL_TIMEOUT = 1
            PROXY_COUNT = 0
            JOB_WORKERS = 1
            JOB_POLL_SECONDS = 0.2
            AUTH_FAILURE_DELAY_MS = 0

        cls.app = create_app(TestConfig)

        @cls.app.get("/_log_probe")
        def _log_probe():
            cls.app.logger.info(
                "probe password=%s bearer=%s config=%s",
                PROBE_SECRET,
                BEARER_TOKEN,
                cls.app.config["SECRET_KEY"],
            )
            try:
                raise RuntimeError(f"probe failure password={EXCEPTION_SECRET}")
            except RuntimeError:
                cls.app.logger.exception("probe exception with token=%s", PROBE_SECRET)
            return {"ok": True}

        @cls.app.get("/_log_boom")
        def _log_boom():
            return {"error": "boom"}, 500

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
        self.email = f"logs-{uuid.uuid4().hex[:10]}@fileora.test"
        self.user_id = uuid.uuid4().hex
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
                    (self.user_id, "Log Tester", self.email, hash_password(self.password), "user", "Free", utcnow()),
                )
                conn.commit()
            finally:
                conn.close()

    def capture(self, callback):
        buffer = io.StringIO()
        with redirect_stderr(buffer):
            result = callback()
        entries = []
        raw = buffer.getvalue()
        for line in raw.splitlines():
            if not line.strip():
                continue
            try:
                parsed = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(parsed, dict) and "timestamp" in parsed:
                entries.append(parsed)
        return result, entries, raw

    def access_entry(self, entries, request_id: str) -> dict:
        matches = [
            entry for entry in entries
            if entry.get("logger") == "fileora.access" and entry.get("request_id") == request_id
        ]
        self.assertEqual(len(matches), 1, entries)
        return matches[0]

    # --- wire format ------------------------------------------------------
    def test_access_log_has_required_correlation_fields_and_response_header(self):
        request_id = f"test-req-{uuid.uuid4().hex[:12]}"
        response, entries, _raw = self.capture(lambda: self.client.get("/health", headers={"X-Request-ID": request_id}))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers.get("X-Request-ID"), request_id)

        entry = self.access_entry(entries, request_id)
        self.assertEqual(entry["level"], "INFO")
        self.assertEqual(entry["message"], "request completed")
        self.assertRegex(entry["timestamp"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")
        self.assertEqual(entry["logger"], "fileora.access")
        self.assertIsNone(entry["user_id"])
        self.assertEqual(entry["http"]["method"], "GET")
        self.assertEqual(entry["http"]["path"], "/health")
        self.assertEqual(entry["http"]["status"], 200)
        self.assertIsInstance(entry["http"]["duration_ms"], (int, float))
        self.assertGreaterEqual(entry["http"]["duration_ms"], 0)
        # Query strings/headers must not leak into access logs.
        self.assertNotIn("X-Request-ID", json.dumps(entry))

    def test_invalid_incoming_request_id_is_replaced(self):
        injected = "bad id! invalid"
        response, entries, raw = self.capture(
            lambda: self.client.get("/health", headers={"X-Request-ID": injected})
        )
        self.assertEqual(response.status_code, 200)
        generated = response.headers.get("X-Request-ID")
        self.assertRegex(generated, r"^[0-9a-f]{32}$")
        self.assertNotIn("bad id", raw)
        self.assertEqual(self.access_entry(entries, generated)["request_id"], generated)
        # A new request never reuses the previous generated ID.
        second, entries2, _ = self.capture(lambda: self.client.get("/health"))
        self.assertNotEqual(second.headers.get("X-Request-ID"), generated)

    def test_authenticated_request_logs_user_id(self):
        with self.client.session_transaction() as session:
            session["uid"] = self.user_id
            session.permanent = True
        request_id = f"user-req-{uuid.uuid4().hex[:12]}"
        response, entries, _raw = self.capture(
            lambda: self.client.get("/api/me", headers={"X-Request-ID": request_id})
        )
        self.assertEqual(response.status_code, 200)
        entry = self.access_entry(entries, request_id)
        self.assertEqual(entry["user_id"], self.user_id)
        self.assertEqual(entry["http"]["status"], 200)
        self.assertEqual(entry["http"]["path"], "/api/me")

    def test_login_and_request_logs_never_contain_password_or_email_body(self):
        page = self.client.get("/login")
        match = re.search(r'name="csrf-token" content="([^"]+)"', page.text)
        self.assertIsNotNone(match)
        buffer = io.StringIO()
        with redirect_stderr(buffer):
            response = self.client.post(
                "/login",
                data={"csrf_token": match.group(1), "email": self.email, "password": self.password},
            )
        self.assertEqual(response.status_code, 302)
        raw = buffer.getvalue()
        self.assertNotIn(self.password, raw)
        self.assertNotIn(self.email, raw)
        entries = [json.loads(line) for line in raw.splitlines() if line.strip().startswith("{")]
        access = [e for e in entries if e.get("logger") == "fileora.access"]
        self.assertEqual(len(access), 1)
        self.assertEqual(access[0]["http"]["path"], "/login")
        self.assertEqual(access[0]["http"]["status"], 302)
        # login_user rotates the session; the access log attributes it to that user.
        self.assertEqual(access[0]["user_id"], self.user_id)

    # --- redaction --------------------------------------------------------
    def test_messages_exceptions_and_secret_shapes_are_redacted(self):
        register_config_secrets({"DATABASE_URL": f"postgresql://fileora:{DB_PASSWORD}@db.example.test/app"})
        request_id = f"probe-{uuid.uuid4().hex[:12]}"
        response, entries, raw = self.capture(
            lambda: self.client.get("/_log_probe", headers={"X-Request-ID": request_id})
        )
        self.assertEqual(response.status_code, 200)
        for secret in (PROBE_SECRET, BEARER_TOKEN, APP_SECRET, EXCEPTION_SECRET, DB_PASSWORD):
            self.assertNotIn(secret, raw, f"leaked {secret!r} in logs: {raw}")
        self.assertIn("[REDACTED]", raw)

        matching = [entry for entry in entries if entry.get("request_id") == request_id]
        info = next(e for e in matching if e["logger"] == "fileora" and e["level"] == "INFO")
        self.assertIn("password=[REDACTED]", info["message"])
        self.assertIn("bearer=[REDACTED]", info["message"])
        self.assertNotIn(APP_SECRET, info["message"])

        error = next(e for e in matching if e["level"] == "ERROR")
        self.assertIn("exception", error)
        self.assertIn("Traceback", error["exception"])
        self.assertIn("password=[REDACTED]", error["exception"])
        self.assertNotIn(EXCEPTION_SECRET, error["exception"])

        access = self.access_entry(entries, request_id)
        self.assertEqual(access["user_id"], None)
        self.assertEqual(access["level"], "INFO")

    def test_redact_text_handles_credentials_and_extra_fields(self):
        register_config_secrets({"SECRET_KEY": "configured-secret-value-12345"})
        sample = (
            "password=hunter2 passwd: hunter3 pwd=hunter4 token=tok123 "
            "api_key=key123 apikey=key456 x-api-key: key789 "
            "client_secret=cs123 Authorization: Basic dXNlcjpwYXNz "
            "Authorization: Bearer abc.def.ghi "
            "postgresql://user:urlpass@db.local/name?token=querysecret&x=1 "
            "configured-secret-value-12345 cookie: session=abc123"
        )
        cleaned = redact_text(sample)
        for leaked in (
            "hunter2", "hunter3", "hunter4", "tok123", "key123", "key456", "key789",
            "cs123", "dXNlcjpwYXNz", "abc.def.ghi", "urlpass", "querysecret",
            "configured-secret-value-12345", "session=abc123",
        ):
            self.assertNotIn(leaked, cleaned)
        self.assertIn("[REDACTED]", cleaned)
        # Harmless words and status URLs stay readable.
        self.assertIn("x=1", cleaned)
        self.assertEqual(redact_text("password changed for user 42"), "password changed for user 42")

        formatter = JsonLogFormatter()
        record = logging.LogRecord(
            "fileora.extra", logging.WARNING, __file__, 1, "extra field probe",
            (), None,
        )
        record.request_headers = {"Authorization": f"Bearer {BEARER_TOKEN}"}
        set_request_context("fmt-req-12345", "user-123")
        try:
            payload = json.loads(formatter.format(record))
        finally:
            set_request_context(None, None)
        self.assertEqual(payload["timestamp"][-1], "Z")
        self.assertEqual(payload["level"], "WARNING")
        self.assertEqual(payload["request_id"], "fmt-req-12345")
        self.assertEqual(payload["user_id"], "user-123")
        self.assertNotIn(BEARER_TOKEN, json.dumps(payload))
        self.assertEqual(payload["request_headers"]["Authorization"], "Bearer [REDACTED]")

    def test_background_logs_have_null_correlation_fields(self):
        formatter = JsonLogFormatter()
        record = logging.LogRecord("fileora.jobs", logging.INFO, __file__, 1, "worker tick", (), None)
        set_request_context(None, None)
        payload = json.loads(formatter.format(record))
        self.assertIsNone(payload["request_id"])
        self.assertIsNone(payload["user_id"])
        self.assertEqual(payload["logger"], "fileora.jobs")
        self.assertEqual(payload["message"], "worker tick")

    def test_only_one_json_handler_is_installed_across_app_factories(self):
        handlers = [
            handler for handler in logging.getLogger().handlers
            if getattr(handler, "_fileora_json_handler", False)
        ]
        self.assertEqual(len(handlers), 1)
        self.assertIsInstance(handlers[0].formatter, JsonLogFormatter)

    def test_500_response_logs_at_error_level_and_keeps_request_id(self):
        request_id = f"err-{uuid.uuid4().hex[:12]}"
        response, entries, _raw = self.capture(
            lambda: self.client.get("/_log_boom", headers={"X-Request-ID": request_id})
        )
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.headers.get("X-Request-ID"), request_id)
        entry = self.access_entry(entries, request_id)
        self.assertEqual(entry["level"], "ERROR")
        self.assertEqual(entry["http"]["status"], 500)


if __name__ == "__main__":
    unittest.main()
