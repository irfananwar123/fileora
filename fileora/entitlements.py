"""Server-side entitlements: who is Pro, who sees ads and what is enabled.

This is the Python twin of the frontend's `getEffectivePlan`: the UI may hide
things, but the API and the job worker decide with these helpers.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .plans import PRO_PLAN_NAMES, limits_for

PRO = "PRO"
FREE = "FREE"


def _setting(config, key: str, default=None):
    """Accept either a Flask app or its config mapping."""
    source = getattr(config, "config", config)
    return source.get(key, default)


def is_admin(user: dict[str, Any] | None, config=None) -> bool:
    """Administrator rights come only from the database role column.

    The old ADMIN_EMAILS auto-promotion path is intentionally gone: an attacker
    who registered (or changed their email to) a configured address must never
    become an administrator.
    """
    return bool(user and str(user.get("role") or "").strip().lower() == "admin")


def payments_enabled(config) -> bool:
    return bool(_setting(config, "ENABLE_PAYMENTS"))


def _plan_active(user: dict[str, Any]) -> bool:
    if str(user.get("plan") or "").strip().lower() not in PRO_PLAN_NAMES:
        return False
    expires = user.get("pro_expires_at")
    if not expires:
        # A paid plan without an expiry is not trusted; admin grants and
        # billing webhooks always write an explicit expiry.
        return False
    try:
        parsed = datetime.fromisoformat(str(expires).replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed > datetime.now(timezone.utc)
    except (TypeError, ValueError):
        return False


def effective_plan(user: dict[str, Any] | None, config) -> str:
    """PRO for admins; otherwise only an active paid plan while billing is on."""
    if not user:
        return FREE
    if is_admin(user, config):
        return PRO
    if payments_enabled(config) and _plan_active(user):
        return PRO
    return FREE


def entitlements(user: dict[str, Any] | None, config) -> dict[str, Any]:
    plan = effective_plan(user, config)
    limits = limits_for({"plan": plan})
    return {
        "plan": plan,
        "adFree": plan == PRO,
        "admin": is_admin(user, config),
        "paymentsEnabled": payments_enabled(config),
        "limits": {
            "dailyTasks": limits["dailyTasks"],
            "maxFileMb": limits["maxFileMb"],
            "maxPages": limits["maxPages"],
            "batch": limits["batch"],
            "historyDays": limits["historyDays"],
        },
    }


def entitled_user(user: dict[str, Any]) -> dict[str, Any]:
    """A user copy whose plan column is the effective plan (for quota code)."""
    from flask import current_app

    return {**user, "plan": effective_plan(user, current_app)}
