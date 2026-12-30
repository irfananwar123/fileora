from __future__ import annotations

import base64
import io
import json
import mimetypes
import os
import random
import re
import shutil
import threading
import time
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

from flask import Blueprint, Response, abort, current_app, g, jsonify, request, send_file, session
from PIL import Image, UnidentifiedImageError
from werkzeug.utils import secure_filename
import pymupdf as fitz

from .converters import ConversionCancelled, MAX_IMAGE_PIXELS, convert
from .db import close_db, connect_db, get_db, is_postgres, log_event, query_all, query_one, setting, utcnow
from .entitlements import entitled_user, resolve_effective_tier
from .plans import PlanLimitError, check_job_allowed, has_feature_access, increment_daily_usage, is_high_tool, limits_for, required_tier_for_tool
from .rate_limit import retry_after_for, user_retry_after
from .resilience import future_utc_iso, retry_delay
from .security import current_user, login_required, new_id
from .tools import TOOL_MAP

jobs_bp = Blueprint("jobs", __name__)

ACTIVE_STATUSES = ("QUEUED", "VALIDATING", "PROCESSING", "FINALIZING")
TERMINAL_STATUSES = ("COMPLETED", "FAILED", "CANCELLED")
IMAGE_FORMATS = {".jpg": {"JPEG"}, ".jpeg": {"JPEG"}, ".png": {"PNG"}, ".webp": {"WEBP"}, ".bmp": {"BMP"}}

ALLOWED_SIGNATURES = {
    ".pdf": [b"%PDF"],
    ".png": [b"\x89PNG\r\n\x1a\n"],
    ".jpg": [b"\xff\xd8\xff"],
    ".jpeg": [b"\xff\xd8\xff"],
    ".webp": [b"RIFF"],
    ".bmp": [b"BM"],
    ".zip": [b"PK"],
    ".docx": [b"PK"],
    ".xlsx": [b"PK"],
    ".pptx": [b"PK"],
    ".txt": [],
    ".md": [],
    ".csv": [],
}


def _json_options(raw: str) -> dict:
    try:
        value = json.loads(raw or "{}")
        return value if isinstance(value, dict) else {}
    except (ValueError, TypeError):
        return {}


def _extension(name: str) -> str:
    return Path(secure_filename(name)).suffix.lower()


def _validate_file(path: str, filename: str, tool: dict) -> str | None:
    ext = _extension(filename)
    if ext not in tool["accept"]:
        return f"{filename}: unsupported file type. Expected {', '.join(tool['accept'])}."
    signatures = ALLOWED_SIGNATURES.get(ext)
    if signatures:
        with open(path, "rb") as handle:
            header = handle.read(8)
        if not any(header.startswith(signature) for signature in signatures):
            return f"{filename}: the file contents do not match its extension."

    if ext in IMAGE_FORMATS:
        try:
            with Image.open(path) as image:
                actual, (width, height) = image.format, image.size
        except Image.DecompressionBombError:
            return f"{filename}: this image is too large. The limit is {MAX_IMAGE_PIXELS // 1_000_000} megapixels."
        except (UnidentifiedImageError, OSError, ValueError):
            return f"{filename}: this image could not be read. It may be corrupted or unsupported."
        if actual not in IMAGE_FORMATS[ext]:
            return f"{filename}: the file content is {actual or 'unknown'}, which does not match {ext}."
        if width * height > MAX_IMAGE_PIXELS:
            return (f"{filename}: this image is too large ({width} × {height}). "
                    f"The limit is {MAX_IMAGE_PIXELS // 1_000_000} megapixels.")
    elif ext == ".pdf":
        try:
            document = fitz.open(path)
            try:
                if document.page_count < 1:
                    return f"{filename}: this PDF has no pages."
            finally:
                document.close()
        except Exception:
            return f"{filename}: this PDF could not be read. It may be corrupted."
    elif ext in {".docx", ".xlsx", ".pptx"}:
        required = {".docx": "word/document.xml", ".xlsx": "xl/workbook.xml", ".pptx": "ppt/presentation.xml"}[ext]
        try:
            with zipfile.ZipFile(path) as archive:
                if required not in archive.namelist():
                    return f"{filename}: this is not a valid {ext[1:].upper()} file."
        except zipfile.BadZipFile:
            return f"{filename}: this file is not a valid {ext[1:].upper()} document."
    elif ext in {".html", ".htm"}:
        # HTML is plain text, but reject binary payloads (or HTML renamed from
        # a PDF/ZIP/image) before the parser touches them.
        try:
            with open(path, "rb") as handle:
                sample = handle.read(8192)
        except OSError:
            return f"{filename}: this HTML file could not be read."
        if sample.startswith((b"%PDF", b"PK\x03\x04", b"PK\x05\x06", b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"\x1f\x8b")):
            return f"{filename}: the file contents do not match its HTML extension."
        if sample.startswith((b"\xff\xfe", b"\xfe\xff")):
            encoding = "utf-16"
        else:
            if b"\x00" in sample:
                return f"{filename}: this HTML file contains binary data and cannot be converted."
            encoding = "utf-8-sig"
        try:
            sample.decode(encoding, errors="strict" if encoding == "utf-16" else "replace")
        except UnicodeDecodeError:
            return f"{filename}: this HTML file could not be decoded."
    return None


def job_to_dict(row, user) -> dict:
    tool = TOOL_MAP.get(row["tool_id"], {})
    data = {
        "id": row["id"],
        "tool": row["tool_id"],
        "tool_name": tool.get("name", row["tool_id"]),
        "category": tool.get("category", ""),
        "status": row["status"],
        "source_names": json.loads(row["source_names"]),
        "source_count": row["source_count"],
        "total_bytes": row["total_bytes"],
        "output_name": row["output_name"],
        "output_bytes": row["output_bytes"],
        "error": row["error"],
        "message": row["message"],
        "progress": row["progress"],
        "created_at": row["created_at"],
        "completed_at": row["completed_at"],
        "can_download": bool(row["output_path"] and Path(row["output_path"]).is_file()),
        "download_url": f"/api/jobs/{row['id']}/download" if row["output_path"] else None,
    }
    return data


def _too_many_requests(retry: int, message: str = "Too many requests. Please wait a moment and try again."):
    response = jsonify({"error": message})
    response.status_code = 429
    response.headers["Retry-After"] = str(retry)
    return response


@jobs_bp.route("/api/files/inspect", methods=["POST"])
@login_required
def inspect_file():
    user = current_user()
    retry = user_retry_after(
        current_app.config,
        "file-inspect",
        user["id"],
        int(current_app.config.get("INSPECT_RATE_LIMIT", 60)),
        int(current_app.config.get("INSPECT_RATE_WINDOW", 60)),
    )
    if retry is not None:
        return _too_many_requests(retry, "Too many file inspections. Please wait a moment and try again.")
    upload = request.files.get("file")
    if upload is None or not upload.filename:
        return jsonify({"error": "Choose a file to inspect."}), 400
    tool = TOOL_MAP.get(request.form.get("tool_id", ""))
    if tool is None:
        return jsonify({"error": "Unknown tool."}), 400
    if request.content_length and request.content_length > current_app.config["MAX_FILE_BYTES"] + 2 * 1024 * 1024:
        return jsonify({"error": "That file is too large."}), 413

    temp_dir = Path(current_app.config["UPLOAD_ROOT"]) / "inspect"
    temp_dir.mkdir(parents=True, exist_ok=True)
    temp_path = temp_dir / f"{new_id()}{_extension(upload.filename) or '.bin'}"
    upload.save(str(temp_path))
    try:
        problem = _validate_file(str(temp_path), upload.filename, tool)
        if problem:
            return jsonify({"error": problem}), 400
        size = temp_path.stat().st_size
        if size > current_app.config["MAX_FILE_BYTES"]:
            return jsonify({"error": f"{upload.filename} exceeds the 50 MB limit."}), 413
        result = {
            "name": upload.filename, "size": size,
            "extension": _extension(upload.filename), "pages": None,
            "width": None, "height": None, "preview": None,
        }
        ext = _extension(upload.filename)
        try:
            if ext == ".pdf":
                document = fitz.open(str(temp_path))
                try:
                    result["pages"] = document.page_count
                    if document.page_count:
                        pix = document.load_page(0).get_pixmap(dpi=72, alpha=False)
                        image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                        buffer = io.BytesIO()
                        image.save(buffer, format="PNG")
                        result["preview"] = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()
                finally:
                    document.close()
            elif ext in IMAGE_FORMATS:
                with Image.open(str(temp_path)) as image:
                    width, height = image.size
                    if width * height > MAX_IMAGE_PIXELS:
                        return jsonify({"error": f"{upload.filename}: this image is too large. The limit is {MAX_IMAGE_PIXELS // 1_000_000} megapixels."}), 400
                    result["width"], result["height"] = width, height
                    thumb = _thumbnail(image)
                    buffer = io.BytesIO()
                    thumb.save(buffer, format="PNG")
                    result["preview"] = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()
            elif ext in {".docx", ".xlsx"}:
                result["pages"] = None
        except Image.DecompressionBombError:
            return jsonify({"error": f"{upload.filename}: this image is too large. The limit is {MAX_IMAGE_PIXELS // 1_000_000} megapixels."}), 400
        except UnidentifiedImageError:
            return jsonify({"error": f"{upload.filename}: this image could not be read. It may be corrupted or unsupported."}), 400
        except (OSError, ValueError):
            return jsonify({"error": f"{upload.filename} could not be inspected. It may be corrupted."}), 400
        except Exception:
            current_app.logger.exception("File inspection failed")
            return jsonify({"error": f"{upload.filename} could not be inspected."}), 400
        return jsonify(result)
    finally:
        try:
            temp_path.unlink()
        except OSError:
            pass


def _thumbnail(image: Image.Image) -> Image.Image:
    from PIL import ImageOps

    if image.mode not in {"RGB", "RGBA"}:
        image = image.convert("RGBA" if "A" in image.getbands() else "RGB")
    return ImageOps.contain(image, (320, 200))


def _pending_capacity_response(conn, user_id: str):
    """Reject before writing uploads when the queue is full."""
    active = query_one(
        conn,
        "SELECT COUNT(*) AS n FROM jobs WHERE status IN ('QUEUED','VALIDATING','PROCESSING','FINALIZING')",
    )["n"]
    if active >= current_app.config["MAX_PENDING_JOBS"]:
        response = jsonify({"error": "The conversion service is busy right now. Please try again in a moment."})
        response.headers["Retry-After"] = "30"
        return response, 503
    mine = query_one(
        conn,
        "SELECT COUNT(*) AS n FROM jobs WHERE user_id=? AND status IN ('QUEUED','VALIDATING','PROCESSING','FINALIZING')",
        (user_id,),
    )["n"]
    if mine >= int(current_app.config.get("MAX_PENDING_JOBS_PER_USER", 5)):
        response = jsonify({"error": "You already have several jobs queued. Wait for one to finish first."})
        response.headers["Retry-After"] = "15"
        return response, 429
    return None


@jobs_bp.route("/api/jobs", methods=["POST"])
@login_required
def create_job():
    user = current_user()
    testing_bypass = bool(current_app.config.get("TESTING")) and not current_app.config.get("FORCE_RATE_LIMITS")
    if not testing_bypass:
        retry = retry_after_for(
            "job-create",
            user["id"],
            int(current_app.config.get("JOB_CREATE_RATE_LIMIT", 30)),
            int(current_app.config.get("JOB_CREATE_RATE_WINDOW", 60)),
        )
        if retry is not None:
            response = jsonify({"error": "You are creating jobs too quickly. Wait a moment and try again."})
            response.headers["Retry-After"] = str(retry)
            return response, 429
    tier = resolve_effective_tier(user, current_app)
    entitled = entitled_user(user)
    plan_enforced = bool(current_app.config.get("PLAN_ENFORCEMENT"))
    tool = TOOL_MAP.get(request.form.get("tool_id", ""))
    if tool is None:
        return jsonify({"error": "Unknown tool."}), 400
    required = required_tier_for_tool(tool["id"])
    if plan_enforced and not has_feature_access(tier, required):
        # The FREE plan includes one daily high-tier tool trial. Higher paid
        # tiers keep their tool access restricted to their plan level.
        free_trial = tier == "FREE" and required != "FREE"
        if not free_trial:
            return jsonify({"error": f"This tool requires the {required.replace('_', ' ').title()} plan.", "requiredTier": required, "planTier": tier}), 403
    uploads = [item for item in request.files.getlist("files") if item and item.filename]
    if not uploads:
        return jsonify({"error": "Select at least one file."}), 400
    max_files = 10 if tool["multiple"] else 1
    if plan_enforced:
        max_files = min(max_files, int(limits_for(entitled, tier=tier)["batch"]))
    if len(uploads) > max_files:
        return jsonify({"error": f"This tool accepts {max_files} file{'s' if max_files > 1 else ''} at a time."}), 400
    options_raw = request.form.get("options", "{}")
    if len(options_raw) > 8192:
        return jsonify({"error": "These tool options are too large."}), 400
    options = _json_options(options_raw)

    # Check queue capacity before writing any upload to disk, so a client
    # hammering the endpoint cannot churn storage while it is already full.
    try:
        capacity_conn = connect_db("job:capacity")
        try:
            capacity = _pending_capacity_response(capacity_conn, user["id"])
        finally:
            capacity_conn.close()
    except Exception:
        current_app.logger.exception("Could not check job capacity")
        return jsonify({"error": "The conversion service is temporarily unavailable. Please try again."}), 503
    if capacity is not None:
        return capacity

    job_id = new_id()
    job_dir = Path(current_app.config["UPLOAD_ROOT"]) / job_id
    source_dir = job_dir / "source"
    source_dir.mkdir(parents=True, exist_ok=True)

    names: list[str] = []
    sizes: list[int] = []
    paths: list[Path] = []
    total_bytes = 0
    for index, upload in enumerate(uploads):
        ext = _extension(upload.filename)
        original = Path(secure_filename(upload.filename)).name
        path = source_dir / f"{index + 1:03d}{ext}"
        upload.save(str(path))
        problem = _validate_file(str(path), original, tool)
        if problem:
            shutil.rmtree(job_dir, ignore_errors=True)
            return jsonify({"error": problem}), 400
        size = path.stat().st_size
        if size > current_app.config["MAX_FILE_BYTES"]:
            shutil.rmtree(job_dir, ignore_errors=True)
            return jsonify({"error": f"{original} exceeds the 50 MB file limit."}), 413
        names.append(original)
        sizes.append(size)
        paths.append(path)
        total_bytes += size

    conn = None
    try:
        conn = get_db()
        if plan_enforced:
            limits = limits_for(entitled, tier=tier)
            max_pages = limits["maxPages"]
            if max_pages is not None:
                total_pages = 0
                for source_path in paths:
                    if source_path.suffix.lower() != ".pdf":
                        continue
                    try:
                        document = fitz.open(str(source_path))
                        try:
                            total_pages += document.page_count
                        finally:
                            document.close()
                    except Exception:
                        continue
                if total_pages > int(max_pages):
                    raise PlanLimitError(
                        f"This document has {total_pages} pages. The {limits['name']} plan allows "
                        f"{max_pages} pages per job - upgrade for a higher tier.",
                        413,
                        {"limit": "maxPages", "allowed": max_pages, "plan": limits["name"], "planTier": limits["planTier"]},
                    )
            check_job_allowed(
                entitled, conn, list(zip(names, sizes)), len(names),
                tier=tier, tool_id=tool["id"],
            )
        capacity = _pending_capacity_response(conn, user["id"])
        if capacity is not None:
            shutil.rmtree(job_dir, ignore_errors=True)
            return capacity
        priority = int(limits_for(entitled, tier=tier)["serverPriority"]) if plan_enforced else 0
        conn.execute(
            """INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,
               progress,message,options,created_at,heartbeat_at,priority) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                job_id, user["id"], tool["id"], "QUEUED",
                json.dumps(names), len(names), total_bytes, 15,
                "Queued for processing.", json.dumps(options), utcnow(), utcnow(),
                priority,
            ),
        )
        # Persist daily usage in a table that is NOT affected by history deletion.
        # This is the real quota counter: deleting jobs/history can never reset it.
        increment_daily_usage(conn, user["id"], is_high_tool=is_high_tool(tool["id"]))
        log_event(conn, "job_created", f"{tool['name']} queued with {len(names)} file(s)", user["id"], request.remote_addr)
    except PlanLimitError as error:
        shutil.rmtree(job_dir, ignore_errors=True)
        return jsonify({"error": error.message, "upgrade": error.upgrade}), error.status
    except Exception:
        current_app.logger.exception("Could not create the conversion job")
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
        shutil.rmtree(job_dir, ignore_errors=True)
        return jsonify({"error": "The conversion service is temporarily unavailable. Please try again."}), 503
    current_app.extensions["job_manager"].notify()
    current_app.logger.info("Job %s accepted (%s).", job_id, tool["id"])
    return jsonify({"id": job_id, "status": "QUEUED", "progress": 15}), 202


def _load_job(job_id: str):
    row = query_one(get_db(), "SELECT * FROM jobs WHERE id=?", (job_id,))
    if row is None:
        abort(404)
    user = current_user()
    if row["user_id"] != user["id"] and user["role"] != "admin":
        abort(404)
    return row


@jobs_bp.route("/api/jobs/<job_id>")
@login_required
def get_job(job_id: str):
    return jsonify(job_to_dict(_load_job(job_id), current_user()))


@jobs_bp.route("/api/jobs/<job_id>/cancel", methods=["POST"])
@login_required
def cancel_job(job_id: str):
    row = _load_job(job_id)
    if row["status"] in TERMINAL_STATUSES:
        return jsonify({"error": "This job has already finished."}), 409
    conn = get_db()
    now = utcnow()
    if row["status"] == "QUEUED":
        claimed = conn.execute(
            "UPDATE jobs SET status='CANCELLED', message='Cancelled before processing.', completed_at=?, heartbeat_at=? "
            "WHERE id=? AND status='QUEUED'",
            (now, now, job_id),
        )
        conn.commit()
        if claimed.rowcount:
            return jsonify({"ok": True, "status": "CANCELLED"})
    conn.execute("UPDATE jobs SET cancel_requested=1, heartbeat_at=? WHERE id=?", (now, job_id))
    conn.commit()
    return jsonify({"ok": True, "status": "CANCEL_REQUESTED"})


def _attachment_disposition(name: str | None) -> str:
    clean = str(name or "file-to-pdf-output").replace("\r", "").replace("\n", "").strip() or "file-to-pdf-output"
    ascii_name = clean.encode("ascii", "ignore").decode("ascii").replace('"', "").strip() or "download"
    return f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{quote(clean, safe="")}'


def _paced_download_chunks(path: str, chunk_bytes: int, bytes_per_second: int):
    """Yield file chunks at a bounded rate so free/starter downloads are throttled."""
    chunk_size = max(1024, int(chunk_bytes))
    rate = max(1024, int(bytes_per_second))
    started = time.monotonic()
    sent = 0
    with open(path, "rb") as handle:
        chunk = handle.read(chunk_size)
        while chunk:
            yield chunk
            sent += len(chunk)
            chunk = handle.read(chunk_size)
            if not chunk:
                break
            target = sent / rate
            elapsed = time.monotonic() - started
            if target > elapsed:
                time.sleep(target - elapsed)


@jobs_bp.route("/api/jobs/purge-all", methods=["POST", "DELETE"])
@login_required
def purge_all_jobs():
    user = current_user()
    conn = get_db("api:purge-all-jobs")
    rows = query_all(conn, "SELECT id FROM jobs WHERE user_id=?", (user["id"],))
    uploads = Path(current_app.config["UPLOAD_ROOT"]).resolve()
    deleted = 0
    for row in rows:
        job_dir = (uploads / row["id"]).resolve()
        # Only ever delete a direct child directory of the upload root.
        if job_dir.parent == uploads and job_dir.exists():
            for f in job_dir.rglob("*"):
                if f.is_file():
                    try:
                        f.unlink()
                        deleted += 1
                    except OSError:
                        pass
            shutil.rmtree(job_dir, ignore_errors=True)
    conn.execute(
        """UPDATE jobs SET output_path=NULL, output_name=NULL, output_bytes=NULL,
                  error=NULL, message='Files deleted from server by user.', heartbeat_at=?
           WHERE user_id=?""",
        (utcnow(), user["id"]),
    )
    conn.commit()
    log_event(conn, "jobs_purged_all", f"User deleted server files for {len(rows)} jobs", user["id"], request.remote_addr)
    return jsonify({"purged": True, "jobs": len(rows), "deletedFiles": deleted, "message": "Server files deleted."})


@jobs_bp.route("/api/jobs/<job_id>/purge", methods=["POST", "DELETE"])
@login_required
def purge_job(job_id: str):
    row = _load_job(job_id)
    # Ownership already enforced by _load_job.
    uploads_root = Path(current_app.config["UPLOAD_ROOT"]).resolve()
    job_dir = (uploads_root / job_id).resolve()
    deleted = 0
    # Only delete the job's own directory directly under the upload root.
    if job_dir.parent == uploads_root and job_dir.exists():
        for f in job_dir.rglob("*"):
            if f.is_file():
                try:
                    f.unlink()
                    deleted += 1
                except OSError:
                    pass
        shutil.rmtree(job_dir, ignore_errors=True)
    conn = get_db()
    conn.execute(
        """UPDATE jobs SET output_path=NULL, output_name=NULL, output_bytes=NULL,
                  error=NULL, message='Files deleted from server by user.', heartbeat_at=?
           WHERE id=?""",
        (utcnow(), job_id),
    )
    conn.commit()
    log_event(conn, "job_purged", f"User deleted server files for job {job_id}", current_user()["id"], request.remote_addr)
    return jsonify({"purged": True, "deletedFiles": deleted, "jobId": job_id, "message": "Files deleted from server."})


@jobs_bp.route("/api/jobs/<job_id>/download")
@login_required
def download_job(job_id: str):
    user = current_user()
    retry = user_retry_after(
        current_app.config,
        "job-download",
        user["id"],
        int(current_app.config.get("DOWNLOAD_RATE_LIMIT", 120)),
        int(current_app.config.get("DOWNLOAD_RATE_WINDOW", 60)),
    )
    if retry is not None:
        return _too_many_requests(retry, "Too many downloads. Please wait a moment and try again.")
    row = _load_job(job_id)
    if not row["output_path"] or not Path(row["output_path"]).is_file():
        abort(404)
    log_event(get_db(), "download", f"Downloaded {row['output_name'] or job_id}", user["id"], request.remote_addr)
    tier = resolve_effective_tier(user, current_app)
    kbps = limits_for(None, tier=tier).get("downloadKbps")
    plan_enforced = bool(current_app.config.get("PLAN_ENFORCEMENT"))
    # Release the pooled connection before streaming the file to the client.
    close_db()
    if plan_enforced and kbps:
        name = row["output_name"] or "file-to-pdf-output"
        headers = {
            "Content-Type": mimetypes.guess_type(name)[0] or "application/octet-stream",
            "Content-Length": str(Path(row["output_path"]).stat().st_size),
            "Content-Disposition": _attachment_disposition(name),
            "X-Content-Type-Options": "nosniff",
            # Private job output must never be stored by browsers or shared caches.
            "Cache-Control": "private, no-store, max-age=0",
            "Pragma": "no-cache",
        }
        chunk_bytes = int(current_app.config.get("DOWNLOAD_CHUNK_BYTES", 65536))
        stream = _paced_download_chunks(
            row["output_path"], chunk_bytes, max(1, int(kbps)) * 1024,
        )
        return Response(stream, status=200, headers=headers)
    response = send_file(
        row["output_path"],
        as_attachment=True,
        download_name=row["output_name"] or "file-to-pdf-output",
        max_age=0,
    )
    # Private job output must never be stored by browsers or shared caches.
    # Set this explicitly because Flask's SEND_FILE_MAX_AGE_DEFAULT otherwise
    # emits a public Cache-Control header before after_request setdefault runs.
    response.headers["Cache-Control"] = "private, no-store, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers.pop("ETag", None)
    response.headers.pop("Last-Modified", None)
    return response


class ProcessingTimeout(Exception):
    pass


class JobManager:
    """Database-backed conversion worker.

    Jobs live in PostgreSQL/SQLite and are claimed atomically, so any Gunicorn
    worker can process any job and nothing is lost when a process restarts.
    The in-memory queue only existed per process and lost jobs on restart.
    """

    def __init__(self, app):
        self.app = app
        self.threads: list[threading.Thread] = []
        self.running = False
        self.stop_event = threading.Event()
        self.wake = threading.Event()
        self._claim_lock = threading.Lock()
        self._last_claim_error = 0.0
        self._claim_backoff = 1.0
        self.worker_count = max(1, int(app.config.get("JOB_WORKERS", 1)))
        self.max_attempts = max(1, int(app.config.get("JOB_MAX_ATTEMPTS", 3)))
        self.job_timeout = max(30, int(app.config.get("JOB_TIMEOUT_SECONDS", 480)))
        self.stale_minutes = max(5, int(app.config.get("STALE_JOB_MINUTES", 15)))
        self.poll_seconds = max(0.2, float(app.config.get("JOB_POLL_SECONDS", 1.0)))
        self.retry_base_seconds = max(0.0, float(app.config.get("JOB_RETRY_BASE_SECONDS", 2.0)))
        self.retry_max_seconds = max(0.0, float(app.config.get("JOB_RETRY_MAX_SECONDS", 30.0)))

    def _retry_delay(self, attempt: int) -> float:
        """Exponential backoff with jitter for the next worker attempt."""
        return retry_delay(
            attempt,
            base_seconds=self.retry_base_seconds,
            max_seconds=self.retry_max_seconds,
        )

    def start(self) -> None:
        if self.running:
            return
        self.running = True
        self._recover_interrupted_jobs()
        self._cleanup_expired()
        for index in range(self.worker_count):
            thread = threading.Thread(target=self._worker, name=f"fileora-worker-{index}", daemon=True)
            thread.start()
            self.threads.append(thread)
        maintenance = threading.Thread(target=self._maintenance_loop, name="fileora-maintenance", daemon=True)
        maintenance.start()
        self.threads.append(maintenance)
        if is_postgres():
            stats = self.app.extensions["db_pool"].get_stats()
            self.app.logger.info(
                "Database pool ready: size=%s available=%s max=%s.",
                stats.get("pool_size"), stats.get("pool_available"), stats.get("pool_max"),
            )
        self.app.logger.info("Job manager started with %s worker(s).", self.worker_count)

    def stop(self) -> None:
        if not self.running:
            return
        self.running = False
        self.stop_event.set()
        self.wake.set()
        self.app.logger.info("Job manager stopping.")

    def notify(self) -> None:
        """Wake local workers after a job is committed; the database is the queue."""
        self.wake.set()

    def _maintenance_loop(self) -> None:
        minutes = 0
        backoff = 5.0
        while not self.stop_event.wait(60):
            minutes += 1
            if not self.app.extensions.get("db_initialized", True):
                with self.app.app_context():
                    from . import initialize_database

                    if initialize_database(self.app):
                        self.app.logger.info("Database initialization recovered.")
                if not self.app.extensions.get("db_initialized", True):
                    continue
            if is_postgres():
                stats = self.app.extensions["db_pool"].get_stats()
                if stats.get("pool_available", 0) == 0 or stats.get("requests_waiting", 0):
                    self.app.logger.warning(
                        "Database pool pressure: size=%s available=%s waiting=%s.",
                        stats.get("pool_size"), stats.get("pool_available"), stats.get("requests_waiting"),
                    )
            try:
                self._recover_interrupted_jobs()
                self._cleanup_expired()
                backoff = 5.0
            except Exception:
                self.app.logger.exception("Maintenance failed; retrying in %.0f s", backoff)
                self.stop_event.wait(backoff + random.uniform(0, backoff / 2))
                backoff = min(120.0, backoff * 2)
        self.app.logger.info("Maintenance thread stopped.")

    def _claim_next_job(self) -> str | None:
        """Atomically claim one queued job; exactly one worker can win a job."""
        with self.app.app_context():
            conn = None
            try:
                conn = get_db("job:claim")
                now = utcnow()
                if is_postgres():
                    row = conn.execute(
                        "UPDATE jobs SET status='VALIDATING', progress=25, "
                        "message='Validating conversion options…', heartbeat_at=?, "
                        "started_at=COALESCE(started_at, ?), next_attempt_at=NULL, attempts=attempts+1 "
                        "WHERE id = (SELECT id FROM jobs WHERE status='QUEUED' "
                        "AND (next_attempt_at IS NULL OR next_attempt_at <= ?) "
                        "ORDER BY priority DESC, created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id",
                        (now, now, now),
                    ).fetchone()
                    conn.commit()
                    result = row["id"] if row else None
                else:
                    # SQLite is single-process (development); a lock covers select+update.
                    with self._claim_lock:
                        row = query_one(
                            conn,
                            "SELECT id FROM jobs WHERE status='QUEUED' "
                            "AND (next_attempt_at IS NULL OR next_attempt_at <= ?) "
                            "ORDER BY priority DESC, created_at ASC LIMIT 1",
                            (now,),
                        )
                        if row is None:
                            conn.commit()
                            result = None
                        else:
                            updated = conn.execute(
                                "UPDATE jobs SET status='VALIDATING', progress=25, "
                                "message='Validating conversion options…', heartbeat_at=?, "
                                "started_at=COALESCE(started_at, ?), next_attempt_at=NULL, attempts=attempts+1 "
                                "WHERE id=? AND status='QUEUED'",
                                (now, now, row["id"]),
                            )
                            conn.commit()
                            result = row["id"] if updated.rowcount else None
                if self._claim_backoff > 1.0:
                    self.app.logger.info("Database connection restored.")
                self._claim_backoff = 1.0
                return result
            except Exception:
                if conn is not None:
                    try:
                        conn.rollback()
                    except Exception:
                        pass
                self._claim_backoff = min(30.0, max(1.0, self._claim_backoff * 2))
                if time.monotonic() - self._last_claim_error > 60:
                    self._last_claim_error = time.monotonic()
                    stats = {}
                    if is_postgres():
                        try:
                            stats = self.app.extensions["db_pool"].get_stats()
                        except Exception:
                            stats = {}
                    self.app.logger.exception(
                        "Could not claim a queued job; retrying with backoff (pool size=%s available=%s waiting=%s)",
                        stats.get("pool_size"), stats.get("pool_available"), stats.get("requests_waiting"),
                    )
                return None

    def _standard_queue_delay_ms(self, priority) -> int:
        """Deliberate pre-processing delay for FREE jobs when enforcement is on."""
        if not self.app.config.get("PLAN_ENFORCEMENT"):
            return 0
        if int(priority or 0) > 0:
            return 0
        plan_delay = int(limits_for(None, tier="FREE")["serverDelayMs"])
        if plan_delay <= 0:
            return 0
        configured = max(0, int(self.app.config.get("FREE_SERVER_DELAY_MS", 2500)))
        return min(configured, plan_delay) if configured else 0

    def _wait_in_standard_queue(self, job_id: str, delay_ms: int) -> bool:
        """Wait out the FREE queue delay; False when cancelled or shutting down."""
        deadline = time.monotonic() + (delay_ms / 1000.0)

        def mark(conn) -> None:
            conn.execute(
                "UPDATE jobs SET message=?, progress=?, heartbeat_at=? "
                "WHERE id=? AND status='VALIDATING' AND cancel_requested=0",
                ("Waiting in the standard queue…", 28, utcnow(), job_id),
            )
            conn.commit()

        self._db(mark, "job:queue-delay")
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            if self.stop_event.wait(min(0.1, remaining)):
                return False
            current = self._db(
                lambda conn: query_one(conn, "SELECT cancel_requested FROM jobs WHERE id=?", (job_id,)),
                "job:queue-check",
            )
            if current is None:
                return False
            if current["cancel_requested"]:
                self._db(lambda conn: self._cancel(conn, job_id, "Cancelled before processing."), "job:cancel")
                return False
        current = self._db(
            lambda conn: query_one(conn, "SELECT status, cancel_requested FROM jobs WHERE id=?", (job_id,)),
            "job:queue-check",
        )
        if current is None or current["status"] != "VALIDATING":
            return False
        if current["cancel_requested"]:
            self._db(lambda conn: self._cancel(conn, job_id, "Cancelled before processing."), "job:cancel")
            return False
        return True

    def _recover_interrupted_jobs(self) -> None:
        """Requeue jobs whose worker died, instead of leaving them active forever."""
        with self.app.app_context():
            conn = None
            try:
                conn = get_db("maintenance:recovery")
                cutoff = (datetime.now(timezone.utc) - timedelta(minutes=self.stale_minutes)).isoformat()
                exhausted = conn.execute(
                    "UPDATE jobs SET status='FAILED', error=?, message='Job interrupted.', completed_at=?, heartbeat_at=?, next_attempt_at=NULL "
                    "WHERE status IN ('VALIDATING','PROCESSING','FINALIZING') "
                    "AND COALESCE(heartbeat_at, started_at, created_at) < ? AND attempts >= ?",
                    ("The conversion was interrupted too many times. Please retry.", utcnow(), utcnow(), cutoff, self.max_attempts),
                )
                requeued = conn.execute(
                    "UPDATE jobs SET status='QUEUED', progress=15, message=?, error=NULL, started_at=NULL, next_attempt_at=NULL, heartbeat_at=? "
                    "WHERE status IN ('VALIDATING','PROCESSING','FINALIZING') "
                    "AND COALESCE(heartbeat_at, started_at, created_at) < ? AND attempts < ?",
                    ("Resuming after an interruption…", utcnow(), cutoff, self.max_attempts),
                )
                conn.commit()
                if requeued.rowcount:
                    self.app.logger.warning("Requeued %s interrupted job(s).", requeued.rowcount)
                    self.wake.set()
                if exhausted.rowcount:
                    log_event(
                        conn,
                        "job_dead_letter",
                        f"{exhausted.rowcount} interrupted job(s) exhausted retries and moved to dead-letter state",
                    )
                    self.app.logger.warning("Marked %s interrupted job(s) as failed after retries.", exhausted.rowcount)
            except Exception:
                if conn is not None:
                    try:
                        conn.rollback()
                    except Exception:
                        pass
                self.app.logger.exception("Could not recover interrupted jobs")

    def _cleanup_expired(self) -> None:
        """Delete every expired job folder, including failed and cancelled jobs.

        Runs from the maintenance thread every minute, so files disappear on the
        advertised 24-hour schedule instead of waiting for the next hourly sweep.
        """
        with self.app.app_context():
            conn = None
            try:
                conn = get_db("maintenance:cleanup")
                hours = max(1, int(setting(conn, "retention_hours", "24")))
                cutoff_dt = datetime.now(timezone.utc) - timedelta(hours=hours)
                cutoff = cutoff_dt.isoformat()
                rows = query_all(
                    conn,
                    "SELECT id FROM jobs WHERE status IN ('COMPLETED','FAILED','CANCELLED') "
                    "AND COALESCE(completed_at, created_at) < ?",
                    (cutoff,),
                )
                uploads = Path(self.app.config["UPLOAD_ROOT"]).resolve()
                for row in rows:
                    job_dir = (uploads / row["id"]).resolve()
                    # Only ever delete a direct child directory of the upload root.
                    if job_dir.parent == uploads:
                        shutil.rmtree(job_dir, ignore_errors=True)
                conn.execute(
                    "UPDATE jobs SET output_path=NULL, output_name=NULL, output_bytes=NULL, "
                    "message=CASE WHEN status='COMPLETED' THEN 'Output expired and was removed.' ELSE message END "
                    "WHERE status IN ('COMPLETED','FAILED','CANCELLED') "
                    "AND COALESCE(completed_at, created_at) < ?",
                    (cutoff,),
                )
                conn.commit()

                # Sweep leftover folders whose job row was never created (crashed
                # uploads) or whose folder survived an earlier failed pass.
                cutoff_ts = cutoff_dt.timestamp()
                if uploads.is_dir():
                    for child in uploads.iterdir():
                        if child.name == "inspect":
                            continue
                        try:
                            if child.is_dir() and child.stat().st_mtime < cutoff_ts:
                                shutil.rmtree(child, ignore_errors=True)
                        except OSError:
                            continue
                    # Temporary files written by the inspect endpoint while reading
                    # a file's metadata must not outlive their request by long.
                    inspect_dir = uploads / "inspect"
                    if inspect_dir.is_dir():
                        inspect_cutoff = time.time() - 3600
                        for item in inspect_dir.iterdir():
                            try:
                                if item.is_file() and item.stat().st_mtime < inspect_cutoff:
                                    item.unlink(missing_ok=True)
                            except OSError:
                                continue
            except Exception:
                if conn is not None:
                    try:
                        conn.rollback()
                    except Exception:
                        pass
                self.app.logger.exception("Could not clean up expired jobs")

    def _worker(self) -> None:
        while not self.stop_event.is_set():
            job_id = self._claim_next_job()
            if not job_id:
                delay = max(self.poll_seconds, self._claim_backoff) + random.uniform(0, 0.25)
                self.wake.wait(delay)
                self.wake.clear()
                continue
            self.wake.clear()
            try:
                self._process(job_id)
            except Exception as exc:  # Keep the worker alive and record the failure.
                self._handle_unexpected(job_id, exc)
        self.app.logger.info("Job worker stopped.")

    def _handle_unexpected(self, job_id: str, exc: Exception) -> None:
        self.app.logger.exception("Worker crashed while processing job %s", job_id)
        safe = _safe_error(exc, self.app.config["UPLOAD_ROOT"])
        with self.app.app_context():
            conn = get_db("job:failure")
            try:
                row = query_one(conn, "SELECT attempts,status,user_id FROM jobs WHERE id=?", (job_id,))
                if row is None or row["status"] in TERMINAL_STATUSES:
                    conn.rollback()
                    return
                attempts = int(row["attempts"] or 1)
                if attempts < self.max_attempts:
                    delay = self._retry_delay(attempts)
                    next_attempt = future_utc_iso(delay)
                    conn.execute(
                        "UPDATE jobs SET status='QUEUED', progress=15, message=?, error=?, "
                        "started_at=NULL, next_attempt_at=?, heartbeat_at=? WHERE id=?",
                        (
                            f"Retrying after an error (attempt {attempts + 1} of {self.max_attempts}).",
                            safe,
                            next_attempt,
                            utcnow(),
                            job_id,
                        ),
                    )
                    self.app.logger.warning(
                        "Job %s requeued in %.2fs after an unexpected error (attempt %s/%s).",
                        job_id, delay, attempts, self.max_attempts,
                    )
                else:
                    conn.execute(
                        "UPDATE jobs SET status='FAILED', error=?, message='Conversion failed.', "
                        "completed_at=?, heartbeat_at=?, next_attempt_at=NULL WHERE id=?",
                        (safe, utcnow(), utcnow(), job_id),
                    )
                    log_event(
                        conn,
                        "job_dead_letter",
                        f"Job moved to dead-letter queue after {attempts} attempt(s): {safe[:160]}",
                        row["user_id"],
                    )
                conn.commit()
            except Exception:
                try:
                    conn.rollback()
                except Exception:
                    pass
                self.app.logger.exception("Could not record the worker failure for job %s", job_id)

    def _db(self, operation, label="worker"):
        """Run one short database operation; the connection returns at context exit."""
        with self.app.app_context():
            return operation(get_db(label))

    def _cancel(self, conn, job_id: str, message: str) -> None:
        conn.execute(
            "UPDATE jobs SET status='CANCELLED', message=?, completed_at=?, heartbeat_at=? WHERE id=?",
            (message, utcnow(), utcnow(), job_id),
        )
        conn.commit()

    def _process(self, job_id: str) -> None:
        row = self._db(lambda conn: query_one(conn, "SELECT * FROM jobs WHERE id=?", (job_id,)), "job:load")
        if row is None or row["status"] in TERMINAL_STATUSES or row["status"] != "VALIDATING":
            return
        if row["cancel_requested"]:
            self._db(lambda conn: self._cancel(conn, job_id, "Cancelled before processing."), "job:cancel")
            return

        # FREE jobs sit in the standard queue for a short deliberate delay.
        # Paid tiers store priority > 0 and start immediately.
        if int(row["attempts"] or 1) <= 1:
            delay_ms = self._standard_queue_delay_ms(row["priority"])
            if delay_ms and not self._wait_in_standard_queue(job_id, delay_ms):
                return

        tool = TOOL_MAP.get(row["tool_id"])
        if tool is None:
            self._db(lambda conn: self._fail(conn, job_id, row["user_id"], "Unknown tool.", 25, "Job"))
            return

        job_dir = Path(self.app.config["UPLOAD_ROOT"]) / job_id
        source_dir = job_dir / "source"
        output_dir = job_dir / "output"
        names = json.loads(row["source_names"])
        extensions = [Path(name).suffix.lower() for name in names]
        paths = [str(source_dir / f"{index + 1:03d}{ext}") for index, ext in enumerate(extensions)]
        if not all(Path(path).is_file() for path in paths):
            self._db(lambda conn: self._fail(
                conn, job_id, row["user_id"],
                "The uploaded source files are no longer available. Please upload them again.",
                25, tool["name"],
            ))
            return
        if int(row["attempts"] or 1) > 1:
            shutil.rmtree(output_dir, ignore_errors=True)
        output_dir.mkdir(parents=True, exist_ok=True)

        def mark_processing(conn) -> None:
            now = utcnow()
            conn.execute(
                "UPDATE jobs SET status='PROCESSING', progress=35, message='Processing files…', "
                "started_at=COALESCE(started_at, ?), heartbeat_at=? WHERE id=?",
                (now, now, job_id),
            )
            conn.commit()

        self._db(mark_processing, "job:start")
        self.app.logger.info("Job %s started (%s, attempt %s).", job_id, tool["id"], row["attempts"])
        progress_value = 35
        deadline = time.monotonic() + self.job_timeout

        def progress(percent: int, message: str) -> None:
            nonlocal progress_value
            if time.monotonic() > deadline:
                raise ProcessingTimeout("Processing exceeded the time limit. Try a smaller file or a simpler tool.")
            value = max(progress_value, min(99, int(percent)))

            def update(conn) -> int:
                updated = conn.execute(
                    "UPDATE jobs SET progress=?, message=?, heartbeat_at=? WHERE id=? AND cancel_requested=0",
                    (value, message[:200], utcnow(), job_id),
                )
                conn.commit()
                return updated.rowcount

            if not self._db(update, "job:progress"):
                raise ConversionCancelled("Conversion was cancelled.")
            progress_value = value

        def cancelled() -> bool:
            if time.monotonic() > deadline:
                raise ProcessingTimeout("Processing exceeded the time limit. Try a smaller file or a simpler tool.")
            current = self._db(lambda conn: query_one(conn, "SELECT cancel_requested FROM jobs WHERE id=?", (job_id,)))
            return bool(current and current["cancel_requested"])

        try:
            output_path, output_name = convert(
                tool, paths, json.loads(row["options"] or "{}"), str(output_dir),
                progress, cancelled, names,
            )

            def mark_finalizing(conn) -> None:
                conn.execute(
                    "UPDATE jobs SET status='FINALIZING', progress=96, message='Verifying the generated file…', heartbeat_at=? WHERE id=?",
                    (utcnow(), job_id),
                )
                conn.commit()

            self._db(mark_finalizing, "job:finalize")
            progress_value = 96
            problem = verify_output(output_path)
            if problem:
                raise ValueError(f"The generated file could not be verified: {problem}")
            size = Path(output_path).stat().st_size

            def mark_completed(conn) -> None:
                conn.execute(
                    """UPDATE jobs SET status='COMPLETED', progress=100, message='Conversion complete.',
                       error=NULL, output_name=?, output_path=?, output_bytes=?, completed_at=?, heartbeat_at=? WHERE id=?""",
                    (output_name, output_path, size, utcnow(), utcnow(), job_id),
                )
                conn.commit()
                log_event(conn, "job_completed", f"{tool['name']} completed: {output_name}", row["user_id"])

            self._db(mark_completed, "job:complete")
            self.app.logger.info("Job %s completed (%s).", job_id, tool["id"])
        except ConversionCancelled:
            self._db(lambda conn: self._cancel(conn, job_id, "Cancelled by user."), "job:cancel")
            self.app.logger.info("Job %s cancelled.", job_id)
        except Exception as exc:
            self._db(lambda conn: self._handle_conversion_failure(conn, job_id, exc, progress_value), "job:fail")

    def _handle_conversion_failure(self, conn, job_id: str, exc: Exception, progress_value: int) -> None:
        row = query_one(conn, "SELECT attempts,user_id,status FROM jobs WHERE id=?", (job_id,))
        if row is None or row["status"] in TERMINAL_STATUSES:
            conn.rollback()
            return
        safe = _safe_error(exc, self.app.config["UPLOAD_ROOT"])
        attempts = int(row["attempts"] or 1)
        retryable = not isinstance(exc, (ValueError, ProcessingTimeout))
        if retryable and attempts < self.max_attempts:
            delay = self._retry_delay(attempts)
            next_attempt = future_utc_iso(delay)
            conn.execute(
                "UPDATE jobs SET status='QUEUED', progress=15, message=?, error=?, "
                "started_at=NULL, next_attempt_at=?, heartbeat_at=? WHERE id=?",
                (
                    f"Retrying after a temporary error (attempt {attempts + 1} of {self.max_attempts}).",
                    safe,
                    next_attempt,
                    utcnow(),
                    job_id,
                ),
            )
            log_event(
                conn,
                "job_retry",
                f"Retry {attempts + 1}/{self.max_attempts} in {delay:.1f}s: {safe[:200]}",
                row["user_id"],
            )
            self.app.logger.warning(
                "Job %s requeued in %.2fs (attempt %s/%s): %s",
                job_id, delay, attempts, self.max_attempts, safe[:200],
            )
        else:
            conn.execute(
                "UPDATE jobs SET status='FAILED', error=?, message='Conversion failed.', progress=?, "
                "completed_at=?, heartbeat_at=?, next_attempt_at=NULL WHERE id=?",
                (safe, progress_value, utcnow(), utcnow(), job_id),
            )
            log_event(conn, "job_failed", f"Job failed: {safe[:200]}", row["user_id"])
            if retryable and attempts >= self.max_attempts:
                log_event(
                    conn,
                    "job_dead_letter",
                    f"Job {job_id} moved to dead-letter queue after {attempts} attempt(s): {safe[:160]}",
                    row["user_id"],
                )
            self.app.logger.error("Job %s failed: %s", job_id, safe[:200])

    @staticmethod
    def _fail(conn, job_id: str, user_id: str, message: str, progress: int, tool_name: str) -> None:
        conn.execute(
            "UPDATE jobs SET status='FAILED', error=?, message='Conversion failed.', progress=?, completed_at=?, heartbeat_at=? WHERE id=?",
            (message[:500], progress, utcnow(), utcnow(), job_id),
        )
        log_event(conn, "job_failed", f"{tool_name} failed: {message[:200]}", user_id)
        conn.commit()


def _safe_error(exc: Exception, upload_root: str) -> str:
    """Keep useful messages, but never expose server paths or connection details."""
    message = str(exc) or type(exc).__name__
    for prefix in {upload_root, str(Path(upload_root)), str(Path(upload_root).parent)}:
        if prefix:
            message = message.replace(prefix, "[file]")
    message = re.sub(r"[A-Za-z]:\\[^\s'\"]+", "[path]", message)
    message = re.sub(r"/(?:[\w.\-]+/)+[\w.\-]+", "[path]", message)
    return (message.strip() or type(exc).__name__)[:300]


def verify_output(path: str) -> str | None:
    file = Path(path)
    if not file.is_file() or file.stat().st_size == 0:
        return "the output file is empty"
    with open(path, "rb") as handle:
        head = handle.read(16)
    suffix = file.suffix.lower()
    expected = {
        ".pdf": head.startswith(b"%PDF"),
        ".png": head.startswith(b"\x89PNG"),
        ".jpg": head.startswith(b"\xff\xd8"),
        ".zip": head.startswith(b"PK"),
        ".docx": head.startswith(b"PK"),
        ".xlsx": head.startswith(b"PK"),
        ".pptx": head.startswith(b"PK"),
        ".webp": head.startswith(b"RIFF") and b"WEBP" in head,
    }
    if suffix in expected and not expected[suffix]:
        return f"unexpected file signature for {suffix}"
    if suffix == ".pdf":
        try:
            document = fitz.open(path)
            try:
                if document.page_count < 1:
                    return "the generated PDF has no pages"
            finally:
                document.close()
        except Exception:
            return "the generated PDF could not be opened"
    elif suffix in {".png", ".jpg", ".jpeg", ".webp", ".bmp"}:
        try:
            with Image.open(path) as image:
                image.load()
                if image.width < 1 or image.height < 1:
                    return "the generated image has no pixels"
        except Exception:
            return "the generated image could not be decoded"
    elif suffix in {".docx", ".xlsx", ".pptx"}:
        required = {".docx": "word/document.xml", ".xlsx": "xl/workbook.xml", ".pptx": "ppt/presentation.xml"}[suffix]
        try:
            with zipfile.ZipFile(path) as archive:
                if required not in archive.namelist():
                    return f"the generated {suffix[1:]} is missing required content"
        except zipfile.BadZipFile:
            return f"the generated {suffix[1:]} is not a valid archive"
    elif suffix == ".zip":
        try:
            with zipfile.ZipFile(path) as archive:
                if not archive.namelist():
                    return "the generated ZIP archive is empty"
        except zipfile.BadZipFile:
            return "the generated ZIP archive is invalid"
    elif suffix in {".txt", ".csv"}:
        try:
            file.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            return "text output is not valid UTF-8"
    return None
