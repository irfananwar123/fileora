"""Google Sign-In token verification and additive account resolution.

The browser receives only the public Google client ID and returns a Google ID
token (JWT). This module verifies that token with Google's official library,
validates the claims required for a website session, and resolves the account.

A verified Google identity (``email_verified`` must be true) is linked to an
existing account with the same email address so users can sign in with either
their email/password or Google. Unverified Google emails are rejected before
this point and are never linked.
"""

from __future__ import annotations

import secrets
import time

from google.auth.exceptions import GoogleAuthError as GoogleLibraryError
from google.auth.exceptions import TransportError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

from .db import query_one, utcnow
from .security import new_id, normalize_email, valid_email

GOOGLE_ISSUERS = frozenset({"accounts.google.com", "https://accounts.google.com"})
GOOGLE_PROVIDER = "google"
MAX_ID_TOKEN_LENGTH = 8192


class GoogleAuthFailure(Exception):
    """A safe, user-facing Google authentication failure."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = int(status_code)


def _failure(message: str, status_code: int = 401) -> GoogleAuthFailure:
    return GoogleAuthFailure(message, status_code)


def verify_google_credential(
    credential: str,
    client_id: str,
    expected_nonce: str = "",
) -> dict:
    """Verify a Google ID token and return normalized identity claims.

    ``google.oauth2.id_token.verify_oauth2_token`` validates the token
    signature against Google's certificates, the issuer, the audience and the
    expiration window. The explicit checks below keep those requirements
    enforced even if a caller supplies a test double or Google adds a new
    issuer form.
    """
    client_id = str(client_id or "").strip()
    if not client_id:
        raise _failure("Google sign-in is not configured for this site.", 503)

    token = str(credential or "").strip()
    if not token or len(token) > MAX_ID_TOKEN_LENGTH:
        raise _failure("Google did not return a valid sign-in response.", 400)

    try:
        claims = google_id_token.verify_oauth2_token(
            token,
            google_requests.Request(),
            audience=client_id,
        )
    except TransportError:
        raise _failure(
            "Google sign-in is temporarily unavailable. Please try again.", 503
        ) from None
    except (ValueError, GoogleLibraryError):
        raise _failure(
            "Google sign-in could not be verified. Please try again.", 401
        ) from None
    except Exception:
        raise _failure(
            "Google sign-in could not be verified. Please try again.", 401
        ) from None

    if not isinstance(claims, dict):
        raise _failure("Google sign-in could not be verified. Please try again.", 401)

    issuer = claims.get("iss")
    if issuer not in GOOGLE_ISSUERS:
        raise _failure("Google sign-in could not be verified. Please try again.", 401)

    audience = claims.get("aud")
    if not isinstance(audience, str) or not secrets.compare_digest(audience, client_id):
        raise _failure("Google sign-in could not be verified. Please try again.", 401)

    try:
        expires_at = int(claims.get("exp"))
    except (TypeError, ValueError):
        expires_at = 0
    if expires_at <= int(time.time()):
        raise _failure("Google sign-in has expired. Please try again.", 401)

    expected_nonce = str(expected_nonce or "")
    if expected_nonce:
        supplied_nonce = claims.get("nonce")
        if not isinstance(supplied_nonce, str) or not secrets.compare_digest(
            supplied_nonce, expected_nonce
        ):
            raise _failure(
                "Your sign-in session expired. Reload the page and try again.", 400
            )

    subject = claims.get("sub")
    if not isinstance(subject, str) or not subject.strip() or len(subject) > 255:
        raise _failure("Google sign-in did not include a valid account identifier.", 401)
    subject = subject.strip()

    if claims.get("email_verified") is not True:
        raise _failure("Your Google account email address is not verified.", 403)

    email = normalize_email(claims.get("email"))
    if not valid_email(email):
        raise _failure("Google did not provide a valid email address.", 400)

    raw_name = claims.get("name")
    if not isinstance(raw_name, str) or not raw_name.strip():
        parts = [
            claims.get("given_name"),
            claims.get("family_name"),
        ]
        raw_name = " ".join(
            part.strip() for part in parts if isinstance(part, str) and part.strip()
        )
    if not isinstance(raw_name, str) or not raw_name.strip():
        raw_name = email.split("@", 1)[0]
    name = " ".join(raw_name.split())[:100].strip() or email.split("@", 1)[0][:100]

    return {"subject": subject, "email": email, "name": name}


def resolve_google_user(conn, identity: dict) -> tuple[dict, bool]:
    """Return ``(user_row, created)`` for a verified Google identity.

    Returning Google users are matched by the stable Google subject. When a
    verified Google email matches an existing account, the Google identity is
    linked to that account instead of creating a duplicate, allowing the user
    to sign in with either Google or their email and password. Unverified
    Google emails never reach this function.
    """
    subject = identity["subject"]
    email = identity["email"]
    name = identity["name"]
    now = utcnow()

    identity_row = query_one(
        conn,
        "SELECT user_id FROM oauth_identities WHERE provider=? AND subject=?",
        (GOOGLE_PROVIDER, subject),
    )
    if identity_row is not None:
        row = query_one(conn, "SELECT * FROM users WHERE id=?", (identity_row["user_id"],))
        if row is not None:
            return row, False
        # Remove an orphaned identity left behind by an old manual deletion.
        conn.execute(
            "DELETE FROM oauth_identities WHERE provider=? AND subject=?",
            (GOOGLE_PROVIDER, subject),
        )

    existing = query_one(
        conn,
        "SELECT id, is_banned FROM users WHERE LOWER(email)=LOWER(?)",
        (email,),
    )
    if existing is not None:
        user_id = existing["id"]
        row = query_one(conn, "SELECT * FROM users WHERE id=?", (user_id,))
        if row is None:
            raise GoogleAuthFailure(
                "Google sign-in is temporarily unavailable. Please try again.", 503
            )
        if row["is_banned"]:
            # Let the route return the normal banned-account response without
            # linking a Google identity to a banned account.
            return row, False
        try:
            conn.execute(
                "INSERT INTO oauth_identities (provider,subject,user_id,email,created_at) "
                "VALUES (?,?,?,?,?)",
                (GOOGLE_PROVIDER, subject, user_id, email, now),
            )
            conn.commit()
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            # A concurrent request may have linked this same Google identity.
            linked = query_one(
                conn,
                """SELECT u.* FROM oauth_identities i
                   JOIN users u ON u.id=i.user_id
                   WHERE i.provider=? AND i.subject=?""",
                (GOOGLE_PROVIDER, subject),
            )
            if linked is not None:
                return linked, False
            other_link = query_one(
                conn,
                "SELECT subject FROM oauth_identities WHERE provider=? AND user_id=?",
                (GOOGLE_PROVIDER, user_id),
            )
            if other_link is not None:
                raise GoogleAuthFailure(
                    "This account is already linked to a different Google account. "
                    "Sign in with your email and password instead.",
                    409,
                ) from None
            raise
        return row, False

    user_id = new_id()
    try:
        # Google-only accounts keep an unusable empty password hash. The normal
        # password login path can never authenticate against it.
        conn.execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at,last_login_at) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (user_id, name, email, "", "user", "Free", now, now),
        )
        conn.execute(
            "INSERT INTO oauth_identities (provider,subject,user_id,email,created_at) "
            "VALUES (?,?,?,?,?)",
            (GOOGLE_PROVIDER, subject, user_id, email, now),
        )
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        # A concurrent request may have created the same Google user or an
        # email/password account. Resolve only the same verified Google subject.
        raced = query_one(
            conn,
            """SELECT u.* FROM oauth_identities i
               JOIN users u ON u.id=i.user_id
               WHERE i.provider=? AND i.subject=?""",
            (GOOGLE_PROVIDER, subject),
        )
        if raced is not None:
            return raced, False
        email_taken = query_one(
            conn,
            "SELECT id FROM users WHERE LOWER(email)=LOWER(?)",
            (email,),
        )
        if email_taken is not None:
            raise GoogleAuthFailure(
                "An account with this email already exists. Sign in with your email and password instead.",
                409,
            ) from None
        raise

    row = query_one(conn, "SELECT * FROM users WHERE id=?", (user_id,))
    if row is None:
        raise GoogleAuthFailure(
            "Google sign-in is temporarily unavailable. Please try again.", 503
        )
    return row, True
