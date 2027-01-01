"""File to PDF application factory."""

from __future__ import annotations

import atexit
import gzip
import logging

try:  # Optional: Brotli is preferred when the client accepts it; gzip is the fallback.
    import brotli as _brotli
except Exception:  # pragma: no cover - depends on optional wheel availability
    _brotli = None
import secrets
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from flask import Flask, g, jsonify, redirect, render_template, request, session, url_for
from werkzeug.middleware.proxy_fix import ProxyFix

from .client_ip import verify_signed_client_ip
from .config import Config, DevelopmentConfig, ProductionConfig
from .db import close_db, connect_db, init_db, init_pool, is_postgres, query_one
from .demo import DEMO_ACCOUNTS
from .jobs import JobManager
from .logging_config import (
    REQUEST_ID_HEADER,
    configure_logging,
    current_log_user_id,
    current_request_id,
    reset_request_context,
    resolve_request_id,
    set_request_context,
    set_request_user_id,
)
from .metrics import record_request as record_request_metrics
from .rate_limit import retry_after_for
from .security import bearer_token, check_stored_password, csrf_token, hash_password, native_bearer_api_path
from .tracing import configure_tracing, end_request_trace, finish_request_span, start_request_span

logger = logging.getLogger(__name__)
DEV_SECRET = "fileora-dev-secret-change-me"


def create_app(config_object=None) -> Flask:
    root = Path(__file__).resolve().parent.parent
    if config_object is None:
        env = Config.FILEORA_ENV
        config_object = ProductionConfig if env in {"production", "staging", "prod"} else DevelopmentConfig

    app = Flask(
        __name__,
        instance_path=str(root / "instance"),
        template_folder="templates",
        static_folder="static",
    )
    app.config.from_object(config_object)
    (root / "instance").mkdir(parents=True, exist_ok=True)

    production = app.config["FILEORA_ENV"] in {"production", "staging", "prod"}
    if production:
        secret = app.config.get("SECRET_KEY", "")
        if not secret or secret == DEV_SECRET or len(secret) < 32:
            raise RuntimeError("FILEORA_SECRET_KEY must be set to a unique value of at least 32 characters in production.")
        if not app.config.get("DATABASE_URL"):
            raise RuntimeError("DATABASE_URL must be configured for PostgreSQL in production.")

    configure_logging(app)
    configure_tracing(app)
    access_logger = logging.getLogger("fileora.access")

    upload_root = Path(app.config.get("FILEORA_UPLOAD_ROOT") or (root / "instance" / "files"))
    app.config["UPLOAD_ROOT"] = str(upload_root)
    upload_root.mkdir(parents=True, exist_ok=True)

    if app.config.get("PROXY_COUNT", 0) > 0:
        count = int(app.config["PROXY_COUNT"])
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=count, x_proto=count, x_host=count, x_port=count)

    app.teardown_appcontext(close_db)

    @app.before_request
    def assign_request_id():
        """Correlate every request with a validated or generated ID."""
        request_id = resolve_request_id(request.headers.get(REQUEST_ID_HEADER))
        g._request_id = request_id
        g._request_started = time.perf_counter()
        g._request_initial_uid = session.get("uid")
        set_request_context(request_id, None)
        return None

    @app.before_request
    def start_request_trace():
        start_request_span(app)
        return None

    @app.teardown_request
    def clear_request_logging_context(error):
        end_request_trace(error)
        reset_request_context()

    @app.before_request
    def trust_cloudflare_client_ip():
        """Use the Worker's signed client IP only after HMAC verification.

        Runs before rate limiting and CSRF/session handling so per-IP limits,
        security events, and audit logs all see the real visitor when the
        request arrived through the approved Cloudflare Worker.
        """
        secret = str(app.config.get("CLOUDFLARE_PROXY_SECRET") or "")
        if not secret:
            return None
        verified_ip = verify_signed_client_ip(
            request.headers,
            secret,
            max_age=int(app.config.get("CLOUDFLARE_CLIENT_IP_MAX_AGE_SECONDS", 120)),
        )
        if verified_ip:
            request.environ["REMOTE_ADDR"] = verified_ip
            # Flask's request may already have cached remote_addr, so update
            # the request attribute as well as the WSGI environ.
            request.remote_addr = verified_ip
        return None

    @app.before_request
    def apply_abuse_limits():
        """Per-IP request ceilings with bounded memory; static files are exempt."""
        path = request.path or "/"
        if path == "/health":
            return None
        # Existing regression tests stay fast unless they opt in explicitly.
        if app.config.get("TESTING") and not app.config.get("FORCE_RATE_LIMITS"):
            return None
        ip = request.remote_addr or "unknown"
        if request.endpoint == "static" or path.startswith("/static/"):
            limit = int(app.config.get("STATIC_RATE_LIMIT", 3000))
            window = int(app.config.get("STATIC_RATE_WINDOW", 60))
            scope = "static"
        elif path.startswith("/api/"):
            limit = int(app.config.get("API_RATE_LIMIT", 300))
            window = int(app.config.get("API_RATE_WINDOW", 60))
            scope = "api"
        else:
            limit = int(app.config.get("PAGE_RATE_LIMIT", 600))
            window = int(app.config.get("PAGE_RATE_WINDOW", 60))
            scope = "page"
        retry = retry_after_for(scope, ip, limit, window)
        if retry is None:
            return None
        if path.startswith("/api/"):
            response = jsonify({"error": "Too many requests. Please slow down and try again shortly."})
        else:
            template = app.jinja_env.get_template("errors_min.html")
            body = template.render(code=429, message="Too many requests. Please slow down and try again shortly.")
            response = app.response_class(body, status=429, mimetype="text/html")
        response.status_code = 429
        response.headers["Retry-After"] = str(retry)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.before_request
    def guard_studio_static_pages():
        """Apply the guest tool allowlist even to direct links to exported HTML."""
        prefix = "/static/studio_app/"
        path = request.path or ""
        if not (path.startswith(prefix) and path.endswith(".html")):
            return None
        relative = path[len(prefix):-5]
        nested = relative.startswith("tools/")
        tool_id = relative[6:] if nested else relative
        if not tool_id or "/" in tool_id or any(not (char.isalnum() or char == "-") for char in tool_id):
            return None
        from .security import current_user
        from .tools import GUEST_TOOL_IDS
        from .routes import STUDIO_EXPORT, SAFE_TOOL_ID

        # Only exported tool pages are gated; static marketing/legal pages stay public.
        non_tool_pages = {
            "index", "tools", "pricing", "billing", "contact", "terms",
            "refunds-cancellations", "workflows", "api-docs", "404", "_not-found",
        }
        if tool_id in non_tool_pages or not SAFE_TOOL_ID.fullmatch(tool_id):
            return None
        candidate = (STUDIO_EXPORT / "tools" / f"{tool_id}.html") if nested else (STUDIO_EXPORT / f"{tool_id}.html")
        if not candidate.is_file():
            return None
        if tool_id in GUEST_TOOL_IDS:
            return None
        # Missing/invalid session cookies cannot be signed in; skip the DB lookup.
        if not session.get("uid") or current_user() is None:
            target = f"/tools/{tool_id}" if nested else f"/{tool_id}"
            return redirect(url_for("routes.login", next=target, locked="1"))
        return None

    @app.before_request
    def enforce_csrf() -> None:
        if request.path.startswith("/api/v1/"):
            # Developer API calls authenticate with a non-ambient API key Bearer
            # token, never a cookie session, so there is no CSRF surface.
            return None
        if request.path.startswith("/api/mobile/"):
            # Mobile requests authenticate with Bearer/refresh tokens, never a
            # cookie, so there is no CSRF surface. The website's CSRF check is
            # unchanged for every other path.
            return None
        if (
            native_bearer_api_path(request.path or "")
            and not session.get("uid")
            and bearer_token()
        ):
            # Native app server-job/billing calls use a non-ambient Bearer
            # token and send no session cookie, so there is no cookie-CSRF
            # surface. Invalid tokens still reach login_required and get 401.
            return None
        if request.endpoint == "static" or request.path.startswith("/static/"):
            return None
        csrf_token()  # Ensure every session has a token for meta tags/forms.
        if request.endpoint == "api.billing_webhook":
            return None  # Billing providers authenticate with their own signatures.
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            origin = request.headers.get("Origin")
            if origin:
                normalized_origin = origin.strip().rstrip("/")
                expected_origins = {request.host_url.rstrip("/")}
                public_base_url = str(app.config.get("PUBLIC_BASE_URL") or "").strip().rstrip("/")
                if public_base_url.startswith(("https://", "http://")):
                    expected_origins.add(public_base_url)
                # Reset pages intentionally send Referrer-Policy: no-referrer.
                # Browsers serialize Origin as "null" for form submissions from
                # such pages, even same-origin ones. The session-bound CSRF
                # token below is still required for these form posts.
                null_reset_form_origin = (
                    normalized_origin == "null"
                    and request.endpoint
                    in {"password_reset.forgot_password", "password_reset.verify_reset"}
                    and request.mimetype
                    in {"application/x-www-form-urlencoded", "multipart/form-data"}
                )
                if normalized_origin not in expected_origins and not null_reset_form_origin:
                    return render_template(
                        "errors_min.html", code=403, message="That request came from an unexpected origin."
                    ), 403
            supplied = request.headers.get("X-CSRF-Token") or request.form.get("csrf_token") or ""
            expected = session.get("csrf_token") or ""
            if not expected or not supplied or not secrets.compare_digest(str(supplied), str(expected)):
                return render_template(
                    "errors_min.html", code=403, message="Your security token expired. Reload the page and try again."
                ), 403
        return None

    allowed_origins = {
        str(origin).strip().rstrip("/")
        for origin in app.config.get("CORS_ALLOWED_ORIGINS", ())
        if str(origin).strip()
    }

    def is_api_path() -> bool:
        return request.path == "/api" or request.path.startswith("/api/")

    def is_mobile_path() -> bool:
        return request.path == "/api/mobile" or request.path.startswith("/api/mobile/")

    @app.before_request
    def api_cors():
        """Exact-origin CORS for API routes; no wildcard, no credentials.

        Mobile auth keeps rejecting unknown origins on every request. Other
        API routes reject unknown origins on preflight and simply omit the
        CORS header on normal responses, so the browser blocks cross-origin
        reads while webhooks and server-to-server calls without Origin keep
        working unchanged.
        """
        if not is_api_path():
            return None
        origin = request.headers.get("Origin")
        if origin and origin not in allowed_origins:
            if is_mobile_path() or request.method == "OPTIONS":
                return jsonify({"error": "Origin not allowed."}), 403
            return None
        if request.method == "OPTIONS":
            response = app.response_class(status=204)
            if origin:
                response.headers["Access-Control-Allow-Origin"] = origin
                response.headers["Access-Control-Allow-Methods"] = (
                    "GET, POST, PUT, PATCH, DELETE, OPTIONS"
                )
                response.headers["Access-Control-Allow-Headers"] = (
                    "Authorization, Content-Type, X-CSRF-Token"
                )
                response.headers["Access-Control-Max-Age"] = "600"
                response.headers["Vary"] = "Origin"
            return response
        return None

    @app.context_processor
    def inject_globals():
        from .ads import ad_context
        from .security import current_user
        from .tools import CATEGORIES, TOOLS

        user = current_user()
        ads = ad_context(user)
        return {
            "current_user": user,
            "csrf_token_value": csrf_token(),
            "all_tools": TOOLS,
            "all_categories": CATEGORIES,
            "ad_free": ads["ad_free"],
            "show_ads": ads["show_ads"],
            "adsense_client": ads["adsense_client"],
            "adsense_src": ads["adsense_src"],
        }

    @app.after_request
    def attach_request_id(response):
        request_id = getattr(g, "_request_id", None) or current_request_id()
        if request_id:
            response.headers.setdefault(REQUEST_ID_HEADER, request_id)
        return response

    @app.after_request
    def security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if (
            request.path == "/api"
            or request.path.startswith("/api/")
            or request.path in {
                "/login", "/register", "/auth/google", "/dashboard", "/admin", "/health",
                "/forgot-password", "/forgot-password/verify",
            }
        ):
            response.headers.setdefault("Cache-Control", "no-store")
        if production:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response

    @app.after_request
    def api_cors_headers(response):
        if is_api_path():
            origin = request.headers.get("Origin")
            if origin in allowed_origins:
                response.headers["Access-Control-Allow-Origin"] = origin
                vary = [part.strip() for part in response.headers.get("Vary", "").split(",")]
                if "Origin" not in vary:
                    response.headers.add("Vary", "Origin")
                # Deliberately no Access-Control-Allow-Credentials: bearer
                # tokens are explicit and website cookies stay same-origin.
        return response

    compressible = {
        "text/html", "text/css", "text/plain", "application/javascript", "text/javascript",
        "application/json", "image/svg+xml", "application/xml",
    }

    @app.after_request
    def compress_response(response):
        """Compress text assets with Brotli, falling back to gzip.

        Brotli is used only when the optional ``brotli`` package is installed
        and the client explicitly accepts ``br``. Every compressible response
        carries ``Vary: Accept-Encoding`` so shared caches never mix encodings.
        """
        if response.status_code not in {200, 404} or response.headers.get("Content-Encoding"):
            return response
        if response.mimetype not in compressible:
            return response
        vary = [part.strip() for part in response.headers.get("Vary", "").split(",") if part.strip()]
        if "Accept-Encoding" not in vary:
            vary.append("Accept-Encoding")
            response.headers["Vary"] = ", ".join(vary)
        accept_encodings = request.accept_encodings

        def _accepts(token: str) -> bool:
            # A listed encoding with q=0 is explicitly refused.
            try:
                return float(accept_encodings[token] or 0) > 0
            except Exception:
                return False

        wants_brotli = (
            _brotli is not None
            and bool(app.config.get("COMPRESSION_BROTLI", True))
            and _accepts("br")
        )
        wants_gzip = _accepts("gzip")
        if not wants_brotli and not wants_gzip:
            return response
        if response.direct_passthrough:
            response.direct_passthrough = False
        try:
            data = response.get_data()
        except Exception:
            return response
        if len(data) < 700:
            return response
        encoding = "gzip"
        compressed = b""
        if wants_brotli:
            try:
                compressed = _brotli.compress(data, quality=4)
                encoding = "br"
            except Exception:
                compressed = b""
        if (not compressed or len(compressed) >= len(data)) and wants_gzip:
            candidate = gzip.compress(data, 6)
            if len(candidate) < len(data) and (not compressed or len(candidate) < len(compressed)):
                compressed = candidate
                encoding = "gzip"
        if not compressed or len(compressed) >= len(data):
            return response
        response.set_data(compressed)
        response.headers["Content-Encoding"] = encoding
        response.headers["Content-Length"] = str(len(compressed))
        return response

    @app.after_request
    def finish_request_trace(response):
        finish_request_span(response, user_id=current_log_user_id())
        return response

    @app.after_request
    def log_request(response):
        """Emit one structured access log per non-static request."""
        path = request.path or "/"
        if request.endpoint == "static" or path.startswith("/static/"):
            return response
        started = getattr(g, "_request_started", None)
        duration_ms = round((time.perf_counter() - started) * 1000, 2) if started is not None else None
        user = getattr(g, "_current_user", None) or getattr(g, "_mobile_user", None)
        uid = user.get("id") if isinstance(user, dict) else None
        uid = (
            uid
            or session.get("uid")
            or getattr(g, "_request_initial_uid", None)
            or current_log_user_id()
        )
        set_request_user_id(str(uid) if uid else None)
        http = {
            "method": request.method,
            "path": path[:300],
            "status": int(response.status_code),
            "duration_ms": duration_ms,
        }
        access_logger.log(
            logging.ERROR if response.status_code >= 500 else logging.INFO,
            "request completed",
            extra={"http": http},
        )
        if path not in {"/health", "/metrics"}:
            try:
                route_rule = request.url_rule.rule if request.url_rule is not None else (
                    request.endpoint or "unmatched"
                )
                record_request_metrics(
                    method=request.method,
                    route=route_rule,
                    status=int(response.status_code),
                    duration_ms=duration_ms or 0.0,
                    config=app.config,
                )
            except Exception:
                logger.exception("Could not record request metrics")
        return response

    from .api import api_bp
    from .developer import developer_bp
    from .jobs import jobs_bp
    from .mobile_auth import mobile_bp
    from .password_reset import password_reset_bp
    from .routes import routes_bp

    app.register_blueprint(routes_bp)
    app.register_blueprint(password_reset_bp)
    app.register_blueprint(api_bp, url_prefix="/api")
    app.register_blueprint(developer_bp, url_prefix="/api")
    app.register_blueprint(jobs_bp)
    app.register_blueprint(mobile_bp, url_prefix="/api/mobile")

    @app.errorhandler(413)
    def request_too_large(_error):
        if request.path.startswith("/api/"):
            return jsonify({"error": "The upload is too large for this server."}), 413
        body = app.jinja_env.get_template("errors_min.html").render(
            code=413, message="That upload is too large."
        )
        return app.response_class(body, status=413, mimetype="text/html")

    @app.errorhandler(429)
    def too_many_requests(_error):
        if request.path.startswith("/api/"):
            return jsonify({"error": "Too many requests. Please slow down and try again shortly."}), 429
        body = app.jinja_env.get_template("errors_min.html").render(
            code=429, message="Too many requests. Please slow down and try again shortly."
        )
        return app.response_class(body, status=429, mimetype="text/html")

    if is_postgres(app):
        init_pool(app)
    else:
        app.config.setdefault("DATABASE", str(root / "instance" / "fileora.db"))

    app.extensions["db_initialized"] = False
    with app.app_context():
        initialize_database(app)

    manager = JobManager(app)
    app.extensions["job_manager"] = manager
    manager.start()
    atexit.register(manager.stop)
    return app


def initialize_database(app: Flask) -> bool:
    """Create the schema and seed accounts, degrading gracefully if the DB is down."""
    try:
        init_db()
        _seed(app)
    except Exception:
        app.logger.exception("Database initialization failed; serving in degraded mode and retrying")
        app.extensions["db_initialized"] = False
        return False
    app.extensions["db_initialized"] = True
    return True


def _seed(app: Flask) -> None:
    """Initialize default settings and seed accounts appropriate to the environment."""
    conn = connect_db()
    try:
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        for key, value in (("max_file_mb", "50"), ("retention_hours", "24"), ("require_login", "1")):
            conn.execute(
                "INSERT INTO settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO NOTHING",
                (key, value, now),
            )

        production = app.config["FILEORA_ENV"] in {"production", "staging", "prod"}
        if production:
            _bootstrap_admin(app, conn, now)
        elif query_one(conn, "SELECT COUNT(*) AS n FROM users")["n"] == 0:
            users = [
                (uuid.uuid4().hex, name, email, hash_password(password), role, plan, now)
                for name, email, password, role, plan in DEMO_ACCOUNTS
            ]
            conn.executemany(
                "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
                "VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                users,
            )
        conn.commit()
    finally:
        conn.close()


def _bootstrap_admin(app: Flask, conn, now: str) -> None:
    """Create or explicitly synchronize the production administrator account.

    Never logs the email, password, hash or connection details. An existing
    account is only modified when FILEORA_ADMIN_SYNC is explicitly enabled, so
    passwords are never rotated silently.
    """
    email = (app.config.get("FILEORA_ADMIN_EMAIL") or "").strip().lower()
    password = app.config.get("FILEORA_ADMIN_PASSWORD") or ""
    if not email:
        logger.warning("FILEORA_ADMIN_EMAIL is not set; no production administrator was bootstrapped.")
        return
    if len(password) < 8:
        logger.warning("FILEORA_ADMIN_PASSWORD is missing or shorter than 8 characters; administrator bootstrap skipped.")
        return

    row = query_one(
        conn,
        "SELECT id,role,password_hash FROM users WHERE LOWER(email)=LOWER(?)",
        (email,),
    )
    if row is None:
        conn.execute(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
            "VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
            (uuid.uuid4().hex, "File to PDF Admin", email, hash_password(password), "admin", "Team", now),
        )
        logger.info("Production administrator account created from environment variables.")
        return

    if app.config.get("FILEORA_ADMIN_SYNC"):
        password_matches = check_stored_password(row["password_hash"], password)
        if not password_matches or row["role"] != "admin":
            conn.execute(
                "UPDATE users SET role='admin', password_hash=? WHERE id=?",
                (hash_password(password), row["id"]),
            )
            logger.info("Production administrator credentials synchronized from environment variables.")
        return

    if row["role"] != "admin":
        logger.warning("The configured administrator email belongs to a non-admin account; run scripts/manage_admin.py promote.")
    elif not check_stored_password(row["password_hash"], password):
        logger.warning(
            "An administrator exists for the configured email but its password differs from FILEORA_ADMIN_PASSWORD; "
            "set FILEORA_ADMIN_SYNC=1 or run scripts/manage_admin.py set-password."
        )
