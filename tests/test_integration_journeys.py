"""Phase 2: end-to-end integration journeys for auth, jobs, payments and key APIs.

These tests exercise the Flask app, database, background worker and mocked
Cashfree boundary together, using real multipart uploads and real job output.
Run only this module with:

    python -m pytest tests/test_integration_journeys.py -q
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import os
import re
import sys
import tempfile
import time
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402

CSRF_META = re.compile(r'name="csrf-token" content="([^"]+)"')
ADMIN_GET_ENDPOINTS = (
    "/api/admin/summary",
    "/api/admin/users",
    "/api/admin/jobs",
    "/api/admin/events",
    "/api/admin/settings",
)


def image_bytes(size=(320, 180), fmt="PNG") -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, (90, 120, 150)).save(buffer, format=fmt)
    return buffer.getvalue()


class FakeResponse:
    """Small urlopen-compatible response for mocked Cashfree calls."""

    def __init__(self, payload: dict, status: int = 200):
        self._body = json.dumps(payload).encode("utf-8")
        self.status = status

    def read(self, *_args) -> bytes:
        return self._body

    def getcode(self) -> int:
        return self.status

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False


class IntegrationJourneyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-integration-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "integration-test-secret-0123456789abcdef"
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
            JOB_MAX_ATTEMPTS = 2
            JOB_RETRY_BASE_SECONDS = 0.05
            JOB_RETRY_MAX_SECONDS = 0.25
            AUTH_FAILURE_DELAY_MS = 0
            PLAN_ENFORCEMENT = False
            ENABLE_PAYMENTS = False

        cls.app = create_app(TestConfig)
        cls.password = "InitialPass123!"
        cls.new_password = "ChangedPass456!"

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()
        self.client = self.app.test_client()
        self.email = f"journey-{uuid.uuid4().hex[:10]}@fileora.test"
        self.saved_config = {
            key: self.app.config.get(key)
            for key in (
                "ENABLE_PAYMENTS",
                "CASHFREE_APP_ID",
                "CASHFREE_SECRET_KEY",
                "CASHFREE_ENV",
                "CASHFREE_WEBHOOK_SECRET",
                "CASHFREE_API_VERSION",
                "CASHFREE_WEBHOOK_MAX_AGE_SECONDS",
                "CASHFREE_DEFAULT_CUSTOMER_PHONE",
                "CASHFREE_MAX_RETRIES",
                "CASHFREE_TIMEOUT_SECONDS",
                "CASHFREE_RETRY_BASE_SECONDS",
                "CASHFREE_RETRY_MAX_SECONDS",
                "PUBLIC_BASE_URL",
                "PRO_PRICE_INR",
                "PRO10_PRICE_INR",
            )
        }

    def tearDown(self):
        reset_rate_limits()
        for key, value in self.saved_config.items():
            self.app.config[key] = value

    # --- shared helpers ---------------------------------------------------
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

    def user_id_for(self, email: str) -> str:
        row = self.db_one("SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,))
        self.assertIsNotNone(row, f"user {email} not found")
        return row["id"]

    def csrf_from_page(self, client=None, path: str = "/login") -> str:
        client = client or self.client
        page = client.get(path)
        self.assertEqual(page.status_code, 200, path)
        match = CSRF_META.search(page.text)
        self.assertIsNotNone(match, f"CSRF meta tag missing on {path}")
        return match.group(1)

    def api_csrf(self, client=None) -> str:
        client = client or self.client
        response = client.get("/api/session")
        self.assertEqual(response.status_code, 200)
        return response.get_json()["csrfToken"]

    def register_web(self, client=None, *, email: str | None = None,
                     password: str | None = None, name: str = "Journey User"):
        client = client or self.client
        token = self.csrf_from_page(client, "/register")
        response = client.post(
            "/register",
            data={
                "csrf_token": token,
                "name": name,
                "email": email or self.email,
                "password": password or self.password,
            },
        )
        self.assertEqual(response.status_code, 302, response.get_data(as_text=True))
        self.assertEqual(response.headers["Location"], "/")
        return response

    def login_web(self, *, email: str, password: str, client=None):
        client = client or self.client
        token = self.csrf_from_page(client, "/login")
        return client.post(
            "/login",
            data={"csrf_token": token, "email": email, "password": password},
        )

    def wait_for_job(self, job_id: str, timeout: float = 30.0) -> dict:
        deadline = time.monotonic() + timeout
        job = None
        while time.monotonic() < deadline:
            response = self.client.get(f"/api/jobs/{job_id}")
            self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
            job = response.get_json()
            if job["status"] in {"COMPLETED", "FAILED", "CANCELLED"}:
                return job
            time.sleep(0.05)
        self.fail(f"job {job_id} did not finish in {timeout}s: {job}")

    @staticmethod
    def cashfree_headers(body: bytes, secret: str, timestamp: str | None = None) -> dict:
        stamp = timestamp if timestamp is not None else str(int(time.time() * 1000))
        signature = base64.b64encode(
            hmac.new(secret.encode("utf-8"), stamp.encode("utf-8") + body, hashlib.sha256).digest()
        ).decode("ascii")
        return {
            "x-webhook-signature": signature,
            "x-webhook-timestamp": stamp,
            "Content-Type": "application/json",
        }

    def enable_cashfree(self) -> None:
        self.app.config["ENABLE_PAYMENTS"] = True
        self.app.config["CASHFREE_APP_ID"] = "integration-app-id"
        self.app.config["CASHFREE_SECRET_KEY"] = "integration-provider-secret"
        self.app.config["CASHFREE_ENV"] = "sandbox"
        self.app.config["CASHFREE_WEBHOOK_SECRET"] = "integration-webhook-secret"
        self.app.config["CASHFREE_API_VERSION"] = "2026-01-01"
        self.app.config["CASHFREE_WEBHOOK_MAX_AGE_SECONDS"] = 3600
        self.app.config["CASHFREE_DEFAULT_CUSTOMER_PHONE"] = "9999999999"
        self.app.config["CASHFREE_MAX_RETRIES"] = 0
        self.app.config["CASHFREE_TIMEOUT_SECONDS"] = 5
        self.app.config["CASHFREE_RETRY_BASE_SECONDS"] = 0.01
        self.app.config["CASHFREE_RETRY_MAX_SECONDS"] = 0.05
        self.app.config["PUBLIC_BASE_URL"] = "https://fileora.test"
        self.app.config["PRO_PRICE_INR"] = 999
        self.app.config["PRO10_PRICE_INR"] = 999

    # --- auth journey -----------------------------------------------------
    def test_auth_journey_web_and_mobile(self):
        # Public endpoints work before authentication; protected ones fail closed.
        health = self.client.get("/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(
            health.get_json(),
            {"ok": True, "service": "fileora", "database": "ok"},
        )
        guest_session = self.client.get("/api/session").get_json()
        self.assertIsNone(guest_session["user"])
        self.assertTrue(guest_session["csrfToken"])
        self.assertEqual(self.client.get("/api/me/stats").status_code, 401)
        dashboard = self.client.get("/dashboard")
        self.assertEqual(dashboard.status_code, 302)
        self.assertIn("/login", dashboard.headers["Location"])

        # Register creates an Argon2id account and an authenticated session.
        self.register_web()
        dashboard = self.client.get("/dashboard")
        self.assertEqual(dashboard.status_code, 200)
        self.assertIn(b"data-orders-empty", dashboard.data)
        self.assertIn(b"js/dashboard.js?v=8", dashboard.data)
        me = self.client.get("/api/me").get_json()["user"]
        self.assertEqual(me["email"], self.email)
        self.assertEqual(me["name"], "Journey User")
        self.assertEqual(me["role"], "user")
        self.assertNotIn("password_hash", me)
        stored = self.db_one("SELECT password_hash FROM users WHERE id=?", (me["id"],))
        self.assertTrue(stored["password_hash"].startswith("$argon2id$"))
        self.assertNotIn(self.password, stored["password_hash"])

        # Profile update requires CSRF and is visible to the session.
        updated_email = f"updated-{uuid.uuid4().hex[:10]}@fileora.test"
        payload = {"name": "Updated Name", "email": updated_email}
        self.assertEqual(self.client.post("/api/account/profile", json=payload).status_code, 403)
        csrf = self.api_csrf()
        updated = self.client.post(
            "/api/account/profile",
            json=payload,
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.get_json()["user"], payload)
        self.assertEqual(self.client.get("/api/me").get_json()["user"]["email"], updated_email)

        # Logout is CSRF-protected, clears the session and redirects protected pages.
        self.assertEqual(self.client.post("/logout").status_code, 403)
        logged_out = self.client.post("/logout", headers={"X-CSRF-Token": csrf})
        self.assertEqual(logged_out.status_code, 302)
        self.assertIsNone(self.client.get("/api/me").get_json()["user"])
        self.assertEqual(self.client.get("/dashboard").status_code, 302)

        # The old email no longer signs in; the new one does with the original password.
        self.assertEqual(
            self.login_web(email=self.email, password=self.password).status_code, 401
        )
        self.assertEqual(
            self.login_web(email=updated_email, password="WrongPass123!").status_code, 401
        )
        logged_in = self.login_web(email=updated_email, password=self.password)
        self.assertEqual(logged_in.status_code, 302)
        self.assertEqual(logged_in.headers["Location"], "/")
        self.assertEqual(self.client.get("/dashboard").status_code, 200)

        # Password change validates the current password and replaces the stored hash.
        csrf = self.api_csrf()
        wrong_current = self.client.post(
            "/api/account/password",
            json={"current": "WrongPass123!", "new": self.new_password},
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(wrong_current.status_code, 400)
        changed = self.client.post(
            "/api/account/password",
            json={"current": self.password, "new": self.new_password},
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(changed.status_code, 200)
        self.assertTrue(changed.get_json()["ok"])
        self.client.post("/logout", headers={"X-CSRF-Token": csrf})
        self.assertEqual(
            self.login_web(email=updated_email, password=self.password).status_code, 401
        )
        self.assertEqual(
            self.login_web(email=updated_email, password=self.new_password).status_code, 302
        )

        # Mobile auth uses token rotation, never the website session cookie.
        mobile = self.app.test_client()
        login = mobile.post(
            "/api/mobile/auth/login",
            json={
                "email": updated_email,
                "password": self.new_password,
                "deviceName": "Integration Phone",
            },
        )
        self.assertEqual(login.status_code, 200, login.get_data(as_text=True))
        self.assertNotIn("Set-Cookie", login.headers)
        tokens = login.get_json()
        self.assertEqual(tokens["tokenType"], "Bearer")
        self.assertTrue(tokens["accessToken"])
        self.assertTrue(tokens["refreshToken"])

        bearer = {"Authorization": f"Bearer {tokens['accessToken']}"}
        mobile_me = mobile.get("/api/mobile/auth/me", headers=bearer)
        self.assertEqual(mobile_me.status_code, 200)
        self.assertEqual(mobile_me.get_json()["user"]["id"], me["id"])
        self.assertEqual(mobile_me.get_json()["user"]["email"], updated_email)
        self.assertEqual(mobile_me.get_json()["user"]["name"], "Updated Name")
        self.assertEqual(mobile.get("/api/me/jobs", headers=bearer).status_code, 200)
        self.assertEqual(
            mobile.get("/api/me/jobs", headers={"Authorization": "Bearer invalid"}).status_code,
            401,
        )

        rotated = mobile.post(
            "/api/mobile/auth/refresh", json={"refreshToken": tokens["refreshToken"]}
        )
        self.assertEqual(rotated.status_code, 200, rotated.get_data(as_text=True))
        rotated_tokens = rotated.get_json()
        self.assertNotEqual(rotated_tokens["refreshToken"], tokens["refreshToken"])

        # Replaying the old refresh token revokes the whole mobile session family.
        replay = mobile.post(
            "/api/mobile/auth/refresh", json={"refreshToken": tokens["refreshToken"]}
        )
        self.assertEqual(replay.status_code, 401)
        self.assertEqual(
            mobile.get(
                "/api/mobile/auth/me",
                headers={"Authorization": f"Bearer {rotated_tokens['accessToken']}"},
            ).status_code,
            401,
        )
        self.assertEqual(
            mobile.post(
                "/api/mobile/auth/refresh",
                json={"refreshToken": rotated_tokens["refreshToken"]},
            ).status_code,
            401,
        )

        # A fresh mobile sign-in can be explicitly logged out.
        second = mobile.post(
            "/api/mobile/auth/login",
            json={"email": updated_email, "password": self.new_password},
        ).get_json()
        logout = mobile.post(
            "/api/mobile/auth/logout", json={"refreshToken": second["refreshToken"]}
        )
        self.assertEqual(logout.status_code, 200)
        self.assertTrue(logout.get_json()["revoked"])
        self.assertEqual(
            mobile.get(
                "/api/mobile/auth/me",
                headers={"Authorization": f"Bearer {second['accessToken']}"},
            ).status_code,
            401,
        )

    # --- main journey -----------------------------------------------------
    def test_authenticated_conversion_job_journey(self):
        self.register_web(name="Job Owner")
        csrf = self.api_csrf()

        empty_stats = self.client.get("/api/me/stats").get_json()
        self.assertEqual(
            (empty_stats["total"], empty_stats["completed"], empty_stats["failed"], empty_stats["active"]),
            (0, 0, 0, 0),
        )
        empty_jobs = self.client.get("/api/me/jobs").get_json()
        self.assertEqual(empty_jobs["jobs"], [])
        self.assertEqual(empty_jobs["total"], 0)

        source = image_bytes(size=(320, 180))
        inspected = self.client.post(
            "/api/files/inspect",
            data={
                "tool_id": "resize-image",
                "file": (io.BytesIO(source), "journey.png", "image/png"),
            },
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(inspected.status_code, 200, inspected.get_data(as_text=True))
        inspection = inspected.get_json()
        self.assertEqual((inspection["name"], inspection["width"], inspection["height"]), ("journey.png", 320, 180))
        self.assertTrue(inspection["preview"].startswith("data:image/png;base64,"))

        missing_file = self.client.post(
            "/api/jobs",
            data={"tool_id": "resize-image"},
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(missing_file.status_code, 400)
        self.assertIn("Select at least one file", missing_file.get_json()["error"])

        unknown_tool = self.client.post(
            "/api/jobs",
            data={
                "tool_id": "does-not-exist",
                "files": (io.BytesIO(source), "journey.png", "image/png"),
            },
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(unknown_tool.status_code, 400)
        self.assertIn("Unknown tool", unknown_tool.get_json()["error"])

        submitted = self.client.post(
            "/api/jobs",
            data={
                "tool_id": "resize-image",
                "options": '{"width":"120"}',
                "files": (io.BytesIO(source), "journey.png", "image/png"),
            },
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(submitted.status_code, 202, submitted.get_data(as_text=True))
        queued = submitted.get_json()
        self.assertEqual(queued["status"], "QUEUED")
        self.assertEqual(queued["progress"], 15)
        job_id = queued["id"]

        finished = self.wait_for_job(job_id)
        self.assertEqual(finished["status"], "COMPLETED", finished)
        self.assertEqual(finished["progress"], 100)
        self.assertTrue(finished["can_download"])
        self.assertTrue(finished["download_url"])
        self.assertEqual(finished["tool"], "resize-image")

        download_url = finished["download_url"]
        downloaded = self.client.get(download_url)
        try:
            self.assertEqual(downloaded.status_code, 200)
            self.assertEqual(downloaded.mimetype, "image/png")
            self.assertIn("attachment", downloaded.headers.get("Content-Disposition", ""))
            self.assertIn("no-store", downloaded.headers.get("Cache-Control", ""))
            self.assertEqual(downloaded.headers.get("X-Content-Type-Options"), "nosniff")
            with Image.open(io.BytesIO(downloaded.data)) as output:
                self.assertEqual(output.width, 120)
                self.assertGreater(output.height, 0)
        finally:
            downloaded.close()

        stats = self.client.get("/api/me/stats").get_json()
        self.assertEqual((stats["total"], stats["completed"], stats["failed"], stats["active"]), (1, 1, 0, 0))
        self.assertEqual(stats["inputBytes"], len(source))
        self.assertGreater(stats["outputBytes"], 0)

        # History search/filter and clamped pagination.
        history = self.client.get(
            "/api/me/jobs?status=COMPLETED&q=journey&page=0&per_page=999"
        ).get_json()
        self.assertEqual(history["total"], 1)
        self.assertEqual(history["page"], 1)
        self.assertEqual(history["perPage"], 100)
        self.assertEqual([item["id"] for item in history["jobs"]], [job_id])
        self.assertEqual(
            self.client.get("/api/me/jobs?status=FAILED").get_json()["total"], 0
        )

        # Another signed-in user cannot read or download someone else's job.
        other = self.app.test_client()
        other_email = f"other-{uuid.uuid4().hex[:10]}@fileora.test"
        self.register_web(other, email=other_email, name="Other User")
        self.assertEqual(other.get(f"/api/jobs/{job_id}").status_code, 404)
        self.assertEqual(other.get(download_url).status_code, 404)
        self.assertEqual(other.get("/api/me/jobs").get_json()["total"], 0)

        # Purge removes the stored files and invalidates the download URL.
        purged = self.client.post(
            f"/api/jobs/{job_id}/purge", headers={"X-CSRF-Token": csrf}
        )
        self.assertEqual(purged.status_code, 200, purged.get_data(as_text=True))
        purge_payload = purged.get_json()
        self.assertTrue(purge_payload["purged"])
        self.assertGreaterEqual(purge_payload["deletedFiles"], 1)
        self.assertEqual(self.client.get(download_url).status_code, 404)
        after_purge = self.client.get(f"/api/jobs/{job_id}").get_json()
        self.assertFalse(after_purge["can_download"])
        self.assertIsNone(after_purge["download_url"])
        after_stats = self.client.get("/api/me/stats").get_json()
        self.assertEqual((after_stats["total"], after_stats["completed"]), (1, 1))
        self.assertEqual(after_stats["outputBytes"], 0)

    # --- payments journey -------------------------------------------------
    def test_cashfree_checkout_payment_receipt_and_refund_journey(self):
        self.register_web(name="Paying Customer")
        self.enable_cashfree()
        csrf = self.api_csrf()
        secret = self.app.config["CASHFREE_SECRET_KEY"]
        webhook_secret = self.app.config["CASHFREE_WEBHOOK_SECRET"]
        user_id = self.user_id_for(self.email)

        orders = self.client.get("/api/billing/orders").get_json()
        self.assertEqual(orders["orders"], [])

        # Checkout requires CSRF before any provider call or local order row.
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            no_csrf = self.client.post("/api/billing/checkout", json={"provider": "cashfree"})
        self.assertEqual(no_csrf.status_code, 403)
        mocked.assert_not_called()

        provider_requests = []

        def fake_create_order(req, timeout=0):
            provider_requests.append((req, timeout))
            payload = json.loads(req.data.decode("utf-8"))
            return FakeResponse(
                {
                    "order_id": payload["order_id"],
                    "payment_session_id": "session_integration_123",
                    "order_status": "ACTIVE",
                }
            )

        with patch("fileora.billing.urllib.request.urlopen", side_effect=fake_create_order):
            checkout = self.client.post(
                "/api/billing/checkout",
                json={"provider": "cashfree", "planTier": "PRO_10", "billingCycle": "monthly"},
                headers={"X-CSRF-Token": csrf},
            )
        self.assertEqual(checkout.status_code, 200, checkout.get_data(as_text=True))
        checkout_data = checkout.get_json()
        self.assertEqual(checkout_data["provider"], "cashfree")
        self.assertEqual(checkout_data["paymentSessionId"], "session_integration_123")
        self.assertEqual(checkout_data["amountInr"], 999)
        self.assertEqual(checkout_data["durationDays"], 30)
        self.assertEqual(checkout_data["plan"], "Pro")
        self.assertNotIn(secret, checkout.get_data(as_text=True))
        self.assertEqual(len(provider_requests), 1)
        self.assertEqual(provider_requests[0][0].get_method(), "POST")
        self.assertEqual(provider_requests[0][0].full_url, "https://sandbox.cashfree.com/pg/orders")
        order_id = checkout_data["orderId"]
        self.assertTrue(order_id.startswith("fileora_"))

        order = self.db_one("SELECT * FROM billing_orders WHERE order_id=?", (order_id,))
        self.assertEqual(order["status"], "PENDING")
        self.assertEqual(order["user_id"], user_id)
        self.assertEqual(order["amount_paise"], 99900)
        self.assertEqual(
            self.db_one("SELECT plan,pro_expires_at FROM users WHERE id=?", (user_id,))["plan"],
            "Free",
        )
        listed = self.client.get("/api/billing/orders").get_json()["orders"]
        self.assertEqual(listed, [], "pending attempts must not appear in paid history")
        early_receipt = self.client.get(f"/api/billing/orders/{order_id}/receipt")
        self.assertEqual(early_receipt.status_code, 400)

        # The status endpoint verifies with Cashfree, then activates Pro locally.
        provider_payload = {
            "order_id": order_id,
            "order_amount": 999.0,
            "order_currency": "INR",
            "order_status": "PAID",
        }
        with patch(
            "fileora.billing.urllib.request.urlopen",
            return_value=FakeResponse(provider_payload),
        ) as verified:
            status = self.client.get(f"/api/billing/orders/{order_id}")
        self.assertEqual(status.status_code, 200, status.get_data(as_text=True))
        status_data = status.get_json()
        self.assertTrue(status_data["paid"])
        self.assertEqual(status_data["status"], "PAID")
        self.assertTrue(status_data["updated"])
        self.assertTrue(status_data["proExpiresAt"])
        self.assertEqual(verified.call_count, 1)
        self.assertNotIn(secret, status.get_data(as_text=True))
        listed = self.client.get("/api/billing/orders").get_json()["orders"]
        self.assertEqual([(item["order_id"], item["status"]) for item in listed], [(order_id, "PAID")])

        # A pending attempt and a failed attempt must never mix into paid history.
        with patch("fileora.billing.urllib.request.urlopen", side_effect=fake_create_order):
            pending_checkout = self.client.post(
                "/api/billing/checkout",
                json={"provider": "cashfree", "planTier": "PLUS_5", "billingCycle": "monthly"},
                headers={"X-CSRF-Token": csrf},
            )
        self.assertEqual(pending_checkout.status_code, 200, pending_checkout.get_data(as_text=True))
        pending_id = pending_checkout.get_json()["orderId"]
        failure_body = json.dumps(
            {
                "type": "PAYMENT_FAILURE_WEBHOOK",
                "data": {"order": {"order_id": pending_id, "order_status": "FAILED"}},
            }
        ).encode("utf-8")
        failure_headers = self.cashfree_headers(failure_body, webhook_secret)
        failure_response = self.client.post("/api/webhooks/billing", data=failure_body, headers=failure_headers)
        self.assertEqual(failure_response.status_code, 200, failure_response.get_data(as_text=True))
        self.assertTrue(failure_response.get_json()["updated"])
        listed = self.client.get("/api/billing/orders").get_json()["orders"]
        self.assertEqual([item["order_id"] for item in listed], [order_id])

        user = self.db_one(
            "SELECT plan,plan_tier,pro_expires_at FROM users WHERE id=?", (user_id,)
        )
        self.assertEqual((user["plan"], user["plan_tier"]), ("Pro", "PRO_10"))
        expires = datetime.fromisoformat(user["pro_expires_at"])
        self.assertGreater(expires, datetime.now(timezone.utc) + timedelta(days=29))

        session = self.client.get("/api/session").get_json()
        self.assertEqual(session["user"]["effectivePlan"], "PRO")
        self.assertTrue(session["entitlements"]["adFree"])
        self.assertFalse(self.client.get("/api/ads").get_json()["showAds"])

        # A second status check is served from the local verified record.
        with patch("fileora.billing.urllib.request.urlopen") as mocked:
            again = self.client.get(f"/api/billing/orders/{order_id}")
        self.assertEqual(again.status_code, 200)
        self.assertTrue(again.get_json()["paid"])
        mocked.assert_not_called()

        # Paid orders expose a downloadable PDF receipt.
        receipt = self.client.get(f"/api/billing/orders/{order_id}/receipt")
        try:
            self.assertEqual(receipt.status_code, 200)
            self.assertEqual(receipt.mimetype, "application/pdf")
            self.assertIn(order_id, receipt.headers.get("Content-Disposition", ""))
            self.assertTrue(receipt.data.startswith(b"%PDF-"))
        finally:
            receipt.close()

        self.assertEqual(self.client.post("/api/billing/cancel-renewal").status_code, 403)
        cancelled = self.client.post(
            "/api/billing/cancel-renewal", headers={"X-CSRF-Token": csrf}
        )
        self.assertEqual(cancelled.status_code, 200)
        cancel_data = cancelled.get_json()
        self.assertTrue(cancel_data["ok"])
        self.assertTrue(cancel_data["cancelAtPeriodEnd"])
        self.assertFalse(cancel_data["autoRenew"])
        flags = self.db_one(
            "SELECT auto_renew,cancel_at_period_end FROM users WHERE id=?", (user_id,)
        )
        self.assertEqual((flags["auto_renew"], flags["cancel_at_period_end"]), (0, 1))

        # A verified full-refund webhook revokes Pro and is idempotent on replay.
        body = json.dumps(
            {
                "type": "REFUND_STATUS_WEBHOOK",
                "data": {
                    "refund": {
                        "order_id": order_id,
                        "refund_id": "rfnd_integration_1",
                        "refund_status": "SUCCESS",
                        "refund_amount": 999.0,
                        "refund_currency": "INR",
                    }
                },
            }
        ).encode("utf-8")
        headers = self.cashfree_headers(body, webhook_secret)
        refunded = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(refunded.status_code, 200, refunded.get_data(as_text=True))
        refund_data = refunded.get_json()
        self.assertTrue(refund_data["received"])
        self.assertTrue(refund_data["updated"])
        self.assertTrue(refund_data["revoked"])
        self.assertNotIn(webhook_secret, refunded.get_data(as_text=True))

        after = self.db_one(
            "SELECT plan,plan_tier,pro_expires_at FROM users WHERE id=?", (user_id,)
        )
        self.assertEqual((after["plan"], after["plan_tier"]), ("Free", "FREE"))
        self.assertIsNone(after["pro_expires_at"])
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "REFUNDED",
        )
        self.assertEqual(self.client.get("/api/billing/orders").get_json()["orders"], [])
        self.assertEqual(self.client.get(f"/api/billing/orders/{order_id}/receipt").status_code, 400)
        self.assertTrue(self.client.get("/api/ads").get_json()["showAds"])

        replay = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(replay.status_code, 200)
        self.assertTrue(replay.get_json().get("duplicate"))
        self.assertFalse(replay.get_json().get("updated"))
        self.assertEqual(
            self.db_one("SELECT plan FROM users WHERE id=?", (user_id,))["plan"], "Free"
        )

    def test_cashfree_failure_webhook_removes_order_from_paid_history(self):
        self.register_web()
        self.enable_cashfree()
        csrf = self.api_csrf()

        def fake_create_order(req, timeout=0):
            payload = json.loads(req.data.decode("utf-8"))
            return FakeResponse(
                {
                    "order_id": payload["order_id"],
                    "payment_session_id": "session_failure_1",
                    "order_status": "ACTIVE",
                }
            )

        with patch("fileora.billing.urllib.request.urlopen", side_effect=fake_create_order):
            checkout = self.client.post(
                "/api/billing/checkout",
                json={"provider": "cashfree", "planTier": "PRO_10", "billingCycle": "monthly"},
                headers={"X-CSRF-Token": csrf},
            )
        self.assertEqual(checkout.status_code, 200, checkout.get_data(as_text=True))
        order_id = checkout.get_json()["orderId"]
        self.assertEqual(self.client.get("/api/billing/orders").get_json()["orders"], [])

        body = json.dumps(
            {
                "type": "PAYMENT_FAILURE_WEBHOOK",
                "data": {"order": {"order_id": order_id, "order_status": "FAILED"}},
            }
        ).encode("utf-8")
        headers = self.cashfree_headers(body, self.app.config["CASHFREE_WEBHOOK_SECRET"])
        webhook = self.client.post("/api/webhooks/billing", data=body, headers=headers)
        self.assertEqual(webhook.status_code, 200, webhook.get_data(as_text=True))
        self.assertTrue(webhook.get_json()["updated"])
        self.assertEqual(
            self.db_one("SELECT status FROM billing_orders WHERE order_id=?", (order_id,))["status"],
            "FAILED",
        )
        self.assertEqual(self.client.get("/api/billing/orders").get_json()["orders"], [])
        self.assertEqual(self.client.get(f"/api/billing/orders/{order_id}").get_json()["status"], "FAILED")
        diagnostics = self.client.get("/api/billing/orders?include_unpaid=1").get_json()["orders"]
        self.assertEqual([item["status"] for item in diagnostics], ["FAILED"])

    # --- key APIs and access boundaries ----------------------------------
    def test_key_api_contracts_and_access_boundaries(self):
        client = self.app.test_client()

        health = client.get("/health", headers={"X-Request-ID": "integration-health-1"})
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.headers.get("X-Request-ID"), "integration-health-1")
        self.assertIn("no-store", health.headers.get("Cache-Control", ""))
        self.assertEqual(
            health.get_json(),
            {"ok": True, "service": "fileora", "database": "ok"},
        )

        tools = client.get("/api/tools").get_json()
        tool_ids = {tool["id"] for tool in tools["tools"]}
        self.assertIn("resize-image", tool_ids)
        self.assertIn("protect-pdf", tool_ids)
        self.assertEqual(
            set(tools["guestTools"]), {"merge-pdf", "split-pdf", "compress-pdf"}
        )

        session = client.get("/api/session").get_json()
        self.assertIsNone(session["user"])
        self.assertEqual(session["plan"]["effective"], "FREE")
        self.assertEqual(
            set(session["guestTools"]), {"merge-pdf", "split-pdf", "compress-pdf"}
        )
        self.assertTrue(client.get("/api/ads").get_json()["showAds"])

        # Anonymous access to protected JSON APIs is rejected consistently.
        for path in (
            "/api/me/stats",
            "/api/me/jobs",
            "/api/billing/orders",
            "/api/admin/summary",
            "/api/mobile/auth/me",
        ):
            response = client.get(path)
            self.assertEqual(response.status_code, 401, path)
            self.assertIn("error", response.get_json())
        admin_page = client.get("/admin")
        self.assertEqual(admin_page.status_code, 302)
        self.assertIn("/login", admin_page.headers["Location"])

        # A regular signed-in user is denied every admin API and page.
        key_email = f"key-api-{uuid.uuid4().hex[:10]}@fileora.test"
        self.register_web(client, email=key_email, name="Key API User")
        user = client.get("/api/me").get_json()["user"]
        self.assertEqual(user["email"], key_email)
        self.assertNotIn("password_hash", user)
        for path in ADMIN_GET_ENDPOINTS:
            response = client.get(path)
            self.assertEqual(response.status_code, 403, path)
            self.assertEqual(response.get_json()["error"], "Administrator access required.")
        denied_page = client.get("/admin")
        self.assertEqual(denied_page.status_code, 302)
        self.assertTrue(denied_page.headers["Location"].endswith("/dashboard"))

        # Admin role from the database unlocks the admin summary and user list.
        self.db_execute("UPDATE users SET role='admin' WHERE id=?", (user["id"],))
        summary = client.get("/api/admin/summary")
        self.assertEqual(summary.status_code, 200)
        summary_data = summary.get_json()
        self.assertGreaterEqual(summary_data["users"], 1)
        self.assertIn("byStatus", summary_data)
        self.assertIn("byTool", summary_data)
        self.assertEqual(client.get("/admin").status_code, 200)

        users = client.get(
            f"/api/admin/users?q={key_email}&page=0&per_page=999"
        ).get_json()
        self.assertEqual(users["page"], 1)
        self.assertEqual(users["perPage"], 100)
        self.assertEqual(users["total"], 1)
        self.assertEqual(users["users"][0]["email"], key_email)
        self.assertEqual(users["users"][0]["role"], "admin")


if __name__ == "__main__":
    unittest.main()
