"""Fileora application factory."""

from __future__ import annotations

import atexit
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path

from flask import Flask, render_template, request, session
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import generate_password_hash

from .config import Config, DevelopmentConfig, ProductionConfig
from .db import close_db, connect_db, init_db, init_pool, is_postgres, query_one
from .jobs import JobManager
from .security import csrf_token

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

    upload_root = Path(app.config.get("FILEORA_UPLOAD_ROOT") or (root / "instance" / "files"))
    app.config["UPLOAD_ROOT"] = str(upload_root)
    upload_root.mkdir(parents=True, exist_ok=True)

    if app.config.get("PROXY_COUNT", 0) > 0:
        count = int(app.config["PROXY_COUNT"])
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=count, x_proto=count, x_host=count, x_port=count)

    app.teardown_appcontext(close_db)

    @app.before_request
    def enforce_csrf() -> None:
        csrf_token()  # Ensure every session has a token for meta tags/forms.
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            supplied = request.headers.get("X-CSRF-Token") or request.form.get("csrf_token")
            expected = session.get("csrf_token")
            if not expected or supplied != expected:
                return render_template("errors.html", code=403, message="Your security token expired. Reload the page and try again."), 403
        return None

    @app.context_processor
    def inject_globals():
        from .security import current_user
        from .tools import CATEGORIES, TOOLS

        return {
            "current_user": current_user(),
            "csrf_token_value": csrf_token(),
            "all_tools": TOOLS,
            "all_categories": CATEGORIES,
        }

    @app.after_request
    def security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if production:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response

    from .api import api_bp
    from .jobs import jobs_bp
    from .routes import routes_bp

    app.register_blueprint(routes_bp)
    app.register_blueprint(api_bp, url_prefix="/api")
    app.register_blueprint(jobs_bp)

    if is_postgres(app):
        init_pool(app)
    else:
        app.config["DATABASE"] = str(root / "instance" / "fileora.db")

    with app.app_context():
        init_db()
        _seed(app)

    manager = JobManager(app)
    app.extensions["job_manager"] = manager
    manager.start()
    atexit.register(manager.stop)
    return app


def _seed(app: Flask) -> None:
    """Initialize default settings and (development only) demo accounts."""
    conn = connect_db()
    try:
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        for key, value in (("max_file_mb", "50"), ("retention_hours", "24"), ("require_login", "1")):
            conn.execute(
                "INSERT INTO settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO NOTHING",
                (key, value, now),
            )

        production = app.config["FILEORA_ENV"] in {"production", "staging", "prod"}
        if not production and query_one(conn, "SELECT COUNT(*) AS n FROM users")["n"] == 0:
            users = [
                (uuid.uuid4().hex, "Demo User", "demo@fileora.app", generate_password_hash("demo12345"), "user", "Free", now),
                (uuid.uuid4().hex, "Fileora Admin", "admin@fileora.app", generate_password_hash("admin12345"), "admin", "Team", now),
            ]
            conn.executemany(
                "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
                "VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                users,
            )
        elif production:
            email = app.config.get("FILEORA_ADMIN_EMAIL", "").strip().lower()
            password = app.config.get("FILEORA_ADMIN_PASSWORD", "")
            if email and len(password) >= 8:
                existing = query_one(conn, "SELECT id FROM users WHERE LOWER(email)=LOWER(?)", (email,))
                if existing is None:
                    conn.execute(
                        "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) "
                        "VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                        (uuid.uuid4().hex, "Fileora Admin", email, generate_password_hash(password), "admin", "Team", now),
                    )
                    logger.info("Production administrator account created from environment variables.")
            else:
                logger.warning("No FILEORA_ADMIN_EMAIL / FILEORA_ADMIN_PASSWORD set; create an administrator manually before first login.")
        conn.commit()
    finally:
        conn.close()
