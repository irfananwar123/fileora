from __future__ import annotations

import base64
import io
import json
import os
import queue
import re
import shutil
import threading
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import Blueprint, abort, current_app, g, jsonify, request, send_file, session
from PIL import Image, UnidentifiedImageError
from werkzeug.utils import secure_filename
import pymupdf as fitz

from .converters import ConversionCancelled, MAX_IMAGE_PIXELS, convert
from .db import get_db, log_event, query_all, query_one, setting, utcnow
from .security import current_user, login_required, new_id
from .tools import TOOL_MAP

jobs_bp = Blueprint("jobs", __name__)

ACTIVE_STATUSES = ("QUEUED", "VALIDATING", "PROCESSING", "FINALIZING")
TERMINAL_STATUSES = ("COMPLETED", "FAILED", "CANCELLED")
IMAGE_FORMATS = {".jpg": {"JPEG"}, ".jpeg": {"JPEG"}, ".png": {"PNG"}, ".webp": {"WEBP"}, ".bmp": {"BMP"}}
STALE_JOB_MINUTES = max(5, int(os.environ.get("FILEORA_STALE_JOB_MINUTES", "20")))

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


@jobs_bp.route("/api/files/inspect", methods=["POST"])
@login_required
def inspect_file():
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


@jobs_bp.route("/api/jobs", methods=["POST"])
@login_required
def create_job():
    user = current_user()
    tool = TOOL_MAP.get(request.form.get("tool_id", ""))
    if tool is None:
        return jsonify({"error": "Unknown tool."}), 400
    uploads = [item for item in request.files.getlist("files") if item and item.filename]
    if not uploads:
        return jsonify({"error": "Select at least one file."}), 400
    max_files = 10 if tool["multiple"] else 1
    if len(uploads) > max_files:
        return jsonify({"error": f"This tool accepts {max_files} file{'s' if max_files > 1 else ''} at a time."}), 400
    options = _json_options(request.form.get("options", "{}"))

    job_id = new_id()
    job_dir = Path(current_app.config["UPLOAD_ROOT"]) / job_id
    source_dir = job_dir / "source"
    source_dir.mkdir(parents=True, exist_ok=True)

    names: list[str] = []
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
        total_bytes += size

    conn = get_db()
    conn.execute(
        """INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,
           progress,message,options,created_at,heartbeat_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            job_id, user["id"], tool["id"], "QUEUED",
            json.dumps(names), len(names), total_bytes, 15,
            "Queued for processing.", json.dumps(options), utcnow(), utcnow(),
        ),
    )
    log_event(conn, "job_created", f"{tool['name']} queued with {len(names)} file(s)", user["id"], request.remote_addr)
    current_app.extensions["job_manager"].enqueue(job_id)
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


@jobs_bp.route("/api/jobs/<job_id>/download")
@login_required
def download_job(job_id: str):
    row = _load_job(job_id)
    if not row["output_path"] or not Path(row["output_path"]).is_file():
        abort(404)
    user = current_user()
    log_event(get_db(), "download", f"Downloaded {row['output_name'] or job_id}", user["id"], request.remote_addr)
    return send_file(row["output_path"], as_attachment=True, download_name=row["output_name"] or "fileora-output")


class JobManager:
    def __init__(self, app):
        self.app = app
        self.queue: queue.Queue[str | None] = queue.Queue()
        self.threads: list[threading.Thread] = []
        self.running = False
        self.stop_event = threading.Event()

    def start(self) -> None:
        self._recover_stale_jobs()
        self._cleanup_expired()
        self.running = True
        for index in range(2):
            thread = threading.Thread(target=self._worker, name=f"fileora-worker-{index}", daemon=True)
            thread.start()
            self.threads.append(thread)
        cleanup = threading.Thread(target=self._cleanup_loop, name="fileora-cleanup", daemon=True)
        cleanup.start()
        self.threads.append(cleanup)

    def stop(self) -> None:
        if not self.running:
            return
        self.running = False
        self.stop_event.set()
        for _ in range(2):
            self.queue.put(None)

    def enqueue(self, job_id: str) -> None:
        self.queue.put(job_id)

    def _cleanup_loop(self) -> None:
        while not self.stop_event.wait(3600):
            self._cleanup_expired()

    def _recover_stale_jobs(self) -> None:
        """Fail jobs interrupted by a Render restart instead of leaving them at 10%."""
        with self.app.app_context():
            conn = get_db()
            cutoff = (datetime.now(timezone.utc) - timedelta(minutes=STALE_JOB_MINUTES)).isoformat()
            try:
                result = conn.execute(
                    "UPDATE jobs SET status='FAILED', error=?, message='Job interrupted.', completed_at=?, heartbeat_at=? "
                    "WHERE status IN ('QUEUED','VALIDATING','PROCESSING','FINALIZING') "
                    "AND COALESCE(heartbeat_at, started_at, created_at) < ?",
                    ("The server restarted before this job finished. Please retry.", utcnow(), utcnow(), cutoff),
                )
                conn.commit()
                if result.rowcount:
                    self.app.logger.warning("Marked %s stale job(s) as failed after restart.", result.rowcount)
            except Exception:
                conn.rollback()
                self.app.logger.exception("Could not recover stale jobs")

    def _cleanup_expired(self) -> None:
        with self.app.app_context():
            conn = get_db()
            try:
                hours = int(setting(conn, "retention_hours", "24"))
                cutoff = (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()
                rows = query_all(conn, "SELECT id,output_path FROM jobs WHERE completed_at IS NOT NULL AND completed_at < ?", (cutoff,))
                for row in rows:
                    if row["output_path"]:
                        shutil.rmtree(Path(row["output_path"]).parent.parent, ignore_errors=True)
                conn.execute(
                    "UPDATE jobs SET output_path=NULL, output_name=NULL, output_bytes=NULL, message='Output expired and was removed.' WHERE completed_at IS NOT NULL AND completed_at < ?",
                    (cutoff,),
                )
                conn.commit()
            except Exception:
                conn.rollback()

    def _worker(self) -> None:
        while True:
            job_id = self.queue.get()
            if job_id is None:
                self.queue.task_done()
                break
            try:
                self._process(job_id)
            except Exception as exc:  # Keep the worker alive on unexpected errors.
                with self.app.app_context():
                    conn = get_db()
                    try:
                        safe = _safe_error(exc, current_app.config["UPLOAD_ROOT"])
                        conn.execute(
                            "UPDATE jobs SET status='FAILED', error=?, message='Conversion failed.', completed_at=?, heartbeat_at=? "
                            "WHERE id=? AND status NOT IN ('COMPLETED','FAILED','CANCELLED')",
                            (safe, utcnow(), utcnow(), job_id),
                        )
                        conn.commit()
                    except Exception:
                        conn.rollback()
            finally:
                self.queue.task_done()

    def _process(self, job_id: str) -> None:
        with self.app.app_context():
            conn = get_db()
            row = query_one(conn, "SELECT * FROM jobs WHERE id=?", (job_id,))
            if row is None or row["status"] in TERMINAL_STATUSES:
                return
            if row["cancel_requested"]:
                conn.execute(
                    "UPDATE jobs SET status='CANCELLED', message='Cancelled before processing.', completed_at=?, heartbeat_at=? WHERE id=?",
                    (utcnow(), utcnow(), job_id),
                )
                conn.commit()
                return

            # Claim atomically so another Gunicorn worker can never process the same job twice.
            claimed = conn.execute(
                "UPDATE jobs SET status='VALIDATING', progress=25, message='Validating conversion options…', heartbeat_at=? "
                "WHERE id=? AND status='QUEUED'",
                (utcnow(), job_id),
            )
            conn.commit()
            if not claimed.rowcount:
                return
            row = query_one(conn, "SELECT * FROM jobs WHERE id=?", (job_id,))
            tool = TOOL_MAP.get(row["tool_id"])
            if tool is None:
                self._fail(conn, job_id, row["user_id"], "Unknown tool.", 25, "Job")
                return

            job_dir = Path(self.app.config["UPLOAD_ROOT"]) / job_id
            source_dir = job_dir / "source"
            output_dir = job_dir / "output"
            output_dir.mkdir(parents=True, exist_ok=True)
            names = json.loads(row["source_names"])
            extensions = [Path(name).suffix.lower() for name in names]
            paths = [str(source_dir / f"{index + 1:03d}{ext}") for index, ext in enumerate(extensions)]
            if not all(Path(path).is_file() for path in paths):
                self._fail(conn, job_id, row["user_id"], "The uploaded source files are no longer available. Please upload them again.", 25, tool["name"])
                return

            now = utcnow()
            conn.execute(
                "UPDATE jobs SET status='PROCESSING', progress=35, message='Processing files…', started_at=COALESCE(started_at, ?), heartbeat_at=? WHERE id=?",
                (now, now, job_id),
            )
            conn.commit()
            progress_value = 35

            def progress(percent: int, message: str) -> None:
                nonlocal progress_value
                value = max(progress_value, min(99, int(percent)))
                updated = conn.execute(
                    "UPDATE jobs SET progress=?, message=?, heartbeat_at=? WHERE id=? AND cancel_requested=0",
                    (value, message[:200], utcnow(), job_id),
                )
                conn.commit()
                if not updated.rowcount:
                    raise ConversionCancelled("Conversion was cancelled.")
                progress_value = value

            def cancelled() -> bool:
                current = query_one(conn, "SELECT cancel_requested FROM jobs WHERE id=?", (job_id,))
                return bool(current and current["cancel_requested"])

            try:
                output_path, output_name = convert(
                    tool, paths, json.loads(row["options"] or "{}"), str(output_dir),
                    progress, cancelled, names,
                )
                conn.execute(
                    "UPDATE jobs SET status='FINALIZING', progress=96, message='Verifying the generated file…', heartbeat_at=? WHERE id=?",
                    (utcnow(), job_id),
                )
                conn.commit()
                progress_value = 96
                problem = verify_output(output_path)
                if problem:
                    raise ValueError(f"The generated file could not be verified: {problem}")
                size = Path(output_path).stat().st_size
                conn.execute(
                    """UPDATE jobs SET status='COMPLETED', progress=100, message='Conversion complete.',
                       output_name=?, output_path=?, output_bytes=?, completed_at=?, heartbeat_at=? WHERE id=?""",
                    (output_name, output_path, size, utcnow(), utcnow(), job_id),
                )
                log_event(conn, "job_completed", f"{tool['name']} completed: {output_name}", row["user_id"])
            except ConversionCancelled:
                conn.execute(
                    "UPDATE jobs SET status='CANCELLED', message='Cancelled by user.', completed_at=?, heartbeat_at=? WHERE id=?",
                    (utcnow(), utcnow(), job_id),
                )
                log_event(conn, "job_cancelled", f"{tool['name']} cancelled", row["user_id"])
            except Exception as exc:
                safe = _safe_error(exc, self.app.config["UPLOAD_ROOT"])
                conn.execute(
                    "UPDATE jobs SET status='FAILED', error=?, message='Conversion failed.', progress=?, completed_at=?, heartbeat_at=? WHERE id=?",
                    (safe, progress_value, utcnow(), utcnow(), job_id),
                )
                log_event(conn, "job_failed", f"{tool['name']} failed: {safe[:200]}", row["user_id"])
            conn.commit()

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
    elif suffix in {".docx", ".xlsx"}:
        required = "word/document.xml" if suffix == ".docx" else "xl/workbook.xml"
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
