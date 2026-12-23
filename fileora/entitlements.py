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


def admin_emails(config) -> set[str]:
    raw = str(_setting(config, "ADMIN_EMAILS") or "")
    return {part.strip().lower() for part in raw.split(",") if part.strip()}


def is_admin(user: dict[str, Any] | None, config) -> bool:
    if not user:
        return False
    if user.get("role") == "admin":
        return True
    email = str(user.get("email") or "").strip().lower()
    return bool(email) and email in admin_emails(config)


def payments_enabled(config) -> bool:
    return bool(_setting(config, "ENABLE_PAYMENTS"))


def _plan_active(user: dict[str, Any]) -> bool:
    if str(user.get("plan") or "").strip().lower() not in PRO_PLAN_NAMES:
        return False
    expires = user.get("pro_expires_at")
    if not expires:
        return True
    try:
        parsed = datetime.fromisoformat(str(expires).replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed > datetime.now(timezone.utc)
    except ValueError:
        return True


def effective_plan(user: dict[str, Any] | None, config) -> str:
    """PRO for admins always; for everyone else only a paid, unexpired plan."""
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
