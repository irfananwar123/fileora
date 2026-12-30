"""OpenTelemetry tracing for File to PDF.

Each Flask app owns a ``TracerProvider`` (no process-global provider mutation,
so multiple apps/tests can coexist). Inbound HTTP requests become SERVER spans
with W3C ``traceparent`` extraction, low-cardinality route names, status/user
attributes and correlation with JSON logs (``trace_id``/``span_id``). Outbound
Cashfree calls become child CLIENT spans.

Spans are always recorded when ``OTEL_ENABLED`` is true. OTLP/HTTP export is
enabled only when ``OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`` (full traces URL) or
``OTEL_EXPORTER_OTLP_ENDPOINT`` (collector base URL) is set; the standard
OpenTelemetry exporter environment variables (headers, timeout, compression)
are honoured. Headers, payloads, query strings and credentials are never added
to spans.
"""

from __future__ import annotations

import atexit
import logging
from contextlib import contextmanager
from typing import Any, Iterator
from urllib.parse import urlparse

from opentelemetry import context as otel_context
from opentelemetry import trace
from opentelemetry.sdk.resources import SERVICE_NAME, Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.sdk.trace.sampling import ALWAYS_ON, ParentBased, TraceIdRatioBased
from opentelemetry.trace import SpanKind, Status, StatusCode
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

logger = logging.getLogger(__name__)
_propagator = TraceContextTextMapPropagator()


def configure_tracing(app: Any) -> TracerProvider | None:
    """Create the per-app tracer provider and optional OTLP/HTTP exporter."""
    config = app.config
    if not bool(config.get("OTEL_ENABLED", True)):
        app.extensions["tracer_provider"] = None
        app.extensions["tracer"] = None
        return None

    attributes = {SERVICE_NAME: str(config.get("OTEL_SERVICE_NAME") or "fileora")}
    environment = str(config.get("FILEORA_ENV") or "").strip().lower()
    if environment:
        attributes["deployment.environment.name"] = environment
    resource = Resource.create(attributes)
    try:
        ratio = float(config.get("OTEL_SAMPLE_RATIO", 1.0))
    except (TypeError, ValueError):
        ratio = 1.0
    ratio = min(1.0, max(0.0, ratio))
    sampler = ParentBased(ALWAYS_ON) if ratio >= 1.0 else ParentBased(TraceIdRatioBased(ratio))
    provider = TracerProvider(resource=resource, sampler=sampler)

    endpoint = str(config.get("OTEL_EXPORTER_OTLP_ENDPOINT") or "").strip()
    if endpoint:
        try:
            # The exporter itself reads OTEL_EXPORTER_OTLP_* endpoint/headers/
            # timeout/compression env vars; never log the endpoint (may carry
            # credentials) or headers.
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

            exporter = OTLPSpanExporter()
            provider.add_span_processor(BatchSpanProcessor(exporter))
            atexit.register(provider.shutdown)
            logger.info("OpenTelemetry OTLP HTTP span exporter enabled.")
        except Exception:
            logger.exception("OpenTelemetry exporter initialization failed; spans will not be exported.")

    app.extensions["tracer_provider"] = provider
    app.extensions["tracer"] = provider.get_tracer("fileora")
    return provider


def _current_tracer():
    try:
        from flask import current_app, has_app_context

        if has_app_context():
            return current_app.extensions.get("tracer")
    except Exception:
        pass
    return None


def start_request_span(app: Any) -> None:
    """Start a SERVER span for the current Flask request and make it current."""
    tracer = app.extensions.get("tracer")
    if tracer is None:
        return
    from flask import g, request

    method = request.method or "GET"
    path = request.path or "/"
    rule = getattr(request, "url_rule", None)
    route = getattr(rule, "rule", None) if rule is not None else None
    name = f"{method} {route or path}"
    attributes: dict[str, Any] = {
        "http.request.method": method,
        "url.path": path[:500],
        "fileora.request_id": str(getattr(g, "_request_id", "") or ""),
    }
    if route:
        attributes["http.route"] = route
    try:
        # Extract W3C trace context from incoming headers only (no query/body).
        carrier = {
            "traceparent": request.headers.get("traceparent"),
            "tracestate": request.headers.get("tracestate"),
        }
        parent_context = _propagator.extract(carrier={k: v for k, v in carrier.items() if v})
        span = tracer.start_span(
            name,
            context=parent_context,
            kind=SpanKind.SERVER,
            attributes=attributes,
        )
        attached_context = trace.set_span_in_context(span, context=parent_context)
        token = otel_context.attach(attached_context)
    except Exception:
        logger.exception("Could not start OpenTelemetry request span")
        return
    g._otel_span = span
    g._otel_context_token = token
    g._otel_span_ended = False


def _finish_span(span: Any, status_code: int | None = None, exc: BaseException | None = None) -> None:
    if status_code is not None:
        span.set_attribute("http.response.status_code", int(status_code))
        if int(status_code) >= 500:
            span.set_status(Status(StatusCode.ERROR, f"HTTP {status_code}"))
    if exc is not None:
        try:
            span.record_exception(exc)
        except Exception:
            pass
        span.set_status(Status(StatusCode.ERROR, type(exc).__name__))


def finish_request_span(response: Any, user_id: str | None = None) -> None:
    """Record response attributes and end the current request span once."""
    from flask import g

    span = getattr(g, "_otel_span", None)
    if span is None:
        return
    if not getattr(g, "_otel_span_ended", False):
        try:
            if user_id:
                span.set_attribute("enduser.id", str(user_id))
            _finish_span(span, status_code=int(response.status_code))
        except Exception:
            logger.exception("Could not finish OpenTelemetry request span")
        finally:
            g._otel_span_ended = True
            try:
                span.end()
            except Exception:
                logger.exception("Could not end OpenTelemetry request span")


def end_request_trace(error: BaseException | None = None) -> None:
    """Safety net for aborted requests and context detachment (teardown)."""
    from flask import g

    span = getattr(g, "_otel_span", None)
    if span is not None and not getattr(g, "_otel_span_ended", False):
        try:
            _finish_span(span, exc=error)
        finally:
            g._otel_span_ended = True
            try:
                span.end()
            except Exception:
                logger.exception("Could not end OpenTelemetry request span")
    token = getattr(g, "_otel_context_token", None)
    if token is not None:
        g._otel_context_token = None
        try:
            otel_context.detach(token)
        except Exception:
            # Context is per-thread; a mismatched detach must not fail a request.
            logger.debug("OpenTelemetry context detach skipped", exc_info=True)


@contextmanager
def outbound_http_span(method: str, url: str) -> Iterator[Any]:
    """Create a child CLIENT span for an outbound provider call.

    Only method, host and path are recorded; query strings, headers (which
    carry provider credentials) and bodies are never attached to the span.
    """
    tracer = _current_tracer()
    if tracer is None:
        yield None
        return
    parsed = urlparse(url)
    method_upper = str(method or "GET").upper()
    host = parsed.hostname or "unknown"
    attributes: dict[str, Any] = {
        "http.request.method": method_upper,
        "server.address": host,
        "url.scheme": parsed.scheme or "https",
        "url.path": parsed.path or "/",
    }
    if parsed.port:
        attributes["server.port"] = int(parsed.port)
    with tracer.start_as_current_span(
        f"{method_upper} {host}",
        kind=SpanKind.CLIENT,
        attributes=attributes,
        record_exception=True,
        set_status_on_exception=True,
    ) as span:
        yield span


def set_span_http_status(span: Any, status_code: int, *, error: bool = False) -> None:
    if span is None:
        return
    try:
        span.set_attribute("http.response.status_code", int(status_code))
        if error or int(status_code) >= 500:
            span.set_status(Status(StatusCode.ERROR, f"HTTP {status_code}"))
    except Exception:
        logger.debug("Could not update outbound span", exc_info=True)
