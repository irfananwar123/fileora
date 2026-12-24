"""Plan tiers, quotas and entitlement helpers.

This is the Python source of truth for Fileora plan limits. The API and the job
worker enforce these values. Usage is derived from the jobs table, so failed or
cancelled jobs do not consume quota.
"""

from __future__ import annotations

from datetime import datetime, time, timezone
from typing import Any

from .db import query_one

PLAN_TIERS = ("FREE", "STARTER_3", "PLUS_5", "PRO_10")

TIER_LIMITS: dict[str, dict[str, Any]] = {
    "FREE": {
        "tier": "free",
        "planTier": "FREE",
        "name": "Free",
        "priceUsd": 0,
        "dailyTasks": 3,
        "maxFileMb": 15,
        "maxPages": 25,
        "batch": 2,
        "historyDays": 1,
        "aiCreditsMonth": 0,
        "priorityQueue": False,
    },
    "STARTER_3": {
        "tier": "starter",
        "planTier": "STARTER_3",
        "name": "Starter",
        "priceUsd": 3,
        "dailyTasks": 20,
        "maxFileMb": 50,
        "maxPages": 100,
        "batch": 5,
        "historyDays": 7,
        "aiCreditsMonth": 0,
        "priorityQueue": False,
    },
    "PLUS_5": {
        "tier": "plus",
        "planTier": "PLUS_5",
        "name": "Plus",
        "priceUsd": 5,
        "dailyTasks": None,
        "maxFileMb": 150,
        "maxPages": None,
        "batch": 25,
        "historyDays": 30,
        "aiCreditsMonth": 30,
        "priorityQueue": False,
    },
    "PRO_10": {
        "tier": "pro",
        "planTier": "PRO_10",
        "name": "Pro",
        "priceUsd": 10,
        "dailyTasks": None,
        "maxFileMb": 500,
        "maxPages": None,
        "batch": 50,
        "historyDays": 90,
        "aiCreditsMonth": None,
        "priorityQueue": True,
    },
}

# Backward compat for legacy plan names stored before the 4-tier model.
LEGACY_PLAN_TO_TIER = {
    "free": "FREE",
    "starter": "STARTER_3",
    "starter_3": "STARTER_3",
    "plus": "PLUS_5",
    "plus_5": "PLUS_5",
    "pro": "PRO_10",
    "pro_10": "PRO_10",
    "team": "PRO_10",
    "enterprise": "PRO_10",
    "business": "PRO_10",
    "premium": "PRO_10",
}

PRO_PLAN_NAMES = {"pro", "team", "enterprise", "business", "premium", "plus", "plus_5", "starter", "starter_3", "pro_10"}


def normalize_plan_tier(value: Any) -> str:
    raw = str(value or "").strip()
    if not raw:
        return "FREE"
    upper = raw.upper()
    if upper in TIER_LIMITS:
        return upper
    return LEGACY_PLAN_TO_TIER.get(raw.lower(), "FREE")


def _uval(user: Any, key: str, default=None):
    if user is None:
        return default
    if isinstance(user, dict):
        return user.get(key, default)
    try:
        if hasattr(user, "keys") and key in user.keys():
            return user[key]
    except Exception:
        pass
    return default


def tier_from_user(user: dict[str, Any] | None) -> str:
    if not user:
        return "FREE"
    # New field wins when present.
    tier = normalize_plan_tier(_uval(user, "plan_tier"))
    if tier != "FREE" or str(_uval(user, "plan_tier") or "").strip():
        return tier
    # Legacy fallback.
    return normalize_plan_tier(_uval(user, "plan"))


def is_paid_tier(tier: str) -> bool:
    return normalize_plan_tier(tier) != "FREE"


def is_pro(user: dict[str, Any] | None) -> bool:
    if not user:
        return False
    return is_paid_tier(tier_from_user(user))


def limits_for(user: dict[str, Any] | None, *, tier: str | None = None) -> dict[str, Any]:
    resolved = normalize_plan_tier(tier or tier_from_user(user))
    limits = dict(TIER_LIMITS[resolved])
    # Preserve legacy name if a non-standard plan name is present.
    if user and _uval(user, "plan") and not tier:
        legacy = str(_uval(user, "plan") or "").strip()
        if legacy and legacy.lower() not in {"free"}:
            limits["name"] = limits["name"]
    return limits


def day_start_iso() -> str:
    now = datetime.now(timezone.utc)
    return datetime.combine(now.date(), time.min, tzinfo=timezone.utc).isoformat(timespec="seconds")


def used_today(conn, user_id: str) -> int:
    if not user_id:
        return 0
    row = query_one(
        conn,
        "SELECT COUNT(*) AS n FROM jobs WHERE user_id=? AND created_at>=? AND status NOT IN ('FAILED','CANCELLED')",
        (user_id, day_start_iso()),
    )
    return int(row["n"] or 0) if row else 0


def plan_payload(user: dict[str, Any] | None = None, conn=None, effective: str | None = None) -> dict[str, Any]:
    limits = limits_for({"plan_tier": effective} if effective else user, tier=effective)
    used = 0
    if user and conn is not None:
        try:
            used = used_today(conn, user["id"])
        except Exception:
            used = 0
    daily = limits["dailyTasks"]
    return {
        "tier": limits["tier"],
        "planTier": limits["planTier"],
        "name": limits["name"],
        "dailyTasks": daily,
        "usedToday": used,
        "remaining": None if daily is None else max(0, daily - used),
        "maxFileMb": limits["maxFileMb"],
        "maxPages": limits["maxPages"],
        "batch": limits["batch"],
        "historyDays": limits["historyDays"],
        "aiCreditsMonth": limits["aiCreditsMonth"],
        "priorityQueue": limits["priorityQueue"],
        "enforced": False,
    }


class PlanLimitError(Exception):
    def __init__(self, message: str, status: int = 403, upgrade: dict[str, Any] | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.upgrade = upgrade or {}


def check_job_allowed(user, conn, sizes: list[tuple[str, int]], file_count: int, *, tier: str | None = None) -> None:
    """Raise PlanLimitError when this upload would exceed the user's plan."""
    limits = limits_for(user, tier=tier)
    max_bytes = int(limits["maxFileMb"]) * 1024 * 1024
    for name, size in sizes:
        if size > max_bytes:
            raise PlanLimitError(
                f"{name} is {size / (1024 * 1024):.1f} MB. The {limits['name']} plan allows "
                f"{limits['maxFileMb']} MB per file - upgrade for a higher tier.",
                413,
                {"limit": "maxFileMb", "allowed": limits["maxFileMb"], "plan": limits["name"], "planTier": limits["planTier"]},
            )
    if file_count > int(limits["batch"]):
        raise PlanLimitError(
            f"The {limits['name']} plan processes {limits['batch']} files at a time - upgrade for larger batches.",
            413,
            {"limit": "batch", "allowed": limits["batch"], "plan": limits["name"], "planTier": limits["planTier"]},
        )
    daily = limits["dailyTasks"]
    if daily is not None:
        used = used_today(conn, user["id"])
        if used >= daily:
            raise PlanLimitError(
                f"You have used all {daily} server tasks for today on the {limits['name']} plan. "
                "Upgrade for more capacity, or come back tomorrow.",
                429,
                {"limit": "dailyTasks", "allowed": daily, "used": used, "plan": limits["name"], "planTier": limits["planTier"]},
            )
TOOL_TIER_REQUIREMENTS = {
    # FREE
    "merge-pdf": "FREE", "split-pdf": "FREE", "compress-pdf": "FREE", "rotate-pdf": "FREE", "extract-pdf-pages": "FREE", "inspect-pdf": "FREE",
    # STARTER_3
    "print-studio": "STARTER_3", "scan-enhance": "STARTER_3", "crop-repair": "STARTER_3", "form-filler": "STARTER_3", "bates-number": "STARTER_3", "add-page-numbers": "STARTER_3",
    # PLUS_5
    "pdf-to-docx": "PLUS_5", "docx-to-pdf": "PLUS_5", "pptx-to-pdf": "PLUS_5", "office-convert": "PLUS_5", "convert-pdf": "PLUS_5", "ocr-pdf": "PLUS_5", "edit-pdf": "PLUS_5", "summarize-pdf": "PLUS_5", "ai-pdf": "PLUS_5",
    # PRO_10
    "bank-to-excel": "PRO_10", "redact-audit": "PRO_10", "esign-studio": "PRO_10", "protect-sign": "PRO_10", "protect-pdf": "PRO_10", "unlock-pdf": "PRO_10", "mail-merge": "PRO_10", "study-ai": "PRO_10", "translate-pdf": "PRO_10",
}

TIER_RANK = {"FREE": 0, "STARTER_3": 1, "PLUS_5": 2, "PRO_10": 3}


def required_tier_for_tool(tool_id: str) -> str:
    return normalize_plan_tier(TOOL_TIER_REQUIREMENTS.get(str(tool_id or ""), "FREE"))


def has_feature_access(tier: str, required_tier: str) -> bool:
    return TIER_RANK.get(normalize_plan_tier(tier), 0) >= TIER_RANK.get(normalize_plan_tier(required_tier), 0)
