from __future__ import annotations

import functools
import re
import secrets
import threading
import uuid
from datetime import datetime, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from flask import current_app, g, jsonify, redirect, request, session, url_for
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash

from .db import connect_db, query_one, utcnow
from .logging_config import set_request_user_id

# Argon2id is the only algorithm used for new password hashes. Parameters follow
# current OWASP guidance (19 MiB is the minimum; 64 MiB / 3 passes is a safer
# server-side default). Existing Werkzeug scrypt/pbkdf2 hashes remain valid and
# are transparently upgraded on the next successful sign-in.
PASSWORD_HASHER = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
)
ARGON2ID_PREFIX = "$argon2id$"

MOBILE_ACCESS_SALT = "fileora-mobile-access-v1"
EMAIL_PATTERN = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,32}$")
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 128
WEAK_PASSWORDS = {
    "password", "password1", "password123", "12345678", "123456789", "1234567890",
    "qwerty123", "qwertyuiop", "letmein1", "welcome1", "admin123", "admin1234",
    "fileora1", "fileora123", "changeme", "iloveyou",
}

_dummy_hash_lock = threading.Lock()
_dummy_password_hash: str | None = None


def hash_password(password: str) -> str:
    """Return a new Argon2id hash. Never stored or logged in plaintext."""
    return PASSWORD_HASHER.hash(str(password))


def is_argon2id_hash(stored: str | None) -> bool:
    return isinstance(stored, str) and stored.startswith(ARGON2ID_PREFIX)


def check_stored_password(stored: str | None, password: str) -> bool:
    """Verify a password against an Argon2id or legacy Werkzeug hash."""
    if not isinstance(password, str) or len(password) > 1024:
        password = ""
    if not isinstance(stored, str) or not stored:
        return False
    if is_argon2id_hash(stored):
        try:
            return bool(PASSWORD_HASHER.verify(stored, password))
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False
    try:
        return bool(check_password_hash(stored, password))
    except (ValueError, TypeError):
        return False


def password_needs_rehash(stored: str | None) -> bool:
    """True for legacy hashes and Argon2id hashes using outdated parameters."""
    if not is_argon2id_hash(stored):
        return True
    try:
        return bool(PASSWORD_HASHER.check_needs_rehash(str(stored)))
    except (InvalidHashError, ValueError):
        return True


def upgrade_password_hash(conn, user_id: str, stored: str | None, password: str) -> bool:
    """Lazily migrate a legacy hash after a successful sign-in.

    Only called with the already-verified plaintext password. The UPDATE is
    committed by the caller's normal transaction/log_event commit.
    """
    if not password_needs_rehash(stored):
        return False
    conn.execute("UPDATE users SET password_hash=? WHERE id=?", (hash_password(password), user_id))
    return True


def dummy_password_hash() -> str:
    """One Argon2id hash per process so unknown emails cost like real accounts."""
    global _dummy_password_hash
    if _dummy_password_hash is None:
        with _dummy_hash_lock:
            if _dummy_password_hash is None:
                _dummy_password_hash = hash_password(secrets.token_urlsafe(32))
    return _dummy_password_hash


def verify_password(row, password: str) -> bool:
    """Verify against the row hash, or a dummy hash when the user is missing."""
    stored = row["password_hash"] if row is not None else dummy_password_hash()
    matched = check_stored_password(stored, password)
    return bool(row is not None and matched)


def normalize_email(value) -> str:
    return str(value or "").strip().lower()[:254]


def valid_email(value: str) -> bool:
    return bool(value and len(value) <= 254 and EMAIL_PATTERN.fullmatch(value))


def validate_password(password: str, email: str = "") -> str | None:
    """Return a user-facing error for a weak password, or None when strong."""
    if not isinstance(password, str):
        return "Enter a password."
    if len(password) < MIN_PASSWORD_LENGTH:
        return f"Your password must be at least {MIN_PASSWORD_LENGTH} characters."
    if len(password) > MAX_PASSWORD_LENGTH:
        return f"Your password must be {MAX_PASSWORD_LENGTH} characters or fewer."
    lowered = password.strip().lower()
    if lowered in WEAK_PASSWORDS:
        return "That password is too common. Choose something harder to guess."
    local = email.split("@", 1)[0].strip().lower() if email and "@" in email else ""
    if local and len(local) >= 3 and local in lowered:
        return "Your password must not contain your email address."
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return "Use at least one letter and one number in your password."
    return None


def csrf_token() -> str:
    if "csrf_token" not in session:
        session["csrf_token"] = secrets.token_urlsafe(32)
    return session["csrf_token"]


# API routes the bundled Android app calls with its mobile Bearer token. They
# need current_user() to resolve the token while the website's cookie-session
# probe (/api/me) and other website-only routes stay cookie/cookie-CSRF based.
_NATIVE_BEARER_API_PATHS = {
    "/api/jobs",
    "/api/files/inspect",
    "/api/me/jobs",
    "/api/me/stats",
    "/api/billing/checkout",
    "/api/billing/orders",
    "/api/billing/cancel-renewal",
}
_NATIVE_BEARER_API_PREFIXES = (
    "/api/jobs/",
    "/api/files/",
    "/api/billing/orders/",
    "/api/admin/",
    "/api/developer/",
)


def native_bearer_api_path(path: str) -> bool:
    """True when a native app Bearer token may authenticate this API path."""
    return bool(path) and (
        path in _NATIVE_BEARER_API_PATHS
        or path.startswith(_NATIVE_BEARER_API_PREFIXES)
    )


# Account columns read for authentication/entitlements. Never include
# password_hash here: current_user() is returned verbatim by /api/me.
ACCOUNT_COLUMNS = (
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
ACCOUNT_SELECT = ",".join(ACCOUNT_COLUMNS)
ACCOUNT_SELECT_U = ",".join(f"u.{column}" for column in ACCOUNT_COLUMNS)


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
                    f"SELECT {ACCOUNT_SELECT}, session_version, is_banned, banned_at, ban_reason "
                    "FROM users WHERE id=?",
                    (uid,),
                )
            finally:
                conn.close()
            if row:
                user = dict(row)
                stored_version = int(user.pop("session_version", 0) or 0)
                cookie_version = int(session.get("sv", 0) or 0)
                if stored_version != cookie_version:
                    # A password reset invalidates cookies issued before it.
                    user = None
                    session.clear()
                # Banned users are never authenticated — treat as anonymous.
                elif user and user.get("is_banned"):
                    user = None
                    # Clear the session so the banned cookie is dropped.
                    session.clear()
        except Exception:
            # Temporary database failure: continue anonymously, never authenticated.
            current_app.logger.exception("Could not load the signed-in user")
            user = None
    elif native_bearer_api_path(request.path or ""):
        # The native app never shares the website cookie session; it sends its
        # short-lived mobile Bearer token on server-job and billing routes.
        # Cookie sessions keep precedence and website-only routes (/api/me,
        # /api/session, account, ...) never accept a Bearer header.
        user = mobile_user()
    if user:
        set_request_user_id(user.get("id"))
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
                    f"""SELECT {ACCOUNT_SELECT_U}, u.is_banned, u.banned_at, u.ban_reason,
                               s.expires_at AS mobile_session_expires_at
                       FROM users u JOIN mobile_sessions s ON s.user_id=u.id
                       WHERE s.id=? AND u.id=? AND s.revoked_at IS NULL""",
                    (identity["session_id"], identity["user_id"]),
                )
                if row and not iso_expired(row["mobile_session_expires_at"]) and not row["is_banned"]:
                    user = dict(row)
                    user.pop("mobile_session_expires_at", None)
            finally:
                conn.close()
        except Exception:
            # A database failure must never fall back to cookie authentication.
            current_app.logger.exception("Could not resolve the mobile bearer token")
            user = None
    if user:
        set_request_user_id(user.get("id"))
    g._mobile_user = user
    return user


def mobile_login_required(view):
    @functools.wraps(view)
    def wrapped(*args, **kwargs):
        if mobile_user() is None:
            return jsonify({"error": "You need to sign in to continue."}), 401
        return view(*args, **kwargs)

    return wrapped


def _account_session_version(user_id: str) -> int:
    """Read the account's current session version, defaulting to 0 on error."""
    try:
        conn = connect_db()
        try:
            row = query_one(conn, "SELECT session_version FROM users WHERE id=?", (user_id,))
        finally:
            conn.close()
        return int(row["session_version"] or 0) if row else 0
    except Exception:
        return 0


def login_user(
    user_id: str,
    role: str = "user",
    remember: bool = True,
    session_version: int | None = None,
) -> None:
    # Never keep role/plan in the cookie: current_user() always reads them from
    # the database. Clearing the session rotates the CSRF token on login.
    if session_version is None:
        session_version = _account_session_version(user_id)
    session.clear()
    session["uid"] = user_id
    session["sv"] = int(session_version or 0)
    session.permanent = bool(remember)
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
