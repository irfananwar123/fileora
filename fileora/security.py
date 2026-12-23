from __future__ import annotations

import functools
import secrets
import uuid
from datetime import datetime, timezone

from flask import current_app, g, jsonify, redirect, request, session, url_for

from .db import connect_db, query_one, utcnow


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
