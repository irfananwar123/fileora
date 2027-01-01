"""Real document conversion implementations.

Every converter writes a verified file to the job directory and reports
progress only after a concrete unit of work has completed.
"""

from __future__ import annotations

import base64
import csv
import difflib
import html as html_lib
import io
import os
import re
import zipfile
from html.parser import HTMLParser
from collections import Counter
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError
from docx import Document
from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4, landscape, letter
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
import pymupdf as fitz

MAX_IMAGE_PIXELS = 40_000_000
MAX_OUTPUT_DIMENSION = 8000
MAX_BATCH_PIXELS = 80_000_000
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS


class ConversionCancelled(Exception):
    pass


def _too_large() -> ValueError:
    return ValueError(f"This image is too large. The limit is {MAX_IMAGE_PIXELS // 1_000_000} megapixels.")


def _open_image(path: str | Path) -> Image.Image:
    """Decode an image safely: real content, pixel limit, EXIF orientation."""
    try:
        opened = Image.open(path)
    except UnidentifiedImageError as exc:
        raise ValueError("This image could not be read. It may be corrupted or in an unsupported format.") from exc
    except Image.DecompressionBombError as exc:
        raise _too_large() from exc
    except OSError as exc:
        raise ValueError("This image could not be read. It may be corrupted or in an unsupported format.") from exc
    try:
        width, height = opened.size
        if width * height > MAX_IMAGE_PIXELS:
            raise _too_large()
        image = ImageOps.exif_transpose(opened)
        if image is opened:
            image = opened.copy()
        image.load()
        return image
    except ValueError:
        raise
    except Image.DecompressionBombError as exc:
        raise _too_large() from exc
    except OSError as exc:
        raise ValueError("This image could not be read. It may be corrupted or in an unsupported format.") from exc
    finally:
        opened.close()


def _flatten_alpha(image: Image.Image) -> Image.Image:
    """Composite transparency onto white for formats that cannot store alpha."""
    if image.mode == "P" and "transparency" in image.info:
        image = image.convert("RGBA")
    if image.mode in {"RGBA", "LA"}:
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, "white")
        background.paste(rgba, mask=rgba.getchannel("A"))
        return background
    if image.mode in {"RGB", "L"}:
        return image
    return image.convert("RGB")


def _normalize_for_png(image: Image.Image) -> Image.Image:
    """Keep alpha-capable modes; convert modes PNG cannot represent."""
    if image.mode in {"RGB", "RGBA", "L", "LA"}:
        return image
    if image.mode == "P":
        return image.convert("RGBA") if "transparency" in image.info else image.convert("RGB")
    if image.mode in {"1", "I", "I;16", "F"}:
        return image.convert("L")
    return _flatten_alpha(image)


def _prepare_for_format(image: Image.Image, fmt: str) -> Image.Image:
    if fmt == "PNG":
        return _normalize_for_png(image)
    if fmt == "JPEG":
        return _flatten_alpha(image)
    if fmt == "WEBP":
        if image.mode in {"RGB", "RGBA"}:
            return image
        if image.mode == "P":
            return image.convert("RGBA" if "transparency" in image.info else "RGB")
        if "A" in image.getbands():
            return image.convert("RGBA")
        return image.convert("RGB")
    if fmt == "PDF":
        return _flatten_alpha(image)
    return image


def _save_image(image: Image.Image, target: str, fmt: str, quality: int = 90) -> None:
    if fmt == "PNG":
        _normalize_for_png(image).save(target, format="PNG", optimize=True)
    elif fmt == "JPEG":
        _flatten_alpha(image).save(target, format="JPEG", quality=quality, optimize=True)
    elif fmt == "WEBP":
        _prepare_for_format(image, "WEBP").save(target, format="WEBP", quality=quality, method=4)
    else:
        image.save(target, format=fmt)


def _check(cancel_cb) -> None:
    if cancel_cb and cancel_cb():
        raise ConversionCancelled("Conversion was cancelled.")


def _stem(path: str | Path) -> str:
    name = Path(path).stem.strip() or "file"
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


def _ordered_pages(raw: str, page_count: int) -> list[int]:
    """Parse '1,3-5' into an ordered 0-based list, preserving the written order."""
    raw = (raw or "").strip()
    if not raw:
        return list(range(page_count))
    pages: list[int] = []
    seen: set[int] = set()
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
            indices = range(low - 1, high)
        elif part.isdigit():
            page = int(part)
            if page < 1 or page > page_count:
                raise ValueError(f"Page {page} does not exist in this document.")
            indices = [page - 1]
        else:
            raise ValueError(f"Invalid page number: {part}")
        for index in indices:
            if index not in seen:
                seen.add(index)
                pages.append(index)
    if not pages:
        raise ValueError("No valid pages were selected.")
    return pages


def _hex_rgb(value: str) -> tuple[float, float, float]:
    value = (value or "").strip().lstrip("#")
    if len(value) == 3:
        value = "".join(ch * 2 for ch in value)
    if len(value) != 6:
        return (0.1, 0.1, 0.12)
    try:
        return (int(value[0:2], 16) / 255, int(value[2:4], 16) / 255, int(value[4:6], 16) / 255)
    except ValueError:
        return (0.1, 0.1, 0.12)


def _text_document_to_pdf(lines: list[str], output: str, title: str) -> None:
    pdf = canvas.Canvas(output, pagesize=A4, title=title, author="File to PDF")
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


def _wrap_text(pdf: canvas.Canvas, line: str, font: str, size: float, max_width: float) -> list[str]:
    words = line.split(" ")
    wrapped: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if pdf.stringWidth(candidate, font, size) > max_width and current:
            wrapped.append(current)
            current = word
        else:
            current = candidate
    wrapped.append(current)
    return wrapped


def _pptx_slides(path: str) -> list[tuple[int, list[str]]]:
    """Extract slide text and tables in order (lazy import keeps worker startup light)."""
    from pptx import Presentation

    try:
        presentation = Presentation(path)
    except Exception as exc:
        raise ValueError("This PowerPoint file could not be read. It may be corrupted.") from exc
    slides: list[tuple[int, list[str]]] = []
    for index, slide in enumerate(presentation.slides, start=1):
        lines: list[str] = []
        for shape in slide.shapes:
            if getattr(shape, "has_text_frame", False) and shape.has_text_frame:
                for paragraph in shape.text_frame.paragraphs:
                    text = "".join(run.text for run in paragraph.runs).strip() or paragraph.text.strip()
                    if text:
                        lines.append(text)
            if getattr(shape, "has_table", False) and shape.has_table:
                for row in shape.table.rows:
                    lines.append(" | ".join(cell.text.strip() for cell in row.cells))
        slides.append((index, lines))
    if not slides:
        raise ValueError("The presentation has no slides.")
    return slides



def _ordered_pages(raw: str, page_count: int) -> list[int]:
    """Parse an ordered 1-based page list such as '3,1,2-4'. Empty means all pages."""
    raw = (raw or "").strip()
    if not raw:
        return list(range(page_count))
    ordered: list[int] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            start, end = part.split("-", 1)
            if not start.strip().isdigit() or not end.strip().isdigit():
                raise ValueError(f"Invalid page range: {part}")
            low, high = int(start), int(end)
            if low < 1 or high > page_count or low > high:
                raise ValueError(f"Page range {part} is outside this document.")
            ordered.extend(range(low - 1, high))
        elif part.isdigit():
            page = int(part)
            if page < 1 or page > page_count:
                raise ValueError(f"Page {page} does not exist in this document.")
            ordered.append(page - 1)
        else:
            raise ValueError(f"Invalid page number: {part}")
    if not ordered:
        raise ValueError("No pages were selected.")
    return ordered


class _HTMLBlocks(HTMLParser):
    """Small, dependency-free HTML to text-block extractor."""

    SKIP = {"script", "style", "noscript", "template", "svg"}
    BLOCKS = {"p", "div", "section", "article", "header", "footer", "main", "aside", "blockquote", "pre", "li", "h1", "h2", "h3", "h4", "h5", "h6"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: list[tuple[str, str]] = []
        self.buf: list[str] = []
        self.skip_depth = 0
        self.kind = "p"
        self.row: list[str] | None = None
        self.cell: list[str] | None = None

    def _flush(self) -> None:
        raw = "".join(self.buf)
        if self.kind == "pre":
            text = raw.strip("\r\n")
        else:
            text = " ".join(raw.split())
        if text:
            self.blocks.append((self.kind, text))
        self.buf = []
        self.kind = "p"

    def handle_starttag(self, tag: str, attrs) -> None:
        tag = tag.lower()
        if tag in self.SKIP:
            self.skip_depth += 1
            return
        if self.skip_depth:
            return
        if tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            self._flush()
            self.kind = tag
        elif tag == "li":
            self._flush()
            self.kind = "li"
        elif tag == "pre":
            self._flush()
            self.kind = "pre"
        elif tag in self.BLOCKS:
            self._flush()
            self.kind = "p" if tag in {"div", "section", "article", "header", "footer", "main", "aside", "blockquote"} else tag
        elif tag == "br":
            self.buf.append("\n")
        elif tag == "tr":
            self._flush()
            self.row = []
        elif tag in {"td", "th"}:
            self.cell = []
        elif tag in {"ul", "ol"}:
            pass

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in self.SKIP:
            self.skip_depth = max(0, self.skip_depth - 1)
            return
        if self.skip_depth:
            return
        if tag in {"td", "th"}:
            if self.cell is not None:
                if self.row is None:
                    self.row = []
                self.row.append(" ".join("".join(self.cell).split()))
                self.cell = None
        elif tag == "tr":
            if self.row:
                cells = [cell for cell in self.row if cell]
                if cells:
                    self.blocks.append(("row", " | ".join(cells)))
            self.row = None
        elif tag in self.BLOCKS:
            self._flush()

    def handle_data(self, data: str) -> None:
        if self.skip_depth:
            return
        if self.cell is not None:
            self.cell.append(data)
        else:
            self.buf.append(data)


def _read_html_source(path: str) -> str:
    raw = Path(path).read_bytes()
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        return raw.decode("utf-16", errors="replace")
    return raw.decode("utf-8-sig", errors="replace")


def _html_pdf_blocks(path: str) -> list[tuple[str, str]]:
    parser = _HTMLBlocks()
    parser.feed(_read_html_source(path))
    parser.close()
    parser._flush()
    return parser.blocks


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
        target = _output_path(out_dir, "file-to-pdf-merged.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        return target, "file-to-pdf-merged.pdf"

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

    if operation == "remove_blank_pages":
        src = fitz.open(first)
        out = None
        try:
            kept: list[int] = []
            total = src.page_count
            for i in range(total):
                _check(cancel_cb)
                page = src.load_page(i)
                # Render at a readable sample density and count actual ink pixels.
                # This treats text, images and vector drawings uniformly: a page
                # with only a short line of text still has visible ink, while a
                # white page (even with hidden text or metadata) does not.
                pix = page.get_pixmap(matrix=fitz.Matrix(0.5, 0.5), alpha=False)
                samples = pix.samples
                total_pixels = max(1, len(samples) // 3)
                if samples:
                    ink = 0
                    for offset in range(0, len(samples) - 2, 3):
                        if samples[offset] < 240 or samples[offset + 1] < 240 or samples[offset + 2] < 240:
                            ink += 1
                    threshold = max(10, total_pixels * 0.0002)
                    has_ink = ink >= threshold
                else:
                    text = (page.get_text("text") or "").strip()
                    has_ink = bool(text) or bool(page.get_images(full=True)) or bool(page.get_drawings())
                if has_ink:
                    kept.append(i)
                progress_cb(20 + int(60 * (i + 1) / max(1, total)), f"Scanned page {i + 1} of {total}")
            if not kept:
                raise ValueError("Every page in this PDF looks blank, so there is nothing left to keep.")
            out = fitz.open()
            for i in kept:
                out.insert_pdf(src, from_page=i, to_page=i)
            target = _output_path(out_dir, f"{_stem(first)}-no-blanks.pdf")
            out.save(target, deflate=True, garbage=4)
            return target, f"{_stem(first)}-no-blanks.pdf"
        finally:
            if out is not None:
                out.close()
            src.close()

    if operation == "split_pdf_by_size":
        reader = PdfReader(first)
        if reader.is_encrypted and reader.decrypt("") == 0:
            raise ValueError("This PDF is password protected. Unlock it first.")
        total = len(reader.pages)
        try:
            max_mb = float(options.get("max_mb") or options.get("max_size_mb") or 2)
        except (TypeError, ValueError) as exc:
            raise ValueError("Max size per part must be a number.") from exc
        if not (0.05 <= max_mb <= 500):
            raise ValueError("Max size per part must be between 0.05 MB and 500 MB.")
        max_bytes = max(64 * 1024, int(max_mb * 1024 * 1024))
        target = _output_path(out_dir, f"{_stem(first)}-size-split.zip")
        part = 1
        start = 0
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
            while start < total:
                _check(cancel_cb)
                # Try to fit as many pages as possible starting at `start`.
                end = start
                last_good = None
                while end < total:
                    writer = PdfWriter()
                    for i in range(start, end + 1):
                        writer.add_page(reader.pages[i])
                    buf = io.BytesIO()
                    writer.write(buf)
                    size = buf.tell()
                    if size <= max_bytes or last_good is None:
                        last_good = (end, buf.getvalue())
                        end += 1
                        # if a single page already exceeds limit, still accept it as one part
                        if size > max_bytes and (end - 1) == start:
                            break
                        continue
                    break
                if last_good is None:
                    # should not happen, but keep safe
                    writer = PdfWriter()
                    writer.add_page(reader.pages[start])
                    buf = io.BytesIO(); writer.write(buf)
                    last_good = (start, buf.getvalue())
                end_page, data = last_good
                archive.writestr(f"{_stem(first)}-part-{part:02d}-p{start+1:03d}-to-p{end_page+1:03d}.pdf", data)
                progress_cb(50 + int(45 * (end_page + 1) / total), f"Created part {part} (pages {start+1}-{end_page+1})")
                part += 1
                start = end_page + 1
        return target, f"{_stem(first)}-size-split.zip"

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

    if operation == "pdf_to_jpg":
        doc = fitz.open(first)
        try:
            dpi = max(72, min(300, int(options.get("dpi") or 150)))
            quality = max(40, min(95, int(options.get("quality") or 85)))
            total = doc.page_count
            target = _output_path(out_dir, f"{_stem(first)}-pages-jpg.zip")
            with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
                for index in range(total):
                    _check(cancel_cb)
                    pix = doc.load_page(index).get_pixmap(dpi=dpi, alpha=False)
                    image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                    buffer = io.BytesIO()
                    image.save(buffer, format="JPEG", quality=quality, optimize=True)
                    archive.writestr(f"{_stem(first)}-page-{index + 1:03d}.jpg", buffer.getvalue())
                    progress_cb(50 + int(45 * (index + 1) / total), f"Exported page {index + 1} of {total}")
            return target, f"{_stem(first)}-pages-jpg.zip"
        finally:
            doc.close()

    if operation == "extract_pages":
        reader = PdfReader(first)
        if reader.is_encrypted and reader.decrypt(str(options.get("password") or "")) == 0:
            raise ValueError("This PDF is password protected. Use Unlock PDF first.")
        selected = sorted(_parse_pages(str(options.get("pages") or ""), len(reader.pages)))
        writer = PdfWriter()
        for position, index in enumerate(selected, start=1):
            _check(cancel_cb)
            writer.add_page(reader.pages[index])
            progress_cb(50 + int(45 * position / len(selected)), f"Kept page {index + 1}")
        target = _output_path(out_dir, f"{_stem(first)}-selected.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        return target, f"{_stem(first)}-selected.pdf"

    if operation == "add_page_numbers":
        doc = fitz.open(first)
        try:
            total = doc.page_count
            font_size = max(7, min(24, int(options.get("font_size") or 11)))
            try:
                start_number = max(1, min(9999, int(str(options.get("start_number") or "1").strip() or "1")))
            except (TypeError, ValueError) as exc:
                raise ValueError("Start number must be a whole number.") from exc
            for index in range(total):
                _check(cancel_cb)
                page = doc.load_page(index)
                label = str(start_number + index)
                width = fitz.get_text_length(label, fontname="helv", fontsize=font_size)
                page.insert_text(
                    ((page.rect.width - width) / 2, page.rect.height - 24),
                    label, fontname="helv", fontsize=font_size, color=(0.28, 0.30, 0.34),
                )
                progress_cb(50 + int(45 * (index + 1) / total), f"Numbered page {index + 1} of {total}")
            target = _output_path(out_dir, f"{_stem(first)}-numbered.pdf")
            doc.save(target, garbage=3, deflate=True)
            return target, f"{_stem(first)}-numbered.pdf"
        finally:
            doc.close()

    if operation == "protect_pdf":
        password = str(options.get("password") or "")
        if len(password) < 4:
            raise ValueError("Enter a password with at least 4 characters.")
        reader = PdfReader(first)
        if reader.is_encrypted and reader.decrypt("") == 0:
            raise ValueError("This PDF is already password protected. Unlock it first.")
        writer = PdfWriter()
        for page in reader.pages:
            _check(cancel_cb)
            writer.add_page(page)
        writer.encrypt(user_password=password, owner_password=password, algorithm="AES-256")
        target = _output_path(out_dir, f"{_stem(first)}-protected.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        progress_cb(90, "PDF encrypted with AES-256")
        return target, f"{_stem(first)}-protected.pdf"

    if operation == "unlock_pdf":
        password = str(options.get("password") or "")
        reader = PdfReader(first)
        if reader.is_encrypted:
            try:
                unlocked = reader.decrypt(password)
            except Exception as exc:
                raise ValueError("That password could not unlock this PDF.") from exc
            if not unlocked:
                raise ValueError("Incorrect password for this PDF.")
        writer = PdfWriter()
        for page in reader.pages:
            _check(cancel_cb)
            writer.add_page(page)
        target = _output_path(out_dir, f"{_stem(first)}-unlocked.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        progress_cb(90, "Password protection removed")
        return target, f"{_stem(first)}-unlocked.pdf"

    if operation == "pdf_to_docx":
        doc = fitz.open(first)
        try:
            total = doc.page_count
            document = Document()
            for index in range(total):
                _check(cancel_cb)
                text = doc.load_page(index).get_text("text")
                for line in text.splitlines():
                    if line.strip():
                        document.add_paragraph(line.strip())
                if index < total - 1:
                    document.add_page_break()
                progress_cb(50 + int(45 * (index + 1) / total), f"Converted page {index + 1} of {total}")
            target = _output_path(out_dir, f"{_stem(first)}.docx")
            document.save(target)
            return target, f"{_stem(first)}.docx"
        finally:
            doc.close()

    if operation == "summarize_pdf":
        doc = fitz.open(first)
        try:
            total = doc.page_count
            chunks: list[str] = []
            for index in range(total):
                _check(cancel_cb)
                chunks.append(doc.load_page(index).get_text("text"))
                progress_cb(35 + int(30 * (index + 1) / total), f"Read page {index + 1} of {total}")
        finally:
            doc.close()
        text = re.sub(r"\s+", " ", " ".join(chunks)).strip()
        if not text:
            raise ValueError("No selectable text was found in this PDF. Scanned pages need OCR first.")
        try:
            limit = max(1, min(15, int(options.get("sentences") or 5)))
        except (TypeError, ValueError):
            limit = 5
        raw_sentences = re.split(r"(?<=[.!?])\s+", text)
        sentences = [sentence.strip() for sentence in raw_sentences if len(sentence.strip()) >= 25]
        if not sentences:
            sentences = [text[:500]]
        stopwords = {
            "the", "and", "for", "that", "with", "this", "from", "have", "will", "not", "are", "was", "were",
            "been", "their", "there", "they", "which", "would", "could", "should", "about", "into", "than",
            "then", "when", "where", "what", "your", "you", "our", "its", "but", "has", "had", "were", "also",
            "more", "most", "such", "can", "may", "one", "two", "all", "any", "each", "other", "some", "only",
        }
        words = [word.lower() for word in re.findall(r"[A-Za-z][A-Za-z'-]{2,}", text)]
        frequencies = Counter(word for word in words if word not in stopwords)
        scored = []
        for index, sentence in enumerate(sentences):
            tokens = [word.lower() for word in re.findall(r"[A-Za-z][A-Za-z'-]{2,}", sentence)]
            if not tokens:
                continue
            score = sum(frequencies[token] for token in tokens if token not in stopwords) / (len(tokens) ** 0.5)
            scored.append((score, index, sentence))
        chosen = sorted(sorted(scored, key=lambda item: (-item[0], item[1]))[:limit], key=lambda item: item[1])
        lines = [
            "FILE TO PDF SUMMARY",
            "=" * 30,
            f"Document: {original_names[0]}",
            f"Pages: {total}",
            "",
        ]
        lines.extend(f"- {sentence}" for _, _, sentence in chosen)
        target = _output_path(out_dir, f"{_stem(first)}-summary.txt")
        Path(target).write_text("\n".join(lines) + "\n", encoding="utf-8")
        progress_cb(90, "Summary written")
        return target, f"{_stem(first)}-summary.txt"

    if operation == "inspect_pdf":
        doc = fitz.open(first)
        try:
            metadata = doc.metadata or {}
            lines = [
                "FILE TO PDF PDF INSPECTION REPORT",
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
        image = _prepare_for_format(_open_image(first), fmt)
        quality = max(1, min(100, int(options.get("quality") or 90)))
        progress_cb(70, "Image decoded")
        _check(cancel_cb)
        target = _output_path(out_dir, f"{_stem(first)}{ext}")
        _save_image(image, target, fmt, quality)
        progress_cb(95, "Output written")
        return target, f"{_stem(first)}{ext}"

    if operation == "resize_image":
        image = _open_image(first)
        try:
            width = int(str(options.get("width") or "0").strip())
            height = int(str(options.get("height") or "0").strip())
        except (TypeError, ValueError) as exc:
            raise ValueError("Width and height must be whole numbers.") from exc
        if width < 0 or height < 0 or (not width and not height):
            raise ValueError("Enter a width, a height, or both.")
        if width > MAX_OUTPUT_DIMENSION or height > MAX_OUTPUT_DIMENSION:
            raise ValueError(f"Width and height must be {MAX_OUTPUT_DIMENSION} pixels or less.")
        keep_aspect = str(options.get("keep_aspect", "1")).strip().lower() not in {"0", "false", "no", "off"}
        if width and height:
            if keep_aspect:
                scale = min(width / image.width, height / image.height)
                size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
            else:
                size = (width, height)
        elif width:
            size = (width, max(1, round(image.height * width / image.width)))
        else:
            size = (max(1, round(image.width * height / image.height)), height)
        _check(cancel_cb)
        resized = image.resize(size, Image.Resampling.LANCZOS)
        progress_cb(75, f"Resized to {size[0]} × {size[1]}")
        target = _output_path(out_dir, f"{_stem(first)}-resized.png")
        _save_image(resized, target, "PNG")
        progress_cb(95, "Output written")
        return target, f"{_stem(first)}-resized.png"

    if operation == "image_to_pdf":
        images = []
        total_pixels = 0
        for index, path in enumerate(paths):
            _check(cancel_cb)
            image = _prepare_for_format(_open_image(path), "PDF")
            total_pixels += image.width * image.height
            if total_pixels > MAX_BATCH_PIXELS:
                raise ValueError("These images are too large to combine in one PDF. Reduce their size or convert fewer files at once.")
            images.append(image)
            progress_cb(50 + int(40 * (index + 1) / len(paths)), f"Prepared image {index + 1} of {len(paths)}")
        target = _output_path(out_dir, "file-to-pdf-images.pdf")
        images[0].save(target, "PDF", save_all=True, append_images=images[1:], resolution=150.0)
        progress_cb(95, "PDF written")
        return target, "file-to-pdf-images.pdf"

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

    if operation == "pptx_to_text":
        slides = _pptx_slides(first)
        chunks: list[str] = []
        for position, (index, lines) in enumerate(slides, start=1):
            _check(cancel_cb)
            chunks.append(f"--- Slide {index} ---")
            chunks.extend(lines or ["(no text on this slide)"])
            progress_cb(50 + int(45 * position / len(slides)), f"Extracted slide {position} of {len(slides)}")
        target = _output_path(out_dir, f"{_stem(first)}.txt")
        Path(target).write_text("\n".join(chunks), encoding="utf-8")
        return target, f"{_stem(first)}.txt"

    if operation == "pptx_to_pdf":
        slides = _pptx_slides(first)
        target = _output_path(out_dir, f"{_stem(first)}.pdf")
        pdf = canvas.Canvas(target, pagesize=A4, title=original_names[0], author="File to PDF")
        width, height = A4
        for position, (index, lines) in enumerate(slides, start=1):
            _check(cancel_cb)
            y = height - 56
            pdf.setFont("Helvetica-Bold", 13)
            pdf.drawString(56, y, f"Slide {index}")
            y -= 22
            pdf.setFont("Helvetica", 10.5)
            for line in lines or ["(no text on this slide)"]:
                for wrapped in _wrap_text(pdf, line, "Helvetica", 10.5, width - 112):
                    if y < 56:
                        pdf.showPage()
                        pdf.setFont("Helvetica", 10.5)
                        y = height - 56
                    pdf.drawString(56, y, wrapped.encode("latin-1", "replace").decode("latin-1"))
                    y -= 15
            pdf.showPage()
            progress_cb(50 + int(45 * position / len(slides)), f"Rendered slide {position} of {len(slides)}")
        pdf.save()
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

    if operation == "organize_pdf":
        doc = fitz.open(first)
        result = fitz.open()
        try:
            total = doc.page_count
            order = _ordered_pages(str(options.get("order") or ""), total)
            try:
                angle = int(str(options.get("rotation") or "0").strip() or "0")
            except ValueError as exc:
                raise ValueError("Rotation must be 0, 90, 180 or 270 degrees.") from exc
            if angle not in {0, 90, 180, 270}:
                raise ValueError("Rotation must be 0, 90, 180 or 270 degrees.")
            try:
                margin_mm = max(0.0, min(50.0, float(str(options.get("margin_mm") or "0").strip() or "0")))
            except ValueError as exc:
                raise ValueError("Margin must be a number of millimetres.") from exc
            margin = margin_mm * 72 / 25.4
            for position, index in enumerate(order, start=1):
                _check(cancel_cb)
                result.insert_pdf(doc, from_page=index, to_page=index)
                page = result[-1]
                if angle:
                    page.set_rotation((page.rotation + angle) % 360)
                if margin > 0:
                    rect = page.rect
                    cropped = fitz.Rect(rect.x0 + margin, rect.y0 + margin, rect.x1 - margin, rect.y1 - margin)
                    if cropped.width > 12 and cropped.height > 12:
                        page.set_cropbox(cropped)
                progress_cb(45 + int(45 * position / len(order)), f"Prepared page {position} of {len(order)}")
            target = _output_path(out_dir, f"{_stem(first)}-organized.pdf")
            result.save(target, garbage=4, deflate=True)
            return target, f"{_stem(first)}-organized.pdf"
        finally:
            result.close()
            doc.close()

    if operation == "repair_pdf":
        doc = fitz.open(first)
        try:
            if doc.page_count < 1:
                raise ValueError("This PDF has no pages to repair.")
            remove_metadata = str(options.get("remove_metadata") or "1") not in {"0", "false", "False", "no"}
            if remove_metadata:
                doc.set_metadata({})
            _check(cancel_cb)
            progress_cb(65, "Rebuilding PDF structure")
            target = _output_path(out_dir, f"{_stem(first)}-repaired.pdf")
            doc.save(target, garbage=4, deflate=True, clean=True)
            return target, f"{_stem(first)}-repaired.pdf"
        finally:
            doc.close()

    if operation == "pdf_to_excel":
        from openpyxl.styles import Font, PatternFill
        doc = fitz.open(first)
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = str(options.get("sheet") or "Extracted")[:31] or "Extracted"
        try:
            mode = str(options.get("mode") or "tables")
            total_rows = 0
            any_text = False
            total_pages = doc.page_count
            for page_index in range(total_pages):
                _check(cancel_cb)
                page = doc.load_page(page_index)
                text = page.get_text("text") or ""
                if text.strip():
                    any_text = True
                if mode != "text":
                    try:
                        finder = page.find_tables()
                        tables = list(getattr(finder, "tables", []) or [])
                    except Exception:
                        tables = []
                    for table in tables:
                        rows = table.extract() or []
                        if not rows:
                            continue
                        if total_rows:
                            sheet.append([])
                        for row in rows:
                            sheet.append(["" if cell is None else str(cell).strip() for cell in row])
                            total_rows += 1
                else:
                    lines = [line.strip() for line in text.splitlines() if line.strip()]
                    for line in lines:
                        parts = [part.strip() for part in re.split(r"\s{2,}", line) if part.strip()]
                        sheet.append(parts or [line])
                        total_rows += 1
                progress_cb(40 + int(45 * (page_index + 1) / total_pages), f"Scanned page {page_index + 1} of {total_pages}")
            if total_rows == 0:
                if not any_text:
                    raise ValueError("No selectable text or tables were found. Run OCR PDF first for scanned pages.")
                # A textual PDF without detected tables still gets a usable sheet.
                for page_index in range(total_pages):
                    page = doc.load_page(page_index)
                    for line in (page.get_text("text") or "").splitlines():
                        if line.strip():
                            parts = [part.strip() for part in re.split(r"\s{2,}", line.strip()) if part.strip()]
                            sheet.append(parts or [line.strip()])
                            total_rows += 1
            if total_rows == 0:
                raise ValueError("No table or text rows could be extracted from this PDF.")
            for column_cells in sheet.columns:
                letter_name = get_column_letter(column_cells[0].column)
                longest = max((len(str(cell.value or "")) for cell in column_cells), default=8)
                sheet.column_dimensions[letter_name].width = min(55, max(12, longest + 2))
            for cell in sheet[1]:
                if cell.value:
                    cell.font = Font(bold=True)
                    cell.fill = PatternFill("solid", fgColor="EEF2FF")
            target = _output_path(out_dir, f"{_stem(first)}.xlsx")
            progress_cb(90, f"Wrote {total_rows} rows to Excel")
            workbook.save(target)
            return target, f"{_stem(first)}.xlsx"
        finally:
            workbook.close()
            doc.close()

    if operation == "pdf_to_ppt":
        from pptx import Presentation
        from pptx.util import Inches
        doc = fitz.open(first)
        presentation = Presentation()
        try:
            if doc.page_count < 1:
                raise ValueError("This PDF has no pages to convert.")
            first_rect = doc.load_page(0).rect
            slide_w = 10.0
            ratio = first_rect.height / max(1.0, first_rect.width)
            slide_h = max(5.0, min(10.0, slide_w * ratio))
            presentation.slide_width = Inches(slide_w)
            presentation.slide_height = Inches(slide_h)
            blank = presentation.slide_layouts[6]
            layout_mode = str(options.get("layout") or "editable")
            total_pages = doc.page_count
            for page_index in range(total_pages):
                _check(cancel_cb)
                page = doc.load_page(page_index)
                slide = presentation.slides.add_slide(blank)
                rect = page.rect
                scale_x = slide_w / max(1.0, rect.width)
                scale_y = slide_h / max(1.0, rect.height)
                blocks = page.get_text("dict").get("blocks", [])
                text_blocks = []
                for block in blocks:
                    if block.get("type") != 0:
                        continue
                    lines = []
                    font_size = 12.0
                    for line in block.get("lines", []):
                        spans = line.get("spans", [])
                        text = "".join(span.get("text", "") for span in spans)
                        if text.strip():
                            lines.append(text)
                            if spans:
                                font_size = float(spans[0].get("size", 12.0) or 12.0)
                    text = "\n".join(lines).strip()
                    if text:
                        text_blocks.append((block.get("bbox", (0, 0, 100, 20)), text, font_size))
                if layout_mode == "image" or not text_blocks:
                    pix = page.get_pixmap(dpi=150, alpha=False)
                    image_io = io.BytesIO(pix.tobytes("png"))
                    image_ratio = pix.width / max(1, pix.height)
                    slide_ratio = slide_w / slide_h
                    if image_ratio > slide_ratio:
                        draw_w = slide_w
                        draw_h = slide_w / image_ratio
                        left = 0.0
                        top = (slide_h - draw_h) / 2
                    else:
                        draw_h = slide_h
                        draw_w = slide_h * image_ratio
                        top = 0.0
                        left = (slide_w - draw_w) / 2
                    slide.shapes.add_picture(image_io, Inches(left), Inches(top), width=Inches(draw_w), height=Inches(draw_h))
                else:
                    for bbox, text, source_size in text_blocks:
                        x0, y0, x1, y1 = bbox
                        left = max(0.0, min(slide_w - 0.25, x0 * scale_x))
                        top = max(0.0, min(slide_h - 0.25, y0 * scale_y))
                        width = max(0.3, min(slide_w - left, (x1 - x0) * scale_x + 0.15))
                        height = max(0.25, min(slide_h - top, (y1 - y0) * scale_y + 0.1))
                        box = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
                        frame = box.text_frame
                        frame.word_wrap = True
                        frame.text = text
                        point_size = max(7, min(40, source_size * (slide_w * 72 / max(1.0, rect.width))))
                        for paragraph in frame.paragraphs:
                            for run in paragraph.runs:
                                run.font.size = Inches(point_size / 72)
                progress_cb(40 + int(50 * (page_index + 1) / total_pages), f"Built slide {page_index + 1} of {total_pages}")
            target = _output_path(out_dir, f"{_stem(first)}.pptx")
            presentation.save(target)
            return target, f"{_stem(first)}.pptx"
        finally:
            doc.close()

    if operation == "excel_to_pdf":
        if Path(first).suffix.lower() == ".csv":
            with open(first, "r", encoding="utf-8-sig", newline="") as handle:
                sheets = [(_stem(first) or "Sheet1", list(csv.reader(handle)))]
        else:
            workbook = load_workbook(first, read_only=True, data_only=True)
            try:
                sheets = []
                for worksheet in workbook.worksheets:
                    rows = [["" if value is None else str(value) for value in row] for row in worksheet.iter_rows(values_only=True)]
                    sheets.append((worksheet.title, rows))
            finally:
                workbook.close()
        orientation = str(options.get("orientation") or "landscape")
        page_size = landscape(A4) if orientation == "landscape" else A4
        if str(options.get("paper") or "a4").lower() == "letter":
            page_size = landscape(letter) if orientation == "landscape" else letter
        target = _output_path(out_dir, f"{_stem(first)}.pdf")
        pdf = canvas.Canvas(target, pagesize=page_size, title=original_names[0], author="File to PDF")
        width, height = page_size
        margin = 36
        usable_w = width - 2 * margin
        prepared = [(name, rows) for name, rows in sheets if any(any(str(c).strip() for c in row) for row in rows)]
        if not prepared:
            pdf.setFont("Helvetica", 11)
            pdf.drawString(margin, height - margin, "This spreadsheet is empty.")
            pdf.showPage()
        for sheet_number, (name, rows) in enumerate(prepared, start=1):
            _check(cancel_cb)
            columns = max((len(row) for row in rows), default=0)
            if columns == 0:
                continue
            col_width = usable_w / columns
            font_size = max(5.5, min(9.0, col_width / 6.2))
            row_height = font_size * 1.55
            pdf.setFont("Helvetica-Bold", 12)
            pdf.drawString(margin, height - margin + 6, str(name)[:80])
            y = height - margin - 10
            for row_index, row in enumerate(rows):
                if y - row_height < margin:
                    pdf.showPage()
                    pdf.setFont("Helvetica-Bold", 12)
                    pdf.drawString(margin, height - margin + 6, str(name)[:80])
                    y = height - margin - 10
                pdf.setFont("Helvetica-Bold" if row_index == 0 else "Helvetica", font_size)
                max_chars = max(1, int(col_width / (font_size * 0.5)))
                for col_index in range(columns):
                    value = str(row[col_index]) if col_index < len(row) else ""
                    value = " ".join(value.split())
                    if len(value) > max_chars:
                        value = value[: max(1, max_chars - 1)] + "..."
                    pdf.drawString(margin + col_index * col_width + 1, y, value)
                pdf.setStrokeColorRGB(0.85, 0.85, 0.85)
                pdf.setLineWidth(0.35)
                pdf.line(margin, y - 3, width - margin, y - 3)
                y -= row_height
            pdf.showPage()
            progress_cb(40 + int(50 * sheet_number / max(1, len(prepared))), f"Rendered {name[:40]}")
        pdf.save()
        return target, f"{_stem(first)}.pdf"

    if operation == "html_to_pdf":
        from reportlab.lib import colors
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
        blocks = _html_pdf_blocks(first)
        if not blocks:
            raise ValueError("No readable HTML text was found in this file.")
        page_size = letter if str(options.get("paper") or "a4").lower() == "letter" else A4
        target = _output_path(out_dir, f"{_stem(first)}.pdf")
        styles = getSampleStyleSheet()
        heading_styles = {
            "h1": ParagraphStyle("Fh1", parent=styles["Heading1"], fontSize=20, leading=24, spaceAfter=10, textColor=colors.HexColor("#111827")),
            "h2": ParagraphStyle("Fh2", parent=styles["Heading2"], fontSize=16, leading=20, spaceAfter=8, textColor=colors.HexColor("#111827")),
            "h3": ParagraphStyle("Fh3", parent=styles["Heading3"], fontSize=13, leading=17, spaceAfter=6, textColor=colors.HexColor("#1F2937")),
        }
        body_style = ParagraphStyle("Fbody", parent=styles["BodyText"], fontSize=10.5, leading=15, spaceAfter=5)
        bullet_style = ParagraphStyle("Fbullet", parent=body_style, leftIndent=14, bulletIndent=4)
        pre_style = ParagraphStyle("Fpre", parent=body_style, fontName="Courier", fontSize=8.5, leading=11, backColor=colors.HexColor("#F3F4F6"), borderPadding=6)
        story = []
        for kind, text in blocks:
            safe = html_lib.escape(text).replace("\n", "<br/>")
            if kind == "row":
                cells = [cell.strip() for cell in text.split(" | ")]
                if cells:
                    table = Table([cells], repeatRows=0)
                    table.setStyle(TableStyle([
                        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ("LEFTPADDING", (0, 0), (-1, -1), 5),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                    ]))
                    story.append(table)
                    story.append(Spacer(1, 5))
                continue
            if kind in heading_styles:
                story.append(Paragraph(safe, heading_styles[kind]))
            elif kind == "li":
                story.append(Paragraph(safe, bullet_style, bulletText="\u2022"))
            elif kind == "pre":
                story.append(Paragraph(safe, pre_style))
            else:
                story.append(Paragraph(safe, body_style))
        document = SimpleDocTemplate(
            target, pagesize=page_size, title=original_names[0], author="File to PDF",
            leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm,
        )
        document.build(story)
        progress_cb(90, "HTML rendered to PDF")
        return target, f"{_stem(first)}.pdf"

    if operation == "watermark_pdf":
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it before adding a watermark.")
            text = str(options.get("text") or "CONFIDENTIAL").strip()[:80] or "CONFIDENTIAL"
            position = str(options.get("position") or "diagonal")
            try:
                opacity = max(0.05, min(0.6, float(str(options.get("opacity") or "0.2"))))
            except ValueError:
                opacity = 0.2
            palette = {
                "gray": (0.35, 0.35, 0.35),
                "red": (0.75, 0.12, 0.12),
                "blue": (0.12, 0.28, 0.72),
            }
            color = palette.get(str(options.get("color") or "gray"), palette["gray"])
            total_pages = doc.page_count
            for page_index in range(total_pages):
                _check(cancel_cb)
                page = doc.load_page(page_index)
                width, height = page.rect.width, page.rect.height
                if position == "tile":
                    font_size = max(18.0, min(46.0, min(width, height) / 14))
                    step_y = font_size * 4.2
                    step_x = max(font_size * 3.0, fitz.get_text_length(text, fontname="helv", fontsize=font_size) * 1.8)
                    y = font_size
                    while y < height + font_size:
                        x = font_size * 0.4
                        while x < width:
                            page.insert_text((x, y), text, fontname="helv", fontsize=font_size, color=color, fill_opacity=opacity, overlay=True)
                            x += step_x
                        y += step_y
                elif position == "center":
                    font_size = max(20.0, min(66.0, width / max(4, len(text)) * 1.25))
                    text_width = fitz.get_text_length(text, fontname="helv", fontsize=font_size)
                    page.insert_text(((width - text_width) / 2, height / 2 + font_size / 3), text, fontname="helv", fontsize=font_size, color=color, fill_opacity=opacity, overlay=True)
                else:
                    font_size = max(22.0, min(68.0, (width + height) / max(8, len(text)) * 1.15))
                    start = fitz.Point(width * 0.08, height * 0.66)
                    page.insert_text(start, text, fontname="helv", fontsize=font_size, color=color, fill_opacity=opacity, morph=(start, fitz.Matrix(34)), overlay=True)
                progress_cb(40 + int(50 * (page_index + 1) / total_pages), f"Watermarked page {page_index + 1} of {total_pages}")
            target = _output_path(out_dir, f"{_stem(first)}-watermarked.pdf")
            doc.save(target, garbage=4, deflate=True)
            return target, f"{_stem(first)}-watermarked.pdf"
        finally:
            doc.close()

    if operation == "protect_unlock_pdf":
        action = str(options.get("action") or "protect").lower()
        password = str(options.get("password") or "")
        reader = PdfReader(first)
        if action == "unlock":
            if reader.is_encrypted:
                try:
                    unlocked = reader.decrypt(password)
                except Exception as exc:
                    raise ValueError("That password could not unlock this PDF.") from exc
                if not unlocked:
                    raise ValueError("Incorrect password for this PDF.")
            writer = PdfWriter()
            for page in reader.pages:
                _check(cancel_cb)
                writer.add_page(page)
            target = _output_path(out_dir, f"{_stem(first)}-unlocked.pdf")
            with open(target, "wb") as handle:
                writer.write(handle)
            progress_cb(90, "Password protection removed")
            return target, f"{_stem(first)}-unlocked.pdf"
        if len(password) < 4:
            raise ValueError("Enter a password with at least 4 characters.")
        if reader.is_encrypted and reader.decrypt("") == 0:
            raise ValueError("This PDF is already password protected. Choose Unlock instead.")
        writer = PdfWriter()
        for page in reader.pages:
            _check(cancel_cb)
            writer.add_page(page)
        writer.encrypt(user_password=password, owner_password=password, algorithm="AES-256")
        target = _output_path(out_dir, f"{_stem(first)}-locked.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        progress_cb(90, "PDF encrypted with AES-256")
        return target, f"{_stem(first)}-locked.pdf"

    if operation == "redact_pdf":
        import re as _re
        patterns = {
            "all": [r"[\w.+-]+@[\w-]+\.[\w.]+", r"\b(?:\+?91[\s-]?)?[6-9]\d{9}\b", r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b", r"\b[A-Z]{5}\d{4}[A-Z]\b", r"\b\d{1,4}(?:[\s-]?\d{4}){3,4}\b"],
            "contact": [r"[\w.+-]+@[\w-]+\.[\w.]+", r"\b(?:\+?91[\s-]?)?[6-9]\d{9}\b"],
            "financial": [r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b", r"\b[A-Z]{5}\d{4}[A-Z]\b"],
            "identity": [r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b", r"\b[A-Z]{5}\d{4}[A-Z]\b", r"\b\d{3}-\d{2}-\d{4}\b"],
        }
        scan = str(options.get("scan") or "all")
        rx = _re.compile("|".join(patterns.get(scan, patterns["all"])))
        mode = str(options.get("mode") or "redact")
        audit_only = mode == "audit"
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it before redaction.")
            hits = 0
            for page in doc:
                _check(cancel_cb)
                text = page.get_text("text") or ""
                for match in rx.finditer(text):
                    part = match.group(0)
                    for rect in page.search_for(part):
                        hits += 1
                        if not audit_only:
                            page.add_redact_annot(rect, fill=(0, 0, 0))
                if not audit_only:
                    page.apply_redactions()
            target = _output_path(out_dir, f"{_stem(first)}-{'audit' if mode == 'audit' else 'redacted'}.pdf")
            if mode == "audit":
                report = doc.new_page(width=430, height=280)
                report.insert_text((28, 40), "File to PDF Redact Audit", fontsize=16, color=(0.1, 0.1, 0.1))
                report.insert_text((28, 72), f"Patterns matched: {hits}", fontsize=11, color=(0.2, 0.2, 0.2))
                report.insert_text((28, 94), f"Scan mode: {scan}", fontsize=11, color=(0.2, 0.2, 0.2))
                report.insert_text((28, 116), "Mode: audit only - original page text was kept.", fontsize=10, color=(0.3, 0.3, 0.3))
            doc.save(target, deflate=True, garbage=4)
            progress_cb(90, f"Matched {hits} PII patterns" if mode == "audit" else f"Redacted {hits} matches")
            return target, Path(target).name
        finally:
            doc.close()

    if operation == "id_card_make":
        image = _open_image(first)
        image = _flatten_alpha(image)
        target = _output_path(out_dir, "id-card.pdf")
        width, height = 336, 212
        pdf = canvas.Canvas(target, pagesize=(width, height), title="File to PDF ID Card", author="File to PDF")
        pdf.setFillColorRGB(0.12, 0.16, 0.36)
        pdf.rect(0, height - 52, width, 52, fill=1, stroke=0)
        pdf.setFillColorRGB(1, 1, 1)
        pdf.setFont("Helvetica-Bold", 16)
        pdf.drawString(18, height - 32, str(options.get("org") or "FILE TO PDF")[:28])
        pdf.setFont("Helvetica-Bold", 10)
        pdf.drawRightString(width - 18, height - 32, "ID CARD")
        pdf.setFillColorRGB(0.96, 0.96, 0.98)
        pdf.roundRect(0, 0, width, height - 52, 0, fill=1, stroke=0)
        iw, ih = image.size
        scale = min(98 / iw, 118 / ih)
        dw, dh = iw * scale, ih * scale
        x = 18 + (98 - dw) / 2
        y = 34 + (118 - dh) / 2
        pdf.drawImage(ImageReader(image), x, y, width=dw, height=dh, preserveAspectRatio=True, mask="auto")
        pdf.setFillColorRGB(0.1, 0.1, 0.1)
        pdf.setFont("Helvetica-Bold", 14)
        pdf.drawString(130, 118, str(options.get("full_name") or "Your Name")[:32])
        pdf.setFillColorRGB(0.25, 0.25, 0.25)
        pdf.setFont("Helvetica", 10)
        pdf.drawString(130, 96, f"ID: {str(options.get('id_number') or 'ID-0001')[:32]}")
        pdf.drawString(130, 78, f"Role: {str(options.get('role') or 'Member')[:36]}")
        pdf.setFont("Helvetica", 7)
        pdf.setFillColorRGB(0.45, 0.45, 0.45)
        pdf.drawString(130, 28, "Generated locally by File to PDF")
        pdf.showPage()
        pdf.save()
        progress_cb(90, "ID card PDF created")
        return target, "id-card.pdf"

    if operation == "delete_pages":
        doc = fitz.open(first)
        out = None
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            total = doc.page_count
            doomed = set(_parse_pages(str(options.get("pages") or ""), total))
            if not doomed:
                raise ValueError("Select at least one page to delete.")
            keep = [index for index in range(total) if index not in doomed]
            if not keep:
                raise ValueError("That would remove every page. Keep at least one page.")
            out = fitz.open()
            for index in keep:
                _check(cancel_cb)
                out.insert_pdf(doc, from_page=index, to_page=index)
            target = _output_path(out_dir, f"{_stem(first)}-deleted.pdf")
            out.save(target, deflate=True, garbage=4)
            progress_cb(90, f"Removed {len(doomed)} page(s), kept {len(keep)}")
            return target, f"{_stem(first)}-deleted.pdf"
        finally:
            if out is not None:
                out.close()
            doc.close()

    if operation == "add_blank_pages":
        reader = PdfReader(first)
        if reader.is_encrypted and reader.decrypt("") == 0:
            raise ValueError("This PDF is password protected. Unlock it first.")
        size = str(options.get("size") or "a4").strip().lower()
        if size == "custom":
            try:
                width_mm = float(options.get("width_mm") or 210)
                height_mm = float(options.get("height_mm") or 297)
            except (TypeError, ValueError) as exc:
                raise ValueError("Custom page size must be numbers in millimetres.") from exc
        elif size == "letter":
            width_mm, height_mm = 215.9, 279.4
        else:
            width_mm, height_mm = 210.0, 297.0
        width_pt, height_pt = width_mm * 72 / 25.4, height_mm * 72 / 25.4
        raw_positions = str(options.get("pages") or "").strip()
        positions = set(_ordered_pages(raw_positions, len(reader.pages))) if raw_positions else set()
        append_blank = not raw_positions
        writer = PdfWriter()
        for index in range(len(reader.pages)):
            _check(cancel_cb)
            if index in positions:
                writer.add_blank_page(width_pt, height_pt)
            writer.add_page(reader.pages[index])
            progress_cb(50 + int(40 * (index + 1) / max(1, len(reader.pages))), f"Placed page {index + 1}")
        if append_blank:
            writer.add_blank_page(width_pt, height_pt)
        target = _output_path(out_dir, f"{_stem(first)}-blanks.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        progress_cb(90, f"Added {len(positions) + (1 if append_blank else 0)} blank page(s)")
        return target, f"{_stem(first)}-blanks.pdf"

    if operation == "reverse_pages":
        reader = PdfReader(first)
        if reader.is_encrypted and reader.decrypt("") == 0:
            raise ValueError("This PDF is password protected. Unlock it first.")
        writer = PdfWriter()
        for index in range(len(reader.pages) - 1, -1, -1):
            _check(cancel_cb)
            writer.add_page(reader.pages[index])
        target = _output_path(out_dir, f"{_stem(first)}-reversed.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        progress_cb(90, "Page order reversed")
        return target, f"{_stem(first)}-reversed.pdf"

    if operation == "split_odd_even":
        reader = PdfReader(first)
        if reader.is_encrypted and reader.decrypt("") == 0:
            raise ValueError("This PDF is password protected. Unlock it first.")
        mode = str(options.get("mode") or "odd").strip().lower()
        if mode not in {"odd", "even"}:
            raise ValueError("Choose odd or even pages.")
        target = _output_path(out_dir, f"{_stem(first)}-{mode}-pages.zip")
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
            for label, indices in (
                ("odd", [i for i in range(len(reader.pages)) if i % 2 == 0]),
                ("even", [i for i in range(len(reader.pages)) if i % 2 == 1]),
            ):
                if mode != label:
                    continue
                if not indices:
                    raise ValueError(f"This document has no {label} pages.")
                writer = PdfWriter()
                for index in indices:
                    writer.add_page(reader.pages[index])
                buffer = io.BytesIO()
                writer.write(buffer)
                archive.writestr(f"{_stem(first)}-{label}-pages.pdf", buffer.getvalue())
                progress_cb(80, f"Collected {label} pages")
        progress_cb(90, f"Split into {mode} pages")
        return target, f"{_stem(first)}-{mode}-pages.zip"

    if operation == "add_text":
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            text = str(options.get("text") or "").strip()
            if not text:
                raise ValueError("Type the text you want to add.")
            position = str(options.get("position") or "bottom-center").strip().lower()
            try:
                font_size = max(6, min(72, int(float(options.get("font_size") or 12))))
            except (TypeError, ValueError) as exc:
                raise ValueError("Font size must be a number.") from exc
            color = _hex_rgb(str(options.get("color") or "#111111"))
            pages = _parse_pages(str(options.get("pages") or ""), doc.page_count)
            margin = 26.0
            for index in range(doc.page_count):
                if index not in pages:
                    continue
                page = doc.load_page(index)
                rect = page.rect
                if position.startswith("top"):
                    box = fitz.Rect(margin, margin, rect.width - margin, margin + font_size * 2.4)
                    align = 1 if position.endswith("center") else (2 if position.endswith("right") else 0)
                elif position.startswith("bottom"):
                    box = fitz.Rect(margin, rect.height - margin - font_size * 2.4, rect.width - margin, rect.height - margin)
                    align = 1 if position.endswith("center") else (2 if position.endswith("right") else 0)
                else:
                    box = fitz.Rect(margin, rect.height / 2 - font_size * 1.2, rect.width - margin, rect.height / 2 + font_size * 1.2)
                    align = 1 if position.endswith("center") else (2 if position.endswith("right") else 0)
                page.insert_textbox(box, text, fontsize=font_size, fontname="helv", color=color, align=align)
                progress_cb(50 + int(40 * (index + 1) / doc.page_count), f"Added text to page {index + 1}")
            target = _output_path(out_dir, f"{_stem(first)}-text.pdf")
            doc.save(target, deflate=True, garbage=4)
            progress_cb(90, "Text added")
            return target, f"{_stem(first)}-text.pdf"
        finally:
            doc.close()

    if operation == "annotate_pdf":
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            needle = str(options.get("text") or "").strip()
            if not needle:
                raise ValueError("Enter the text you want to highlight, underline or strike through.")
            kind = str(options.get("annotation") or "highlight").strip().lower()
            if kind not in {"highlight", "underline", "strikeout"}:
                raise ValueError("Choose highlight, underline or strikeout.")
            color = {"yellow": (1, 1, 0), "red": (1, 0.25, 0.25), "green": (0.25, 1, 0.4), "blue": (0.2, 0.45, 1)}.get(
                str(options.get("color") or "yellow").lower(), (1, 1, 0)
            )
            pages = _parse_pages(str(options.get("pages") or ""), doc.page_count)
            hits = 0
            for index in range(doc.page_count):
                if index not in pages:
                    continue
                page = doc.load_page(index)
                for rect in page.search_for(needle):
                    _check(cancel_cb)
                    if kind == "underline":
                        annot = page.add_underline_annot(rect)
                    elif kind == "strikeout":
                        annot = page.add_strikeout_annot(rect)
                    else:
                        annot = page.add_highlight_annot(rect)
                    try:
                        annot.set_colors(stroke=color)
                        annot.update()
                    except Exception:
                        pass
                    hits += 1
                progress_cb(50 + int(40 * (index + 1) / doc.page_count), f"Scanned page {index + 1}")
            if not hits:
                raise ValueError(f"No match found for “{needle}”. Check the spelling or choose other pages.")
            target = _output_path(out_dir, f"{_stem(first)}-annotated.pdf")
            doc.save(target, deflate=True, garbage=4)
            progress_cb(90, f"Applied {kind} to {hits} match(es)")
            return target, f"{_stem(first)}-annotated.pdf"
        finally:
            doc.close()

    if operation == "bookmarks_pdf":
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            mode = str(options.get("mode") or "auto").strip().lower()
            toc: list[list[object]] = []
            for index in range(doc.page_count):
                page = doc.load_page(index)
                title = ""
                if mode == "pages":
                    title = f"Page {index + 1}"
                else:
                    best_size = 0.0
                    best_text = ""
                    for block in page.get_text("dict").get("blocks", []):
                        for line in block.get("lines", []):
                            for span in line.get("spans", []):
                                text = (span.get("text") or "").strip()
                                if not text:
                                    continue
                                size = float(span.get("size") or 0)
                                if size >= best_size:
                                    best_size = size
                                    best_text = text
                    title = best_text[:160]
                if not title:
                    title = page.get_text("text")[:160].strip()
                if title:
                    toc.append([1, title, index + 1])
            if not toc:
                raise ValueError("No text was found, so there is nothing to bookmark.")
            doc.set_toc(toc)
            target = _output_path(out_dir, f"{_stem(first)}-bookmarks.pdf")
            doc.save(target, deflate=True, garbage=4)
            progress_cb(90, f"Added {len(toc)} bookmark(s)")
            return target, f"{_stem(first)}-bookmarks.pdf"
        finally:
            doc.close()

    if operation == "header_footer":
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            text = str(options.get("text") or "").strip()
            if not text:
                raise ValueError("Type a header or footer text.")
            position = str(options.get("position") or "footer").strip().lower()
            if position not in {"header", "footer"}:
                raise ValueError("Choose header or footer.")
            placement = str(options.get("placement") or "center").strip().lower()
            show_numbers = str(options.get("page_numbers") or "1") == "1"
            try:
                font_size = max(6, min(48, int(float(options.get("font_size") or 9))))
            except (TypeError, ValueError) as exc:
                raise ValueError("Font size must be a number.") from exc
            color = _hex_rgb(str(options.get("color") or "#444444"))
            pages = _parse_pages(str(options.get("pages") or ""), doc.page_count)
            margin = 30.0
            for index in range(doc.page_count):
                if index not in pages:
                    continue
                page = doc.load_page(index)
                rect = page.rect
                label = text
                if show_numbers:
                    label = f"{text}  ·  Page {index + 1} of {doc.page_count}" if text else f"Page {index + 1} of {doc.page_count}"
                if position == "header":
                    box = fitz.Rect(margin, margin, rect.width - margin, margin + font_size * 2.2)
                    line_y = margin + font_size * 2.6
                else:
                    box = fitz.Rect(margin, rect.height - margin - font_size * 2.2, rect.width - margin, rect.height - margin)
                    line_y = rect.height - margin - font_size * 2.8
                align = 1 if placement == "center" else (2 if placement == "right" else 0)
                page.insert_textbox(box, label, fontsize=font_size, fontname="helv", color=color, align=align)
                if str(options.get("line") or "0") == "1":
                    page.draw_line(fitz.Point(margin, line_y), fitz.Point(rect.width - margin, line_y), color=color, width=0.6)
                progress_cb(50 + int(40 * (index + 1) / doc.page_count), f"Added {position} to page {index + 1}")
            target = _output_path(out_dir, f"{_stem(first)}-header-footer.pdf")
            doc.save(target, deflate=True, garbage=4)
            progress_cb(90, "Header/footer added")
            return target, f"{_stem(first)}-header-footer.pdf"
        finally:
            doc.close()

    if operation == "flatten_pdf":
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            doc.bake()
            target = _output_path(out_dir, f"{_stem(first)}-flattened.pdf")
            doc.save(target, deflate=True, garbage=4)
            progress_cb(90, "Annotations and form fields flattened")
            return target, f"{_stem(first)}-flattened.pdf"
        finally:
            doc.close()

    if operation == "pdf_to_html":
        doc = fitz.open(first)
        try:
            include_images = str(options.get("images") or "0") == "1"
            sections: list[str] = []
            for index in range(doc.page_count):
                page = doc.load_page(index)
                body: list[str] = []
                for block in page.get_text("dict").get("blocks", []):
                    if block.get("type") == 1:
                        if include_images:
                            for image in block.get("images", []):
                                raw = image.get("image") or b""
                                if not raw:
                                    continue
                                ext = (image.get("ext") or "png").lower()
                                if ext not in {"png", "jpeg", "jpg", "webp"}:
                                    ext = "png"
                                b64 = base64.b64encode(raw).decode("ascii")
                                body.append(f'<img class="pdf-image" src="data:image/{ext};base64,{b64}" alt="Page {index + 1} image" />')
                        continue
                    text = "".join(span.get("text") or "" for line in block.get("lines", []) for span in line.get("spans", []))
                    if text.strip():
                        body.append(f"<p>{html_lib.escape(text)}</p>")
                uris: list[str] = []
                for link in page.get_links() or []:
                    uri = link.get("uri")
                    if uri and uri not in uris:
                        uris.append(uri)
                link_html = ""
                if uris:
                    items = "".join(
                        f'<a href="{html_lib.escape(uri, quote=True)}" rel="noopener noreferrer" target="_blank">{html_lib.escape(uri)}</a>'
                        for uri in uris
                    )
                    link_html = f'<div class="pdf-links"><strong>Links on this page</strong>{items}</div>'
                sections.append(
                    f'<section class="pdf-page" data-page="{index + 1}">'
                    + "".join(body)
                    + link_html
                    + "</section>"
                )
            title = html_lib.escape(_stem(first))
            document = (
                "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\" />"
                "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />"
                f"<title>{title}</title><style>"
                "body{font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.6;color:#14181f;background:#fff;margin:0}"
                ".wrap{max-width:820px;margin:0 auto;padding:48px 24px 80px}"
                "h1{font-size:2rem;margin:0 0 24px}.pdf-page{margin:0 0 44px;padding-bottom:32px;border-bottom:1px solid #e6e8ec}"
                ".pdf-page p{margin:0 0 12px;white-space:pre-wrap}"
                ".pdf-image{max-width:100%;height:auto;margin:12px 0;border-radius:8px}"
                ".pdf-links{margin-top:16px;font-size:.9rem}.pdf-links a{display:block;word-break:break-all;color:#1d4ed8}"
                "@media(max-width:600px){body{font-size:15px}.wrap{padding:28px 16px 60px}}"
                "</style></head><body><div class=\"wrap\">"
                f"<h1>{title}</h1>"
                + "".join(sections)
                + "</div></body></html>"
            )
            target = _output_path(out_dir, f"{_stem(first)}.html")
            Path(target).write_text(document, encoding="utf-8")
            progress_cb(90, f"Exported {doc.page_count} page(s) to HTML")
            return target, f"{_stem(first)}.html"
        finally:
            doc.close()

    if operation == "pdf_to_epub":
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            try:
                chapter_size = max(1, min(20, int(float(options.get("chapter_size") or 4))))
            except (TypeError, ValueError) as exc:
                raise ValueError("Chapter size must be a whole number of pages.") from exc
            title = str(options.get("title") or "").strip() or _stem(first).replace("-", " ").replace("_", " ").title()
            chapters: list[tuple[str, str]] = []
            for start in range(0, doc.page_count, chapter_size):
                part_number = start // chapter_size + 1
                body: list[str] = []
                for index in range(start, min(start + chapter_size, doc.page_count)):
                    page = doc.load_page(index)
                    body.append(f"<h1>Page {index + 1}</h1>")
                    for block in page.get_text("dict").get("blocks", []):
                        if block.get("type") != 0:
                            continue
                        text = "".join(
                            span.get("text") or "" for line in block.get("lines", []) for span in line.get("spans", [])
                        ).strip()
                        if text:
                            body.append(f"<p>{html_lib.escape(text)}</p>")
                chapters.append((f"chapter-{part_number:03d}.xhtml", "".join(body)))
            manifest = "\n".join(
                f'  <item id="ch{i}" href="{href}" media-type="application/xhtml+xml"/>' for i, (href, _) in enumerate(chapters, start=1)
            )
            spine = "\n".join(f'    <itemref idref="ch{i}"/>' for i in range(1, len(chapters) + 1))
            opf = (
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="file-to-pdf-id">\n'
                "  <metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">\n"
                f"    <dc:identifier id=\"fileora-id\">file-to-pdf-{_stem(first)}</dc:identifier>\n"
                f"    <dc:title>{html_lib.escape(title)}</dc:title>\n"
                "    <dc:language>en</dc:language>\n"
                "    <dc:creator>File to PDF</dc:creator>\n"
                "  </metadata>\n"
                "  <manifest>\n"
                '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n'
                f"{manifest}\n"
                "  </manifest>\n"
                "  <spine>\n"
                f"{spine}\n"
                "  </spine>\n"
                "</package>\n"
            )
            nav_body = "".join(
                f'<li><a href="{href}">Chapter {i}</a></li>' for i, (href, _) in enumerate(chapters, start=1)
            )
            nav = (
                "<!doctype html><html xmlns=\"http://www.w3.org/1999/xhtml\"><head><meta charset=\"utf-8\"/>"
                f"<title>{html_lib.escape(title)}</title></head><body><nav epub:type=\"toc\" id=\"toc\">"
                f"<h1>{html_lib.escape(title)}</h1><ol>{nav_body}</ol></nav></body></html>"
            )
            toc_ncx = (
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n'
                "  <head><meta name=\"dtb:uid\" content=\"fileora\"/></head>\n"
                "  <docTitle><text>File to PDF</text></docTitle>\n"
                "  <navMap>\n"
                + "".join(
                    f'    <navPoint id="np{i}" playOrder="{i}"><navLabel><text>Chapter {i}</text></navLabel>'
                    f'<content href="{href}"/></navPoint>\n'
                    for i, (href, _) in enumerate(chapters, start=1)
                )
                + "  </navMap>\n</ncx>\n"
            )
            target = _output_path(out_dir, f"{_stem(first)}.epub")
            with zipfile.ZipFile(target, "w") as archive:
                archive.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
                archive.writestr("META-INF/container.xml", (
                    '<?xml version="1.0" encoding="UTF-8"?>'
                    '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
                    '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
                    "</rootfiles></container>"
                ))
                archive.writestr("OEBPS/content.opf", opf)
                archive.writestr("OEBPS/nav.xhtml", nav)
                archive.writestr("OEBPS/toc.ncx", toc_ncx)
                for href, body in chapters:
                                    page_html = (
                                        '<?xml version="1.0" encoding="UTF-8"?>'
                                        '<html xmlns="http://www.w3.org/1999/xhtml"><head><meta charset="utf-8"/>'
                                        f"<title>{html_lib.escape(title)}</title></head><body>{''.join(body)}</body></html>"
                                    )
                                    archive.writestr(f"OEBPS/{href}", page_html)
            progress_cb(90, f"Created EPUB with {len(chapters)} chapter(s)")
            return target, f"{_stem(first)}.epub"
        finally:
            doc.close()

    if operation == "pdf_to_social":
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            sizes = {"story": (1080, 1920), "post": (1080, 1350), "banner": (1200, 630)}
            width, height = sizes.get(str(options.get("size") or "story").lower(), sizes["story"])
            output_format = str(options.get("format") or "jpg").lower()
            quality = max(60, min(95, int(float(options.get("quality") or 90))))
            target = _output_path(out_dir, f"{_stem(first)}-social.zip")
            with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
                for index in range(doc.page_count):
                    _check(cancel_cb)
                    page = doc.load_page(index)
                    rect = page.rect
                    scale = min(width / rect.width, height / rect.height)
                    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
                    image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                    canvas_image = Image.new("RGB", (width, height), (255, 255, 255))
                    x = (width - image.width) // 2
                    y = (height - image.height) // 2
                    canvas_image.paste(image, (x, y))
                    buffer = io.BytesIO()
                    if output_format == "png":
                        canvas_image.save(buffer, format="PNG", optimize=True)
                        extension = "png"
                    else:
                        canvas_image.save(buffer, format="JPEG", quality=quality, optimize=True)
                        extension = "jpg"
                    archive.writestr(f"{_stem(first)}-page-{index + 1:03d}.{extension}", buffer.getvalue())
                    progress_cb(50 + int(40 * (index + 1) / doc.page_count), f"Sized page {index + 1}")
            progress_cb(90, "Social images ready")
            return target, f"{_stem(first)}-social.zip"
        finally:
            doc.close()

    if operation == "compare_pdf":
        if len(paths) != 2:
            raise ValueError("Compare PDF needs exactly two files: the original and the revised copy.")
        first_doc = fitz.open(paths[0])
        second_doc = fitz.open(paths[1])
        try:
            left = [page.get_text("text") for page in first_doc]
            right = [page.get_text("text") for page in second_doc]
            rows: list[str] = []
            added = removed = 0
            for index in range(max(len(left), len(right))):
                old = left[index] if index < len(left) else ""
                new = right[index] if index < len(right) else ""
                diff = list(difflib.unified_diff(old.splitlines(), new.splitlines(), fromfile=f"Page {index + 1} (original)", tofile=f"Page {index + 1} (revised)", lineterm=""))
                if not diff:
                    continue
                added += sum(1 for line in diff if line.startswith("+") and not line.startswith("+++"))
                removed += sum(1 for line in diff if line.startswith("-") and not line.startswith("---"))
                highlighted = " ".join(
                    f'<span class="{"ins" if line.startswith("+") and not line.startswith("+++") else "del" if line.startswith("-") and not line.startswith("---") else "ctx"}">{html_lib.escape(line)}</span>'
                    for line in diff
                )
                rows.append(f'<section class="diff-page"><h3>Page {index + 1}</h3><pre>{highlighted}</pre></section>')
            if not rows:
                rows = ['<section class="diff-page"><h3>No text differences</h3><p>The two PDFs have the same extractable text.</p></section>']
            document = (
                "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\" />"
                "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />"
                "<title>PDF comparison</title><style>"
                "body{font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#14181f;background:#f6f7f9;margin:0}"
                ".wrap{max-width:980px;margin:0 auto;padding:40px 24px 80px}"
                "h1{font-size:2rem;margin:0 0 8px}.meta{color:#5b6270;margin:0 0 24px}"
                ".stats{display:flex;gap:12px;flex-wrap:wrap;margin:0 0 28px}.stats div{background:#fff;border:1px solid #e3e6eb;border-radius:14px;padding:14px 18px;min-width:140px}"
                ".stats strong{display:block;font-size:1.5rem}.diff-page{background:#fff;border:1px solid #e3e6eb;border-radius:14px;padding:20px;margin:0 0 20px;overflow:auto}"
                "pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.55;margin:0;white-space:pre-wrap}"
                ".ins{background:#e7f8ed}.del{background:#fdecec}.ctx{color:#4b5260}"
                "</style></head><body><div class=\"wrap\">"
                "<h1>PDF comparison</h1>"
                f'<p class="meta">{html_lib.escape(_stem(paths[0]))} compared with {html_lib.escape(_stem(paths[1]))}</p>'
                f'<div class="stats"><div><strong>{len(rows)}</strong><span>changed page(s)</span></div>'
                f'<div><strong>{added}</strong><span>line(s) added</span></div><div><strong>{removed}</strong><span>line(s) removed</span></div></div>'
                + "".join(rows)
                + "</div></body></html>"
            )
            target = _output_path(out_dir, f"{_stem(first)}-compare.html")
            Path(target).write_text(document, encoding="utf-8")
            progress_cb(90, f"Compared {len(left)} and {len(right)} page(s)")
            return target, f"{_stem(first)}-compare.html"
        finally:
            first_doc.close()
            second_doc.close()

    if operation == "extract_form_data":
        doc = fitz.open(first)
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            rows: list[tuple[str, ...]] = [("Page", "Field", "Value", "Type")]
            for index in range(doc.page_count):
                page = doc.load_page(index)
                for widget in page.widgets() or []:
                    rows.append((
                        str(index + 1),
                        str(widget.field_name or ""),
                        str(widget.field_value or ""),
                        str(widget.field_type_string or "Text"),
                    ))
            if len(rows) <= 1:
                raise ValueError("This PDF has no fillable form fields.")
            output_format = str(options.get("format") or "csv").strip().lower()
            sheet = str(options.get("sheet") or "Form data")[:31] or "Form data"
            if output_format == "xlsx":
                workbook = Workbook()
                active = workbook.active
                active.title = sheet
                for row in rows:
                    active.append(list(row))
                for column in active.columns:
                    length = max(len(str(cell.value)) if cell.value is not None else 0 for cell in column)
                    active.column_dimensions[column[0].column_letter].width = min(80, max(12, length + 2))
                target = _output_path(out_dir, f"{_stem(first)}-form-data.xlsx")
                workbook.save(target)
                workbook.close()
            else:
                target = _output_path(out_dir, f"{_stem(first)}-form-data.csv")
                with open(target, "w", encoding="utf-8-sig", newline="") as handle:
                    writer = csv.writer(handle)
                    writer.writerows(rows)
            progress_cb(90, f"Exported {len(rows) - 1} field(s)")
            return target, Path(target).name
        finally:
            doc.close()

    if operation == "permissions_pdf":
        from pypdf.constants import UserAccessPermissions

        reader = PdfReader(first)
        if reader.is_encrypted:
            raise ValueError("This PDF is already password protected. Unlock it first.")
        user_password = str(options.get("user_password") or "")
        owner_password = str(options.get("owner_password") or "") or user_password
        if len(user_password) < 4:
            raise ValueError("The user password must be at least 4 characters.")
        flags = UserAccessPermissions(0)
        if str(options.get("allow_print") or "1") == "1":
            flags |= UserAccessPermissions.PRINT
        if str(options.get("allow_copy") or "0") == "1":
            flags |= UserAccessPermissions.EXTRACT | UserAccessPermissions.EXTRACT_TEXT_AND_GRAPHICS
        if str(options.get("allow_modify") or "0") == "1":
            flags |= UserAccessPermissions.MODIFY | UserAccessPermissions.ADD_OR_MODIFY
        if str(options.get("allow_annotate") or "0") == "1":
            flags |= UserAccessPermissions.ADD_OR_MODIFY
        if str(options.get("allow_forms") or "0") == "1":
            flags |= UserAccessPermissions.FILL_FORM_FIELDS
        writer = PdfWriter()
        for page in reader.pages:
            writer.add_page(page)
        if reader.metadata:
            writer.add_metadata({key: value for key, value in reader.metadata.items() if value is not None})
        writer.encrypt(
            user_password,
            owner_password,
            permissions_flag=flags,
            algorithm="AES-256",
        )
        target = _output_path(out_dir, f"{_stem(first)}-protected.pdf")
        with open(target, "wb") as handle:
            writer.write(handle)
        progress_cb(90, "PDF encrypted with permissions")
        return target, f"{_stem(first)}-protected.pdf"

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

    if operation == "duplicate_pages":
        doc = fitz.open(first)
        out = None
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            total = doc.page_count
            raw = str(options.get("pages") or "").strip()
            targets = set(_parse_pages(raw, total)) if raw else set(range(total))
            if not targets:
                raise ValueError("Select at least one page to duplicate.")
            out = fitz.open()
            for index in range(total):
                _check(cancel_cb)
                out.insert_pdf(doc, from_page=index, to_page=index)
                if index in targets:
                    out.insert_pdf(doc, from_page=index, to_page=index)
                progress_cb(50 + int(40 * (index + 1) / max(1, total)), f"Processed page {index + 1}")
            target = _output_path(out_dir, f"{_stem(first)}-duplicated.pdf")
            out.save(target, deflate=True, garbage=4)
            progress_cb(90, f"Duplicated {len(targets)} page(s)")
            return target, f"{_stem(first)}-duplicated.pdf"
        finally:
            if out is not None:
                out.close()
            doc.close()

    if operation == "crop_pages":
        doc = fitz.open(first)
        out = None
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            total = doc.page_count
            raw = str(options.get("pages") or "").strip()
            targets = set(_parse_pages(raw, total)) if raw else set(range(total))
            mode = str(options.get("mode") or "cropbox").strip().lower()
            try:
                left = float(options.get("left_mm") or 0) * 72 / 25.4
                top = float(options.get("top_mm") or 0) * 72 / 25.4
                right = float(options.get("right_mm") or 0) * 72 / 25.4
                bottom = float(options.get("bottom_mm") or 0) * 72 / 25.4
            except (TypeError, ValueError) as exc:
                raise ValueError("Crop values must be numbers in millimetres.") from exc
            if min(left, top, right, bottom) < 0:
                raise ValueError("Crop values cannot be negative.")
            for index in sorted(targets):
                page = doc[index]
                rect = page.rect
                if left + right >= rect.width or top + bottom >= rect.height:
                    raise ValueError(f"Cropping page {index + 1} would remove the entire page.")
                new_rect = fitz.Rect(rect.x0 + left, rect.y0 + top, rect.x1 - right, rect.y1 - bottom)
                page.set_cropbox(new_rect)
                if mode == "trim":
                    page.set_mediabox(new_rect)
            out = fitz.open()
            for index in range(total):
                _check(cancel_cb)
                out.insert_pdf(doc, from_page=index, to_page=index)
                progress_cb(50 + int(40 * (index + 1) / max(1, total)), f"Cropped page {index + 1}")
            target = _output_path(out_dir, f"{_stem(first)}-cropped.pdf")
            out.save(target, deflate=True, garbage=4)
            progress_cb(90, f"Cropped {len(targets)} page(s)")
            return target, f"{_stem(first)}-cropped.pdf"
        finally:
            if out is not None:
                out.close()
            doc.close()

    if operation == "clean_pdf":
        doc = fitz.open(first)
        out = None
        try:
            if doc.needs_pass:
                raise ValueError("This PDF is password protected. Unlock it first.")
            if str(options.get("remove_metadata") or "0") == "1":
                doc.set_metadata({})
            if str(options.get("remove_annotations") or "0") == "1":
                for page in doc:
                    for annot in list(page.annots() or []):
                        page.delete_annot(annot)
            if str(options.get("remove_links") or "0") == "1":
                for page in doc:
                    for link in list(page.get_links() or []):
                        page.delete_link(link)
            if str(options.get("remove_attachments") or "0") == "1":
                for name in list(doc.embfile_names() or []):
                    doc.embfile_del(name)
            target = _output_path(out_dir, f"{_stem(first)}-clean.pdf")
            doc.save(target, deflate=True, garbage=4, clean=True)
            progress_cb(90, "Cleaned PDF")
            return target, f"{_stem(first)}-clean.pdf"
        finally:
            if out is not None:
                out.close()
            doc.close()

    # MASTER UPGRADE: advanced paid studio engines (shared with the worker).
    if operation in {
        "cmyk_preflight",
        "cad_blueprint_pdf",
        "pdf_accessibility_audit",
        "batch_auto_rename",
        "einvoice_pdf_xml",
        "resume_ats_check",
        "contract_diff_ledger",
        "pdf_link_check",
        "pdf_reader_notes",
        "create_pdf_form",
        "pdf_portfolio",
        "qr_verify_stamp",
    }:
        from .studio_engines import run_studio_engine

        def studio_progress(percent, message):
            progress_cb(percent, message)

        def studio_cancelled():
            try:
                cancel_cb()
                return False
            except ConversionCancelled:
                return True
            except Exception:
                return False

        target_path, download_name = run_studio_engine(
            operation,
            list(paths),
            dict(options or {}),
            str(out_dir),
            progress=studio_progress,
            cancel=studio_cancelled,
        )
        progress_cb(94, f"Prepared {download_name}")
        return target_path, download_name

    raise ValueError(f"No converter is implemented for {operation}.")
