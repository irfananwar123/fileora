"""Plan tiers, quotas and entitlement helpers.

This is the Python source of truth for File to PDF plan limits. The API and the job
worker enforce these values. Usage is derived from the persistent
``user_daily_usage`` table so that deleting conversion history can never reset
or bypass daily limits.

Server-tool policy by tier:
- FREE: 3 server tasks/day, 1 high-tier tool trial/day, standard queue with a
  deliberate processing delay, and throttled downloads.
- STARTER_3: 20 tasks/day, priority queue, no processing delay, faster downloads.
- PLUS_5: unlimited tasks, higher priority queue, no processing delay, faster downloads.
- PRO_10: unlimited everything, highest priority, no delay, unthrottled downloads.
"""

from __future__ import annotations

from datetime import datetime, time, timezone
from typing import Any

from .db import query_one, utcnow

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
        "serverPriority": 0,
        "serverDelayMs": 2500,
        "downloadKbps": 96,
        "highToolsPerDay": 1,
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
        "priorityQueue": True,
        "serverPriority": 1,
        "serverDelayMs": 0,
        "downloadKbps": 1024,
        "highToolsPerDay": 20,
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
        "priorityQueue": True,
        "serverPriority": 2,
        "serverDelayMs": 0,
        "downloadKbps": 4096,
        "highToolsPerDay": None,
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
        "serverPriority": 3,
        "serverDelayMs": 0,
        "downloadKbps": None,
        "highToolsPerDay": None,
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
    "pro yearly": "PRO_10",
    "pro_yearly": "PRO_10",
    "yearly": "PRO_10",
    "team": "PRO_10",
    "enterprise": "PRO_10",
    "business": "PRO_10",
    "premium": "PRO_10",
}

PRO_PLAN_NAMES = {"pro", "pro yearly", "pro_yearly", "team", "enterprise", "business", "premium", "plus", "plus_5", "starter", "starter_3", "pro_10"}

TIER_RANK = {"FREE": 0, "STARTER_3": 1, "PLUS_5": 2, "PRO_10": 3}

# Tools above the FREE tier count as "high" server tools and are subject to
# the tier's daily high-tool allowance. Keep this map in sync with
# web/lib/plans/ui.ts requiredTierForTool().
TOOL_TIER_REQUIREMENTS = {
    # added
    "organize-pdf": "STARTER_3", "repair-pdfa": "PRO_10", "pdf-to-excel": "PRO_10", "pdf-to-ppt": "PRO_10", "excel-to-pdf": "STARTER_3", "html-to-pdf": "STARTER_3", "watermark-pdf": "STARTER_3", "protect-unlock-pdf": "STARTER_3", "pdf-to-word": "PLUS_5",
    # FREE (browser/light tools)
    "merge-pdf": "FREE", "split-pdf": "FREE", "split-pdf-by-size": "FREE", "remove-blank-pages": "FREE", "id-card-maker": "FREE", "compress-pdf": "FREE",
    "rotate-pdf": "FREE", "extract-pdf-pages": "FREE", "inspect-pdf": "FREE",
    "add-page-numbers": "FREE", "jpg-to-png": "FREE", "png-to-jpg": "FREE",
    "webp-to-png": "FREE", "image-to-webp": "FREE", "resize-image": "FREE",
    # STARTER_3
    "pdf-to-png": "STARTER_3", "pdf-to-jpg": "STARTER_3",
    "pdf-to-text": "STARTER_3", "image-to-pdf": "STARTER_3", "txt-to-pdf": "STARTER_3",
    "print-studio": "STARTER_3", "scan-enhance": "STARTER_3", "crop-repair": "STARTER_3",
    "form-filler": "STARTER_3", "bates-number": "STARTER_3",
    # PLUS_5
    "pdf-to-docx": "PLUS_5", "docx-to-pdf": "PLUS_5", "pptx-to-pdf": "PLUS_5",
    "office-convert": "PLUS_5", "convert-pdf": "PLUS_5", "ocr-pdf": "PLUS_5",
    "edit-pdf": "PLUS_5", "summarize-pdf": "PLUS_5", "ai-pdf": "PLUS_5",
    "docx-to-text": "PLUS_5", "pptx-to-text": "PLUS_5", "txt-to-docx": "PLUS_5",
    "csv-to-xlsx": "PLUS_5", "xlsx-to-csv": "PLUS_5",
    # PRO_10
    "bank-to-excel": "PRO_10", "redact-audit": "PRO_10", "esign-studio": "PRO_10",
    "protect-sign": "PRO_10", "protect-pdf": "PRO_10", "unlock-pdf": "PRO_10",
    "mail-merge": "PRO_10", "study-ai": "PRO_10", "translate-pdf": "PRO_10",
    # MASTER UPGRADE advanced studio tools
    "cmyk-preflight": "PRO_10", "cad-blueprint-pdf": "PRO_10", "pdf-accessibility-audit": "PRO_10",
    "batch-auto-rename": "PLUS_5", "einvoice-pdf-xml": "PRO_10", "resume-ats-check": "STARTER_3",
    "contract-diff-ledger": "PRO_10", "developer-api": "PRO_10",
    "pdf-link-checker": "STARTER_3",
    "pdf-reader-notes": "FREE",
    "create-pdf-form": "PLUS_5",
    "pdf-portfolio": "PRO_10",
    "qr-verify-stamp": "PRO_10",
}

SERVER_ONLY_TOOLS = frozenset({"protect-pdf", "unlock-pdf", "redact-audit", "organize-pdf", "repair-pdfa", "pdf-to-excel", "pdf-to-ppt", "excel-to-pdf", "html-to-pdf", "watermark-pdf", "protect-unlock-pdf", "pdf-to-word",
    "cmyk-preflight", "cad-blueprint-pdf", "pdf-accessibility-audit", "batch-auto-rename", "einvoice-pdf-xml", "resume-ats-check", "contract-diff-ledger"})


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
    return limits


def day_start_iso() -> str:
    now = datetime.now(timezone.utc)
    return datetime.combine(now.date(), time.min, tzinfo=timezone.utc).isoformat(timespec="seconds")


def _ensure_daily_usage_table(conn) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS user_daily_usage (
            user_id TEXT NOT NULL,
            usage_date TEXT NOT NULL,
            tasks_count INTEGER NOT NULL DEFAULT 0,
            high_tools_count INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        )"""
    )
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_user_daily_usage_user_date ON user_daily_usage(user_id, usage_date)")


def _ensure_daily_row(conn, user_id: str) -> None:
    """Ensure a daily usage row exists for today.

    The row is keyed by (user_id, usage_date) so a new calendar day naturally
    starts at zero without deleting history. INSERT OR IGNORE makes this safe
    under concurrent job creation.
    """
    today = day_start_iso()
    sql = (
        "INSERT INTO user_daily_usage (user_id, usage_date, tasks_count, high_tools_count, updated_at) "
        "VALUES (?,?,0,0,?) ON CONFLICT(user_id, usage_date) DO NOTHING"
    )
    try:
        conn.execute(sql, (user_id, today, utcnow()))
    except Exception:
        # Self-heal if schema migration hasn't run yet on this DB.
        _ensure_daily_usage_table(conn)
        conn.execute(sql, (user_id, today, utcnow()))


def increment_daily_usage(conn, user_id: str, is_high_tool: bool = False) -> None:
    """Increment the persistent daily task counter for a user.

    This counter survives history deletion: once a task is counted it stays
    counted even if the corresponding job row is removed.
    """
    _ensure_daily_row(conn, user_id)
    today = day_start_iso()
    if is_high_tool:
        conn.execute(
            "UPDATE user_daily_usage SET tasks_count=tasks_count+1, high_tools_count=high_tools_count+1, updated_at=? WHERE user_id=? AND usage_date=?",
            (utcnow(), user_id, today),
        )
    else:
        conn.execute(
            "UPDATE user_daily_usage SET tasks_count=tasks_count+1, updated_at=? WHERE user_id=? AND usage_date=?",
            (utcnow(), user_id, today),
        )


def used_today(conn, user_id: str) -> int:
    """Return the persistent daily task count — survives history deletion."""
    if not user_id:
        return 0
    _ensure_daily_row(conn, user_id)
    row = query_one(
        conn,
        "SELECT tasks_count FROM user_daily_usage WHERE user_id=? AND usage_date=?",
        (user_id, day_start_iso()),
    )
    return int(row["tasks_count"] or 0) if row else 0


def required_tier_for_tool(tool_id: str) -> str:
    """Return the minimum tier for a tool.

    Unknown tool IDs fail closed to the highest tier instead of silently
    granting FREE access if a catalogue entry is added without updating the map.
    """
    key = str(tool_id or "").strip()
    required = TOOL_TIER_REQUIREMENTS.get(key)
    if required is None:
        return "PRO_10"
    return normalize_plan_tier(required)


def is_high_tool(tool_id: str) -> bool:
    """High server tools are any tools above the FREE tier (including trials)."""
    return required_tier_for_tool(tool_id) != "FREE"


def used_high_tools_today(conn, user_id: str) -> int:
    """Return the persistent daily high-tool count — survives history deletion."""
    if not user_id:
        return 0
    _ensure_daily_row(conn, user_id)
    row = query_one(
        conn,
        "SELECT high_tools_count FROM user_daily_usage WHERE user_id=? AND usage_date=?",
        (user_id, day_start_iso()),
    )
    return int(row["high_tools_count"] or 0) if row else 0


def has_feature_access(tier: str, required_tier: str) -> bool:
    return TIER_RANK.get(normalize_plan_tier(tier), 0) >= TIER_RANK.get(normalize_plan_tier(required_tier), 0)


def queue_label(tier: str) -> str:
    resolved = normalize_plan_tier(tier)
    if resolved == "PRO_10":
        return "pro-priority"
    if resolved == "FREE":
        return "standard"
    return "priority"


def plan_payload(user: dict[str, Any] | None = None, conn=None, effective: str | None = None) -> dict[str, Any]:
    resolved = normalize_plan_tier(effective or tier_from_user(user))
    limits = limits_for({"plan_tier": resolved}, tier=resolved)
    used = 0
    used_high = 0
    if user and conn is not None:
        try:
            used = used_today(conn, user["id"])
            used_high = used_high_tools_today(conn, user["id"])
        except Exception:
            used = 0
            used_high = 0
    daily = limits["dailyTasks"]
    high_daily = limits["highToolsPerDay"]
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
        "serverPriority": limits["serverPriority"],
        "serverDelayMs": limits["serverDelayMs"],
        "downloadKbps": limits["downloadKbps"],
        "queueLabel": queue_label(resolved),
        "highToolsPerDay": high_daily,
        "highToolsUsedToday": used_high,
        "highToolsRemaining": None if high_daily is None else max(0, high_daily - used_high),
        "enforced": False,
    }


class PlanLimitError(Exception):
    def __init__(self, message: str, status: int = 403, upgrade: dict[str, Any] | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.upgrade = upgrade or {}


def check_job_allowed(
    user,
    conn,
    sizes: list[tuple[str, int]],
    file_count: int,
    *,
    tier: str | None = None,
    tool_id: str | None = None,
) -> None:
    """Raise PlanLimitError when this upload would exceed the user's plan."""
    resolved = normalize_plan_tier(tier or tier_from_user(user))
    limits = limits_for(user, tier=resolved)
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
    if tool_id and is_high_tool(tool_id):
        high_daily = limits["highToolsPerDay"]
        if high_daily is not None:
            high_used = used_high_tools_today(conn, user["id"])
            if high_used >= high_daily:
                if resolved == "FREE":
                    message = (
                        "The Free plan includes 1 high-tier server tool run per day. "
                        "Upgrade for more high-tier runs and faster priority processing."
                    )
                else:
                    message = (
                        f"You have used all {high_daily} high-tier server tool runs for today "
                        f"on the {limits['name']} plan. Upgrade for more capacity."
                    )
                raise PlanLimitError(
                    message,
                    429,
                    {
                        "limit": "highToolsPerDay",
                        "allowed": high_daily,
                        "used": high_used,
                        "plan": limits["name"],
                        "planTier": limits["planTier"],
                    },
                )
