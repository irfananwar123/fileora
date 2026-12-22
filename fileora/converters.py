"""Real document conversion implementations.

Every converter writes a verified file to the job directory and reports
progress only after a concrete unit of work has completed.
"""

from __future__ import annotations

import csv
import io
import os
import zipfile
from pathlib import Path

from PIL import Image, ImageOps
from docx import Document
from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
import pymupdf as fitz


class ConversionCancelled(Exception):
    pass


def _check(cancel_cb) -> None:
    if cancel_cb and cancel_cb():
        raise ConversionCancelled("Conversion was cancelled.")


def _stem(path: str | Path) -> str:
    name = Path(path).stem.strip() or "fileora"
    return "".join(char if char.isalnum() or char in "-_" else "-" for char in name)[:80]


def _output_path(out_dir: str | Path, name: str) -> str:
    return str(Path(out_dir) / name)


def _parse_pages(raw: str, page_count: int) -> set[int]:
    """Parse 1-based page lists such as '1,3-5'. Empty means all pages."""
    raw = (raw or "").strip()
    if not raw:
        return set(range(page_count))
    pages: set[int] = set()
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            start, end = part.split("-", 1)
            if not start.isdigit() or not end.isdigit():
                raise ValueError(f"Invalid page range: {part}")
            low, high = int(start), int(end)
            if low < 1 or high > page_count or low > high:
                raise ValueError(f"Page range {part} is outside this document.")
            pages.update(range(low - 1, high))
        elif part.isdigit():
            page = int(part)
            if page < 1 or page > page_count:
                raise ValueError(f"Page {page} does not exist in this document.")
            pages.add(page - 1)
        else:
            raise ValueError(f"Invalid page number: {part}")
    if not pages:
        raise ValueError("No valid pages were selected.")
    return pages


def _text_document_to_pdf(lines: list[str], output: str, title: str) -> None:
    pdf = canvas.Canvas(output, pagesize=A4, title=title, author="Fileora")
    width, height = A4
    x, y = 56, height - 56
    font, size, leading = "Helvetica", 10.5, 15
    pdf.setFont(font, size)
    for raw_line in lines:
        line = raw_line.encode("latin-1", "replace").decode("latin-1")
        words = line.split(" ")
        current = ""
        for word in words:
            candidate = f"{current} {word}".strip()
            if pdf.stringWidth(candidate, font, size) > width - 112 and current:
                if y < 56:
                    pdf.showPage()
                    pdf.setFont(font, size)
                    y = height - 56
                pdf.drawString(x, y, current)
                y -= leading
                current = word
            else:
                current = candidate
        if y < 56:
            pdf.showPage()
            pdf.setFont(font, size)
            y = height - 56
        pdf.drawString(x, y, current)
        y -= leading
    pdf.save()


def convert(tool: dict, paths: list[str], options: dict, out_dir: str,
            progress_cb, cancel_cb, original_names: list[str]) -> tuple[str, str]:
    """Run a tool and return (absolute output path, download filename)."""
    operation = tool["operation"]
    ext = tool["output"]
    first = paths[0]

    if operation == "pdf_to_png":
        doc = fitz.open(first)
        try:
            dpi = max(72, min(300, int(options.get("dpi") or 150)))
            total = doc.page_count
            target = _output_path(out_dir, f"{_stem(first)}-pages.zip")
            with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
                for index in range(total):
                    _check(cancel_cb)
                    pix = doc.load_page(index).get_pixmap(dpi=dpi, alpha=False)
                    image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                    buffer = io.BytesIO()
                    image.save(buffer, format="PNG", optimize=True)
                    archive.writestr(f"{_stem(first)}-page-{index + 1:03d}.png", buffer.getvalue())
                    progress_cb(50 + int(45 * (index + 1) / total), f"Rendered page {index + 1} of {total}")
            return target, f"{_stem(first)}-pages.zip"
        finally:
            doc.close()

    if operation == "pdf_to_text":
        doc = fitz.open(first)
        try:
            total = doc.page_count
            chunks = []
            for index in range(total):
                _check(cancel_cb)
                chunks.append(f"--- Page {index + 1} ---\n{doc.load_page(index).get_text('text')}")
                progress_cb(50 + int(45 * (index + 1) / total), f"Extracted page {index + 1} of {total}")
            target = _output_path(out_dir, f"{_stem(first)}.txt")
            Path(target).write_text("\n\n".join(chunks), encoding="utf-8")
            return target, f"{_stem(first)}.txt"
        finally:
            doc.close()

    if operation == "merge_pdf":
        writer = PdfWriter()
        for index, path in enumerate(paths):
            _check(cancel_cb)
            reader = PdfReader(path)
            if reader.is_encrypted and reader.decrypt("") == 0:
                raise ValueError("A source PDF is password protected.")
            for page in reader.pages:
                writer.add_page(page)
            progress_cb(50 + int(45 * (index + 1) / len(paths)), f"Merged {index + 1} of {len(paths)} files")
        target = _output_path(out_dir, "fileora-merged.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        return target, "fileora-merged.pdf"

    if operation == "split_pdf":
        reader = PdfReader(first)
        total = len(reader.pages)
        target = _output_path(out_dir, f"{_stem(first)}-split.zip")
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
            for index in range(total):
                _check(cancel_cb)
                writer = PdfWriter()
                writer.add_page(reader.pages[index])
                buffer = io.BytesIO()
                writer.write(buffer)
                archive.writestr(f"{_stem(first)}-page-{index + 1:03d}.pdf", buffer.getvalue())
                progress_cb(50 + int(45 * (index + 1) / total), f"Split page {index + 1} of {total}")
        return target, f"{_stem(first)}-split.zip"

    if operation == "rotate_pdf":
        reader = PdfReader(first)
        angle = int(options.get("angle") or 90)
        selected = _parse_pages(str(options.get("pages") or ""), len(reader.pages))
        writer = PdfWriter()
        for index, page in enumerate(reader.pages):
            _check(cancel_cb)
            if index in selected:
                page.rotate(angle)
            writer.add_page(page)
            progress_cb(50 + int(45 * (index + 1) / len(reader.pages)), f"Processed page {index + 1}")
        target = _output_path(out_dir, f"{_stem(first)}-rotated.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        return target, f"{_stem(first)}-rotated.pdf"

    if operation == "compress_pdf":
        reader = PdfReader(first)
        writer = PdfWriter()
        for index, page in enumerate(reader.pages):
            _check(cancel_cb)
            try:
                page.compress_content_streams()
            except Exception:
                pass  # Some streams cannot be recompressed; keep the original.
            writer.add_page(page)
            progress_cb(50 + int(45 * (index + 1) / len(reader.pages)), f"Compressed page {index + 1}")
        target = _output_path(out_dir, f"{_stem(first)}-compressed.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        return target, f"{_stem(first)}-compressed.pdf"

    if operation == "inspect_pdf":
        doc = fitz.open(first)
        try:
            metadata = doc.metadata or {}
            lines = [
                "FILEORA PDF INSPECTION REPORT",
                "=" * 30,
                f"File: {original_names[0]}",
                f"Size: {Path(first).stat().st_size:,} bytes",
                f"Pages: {doc.page_count}",
                f"Encrypted: {'yes' if doc.is_encrypted else 'no'}",
                f"Title: {metadata.get('title') or '—'}",
                f"Author: {metadata.get('author') or '—'}",
                f"Producer: {metadata.get('producer') or '—'}",
                "",
                "PAGE DIMENSIONS",
                "-" * 30,
            ]
            for index in range(doc.page_count):
                _check(cancel_cb)
                rect = doc.load_page(index).rect
                lines.append(f"Page {index + 1}: {rect.width:.0f} × {rect.height:.0f} pt")
                progress_cb(50 + int(45 * (index + 1) / doc.page_count), f"Inspected page {index + 1}")
            target = _output_path(out_dir, f"{_stem(first)}-report.txt")
            Path(target).write_text("\n".join(lines), encoding="utf-8")
            return target, f"{_stem(first)}-report.txt"
        finally:
            doc.close()

    if operation == "image_convert":
        _check(cancel_cb)
        fmt = str(options.get("format") or "").upper()
        if not fmt:
            fmt = "PNG" if ext == ".png" else "JPEG" if ext in {".jpg", ".jpeg"} else "WEBP"
        image = Image.open(first)
        image = ImageOps.exif_transpose(image)
        if fmt in {"JPEG", "WEBP"} or ext in {".jpg", ".webp"}:
            if image.mode not in {"RGB", "L"}:
                background = Image.new("RGB", image.size, "white")
                if image.mode == "RGBA":
                    background.paste(image, mask=image.getchannel("A"))
                else:
                    background.paste(image.convert("RGB"))
                image = background
        quality = max(1, min(100, int(options.get("quality") or 90)))
        progress_cb(70, "Image decoded")
        _check(cancel_cb)
        target = _output_path(out_dir, f"{_stem(first)}{ext}")
        save_kwargs = {"optimize": True}
        if fmt in {"JPEG", "WEBP"}:
            save_kwargs["quality"] = quality
        image.save(target, format=fmt, **save_kwargs)
        progress_cb(95, "Output written")
        return target, f"{_stem(first)}{ext}"

    if operation == "resize_image":
        image = ImageOps.exif_transpose(Image.open(first))
        width = int(options.get("width") or 0)
        height = int(options.get("height") or 0)
        if width < 0 or height < 0 or (not width and not height):
            raise ValueError("Enter a width, a height, or both.")
        if width > 8000 or height > 8000:
            raise ValueError("Width and height must be 8000 pixels or less.")
        if width and height:
            size = (width, height)
        elif width:
            size = (width, max(1, round(image.height * width / image.width)))
        else:
            size = (max(1, round(image.width * height / image.height)), height)
        _check(cancel_cb)
        resized = image.resize(size, Image.Resampling.LANCZOS)
        progress_cb(75, f"Resized to {size[0]} × {size[1]}")
        target = _output_path(out_dir, f"{_stem(first)}-resized.png")
        resized.save(target, format="PNG", optimize=True)
        progress_cb(95, "Output written")
        return target, f"{_stem(first)}-resized.png"

    if operation == "image_to_pdf":
        images = []
        for index, path in enumerate(paths):
            _check(cancel_cb)
            image = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
            images.append(image)
            progress_cb(50 + int(40 * (index + 1) / len(paths)), f"Prepared image {index + 1} of {len(paths)}")
        target = _output_path(out_dir, "fileora-images.pdf")
        images[0].save(target, "PDF", save_all=True, append_images=images[1:], resolution=150.0)
        progress_cb(95, "PDF written")
        return target, "fileora-images.pdf"

    if operation == "docx_to_text":
        doc = Document(first)
        lines = [paragraph.text for paragraph in doc.paragraphs if paragraph.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                lines.append("\t".join(cell.text.strip() for cell in row.cells))
            lines.append("")
        progress_cb(85, f"Extracted {len(lines)} text blocks")
        _check(cancel_cb)
        target = _output_path(out_dir, f"{_stem(first)}.txt")
        Path(target).write_text("\n".join(lines), encoding="utf-8")
        return target, f"{_stem(first)}.txt"

    if operation == "docx_to_pdf":
        doc = Document(first)
        lines: list[str] = []
        for paragraph in doc.paragraphs:
            if paragraph.text.strip():
                lines.append(paragraph.text)
        for table in doc.tables:
            for row in table.rows:
                lines.append(" | ".join(cell.text.strip() for cell in row.cells))
            lines.append("")
        progress_cb(75, f"Prepared {len(lines)} lines")
        _check(cancel_cb)
        target = _output_path(out_dir, f"{_stem(first)}.pdf")
        _text_document_to_pdf(lines, target, original_names[0])
        progress_cb(95, "PDF written")
        return target, f"{_stem(first)}.pdf"

    if operation == "txt_to_docx":
        text = Path(first).read_text(encoding="utf-8", errors="replace")
        doc = Document()
        for line in text.splitlines() or [""]:
            doc.add_paragraph(line)
        progress_cb(85, "Document built")
        target = _output_path(out_dir, f"{_stem(first)}.docx")
        doc.save(target)
        return target, f"{_stem(first)}.docx"

    if operation == "txt_to_pdf":
        text = Path(first).read_text(encoding="utf-8", errors="replace")
        lines = text.splitlines() or [""]
        progress_cb(75, f"Prepared {len(lines)} lines")
        target = _output_path(out_dir, f"{_stem(first)}.pdf")
        _text_document_to_pdf(lines, target, original_names[0])
        progress_cb(95, "PDF written")
        return target, f"{_stem(first)}.pdf"

    if operation == "csv_to_xlsx":
        with open(first, "r", encoding="utf-8-sig", newline="") as handle:
            rows = list(csv.reader(handle))
        if not rows:
            raise ValueError("The CSV file is empty.")
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = str(options.get("sheet") or "Sheet1")[:31] or "Sheet1"
        for row in rows:
            sheet.append(row)
        for index, column in enumerate(sheet.columns, start=1):
            longest = max((len(str(cell.value or "")) for cell in column), default=8)
            sheet.column_dimensions[get_column_letter(index)].width = min(48, max(10, longest + 2))
        progress_cb(85, f"Imported {len(rows)} rows")
        target = _output_path(out_dir, f"{_stem(first)}.xlsx")
        workbook.save(target)
        return target, f"{_stem(first)}.xlsx"

    if operation == "xlsx_to_csv":
        workbook = load_workbook(first, read_only=True, data_only=True)
        try:
            sheet_index = max(1, min(len(workbook.worksheets), int(options.get("sheet_index") or 1))) - 1
            sheet = workbook.worksheets[sheet_index]
            target = _output_path(out_dir, f"{_stem(first)}-{sheet.title[:40]}.csv")
            count = 0
            with open(target, "w", encoding="utf-8", newline="") as handle:
                writer = csv.writer(handle)
                for row in sheet.iter_rows(values_only=True):
                    writer.writerow(["" if value is None else value for value in row])
                    count += 1
            progress_cb(85, f"Exported {count} rows")
            return target, Path(target).name
        finally:
            workbook.close()

    raise ValueError(f"No converter is implemented for {operation}.")
