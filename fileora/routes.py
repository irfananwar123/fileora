from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import urlparse

from flask import Blueprint, Response, abort, current_app, flash, jsonify, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash

from .db import get_db, is_postgres, log_event, query_one, utcnow
from .demo import is_legacy_demo_account
from .security import admin_required, csrf_token, current_user, login_required, login_user, logout_user, new_id
from .tools import CATEGORIES, POPULAR_TOOLS, TOOL_MAP, TOOLS

routes_bp = Blueprint("routes", __name__)

PRODUCTION_ENVIRONMENTS = {"production", "staging", "prod"}

STUDIO_EXPORT = Path(__file__).resolve().parent / "static" / "studio_app"
SAFE_TOOL_ID = re.compile(r"^[a-z0-9-]{1,64}$")


def render_studio(*parts: str) -> Response | None:
    """Serve a page from the exported Next.js studio.

    The CSRF meta tag is injected per session so the existing JavaScript hooks
    keep working against the static export. Returns None when the export has
    not been built, letting the legacy Jinja templates take over.
    """
    candidate = STUDIO_EXPORT.joinpath(*parts)
    if not candidate.is_file():
        return None
    html = candidate.read_text(encoding="utf-8")
    if 'name="csrf-token"' not in html:
        meta = f'<meta name="csrf-token" content="{csrf_token()}">'
        if "<head>" in html:
            html = html.replace("<head>", "<head>" + meta, 1)
        else:
            html = meta + html
    response = current_app.response_class(html, mimetype="text/html")
    response.headers["Cache-Control"] = "no-store"
    return response



def _safe_next(value: str, default: str) -> str:
    if not value:
        return default
    parsed = urlparse(value)
    if parsed.netloc or not parsed.path.startswith("/") or parsed.path.startswith("//"):
        return default
    return value + (f"?{parsed.query}" if parsed.query else "")


@routes_bp.get("/")
def home():
    studio = render_studio("index.html")
    if studio is not None:
        return studio
    return render_template(
        "home.html",
        tools=TOOLS,
        popular_tools=POPULAR_TOOLS,
        categories=CATEGORIES,
        section="home",
    )


@routes_bp.get("/tools")
def tools_index():
    studio = render_studio("tools.html")
    if studio is not None:
        return studio
    return render_template(
        "tools.html",
        tools=TOOLS,
        categories=CATEGORIES,
        section="tools",
    )


@routes_bp.get("/tools/<tool_id>")
def tool_detail(tool_id: str):
    if SAFE_TOOL_ID.fullmatch(tool_id):
        studio = render_studio("tools", f"{tool_id}.html")
        if studio is not None:
            return studio
    tool = TOOL_MAP.get(tool_id)
    if tool is None:
        abort(404)
    related = [item for item in TOOLS if item["category"] == tool["category"] and item["id"] != tool["id"]][:4]
    return render_template("tool.html", tool=tool, related=related, section="tools")


@routes_bp.get("/pricing")
def pricing():
    studio = render_studio("pricing.html")
    if studio is not None:
        return studio
    return render_template("pricing.html", section="pricing")


@routes_bp.get("/workflows")
def workflows():
    studio = render_studio("workflows.html")
    if studio is not None:
        return studio
    abort(404)


@routes_bp.get("/api-docs")
def api_docs():
    studio = render_studio("api-docs.html")
    if studio is not None:
        return studio
    abort(404)


@routes_bp.route("/login", methods=["GET", "POST"])
def login():
    if current_user():
        return redirect(url_for("routes.dashboard"))
    error = None
    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        try:
            conn = get_db()
            row = query_one(conn, "SELECT * FROM users WHERE LOWER(email)=LOWER(?)", (email,))
        except Exception:
            current_app.logger.exception("Sign-in database lookup failed")
            return render_template(
                "login.html", error="Sign-in is temporarily unavailable. Please try again in a moment.",
                next=request.args.get("next", ""),
            ), 503
        valid = row is not None and check_password_hash(row["password_hash"], password)
        if valid and current_app.config["FILEORA_ENV"] in PRODUCTION_ENVIRONMENTS and is_legacy_demo_account(row):
            valid = False
            current_app.logger.warning("Blocked sign-in for an unchanged legacy demo account in production.")
        if not valid:
            error = "Incorrect email or password."
            log_event(conn, "login_failed", f"Failed sign-in for {email or 'unknown'}", None, request.remote_addr)
        else:
            conn.execute("UPDATE users SET last_login_at=? WHERE id=?", (utcnow(), row["id"]))
            log_event(conn, "login", "Signed in", row["id"], request.remote_addr)
            login_user(row["id"], row["role"])
            return redirect(_safe_next(request.form.get("next", ""), url_for("routes.dashboard")))
    return render_template("login.html", error=error, next=request.args.get("next", ""))


@routes_bp.route("/register", methods=["GET", "POST"])
def register():
    if current_user():
        return redirect(url_for("routes.dashboard"))
    error = None
    if request.method == "POST":
        name = request.form.get("name", "").strip()[:100]
        email = request.form.get("email", "").strip().lower()[:255]
        password = request.form.get("password", "")
        if len(name) < 2:
            error = "Please enter your name."
        elif "@" not in email or "." not in email:
            error = "Please enter a valid email address."
        elif len(password) < 8:
            error = "Your password must be at least 8 characters."
        else:
            try:
                conn = get_db()
                if query_one(conn, "SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)):
                    error = "An account with that email already exists."
                else:
                    user_id = new_id()
                    conn.execute(
                        "INSERT INTO users (id,name,email,password_hash,role,plan,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)",
                        (user_id, name, email, generate_password_hash(password), "user", "Free", utcnow(), utcnow()),
                    )
                    log_event(conn, "registered", "New account created", user_id, request.remote_addr)
                    login_user(user_id, "user")
                    return redirect(url_for("routes.dashboard"))
            except Exception:
                current_app.logger.exception("Registration database operation failed")
                return render_template(
                    "register.html",
                    error="Registration is temporarily unavailable. Please try again in a moment.",
                ), 503
    return render_template("register.html", error=error)


@routes_bp.post("/logout")
def logout():
    if current_user():
        log_event(get_db(), "logout", "Signed out", current_user()["id"], request.remote_addr)
    logout_user()
    return redirect(url_for("routes.home"))


@routes_bp.get("/dashboard")
@login_required
def dashboard():
    return render_template("dashboard.html", section="dashboard")


@routes_bp.get("/admin")
@admin_required
def admin():
    return render_template("admin.html", section="admin")


@routes_bp.get("/health")
def health():
    try:
        conn = get_db()
    except Exception:
        current_app.logger.exception("Health check could not reach the database")
        return jsonify({"ok": False, "service": "fileora", "database": "unavailable"}), 503
    for attempt in (1, 2):
        try:
            if is_postgres():
                conn.execute("SET LOCAL statement_timeout = 5000")
            # Also proves the application schema exists, not just that the server answers.
            query_one(conn, "SELECT COUNT(*) AS n FROM settings")
            return jsonify({"ok": True, "service": "fileora", "database": "ok"})
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            if attempt == 2:
                current_app.logger.exception("Health check database query failed")
                return jsonify({"ok": False, "service": "fileora", "database": "unavailable"}), 503
            try:
                conn = get_db()  # a broken connection is replaced by the pool
            except Exception:
                current_app.logger.exception("Health check could not reconnect")
                return jsonify({"ok": False, "service": "fileora", "database": "unavailable"}), 503
    return jsonify({"ok": False, "service": "fileora", "database": "unavailable"}), 503


@routes_bp.app_errorhandler(404)
def not_found(_error):
    return render_template("errors.html", code=404, message="We couldn't find that page or file."), 404


@routes_bp.app_errorhandler(500)
def server_error(_error):
    # Bypass Flask context processors: error rendering must never touch the database.
    template = current_app.jinja_env.get_template("errors_min.html")
    body = template.render(code=500, message="Something went wrong. Please try again.")
    return current_app.response_class(body, status=500, mimetype="text/html")
