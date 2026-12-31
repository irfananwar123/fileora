"""Structured JSON logging with request/user correlation and secret redaction.

Every application log line is one JSON object containing at least:
``timestamp`` (UTC ISO-8601), ``level``, ``logger``, ``message``,
``request_id`` and ``user_id`` (null outside an authenticated request).

Access logs are emitted by ``create_app`` as ``fileora.access`` records with an
``http`` object holding method, path, status and duration. Request IDs are
accepted from a validated ``X-Request-ID`` header or generated, and always
returned in the response header so a client report can be traced to logs.

Secrets are never intentionally logged. As defence in depth, rendered messages,
exceptions and extra fields pass through redaction of configured secret values
and common credential shapes (Bearer tokens, password/token key-value pairs,
URL userinfo, secret query parameters).
"""

from __future__ import annotations

import json
import logging
import re
import sys
import threading
import uuid
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Any

REQUEST_ID_HEADER = "X-Request-ID"
REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{8,64}$")
RESERVED_ATTRS = set(logging.makeLogRecord({}).__dict__.keys()) | {
    "message",
    "asctime",
    "request_id",
    "user_id",
    "taskName",
}

_request_id: ContextVar[str | None] = ContextVar("fileora_request_id", default=None)
_user_id: ContextVar[str | None] = ContextVar("fileora_user_id", default=None)

_SECRET_CONFIG_KEYS = (
    "SECRET_KEY",
    "DATABASE_URL",
    "CASHFREE_APP_ID",
    "CASHFREE_SECRET_KEY",
    "CASHFREE_WEBHOOK_SECRET",
    "STRIPE_WEBHOOK_SECRET",
    "RAZORPAY_WEBHOOK_SECRET",
    "CLOUDFLARE_PROXY_SECRET",
    "FILEORA_ADMIN_PASSWORD",
    "METRICS_TOKEN",
    "ALERT_WEBHOOK_URL",
    "RESEND_API_KEY",
)
_known_secrets: set[str] = set()
_secret_lock = threading.Lock()
_handler_lock = threading.Lock()

_BEARER_RE = re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]{6,}")
_BASIC_AUTH_RE = re.compile(r"(?i)\bBasic\s+[A-Za-z0-9+/=]{8,}")
_URL_CREDENTIALS_RE = re.compile(
    r"(?i)\b([a-z][a-z0-9+.-]*://)([^/\s:@]+):([^@\s/]+)@"
)
_QUERY_SECRET_RE = re.compile(
    r"(?i)([?&](?:token|access_token|refresh_token|key|api_key|secret|password|signature|sig|auth|code)=)([^&#\s]+)"
)
_KEY_VALUE_SECRET_RE = re.compile(
    r"(?i)\b(password|passwd|pwd|secret|token|access_token|refresh_token|id_token|"
    r"api[_-]?key|apikey|authorization|bearer|basic|client_secret|signature|csrf|csrf_token|"
    r"session|cookie|otp|pin)\b(\s*[:=]\s*)([\"']?)([^\s\"',;&}]+)"
)


def utc_timestamp(created: float | None = None) -> str:
    moment = (
        datetime.fromtimestamp(created, tz=timezone.utc)
        if created is not None
        else datetime.now(timezone.utc)
    )
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def current_request_id() -> str | None:
    return _request_id.get()


def current_log_user_id() -> str | None:
    return _user_id.get()


def _current_span_ids() -> tuple[str | None, str | None]:
    """Return active OpenTelemetry trace/span IDs in hex, or (None, None)."""
    try:
        from opentelemetry import trace as otel_trace

        span_context = otel_trace.get_current_span().get_span_context()
        if span_context is not None and span_context.is_valid:
            return f"{span_context.trace_id:032x}", f"{span_context.span_id:016x}"
    except Exception:
        pass
    return None, None


def set_request_context(request_id: str | None, user_id: str | None = None) -> None:
    _request_id.set(request_id)
    _user_id.set(user_id)


def set_request_user_id(user_id: str | None) -> None:
    _user_id.set(str(user_id) if user_id else None)


def reset_request_context() -> None:
    set_request_context(None, None)


def resolve_request_id(supplied: object) -> str:
    """Accept a safe caller-provided correlation ID, otherwise generate one."""
    candidate = str(supplied or "").strip()
    if REQUEST_ID_PATTERN.fullmatch(candidate):
        return candidate
    return uuid.uuid4().hex


def register_config_secrets(config: Any) -> None:
    """Collect secret values so accidental logs of them are redacted."""
    found: set[str] = set()
    for key in _SECRET_CONFIG_KEYS:
        value = str(config.get(key) or "").strip()
        if len(value) >= 4:
            found.add(value)
        # Also redact the password component of a connection URL.
        if "://" in value:
            match = _URL_CREDENTIALS_RE.search(value)
            if match and len(match.group(3)) >= 4:
                found.add(match.group(3))
    if found:
        with _secret_lock:
            _known_secrets.update(found)


def _redact_known(text: str) -> str:
    with _secret_lock:
        secrets = sorted(_known_secrets, key=len, reverse=True)
    for secret in secrets:
        if secret and secret in text:
            text = text.replace(secret, "[REDACTED]")
    return text


def redact_text(value: str) -> str:
    """Apply pattern-based and configured-secret redaction to a string."""
    text = _redact_known(str(value))
    text = _URL_CREDENTIALS_RE.sub(r"\1\2:[REDACTED]@", text)
    text = _BEARER_RE.sub("Bearer [REDACTED]", text)
    text = _BASIC_AUTH_RE.sub("Basic [REDACTED]", text)
    text = _QUERY_SECRET_RE.sub(r"\1[REDACTED]", text)
    # Repeat key/value substitution because adjacent secrets can share text.
    for _ in range(3):
        updated = _KEY_VALUE_SECRET_RE.sub(r"\1\2\3[REDACTED]", text)
        if updated == text:
            break
        text = updated
    return text


def _json_safe(value: Any) -> Any:
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return redact_text(value)
    if isinstance(value, dict):
        return {str(key): _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_json_safe(item) for item in value]
    return redact_text(str(value))


class JsonLogFormatter(logging.Formatter):
    """Render a log record as a single-line JSON object."""

    def format(self, record: logging.LogRecord) -> str:
        try:
            message = record.getMessage()
        except Exception:
            message = str(record.msg)
        request_id = getattr(record, "request_id", None) or current_request_id()
        user_id = getattr(record, "user_id", None) or current_log_user_id()
        trace_id, span_id = _current_span_ids()
        payload: dict[str, Any] = {
            "timestamp": utc_timestamp(record.created),
            "level": record.levelname,
            "logger": record.name,
            "message": message,
            "request_id": str(request_id) if request_id else None,
            "user_id": str(user_id) if user_id else None,
            "trace_id": trace_id,
            "span_id": span_id,
        }
        if record.exc_info:
            if not record.exc_text:
                record.exc_text = self.formatException(record.exc_info)
            payload["exception"] = record.exc_text
        elif record.exc_text:
            payload["exception"] = record.exc_text
        if record.stack_info:
            payload["stack"] = self.formatStack(record.stack_info)
        for key, value in record.__dict__.items():
            if key in RESERVED_ATTRS or key.startswith("_"):
                continue
            payload[key] = _json_safe(value)
        return json.dumps(
            _json_safe(payload),
            ensure_ascii=False,
            separators=(",", ":"),
            default=str,
        )


class _DynamicStderrHandler(logging.Handler):
    """Write JSON lines to the current ``sys.stderr`` (safe under test capture)."""

    def __init__(self) -> None:
        super().__init__()
        self._fileora_json_handler = True

    def emit(self, record: logging.LogRecord) -> None:
        try:
            line = self.format(record)
            stream = sys.stderr
            if stream is not None:
                stream.write(line + "\n")
                stream.flush()
        except Exception:
            self.handleError(record)


def configure_logging(app: Any) -> None:
    """Install/refresh the single JSON root handler for this process."""
    config = app.config
    level_name = str(config.get("LOG_LEVEL", "INFO")).strip().upper()
    level = getattr(logging, level_name, logging.INFO)
    if not isinstance(level, int):
        level = logging.INFO
    register_config_secrets(config)
    formatter = JsonLogFormatter()
    root = logging.getLogger()
    with _handler_lock:
        ours = [handler for handler in root.handlers if getattr(handler, "_fileora_json_handler", False)]
        if ours:
            handler = ours[0]
            for extra in ours[1:]:
                root.removeHandler(extra)
        else:
            handler = _DynamicStderrHandler()
            root.addHandler(handler)
        handler.setLevel(level)
        handler.setFormatter(formatter)
        root.setLevel(level)
    # Flask lazily attaches a plain StreamHandler to app.logger. Route that
    # logger through the JSON handler instead, otherwise a log line can reach
    # stderr unredacted before it reaches the root handler.
    app_logger = app.logger
    for existing in list(app_logger.handlers):
        if not getattr(existing, "_fileora_json_handler", False):
            app_logger.removeHandler(existing)
    if not any(getattr(item, "_fileora_json_handler", False) for item in app_logger.handlers):
        app_logger.addHandler(handler)
    app_logger.setLevel(level)
    app_logger.propagate = False
    # Keep noisy third-party access loggers from duplicating our access line.
    for name in ("werkzeug",):
        logging.getLogger(name).setLevel(max(level, logging.WARNING))


def reset_logging_state_for_tests() -> None:
    """Clear captured secret values between isolated unit tests."""
    with _secret_lock:
        _known_secrets.clear()
    reset_request_context()
