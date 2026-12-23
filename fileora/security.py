from __future__ import annotations

import functools
import secrets
import uuid
from datetime import datetime, timezone

from flask import current_app, g, jsonify, redirect, request, session, url_for
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from .db import connect_db, query_one, utcnow

MOBILE_ACCESS_SALT = "fileora-mobile-access-v1"


def csrf_token() -> str:
    if "csrf_token" not in session:
        session["csrf_token"] = secrets.token_urlsafe(32)
    return session["csrf_token"]


def current_user() -> dict | None:
    if hasattr(g, "_current_user"):
        return g._current_user
    uid = session.get("uid")
    user = None
    if uid:
        try:
            # Short-lived read: never pin a pool connection for the whole request.
            conn = connect_db()
            try:
                row = query_one(
                    conn,
                    "SELECT id,name,email,role,plan,pro_expires_at,created_at,last_login_at FROM users WHERE id=?",
                    (uid,),
                )
                emails = {
                    part.strip().lower()
                    for part in str(current_app.config.get("ADMIN_EMAILS", "")).split(",")
                    if part.strip()
                }
                if row and emails and str(row["email"]).strip().lower() in emails and row["role"] != "admin":
                    conn.execute("UPDATE users SET role='admin' WHERE id=?", (uid,))
                    conn.commit()
                    row = query_one(
                        conn,
                        "SELECT id,name,email,role,plan,pro_expires_at,created_at,last_login_at FROM users WHERE id=?",
                        (uid,),
                    )
            finally:
                conn.close()
            if row:
                user = dict(row)
        except Exception:
            # Temporary database failure: continue anonymously, never authenticated.
            current_app.logger.exception("Could not load the signed-in user")
            user = None
    g._current_user = user
    return user


def _mobile_access_serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt=MOBILE_ACCESS_SALT)


def issue_mobile_access_token(session_id: str, user_id: str) -> str:
    """Sign a short-lived access token bound to one mobile_sessions row."""
    return _mobile_access_serializer().dumps(
        {"typ": "mobile-access", "sid": session_id, "uid": user_id}
    )


def read_mobile_access_token(token: str) -> dict | None:
    """Verify signature and age; return the session/user identity or None."""
    if not token:
        return None
    try:
        payload = _mobile_access_serializer().loads(
            token, max_age=int(current_app.config.get("MOBILE_ACCESS_TTL", 900))
        )
    except (BadSignature, SignatureExpired):
        return None
    except Exception:
        return None
    if not isinstance(payload, dict) or payload.get("typ") != "mobile-access":
        return None
    session_id = str(payload.get("sid") or "")
    user_id = str(payload.get("uid") or "")
    if not session_id or not user_id:
        return None
    return {"session_id": session_id, "user_id": user_id}


def bearer_token() -> str | None:
    header = request.headers.get("Authorization", "")
    scheme, separator, value = header.partition(" ")
    if not separator or scheme.lower() != "bearer":
        return None
    token = value.strip()
    return token or None


def iso_expired(value: str | None) -> bool:
    if not value:
        return False
    try:
        moment = datetime.fromisoformat(str(value))
    except ValueError:
        return True
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment <= datetime.now(timezone.utc)


def mobile_user() -> dict | None:
    """Resolve a mobile Bearer token without touching the website session.

    This is intentionally separate from current_user(): it never reads the
    Flask session cookie, so existing session and CSRF authentication keep
    working exactly as before. Roles and account state always come from the
    database, never from the token.
    """
    if hasattr(g, "_mobile_user"):
        return g._mobile_user
    user = None
    identity = read_mobile_access_token(bearer_token() or "")
    if identity:
        try:
            conn = connect_db()
            try:
                row = query_one(
                    conn,
                    """SELECT u.id,u.name,u.email,u.role,u.plan,u.pro_expires_at,u.created_at,
                              u.last_login_at,s.expires_at AS mobile_session_expires_at
                       FROM users u JOIN mobile_sessions s ON s.user_id=u.id
                       WHERE s.id=? AND u.id=? AND s.revoked_at IS NULL""",
                    (identity["session_id"], identity["user_id"]),
                )
                if row and not iso_expired(row["mobile_session_expires_at"]):
                    user = dict(row)
                    user.pop("mobile_session_expires_at", None)
            finally:
                conn.close()
        except Exception:
            # A database failure must never fall back to cookie authentication.
            current_app.logger.exception("Could not resolve the mobile bearer token")
            user = None
    g._mobile_user = user
    return user


def mobile_login_required(view):
    @functools.wraps(view)
    def wrapped(*args, **kwargs):
        if mobile_user() is None:
            return jsonify({"error": "You need to sign in to continue."}), 401
        return view(*args, **kwargs)

    return wrapped


def login_user(user_id: str, role: str) -> None:
    session.clear()
    session["uid"] = user_id
    session["role"] = role
    session.permanent = True
    csrf_token()


def logout_user() -> None:
    session.clear()


def login_required(view):
    @functools.wraps(view)
    def wrapped(*args, **kwargs):
        if current_user() is None:
            if request.path.startswith("/api/"):
                return jsonify({"error": "You need to sign in to continue."}), 401
            return redirect(url_for("routes.login", next=request.full_path.rstrip("?")))
        return view(*args, **kwargs)

    return wrapped


def admin_required(view):
    @functools.wraps(login_required(view))
    def wrapped(*args, **kwargs):
        user = current_user()
        if user is None:
            if request.path.startswith("/api/"):
                return jsonify({"error": "You need to sign in to continue."}), 401
            return redirect(url_for("routes.login", next=request.full_path.rstrip("?")))
        if user["role"] != "admin":
            if request.path.startswith("/api/"):
                return jsonify({"error": "Administrator access required."}), 403
            return redirect(url_for("routes.dashboard"))
        return view(*args, **kwargs)

    return wrapped


def new_id() -> str:
    return uuid.uuid4().hex
