"""Fileora application factory."""

from __future__ import annotations

import atexit
from pathlib import Path

from flask import Flask, g, render_template, request, session
from werkzeug.security import generate_password_hash

from .config import Config
from .db import close_db, connect_db, init_db, query_one
from .jobs import JobManager
from .security import csrf_token


def create_app(config_object=Config) -> Flask:
    root = Path(__file__).resolve().parent.parent
    app = Flask(
        __name__,
        instance_path=str(root / "instance"),
        template_folder="templates",
        static_folder="static",
    )
    app.config.from_object(config_object)
    (root / "instance").mkdir(parents=True, exist_ok=True)
    app.config["DATABASE"] = str(root / "instance" / "fileora.db")
    app.config["UPLOAD_ROOT"] = str(root / "instance" / "files")
    Path(app.config["UPLOAD_ROOT"]).mkdir(parents=True, exist_ok=True)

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
        return response

    from .api import api_bp
    from .jobs import jobs_bp
    from .routes import routes_bp

    app.register_blueprint(routes_bp)
    app.register_blueprint(api_bp, url_prefix="/api")
    app.register_blueprint(jobs_bp)

    with app.app_context():
        init_db()
        _seed(app)

    manager = JobManager(app)
    app.extensions["job_manager"] = manager
    manager.start()
    atexit.register(manager.stop)
    return app


def _seed(app: Flask) -> None:
    """Create predictable demo accounts so the app is usable immediately."""
    conn = connect_db()
    try:
        if query_one(conn, "SELECT COUNT(*) AS n FROM users")["n"]:
            return
        now = __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat()
        import uuid

        users = [
            (uuid.uuid4().hex, "Demo User", "demo@fileora.app", generate_password_hash("demo12345"), "user", "Free", now),
            (uuid.uuid4().hex, "Fileora Admin", "admin@fileora.app", generate_password_hash("admin12345"), "admin", "Team", now),
        ]
        conn.executemany(
            "INSERT INTO users (id,name,email,password_hash,role,plan,created_at) VALUES (?,?,?,?,?,?,?)",
            users,
        )
        conn.executemany(
            "INSERT INTO settings (key,value,updated_at) VALUES (?,?,?)",
            [
                ("max_file_mb", "50", now),
                ("retention_hours", "24", now),
                ("require_login", "1", now),
            ],
        )
        conn.commit()
    finally:
        conn.close()
