"""End-to-end worker smoke test - no server, Redis or Docker required.

Run from the repository root:

    python worker/smoke_test.py
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

WORK_ROOT = Path(tempfile.mkdtemp(prefix="fileora-worker-test-"))
os.environ["FILEORA_WORKER_TOKEN"] = "test-token"
os.environ["FILEORA_WORKER_ROOT"] = str(WORK_ROOT)

from fastapi.testclient import TestClient  # noqa: E402

from worker.main import app  # noqa: E402

client = TestClient(app)
HEADERS = {"X-Internal-Token": "test-token"}
RESULTS: list[tuple[str, bool, str]] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    RESULTS.append((name, bool(condition), detail))
    print(("PASS " if condition else "FAIL ") + name + (f" - {detail}" if detail and not condition else ""))


def make_pdf(text: str) -> bytes:
    import pymupdf as fitz

    doc = fitz.open()
    try:
        page = doc.new_page()
        page.insert_textbox(fitz.Rect(56, 56, 540, 780), text, fontsize=11)
        return doc.tobytes()
    finally:
        doc.close()


def make_table_pdf() -> bytes:
    import pymupdf as fitz

    rows = [
        ("Date", "Description", "Amount"),
        ("2026-03-01", "Opening balance", "10,000.00"),
        ("2026-03-04", "Invoice payment", "2,450.00"),
        ("2026-03-09", "Transfer to savings", "1,200.00"),
    ]
    doc = fitz.open()
    try:
        page = doc.new_page()
        for index, (date, description, amount) in enumerate(rows):
            y = 80 + index * 22
            page.insert_text((56, y), date, fontsize=10)
            page.insert_text((136, y), description, fontsize=10)
            page.insert_text((380, y), amount, fontsize=10)
        return doc.tobytes()
    finally:
        doc.close()


def submit(tool: str, files: list[tuple[str, bytes]], options: dict | None = None) -> str:
    data = {"tool": tool, "options": json.dumps(options or {})}
    multipart = [("files", (name, payload, "application/pdf")) for name, payload in files]
    response = client.post("/internal/jobs", headers=HEADERS, data=data, files=multipart)
    assert response.status_code == 202, response.text
    return response.json()["id"]


def wait(job_id: str, timeout: float = 60.0) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        state = client.get(f"/internal/jobs/{job_id}", headers=HEADERS).json()
        if state["status"] in {"completed", "failed"}:
            return state
        time.sleep(0.05)
    raise AssertionError(f"job {job_id} timed out")


try:
    health = client.get("/internal/health")
    check("health endpoint", health.status_code == 200 and health.json()["ok"] is True)

    unauthorized = client.get("/internal/jobs/anything")
    check("internal token required", unauthorized.status_code == 401, str(unauthorized.status_code))

    caps = client.get("/internal/capabilities", headers=HEADERS)
    check("capabilities endpoint", caps.status_code == 200 and "engines" in caps.json())
    check("pymupdf engine detected", caps.json()["engines"].get("pymupdf") is True)

    bad_upload = client.post(
        "/internal/jobs",
        headers=HEADERS,
        data={"tool": "print-studio", "options": "{}"},
        files=[("files", ("fake.pdf", b"this is not a pdf", "application/pdf"))],
    )
    check("magic-byte validation rejects fake PDF", bad_upload.status_code == 400, str(bad_upload.status_code))

    # 1. Print studio: 2-up imposition
    source = make_pdf("Quarterly report\nPage one content.\nPage two content.")
    job_id = submit("print-studio", [("doc.pdf", source)], {"mode": "2-up"})
    state = wait(job_id)
    check("print-studio 2-up completes", state["status"] == "completed", state.get("error", ""))
    result = client.get(f"/internal/jobs/{job_id}/result", headers=HEADERS)
    check("print-studio returns a PDF", result.content.startswith(b"%PDF"))
    check("print-studio reports sheets", state["meta"].get("mode") == "2-up", str(state["meta"]))
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)

    # 2. Permanent redaction removes the underlying text
    sensitive = make_pdf("Customer jane@example.com\nSSN 123-45-6789\nCard 4111 1111 1111 1111")
    job_id = submit(
        "redact-audit",
        [("sensitive.pdf", sensitive)],
        {"mode": "redact", "patterns": ["email", "ssn", "card"]},
    )
    state = wait(job_id)
    check("redact completes", state["status"] == "completed", state.get("error", ""))
    check("redact found PII", state["meta"].get("findings", 0) >= 3, str(state["meta"].get("findings")))
    redacted = client.get(f"/internal/jobs/{job_id}/result", headers=HEADERS).content
    import pymupdf as fitz

    document = fitz.open(stream=redacted, filetype="pdf")
    try:
        text = "".join(page.get_text("text") for page in document)
    finally:
        document.close()
    check("redacted text is gone", "jane@example.com" not in text and "123-45-6789" not in text, text[:120])
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)

    # 3. Verify mode catches fake redactions (black box over readable text)
    doc = fitz.open(stream=sensitive, filetype="pdf")
    try:
        page = doc.load_page(0)
        page.draw_rect(fitz.Rect(50, 50, 320, 90), color=None, fill=(0, 0, 0))
        fake = doc.tobytes()
    finally:
        doc.close()
    job_id = submit("redact-audit", [("fake.pdf", fake)], {"mode": "verify"})
    state = wait(job_id)
    check("verify detects unsafe black boxes", state["status"] == "completed" and state["meta"].get("unsafeBoxes", 0) >= 1, str(state["meta"]))
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)

    # 4. Bank statement table extraction
    job_id = submit("bank-to-excel", [("statement.pdf", make_table_pdf())], {})
    state = wait(job_id)
    check("bank-to-excel completes", state["status"] == "completed", state.get("error", ""))
    check("bank-to-excel extracted rows", state["meta"].get("rows", 0) >= 2, str(state["meta"].get("rows")))
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)

    # 5. Study pack JSON
    job_id = submit("study-ai", [("notes.pdf", make_pdf("Photosynthesis is the process plants use to make food. Chlorophyll absorbs light energy. The document explains cellular respiration in detail."))], {})
    state = wait(job_id)
    check("study-ai completes", state["status"] == "completed", state.get("error", ""))
    pack = json.loads(client.get(f"/internal/jobs/{job_id}/result", headers=HEADERS).content)
    check("study pack has summary and mindmap", bool(pack["summary"]) and "root" in pack["mindmap"])
    check("study pack admits audio is unavailable", pack["audio"]["available"] is False)
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)

    # 6. Edit PDF text
    job_id = submit("edit-pdf", [("edit.pdf", make_pdf("Hello world from Fileora."))], {"edits": [{"find": "Hello", "replace": "Howdy"}]})
    state = wait(job_id)
    check("edit-pdf completes", state["status"] == "completed", state.get("error", ""))
    edited = client.get(f"/internal/jobs/{job_id}/result", headers=HEADERS).content
    document = fitz.open(stream=edited, filetype="pdf")
    try:
        edited_text = "".join(page.get_text("text") for page in document)
    finally:
        document.close()
    check("edit-pdf replaced the text", "Howdy" in edited_text and "Hello" not in edited_text, edited_text[:120])
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)

    # 7. Mail merge: PDF template + CSV dataset
    template = make_pdf("Certificate for {{Name}}\nInvoice {{Invoice}}\nThank you!")
    dataset = b"Name,Invoice\nAlice,INV-001\nBob,INV-002\n"
    files = [
        ("files", ("template.pdf", template, "application/pdf")),
        ("files", ("data.csv", dataset, "text/csv")),
    ]
    response = client.post(
        "/internal/jobs",
        headers=HEADERS,
        data={"tool": "mail-merge", "options": json.dumps({})},
        files=files,
    )
    check("mail-merge accepted", response.status_code == 202, response.text[:200])
    job_id = response.json()["id"]
    state = wait(job_id)
    check("mail-merge completes", state["status"] == "completed", state.get("error", ""))
    check("mail-merge generated both documents", state["meta"].get("documents") == 2, str(state["meta"].get("documents")))
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)

    # 8. Scan enhance with a phone-photo-ish image
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (900, 1200), "#d8d2c8")
    drawer = ImageDraw.Draw(image)
    drawer.rectangle((80, 80, 820, 1120), fill="#f7f4ee")
    for line in range(12):
        drawer.line((120, 150 + line * 60, 760, 150 + line * 60), fill="#4a4a4a", width=4)
    buffer = __import__("io").BytesIO()
    image.save(buffer, "PNG")
    response = client.post(
        "/internal/jobs",
        headers=HEADERS,
        data={"tool": "scan-enhance", "options": "{}"},
        files=[("files", ("scan.png", buffer.getvalue(), "image/png"))],
    )
    check("scan-enhance accepted", response.status_code == 202, response.text[:200])
    job_id = response.json()["id"]
    state = wait(job_id)
    check("scan-enhance completes", state["status"] == "completed", state.get("error", ""))
    enhanced = client.get(f"/internal/jobs/{job_id}/result", headers=HEADERS)
    check("scan-enhance returns a PDF", enhanced.content.startswith(b"%PDF"))
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)

    # 9. SSE stream replays the events of a finished job
    job_id = submit("print-studio", [("doc.pdf", source)], {"mode": "4-up"})
    wait(job_id)
    with client.stream("GET", f"/internal/jobs/{job_id}/events", headers=HEADERS) as stream:
        body = "".join(stream.iter_text())
    check("SSE progress stream", "data:" in body and "event: done" in body, body[-120:])
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)

    # 10. Missing engine produces a clean error, not a traceback
    job_id = submit("translate-pdf", [("doc.pdf", source)], {"target": "hi"})
    state = wait(job_id)
    check("missing engine reports cleanly", state["status"] == "failed" and "translation" in (state.get("error") or "").lower(), str(state.get("error"))[:120])
    client.post(f"/internal/jobs/{job_id}/ack", headers=HEADERS)
finally:
    import shutil

    shutil.rmtree(WORK_ROOT, ignore_errors=True)

failures = [name for name, ok, _ in RESULTS if not ok]
print(f"\n{len(RESULTS) - len(failures)}/{len(RESULTS)} checks passed")
if failures:
    print("FAILURES:", ", ".join(failures))
    raise SystemExit(1)
print("ALL WORKER CHECKS PASSED")
