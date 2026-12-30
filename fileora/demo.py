"""Development demo accounts and safe legacy-demo detection.

Demo accounts are seeded only in development and are never displayed in the
browser. In production, unchanged demo credentials are refused at sign-in
without deleting or resetting any existing user.
"""

from __future__ import annotations

from .security import check_stored_password

DEMO_ACCOUNTS = (
    ("Demo User", "demo@fileora.app", "demo12345", "user", "Free"),
    ("File to PDF Admin", "admin@fileora.app", "admin12345", "admin", "Team"),
)

LEGACY_DEMO_CREDENTIALS = {email: password for _, email, password, _, _ in DEMO_ACCOUNTS}


def is_legacy_demo_account(row) -> bool:
    """True only for unchanged seeded demo accounts (never disables a real user)."""
    known = LEGACY_DEMO_CREDENTIALS.get(str(row["email"]).strip().lower())
    return bool(known and check_stored_password(row["password_hash"], known))
