"""Document engines for the isolated worker.

Handlers use whatever is installed in the worker image and fail with a clear
EngineUnavailable message otherwise - never a raw traceback.
"""

from __future__ import annotations

import csv
import importlib.util
import io
import json
import math
import re
import shutil
import zipfile
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .sandbox import Sandbox

PATTERNS = {
    "email": r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}",
    "phone": r"(?<!\d)(?:\+?\d[\d\s().-]{8,}\d)(?!\d)",
    "ssn": r"\b\d{3}-\d{2}-\d{4}\b",
    "pan": r"\b[A-Z]{5}\d{4}[A-Z]\b",
    "aadhaar": r"\b\d{4}\s?\d{4}\s?\d{4}\b",
    "card": r"\b(?:\d[ -]*?){13,16}\b",
    "ifsc": r"\b[A-Z]{4}0[A-Z0-9]{6}\b",
}


class EngineUnavailable(Exception):
    def __init__(self, engine: str, message: str):
        super().__init__(message)
        self.engine = engine
        self.message = message


@dataclass
class JobContext:
    tool: str
    options: dict
    inputs: list[Path]
    sandbox: Sandbox
    report: Callable[[int, str], None]

    def output(self, name: str) -> Path:
        return self.sandbox.path / name


def _module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def _binary(*names: str) -> str | None:
    for name in names:
        found = shutil.which(name)
        if found:
            return found
    return None


MODULES = {
    "pymupdf": "pymupdf",
    "pdfplumber": "pdfplumber",
    "pandas": "pandas",
    "openpyxl": "openpyxl",
    "opencv": "cv2",
    "pyhanko": "pyhanko",
    "ocrmypdf": "ocrmypdf",
    "docling": "docling",
    "weasyprint": "weasyprint",
    "redis": "redis",
    "argostranslate": "argostranslate",
    "pikepdf": "pikepdf",
    "ezdxf": "ezdxf",
    "matplotlib": "matplotlib",
    "facturx": "facturx",
    "rapidocr": "rapidocr_onnxruntime",
    "skimage": "skimage",
    "pypdfium2": "pypdfium2",
    "docx": "docx",
    "pptx": "pptx",
}


def capabilities() -> dict[str, bool]:
    caps = {key: _module(module) for key, module in MODULES.items()}
    caps["pdfcpu"] = _binary("pdfcpu") is not None
    caps["ghostscript"] = _binary("gs", "gswin64c") is not None
    caps["qpdf"] = _binary("qpdf") is not None
    caps["libreoffice"] = _binary("soffice", "libreoffice") is not None
    caps["tesseract"] = _binary("tesseract") is not None
    caps["verapdf"] = _binary("verapdf") is not None
    caps["calibre"] = _binary("ebook-convert", "calibredb") is not None
    caps["poppler"] = _binary("pdftoppm", "pdftotext") is not None
    return caps


def _require_module(name: str, key: str | None = None):
    key = key or name
    if importlib.util.find_spec(name) is None:
        raise EngineUnavailable(key, f"The {key} engine is not installed in this worker image.")
    return __import__(name)


def _fitz():
    return _require_module("pymupdf", "pymupdf")


def _paper(name: str) -> tuple[float, float]:
    return {"a4": (595.28, 841.89), "letter": (612.0, 792.0)}.get(name, (595.28, 841.89))


def _mask(value: str) -> str:
    compact = value.strip()
    if len(compact) <= 4:
        return "••••"
    return compact[:2] + "•" * max(1, len(compact) - 4) + compact[-2:]


def _invert_pages(ctx: JobContext, source) -> dict:
    from PIL import Image, ImageOps

    target = ctx.output("ink-saver.pdf")
    output = _fitz().open()
    try:
        for page_number in range(source.page_count):
            page = source.load_page(page_number)
            pixmap = page.get_pixmap(dpi=140)
            image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
            inverted = ImageOps.invert(image.convert("RGB"))
            buffer = io.BytesIO()
            inverted.save(buffer, "JPEG", quality=86)
            new_page = output.new_page(width=page.rect.width, height=page.rect.height)
            new_page.insert_image(new_page.rect, stream=buffer.getvalue())
            ctx.report(10 + int(80 * (page_number + 1) / source.page_count), f"Inverting page {page_number + 1}")
        output.save(str(target))
    finally:
        output.close()
    return {"output": target.name, "meta": {"mode": "invert", "pages": source.page_count, "engine": "pymupdf+pillow"}}


def handle_print_studio(ctx: JobContext) -> dict:
    fitz = _fitz()
    source = fitz.open(str(ctx.inputs[0]))
    try:
        total = source.page_count
        mode = str(ctx.options.get("mode", "2-up"))
        paper = str(ctx.options.get("page_size", "a4"))
        ctx.report(8, f"Opened {total} pages")
        if mode == "invert":
            return _invert_pages(ctx, source)

        width, height = _paper(paper)
        target = ctx.output("print-studio.pdf")
        output = fitz.open()
        sheets = 0
        try:
            if mode == "poster":
                rows = max(1, min(4, int(ctx.options.get("poster_rows", 2) or 2)))
                cols = max(1, min(4, int(ctx.options.get("poster_cols", 2) or 2)))
                done = 0
                for page_number in range(total):
                    page = source.load_page(page_number)
                    full = page.rect
                    for row in range(rows):
                        for col in range(cols):
                            clip = fitz.Rect(
                                full.x0 + full.width * col / cols,
                                full.y0 + full.height * row / rows,
                                full.x0 + full.width * (col + 1) / cols,
                                full.y0 + full.height * (row + 1) / rows,
                            )
                            sheet = output.new_page(width=width, height=height)
                            sheet.show_pdf_page(sheet.rect, source, page_number, clip=clip)
                            done += 1
                            ctx.report(15 + int(78 * done / max(1, total * rows * cols)), f"Tiling page {page_number + 1} ({row + 1},{col + 1})")
                output.save(str(target))
            else:
                if mode == "booklet":
                    per_sheet = 2
                    sequence: list[int] = []
                    for index in range(math.ceil(total / 4)):
                        sequence.extend([total - 1 - 2 * index, 2 * index])
                        sequence.extend([2 * index + 1, total - 2 - 2 * index])
                    sheet_rect = fitz.Rect(0, 0, height, width)
                    cols, rows = 2, 1
                elif mode == "4-up":
                    per_sheet = 4
                    sequence = list(range(total))
                    sheet_rect = fitz.Rect(0, 0, width, height)
                    cols, rows = 2, 2
                elif mode == "6-up":
                    per_sheet = 6
                    sequence = list(range(total))
                    sheet_rect = fitz.Rect(0, 0, width, height)
                    cols, rows = 2, 3
                else:
                    per_sheet = 2
                    sequence = list(range(total))
                    sheet_rect = fitz.Rect(0, 0, height, width)
                    cols, rows = 2, 1
                pad = 12
                cell_w = (sheet_rect.width - pad * (cols + 1)) / cols
                cell_h = (sheet_rect.height - pad * (rows + 1)) / rows
                position = 0
                while position < len(sequence):
                    sheet = output.new_page(width=sheet_rect.width, height=sheet_rect.height)
                    sheets += 1
                    for slot in range(per_sheet):
                        if position >= len(sequence):
                            break
                        page_number = sequence[position]
                        position += 1
                        if page_number < 0 or page_number >= total:
                            continue
                        row, col = divmod(slot, cols)
                        cell = fitz.Rect(
                            sheet_rect.x0 + pad + col * (cell_w + pad),
                            sheet_rect.y0 + pad + row * (cell_h + pad),
                            sheet_rect.x0 + pad + col * (cell_w + pad) + cell_w,
                            sheet_rect.y0 + pad + row * (cell_h + pad) + cell_h,
                        )
                        sheet.show_pdf_page(cell, source, page_number, keep_proportion=True)
                    ctx.report(15 + int(78 * position / max(1, len(sequence))), f"Imposed {position} pages")
                output.save(str(target))
        finally:
            output.close()
        return {
            "output": target.name,
            "meta": {"mode": mode, "pages": total, "sheets": sheets, "engine": "pymupdf"},
        }
    finally:
        source.close()


def _verify_redactions(ctx: JobContext, doc) -> dict:
    fitz = _fitz()
    suspicious = []
    for page_number in range(doc.page_count):
        page = doc.load_page(page_number)
        words = page.get_text("words")
        for drawing in page.get_drawings():
            fill = drawing.get("fill")
            rect = drawing.get("rect")
            if not fill or not rect:
                continue
            if sum(fill) / 3 > 0.25:
                continue
            if rect.width < 6 or rect.height < 4:
                continue
            covered = [word for word in words if fitz.Rect(word[:4]).intersects(rect)]
            if covered:
                suspicious.append(
                    {
                        "page": page_number + 1,
                        "hiddenText": " ".join(str(word[4]) for word in covered)[:90],
                        "rect": [round(value, 1) for value in rect],
                    }
                )
    report = {"pages": doc.page_count, "unsafeBoxes": len(suspicious), "items": suspicious}
    target = ctx.output("redaction-audit.json")
    target.write_text(json.dumps(report, indent=2), encoding="utf-8")
    ctx.report(100, f"Audit complete · {len(suspicious)} unsafe boxes")
    return {"output": target.name, "meta": {"mode": "verify", "unsafeBoxes": len(suspicious)}}


def handle_redact(ctx: JobContext) -> dict:
    fitz = _fitz()
    mode = str(ctx.options.get("mode", "redact"))
    selected = ctx.options.get("patterns") or ["email", "phone", "ssn", "pan", "aadhaar", "card"]
    if isinstance(selected, str):
        selected = [part.strip() for part in selected.split(",") if part.strip()]
    extra = [term.strip() for term in str(ctx.options.get("extra_terms", "") or "").split(",") if term.strip()]
    doc = fitz.open(str(ctx.inputs[0]))
    try:
        if mode == "verify":
            return _verify_redactions(ctx, doc)
        findings = []
        for page_number in range(doc.page_count):
            page = doc.load_page(page_number)
            text = page.get_text("text")
            matches: list[tuple[str, str]] = []
            for kind in selected:
                pattern = PATTERNS.get(str(kind))
                if not pattern:
                    continue
                for match in re.finditer(pattern, text):
                    if len(match.group(0).strip()) >= 4:
                        matches.append((str(kind), match.group(0)))
            for term in extra:
                for match in re.finditer(re.escape(term), text, re.IGNORECASE):
                    matches.append(("custom", match.group(0)))
            seen: set[tuple[str, str]] = set()
            for kind, value in matches:
                if (kind, value) in seen:
                    continue
                seen.add((kind, value))
                for rect in page.search_for(value):
                    page.add_redact_annot(rect, fill=(0, 0, 0))
                    findings.append(
                        {
                            "page": page_number + 1,
                            "type": kind,
                            "preview": _mask(value),
                            "rect": [round(value, 1) for value in rect],
                        }
                    )
            page.apply_redactions()
            ctx.report(10 + int(80 * (page_number + 1) / doc.page_count), f"Redacted page {page_number + 1} · {len(findings)} findings")
        target = ctx.output("redacted.pdf")
        doc.save(str(target), garbage=3, deflate=True)
        return {
            "output": target.name,
            "meta": {"mode": "redact", "findings": len(findings), "patterns": ",".join(map(str, selected)), "details": findings[:40]},
        }
    finally:
        doc.close()


def handle_bank_to_excel(ctx: JobContext) -> dict:
    rows: list[list[str]] = []
    engine = "pymupdf"
    if _module("pdfplumber"):
        import pdfplumber

        engine = "pdfplumber"
        with pdfplumber.open(str(ctx.inputs[0])) as pdf:
            for page_number, page in enumerate(pdf.pages):
                for table in page.extract_tables() or []:
                    for row in table:
                        rows.append(["" if cell is None else str(cell).strip() for cell in row])
                ctx.report(10 + int(50 * (page_number + 1) / max(1, len(pdf.pages))), f"Reading table page {page_number + 1}")
    if not rows:
        engine = "pymupdf"
        fitz = _fitz()
        doc = fitz.open(str(ctx.inputs[0]))
        try:
            for page_number in range(doc.page_count):
                page = doc.load_page(page_number)
                lines: dict[int, list[tuple[float, float, str]]] = {}
                for word in page.get_text("words"):
                    x0, y0, x1, y1, text = word[0], word[1], word[2], word[3], str(word[4])
                    key = round((y0 + y1) / 2 / 4) * 4
                    lines.setdefault(key, []).append((x0, x1, text))
                for key in sorted(lines):
                    entries = sorted(lines[key])
                    cells: list[str] = []
                    current: list[str] = []
                    last_x1: float | None = None
                    for x0, x1, text in entries:
                        if last_x1 is not None and x0 - last_x1 > 14:
                            cells.append(" ".join(current))
                            current = []
                        current.append(text)
                        last_x1 = x1
                    if current:
                        cells.append(" ".join(current))
                    if len(cells) >= 2:
                        rows.append(cells)
                ctx.report(10 + int(50 * (page_number + 1) / doc.page_count), f"Reading page {page_number + 1}")
        finally:
            doc.close()

    cleaned: list[list[str]] = []
    seen: set[tuple[str, ...]] = set()
    for row in rows:
        if not any(cell for cell in row):
            continue
        key = tuple(row)
        if key in seen and len(cleaned) > 1:
            continue
        seen.add(key)
        cleaned.append(row)
    width = max((len(row) for row in cleaned), default=0)
    cleaned = [row + [""] * (width - len(row)) for row in cleaned]

    ctx.report(72, "Building spreadsheet")
    if _module("openpyxl"):
        import openpyxl

        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.title = "Extracted"
        for row in cleaned:
            sheet.append(row)
        target = ctx.output("bank-statement.xlsx")
        workbook.save(str(target))
    else:
        target = ctx.output("bank-statement.csv")
        with target.open("w", newline="", encoding="utf-8") as handle:
            csv.writer(handle).writerows(cleaned)
    return {
        "output": target.name,
        "meta": {"rows": len(cleaned), "columns": width, "preview": cleaned[:8], "engine": engine},
    }


def _sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+", re.sub(r"\s+", " ", text))
    return [part.strip() for part in parts if 40 <= len(part.strip()) <= 260]


def handle_study(ctx: JobContext) -> dict:
    fitz = _fitz()
    doc = fitz.open(str(ctx.inputs[0]))
    try:
        pages = []
        for page_number in range(doc.page_count):
            text = doc.load_page(page_number).get_text("text")
            pages.append({"page": page_number + 1, "text": text})
            ctx.report(10 + int(40 * (page_number + 1) / doc.page_count), f"Reading page {page_number + 1}")
    finally:
        doc.close()

    full = "\n".join(page["text"] for page in pages)
    sentences = [(sentence, page["page"]) for page in pages for sentence in _sentences(page["text"])]
    words = re.findall(r"[A-Za-z][A-Za-z'-]{3,}", full.lower())
    stop = {"this", "that", "with", "from", "have", "will", "your", "their", "they", "were", "been", "which", "when", "what", "more", "than", "into", "also", "each", "such", "over", "only", "other", "these", "document", "page"}
    frequency = Counter(word for word in words if word not in stop)
    keywords = [word for word, _ in frequency.most_common(18)]

    scored = sorted(
        sentences,
        key=lambda item: sum(frequency.get(word, 0) for word in re.findall(r"[A-Za-z][A-Za-z'-]{3,}", item[0].lower())),
        reverse=True,
    )
    summary = [{"text": sentence, "page": page} for sentence, page in scored[:7]]

    flashcards = []
    for sentence, page in sentences:
        match = re.search(r"\b([A-Z][A-Za-z0-9 /-]{2,40}?)\s+(is|are|means|refers to|includes)\s+(.{10,140})", sentence)
        if match:
            flashcards.append({"front": match.group(1).strip(), "back": match.group(3).strip(), "page": page})
        if len(flashcards) >= 12:
            break
    if len(flashcards) < 4:
        for keyword in keywords[:8]:
            source = next((sentence for sentence, _ in sentences if keyword in sentence.lower()), "")
            if source:
                flashcards.append({"front": f"What does “{keyword}” refer to?", "back": source[:180], "page": 1})

    quiz = []
    for sentence, page in sentences[:6]:
        term = next((keyword for keyword in keywords if keyword in sentence.lower()), None)
        if not term:
            continue
        quiz.append(
            {
                "question": sentence.replace(term, "_____", 1)[:200],
                "answer": term,
                "page": page,
            }
        )

    mindmap = {
        "root": Path(str(ctx.options.get("title") or ctx.inputs[0].stem)).stem,
        "branches": [
            {"name": keyword, "weight": frequency[keyword], "children": [word for word in keywords[:6] if word != keyword][:2]}
            for keyword in keywords[:6]
        ],
    }

    pack = {
        "summary": summary,
        "flashcards": flashcards[:12],
        "quiz": quiz[:6],
        "mindmap": mindmap,
        "audio": {"available": False, "reason": "No text-to-speech engine is installed in this worker."},
        "pages": len(pages),
        "characters": len(full),
    }
    target = ctx.output("study-pack.json")
    target.write_text(json.dumps(pack, indent=2, ensure_ascii=False), encoding="utf-8")
    ctx.report(100, "Study pack ready")
    return {
        "output": target.name,
        "meta": {"flashcards": len(pack["flashcards"]), "quiz": len(pack["quiz"]), "pages": len(pages), "audio": "unavailable"},
    }


def handle_edit(ctx: JobContext) -> dict:
    fitz = _fitz()
    edits = ctx.options.get("edits") or []
    if isinstance(edits, str):
        try:
            edits = json.loads(edits)
        except ValueError:
            edits = []
    if not isinstance(edits, list):
        edits = []
    doc = fitz.open(str(ctx.inputs[0]))
    replaced = 0
    try:
        for page_number in range(doc.page_count):
            page = doc.load_page(page_number)
            page_replaced = 0
            for edit in edits:
                if not isinstance(edit, dict):
                    continue
                find = str(edit.get("find", "")).strip()
                if not find:
                    continue
                rects = page.search_for(find)
                for rect in rects:
                    page.add_redact_annot(rect)
                if rects:
                    page.apply_redactions()
                for rect in rects:
                    size = max(5, min(22, rect.height * 0.72))
                    page.insert_text(
                        (rect.x0, rect.y1 - rect.height * 0.22),
                        str(edit.get("replace", "")),
                        fontsize=size,
                        fontname="helv",
                        color=(0.05, 0.05, 0.05),
                    )
                    page_replaced += 1
            replaced += page_replaced
            ctx.report(10 + int(80 * (page_number + 1) / doc.page_count), f"Edited page {page_number + 1} · {replaced} replacements")
        target = ctx.output("edited.pdf")
        doc.save(str(target), garbage=3, deflate=True)
        return {"output": target.name, "meta": {"replacements": replaced, "edits": len(edits)}}
    finally:
        doc.close()


def _read_dataset(path: Path) -> list[dict[str, str]]:
    if path.suffix.lower() == ".csv":
        with path.open("r", encoding="utf-8-sig", newline="") as handle:
            return [dict(row) for row in csv.DictReader(handle)]
    if path.suffix.lower() == ".xlsx" and _module("openpyxl"):
        import openpyxl

        workbook = openpyxl.load_workbook(str(path), read_only=True, data_only=True)
        sheet = workbook.active
        rows = list(sheet.iter_rows(values_only=True))
        if not rows:
            return []
        headers = [str(value or f"column{i + 1}") for i, value in enumerate(rows[0])]
        return [dict(zip(headers, ["" if value is None else str(value) for value in row])) for row in rows[1:]]
    raise EngineUnavailable("openpyxl", "Datasets must be CSV or XLSX (openpyxl is required for XLSX).")


def handle_mail_merge(ctx: JobContext) -> dict:
    fitz = _fitz()
    template = ctx.inputs[0]
    if template.suffix.lower() != ".pdf":
        raise EngineUnavailable("weasyprint", "HTML templates need WeasyPrint; upload a PDF template instead.")
    if len(ctx.inputs) < 2:
        raise ValueError("Add a template PDF and a CSV/XLSX dataset.")
    rows = _read_dataset(ctx.inputs[1])
    limit = max(1, min(500, int(ctx.options.get("limit", 100) or 100)))
    rows = rows[:limit]
    if not rows:
        raise ValueError("The dataset has no rows.")
    archive_path = ctx.output("mail-merge.zip")
    with zipfile.ZipFile(archive_path, "w", zipfile.ZIP_DEFLATED) as archive:
        for index, row in enumerate(rows):
            doc = fitz.open(str(template))
            try:
                for page_number in range(doc.page_count):
                    page = doc.load_page(page_number)
                    for key, value in row.items():
                        token = "{{" + str(key) + "}}"
                        rects = page.search_for(token)
                        if not rects:
                            continue
                        for rect in rects:
                            page.add_redact_annot(rect)
                        page.apply_redactions()
                        for rect in rects:
                            page.insert_text(
                                (rect.x0, rect.y1 - 2),
                                str(value)[:120],
                                fontsize=max(6, min(18, rect.height * 0.75)),
                                fontname="helv",
                            )
                archive.writestr(f"merged-{index + 1:03d}.pdf", doc.tobytes())
            finally:
                doc.close()
            ctx.report(10 + int(80 * (index + 1) / len(rows)), f"Generated {index + 1}/{len(rows)}")
    return {
        "output": archive_path.name,
        "meta": {"documents": len(rows), "fields": list(rows[0].keys()), "template": template.name},
    }


def handle_scan(ctx: JobContext) -> dict:
    from PIL import Image, ImageOps

    fitz = _fitz()
    pages: list[Image.Image] = []
    source = ctx.inputs[0]
    if source.suffix.lower() == ".pdf":
        doc = fitz.open(str(source))
        try:
            for page_number in range(doc.page_count):
                pixmap = doc.load_page(page_number).get_pixmap(dpi=160)
                pages.append(Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples))
        finally:
            doc.close()
    else:
        pages.append(Image.open(source))

    processed: list[Image.Image] = []
    for index, image in enumerate(pages):
        image = image.convert("RGB")
        gray = ImageOps.grayscale(image)
        if _module("opencv"):
            import cv2
            import numpy as np

            array = np.array(gray)
            background = cv2.GaussianBlur(array, (0, 0), 25)
            normalized = cv2.divide(array, background, scale=255)
            cleaned = cv2.adaptiveThreshold(
                normalized, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 11
            )
            result = Image.fromarray(cleaned)
        else:
            result = ImageOps.autocontrast(gray, cutoff=2)
            result = result.point(lambda value: 255 if value > 175 else value)
        processed.append(result.convert("RGB"))
        ctx.report(10 + int(60 * (index + 1) / len(pages)), f"Cleaned page {index + 1}")

    output = fitz.open()
    try:
        for image in processed:
            buffer = io.BytesIO()
            image.save(buffer, "JPEG", quality=88)
            page = output.new_page(width=image.width * 72 / 150, height=image.height * 72 / 150)
            page.insert_image(page.rect, stream=buffer.getvalue())
        target = ctx.output("enhanced-scan.pdf")
        output.save(str(target))
    finally:
        output.close()
    return {
        "output": target.name,
        "meta": {
            "pages": len(processed),
            "engine": "opencv" if _module("opencv") else "pillow",
            "ocr": "run OCR PDF afterwards for a text layer" if not _module("ocrmypdf") else "ocrmypdf available",
        },
    }


def handle_office(ctx: JobContext) -> dict:
    binary = _binary("soffice", "libreoffice")
    if not binary:
        raise EngineUnavailable("libreoffice", "LibreOffice is not installed in this worker image.")
    completed = ctx.sandbox.run(
        [binary, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", str(ctx.sandbox.path), str(ctx.inputs[0])],
        timeout=55,
    )
    produced = sorted(ctx.sandbox.path.glob("*.pdf"))
    if not produced:
        raise RuntimeError(f"LibreOffice produced no PDF ({completed.stderr[-200:] or completed.stdout[-200:]})")
    return {"output": produced[0].name, "meta": {"engine": "libreoffice", "exit": completed.returncode}}


def handle_esign(ctx: JobContext) -> dict:
    raise EngineUnavailable(
        "pyhanko",
        "PAdES signing needs a certificate locker UI and a signing certificate. The worker engine is reserved for that phase.",
    )


def handle_translate(ctx: JobContext) -> dict:
    if not _module("argostranslate"):
        raise EngineUnavailable(
            "translation",
            "No translation engine is installed. Add argostranslate (offline) or a translation API key to enable this tool.",
        )
    raise EngineUnavailable("translation", "Translation language packages are not installed in this worker image.")


def _studio_handler(operation: str):
    """Adapt the shared real engine module to the worker JobContext."""
    try:
        from . import studio_engines
    except ImportError:  # local repo checkout (worker runs from repo root)
        from fileora import studio_engines  # type: ignore

    def handler(ctx: JobContext) -> dict:
        try:
            target, name = studio_engines.run_studio_engine(
                operation,
                [str(path) for path in ctx.inputs],
                dict(ctx.options or {}),
                str(ctx.sandbox.path),
                progress=lambda percent, message: ctx.report(int(percent), str(message)),
            )
        except RuntimeError as error:
            if "Cancelled" in str(error):
                raise
            raise
        return {
            "output": Path(target).name,
            "meta": {"engine": operation, "output_name": name, "inputs": len(ctx.inputs)},
        }

    return handler


HANDLERS: dict[str, Callable[[JobContext], dict]] = {
    "print-studio": handle_print_studio,
    "redact-audit": handle_redact,
    "bank-to-excel": handle_bank_to_excel,
    "study-ai": handle_study,
    "edit-pdf": handle_edit,
    "mail-merge": handle_mail_merge,
    "scan-enhance": handle_scan,
    "office-convert": handle_office,
    "esign-studio": handle_esign,
    "translate-pdf": handle_translate,
    # MASTER UPGRADE paid studio engines
    "cmyk-preflight": _studio_handler("cmyk_preflight"),
    "cad-blueprint-pdf": _studio_handler("cad_blueprint_pdf"),
    "pdf-accessibility-audit": _studio_handler("pdf_accessibility_audit"),
    "batch-auto-rename": _studio_handler("batch_auto_rename"),
    "einvoice-pdf-xml": _studio_handler("einvoice_pdf_xml"),
    "resume-ats-check": _studio_handler("resume_ats_check"),
    "contract-diff-ledger": _studio_handler("contract_diff_ledger"),
}


def tool_catalog() -> list[dict]:
    caps = capabilities()
    requirements = {
        "print-studio": ["pymupdf"],
        "redact-audit": ["pymupdf"],
        "bank-to-excel": ["pymupdf"],
        "study-ai": ["pymupdf"],
        "edit-pdf": ["pymupdf"],
        "mail-merge": ["pymupdf"],
        "scan-enhance": ["pymupdf"],
        "office-convert": ["libreoffice"],
        "esign-studio": ["pyhanko"],
        "translate-pdf": ["argostranslate"],
        "cmyk-preflight": ["pymupdf"],
        "cad-blueprint-pdf": ["pymupdf"],
        "pdf-accessibility-audit": ["pymupdf"],
        "batch-auto-rename": ["pymupdf"],
        "einvoice-pdf-xml": ["pymupdf"],
        "resume-ats-check": ["pymupdf", "docx"],
        "contract-diff-ledger": ["pymupdf", "openpyxl", "skimage"],
    }
    optional_engines = {
        "cmyk-preflight": ["ghostscript", "pikepdf"],
        "cad-blueprint-pdf": ["ezdxf", "matplotlib"],
        "pdf-accessibility-audit": ["verapdf", "pikepdf"],
        "batch-auto-rename": ["rapidocr", "tesseract"],
        "einvoice-pdf-xml": ["pikepdf", "facturx", "ghostscript"],
        "resume-ats-check": ["docling"],
        "contract-diff-ledger": ["docling", "skimage"],
    }
    catalog = []
    for tool, requires in requirements.items():
        ready = all(caps.get(engine, False) for engine in requires)
        entry = {"tool": tool, "requires": requires, "ready": ready}
        if tool in optional_engines:
            entry["optional"] = {engine: bool(caps.get(engine, False)) for engine in optional_engines[tool]}
        catalog.append(entry)
    return catalog
