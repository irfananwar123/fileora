"""Server-side entitlements and real-time subscription resolution.

The UI may hide controls, but the API and job worker decide with these helpers.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .plans import TIER_LIMITS, limits_for, normalize_plan_tier, queue_label


def _setting(config, key: str, default=None):
    """Accept either a Flask app or its config mapping."""
    source = getattr(config, "config", config)
    return source.get(key, default)


def _val(obj: Any, key: str, default=None):
    if obj is None:
        return default
    try:
        if isinstance(obj, dict):
            return obj.get(key, default)
        if hasattr(obj, "keys") and key in obj.keys():
            return obj[key]
    except Exception:
        return default
    return default


def _parse_dt(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


TRUSTED_SUBSCRIPTION_SOURCES = frozenset({
    "CASHFREE",
    "STRIPE",
    "RAZORPAY",
    "GOOGLE_PLAY",
    "APP_STORE",
    "ADMIN_GRANTED",
    "MANUAL",
})
PAYMENT_PROVIDER_SOURCES = frozenset({"CASHFREE", "STRIPE", "RAZORPAY", "GOOGLE_PLAY", "APP_STORE"})
MANUAL_SUBSCRIPTION_SOURCES = frozenset({"ADMIN_GRANTED", "MANUAL"})


def _truthy(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    return str(value or "").strip().lower() in {"1", "true", "yes", "on"}


def is_admin(user: dict[str, Any] | None, config=None) -> bool:
    """Administrator rights come only from the database role column."""
    return bool(user and str(_val(user, "role", "") or "").strip().lower() == "admin")


def payments_operator_enabled(config) -> bool:
    """Operator switch: enables paid entitlements and checkout attempts."""
    return bool(_setting(config, "ENABLE_PAYMENTS"))


def payments_enabled(config) -> bool:
    """True only when checkout is switched on and Cashfree config is usable."""
    if not payments_operator_enabled(config):
        return False
    from .billing import cashfree_checkout_ready

    return cashfree_checkout_ready(config)


def admin_simulated_tier(user: dict[str, Any] | None, config=None) -> str | None:
    """Admin-only UI simulator (signed cookie). Never applies to non-admins."""
    if not is_admin(user, config):
        return None
    try:
        from flask import request
        raw = (request.cookies.get("fileora_sim_tier") or "").strip().upper()
    except Exception:
        return None
    if raw in TIER_LIMITS:
        return raw
    return None


def _active_paid_tier(user: dict[str, Any]) -> str | None:
    """Return the active paid tier only for a verified, paid subscription.

    A stored ``plan_tier``/``ACTIVE`` pair or a legacy ``plan='Pro'`` string is
    never enough on its own: it must have a trusted provider/admin source, a
    successful verification flag, and an unexpired billing period. This keeps
    self-assigned or stale plan fields from granting STARTER/PLUS/PRO.
    """
    tier = normalize_plan_tier(_val(user, "plan_tier"))
    if tier == "FREE":
        return None
    status = str(_val(user, "subscription_status", "") or "").strip().upper()
    if status != "ACTIVE":
        return None
    if not _truthy(_val(user, "subscription_verified")):
        return None
    source = str(_val(user, "subscription_source", "") or "").strip().upper()
    if source not in TRUSTED_SUBSCRIPTION_SOURCES:
        return None
    if _truthy(_val(user, "fake_subscription_detected")):
        return None
    period_end = _parse_dt(_val(user, "current_period_end"))
    if not period_end or datetime.now(timezone.utc) >= period_end:
        return None
    return tier


def has_verified_paid_subscription(user: dict[str, Any] | None) -> bool:
    """True only when stored subscription fields prove an unexpired paid plan.

    Unlike ``resolve_effective_tier`` this ignores the operator billing switch,
    so callers can distinguish a lapsed/forged subscription from a temporary
    checkout outage before revoking API keys.
    """
    if not user or is_admin(user):
        return False
    return _active_paid_tier(user) is not None


def resolve_effective_tier(user: dict[str, Any] | None, config=None) -> str:
    """Real-time tier guard. Expired subscriptions instantly resolve to FREE."""
    if not user:
        return "FREE"
    if is_admin(user, config):
        sim = admin_simulated_tier(user, config)
        return sim or "PRO_10"
    # Banned users always resolve to FREE regardless of stored plan.
    if _truthy(_val(user, "is_banned")):
        return "FREE"
    # Fake-detected subscriptions are revoked — no paid entitlement.
    if _truthy(_val(user, "fake_subscription_detected")):
        return "FREE"
    if not payments_operator_enabled(config):
        # When payments are off, preserve existing admin-only Pro behavior and do not
        # grant paid tiers from stale records. (Admins already returned PRO_10.)
        # Paid users keep access while ENABLE_PAYMENTS is on even if checkout
        # configuration is temporarily incomplete; the UI stops selling then.
        return "FREE"
    return _active_paid_tier(user) or "FREE"


def effective_plan(user: dict[str, Any] | None, config) -> str:
    """Backward-compatible plan name for existing callers/UI."""
    tier = resolve_effective_tier(user, config)
    return "PRO" if tier != "FREE" else "FREE"


def entitlements(user: dict[str, Any] | None, config) -> dict[str, Any]:
    tier = resolve_effective_tier(user, config)
    limits = limits_for(None, tier=tier)
    active = _active_paid_tier(user) if user else None
    period_end = _parse_dt(_val(user, "current_period_end")) if user else None
    legacy_end = _parse_dt(_val(user, "pro_expires_at")) if user else None
    end_dt = period_end or legacy_end
    expired = bool(end_dt and end_dt <= datetime.now(timezone.utc) and not active)
    if _truthy(_val(user, "fake_subscription_detected")):
        status = "REVOKED"
    else:
        status = "ACTIVE" if active else ("EXPIRED" if expired else "INACTIVE")
    stored_plan = str(_val(user, "plan", "") or "").strip()
    plan_label = stored_plan if active and stored_plan else limits["name"]
    billing_cycle = None
    if active:
        lowered = plan_label.lower()
        billing_cycle = "yearly" if ("yearly" in lowered or "annual" in lowered) else "monthly"
    return {
        "plan": "PRO" if tier != "FREE" else "FREE",
        "planTier": tier,
        "planName": limits["name"],
        "planLabel": plan_label,
        "billingCycle": billing_cycle,
        "subscriptionStatus": status,
        "currentPeriodEnd": end_dt.isoformat(timespec="seconds") if end_dt else None,
        "autoRenew": bool(_val(user, "auto_renew")),
        "cancelAtPeriodEnd": bool(_val(user, "cancel_at_period_end")),
        "nextBillingAt": _val(user, "next_billing_at"),
        "providerSubscriptionId": _val(user, "provider_subscription_id"),
        "adFree": tier != "FREE",
        "admin": is_admin(user, config),
        "paymentsEnabled": payments_enabled(config),
        "limits": {
            "dailyTasks": limits["dailyTasks"],
            "maxFileMb": limits["maxFileMb"],
            "maxPages": limits["maxPages"],
            "batch": limits["batch"],
            "historyDays": limits["historyDays"],
            "aiCreditsMonth": limits["aiCreditsMonth"],
            "priorityQueue": limits["priorityQueue"],
            "serverPriority": limits["serverPriority"],
            "serverDelayMs": limits["serverDelayMs"],
            "downloadKbps": limits["downloadKbps"],
            "highToolsPerDay": limits["highToolsPerDay"],
            "queueLabel": queue_label(tier),
        },
    }


def entitled_user(user: dict[str, Any]) -> dict[str, Any]:
    """A user copy whose plan fields reflect the effective tier (for quota code)."""
    from flask import current_app

    tier = resolve_effective_tier(user, current_app)
    plan_name = "Free" if tier == "FREE" else TIER_LIMITS[tier]["name"]
    base = dict(user) if not isinstance(user, dict) else dict(user)
    base["plan"] = plan_name
    base["plan_tier"] = tier
    return base