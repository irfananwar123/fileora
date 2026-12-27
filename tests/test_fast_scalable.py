"""Phase 3 (FAST) and Phase 5 (SCALABLE) verification tests.

Covers Brotli + gzip fallback, cursor pagination with N+1 regression checks,
the Cashfree circuit breaker, checkout Idempotency-Key handling and the
dead-letter queue (list + admin requeue).
"""

from __future__ import annotations

import gzip
import io
import json
import os
import sys
import tempfile
import time
import unittest
import urllib.error
import uuid
from pathlib import Path
from unittest.mock import patch

from flask import Flask

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import billing, create_app  # noqa: E402
from fileora.circuit_breaker import (  # noqa: E402
    CLOSED,
    HALF_OPEN,
    OPEN,
    CircuitBreaker,
    CircuitOpenError,
)
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_all, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402

try:  # Optional dependency, exercised when installed (it is in requirements.txt).
    import brotli as _brotli
except Exception:  # pragma: no cover
    _brotli = None


def build_app(prefix: str, **overrides):
    tmp = tempfile.TemporaryDirectory(prefix=prefix)
    base = Path(tmp.name)

    class TestConfig(DevelopmentConfig):
        TESTING = True
        SECRET_KEY = "fast-scalable-test-secret-0123456789abcdef"
        FILEORA_ENV = "development"
        DATABASE = str(base / "test.db")
        FILEORA_UPLOAD_ROOT = str(base / "files")
        DATABASE_URL = os.environ.get("FILEORA_TEST_DATABASE_URL", "").strip()
        DB_POOL_MIN = 1
        DB_POOL_MAX = 3
        PROXY_COUNT = 0
        JOB_WORKERS = 1
        JOB_POLL_SECONDS = 0.2
        AUTH_FAILURE_DELAY_MS = 0
        ENABLE_PAYMENTS = False

    for key, value in overrides.items():
        setattr(TestConfig, key, value)
    app = create_app(TestConfig)
    return app, tmp


def stop_app(app, tmp):
    try:
        app.extensions["job_manager"].stop()
    except Exception:
        pass
    if "db_pool" in app.extensions:
        try:
            app.extensions["db_pool"].close()
        except Exception:
            pass
    tmp.cleanup()


def insert_user(app, *, role: str = "user", email: str | None = None) -> tuple[str, str]:
    user_id = uuid.uuid4().hex
    email = email or f"user-{user_id[:10]}@fileora.test"
    with app.app_context():
        conn = connect_db()
        try:
            conn.execute(
                "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
                "VALUES (?,?,?,?,?,?,?)",
                (user_id, "Test User", email, hash_password("StrongPass123!"), role, "Free", utcnow()),
            )
            conn.commit()
        finally:
            conn.close()
    return user_id, email


def insert_job(app, user_id: str, *, job_id: str | None = None, status: str = "COMPLETED",
               created_at: str | None = None, attempts: int = 0, error: str | None = None) -> str:
    job_id = job_id or f"job_{uuid.uuid4().hex[:16]}"
    with app.app_context():
        conn = connect_db()
        try:
            conn.execute(
                "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,"
                "attempts,error,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (job_id, user_id, "compress-pdf", status, json.dumps(["file.pdf"]), 1, 1234,
                 attempts, error, created_at or utcnow()),
            )
            conn.commit()
        finally:
            conn.close()
    return job_id


def login(client, user_id: str) -> str:
    with client.session_transaction() as session:
        session["uid"] = user_id
        session.permanent = True
    response = client.get("/api/session")
    assert response.status_code == 200
    return response.get_json()["csrfToken"]


class FakeResponse:
    def __init__(self, payload: dict, status: int = 200):
        self._body = json.dumps(payload).encode("utf-8")
        self.status = status

    def read(self, *_args) -> bytes:
        return self._body

    def getcode(self):
        return self.status

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False


def http_error(code: int, body: bytes = b'{"message":"provider error"}', headers: dict | None = None):
    return urllib.error.HTTPError(
        "https://sandbox.cashfree.com/pg/orders/fileora_x", code, f"HTTP {code}", headers or {}, io.BytesIO(body)
    )


class CompressionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app, cls.tmp = build_app("fileora-compression-")
        cls.client = cls.app.test_client()

    @classmethod
    def tearDownClass(cls):
        stop_app(cls.app, cls.tmp)

    def test_large_html_prefers_brotli_when_accepted(self):
        plain = self.client.get("/", headers={"Accept-Encoding": "identity"})
        self.assertEqual(plain.status_code, 200)
        self.assertIsNone(plain.headers.get("Content-Encoding"))
        self.assertIn("Accept-Encoding", plain.headers.get("Vary", ""))
        gz = self.client.get("/", headers={"Accept-Encoding": "gzip"})
        self.assertEqual(gz.headers.get("Content-Encoding"), "gzip")
        self.assertEqual(gzip.decompress(gz.get_data()), plain.get_data())
        self.assertIn("Accept-Encoding", gz.headers.get("Vary", ""))
        if _brotli is None:
            self.skipTest("brotli package not installed")
        br = self.client.get("/", headers={"Accept-Encoding": "br"})
        self.assertEqual(br.headers.get("Content-Encoding"), "br")
        self.assertLess(len(br.get_data()), len(gz.get_data()))
        self.assertEqual(_brotli.decompress(br.get_data()), plain.get_data())
        self.assertIn("Accept-Encoding", br.headers.get("Vary", ""))

    def test_brotli_falls_back_to_gzip_when_disabled(self):
        self.app.config["COMPRESSION_BROTLI"] = False
        try:
            response = self.client.get("/", headers={"Accept-Encoding": "br, gzip"})
        finally:
            self.app.config["COMPRESSION_BROTLI"] = True
        self.assertEqual(response.headers.get("Content-Encoding"), "gzip")

    def test_encoding_negotiation_respects_q_zero_and_unknown(self):
        response = self.client.get("/", headers={"Accept-Encoding": "br;q=0, identity"})
        self.assertIsNone(response.headers.get("Content-Encoding"))
        self.assertIn("Accept-Encoding", response.headers.get("Vary", ""))


class CursorPaginationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app, cls.tmp = build_app("fileora-cursor-")
        cls.client = cls.app.test_client()
        cls.user_id, cls.email = insert_user(cls.app)
        cls.admin_id, cls.admin_email = insert_user(cls.app, role="admin")
        base = time.time()
        cls.job_ids = []
        # 25 jobs, including ties on created_at to exercise the id tie-breaker.
        for index in range(25):
            stamp = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(base + (index // 2))) + "+00:00"
            cls.job_ids.append(
                insert_job(cls.app, cls.user_id, job_id=f"job_{(24 - index):03d}_{uuid.uuid4().hex[:6]}", created_at=stamp)
            )
        cls.extra_users = [insert_user(cls.app)[0] for _ in range(9)]
        with cls.app.app_context():
            conn = connect_db()
            try:
                for index in range(13):
                    conn.execute(
                        "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
                        (cls.user_id, "test_event", f"Event {index}", "127.0.0.1", utcnow()),
                    )
                conn.commit()
            finally:
                conn.close()

    @classmethod
    def tearDownClass(cls):
        stop_app(cls.app, cls.tmp)

    def setUp(self):
        reset_rate_limits()
        self.client = self.app.test_client()
        login(self.client, self.user_id)
        self.admin_client = self.app.test_client()
        login(self.admin_client, self.admin_id)

    def _walk(self, client, url: str, key: str, per_page: int):
        seen: list[str] = []
        cursor = None
        pages = 0
        while True:
            separator = "&" if "?" in url else "?"
            query = f"{url}{separator}per_page={per_page}"
            if cursor:
                query += f"&cursor={cursor}"
            response = client.get(query)
            self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
            data = response.get_json()
            rows = data[key]
            self.assertLessEqual(len(rows), per_page)
            for row in rows:
                cid = str(row.get("id", row.get("id")))
                self.assertNotIn(cid, seen, "cursor pagination returned a duplicate row")
                seen.append(cid)
            pages += 1
            if not data.get("hasMore"):
                self.assertIsNone(data.get("nextCursor"))
                break
            self.assertTrue(data.get("nextCursor"))
            cursor = data["nextCursor"]
            self.assertLess(pages, 100)
        return seen, pages

    def test_me_jobs_cursor_walk_is_complete_and_ordered(self):
        seen, _pages = self._walk(self.client, "/api/me/jobs", "jobs", 7)
        self.assertEqual(len(seen), 25)
        self.assertEqual(set(seen), set(self.job_ids))
        # Descending created_at, id order matches the legacy page=1 listing.
        legacy = self.client.get("/api/me/jobs?per_page=25").get_json()
        self.assertEqual([row["id"] for row in legacy["jobs"]], seen)

    def test_legacy_page_params_stay_backward_compatible(self):
        first = self.client.get("/api/me/jobs?page=2&per_page=10").get_json()
        self.assertEqual(first["page"], 2)
        self.assertEqual(first["perPage"], 10)
        self.assertEqual(first["total"], 25)
        self.assertEqual(len(first["jobs"]), 10)
        second = self.client.get("/api/me/jobs?page=3&per_page=10").get_json()
        self.assertEqual(len(second["jobs"]), 5)
        self.assertFalse(second["hasMore"])

    def test_status_filter_combines_with_cursor(self):
        filtered_id = insert_job(self.app, self.user_id, status="FAILED")
        seen, _ = self._walk(self.client, "/api/me/jobs?status=FAILED", "jobs", 2)
        self.assertEqual(seen, [filtered_id])

    def test_admin_users_jobs_and_events_cursor_walks(self):
        for endpoint, key, per_page, expected_min in (
            ("/api/admin/users", "users", 5, 11),
            ("/api/admin/jobs", "jobs", 4, 25),
            ("/api/admin/events", "events", 4, 13),
        ):
            with self.subTest(endpoint=endpoint):
                seen, _pages = self._walk(self.admin_client, endpoint, key, per_page)
                self.assertGreaterEqual(len(seen), expected_min)
                self.assertEqual(len(seen), len(set(seen)))

    def test_invalid_or_tampered_cursor_is_rejected(self):
        for endpoint in ("/api/me/jobs", "/api/admin/users", "/api/admin/jobs", "/api/admin/events"):
            client = self.client if endpoint == "/api/me/jobs" else self.admin_client
            with self.subTest(endpoint=endpoint):
                bad = client.get(f"{endpoint}?cursor=not-a-cursor")
                self.assertEqual(bad.status_code, 400)
                first = client.get(f"{endpoint}?per_page=2").get_json()
                cursor = first.get("nextCursor")
                self.assertTrue(cursor)
                tampered = cursor[:-1] + ("0" if cursor[-1] != "0" else "1")
                self.assertEqual(client.get(f"{endpoint}?cursor={tampered}").status_code, 400)
                self.assertEqual(client.get(f"{endpoint}?cursor={'a' * 600}").status_code, 400)

    def test_query_count_does_not_grow_with_page_size(self):
        """N+1 guard: list endpoints issue the same number of queries for 5 or 25 rows."""
        import fileora.api as api_module

        real_one = api_module.query_one
        real_all = api_module.query_all

        def count_queries(call):
            counter = {"n": 0}

            def wrapped_one(*args, **kwargs):
                counter["n"] += 1
                return real_one(*args, **kwargs)

            def wrapped_all(*args, **kwargs):
                counter["n"] += 1
                return real_all(*args, **kwargs)

            with patch.object(api_module, "query_one", wrapped_one), patch.object(
                api_module, "query_all", wrapped_all
            ):
                response = call()
            self.assertEqual(response.status_code, 200)
            return counter["n"]

        # Add 20 more jobs so per_page=5 and per_page=25 see very different row counts.
        for _ in range(20):
            insert_job(self.app, self.user_id)
        small = count_queries(lambda: self.client.get("/api/me/jobs?per_page=5"))
        large = count_queries(lambda: self.client.get("/api/me/jobs?per_page=25"))
        self.assertEqual(small, large)
        self.assertLessEqual(large, 4)
        admin_small = count_queries(lambda: self.admin_client.get("/api/admin/jobs?per_page=5"))
        admin_large = count_queries(lambda: self.admin_client.get("/api/admin/jobs?per_page=25"))
        self.assertEqual(admin_small, admin_large)
        users_small = count_queries(lambda: self.admin_client.get("/api/admin/users?per_page=5"))
        users_large = count_queries(lambda: self.admin_client.get("/api/admin/users?per_page=25"))
        self.assertEqual(users_small, users_large)
        events_small = count_queries(lambda: self.admin_client.get("/api/admin/events?per_page=4"))
        events_large = count_queries(lambda: self.admin_client.get("/api/admin/events?per_page=20"))
        self.assertEqual(events_small, events_large)


class CircuitBreakerUnitTests(unittest.TestCase):
    def test_opens_after_threshold_and_half_opens_after_reset(self):
        now = [100.0]
        breaker = CircuitBreaker("unit", failure_threshold=3, reset_seconds=10, clock=lambda: now[0])
        self.assertTrue(breaker.allow())
        breaker.record_failure()
        breaker.record_failure()
        self.assertEqual(breaker.state, CLOSED)
        self.assertTrue(breaker.allow())
        breaker.record_failure()
        self.assertEqual(breaker.state, OPEN)
        self.assertFalse(breaker.allow())
        now[0] += 4
        self.assertFalse(breaker.allow())
        self.assertAlmostEqual(breaker.retry_after(), 6.0)
        now[0] += 7
        self.assertTrue(breaker.allow())  # single half-open probe
        self.assertEqual(breaker.state, HALF_OPEN)
        self.assertFalse(breaker.allow())
        breaker.record_success()
        self.assertEqual(breaker.state, CLOSED)
        self.assertEqual(breaker.failures, 0)

    def test_half_open_failure_reopens_immediately(self):
        now = [0.0]
        breaker = CircuitBreaker("unit2", failure_threshold=1, reset_seconds=5, clock=lambda: now[0])
        breaker.record_failure()
        self.assertEqual(breaker.state, OPEN)
        now[0] = 6.0
        self.assertTrue(breaker.allow())
        breaker.record_failure()
        self.assertEqual(breaker.state, OPEN)
        self.assertFalse(breaker.allow())


class ProviderCircuitBreakerTests(unittest.TestCase):
    def setUp(self):
        billing.cashfree_breaker.reset()

    def tearDown(self):
        billing.cashfree_breaker.reset()

    def test_repeated_provider_failures_open_circuit_and_fail_fast(self):
        breaker = CircuitBreaker("provider-test", failure_threshold=2, reset_seconds=60)
        calls = []

        def fail(*_args, **_kwargs):
            calls.append(1)
            raise urllib.error.URLError("provider down")

        with patch("fileora.billing.urllib.request.urlopen", side_effect=fail):
            for _ in range(2):
                with self.assertRaises(billing.CashfreeError):
                    billing._request_json("POST", "https://example.test/orders", headers={}, breaker=breaker)
            self.assertEqual(breaker.state, OPEN)
            with self.assertRaises(billing.CashfreeError) as caught:
                billing._request_json("POST", "https://example.test/orders", headers={}, breaker=breaker)
        self.assertEqual(caught.exception.status, 503)
        self.assertIn("temporarily unavailable", caught.exception.message.lower())
        self.assertEqual(len(calls), 2, "open breaker must not call the provider")

    def test_client_error_does_not_trip_breaker(self):
        breaker = CircuitBreaker("provider-4xx", failure_threshold=1, reset_seconds=60)
        with patch("fileora.billing.urllib.request.urlopen", side_effect=http_error(400, b'{"message":"bad"}')):
            with self.assertRaises(billing.CashfreeError):
                billing._request_json("POST", "https://example.test/orders", headers={}, breaker=breaker)
        self.assertEqual(breaker.state, CLOSED)

    def test_success_resets_failure_count(self):
        breaker = CircuitBreaker("provider-ok", failure_threshold=2, reset_seconds=60)
        with patch("fileora.billing.urllib.request.urlopen", side_effect=urllib.error.URLError("blip")):
            with self.assertRaises(billing.CashfreeError):
                billing._request_json("POST", "https://example.test/orders", headers={}, breaker=breaker)
        self.assertEqual(breaker.failures, 1)
        with patch("fileora.billing.urllib.request.urlopen", return_value=FakeResponse({"ok": True})):
            self.assertEqual(
                billing._request_json("POST", "https://example.test/orders", headers={}, breaker=breaker),
                {"ok": True},
            )
        self.assertEqual(breaker.state, CLOSED)
        self.assertEqual(breaker.failures, 0)


class CheckoutIdempotencyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # The app boots in development on SQLite, then switches to the same
        # live configuration production checkout uses (like LiveCheckoutApiTests).
        cls.app, cls.tmp = build_app(
            "fileora-idempotency-",
            ENABLE_PAYMENTS=True,
            CASHFREE_APP_ID="live-app-id",
            CASHFREE_SECRET_KEY="live-secret-key",
            PUBLIC_BASE_URL="https://fileora.example",
            PRO_PRICE_INR=999,
            PRO10_PRICE_INR=999,
            STARTER_PRICE_INR=249,
            PLUS_PRICE_INR=449,
        )
        cls.app.config.update(
            FILEORA_ENV="production",
            CASHFREE_ENV="production",
            CASHFREE_WEBHOOK_SECRET="",
            CASHFREE_API_VERSION="2026-01-01",
            CASHFREE_TIMEOUT_SECONDS=5,
        )
        cls.client = cls.app.test_client()

    @classmethod
    def tearDownClass(cls):
        stop_app(cls.app, cls.tmp)

    def setUp(self):
        reset_rate_limits()
        billing.cashfree_breaker.reset()
        self.client = self.app.test_client()
        self.user_id, _email = insert_user(self.app)
        self.csrf = login(self.client, self.user_id)
        self.calls = []

        def fake_urlopen(req, timeout=0):
            payload = json.loads(req.data.decode("utf-8"))
            self.calls.append(payload)
            return FakeResponse({"order_id": payload["order_id"], "payment_session_id": f"sess_{len(self.calls)}"})

        self.urlopen_patch = patch("fileora.billing.urllib.request.urlopen", side_effect=fake_urlopen)
        self.urlopen_patch.start()

    def tearDown(self):
        self.urlopen_patch.stop()
        reset_rate_limits()
        billing.cashfree_breaker.reset()

    def checkout(self, key: str | None, **body):
        headers = {"X-CSRF-Token": self.csrf}
        if key is not None:
            headers["Idempotency-Key"] = key
        payload = {"provider": "cashfree", "planTier": "PRO_10", **body}
        return self.client.post("/api/billing/checkout", json=payload, headers=headers)

    def test_repeated_key_replays_same_order_without_new_provider_call(self):
        key = f"ck_{uuid.uuid4().hex}"
        first = self.checkout(key)
        self.assertEqual(first.status_code, 200, first.get_data(as_text=True))
        first_data = first.get_json()
        self.assertEqual(len(self.calls), 1)
        replay = self.checkout(key)
        self.assertEqual(replay.status_code, 200)
        replay_data = replay.get_json()
        self.assertEqual(replay_data["orderId"], first_data["orderId"])
        self.assertEqual(replay_data["paymentSessionId"], first_data["paymentSessionId"])
        self.assertEqual(replay_data["amountInr"], first_data["amountInr"])
        self.assertEqual(replay.headers.get("Idempotency-Replayed"), "true")
        self.assertEqual(len(self.calls), 1, "replay must not create a second provider order")
        with self.app.app_context():
            conn = connect_db()
            try:
                rows = query_all(
                    conn, "SELECT order_id FROM billing_orders WHERE user_id=? AND idempotency_key=?",
                    (self.user_id, key),
                )
            finally:
                conn.close()
        self.assertEqual(len(rows), 1)

    def test_same_key_with_different_plan_is_rejected(self):
        key = f"ck_{uuid.uuid4().hex}"
        self.assertEqual(self.checkout(key).status_code, 200)
        mismatch = self.checkout(key, planTier="STARTER_3")
        self.assertEqual(mismatch.status_code, 409)
        yearly = self.checkout(key, billingCycle="yearly")
        self.assertEqual(yearly.status_code, 409)
        self.assertEqual(len(self.calls), 1)

    def test_different_keys_create_distinct_orders(self):
        first = self.checkout(f"ck_{uuid.uuid4().hex}")
        second = self.checkout(f"ck_{uuid.uuid4().hex}")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertNotEqual(first.get_json()["orderId"], second.get_json()["orderId"])
        self.assertEqual(len(self.calls), 2)

    def test_invalid_key_and_missing_key_behaviour(self):
        self.assertEqual(self.checkout("short").status_code, 400)
        self.assertEqual(self.checkout("bad key with spaces").status_code, 400)
        # Requests without the header keep working (backward compatible).
        self.assertEqual(self.checkout(None).status_code, 200)
        self.assertEqual(len(self.calls), 1)

    def test_failed_attempt_with_same_key_requires_new_checkout(self):
        key = f"ck_{uuid.uuid4().hex}"
        first = self.checkout(key)
        self.assertEqual(first.status_code, 200)
        order_id = first.get_json()["orderId"]
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute("UPDATE billing_orders SET status='FAILED' WHERE order_id=?", (order_id,))
                conn.commit()
            finally:
                conn.close()
        retry = self.checkout(key)
        self.assertEqual(retry.status_code, 409)
        self.assertEqual(len(self.calls), 1)

    def test_paid_order_key_replay_reports_paid_conflict(self):
        key = f"ck_{uuid.uuid4().hex}"
        first = self.checkout(key)
        order_id = first.get_json()["orderId"]
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute("UPDATE billing_orders SET status='PAID', paid_at=? WHERE order_id=?", (utcnow(), order_id))
                conn.commit()
            finally:
                conn.close()
        replay = self.checkout(key)
        self.assertEqual(replay.status_code, 409)
        self.assertTrue(replay.get_json().get("paid"))
        self.assertEqual(len(self.calls), 1)


class DeadLetterQueueTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app, cls.tmp = build_app("fileora-dlq-")
        # Stop the worker so requeued jobs stay QUEUED while assertions run.
        cls.app.extensions["job_manager"].stop()
        cls.admin_id, _ = insert_user(cls.app, role="admin")
        cls.user_id, _ = insert_user(cls.app)

    @classmethod
    def tearDownClass(cls):
        stop_app(cls.app, cls.tmp)

    def setUp(self):
        reset_rate_limits()
        self.admin_client = self.app.test_client()
        self.csrf = login(self.admin_client, self.admin_id)
        self.user_client = self.app.test_client()
        self.user_csrf = login(self.user_client, self.user_id)

    def db_one(self, sql, params=()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_one(conn, sql, params)
            finally:
                conn.close()

    def test_failed_jobs_listed_and_requeued_with_event(self):
        failed_id = insert_job(self.app, self.user_id, status="FAILED", attempts=3, error="Boom")
        listing = self.admin_client.get("/api/admin/dlq")
        self.assertEqual(listing.status_code, 200)
        data = listing.get_json()
        self.assertGreaterEqual(data["total"], 1)
        match = next(item for item in data["jobs"] if item["id"] == failed_id)
        self.assertEqual(match["attempts"], 3)
        self.assertEqual(match["error"], "Boom")

        missing_csrf = self.admin_client.post(f"/api/admin/jobs/{failed_id}/requeue")
        self.assertEqual(missing_csrf.status_code, 403)

        response = self.admin_client.post(
            f"/api/admin/jobs/{failed_id}/requeue", headers={"X-CSRF-Token": self.csrf}
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        row = self.db_one("SELECT status,attempts,error,completed_at,started_at FROM jobs WHERE id=?", (failed_id,))
        self.assertEqual(row["status"], "QUEUED")
        self.assertEqual(row["attempts"], 0)
        self.assertIsNone(row["error"])
        self.assertIsNone(row["completed_at"])
        self.assertIsNone(row["started_at"])
        event = self.db_one("SELECT type,message,user_id FROM events WHERE type='job_requeued' ORDER BY id DESC LIMIT 1")
        self.assertIsNotNone(event)
        self.assertEqual(event["user_id"], self.admin_id)
        self.assertIn(failed_id, event["message"])

        again = self.admin_client.post(
            f"/api/admin/jobs/{failed_id}/requeue", headers={"X-CSRF-Token": self.csrf}
        )
        self.assertEqual(again.status_code, 409)
        missing = self.admin_client.post(
            "/api/admin/jobs/does-not-exist/requeue", headers={"X-CSRF-Token": self.csrf}
        )
        self.assertEqual(missing.status_code, 404)

    def test_requeue_is_admin_only(self):
        failed_id = insert_job(self.app, self.user_id, status="FAILED", attempts=3)
        listing = self.user_client.get("/api/admin/dlq")
        self.assertEqual(listing.status_code, 403)
        response = self.user_client.post(
            f"/api/admin/jobs/{failed_id}/requeue", headers={"X-CSRF-Token": self.user_csrf}
        )
        self.assertEqual(response.status_code, 403)
        row = self.db_one("SELECT status FROM jobs WHERE id=?", (failed_id,))
        self.assertEqual(row["status"], "FAILED")

    def test_completed_jobs_cannot_be_requeued_and_schema_has_idempotency_index(self):
        done_id = insert_job(self.app, self.user_id, status="COMPLETED")
        response = self.admin_client.post(
            f"/api/admin/jobs/{done_id}/requeue", headers={"X-CSRF-Token": self.csrf}
        )
        self.assertEqual(response.status_code, 409)
        with self.app.app_context():
            conn = connect_db()
            try:
                columns = {row["name"] for row in conn.execute("PRAGMA table_info(billing_orders)").fetchall()}
                indexes = {row["name"] for row in conn.execute("PRAGMA index_list(billing_orders)").fetchall()}
            finally:
                conn.close()
        self.assertIn("idempotency_key", columns)
        self.assertIn("idx_billing_orders_idem", indexes)


class CircuitBreakerAppConfigTests(unittest.TestCase):
    def test_config_defaults_exist(self):
        app = Flask(__name__)
        app.config.from_object(DevelopmentConfig)
        self.assertIn("CASHFREE_CIRCUIT_FAILURE_THRESHOLD", app.config)
        self.assertIn("CASHFREE_CIRCUIT_RESET_SECONDS", app.config)
        self.assertIn("COMPRESSION_BROTLI", app.config)
        self.assertTrue(callable(CircuitOpenError))


if __name__ == "__main__":
    unittest.main()
