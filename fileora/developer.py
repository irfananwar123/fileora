"""Developer API-key studio and bearer-authenticated /api/v1 endpoints.

Website endpoints under /api/developer/* use the normal signed-in session and
CSRF protection. Public API endpoints under /api/v1/* authenticate only with a
scoped API key (Authorization: Bearer ftp_live_...). Only a SHA-256 digest of
each key is stored in PostgreSQL/SQLite.
"""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import time
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, g, jsonify, request

from .db import get_db, log_event, query_all, query_one, utcnow
from .entitlements import has_verified_paid_subscription, is_admin, resolve_effective_tier
from .jobs import create_job, download_job, get_job, purge_job
from .plans import has_feature_access, required_tier_for_tool
from .rate_limit import retry_after_for
from .security import current_user, login_required, new_id
from .tools import TOOL_MAP, public_tools

developer_bp = Blueprint("developer", __name__)

ALLOWED_SCOPES = ("jobs:read", "jobs:write", "files:purge")
DEFAULT_SCOPES = list(ALLOWED_SCOPES)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _scope_list(raw) -> list[str]:
    if isinstance(raw, str):
        trimmed = raw.strip()
        if not trimmed:
            return []
        if trimmed.startswith("["):
            try:
                parsed = json.loads(trimmed)
            except ValueError:
                return []
            if isinstance(parsed, list):
                return [str(item) for item in parsed if str(item) in ALLOWED_SCOPES]
            return []
        return [item.strip() for item in trimmed.split(",") if item.strip() in ALLOWED_SCOPES]
    if isinstance(raw, (list, tuple, set)):
        return [str(item) for item in raw if str(item) in ALLOWED_SCOPES]
    return []


def _key_public(row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "prefix": row["prefix"],
        "scopes": _scope_list(row["scopes"]),
        "created_at": row["created_at"],
        "last_used_at": row["last_used_at"],
        "expires_at": row["expires_at"],
        "revoked_at": row["revoked_at"],
        "revoked_reason": row["revoked_reason"],
        "active": not row["revoked_at"] and not _is_expired(row["expires_at"]),
    }


def _is_expired(value: str | None) -> bool:
    if not value:
        return False
    try:
        moment = datetime.fromisoformat(str(value))
    except ValueError:
        return True
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment <= datetime.now(timezone.utc)


def _developer_access_error(user, *, message: str | None = None):
    required = required_tier_for_tool("developer-api")
    tier = resolve_effective_tier(user, current_app)
    if has_feature_access(tier, required):
        return None
    return jsonify({
        "error": message or (
            "The Developer API requires an active, verified "
            f"{required.replace('_', ' ').title()} subscription."
        ),
        "requiredTier": required,
        "planTier": tier,
    }), 403


def _require_developer_plan(user):
    # The API-key surface is never available merely because general plan
    # enforcement is relaxed; it always needs a verified PRO subscription.
    return _developer_access_error(user)


@developer_bp.get("/developer/keys")
@login_required
def list_api_keys():
    user = current_user()
    denied = _require_developer_plan(user)
    if denied:
        return denied
    conn = get_db()
    rows = query_all(conn, "SELECT * FROM api_keys WHERE user_id=? ORDER BY created_at DESC", (user["id"],))
    return jsonify({
        "keys": [_key_public(row) for row in rows],
        "scopes": list(ALLOWED_SCOPES),
        "endpoints": [
            {"method": "GET", "path": "/api/v1/tools", "scope": "jobs:read", "description": "List tools and their option schema."},
            {"method": "POST", "path": "/api/v1/jobs", "scope": "jobs:write", "description": "Create a job with tool_id, options JSON and multipart files."},
            {"method": "GET", "path": "/api/v1/jobs/{id}", "scope": "jobs:read", "description": "Read job status, progress and expiry."},
            {"method": "GET", "path": "/api/v1/jobs/{id}/download", "scope": "jobs:read", "description": "Download a completed output."},
            {"method": "POST", "path": "/api/v1/jobs/{id}/purge", "scope": "files:purge", "description": "Immediately delete the job's server files."},
        ],
        "rateLimit": {
            "limit": int(current_app.config.get("API_KEY_RATE_LIMIT", 120)),
            "windowSeconds": int(current_app.config.get("API_KEY_RATE_WINDOW", 60)),
            "backend": "redis" if _redis_configured() else "in-process",
        },
    })


@developer_bp.post("/developer/keys")
@login_required
def create_api_key():
    user = current_user()
    denied = _require_developer_plan(user)
    if denied:
        return denied
    body = request.get_json(silent=True) or request.form or {}
    name = str(body.get("name") or "").strip()[:80]
    if not name:
        return jsonify({"error": "Give the API key a short name so you can recognise it later."}), 400
    raw_scopes = body.get("scopes")
    scopes = _scope_list(raw_scopes) if raw_scopes is not None else list(DEFAULT_SCOPES)
    if not scopes:
        return jsonify({"error": "Select at least one scope: jobs:read, jobs:write or files:purge."}), 400
    raw_days = body.get("expires_in_days")
    expires_at = None
    if raw_days not in (None, "", "never", "0", 0):
        try:
            days = int(raw_days)
        except (TypeError, ValueError):
            return jsonify({"error": "Expiry must be a number of days between 1 and 3650."}), 400
        if days < 1 or days > 3650:
            return jsonify({"error": "Expiry must be a number of days between 1 and 3650."}), 400
        expires_at = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()
    conn = get_db()
    existing = query_all(conn, "SELECT expires_at, revoked_at FROM api_keys WHERE user_id=?", (user["id"],))
    active_count = sum(1 for row in existing if not row["revoked_at"] and not _is_expired(row["expires_at"]))
    if active_count >= 20:
        return jsonify({"error": "You already have 20 active API keys. Revoke an old key before creating another."}), 400
    key_id = new_id()
    raw_key = "ftp_live_" + secrets.token_urlsafe(32)
    key_hash = hashlib.sha256(raw_key.encode("utf-8")).hexdigest()
    prefix = raw_key[:16]
    conn.execute(
        """INSERT INTO api_keys (id,user_id,name,prefix,key_hash,scopes,created_at,expires_at)
           VALUES (?,?,?,?,?,?,?,?)""",
        (key_id, user["id"], name, prefix, key_hash, json.dumps(scopes), utcnow(), expires_at),
    )
    conn.commit()
    log_event(conn, "api_key_created", f"Created API key {name} ({prefix}...)", user["id"], request.remote_addr)
    row = query_one(conn, "SELECT * FROM api_keys WHERE id=?", (key_id,))
    payload = _key_public(row)
    payload["secret"] = raw_key
    payload["warning"] = "Copy this key now. It is shown once and cannot be recovered later."
    return jsonify({"key": payload}), 201


@developer_bp.delete("/developer/keys/<key_id>")
@developer_bp.post("/developer/keys/<key_id>/revoke")
@login_required
def revoke_api_key(key_id: str):
    user = current_user()
    denied = _require_developer_plan(user)
    if denied:
        return denied
    conn = get_db()
    row = query_one(conn, "SELECT * FROM api_keys WHERE id=? AND user_id=?", (key_id, user["id"]))
    if row is None:
        return jsonify({"error": "API key not found."}), 404
    if not row["revoked_at"]:
        conn.execute(
            "UPDATE api_keys SET revoked_at=?, revoked_reason=? WHERE id=? AND user_id=?",
            (utcnow(), "Revoked in API-key studio", key_id, user["id"]),
        )
        conn.commit()
        log_event(conn, "api_key_revoked", f"Revoked API key {row['name']} ({row['prefix']}...)", user["id"], request.remote_addr)
    return jsonify({"revoked": True, "id": key_id})


@developer_bp.post("/developer/keys/<key_id>/rotate")
@login_required
def rotate_api_key(key_id: str):
    user = current_user()
    denied = _require_developer_plan(user)
    if denied:
        return denied
    conn = get_db()
    row = query_one(conn, "SELECT * FROM api_keys WHERE id=? AND user_id=?", (key_id, user["id"]))
    if row is None:
        return jsonify({"error": "API key not found."}), 404
    new_key_id = new_id()
    raw_key = "ftp_live_" + secrets.token_urlsafe(32)
    conn.execute(
        "UPDATE api_keys SET revoked_at=?, revoked_reason=? WHERE id=? AND revoked_at IS NULL",
        (utcnow(), "Rotated", key_id),
    )
    conn.execute(
        """INSERT INTO api_keys (id,user_id,name,prefix,key_hash,scopes,created_at,expires_at)
           VALUES (?,?,?,?,?,?,?,?)""",
        (
            new_key_id, user["id"], row["name"], raw_key[:16],
            hashlib.sha256(raw_key.encode("utf-8")).hexdigest(),
            row["scopes"], utcnow(), row["expires_at"],
        ),
    )
    conn.commit()
    log_event(conn, "api_key_rotated", f"Rotated API key {row['name']} ({row['prefix']}...)", user["id"], request.remote_addr)
    created = query_one(conn, "SELECT * FROM api_keys WHERE id=?", (new_key_id,))
    payload = _key_public(created)
    payload["secret"] = raw_key
    payload["warning"] = "The old key was revoked. Copy this replacement now; it is shown once."
    return jsonify({"key": payload}), 201


# ---------------------------------------------------------------------------
# Bearer-authenticated /api/v1
# ---------------------------------------------------------------------------

def _redis_configured() -> bool:
    url = os.getenv("REDIS_URL", "")
    return url.startswith(("redis://", "rediss://"))


def _rate_limit_redis(key_id: str, limit: int, window: int) -> tuple[bool, int | None]:
    """Return (handled, retry_after). Falls back when Redis is not configured
    or the request fails, so the in-process limiter still protects the key."""
    if not _redis_configured():
        return False, None
    try:
        import redis  # type: ignore

        client = redis.from_url(os.getenv("REDIS_URL", ""), socket_connect_timeout=0.5, socket_timeout=0.5)
        slot = int(time.time() // max(1, window))
        redis_key = f"fileora:api-key:{key_id}:{slot}"
        pipe = client.pipeline()
        pipe.incr(redis_key)
        pipe.expire(redis_key, window + 2)
        count, _ = pipe.execute()
        if int(count) > limit:
            return True, max(1, int(window - (time.time() % window)))
        return True, None
    except Exception:
        return False, None


def _enforce_rate_limit(key_id: str) -> int | None:
    limit = int(current_app.config.get("API_KEY_RATE_LIMIT", 120))
    window = int(current_app.config.get("API_KEY_RATE_WINDOW", 60))
    if current_app.config.get("TESTING") and not current_app.config.get("FORCE_RATE_LIMITS"):
        return None
    handled, redis_retry = _rate_limit_redis(key_id, limit, window)
    if handled:
        return redis_retry
    return retry_after_for("api-key", key_id, limit, window)


def _api_auth(required_scope: str):
    """Resolve the API key owner or return a JSON error response."""
    from .security import bearer_token

    token = bearer_token()
    if not token:
        return None, None, (jsonify({"error": "Send Authorization: Bearer <api_key>."}), 401, {"WWW-Authenticate": "Bearer"})
    key_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    conn = get_db()
    key = query_one(conn, "SELECT * FROM api_keys WHERE key_hash=?", (key_hash,))
    if key is None:
        return None, None, (jsonify({"error": "Invalid API key."}), 401, {"WWW-Authenticate": "Bearer"})
    if key["revoked_at"]:
        return None, None, (jsonify({"error": "This API key has been revoked."}), 401, {"WWW-Authenticate": "Bearer"})
    if _is_expired(key["expires_at"]):
        return None, None, (jsonify({"error": "This API key has expired."}), 401, {"WWW-Authenticate": "Bearer"})
    if required_scope not in _scope_list(key["scopes"]):
        return None, None, (jsonify({"error": f"This API key does not have the {required_scope} scope."}), 403)
    retry = _enforce_rate_limit(key["id"])
    if retry is not None:
        response = jsonify({"error": "API key rate limit exceeded. Retry after the window resets."})
        response.status_code = 429
        response.headers["Retry-After"] = str(retry)
        response.headers["X-RateLimit-Limit"] = str(int(current_app.config.get("API_KEY_RATE_LIMIT", 120)))
        response.headers["X-RateLimit-Window"] = str(int(current_app.config.get("API_KEY_RATE_WINDOW", 60)))
        return None, None, (response, 429)
    user_row = query_one(conn, "SELECT * FROM users WHERE id=?", (key["user_id"],))
    if user_row is None:
        return None, None, (jsonify({"error": "The API key owner account is unavailable."}), 403)
    user = dict(user_row)

    def revoke_ineligible(reason: str, error: str, status: int = 403):
        conn.execute(
            "UPDATE api_keys SET revoked_at=?, revoked_reason=? WHERE id=? AND revoked_at IS NULL",
            (utcnow(), reason[:240], key["id"]),
        )
        log_event(
            conn,
            "api_key_revoked_ineligible",
            f"API key {key['prefix']}... revoked: {reason}",
            user["id"],
            request.remote_addr,
        )
        payload = {
            "error": error,
            "requiredTier": required_tier_for_tool("developer-api"),
            "planTier": "FREE",
        }
        return None, None, (jsonify(payload), status)

    if user.get("is_banned"):
        return revoke_ineligible(
            "Owner account banned",
            "The API key owner account is unavailable.",
        )
    if user.get("fake_subscription_detected"):
        return revoke_ineligible(
            "Subscription flagged fake",
            "The API key owner's subscription is revoked. A verified Pro subscription is required.",
        )
    if not is_admin(user) and not has_verified_paid_subscription(user):
        return revoke_ineligible(
            "Subscription no longer active or verified",
            "The API key owner no longer has an active, verified Pro subscription.",
        )
    denied = _developer_access_error(
        user,
        message="The API key owner no longer has an active, verified Pro subscription.",
    )
    if denied:
        # Store is temporarily unavailable (operator billing switch). Deny the
        # request but keep the key so genuine subscribers regain access.
        return None, None, denied
    conn.execute("UPDATE api_keys SET last_used_at=? WHERE id=?", (utcnow(), key["id"]))
    conn.commit()
    g._current_user = user
    g._api_key = key
    return user, key, None


def _api_tool_schema(tool: dict) -> dict:
    return {
        "id": tool["id"],
        "name": tool["name"],
        "category": tool["category"],
        "description": tool["description"],
        "accept": list(tool.get("accept") or []),
        "multiple": bool(tool.get("multiple")),
        "output": tool.get("output", ""),
        "requiredTier": required_tier_for_tool(tool["id"]),
        "options": list(tool.get("options") or []),
    }


@developer_bp.get("/v1/tools")
def api_v1_tools():
    _user, _key, error = _api_auth("jobs:read")
    if error:
        return error
    tools = [_api_tool_schema(tool) for tool in TOOL_MAP.values() if tool.get("accept")]
    return jsonify({"tools": tools, "count": len(tools)})


@developer_bp.post("/v1/jobs")
def api_v1_create_job():
    _user, key, error = _api_auth("jobs:write")
    if error:
        return error
    body = request.get_json(silent=True) or {}
    tool_id = request.form.get("tool_id") or body.get("tool_id") or ""
    tool = TOOL_MAP.get(str(tool_id))
    if tool is None:
        return jsonify({"error": "Unknown tool_id."}), 400
    if not tool.get("accept"):
        return jsonify({"error": f"{tool['name']} is an account-management workspace and cannot be run as a file job."}), 400
    uploads = [item for item in request.files.getlist("files") if item and item.filename]
    if not uploads:
        return jsonify({"error": "Send multipart form-data with tool_id and at least one file in the 'files' field."}), 400
    # create_job performs upload validation, plan limits, queueing and usage
    # accounting against the API key owner resolved above.
    return create_job()


@developer_bp.get("/v1/jobs/<job_id>")
def api_v1_job(job_id: str):
    _user, _key, error = _api_auth("jobs:read")
    if error:
        return error
    return get_job(job_id)


@developer_bp.get("/v1/jobs/<job_id>/download")
def api_v1_download(job_id: str):
    _user, _key, error = _api_auth("jobs:read")
    if error:
        return error
    return download_job(job_id)


@developer_bp.post("/v1/jobs/<job_id>/purge")
def api_v1_purge(job_id: str):
    _user, _key, error = _api_auth("files:purge")
    if error:
        return error
    return purge_job(job_id)
