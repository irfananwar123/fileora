"""Forgot-password flow: emailed one-time codes and atomic password reset.

Security properties:
- A cryptographically secure 6-digit code is generated per request.
- Only a keyed, per-record salted HMAC-SHA256 digest of the code is stored.
- Codes expire (default 10 minutes), allow a limited number of incorrect
  attempts (default 5), and are invalidated when a replacement is issued.
- Request and verification responses are generic so they cannot be used to
  enumerate registered email addresses.
- Verification and the password change (plus session revocation) happen in one
  database transaction; the code is single-use.
- Secrets (passwords, codes, Resend API key) are never logged.
"""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone

import requests
from flask import Blueprint, current_app, redirect, render_template, request, session, url_for

from .db import get_db, is_postgres, query_one
from .rate_limit import retry_after_for, sleep_auth_delay
from .security import (
    check_stored_password,
    hash_password,
    new_id,
    normalize_email,
    valid_email,
    validate_password,
)

password_reset_bp = Blueprint("password_reset", __name__)

OTP_LENGTH = 6
OTP_PATTERN = re.compile(r"^\d{6}$")
RESEND_ENDPOINT = "https://api.resend.com/emails"
RESEND_TIMEOUT_SECONDS = 10
GENERIC_INVALID_CODE = (
    "That code is invalid or has expired. Request a new code and try again."
)
RATE_LIMITED_MESSAGE = (
    "Too many password reset requests. Please wait a few minutes and try again."
)
VERIFY_RATE_LIMITED_MESSAGE = (
    "Too many verification attempts. Please wait a few minutes and try again."
)


def _config_int(key: str, default: int) -> int:
    try:
        return int(current_app.config.get(key, default))
    except (TypeError, ValueError):
        return default


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec="seconds")


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        moment = datetime.fromisoformat(str(value))
    except (TypeError, ValueError):
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment


def _seconds_since(value: str | None) -> int:
    moment = _parse_iso(value)
    if moment is None:
        return 10**9
    return max(0, int((_now() - moment).total_seconds()))


def _is_expired(value: str | None) -> bool:
    moment = _parse_iso(value)
    return moment is None or moment <= _now()


def _otp_key() -> bytes:
    secret = str(current_app.config.get("SECRET_KEY") or "")
    return hashlib.sha256(
        ("fileora-password-reset-otp-v1:" + secret).encode("utf-8")
    ).digest()


def generate_otp() -> str:
    """Return a cryptographically secure 6-digit code, preserving leading zeros."""
    return f"{secrets.randbelow(10 ** OTP_LENGTH):0{OTP_LENGTH}d}"


def _hash_otp(otp: str, salt: str) -> str:
    return hmac.new(
        _otp_key(), f"{salt}:{otp}".encode("utf-8"), hashlib.sha256
    ).hexdigest()


def _verify_otp(otp: str, salt: str, expected: str) -> bool:
    if not otp or not salt or not expected:
        return False
    try:
        candidate = _hash_otp(otp, salt)
        return hmac.compare_digest(candidate, str(expected))
    except Exception:
        return False


def _begin_write(conn) -> None:
    """Serialize the read-then-write sections on SQLite as well as PostgreSQL."""
    if not is_postgres() and not getattr(conn, "in_transaction", False):
        conn.execute("BEGIN IMMEDIATE")


def _lock_user(conn, email: str):
    """Look up an account by email and lock its row for update on PostgreSQL."""
    sql = (
        "SELECT id,name,email,password_hash,is_banned,session_version "
        "FROM users WHERE LOWER(email)=LOWER(?)"
    )
    user = query_one(conn, sql, (email,))
    if user is not None and is_postgres():
        user = query_one(
            conn,
            "SELECT id,name,email,password_hash,is_banned,session_version "
            "FROM users WHERE id=? FOR UPDATE",
            (user["id"],),
        )
    return user


def _site_url() -> str:
    configured = str(current_app.config.get("PUBLIC_BASE_URL") or "").strip().rstrip("/")
    if configured.startswith(("https://", "http://")):
        return configured
    try:
        return str(request.url_root or "").rstrip("/")
    except RuntimeError:
        return ""


def _send_resend_email(
    to_email: str,
    subject: str,
    html: str,
    text: str,
    idempotency_key: str | None = None,
) -> bool:
    api_key = str(current_app.config.get("RESEND_API_KEY") or "").strip()
    sender = str(current_app.config.get("FILEORA_EMAIL_FROM") or "").strip()
    if not api_key or not sender:
        current_app.logger.error(
            "Password reset email is not configured (missing RESEND_API_KEY or FILEORA_EMAIL_FROM)."
        )
        return False
    # Reject header-injection attempts before handing addresses to the provider.
    if any(
        "\r" in str(value) or "\n" in str(value)
        for value in (sender, to_email, subject)
    ):
        current_app.logger.error("Refused to send password reset email with invalid headers.")
        return False
    payload = {
        "from": sender,
        "to": [to_email],
        "subject": subject,
        "html": html,
        "text": text,
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    try:
        response = requests.post(
            RESEND_ENDPOINT,
            headers=headers,
            json=payload,
            timeout=RESEND_TIMEOUT_SECONDS,
        )
    except Exception as exc:  # requests.RequestException and transport errors
        # Never log the exception text: request libraries may include headers.
        current_app.logger.error(
            "Resend request failed (%s).", type(exc).__name__
        )
        return False
    if response.status_code < 200 or response.status_code >= 300:
        current_app.logger.error(
            "Resend rejected the password reset email (status %s).",
            response.status_code,
        )
        return False
    return True


def _render_email(template_name: str, context: dict) -> tuple[str, str]:
    html = render_template(f"emails/{template_name}.html", **context)
    text = render_template(f"emails/{template_name}.txt", **context)
    return html, text


def _send_otp_email(user, otp: str, ttl_seconds: int, otp_id: str = "") -> bool:
    ttl_minutes = max(1, int(ttl_seconds) // 60)
    context = {
        "name": str(user["name"] or "").strip() or "there",
        "otp": otp,
        "ttl_minutes": ttl_minutes,
        "site_url": _site_url(),
        "year": _now().year,
    }
    html, text = _render_email("password_reset_otp", context)
    return _send_resend_email(
        str(user["email"]),
        "Your Fileora password reset code",
        html,
        text,
        idempotency_key=f"password-reset-{otp_id}" if otp_id else None,
    )


def _send_password_changed_email(user) -> None:
    context = {
        "name": str(user["name"] or "").strip() or "there",
        "changed_at": _now().strftime("%d %B %Y at %H:%M UTC"),
        "site_url": _site_url(),
        "year": _now().year,
    }
    try:
        html, text = _render_email("password_changed", context)
        _send_resend_email(
            str(user["email"]),
            "Your Fileora password was changed",
            html,
            text,
        )
    except Exception:
        # Notification delivery is best-effort; the reset already committed.
        current_app.logger.exception("Could not send the password-changed notification")


def request_password_reset(email: str, ip: str | None) -> bool:
    """Issue and email a new code if eligible. Never reveals account existence."""
    conn = get_db()
    _begin_write(conn)
    try:
        user = _lock_user(conn, email)
        if user is None or user["is_banned"]:
            # Comparable cheap work for unknown/ineligible accounts.
            _verify_otp("000000", "0" * 32, "0" * 64)
            conn.rollback()
            return False

        cooldown = max(0, _config_int("PASSWORD_RESET_RESEND_COOLDOWN", 60))
        latest = query_one(
            conn,
            "SELECT created_at FROM password_reset_otps "
            "WHERE user_id=? ORDER BY created_at DESC, id DESC LIMIT 1",
            (user["id"],),
        )
        if latest is not None and cooldown > 0 and _seconds_since(latest["created_at"]) < cooldown:
            conn.rollback()
            return False

        now = _now()
        now_iso = _iso(now)
        ttl = max(60, _config_int("PASSWORD_RESET_OTP_TTL", 600))
        expires = _iso(now + timedelta(seconds=ttl))

        # Issuing a replacement invalidates every earlier unused code.
        conn.execute(
            "UPDATE password_reset_otps SET invalidated_at=? "
            "WHERE user_id=? AND consumed_at IS NULL AND invalidated_at IS NULL",
            (now_iso, user["id"]),
        )
        otp = generate_otp()
        salt = secrets.token_hex(16)
        otp_id = new_id()
        conn.execute(
            "INSERT INTO password_reset_otps "
            "(id,user_id,otp_hash,otp_salt,attempts,expires_at,consumed_at,invalidated_at,created_at,request_ip) "
            "VALUES (?,?,?,?,0,?,NULL,NULL,?,?)",
            (otp_id, user["id"], _hash_otp(otp, salt), salt, expires, now_iso, ip),
        )
        conn.execute(
            "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
            (user["id"], "password_reset_requested", "Password reset code requested", ip, now_iso),
        )
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise

    # Deliver outside the transaction so the email provider holds no DB locks.
    sent = _send_otp_email(user, otp, ttl, otp_id)
    if not sent:
        try:
            conn.execute(
                "UPDATE password_reset_otps SET invalidated_at=? "
                "WHERE id=? AND consumed_at IS NULL AND invalidated_at IS NULL",
                (_iso(_now()), otp_id),
            )
            conn.commit()
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            current_app.logger.exception("Could not invalidate an undelivered password reset code")
    return sent


def verify_and_reset_password(
    email: str, otp: str, new_password: str, ip: str | None
) -> str:
    """Atomically verify the code and set the new password.

    Returns ``"ok"``, ``"invalid"`` (unknown account/code or expired/exhausted)
    or ``"same_password"``.
    """
    conn = get_db()
    _begin_write(conn)
    try:
        user = _lock_user(conn, email)
        if user is None or user["is_banned"]:
            _verify_otp(otp, "0" * 32, "0" * 64)
            conn.rollback()
            return "invalid"

        now = _now()
        now_iso = _iso(now)
        max_attempts = max(1, min(10, _config_int("PASSWORD_RESET_MAX_ATTEMPTS", 5)))
        record_sql = (
            "SELECT id,otp_hash,otp_salt,attempts,expires_at FROM password_reset_otps "
            "WHERE user_id=? AND consumed_at IS NULL AND invalidated_at IS NULL "
            "ORDER BY created_at DESC, id DESC LIMIT 1"
        )
        if is_postgres():
            record = query_one(conn, record_sql + " FOR UPDATE", (user["id"],))
        else:
            record = query_one(conn, record_sql, (user["id"],))
        if record is None:
            _verify_otp(otp, "0" * 32, "0" * 64)
            conn.rollback()
            return "invalid"

        attempts = int(record["attempts"] or 0)
        if attempts >= max_attempts or _is_expired(record["expires_at"]):
            conn.execute(
                "UPDATE password_reset_otps SET invalidated_at=? "
                "WHERE id=? AND consumed_at IS NULL AND invalidated_at IS NULL",
                (now_iso, record["id"]),
            )
            conn.commit()
            return "invalid"

        if not _verify_otp(otp, record["otp_salt"], record["otp_hash"]):
            attempts += 1
            if attempts >= max_attempts:
                conn.execute(
                    "UPDATE password_reset_otps SET attempts=?, "
                    "invalidated_at=COALESCE(invalidated_at, ?) WHERE id=?",
                    (attempts, now_iso, record["id"]),
                )
            else:
                conn.execute(
                    "UPDATE password_reset_otps SET attempts=? WHERE id=?",
                    (attempts, record["id"]),
                )
            conn.commit()
            return "invalid"

        # Do not consume the valid code when the new password matches the old.
        if user["password_hash"] and check_stored_password(user["password_hash"], new_password):
            conn.rollback()
            return "same_password"

        consumed = conn.execute(
            "UPDATE password_reset_otps SET consumed_at=?, attempts=? "
            "WHERE id=? AND consumed_at IS NULL AND invalidated_at IS NULL "
            "AND expires_at > ? AND attempts < ?",
            (now_iso, attempts, record["id"], now_iso, max_attempts),
        )
        if consumed.rowcount != 1:
            conn.rollback()
            return "invalid"

        new_hash = hash_password(new_password)
        updated = conn.execute(
            "UPDATE users SET password_hash=?, "
            "session_version=COALESCE(session_version, 0) + 1 WHERE id=?",
            (new_hash, user["id"]),
        )
        if updated.rowcount != 1:
            conn.rollback()
            return "invalid"

        # Any other unused code is now stale as well.
        conn.execute(
            "UPDATE password_reset_otps SET invalidated_at=? "
            "WHERE user_id=? AND consumed_at IS NULL AND invalidated_at IS NULL",
            (now_iso, user["id"]),
        )
        # Revoke mobile refresh sessions; website cookies become stale because
        # users.session_version was incremented above.
        conn.execute(
            "UPDATE mobile_sessions SET revoked_at=?, revoked_reason='password_reset' "
            "WHERE user_id=? AND revoked_at IS NULL",
            (now_iso, user["id"]),
        )
        conn.execute(
            "INSERT INTO events (user_id,type,message,ip,created_at) VALUES (?,?,?,?,?)",
            (
                user["id"],
                "password_reset",
                "Password reset completed; all existing sessions revoked",
                ip,
                now_iso,
            ),
        )
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise

    _send_password_changed_email(user)
    return "ok"


def _rate_limit(config_key: str, default: int, window_key: str, window_default: int,
                scope: str, key: str) -> int | None:
    return retry_after_for(
        scope,
        key,
        max(1, _config_int(config_key, default)),
        max(1, _config_int(window_key, window_default)),
    )


def _page_response(template: str, context: dict, status: int = 200, headers: dict | None = None):
    response = current_app.make_response(render_template(template, **context))
    response.status_code = status
    security_headers = {
        "Cache-Control": "no-store",
        "Pragma": "no-cache",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
    }
    security_headers.update(headers or {})
    for key, value in security_headers.items():
        response.headers[key] = value
    return response


@password_reset_bp.route("/forgot-password", methods=["GET", "POST"])
def forgot_password():
    email = normalize_email(request.values.get("email", "") or session.get("reset_email", ""))
    error = None
    status = 200
    headers: dict[str, str] = {}

    if request.method == "POST":
        email = normalize_email(request.form.get("email", ""))
        ip = request.remote_addr or "unknown"
        retry = _rate_limit(
            "PASSWORD_RESET_REQUEST_IP_LIMIT", 10,
            "PASSWORD_RESET_REQUEST_IP_WINDOW", 900,
            "pwreset-request-ip", ip,
        )
        if retry is None:
            retry = _rate_limit(
                "PASSWORD_RESET_REQUEST_EMAIL_LIMIT", 5,
                "PASSWORD_RESET_REQUEST_EMAIL_WINDOW", 3600,
                "pwreset-request-email", email or "unknown",
            )
        if retry is not None:
            error = RATE_LIMITED_MESSAGE
            status = 429
            headers["Retry-After"] = str(retry)
        elif not valid_email(email):
            error = "Please enter a valid email address."
            status = 400
        else:
            try:
                request_password_reset(email, request.remote_addr)
            except Exception:
                current_app.logger.exception("Password reset request failed")
                error = "Password reset is temporarily unavailable. Please try again in a moment."
                status = 503
            else:
                # Identical redirect for registered and unregistered emails.
                session["reset_email"] = email
                return redirect(url_for("password_reset.verify_reset", sent="1"))

    return _page_response(
        "forgot_password.html",
        {
            "email": email,
            "error": error,
            "ttl_minutes": max(1, _config_int("PASSWORD_RESET_OTP_TTL", 600) // 60),
        },
        status,
        headers,
    )


@password_reset_bp.route("/forgot-password/verify", methods=["GET", "POST"])
def verify_reset():
    email = normalize_email(
        request.values.get("email", "") or session.get("reset_email", "")
    )
    error = None
    status = 200
    headers: dict[str, str] = {}
    sent = request.args.get("sent") == "1"

    if request.method == "POST":
        email = normalize_email(request.form.get("email", ""))
        otp = re.sub(r"[\s-]+", "", str(request.form.get("otp", "")))
        new_password = request.form.get("password")
        if new_password is None:
            new_password = request.form.get("new_password", "")
        confirm = request.form.get("confirm_password")
        if confirm is None:
            confirm = request.form.get("password_confirm")
        ip = request.remote_addr or "unknown"

        retry = _rate_limit(
            "PASSWORD_RESET_VERIFY_IP_LIMIT", 20,
            "PASSWORD_RESET_VERIFY_IP_WINDOW", 900,
            "pwreset-verify-ip", ip,
        )
        if retry is None:
            retry = _rate_limit(
                "PASSWORD_RESET_VERIFY_EMAIL_LIMIT", 10,
                "PASSWORD_RESET_VERIFY_EMAIL_WINDOW", 900,
                "pwreset-verify-email", email or "unknown",
            )
        if retry is not None:
            error = VERIFY_RATE_LIMITED_MESSAGE
            status = 429
            headers["Retry-After"] = str(retry)
        elif not valid_email(email):
            error = GENERIC_INVALID_CODE
            status = 400
        elif not OTP_PATTERN.fullmatch(otp):
            error = "Enter the 6-digit code from your email."
            status = 400
        else:
            password_error = validate_password(new_password, email)
            if password_error:
                error = password_error
                status = 400
            elif confirm is not None and new_password != confirm:
                error = "The passwords do not match."
                status = 400
            else:
                try:
                    outcome = verify_and_reset_password(
                        email, otp, new_password, request.remote_addr
                    )
                except Exception:
                    current_app.logger.exception("Password reset verification failed")
                    error = "Password reset is temporarily unavailable. Please try again in a moment."
                    status = 503
                else:
                    if outcome == "ok":
                        # Revoke this browser's cookie/CSRF state too and send
                        # the user to sign in with the new password.
                        session.clear()
                        return redirect(url_for("routes.login", reset="1"))
                    if outcome == "same_password":
                        error = "Choose a new password that is different from your current one."
                    else:
                        error = GENERIC_INVALID_CODE
                        sleep_auth_delay(current_app, 1)
                    status = 400

    return _page_response(
        "reset_password.html",
        {
            "email": email,
            "error": error,
            "sent": sent,
            "ttl_minutes": max(1, _config_int("PASSWORD_RESET_OTP_TTL", 600) // 60),
            "max_attempts": max(1, min(10, _config_int("PASSWORD_RESET_MAX_ATTEMPTS", 5))),
            "cooldown_seconds": max(0, _config_int("PASSWORD_RESET_RESEND_COOLDOWN", 60)),
        },
        status,
        headers,
    )
