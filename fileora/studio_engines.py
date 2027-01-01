"""Real document engines for the advanced paid studio tools.

This module intentionally has no Flask dependencies: the Flask backend and the
isolated FastAPI worker both execute the exact same code. Optional third-party
engines (Ghostscript, veraPDF, ezdxf, RapidOCR, scikit-image, pikepdf) are used
when present, with real PyMuPDF/Pillow/openpyxl implementations as fallbacks.
"""

from __future__ import annotations

import csv
import difflib
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from xml.etree import ElementTree as ET


def _progress(progress, percent: int, message: str) -> None:
    if progress:
        try:
            progress(int(percent), message)
        except Exception:
            pass


def _check(cancel) -> None:
    if cancel and cancel():
        raise RuntimeError("Cancelled by user.")


def _binary(*names: str) -> str | None:
    for name in names:
        found = shutil.which(name)
        if found:
            return found
    return None


def _module(name: str) -> bool:
    try:
        __import__(name)
        return True
    except Exception:
        return False


def _stem(path: str | Path) -> str:
    raw = Path(path).stem.strip() or "document"
    return re.sub(r"[^A-Za-z0-9._-]+", "-", raw).strip("-") or "document"


def _safe_slug(value: str, fallback: str = "item") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9]+", "-", str(value or "")).strip("-").lower()
    return cleaned[:80] or fallback


def _zip_write(archive: zipfile.ZipFile, arcname: str, data_or_path) -> None:
    if isinstance(data_or_path, (str, Path)):
        archive.write(str(data_or_path), arcname)
    else:
        archive.writestr(arcname, data_or_path)


def _summary_pdf(target: Path, title: str, lines: list[str]) -> None:
    """Build a clean text report PDF using PyMuPDF (always available)."""
    import pymupdf as fitz

    doc = fitz.open()
    page = None
    y = 0.0
    margin = 48.0
    width, height = 595.0, 842.0

    def new_page():
        nonlocal page, y
        page = doc.new_page(width=width, height=height)
        y = margin

    def write_line(text: str, size: float = 9.5, color=(0.1, 0.12, 0.16), gap: float = 4.0):
        nonlocal y
        if page is None or y > height - margin - 16:
            new_page()
        line_height = size * 1.35
        estimated_lines = max(1, min(6, int(len(text[:400]) / max(40, int(100 - size))) + 1))
        box_height = line_height * estimated_lines + 2
        if y + box_height > height - margin:
            new_page()
        box = fitz.Rect(margin, y, width - margin, y + box_height)
        remaining = page.insert_textbox(box, text[:400], fontsize=size, fontname="helv", color=color, lineheight=1.25)
        if remaining < 0:
            new_page()
            remaining = page.insert_textbox(fitz.Rect(margin, y, width - margin, y + line_height * 6 + 2), text[:400], fontsize=size, fontname="helv", color=color, lineheight=1.25)
            y += line_height * 6 + gap
        else:
            y += box_height - remaining + gap
        return remaining

    new_page()
    write_line(title, size=18, gap=12)
    write_line(f"Generated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')} by File to PDF", size=8.5, color=(0.4, 0.43, 0.5), gap=14)
    for line in lines:
        if line == "":
            y += 6
            continue
        if line.startswith("# "):
            write_line(line[2:], size=12.5, color=(0.05, 0.08, 0.6), gap=6)
        else:
            write_line(line, size=9.5, gap=3)
    doc.save(str(target), deflate=True, garbage=4)
    doc.close()


def _pdf_text(path: str) -> tuple[str, list[tuple[int, float, float]]]:
    import pymupdf as fitz

    doc = fitz.open(path)
    try:
        pages: list[tuple[int, float, float]] = []
        chunks = []
        for index, page in enumerate(doc):
            chunks.append(page.get_text("text"))
            rect = page.rect
            pages.append((index + 1, float(rect.width), float(rect.height)))
        return "\n".join(chunks), pages
    finally:
        doc.close()


# ---------------------------------------------------------------------------
# 1. CMYK Preflight
# ---------------------------------------------------------------------------

def _collect_preflight(path: str, options: dict) -> dict:
    import pymupdf as fitz

    doc = fitz.open(path)
    try:
        if doc.needs_pass:
            raise ValueError("This PDF is password protected. Unlock it before running a print preflight.")
        pages_report = []
        color_spaces = {"DeviceCMYK": 0, "DeviceRGB": 0, "DeviceGray": 0, "other": 0}
        total_fonts = 0
        unembedded_fonts: list[str] = []
        total_images = 0
        issues: list[dict] = []
        for index, page in enumerate(doc):
            images = page.get_images(full=True) or []
            page_spaces = []
            for image in images:
                colorspace = str(image[5] or "unknown")
                lowered = colorspace.lower()
                if "cmyk" in lowered:
                    color_spaces["DeviceCMYK"] += 1
                elif "rgb" in lowered:
                    color_spaces["DeviceRGB"] += 1
                elif "gray" in lowered:
                    color_spaces["DeviceGray"] += 1
                else:
                    color_spaces["other"] += 1
                page_spaces.append(colorspace)
            total_images += len(images)
            fonts = page.get_fonts(full=True) or []
            page_fonts = []
            for font in fonts:
                name = str(font[3] or "font")
                ext = str(font[1] or "")
                embedded = ext not in {"", "n/a", "none"}
                total_fonts += 1
                if not embedded and name not in unembedded_fonts:
                    unembedded_fonts.append(name)
                page_fonts.append({"name": name, "extension": ext, "embedded": embedded})
            text_chars = len(page.get_text("text") or "")
            drawings = page.get_drawings() or []
            rgb_drawings = 0
            for drawing in drawings:
                for key in ("fill", "color"):
                    color = drawing.get(key)
                    if isinstance(color, (tuple, list)) and len(color) == 3:
                        rgb_drawings += 1
            pages_report.append({
                "page": index + 1,
                "width_pt": round(float(page.rect.width), 2),
                "height_pt": round(float(page.rect.height), 2),
                "images": len(images),
                "image_color_spaces": page_spaces,
                "fonts": page_fonts,
                "text_characters": text_chars,
                "vector_rgb_colors": rgb_drawings,
                "has_text": text_chars > 0,
            })
        if unembedded_fonts:
            issues.append({"severity": "warning", "code": "FONT_NOT_EMBEDDED", "message": f"{len(unembedded_fonts)} font(s) are not embedded and may substitute at the printer.", "items": unembedded_fonts})
        if color_spaces["DeviceRGB"]:
            issues.append({"severity": "warning", "code": "RGB_IMAGES", "message": f"{color_spaces['DeviceRGB']} image(s) use RGB and need CMYK conversion for press output."})
        if color_spaces["other"]:
            issues.append({"severity": "info", "code": "OTHER_COLORSPACE", "message": f"{color_spaces['other']} image(s) use indexed, ICC or unknown colour spaces."})
        if total_images == 0 and any(p["has_text"] for p in pages_report):
            issues.append({"severity": "info", "code": "VECTOR_TEXT", "message": "No raster images were found; text and vector colours are checked by the output-intent conversion."})
        catalog = doc.pdf_catalog()
        output_intent = doc.xref_get_key(catalog, "OutputIntents")
        return {
            "file": Path(path).name,
            "pages": doc.page_count,
            "pdf_version": doc.metadata.get("format", ""),
            "title": doc.metadata.get("title", ""),
            "color_spaces": color_spaces,
            "total_images": total_images,
            "total_fonts": total_fonts,
            "unembedded_fonts": unembedded_fonts,
            "has_output_intent": output_intent[0] != "null",
            "output_profile_requested": options.get("profile", "coated_fogra39"),
            "pages_detail": pages_report,
            "issues": issues,
            "checked_at": datetime.now(timezone.utc).isoformat(),
        }
    finally:
        doc.close()


def _convert_cmyk_with_gs(source: str, target: str, profile: str) -> tuple[bool, str]:
    gs = _binary("gs", "gswin64c")
    if not gs:
        return False, "ghostscript-not-installed"
    profile_candidates = {
        "coated_fogra39": [
            "/usr/share/color/icc/ghostscript/default_cmyk.icc",
            "/usr/share/ghostscript/iccprofiles/default_cmyk.icc",
            "/usr/share/color/icc/coated_FOGRA39.icc",
        ],
        "default_cmyk": [
            "/usr/share/color/icc/ghostscript/default_cmyk.icc",
            "/usr/share/ghostscript/iccprofiles/default_cmyk.icc",
        ],
    }.get(profile, [])
    icc = next((candidate for candidate in profile_candidates if Path(candidate).is_file()), None)
    cmd = [
        gs, "-dBATCH", "-dNOPAUSE", "-dSAFER", "-sDEVICE=pdfwrite",
        "-dPDFSETTINGS=/prepress", "-dCompatibilityLevel=1.6",
        "-sColorConversionStrategy=CMYK", "-sProcessColorModel=DeviceCMYK",
        "-dOverrideICC",
    ]
    if icc:
        cmd.append(f"-sOutputICCProfile={icc}")
    cmd.extend([f"-sOutputFile={target}", source])
    try:
        completed = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    except Exception as error:
        return False, f"ghostscript-failed: {error}"
    if completed.returncode == 0 and Path(target).is_file() and Path(target).stat().st_size > 0:
        return True, "ghostscript" + ("+icc" if icc else "")
    return False, "ghostscript-failed"


def _convert_cmyk_raster(source: str, target: str, progress=None, cancel=None) -> bool:
    """Real CMYK conversion fallback: rasterise each page to a CMYK JPEG PDF."""
    import pymupdf as fitz
    from PIL import Image

    src = fitz.open(source)
    out = fitz.open()
    try:
        for index in range(src.page_count):
            _check(cancel)
            page = src.load_page(index)
            pix = page.get_pixmap(dpi=150, alpha=False)
            image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples).convert("CMYK")
            buffer = io.BytesIO()
            image.save(buffer, "JPEG", quality=92)
            new_page = out.new_page(width=page.rect.width, height=page.rect.height)
            new_page.insert_image(new_page.rect, stream=buffer.getvalue())
            _progress(progress, 40 + int(45 * (index + 1) / max(1, src.page_count)), f"Converting page {index + 1} to CMYK")
        out.set_metadata({
            "title": Path(source).stem,
            "producer": "File to PDF CMYK Preflight (PyMuPDF + Pillow CMYK raster fallback)",
            "creator": "File to PDF",
        })
        out.save(target, deflate=True, garbage=4)
    finally:
        out.close()
        src.close()
    return True


def run_cmyk_preflight(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    source = inputs[0]
    out = Path(out_dir)
    _progress(progress, 10, "Auditing colour spaces, fonts and images")
    report = _collect_preflight(source, options)
    action = str(options.get("action") or "audit")
    profile = str(options.get("profile") or "coated_fogra39")
    converted_path: Path | None = None
    converted_with = "audit-only"
    if action == "convert":
        _progress(progress, 35, "Converting PDF to CMYK")
        gs_target = out / "cmyk-print.pdf"
        ok, method = _convert_cmyk_with_gs(source, str(gs_target), profile)
        converted_with = method
        if not ok:
            _convert_cmyk_raster(source, str(gs_target), progress, cancel)
            converted_with = "pymupdf+pillow-cmyk-raster"
        converted_path = gs_target
        report["conversion"] = {"performed": True, "engine": converted_with, "profile": profile, "output": gs_target.name}
    else:
        report["conversion"] = {"performed": False, "note": "Audit only; choose 'Audit + convert to CMYK PDF' to create a press file."}
    _progress(progress, 75, "Building preflight report")
    summary_target = out / "preflight-report.pdf"
    lines = [
        f"File: {report['file']}",
        f"Pages: {report['pages']}",
        f"Images: {report['total_images']}  |  Fonts: {report['total_fonts']}  |  Output intent present: {'yes' if report['has_output_intent'] else 'no'}",
        "",
        "# Colour spaces",
        f"DeviceCMYK images: {report['color_spaces']['DeviceCMYK']}",
        f"DeviceRGB images: {report['color_spaces']['DeviceRGB']}",
        f"DeviceGray images: {report['color_spaces']['DeviceGray']}",
        f"Other colour spaces: {report['color_spaces']['other']}",
        "",
        "# Findings",
    ]
    if report["issues"]:
        for issue in report["issues"]:
            lines.append(f"[{issue['severity'].upper()}] {issue['message']}")
    else:
        lines.append("No blocking preflight findings were detected in the source document.")
    lines += ["", "# Conversion", report["conversion"].get("note") or f"Converted with {converted_with} ({profile}).", "", "# Pages"]
    for page in report["pages_detail"]:
        lines.append(
            f"Page {page['page']}: {page['width_pt']}x{page['height_pt']} pt, {page['images']} image(s), "
            f"{page['text_characters']} text chars, {len(page['fonts'])} font(s)"
        )
    _summary_pdf(summary_target, "CMYK preflight report", lines)
    report["summary_pdf"] = summary_target.name
    report_path = out / "preflight-report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    archive_path = out / f"{_stem(source)}-cmyk-preflight.zip"
    with zipfile.ZipFile(archive_path, "w", zipfile.ZIP_DEFLATED) as archive:
        _zip_write(archive, "preflight-report.json", report_path)
        _zip_write(archive, "preflight-report.pdf", summary_target)
        if converted_path:
            _zip_write(archive, "cmyk-print.pdf", converted_path)
    _progress(progress, 94, "Packaged preflight report")
    return str(archive_path), archive_path.name


# ---------------------------------------------------------------------------
# 2. CAD Blueprint PDF
# ---------------------------------------------------------------------------

PAPER_SIZES = {
    "a4": (595.28, 841.89),
    "a3": (841.89, 1190.55),
    "letter": (612.0, 792.0),
}


def _plot_image(image, paper_size: str, orientation: str, theme: str, dpi: int):
    import pymupdf as fitz
    from PIL import Image, ImageOps

    gray = ImageOps.grayscale(image.convert("RGB"))
    if theme == "blueprint":
        inverted = ImageOps.invert(gray)
        styled = ImageOps.colorize(inverted, black="#0B2A5B", white="#E8F3FF")
    else:
        styled = ImageOps.autocontrast(gray).point(lambda value: 0 if value < 190 else 255).convert("RGB")
    buffer = io.BytesIO()
    styled.save(buffer, "PNG", optimize=True)
    width_pt, height_pt = PAPER_SIZES.get(paper_size, PAPER_SIZES["a3"])
    image_ratio = styled.width / max(1, styled.height)
    if orientation == "auto":
        landscape = image_ratio > 1.05
    else:
        landscape = orientation == "landscape"
    if landscape:
        page_w, page_h = max(width_pt, height_pt), min(width_pt, height_pt)
    else:
        page_w, page_h = min(width_pt, height_pt), max(width_pt, height_pt)
    doc = fitz.open()
    page = doc.new_page(width=page_w, height=page_h)
    margin = 18.0
    rect = fitz.Rect(margin, margin, page_w - margin, page_h - margin)
    page.insert_image(rect, stream=buffer.getvalue(), keep_proportion=True)
    page.insert_text((margin, page_h - 7), f"File to PDF · CAD Blueprint · {paper_size.upper()} · {dpi} DPI", fontsize=6, color=(0.25, 0.35, 0.5))
    data = doc.tobytes(garbage=4, deflate=True)
    doc.close()
    return data, (page_w, page_h)


def _render_dxf_image(path: str):
    """Render common DXF entities with ezdxf metadata and Pillow line drawing."""
    if not _module("ezdxf"):
        raise ValueError("DXF input needs the ezdxf engine in the server worker image. Convert the drawing to PDF first or use the Docker worker.")
    import ezdxf
    from PIL import Image, ImageDraw, ImageFont

    try:
        doc = ezdxf.readfile(path)
    except Exception as error:
        raise ValueError(f"The DXF drawing could not be read: {error}")
    entities = list(doc.modelspace())
    segments: list[tuple[float, float, float, float]] = []
    circles: list[tuple[float, float, float]] = []
    labels: list[tuple[float, float, str]] = []
    for entity in entities:
        kind = entity.dxftype()
        try:
            if kind == "LINE":
                a, b = entity.dxf.start, entity.dxf.end
                segments.append((float(a.x), float(a.y), float(b.x), float(b.y)))
            elif kind == "LWPOLYLINE":
                points = [(float(p[0]), float(p[1])) for p in entity.get_points("xy")]
                for first, second in zip(points, points[1:]):
                    segments.append((first[0], first[1], second[0], second[1]))
                if getattr(entity, "closed", False) and len(points) > 2:
                    segments.append((points[-1][0], points[-1][1], points[0][0], points[0][1]))
            elif kind == "POLYLINE":
                points = [(float(v.dxf.location.x), float(v.dxf.location.y)) for v in entity.vertices]
                for first, second in zip(points, points[1:]):
                    segments.append((first[0], first[1], second[0], second[1]))
            elif kind == "CIRCLE":
                center = entity.dxf.center
                circles.append((float(center.x), float(center.y), float(entity.dxf.radius)))
            elif kind == "ARC":
                center = entity.dxf.center
                radius = float(entity.dxf.radius)
                import math
                start = math.radians(float(entity.dxf.start_angle))
                end = math.radians(float(entity.dxf.end_angle))
                steps = 36
                previous = None
                for step in range(steps + 1):
                    angle = start + (end - start) * step / steps
                    point = (float(center.x) + radius * math.cos(angle), float(center.y) + radius * math.sin(angle))
                    if previous:
                        segments.append((previous[0], previous[1], point[0], point[1]))
                    previous = point
            elif kind in {"TEXT", "MTEXT"}:
                if kind == "TEXT":
                    pos = entity.dxf.insert
                    labels.append((float(pos.x), float(pos.y), str(entity.dxf.text)))
                else:
                    pos = entity.dxf.insert
                    labels.append((float(pos.x), float(pos.y), str(entity.plain_text())))
        except Exception:
            continue
    xs = [value for seg in segments for value in (seg[0], seg[2])]
    ys = [value for seg in segments for value in (seg[1], seg[3])]
    for cx, cy, radius in circles:
        xs.extend([cx - radius, cx + radius])
        ys.extend([cy - radius, cy + radius])
    for x, y, _ in labels:
        xs.append(x)
        ys.append(y)
    if not xs or not ys:
        raise ValueError("The DXF drawing contains no drawable LINE, POLYLINE, CIRCLE or ARC entities.")
    min_x, max_x, min_y, max_y = min(xs), max(xs), min(ys), max(ys)
    span_x = max(max_x - min_x, 1e-6)
    span_y = max(max_y - min_y, 1e-6)
    target_w = 2400
    target_h = max(300, min(3200, int(target_w * span_y / span_x)))
    if target_h >= 3200:
        target_h = 2400
        target_w = max(300, min(3200, int(target_h * span_x / span_y)))
    pad = 80
    scale = min((target_w - 2 * pad) / span_x, (target_h - 2 * pad) / span_y)
    canvas_w = int(span_x * scale + 2 * pad)
    canvas_h = int(span_y * scale + 2 * pad)

    def map_point(x, y):
        return (
            pad + (x - min_x) * scale,
            canvas_h - (pad + (y - min_y) * scale),
        )

    image = Image.new("RGB", (canvas_w, canvas_h), "white")
    draw = ImageDraw.Draw(image)
    for x1, y1, x2, y2 in segments:
        draw.line([map_point(x1, y1), map_point(x2, y2)], fill=(15, 23, 42), width=2)
    for cx, cy, radius in circles:
        a = map_point(cx - radius, cy + radius)
        b = map_point(cx + radius, cy - radius)
        draw.ellipse([a[0], a[1], b[0], b[1]], outline=(15, 23, 42), width=2)
    font = None
    for candidate in ("C:/Windows/Fonts/arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        if Path(candidate).is_file():
            try:
                font = ImageFont.truetype(candidate, 16)
                break
            except Exception:
                font = None
    if font is None:
        font = ImageFont.load_default()
    for x, y, text in labels[:1200]:
        px, py = map_point(x, y)
        draw.text((px, py - 16), str(text)[:120], fill=(15, 23, 42), font=font)
    return image, {"entities": len(entities), "segments": len(segments), "circles": len(circles), "labels": len(labels)}


def run_cad_blueprint(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    import pymupdf as fitz
    from PIL import Image

    source = inputs[0]
    paper = str(options.get("paper_size") or "a3")
    orientation = str(options.get("orientation") or "auto")
    theme = str(options.get("theme") or "blueprint")
    dpi = max(72, min(400, int(float(options.get("dpi") or 200))))
    out_path = Path(out_dir) / f"{_stem(source)}-blueprint.pdf"
    extension = Path(source).suffix.lower()
    if extension == ".dxf":
        _progress(progress, 20, "Reading DXF entities")
        image, meta = _render_dxf_image(source)
        _progress(progress, 65, "Plotting blueprint sheet")
        data, dimensions = _plot_image(image, paper, orientation, theme, dpi)
        Path(out_path).write_bytes(data)
        return str(out_path), out_path.name
    src = fitz.open(source)
    try:
        if src.needs_pass:
            raise ValueError("This PDF is password protected. Unlock it before plotting.")
        output = fitz.open()
        try:
            for index in range(src.page_count):
                _check(cancel)
                page = src.load_page(index)
                pix = page.get_pixmap(dpi=dpi, alpha=False)
                image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                # Plot each page directly, preserving the requested sheet size.
                gray = ImageOps.grayscale(image) if False else None
                from PIL import ImageOps
                gray = ImageOps.grayscale(image)
                if theme == "blueprint":
                    styled = ImageOps.colorize(ImageOps.invert(gray), black="#0B2A5B", white="#E8F3FF")
                else:
                    styled = ImageOps.autocontrast(gray).point(lambda value: 0 if value < 190 else 255).convert("RGB")
                buffer = io.BytesIO()
                styled.save(buffer, "PNG", optimize=True)
                width_pt, height_pt = PAPER_SIZES.get(paper, PAPER_SIZES["a3"])
                ratio = styled.width / max(1, styled.height)
                landscape = ratio > 1.05 if orientation == "auto" else orientation == "landscape"
                page_w, page_h = (max(width_pt, height_pt), min(width_pt, height_pt)) if landscape else (min(width_pt, height_pt), max(width_pt, height_pt))
                new_page = output.new_page(width=page_w, height=page_h)
                margin = 18.0
                rect = fitz.Rect(margin, margin, page_w - margin, page_h - margin)
                new_page.insert_image(rect, stream=buffer.getvalue(), keep_proportion=True)
                new_page.insert_text((margin, page_h - 7), f"File to PDF · CAD Blueprint · {paper.upper()} · {dpi} DPI", fontsize=6, color=(0.25, 0.35, 0.5))
                _progress(progress, 15 + int(72 * (index + 1) / max(1, src.page_count)), f"Plotted page {index + 1} of {src.page_count}")
            output.set_metadata({"title": Path(source).stem, "creator": "File to PDF CAD Blueprint", "producer": "PyMuPDF"})
            output.save(str(out_path), deflate=True, garbage=4)
        finally:
            output.close()
    finally:
        src.close()
    return str(out_path), out_path.name


# ---------------------------------------------------------------------------
# 3. PDF Accessibility Audit
# ---------------------------------------------------------------------------

def run_pdf_accessibility(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    import pymupdf as fitz

    source = inputs[0]
    out = Path(out_dir)
    standard = str(options.get("standard") or "pdfua")
    remediate = str(options.get("remediate") or "1") == "1"
    _progress(progress, 12, "Reading document structure")
    doc = fitz.open(source)
    try:
        if doc.needs_pass:
            raise ValueError("This PDF is password protected. Unlock it before running an accessibility audit.")
        metadata = doc.metadata or {}
        catalog = doc.pdf_catalog()
        lang = doc.xref_get_key(catalog, "Lang")
        marked = doc.xref_get_key(catalog, "MarkInfo")
        struct = doc.xref_get_key(catalog, "StructTreeRoot")
        has_lang = lang[0] not in {"null", ""} and bool(lang[1])
        has_struct = struct[0] not in {"null", ""}
        is_marked = marked[0] not in {"null", ""} and "Marked" in str(marked[1]) and "true" in str(marked[1]).lower()
        total_images = 0
        total_links = 0
        heading_count = 0
        scanned_pages = []
        pages_detail = []
        for index, page in enumerate(doc):
            _check(cancel)
            text = page.get_text("text") or ""
            block_dict = page.get_text("dict")
            page_headings = 0
            for block in block_dict.get("blocks", []):
                for line in block.get("lines", []):
                    for span in line.get("spans", []):
                        if float(span.get("size", 0)) >= 15 and len(str(span.get("text", "")).strip()) >= 3:
                            page_headings += 1
            heading_count += page_headings
            images = len(page.get_images(full=True) or [])
            links = len(page.get_links() or [])
            total_images += images
            total_links += links
            if len(text.strip()) < 20:
                scanned_pages.append(index + 1)
            pages_detail.append({
                "page": index + 1,
                "text_characters": len(text.strip()),
                "images": images,
                "links": links,
                "large_text_spans": page_headings,
            })
        findings = []

        def add(ident, label, status, weight, detail, wcag=""):
            findings.append({"id": ident, "label": label, "status": status, "weight": weight, "detail": detail, "wcag": wcag})

        title = str(metadata.get("title") or "").strip()
        add("document_title", "Document title", "pass" if title else "fail", 12, f"Title is set: {title}" if title else "The PDF has no document title in its metadata.", "WCAG 2.4.2")
        add("document_language", "Primary language", "pass" if has_lang else "fail", 12, f"Language is set ({lang[1]})." if has_lang else "No /Lang entry is present on the document catalog.", "WCAG 3.1.1")
        add("tagged_pdf", "Tagged structure tree", "pass" if has_struct and is_marked else "warn" if has_struct else "fail", 20, "The document contains a tag structure tree and MarkInfo." if has_struct and is_marked else ("A structure tree exists but the document is not marked as tagged." if has_struct else "This PDF is untagged; screen readers cannot follow its reading order."), "PDF/UA 7")
        add("text_layer", "Extractable text layer", "pass" if not scanned_pages else "fail", 16, "All pages contain a real text layer." if not scanned_pages else f"Pages {', '.join(map(str, scanned_pages))} have little or no text and may be scanned images.", "WCAG 1.4.5")
        add("headings", "Heading structure", "pass" if heading_count >= 1 else "warn", 10, f"{heading_count} large heading-like text span(s) detected; verify tag order manually." if heading_count else "No heading-like large text was detected. Confirm headings are real tagged H1-H6 elements.", "WCAG 1.3.1")
        add("images", "Image alternatives", "pass" if total_images == 0 else "warn", 10, "No raster images require alt text." if total_images == 0 else f"{total_images} image(s) found. Verify each meaningful image has an Alt tag in the structure tree.", "WCAG 1.1.1")
        add("forms_links", "Interactive controls", "pass" if total_links == 0 else "warn", 10, "No link annotations were found." if total_links == 0 else f"{total_links} link annotation(s) found. Check that link text and form labels are descriptive.", "WCAG 2.4.4")
        add("encryption", "Not encrypted", "pass" if not doc.is_encrypted else "fail", 10, "The PDF is unencrypted and accessible to assistive technology." if not doc.is_encrypted else "Encrypted PDFs can block assistive technology; provide an accessible unencrypted copy.", "PDF/UA 7.1")
    finally:
        doc.close()
    passed_weight = sum(item["weight"] for item in findings if item["status"] == "pass")
    total_weight = sum(item["weight"] for item in findings) or 1
    score = round(100 * passed_weight / total_weight)
    verapdf_report = None
    verapdf = _binary("verapdf")
    if verapdf:
        _progress(progress, 44, "Running veraPDF")
        try:
            completed = subprocess.run([verapdf, "--format", "json", source], capture_output=True, text=True, timeout=90)
            payload = completed.stdout.strip()
            if payload:
                parsed = json.loads(payload)
                verapdf_report = {"engine": "veraPDF", "summary": parsed.get("report", parsed)}
        except Exception as error:
            verapdf_report = {"engine": "veraPDF", "error": str(error)[:240]}
    else:
        verapdf_report = {"engine": "veraPDF", "available": False, "note": "veraPDF is not installed in this runtime; structural checks above were run with PyMuPDF."}

    report = {
        "file": Path(source).name,
        "standard": "PDF/UA-1" if standard == "pdfua" else "WCAG 2.2",
        "pages": pages_detail,
        "metadata": {"title": metadata.get("title", ""), "author": metadata.get("author", ""), "language": lang[1] if has_lang else "", "tagged": bool(has_struct and is_marked)},
        "score": score,
        "findings": findings,
        "verapdf": verapdf_report,
        "pages_detail": pages_detail,
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }
    _progress(progress, 64, "Writing accessibility report")
    report_json = out / "accessibility-report.json"
    report_json.write_text(json.dumps(report, indent=2), encoding="utf-8")
    summary_target = out / "accessibility-report.pdf"
    lines = [
        f"File: {report['file']}",
        f"Standard: {report['standard']}  |  Score: {score}/100",
        f"Tagged: {'yes' if report['metadata']['tagged'] else 'no'}  |  Language: {report['metadata']['language'] or 'not set'}  |  Title: {report['metadata']['title'] or 'not set'}",
        "", "# Findings",
    ]
    for item in findings:
        lines.append(f"[{item['status'].upper()}] {item['label']} ({item['weight']} pts) - {item['detail']}")
    lines += ["", "# veraPDF", json.dumps(verapdf_report)[:700]]
    _summary_pdf(summary_target, "PDF accessibility audit", lines)

    remediated_path = None
    if remediate:
        _progress(progress, 78, "Applying safe metadata remediation")
        try:
            fixed = fitz.open(source)
            try:
                meta = dict(fixed.metadata or {})
                if not str(meta.get("title") or "").strip():
                    meta["title"] = Path(source).stem.replace("-", " ").replace("_", " ").title()
                meta["producer"] = "File to PDF Accessibility Studio"
                meta["creator"] = meta.get("creator") or "File to PDF"
                fixed.set_metadata(meta)
                try:
                    fixed.xref_set_key(fixed.pdf_catalog(), "Lang", "(en-US)")
                except Exception:
                    pass
                remediated_path = out / "remediated.pdf"
                fixed.save(str(remediated_path), deflate=True, garbage=4, clean=True)
                report["remediation"] = {"applied": True, "note": "Set title (if missing) and document language to en-US. Re-run the audit after adding tags in a source editor."}
            finally:
                fixed.close()
        except Exception as error:
            report["remediation"] = {"applied": False, "error": str(error)[:240]}
            remediated_path = None
    else:
        report["remediation"] = {"applied": False, "note": "Audit only; safe metadata fixes were disabled."}
    report_json.write_text(json.dumps(report, indent=2), encoding="utf-8")

    archive_path = out / f"{_stem(source)}-accessibility-audit.zip"
    with zipfile.ZipFile(archive_path, "w", zipfile.ZIP_DEFLATED) as archive:
        _zip_write(archive, "accessibility-report.json", report_json)
        _zip_write(archive, "accessibility-report.pdf", summary_target)
        if remediated_path:
            _zip_write(archive, "remediated.pdf", remediated_path)
    _progress(progress, 94, "Packaged accessibility audit")
    return str(archive_path), archive_path.name


# ---------------------------------------------------------------------------
# 4. Batch Auto-Rename
# ---------------------------------------------------------------------------

DOCTYPE_RULES = [
    ("invoice", ("invoice", "tax invoice", "bill to", "invoice no")),
    ("receipt", ("receipt", "cash memo", "paid with thanks")),
    ("bank-statement", ("bank statement", "account statement", "statement of account", "opening balance")),
    ("contract", ("agreement", "contract", "terms and conditions", "party of the first part")),
    ("resume", ("curriculum vitae", "resume", "work experience", "professional experience")),
    ("purchase-order", ("purchase order", "po number", "p.o. no")),
    ("quotation", ("quotation", "quote", "estimated cost")),
    ("payslip", ("payslip", "pay slip", "salary slip", "net pay")),
    ("tax-document", ("form 16", "tax return", "w-2", "1099", "gstin", "vat return")),
    ("certificate", ("certificate", "certify", "awarded to")),
    ("report", ("report", "analysis", "summary", "findings")),
    ("letter", ("dear ", "sincerely", "yours faithfully")),
    ("policy", ("policy", "terms of service", "privacy policy")),
    ("proposal", ("proposal", "scope of work")),
]

VENDOR_HINT = re.compile(r"\b(?:ltd|limited|llc|inc|incorporated|pvt|private|gmbh|corp|corporation|company|co\.|bank|hospital|university|college|solutions|services|technologies|systems|consulting|industries)\b", re.I)


def _read_any_text(path: str, use_ocr: str) -> tuple[str, str]:
    extension = Path(path).suffix.lower()
    try:
        if extension == ".pdf":
            text, _ = _pdf_text(path)
            source = "pdf-text"
            if len(text.strip()) < 25 and use_ocr != "off":
                ocr = _ocr_image_or_pdf(path)
                if ocr.strip():
                    return ocr, "pdf-ocr"
            return text, source
        if extension == ".docx":
            try:
                from docx import Document
                document = Document(path)
                parts = [p.text for p in document.paragraphs]
                for table in document.tables:
                    for row in table.rows:
                        parts.extend(cell.text for cell in row.cells)
                return "\n".join(parts), "docx"
            except Exception:
                return "", "docx-unreadable"
        if extension == ".xlsx":
            try:
                from openpyxl import load_workbook
                workbook = load_workbook(path, read_only=True, data_only=True)
                parts = []
                for sheet in workbook.worksheets[:4]:
                    for row in sheet.iter_rows(values_only=True):
                        parts.extend(str(cell) for cell in row if cell is not None)
                workbook.close()
                return "\n".join(parts), "xlsx"
            except Exception:
                return "", "xlsx-unreadable"
        if extension == ".pptx":
            try:
                from pptx import Presentation
                deck = Presentation(path)
                parts = []
                for slide in deck.slides:
                    for shape in slide.shapes:
                        if hasattr(shape, "text"):
                            parts.append(str(shape.text))
                return "\n".join(parts), "pptx"
            except Exception:
                return "", "pptx-unreadable"
        if extension in {".txt", ".md", ".csv"}:
            return Path(path).read_text(encoding="utf-8", errors="replace"), "text"
        if extension in {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".webp"} and use_ocr != "off":
            return _ocr_image_or_pdf(path), "ocr"
    except Exception:
        pass
    return "", "unreadable"


def _ocr_image_or_pdf(path: str) -> str:
    # RapidOCR first (bundled in the full worker), then Tesseract CLI.
    try:
        import numpy as np
        from rapidocr_onnxruntime import RapidOCR
        from PIL import Image

        engine = RapidOCR()
        extension = Path(path).suffix.lower()
        if extension == ".pdf":
            import pymupdf as fitz
            doc = fitz.open(path)
            try:
                images = []
                for page in doc:
                    pix = page.get_pixmap(dpi=160, alpha=False)
                    images.append(np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3))
            finally:
                doc.close()
        else:
            images = [np.array(Image.open(path).convert("RGB"))]
        chunks = []
        for array in images[:6]:
            result, _ = engine(array)
            if result:
                chunks.append(" ".join(str(item[1]) for item in result if len(item) > 1))
        return "\n".join(chunks)
    except Exception:
        pass
    tesseract = _binary("tesseract")
    if not tesseract:
        return ""
    try:
        if Path(path).suffix.lower() == ".pdf":
            import pymupdf as fitz
            doc = fitz.open(path)
            chunks = []
            try:
                for index in range(min(2, doc.page_count)):
                    pix = doc.load_page(index).get_pixmap(dpi=160, alpha=False)
                    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as handle:
                        temp_path = handle.name
                    try:
                        pix.save(temp_path)
                        completed = subprocess.run([tesseract, temp_path, "stdout"], capture_output=True, text=True, timeout=40)
                        chunks.append(completed.stdout)
                    finally:
                        try:
                            os.unlink(temp_path)
                        except OSError:
                            pass
            finally:
                doc.close()
            return "\n".join(chunks)
        completed = subprocess.run([tesseract, path, "stdout"], capture_output=True, text=True, timeout=40)
        return completed.stdout
    except Exception:
        return ""


def _extract_date(text: str) -> str:
    iso = re.search(r"\b(20\d{2}|19\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b", text)
    if iso:
        year, month, day = iso.groups()
        return f"{year}-{int(month):02d}-{int(day):02d}"
    day_first = re.search(r"\b(\d{1,2})[-/.](\d{1,2})[-/.]((?:20|19)\d{2})\b", text)
    if day_first:
        day, month, year = day_first.groups()
        return f"{year}-{int(month):02d}-{int(day):02d}"
    months = {
        "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3,
        "april": 4, "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7,
        "august": 8, "aug": 8, "september": 9, "sep": 9, "sept": 9, "october": 10, "oct": 10,
        "november": 11, "nov": 11, "december": 12, "dec": 12,
    }
    named = re.search(r"\b(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+((?:20|19)\d{2})\b", text)
    if named and named.group(2).lower() in months:
        return f"{named.group(3)}-{months[named.group(2).lower()]:02d}-{int(named.group(1)):02d}"
    named_us = re.search(r"\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+((?:20|19)\d{2})\b", text)
    if named_us and named_us.group(1).lower() in months:
        return f"{named_us.group(3)}-{months[named_us.group(1).lower()]:02d}-{int(named_us.group(2)):02d}"
    return ""


def _meaningful_lines(text: str) -> list[str]:
    return [re.sub(r"\s+", " ", line).strip() for line in str(text or "").splitlines() if len(re.sub(r"\s+", " ", line).strip()) >= 2]


def _extract_vendor(lines: list[str]) -> str:
    for line in lines[:18]:
        if VENDOR_HINT.search(line):
            return line[:70]
    return lines[0][:70] if lines else ""


def _classify_doctype(text: str) -> str:
    lowered = text.lower()
    for name, hints in DOCTYPE_RULES:
        if any(hint in lowered for hint in hints):
            return name
    return "document"


def _render_pattern(pattern: str, values: dict, index: int) -> str:
    output = str(pattern or "{date}_{vendor}_{doctype}_{index}")
    for key, value in values.items():
        output = output.replace("{" + key + "}", _safe_slug(value, "na") if key != "index" else str(index))
    output = output.replace("{index}", str(index))
    output = re.sub(r"[{}]+", "", output)
    output = re.sub(r"[^A-Za-z0-9._-]+", "-", output).strip("-._")
    return (output or "document")[:120]


def run_batch_auto_rename(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    out = Path(out_dir)
    pattern = str(options.get("pattern") or "{date}_{vendor}_{doctype}_{index}")
    use_ocr = str(options.get("use_ocr") or "auto")
    start_index = max(1, int(float(options.get("start_index") or 1)))
    manifest_only = str(options.get("dry_run") or "rename") == "manifest"
    width = max(2, len(str(start_index + len(inputs))))
    rows = []
    staged: list[tuple[Path, str]] = []
    used_names: set[str] = set()
    for position, path in enumerate(inputs):
        _check(cancel)
        source = Path(path)
        text, extraction = _read_any_text(str(source), use_ocr)
        lines = _meaningful_lines(text)
        date = _extract_date(text) or "undated"
        vendor = _extract_vendor(lines) or source.stem
        doctype = _classify_doctype(text) or "document"
        title = lines[0][:80] if lines else source.stem
        index = start_index + position
        base = _render_pattern(pattern, {"date": date, "vendor": vendor, "doctype": doctype, "title": title, "index": f"{index:0{width}d}"}, index)
        extension = source.suffix.lower()
        candidate = f"{base}{extension}"
        suffix = 2
        while candidate.lower() in used_names:
            candidate = f"{base}-{suffix}{extension}"
            suffix += 1
        used_names.add(candidate.lower())
        rows.append({
            "original": source.name,
            "renamed": candidate,
            "date": date,
            "vendor": vendor,
            "doctype": doctype,
            "title": title,
            "extraction": extraction,
            "index": index,
        })
        staged.append((source, candidate))
        _progress(progress, 12 + int(70 * (position + 1) / max(1, len(inputs))), f"Classified {position + 1} of {len(inputs)}")
    manifest = out / "rename-manifest.csv"
    with open(manifest, "w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=["original", "renamed", "date", "vendor", "doctype", "title", "extraction", "index"])
        writer.writeheader()
        writer.writerows(rows)
    archive_path = out / f"{_stem(inputs[0]) if len(inputs) == 1 else 'batch'}-renamed.zip"
    with zipfile.ZipFile(archive_path, "w", zipfile.ZIP_DEFLATED) as archive:
        _zip_write(archive, "manifest.csv", manifest)
        if not manifest_only:
            for source, candidate in staged:
                _zip_write(archive, candidate, source)
    _progress(progress, 94, "Packaged renamed files and manifest")
    return str(archive_path), archive_path.name


# ---------------------------------------------------------------------------
# 5. E-Invoice PDF + XML
# ---------------------------------------------------------------------------

def _clean_money(value) -> float:
    text = str(value or "").replace(",", "")
    match = re.search(r"-?\d+(?:\.\d+)?", text)
    try:
        return round(float(match.group(0)), 2) if match else 0.0
    except ValueError:
        return 0.0


def _parse_invoice_text(text: str) -> dict:
    parsed = {}
    number = re.search(r"(?:invoice|inv|bill)\s*(?:no\.?|number|#|:)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9./-]{2,})", text, re.I)
    if number:
        parsed["invoice_number"] = number.group(1).strip("./-")
    parsed["invoice_date"] = _extract_date(text)
    total = re.search(r"(?:grand\s+total|total\s+amount|amount\s+due|total|balance\s+due)\s*[:=]?\s*(?:INR|USD|EUR|GBP|Rs\.?|[$\u20ac\u00a3\u20b9])?\s*([\d,]+(?:\.\d{1,2})?)", text, re.I)
    if total:
        parsed["total"] = total.group(1)
    for key, pattern in (("seller", r"(?:from|sold\s+by|seller|supplier)\s*[:\-]\s*(.+)"), ("buyer", r"(?:bill\s+to|buyer|customer|invoice\s+to)\s*[:\-]\s*(.+)")):
        match = re.search(pattern, text, re.I)
        if match:
            parsed[key] = match.group(1).strip()[:100]
    if not parsed.get("seller"):
        lines = _meaningful_lines(text)
        if lines:
            parsed["seller"] = lines[0][:100]
    if not parsed.get("buyer"):
        lines = _meaningful_lines(text)
        for index, line in enumerate(lines):
            if re.search(r"bill\s+to|buyer|customer|invoice\s+to", line, re.I):
                nearby = lines[index + 1] if index + 1 < len(lines) else ""
                if nearby:
                    parsed["buyer"] = nearby[:100]
                break
    return parsed


def _cii_xml(values: dict, options: dict) -> bytes:
    NS = "urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
    RAM = "urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
    QDT = "urn:un:unece:uncefact:data:standard:QualifiedDataType:100"
    UDT = "urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"
    ET.register_namespace("rsm", NS)
    ET.register_namespace("ram", RAM)
    ET.register_namespace("qdt", QDT)
    ET.register_namespace("udt", UDT)

    def tag(ns, name):
        return f"{{{ns}}}{name}"

    def add(parent, ns, name, text=None, **attrs):
        element = ET.SubElement(parent, tag(ns, name), attrs)
        if text is not None:
            element.text = str(text)
        return element

    profile = str(options.get("profile") or "basicwl")
    standard = str(options.get("standard") or "factur-x")
    guideline = "urn:cen.eu:en16931:2017" if standard == "xrechnung" else {
        "minimum": "urn:factur-x.eu:1p0:minimum",
        "basicwl": "urn:factur-x.eu:1p0:basicwl",
        "en16931": "urn:cen.eu:en16931:2017#compliant#urn:factur-x.eu:1p0:en16931",
        "extended": "urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended",
    }.get(profile, "urn:factur-x.eu:1p0:basicwl")
    # Namespaces are emitted automatically by ElementTree from the qualified
    # tags below; never add xmlns:* attributes manually or the document gets
    # duplicate attributes and fails XML parsing.
    root = ET.Element(tag(NS, "CrossIndustryInvoice"))
    context = add(root, NS, "ExchangedDocumentContext")
    guideline_param = add(context, NS, "GuidelineSpecifiedDocumentContextParameter")
    add(guideline_param, RAM, "ID", guideline)
    document = add(root, NS, "ExchangedDocument")
    add(document, RAM, "ID", values["invoice_number"])
    add(document, RAM, "TypeCode", "380")
    issue = add(document, RAM, "IssueDateTime")
    add(issue, UDT, "DateTimeString", values["invoice_date"].replace("-", ""), format="102")
    transaction = add(root, NS, "SupplyChainTradeTransaction")
    line = add(transaction, RAM, "IncludedSupplyChainTradeLineItem")
    line_doc = add(line, RAM, "AssociatedDocumentLineDocument")
    add(line_doc, RAM, "LineID", "1")
    product = add(line, RAM, "SpecifiedTradeProduct")
    add(product, RAM, "Name", "Goods and services")
    line_agreement = add(line, RAM, "SpecifiedLineTradeAgreement")
    net_price = add(line_agreement, RAM, "NetPriceProductTradePrice")
    add(net_price, RAM, "ChargeAmount", f"{values['net_total']:.2f}")
    line_delivery = add(line, RAM, "SpecifiedLineTradeDelivery")
    add(line_delivery, RAM, "BilledQuantity", "1", unitCode="C62")
    line_settlement = add(line, RAM, "SpecifiedLineTradeSettlement")
    line_tax = add(line_settlement, RAM, "ApplicableTradeTax")
    add(line_tax, RAM, "TypeCode", "VAT")
    add(line_tax, RAM, "CategoryCode", "S")
    add(line_tax, RAM, "RateApplicablePercent", f"{values['vat_rate']:.2f}")
    line_sum = add(line_settlement, RAM, "SpecifiedTradeSettlementLineMonetarySummation")
    add(line_sum, RAM, "LineTotalAmount", f"{values['net_total']:.2f}")

    agreement = add(transaction, RAM, "ApplicableHeaderTradeAgreement")
    seller = add(agreement, RAM, "SellerTradeParty")
    add(seller, RAM, "Name", values["seller"])
    buyer = add(agreement, RAM, "BuyerTradeParty")
    add(buyer, RAM, "Name", values["buyer"])
    add(transaction, RAM, "ApplicableHeaderTradeDelivery")
    settlement = add(transaction, RAM, "ApplicableHeaderTradeSettlement")
    add(settlement, RAM, "InvoiceCurrencyCode", values["currency"])
    tax = add(settlement, RAM, "ApplicableTradeTax")
    add(tax, RAM, "CalculatedAmount", f"{values['tax_total']:.2f}")
    add(tax, RAM, "TypeCode", "VAT")
    add(tax, RAM, "BasisAmount", f"{values['net_total']:.2f}")
    add(tax, RAM, "CategoryCode", "S")
    add(tax, RAM, "RateApplicablePercent", f"{values['vat_rate']:.2f}")
    summation = add(settlement, RAM, "SpecifiedTradeSettlementHeaderMonetarySummation")
    add(summation, RAM, "LineTotalAmount", f"{values['net_total']:.2f}")
    add(summation, RAM, "TaxBasisTotalAmount", f"{values['net_total']:.2f}")
    add(summation, RAM, "TaxTotalAmount", f"{values['tax_total']:.2f}", currencyID=values["currency"])
    add(summation, RAM, "GrandTotalAmount", f"{values['total']:.2f}")
    add(summation, RAM, "DuePayableAmount", f"{values['total']:.2f}")
    ET.indent(root, space="  ")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def run_einvoice(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    import pymupdf as fitz

    source = inputs[0]
    out = Path(out_dir)
    _progress(progress, 12, "Reading invoice PDF")
    text, _ = _pdf_text(source)
    detected = _parse_invoice_text(text)
    invoice_number = str(options.get("invoice_number") or detected.get("invoice_number") or f"INV-{_stem(source).upper()}")
    invoice_date = str(options.get("invoice_date") or detected.get("invoice_date") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    seller = str(options.get("seller") or detected.get("seller") or "Unknown seller")
    buyer = str(options.get("buyer") or detected.get("buyer") or "Unknown buyer")
    currency = str(options.get("currency") or "EUR")
    vat_rate = max(0.0, min(100.0, _clean_money(options.get("vat_rate") or "0")))
    total = _clean_money(options.get("total") or detected.get("total") or "0")
    if total <= 0:
        raise ValueError("No invoice total could be detected in the PDF. Enter the invoice total in the options panel.")
    net_total = round(total / (1 + vat_rate / 100.0), 2)
    tax_total = round(total - net_total, 2)
    values = {
        "invoice_number": invoice_number[:70], "invoice_date": invoice_date[:10], "seller": seller[:120],
        "buyer": buyer[:120], "currency": currency[:3].upper(), "total": round(total, 2),
        "net_total": net_total, "tax_total": tax_total, "vat_rate": vat_rate,
    }
    xml_bytes = _cii_xml(values, options)
    try:
        ET.fromstring(xml_bytes)
        xml_ok = True
    except Exception:
        xml_ok = False
    _progress(progress, 42, "Attaching Factur-X XML to PDF")
    target_pdf = out / "einvoice.pdf"
    doc = fitz.open(source)
    try:
        doc.embfile_add("factur-x.xml", xml_bytes, filename="factur-x.xml", desc="Factur-X / EN 16931 e-invoice XML", ufilename="factur-x.xml")
        meta = dict(doc.metadata or {})
        meta["title"] = f"Invoice {values['invoice_number']}"
        meta["subject"] = f"Factur-X {options.get('profile', 'basicwl')} e-invoice"
        meta["producer"] = "File to PDF E-Invoice Studio"
        doc.set_metadata(meta)
        doc.save(str(target_pdf), deflate=True, garbage=4)
    finally:
        doc.close()
    report = {
        "standard": options.get("standard", "factur-x"),
        "profile": options.get("profile", "basicwl"),
        "xml_well_formed": xml_ok,
        "embedded_attachment": "factur-x.xml",
        "fields": values,
        "detected_from_pdf": detected,
        "overrides": {key: value for key, value in options.items() if value not in (None, "")},
        "checks": [
            {"check": "required_fields", "passed": bool(values["invoice_number"] and values["invoice_date"] and values["seller"] and values["buyer"]), "detail": "Invoice number, issue date, seller and buyer are present."},
            {"check": "totals_balance", "passed": abs((values["net_total"] + values["tax_total"]) - values["total"]) < 0.02, "detail": f"Net {net_total:.2f} + tax {tax_total:.2f} = gross {values['total']:.2f}."},
            {"check": "xml_well_formed", "passed": xml_ok, "detail": "CII XML parses as well-formed XML."},
        ],
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
    xml_path = out / "factur-x.xml"
    xml_path.write_bytes(xml_bytes)
    report_path = out / "validation-report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    summary_target = out / "einvoice-summary.pdf"
    lines = [
        f"Invoice: {values['invoice_number']}  |  Date: {values['invoice_date']}",
        f"Seller: {values['seller']}",
        f"Buyer: {values['buyer']}",
        f"Currency: {values['currency']}  |  Net: {values['net_total']:.2f}  |  VAT {values['vat_rate']:.2f}%: {values['tax_total']:.2f}  |  Total: {values['total']:.2f}",
        f"Profile: {report['profile']}  |  XML attached as factur-x.xml",
        "", "# Checks",
    ]
    for check in report["checks"]:
        lines.append(f"[{'PASS' if check['passed'] else 'FAIL'}] {check['check']} - {check['detail']}")
    _summary_pdf(summary_target, "E-invoice validation summary", lines)
    archive_path = out / f"{_stem(source)}-einvoice.zip"
    with zipfile.ZipFile(archive_path, "w", zipfile.ZIP_DEFLATED) as archive:
        _zip_write(archive, "factur-x.xml", xml_path)
        _zip_write(archive, "einvoice.pdf", target_pdf)
        _zip_write(archive, "validation-report.json", report_path)
        _zip_write(archive, "einvoice-summary.pdf", summary_target)
    _progress(progress, 94, "Packaged e-invoice PDF and XML")
    return str(archive_path), archive_path.name


# ---------------------------------------------------------------------------
# 6. Resume ATS Check
# ---------------------------------------------------------------------------

ATS_SECTIONS = {
    "experience": r"\b(?:work\s+experience|professional\s+experience|employment|experience)\b",
    "education": r"\b(?:education|academic|qualifications?)\b",
    "skills": r"\b(?:skills|technical\s+skills|core\s+competencies|technologies)\b",
    "summary": r"\b(?:summary|profile|objective|about\s+me)\b",
}


def run_resume_ats(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    source = inputs[0]
    out = Path(out_dir)
    extension = Path(source).suffix.lower()
    _progress(progress, 15, "Parsing resume")
    pages_detail = []
    if extension == ".pdf":
        text, pages_detail = _pdf_text(source)
        page_count = len(pages_detail)
        has_tables = False
        has_images = False
        try:
            import pymupdf as fitz
            doc = fitz.open(source)
            try:
                has_images = any(len(page.get_images(full=True) or []) > 0 for page in doc)
            finally:
                doc.close()
        except Exception:
            pass
        extractor = "PyMuPDF"
    elif extension == ".docx":
        from docx import Document
        document = Document(source)
        parts = [paragraph.text for paragraph in document.paragraphs]
        has_tables = len(document.tables) > 0
        has_images = bool(document.inline_shapes)
        text = "\n".join(parts)
        page_count = max(1, len(text.split()) // 500 + 1)
        extractor = "python-docx"
    else:
        raise ValueError("Resume ATS Check accepts PDF or DOCX files.")
    lowered = text.lower()
    words = re.findall(r"[A-Za-z0-9][A-Za-z0-9+#./-]*", text)
    word_count = len(words)
    lines = _meaningful_lines(text)
    email = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", text)
    phone = re.search(r"(?<!\d)(?:\+?\d[\d\s().-]{8,}\d)(?!\d)", text)
    linkedin = re.search(r"linkedin\.com/[A-Za-z0-9/_-]+", text, re.I)
    dates = re.findall(r"\b(?:(?:19|20)\d{2})\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:19|20)\d{2}\b", text, re.I)
    bullet_lines = len(re.findall(r"(?m)^\s*(?:[-*\u2022\u25cf\u25aa]|\d+[.)])\s+\S", text))
    quantified_lines = [line for line in lines if re.search(r"\b\d+(?:\.\d+)?\s*(?:%|percent|x|k|m|million|users|clients|projects|hours|days|months|years)?\b", line) and len(line) > 12]
    keyword_raw = str(options.get("keywords") or "")
    keywords = [item.strip() for item in re.split(r"[,;\n]+", keyword_raw) if item.strip()]
    keyword_results = []
    for keyword in keywords:
        found = bool(re.search(r"(?<![A-Za-z0-9])" + re.escape(keyword) + r"(?![A-Za-z0-9])", text, re.I))
        keyword_results.append({"keyword": keyword, "found": found})
    found_keywords = sum(1 for item in keyword_results if item["found"])
    checks = []

    def check(ident, label, status, weight, detail):
        checks.append({"id": ident, "label": label, "status": status, "weight": weight, "detail": detail})

    check("extractable_text", "Extractable text", "pass" if word_count >= 80 else "fail", 14, f"{word_count} words were extracted with {extractor}." if word_count >= 80 else "Very little text could be extracted; ATS parsers may see an empty resume.")
    check("email", "Email address", "pass" if email else "fail", 10, f"Found {email.group(0)}." if email else "No email address was detected in the resume text.")
    check("phone", "Phone number", "pass" if phone else "warn", 8, "A phone number was detected." if phone else "No phone number was detected.")
    check("linkedin", "LinkedIn or portfolio", "pass" if linkedin else "warn", 4, f"Found {linkedin.group(0)}." if linkedin else "No LinkedIn URL was detected (optional for many roles).")
    sections_found = {name: bool(re.search(pattern, lowered)) for name, pattern in ATS_SECTIONS.items()}
    missing_sections = [name for name, found in sections_found.items() if not found]
    check("sections", "Standard section headings", "pass" if not missing_sections else "warn", 12, "Experience, education, skills and summary headings were detected." if not missing_sections else f"Missing standard heading(s): {', '.join(missing_sections)}. ATS parsers rely on conventional headings.")
    check("dates", "Dated experience and education", "pass" if len(dates) >= 2 else "warn", 8, f"{len(dates)} year/date references detected." if len(dates) >= 2 else "Few dated entries were detected. Add start and end years to roles and education.")
    check("bullets", "Bullet-point achievements", "pass" if bullet_lines >= 3 else "warn", 8, f"{bullet_lines} bullet line(s) detected." if bullet_lines >= 3 else "Few bullet lines were detected; use bullets for achievements and responsibilities.")
    check("quantified", "Quantified impact", "pass" if len(quantified_lines) >= 2 else "warn", 8, f"{len(quantified_lines)} line(s) include measurable numbers." if len(quantified_lines) >= 2 else "Add measurable outcomes (percentages, counts, revenue, time saved).")
    check("length", "Resume length", "pass" if 250 <= word_count <= 1100 and page_count <= 3 else "warn", 8, f"{word_count} words across about {page_count} page(s)." if 250 <= word_count <= 1100 and page_count <= 3 else f"{word_count} words across about {page_count} page(s). Aim for 1-2 pages (roughly 350-900 words) unless senior academic/CV conventions apply.")
    check("tables", "Simple layout without tables", "pass" if not has_tables else "warn", 4, "No tables were detected." if not has_tables else "Tables were detected. Some ATS parsers scramble table cells; prefer single-column text.")
    check("images", "No critical text trapped in images", "pass" if not has_images else "warn", 4, "No embedded images were detected." if not has_images else "Images were detected. Verify no contact details or skills exist only inside graphics.")
    if keywords:
        ratio = found_keywords / max(1, len(keywords))
        status = "pass" if ratio >= 0.7 else "warn" if ratio >= 0.4 else "fail"
        check("keywords", "Job keyword coverage", status, 20, f"{found_keywords} of {len(keywords)} target keywords appear in the resume text. Missing: {', '.join(item['keyword'] for item in keyword_results if not item['found']) or 'none'}.")
    else:
        check("keywords", "Job keyword coverage", "warn", 20, "No target keywords were provided. Add the job posting's key skills in the options panel for a coverage check.")
    total_weight = sum(item["weight"] for item in checks) or 1
    earned = sum(item["weight"] for item in checks if item["status"] == "pass")
    partial = sum(item["weight"] * 0.5 for item in checks if item["status"] == "warn")
    score = int(round(100 * (earned + partial) / total_weight))
    target_role = str(options.get("target_role") or "").strip()
    report = {
        "file": Path(source).name, "extractor": extractor, "target_role": target_role,
        "word_count": word_count, "page_count": page_count, "score": score,
        "contact": {"email": email.group(0) if email else "", "phone": bool(phone), "linkedin": linkedin.group(0) if linkedin else ""},
        "sections": sections_found, "bullet_lines": bullet_lines, "dated_mentions": len(dates),
        "tables": has_tables, "images": has_images, "keywords": keyword_results,
        "checks": checks, "checked_at": datetime.now(timezone.utc).isoformat(),
    }
    _progress(progress, 66, "Building ATS report")
    report_json = out / "ats-report.json"
    report_json.write_text(json.dumps(report, indent=2), encoding="utf-8")
    summary_target = out / "ats-report.pdf"
    lines = [
        f"File: {report['file']}  |  Target role: {target_role or 'not specified'}",
        f"ATS readiness score: {score}/100  |  Words: {word_count}  |  Approx. pages: {page_count}",
        "", "# Checks",
    ]
    for item in checks:
        lines.append(f"[{item['status'].upper()}] {item['label']} ({item['weight']} pts) - {item['detail']}")
    if keyword_results:
        lines += ["", "# Keywords"]
        lines.extend(f"{'FOUND' if item['found'] else 'MISSING'}: {item['keyword']}" for item in keyword_results)
    _summary_pdf(summary_target, "Resume ATS report", lines)
    archive_path = out / f"{_stem(source)}-ats-report.zip"
    with zipfile.ZipFile(archive_path, "w", zipfile.ZIP_DEFLATED) as archive:
        _zip_write(archive, "ats-report.json", report_json)
        _zip_write(archive, "ats-report.pdf", summary_target)
    _progress(progress, 94, "Packaged ATS report")
    return str(archive_path), archive_path.name


# ---------------------------------------------------------------------------
# 7. Contract Diff Ledger
# ---------------------------------------------------------------------------

HEADING_RE = re.compile(
    r"(?m)^\s*((?:\d+(?:\.\d+){0,4})[.)]?|[IVXLC]+[.)]|Article\s+[IVXLC\d]+|Section\s+\d+(?:\.\d+)*|Clause\s+\d+(?:\.\d+)*)\s+([^\n]{2,140})"
)


def _contract_text_and_pages(path: str) -> tuple[list[tuple[int, str]], str]:
    extension = Path(path).suffix.lower()
    if extension == ".pdf":
        import pymupdf as fitz
        doc = fitz.open(path)
        try:
            pages = [(index + 1, page.get_text("text") or "") for index, page in enumerate(doc)]
        finally:
            doc.close()
        return pages, "PyMuPDF"
    if extension == ".docx":
        from docx import Document
        document = Document(path)
        text = "\n".join(paragraph.text for paragraph in document.paragraphs)
        # Estimate page numbers for DOCX using ~3500 characters per page.
        pages = []
        cursor = 0
        page_number = 1
        for chunk in text.split("\f"):
            pages.append((page_number, chunk))
            page_number += 1
        return pages or [(1, text)], "python-docx"
    raise ValueError("Contract Diff Ledger accepts PDF or DOCX files.")


def _split_clauses(pages: list[tuple[int, str]]) -> list[dict]:
    clauses: list[dict] = []
    for page_number, text in pages:
        matches = list(HEADING_RE.finditer(text))
        if matches:
            preamble = text[:matches[0].start()].strip()
            if len(preamble) > 25:
                clauses.append({"heading": "Preamble", "text": preamble, "page": page_number})
            for index, match in enumerate(matches):
                start = match.start()
                end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
                body = text[start:end].strip()
                if len(body) >= 15:
                    clauses.append({"heading": re.sub(r"\s+", " ", match.group(0)).strip()[:120], "text": body, "page": page_number})
        else:
            blocks = [block.strip() for block in re.split(r"\n\s*\n+", text) if block.strip()]
            if len(blocks) <= 1:
                blocks = [line.strip() for line in text.splitlines() if len(line.strip()) > 20]
            for block in blocks:
                if len(block) >= 15:
                    clauses.append({"heading": block.splitlines()[0][:90], "text": block, "page": page_number})
    if not clauses:
        joined = "\n".join(text for _, text in pages).strip()
        if joined:
            clauses.append({"heading": "Whole document", "text": joined, "page": 1})
    return clauses


def _normalise_clause(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", str(text).lower())).strip()


def _visual_page_diff(old_pdf: str, new_pdf: str, out_dir: Path) -> list[dict]:
    import pymupdf as fitz
    from PIL import Image, ImageChops, ImageOps, ImageStat

    rows = []
    old_doc = fitz.open(old_pdf)
    new_doc = fitz.open(new_pdf)
    try:
        count = max(old_doc.page_count, new_doc.page_count)
        for index in range(count):
            old_image = new_image = None
            if index < old_doc.page_count:
                pix = old_doc.load_page(index).get_pixmap(dpi=72, alpha=False, colorspace=fitz.csGRAY)
                old_image = Image.frombytes("L", (pix.width, pix.height), pix.samples)
            if index < new_doc.page_count:
                pix = new_doc.load_page(index).get_pixmap(dpi=72, alpha=False, colorspace=fitz.csGRAY)
                new_image = Image.frombytes("L", (pix.width, pix.height), pix.samples)
            changed = 100.0
            status = "page-added"
            if old_image is not None and new_image is not None:
                size = (max(old_image.width, new_image.width), max(old_image.height, new_image.height))
                a = ImageOps.pad(old_image, size, color=255)
                b = ImageOps.pad(new_image, size, color=255)
                diff = ImageChops.difference(a, b)
                threshold = diff.point(lambda value: 255 if value > 28 else 0)
                changed_count = threshold.histogram()[-1]
                changed = round(100.0 * changed_count / max(1, size[0] * size[1]), 2)
                status = "changed" if changed > 0.05 else "unchanged"
            elif old_image is None:
                status = "page-added"
            elif new_image is None:
                status = "page-removed"
            rows.append({"page": index + 1, "changed_pixels_percent": changed, "status": status})
    finally:
        old_doc.close()
        new_doc.close()
    return rows


def run_contract_diff(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    if len(inputs) < 2:
        raise ValueError("Contract Diff Ledger needs two files: the older version first and the newer version second.")
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    old_path, new_path = inputs[0], inputs[1]
    sensitivity = str(options.get("sensitivity") or "balanced")
    threshold = {"strict": 0.96, "balanced": 0.68, "loose": 0.42}.get(sensitivity, 0.68)
    include_visual = str(options.get("include_visual") or "0") == "1"
    reviewer = str(options.get("reviewer") or "")
    _progress(progress, 12, "Extracting clauses from both versions")
    old_pages, old_engine = _contract_text_and_pages(old_path)
    new_pages, new_engine = _contract_text_and_pages(new_path)
    old_clauses = _split_clauses(old_pages)
    new_clauses = _split_clauses(new_pages)
    old_norm = [_normalise_clause(item["text"]) for item in old_clauses]
    new_norm = [_normalise_clause(item["text"]) for item in new_clauses]
    matches: dict[int, tuple[int, float]] = {}
    used_new: set[int] = set()
    for old_index, old_text in enumerate(old_norm):
        _check(cancel)
        best_index = None
        best_ratio = 0.0
        for new_index, new_text in enumerate(new_norm):
            if new_index in used_new:
                continue
            ratio = 1.0 if old_text == new_text else difflib.SequenceMatcher(None, old_text, new_text).ratio()
            if ratio > best_ratio:
                best_ratio, best_index = ratio, new_index
        if best_index is not None and best_ratio >= threshold:
            matches[old_index] = (best_index, best_ratio)
            used_new.add(best_index)
        _progress(progress, 18 + int(40 * (old_index + 1) / max(1, len(old_clauses))), f"Matched clause {old_index + 1} of {len(old_clauses)}")
    ledger_rows = []
    change_number = 0

    def add_row(change_type: str, old_item, new_item, similarity: float | None, note: str = ""):
        nonlocal change_number
        change_number += 1
        ledger_rows.append({
            "id": f"CHG-{change_number:04d}", "type": change_type,
            "heading": (new_item or old_item or {}).get("heading", ""),
            "old": (old_item or {}).get("text", ""), "new": (new_item or {}).get("text", ""),
            "similarity": None if similarity is None else round(similarity * 100, 1),
            "old_page": (old_item or {}).get("page", ""), "new_page": (new_item or {}).get("page", ""),
            "reviewer": reviewer, "note": note,
        })

    for old_index, old_item in enumerate(old_clauses):
        if old_index in matches:
            new_index, ratio = matches[old_index]
            new_item = new_clauses[new_index]
            if old_norm[old_index] == new_norm[new_index]:
                add_row("unchanged", old_item, new_item, ratio)
            else:
                add_row("modified", old_item, new_item, ratio)
        else:
            add_row("removed", old_item, None, None, "Clause is present only in the older version.")
    for new_index, new_item in enumerate(new_clauses):
        if new_index not in used_new:
            add_row("added", None, new_item, None, "Clause is present only in the newer version.")
    order = {"removed": 0, "added": 1, "modified": 2, "unchanged": 3}
    ledger_rows.sort(key=lambda row: (order.get(row["type"], 9), row["old_page"] or 9999, row["new_page"] or 9999))
    for index, row in enumerate(ledger_rows, start=1):
        row["id"] = f"CHG-{index:04d}"

    _progress(progress, 68, "Writing Excel ledger")
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Ledger"
    headers = ["Change ID", "Change Type", "Clause", "Old Version", "New Version", "Similarity %", "Old Page", "New Page", "Reviewer", "Reviewed?", "Reviewer Notes"]
    header_fill = PatternFill("solid", fgColor="111827")
    header_font = Font(color="FFFFFF", bold=True, size=11)
    thin = Side(style="thin", color="D1D5DB")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    type_fills = {
        "added": PatternFill("solid", fgColor="DCFCE7"),
        "removed": PatternFill("solid", fgColor="FEE2E2"),
        "modified": PatternFill("solid", fgColor="FEF3C7"),
        "unchanged": PatternFill("solid", fgColor="F3F4F6"),
    }
    sheet.append(headers)
    for cell in sheet[1]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
    for row in ledger_rows:
        sheet.append([
            row["id"], row["type"].title(), row["heading"], row["old"], row["new"],
            row["similarity"] if row["similarity"] is not None else "",
            row["old_page"], row["new_page"], row["reviewer"], "", row["note"],
        ])
        row_index = sheet.max_row
        for column in range(1, len(headers) + 1):
            cell = sheet.cell(row=row_index, column=column)
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            cell.border = border
        sheet.cell(row=row_index, column=2).fill = type_fills.get(row["type"], type_fills["unchanged"])
    widths = [12, 13, 28, 52, 52, 12, 10, 10, 16, 12, 34]
    for index, width in enumerate(widths, start=1):
        sheet.column_dimensions[get_column_letter(index)].width = width
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = f"A1:K{max(1, sheet.max_row)}"
    visual_rows = []
    if include_visual and old_path.lower().endswith(".pdf") and new_path.lower().endswith(".pdf"):
        _progress(progress, 78, "Rendering visual page comparison")
        visual_rows = _visual_page_diff(old_path, new_path, Path(out_dir))
        visual_sheet = workbook.create_sheet("Visual Diff")
        visual_headers = ["Page", "Changed Pixels %", "Status"]
        visual_sheet.append(visual_headers)
        for cell in visual_sheet[1]:
            cell.fill = header_fill
            cell.font = header_font
            cell.border = border
        for item in visual_rows:
            visual_sheet.append([item["page"], item["changed_pixels_percent"], item["status"]])
        visual_sheet.column_dimensions["A"].width = 10
        visual_sheet.column_dimensions["B"].width = 18
        visual_sheet.column_dimensions["C"].width = 16
        visual_sheet.freeze_panes = "A2"
    summary = workbook.create_sheet("Summary")
    summary_rows = [
        ("Old version", Path(old_path).name, old_engine),
        ("New version", Path(new_path).name, new_engine),
        ("Matching sensitivity", sensitivity, f"threshold {threshold}"),
        ("Reviewer", reviewer or "Not assigned", ""),
        ("Total changes", len(ledger_rows), ""),
        ("Added clauses", sum(1 for row in ledger_rows if row["type"] == "added"), ""),
        ("Removed clauses", sum(1 for row in ledger_rows if row["type"] == "removed"), ""),
        ("Modified clauses", sum(1 for row in ledger_rows if row["type"] == "modified"), ""),
        ("Unchanged clauses", sum(1 for row in ledger_rows if row["type"] == "unchanged"), ""),
        ("Generated", datetime.now(timezone.utc).isoformat(), "File to PDF Contract Diff Ledger"),
    ]
    for row in summary_rows:
        summary.append(list(row))
    summary.column_dimensions["A"].width = 26
    summary.column_dimensions["B"].width = 46
    summary.column_dimensions["C"].width = 34

    target = Path(out_dir) / f"{_stem(old_path)}-contract-ledger.xlsx"
    workbook.save(str(target))
    _progress(progress, 94, "Contract ledger ready")
    return str(target), target.name


# ---------------------------------------------------------------------------
# Dispatch
# ---------------------------------------------------------------------------


def _safe_json_loads(raw, default):
    try:
        import json as _json
        value = _json.loads(raw) if isinstance(raw, str) else raw
        return value if value is not None else default
    except Exception:
        return default


def _norm_hex_color(value: str, fallback=(1.0, 0.92, 0.45)):
    try:
        v = str(value or "").strip().lstrip("#")
        if len(v) == 6:
            r = int(v[0:2], 16) / 255.0
            g = int(v[2:4], 16) / 255.0
            b = int(v[4:6], 16) / 255.0
            return (r, g, b)
    except Exception:
        pass
    return fallback


def clamp01(v):
    try:
        return max(0.0, min(1.0, float(v)))
    except Exception:
        return 0.0


def human_size(size: int) -> str:
    size = float(size or 0)
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024 or unit == "GB":
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} GB"


def run_pdf_link_check(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    import pymupdf as fitz
    import httpx
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill

    _check(cancel)
    _progress(progress, 5, "Reading PDF links")
    src = inputs[0]
    timeout = max(2, min(20, int(options.get("timeout") or 8)))
    check_external = str(options.get("check_external") or "1") == "1"
    broken_only = str(options.get("broken_only") or "0") == "1"
    replacements: dict[str, str] = {}
    replacements_raw = str(options.get("replacements_json") or "").strip()
    if replacements_raw:
        try:
            parsed_replacements = json.loads(replacements_raw)
            if isinstance(parsed_replacements, list):
                for item in parsed_replacements:
                    if isinstance(item, dict) and item.get("from") and item.get("to"):
                        replacements[str(item["from"])] = str(item["to"])
            elif isinstance(parsed_replacements, dict):
                replacements.update(
                    {str(k): str(v) for k, v in parsed_replacements.items() if k and v}
                )
        except Exception:
            replacements = {}

    doc = fitz.open(src)
    rows = []
    try:
        total = max(1, doc.page_count)
        for page_index in range(doc.page_count):
            _check(cancel)
            page = doc.load_page(page_index)
            for link in page.get_links() or []:
                uri = (link.get("uri") or "").strip()
                kind = "external" if uri else ("internal" if link.get("kind") == fitz.LINK_GOTO else "other")
                target = uri or (f"page={int(link.get('page', -1)) + 1}" if link.get("page") is not None else "internal")
                rows.append({
                    "page": page_index + 1,
                    "kind": kind,
                    "target": target,
                    "status": "not-checked",
                    "final_url": "",
                    "note": "",
                    "rect": [round(float(x), 2) for x in (link.get("from") or fitz.Rect(0,0,0,0))],
                })
            _progress(progress, 5 + int((page_index + 1) / total * 35), f"Scanned page {page_index + 1}/{doc.page_count}")
    finally:
        pass

    # de-dup by (page,target,kind)
    seen = set()
    deduped = []
    for row in rows:
        key = (row["page"], row["kind"], row["target"], tuple(row["rect"]))
        if key in seen:
            continue
        seen.add(key)
        deduped.append(row)
    rows = deduped

    if check_external:
        _progress(progress, 45, "Testing external links")
        cache = {}
        client = httpx.Client(follow_redirects=True, timeout=timeout, headers={"User-Agent": "Fileora-Link-Checker/1.0"})
        try:
            external = [r for r in rows if r["kind"] == "external" and r["target"].startswith(("http://", "https://"))]
            for i, row in enumerate(external, 1):
                _check(cancel)
                url = row["target"]
                if url in cache:
                    row.update(cache[url])
                else:
                    result = {"status": "error", "final_url": "", "note": ""}
                    try:
                        resp = client.head(url)
                        code = resp.status_code
                        if code >= 400 or code == 405:
                            resp = client.get(url)
                            code = resp.status_code
                        result["status"] = str(code)
                        result["final_url"] = str(resp.url)
                        if str(resp.url) != url:
                            result["note"] = "redirected"
                        elif code >= 400:
                            result["note"] = "broken"
                        else:
                            result["note"] = "ok"
                    except Exception as e:
                        result["status"] = "error"
                        result["note"] = str(e)[:120]
                    cache[url] = result
                    row.update(result)
                _progress(progress, 45 + int(i / max(1, len(external)) * 35), f"Checked {i}/{len(external)} links")
        finally:
            client.close()

    # Apply a safe fix: if an http link redirects to https (same host) we can rewrite it in the PDF.
    fixed_count = 0
    if check_external:
        _progress(progress, 82, "Applying safe HTTPS fixes")
        try:
            for page_index in range(doc.page_count):
                page = doc.load_page(page_index)
                for link in page.get_links() or []:
                    uri = (link.get("uri") or "").strip()
                    if not uri.startswith("http://"):
                        continue
                    match = next((r for r in rows if r["page"] == page_index + 1 and r["target"] == uri), None)
                    final = (match or {}).get("final_url") or ""
                    if final.startswith("https://"):
                        # only rewrite when destination is https
                        new_link = dict(link)
                        new_link["uri"] = final
                        try:
                            page.delete_link(link)
                            page.insert_link(new_link)
                            fixed_count += 1
                        except Exception:
                            pass
        except Exception:
            pass

    replacement_count = 0
    if replacements:
        _progress(progress, 84, "Applying URL replacements")
        try:
            for page_index in range(doc.page_count):
                page = doc.load_page(page_index)
                for link in page.get_links() or []:
                    uri = (link.get("uri") or "").strip()
                    replacement = replacements.get(uri)
                    if not replacement:
                        continue
                    new_link = dict(link)
                    new_link["uri"] = replacement
                    try:
                        page.delete_link(link)
                        page.insert_link(new_link)
                        replacement_count += 1
                        for row in rows:
                            if row["page"] == page_index + 1 and row["target"] == uri:
                                row["final_url"] = replacement
                                row["note"] = "replaced"
                    except Exception:
                        pass
        except Exception:
            pass

    report_rows = rows
    if broken_only:
        report_rows = [r for r in rows if str(r.get("status")) not in {"200", "not-checked"} or r.get("note") not in {"", "ok"}]

    _progress(progress, 90, "Writing link report")
    wb = Workbook()
    ws = wb.active
    ws.title = "Links"
    headers = ["Page", "Kind", "Target", "Status", "Final URL", "Note", "Rect"]
    ws.append(headers)
    for cell in ws[1]:
        cell.font = Font(bold=True)
        cell.fill = PatternFill("solid", fgColor="EEF3FF")
    for row in report_rows:
        ws.append([row["page"], row["kind"], row["target"], row["status"], row["final_url"], row["note"], str(row["rect"])])
    ws.freeze_panes = "A2"
    ws.column_dimensions["C"].width = 60
    ws.column_dimensions["E"].width = 60
    ws.column_dimensions["F"].width = 28

    summary = wb.create_sheet("Summary")
    summary.append(["File", os.path.basename(src)])
    summary.append(["Pages", doc.page_count])
    summary.append(["Links found", len(rows)])
    summary.append(["External links", len([r for r in rows if r["kind"] == "external"])])
    summary.append(["Broken/error", len([r for r in rows if str(r.get("status")) not in {"200", "not-checked"} and r["kind"] == "external"])])
    summary.append(["HTTPS auto-fixes applied", fixed_count])
    summary.append(["URL replacements applied", replacement_count])

    name = f"{_stem(src)}-link-report.xlsx"
    out = os.path.join(out_dir, name)
    wb.save(out)

    # if fixes were applied, also save a patched PDF next to it in a zip? easier return xlsx only.
    # But we promised "fix" - so when fixes exist, return a zip containing patched PDF + report.
    if fixed_count > 0 or replacement_count > 0:
        fixed_pdf = os.path.join(out_dir, f"{_stem(src)}-links-fixed.pdf")
        doc.save(fixed_pdf, garbage=4, deflate=True)
        doc.close()
        zip_name = f"{_stem(src)}-link-check.zip"
        zip_path = os.path.join(out_dir, zip_name)
        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.write(out, arcname=name)
            zf.write(fixed_pdf, arcname=os.path.basename(fixed_pdf))
        _progress(progress, 100, "Link check complete")
        return zip_path, zip_name

    doc.close()
    _progress(progress, 100, "Link check complete")
    return out, name


def run_pdf_reader_notes(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    import pymupdf as fitz
    from docx import Document as DocxDocument

    _check(cancel)
    _progress(progress, 5, "Loading notes")
    src = inputs[0]
    notes = _safe_json_loads(options.get("notes_json") or "[]", [])
    export_format = str(options.get("export_format") or "annotated_pdf")
    if not isinstance(notes, list):
        notes = []

    normalized = []
    for n in notes:
        if not isinstance(n, dict):
            continue
        normalized.append({
            "page": max(1, int(n.get("page") or 1)),
            "text": str(n.get("text") or "").strip(),
            "quote": str(n.get("quote") or "").strip(),
            "color": str(n.get("color") or "#FDE68A"),
            "at": str(n.get("at") or ""),
            "x": float(n.get("x") or 0.1),
            "y": float(n.get("y") or 0.1),
            "w": float(n.get("w") or 0.3),
            "h": float(n.get("h") or 0.03),
        })
    notes = [n for n in normalized if n["text"] or n["quote"]]

    if export_format == "markdown":
        _progress(progress, 60, "Writing Markdown notes")
        lines = [f"# Notes for {os.path.basename(src)}", ""]
        for i, n in enumerate(notes, 1):
            lines.append(f"## Note {i} (page {n['page']})")
            if n.get("at"): lines.append(f"- Time: {n['at']}")
            if n.get("quote"): lines.append(f"- Highlight: {n['quote']}")
            if n.get("text"): lines.append(f"- Note: {n['text']}")
            lines.append("")
        if not notes:
            lines.append("_No notes yet._")
        name = f"{_stem(src)}-notes.md"
        out = os.path.join(out_dir, name)
        Path(out).write_text("\n".join(lines), encoding="utf-8")
        _progress(progress, 100, "Notes exported")
        return out, name

    if export_format == "docx":
        _progress(progress, 60, "Writing Word notes")
        docx = DocxDocument()
        docx.add_heading(f"Notes for {os.path.basename(src)}", 0)
        if not notes:
            docx.add_paragraph("No notes yet.")
        for i, n in enumerate(notes, 1):
            docx.add_heading(f"Note {i} — page {n['page']}", level=2)
            if n.get("at"): docx.add_paragraph(f"Time: {n['at']}")
            if n.get("quote"): docx.add_paragraph(f"Highlight: {n['quote']}")
            if n.get("text"): docx.add_paragraph(f"Note: {n['text']}")
        name = f"{_stem(src)}-notes.docx"
        out = os.path.join(out_dir, name)
        docx.save(out)
        _progress(progress, 100, "Notes exported")
        return out, name

    # Annotated PDF
    _progress(progress, 30, "Stamping annotations")
    doc = fitz.open(src)
    try:
        for i, n in enumerate(notes, 1):
            _check(cancel)
            page_no = min(max(1, n["page"]), max(1, doc.page_count))
            page = doc.load_page(page_no - 1)
            rect = page.rect
            # highlight rectangle in normalized coordinates
            x0 = rect.x0 + clamp01(n["x"]) * rect.width
            y0 = rect.y0 + clamp01(n["y"]) * rect.height
            x1 = x0 + max(24, clamp01(n["w"]) * rect.width)
            y1 = y0 + max(12, clamp01(n["h"]) * rect.height)
            annot_rect = fitz.Rect(x0, y0, min(rect.x1 - 6, x1), min(rect.y1 - 6, y1))
            color = _norm_hex_color(n.get("color"), (1.0, 0.92, 0.45))
            try:
                highlight = page.add_highlight_annot(annot_rect)
                highlight.set_colors(stroke=color)
                info = (n.get("text") or n.get("quote") or "Note").strip()
                highlight.set_info(content=info, title="Fileora Note")
                highlight.update()
            except Exception:
                pass
            if n.get("text"):
                margin = fitz.Rect(rect.x1 - 170, max(rect.y0 + 20, y0), rect.x1 - 12, min(rect.y1 - 20, y0 + 70))
                try:
                    page.add_freetext_annot(margin, n["text"][:300], fontsize=8, fontname="helv", color=(0.1,0.1,0.15), fill_color=(1,1,0.94))
                except Exception:
                    pass
            _progress(progress, 30 + int(i / max(1, len(notes)) * 60), f"Added note {i}/{len(notes)}")
        name = f"{_stem(src)}-annotated.pdf"
        out = os.path.join(out_dir, name)
        doc.save(out, garbage=4, deflate=True)
    finally:
        doc.close()
    _progress(progress, 100, "Annotated PDF ready")
    return out, name


def run_create_pdf_form(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    import pymupdf as fitz
    _check(cancel)
    _progress(progress, 5, "Preparing form builder")
    src = inputs[0] if inputs else None
    page_size = str(options.get("page_size") or "A4")
    fields = _safe_json_loads(options.get("fields_json") or "[]", [])
    if not isinstance(fields, list):
        fields = []

    if src:
        doc = fitz.open(src)
    else:
        doc = fitz.open()
        w, h = (595.28, 841.89) if page_size.lower() == "a4" else (612.0, 792.0)
        doc.new_page(width=w, height=h)
    try:
        if doc.page_count == 0:
            w, h = (595.28, 841.89) if page_size.lower() == "a4" else (612.0, 792.0)
            doc.new_page(width=w, height=h)

        for idx, f in enumerate(fields, 1):
            _check(cancel)
            if not isinstance(f, dict):
                continue
            page_no = min(max(1, int(f.get("page") or 1)), doc.page_count)
            page = doc.load_page(page_no - 1)
            rect = page.rect
            # coordinates provided as normalized [x,y,w,h] (0..1), fallback to stacking
            x = float(f.get("x") if f.get("x") is not None else 0.1)
            y = float(f.get("y") if f.get("y") is not None else (0.1 + (idx - 1) * 0.06))
            w = float(f.get("w") if f.get("w") is not None else 0.35)
            h = float(f.get("h") if f.get("h") is not None else 0.04)
            if max(x, y, w, h) > 1.5:  # treat as points
                box = fitz.Rect(x, y, x + w, y + h)
            else:
                box = fitz.Rect(rect.x0 + clamp01(x) * rect.width, rect.y0 + clamp01(y) * rect.height,
                                rect.x0 + clamp01(x + w) * rect.width, rect.y0 + clamp01(y + h) * rect.height)
            box = box & rect
            if box.is_empty or box.width < 10 or box.height < 8:
                continue
            field_type = str(f.get("type") or "text").lower()
            name = str(f.get("name") or f.get("id") or f"field_{idx}").strip() or f"field_{idx}"
            label = str(f.get("label") or name)
            required = bool(f.get("required"))
            value = str(f.get("value") or "")
            flags = 2 if required else 0  # PDF_FIELD_REQUIRED = 2

            widget = fitz.Widget()
            widget.field_name = name
            widget.rect = box
            widget.field_flags = flags
            if field_type in {"text", "date", "multiline"}:
                widget.field_type = fitz.PDF_WIDGET_TYPE_TEXT
                widget.field_value = value
                widget.field_label = label
                if field_type == "multiline":
                    widget.field_flags |= 4096  # PDF field multiline flag
            elif field_type == "checkbox":
                widget.field_type = fitz.PDF_WIDGET_TYPE_CHECKBOX
                widget.field_value = "Yes" if str(value).lower() in {"1","true","yes","on"} else "Off"
            elif field_type == "radio":
                widget.field_type = fitz.PDF_WIDGET_TYPE_RADIOBUTTON
                widget.field_value = value or "Off"
                widget.field_flags |= 32768  # PDF field radio flag
            elif field_type == "dropdown":
                widget.field_type = fitz.PDF_WIDGET_TYPE_LISTBOX
                choices = f.get("choices") or f.get("options") or []
                if isinstance(choices, str):
                    choices = [c.strip() for c in choices.split(",") if c.strip()]
                if not isinstance(choices, list):
                    choices = []
                widget.choice_values = [str(c) for c in choices] or ["Option 1"]
                widget.field_value = value or (widget.choice_values[0] if widget.choice_values else "")
            elif field_type == "signature":
                widget.field_type = fitz.PDF_WIDGET_TYPE_SIGNATURE
            else:
                widget.field_type = fitz.PDF_WIDGET_TYPE_TEXT
                widget.field_value = value

            widget.border_color = (0.2, 0.35, 0.9)
            widget.fill_color = (0.97, 0.98, 1.0)
            widget.text_color = (0.05, 0.07, 0.12)
            try:
                page.add_widget(widget)
            except Exception:
                # fallback: draw a labeled box if widget creation fails
                page.draw_rect(box, color=(0.2,0.35,0.9), fill=(0.97,0.98,1.0), width=0.8)
                page.insert_text((box.x0 + 2, box.y0 + 10), label[:40], fontsize=8, color=(0.15,0.2,0.35))
            _progress(progress, 10 + int(idx / max(1, len(fields)) * 75), f"Added field {idx}/{len(fields)}")

        name = f"{_stem(src) if src else 'form'}-fillable.pdf"
        out = os.path.join(out_dir, name)
        doc.save(out, garbage=4, deflate=True)
    finally:
        doc.close()
    _progress(progress, 100, "Fillable form ready")
    return out, name


def run_pdf_portfolio(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    import pymupdf as fitz
    _check(cancel)
    _progress(progress, 5, "Building portfolio")
    title = str(options.get("portfolio_title") or "Fileora Portfolio").strip() or "Fileora Portfolio"
    note = str(options.get("cover_note") or "Bundled by Fileora").strip()
    password = str(options.get("password") or "")

    doc = fitz.open()
    try:
        # Cover page
        cover = doc.new_page(width=595.28, height=841.89)  # A4
        cover.insert_text((54, 90), title[:80], fontsize=28, fontname="helv", color=(0.07, 0.1, 0.2))
        cover.insert_text((54, 126), note[:120], fontsize=11, fontname="helv", color=(0.28, 0.33, 0.42))
        cover.insert_text((54, 160), f"Files included: {len(inputs)}", fontsize=11, fontname="helv", color=(0.15,0.2,0.35))
        y = 196
        cover.insert_text((54, y), "Contents", fontsize=13, fontname="helv", color=(0.1,0.14,0.28))
        y += 22
        for i, src in enumerate(inputs, 1):
            _check(cancel)
            name = os.path.basename(src)
            size = os.path.getsize(src) if os.path.exists(src) else 0
            line = f"{i}. {name} ({human_size(size)})"
            cover.insert_text((60, y), line[:100], fontsize=10, fontname="helv", color=(0.18,0.22,0.3))
            y += 18
            if y > 780 and i < len(inputs):
                cover = doc.new_page(width=595.28, height=841.89)
                y = 72

        # Embed attachments
        for i, src in enumerate(inputs, 1):
            _check(cancel)
            name = os.path.basename(src)
            data = Path(src).read_bytes()
            try:
                doc.embfile_add(name, data, filename=name, desc=f"Portfolio item {i}")
            except Exception:
                # fallback: append PDF pages if possible
                try:
                    if name.lower().endswith(".pdf"):
                        src_doc = fitz.open(src)
                        doc.insert_pdf(src_doc)
                        src_doc.close()
                except Exception:
                    pass
            _progress(progress, 10 + int(i / max(1, len(inputs)) * 75), f"Bundled {i}/{len(inputs)}")

        name = f"{_safe_slug(title, 'portfolio') or 'portfolio'}.pdf"
        out = os.path.join(out_dir, name)
        save_kw = {"garbage": 4, "deflate": True}
        if password:
            # PyMuPDF encrypt: permissions + owner/user password (AES-256 when available)
            perm = fitz.PDF_PERM_ACCESSIBILITY | fitz.PDF_PERM_PRINT | fitz.PDF_PERM_COPY
            save_kw.update({
                "encryption": fitz.PDF_ENCRYPT_AES_256 if hasattr(fitz, "PDF_ENCRYPT_AES_256") else fitz.PDF_ENCRYPT_AES_128,
                "owner_pw": password,
                "user_pw": password,
                "permissions": perm,
            })
        doc.save(out, **save_kw)
    finally:
        doc.close()
    _progress(progress, 100, "Portfolio ready")
    return out, name


def run_qr_verify_stamp(inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    import hashlib
    import qrcode
    import pymupdf as fitz

    _check(cancel)
    _progress(progress, 5, "Hashing document")
    src = inputs[0]
    data = Path(src).read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    base_url = str(options.get("base_url") or "https://www.filetopdf.in").rstrip("/")
    verify_url = f"{base_url}/verify/{digest}"
    label = str(options.get("stamp_label") or "Scan to verify").strip() or "Scan to verify"
    position = str(options.get("stamp_position") or "bottom-right")

    _progress(progress, 25, "Generating QR seal")
    qr_image = qrcode.make(verify_url)
    qr_buffer = io.BytesIO()
    qr_image.save(qr_buffer, format="PNG")
    png_bytes = qr_buffer.getvalue()

    _progress(progress, 50, "Stamping PDF")
    doc = fitz.open(src)
    try:
        for page_index in range(doc.page_count):
            _check(cancel)
            page = doc.load_page(page_index)
            rect = page.rect
            margin = 18
            stamp_w = 108
            stamp_h = 132
            if "left" in position:
                x0 = rect.x0 + margin
            else:
                x0 = rect.x1 - margin - stamp_w
            if "top" in position:
                y0 = rect.y0 + margin
            else:
                y0 = rect.y1 - margin - stamp_h
            stamp_rect = fitz.Rect(x0, y0, x0 + stamp_w, y0 + stamp_h)
            # white backing
            page.draw_rect(stamp_rect, color=(0.2,0.35,0.9), fill=(1,1,1), width=0.8)
            qr_rect = fitz.Rect(x0 + 9, y0 + 8, x0 + stamp_w - 9, y0 + 8 + (stamp_w - 18))
            page.insert_image(qr_rect, stream=png_bytes)
            page.insert_text((x0 + 8, y0 + stamp_h - 26), label[:28], fontsize=7.5, fontname="helv", color=(0.1,0.14,0.28))
            page.insert_text((x0 + 8, y0 + stamp_h - 14), f"SHA256 {digest[:16]}…", fontsize=5.8, fontname="helv", color=(0.35,0.4,0.5))
            if page_index == 0:
                # also add URI link annotation over QR
                try:
                    page.insert_link({"kind": fitz.LINK_URI, "from": qr_rect, "uri": verify_url})
                except Exception:
                    pass
            _progress(progress, 50 + int((page_index + 1) / max(1, doc.page_count) * 40), f"Stamped page {page_index + 1}/{doc.page_count}")

        # store hash in metadata subject for easy retrieval
        meta = doc.metadata or {}
        meta["subject"] = (str(meta.get("subject") or "").strip() + f" | Fileora-Verify-SHA256:{digest}").strip(" |")
        meta["keywords"] = (str(meta.get("keywords") or "").strip() + f",fileora-verify,{digest[:12]}").strip(",")
        doc.set_metadata(meta)

        name = f"{_stem(src)}-verified.pdf"
        out = os.path.join(out_dir, name)
        doc.save(out, garbage=4, deflate=True)
    finally:
        doc.close()
    _progress(progress, 100, "Verification stamp ready")
    return out, name


ENGINES = {
    "cmyk_preflight": run_cmyk_preflight,
    "cad_blueprint_pdf": run_cad_blueprint,
    "pdf_accessibility_audit": run_pdf_accessibility,
    "batch_auto_rename": run_batch_auto_rename,
    "einvoice_pdf_xml": run_einvoice,
    "resume_ats_check": run_resume_ats,
    "contract_diff_ledger": run_contract_diff,
    "pdf_link_check": run_pdf_link_check,
    "pdf_reader_notes": run_pdf_reader_notes,
    "create_pdf_form": run_create_pdf_form,
    "pdf_portfolio": run_pdf_portfolio,
    "qr_verify_stamp": run_qr_verify_stamp,
}


def run_studio_engine(operation: str, inputs: list[str], options: dict, out_dir: str, progress=None, cancel=None) -> tuple[str, str]:
    handler = ENGINES.get(operation)
    if handler is None:
        raise ValueError(f"No studio engine is implemented for {operation}.")
    return handler(inputs, options or {}, out_dir, progress, cancel)
