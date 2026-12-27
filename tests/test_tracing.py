"""Phase 2: OpenTelemetry tracing for requests, outbound calls and log correlation."""

from __future__ import annotations

import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error
import uuid
from contextlib import redirect_stderr
from pathlib import Path
from unittest.mock import patch

from flask import Flask

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from opentelemetry.sdk.trace.export import SimpleSpanProcessor  # noqa: E402
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter  # noqa: E402
from opentelemetry.trace import SpanKind, StatusCode  # noqa: E402

from fileora import billing, create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import connect_db, utcnow  # noqa: E402
from fileora.rate_limit import reset_rate_limits  # noqa: E402
from fileora.security import hash_password  # noqa: E402
from fileora.tracing import configure_tracing  # noqa: E402


class FakeUrlResponse:
    def __init__(self, body: bytes, status: int = 200):
        self._body = body
        self.status = status

    def read(self) -> bytes:
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False


class TracingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-trace-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "tracing-test-secret-0123456789abcdef"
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
            OTEL_ENABLED = True
            OTEL_SERVICE_NAME = "fileora-test"
            OTEL_EXPORTER_OTLP_ENDPOINT = ""

        cls.app = create_app(TestConfig)
        cls.exporter = InMemorySpanExporter()
        cls.provider = cls.app.extensions["tracer_provider"]
        cls.provider.add_span_processor(SimpleSpanProcessor(cls.exporter))

        @cls.app.get("/_trace_500")
        def _trace_500():
            return {"error": "boom"}, 500

        @cls.app.get("/_trace_cashfree")
        def _trace_cashfree():
            fake = FakeUrlResponse(b'{"order_status":"PAID"}', status=200)
            with patch("fileora.billing.urllib.request.urlopen", return_value=fake):
                data = billing._request_json(
                    "GET",
                    "https://api.cashfree.com/pg/orders/order_123?token=query-secret-value",
                    headers={"x-client-secret": "provider-secret-value"},
                    timeout=5,
                )
            return data

        @cls.app.get("/_trace_cashfree_error")
        def _trace_cashfree_error():
            url = "https://api.cashfree.com/pg/orders/order_456?token=query-secret-value"
            error = urllib.error.HTTPError(
                url,
                429,
                "Too Many Requests",
                None,
                io.BytesIO(b'{"message":"denied token=body-secret-value"}'),
            )
            with patch("fileora.billing.urllib.request.urlopen", side_effect=error):
                try:
                    billing._request_json(
                        "GET", url, headers={"x-client-secret": "provider-secret-value"}, timeout=5
                    )
                except billing.CashfreeError:
                    return {"error": "upstream failed"}, 502
            return {"unexpected": True}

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
        self.exporter.clear()
        self.email = f"trace-{uuid.uuid4().hex[:10]}@fileora.test"
        self.user_id = uuid.uuid4().hex
        with self.app.app_context():
            conn = connect_db()
            try:
                conn.execute(
                    "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
                    (self.user_id, "Trace Tester", self.email, hash_password(self.password), "user", "Free", utcnow()),
                )
                conn.commit()
            finally:
                conn.close()

    def server_spans(self):
        return [span for span in self.exporter.get_finished_spans() if span.kind == SpanKind.SERVER]

    def capture(self, callback):
        buffer = io.StringIO()
        with redirect_stderr(buffer):
            result = callback()
        entries = []
        for line in buffer.getvalue().splitlines():
            if line.strip().startswith("{"):
                try:
                    parsed = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(parsed, dict) and "timestamp" in parsed:
                    entries.append(parsed)
        return result, entries, buffer.getvalue()

    # --- inbound HTTP spans ----------------------------------------------
    def test_incoming_traceparent_is_continued_and_server_span_is_recorded(self):
        trace_id = "4bf92f3577b34da6a3ce929d0e0e4736"
        parent_span_id = "00f067aa0ba902b7"
        request_id = f"trace-{uuid.uuid4().hex[:12]}"
        response = self.client.get(
            "/health?token=query-must-not-appear",
            headers={
                "X-Request-ID": request_id,
                "traceparent": f"00-{trace_id}-{parent_span_id}-01",
                "tracestate": "vendor=value",
                "Authorization": "Bearer header-secret-value",
            },
        )
        self.assertEqual(response.status_code, 200)
        spans = self.server_spans()
        self.assertEqual(len(spans), 1)
        span = spans[0]
        self.assertEqual(span.name, "GET /health")
        self.assertEqual(span.kind, SpanKind.SERVER)
        self.assertEqual(span.context.trace_id, int(trace_id, 16))
        self.assertIsNotNone(span.parent)
        self.assertEqual(span.parent.span_id, int(parent_span_id, 16))
        attrs = dict(span.attributes)
        self.assertEqual(attrs["http.request.method"], "GET")
        self.assertEqual(attrs["http.route"], "/health")
        self.assertEqual(attrs["url.path"], "/health")
        self.assertEqual(attrs["http.response.status_code"], 200)
        self.assertEqual(attrs["fileora.request_id"], request_id)
        self.assertEqual(span.resource.attributes["service.name"], "fileora-test")
        serialized = json.dumps(attrs)
        for leaked in ("query-must-not-appear", "header-secret-value", "vendor=value"):
            self.assertNotIn(leaked, serialized)

    def test_invalid_traceparent_starts_new_trace(self):
        response = self.client.get("/health", headers={"traceparent": "not-a-valid-traceparent"})
        self.assertEqual(response.status_code, 200)
        spans = self.server_spans()
        self.assertEqual(len(spans), 1)
        span = spans[0]
        self.assertTrue(span.context.is_valid)
        self.assertIsNone(span.parent)
        self.assertEqual(dict(span.attributes)["http.response.status_code"], 200)

    def test_authenticated_span_has_user_id_and_logs_carry_trace_and_span_ids(self):
        with self.client.session_transaction() as session:
            session["uid"] = self.user_id
            session.permanent = True
        request_id = f"authed-{uuid.uuid4().hex[:12]}"
        response, entries, _raw = self.capture(
            lambda: self.client.get("/api/me", headers={"X-Request-ID": request_id})
        )
        self.assertEqual(response.status_code, 200)
        spans = self.server_spans()
        self.assertEqual(len(spans), 1)
        span = spans[0]
        attrs = dict(span.attributes)
        self.assertEqual(span.name, "GET /api/me")
        self.assertEqual(attrs["enduser.id"], self.user_id)
        self.assertEqual(attrs["http.route"], "/api/me")
        self.assertEqual(attrs["http.response.status_code"], 200)
        self.assertEqual(attrs["fileora.request_id"], request_id)

        access = [
            entry for entry in entries
            if entry.get("logger") == "fileora.access" and entry.get("request_id") == request_id
        ]
        self.assertEqual(len(access), 1)
        self.assertEqual(access[0]["trace_id"], f"{span.context.trace_id:032x}")
        self.assertEqual(access[0]["span_id"], f"{span.context.span_id:016x}")
        self.assertEqual(access[0]["user_id"], self.user_id)

    def test_404_span_keeps_low_cardinality_route_name_and_4xx_is_not_error_status(self):
        response = self.client.get("/definitely-not-a-route")
        self.assertEqual(response.status_code, 404)
        spans = self.server_spans()
        self.assertEqual(len(spans), 1)
        span = spans[0]
        # The app has a catch-all /<tool_id> route; spans use the route
        # template (low cardinality) while url.path keeps the requested path.
        self.assertEqual(span.name, "GET /<tool_id>")
        attrs = dict(span.attributes)
        self.assertEqual(attrs["http.route"], "/<tool_id>")
        self.assertEqual(attrs["url.path"], "/definitely-not-a-route")
        self.assertEqual(attrs["http.response.status_code"], 404)
        self.assertNotEqual(span.status.status_code, StatusCode.ERROR)

    def test_5xx_marks_span_error_and_access_log_error_with_trace_id(self):
        request_id = f"err-{uuid.uuid4().hex[:12]}"
        response, entries, _raw = self.capture(
            lambda: self.client.get("/_trace_500", headers={"X-Request-ID": request_id})
        )
        self.assertEqual(response.status_code, 500)
        spans = self.server_spans()
        self.assertEqual(len(spans), 1)
        span = spans[0]
        self.assertEqual(span.status.status_code, StatusCode.ERROR)
        self.assertEqual(dict(span.attributes)["http.response.status_code"], 500)
        access = next(
            entry for entry in entries
            if entry.get("logger") == "fileora.access" and entry.get("request_id") == request_id
        )
        self.assertEqual(access["level"], "ERROR")
        self.assertEqual(access["trace_id"], f"{span.context.trace_id:032x}")

    # --- outbound provider spans -----------------------------------------
    def test_cashfree_call_is_child_client_span_without_secrets_or_query(self):
        request_id = f"cashfree-{uuid.uuid4().hex[:12]}"
        response, entries, raw = self.capture(
            lambda: self.client.get("/_trace_cashfree", headers={"X-Request-ID": request_id})
        )
        self.assertEqual(response.status_code, 200)
        spans = list(self.exporter.get_finished_spans())
        server = next(span for span in spans if span.kind == SpanKind.SERVER)
        client = next(span for span in spans if span.kind == SpanKind.CLIENT)
        self.assertEqual(server.name, "GET /_trace_cashfree")
        self.assertEqual(client.name, "GET api.cashfree.com")
        self.assertEqual(client.context.trace_id, server.context.trace_id)
        self.assertIsNotNone(client.parent)
        self.assertEqual(client.parent.span_id, server.context.span_id)
        attrs = dict(client.attributes)
        self.assertEqual(attrs["http.request.method"], "GET")
        self.assertEqual(attrs["server.address"], "api.cashfree.com")
        self.assertEqual(attrs["url.scheme"], "https")
        self.assertEqual(attrs["url.path"], "/pg/orders/order_123")
        self.assertEqual(attrs["http.response.status_code"], 200)
        self.assertNotEqual(client.status.status_code, StatusCode.ERROR)
        serialized = json.dumps(attrs)
        for leaked in ("query-secret-value", "provider-secret-value", "x-client-secret", "token="):
            self.assertNotIn(leaked, serialized)
        self.assertNotIn("provider-secret-value", raw)
        access = next(
            entry for entry in entries
            if entry.get("logger") == "fileora.access" and entry.get("request_id") == request_id
        )
        self.assertEqual(access["trace_id"], f"{client.context.trace_id:032x}")

    def test_cashfree_http_error_marks_child_span_error_without_leaking_body(self):
        response, _entries, raw = self.capture(lambda: self.client.get("/_trace_cashfree_error"))
        self.assertEqual(response.status_code, 502)
        spans = list(self.exporter.get_finished_spans())
        server = next(span for span in spans if span.kind == SpanKind.SERVER)
        client = next(span for span in spans if span.kind == SpanKind.CLIENT)
        self.assertEqual(client.status.status_code, StatusCode.ERROR)
        self.assertEqual(dict(client.attributes)["http.response.status_code"], 429)
        self.assertEqual(server.status.status_code, StatusCode.ERROR)
        self.assertEqual(server.parent, None)
        for secret in ("body-secret-value", "query-secret-value", "provider-secret-value"):
            self.assertNotIn(secret, raw)
            self.assertNotIn(secret, json.dumps(dict(client.attributes)))
            self.assertNotIn(secret, json.dumps([(e.name, str(e.attributes)) for e in client.events]))
        # Recorded exception must not carry the response body.
        events = json.dumps([(e.name, str(e.attributes)) for e in client.events])
        self.assertIn("HTTP Error 429", events)

    # --- configuration ---------------------------------------------------
    def test_tracing_can_be_disabled_by_config(self):
        dummy = Flask(__name__)
        dummy.config.update(
            OTEL_ENABLED=False,
            OTEL_SERVICE_NAME="fileora-disabled",
            OTEL_EXPORTER_OTLP_ENDPOINT="",
            FILEORA_ENV="development",
        )
        self.assertIsNone(configure_tracing(dummy))
        self.assertIsNone(dummy.extensions["tracer"])
        self.assertIsNone(dummy.extensions["tracer_provider"])

    def test_tracing_failure_is_not_fatal_when_exporter_cannot_initialize(self):
        # If the OTLP exporter raises during setup, spans still record locally
        # and the application remains usable.
        original_endpoint = self.app.config["OTEL_EXPORTER_OTLP_ENDPOINT"]
        self.app.config["OTEL_EXPORTER_OTLP_ENDPOINT"] = "https://collector.invalid:4318/v1/traces"
        try:
            with patch(
                "opentelemetry.exporter.otlp.proto.http.trace_exporter.OTLPSpanExporter",
                side_effect=RuntimeError("exporter unavailable"),
            ):
                provider = configure_tracing(self.app)
                self.assertIsNotNone(provider)
        finally:
            self.app.config["OTEL_EXPORTER_OTLP_ENDPOINT"] = original_endpoint
        # Re-attach the in-memory exporter because configure_tracing built a new provider.
        self.app.extensions["tracer_provider"].add_span_processor(SimpleSpanProcessor(self.exporter))
        self.exporter.clear()
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(self.server_spans()), 1)

    def test_trace_ids_are_null_in_logs_outside_a_span(self):
        import logging

        from fileora.logging_config import JsonLogFormatter

        record = logging.LogRecord("fileora.test", logging.INFO, __file__, 1, "offline log", (), None)
        payload = json.loads(JsonLogFormatter().format(record))
        self.assertIsNone(payload["trace_id"])
        self.assertIsNone(payload["span_id"])


if __name__ == "__main__":
    unittest.main()
