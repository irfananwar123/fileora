"""Regression tests for the advanced PDF operations added to Fileora.

Run with:
    python -m unittest discover -s tests -p "test_advanced_tools.py"

Each test builds real PDFs in a temporary directory and runs the server-side
converter, then inspects the produced file (page count, text, annotations,
zip contents, encryption or HTML markup).
"""

from __future__ import annotations

import io
import tempfile
import zipfile
from pathlib import Path
import unittest

import pymupdf as fitz
from openpyxl import load_workbook
from pypdf import PdfReader

from fileora.converters import convert
from fileora.tools import TOOL_MAP


def make_pdf(path: Path, pages: list[str]) -> Path:
    doc = fitz.open()
    for index, text in enumerate(pages, start=1):
        page = doc.new_page(width=595, height=842)
        page.insert_text((72, 110), text, fontsize=18)
        page.insert_text((72, 160 + index * 18), f"Page {index} body line", fontsize=11)
    doc.save(str(path))
    doc.close()
    return path


def make_form_pdf(path: Path) -> Path:
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    widget = fitz.Widget()
    widget.field_name = "full_name"
    widget.field_type = fitz.PDF_WIDGET_TYPE_TEXT
    widget.field_value = ""
    widget.rect = fitz.Rect(100, 200, 350, 230)
    page.add_widget(widget)
    doc.save(str(path))
    doc.close()
    return path


def make_rich_pdf(path: Path) -> Path:
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 110), "Private document", fontsize=18)
    page.add_text_annot(fitz.Rect(100, 300, 300, 330), "internal note")
    page.insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(100, 400, 300, 430), "uri": "https://example.com"})
    doc.embfile_add("note.txt", b"attachment body")
    doc.set_metadata({"title": "Private", "author": "Tester", "subject": "privacy"})
    doc.save(str(path))
    doc.close()
    return path


def run(tool_id: str, paths: list[Path], options: dict | None = None) -> tuple[Path, str]:
    tool = TOOL_MAP[tool_id]
    out_dir = Path(paths[0]).parent / "out"
    out_dir.mkdir(exist_ok=True)
    output, filename = convert(
        tool,
        [str(path) for path in paths],
        options or {},
        str(out_dir),
        lambda percent, message: None,
        lambda: False,
        [path.name for path in paths],
    )
    return Path(output), filename


class AdvancedToolTests(unittest.TestCase):
    def test_delete_pages(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "three.pdf", ["Alpha", "Beta", "Gamma"])
            out, name = run("delete-pages", [src], {"pages": "2"})
            doc = fitz.open(out)
            self.assertEqual(doc.page_count, 2)
            text = doc[0].get_text()
            self.assertIn("Alpha", text)
            self.assertNotIn("Beta", text)
            doc.close()

    def test_add_blank_pages_insert_before(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "two.pdf", ["Alpha", "Beta"])
            out, _ = run("add-blank-pages", [src], {"pages": "2", "size": "a4"})
            doc = fitz.open(out)
            self.assertEqual(doc.page_count, 3)
            self.assertIn("Alpha", doc[0].get_text())
            self.assertEqual(doc[1].get_text().strip(), "")
            self.assertIn("Beta", doc[2].get_text())
            doc.close()

    def test_add_blank_pages_append(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "two.pdf", ["Alpha", "Beta"])
            out, _ = run("add-blank-pages", [src], {"pages": "", "size": "letter"})
            doc = fitz.open(out)
            self.assertEqual(doc.page_count, 3)
            self.assertEqual(doc[2].get_text().strip(), "")
            doc.close()

    def test_reverse_pages(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "three.pdf", ["Alpha", "Beta", "Gamma"])
            out, _ = run("reverse-pages", [src])
            doc = fitz.open(out)
            self.assertEqual(doc.page_count, 3)
            self.assertIn("Gamma", doc[0].get_text())
            self.assertIn("Alpha", doc[2].get_text())
            doc.close()

    def test_split_odd_even(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "four.pdf", ["One", "Two", "Three", "Four"])
            out, name = run("split-odd-even", [src], {"mode": "odd"})
            self.assertTrue(name.endswith(".zip"))
            with zipfile.ZipFile(out) as archive:
                self.assertEqual(len(archive.namelist()), 1)
                data = archive.read(archive.namelist()[0])
            doc = fitz.open(stream=data, filetype="pdf")
            self.assertEqual(doc.page_count, 2)
            self.assertIn("One", doc[0].get_text())
            self.assertIn("Three", doc[1].get_text())
            doc.close()

    def test_add_text(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "one.pdf", ["Hello"])
            out, _ = run("add-text", [src], {"text": "DRAFT", "position": "bottom-center", "font_size": "14"})
            doc = fitz.open(out)
            self.assertIn("DRAFT", doc[0].get_text())
            doc.close()

    def test_annotate_pdf(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "one.pdf", ["Hello world"])
            out, _ = run("annotate-pdf", [src], {"text": "Hello", "annotation": "highlight"})
            doc = fitz.open(out)
            page = doc[0]
            annots = list(page.annots()) or []
            self.assertGreaterEqual(len(annots), 1)
            first = page.first_annot
            self.assertIsNotNone(first)
            self.assertEqual(first.type[0], fitz.PDF_ANNOT_HIGHLIGHT)
            doc.close()

    def test_bookmarks_pdf(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "three.pdf", ["Chapter One", "Chapter Two", "Chapter Three"])
            out, _ = run("bookmarks-pdf", [src], {"mode": "pages"})
            doc = fitz.open(out)
            toc = doc.get_toc()
            self.assertEqual(len(toc), 3)
            self.assertEqual(toc[0][2], 1)
            doc.close()

    def test_header_footer(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "three.pdf", ["One", "Two", "Three"])
            out, _ = run("header-footer", [src], {"text": "CONFIDENTIAL", "position": "footer", "page_numbers": "1"})
            doc = fitz.open(out)
            self.assertIn("CONFIDENTIAL", doc[1].get_text())
            self.assertIn("Page 2 of 3", doc[1].get_text())
            doc.close()

    def test_flatten_pdf(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "annotated.pdf"
            doc = fitz.open()
            page = doc.new_page()
            page.insert_text((72, 100), "Flatten me", fontsize=16)
            annot = page.add_text_annot(fitz.Point(120, 120), "note")
            annot.update()
            doc.save(str(src))
            doc.close()
            out, _ = run("flatten-pdf", [src])
            doc = fitz.open(out)
            self.assertEqual(list(doc[0].annots()) or [], [])
            self.assertIn("Flatten me", doc[0].get_text())
            doc.close()

    def test_pdf_to_html(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "two.pdf", ["First page text", "Second page text"])
            out, _ = run("pdf-to-html", [src])
            html = out.read_text(encoding="utf-8")
            self.assertIn("First page text", html)
            self.assertIn("Second page text", html)
            self.assertIn('class="pdf-page"', html)

    def test_pdf_to_epub(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "six.pdf", [f"Page {index}" for index in range(1, 7)])
            out, _ = run("pdf-to-epub", [src], {"chapter_size": "2", "title": "Test Book"})
            with zipfile.ZipFile(out) as archive:
                names = archive.namelist()
                self.assertIn("mimetype", names)
                self.assertIn("OEBPS/content.opf", names)
                chapters = [name for name in names if name.startswith("OEBPS/chapter-")]
                self.assertEqual(len(chapters), 3)
                self.assertIn("Test Book", archive.read("OEBPS/content.opf").decode("utf-8"))

    def test_pdf_to_social(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "two.pdf", ["Story one", "Story two"])
            out, name = run("pdf-to-social", [src], {"size": "story", "format": "jpg"})
            self.assertTrue(name.endswith(".zip"))
            with zipfile.ZipFile(out) as archive:
                files = [item for item in archive.namelist() if item.endswith(".jpg")]
                self.assertEqual(len(files), 2)
                from PIL import Image

                with Image.open(io.BytesIO(archive.read(files[0]))) as image:
                    self.assertEqual(image.size, (1080, 1920))

    def test_compare_pdf(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            original = make_pdf(Path(tmp) / "original.pdf", ["Same line", "Changed line"])
            revised = make_pdf(Path(tmp) / "revised.pdf", ["Same line", "New line"])
            out, _ = run("compare-pdf", [original, revised])
            html = out.read_text(encoding="utf-8")
            self.assertIn("PDF comparison", html)
            self.assertIn("New line", html)
            self.assertIn("Changed line", html)

    def test_extract_form_data_csv(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_form_pdf(Path(tmp) / "form.pdf")
            out, name = run("extract-form-data", [src], {"format": "csv"})
            self.assertTrue(name.endswith(".csv"))
            text = out.read_text(encoding="utf-8-sig")
            self.assertIn("full_name", text)

    def test_extract_form_data_xlsx(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_form_pdf(Path(tmp) / "form.pdf")
            out, _ = run("extract-form-data", [src], {"format": "xlsx", "sheet": "Answers"})
            workbook = load_workbook(out, read_only=True)
            self.assertEqual(workbook.sheetnames, ["Answers"])
            workbook.close()

    def test_permissions_pdf(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "locked.pdf", ["Secret"])
            out, _ = run("permissions-pdf", [src], {"user_password": "open123", "owner_password": "owner456", "allow_copy": "0"})
            doc = fitz.open(out)
            self.assertTrue(doc.needs_pass)
            self.assertNotEqual(doc.authenticate("open123"), 0)
            self.assertNotEqual(doc.authenticate("owner456"), 0)
            doc.close()
            reader = PdfReader(out)
            self.assertTrue(reader.is_encrypted)
            self.assertEqual(reader.decrypt("open123"), 1)
            self.assertEqual(reader.decrypt("owner456"), 2)

    def test_duplicate_pages(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "three.pdf", ["Alpha", "Beta", "Gamma"])
            out, _ = run("duplicate-pages", [src], {"pages": "2"})
            doc = fitz.open(out)
            self.assertEqual(doc.page_count, 4)
            texts = [doc[index].get_text() for index in range(4)]
            self.assertIn("Alpha", texts[0])
            self.assertIn("Beta", texts[1])
            self.assertIn("Beta", texts[2])
            self.assertIn("Gamma", texts[3])
            doc.close()

    def test_crop_pages_trim(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_pdf(Path(tmp) / "two.pdf", ["Left", "Right"])
            out, _ = run(
                "crop-pages",
                [src],
                {"pages": "1", "mode": "trim", "left_mm": "20", "top_mm": "20", "right_mm": "20", "bottom_mm": "20"},
            )
            doc = fitz.open(out)
            expected = 595 - 2 * 20 * 72 / 25.4
            self.assertAlmostEqual(doc[0].rect.width, expected, places=1)
            self.assertAlmostEqual(doc[0].mediabox.width, expected, places=1)
            self.assertAlmostEqual(doc[0].rect.height, 842 - 2 * 20 * 72 / 25.4, places=1)
            doc.close()

    def test_clean_pdf_removes_metadata_annots_links_and_attachments(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = make_rich_pdf(Path(tmp) / "rich.pdf")
            out, _ = run(
                "clean-pdf",
                [src],
                {
                    "remove_metadata": "1",
                    "remove_annotations": "1",
                    "remove_links": "1",
                    "remove_attachments": "1",
                },
            )
            doc = fitz.open(out)
            try:
                self.assertNotIn("Private", doc.metadata.get("title") or "")
                self.assertEqual(len(list(doc[0].annots() or [])), 0)
                self.assertEqual(len(doc[0].get_links()), 0)
                self.assertEqual(len(doc.embfile_names()), 0)
            finally:
                doc.close()


if __name__ == "__main__":
    unittest.main()
