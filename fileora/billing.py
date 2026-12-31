"""Cashfree Payment Gateway integration for File to PDF.

Everything here is File to PDF-specific: backend-only credentials, File to PDF order
IDs and File to PDF's own ``billing_orders``/``billing_events`` records. Other
products sharing the same Cashfree merchant account are never consulted or
updated, and webhooks for unknown order IDs are ignored.

No real payment is initiated by this module during tests; outbound HTTP calls
only happen when a signed-in user starts checkout or when File to PDF verifies a
returned order status with Cashfree's Get Order API.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import re
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from urllib.parse import quote, urlparse

from .db import query_one, utcnow
from .logging_config import redact_text
from .circuit_breaker import CircuitOpenError, cashfree_breaker
from .resilience import IDEMPOTENT_HTTP_METHODS, RETRYABLE_HTTP_STATUSES, parse_retry_after, retry_delay
from .tracing import outbound_http_span, set_span_http_status

logger = logging.getLogger(__name__)

CASHFREE_PRODUCTION_BASE = "https://api.cashfree.com/pg"
CASHFREE_SANDBOX_BASE = "https://sandbox.cashfree.com/pg"
CASHFREE_PRODUCTION_ENVS = {"production", "prod", "live"}
CASHFREE_SANDBOX_ENVS = {"sandbox", "test"}
PRODUCTION_FILE_TO_PDF_ENVS = {"production", "staging", "prod"}
CASHFREE_DEFAULT_API_VERSION = "2026-01-01"
CASHFREE_ORDER_PREFIX = "fileora_"
CASHFREE_DEFAULT_PHONE = "9999999999"
PRO_DURATION_DAYS = 30
YEARLY_DURATION_DAYS = 365


def billing_cycle_for_duration(duration_days) -> str:
    """Return the billing cycle label stored alongside one-time orders."""
    try:
        days = int(duration_days or 0)
    except (TypeError, ValueError):
        days = 0
    return "yearly" if days >= YEARLY_DURATION_DAYS else "monthly"


class BillingConfigError(RuntimeError):
    """Safe configuration/validation problem that can be shown to the user."""

    def __init__(self, message: str, status: int = 503):
        super().__init__(message)
        self.message = message
        self.status = status


class CashfreeError(RuntimeError):
    """Cashfree API failure with an HTTP status to return to the caller."""

    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.message = message
        self.status = status


def _setting(config, key: str, default=None):
    source = getattr(config, "config", config)
    return source.get(key, default)


def fileora_environment(config) -> str:
    return str(_setting(config, "FILEORA_ENV", "") or "development").strip().lower()


def is_production_environment(config) -> bool:
    return fileora_environment(config) in PRODUCTION_FILE_TO_PDF_ENVS


def cashfree_mode(config) -> str:
    """Resolve the Cashfree environment, defaulting to live in production.

    Sandbox is allowed only outside production-like environments. Unknown
    values and sandbox in production fail closed instead of silently sending
    live checkout to the sandbox.
    """
    raw = _setting(config, "CASHFREE_ENV", None)
    env = str(raw).strip().lower() if raw is not None else ""
    production = is_production_environment(config)
    if not env:
        env = "production" if production else "sandbox"
    if env in CASHFREE_PRODUCTION_ENVS:
        return "production"
    if env in CASHFREE_SANDBOX_ENVS:
        if production:
            raise BillingConfigError(
                "Cashfree sandbox mode is not allowed in production. "
                "Use CASHFREE_ENV=production with live Cashfree keys."
            )
        return "sandbox"
    raise BillingConfigError(
        "Unsupported CASHFREE_ENV value. Use 'production' for live payments "
        "or 'sandbox' for local development."
    )


def cashfree_base_url(config) -> str:
    return CASHFREE_PRODUCTION_BASE if cashfree_mode(config) == "production" else CASHFREE_SANDBOX_BASE


def cashfree_api_version(config) -> str:
    return str(_setting(config, "CASHFREE_API_VERSION", CASHFREE_DEFAULT_API_VERSION) or "").strip() or CASHFREE_DEFAULT_API_VERSION


def cashfree_credentials(config) -> tuple[str, str]:
    app_id = str(_setting(config, "CASHFREE_APP_ID", "") or "").strip()
    secret = str(_setting(config, "CASHFREE_SECRET_KEY", "") or "").strip()
    if not app_id or not secret:
        raise BillingConfigError("Cashfree is not configured on this deployment yet.")
    return app_id, secret


def cashfree_webhook_secret(config) -> str:
    """Cashfree signs webhooks with the PG secret key itself.

    ``CASHFREE_WEBHOOK_SECRET`` is supported as an explicit override for tests
    or a future provider change, but production only needs the existing
    Production Secret Key environment variable.
    """
    override = str(_setting(config, "CASHFREE_WEBHOOK_SECRET", "") or "").strip()
    if override:
        return override
    return str(_setting(config, "CASHFREE_SECRET_KEY", "") or "").strip()


def _configured_public_base_url(config) -> str:
    return (
        str(_setting(config, "PUBLIC_BASE_URL", "") or "").strip().rstrip("/")
        or str(_setting(config, "FILEORA_PUBLIC_URL", "") or "").strip().rstrip("/")
    )


def _validate_public_base_url(base: str, *, production: bool) -> str:
    parsed = urlparse(base)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.netloc
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
    ):
        raise BillingConfigError(
            "The File to PDF public URL is not configured correctly for payments. Set FILEORA_PUBLIC_URL to the HTTPS site origin."
        )
    if production:
        host = (parsed.hostname or "").lower()
        if (
            parsed.scheme != "https"
            or not host
            or host in {"localhost", "127.0.0.1", "::1"}
            or host.endswith(".local")
        ):
            raise BillingConfigError(
                "Production Cashfree checkout requires FILEORA_PUBLIC_URL to be a public HTTPS URL."
            )
    return base


def resolve_public_base_url(config, request) -> str:
    """Return the public File to PDF origin used in Cashfree return URLs."""
    mode = cashfree_mode(config)
    configured = _configured_public_base_url(config)
    if mode == "production" and not configured:
        # Never trust Host/X-Forwarded-Host for a live payment return URL.
        raise BillingConfigError(
            "Production Cashfree checkout requires FILEORA_PUBLIC_URL to be set to the approved HTTPS site origin."
        )
    base = configured or str(request.host_url or "").rstrip("/")
    return _validate_public_base_url(base, production=mode == "production")


def cashfree_configuration_error(config) -> str | None:
    """Return a safe user-facing reason Cashfree checkout cannot work yet."""
    try:
        mode = cashfree_mode(config)
        cashfree_credentials(config)
    except BillingConfigError as exc:
        return exc.message
    configured = _configured_public_base_url(config)
    if mode == "production" and not configured:
        return (
            "Production Cashfree checkout requires FILEORA_PUBLIC_URL to be set "
            "to the approved HTTPS site origin."
        )
    if configured:
        try:
            _validate_public_base_url(configured, production=mode == "production")
        except BillingConfigError as exc:
            return exc.message
    return None


def cashfree_checkout_ready(config) -> bool:
    """True only when Cashfree checkout has valid live/sandbox configuration."""
    return cashfree_configuration_error(config) is None


def new_cashfree_order_id() -> str:
    """Unique File to PDF order ID (Cashfree allows 3-45 alphanumeric/_/- chars)."""
    # 8 + 32 = 40 characters, safely below Cashfree's 45-character limit.
    return f"{CASHFREE_ORDER_PREFIX}{uuid.uuid4().hex}"


def amount_to_paise(value) -> int | None:
    try:
        amount = Decimal(str(value))
        paise = (amount * 100).to_integral_value()
    except (InvalidOperation, TypeError, ValueError):
        return None
    return int(paise)


def amount_matches(value, amount_paise: int) -> bool:
    parsed = amount_to_paise(value)
    return parsed is not None and parsed == int(amount_paise)


def _customer_details(config, user: dict) -> dict:
    customer_id = re.sub(r"[^A-Za-z0-9]", "", str(user.get("id") or ""))[:50]
    if len(customer_id) < 3:
        customer_id = "fileora" + (customer_id or "user")
        customer_id = customer_id[:50]
    name = str(user.get("name") or "").strip()[:100]
    if len(name) < 3:
        name = "File to PDF Customer"
    email = str(user.get("email") or "").strip()[:100]
    phone = re.sub(r"\D", "", str(_setting(config, "CASHFREE_DEFAULT_CUSTOMER_PHONE", CASHFREE_DEFAULT_PHONE) or ""))
    if len(phone) != 10:
        phone = CASHFREE_DEFAULT_PHONE
    details = {
        "customer_id": customer_id,
        "customer_name": name,
        "customer_email": email,
        "customer_phone": phone,
    }
    return details


def _set_retry_attempt(span, attempt: int) -> None:
    if span is None:
        return
    try:
        span.set_attribute("fileora.retry.attempts", int(attempt))
    except Exception:
        pass


def _request_json(
    method: str,
    url: str,
    *,
    headers: dict,
    payload: dict | None = None,
    timeout: float = 15,
    max_retries: int = 0,
    retry_base_seconds: float = 0.5,
    retry_max_seconds: float = 8.0,
    config=None,
    breaker=None,
) -> dict:
    """Call a provider JSON endpoint with a timeout, safe retries and breaker.

    Retries happen only for idempotent methods (GET/HEAD/OPTIONS) and only on
    transient failures: network errors/timeouts and HTTP 408/425/429/5xx.
    POST calls (such as creating a payment order) are attempted once so a
    timeout can never duplicate an order or charge. A per-worker circuit
    breaker fails fast once the provider is known to be down, so request
    threads do not pile up on a dead dependency.
    """
    active_breaker = breaker or cashfree_breaker
    if config is not None:
        active_breaker.configure(
            failure_threshold=_setting(config, "CASHFREE_CIRCUIT_FAILURE_THRESHOLD", 5),
            reset_seconds=_setting(config, "CASHFREE_CIRCUIT_RESET_SECONDS", 30.0),
        )
    if not active_breaker.allow():
        retry_after = active_breaker.retry_after()
        logger.warning(
            "Cashfree circuit open; failing fast (retry in %.1fs).", retry_after
        )
        raise CashfreeError(
            "The payment provider is temporarily unavailable. Please try again in a moment.",
            503,
        )
    method_upper = str(method or "GET").upper()
    idempotent = method_upper in IDEMPOTENT_HTTP_METHODS
    retries = max(0, int(max_retries)) if idempotent else 0
    attempts = retries + 1
    base_seconds = max(0.0, float(retry_base_seconds or 0.0))
    max_seconds = max(0.0, float(retry_max_seconds or 0.0))
    try:
        timeout_seconds = max(1.0, float(timeout))
    except (TypeError, ValueError):
        timeout_seconds = 15.0
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")

    with outbound_http_span(method_upper, url) as span:
        for attempt in range(1, attempts + 1):
            _set_retry_attempt(span, attempt)
            request = urllib.request.Request(url, data=data, method=method_upper, headers=headers)
            try:
                with urllib.request.urlopen(request, timeout=timeout_seconds) as response:
                    status = getattr(response, "status", None)
                    if status is None:
                        getcode = getattr(response, "getcode", None)
                        status = getcode() if callable(getcode) else None
                    if status is not None:
                        set_span_http_status(span, int(status))
                    raw = response.read().decode("utf-8", "replace")
                parsed = json.loads(raw or "{}")
                if not isinstance(parsed, dict):
                    active_breaker.record_failure()
                    raise CashfreeError("The payment provider returned an unexpected response.", 502)
                active_breaker.record_success()
                return parsed
            except urllib.error.HTTPError as exc:
                try:
                    detail = exc.read(2000).decode("utf-8", "replace")
                except Exception:
                    detail = ""
                finally:
                    try:
                        exc.close()
                    except Exception:
                        pass
                transient = int(exc.code) in RETRYABLE_HTTP_STATUSES
                if transient and attempt < attempts:
                    hint = parse_retry_after(exc.headers.get("Retry-After") if exc.headers else None)
                    if hint is None or hint <= max_seconds:
                        delay = retry_delay(
                            attempt,
                            base_seconds=base_seconds,
                            max_seconds=max_seconds,
                        )
                        if hint is not None:
                            delay = min(max_seconds, max(delay, hint))
                        logger.warning(
                            "Cashfree %s request failed with HTTP %s; retrying in %.2fs (attempt %s/%s).",
                            method_upper,
                            exc.code,
                            delay,
                            attempt + 1,
                            attempts,
                        )
                        if delay > 0:
                            time.sleep(delay)
                        continue
                    logger.warning(
                        "Cashfree %s request failed with HTTP %s; provider Retry-After %.1fs exceeds retry limit, not retrying.",
                        method_upper,
                        exc.code,
                        hint,
                    )
                set_span_http_status(span, int(exc.code), error=True)
                if transient:
                    active_breaker.record_failure()
                else:
                    # A 4xx means the provider is reachable; do not trip the breaker.
                    active_breaker.record_success()
                logger.error(
                    "Cashfree %s request failed with HTTP %s: %s",
                    method_upper,
                    exc.code,
                    redact_text(detail)[:500],
                )
                raise CashfreeError("The payment provider did not accept the request. Please try again.", 502) from exc
            except CashfreeError:
                raise
            except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
                if attempt < attempts:
                    delay = retry_delay(
                        attempt,
                        base_seconds=base_seconds,
                        max_seconds=max_seconds,
                    )
                    logger.warning(
                        "Cashfree %s request failed (%s); retrying in %.2fs (attempt %s/%s).",
                        method_upper,
                        type(exc).__name__,
                        delay,
                        attempt + 1,
                        attempts,
                    )
                    if delay > 0:
                        time.sleep(delay)
                    continue
                logger.exception("Cashfree %s request could not be completed", method_upper)
                active_breaker.record_failure()
                raise CashfreeError("The payment provider is temporarily unavailable. Please try again in a moment.", 503) from exc
    active_breaker.record_failure()
    raise CashfreeError("The payment provider is temporarily unavailable. Please try again in a moment.", 503)


def create_cashfree_order(
    config,
    *,
    order_id: str,
    amount_paise: int,
    user: dict,
    public_base_url: str,
) -> dict:
    app_id, secret = cashfree_credentials(config)
    amount = Decimal(int(amount_paise)) / Decimal(100)
    amount_value = int(amount) if amount == amount.to_integral_value() else float(amount)
    payload = {
        "order_id": order_id,
        "order_amount": amount_value,
        "order_currency": "INR",
        "customer_details": _customer_details(config, user),
        "order_meta": {
            "return_url": f"{public_base_url.rstrip('/')}/pricing?order_id={quote(order_id, safe='')}",
        },
        "order_note": "File to PDF subscription purchase",
    }
    response = _request_json(
        "POST",
        cashfree_base_url(config) + "/orders",
        headers={
            "Accept": "application/json",
            "Content-Type": "application/json",
            "x-api-version": cashfree_api_version(config),
            "x-client-id": app_id,
            "x-client-secret": secret,
        },
        payload=payload,
        timeout=float(_setting(config, "CASHFREE_TIMEOUT_SECONDS", 15)),
        # Order creation is not idempotent: never retry it automatically.
        max_retries=0,
        config=config,
    )
    if not response.get("payment_session_id"):
        logger.error("Cashfree order response lacked payment_session_id for %s", order_id)
        raise CashfreeError("The payment provider did not return a checkout session. Please try again.", 502)
    return response


def fetch_cashfree_order(config, order_id: str) -> dict:
    app_id, secret = cashfree_credentials(config)
    response = _request_json(
        "GET",
        cashfree_base_url(config) + "/orders/" + quote(str(order_id), safe=""),
        headers={
            "Accept": "application/json",
            "x-api-version": cashfree_api_version(config),
            "x-client-id": app_id,
            "x-client-secret": secret,
        },
        timeout=float(_setting(config, "CASHFREE_TIMEOUT_SECONDS", 15)),
        max_retries=int(_setting(config, "CASHFREE_MAX_RETRIES", 2)),
        retry_base_seconds=float(_setting(config, "CASHFREE_RETRY_BASE_SECONDS", 0.5)),
        retry_max_seconds=float(_setting(config, "CASHFREE_RETRY_MAX_SECONDS", 8.0)),
        config=config,
    )
    return response


def cashfree_order_matches(order, provider_order: dict) -> tuple[bool, str | None]:
    """Check that Cashfree's order matches the File to PDF order it claims to pay."""
    if str(provider_order.get("order_id") or "") != str(order["order_id"]):
        return False, "order_id mismatch"
    if not amount_matches(provider_order.get("order_amount"), order["amount_paise"]):
        return False, "order amount mismatch"
    provider_currency = str(provider_order.get("order_currency") or "").strip().upper()
    if provider_currency != str(order["currency"]).strip().upper():
        return False, "order currency mismatch"
    return True, None


def verify_cashfree_signature(secret: str, timestamp: str, body: bytes, signature: str) -> bool:
    if not secret or not timestamp or not signature:
        return False
    expected = base64.b64encode(
        hmac.new(secret.encode("utf-8"), str(timestamp).encode("utf-8") + body, hashlib.sha256).digest()
    ).decode("ascii")
    return hmac.compare_digest(expected, str(signature).strip())


def cashfree_timestamp_error(timestamp: str, max_age_seconds: int) -> str | None:
    """Validate Cashfree's millisecond timestamp header without blocking retries."""
    try:
        raw = int(str(timestamp).strip())
    except (TypeError, ValueError):
        return "Invalid Cashfree webhook timestamp."
    seconds = raw / 1000.0 if raw > 100_000_000_000 else float(raw)
    now = time.time()
    if seconds > now + 300:
        return "Invalid Cashfree webhook timestamp."
    if max_age_seconds > 0 and now - seconds > max_age_seconds:
        return "Stale Cashfree webhook timestamp."
    return None


def cashfree_event_key(body: bytes, idempotency_key: str = "") -> str:
    material = idempotency_key.strip().encode("utf-8") if idempotency_key and idempotency_key.strip() else body
    return hashlib.sha256(b"cashfree|" + material).hexdigest()


def insert_order(
    conn,
    *,
    order_id: str,
    user_id: str,
    amount_paise: int,
    duration_days: int = PRO_DURATION_DAYS,
    plan: str = "Pro",
    plan_tier: str = "PRO_10",
    idempotency_key: str | None = None,
) -> None:
    now = utcnow()
    conn.execute(
        "INSERT INTO billing_orders "
        "(order_id,provider,user_id,plan,amount_paise,currency,duration_days,status,idempotency_key,created_at,updated_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (
            order_id,
            "cashfree",
            user_id,
            plan,
            int(amount_paise),
            "INR",
            int(duration_days),
            "CREATED",
            idempotency_key,
            now,
            now,
        ),
    )
    conn.commit()


def set_order_checkout(conn, order_id: str, *, session_id: str, status: str = "PENDING") -> None:
    conn.execute(
        "UPDATE billing_orders SET payment_session_id=?, status=?, updated_at=? WHERE order_id=? AND provider='cashfree'",
        (session_id, status, utcnow(), order_id),
    )
    conn.commit()


def mark_order_failed(conn, order_id: str) -> None:
    conn.execute(
        "UPDATE billing_orders SET status='FAILED', updated_at=? "
        "WHERE order_id=? AND provider='cashfree' AND status IN ('CREATED','PENDING')",
        (utcnow(), order_id),
    )
    conn.commit()


def revoke_user_api_keys(conn, user_id: str, reason: str) -> int:
    """Revoke every active API key for an account (downgrade, refund, fraud)."""
    cursor = conn.execute(
        "UPDATE api_keys SET revoked_at=?, revoked_reason=? WHERE user_id=? AND revoked_at IS NULL",
        (utcnow(), str(reason or "Subscription inactive")[:240], user_id),
    )
    return int(cursor.rowcount or 0)


def record_subscription_audit(conn, user_id: str, action: str, plan_tier, details=None, *, now: str | None = None) -> None:
    """Append an audit row to the caller's transaction (never commits)."""
    if isinstance(details, dict):
        detail_text = json.dumps(details, sort_keys=True, separators=(",", ":"))
    else:
        detail_text = str(details or "")
    conn.execute(
        "INSERT INTO subscription_audit_log (user_id, action, plan_tier, details, created_at) VALUES (?,?,?,?,?)",
        (user_id, str(action)[:80], str(plan_tier or "FREE")[:40], detail_text[:2000], now or utcnow()),
    )


def _parse_iso(value) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def activate_paid_order(
    conn,
    order,
    *,
    provider_payment_id: str | None = None,
    source: str = "webhook",
    ip: str | None = None,
) -> tuple[bool, str | None]:
    """Atomically mark a File to PDF order paid and extend the owner's subscription.

    The caller owns the transaction and must commit/rollback. Returns
    ``(False, None)`` if the order was already paid or refunded.
    """
    now = utcnow()
    payment_id = str(provider_payment_id or "").strip()[:128] or None
    updated = conn.execute(
        "UPDATE billing_orders SET status='PAID', provider_payment_id=COALESCE(?, provider_payment_id), "
        "paid_at=?, updated_at=? "
        "WHERE order_id=? AND provider='cashfree' AND status NOT IN ('PAID','REFUNDED')",
        (payment_id, now, now, order["order_id"]),
    )
    if updated.rowcount == 0:
        return False, None
    user = query_one(
        conn,
        "SELECT id,plan,plan_tier,pro_expires_at,current_period_end FROM users WHERE id=?",
        (order["user_id"],),
    )
    if not user:
        raise RuntimeError("Billing order owner no longer exists.")
    moment = datetime.now(timezone.utc)
    existing = _parse_iso(user["current_period_end"]) or _parse_iso(user["pro_expires_at"])
    base = existing if existing and existing > moment else moment
    days = max(1, int(order["duration_days"] or PRO_DURATION_DAYS))
    expires_dt = base + timedelta(days=days)
    expires = expires_dt.isoformat(timespec="seconds")
    period_start = base.isoformat(timespec="seconds")
    plan_name = str(order["plan"] or "Pro")
    plan_tier = "PRO_10"
    # Map known plan names to tiers (backward compatible default PRO_10).
    try:
        from .plans import normalize_plan_tier
        if hasattr(order, "keys") and "plan_tier" in order.keys() and order["plan_tier"]:
            plan_tier = normalize_plan_tier(order["plan_tier"])
        else:
            plan_tier = normalize_plan_tier(plan_name)
    except Exception:
        plan_tier = "PRO_10"
    conn.execute(
        """UPDATE users
           SET plan=?, pro_expires_at=?, plan_tier=?, subscription_status='ACTIVE',
               current_period_start=?, current_period_end=?,
               subscription_verified=1, subscription_source='CASHFREE',
               fake_subscription_detected=0
           WHERE id=?""",
        (plan_name, expires, plan_tier, period_start, expires, order["user_id"]),
    )
    conn.execute(
        "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
        (
            order["user_id"],
            "billing_paid",
            f"Cashfree order {order['order_id']} paid ({source}); {plan_name} active until {expires}"[:400],
            ip,
            now,
        ),
    )
    record_subscription_audit(
        conn,
        order["user_id"],
        "payment_activated",
        plan_tier,
        {
            "orderId": order["order_id"],
            "source": source,
            "providerPaymentId": payment_id,
            "plan": plan_name,
            "expiresAt": expires,
        },
        now=now,
    )
    return True, expires


def refund_paid_order(
    conn,
    order,
    *,
    refund_id: str | None = None,
    source: str = "webhook",
    ip: str | None = None,
) -> tuple[bool, bool]:
    """Mark a File to PDF order fully refunded; revoke Pro if no other paid order exists.

    Returns ``(updated, access_revoked)``. Caller owns transaction.
    """
    now = utcnow()
    updated = conn.execute(
        "UPDATE billing_orders SET status='REFUNDED', updated_at=? "
        "WHERE order_id=? AND provider='cashfree' AND status='PAID'",
        (now, order["order_id"]),
    )
    if updated.rowcount == 0:
        return False, False
    other = query_one(
        conn,
        "SELECT order_id FROM billing_orders WHERE user_id=? AND provider='cashfree' AND status='PAID' LIMIT 1",
        (order["user_id"],),
    )
    revoked = False
    revoked_keys = 0
    if not other:
        conn.execute(
            """UPDATE users SET plan='Free', pro_expires_at=NULL, plan_tier='FREE',
               subscription_status='INACTIVE', current_period_start=NULL, current_period_end=NULL,
               subscription_verified=0, subscription_source=NULL, auto_renew=0,
               cancel_at_period_end=0, next_billing_at=NULL, provider_subscription_id=NULL
               WHERE id=?""",
            (order["user_id"],),
        )
        revoked = True
        revoked_keys = revoke_user_api_keys(conn, order["user_id"], "Subscription refunded")
        record_subscription_audit(
            conn,
            order["user_id"],
            "refund_revoked",
            "FREE",
            {
                "orderId": order["order_id"],
                "refundId": refund_id,
                "source": source,
                "revokedApiKeys": revoked_keys,
            },
            now=now,
        )
    detail = f"Cashfree refund {refund_id or ''} for order {order['order_id']} ({source})".strip()
    if revoked:
        detail += "; Pro access revoked"
    conn.execute(
        "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
        (order["user_id"], "billing_refunded", detail[:400], ip, now),
    )
    return True, revoked

def sweep_expired_subscriptions(conn) -> int:
    """Mark expired active subscriptions as EXPIRED/FREE. Real-time entitlement guard
    already denies access after expiry; this keeps stored state tidy."""
    now = utcnow()
    rows = conn.execute(
        "SELECT id, plan_tier, current_period_end FROM users WHERE subscription_status='ACTIVE' AND current_period_end IS NOT NULL"
    ).fetchall()
    changed = 0
    moment = datetime.now(timezone.utc)
    for row in rows:
        end = _parse_iso(row["current_period_end"])
        if end is None or end > moment:
            continue
        conn.execute(
            """UPDATE users SET plan='Free', pro_expires_at=NULL, plan_tier='FREE',
               subscription_status='EXPIRED', current_period_start=NULL, current_period_end=NULL,
               subscription_verified=0, subscription_source=NULL, auto_renew=0,
               cancel_at_period_end=0, next_billing_at=NULL
               WHERE id=? AND subscription_status='ACTIVE'""",
            (row["id"],),
        )
        revoked_keys = revoke_user_api_keys(conn, row["id"], "Subscription expired")
        record_subscription_audit(
            conn,
            row["id"],
            "expired",
            row["plan_tier"],
            {"periodEnd": row["current_period_end"], "revokedApiKeys": revoked_keys},
            now=now,
        )
        changed += 1
    if changed:
        conn.commit()
    return changed
