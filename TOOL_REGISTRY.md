# Fileora Tool Registry

Source of truth: `fileora/tools.py` (`TOOLS`), verified against the running API.
Status is only assigned from real input/output tests.

## Registered and verified tools (21)

Verified with real files through the Flask API on **SQLite** and **PostgreSQL 18.6**.
PDF/image/Office tools 1–19 were verified over HTTP (`/api/jobs` → poll → download);
PPTX tools 20–21 are covered by `tests/test_regressions.py` on both engines.

| # | Tool ID | Name | Input → Output | Status |
|---|---|---|---|---|
| 1 | `pdf-to-png` | PDF to PNG | PDF → ZIP of PNG pages | WORKING |
| 2 | `pdf-to-text` | PDF to Text | PDF → TXT | WORKING |
| 3 | `merge-pdf` | Merge PDF | 2+ PDF → PDF | WORKING |
| 4 | `split-pdf` | Split PDF | PDF → ZIP of single-page PDFs | WORKING |
| 5 | `rotate-pdf` | Rotate PDF | PDF → PDF | WORKING |
| 6 | `compress-pdf` | Compress PDF | PDF → PDF | WORKING |
| 7 | `inspect-pdf` | Inspect PDF | PDF → TXT report | WORKING |
| 8 | `jpg-to-png` | JPG to PNG | JPG/JPEG → PNG | WORKING |
| 9 | `png-to-jpg` | PNG to JPG | PNG → JPG | WORKING |
| 10 | `webp-to-png` | WEBP to PNG | WEBP → PNG | WORKING |
| 11 | `image-to-webp` | Image to WEBP | JPG/PNG/WEBP/BMP → WEBP | WORKING |
| 12 | `image-to-pdf` | Image to PDF | 1–10 images → PDF | WORKING |
| 13 | `resize-image` | Resize Image | image → PNG | WORKING |
| 14 | `docx-to-text` | DOCX to Text | DOCX → TXT | WORKING |
| 15 | `docx-to-pdf` | DOCX to PDF | DOCX → PDF (text/tables) | PARTIALLY WORKING — layout is not preserved |
| 16 | `pptx-to-text` | PPTX to Text | PPTX → TXT | WORKING |
| 17 | `pptx-to-pdf` | PPTX to PDF | PPTX → PDF (slide text) | PARTIALLY WORKING — layout, images and animations are not preserved |
| 18 | `txt-to-docx` | Text to DOCX | TXT/MD → DOCX | WORKING |
| 19 | `txt-to-pdf` | Text to PDF | TXT/MD → PDF | WORKING |
| 20 | `csv-to-xlsx` | CSV to XLSX | CSV → XLSX | WORKING |
| 21 | `xlsx-to-csv` | XLSX to CSV | XLSX → CSV | WORKING |

Notes:
- `resize-image` preserves aspect ratio by default (`keep_aspect=1`), supports exact
  `width × height` (`keep_aspect=0`), applies EXIF orientation, preserves alpha for
  PNG, flattens CMYK/palette images safely, and enforces a 40 MP limit.
- `image-to-pdf` accepts multiple images and caps the combined decoded size at 80 MP.
- Upload validation checks real content, not only the extension (image format,
  PDF readability, OOXML archive structure, page count).

## Requested but NOT IMPLEMENTED

No button or route exists for these; they are not advertised as working.

### PDF
Extract pages, delete pages, reorder pages, protect PDF, unlock PDF, add watermark,
add page numbers, sign PDF, PDF to Word, PDF to Excel, PDF to PowerPoint,
PDF to JPG (PNG pages are available via `pdf-to-png`), PDF to CSV, PDF to HTML.

### Image
Separate JPG-to-PDF and PNG-to-PDF tools (covered by multi-file `image-to-pdf`),
separate JPG/PNG conversion variants (covered by the registered converters),
image crop, image compress.

### Office
Excel to PDF, HTML to PDF. Word to PDF and Excel/CSV conversions are covered by
`docx-to-pdf`, `xlsx-to-csv` and `csv-to-xlsx`; PowerPoint to PDF is text-only.

## BLOCKED BY INFRASTRUCTURE

| Capability | Why it is blocked | Free-first resolution |
|---|---|---|
| OCR (Tesseract) | Render native runtimes do not allow OS packages. Tesseract is a system binary and is not preinstalled. | Deploy with a Dockerfile (`apt-get install tesseract-ocr tesseract-ocr-eng`) or use a separate worker. Not added because it would break the current native Render deployment. |
| LibreOffice-backed Office→PDF (true layout) | LibreOffice/`soffice` is a large system package, not available on Render native runtimes, and is memory-heavy for the free tier. | Pure-Python fallbacks (`docx-to-pdf`, `pptx-to-pdf`) are available with honest fidelity limits. Docker + more RAM is required for layout fidelity. |
| Fully layout-accurate PDF→Word/Excel/PowerPoint | Requires a paid/commercial conversion engine or complex layout reconstruction. | Not implemented; do not promise perfect preservation. |

## Dependency and licence audit

All runtime dependencies are free and open source. "Commercial use" describes
whether a closed-source commercial product can use the licence without extra
obligations.

| Dependency | Licence | Free | Commercial use | Render Linux | Notes |
|---|---|---|---|---|---|
| Flask | BSD-3-Clause | Yes | Yes | Yes | Pure Python |
| Flask-Limiter | MIT | Yes | Yes | Yes | Pure Python |
| Gunicorn | MIT | Yes | Yes | Yes | Linux-only server (as on Render) |
| psycopg / psycopg-pool | LGPL-3.0 | Yes | Yes, with LGPL conditions | Yes | Dynamically used; changes to these libraries must be shared |
| Pillow | MIT-CMU (HPND) | Yes | Yes | Yes | Wheel includes libjpeg/zlib etc. |
| PyMuPDF | **AGPL-3.0 or Artifex commercial** | Yes (AGPL) | **Conditional** | Yes | AGPL network use requires publishing the corresponding source, or buy the commercial licence |
| pypdf | BSD-3-Clause | Yes | Yes | Yes | Pure Python |
| python-docx | MIT | Yes | Yes | Yes | Pure Python |
| python-pptx | MIT | Yes | Yes | Yes | Pure Python; pulls lxml, XlsxWriter, typing-extensions |
| openpyxl | MIT | Yes | Yes | Yes | Pure Python |
| ReportLab | BSD-3-Clause | Yes | Yes | Yes | Open-source edition |

Optional tools that were evaluated but **not added**:

| Tool | Licence | Free | Render native | Decision |
|---|---|---|---|---|
| Tesseract OCR | Apache-2.0 | Yes | **No** (system binary, Docker only) | Not added; OCR reported as blocked |
| pytesseract | MIT | Yes | No without Tesseract | Not added |
| LibreOffice | MPL-2.0 | Yes | **No** (system binary, heavy) | Not added; pure-Python fallbacks used |

**Licence action required:** PyMuPDF is AGPL/commercial dual-licensed. A commercial
closed-source deployment must either buy an Artifex commercial licence or comply
with AGPL (including offering source to network users). A permissive migration path
is `pypdfium2` (Apache-2.0, with BSD-licensed PDFium) plus `pypdf`, but that is an
engine migration that must be fully re-tested.

## Free-first architecture

- All conversion runs locally in the Flask process; no per-conversion paid API.
- No Redis, paid queue or external conversion service. The job queue is in-process
  with two worker threads per Gunicorn worker.
- Supabase PostgreSQL stores users, jobs, events and settings; files stay on the
  Render local disk under `FILEORA_UPLOAD_ROOT` and expire on the retention schedule.
- Free-tier safeguards: 50 MB per file, 40 MP per image, 80 MP per image-PDF batch,
  validated content, bounded PostgreSQL pool, background conversion threads and
  hourly cleanup.
- Render free tier is CPU/RAM constrained and its disk is ephemeral; there is no
  unlimited processing guarantee. Large PDFs at high DPI or OCR are not reliable
  there without a paid plan or Docker with system packages.

## Verification commands

```bash
# SQLite
python -m unittest discover -s tests -p "test_*.py"

# PostgreSQL (dedicated test database)
$env:FILEORA_TEST_DATABASE_URL="postgresql://.../fileora_test"
$env:FILEORA_DB_SSLMODE="require"
python -m unittest discover -s tests -p "test_*.py"
```
