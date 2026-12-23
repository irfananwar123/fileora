"""Generate self-hosted sample files for the Fileora Studio demo buttons."""

from __future__ import annotations

import csv
from pathlib import Path

import fitz
import openpyxl
from docx import Document
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.util import Inches, Pt
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import ListFlowable, ListItem, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "fileora" / "static" / "samples"
OUT.mkdir(parents=True, exist_ok=True)


def make_pdf() -> None:
    path = OUT / "sample.pdf"
    doc = SimpleDocTemplate(str(path), pagesize=A4, rightMargin=22 * mm, leftMargin=22 * mm, topMargin=20 * mm, bottomMargin=20 * mm, title="Fileora Studio Sample Report", author="Fileora")
    styles = getSampleStyleSheet()
    title = ParagraphStyle("Title2", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=24, leading=29, spaceAfter=14)
    h2 = ParagraphStyle("H2x", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=14, leading=18, spaceBefore=14, spaceAfter=8)
    body = ParagraphStyle("Body2", parent=styles["BodyText"], fontName="Helvetica", fontSize=10.5, leading=15)
    story = [
        Paragraph("Quarterly Field Operations Report", title),
        Paragraph("Prepared for the leadership review · March 2026", body),
        Spacer(1, 8),
        Paragraph("Executive overview", h2),
        Paragraph("The field operations team completed the rollout across four regions ahead of schedule. Customer satisfaction improved by 12 percent, while average response time dropped from 48 hours to 19 hours. The largest gains came from the new intake workflow, which reduced manual triage and eliminated duplicate site visits.", body),
        Paragraph("Key performance figures", h2),
    ]
    table = Table([["Metric", "Q1", "Target"], ["Response time", "19 hours", "24 hours"], ["Satisfaction", "92%", "88%"], ["Completed visits", "1,480", "1,350"], ["Escalations", "34", "50"]], colWidths=[55 * mm, 45 * mm, 45 * mm])
    table.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 10),
        ("BACKGROUND", (0, 0), (-1, 0), "#ece4d4"),
        ("GRID", (0, 0), (-1, -1), 0.4, "#777777"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), ["#ffffff", "#f6f1e7"]),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    story += [table, Paragraph("Regional highlights", h2)]
    story.append(ListFlowable([
        ListItem(Paragraph("North: completed 410 installations and introduced a same-day follow-up call.", body)),
        ListItem(Paragraph("East: reduced repeat visits by 18 percent after introducing photo verification.", body)),
        ListItem(Paragraph("South: trained 26 technicians on the new safety checklist.", body)),
        ListItem(Paragraph("West: expanded weekend coverage to all metro branches.", body)),
    ], bulletType="bullet", start="circle"))
    story += [Paragraph("Action items", h2)]
    story.append(ListFlowable([
        ListItem(Paragraph("Owner: Maya Chen — finalize the regional training handbook before April 15.", body)),
        ListItem(Paragraph("Owner: Daniel Ortiz — audit the East region's repeat visits and report findings next week.", body)),
        ListItem(Paragraph("Owner: Priya Nair — confirm the budget for two additional weekend crews.", body)),
        ListItem(Paragraph("All regional leads must submit updated safety checklists by Friday.", body)),
    ], bulletType="bullet", start="circle"))
    story += [Paragraph("Outlook", h2)]
    story.append(Paragraph("Planning for the second quarter assumes steady demand and a continued focus on first-visit resolution. The team will prioritise training, tighter scheduling windows and proactive customer updates. Risk remains around supply lead times for replacement parts, which will be reviewed every two weeks.", body))
    doc.build(story)


def make_multipage_pdf() -> None:
    """Three copies of sample.pdf so split/extract demos have real pages to cut."""
    source = fitz.open(str(OUT / "sample.pdf"))
    output = fitz.open()
    try:
        for _ in range(3):
            output.insert_pdf(source)
        output.set_metadata({"title": "Fileora Studio Multi-page Sample", "author": "Fileora"})
        output.save(str(OUT / "sample-multipage.pdf"))
    finally:
        output.close()
        source.close()


def make_form_pdf() -> None:
    """One-page AcroForm sample for the form filler."""
    path = OUT / "sample-form.pdf"
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 64), "Fileora Studio - Vendor Onboarding Form", fontsize=16, fontname="hebo")
    page.insert_text((72, 84), "Fill the fields, flatten, done.", fontsize=9)

    def add_text(name: str, rect: tuple, label: str) -> None:
        page.insert_text((rect[0], rect[1] - 5), label, fontsize=8)
        widget = fitz.Widget()
        widget.field_name = name
        widget.field_type = fitz.PDF_WIDGET_TYPE_TEXT
        widget.rect = fitz.Rect(*rect)
        widget.field_value = ""
        page.add_widget(widget)

    add_text("Company name", (72, 120, 380, 148), "Company name")
    add_text("Contact email", (72, 176, 380, 204), "Contact email")
    add_text("Notes", (72, 232, 380, 300), "Notes")
    checkbox = fitz.Widget()
    checkbox.field_name = "Approved"
    checkbox.field_type = fitz.PDF_WIDGET_TYPE_CHECKBOX
    checkbox.rect = fitz.Rect(72, 320, 90, 338)
    checkbox.field_value = False
    page.add_widget(checkbox)
    page.insert_text((98, 333), "I approve this vendor", fontsize=9)
    doc.save(str(path))
    doc.close()


def make_scanned_pdf() -> None:
    path = OUT / "sample-scanned.pdf"
    images = []
    pages = [
        ("FIELD SERVICE NOTICE", "This scanned notice is supplied for the OCR demo.", "Work order 4821 must be completed before Friday.", "Technician: Jordan Lee · Region: North"),
        ("INSPECTION SUMMARY", "All safety checks passed during the site visit.", "Replace the filter cartridge and record the serial number.", "Next review date: 18 April 2026"),
    ]
    for idx, (heading, line1, line2, line3) in enumerate(pages):
        img = Image.new("RGB", (1200, 1550), "#f7f2e7")
        draw = ImageDraw.Draw(img)
        try:
            font_big = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 66)
            font_mid = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 46)
            font_small = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 34)
        except OSError:
            font_big = font_mid = font_small = ImageFont.load_default()
        draw.rectangle([70, 70, 1130, 1480], outline="#1b1b1b", width=4)
        draw.text((110, 130), "FILEORA STUDIO", font=font_small, fill="#3b5644")
        draw.text((110, 220), heading, font=font_big, fill="#111111")
        draw.line([110, 320, 1090, 320], fill="#111111", width=3)
        draw.text((110, 430), line1, font=font_mid, fill="#111111")
        draw.text((110, 540), line2, font=font_mid, fill="#111111")
        draw.text((110, 650), line3, font=font_mid, fill="#111111")
        draw.text((110, 840), f"Page {idx + 1} of 2", font=font_small, fill="#333333")
        draw.text((110, 980), "Reference: OCR-DEMO-2026", font=font_mid, fill="#111111")
        jpg = OUT / f"_scan_{idx}.jpg"
        img.save(jpg, quality=92)
        images.append(jpg)
    doc = fitz.open()
    for jpg in images:
        page = doc.new_page(width=612, height=792)
        page.insert_image(fitz.Rect(0, 0, 612, 792), filename=str(jpg))
    doc.save(str(path))
    doc.close()
    for jpg in images:
        jpg.unlink(missing_ok=True)


def make_images() -> None:
    for fmt, name, color in [("JPEG", "sample.jpg", "#2327d6"), ("PNG", "sample.png", "#3a5644"), ("WEBP", "sample.webp", "#e02e2e"), ("BMP", "sample.bmp", "#f5a822")]:
        img = Image.new("RGB", (1200, 800), "#ece4d4")
        draw = ImageDraw.Draw(img)
        try:
            font_big = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 76)
            font_small = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 36)
        except OSError:
            font_big = font_small = ImageFont.load_default()
        draw.rounded_rectangle([80, 90, 1120, 710], radius=56, fill=color)
        draw.rounded_rectangle([130, 150, 640, 650], radius=32, fill="#ffffff")
        draw.text((170, 220), "FILEORA", font=font_big, fill="#060606")
        draw.text((172, 330), "Sample image", font=font_small, fill="#060606")
        draw.text((172, 400), "Ready to convert", font=font_small, fill="#555555")
        draw.ellipse([760, 230, 1020, 490], fill="#ece4d4")
        draw.ellipse([830, 300, 950, 420], fill=color)
        draw.text((760, 540), "1200 × 800", font=font_small, fill="#ffffff")
        img.save(OUT / name, fmt)


def make_text_csv() -> None:
    (OUT / "sample.txt").write_text(
        "# Spring Product Brief\n\n"
        "Fileora helps teams handle documents without waiting on desktop software. "
        "Every tool runs directly in the browser and keeps files on the device.\n\n"
        "## Highlights\n\n"
        "- Instant PDF merging, splitting and compression.\n"
        "- Local document summaries with page citations.\n"
        "- Private image and Office conversions.\n"
        "- Playful helpers keep the workspace friendly.\n\n"
        "## Next steps\n\n"
        "The team should review the onboarding flow on Friday and prepare a launch note for customers.\n",
        encoding="utf-8",
    )
    with (OUT / "sample.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["Project", "Owner", "Status", "Hours"])
        writer.writerow(["Mascot crew", "Maya Chen", "Done", "18"])
        writer.writerow(["PDF engine", "Daniel Ortiz", "In progress", "26"])
        writer.writerow(["OCR workspace", "Priya Nair", "In progress", "21"])
        writer.writerow(["Launch page", "Jordan Lee", "Done", "12"])
        writer.writerow(["Privacy audit", "Sam Taylor", "Planned", "9"])


def make_docx() -> None:
    doc = Document()
    doc.add_heading("Fileora Studio Proposal", level=0)
    doc.add_paragraph("A short sample document for the DOCX conversion tools.")
    doc.add_heading("Scope", level=1)
    doc.add_paragraph("The project covers merging, splitting, compressing, converting and signing PDFs in the browser.")
    table = doc.add_table(rows=1, cols=3)
    table.style = "Table Grid"
    hdr = table.rows[0].cells
    hdr[0].text, hdr[1].text, hdr[2].text = "Workstream", "Owner", "Status"
    for row in [("Design system", "Maya Chen", "Ready"), ("PDF engine", "Daniel Ortiz", "Testing"), ("Launch", "Priya Nair", "Planned")]:
        cells = table.add_row().cells
        cells[0].text, cells[1].text, cells[2].text = row
    doc.add_heading("Next steps", level=1)
    doc.add_paragraph("Review the mobile layouts, validate the sample files and publish the release notes.")
    doc.save(str(OUT / "sample.docx"))


def make_pptx() -> None:
    prs = Presentation()
    slides = [
        ("Fileora Studio", ["Fast document tools", "Private browser processing", "Friendly helper crew"]),
        ("How it works", ["Drop a file anywhere", "Pick a dedicated workspace", "Download or chain another tool"]),
        ("Roadmap", ["Refine mascot animations", "Expand OCR languages", "Add team libraries"]),
    ]
    for title, bullets in slides:
        slide = prs.slides.add_slide(prs.slide_layouts[1])
        slide.shapes.title.text = title
        body = slide.placeholders[1].text_frame
        body.text = bullets[0]
        for bullet in bullets[1:]:
            para = body.add_paragraph()
            para.text = bullet
            para.level = 0
        for para in body.paragraphs:
            para.font.size = Pt(22)
    prs.save(str(OUT / "sample.pptx"))


def make_xlsx() -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Launch Plan"
    ws.append(["Task", "Owner", "Status", "Hours"])
    for row in [("Mascot crew", "Maya Chen", "Done", 18), ("PDF engine", "Daniel Ortiz", "In progress", 26), ("OCR", "Priya Nair", "In progress", 21), ("Launch page", "Jordan Lee", "Done", 12)]:
        ws.append(row)
    for col, width in {"A": 24, "B": 20, "C": 16, "D": 10}.items():
        ws.column_dimensions[col].width = width
    wb.save(str(OUT / "sample.xlsx"))


if __name__ == "__main__":
    make_pdf()
    make_multipage_pdf()
    make_form_pdf()
    make_scanned_pdf()
    make_images()
    make_text_csv()
    make_docx()
    make_pptx()
    make_xlsx()
    print("Studio samples written to", OUT)
    for file in sorted(OUT.iterdir()):
        print(file.name, file.stat().st_size)
