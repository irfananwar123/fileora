"""Tests for the real advanced studio engines.

Run with:
    python -m unittest discover -s tests -p "test_studio_engines.py"
"""

from __future__ import annotations

import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

import pymupdf as fitz
from openpyxl import load_workbook
from pypdf import PdfReader

from fileora import studio_engines
from fileora.converters import convert
from fileora.tools import TOOL_MAP


def write_pdf(path: Path, pages: list[str], *, title: str = "", size=(595, 842)) -> Path:
    doc = fitz.open()
    for text in pages:
        page = doc.new_page(width=size[0], height=size[1])
        y = 72
        for line in text.splitlines():
            page.insert_text((60, y), line, fontsize=11)
            y += 16
            if y > size[1] - 40:
                break
    if title:
        doc.set_metadata({"title": title})
    doc.save(str(path))
    doc.close()
    return path


def write_invoice_pdf(path: Path) -> Path:
    return write_pdf(
        path,
        [
            "\n".join(
                [
                    "From: Acme Seller Ltd",
                    "Bill To: Buyer Corp",
                    "INVOICE NO: INV-2026-001",
                    "Invoice Date: 2026-01-15",
                    "Consulting services 1000.00",
                    "Grand Total: 1190.00",
                ]
            )
        ],
        title="Invoice INV-2026-001",
    )


def write_resume_pdf(path: Path) -> Path:
    return write_pdf(
        path,
        [
            "\n".join(
                [
                    "Jane Doe",
                    "jane.doe@example.com | +1 555 123 4567 | linkedin.com/in/janedoe",
                    "SUMMARY",
                    "Senior software engineer with 8 years of experience building reliable platforms.",
                    "EXPERIENCE",
                    "Senior Engineer, Acme Corp, 2020 - 2025",
                    "- Built Python services that reduced latency by 35% for 200000 users",
                    "- Led a team of 6 engineers delivering SQL analytics projects",
                    "- Automated deployment pipeline and saved 12 hours per week",
                    "EDUCATION",
                    "BSc Computer Science, State University, 2012 - 2016",
                    "SKILLS",
                    "Python, SQL, Docker, Kubernetes, project management",
                ]
            )
        ],
        title="Jane Doe Resume",
    )


def write_contract_pdf(path: Path, clauses: list[tuple[str, str]]) -> Path:
    blocks = [f"{heading}\n{body}" for heading, body in clauses]
    return write_pdf(path, ["\n\n".join(blocks)])


class StudioEngineTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="fileora-studio-tests-")
        self.base = Path(self.tmp.name)
        self.archives: list[zipfile.ZipFile] = []

    def tearDown(self) -> None:
        for archive in self.archives:
            archive.close()
        self.tmp.cleanup()

    def read_zip(self, path: str) -> zipfile.ZipFile:
        archive = zipfile.ZipFile(path)
        self.archives.append(archive)
        return archive

    def test_cmyk_preflight_audit_and_convert(self) -> None:
        source = write_invoice_pdf(self.base / "print.pdf")
        audit_dir = self.base / "audit"
        audit_dir.mkdir()
        progress: list[tuple[int, str]] = []
        target, name = studio_engines.run_studio_engine(
            "cmyk_preflight",
            [str(source)],
            {"action": "audit"},
            str(audit_dir),
            progress=lambda percent, message: progress.append((percent, message)),
        )
        self.assertTrue(Path(target).is_file(), name)
        archive = self.read_zip(target)
        self.assertIn("preflight-report.json", archive.namelist())
        self.assertIn("preflight-report.pdf", archive.namelist())
        report = json.loads(archive.read("preflight-report.json"))
        self.assertEqual(report["pages"], 1)
        self.assertFalse(report["conversion"]["performed"])
        self.assertGreater(len(progress), 0)

        convert_dir = self.base / "convert"
        convert_dir.mkdir()
        target, _ = studio_engines.run_studio_engine(
            "cmyk_preflight",
            [str(source)],
            {"action": "convert", "profile": "coated_fogra39"},
            str(convert_dir),
        )
        archive = self.read_zip(target)
        self.assertIn("cmyk-print.pdf", archive.namelist())
        converted = archive.read("cmyk-print.pdf")
        self.assertTrue(converted.startswith(b"%PDF"))
        self.assertGreaterEqual(len(PdfReader(io.BytesIO(converted)).pages), 1)

    def test_cad_blueprint_from_pdf(self) -> None:
        source = write_invoice_pdf(self.base / "drawing.pdf")
        out_dir = self.base / "cad"
        out_dir.mkdir()
        target, name = studio_engines.run_studio_engine(
            "cad_blueprint_pdf",
            [str(source)],
            {"paper_size": "a4", "orientation": "landscape", "theme": "blueprint", "dpi": "100"},
            str(out_dir),
        )
        self.assertTrue(name.endswith("-blueprint.pdf"))
        doc = fitz.open(target)
        try:
            self.assertEqual(doc.page_count, 1)
            rect = doc.load_page(0).rect
            self.assertGreater(rect.width, rect.height)
            self.assertAlmostEqual(rect.width, 841.89, delta=1.0)
            self.assertAlmostEqual(rect.height, 595.28, delta=1.0)
        finally:
            doc.close()

    def test_cad_blueprint_from_dxf_when_ezdxf_available(self) -> None:
        try:
            import ezdxf
        except Exception:
            self.skipTest("ezdxf is not installed")
        drawing = ezdxf.new()
        space = drawing.modelspace()
        space.add_line((0, 0), (100, 0))
        space.add_line((100, 0), (100, 50))
        space.add_line((100, 50), (0, 50))
        space.add_line((0, 50), (0, 0))
        space.add_circle((50, 25), 10)
        source = self.base / "plan.dxf"
        drawing.saveas(str(source))
        out_dir = self.base / "cad-dxf"
        out_dir.mkdir()
        target, _ = studio_engines.run_studio_engine(
            "cad_blueprint_pdf",
            [str(source)],
            {"paper_size": "a3", "orientation": "auto", "theme": "monochrome", "dpi": "100"},
            str(out_dir),
        )
        doc = fitz.open(target)
        try:
            self.assertEqual(doc.page_count, 1)
            self.assertGreater(doc.load_page(0).rect.width, 500)
        finally:
            doc.close()

    def test_pdf_accessibility_audit_and_remediation(self) -> None:
        source = write_pdf(self.base / "untagged.pdf", ["Some content without a title or language tag."])
        out_dir = self.base / "a11y"
        out_dir.mkdir()
        target, _ = studio_engines.run_studio_engine(
            "pdf_accessibility_audit",
            [str(source)],
            {"standard": "pdfua", "remediate": "1"},
            str(out_dir),
        )
        archive = self.read_zip(target)
        self.assertIn("accessibility-report.json", archive.namelist())
        self.assertIn("accessibility-report.pdf", archive.namelist())
        self.assertIn("remediated.pdf", archive.namelist())
        report = json.loads(archive.read("accessibility-report.json"))
        self.assertEqual(report["standard"], "PDF/UA-1")
        ids = {finding["id"] for finding in report["findings"]}
        self.assertIn("document_title", ids)
        self.assertIn("document_language", ids)
        self.assertTrue(report["remediation"]["applied"])
        remediated = archive.read("remediated.pdf")
        doc = fitz.open(stream=remediated, filetype="pdf")
        try:
            self.assertTrue((doc.metadata or {}).get("title"))
            catalog = doc.pdf_catalog()
            self.assertIn("en-US", str(doc.xref_get_key(catalog, "Lang")))
        finally:
            doc.close()

    def test_batch_auto_rename_manifest_and_dry_run(self) -> None:
        folder = self.base / "files"
        folder.mkdir()
        first = write_pdf(
            folder / "scan01.pdf",
            ["INVOICE NO: 55\nFrom: Northwind Traders Ltd\nInvoice Date: 2026-03-04\nGrand Total: 42.00"],
        )
        second = write_pdf(
            folder / "scan02.pdf",
            ["CONFIDENTIAL AGREEMENT\nThis contract is between Alpha Systems and Beta Corp.\nSigned 2026-02-01"],
        )
        out_dir = self.base / "rename"
        out_dir.mkdir()
        target, _ = studio_engines.run_studio_engine(
            "batch_auto_rename",
            [str(first), str(second)],
            {"pattern": "{date}_{vendor}_{doctype}_{index}", "use_ocr": "off", "start_index": "1"},
            str(out_dir),
        )
        archive = self.read_zip(target)
        names = archive.namelist()
        self.assertIn("manifest.csv", names)
        entries = [entry for entry in names if entry != "manifest.csv"]
        self.assertEqual(len(entries), 2)
        manifest = archive.read("manifest.csv").decode("utf-8-sig")
        self.assertIn("scan01.pdf", manifest)
        self.assertIn("scan02.pdf", manifest)
        self.assertEqual(archive.read(entries[0])[:4], b"%PDF")

        dry_dir = self.base / "rename-dry"
        dry_dir.mkdir()
        target, _ = studio_engines.run_studio_engine(
            "batch_auto_rename",
            [str(first), str(second)],
            {"pattern": "{doctype}_{index}", "dry_run": "manifest"},
            str(dry_dir),
        )
        archive = self.read_zip(target)
        self.assertEqual(archive.namelist(), ["manifest.csv"])

    def test_einvoice_pdf_and_xml(self) -> None:
        source = write_invoice_pdf(self.base / "invoice.pdf")
        out_dir = self.base / "einvoice"
        out_dir.mkdir()
        target, _ = studio_engines.run_studio_engine(
            "einvoice_pdf_xml",
            [str(source)],
            {"standard": "factur-x", "profile": "en16931", "currency": "EUR", "vat_rate": "19"},
            str(out_dir),
        )
        archive = self.read_zip(target)
        self.assertIn("factur-x.xml", archive.namelist())
        self.assertIn("einvoice.pdf", archive.namelist())
        report = json.loads(archive.read("validation-report.json"))
        self.assertEqual(report["fields"]["invoice_number"], "INV-2026-001")
        self.assertEqual(report["fields"]["total"], 1190.0)
        self.assertEqual(report["fields"]["net_total"], 1000.0)
        self.assertEqual(report["fields"]["tax_total"], 190.0)
        self.assertTrue(all(check["passed"] for check in report["checks"]), report["checks"])
        xml = archive.read("factur-x.xml").decode("utf-8")
        self.assertIn("CrossIndustryInvoice", xml)
        self.assertIn("<ram:GrandTotalAmount>1190.00</ram:GrandTotalAmount>", xml)
        pdf_bytes = archive.read("einvoice.pdf")
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        try:
            self.assertIn("factur-x.xml", doc.embfile_names())
            embedded = doc.embfile_get("factur-x.xml").decode("utf-8")
            self.assertIn("CrossIndustryInvoice", embedded)
        finally:
            doc.close()

    def test_resume_ats_check(self) -> None:
        source = write_resume_pdf(self.base / "resume.pdf")
        out_dir = self.base / "ats"
        out_dir.mkdir()
        target, _ = studio_engines.run_studio_engine(
            "resume_ats_check",
            [str(source)],
            {"keywords": "Python, SQL, Kubernetes, project management", "target_role": "Senior Engineer"},
            str(out_dir),
        )
        archive = self.read_zip(target)
        self.assertIn("ats-report.json", archive.namelist())
        self.assertIn("ats-report.pdf", archive.namelist())
        report = json.loads(archive.read("ats-report.json"))
        self.assertEqual(report["extractor"], "PyMuPDF")
        self.assertEqual(report["contact"]["email"], "jane.doe@example.com")
        self.assertTrue(report["sections"]["experience"])
        self.assertTrue(report["sections"]["skills"])
        found = {item["keyword"]: item["found"] for item in report["keywords"]}
        self.assertTrue(found["Python"])
        self.assertTrue(found["SQL"])
        self.assertTrue(all(item["keyword"] in found for item in report["keywords"]))
        self.assertGreater(report["score"], 0)

    def test_contract_diff_ledger_and_visual_sheet(self) -> None:
        old_pdf = write_contract_pdf(
            self.base / "contract-v1.pdf",
            [
                ("1. Services", "Seller will provide consulting services to Buyer."),
                ("2. Payment", "Buyer will pay invoices within 30 days of receipt."),
                ("3. Term", "This agreement remains in force for one year."),
            ],
        )
        new_pdf = write_contract_pdf(
            self.base / "contract-v2.pdf",
            [
                ("1. Services", "Seller will provide consulting services to Buyer."),
                ("2. Payment", "Buyer will pay invoices within 15 days of receipt."),
                ("3. Confidentiality", "Both parties must keep commercial terms confidential."),
            ],
        )
        out_dir = self.base / "diff"
        out_dir.mkdir()
        target, name = studio_engines.run_studio_engine(
            "contract_diff_ledger",
            [str(old_pdf), str(new_pdf)],
            {"sensitivity": "balanced", "include_visual": "1", "reviewer": "Legal Ops"},
            str(out_dir),
        )
        self.assertTrue(name.endswith(".xlsx"))
        workbook = load_workbook(target)
        self.assertIn("Ledger", workbook.sheetnames)
        self.assertIn("Visual Diff", workbook.sheetnames)
        self.assertIn("Summary", workbook.sheetnames)
        ledger = workbook["Ledger"]
        headers = [cell.value for cell in ledger[1]]
        self.assertEqual(headers[0], "Change ID")
        self.assertIn("Change Type", headers)
        rows = [
            {headers[index]: cell.value for index, cell in enumerate(row)}
            for row in ledger.iter_rows(min_row=2)
        ]
        types = {row["Change Type"].lower() for row in rows}
        self.assertIn("modified", types)
        self.assertIn("removed", types)
        self.assertIn("added", types)
        self.assertIn("unchanged", types)
        self.assertTrue(all(row["Reviewer"] == "Legal Ops" for row in rows))
        visual = workbook["Visual Diff"]
        self.assertEqual(visual["A1"].value, "Page")
        workbook.close()

    def test_converter_dispatch_runs_studio_engine(self) -> None:
        source = write_resume_pdf(self.base / "resume-convert.pdf")
        out_dir = self.base / "convert-out"
        out_dir.mkdir()
        tool = TOOL_MAP["resume-ats-check"]
        target, download_name = convert(
            tool,
            [str(source)],
            {"keywords": "Python"},
            str(out_dir),
            progress_cb=lambda *_args: None,
            cancel_cb=lambda: None,
            original_names=["resume-convert.pdf"],
        )
        self.assertTrue(Path(target).is_file())
        self.assertTrue(download_name.endswith(".zip"))


if __name__ == "__main__":
    unittest.main()
