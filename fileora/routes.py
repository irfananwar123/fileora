from __future__ import annotations

import re
import secrets
from pathlib import Path
from urllib.parse import urlparse

from flask import Blueprint, Response, abort, current_app, flash, jsonify, redirect, render_template, request, send_from_directory, session, url_for

from .db import get_db, is_postgres, log_event, query_one, utcnow
from .demo import is_legacy_demo_account
from .google_auth import (
    GoogleAuthFailure,
    resolve_google_user,
    verify_google_credential,
)
from .metrics import prometheus_metrics_text
from .rate_limit import clear_scope_key, retry_after_for, sleep_auth_delay
from .security import (
    admin_required,
    csrf_token,
    current_user,
    hash_password,
    login_required,
    login_user,
    logout_user,
    new_id,
    normalize_email,
    upgrade_password_hash,
    valid_email,
    validate_password,
    verify_password,
)
from .tools import (
    CATEGORIES,
    GUEST_TOOL_IDS,
    POPULAR_TOOLS,
    TOOL_MAP,
    TOOLS,
    is_guest_tool,
)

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



def _google_page_context() -> dict:
    """Public Google configuration plus a session-bound nonce for ID tokens."""
    client_id = str(current_app.config.get("GOOGLE_CLIENT_ID") or "").strip()
    nonce = ""
    if client_id:
        nonce = str(session.get("google_nonce") or "")
        if not nonce:
            nonce = secrets.token_urlsafe(24)
            session["google_nonce"] = nonce
    return {"google_client_id": client_id, "google_nonce": nonce}


def _safe_next(value: str, default: str) -> str:
    if not value or "\\" in value or any(ord(char) < 32 for char in value):
        return default
    parsed = urlparse(value)
    if parsed.scheme or parsed.netloc or not parsed.path.startswith("/") or parsed.path.startswith("//"):
        return default
    if not SAFE_TOOL_ID.fullmatch(parsed.path.lstrip("/").split("/", 1)[0] or "invalid"):
        return default
    return parsed.path + (f"?{parsed.query}" if parsed.query else "")


@routes_bp.get("/images/<path:filename>")
def studio_image(filename: str):
    """Serve Next export images (tool artwork) from the studio bundle root.

    The Next static export references public artwork with root-relative
    /images/... URLs, while Flask mounts the export under /static/studio_app.
    Expose only the exported image directory so tool illustrations resolve on
    Render as well as on Cloudflare Pages.
    """
    images_root = STUDIO_EXPORT / "images"
    if not images_root.is_dir():
        abort(404)
    return send_from_directory(images_root, filename, max_age=60 * 60 * 24 * 30)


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
    if not SAFE_TOOL_ID.fullmatch(tool_id):
        abort(404)
    studio_candidate = STUDIO_EXPORT / "tools" / f"{tool_id}.html"
    known = studio_candidate.is_file() or tool_id in TOOL_MAP
    if not known:
        abort(404)
    if current_user() is None and tool_id not in GUEST_TOOL_IDS:
        # Guests only get the starter allowlist. Everything else opens the
        # sign-in page and returns here after authentication.
        return redirect(
            url_for("routes.login", next=f"/tools/{tool_id}", locked="1")
        )
    studio = render_studio("tools", f"{tool_id}.html")
    if studio is not None:
        return studio
    tool = TOOL_MAP.get(tool_id)
    if tool is None:
        abort(404)
    related = [item for item in TOOLS if item["category"] == tool["category"] and item["id"] != tool["id"]][:4]
    return render_template("tool.html", tool=tool, related=related, section="tools")


# Root-level canonical tool URLs (Next static export writes <tool>.html at the
# export root and emits canonical links like https://filetopdf.in/merge-pdf).
@routes_bp.get("/<tool_id>")
def root_tool(tool_id: str):
    if not SAFE_TOOL_ID.fullmatch(tool_id):
        abort(404)
    studio_candidate = STUDIO_EXPORT / "tools" / f"{tool_id}.html"
    root_candidate = STUDIO_EXPORT / f"{tool_id}.html"
    known = studio_candidate.is_file() or root_candidate.is_file() or tool_id in TOOL_MAP
    if not known:
        abort(404)
    if current_user() is None and tool_id not in GUEST_TOOL_IDS:
        return redirect(
            url_for("routes.login", next=f"/{tool_id}", locked="1")
        )
    studio = render_studio("tools", f"{tool_id}.html") or render_studio(f"{tool_id}.html")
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


@routes_bp.get("/billing")
def billing_page():
    studio = render_studio("billing.html")
    if studio is not None:
        return studio
    return render_template("pricing.html", section="pricing")


@routes_bp.get("/brand/<path:filename>")
def brand_asset(filename: str):
    candidate = Path(__file__).resolve().parent.parent / "web" / "public" / "brand" / filename
    if not candidate.is_file():
        candidate = STUDIO_EXPORT / "brand" / filename
    if not candidate.is_file():
        abort(404)
    return send_from_directory(candidate.parent, candidate.name, max_age=3600)


@routes_bp.get("/manifest.json")
def manifest():
    candidate = STUDIO_EXPORT / "manifest.json"
    if not candidate.is_file():
        abort(404)
    return send_from_directory(STUDIO_EXPORT, "manifest.json", mimetype="application/manifest+json", max_age=3600)


@routes_bp.get("/robots.txt")
def robots_txt():
    candidate = STUDIO_EXPORT / "robots.txt"
    if not candidate.is_file():
        abort(404)
    return send_from_directory(STUDIO_EXPORT, "robots.txt", mimetype="text/plain", max_age=3600)


@routes_bp.get("/sitemap.xml")
def sitemap_xml():
    candidate = STUDIO_EXPORT / "sitemap.xml"
    if not candidate.is_file():
        abort(404)
    return send_from_directory(STUDIO_EXPORT, "sitemap.xml", mimetype="application/xml", max_age=3600)

@routes_bp.get("/verify/<hash_value>")
def verify_hash_page(hash_value: str):
    """Serve the static verify page; the client reads the hash from the URL."""
    candidate = STUDIO_EXPORT / "verify" / "_" / "index.html"
    if candidate.is_file():
        return send_from_directory(candidate.parent, candidate.name, max_age=300)
    return render_studio_index()



@routes_bp.get("/.well-known/apple-developer-merchantid-domain-association")
def apple_pay_association():
    candidate = STUDIO_EXPORT / ".well-known" / "apple-developer-merchantid-domain-association"
    if not candidate.is_file():
        abort(404)
    return send_from_directory(
        STUDIO_EXPORT / ".well-known",
        "apple-developer-merchantid-domain-association",
        mimetype="text/plain",
        max_age=3600,
    )


@routes_bp.get("/contact")
def contact():
    studio = render_studio("contact.html")
    if studio is not None:
        return studio
    return render_template("contact.html", section="contact")


@routes_bp.get("/terms")
def terms():
    studio = render_studio("terms.html")
    if studio is not None:
        return studio
    return render_template("terms.html", section="terms")


@routes_bp.get("/refunds-cancellations")
def refunds_cancellations():
    studio = render_studio("refunds-cancellations.html")
    if studio is not None:
        return studio
    return render_template("refunds-cancellations.html", section="refunds")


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
    next_value = request.values.get("next", "")
    if current_user():
        return redirect(_safe_next(next_value, url_for("routes.home")))
    error = None
    reset_done = request.args.get("reset") == "1"
    locked = request.args.get("locked") == "1" or request.form.get("locked") == "1"

    def render_login(status: int = 200, headers: dict | None = None):
        response = current_app.make_response(
            render_template(
                "login.html",
                error=error,
                next=next_value,
                locked=locked,
                reset_done=reset_done,
                **_google_page_context(),
            )
        )
        response.status_code = status
        for key, value in (headers or {}).items():
            response.headers[key] = value
        return response

    if request.method == "POST":
        email = normalize_email(request.form.get("email", ""))
        password = request.form.get("password", "")
        ip = request.remote_addr or "unknown"
        limit = int(current_app.config.get("AUTH_RATE_LIMIT", 10))
        window = int(current_app.config.get("AUTH_RATE_WINDOW", 300))
        retry = retry_after_for("web-login-ip", ip, limit, window)
        if retry is None:
            retry = retry_after_for("web-login", f"{ip}|{email}", limit, window)
        if retry is not None:
            error = "Too many sign-in attempts. Please wait a few minutes and try again."
            return render_login(429, {"Retry-After": str(retry)})
        try:
            conn = get_db()
            row = query_one(conn, "SELECT * FROM users WHERE LOWER(email)=LOWER(?)", (email,))
        except Exception:
            current_app.logger.exception("Sign-in database lookup failed")
            return render_template(
                "login.html", error="Sign-in is temporarily unavailable. Please try again in a moment.",
                next=next_value, locked=locked, reset_done=reset_done, **_google_page_context(),
            ), 503
        # Always run one password hash check: unknown emails take the same path.
        valid = verify_password(row, password)
        if valid and current_app.config["FILEORA_ENV"] in PRODUCTION_ENVIRONMENTS and is_legacy_demo_account(row):
            valid = False
            current_app.logger.warning("Blocked sign-in for an unchanged legacy demo account in production.")
        if not valid:
            error = "Incorrect email or password."
            try:
                log_event(conn, "login_failed", f"Failed sign-in for {email or 'unknown'}", None, request.remote_addr)
            except Exception:
                current_app.logger.exception("Could not log failed sign-in")
            sleep_auth_delay(current_app, 1)
            return render_login(401)
        # Reject banned accounts — they cannot log in under any circumstances.
        if row["is_banned"]:
            error = "This account has been banned and cannot sign in. Contact support if you believe this is in error."
            try:
                log_event(conn, "login_banned", f"Banned sign-in attempt for {email or 'unknown'}", row["id"], request.remote_addr)
            except Exception:
                current_app.logger.exception("Could not log banned sign-in attempt")
            return render_login(403)
        clear_scope_key("web-login", f"{ip}|{email}")
        try:
            upgrade_password_hash(conn, row["id"], row["password_hash"], password)
        except Exception:
            current_app.logger.exception("Could not upgrade the stored password hash")
        conn.execute("UPDATE users SET last_login_at=? WHERE id=?", (utcnow(), row["id"]))
        log_event(conn, "login", "Signed in", row["id"], request.remote_addr)
        remember_raw = request.form.get("remember")
        remember = True if remember_raw is None else remember_raw == "1"
        login_user(row["id"], row["role"], remember=remember)
        return redirect(_safe_next(request.form.get("next", ""), url_for("routes.home")))
    return render_login()


@routes_bp.route("/register", methods=["GET", "POST"])
def register():
    next_value = request.values.get("next", "")
    if current_user():
        return redirect(_safe_next(next_value, url_for("routes.home")))
    error = None
    if request.method == "POST":
        ip = request.remote_addr or "unknown"
        retry = retry_after_for(
            "web-register",
            ip,
            int(current_app.config.get("REGISTER_RATE_LIMIT", 5)),
            int(current_app.config.get("REGISTER_RATE_WINDOW", 3600)),
        )
        if retry is not None:
            response = current_app.make_response(
                render_template(
                    "register.html",
                    error="Too many accounts were created from this connection. Please try again later.",
                    next=next_value,
                    **_google_page_context(),
                )
            )
            response.status_code = 429
            response.headers["Retry-After"] = str(retry)
            return response
        name = request.form.get("name", "").strip()[:100]
        email = normalize_email(request.form.get("email", ""))
        password = request.form.get("password", "")
        if len(name) < 2:
            error = "Please enter your name."
        elif not valid_email(email):
            error = "Please enter a valid email address."
        else:
            password_error = validate_password(password, email)
            if password_error:
                error = password_error
            else:
                try:
                    conn = get_db()
                    if query_one(conn, "SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,)):
                        error = "An account with that email already exists."
                    else:
                        user_id = new_id()
                        conn.execute(
                            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at,last_login_at) VALUES (?,?,?,?,?,?,?,?)",
                            (user_id, name, email, hash_password(password), "user", "Free", utcnow(), utcnow()),
                        )
                        log_event(conn, "registered", "New account created", user_id, request.remote_addr)
                        login_user(user_id, "user")
                        return redirect(_safe_next(next_value, url_for("routes.home")))
                except Exception:
                    current_app.logger.exception("Registration database operation failed")
                    return render_template(
                        "register.html",
                        error="Registration is temporarily unavailable. Please try again in a moment.",
                        next=next_value,
                        **_google_page_context(),
                    ), 503
    return render_template(
        "register.html",
        error=error,
        next=next_value,
        **_google_page_context(),
    )


@routes_bp.post("/auth/google")
def google_auth():
    """Verify a Google ID token and create the normal website session."""
    if current_user():
        return jsonify({
            "ok": True,
            "redirect": _safe_next(
                str((request.get_json(silent=True) or {}).get("next", "")),
                url_for("routes.home"),
            ),
        })

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        payload = request.form

    ip = request.remote_addr or "unknown"
    limit = int(current_app.config.get("AUTH_RATE_LIMIT", 10))
    window = int(current_app.config.get("AUTH_RATE_WINDOW", 300))
    retry = retry_after_for("web-login-ip", ip, limit, window)
    if retry is not None:
        response = jsonify({
            "error": "Too many sign-in attempts. Please wait a few minutes and try again."
        })
        response.status_code = 429
        response.headers["Retry-After"] = str(retry)
        return response

    credential = str(payload.get("credential") or "")
    next_value = str(payload.get("next") or "")
    remember_value = payload.get("remember", True)
    if isinstance(remember_value, bool):
        remember = remember_value
    else:
        remember = str(remember_value).strip().lower() not in {
            "0", "false", "no", "off", ""
        }

    expected_nonce = str(session.get("google_nonce") or "")
    if not str(current_app.config.get("GOOGLE_CLIENT_ID") or "").strip():
        return jsonify({"error": "Google sign-in is not configured for this site."}), 503
    if not expected_nonce:
        return jsonify({
            "error": "Your sign-in session expired. Reload the page and try again."
        }), 400

    try:
        identity = verify_google_credential(
            credential,
            str(current_app.config.get("GOOGLE_CLIENT_ID") or ""),
            expected_nonce=expected_nonce,
        )
    except GoogleAuthFailure as exc:
        sleep_auth_delay(current_app, 1)
        return jsonify({"error": exc.message}), exc.status_code

    try:
        conn = get_db()
    except Exception:
        current_app.logger.exception("Google sign-in database connection failed")
        return jsonify({
            "error": "Sign-in is temporarily unavailable. Please try again in a moment."
        }), 503
    try:
        row, created = resolve_google_user(conn, identity)
    except GoogleAuthFailure as exc:
        try:
            log_event(
                conn,
                "login_failed",
                "Google sign-in blocked for an existing account",
                None,
                request.remote_addr,
            )
        except Exception:
            current_app.logger.exception("Could not log blocked Google sign-in")
        sleep_auth_delay(current_app, 1)
        return jsonify({"error": exc.message}), exc.status_code
    except Exception:
        current_app.logger.exception("Google sign-in database operation failed")
        return jsonify({
            "error": "Sign-in is temporarily unavailable. Please try again in a moment."
        }), 503

    if row["is_banned"]:
        try:
            log_event(
                conn,
                "login_banned",
                "Banned Google sign-in attempt",
                row["id"],
                request.remote_addr,
            )
        except Exception:
            current_app.logger.exception("Could not log banned Google sign-in attempt")
        sleep_auth_delay(current_app, 1)
        return jsonify({
            "error": "This account has been banned and cannot sign in. Contact support if you believe this is in error."
        }), 403
    if (
        current_app.config["FILEORA_ENV"] in PRODUCTION_ENVIRONMENTS
        and is_legacy_demo_account(row)
    ):
        sleep_auth_delay(current_app, 1)
        return jsonify({
            "error": "Google sign-in is not available for this account. Sign in with your password instead."
        }), 403

    try:
        conn.execute(
            "UPDATE users SET last_login_at=? WHERE id=?",
            (utcnow(), row["id"]),
        )
        log_event(
            conn,
            "registered" if created else "login",
            "New account created with Google" if created else "Signed in with Google",
            row["id"],
            request.remote_addr,
        )
    except Exception:
        current_app.logger.exception("Could not record Google sign-in")
        return jsonify({
            "error": "Sign-in is temporarily unavailable. Please try again in a moment."
        }), 503

    clear_scope_key("web-login", f"{ip}|{identity['email']}")
    login_user(row["id"], row["role"], remember=remember)
    return jsonify({
        "ok": True,
        "redirect": _safe_next(next_value, url_for("routes.home")),
    })


@routes_bp.post("/logout")
def logout():
    try:
        user = current_user()
        if user:
            log_event(get_db(), "logout", "Signed out", user["id"], request.remote_addr)
    except Exception:
        current_app.logger.exception("Could not record sign-out")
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


@routes_bp.get("/metrics")
def metrics():
    """Prometheus text metrics (optionally protected by FILEORA_METRICS_TOKEN)."""
    expected = str(current_app.config.get("METRICS_TOKEN") or "")
    if expected:
        supplied = request.headers.get("X-Metrics-Token", "")
        authorization = request.headers.get("Authorization", "")
        if not supplied and authorization.lower().startswith("bearer "):
            supplied = authorization[7:].strip()
        if not secrets.compare_digest(supplied, expected):
            response = Response("Metrics token required.\n", status=401, mimetype="text/plain")
            response.headers["WWW-Authenticate"] = 'Bearer realm="metrics"'
            return response
    response = Response(
        prometheus_metrics_text(current_app.config),
        content_type="text/plain; version=0.0.4; charset=utf-8",
    )
    response.headers["Cache-Control"] = "no-store"
    return response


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
