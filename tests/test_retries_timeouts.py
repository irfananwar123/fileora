"""Phase 2: timeouts, safe retries/backoff for provider calls and worker jobs."""

from __future__ import annotations

import io
import json
import sqlite3
import sys
import tempfile
import time
import unittest
import urllib.error
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from flask import Flask

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import billing, create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, ensure_schema_upgrades, get_db, query_one, utcnow  # noqa: E402
from fileora.jobs import JobManager  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.resilience import future_utc_iso, parse_retry_after, retry_delay  # noqa: E402


class FakeResponse:
    def __init__(self, payload: dict, status: int = 200):
        self._body = json.dumps(payload).encode("utf-8")
        self.status = status

    def read(self) -> bytes:
        return self._body

    def getcode(self):
        return self.status

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False


def http_error(code: int, url: str = "https://sandbox.cashfree.com/pg/orders/fileora_test",
               body: bytes = b'{"message":"provider error"}', headers: dict | None = None):
    return urllib.error.HTTPError(url, code, f"HTTP {code}", headers or {}, io.BytesIO(body))


class ResilienceHelperTests(unittest.TestCase):
    def test_retry_delay_is_exponential_bounded_and_jittered(self):
        low = lambda _a, _b: 0.0  # noqa: E731
        high = lambda _a, _b: 0.5  # noqa: E731
        self.assertEqual(retry_delay(1, base_seconds=1.0, max_seconds=10.0, rng=low), 0.5)
        self.assertEqual(retry_delay(1, base_seconds=1.0, max_seconds=10.0, rng=high), 1.0)
        self.assertEqual(retry_delay(2, base_seconds=1.0, max_seconds=10.0, rng=low), 1.0)
        self.assertEqual(retry_delay(2, base_seconds=1.0, max_seconds=10.0, rng=high), 2.0)
        self.assertEqual(retry_delay(3, base_seconds=1.0, max_seconds=10.0, rng=high), 4.0)
        self.assertEqual(retry_delay(10, base_seconds=1.0, max_seconds=10.0, rng=high), 10.0)
        self.assertEqual(retry_delay(4, base_seconds=1.0, max_seconds=3.0, rng=high), 3.0)
        self.assertEqual(retry_delay(1, base_seconds=0.0, max_seconds=10.0, rng=high), 0.0)
        self.assertEqual(retry_delay(1, base_seconds=1.0, max_seconds=0.0, rng=high), 0.0)

    def test_retry_after_parsing(self):
        self.assertEqual(parse_retry_after("2"), 2.0)
        self.assertEqual(parse_retry_after(" 1.5 "), 1.5)
        self.assertEqual(parse_retry_after("999999999"), 86400.0)
        self.assertIsNone(parse_retry_after(None))
        self.assertIsNone(parse_retry_after(""))
        self.assertIsNone(parse_retry_after("not-a-date"))
        future = datetime.now(timezone.utc) + timedelta(seconds=20)
        parsed = parse_retry_after(future.strftime("%a, %d %b %Y %H:%M:%S GMT"))
        self.assertIsNotNone(parsed)
        self.assertGreater(parsed, 5.0)
        self.assertLessEqual(parsed, 25.0)
        past = datetime.now(timezone.utc) - timedelta(seconds=20)
        self.assertEqual(parse_retry_after(past.strftime("%a, %d %b %Y %H:%M:%S GMT")), 0.0)

    def test_future_utc_iso_is_parseable_and_in_the_future(self):
        stamp = future_utc_iso(2.5)
        parsed = datetime.fromisoformat(stamp)
        self.assertEqual(parsed.tzinfo, timezone.utc)
        self.assertRegex(stamp, r"\.\d{3}\+00:00$")
        remaining = (parsed - datetime.now(timezone.utc)).total_seconds()
        self.assertGreater(remaining, 1.0)
        self.assertLess(remaining, 4.0)


class BillingHttpResilienceTests(unittest.TestCase):
    def test_timeout_is_always_passed_to_urlopen(self):
        with patch("fileora.billing.urllib.request.urlopen", return_value=FakeResponse({"ok": True})) as mocked:
            result = billing._request_json(
                "GET", "https://sandbox.cashfree.com/pg/orders/fileora_x",
                headers={"x-client-secret": "secret"}, timeout=3.5, max_retries=0,
            )
        self.assertEqual(result, {"ok": True})
        self.assertEqual(mocked.call_args.kwargs["timeout"], 3.5)

    def test_get_retries_transient_http_and_network_errors_with_backoff(self):
        url = "https://sandbox.cashfree.com/pg/orders/fileora_retry"
        side_effects = [
            http_error(503, url, b'{"message":"busy"}'),
            urllib.error.URLError("temporary network failure"),
            FakeResponse({"order_status": "PAID"}),
        ]
        with patch("fileora.billing.urllib.request.urlopen", side_effect=side_effects) as mocked, \
             patch("fileora.billing.time.sleep") as slept:
            result = billing._request_json(
                "GET", url, headers={"x-client-secret": "provider-secret-value"},
                timeout=4, max_retries=2, retry_base_seconds=1.0, retry_max_seconds=10.0,
            )
        self.assertEqual(result, {"order_status": "PAID"})
        self.assertEqual(mocked.call_count, 3)
        self.assertEqual(slept.call_count, 2)
        first, second = [call.args[0] for call in slept.call_args_list]
        self.assertGreaterEqual(first, 0.5)
        self.assertLessEqual(first, 1.0)
        self.assertGreaterEqual(second, 1.0)
        self.assertLessEqual(second, 2.0)

    def test_get_does_not_retry_non_transient_client_errors(self):
        url = "https://sandbox.cashfree.com/pg/orders/fileora_x"
        with patch("fileora.billing.urllib.request.urlopen", side_effect=http_error(400, url)) as mocked, \
             patch("fileora.billing.time.sleep") as slept:
            with self.assertRaises(billing.CashfreeError) as caught:
                billing._request_json(
                    "GET", url, headers={}, max_retries=3,
                    retry_base_seconds=1.0, retry_max_seconds=10.0,
                )
        self.assertEqual(caught.exception.status, 502)
        self.assertEqual(mocked.call_count, 1)
        slept.assert_not_called()

    def test_get_retries_stop_at_configured_attempt_limit(self):
        url = "https://sandbox.cashfree.com/pg/orders/fileora_x"
        with patch("fileora.billing.urllib.request.urlopen", side_effect=urllib.error.URLError("offline")) as mocked, \
             patch("fileora.billing.time.sleep") as slept:
            with self.assertRaises(billing.CashfreeError) as caught:
                billing._request_json(
                    "GET", url, headers={}, max_retries=2,
                    retry_base_seconds=0.1, retry_max_seconds=1.0,
                )
        self.assertEqual(caught.exception.status, 503)
        self.assertEqual(mocked.call_count, 3)
        self.assertEqual(slept.call_count, 2)

    def test_provider_retry_after_is_honoured_or_stops_long_waits(self):
        url = "https://sandbox.cashfree.com/pg/orders/fileora_x"
        with patch(
            "fileora.billing.urllib.request.urlopen",
            side_effect=[http_error(429, url, headers={"Retry-After": "3"}), FakeResponse({"ok": True})],
        ) as mocked, patch("fileora.billing.time.sleep") as slept:
            result = billing._request_json(
                "GET", url, headers={}, max_retries=1,
                retry_base_seconds=0.1, retry_max_seconds=5.0,
            )
        self.assertEqual(result, {"ok": True})
        self.assertEqual(mocked.call_count, 2)
        self.assertGreaterEqual(slept.call_args.args[0], 3.0)

        with patch(
            "fileora.billing.urllib.request.urlopen",
            side_effect=http_error(429, url, headers={"Retry-After": "60"}),
        ) as mocked, patch("fileora.billing.time.sleep") as slept:
            with self.assertRaises(billing.CashfreeError):
                billing._request_json(
                    "GET", url, headers={}, max_retries=3,
                    retry_base_seconds=0.1, retry_max_seconds=5.0,
                )
        self.assertEqual(mocked.call_count, 1)
        slept.assert_not_called()

    def test_post_is_never_retried_even_when_it_times_out(self):
        url = "https://sandbox.cashfree.com/pg/orders"
        for error in (
            urllib.error.URLError("timed out"),
            TimeoutError("socket timed out"),
            http_error(503, url),
        ):
            with self.subTest(error=type(error).__name__):
                with patch("fileora.billing.urllib.request.urlopen", side_effect=error) as mocked, \
                     patch("fileora.billing.time.sleep") as slept:
                    with self.assertRaises(billing.CashfreeError):
                        billing._request_json(
                            "POST", url, headers={}, payload={"order_id": "fileora_x"},
                            timeout=2, max_retries=3, retry_base_seconds=1.0, retry_max_seconds=10.0,
                        )
                self.assertEqual(mocked.call_count, 1)
                slept.assert_not_called()

    def test_fetch_uses_configured_timeout_and_retries_but_create_does_not(self):
        config = {
            "CASHFREE_ENV": "sandbox",
            "CASHFREE_APP_ID": "test-app",
            "CASHFREE_SECRET_KEY": "test-secret",
            "CASHFREE_API_VERSION": "2026-01-01",
            "CASHFREE_TIMEOUT_SECONDS": 7.5,
            "CASHFREE_MAX_RETRIES": 2,
            "CASHFREE_RETRY_BASE_SECONDS": 0.1,
            "CASHFREE_RETRY_MAX_SECONDS": 1.0,
            "CASHFREE_DEFAULT_CUSTOMER_PHONE": "9999999999",
        }
        url = "https://sandbox.cashfree.com/pg/orders/fileora_fetch"
        with patch(
            "fileora.billing.urllib.request.urlopen",
            side_effect=[http_error(502, url), FakeResponse({"order_status": "PAID"})],
        ) as mocked, patch("fileora.billing.time.sleep"):
            result = billing.fetch_cashfree_order(config, "fileora_fetch")
        self.assertEqual(result["order_status"], "PAID")
        self.assertEqual(mocked.call_count, 2)
        self.assertEqual(mocked.call_args.kwargs["timeout"], 7.5)

        with patch("fileora.billing.urllib.request.urlopen", side_effect=TimeoutError("timeout")) as mocked, \
             patch("fileora.billing.time.sleep") as slept:
            with self.assertRaises(billing.CashfreeError):
                billing.create_cashfree_order(
                    config,
                    order_id="fileora_create",
                    amount_paise=99900,
                    user={"id": "user-123", "name": "Test User", "email": "test@example.com"},
                    public_base_url="https://fileora.example",
                )
        self.assertEqual(mocked.call_count, 1)
        self.assertEqual(mocked.call_args.kwargs["timeout"], 7.5)
        slept.assert_not_called()

    def test_retry_logs_do_not_contain_provider_secrets(self):
        url = "https://sandbox.cashfree.com/pg/orders/fileora_secret?token=query-secret-value"
        with patch(
            "fileora.billing.urllib.request.urlopen",
            side_effect=[
                http_error(503, url, b'{"message":"bad password=body-secret-value"}'),
                FakeResponse({"ok": True}),
            ],
        ), patch("fileora.billing.time.sleep"), self.assertLogs("fileora.billing", level="WARNING") as logs:
            billing._request_json(
                "GET", url, headers={"x-client-secret": "provider-secret-value"},
                max_retries=1, retry_base_seconds=0.1, retry_max_seconds=1.0,
            )
        raw = "\n".join(logs.output)
        self.assertNotIn("query-secret-value", raw)
        self.assertNotIn("body-secret-value", raw)
        self.assertNotIn("provider-secret-value", raw)
        self.assertIn("retrying", raw)


class WorkerRetryBackoffTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-retry-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "retry-test-secret-0123456789abcdef"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = ""
            DB_POOL_MIN = 1
            DB_POOL_MAX = 2
            DB_POOL_TIMEOUT = 1
            PROXY_COUNT = 0
            # Keep startup fast; the manager is stopped below and driven directly.
            JOB_WORKERS = 1
            JOB_POLL_SECONDS = 0.2
            JOB_MAX_ATTEMPTS = 3
            JOB_RETRY_BASE_SECONDS = 0.25
            JOB_RETRY_MAX_SECONDS = 2.0
            AUTH_FAILURE_DELAY_MS = 0

        cls.app = create_app(TestConfig)
        cls.manager: JobManager = cls.app.extensions["job_manager"]
        cls.manager.stop()
        for thread in cls.manager.threads:
            thread.join(timeout=5)

    @classmethod
    def tearDownClass(cls):
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute("DELETE FROM jobs")
                conn.commit()
            finally:
                conn.close()
        self.owner_id = uuid.uuid4().hex
        self.email = f"retry-owner-{uuid.uuid4().hex[:8]}@fileora.test"
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
                    (self.owner_id, "Retry Owner", self.email, "hash", "user", "Free", utcnow()),
                )
                conn.commit()
            finally:
                conn.close()

    def insert_job(self, status: str, attempts: int, next_attempt_at: str | None = None) -> str:
        job_id = uuid.uuid4().hex
        now = utcnow()
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,"
                    "progress,message,options,created_at,started_at,heartbeat_at,attempts,next_attempt_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        job_id, self.owner_id, "resize-image", status, '["image.png"]', 1, 100,
                        35, "Processing files.", '{"width":"64"}', now,
                        now if status == "PROCESSING" else None, now, attempts, next_attempt_at,
                    ),
                )
                conn.commit()
            finally:
                conn.close()
        return job_id

    def row(self, job_id: str):
        with self.app.app_context():
            conn = connect_db()
            try:
                return dict(query_one(conn, "SELECT * FROM jobs WHERE id=?", (job_id,)))
            finally:
                conn.close()

    # --- durable delayed claim -------------------------------------------
    def test_claim_skips_jobs_until_next_attempt_at_then_clears_it(self):
        future = future_utc_iso(120)
        job_id = self.insert_job("QUEUED", attempts=1, next_attempt_at=future)
        with self.app.app_context():
            self.assertIsNone(self.manager._claim_next_job())
        row = self.row(job_id)
        self.assertEqual(row["status"], "QUEUED")
        self.assertEqual(row["attempts"], 1)
        self.assertEqual(row["next_attempt_at"], future)

        past = (datetime.now(timezone.utc) - timedelta(seconds=5)).isoformat(timespec="milliseconds")
        with self.app.app_context():
            conn = get_db()
            conn.execute("UPDATE jobs SET next_attempt_at=? WHERE id=?", (past, job_id))
            conn.commit()
        with self.app.app_context():
            claimed = self.manager._claim_next_job()
        self.assertEqual(claimed, job_id)
        row = self.row(job_id)
        self.assertEqual(row["status"], "VALIDATING")
        self.assertEqual(row["attempts"], 2)
        self.assertIsNone(row["next_attempt_at"])

    def test_delayed_job_is_claimed_automatically_once_due(self):
        # A very short delay via the real manager configuration; the worker is
        # stopped, so poll the claim method directly until the job is due.
        job_id = self.insert_job("QUEUED", attempts=1, next_attempt_at=future_utc_iso(0.25))
        deadline = time.monotonic() + 4.0
        claimed = None
        while time.monotonic() < deadline:
            with self.app.app_context():
                claimed = self.manager._claim_next_job()
            if claimed:
                break
            time.sleep(0.05)
        self.assertEqual(claimed, job_id)
        self.assertGreater(time.monotonic(), 0.0)
        self.assertEqual(self.row(job_id)["attempts"], 2)

    # --- worker failure handling -----------------------------------------
    def test_temporary_failure_requeues_with_future_next_attempt_at(self):
        job_id = self.insert_job("PROCESSING", attempts=1)
        before = datetime.now(timezone.utc)
        with self.app.app_context():
            conn = get_db()
            with patch.object(self.manager, "_retry_delay", return_value=12.5):
                self.manager._handle_conversion_failure(conn, job_id, RuntimeError("temporary worker failure"), 35)
            conn.commit()
            event = query_one(conn, "SELECT message FROM events WHERE type='job_retry' AND user_id=?", (self.owner_id,))
        after = datetime.now(timezone.utc)
        row = self.row(job_id)
        self.assertEqual(row["status"], "QUEUED")
        self.assertEqual(row["attempts"], 1)
        self.assertIsNone(row["started_at"])
        self.assertEqual(row["error"], "temporary worker failure")
        self.assertIn("attempt 2 of 3", row["message"])
        self.assertIsNotNone(row["next_attempt_at"])
        scheduled = datetime.fromisoformat(row["next_attempt_at"])
        self.assertGreaterEqual((scheduled - before).total_seconds(), 11.0)
        self.assertLessEqual((scheduled - after).total_seconds(), 14.0)
        self.assertIn("in 12.5s", event["message"])

    def test_final_retry_failure_marks_failed_without_next_attempt(self):
        job_id = self.insert_job("PROCESSING", attempts=3)
        with self.app.app_context():
            conn = get_db()
            self.manager._handle_conversion_failure(conn, job_id, RuntimeError("still failing"), 42)
            conn.commit()
        row = self.row(job_id)
        self.assertEqual(row["status"], "FAILED")
        self.assertEqual(row["progress"], 42)
        self.assertIsNone(row["next_attempt_at"])
        self.assertEqual(row["error"], "still failing")

    def test_non_retryable_validation_error_fails_immediately(self):
        job_id = self.insert_job("PROCESSING", attempts=1)
        with self.app.app_context():
            conn = get_db()
            self.manager._handle_conversion_failure(conn, job_id, ValueError("invalid options"), 35)
            conn.commit()
            retry_events = conn.execute(
                "SELECT COUNT(*) AS count FROM events WHERE type='job_retry' AND user_id=?",
                (self.owner_id,),
            ).fetchone()["count"]
        row = self.row(job_id)
        self.assertEqual(row["status"], "FAILED")
        self.assertIsNone(row["next_attempt_at"])
        self.assertEqual(retry_events, 0)

    def test_unexpected_worker_error_requeues_with_backoff_and_clears_on_final(self):
        job_id = self.insert_job("PROCESSING", attempts=1)
        with patch.object(self.manager, "_retry_delay", return_value=3.0):
            self.manager._handle_unexpected(job_id, RuntimeError("worker crash"))
        row = self.row(job_id)
        self.assertEqual(row["status"], "QUEUED")
        self.assertEqual(row["error"], "worker crash")
        self.assertIsNotNone(row["next_attempt_at"])
        self.assertGreater((datetime.fromisoformat(row["next_attempt_at"]) - datetime.now(timezone.utc)).total_seconds(), 1.0)

        with self.app.app_context():
            conn = get_db()
            conn.execute("UPDATE jobs SET status='PROCESSING', attempts=3 WHERE id=?", (job_id,))
            conn.commit()
        self.manager._handle_unexpected(job_id, RuntimeError("worker crash final"))
        row = self.row(job_id)
        self.assertEqual(row["status"], "FAILED")
        self.assertIsNone(row["next_attempt_at"])
        self.assertEqual(row["error"], "worker crash final")

    def test_recovery_requeues_stale_jobs_without_delay_and_clears_failed_delay(self):
        old = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat(timespec="seconds")
        requeue_id = self.insert_job("PROCESSING", attempts=1, next_attempt_at=future_utc_iso(60))
        failed_id = self.insert_job("PROCESSING", attempts=3, next_attempt_at=future_utc_iso(60))
        with self.app.app_context():
            conn = get_db()
            conn.execute(
                "UPDATE jobs SET heartbeat_at=?, started_at=?, next_attempt_at=? WHERE id IN (?,?)",
                (old, old, future_utc_iso(60), requeue_id, failed_id),
            )
            conn.commit()
        with self.app.app_context():
            self.manager._recover_interrupted_jobs()
        requeued = self.row(requeue_id)
        self.assertEqual(requeued["status"], "QUEUED")
        self.assertIsNone(requeued["next_attempt_at"])
        failed = self.row(failed_id)
        self.assertEqual(failed["status"], "FAILED")
        self.assertIsNone(failed["next_attempt_at"])


class SchemaMigrationTests(unittest.TestCase):
    def test_ensure_schema_upgrades_adds_next_attempt_at_without_losing_rows(self):
        with tempfile.TemporaryDirectory(prefix="fileora-old-schema-") as tmp:
            db_path = Path(tmp) / "old.db"
            raw = sqlite3.connect(str(db_path))
            try:
                raw.executescript(
                    """
                    CREATE TABLE users (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        email TEXT NOT NULL UNIQUE,
                        password_hash TEXT NOT NULL,
                        role TEXT NOT NULL DEFAULT 'user',
                        plan TEXT NOT NULL DEFAULT 'Free',
                        created_at TEXT NOT NULL
                    );
                    CREATE TABLE jobs (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        tool_id TEXT NOT NULL,
                        status TEXT NOT NULL,
                        source_names TEXT NOT NULL,
                        created_at TEXT NOT NULL
                    );
                    INSERT INTO users (id,name,email,password_hash,created_at)
                    VALUES ('u1','Old User','old@example.test','hash','2026-01-01T00:00:00+00:00');
                    INSERT INTO jobs (id,user_id,tool_id,status,source_names,created_at)
                    VALUES ('j1','u1','resize-image','COMPLETED','["a.png"]','2026-01-01T00:00:00+00:00');
                    """
                )
                raw.commit()
            finally:
                raw.close()

            dummy = Flask(__name__)
            dummy.config.update(DATABASE=str(db_path), DATABASE_URL="")
            with dummy.app_context():
                ensure_schema_upgrades()

            check = sqlite3.connect(str(db_path))
            check.row_factory = sqlite3.Row
            try:
                columns = {row["name"] for row in check.execute("PRAGMA table_info(jobs)").fetchall()}
                self.assertIn("next_attempt_at", columns)
                job = check.execute("SELECT * FROM jobs WHERE id='j1'").fetchone()
                self.assertIsNotNone(job)
                self.assertEqual(job["status"], "COMPLETED")
                self.assertIsNone(job["next_attempt_at"])
                self.assertEqual(check.execute("SELECT COUNT(*) FROM users WHERE id='u1'").fetchone()[0], 1)
            finally:
                check.close()


if __name__ == "__main__":
    unittest.main()
