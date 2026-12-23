"""Token-based authentication for the Fileora Android app.

The website keeps its Flask cookie session and CSRF protection. Mobile clients
use a short-lived signed access token plus a rotating, hashed refresh token
stored in ``mobile_sessions``. Long-lived credentials are never put in a cookie
and never stored in plaintext by the server.
"""

from __future__ import annotations

import hashlib
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from .db import connect_db, log_event, query_one, utcnow
from .demo import is_legacy_demo_account
from .security import (
    bearer_token,
    iso_expired,
    issue_mobile_access_token,
    mobile_login_required,
    mobile_user,
    new_id,
    read_mobile_access_token,
)

mobile_bp = Blueprint("mobile_auth", __name__)

PRODUCTION_ENVIRONMENTS = {"production", "staging", "prod"}
INVALID_CREDENTIALS = "Incorrect email or password."
INVALID_SESSION = "The session has expired. Sign in again."
RATE_LIMITED = "Too many attempts. Try again later."
MAX_TOKEN_LENGTH = 512
USER_FIELDS = ("id", "name", "email", "role", "plan")


class SlidingWindowLimiter:
    """Small thread-safe in-process limiter for login/refresh attempts.

    Per-process only (Gunicorn workers do not share it); it is a brute-force
    speed bump in front of the database, not an authorization decision.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, list[float]] = {}
        self._last_cleanup = 0.0

    def hit(self, key: str, limit: int, window: int) -> int | None:
        """Record one attempt; return Retry-After seconds when over the limit."""
        now = time.monotonic()
        with self._lock:
            hits = [stamp for stamp in self._hits.get(key, []) if now - stamp < window]
            if len(hits) >= limit:
                self._hits[key] = hits
                return max(1, int(window - (now - hits[0])) + 1)
            hits.append(now)
            self._hits[key] = hits
            if now - self._last_cleanup > 60:
                self._last_cleanup = now
                for stale in [
                    item for item, stamps in self._hits.items()
                    if not stamps or now - stamps[-1] > window * 2
                ]:
                    self._hits.pop(stale, None)
        return None

    def clear(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


_limiter = SlidingWindowLimiter()


def reset_rate_limits() -> None:
    """Test/support helper: forget all current rate-limit windows."""
    _limiter.reset()


def _rate_limit(scope: str, key: str):
    limit = int(current_app.config.get("MOBILE_AUTH_RATE_LIMIT", 10))
    window = int(current_app.config.get("MOBILE_AUTH_RATE_WINDOW", 300))
    retry_after = _limiter.hit(f"{scope}|{key}", limit, window)
    if retry_after is None:
        return None
    response = jsonify({"error": RATE_LIMITED})
    response.status_code = 429
    response.headers["Retry-After"] = str(retry_after)
    return response


def _clear_rate_limit(scope: str, key: str) -> None:
    _limiter.clear(f"{scope}|{key}")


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


def _user_payload(user) -> dict:
    return {field: user[field] for field in USER_FIELDS if field in user.keys()}


def _token_payload(user, access: str, refresh: str, refresh_seconds: int) -> dict:
    return {
        "tokenType": "Bearer",
        "accessToken": access,
        "refreshToken": refresh,
        "expiresIn": int(current_app.config.get("MOBILE_ACCESS_TTL", 900)),
        "refreshExpiresIn": max(0, int(refresh_seconds)),
        "user": _user_payload(user),
    }


_dummy_hash_lock = threading.Lock()
_dummy_hash: str | None = None


def _dummy_password_hash() -> str:
    """One scrypt hash per process so unknown emails cost the same as real ones."""
    global _dummy_hash
    if _dummy_hash is None:
        with _dummy_hash_lock:
            if _dummy_hash is None:
                _dummy_hash = generate_password_hash(secrets.token_urlsafe(32))
    return _dummy_hash


@mobile_bp.after_request
def _no_store(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


@mobile_bp.post("/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()[:255]
    password = str(data.get("password", ""))
    if not email or not password:
        return jsonify({"error": "Email and password are required."}), 400

    limited = _rate_limit("login", f"{request.remote_addr}|{email}")
    if limited is not None:
        return limited

    conn = connect_db()
    try:
        row = query_one(conn, "SELECT * FROM users WHERE LOWER(email)=LOWER(?)", (email,))
        # Always verify a hash, even for an unknown email, to avoid a timing oracle.
        stored_hash = row["password_hash"] if row else _dummy_password_hash()
        valid = bool(row) and check_password_hash(stored_hash, password)
        if valid and current_app.config["FILEORA_ENV"] in PRODUCTION_ENVIRONMENTS and is_legacy_demo_account(row):
            valid = False
            current_app.logger.warning("Blocked mobile sign-in for an unchanged legacy demo account in production.")
        if not valid:
            log_event(conn, "mobile_login_failed", f"Failed mobile sign-in for {email or 'unknown'}", None, request.remote_addr)
            return jsonify({"error": INVALID_CREDENTIALS}), 401

        _clear_rate_limit("login", f"{request.remote_addr}|{email}")
        refresh = _new_refresh_token()
        session_id = new_id()
        now = utcnow()
        expires = _future_iso(int(current_app.config.get("MOBILE_REFRESH_TTL", 2592000)))
        device_name = str(data.get("deviceName", "")).strip()[:120] or None
        conn.execute(
            "INSERT INTO mobile_sessions "
            "(id,user_id,refresh_token_hash,previous_refresh_token_hash,created_at,last_used_at,"
            "expires_at,revoked_at,revoked_reason,device_name,ip) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (session_id, row["id"], _hash_token(refresh), None, now, now, expires, None, None,
             device_name, request.remote_addr),
        )
        conn.execute("UPDATE users SET last_login_at=? WHERE id=?", (now, row["id"]))
        log_event(conn, "mobile_login", "Signed in from the mobile app", row["id"], request.remote_addr)
        access = issue_mobile_access_token(session_id, row["id"])
        return jsonify(
            _token_payload(
                row, access, refresh,
                int(current_app.config.get("MOBILE_REFRESH_TTL", 2592000)),
            )
        )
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

        limited = _rate_limit("refresh", f"{request.remote_addr}|{row['id']}")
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
            conn, "SELECT id,name,email,role,plan FROM users WHERE id=?", (row["user_id"],)
        )
        if user is None:
            conn.execute(
                "UPDATE mobile_sessions SET revoked_at=?, revoked_reason='user_missing' WHERE id=?",
                (now, row["id"]),
            )
            conn.commit()
            return jsonify({"error": INVALID_SESSION}), 401

        access = issue_mobile_access_token(row["id"], user["id"])
        log_event(conn, "mobile_refresh", "Mobile session refreshed", user["id"], request.remote_addr)
        return jsonify(
            _token_payload(user, access, new_refresh, _seconds_until(row["expires_at"]))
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
    return jsonify({"user": _user_payload(user)})
