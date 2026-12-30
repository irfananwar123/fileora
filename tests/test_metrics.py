"""Phase 2: p95 latency, error-rate metrics, alert thresholds and dashboard APIs."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
import uuid
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db  # noqa: E402
from fileora.metrics import (  # noqa: E402
    RequestMetrics,
    metrics_text,
    percentile,
    reset_metrics,
    snapshot,
)


class FakeWebhookResponse:
    def __init__(self) -> None:
        self.body = b"ok"

    def read(self, *_args):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False


class MetricsUnitTests(unittest.TestCase):
    def test_percentile_nearest_rank(self):
        values = [float(value) for value in range(1, 101)]
        self.assertEqual(percentile(values, 0.50), 50.0)
        self.assertEqual(percentile(values, 0.95), 95.0)
        self.assertEqual(percentile(values, 0.99), 99.0)
        self.assertEqual(percentile([], 0.95), 0.0)
        self.assertEqual(percentile([42.0], 0.95), 42.0)

    def test_snapshot_computes_latency_error_rate_and_routes(self):
        metrics = RequestMetrics()
        config = {
            "METRICS_WINDOW_SECONDS": 60,
            "METRICS_MIN_SAMPLES": 100,
            "METRICS_P95_THRESHOLD_MS": 500,
            "METRICS_ERROR_RATE_THRESHOLD": 0.5,
        }
        now = 1000.0
        for index in range(20):
            metrics.record(
                method="GET", route="/api/jobs", status=200,
                duration_ms=10.0 + index, config=config, now=now,
            )
        for index in range(4):
            metrics.record(
                method="POST", route="/api/jobs", status=503,
                duration_ms=200.0 + index, config=config, now=now + 1,
            )
        # Old sample outside the 60s window must be ignored.
        metrics.record(
            method="GET", route="/api/old", status=500,
            duration_ms=9999.0, config=config, now=now - 120,
        )
        snap = metrics.snapshot(config=config, now=now + 2)
        self.assertEqual(snap["requestCount"], 24)
        self.assertEqual(snap["errorCount"], 4)
        self.assertEqual(snap["clientErrorCount"], 0)
        self.assertAlmostEqual(snap["errorRate"], round(4 / 24, 4))
        self.assertGreater(snap["latencyMs"]["p95"], 200.0)
        self.assertEqual(snap["statusClasses"]["2xx"], 20)
        self.assertEqual(snap["statusClasses"]["5xx"], 4)
        routes = {item["route"]: item for item in snap["routes"]}
        self.assertEqual(routes["GET /api/jobs"]["count"], 20)
        self.assertEqual(routes["GET /api/jobs"]["errors"], 0)
        self.assertEqual(routes["POST /api/jobs"]["count"], 4)
        self.assertEqual(routes["POST /api/jobs"]["errors"], 4)
        self.assertNotIn("GET /api/old", routes)
        self.assertEqual(snap["breached"], [])
        self.assertIn("fileora_http_request_duration_ms", metrics_text(snap))

    def test_latency_alert_fires_and_respects_cooldown(self):
        metrics = RequestMetrics()
        config = {
            "METRICS_WINDOW_SECONDS": 300,
            "METRICS_MIN_SAMPLES": 5,
            "METRICS_P95_THRESHOLD_MS": 100,
            "METRICS_ERROR_RATE_THRESHOLD": 0.5,
            "METRICS_ALERT_COOLDOWN_SECONDS": 60,
        }
        fired = []
        for index in range(5):
            fired.extend(metrics.record(
                method="GET", route="/slow", status=200, duration_ms=250.0,
                config=config, now=1000.0 + index * 6,
            ))
        self.assertEqual(len(fired), 1)
        self.assertEqual(fired[0]["type"], "latency_p95")
        self.assertEqual(fired[0]["value"], 250.0)
        self.assertEqual(fired[0]["threshold"], 100.0)

        again = metrics.record(
            method="GET", route="/slow", status=200, duration_ms=250.0,
            config=config, now=1040.0,
        )
        self.assertEqual(again, [])
        after_cooldown = metrics.record(
            method="GET", route="/slow", status=200, duration_ms=250.0,
            config=config, now=1100.0,
        )
        self.assertEqual(len(after_cooldown), 1)
        self.assertEqual(after_cooldown[0]["type"], "latency_p95")

    def test_error_rate_alert_fires_only_with_enough_samples(self):
        metrics = RequestMetrics()
        config = {
            "METRICS_WINDOW_SECONDS": 300,
            "METRICS_MIN_SAMPLES": 4,
            "METRICS_P95_THRESHOLD_MS": 5000,
            "METRICS_ERROR_RATE_THRESHOLD": 0.25,
            "METRICS_ALERT_COOLDOWN_SECONDS": 60,
        }
        self.assertEqual(
            metrics.record(
                method="GET", route="/broken", status=500, duration_ms=5.0,
                config=config, now=1000.0,
            ),
            [],
        )
        fired = []
        for index in range(1, 4):
            fired.extend(metrics.record(
                method="GET", route="/broken", status=500, duration_ms=5.0,
                config=config, now=1000.0 + index * 6,
            ))
        self.assertEqual([alert["type"] for alert in fired], ["error_rate"])
        snap = metrics.snapshot(config=config, now=1020.0)
        self.assertEqual(snap["breached"], ["error_rate"])
        self.assertEqual(snap["alerts"][0]["severity"], "error")

    def test_healthy_traffic_does_not_alert(self):
        metrics = RequestMetrics()
        config = {
            "METRICS_WINDOW_SECONDS": 300,
            "METRICS_MIN_SAMPLES": 3,
            "METRICS_P95_THRESHOLD_MS": 1000,
            "METRICS_ERROR_RATE_THRESHOLD": 0.1,
        }
        for index in range(5):
            self.assertEqual(
                metrics.record(
                    method="GET", route="/ok", status=200, duration_ms=20.0,
                    config=config, now=1000.0 + index * 10,
                ),
                [],
            )
        snap = metrics.snapshot(config=config, now=1100.0)
        self.assertEqual(snap["breached"], [])
        self.assertEqual(snap["errorRate"], 0.0)

    def test_webhook_delivery_posts_alert_payload(self):
        captured = {}

        def fake_urlopen(request, timeout=0):
            captured["url"] = request.full_url
            captured["body"] = json.loads(request.data.decode("utf-8"))
            captured["timeout"] = timeout
            return FakeWebhookResponse()

        alert = {"type": "latency_p95", "message": "p95 latency high", "severity": "error"}
        with patch("fileora.metrics.urllib.request.urlopen", side_effect=fake_urlopen):
            RequestMetrics._deliver_webhook("https://hooks.example.test/alert", alert)
        self.assertEqual(captured["url"], "https://hooks.example.test/alert")
        self.assertEqual(captured["timeout"], 5)
        self.assertIn("File to PDF", captured["body"]["text"])
        self.assertEqual(captured["body"]["alert"]["type"], "latency_p95")

    def test_webhook_rejects_non_http_schemes(self):
        with patch("fileora.metrics.urllib.request.urlopen") as mocked:
            RequestMetrics._deliver_webhook("file:///etc/passwd", {"type": "x"})
            RequestMetrics._deliver_webhook("not-a-url", {"type": "x"})
        mocked.assert_not_called()


class MetricsEndpointTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-metrics-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "metrics-test-secret-key-0123456789"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = os.environ.get("FILEORA_TEST_DATABASE_URL", "").strip()
            DB_SSLMODE = os.environ.get("FILEORA_DB_SSLMODE", "").strip()
            DB_POOL_MIN = 1
            DB_POOL_MAX = 2
            DB_POOL_TIMEOUT = 1
            PROXY_COUNT = 0
            JOB_WORKERS = 1
            JOB_POLL_SECONDS = 0.2
            METRICS_WINDOW_SECONDS = 300
            METRICS_MIN_SAMPLES = 1
            METRICS_P95_THRESHOLD_MS = 5000
            METRICS_ERROR_RATE_THRESHOLD = 0.5
            METRICS_ALERT_COOLDOWN_SECONDS = 300
            METRICS_TOKEN = ""
            ALERT_WEBHOOK_URL = ""

        cls.app = create_app(TestConfig)
        with cls.app.app_context():
            conn = connect_db()
            try:
                cls.admin_id = uuid.uuid4().hex
                cls.admin_email = f"metrics-admin-{uuid.uuid4().hex[:8]}@fileora.test"
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
                    "VALUES (?,?,?,?,?,?,?)",
                    (
                        cls.admin_id, "Metrics Admin", cls.admin_email, "x", "admin", "Free",
                        datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    ),
                )
                conn.commit()
            finally:
                conn.close()

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    def setUp(self):
        reset_metrics()
        self.client = self.app.test_client()
        self._saved = {
            key: self.app.config.get(key) for key in ("METRICS_TOKEN", "ALERT_WEBHOOK_URL")
        }

    def tearDown(self):
        reset_metrics()
        for key, value in self._saved.items():
            self.app.config[key] = value

    def test_metrics_endpoint_exposes_prometheus_text_after_requests(self):
        self.assertEqual(self.client.get("/api/session").status_code, 200)
        response = self.client.get("/metrics")
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/plain", response.headers["Content-Type"])
        body = response.get_data(as_text=True)
        self.assertIn("fileora_http_requests_total", body)
        self.assertIn("fileora_http_request_duration_ms", body)
        self.assertIn('quantile="0.95"', body)
        self.assertIn("fileora_http_lifetime_requests_total", body)
        self.assertIn("fileora_http_active_alerts", body)
        self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_metrics_token_guard(self):
        self.app.config["METRICS_TOKEN"] = "metrics-secret-token-value"
        denied = self.client.get("/metrics")
        self.assertEqual(denied.status_code, 401)
        self.assertIn("Bearer", denied.headers.get("WWW-Authenticate", ""))
        allowed = self.client.get(
            "/metrics", headers={"Authorization": "Bearer metrics-secret-token-value"}
        )
        self.assertEqual(allowed.status_code, 200)
        header_allowed = self.client.get(
            "/metrics", headers={"X-Metrics-Token": "metrics-secret-token-value"}
        )
        self.assertEqual(header_allowed.status_code, 200)

    def test_admin_metrics_requires_admin_and_returns_snapshot(self):
        anonymous = self.client.get("/api/admin/metrics")
        self.assertEqual(anonymous.status_code, 401)
        with self.client.session_transaction() as session:
            session["uid"] = self.admin_id
            session["csrf_token"] = "metrics-csrf-token"
        response = self.client.get("/api/admin/metrics")
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        data = response.get_json()
        for key in (
            "requestCount", "errorRate", "latencyMs", "thresholds", "breached",
            "alerts", "routes", "lifetime",
        ):
            self.assertIn(key, data)
        self.assertIn("p95", data["latencyMs"])
        self.assertEqual(data["thresholds"]["p95Ms"], 5000.0)

    def test_failed_request_is_counted_in_error_rate(self):
        self.app.config["METRICS_MIN_SAMPLES"] = 100
        response = self.client.post("/api/mobile/auth/login", json={})
        self.assertEqual(response.status_code, 400)
        unknown = self.client.get("/api/does-not-exist-" + uuid.uuid4().hex)
        self.assertEqual(unknown.status_code, 404)
        snap = snapshot(self.app.config)
        self.assertGreaterEqual(snap["requestCount"], 2)
        self.assertGreaterEqual(snap["clientErrorCount"], 1)

    def test_admin_dashboard_includes_reliability_panel(self):
        with self.client.session_transaction() as session:
            session["uid"] = self.admin_id
            session["csrf_token"] = "metrics-csrf-token"
        page = self.client.get("/admin")
        self.assertEqual(page.status_code, 200)
        html = page.get_data(as_text=True)
        self.assertIn('data-metrics-card', html)
        self.assertIn('data-metrics="p95"', html)
        self.assertIn('data-metrics="errorRate"', html)


if __name__ == "__main__":
    unittest.main()
