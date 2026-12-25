"""Cashfree Payment Gateway integration for Fileora.

Everything here is Fileora-specific: backend-only credentials, Fileora order
IDs and Fileora's own ``billing_orders``/``billing_events`` records. Other
products sharing the same Cashfree merchant account are never consulted or
updated, and webhooks for unknown order IDs are ignored.

No real payment is initiated by this module during tests; outbound HTTP calls
only happen when a signed-in user starts checkout or when Fileora verifies a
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

logger = logging.getLogger(__name__)

CASHFREE_PRODUCTION_BASE = "https://api.cashfree.com/pg"
CASHFREE_SANDBOX_BASE = "https://sandbox.cashfree.com/pg"
CASHFREE_DEFAULT_API_VERSION = "2026-01-01"
CASHFREE_ORDER_PREFIX = "fileora_"
CASHFREE_DEFAULT_PHONE = "9999999999"
PRO_DURATION_DAYS = 30

# Restricted private production test offer (server-side only). Never trust
# client-supplied identity, amount, plan, tier, or duration.
TEST_OFFER_CODE = "starter_test_10_30d"
TEST_OFFER_AMOUNT_PAISE = 1000  # ₹10.00
TEST_OFFER_PLAN = "Starter"
TEST_OFFER_TIER = "STARTER_3"
TEST_OFFER_DURATION_DAYS = 30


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


def cashfree_mode(config) -> str:
    env = str(_setting(config, "CASHFREE_ENV", "sandbox") or "sandbox").strip().lower()
    return "production" if env in {"production", "prod"} else "sandbox"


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


def test_offer_user_ids(config) -> set[str]:
    raw = str(_setting(config, "FILEORA_TEST_OFFER_USER_IDS", "") or "")
    parts = [p.strip() for p in raw.replace(",", " ").split() if p.strip()]
    return set(parts)


def is_test_offer_eligible(config, user_id: str | None) -> bool:
    uid = str(user_id or "").strip()
    return bool(uid) and uid in test_offer_user_ids(config)


def test_offer_one_time(config) -> bool:
    return bool(_setting(config, "FILEORA_TEST_OFFER_ONE_TIME", True))


def test_offer_already_used(conn, user_id: str) -> bool:
    row = query_one(
        conn,
        "SELECT order_id FROM billing_orders "
        "WHERE provider='cashfree' AND user_id=? AND offer_code=? AND status='PAID' LIMIT 1",
        (str(user_id), TEST_OFFER_CODE),
    )
    return bool(row)


def resolve_public_base_url(config, request) -> str:
    """Return the public Fileora origin used in Cashfree return URLs."""
    configured = (
        str(_setting(config, "PUBLIC_BASE_URL", "") or "").strip().rstrip("/")
        or str(_setting(config, "FILEORA_PUBLIC_URL", "") or "").strip().rstrip("/")
    )
    if cashfree_mode(config) == "production" and not configured:
        # Never trust Host/X-Forwarded-Host for a live payment return URL.
        raise BillingConfigError(
            "Production Cashfree checkout requires FILEORA_PUBLIC_URL to be set to the approved HTTPS site origin."
        )
    base = configured or str(request.host_url or "").rstrip("/")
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
            "The Fileora public URL is not configured correctly for payments. Set FILEORA_PUBLIC_URL to the HTTPS site origin."
        )
    if cashfree_mode(config) == "production":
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


def new_cashfree_order_id() -> str:
    """Unique Fileora order ID (Cashfree allows 3-45 alphanumeric/_/- chars)."""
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
        name = "Fileora Customer"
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


def _request_json(method: str, url: str, *, headers: dict, payload: dict | None = None, timeout: int = 15) -> dict:
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read().decode("utf-8", "replace")
        parsed = json.loads(raw or "{}")
        if not isinstance(parsed, dict):
            raise CashfreeError("The payment provider returned an unexpected response.", 502)
        return parsed
    except urllib.error.HTTPError as exc:
        try:
            detail = exc.read(2000).decode("utf-8", "replace")
        except Exception:
            detail = ""
        logger.error("Cashfree %s request failed with HTTP %s: %s", method, exc.code, detail[:500])
        raise CashfreeError("The payment provider did not accept the request. Please try again.", 502) from exc
    except CashfreeError:
        raise
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        logger.exception("Cashfree %s request could not be completed", method)
        raise CashfreeError("The payment provider is temporarily unavailable. Please try again in a moment.", 503) from exc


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
        "order_note": "Fileora subscription purchase",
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
    )
    return response


def cashfree_order_matches(order, provider_order: dict) -> tuple[bool, str | None]:
    """Check that Cashfree's order matches the Fileora order it claims to pay."""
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


def insert_order(conn, *, order_id: str, user_id: str, amount_paise: int, duration_days: int = PRO_DURATION_DAYS, plan: str = "Pro", plan_tier: str = "PRO_10", offer_code: str | None = None) -> None:
    now = utcnow()
    conn.execute(
        "INSERT INTO billing_orders "
        "(order_id,provider,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at,offer_code) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (order_id, "cashfree", user_id, plan, int(amount_paise), "INR", int(duration_days), "CREATED", now, now, offer_code),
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
    """Atomically mark a Fileora order paid and extend the owner's subscription.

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
        "UPDATE users SET plan=?, pro_expires_at=?, plan_tier=?, subscription_status='ACTIVE', current_period_start=?, current_period_end=? WHERE id=?",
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
    return True, expires


def refund_paid_order(
    conn,
    order,
    *,
    refund_id: str | None = None,
    source: str = "webhook",
    ip: str | None = None,
) -> tuple[bool, bool]:
    """Mark a Fileora order fully refunded; revoke Pro if no other paid order exists.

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
    if not other:
        conn.execute(
            "UPDATE users SET plan='Free', pro_expires_at=NULL, plan_tier='FREE', subscription_status='INACTIVE', current_period_start=NULL, current_period_end=NULL WHERE id=?",
            (order["user_id"],),
        )
        revoked = True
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
            "UPDATE users SET plan='Free', pro_expires_at=NULL, plan_tier='FREE', subscription_status='EXPIRED', current_period_start=NULL, current_period_end=NULL WHERE id=? AND subscription_status='ACTIVE'",
            (row["id"],),
        )
        conn.execute(
            "INSERT INTO subscription_audit_log (user_id, action, plan_tier, details, created_at) VALUES (?,?,?,?,?)",
            (row["id"], "expired", row["plan_tier"], f"Auto-expired at {row['current_period_end']}", now),
        )
        changed += 1
    if changed:
        conn.commit()
    return changed
