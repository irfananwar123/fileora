"""Real document conversion implementations.

Every converter writes a verified file to the job directory and reports
progress only after a concrete unit of work has completed.
"""

from __future__ import annotations

import csv
import io
import os
import re
import zipfile
from collections import Counter
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError
from docx import Document
from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from pypdf import PdfReader, PdfWriter
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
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

    if operation == "remove_blank_pages":
        src = fitz.open(first)
        kept = []
        total = src.page_count
        for i in range(total):
            _check(cancel_cb)
            page = src.load_page(i)
            text = (page.get_text("text") or "").strip()
            has_text = len(text) >= 8
            has_images = len(page.get_images(full=True)) > 0
            has_drawings = len(page.get_drawings()) > 3
            # also check if page is visually non-empty by small render sample
            is_blank = not (has_text or has_images or has_drawings)
            if not is_blank:
                # extra safety: very tiny text but no ink
                pix = page.get_pixmap(matrix=fitz.Matrix(0.2, 0.2), alpha=False)
                samples = pix.samples
                # if almost all white
                if samples:
                    nonwhite = sum(1 for b in samples if b < 245)
                    if nonwhite < max(30, len(samples) * 0.002):
                        # looks blank
                        pass
                    else:
                        kept.append(i)
                else:
                    kept.append(i)
            progress_cb(20 + int(60 * (i + 1) / max(1, total)), f"Scanned page {i + 1} of {total}")
        if not kept:
            # don't return empty doc; keep first page
            kept = [0]
        out = fitz.open()
        for i in kept:
            out.insert_pdf(src, from_page=i, to_page=i)
        target = _output_path(out_dir, f"{_stem(first)}-no-blanks.pdf")
        out.save(target, deflate=True, garbage=4)
        out.close(); src.close()
        return target, f"{_stem(first)}-no-blanks.pdf"

    if operation == "split_pdf_by_size":
        reader = PdfReader(first)
        total = len(reader.pages)
        max_mb = float(options.get("max_mb") or options.get("max_size_mb") or 2)
        max_bytes = max(256 * 1024, int(max_mb * 1024 * 1024))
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
            "FILEORA SUMMARY",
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
        pdf = canvas.Canvas(target, pagesize=A4, title=original_names[0], author="Fileora")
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
