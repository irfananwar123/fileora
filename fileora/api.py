from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import Blueprint, current_app, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from .db import get_db, log_event, query_all, query_one, setting, utcnow
from .entitlements import entitlements
from .jobs import job_to_dict
from .plans import plan_payload
from .security import (
    admin_required,
    csrf_token,
    current_user,
    login_required,
    new_id,
    normalize_email,
    valid_email,
    validate_password,
    verify_password,
)
from .tools import CATEGORIES, GUEST_TOOL_IDS, public_tools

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
    entitlements_payload = entitlements(user, current_app)
    plan = plan_payload(user, conn, effective=entitlements_payload["plan"])
    plan["effective"] = entitlements_payload["plan"]
    plan["adFree"] = entitlements_payload["adFree"]
    plan["admin"] = entitlements_payload["admin"]
    plan["paymentsEnabled"] = entitlements_payload["paymentsEnabled"]
    plan["enforced"] = bool(current_app.config.get("PLAN_ENFORCEMENT"))
    return jsonify(
        {
            "user": {key: user.get(key) for key in ("id", "name", "email", "role", "plan")} if user else None,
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
            "adsenseClient": values.get("ad_adsense_client", ""),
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
    except ValueError:
        page = 1
    return page, min(100, max(1, int(request.args.get("per_page", 10))))


def _bool(value) -> bool:
    return value in (1, True, "1", "true", "True")


def _int(value) -> int:
    """PostgreSQL SUM(BIGINT) returns Decimal; keep JSON numeric on both engines."""
    return int(value or 0)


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
           SUM(CASE WHEN status IN ('VALIDATING','PROCESSING') THEN 1 ELSE 0 END) AS active,
           COALESCE(SUM(total_bytes),0) AS input_bytes,
           COALESCE(SUM(output_bytes),0) AS output_bytes
           FROM jobs WHERE user_id=?""",
        (user["id"],),
    )
    return jsonify({
        "total": row["total"], "completed": row["completed"] or 0,
        "failed": row["failed"] or 0, "active": row["active"] or 0,
        "inputBytes": _int(row["input_bytes"]), "outputBytes": _int(row["output_bytes"]),
        "plan": user["plan"],
    })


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
    clause = " AND ".join(where)
    total = query_one(conn, f"SELECT COUNT(*) AS n FROM jobs WHERE {clause}", tuple(params))["n"]
    rows = query_all(
        conn,
        f"SELECT * FROM jobs WHERE {clause} ORDER BY created_at DESC LIMIT ? OFFSET ?",
        tuple(params) + (per_page, (page - 1) * per_page),
    )
    return jsonify({
        "jobs": [job_to_dict(row, user) for row in rows],
        "total": total, "page": page, "perPage": per_page,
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
    conn.execute("UPDATE users SET password_hash=? WHERE id=?", (generate_password_hash(new), user["id"]))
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


@api_bp.get("/admin/users")
@admin_required
def admin_users():
    conn = get_db()
    page, per_page = _pagination()
    q = request.args.get("q", "").strip()
    role = request.args.get("role", "all")
    where, params = [], []
    if q:
        where.append("(u.name LIKE ? OR u.email LIKE ?)")
        params.extend([f"%{q}%", f"%{q}%"])
    if role in {"user", "admin"}:
        where.append("u.role=?")
        params.append(role)
    clause = " WHERE " + " AND ".join(where) if where else ""
    total = query_one(conn, f"SELECT COUNT(*) AS n FROM users u{clause}", tuple(params))["n"]
    rows = query_all(
        conn,
        f"""SELECT u.id,u.name,u.email,u.role,u.plan,u.created_at,u.last_login_at,
            COUNT(j.id) AS jobs, COALESCE(SUM(j.total_bytes),0) AS bytes
            FROM users u LEFT JOIN jobs j ON j.user_id=u.id{clause}
            GROUP BY u.id ORDER BY u.created_at DESC LIMIT ? OFFSET ?""",
        tuple(params) + (per_page, (page - 1) * per_page),
    )
    return jsonify({
        "users": [{**dict(row), "bytes": _int(row["bytes"])} for row in rows], "total": total,
        "page": page, "perPage": per_page,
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
    clause = " WHERE " + " AND ".join(where) if where else ""
    total = query_one(
        conn, f"SELECT COUNT(*) AS n FROM jobs j JOIN users u ON u.id=j.user_id{clause}", tuple(params)
    )["n"]
    rows = query_all(
        conn,
        f"""SELECT j.*, u.name AS user_name, u.email AS user_email FROM jobs j
            JOIN users u ON u.id=j.user_id{clause}
            ORDER BY j.created_at DESC LIMIT ? OFFSET ?""",
        tuple(params) + (per_page, (page - 1) * per_page),
    )
    return jsonify({
        "jobs": [{**job_to_dict(row, current_user()), "user": row["user_email"], "userName": row["user_name"]} for row in rows],
        "total": total, "page": page, "perPage": per_page,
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
    clause = " WHERE " + " AND ".join(where) if where else ""
    total = query_one(conn, f"SELECT COUNT(*) AS n FROM events{clause}", tuple(params))["n"]
    rows = query_all(
        conn,
        f"""SELECT e.*, u.email AS user_email FROM events e LEFT JOIN users u ON u.id=e.user_id
            {clause} ORDER BY e.id DESC LIMIT ? OFFSET ?""",
        tuple(params) + (per_page, (page - 1) * per_page),
    )
    return jsonify({
        "events": [{key: row[key] for key in row.keys()} for row in rows],
        "total": total, "page": page, "perPage": per_page,
    })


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
    conn = get_db()
    target = query_one(conn, "SELECT id FROM users WHERE id=?", (user_id,))
    if not target:
        return jsonify({"error": "User not found."}), 404
    admin = query_one(conn, "SELECT COUNT(*) AS n FROM users WHERE role='admin'")["n"]
    current = query_one(conn, "SELECT role FROM users WHERE id=?", (user_id,))
    if current["role"] == "admin" and role == "user" and admin <= 1:
        return jsonify({"error": "At least one administrator must remain."}), 400
    conn.execute("UPDATE users SET role=? WHERE id=?", (role, user_id))
    log_event(conn, "role_changed", f"Role changed to {role}", current_user()["id"], request.remote_addr)
    return jsonify({"ok": True})


@api_bp.post("/admin/users/<user_id>/plan")
@admin_required
def change_plan(user_id: str):
    """Grant or revoke Pro without a billing provider (support/admin path)."""
    data = request.get_json(silent=True) or {}
    requested = str(data.get("plan", "")).strip().lower()
    if requested not in {"free", "pro", "team"}:
        return jsonify({"error": "Plan must be Free, Pro or Team."}), 400
    conn = get_db()
    target = query_one(conn, "SELECT id FROM users WHERE id=?", (user_id,))
    if not target:
        return jsonify({"error": "User not found."}), 404
    plan = {"free": "Free", "pro": "Pro", "team": "Team"}[requested]
    if plan == "Free":
        conn.execute("UPDATE users SET plan=?, pro_expires_at=NULL WHERE id=?", (plan, user_id))
    else:
        expires = (datetime.now(timezone.utc) + timedelta(days=365)).isoformat(timespec="seconds")
        conn.execute("UPDATE users SET plan=?, pro_expires_at=? WHERE id=?", (plan, expires, user_id))
    log_event(conn, "plan_changed", f"Plan changed to {plan}", current_user()["id"], request.remote_addr)
    return jsonify({"ok": True, "plan": plan})


@api_bp.post("/billing/checkout")
@login_required
def billing_checkout():
    if not current_app.config.get("ENABLE_PAYMENTS"):
        return (
            jsonify(
                {
                    "error": "Pro access is admin-only until payments are enabled.",
                    "adminOnly": True,
                }
            ),
            403,
        )
    data = request.get_json(silent=True) or {}
    provider = str(data.get("provider", "cashfree")).strip().lower()
    user = current_user()

    if provider == "cashfree":
        app_id = current_app.config.get("CASHFREE_APP_ID", "")
        secret = current_app.config.get("CASHFREE_SECRET_KEY", "")
        if not app_id or not secret:
            return jsonify({"error": "Cashfree is not configured on this deployment yet."}), 503
        import urllib.request

        base = (
            "https://api.cashfree.com/pg"
            if current_app.config.get("CASHFREE_ENV") == "production"
            else "https://sandbox.cashfree.com/pg"
        )
        order_id = f"fileora_{new_id()[:18]}"
        payload = json.dumps(
            {
                "order_amount": float(current_app.config.get("PRO_PRICE_INR", 999)),
                "order_currency": "INR",
                "order_id": order_id,
                "customer_details": {
                    "customer_id": user["id"],
                    "customer_email": user["email"],
                    "customer_name": user["name"],
                },
                "order_meta": {"return_url": request.host_url.rstrip("/") + "/pricing?order_id={order_id}"},
            }
        ).encode()
        http_request = urllib.request.Request(
            base + "/orders",
            data=payload,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "x-api-version": "2023-08-01",
                "x-client-id": app_id,
                "x-client-secret": secret,
            },
        )
        try:
            with urllib.request.urlopen(http_request, timeout=15) as response:
                order = json.loads(response.read().decode())
        except Exception:
            current_app.logger.exception("Cashfree order creation failed")
            return jsonify({"error": "The payment provider did not accept the order. Try again in a moment."}), 502
        return jsonify(
            {
                "provider": "cashfree",
                "orderId": order.get("order_id", order_id),
                "paymentSessionId": order.get("payment_session_id"),
                "mode": current_app.config.get("CASHFREE_ENV", "sandbox"),
            }
        )

    link = current_app.config.get("STRIPE_PAYMENT_LINK" if provider == "stripe" else "RAZORPAY_PAYMENT_LINK", "")
    if not link:
        return jsonify({"error": "This payment provider is not configured on this deployment yet."}), 503
    return jsonify({"url": link, "provider": provider})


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
    if plan == "Pro":
        expires = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(timespec="seconds")
        conn.execute("UPDATE users SET plan=?, pro_expires_at=? WHERE id=?", ("Pro", expires, user_id))
    else:
        conn.execute("UPDATE users SET plan=?, pro_expires_at=NULL WHERE id=?", ("Free", user_id))
    log_event(conn, "plan_updated", f"{provider} webhook set plan to {plan}", user_id, remote_addr)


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
        provider = "cashfree"
        secret = current_app.config.get("CASHFREE_WEBHOOK_SECRET", "")
        if not secret:
            return jsonify({"error": "Cashfree billing is not configured."}), 503
        if not cashfree_timestamp:
            return jsonify({"error": "Missing Cashfree webhook timestamp."}), 400
        try:
            stamp = int(cashfree_timestamp)
            if stamp > 100_000_000_000:
                stamp = stamp // 1000
            if abs(time.time() - stamp) > 300:
                return jsonify({"error": "Stale Cashfree webhook timestamp."}), 400
        except ValueError:
            return jsonify({"error": "Invalid Cashfree webhook timestamp."}), 400
        expected = base64.b64encode(
            hmac.new(secret.encode(), cashfree_timestamp.encode() + body, hashlib.sha256).digest()
        ).decode()
        if not hmac.compare_digest(expected, cashfree_header):
            return jsonify({"error": "Invalid Cashfree signature."}), 400
        try:
            event = json.loads(body or b"{}")
        except ValueError:
            return jsonify({"error": "Invalid Cashfree payload."}), 400
        data = event.get("data") or {}
        order = data.get("order") or {}
        customer = data.get("customer_details") or {}
        email = (customer.get("customer_email") or order.get("customer_email") or "").strip().lower()
        kind = event.get("type", "")
        if kind == "PAYMENT_SUCCESS_WEBHOOK":
            plan = "Pro"
        elif kind == "REFUND_STATUS_WEBHOOK":
            plan = "Free"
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
