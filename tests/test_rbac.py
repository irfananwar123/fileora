"""Phase 1: server-enforced admin/user RBAC and owner-only resource access."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, query_all, query_one, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402

ADMIN_GET_ENDPOINTS = (
    "/api/admin/summary",
    "/api/admin/users",
    "/api/admin/jobs",
    "/api/admin/events",
    "/api/admin/settings",
)


class RbacTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-rbac-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "rbac-test-secret"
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

        cls.app = create_app(TestConfig)
        cls.password = "StrongPass123!"

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_rate_limits()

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

    def db_all(self, sql: str, params: tuple = ()):
        with self.app.app_context():
            conn = connect_db()
            try:
                return query_all(conn, sql, params)
            finally:
                conn.close()

    def create_user(self, *, role: str = "user", email: str | None = None) -> tuple[str, str]:
        user_id = uuid.uuid4().hex
        user_email = email or f"rbac-{uuid.uuid4().hex[:10]}@fileora.test"
        self.db_execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            (user_id, "RBAC Tester", user_email, hash_password(self.password), role, "Free", utcnow()),
        )
        return user_id, user_email

    def signed_in_client(self, user_id: str):
        client = self.app.test_client()
        with client.session_transaction() as session:
            session["uid"] = user_id
            session.permanent = True
        return client

    def api_csrf(self, client) -> str:
        response = client.get("/api/session")
        self.assertEqual(response.status_code, 200)
        return response.get_json()["csrfToken"]

    def csrf_from_page(self, client) -> str:
        import re

        page = client.get("/login")
        match = re.search(r'name="csrf-token" content="([^"]+)"', page.text)
        self.assertIsNotNone(match)
        return match.group(1)

    # --- admin API and pages ---------------------------------------------
    def test_admin_api_requires_authentication(self):
        client = self.app.test_client()
        for path in ADMIN_GET_ENDPOINTS:
            response = client.get(path)
            self.assertEqual(response.status_code, 401, path)
            self.assertIn("sign in", response.get_json()["error"].lower())
        token = self.api_csrf(client)
        headers = {"X-CSRF-Token": token}
        # Without a CSRF token the write is rejected before authentication.
        self.assertEqual(client.post("/api/admin/settings", json={"max_file_mb": "999"}).status_code, 403)
        self.assertEqual(client.post("/api/admin/settings", json={"max_file_mb": "999"}, headers=headers).status_code, 401)
        self.assertEqual(client.post("/api/admin/users/x/role", json={"role": "admin"}, headers=headers).status_code, 401)
        self.assertEqual(client.post("/api/admin/users/x/plan", json={"plan": "pro"}, headers=headers).status_code, 401)
        self.assertEqual(client.post("/api/admin/simulate-tier", json={"planTier": "PRO_10"}, headers=headers).status_code, 401)

    def test_admin_page_and_dashboard_require_login(self):
        client = self.app.test_client()
        admin_page = client.get("/admin")
        self.assertEqual(admin_page.status_code, 302)
        self.assertIn("/login", admin_page.headers["Location"])
        dashboard = client.get("/dashboard")
        self.assertEqual(dashboard.status_code, 302)
        self.assertIn("/login", dashboard.headers["Location"])

    def test_non_admin_is_blocked_by_the_server_everywhere(self):
        user_id, email = self.create_user(role="user")
        client = self.signed_in_client(user_id)
        token = self.api_csrf(client)
        headers = {"X-CSRF-Token": token}
        for path in ADMIN_GET_ENDPOINTS:
            response = client.get(path)
            self.assertEqual(response.status_code, 403, path)
            self.assertEqual(response.get_json()["error"], "Administrator access required.")
        page = client.get("/admin")
        self.assertEqual(page.status_code, 302)
        self.assertTrue(page.headers["Location"].endswith("/dashboard"))
        self.assertEqual(client.get("/dashboard").status_code, 200)

        settings = client.post(
            "/api/admin/settings", json={"max_file_mb": "500"}, headers=headers
        )
        self.assertEqual(settings.status_code, 403)
        role = client.post(f"/api/admin/users/{user_id}/role", json={"role": "admin"}, headers=headers)
        self.assertEqual(role.status_code, 403)
        plan = client.post(f"/api/admin/users/{user_id}/plan", json={"plan": "pro"}, headers=headers)
        self.assertEqual(plan.status_code, 403)
        sim = client.post("/api/admin/simulate-tier", json={"planTier": "PRO_10"}, headers=headers)
        self.assertEqual(sim.status_code, 403)
        # None of the blocked writes changed state.
        row = self.db_one("SELECT role,plan FROM users WHERE id=?", (user_id,))
        self.assertEqual((row["role"], row["plan"]), ("user", "Free"))

    def test_promotion_and_demotion_take_effect_immediately(self):
        user_id, _ = self.create_user(role="user")
        client = self.signed_in_client(user_id)
        self.assertEqual(client.get("/api/admin/summary").status_code, 403)
        self.assertEqual(client.get("/admin").status_code, 302)

        self.db_execute("UPDATE users SET role='admin' WHERE id=?", (user_id,))
        self.assertEqual(client.get("/api/admin/summary").status_code, 200)
        self.assertEqual(client.get("/admin").status_code, 200)

        self.db_execute("UPDATE users SET role='user' WHERE id=?", (user_id,))
        self.assertEqual(client.get("/api/admin/summary").status_code, 403)
        self.assertEqual(client.get("/admin").status_code, 302)
        self.assertTrue(client.get("/admin").headers["Location"].endswith("/dashboard"))

    def test_login_session_carries_no_role_or_plan(self):
        _, email = self.create_user(role="user")
        client = self.app.test_client()
        token = self.csrf_from_page(client)
        response = client.post(
            "/login", data={"csrf_token": token, "email": email, "password": self.password}
        )
        self.assertEqual(response.status_code, 302)
        with client.session_transaction() as session:
            self.assertIn("uid", session)
            self.assertNotIn("role", session)
            self.assertNotIn("plan", session)

    def test_admin_cannot_change_own_role(self):
        admin_id, _ = self.create_user(role="admin")
        client = self.signed_in_client(admin_id)
        token = self.api_csrf(client)
        response = client.post(
            f"/api/admin/users/{admin_id}/role",
            json={"role": "user"},
            headers={"X-CSRF-Token": token},
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("own administrator role", response.get_json()["error"])
        self.assertEqual(self.db_one("SELECT role FROM users WHERE id=?", (admin_id,))["role"], "admin")

    def test_role_endpoint_validates_input_and_existing_admin_survives(self):
        admin_id, _ = self.create_user(role="admin")
        target_id, _ = self.create_user(role="user")
        client = self.signed_in_client(admin_id)
        token = self.api_csrf(client)
        headers = {"X-CSRF-Token": token}

        invalid = client.post(f"/api/admin/users/{target_id}/role", json={"role": "superuser"}, headers=headers)
        self.assertEqual(invalid.status_code, 400)
        missing = client.post("/api/admin/users/does-not-exist/role", json={"role": "admin"}, headers=headers)
        self.assertEqual(missing.status_code, 404)

        promote = client.post(f"/api/admin/users/{target_id}/role", json={"role": "admin"}, headers=headers)
        self.assertEqual(promote.status_code, 200)
        self.assertEqual(self.db_one("SELECT role FROM users WHERE id=?", (target_id,))["role"], "admin")

        # The target admin can demote the original admin while another admin remains.
        other_client = self.signed_in_client(target_id)
        other_token = self.api_csrf(other_client)
        demote = other_client.post(
            f"/api/admin/users/{admin_id}/role",
            json={"role": "user"},
            headers={"X-CSRF-Token": other_token},
        )
        self.assertEqual(demote.status_code, 200)
        self.assertEqual(self.db_one("SELECT role FROM users WHERE id=?", (admin_id,))["role"], "user")

    def test_admin_plan_endpoint_validates_input(self):
        admin_id, _ = self.create_user(role="admin")
        target_id, _ = self.create_user(role="user")
        client = self.signed_in_client(admin_id)
        token = self.api_csrf(client)
        headers = {"X-CSRF-Token": token}
        invalid = client.post(f"/api/admin/users/{target_id}/plan", json={"plan": "gold"}, headers=headers)
        self.assertEqual(invalid.status_code, 400)
        missing = client.post("/api/admin/users/does-not-exist/plan", json={"plan": "pro"}, headers=headers)
        self.assertEqual(missing.status_code, 404)
        free = client.post(f"/api/admin/users/{target_id}/plan", json={"plan": "free"}, headers=headers)
        self.assertEqual(free.status_code, 200)

    # --- owner-only resources --------------------------------------------
    def insert_job(self, user_id: str) -> tuple[str, Path]:
        job_id = uuid.uuid4().hex
        uploads = Path(self.app.config["UPLOAD_ROOT"])
        job_dir = uploads / job_id
        (job_dir / "source").mkdir(parents=True, exist_ok=True)
        (job_dir / "source" / "001.pdf").write_bytes(b"%PDF-1.4\n%source\n")
        (job_dir / "output").mkdir(parents=True, exist_ok=True)
        output = job_dir / "output" / "merged.pdf"
        output.write_bytes(b"%PDF-1.4\n%test\n")
        now = utcnow()
        self.db_execute(
            "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,"
            "output_name,output_path,output_bytes,progress,message,options,created_at,completed_at,heartbeat_at,attempts) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (job_id, user_id, "merge-pdf", "COMPLETED", '["in.pdf"]', 1, 10,
             "merged.pdf", str(output), 16, 100, "Done", "{}", now, now, now, 1),
        )
        return job_id, output

    def test_job_get_cancel_download_and_purge_are_owner_only(self):
        owner_id, _ = self.create_user(role="user")
        other_id, _ = self.create_user(role="user")
        admin_id, _ = self.create_user(role="admin")
        job_id, output = self.insert_job(owner_id)

        other = self.signed_in_client(other_id)
        other_token = self.api_csrf(other)
        self.assertEqual(other.get(f"/api/jobs/{job_id}").status_code, 404)
        self.assertEqual(other.get(f"/api/jobs/{job_id}/download").status_code, 404)
        self.assertEqual(
            other.post(f"/api/jobs/{job_id}/cancel", headers={"X-CSRF-Token": other_token}).status_code, 404
        )
        self.assertEqual(
            other.post(f"/api/jobs/{job_id}/purge", headers={"X-CSRF-Token": other_token}).status_code, 404
        )
        self.assertTrue(output.exists(), "another user must not delete the owner's file")

        owner = self.signed_in_client(owner_id)
        self.assertEqual(owner.get(f"/api/jobs/{job_id}").status_code, 200)
        download = owner.get(f"/api/jobs/{job_id}/download")
        self.assertEqual(download.status_code, 200)
        self.assertEqual(download.headers.get("Cache-Control"), "private, no-store, max-age=0")
        download.close()

        admin = self.signed_in_client(admin_id)
        self.assertEqual(admin.get(f"/api/jobs/{job_id}").status_code, 200)

    def test_owner_purge_deletes_the_job_directory_and_clears_output(self):
        owner_id, _ = self.create_user()
        job_id, output = self.insert_job(owner_id)
        job_dir = output.parent.parent
        owner = self.signed_in_client(owner_id)
        token = self.api_csrf(owner)
        response = owner.post(f"/api/jobs/{job_id}/purge", headers={"X-CSRF-Token": token})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["purged"])
        self.assertFalse(job_dir.exists(), "purge must delete the job's own upload/output directory")
        row = self.db_one("SELECT output_path,output_name FROM jobs WHERE id=?", (job_id,))
        self.assertIsNone(row["output_path"])
        self.assertIsNone(row["output_name"])
        self.assertEqual(owner.get(f"/api/jobs/{job_id}/download").status_code, 404)

        # purge-all removes every remaining job directory for that user only.
        keep_id, keep_output = self.insert_job(owner_id)
        other_id, _ = self.create_user()
        other_job, other_output = self.insert_job(other_id)
        response = owner.post("/api/jobs/purge-all", headers={"X-CSRF-Token": token})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(keep_output.parent.parent.exists())
        self.assertTrue(other_output.exists(), "purge-all must not touch another user's files")
        self.assertTrue(other_output.parent.parent.exists())

    def insert_order(self, user_id: str, *, status: str = "PAID") -> str:
        order_id = f"fileora_rbac_{uuid.uuid4().hex[:12]}"
        now = utcnow()
        self.db_execute(
            "INSERT INTO billing_orders "
            "(order_id,provider,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at,paid_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (order_id, "cashfree", user_id, "Pro", 99900, "INR", 30, status, now, now, now if status == "PAID" else None),
        )
        return order_id

    def test_billing_orders_and_receipts_are_owner_only(self):
        owner_id, _ = self.create_user()
        other_id, _ = self.create_user()
        order_id = self.insert_order(owner_id)

        other = self.signed_in_client(other_id)
        self.assertEqual(other.get(f"/api/billing/orders/{order_id}").status_code, 404)
        self.assertEqual(other.get(f"/api/billing/orders/{order_id}/receipt").status_code, 404)
        listed = other.get("/api/billing/orders")
        self.assertEqual(listed.status_code, 200)
        self.assertNotIn(order_id, [item["order_id"] for item in listed.get_json()["orders"]])

        owner = self.signed_in_client(owner_id)
        self.assertEqual(owner.get(f"/api/billing/orders/{order_id}").status_code, 200)
        receipt = owner.get(f"/api/billing/orders/{order_id}/receipt")
        self.assertEqual(receipt.status_code, 200)
        self.assertTrue(receipt.data.startswith(b"%PDF"))
        receipt.close()

    def test_account_api_requires_login(self):
        anonymous = self.app.test_client()
        self.assertEqual(anonymous.get("/api/me/stats").status_code, 401)
        self.assertEqual(anonymous.get("/api/me/jobs").status_code, 401)
        self.assertEqual(anonymous.get("/api/billing/orders").status_code, 401)
        headers = {"X-CSRF-Token": self.api_csrf(anonymous)}
        self.assertEqual(
            anonymous.post("/api/account/profile", json={"name": "X", "email": "x@y.zz"}, headers=headers).status_code,
            401,
        )
        self.assertEqual(
            anonymous.post("/api/account/password", json={"current": "a", "new": "b"}, headers=headers).status_code,
            401,
        )
        self.assertEqual(anonymous.post("/api/billing/cancel-renewal", headers=headers).status_code, 401)
        self.assertEqual(anonymous.post("/api/jobs", headers=headers).status_code, 401)
        self.assertEqual(anonymous.post("/api/files/inspect", headers=headers).status_code, 401)

    # --- mobile bearer RBAC ----------------------------------------------
    def mobile_login(self, email: str) -> str:
        response = self.app.test_client().post(
            "/api/mobile/auth/login", json={"email": email, "password": self.password}
        )
        self.assertEqual(response.status_code, 200)
        return response.get_json()["accessToken"]

    def test_mobile_bearer_admin_access_uses_database_role(self):
        user_id, email = self.create_user(role="user")
        token = self.mobile_login(email)
        client = self.app.test_client()
        headers = {"Authorization": f"Bearer {token}"}
        self.assertEqual(client.get("/api/admin/summary", headers=headers).status_code, 403)

        self.db_execute("UPDATE users SET role='admin' WHERE id=?", (user_id,))
        self.assertEqual(client.get("/api/admin/summary", headers=headers).status_code, 200)

        self.db_execute("UPDATE users SET role='user' WHERE id=?", (user_id,))
        self.assertEqual(client.get("/api/admin/summary", headers=headers).status_code, 403)


if __name__ == "__main__":
    unittest.main()
