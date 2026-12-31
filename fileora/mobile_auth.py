"""Token-based authentication for the File to PDF Android app.

The website keeps its Flask cookie session and CSRF protection. Mobile clients
use a short-lived signed access token plus a rotating, hashed refresh token
stored in ``mobile_sessions``. Long-lived credentials are never put in a cookie
and never stored in plaintext by the server.
"""

from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, jsonify, request

from .db import connect_db, log_event, query_one, utcnow
from .demo import is_legacy_demo_account
from .entitlements import entitlements
from .logging_config import set_request_user_id
from .plans import used_high_tools_today, used_today
from .rate_limit import clear_scope_key, limiter, retry_after_for, sleep_auth_delay
from .security import (
    bearer_token,
    hash_password,
    iso_expired,
    issue_mobile_access_token,
    mobile_login_required,
    mobile_user,
    new_id,
    normalize_email,
    read_mobile_access_token,
    upgrade_password_hash,
    valid_email,
    validate_password,
    verify_password,
)

mobile_bp = Blueprint("mobile_auth", __name__)

PRODUCTION_ENVIRONMENTS = {"production", "staging", "prod"}
INVALID_CREDENTIALS = "Incorrect email or password."
INVALID_SESSION = "The session has expired. Sign in again."
RATE_LIMITED = "Too many attempts. Try again later."
MAX_TOKEN_LENGTH = 512
USER_FIELDS = ("id", "name", "email", "role", "plan")
# Full account projection for token/me payloads (never includes password_hash).
USER_COLUMNS = (
    "id",
    "name",
    "email",
    "role",
    "plan",
    "plan_tier",
    "subscription_status",
    "subscription_verified",
    "subscription_source",
    "fake_subscription_detected",
    "is_banned",
    "current_period_start",
    "current_period_end",
    "auto_renew",
    "cancel_at_period_end",
    "provider_subscription_id",
    "next_billing_at",
    "pro_expires_at",
    "created_at",
    "last_login_at",
)
USER_SELECT = ",".join(USER_COLUMNS)


def reset_rate_limits() -> None:
    """Test/support helper: forget all current rate-limit windows."""
    limiter.reset()


def _rate_limit(scope: str, key: str):
    limit = int(current_app.config.get("MOBILE_AUTH_RATE_LIMIT", 10))
    window = int(current_app.config.get("MOBILE_AUTH_RATE_WINDOW", 300))
    retry_after = retry_after_for(scope, key, limit, window)
    if retry_after is None:
        return None
    response = jsonify({"error": RATE_LIMITED})
    response.status_code = 429
    response.headers["Retry-After"] = str(retry_after)
    return response


def _clear_rate_limit(scope: str, key: str) -> None:
    clear_scope_key(scope, key)


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _new_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def _future_iso(seconds: int) -> str:
    return (datetime.now(timezone.utc) + timedelta(seconds=int(seconds))).isoformat(timespec="seconds")


def _seconds_until(value: str | None) -> int:
    if not value:
        return 0
    try:
        moment = datetime.fromisoformat(str(value))
    except ValueError:
        return 0
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return max(0, int((moment - datetime.now(timezone.utc)).total_seconds()))


def _user_payload(user, conn=None) -> dict:
    raw = {key: user[key] for key in user.keys()}
    payload = {field: raw[field] for field in USER_FIELDS if field in raw}
    ent = entitlements(raw, current_app)
    limits = dict(ent["limits"])
    used = 0
    used_high = 0
    if conn is not None and raw.get("id"):
        try:
            used = used_today(conn, raw["id"])
            used_high = used_high_tools_today(conn, raw["id"])
        except Exception:
            used = 0
            used_high = 0
    daily = limits.get("dailyTasks")
    high_daily = limits.get("highToolsPerDay")
    limits["usedToday"] = used
    limits["remaining"] = None if daily is None else max(0, int(daily) - used)
    limits["highToolsUsedToday"] = used_high
    limits["highToolsRemaining"] = (
        None if high_daily is None else max(0, int(high_daily) - used_high)
    )
    payload["planTier"] = ent["planTier"]
    payload["planName"] = ent["planName"]
    payload["planLabel"] = ent.get("planLabel", ent["planName"])
    payload["billingCycle"] = ent.get("billingCycle")
    payload["enforced"] = bool(current_app.config.get("PLAN_ENFORCEMENT"))
    payload["effectivePlan"] = ent["plan"]
    payload["subscriptionStatus"] = ent["subscriptionStatus"]
    payload["currentPeriodEnd"] = ent["currentPeriodEnd"]
    payload["adFree"] = ent["adFree"]
    payload["admin"] = ent["admin"]
    payload["paymentsEnabled"] = ent["paymentsEnabled"]
    payload["limits"] = limits
    return payload


def _token_payload(user, access: str, refresh: str, refresh_seconds: int, conn=None) -> dict:
    return {
        "tokenType": "Bearer",
        "accessToken": access,
        "refreshToken": refresh,
        "expiresIn": int(current_app.config.get("MOBILE_ACCESS_TTL", 900)),
        "refreshExpiresIn": max(0, int(refresh_seconds)),
        "user": _user_payload(user, conn),
    }


def _start_session(conn, user, data: dict, ip: str | None):
    refresh = _new_refresh_token()
    session_id = new_id()
    now = utcnow()
    refresh_ttl = int(current_app.config.get("MOBILE_REFRESH_TTL", 2592000))
    expires = _future_iso(refresh_ttl)
    device_name = str(data.get("deviceName", "")).strip()[:120] or None
    conn.execute(
        "INSERT INTO mobile_sessions "
        "(id,user_id,refresh_token_hash,previous_refresh_token_hash,created_at,last_used_at,"
        "expires_at,revoked_at,revoked_reason,device_name,ip) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (session_id, user["id"], _hash_token(refresh), None, now, now, expires, None, None,
         device_name, ip),
    )
    conn.execute("UPDATE users SET last_login_at=? WHERE id=?", (now, user["id"]))
    access = issue_mobile_access_token(session_id, user["id"])
    return access, refresh, refresh_ttl


@mobile_bp.after_request
def _no_store(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


@mobile_bp.post("/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()[:254]
    password = str(data.get("password", ""))
    if not email or not password:
        return jsonify({"error": "Email and password are required."}), 400

    ip = request.remote_addr or "unknown"
    limited = _rate_limit("login-ip", ip)
    if limited is None:
        limited = _rate_limit("login", f"{ip}|{email}")
    if limited is not None:
        return limited

    conn = connect_db()
    try:
        row = query_one(conn, "SELECT * FROM users WHERE LOWER(email)=LOWER(?)", (email,))
        # Always verify a hash, even for an unknown email, to avoid a timing oracle.
        valid = verify_password(row, password)
        if valid and current_app.config["FILEORA_ENV"] in PRODUCTION_ENVIRONMENTS and is_legacy_demo_account(row):
            valid = False
            current_app.logger.warning("Blocked mobile sign-in for an unchanged legacy demo account in production.")
        if not valid:
            log_event(conn, "mobile_login_failed", f"Failed mobile sign-in for {email or 'unknown'}", None, request.remote_addr)
            sleep_auth_delay(current_app, 1)
            return jsonify({"error": INVALID_CREDENTIALS}), 401
        if row["is_banned"]:
            log_event(conn, "mobile_login_banned", f"Banned mobile sign-in attempt for {email}", row["id"], request.remote_addr)
            return jsonify({"error": "This account has been banned and cannot sign in."}), 403

        _clear_rate_limit("login", f"{ip}|{email}")
        set_request_user_id(row["id"])
        try:
            upgrade_password_hash(conn, row["id"], row["password_hash"], password)
        except Exception:
            current_app.logger.exception("Could not upgrade the stored mobile password hash")
        access, refresh, refresh_ttl = _start_session(conn, row, data, request.remote_addr)
        log_event(conn, "mobile_login", "Signed in from the mobile app", row["id"], request.remote_addr)
        return jsonify(_token_payload(row, access, refresh, refresh_ttl, conn))
    finally:
        conn.close()


@mobile_bp.post("/auth/register")
def register():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()[:100]
    email = normalize_email(data.get("email", ""))
    raw_password = data.get("password", "")
    password = raw_password if isinstance(raw_password, str) else ""

    ip = request.remote_addr or "unknown"
    limit = int(current_app.config.get("REGISTER_RATE_LIMIT", 5))
    window = int(current_app.config.get("REGISTER_RATE_WINDOW", 3600))
    retry_after = retry_after_for("mobile-register", ip, limit, window)
    if retry_after is not None:
        response = jsonify({"error": RATE_LIMITED})
        response.status_code = 429
        response.headers["Retry-After"] = str(retry_after)
        return response

    if len(name) < 2:
        return jsonify({"error": "Please enter your name."}), 400
    if not valid_email(email):
        return jsonify({"error": "Please enter a valid email address."}), 400
    password_error = validate_password(password, email)
    if password_error:
        return jsonify({"error": password_error}), 400

    conn = connect_db()
    try:
        if query_one(conn, "SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)):
            return jsonify({"error": "An account with that email already exists."}), 409
        user_id = new_id()
        now = utcnow()
        try:
            conn.execute(
                "INSERT INTO users (id,name,email,password_hash,role,plan,created_at,last_login_at) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (user_id, name, email, hash_password(password), "user", "Free", now, now),
            )
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            if query_one(conn, "SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)):
                return jsonify({"error": "An account with that email already exists."}), 409
            current_app.logger.exception("Mobile registration failed")
            return jsonify({
                "error": "Registration is temporarily unavailable. Please try again in a moment."
            }), 503
        row = query_one(conn, f"SELECT {USER_SELECT} FROM users WHERE id=?", (user_id,))
        set_request_user_id(user_id)
        access, refresh, refresh_ttl = _start_session(conn, row, data, request.remote_addr)
        log_event(conn, "registered", "New account created", user_id, request.remote_addr)
        return jsonify(_token_payload(row, access, refresh, refresh_ttl, conn)), 201
    finally:
        conn.close()


@mobile_bp.post("/auth/refresh")
def refresh():
    data = request.get_json(silent=True) or {}
    token = str(data.get("refreshToken", "")).strip()
    if not token:
        return jsonify({"error": "A refresh token is required."}), 400
    if len(token) > MAX_TOKEN_LENGTH:
        return jsonify({"error": INVALID_SESSION}), 401

    ip = request.remote_addr or "unknown"
    limited = _rate_limit("refresh-ip", ip)
    if limited is not None:
        return limited
    digest = _hash_token(token)
    conn = connect_db()
    try:
        row = query_one(
            conn,
            "SELECT * FROM mobile_sessions WHERE refresh_token_hash=? OR previous_refresh_token_hash=?",
            (digest, digest),
        )
        if row is None:
            return jsonify({"error": INVALID_SESSION}), 401

        limited = _rate_limit("refresh", f"{ip}|{row['id']}")
        if limited is not None:
            return limited

        now = utcnow()
        if row["revoked_at"] or iso_expired(row["expires_at"]):
            return jsonify({"error": INVALID_SESSION}), 401

        if row["refresh_token_hash"] != digest:
            # A rotated token is being replayed: revoke the whole session family.
            conn.execute(
                "UPDATE mobile_sessions SET revoked_at=?, revoked_reason='refresh_reuse' "
                "WHERE id=? AND revoked_at IS NULL",
                (now, row["id"]),
            )
            log_event(conn, "mobile_refresh_reuse", "Refresh token reuse detected; session revoked",
                      row["user_id"], request.remote_addr)
            return jsonify({"error": INVALID_SESSION}), 401

        new_refresh = _new_refresh_token()
        updated = conn.execute(
            "UPDATE mobile_sessions SET previous_refresh_token_hash=?, refresh_token_hash=?, "
            "last_used_at=?, ip=? WHERE id=? AND refresh_token_hash=? AND revoked_at IS NULL",
            (digest, _hash_token(new_refresh), now, request.remote_addr, row["id"], digest),
        )
        if updated.rowcount != 1:
            # Lost a race with another refresh: treat a matching previous hash as reuse.
            latest = query_one(
                conn,
                "SELECT previous_refresh_token_hash,revoked_at FROM mobile_sessions WHERE id=?",
                (row["id"],),
            )
            if latest and latest["previous_refresh_token_hash"] == digest and not latest["revoked_at"]:
                conn.execute(
                    "UPDATE mobile_sessions SET revoked_at=?, revoked_reason='refresh_reuse' WHERE id=?",
                    (now, row["id"]),
                )
                log_event(conn, "mobile_refresh_reuse", "Concurrent refresh token reuse; session revoked",
                          row["user_id"], request.remote_addr)
            else:
                conn.commit()
            return jsonify({"error": INVALID_SESSION}), 401

        user = query_one(
            conn,
            f"SELECT {USER_SELECT} FROM users WHERE id=?",
            (row["user_id"],),
        )
        if user is None or user["is_banned"]:
            conn.execute(
                "UPDATE mobile_sessions SET revoked_at=?, revoked_reason=? WHERE id=?",
                (now, "user_missing" if user is None else "user_banned", row["id"]),
            )
            log_event(conn, "mobile_refresh_blocked", "Mobile session refresh blocked for unavailable account",
                      row["user_id"], request.remote_addr)
            return jsonify({"error": INVALID_SESSION}), 401

        set_request_user_id(user["id"])
        access = issue_mobile_access_token(row["id"], user["id"])
        log_event(conn, "mobile_refresh", "Mobile session refreshed", user["id"], request.remote_addr)
        return jsonify(
            _token_payload(user, access, new_refresh, _seconds_until(row["expires_at"]), conn)
        )
    finally:
        conn.close()


@mobile_bp.post("/auth/logout")
@mobile_bp.post("/auth/revoke")
def logout():
    data = request.get_json(silent=True) or {}
    token = str(data.get("refreshToken", "")).strip()
    identity = read_mobile_access_token(bearer_token() or "")
    if not token and identity is None:
        return jsonify({"error": "Provide a Bearer access token or a refresh token."}), 400
    if len(token) > MAX_TOKEN_LENGTH:
        return jsonify({"ok": True, "revoked": False})

    digest = _hash_token(token) if token else None
    conn = connect_db()
    try:
        row = None
        if digest:
            row = query_one(
                conn,
                "SELECT id,user_id FROM mobile_sessions "
                "WHERE refresh_token_hash=? OR previous_refresh_token_hash=?",
                (digest, digest),
            )
        if row is None and identity is not None:
            row = query_one(
                conn, "SELECT id,user_id FROM mobile_sessions WHERE id=?", (identity["session_id"],)
            )
        if row is None:
            return jsonify({"ok": True, "revoked": False})

        set_request_user_id(row["user_id"])
        updated = conn.execute(
            "UPDATE mobile_sessions SET revoked_at=?, revoked_reason='logout' "
            "WHERE id=? AND revoked_at IS NULL",
            (utcnow(), row["id"]),
        )
        if updated.rowcount == 1:
            log_event(conn, "mobile_logout", "Mobile session revoked", row["user_id"], request.remote_addr)
            return jsonify({"ok": True, "revoked": True})
        conn.commit()
        return jsonify({"ok": True, "revoked": False})
    finally:
        conn.close()


@mobile_bp.get("/auth/me")
@mobile_login_required
def me():
    user = mobile_user() or {}
    conn = None
    try:
        conn = connect_db()
        payload = _user_payload(user, conn)
    except Exception:
        payload = _user_payload(user)
    finally:
        if conn is not None:
            conn.close()
    return jsonify({"user": payload})
