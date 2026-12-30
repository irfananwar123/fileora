"""Fileora regression tests: real files, real conversions, real job states.

Run on SQLite (default):
    python -m unittest discover -s tests -p "test_*.py"

Run on PostgreSQL:
    $env:FILEORA_TEST_DATABASE_URL="postgresql://user:pass@host/db"
    $env:FILEORA_DB_SSLMODE="require"
    python -m unittest discover -s tests -p "test_*.py"

The PostgreSQL database is used as-is; run against a dedicated test database.
"""

from __future__ import annotations

import io
import os
import re
import struct
import sys
import tempfile
import time
import unittest
import uuid
import zipfile
import zlib
from pathlib import Path
from unittest.mock import MagicMock, patch

from PIL import Image
from pptx import Presentation
from pptx.util import Inches

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fileora import create_app  # noqa: E402
from fileora.config import DevelopmentConfig  # noqa: E402
from fileora.db import build_dsn, connect_db, query_one, utcnow  # noqa: E402


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def header_only_png(width: int, height: int) -> bytes:
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(b"\x00" + b"\x00" * (width * 3))
    return b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", idat) + png_chunk(b"IEND", b"")


def image_bytes(fmt: str, size=(640, 480), mode="RGB", color=(120, 60, 20)) -> bytes:
    out = io.BytesIO()
    Image.new(mode, size, color).save(out, format=fmt)
    return out.getvalue()


def pptx_bytes() -> bytes:
    presentation = Presentation()
    first = presentation.slides.add_slide(presentation.slide_layouts[1])
    first.shapes.title.text = "Quarterly report"
    body = first.placeholders[1].text_frame
    body.text = "Revenue up"
    body.add_paragraph().text = "Costs down"
    second = presentation.slides.add_slide(presentation.slide_layouts[5])
    second.shapes.title.text = "Regions"
    table = second.shapes.add_table(2, 2, Inches(1), Inches(1), Inches(4), Inches(1)).table
    table.cell(0, 0).text = "Region"
    table.cell(0, 1).text = "Share"
    table.cell(1, 0).text = "North"
    table.cell(1, 1).text = "42%"
    out = io.BytesIO()
    presentation.save(out)
    return out.getvalue()


def pdf_bytes(pages: tuple[str, ...] = (
    "Alpha first page reports quarterly revenue growth for the team.",
    "Beta second page explains operating costs and hiring plans.",
    "Gamma third page summarizes regional performance and outlook.",
)) -> bytes:
    from reportlab.pdfgen import canvas as pdf_canvas

    buffer = io.BytesIO()
    pdf = pdf_canvas.Canvas(buffer)
    for index, text in enumerate(pages):
        pdf.setFont("Helvetica", 13)
        pdf.drawString(72, 720, text)
        pdf.drawString(72, 700, f"Detail marker page {index + 1} for summary coverage.")
        pdf.showPage()
    pdf.save()
    return buffer.getvalue()


class DatabaseUrlTests(unittest.TestCase):
    def test_neon_pooler_host_is_rewritten_to_direct(self):
        url = (
            "postgresql://demo_user:fake-pass@ep-example-123456-pooler.us-east-2.aws.neon.tech/"
            "neondb?sslmode=require&channel_binding=require"
        )
        dsn = build_dsn(url)
        self.assertIn("@ep-example-123456.us-east-2.aws.neon.tech/neondb", dsn)
        self.assertIn("demo_user:fake-pass@", dsn)
        self.assertIn("sslmode=require", dsn)
        self.assertIn("channel_binding=require", dsn)

    def test_other_pooler_hosts_and_sslmode_are_preserved(self):
        url = "postgresql://user:pass@my-pooler.internal.example/appdb"
        dsn = build_dsn(url, "require")
        self.assertEqual(dsn, "postgresql://user:pass@my-pooler.internal.example/appdb?sslmode=require")


class FileoraRegressionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="fileora-tests-")
        base = Path(cls.tmp.name)

        class TestConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "test-secret"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = os.environ.get("FILEORA_TEST_DATABASE_URL", "").strip()
            DB_SSLMODE = os.environ.get("FILEORA_DB_SSLMODE", "").strip()
            DB_POOL_MIN = 1
            DB_POOL_MAX = 3
            DB_POOL_TIMEOUT = 1
            PROXY_COUNT = 0
            JOB_WORKERS = 2
            JOB_MAX_ATTEMPTS = 2
            JOB_POLL_SECONDS = 0.2
            MAX_PENDING_JOBS = 50

        cls.app = create_app(TestConfig)
        cls.app.add_url_rule("/boom-test", "boom_test", lambda: (_ for _ in ()).throw(RuntimeError("boom")))
        cls.client = cls.app.test_client()
        token = cls.csrf("/login")
        response = cls.client.post("/login", data={"csrf_token": token, "email": "demo@fileora.app",
                                                   "password": "demo12345"}, follow_redirects=False)
        assert response.status_code == 302, response.status_code

    @classmethod
    def tearDownClass(cls):
        cls.app.extensions["job_manager"].stop()
        if "db_pool" in cls.app.extensions:
            cls.app.extensions["db_pool"].close()
        cls.tmp.cleanup()

    @classmethod
    def csrf(cls, path="/login") -> str:
        return re.search(r'name="csrf-token" content="([^"]+)"', cls.client.get(path).text).group(1)

    def submit(self, tool_id: str, filename: str, content: bytes, mime: str, options: str = "{}"):
        return self.client.post("/api/jobs", data={
            "tool_id": tool_id, "options": options,
            "files": (io.BytesIO(content), filename, mime),
        }, headers={"X-CSRF-Token": self.csrf(f"/tools/{tool_id}")})

    def wait(self, job_id: str, limit: int = 300) -> dict:
        status = {}
        for _ in range(limit):
            status = self.client.get("/api/jobs/" + job_id).json
            if status["status"] in {"COMPLETED", "FAILED", "CANCELLED"}:
                return status
            time.sleep(0.05)
        self.fail(f"job {job_id} did not reach a terminal state: {status}")

    def download(self, job: dict) -> bytes:
        response = self.client.get(job["download_url"])
        try:
            self.assertEqual(response.status_code, 200)
            return response.data
        finally:
            response.close()

    def insert_job(self, status="QUEUED", attempts=0, heartbeat=None, tool_id="resize-image",
                   options='{"width":"64"}', source=True) -> str:
        """Insert a job directly, as if it had been accepted before a restart."""
        with self.app.app_context():
            conn = connect_db()
            try:
                owner = query_one(conn, "SELECT id FROM users WHERE LOWER(email)=LOWER(?)", ("demo@fileora.app",))
                job_id = uuid.uuid4().hex
                source_dir = Path(self.app.config["UPLOAD_ROOT"]) / job_id / "source"
                source_dir.mkdir(parents=True, exist_ok=True)
                if source:
                    (source_dir / "001.png").write_bytes(image_bytes("PNG", size=(200, 100)))
                now = utcnow()
                conn.execute(
                    "INSERT INTO jobs (id,user_id,tool_id,status,source_names,source_count,total_bytes,"
                    "progress,message,options,created_at,started_at,heartbeat_at,attempts) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (job_id, owner["id"], tool_id, status, '["resume.png"]', 1, 100, 15,
                     "Queued for processing.", options, now,
                     now if status in {"PROCESSING", "FINALIZING"} else None,
                     heartbeat or now, attempts),
                )
                conn.commit()
                return job_id
            finally:
                conn.close()

    def test_queued_job_is_picked_up_from_database(self):
        # Regression for the reported bug: the old in-memory queue lost this row
        # on restart, leaving it at "Queued / 15%" forever. The database is now the queue.
        job_id = self.insert_job(status="QUEUED")
        job = self.wait(job_id, limit=600)
        self.assertEqual(job["status"], "COMPLETED", job)
        self.assertEqual(job["progress"], 100)

    def test_interrupted_job_is_recovered(self):
        from datetime import datetime, timedelta, timezone
        old = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat(timespec="seconds")
        job_id = self.insert_job(status="PROCESSING", attempts=0, heartbeat=old)
        self.app.extensions["job_manager"]._recover_interrupted_jobs()
        job = self.wait(job_id, limit=600)
        self.assertEqual(job["status"], "COMPLETED", job)

    def test_bounded_retries_on_temporary_failure(self):
        from unittest.mock import patch
        with patch("fileora.jobs.convert", side_effect=RuntimeError("temporary worker failure")):
            response = self.submit("resize-image", "retry.png", image_bytes("PNG"), "image/png", '{"width":"32"}')
            self.assertEqual(response.status_code, 202)
            job = self.wait(response.json["id"], limit=1200)
        self.assertEqual(job["status"], "FAILED", job)
        self.assertIn("temporary worker failure", job["error"])
        with self.app.app_context():
            conn = connect_db()
            try:
                row = query_one(conn, "SELECT attempts,status FROM jobs WHERE id=?", (job["id"],))
            finally:
                conn.close()
        self.assertEqual(row["status"], "FAILED")
        self.assertEqual(row["attempts"], 2)

    def test_cancel_queued_job(self):
        from unittest.mock import patch
        with patch("fileora.jobs.JobManager._claim_next_job", return_value=None):
            job_id = self.insert_job(status="QUEUED")
            response = self.client.post(f"/api/jobs/{job_id}/cancel", headers={"X-CSRF-Token": self.csrf("/")})
            self.assertEqual(response.status_code, 200, response.text)
        with self.app.app_context():
            conn = connect_db()
            try:
                row = query_one(conn, "SELECT status FROM jobs WHERE id=?", (job_id,))
            finally:
                conn.close()
        self.assertEqual(row["status"], "CANCELLED")

    def test_progress_is_monotonic_and_100_only_when_completed(self):
        from reportlab.pdfgen import canvas as pdf_canvas
        buffer = io.BytesIO()
        pdf = pdf_canvas.Canvas(buffer)
        for index in range(5):
            pdf.drawString(72, 720, f"Page {index + 1}")
            pdf.showPage()
        pdf.save()
        response = self.submit("pdf-to-png", "pages.pdf", buffer.getvalue(), "application/pdf", '{"dpi":"300"}')
        self.assertEqual(response.status_code, 202)
        job_id = response.json["id"]
        seen = []
        for _ in range(600):
            job = self.client.get("/api/jobs/" + job_id).json
            seen.append((job["status"], job["progress"]))
            if job["status"] in {"COMPLETED", "FAILED", "CANCELLED"}:
                break
            time.sleep(0.01)
        values = [progress for _, progress in seen]
        self.assertEqual(values, sorted(values), seen)
        for status, progress in seen:
            if progress == 100:
                self.assertEqual(status, "COMPLETED")
        self.assertEqual(seen[-1][0], "COMPLETED", seen[-1])

    def test_multiple_jobs_complete(self):
        job_ids = [self.submit("resize-image", f"multi-{index}.png", image_bytes("PNG"),
                               "image/png", '{"width":"48"}').json["id"] for index in range(3)]
        for job_id in job_ids:
            self.assertEqual(self.wait(job_id, limit=600)["status"], "COMPLETED")

    def tearDown(self):
        breaker = self.app.extensions.get("db_breaker")
        if breaker is not None:
            breaker.reset()

    def test_health(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["database"], "ok")

    def test_login_page_has_no_credentials(self):
        html = self.client.get("/login").text
        for needle in ("demo12345", "admin12345", "demo@fileora.app", "admin@fileora.app", "FILEORA_ADMIN_PASSWORD"):
            self.assertNotIn(needle, html)

    def test_resize_real_formats_and_modes(self):
        cases = {
            "photo.jpg": image_bytes("JPEG", mode="RGB"),
            "print.jpg": image_bytes("JPEG", mode="CMYK", color=(10, 20, 30, 5)),
            "alpha.png": image_bytes("PNG", mode="RGBA", color=(30, 60, 90, 128)),
            "palette.png": image_bytes("PNG", mode="P", color=3),
            "photo.webp": image_bytes("WEBP"),
            "bitmap.bmp": image_bytes("BMP"),
        }
        for name, content in cases.items():
            with self.subTest(name=name):
                mime = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "bmp": "image/bmp"}[name.rsplit(".", 1)[1]]
                response = self.submit("resize-image", name, content, mime, '{"width":"320"}')
                self.assertEqual(response.status_code, 202, response.text)
                job = self.wait(response.json["id"])
                self.assertEqual(job["status"], "COMPLETED", job)
                output = self.download(job)
                with Image.open(io.BytesIO(output)) as produced:
                    self.assertEqual(produced.width, 320)
                    self.assertGreater(produced.height, 0)

    def test_resize_aspect_ratio_modes(self):
        content = image_bytes("PNG", size=(1600, 1200))
        job = self.wait(self.submit("resize-image", "wide.png", content, "image/png",
                                   '{"width":"800","height":"800"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        with Image.open(io.BytesIO(self.download(job))) as produced:
            self.assertEqual(produced.size, (800, 600))

        job = self.wait(self.submit("resize-image", "wide.png", content, "image/png",
                                   '{"width":"800","height":"800","keep_aspect":"0"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        with Image.open(io.BytesIO(self.download(job))) as produced:
            self.assertEqual(produced.size, (800, 800))

    def test_resize_rejects_corrupt_and_oversized_files(self):
        corrupt = b"\x89PNG\r\n\x1a\n" + b"garbage" * 50
        response = self.submit("resize-image", "corrupt.png", corrupt, "image/png")
        self.assertEqual(response.status_code, 400)
        self.assertIn("could not be read", response.json["error"])

        response = self.submit("resize-image", "huge.png", header_only_png(10000, 5000), "image/png")
        self.assertEqual(response.status_code, 400)
        self.assertIn("too large", response.json["error"])

    def test_failed_job_reports_stage_progress_and_error(self):
        response = self.submit("resize-image", "wide.png", image_bytes("PNG"), "image/png", '{"width":"","height":""}')
        self.assertEqual(response.status_code, 202)
        job = self.wait(response.json["id"])
        self.assertEqual(job["status"], "FAILED")
        self.assertGreaterEqual(job["progress"], 25)
        self.assertIn("width", (job["error"] or "").lower())

    def test_pptx_to_text_and_pdf(self):
        content = pptx_bytes()
        job = self.wait(self.submit("pptx-to-text", "deck.pptx", content,
                                   "application/vnd.openxmlformats-officedocument.presentationml.presentation").json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        text = self.download(job).decode("utf-8")
        for expected in ("Quarterly report", "Revenue up", "Costs down", "--- Slide 2 ---", "Region", "42%"):
            self.assertIn(expected, text)

        job = self.wait(self.submit("pptx-to-pdf", "deck.pptx", content,
                                   "application/vnd.openxmlformats-officedocument.presentationml.presentation").json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        pdf = self.download(job)
        self.assertTrue(pdf.startswith(b"%PDF"))
        from pypdf import PdfReader
        self.assertEqual(len(PdfReader(io.BytesIO(pdf)).pages), 2)

        response = self.submit("pptx-to-text", "broken.pptx", b"PK\x03\x04broken", "application/octet-stream")
        self.assertEqual(response.status_code, 400)

    def test_current_user_closes_connection_on_success_and_error(self):
        from flask import session

        import fileora.security as security

        row = {"id": "u1", "name": "User", "email": "u@example.test", "role": "user",
               "plan": "Free", "created_at": "", "last_login_at": None}
        for outcome in (row, RuntimeError("database unavailable")):
            with self.app.test_request_context("/"):
                session["uid"] = "u1"
                conn = MagicMock()
                query = (patch("fileora.security.query_one", side_effect=outcome)
                         if isinstance(outcome, Exception)
                         else patch("fileora.security.query_one", return_value=outcome))
                with patch("fileora.security.connect_db", return_value=conn), query:
                    result = security.current_user()
                conn.close.assert_called_once()
                if isinstance(outcome, Exception):
                    self.assertIsNone(result)
                else:
                    self.assertEqual(result["id"], "u1")

    def test_protected_routes_fail_closed_on_database_error(self):
        with patch("fileora.security.connect_db", side_effect=RuntimeError("database unavailable")):
            page = self.client.get("/dashboard")
            self.assertEqual(page.status_code, 302)
            self.assertIn("/login", page.headers["Location"])
            api = self.client.get("/api/admin/summary")
            self.assertEqual(api.status_code, 401)

    def test_cross_user_job_access_denied(self):
        job = self.wait(self.submit("resize-image", "mine.png", image_bytes("PNG"), "image/png",
                                   '{"width":"100"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED")
        other = self.app.test_client()
        token = re.search(r'name="csrf-token" content="([^"]+)"', other.get("/login").text).group(1)
        other.post("/register", data={"csrf_token": token, "name": "Other User",
                                      "email": f"other-{uuid.uuid4().hex[:8]}@fileora.test", "password": "OtherPass123!"})
        self.assertEqual(other.get("/api/jobs/" + job["id"]).status_code, 404)
        self.assertEqual(other.get("/api/jobs/" + job["id"] + "/download").status_code, 404)

    def test_homepage_survives_database_error(self):
        with patch("fileora.security.connect_db", side_effect=RuntimeError("database unavailable")):
            response = self.client.get("/")
        self.assertEqual(response.status_code, 200)

    def test_login_reports_service_unavailable(self):
        fresh = self.app.test_client()
        token = re.search(r'name="csrf-token" content="([^"]+)"', fresh.get("/login").text).group(1)
        with patch("fileora.routes.get_db", side_effect=RuntimeError("database unavailable")):
            response = fresh.post("/login", data={"csrf_token": token, "email": "user@example.test",
                                                  "password": "whatever"})
        self.assertEqual(response.status_code, 503)
        self.assertIn(b"temporarily unavailable", response.data)

    def test_degraded_boot_recovers_when_database_returns(self):
        from fileora import initialize_database

        base = Path(self.tmp.name) / f"degraded-{uuid.uuid4().hex[:6]}"
        base.mkdir()

        class DegradedConfig(DevelopmentConfig):
            TESTING = True
            SECRET_KEY = "test-secret"
            FILEORA_ENV = "development"
            DATABASE = str(base / "test.db")
            FILEORA_UPLOAD_ROOT = str(base / "files")
            DATABASE_URL = ""
            PROXY_COUNT = 0
            JOB_WORKERS = 1
            JOB_POLL_SECONDS = 0.2

        with patch("fileora.init_db", side_effect=RuntimeError("database down")):
            degraded = create_app(DegradedConfig)
        try:
            self.assertFalse(degraded.extensions["db_initialized"])
            client = degraded.test_client()
            self.assertEqual(client.get("/health").status_code, 503)
            self.assertEqual(client.get("/").status_code, 200)
            with degraded.app_context():
                self.assertTrue(initialize_database(degraded))
            self.assertEqual(client.get("/health").status_code, 200)
        finally:
            degraded.extensions["job_manager"].stop()

    def test_rotate_extract_and_page_numbers(self):
        from pypdf import PdfReader
        import fitz

        content = pdf_bytes()
        job = self.wait(self.submit("rotate-pdf", "doc.pdf", content, "application/pdf",
                                   '{"angle":"90","pages":"2"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        reader = PdfReader(io.BytesIO(self.download(job)))
        self.assertEqual(reader.pages[0].rotation, 0)
        self.assertEqual(reader.pages[1].rotation, 90)

        job = self.wait(self.submit("extract-pdf-pages", "doc.pdf", content, "application/pdf",
                                   '{"pages":"1,3"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        reader = PdfReader(io.BytesIO(self.download(job)))
        self.assertEqual(len(reader.pages), 2)
        self.assertIn("Alpha", reader.pages[0].extract_text())
        self.assertIn("Gamma", reader.pages[1].extract_text())

        bad = self.wait(self.submit("extract-pdf-pages", "doc.pdf", content, "application/pdf",
                                   '{"pages":"9-12"}').json["id"])
        self.assertEqual(bad["status"], "FAILED", bad)

        job = self.wait(self.submit("add-page-numbers", "doc.pdf", content, "application/pdf",
                                   '{"font_size":"14","start_number":"5"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        document = fitz.open(stream=self.download(job), filetype="pdf")
        try:
            texts = [document.load_page(index).get_text("text") for index in range(document.page_count)]
        finally:
            document.close()
        self.assertEqual(len(texts), 3)
        self.assertIn("5", texts[0])
        self.assertIn("6", texts[1])
        self.assertIn("7", texts[2])

    def test_protect_and_unlock_pdf(self):
        from pypdf import PdfReader

        content = pdf_bytes()
        job = self.wait(self.submit("protect-pdf", "doc.pdf", content, "application/pdf",
                                   '{"password":"secret123"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        protected = self.download(job)
        reader = PdfReader(io.BytesIO(protected))
        self.assertTrue(reader.is_encrypted)
        self.assertEqual(reader.decrypt("wrong-password"), 0)
        self.assertNotEqual(reader.decrypt("secret123"), 0)

        job = self.wait(self.submit("unlock-pdf", "doc.pdf", protected, "application/pdf",
                                   '{"password":"wrong-password"}').json["id"])
        self.assertEqual(job["status"], "FAILED", job)
        self.assertIn("Incorrect password", job["error"] or "")

        job = self.wait(self.submit("unlock-pdf", "doc.pdf", protected, "application/pdf",
                                   '{"password":"secret123"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        reader = PdfReader(io.BytesIO(self.download(job)))
        self.assertFalse(reader.is_encrypted)
        self.assertIn("Alpha", reader.pages[0].extract_text())

        job = self.wait(self.submit("protect-pdf", "doc.pdf", content, "application/pdf",
                                   '{"password":"abc"}').json["id"])
        self.assertEqual(job["status"], "FAILED", job)
        self.assertIn("at least 4", (job["error"] or "").lower())

    def test_pdf_to_jpg_docx_summary_and_inspection(self):
        from docx import Document
        import fitz

        content = pdf_bytes()
        job = self.wait(self.submit("pdf-to-jpg", "doc.pdf", content, "application/pdf",
                                   '{"dpi":"96","quality":"75"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        with zipfile.ZipFile(io.BytesIO(self.download(job))) as archive:
            names = sorted(archive.namelist())
            self.assertEqual(len(names), 3)
            self.assertTrue(all(name.endswith(".jpg") for name in names))
            with Image.open(io.BytesIO(archive.read(names[0]))) as produced:
                self.assertEqual(produced.format, "JPEG")
                self.assertGreater(produced.width, 0)

        job = self.wait(self.submit("pdf-to-docx", "doc.pdf", content, "application/pdf").json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        document = Document(io.BytesIO(self.download(job)))
        doc_text = "\n".join(paragraph.text for paragraph in document.paragraphs)
        self.assertIn("Alpha", doc_text)
        self.assertIn("Gamma", doc_text)

        job = self.wait(self.submit("summarize-pdf", "doc.pdf", content, "application/pdf",
                                   '{"sentences":"3"}').json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        summary = self.download(job).decode("utf-8")
        self.assertTrue(summary.startswith("FILE TO PDF SUMMARY"))
        self.assertIn("Document: doc.pdf", summary)
        self.assertIn("Pages: 3", summary)
        self.assertIn("Detail marker page 1", summary)

        job = self.wait(self.submit("inspect-pdf", "doc.pdf", content, "application/pdf").json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        report = self.download(job).decode("utf-8")
        self.assertIn("File: doc.pdf", report)
        self.assertIn("Pages: 3", report)
        self.assertIn("Page 1:", report)

        job = self.wait(self.submit("compress-pdf", "doc.pdf", content, "application/pdf").json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        self.assertTrue(self.download(job).startswith(b"%PDF"))

        job = self.wait(self.submit("txt-to-pdf", "notes.txt", b"# Heading\n\nHello PDF world.\n", "text/plain").json["id"])
        self.assertEqual(job["status"], "COMPLETED", job)
        document = fitz.open(stream=self.download(job), filetype="pdf")
        try:
            text = "".join(document.load_page(index).get_text("text") for index in range(document.page_count))
        finally:
            document.close()
        self.assertIn("Hello PDF world.", text)

    def test_homepage_and_every_tool_page_render(self):
        from fileora.tools import TOOLS

        home = self.client.get("/")
        self.assertEqual(home.status_code, 200)
        html = home.text
        self.assertIn("data-live-panel", html)
        self.assertIn('id="fileora-tools"', html)
        self.assertIn("data-live-queue", html)
        for tool in TOOLS:
            self.assertIn(f'data-select-tool="{tool["id"]}"', html)
            page = self.client.get(f"/tools/{tool['id']}")
            self.assertEqual(page.status_code, 200, tool["id"])
            self.assertIn("data-workspace", page.text, tool["id"])
        password_page = self.client.get("/tools/protect-pdf").text
        self.assertIn('type="password"', password_page)
        self.assertIn('data-option-key="password"', password_page)

    def test_silver_palette_and_self_hosted_tool_artwork(self):
        from fileora.tools import TOOLS

        assets = Path(self.app.root_path) / "static" / "assets"
        for name in ("logo-dark.svg", "logo-light.svg", "logo-mark.svg", "favicon.svg", "app-icon.svg"):
            svg = (assets / name).read_text(encoding="utf-8")
            self.assertIn("<svg", svg)
            self.assertIn("PDF", svg)
            self.assertNotRegex(svg.lower(), r"#a3e635|#22c55e|#15803d|#16a34a")

        bg_colours: set[str] = set()
        for tool in TOOLS:
            logo = assets / "tools" / f"{tool['id']}.svg"
            self.assertTrue(logo.is_file(), tool["id"])
            artwork = logo.read_text(encoding="utf-8")
            self.assertIn("<svg", artwork)
            self.assertIn('width="1200" height="750"', artwork)
            self.assertIn('viewBox="0 0 1200 750"', artwork)
            self.assertIn('fill="url(#bg)"', artwork)
            self.assertIn("filetopdf.in /", artwork)
            self.assertIn("Output ready", artwork)
            self.assertNotRegex(artwork.lower(), r"#a3e635|#22c55e|#16a34a|#15803d")
            match = re.search(r'id="bg"[^>]*>.*?stop-color="(#[0-9a-fA-F]{6})"', artwork, re.S)
            self.assertIsNotNone(match, tool["id"])
            bg_colours.add(match.group(1))
            response = self.client.get(f"/static/assets/tools/{tool['id']}.svg")
            try:
                self.assertEqual(response.status_code, 200, tool["id"])
                self.assertIn("image/svg+xml", response.content_type)
                self.assertGreater(len(response.data), 1200)
            finally:
                response.close()
        self.assertTrue(bg_colours, "tool covers should define a background")
        self.assertLessEqual(len(bg_colours), 3, "tool covers should stay on one cohesive neutral palette")

        home = self.client.get("/").text
        self.assertEqual(home.count('data-tool-card="true"'), len(TOOLS))
        self.assertIn('class="tool-card__content"', home)
        self.assertEqual(home.count('class="quick-card__cover"'), 3)
        self.assertEqual(home.count('class="quick-card__content"'), 3)
        self.assertIn("/images/tools/merge-pdf.svg", home)
        self.assertNotIn('class="tool-card__logo"', home)
        self.assertNotIn('class="quick-card__logo"', home)
        self.assertNotIn("tool-card__scrim", home)
        self.assertNotIn("quick-card__scrim", home)
        self.assertIn("assets/logo-mark.svg", home)
        tools_page = self.client.get("/tools").text
        self.assertGreaterEqual(
            tools_page.count('data-tool-card="true"'), len(TOOLS)
        )
        self.assertIn("Delete Pages", tools_page)
        tool_page = self.client.get("/tools/compress-pdf").text
        self.assertIn("tool-hero__media", tool_page)
        self.assertIn("tool-hero__media--preview", tool_page)
        self.assertIn("/images/tools/compress-pdf.svg", tool_page)
        self.assertIn('class="option-icon"', tool_page)
        self.assertNotIn('class="tool-hero__logo"', tool_page)
        self.assertNotIn("tool-hero__scrim", tool_page)

        bento = self.client.get("/static/css/bento.css").text
        self.assertNotIn("backdrop-filter", bento)
        self.assertNotIn("will-change", bento)
        self.assertNotRegex(bento.lower(), r"#a3e635|#22c55e|#16a34a|#15803d|--lime|--emerald")
        self.assertIn("linear-gradient", bento)
        self.assertIn(".tool-card__cover", bento)
        self.assertIn(".tool-card__media", bento)
        self.assertIn(".tool-card__content", bento)
        self.assertIn(".quick-card__cover", bento)
        self.assertIn(".quick-card__media", bento)
        self.assertIn(".tool-hero__cover", bento)
        self.assertNotIn(".tool-card__scrim", bento)
        self.assertNotIn(".quick-card__scrim", bento)
        self.assertNotIn(".tool-hero__scrim", bento)

    def test_error_page_renders_without_database(self):
        previous = self.app.config.get("PROPAGATE_EXCEPTIONS")
        self.app.config["PROPAGATE_EXCEPTIONS"] = False
        try:
            with patch("fileora.security.current_user",
                       side_effect=AssertionError("the error page must not call current_user")):
                response = self.client.get("/boom-test")
        finally:
            self.app.config["PROPAGATE_EXCEPTIONS"] = previous
        self.assertEqual(response.status_code, 500)
        self.assertIn(b"Something went wrong", response.data)


if __name__ == "__main__":
    unittest.main(verbosity=2)
