from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import Blueprint, current_app, jsonify, request, session

from .billing import (
    BillingConfigError,
    CashfreeError,
    activate_paid_order,
    amount_matches,
    cashfree_credentials,
    cashfree_event_key,
    cashfree_order_matches,
    cashfree_timestamp_error,
    cashfree_webhook_secret,
    create_cashfree_order,
    fetch_cashfree_order,
    insert_order,
    mark_order_failed,
    new_cashfree_order_id,
    record_subscription_audit,
    refund_paid_order,
    resolve_public_base_url,
    revoke_user_api_keys,
    set_order_checkout,
    verify_cashfree_signature,
    cashfree_mode,
    billing_cycle_for_duration,
    PRO_DURATION_DAYS,
    YEARLY_DURATION_DAYS,
)
from .db import get_db, log_event, query_all, query_one, setting, utcnow
from .ads import DEFAULT_ADSENSE_CLIENT
from .entitlements import (
    MANUAL_SUBSCRIPTION_SOURCES,
    PAYMENT_PROVIDER_SOURCES,
    TRUSTED_SUBSCRIPTION_SOURCES,
    entitlements,
    payments_operator_enabled,
)
from .jobs import job_to_dict
from .metrics import snapshot as metrics_snapshot
from .plans import (
    TIER_LIMITS,
    TIER_RANK,
    day_start_iso,
    normalize_plan_tier,
    plan_payload,
)
from .rate_limit import user_retry_after
from .security import (
    admin_required,
    csrf_token,
    current_user,
    hash_password,
    login_required,
    normalize_email,
    valid_email,
    validate_password,
    verify_password,
)
from .tools import CATEGORIES, GUEST_TOOL_IDS, TOOL_MAP, public_tools

api_bp = Blueprint("api", __name__)


@api_bp.get("/session")
def session_info():
    """Expose the signed-in user, CSRF token, plan and ad entitlements to the studio."""
    user = current_user()
    conn = None
    if user:
        try:
            conn = get_db()
        except Exception:
            conn = None
    if conn is not None:
        try:
            from .billing import sweep_expired_subscriptions
            sweep_expired_subscriptions(conn)
        except Exception:
            pass
    entitlements_payload = entitlements(user, current_app)
    plan = plan_payload(user, conn, effective=entitlements_payload["planTier"])
    plan["effective"] = entitlements_payload["plan"]
    plan["planTier"] = entitlements_payload["planTier"]
    plan["planName"] = entitlements_payload["planName"]
    plan["planLabel"] = entitlements_payload.get("planLabel", entitlements_payload["planName"])
    plan["billingCycle"] = entitlements_payload.get("billingCycle")
    plan["subscriptionStatus"] = entitlements_payload["subscriptionStatus"]
    plan["currentPeriodEnd"] = entitlements_payload["currentPeriodEnd"]
    plan["autoRenew"] = entitlements_payload.get("autoRenew", False)
    plan["cancelAtPeriodEnd"] = entitlements_payload.get("cancelAtPeriodEnd", False)
    plan["nextBillingAt"] = entitlements_payload.get("nextBillingAt")
    plan["adFree"] = entitlements_payload["adFree"]
    plan["admin"] = entitlements_payload["admin"]
    plan["paymentsEnabled"] = entitlements_payload["paymentsEnabled"]
    plan["enforced"] = bool(current_app.config.get("PLAN_ENFORCEMENT"))

    return jsonify(
        {
            "user": (
                {key: value for key, value in user.items() if key != "password_hash"}
                | {
                    "planTier": entitlements_payload["planTier"],
                    "planName": entitlements_payload["planName"],
                    "planLabel": entitlements_payload.get("planLabel", entitlements_payload["planName"]),
                    "billingCycle": entitlements_payload.get("billingCycle"),
                    "effectivePlan": entitlements_payload["plan"],
                    "subscriptionStatus": entitlements_payload["subscriptionStatus"],
                    "currentPeriodEnd": entitlements_payload["currentPeriodEnd"],
                    "adFree": entitlements_payload["adFree"],
                    "admin": entitlements_payload["admin"],
                    "paymentsEnabled": entitlements_payload["paymentsEnabled"],
                    "enforced": bool(current_app.config.get("PLAN_ENFORCEMENT")),
                    "isBanned": bool(user.get("is_banned")),
                    "banReason": user.get("ban_reason"),
                    "limits": {
                        **entitlements_payload["limits"],
                        "usedToday": int(plan.get("usedToday", 0) or 0),
                        "remaining": plan.get("remaining"),
                        "highToolsUsedToday": int(plan.get("highToolsUsedToday", 0) or 0),
                        "highToolsRemaining": plan.get("highToolsRemaining"),
                    },
                }
                if user else None
            ),
            "csrfToken": csrf_token(),
            "plan": plan,
            "entitlements": entitlements_payload,
            "guestTools": sorted(GUEST_TOOL_IDS),
        }
    )


@api_bp.get("/ads")
def ads():
    """Ad configuration. Pro, Team and admin sessions get nothing at all."""
    user = current_user()
    ent = entitlements(user, current_app)
    if ent["adFree"]:
        return jsonify({"showAds": False, "reason": "ad-free", "slots": {}})
    try:
        rows = query_all(get_db(), "SELECT key,value FROM settings WHERE key LIKE 'ad_%'")
        values = {row["key"]: row["value"] for row in rows}
    except Exception:
        values = {}
    return jsonify(
        {
            "showAds": True,
            "reason": "free",
            # Always expose a usable publisher ID; the operator setting wins
            # when present, otherwise the canonical Fileora account is used.
            "adsenseClient": (values.get("ad_adsense_client") or "").strip()
            or DEFAULT_ADSENSE_CLIENT,
            "slots": {
                "home": values.get("ad_adsense_slot_home", ""),
                "tool": values.get("ad_adsense_slot_tool", ""),
            },
            "sponsor": {
                "text": values.get("ad_sponsor_text", ""),
                "link": values.get("ad_sponsor_link", ""),
                "image": values.get("ad_sponsor_image", ""),
            },
            "paymentsEnabled": ent["paymentsEnabled"],
        }
    )


def _pagination() -> tuple[int, int]:
    try:
        page = max(1, int(request.args.get("page", 1)))
    except (TypeError, ValueError):
        page = 1
    try:
        per_page = min(100, max(1, int(request.args.get("per_page", 10))))
    except (TypeError, ValueError):
        per_page = 10
    return page, per_page


def _encode_cursor(payload: dict) -> str:
    """Opaque, signed pagination cursor (tampering is rejected, not trusted)."""
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    signature = hmac.new(
        str(current_app.config.get("SECRET_KEY", "")).encode("utf-8"), raw, hashlib.sha256
    ).hexdigest()[:24]
    token = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    return f"{token}.{signature}"


def _decode_cursor(token: str) -> dict | None:
    try:
        part, signature = token.split(".", 1)
        raw = base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))
        expected = hmac.new(
            str(current_app.config.get("SECRET_KEY", "")).encode("utf-8"), raw, hashlib.sha256
        ).hexdigest()[:24]
        if not hmac.compare_digest(signature, expected):
            return None
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def _cursor_or_error(expected_keys: tuple[str, ...]):
    """Return (cursor, error_response). Missing cursor yields (None, None)."""
    token = request.args.get("cursor", "").strip()
    if not token:
        return None, None
    if len(token) > 512:
        return None, (jsonify({"error": "Invalid cursor."}), 400)
    data = _decode_cursor(token)
    if data is None or any(key not in data for key in expected_keys):
        return None, (jsonify({"error": "Invalid cursor."}), 400)
    for key in expected_keys:
        if not isinstance(data[key], (str, int)):
            return None, (jsonify({"error": "Invalid cursor."}), 400)
    return data, None


def _slice_page(rows, per_page: int, cursor_builder):
    """Fetch per_page + 1 rows, returning (rows, has_more, next_cursor)."""
    has_more = len(rows) > per_page
    page_rows = rows[:per_page]
    next_cursor = cursor_builder(page_rows[-1]) if has_more and page_rows else None
    return page_rows, has_more, next_cursor


def _bool(value) -> bool:
    return value in (1, True, "1", "true", "True")


def _int(value) -> int:
    """PostgreSQL SUM(BIGINT) returns Decimal; keep JSON numeric on both engines."""
    return int(value or 0)


def _too_many_requests(retry: int, message: str = "Too many requests. Please wait a moment and try again."):
    response = jsonify({"error": message})
    response.status_code = 429
    response.headers["Retry-After"] = str(retry)
    return response


@api_bp.get("/tools")
def tools():
    payload = {
        "tools": public_tools(),
        "categories": CATEGORIES,
        "guestTools": sorted(GUEST_TOOL_IDS),
    }
    return jsonify(payload)


@api_bp.get("/me")
def me():
    return jsonify({"user": current_user()})


@api_bp.get("/me/stats")
@login_required
def my_stats():
    conn = get_db()
    user = current_user()
    row = query_one(
        conn,
        """SELECT COUNT(*) AS total,
           SUM(CASE WHEN status='COMPLETED' THEN 1 ELSE 0 END) AS completed,
           SUM(CASE WHEN status='FAILED' THEN 1 ELSE 0 END) AS failed,
           SUM(CASE WHEN status IN ('QUEUED','VALIDATING','PROCESSING','FINALIZING') THEN 1 ELSE 0 END) AS active,
           COALESCE(SUM(total_bytes),0) AS input_bytes,
           COALESCE(SUM(output_bytes),0) AS output_bytes
           FROM jobs WHERE user_id=?""",
        (user["id"],),
    )
    total = _int(row["total"])
    completed = _int(row["completed"])
    failed = _int(row["failed"])
    finished = completed + failed
    success_rate = round((completed / finished) * 100) if finished else 0

    tool_rows = query_all(
        conn,
        """SELECT tool_id, COUNT(*) AS total,
                  SUM(CASE WHEN status='COMPLETED' THEN 1 ELSE 0 END) AS completed
           FROM jobs WHERE user_id=?
           GROUP BY tool_id ORDER BY total DESC, tool_id ASC LIMIT 5""",
        (user["id"],),
    )
    by_tool = []
    for item in tool_rows:
        tool_id = str(item["tool_id"] or "")
        info = TOOL_MAP.get(tool_id) or {}
        by_tool.append({
            "toolId": tool_id,
            "name": str(info.get("name") or tool_id or "Unknown tool"),
            "total": _int(item["total"]),
            "completed": _int(item["completed"]),
        })

    today = datetime.now(timezone.utc).date()
    start_date = today - timedelta(days=6)
    start_iso = datetime.combine(
        start_date, datetime.min.time(), tzinfo=timezone.utc
    ).isoformat(timespec="seconds")
    day_rows = query_all(
        conn,
        "SELECT substr(created_at, 1, 10) AS day, status FROM jobs "
        "WHERE user_id=? AND created_at>=?",
        (user["id"], start_iso),
    )
    buckets = {
        (start_date + timedelta(days=offset)).isoformat(): {
            "total": 0, "completed": 0, "failed": 0,
        }
        for offset in range(7)
    }
    for item in day_rows:
        bucket = buckets.get(str(item["day"] or "")[:10])
        if bucket is None:
            continue
        bucket["total"] += 1
        if item["status"] == "COMPLETED":
            bucket["completed"] += 1
        elif item["status"] == "FAILED":
            bucket["failed"] += 1
    daily = [{"date": day, **values} for day, values in buckets.items()]

    return jsonify({
        "total": total, "completed": completed,
        "failed": failed, "active": _int(row["active"]),
        "inputBytes": _int(row["input_bytes"]), "outputBytes": _int(row["output_bytes"]),
        "plan": user["plan"],
        "successRate": success_rate,
        "byTool": by_tool,
        "daily": daily,
    })


def _masked_ip(value) -> str:
    """Return a privacy-preserving display form of an IP address."""
    text = str(value or "").strip()
    if not text:
        return ""
    if ":" in text:
        groups = text.split(":")
        return ":".join(groups[:2] + ["*"]) if len(groups) > 2 else "*"
    parts = text.split(".")
    if len(parts) == 4:
        return f"{parts[0]}.{parts[1]}.{parts[2]}.*"
    return "*"


@api_bp.get("/me/activity")
@login_required
def my_activity():
    """Recent account security activity for the signed-in user only."""
    user = current_user()
    rows = query_all(
        get_db(),
        "SELECT type,message,ip,created_at FROM events "
        "WHERE user_id=? ORDER BY created_at DESC, id DESC LIMIT 15",
        (user["id"],),
    )
    return jsonify({
        "events": [
            {
                "type": item["type"],
                "message": item["message"],
                "ip": _masked_ip(item["ip"]),
                "createdAt": item["created_at"],
            }
            for item in rows
        ]
    })


@api_bp.post("/account/sessions/revoke")
@login_required
def revoke_other_sessions():
    """Sign out every other browser and mobile session, keeping this one."""
    user = current_user()
    retry = user_retry_after(
        current_app.config,
        "session-revoke",
        user["id"],
        int(current_app.config.get("SESSION_REVOKE_RATE_LIMIT", 5)),
        int(current_app.config.get("SESSION_REVOKE_RATE_WINDOW", 300)),
    )
    if retry is not None:
        return _too_many_requests(
            retry,
            "Too many session changes. Please wait a few minutes and try again.",
        )
    conn = get_db()
    now = utcnow()
    conn.execute(
        "UPDATE users SET session_version=COALESCE(session_version, 0) + 1 WHERE id=?",
        (user["id"],),
    )
    row = query_one(conn, "SELECT session_version FROM users WHERE id=?", (user["id"],))
    new_version = int(row["session_version"] or 0) if row else 0
    conn.execute(
        "UPDATE mobile_sessions SET revoked_at=?, revoked_reason='sessions_revoked' "
        "WHERE user_id=? AND revoked_at IS NULL",
        (now, user["id"]),
    )
    log_event(conn, "sessions_revoked", "Signed out all other sessions", user["id"], request.remote_addr)
    conn.commit()
    # Keep the current browser signed in while every other cookie becomes stale.
    session["sv"] = new_version
    return jsonify({"ok": True, "revokedAt": now})


@api_bp.get("/me/jobs")
@login_required
def my_jobs():
    conn = get_db()
    user = current_user()
    page, per_page = _pagination()
    status = request.args.get("status", "all")
    query = request.args.get("q", "").strip()
    where = ["user_id=?"]
    params: list = [user["id"]]
    if status in {"COMPLETED", "FAILED", "PROCESSING", "VALIDATING", "CANCELLED"}:
        where.append("status=?")
        params.append(status)
    if query:
        where.append("source_names LIKE ?")
        params.append(f"%{query}%")
    cursor, cursor_error = _cursor_or_error(("c", "id"))
    if cursor_error:
        return cursor_error
    list_where = list(where)
    list_params = list(params)
    if cursor:
        list_where.append("(created_at < ? OR (created_at = ? AND id < ?))")
        list_params.extend([cursor["c"], cursor["c"], cursor["id"]])
    clause = " AND ".join(where)
    list_clause = " AND ".join(list_where)
    total = query_one(conn, f"SELECT COUNT(*) AS n FROM jobs WHERE {clause}", tuple(params))["n"]
    if cursor:
        rows = query_all(
            conn,
            f"SELECT * FROM jobs WHERE {list_clause} ORDER BY created_at DESC, id DESC LIMIT ?",
            tuple(list_params) + (per_page + 1,),
        )
    else:
        rows = query_all(
            conn,
            f"SELECT * FROM jobs WHERE {list_clause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
            tuple(list_params) + (per_page + 1, (page - 1) * per_page),
        )
    page_rows, has_more, next_cursor = _slice_page(
        rows, per_page, lambda row: _encode_cursor({"c": row["created_at"], "id": row["id"]})
    )
    return jsonify({
        "jobs": [job_to_dict(row, user) for row in page_rows],
        "total": total, "page": page, "perPage": per_page,
        "nextCursor": next_cursor, "hasMore": has_more,
    })


@api_bp.post("/account/profile")
@login_required
def update_profile():
    user = current_user()
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()[:100]
    email = normalize_email(data.get("email", ""))
    if len(name) < 2:
        return jsonify({"error": "Enter your full name."}), 400
    if not valid_email(email):
        return jsonify({"error": "Enter a valid email address."}), 400
    conn = get_db()
    exists = query_one(conn, "SELECT id FROM users WHERE LOWER(email)=LOWER(?) AND id<>?", (email, user["id"]))
    if exists:
        return jsonify({"error": "That email address is already in use."}), 409
    conn.execute("UPDATE users SET name=?, email=? WHERE id=?", (name, email, user["id"]))
    log_event(conn, "profile_updated", "Profile details updated", user["id"], request.remote_addr)
    return jsonify({"user": {"name": name, "email": email}})


@api_bp.post("/account/password")
@login_required
def update_password():
    user = current_user()
    retry = user_retry_after(
        current_app.config,
        "password-change",
        user["id"],
        int(current_app.config.get("PASSWORD_CHANGE_RATE_LIMIT", 10)),
        int(current_app.config.get("PASSWORD_CHANGE_RATE_WINDOW", 300)),
    )
    if retry is not None:
        return _too_many_requests(retry, "Too many password change attempts. Please wait a few minutes and try again.")
    data = request.get_json(silent=True) or {}
    current = str(data.get("current", ""))
    new = str(data.get("new", ""))
    row = query_one(get_db(), "SELECT password_hash FROM users WHERE id=?", (user["id"],))
    if not row or not verify_password(row, current):
        return jsonify({"error": "Your current password is incorrect."}), 400
    password_error = validate_password(new, user.get("email", ""))
    if password_error:
        return jsonify({"error": password_error}), 400
    if new == current:
        return jsonify({"error": "Choose a new password that is different from the current one."}), 400
    conn = get_db()
    conn.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(new), user["id"]))
    log_event(conn, "password_changed", "Password changed", user["id"], request.remote_addr)
    return jsonify({"ok": True})


@api_bp.get("/admin/summary")
@admin_required
def admin_summary():
    conn = get_db()
    since = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
    row = query_one(
        conn,
        """SELECT
           (SELECT COUNT(*) FROM users) AS users,
           (SELECT COUNT(*) FROM jobs) AS jobs,
           (SELECT COUNT(*) FROM jobs WHERE status='COMPLETED') AS completed,
           (SELECT COUNT(*) FROM jobs WHERE status='FAILED') AS failed,
           (SELECT COUNT(*) FROM jobs WHERE status IN ('VALIDATING','PROCESSING')) AS active,
           (SELECT COALESCE(SUM(output_bytes),0) FROM jobs) AS output_bytes,
           (SELECT COUNT(*) FROM events WHERE created_at>=?) AS events_24h
           """,
        (since,),
    )
    root = Path(current_app.config["UPLOAD_ROOT"])
    storage = 0
    for path in root.rglob("*"):
        if path.is_file():
            storage += path.stat().st_size
    by_status = query_all(conn, "SELECT status, COUNT(*) AS n FROM jobs GROUP BY status")
    by_tool = query_all(conn, "SELECT tool_id, COUNT(*) AS n FROM jobs GROUP BY tool_id ORDER BY n DESC LIMIT 6")
    return jsonify({
        "users": row["users"], "jobs": row["jobs"], "completed": row["completed"],
        "failed": row["failed"], "active": row["active"],
        "outputBytes": _int(row["output_bytes"]), "storageBytes": storage,
        "events24h": row["events_24h"],
        "byStatus": [dict(item) for item in by_status],
        "byTool": [dict(item) for item in by_tool],
    })


@api_bp.get("/admin/metrics")
@admin_required
def admin_metrics():
    """Rolling-window p95 latency and error-rate snapshot for this worker."""
    return jsonify(metrics_snapshot(current_app.config))


@api_bp.get("/admin/users")
@admin_required
def admin_users():
    conn = get_db()
    page, per_page = _pagination()
    q = request.args.get("q", "").strip()
    role = request.args.get("role", "all")
    account_status = request.args.get("account_status", "all")
    where, params = [], []
    if q:
        where.append("(u.name LIKE ? OR u.email LIKE ?)")
        params.extend([f"%{q}%", f"%{q}%"])
    if role in {"user", "admin"}:
        where.append("u.role=?")
        params.append(role)
    if account_status == "banned":
        where.append("u.is_banned=1")
    elif account_status == "active":
        where.append("(u.is_banned=0 OR u.is_banned IS NULL)")
    elif account_status == "fake":
        where.append("u.fake_subscription_detected=1")
    cursor, cursor_error = _cursor_or_error(("c", "id"))
    if cursor_error:
        return cursor_error
    list_where = list(where)
    list_params = list(params)
    if cursor:
        list_where.append("(u.created_at < ? OR (u.created_at = ? AND u.id < ?))")
        list_params.extend([cursor["c"], cursor["c"], cursor["id"]])
    clause = " WHERE " + " AND ".join(where) if where else ""
    list_clause = " WHERE " + " AND ".join(list_where) if list_where else ""
    total = query_one(conn, f"SELECT COUNT(*) AS n FROM users u{clause}", tuple(params))["n"]
    if cursor:
        rows = query_all(
            conn,
            f"""SELECT u.id,u.name,u.email,u.role,u.plan,u.plan_tier,u.subscription_status,
                u.subscription_verified,u.subscription_source,u.fake_subscription_detected,
                u.current_period_start,u.current_period_end,u.next_billing_at,
                u.is_banned,u.banned_at,u.ban_reason,
                u.daily_tasks_consumed,u.daily_tasks_reset_at,
                u.created_at,u.last_login_at,
                COUNT(j.id) AS jobs, COALESCE(SUM(j.total_bytes),0) AS bytes
                FROM users u LEFT JOIN jobs j ON j.user_id=u.id{list_clause}
                GROUP BY u.id ORDER BY u.created_at DESC, u.id DESC LIMIT ?""",
            tuple(list_params) + (per_page + 1,),
        )
    else:
        rows = query_all(
            conn,
            f"""SELECT u.id,u.name,u.email,u.role,u.plan,u.plan_tier,u.subscription_status,
                u.subscription_verified,u.subscription_source,u.fake_subscription_detected,
                u.current_period_start,u.current_period_end,u.next_billing_at,
                u.is_banned,u.banned_at,u.ban_reason,
                u.daily_tasks_consumed,u.daily_tasks_reset_at,
                u.created_at,u.last_login_at,
                COUNT(j.id) AS jobs, COALESCE(SUM(j.total_bytes),0) AS bytes
                FROM users u LEFT JOIN jobs j ON j.user_id=u.id{list_clause}
                GROUP BY u.id ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?""",
            tuple(list_params) + (per_page + 1, (page - 1) * per_page),
        )
    page_rows, has_more, next_cursor = _slice_page(
        rows, per_page, lambda row: _encode_cursor({"c": row["created_at"], "id": row["id"]})
    )
    return jsonify({
        "users": [{**dict(row), "bytes": _int(row["bytes"]), "isBanned": bool(row["is_banned"]), "fakeSubscriptionDetected": bool(row["fake_subscription_detected"]), "subscriptionVerified": bool(row["subscription_verified"])} for row in page_rows], "total": total,
        "page": page, "perPage": per_page, "nextCursor": next_cursor, "hasMore": has_more,
    })


@api_bp.get("/admin/jobs")
@admin_required
def admin_jobs():
    conn = get_db()
    page, per_page = _pagination()
    q = request.args.get("q", "").strip()
    status = request.args.get("status", "all")
    where, params = [], []
    if q:
        where.append("(j.source_names LIKE ? OR u.email LIKE ? OR j.tool_id LIKE ?)")
        params.extend([f"%{q}%", f"%{q}%", f"%{q}%"])
    if status in {"COMPLETED", "FAILED", "PROCESSING", "VALIDATING", "CANCELLED"}:
        where.append("j.status=?")
        params.append(status)
    cursor, cursor_error = _cursor_or_error(("c", "id"))
    if cursor_error:
        return cursor_error
    list_where = list(where)
    list_params = list(params)
    if cursor:
        list_where.append("(j.created_at < ? OR (j.created_at = ? AND j.id < ?))")
        list_params.extend([cursor["c"], cursor["c"], cursor["id"]])
    clause = " WHERE " + " AND ".join(where) if where else ""
    list_clause = " WHERE " + " AND ".join(list_where) if list_where else ""
    total = query_one(
        conn, f"SELECT COUNT(*) AS n FROM jobs j JOIN users u ON u.id=j.user_id{clause}", tuple(params)
    )["n"]
    if cursor:
        rows = query_all(
            conn,
            f"""SELECT j.*, u.name AS user_name, u.email AS user_email FROM jobs j
                JOIN users u ON u.id=j.user_id{list_clause}
                ORDER BY j.created_at DESC, j.id DESC LIMIT ?""",
            tuple(list_params) + (per_page + 1,),
        )
    else:
        rows = query_all(
            conn,
            f"""SELECT j.*, u.name AS user_name, u.email AS user_email FROM jobs j
                JOIN users u ON u.id=j.user_id{list_clause}
                ORDER BY j.created_at DESC, j.id DESC LIMIT ? OFFSET ?""",
            tuple(list_params) + (per_page + 1, (page - 1) * per_page),
        )
    page_rows, has_more, next_cursor = _slice_page(
        rows, per_page, lambda row: _encode_cursor({"c": row["created_at"], "id": row["id"]})
    )
    return jsonify({
        "jobs": [{**job_to_dict(row, current_user()), "user": row["user_email"], "userName": row["user_name"]} for row in page_rows],
        "total": total, "page": page, "perPage": per_page,
        "nextCursor": next_cursor, "hasMore": has_more,
    })


@api_bp.get("/admin/events")
@admin_required
def admin_events():
    conn = get_db()
    page, per_page = _pagination()
    q = request.args.get("q", "").strip()
    where, params = [], []
    if q:
        where.append("(type LIKE ? OR message LIKE ?)")
        params.extend([f"%{q}%", f"%{q}%"])
    cursor, cursor_error = _cursor_or_error(("id",))
    if cursor_error:
        return cursor_error
    try:
        cursor_id = int(cursor["id"]) if cursor else None
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid cursor."}), 400
    list_where = list(where)
    list_params = list(params)
    if cursor_id is not None:
        list_where.append("e.id < ?")
        list_params.append(cursor_id)
    clause = " WHERE " + " AND ".join(where) if where else ""
    list_clause = " WHERE " + " AND ".join(list_where) if list_where else ""
    total = query_one(conn, f"SELECT COUNT(*) AS n FROM events e{clause}", tuple(params))["n"]
    if cursor_id is not None:
        rows = query_all(
            conn,
            f"""SELECT e.*, u.email AS user_email FROM events e LEFT JOIN users u ON u.id=e.user_id
                {list_clause} ORDER BY e.id DESC LIMIT ?""",
            tuple(list_params) + (per_page + 1,),
        )
    else:
        rows = query_all(
            conn,
            f"""SELECT e.*, u.email AS user_email FROM events e LEFT JOIN users u ON u.id=e.user_id
                {list_clause} ORDER BY e.id DESC LIMIT ? OFFSET ?""",
            tuple(list_params) + (per_page + 1, (page - 1) * per_page),
        )
    page_rows, has_more, next_cursor = _slice_page(
        rows, per_page, lambda row: _encode_cursor({"id": int(row["id"])})
    )
    return jsonify({
        "events": [{key: row[key] for key in row.keys()} for row in page_rows],
        "total": total, "page": page, "perPage": per_page,
        "nextCursor": next_cursor, "hasMore": has_more,
    })


@api_bp.get("/admin/dlq")
@admin_required
def admin_dead_letter_jobs():
    """Bounded list of FAILED jobs (dead-letter queue) available for requeue."""
    conn = get_db()
    rows = query_all(
        conn,
        """SELECT j.*, u.email AS user_email FROM jobs j
           LEFT JOIN users u ON u.id=j.user_id
           WHERE j.status='FAILED'
           ORDER BY j.completed_at DESC, j.id DESC LIMIT 50""",
    )
    total = query_one(conn, "SELECT COUNT(*) AS n FROM jobs WHERE status='FAILED'")["n"]
    return jsonify({
        "jobs": [
            {
                **job_to_dict(row, current_user()),
                "user": row["user_email"],
                "attempts": int(row["attempts"] or 0),
            }
            for row in rows
        ],
        "total": int(total),
        "limit": 50,
    })


@api_bp.post("/admin/jobs/<job_id>/requeue")
@admin_required
def admin_requeue_job(job_id: str):
    """Move a FAILED job out of the dead-letter state and back to the queue."""
    conn = get_db()
    row = query_one(conn, "SELECT id,status FROM jobs WHERE id=?", (job_id,))
    if not row:
        return jsonify({"error": "Job not found."}), 404
    if row["status"] != "FAILED":
        return jsonify({"error": "Only failed jobs can be requeued."}), 409
    conn.execute(
        """UPDATE jobs SET status='QUEUED', progress=15, message='Requeued by an administrator.',
           error=NULL, attempts=0, cancel_requested=0, started_at=NULL, completed_at=NULL,
           next_attempt_at=NULL, heartbeat_at=? WHERE id=? AND status='FAILED'""",
        (utcnow(), job_id),
    )
    log_event(conn, "job_requeued", f"Job {job_id} requeued from dead-letter queue", current_user()["id"], request.remote_addr)
    manager = current_app.extensions.get("job_manager")
    if manager is not None:
        try:
            manager.notify()
        except Exception:
            pass
    return jsonify({"ok": True, "jobId": job_id, "status": "QUEUED"})


@api_bp.get("/admin/settings")
@admin_required
def get_settings():
    conn = get_db()
    rows = query_all(conn, "SELECT key,value,updated_at FROM settings ORDER BY key")
    return jsonify({"settings": [dict(row) for row in rows]})


@api_bp.post("/admin/settings")
@admin_required
def update_settings():
    data = request.get_json(silent=True) or {}
    conn = get_db()
    allowed = {
        "max_file_mb",
        "retention_hours",
        "require_login",
        "ad_adsense_client",
        "ad_adsense_slot_home",
        "ad_adsense_slot_tool",
        "ad_sponsor_text",
        "ad_sponsor_link",
        "ad_sponsor_image",
    }
    for key, value in data.items():
        if key not in allowed:
            continue
        value = str(value).strip()
        if key == "max_file_mb" and not value.isdigit():
            return jsonify({"error": "File limit must be a number."}), 400
        if key == "retention_hours" and not value.isdigit():
            return jsonify({"error": "Retention must be a number of hours."}), 400
        conn.execute(
            "INSERT INTO settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
            (key, value, utcnow()),
        )
    log_event(conn, "settings_updated", "Administrative settings updated", current_user()["id"], request.remote_addr)
    return jsonify({"ok": True})


@api_bp.post("/admin/users/<user_id>/role")
@admin_required
def change_role(user_id: str):
    data = request.get_json(silent=True) or {}
    role = data.get("role")
    if role not in {"user", "admin"}:
        return jsonify({"error": "Invalid role."}), 400
    if user_id == current_user()["id"]:
        # Prevents accidental self-lockout and the last-admin race; another
        # administrator must perform any role change for this account.
        return jsonify({"error": "You cannot change your own administrator role."}), 400
    conn = get_db()
    target = query_one(conn, "SELECT id,role FROM users WHERE id=?", (user_id,))
    if not target:
        return jsonify({"error": "User not found."}), 404
    if target["role"] == "admin" and role == "user":
        admin = query_one(conn, "SELECT COUNT(*) AS n FROM users WHERE role='admin'")["n"]
        if admin <= 1:
            return jsonify({"error": "At least one administrator must remain."}), 400
    conn.execute("UPDATE users SET role=? WHERE id=?", (role, user_id))
    log_event(conn, "role_changed", f"Role changed to {role}", current_user()["id"], request.remote_addr)
    return jsonify({"ok": True})


def _subscription_dt(value):
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def _order_tier(order) -> str:
    tier = normalize_plan_tier(order["plan"] if "plan" in order.keys() else "")
    if tier != "FREE":
        return tier
    duration = int(order["duration_days"] or 0) if "duration_days" in order.keys() else 0
    if duration > PRO_DURATION_DAYS:
        return "PRO_10"
    return "PRO_10"


def _matching_paid_order(conn, user_id: str, tier: str):
    orders = query_all(
        conn,
        "SELECT order_id,plan,amount_paise,currency,duration_days,status,paid_at,created_at "
        "FROM billing_orders WHERE user_id=? AND status='PAID' "
        "ORDER BY COALESCE(paid_at, created_at) DESC",
        (user_id,),
    )
    claim_rank = TIER_RANK.get(tier, 0)
    for order in orders:
        if TIER_RANK.get(_order_tier(order), 0) >= claim_rank:
            return order
    return None


def _has_admin_grant_audit(conn, user_id: str) -> bool:
    row = query_one(
        conn,
        "SELECT id FROM subscription_audit_log WHERE user_id=? AND action IN "
        "('admin_granted','subscription_verified','payment_verified','payment_activated','plan_granted') "
        "ORDER BY id DESC LIMIT 1",
        (user_id,),
    )
    return row is not None


def _reset_free_fields_sql(status: str = "INACTIVE") -> str:
    return (
        f"plan='Free', pro_expires_at=NULL, plan_tier='FREE', subscription_status='{status}', "
        "current_period_start=NULL, current_period_end=NULL, subscription_verified=0, "
        "subscription_source=NULL, auto_renew=0, cancel_at_period_end=0, "
        "next_billing_at=NULL, provider_subscription_id=NULL"
    )


@api_bp.post("/admin/users/<user_id>/plan")
@admin_required
def change_plan(user_id: str):
    """Grant or revoke Pro without a billing provider (support/admin path)."""
    data = request.get_json(silent=True) or {}
    requested = str(data.get("plan", "")).strip().lower()
    if requested not in {"free", "pro", "team"}:
        return jsonify({"error": "Plan must be Free, Pro or Team."}), 400
    conn = get_db()
    target = query_one(conn, "SELECT id,email,plan,plan_tier FROM users WHERE id=?", (user_id,))
    if not target:
        return jsonify({"error": "User not found."}), 404
    admin_id = current_user()["id"]
    plan = {"free": "Free", "pro": "Pro", "team": "Team"}[requested]
    if plan == "Free":
        conn.execute(
            f"UPDATE users SET {_reset_free_fields_sql()}, fake_subscription_detected=0 WHERE id=?",
            (user_id,),
        )
        revoked_keys = revoke_user_api_keys(conn, user_id, "Plan changed to Free by administrator")
        record_subscription_audit(
            conn, user_id, "plan_changed", target["plan_tier"] or target["plan"] or "FREE",
            {"adminId": admin_id, "newPlan": "Free", "revokedApiKeys": revoked_keys},
        )
    else:
        now = datetime.now(timezone.utc)
        expires = (now + timedelta(days=365)).isoformat(timespec="seconds")
        starts = now.isoformat(timespec="seconds")
        conn.execute(
            """UPDATE users SET plan=?, pro_expires_at=?, plan_tier='PRO_10', subscription_status='ACTIVE',
               current_period_start=?, current_period_end=?,
               subscription_verified=1, subscription_source='ADMIN_GRANTED', fake_subscription_detected=0,
               auto_renew=0, cancel_at_period_end=0, next_billing_at=NULL, provider_subscription_id=NULL
               WHERE id=?""",
            (plan, expires, starts, expires, user_id),
        )
        record_subscription_audit(
            conn, user_id, "admin_granted", "PRO_10",
            {"adminId": admin_id, "plan": plan, "expiresAt": expires, "source": "ADMIN_GRANTED"},
        )
    log_event(conn, "plan_changed", f"Plan changed to {plan}", admin_id, request.remote_addr)
    return jsonify({"ok": True, "plan": plan})


# ══════════════════════════════════════════════════════════════════════════════
# Admin security: ban management, subscription verification, fake detection
# ══════════════════════════════════════════════════════════════════════════════


@api_bp.post("/admin/users/<user_id>/ban")
@admin_required
def ban_user(user_id: str):
    """Ban a user — they cannot log in or use any tool."""
    data = request.get_json(silent=True) or {}
    reason = str(data.get("reason", "")).strip()[:500]
    conn = get_db()
    target = query_one(conn, "SELECT id,email,role,is_banned FROM users WHERE id=?", (user_id,))
    if not target:
        return jsonify({"error": "User not found."}), 404
    if target["role"] == "admin":
        admin_count = query_one(conn, "SELECT COUNT(*) AS n FROM users WHERE role='admin'")["n"]
        if admin_count <= 1:
            return jsonify({"error": "Cannot ban the only remaining administrator."}), 400
    if target["is_banned"]:
        return jsonify({"error": "User is already banned."}), 409
    now = utcnow()
    conn.execute(
        "UPDATE users SET is_banned=1, banned_at=?, ban_reason=?, banned_by=? WHERE id=?",
        (now, reason or None, current_user()["id"], user_id),
    )
    conn.execute(
        "INSERT INTO banned_users (user_id,email,banned_by,banned_at,reason) VALUES (?,?,?,?,?)",
        (user_id, target["email"], current_user()["id"], now, reason or None),
    )
    revoked_keys = revoke_user_api_keys(conn, user_id, "Account banned")
    log_event(conn, "user_banned", f"User banned: {target['email']} - {reason or 'no reason'} (API keys revoked: {revoked_keys})", current_user()["id"], request.remote_addr)
    conn.commit()
    return jsonify({"ok": True, "userId": user_id, "banned": True, "revokedApiKeys": revoked_keys, "reason": reason or None})


@api_bp.post("/admin/users/<user_id>/unban")
@admin_required
def unban_user(user_id: str):
    """Unban a user — restores login access."""
    conn = get_db()
    target = query_one(conn, "SELECT id,email,is_banned FROM users WHERE id=?", (user_id,))
    if not target:
        return jsonify({"error": "User not found."}), 404
    if not target["is_banned"]:
        return jsonify({"error": "User is not banned."}), 409
    now = utcnow()
    conn.execute(
        "UPDATE users SET is_banned=0, banned_at=NULL, ban_reason=NULL, banned_by=NULL WHERE id=?",
        (user_id,),
    )
    conn.execute(
        "UPDATE banned_users SET unbanned_at=?, unbanned_by=? WHERE user_id=? AND unbanned_at IS NULL",
        (now, current_user()["id"], user_id),
    )
    log_event(conn, "user_unbanned", f"User unbanned: {target['email']}", current_user()["id"], request.remote_addr)
    conn.commit()
    return jsonify({"ok": True, "userId": user_id, "banned": False})


@api_bp.get("/admin/subscriptions")
@admin_required
def admin_subscriptions():
    """List all user subscriptions with verification status for admin review."""
    conn = get_db()
    page, per_page = _pagination()
    q = request.args.get("q", "").strip()
    tier = request.args.get("tier", "all")
    verified = request.args.get("verified", "all")
    where, params = [], []
    if q:
        where.append("(u.name LIKE ? OR u.email LIKE ?)")
        params.extend([f"%{q}%", f"%{q}%"])
    if tier != "all":
        where.append("u.plan_tier=?")
        params.append(tier)
    if verified == "verified":
        where.append("u.subscription_verified=1")
    elif verified == "unverified":
        where.append("(u.subscription_verified=0 OR u.subscription_verified IS NULL)")
    elif verified == "fake":
        where.append("u.fake_subscription_detected=1")
    cursor, cursor_error = _cursor_or_error(("c", "id"))
    if cursor_error:
        return cursor_error
    list_where = list(where)
    list_params = list(params)
    if cursor:
        list_where.append("(u.created_at < ? OR (u.created_at = ? AND u.id < ?))")
        list_params.extend([cursor["c"], cursor["c"], cursor["id"]])
    clause = " WHERE " + " AND ".join(where) if where else ""
    list_clause = " WHERE " + " AND ".join(list_where) if list_where else ""
    total = query_one(conn, f"SELECT COUNT(*) AS n FROM users u{clause}", tuple(params))["n"]
    if cursor:
        rows = query_all(
            conn,
            f"""SELECT u.id,u.name,u.email,u.role,u.plan,u.plan_tier,u.subscription_status,
                       u.subscription_verified,u.subscription_source,u.fake_subscription_detected,
                       u.current_period_start,u.current_period_end,u.next_billing_at,u.provider_subscription_id,
                       u.is_banned,u.daily_tasks_consumed,u.daily_tasks_reset_at,u.created_at,u.last_login_at
                FROM users u{list_clause}
                ORDER BY u.created_at DESC, u.id DESC LIMIT ?""",
            tuple(list_params) + (per_page + 1,),
        )
    else:
        rows = query_all(
            conn,
            f"""SELECT u.id,u.name,u.email,u.role,u.plan,u.plan_tier,u.subscription_status,
                       u.subscription_verified,u.subscription_source,u.fake_subscription_detected,
                       u.current_period_start,u.current_period_end,u.next_billing_at,u.provider_subscription_id,
                       u.is_banned,u.daily_tasks_consumed,u.daily_tasks_reset_at,u.created_at,u.last_login_at
                FROM users u{list_clause}
                ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?""",
            tuple(list_params) + (per_page + 1, (page - 1) * per_page),
        )
    page_rows, has_more, next_cursor = _slice_page(
        rows, per_page, lambda row: _encode_cursor({"c": row["created_at"], "id": row["id"]})
    )
    return jsonify({
        "subscriptions": [dict(row) for row in page_rows], "total": total,
        "page": page, "perPage": per_page, "nextCursor": next_cursor, "hasMore": has_more,
    })


@api_bp.get("/admin/fake-subscriptions")
@admin_required
def admin_fake_subscriptions():
    """List users whose subscriptions were detected as fake/unverified."""
    conn = get_db()
    page, per_page = _pagination()
    q = request.args.get("q", "").strip()
    where, params = [], []
    if q:
        where.append("(u.name LIKE ? OR u.email LIKE ?)")
        params.extend([f"%{q}%", f"%{q}%"])
    where.append("u.fake_subscription_detected=1")
    cursor, cursor_error = _cursor_or_error(("c", "id"))
    if cursor_error:
        return cursor_error
    list_where = list(where)
    list_params = list(params)
    if cursor:
        list_where.append("(u.created_at < ? OR (u.created_at = ? AND u.id < ?))")
        list_params.extend([cursor["c"], cursor["c"], cursor["id"]])
    clause = " WHERE " + " AND ".join(where) if where else ""
    list_clause = " WHERE " + " AND ".join(list_where) if list_where else ""
    total = query_one(conn, f"SELECT COUNT(*) AS n FROM users u{clause}", tuple(params))["n"]
    if cursor:
        rows = query_all(
            conn,
            f"""SELECT u.id,u.name,u.email,u.role,u.plan,u.plan_tier,u.subscription_status,
                       u.subscription_verified,u.subscription_source,u.fake_subscription_detected,
                       u.current_period_start,u.current_period_end,u.next_billing_at,u.provider_subscription_id,
                       u.is_banned,u.daily_tasks_consumed,u.created_at,u.last_login_at
                FROM users u{list_clause}
                ORDER BY u.created_at DESC, u.id DESC LIMIT ?""",
            tuple(list_params) + (per_page + 1,),
        )
    else:
        rows = query_all(
            conn,
            f"""SELECT u.id,u.name,u.email,u.role,u.plan,u.plan_tier,u.subscription_status,
                       u.subscription_verified,u.subscription_source,u.fake_subscription_detected,
                       u.current_period_start,u.current_period_end,u.next_billing_at,u.provider_subscription_id,
                       u.is_banned,u.daily_tasks_consumed,u.created_at,u.last_login_at
                FROM users u{list_clause}
                ORDER BY u.created_at DESC, u.id DESC LIMIT ? OFFSET ?""",
            tuple(list_params) + (per_page + 1, (page - 1) * per_page),
        )
    page_rows, has_more, next_cursor = _slice_page(
        rows, per_page, lambda row: _encode_cursor({"c": row["created_at"], "id": row["id"]})
    )
    return jsonify({
        "fakeSubscriptions": [dict(row) for row in page_rows], "total": total,
        "page": page, "perPage": per_page, "nextCursor": next_cursor, "hasMore": has_more,
    })


@api_bp.get("/admin/daily-usage")
@admin_required
def admin_daily_usage():
    """List persistent daily usage per user - cannot be reset by deleting history."""
    conn = get_db()
    page, per_page = _pagination()
    q = request.args.get("q", "").strip()
    date = (request.args.get("date", "") or "").strip()[:10]
    if not date:
        date = day_start_iso()[:10]
    where, params = [], []
    if q:
        where.append("(u.name LIKE ? OR u.email LIKE ?)")
        params.extend([f"%{q}%", f"%{q}%"])
    where.append("substr(du.usage_date,1,10)=?")
    params.append(date)
    clause = " WHERE " + " AND ".join(where) if where else ""
    total = query_one(
        conn,
        f"SELECT COUNT(*) AS n FROM user_daily_usage du JOIN users u ON u.id=du.user_id{clause}",
        tuple(params),
    )["n"]
    rows = query_all(
        conn,
        f"""SELECT du.user_id,u.name,u.email,u.plan,u.plan_tier,du.tasks_count,
                   du.high_tools_count,du.usage_date,du.updated_at,u.is_banned
            FROM user_daily_usage du JOIN users u ON u.id=du.user_id{clause}
            ORDER BY du.tasks_count DESC, du.updated_at DESC LIMIT ? OFFSET ?""",
        tuple(params) + (per_page, (page - 1) * per_page),
    )
    return jsonify({
        "dailyUsage": [dict(row) for row in rows], "date": date, "total": total,
        "page": page, "perPage": per_page, "nextCursor": None, "hasMore": (page * perPage) < total,
    })


@api_bp.post("/admin/subscriptions/<user_id>/verify")
@admin_required
def verify_subscription(user_id: str):
    """Manually verify a paid subscription after admin evidence review."""
    data = request.get_json(silent=True) or {}
    reason = str(data.get("reason", "")).strip()[:500]
    conn = get_db()
    target = query_one(
        conn,
        """SELECT id,email,plan,plan_tier,subscription_status,subscription_source,
                  subscription_verified,fake_subscription_detected,
                  current_period_start,current_period_end,pro_expires_at
           FROM users WHERE id=?""",
        (user_id,),
    )
    if not target:
        return jsonify({"error": "User not found."}), 404
    tier = normalize_plan_tier(target["plan_tier"])
    if tier == "FREE":
        tier = normalize_plan_tier(target["plan"])
    if tier == "FREE":
        return jsonify({"error": "This user does not have a paid plan to verify."}), 400
    now_dt = datetime.now(timezone.utc)
    period_end = _subscription_dt(target["current_period_end"]) or _subscription_dt(target["pro_expires_at"])
    if period_end is None or period_end <= now_dt:
        return jsonify({"error": "This subscription has no unexpired billing period to verify."}), 400
    previous_source = str(target["subscription_source"] or "").strip().upper()
    source = previous_source if previous_source in TRUSTED_SUBSCRIPTION_SOURCES else "MANUAL"
    if source == "CASHFREE" and _matching_paid_order(conn, user_id, tier) is None:
        # Admin is overriding without a matching File to PDF order.
        source = "MANUAL"
    elif source in MANUAL_SUBSCRIPTION_SOURCES:
        source = "MANUAL"
    plan_name = str(target["plan"] or "").strip()
    if not plan_name or normalize_plan_tier(plan_name) == "FREE":
        plan_name = TIER_LIMITS[tier]["name"]
    starts = target["current_period_start"] or now_dt.isoformat(timespec="seconds")
    period_end_iso = period_end.isoformat(timespec="seconds")
    admin_id = current_user()["id"]
    conn.execute(
        """UPDATE users SET plan=?, pro_expires_at=?, plan_tier=?, subscription_status='ACTIVE',
           subscription_verified=1, subscription_source=?, fake_subscription_detected=0,
           current_period_start=?, current_period_end=?
           WHERE id=?""",
        (plan_name, period_end_iso, tier, source, starts, period_end_iso, user_id),
    )
    record_subscription_audit(
        conn, user_id, "subscription_verified", tier,
        {
            "adminId": admin_id,
            "source": source,
            "previousSource": previous_source or None,
            "periodEnd": period_end_iso,
            "reason": reason or None,
        },
    )
    log_event(
        conn,
        "subscription_verified_admin",
        f"Admin verified {tier} subscription for {target['email']} via {source}",
        admin_id,
        request.remote_addr,
    )
    return jsonify({
        "ok": True,
        "userId": user_id,
        "verified": True,
        "planTier": tier,
        "subscriptionSource": source,
        "currentPeriodEnd": period_end_iso,
    })



@api_bp.post("/admin/subscriptions/detect-fakes")
@admin_required
def detect_fake_subscriptions():
    """Scan all non-admin accounts for forged, mismatched or bypassed subscriptions.

    Checks status, verification, source, period, legacy plan/tier consistency,
    admin audit evidence and matching File to PDF paid orders. Flags invalid
    claims, revokes their API keys and writes subscription audit entries.
    Genuine expired records are normalised to FREE without being called fake.
    """
    conn = get_db()
    admin_id = current_user()["id"]
    now_dt = datetime.now(timezone.utc)
    iso_now = utcnow()
    rows = query_all(
        conn,
        """SELECT id,email,name,plan,plan_tier,subscription_status,subscription_source,
                  subscription_verified,current_period_start,current_period_end,pro_expires_at,
                  fake_subscription_detected,auto_renew,cancel_at_period_end
           FROM users
           WHERE role IS NULL OR role != 'admin'
           ORDER BY created_at ASC""",
    )
    flagged = []
    auto_verified = 0
    try:
        for row in rows:
            uid = row["id"]
            email = row["email"]
            stored_tier = normalize_plan_tier(row["plan_tier"])
            legacy_tier = normalize_plan_tier(row["plan"]) if row["plan"] is not None else "FREE"
            status = str(row["subscription_status"] or "").strip().upper()
            source = str(row["subscription_source"] or "").strip().upper()
            verified = bool(row["subscription_verified"])
            fake = bool(row["fake_subscription_detected"])
            period_end = _subscription_dt(row["current_period_end"])
            pro_end = _subscription_dt(row["pro_expires_at"])
            effective_end = period_end or pro_end
            paid_fields_present = bool(
                stored_tier != "FREE"
                or legacy_tier != "FREE"
                or row["pro_expires_at"] is not None
                or row["current_period_end"] is not None
                or verified
                or source
                or row["auto_renew"]
                or row["cancel_at_period_end"]
            )
            if fake:
                # Keep revoked users clean and make sure no key bypasses the flag.
                revoked_keys = revoke_user_api_keys(conn, uid, "Subscription flagged fake")
                conn.execute(f"UPDATE users SET {_reset_free_fields_sql()} WHERE id=?", (uid,))
                if revoked_keys:
                    record_subscription_audit(
                        conn, uid, "api_keys_revoked", "FREE",
                        {"reason": "flagged_fake", "revokedApiKeys": revoked_keys, "adminId": admin_id},
                        now=iso_now,
                    )
                continue
            if not paid_fields_present:
                continue
            old_tier = stored_tier if stored_tier != "FREE" else legacy_tier
            # Genuine expired subscriptions are normalised, not labelled fraud.
            if status == "EXPIRED" or (status == "ACTIVE" and effective_end and effective_end <= now_dt):
                conn.execute(f"UPDATE users SET {_reset_free_fields_sql('EXPIRED')} WHERE id=?", (uid,))
                revoked_keys = revoke_user_api_keys(conn, uid, "Subscription expired")
                record_subscription_audit(
                    conn, uid, "expired_auto", old_tier,
                    {"periodEnd": row["current_period_end"] or row["pro_expires_at"],
                     "revokedApiKeys": revoked_keys, "adminId": admin_id},
                    now=iso_now,
                )
                continue

            reasons: list[str] = []
            if stored_tier == "FREE":
                reasons.append("missing_plan_tier")
            if status != "ACTIVE":
                reasons.append("status_not_active")
            if not verified:
                reasons.append("not_verified")
            if source not in TRUSTED_SUBSCRIPTION_SOURCES:
                reasons.append("untrusted_source")
            if period_end is None or period_end <= now_dt:
                reasons.append("missing_or_expired_period")
            if legacy_tier != stored_tier:
                reasons.append("plan_tier_mismatch")
            matching_order = None
            if stored_tier != "FREE":
                matching_order = _matching_paid_order(conn, uid, stored_tier)
            if source == "CASHFREE" and matching_order is None:
                reasons.append("missing_matching_paid_order")
            if source in PAYMENT_PROVIDER_SOURCES and source != "CASHFREE" and not _has_admin_grant_audit(conn, uid):
                reasons.append("missing_provider_audit")
            if source in MANUAL_SUBSCRIPTION_SOURCES and not _has_admin_grant_audit(conn, uid):
                reasons.append("missing_admin_audit")
            if not reasons:
                continue

            # A paid File to PDF order with otherwise consistent active fields can
            # repair a missing/stale verification marker instead of punishing a
            # genuine buyer for a webhook race.
            if (
                matching_order is not None
                and stored_tier != "FREE"
                and legacy_tier == stored_tier
                and status == "ACTIVE"
                and period_end is not None
                and period_end > now_dt
            ):
                conn.execute(
                    """UPDATE users SET subscription_verified=1, subscription_source='CASHFREE',
                       fake_subscription_detected=0 WHERE id=?""",
                    (uid,),
                )
                record_subscription_audit(
                    conn, uid, "auto_verified", stored_tier,
                    {"orderId": matching_order["order_id"], "previousSource": source or None,
                     "previousVerified": verified, "adminId": admin_id},
                    now=iso_now,
                )
                conn.execute(
                    "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
                    (admin_id, "subscription_verified_auto",
                     f"Auto-verified paid subscription for {email} (order {matching_order['order_id']})"[:400],
                     request.remote_addr, iso_now),
                )
                auto_verified += 1
                continue

            conn.execute(
                f"UPDATE users SET {_reset_free_fields_sql()}, fake_subscription_detected=1 WHERE id=?",
                (uid,),
            )
            revoked_keys = revoke_user_api_keys(conn, uid, "Auto-detected fake or bypassed subscription")
            record_subscription_audit(
                conn, uid, "flagged_fake_auto", old_tier or "FREE",
                {
                    "reasons": reasons,
                    "previousStatus": status,
                    "previousSource": source or None,
                    "previousVerified": verified,
                    "revokedApiKeys": revoked_keys,
                    "adminId": admin_id,
                },
                now=iso_now,
            )
            conn.execute(
                "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
                (admin_id, "subscription_flagged_fake_auto",
                 f"Auto-detected fake/bypassed subscription for {email}: {', '.join(reasons)}"[:400],
                 request.remote_addr, iso_now),
            )
            flagged.append({"id": uid, "email": email, "planTier": old_tier or "FREE",
                            "reasons": reasons, "revokedApiKeys": revoked_keys})
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        current_app.logger.exception("Fake subscription detection failed")
        return jsonify({"error": "Subscription scan could not be completed. Please retry."}), 503
    return jsonify({
        "ok": True,
        "flaggedCount": len(flagged),
        "flagged": flagged,
        "verifiedCount": auto_verified,
    })


@api_bp.post("/admin/subscriptions/<user_id>/flag-fake")
@admin_required
def flag_fake_subscription(user_id: str):
    """Flag a user's subscription as fake and revoke paid access and API keys."""
    data = request.get_json(silent=True) or {}
    reason = str(data.get("reason", "")).strip()[:500]
    conn = get_db()
    target = query_one(
        conn,
        "SELECT id,email,plan,plan_tier,subscription_status,subscription_source FROM users WHERE id=?",
        (user_id,),
    )
    if not target:
        return jsonify({"error": "User not found."}), 404
    role = query_one(conn, "SELECT role FROM users WHERE id=?", (user_id,))
    if role and role["role"] == "admin" and current_user()["id"] != user_id:
        return jsonify({"error": "Administrator accounts cannot be flagged as fake."}), 400
    old_tier = normalize_plan_tier(target["plan_tier"])
    if old_tier == "FREE":
        old_tier = normalize_plan_tier(target["plan"])
    conn.execute(
        f"UPDATE users SET {_reset_free_fields_sql()}, fake_subscription_detected=1 WHERE id=?",
        (user_id,),
    )
    revoked_keys = revoke_user_api_keys(conn, user_id, "Subscription flagged fake")
    admin_id = current_user()["id"]
    record_subscription_audit(
        conn, user_id, "flagged_fake", old_tier or "FREE",
        {
            "reason": reason or None,
            "previousTier": old_tier or "FREE",
            "previousStatus": target["subscription_status"],
            "previousSource": target["subscription_source"],
            "revokedApiKeys": revoked_keys,
            "adminId": admin_id,
        },
    )
    log_event(
        conn,
        "subscription_flagged_fake",
        f"Subscription flagged fake for {target['email']} — {reason or 'no reason'}",
        admin_id,
        request.remote_addr,
    )
    return jsonify({
        "ok": True,
        "userId": user_id,
        "fake": True,
        "reason": reason or None,
        "revokedApiKeys": revoked_keys,
    })


@api_bp.post("/admin/subscriptions/<user_id>/unflag")
@admin_required
def unflag_fake_subscription(user_id: str):
    """Clear a fake-subscription flag while keeping the account on FREE."""
    data = request.get_json(silent=True) or {}
    reason = str(data.get("reason", "")).strip()[:500]
    conn = get_db()
    target = query_one(
        conn, "SELECT id,email,plan_tier,subscription_status,fake_subscription_detected FROM users WHERE id=?",
        (user_id,),
    )
    if not target:
        return jsonify({"error": "User not found."}), 404
    if not target["fake_subscription_detected"]:
        return jsonify({"error": "This account is not flagged as a fake subscription."}), 409
    conn.execute(
        f"UPDATE users SET fake_subscription_detected=0, {_reset_free_fields_sql()} WHERE id=?",
        (user_id,),
    )
    admin_id = current_user()["id"]
    record_subscription_audit(
        conn, user_id, "unflagged_fake", target["plan_tier"] or "FREE",
        {"reason": reason or None, "adminId": admin_id},
    )
    log_event(
        conn,
        "subscription_unflagged_fake",
        f"Fake subscription flag cleared for {target['email']} — {reason or 'no reason'}",
        admin_id,
        request.remote_addr,
    )
    return jsonify({"ok": True, "userId": user_id, "fake": False, "reason": reason or None})


@api_bp.post("/admin/subscriptions/<user_id>/revoke")
@admin_required
def revoke_subscription(user_id: str):
    """Revoke a user's paid subscription and API keys (keeps account active)."""
    data = request.get_json(silent=True) or {}
    reason = str(data.get("reason", "")).strip()[:500]
    conn = get_db()
    target = query_one(
        conn, "SELECT id,email,plan,plan_tier,subscription_status,subscription_source FROM users WHERE id=?",
        (user_id,),
    )
    if not target:
        return jsonify({"error": "User not found."}), 404
    old_tier = normalize_plan_tier(target["plan_tier"])
    if old_tier == "FREE":
        old_tier = normalize_plan_tier(target["plan"])
    conn.execute(
        f"UPDATE users SET {_reset_free_fields_sql()}, fake_subscription_detected=0 WHERE id=?",
        (user_id,),
    )
    revoked_keys = revoke_user_api_keys(conn, user_id, "Subscription revoked by administrator")
    admin_id = current_user()["id"]
    record_subscription_audit(
        conn, user_id, "subscription_revoked", old_tier or "FREE",
        {
            "reason": reason or None,
            "previousTier": old_tier or "FREE",
            "previousStatus": target["subscription_status"],
            "previousSource": target["subscription_source"],
            "revokedApiKeys": revoked_keys,
            "adminId": admin_id,
        },
    )
    log_event(
        conn,
        "subscription_revoked_admin",
        f"Subscription revoked for {target['email']} — {reason or 'no reason'}",
        admin_id,
        request.remote_addr,
    )
    return jsonify({
        "ok": True,
        "userId": user_id,
        "revoked": True,
        "revokedApiKeys": revoked_keys,
        "reason": reason or None,
    })


IDEMPOTENCY_KEY_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{8,128}$")


def _plan_tier_for_order(order) -> str:
    duration = int(order["duration_days"] or 0)
    if duration > PRO_DURATION_DAYS:
        return "PRO_10"
    name = str(order["plan"] or "").strip().lower()
    return {"starter": "STARTER_3", "plus": "PLUS_5", "pro": "PRO_10"}.get(name, "PRO_10")


def _idempotent_checkout_response(order, *, plan_name: str, price_inr: int, duration_days: int, config):
    """Return the original checkout for a repeated Idempotency-Key.

    Never creates a second provider order or charges again. A key reused with
    different plan/price parameters is rejected; a failed attempt tells the
    client to start a fresh checkout with a new key.
    """
    if order["status"] == "PAID":
        return (
            jsonify(
                {
                    "error": "This checkout has already been completed.",
                    "orderId": order["order_id"],
                    "paid": True,
                }
            ),
            409,
        )
    if order["status"] in {"FAILED", "REFUNDED", "EXPIRED"}:
        return jsonify({"error": "This checkout attempt did not complete. Please start a new checkout."}), 409
    if (
        int(order["amount_paise"]) != int(price_inr) * 100
        or int(order["duration_days"] or 0) != int(duration_days)
        or str(order["plan"]) != str(plan_name)
    ):
        return jsonify({"error": "Idempotency key was already used with different checkout details."}), 409
    session_id = str(order["payment_session_id"] or "").strip()
    if not session_id:
        return jsonify({"error": "This checkout is already being started. Please wait a moment and try again."}), 409
    response = jsonify(
        {
            "provider": "cashfree",
            "orderId": order["order_id"],
            "paymentSessionId": session_id,
            "mode": cashfree_mode(config),
            "planTier": _plan_tier_for_order(order),
            "plan": order["plan"],
            "billingCycle": billing_cycle_for_duration(order["duration_days"]),
            "durationDays": int(order["duration_days"] or 0),
            "amountInr": int(order["amount_paise"]) // 100,
        }
    )
    response.headers["Idempotency-Replayed"] = "true"
    return response


@api_bp.post("/billing/checkout")
@login_required
def billing_checkout():
    if not payments_operator_enabled(current_app):
        return (
            jsonify(
                {
                    "error": "Pro access is admin-only until payments are enabled.",
                    "adminOnly": True,
                }
            ),
            403,
        )
    user = current_user()
    retry = user_retry_after(
        current_app.config,
        "billing-checkout",
        user["id"],
        int(current_app.config.get("BILLING_CHECKOUT_RATE_LIMIT", 10)),
        int(current_app.config.get("BILLING_CHECKOUT_RATE_WINDOW", 300)),
    )
    if retry is not None:
        return _too_many_requests(retry, "Too many checkout attempts. Please wait a few minutes and try again.")
    data = request.get_json(silent=True) or {}
    provider = str(data.get("provider", "cashfree")).strip().lower()

    if provider == "cashfree":
        config = current_app.config
        conn = get_db()
        try:
            public_base_url = resolve_public_base_url(config, request)
            # Validate credentials before writing a local order. create_cashfree_order
            # checks them again so a missing secret can never create a pending row.
            cashfree_credentials(config)
        except BillingConfigError as exc:
            return jsonify({"error": exc.message}), exc.status

        if str(data.get("offerCode") or data.get("offer") or "").strip():
            return jsonify({"error": "Unsupported offer."}), 400
        requested_tier = str(data.get("planTier") or data.get("tier") or "PRO_10").strip().upper()
        billing_cycle = str(data.get("billingCycle") or data.get("cycle") or "").strip().lower()
        if requested_tier in {"PRO_YEARLY", "PRO_YEAR", "YEARLY"}:
            requested_tier = "PRO_10"
            billing_cycle = billing_cycle or "yearly"
        if billing_cycle in {"", "monthly", "month", "30d", "30-day", "30-days"}:
            billing_cycle = "monthly"
        elif billing_cycle in {"yearly", "year", "annual", "annually", "365d"}:
            billing_cycle = "yearly"
        else:
            return jsonify({"error": "Unsupported billing cycle."}), 400
        tier_map = {
            "STARTER_3": ("Starter", max(1, int(config.get("STARTER_PRICE_INR", 249)))),
            "PLUS_5": ("Plus", max(1, int(config.get("PLUS_PRICE_INR", 449)))),
            "PRO_10": ("Pro", max(1, int(config.get("PRO10_PRICE_INR", config.get("PRO_PRICE_INR", 999))))),
        }
        if requested_tier not in tier_map:
            return jsonify({"error": "Unsupported plan tier."}), 400
        if billing_cycle == "yearly":
            if requested_tier != "PRO_10":
                return jsonify({"error": "Yearly billing is available on the Pro plan only."}), 400
            plan_name = "Pro Yearly"
            price_inr = max(1, int(config.get("PRO_YEARLY_PRICE_INR", 1999)))
            duration_days = YEARLY_DURATION_DAYS
        else:
            plan_name, price_inr = tier_map[requested_tier]
            duration_days = PRO_DURATION_DAYS
        amount_paise = price_inr * 100
        idempotency_key = request.headers.get("Idempotency-Key", "").strip()
        if idempotency_key and not IDEMPOTENCY_KEY_PATTERN.fullmatch(idempotency_key):
            return jsonify({"error": "Invalid Idempotency-Key header."}), 400
        if idempotency_key:
            existing = query_one(
                conn,
                "SELECT * FROM billing_orders WHERE provider='cashfree' AND user_id=? AND idempotency_key=?",
                (user["id"], idempotency_key),
            )
            if existing:
                return _idempotent_checkout_response(
                    existing,
                    plan_name=plan_name,
                    price_inr=price_inr,
                    duration_days=duration_days,
                    config=config,
                )
        order_id = new_cashfree_order_id()
        try:
            insert_order(
                conn,
                order_id=order_id,
                user_id=user["id"],
                amount_paise=amount_paise,
                duration_days=duration_days,
                plan=plan_name,
                plan_tier=requested_tier,
                idempotency_key=idempotency_key or None,
            )
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            if idempotency_key:
                # A concurrent request with the same key won the insert race.
                existing = query_one(
                    conn,
                    "SELECT * FROM billing_orders WHERE provider='cashfree' AND user_id=? AND idempotency_key=?",
                    (user["id"], idempotency_key),
                )
                if existing:
                    return _idempotent_checkout_response(
                        existing,
                        plan_name=plan_name,
                        price_inr=price_inr,
                        duration_days=duration_days,
                        config=config,
                    )
            current_app.logger.exception("Could not persist File to PDF billing order")
            return jsonify({"error": "Could not start checkout. Please try again."}), 503

        try:
            order = create_cashfree_order(
                config,
                order_id=order_id,
                amount_paise=amount_paise,
                user=user,
                public_base_url=public_base_url,
            )
            returned_order_id = str(order.get("order_id") or order_id).strip()
            if returned_order_id != order_id:
                current_app.logger.error(
                    "Cashfree returned unexpected order id %r for %r", returned_order_id, order_id
                )
                raise CashfreeError("The payment provider returned an unexpected order. Please try again.", 502)
            session_id = str(order.get("payment_session_id") or "").strip()
            if not session_id:
                raise CashfreeError("The payment provider did not return a checkout session. Please try again.", 502)
            set_order_checkout(conn, order_id, session_id=session_id)
        except BillingConfigError as exc:
            try:
                mark_order_failed(conn, order_id)
            except Exception:
                pass
            return jsonify({"error": exc.message}), exc.status
        except CashfreeError as exc:
            try:
                mark_order_failed(conn, order_id)
            except Exception:
                current_app.logger.exception("Could not mark billing order failed")
            return jsonify({"error": exc.message}), exc.status
        except Exception:
            try:
                conn.rollback()
                mark_order_failed(conn, order_id)
            except Exception:
                pass
            current_app.logger.exception("Cashfree checkout could not be completed")
            return jsonify({"error": "Cashfree checkout could not be started. Please try again."}), 503

        return jsonify(
            {
                "provider": "cashfree",
                "orderId": order_id,
                "paymentSessionId": session_id,
                "mode": cashfree_mode(config),
                "planTier": requested_tier,
                "plan": plan_name,
                "billingCycle": billing_cycle,
                "durationDays": duration_days,
                "amountInr": price_inr,
            }
        )

    link = current_app.config.get("STRIPE_PAYMENT_LINK" if provider == "stripe" else "RAZORPAY_PAYMENT_LINK", "")
    if not link:
        return jsonify({"error": "This payment provider is not configured on this deployment yet."}), 503
    return jsonify({"url": link, "provider": provider})


def _billing_order_payload(order, *, paid: bool, provider_status: str | None = None) -> dict:
    payload = {
        "orderId": order["order_id"],
        "status": order["status"],
        "paid": bool(paid),
        "amount": round(int(order["amount_paise"]) / 100, 2),
        "currency": order["currency"],
        "plan": order["plan"],
        "durationDays": int(order["duration_days"] or 0),
        "billingCycle": billing_cycle_for_duration(order["duration_days"]),
    }
    if provider_status:
        payload["providerStatus"] = provider_status
    return payload


@api_bp.get("/billing/orders/<order_id>")
@login_required
def billing_order_status(order_id: str):
    """Verify a File to PDF order with Cashfree before telling the browser it is paid."""
    user = current_user()
    conn = get_db()
    order = query_one(
        conn,
        "SELECT order_id,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at "
        "FROM billing_orders WHERE provider='cashfree' AND order_id=? AND user_id=?",
        (order_id, user["id"]),
    )
    if not order:
        return jsonify({"error": "Order not found."}), 404
    if order["status"] == "PAID":
        return jsonify(_billing_order_payload(order, paid=True, provider_status="PAID"))
    if order["status"] == "REFUNDED":
        return jsonify(_billing_order_payload(order, paid=False, provider_status="REFUNDED"))
    if order["status"] == "FAILED":
        return jsonify(_billing_order_payload(order, paid=False, provider_status="FAILED"))

    retry = user_retry_after(
        current_app.config,
        "billing-status",
        user["id"],
        int(current_app.config.get("BILLING_STATUS_RATE_LIMIT", 60)),
        int(current_app.config.get("BILLING_STATUS_RATE_WINDOW", 60)),
    )
    if retry is not None:
        return _too_many_requests(retry, "Too many payment status checks. Please wait a moment and try again.")

    config = current_app.config
    try:
        provider_order = fetch_cashfree_order(config, order_id)
    except BillingConfigError as exc:
        return jsonify({"error": exc.message}), exc.status
    except CashfreeError as exc:
        return jsonify({"error": exc.message}), exc.status

    matches, reason = cashfree_order_matches(order, provider_order)
    if not matches:
        current_app.logger.error("Cashfree status verification mismatch for %s: %s", order_id, reason)
        return jsonify({"error": "Payment verification failed. Please contact support."}), 502
    provider_status = str(provider_order.get("order_status") or "").strip().upper() or "UNKNOWN"

    if provider_status == "PAID":
        try:
            paid, expires = activate_paid_order(
                conn,
                order,
                source="status",
                ip=request.remote_addr,
            )
            conn.commit()
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            current_app.logger.exception("Could not activate paid File to PDF order %s", order_id)
            return jsonify({"error": "Payment could not be confirmed right now. Please retry."}), 503
        refreshed = query_one(
            conn,
            "SELECT order_id,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at "
            "FROM billing_orders WHERE order_id=?",
            (order_id,),
        )
        payload = _billing_order_payload(refreshed or order, paid=True, provider_status="PAID")
        if expires:
            payload["proExpiresAt"] = expires
        payload["updated"] = bool(paid)
        return jsonify(payload)

    if provider_status in {"EXPIRED", "TERMINATED", "CANCELED", "CANCELLED", "ABORTED", "FAILED", "NOT_PAID"}:
        mark_order_failed(conn, order_id)
        refreshed = query_one(
            conn,
            "SELECT order_id,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at "
            "FROM billing_orders WHERE order_id=?",
            (order_id,),
        )
        return jsonify(_billing_order_payload(refreshed or order, paid=False, provider_status=provider_status))

    # ACTIVE or any unknown provider state stays pending; never grant Pro here.
    return jsonify(_billing_order_payload(order, paid=False, provider_status=provider_status))


def _verify_stripe_signature(body: bytes, header: str, secret: str) -> bool:
    parts = dict(part.split("=", 1) for part in header.split(",") if "=" in part)
    timestamp = parts.get("t", "")
    signature = parts.get("v1", "")
    if not timestamp or not signature:
        return False
    try:
        if abs(time.time() - int(timestamp)) > 300:
            return False
    except ValueError:
        return False
    expected = hmac.new(secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def _apply_plan(conn, user_id: str, plan: str, provider: str, remote_addr) -> None:
    provider_source = str(provider or "").strip().upper() or "MANUAL"
    if provider_source not in TRUSTED_SUBSCRIPTION_SOURCES:
        provider_source = "MANUAL"
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat(timespec="seconds")
    if plan == "Pro":
        expires = (now + timedelta(days=30)).isoformat(timespec="seconds")
        conn.execute(
            """UPDATE users SET plan=?, pro_expires_at=?, plan_tier='PRO_10', subscription_status='ACTIVE',
               current_period_start=?, current_period_end=?, subscription_verified=1,
               subscription_source=?, fake_subscription_detected=0,
               auto_renew=0, cancel_at_period_end=0 WHERE id=?""",
            ("Pro", expires, now_iso, expires, provider_source, user_id),
        )
        record_subscription_audit(
            conn, user_id, "payment_activated", "PRO_10",
            {"provider": provider, "source": provider_source, "expiresAt": expires, "webhook": True},
            now=now_iso,
        )
    else:
        conn.execute(
            f"UPDATE users SET {_reset_free_fields_sql()}, fake_subscription_detected=0 WHERE id=?",
            (user_id,),
        )
        revoked_keys = revoke_user_api_keys(conn, user_id, f"Plan downgraded via {provider} webhook")
        record_subscription_audit(
            conn, user_id, "plan_revoked_provider", "FREE",
            {"provider": provider, "webhook": True, "revokedApiKeys": revoked_keys},
            now=now_iso,
        )
    conn.execute(
        "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
        (user_id, "plan_updated", f"{provider} webhook set plan to {plan}"[:400], remote_addr, utcnow()),
    )


def _cashfree_order_row(conn, order_id: str):
    return query_one(
        conn,
        "SELECT order_id,user_id,plan,amount_paise,currency,duration_days,status,created_at,updated_at "
        "FROM billing_orders WHERE provider='cashfree' AND order_id=?",
        (order_id,),
    )


def _cashfree_receipt_response(
    conn,
    body: bytes,
    order,
    *,
    kind: str,
    payment_id: str | None = None,
    refund_id: str | None = None,
):
    """Record a verified Cashfree event and apply its plan change atomically."""
    event_key = cashfree_event_key(body)
    try:
        receipt = conn.execute(
            "INSERT INTO billing_events (event_key,provider,created_at) VALUES (?,?,?) ON CONFLICT(event_key) DO NOTHING",
            (event_key, "cashfree", utcnow()),
        )
        if receipt.rowcount == 0:
            conn.commit()
            return jsonify({"received": True, "updated": False, "duplicate": True})
        if kind == "paid":
            updated, expires = activate_paid_order(
                conn,
                order,
                provider_payment_id=payment_id,
                source="webhook",
                ip=request.remote_addr,
            )
            conn.commit()
            payload = {"received": True, "updated": bool(updated)}
            if expires:
                payload["proExpiresAt"] = expires
            return jsonify(payload)
        updated, revoked = refund_paid_order(
            conn,
            order,
            refund_id=refund_id,
            source="webhook",
            ip=request.remote_addr,
        )
        conn.commit()
        return jsonify({"received": True, "updated": bool(updated), "revoked": bool(revoked)})
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        current_app.logger.exception("Cashfree billing webhook update failed")
        return jsonify({"error": "Billing update failed. Please retry."}), 503


def _handle_cashfree_webhook(body: bytes, signature: str, timestamp: str):
    """Verify and process only File to PDF Cashfree orders; ignore other products' orders."""
    config = current_app.config
    secret = cashfree_webhook_secret(config)
    if not secret:
        return jsonify({"error": "Cashfree billing is not configured."}), 503
    if not timestamp:
        return jsonify({"error": "Missing Cashfree webhook timestamp."}), 400
    try:
        max_age = int(config.get("CASHFREE_WEBHOOK_MAX_AGE_SECONDS", 3600))
    except (TypeError, ValueError):
        max_age = 3600
    timestamp_error = cashfree_timestamp_error(timestamp, max(0, max_age))
    if timestamp_error:
        return jsonify({"error": timestamp_error}), 400
    if not verify_cashfree_signature(secret, timestamp, body, signature):
        return jsonify({"error": "Invalid Cashfree signature."}), 400
    try:
        event = json.loads(body or b"{}")
    except (ValueError, UnicodeDecodeError):
        return jsonify({"error": "Invalid Cashfree payload."}), 400
    if not isinstance(event, dict):
        return jsonify({"error": "Invalid Cashfree payload."}), 400

    data = event.get("data")
    if not isinstance(data, dict):
        data = {}
    conn = get_db()

    kind = str(event.get("type") or "").strip().upper()
    if kind in {
        "PAYMENT_FAILURE_WEBHOOK",
        "PAYMENT_FAILED_WEBHOOK",
        "ORDER_FAILED_WEBHOOK",
        "ORDER_EXPIRED_WEBHOOK",
        "ORDER_CANCELLED_WEBHOOK",
    }:
        order_payload = data.get("order")
        if not isinstance(order_payload, dict):
            order_payload = {}
        payment = data.get("payment")
        payment_order_id = payment.get("order_id") if isinstance(payment, dict) else ""
        order_id = str(
            order_payload.get("order_id") or data.get("order_id") or payment_order_id or ""
        ).strip()
        order = _cashfree_order_row(conn, order_id) if order_id else None
        if order and order["status"] in {"CREATED", "PENDING"}:
            mark_order_failed(conn, order_id)
            return jsonify({"received": True, "updated": True, "failed": True})
        return jsonify({"received": True, "updated": False})

    if kind not in {"PAYMENT_SUCCESS_WEBHOOK", "REFUND_STATUS_WEBHOOK"}:
        return jsonify({"received": True, "updated": False})

    if kind == "PAYMENT_SUCCESS_WEBHOOK":
        order_payload = data.get("order")
        payment = data.get("payment")
        if not isinstance(order_payload, dict):
            order_payload = {}
        if not isinstance(payment, dict):
            payment = {}
        order_id = str(order_payload.get("order_id") or "").strip()
        if not order_id:
            return jsonify({"error": "Cashfree payload is missing an order ID."}), 400
        order = _cashfree_order_row(conn, order_id)
        if not order:
            # A valid webhook for another product on the same merchant account.
            # Never touch unrelated orders or users in File to PDF.
            return jsonify({"received": True, "updated": False})
        if str(payment.get("payment_status") or "").strip().upper() != "SUCCESS":
            return jsonify({"error": "Cashfree payment is not successful."}), 400
        if not amount_matches(order_payload.get("order_amount"), order["amount_paise"]):
            return jsonify({"error": "Cashfree order amount mismatch."}), 400
        if not amount_matches(payment.get("payment_amount"), order["amount_paise"]):
            return jsonify({"error": "Cashfree payment amount mismatch."}), 400
        order_currency = str(order_payload.get("order_currency") or "").strip().upper()
        payment_currency = str(payment.get("payment_currency") or "").strip().upper()
        expected_currency = str(order["currency"]).strip().upper()
        if order_currency != expected_currency or payment_currency != expected_currency:
            return jsonify({"error": "Cashfree currency mismatch."}), 400

        # Verify server-to-server with Cashfree's Get Order API before granting Pro.
        try:
            provider_order = fetch_cashfree_order(config, order_id)
        except BillingConfigError as exc:
            return jsonify({"error": exc.message}), exc.status
        except CashfreeError as exc:
            return jsonify({"error": exc.message}), exc.status
        matches, reason = cashfree_order_matches(order, provider_order)
        if not matches:
            current_app.logger.error("Cashfree webhook order verification mismatch for %s: %s", order_id, reason)
            return jsonify({"error": "Cashfree order verification failed."}), 400
        provider_status = str(provider_order.get("order_status") or "").strip().upper()
        if provider_status != "PAID":
            return jsonify({"error": "Cashfree order is not marked paid yet."}), 409
        payment_id = str(payment.get("cf_payment_id") or "").strip() or None
        return _cashfree_receipt_response(conn, body, order, kind="paid", payment_id=payment_id)

    # REFUND_STATUS_WEBHOOK
    refund = data.get("refund")
    if not isinstance(refund, dict):
        refund = {}
    order_id = str(refund.get("order_id") or "").strip()
    if not order_id:
        return jsonify({"error": "Cashfree payload is missing an order ID."}), 400
    order = _cashfree_order_row(conn, order_id)
    if not order:
        return jsonify({"received": True, "updated": False})
    if str(refund.get("refund_status") or "").strip().upper() != "SUCCESS":
        return jsonify({"received": True, "updated": False})
    refund_currency = str(refund.get("refund_currency") or "").strip().upper()
    if refund_currency != str(order["currency"]).strip().upper():
        return jsonify({"error": "Cashfree refund currency mismatch."}), 400
    if not amount_matches(refund.get("refund_amount"), order["amount_paise"]):
        # Partial refunds do not revoke the subscription for the full order.
        return jsonify({"received": True, "updated": False, "ignored": "partial-refund"})
    refund_id = str(refund.get("refund_id") or refund.get("cf_refund_id") or "").strip() or None
    return _cashfree_receipt_response(conn, body, order, kind="refund", refund_id=refund_id)


@api_bp.post("/webhooks/billing")
def billing_webhook():
    """Verified Stripe / Razorpay / Cashfree webhook: the only path that changes a plan."""
    body = request.get_data() or b""
    stripe_header = request.headers.get("Stripe-Signature", "")
    razorpay_header = request.headers.get("X-Razorpay-Signature", "")
    cashfree_header = request.headers.get("x-webhook-signature", "")
    cashfree_timestamp = request.headers.get("x-webhook-timestamp", "")
    email = ""
    plan = ""
    provider = ""
    event: dict = {}

    if cashfree_header:
        return _handle_cashfree_webhook(body, cashfree_header, cashfree_timestamp)
    elif stripe_header:
        provider = "stripe"
        secret = current_app.config.get("STRIPE_WEBHOOK_SECRET", "")
        if not secret or not _verify_stripe_signature(body, stripe_header, secret):
            return jsonify({"error": "Invalid Stripe signature."}), 400
        try:
            event = json.loads(body or b"{}")
        except ValueError:
            return jsonify({"error": "Invalid Stripe payload."}), 400
        obj = (event.get("data") or {}).get("object") or {}
        email = (
            obj.get("customer_email")
            or (obj.get("customer_details") or {}).get("email")
            or (obj.get("metadata") or {}).get("email")
            or ""
        ).strip().lower()
        kind = event.get("type", "")
        if kind in {"checkout.session.completed", "customer.subscription.updated", "invoice.payment_succeeded"}:
            plan = "Pro"
        elif kind in {"customer.subscription.deleted", "invoice.payment_failed"}:
            plan = "Free"
    elif razorpay_header:
        provider = "razorpay"
        secret = current_app.config.get("RAZORPAY_WEBHOOK_SECRET", "")
        if not secret:
            return jsonify({"error": "Razorpay billing is not configured."}), 503
        expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, razorpay_header):
            return jsonify({"error": "Invalid Razorpay signature."}), 400
        try:
            event = json.loads(body or b"{}")
        except ValueError:
            return jsonify({"error": "Invalid Razorpay payload."}), 400
        payload = event.get("payload") or {}
        payment = (payload.get("payment") or {}).get("entity") or {}
        subscription = (payload.get("subscription") or {}).get("entity") or {}
        email = (payment.get("email") or subscription.get("email") or "").strip().lower()
        kind = event.get("event", "")
        if kind in {"payment.captured", "subscription.activated", "subscription.charged"}:
            plan = "Pro"
        elif kind in {"subscription.cancelled", "subscription.halted", "payment.failed"}:
            plan = "Free"
    else:
        return jsonify({"error": "Missing billing signature."}), 400

    if not email or not plan:
        return jsonify({"received": True, "updated": False})
    conn = get_db()
    event_key = hashlib.sha256((provider + "|").encode() + body).hexdigest()
    try:
        receipt = conn.execute(
            "INSERT INTO billing_events (event_key,provider,created_at) VALUES (?,?,?) ON CONFLICT(event_key) DO NOTHING",
            (event_key, provider, utcnow()),
        )
        if receipt.rowcount == 0:
            conn.commit()
            return jsonify({"received": True, "updated": False, "duplicate": True})
        row = query_one(conn, "SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,))
        if not row:
            conn.commit()
            return jsonify({"received": True, "updated": False})
        # Apply the plan change in the same transaction as the replay receipt,
        # so a failed update cannot permanently swallow a provider retry.
        _apply_plan(conn, row["id"], plan, provider, request.remote_addr)
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        current_app.logger.exception("Billing webhook update failed")
        return jsonify({"error": "Billing update failed. Please retry."}), 503
    return jsonify({"received": True, "updated": True})

@api_bp.post("/admin/simulate-tier")
@admin_required
def admin_simulate_tier():
    data = request.get_json(silent=True) or {}
    tier = str(data.get("planTier") or "").strip().upper()
    allowed = {"FREE", "STARTER_3", "PLUS_5", "PRO_10", ""}
    if tier not in allowed:
        return jsonify({"error": "Invalid tier."}), 400
    resp = jsonify({"ok": True, "planTier": tier or None})
    if tier:
        resp.set_cookie("fileora_sim_tier", tier, httponly=True, samesite="Lax", secure=bool(current_app.config.get("SESSION_COOKIE_SECURE")), path="/")
    else:
        resp.delete_cookie(
            "fileora_sim_tier",
            path="/",
            httponly=True,
            samesite="Lax",
            secure=bool(current_app.config.get("SESSION_COOKIE_SECURE")),
        )
    return resp
from io import BytesIO
from flask import send_file
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

@api_bp.get("/billing/orders/<order_id>/receipt")
@login_required
def billing_order_receipt(order_id: str):
    user = current_user()
    conn = get_db()
    order = query_one(
        conn,
        "SELECT order_id,user_id,plan,amount_paise,currency,duration_days,status,provider,created_at,paid_at,updated_at FROM billing_orders WHERE provider='cashfree' AND order_id=? AND user_id=?",
        (order_id, user["id"]),
    )
    if not order:
        return jsonify({"error": "Order not found."}), 404
    if order["status"] != "PAID":
        return jsonify({"error": "Receipt is available only for paid orders."}), 400
    buf = BytesIO()
    p = canvas.Canvas(buf, pagesize=A4)
    w, h = A4
    y = h - 72
    p.setFont("Helvetica-Bold", 20)
    p.drawString(48, y, "File to PDF - Payment Receipt")
    y -= 28
    p.setFont("Helvetica", 10)
    p.drawString(48, y, "GST/Payment receipt (generated)")
    y -= 28
    p.setFont("Helvetica-Bold", 11)
    for label, value in [
        ("Receipt for", f"{user.get('name','')} <{user.get('email','')}>"),
        ("Order ID", str(order["order_id"])),
        ("Plan", str(order["plan"])),
        ("Amount", f"{order['currency']} {int(order['amount_paise'])/100:.2f}"),
        ("Status", str(order["status"])),
        ("Provider", str(order["provider"])),
        ("Paid at", str(order["paid_at"] or order["updated_at"] or "")),
        ("Billing cycle", billing_cycle_for_duration(order["duration_days"]).capitalize()),
        ("Duration", f"{order['duration_days']} days"),
    ]:
        p.drawString(48, y, f"{label}:")
        p.setFont("Helvetica", 11)
        p.drawString(170, y, str(value))
        p.setFont("Helvetica-Bold", 11)
        y -= 20
    y -= 10
    p.setFont("Helvetica", 9)
    p.drawString(48, y, "This receipt confirms a verified payment recorded by File to PDF. For support, contact File to PDF support.")
    p.showPage()
    p.save()
    buf.seek(0)
    return send_file(buf, mimetype="application/pdf", as_attachment=True, download_name=f"fileora-receipt-{order_id}.pdf")

@api_bp.get("/billing/orders")
@login_required
def billing_orders():
    """Return this user's verified paid orders.

    Failed, pending, expired and refunded attempts are intentionally excluded
    from the profile history. ``include_unpaid=1`` is an opt-in support/diagnostic
    view; the dashboard and billing pages always request paid-only data.
    """
    user = current_user()
    conn = get_db()
    scope = (request.args.get("scope") or "paid").strip().lower()
    include_unpaid = scope in {"all", "unpaid"} or request.args.get("include_unpaid") in {
        "1",
        "true",
        "yes",
    }
    where = "user_id=?"
    params = [user["id"]]
    if not include_unpaid:
        where += " AND status='PAID'"
    rows = conn.execute(
        f"SELECT order_id,plan,amount_paise,currency,duration_days,status,provider,created_at,paid_at,updated_at "
        f"FROM billing_orders WHERE {where} ORDER BY COALESCE(paid_at, created_at) DESC LIMIT 50",
        tuple(params),
    ).fetchall()
    orders = []
    for row in rows:
        item = dict(row)
        item["billingCycle"] = billing_cycle_for_duration(item.get("duration_days"))
        orders.append(item)
    return jsonify({"orders": orders})

@api_bp.post("/billing/cancel-renewal")
@login_required
def billing_cancel_renewal():
    user = current_user()
    conn = get_db()
    now = utcnow()
    conn.execute(
        "UPDATE users SET cancel_at_period_end=1, auto_renew=0 WHERE id=?",
        (user["id"],),
    )
    conn.execute(
        "INSERT INTO subscription_audit_log (user_id, action, plan_tier, details, created_at) VALUES (?,?,?,?,?)",
        (user["id"], "cancel_renewal_requested", user.get("plan_tier"), "User requested auto-renew cancellation (one-time Cashfree orders do not auto-renew).", now),
    )
    conn.execute(
        "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
        (user["id"], "billing_cancel_renewal_requested", "Auto-renew cancellation requested (no active auto-renew for one-time orders).", request.remote_addr, now),
    )
    conn.commit()
    return jsonify({"ok": True, "cancelAtPeriodEnd": True, "autoRenew": False, "message": "No auto-renew is active for one-time purchases. Your plan will remain active until the current period ends, then revert to Free unless you purchase again."})
