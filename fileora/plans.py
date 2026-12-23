"""Plan tiers, quotas and entitlement helpers for Free and Pro accounts.

The limits live here (not in the UI) so the API and the job worker enforce the
same numbers. Usage is derived from the jobs table, which means a failed job
never consumes quota: only jobs that are not FAILED/CANCELLED count.
"""

from __future__ import annotations

from datetime import datetime, time, timezone
from typing import Any

from .db import query_one

FREE = {
    "tier": "free",
    "name": "Free",
    "dailyTasks": 3,
    "maxFileMb": 15,
    "maxPages": 25,
    "batch": 2,
    "historyDays": 1,
}

PRO = {
    "tier": "pro",
    "name": "Pro",
    "dailyTasks": None,
    "maxFileMb": 250,
    "maxPages": None,
    "batch": 50,
    "historyDays": 90,
}

PRO_PLAN_NAMES = {"pro", "team", "enterprise", "business", "premium"}


def is_pro(user: dict[str, Any] | None) -> bool:
    if not user:
        return False
    return str(user.get("plan") or "").strip().lower() in PRO_PLAN_NAMES


def limits_for(user: dict[str, Any] | None) -> dict[str, Any]:
    limits = dict(PRO if is_pro(user) else FREE)
    if is_pro(user) and user and user.get("plan"):
        limits["name"] = str(user["plan"])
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
    limits = limits_for({"plan": effective} if effective else user)
    used = 0
    if user and conn is not None:
        try:
            used = used_today(conn, user["id"])
        except Exception:
            used = 0
    daily = limits["dailyTasks"]
    return {
        "tier": limits["tier"],
        "name": limits["name"],
        "dailyTasks": daily,
        "usedToday": used,
        "remaining": None if daily is None else max(0, daily - used),
        "maxFileMb": limits["maxFileMb"],
        "maxPages": limits["maxPages"],
        "batch": limits["batch"],
        "historyDays": limits["historyDays"],
        "enforced": False,
    }


class PlanLimitError(Exception):
    def __init__(self, message: str, status: int = 403, upgrade: dict[str, Any] | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.upgrade = upgrade or {}


def check_job_allowed(user, conn, sizes: list[tuple[str, int]], file_count: int) -> None:
    """Raise PlanLimitError when this upload would exceed the user's plan."""
    limits = limits_for(user)
    max_bytes = int(limits["maxFileMb"]) * 1024 * 1024
    for name, size in sizes:
        if size > max_bytes:
            raise PlanLimitError(
                f"{name} is {size / (1024 * 1024):.1f} MB. The {limits['name']} plan allows "
                f"{limits['maxFileMb']} MB per file - upgrade to Pro for 250 MB files.",
                413,
                {"limit": "maxFileMb", "allowed": limits["maxFileMb"], "plan": limits["name"]},
            )
    if file_count > int(limits["batch"]):
        raise PlanLimitError(
            f"The {limits['name']} plan processes {limits['batch']} files at a time - upgrade for batches of 50.",
            413,
            {"limit": "batch", "allowed": limits["batch"], "plan": limits["name"]},
        )
    daily = limits["dailyTasks"]
    if daily is not None:
        used = used_today(conn, user["id"])
        if used >= daily:
            raise PlanLimitError(
                f"You have used all {daily} server tasks for today on the Free plan. "
                "Upgrade to Pro for unlimited tasks, or come back tomorrow.",
                429,
                {"limit": "dailyTasks", "allowed": daily, "used": used, "plan": limits["name"]},
            )
