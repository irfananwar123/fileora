# Fileora Tool Registry

Source of truth: `fileora/tools.py` (`TOOLS` + `EXTRA_SERVER_TOOLS`), verified against the running API. Status is only assigned from real input/output work.

## Registered tools (59)

Every tool below has a matching converter branch and a card in the categorised catalogue. The 18 advanced tools added in the latest pass (Delete Pages through Clean PDF) are covered by `tests/test_advanced_tools.py` (20 tests) and an end-to-end `/api/jobs` smoke run.

| # | Tool ID | Category | Name | Input → Output | Status |
|---|---|---|---|---|---|
| 1 | `merge-pdf` | organize | Merge PDF | .pdf → `.pdf` | WORKING |
| 2 | `split-pdf` | organize | Split PDF | .pdf → `.zip` | WORKING |
| 3 | `split-pdf-by-size` | organize | Split by Size | .pdf → `.zip` | WORKING |
| 4 | `remove-blank-pages` | organize | Remove Blank Pages | .pdf → `.pdf` | WORKING |
| 5 | `id-card-maker` | image | ID Card Maker | .jpg + .jpeg + .png + .webp → `.pdf` | WORKING |
| 6 | `extract-pdf-pages` | organize | Extract PDF Pages | .pdf → `.pdf` | WORKING |
| 7 | `rotate-pdf` | organize | Rotate PDF | .pdf → `.pdf` | WORKING |
| 8 | `add-page-numbers` | organize | Add Page Numbers | .pdf → `.pdf` | WORKING |
| 9 | `compress-pdf` | optimize | Compress PDF | .pdf → `.pdf` | WORKING |
| 10 | `summarize-pdf` | optimize | Summarize PDF | .pdf → `.txt` | WORKING — local extractive |
| 11 | `inspect-pdf` | optimize | Inspect PDF | .pdf → `.txt` | WORKING |
| 12 | `pdf-to-png` | convert-from-pdf | PDF to PNG | .pdf → `.zip` | WORKING |
| 13 | `pdf-to-jpg` | convert-from-pdf | PDF to JPG | .pdf → `.zip` | WORKING |
| 14 | `pdf-to-text` | convert-from-pdf | PDF to Text | .pdf → `.txt` | WORKING |
| 15 | `pdf-to-docx` | convert-from-pdf | PDF to DOCX | .pdf → `.docx` | WORKING — text only |
| 16 | `image-to-pdf` | convert-to-pdf | Image to PDF | .jpg + .jpeg + .png + .webp + .bmp → `.pdf` | WORKING |
| 17 | `docx-to-pdf` | convert-to-pdf | DOCX to PDF | .docx → `.pdf` | PARTIAL — layout not preserved |
| 18 | `pptx-to-pdf` | convert-to-pdf | PPTX to PDF | .pptx → `.pdf` | PARTIAL — layout/images not preserved |
| 19 | `txt-to-pdf` | convert-to-pdf | Text to PDF | .txt + .md → `.pdf` | WORKING |
| 20 | `protect-pdf` | security | Protect PDF | .pdf → `.pdf` | WORKING — AES-256 |
| 21 | `unlock-pdf` | security | Unlock PDF | .pdf → `.pdf` | WORKING |
| 22 | `jpg-to-png` | image | JPG to PNG | .jpg + .jpeg → `.png` | WORKING |
| 23 | `png-to-jpg` | image | PNG to JPG | .png → `.jpg` | WORKING |
| 24 | `webp-to-png` | image | WEBP to PNG | .webp → `.png` | WORKING |
| 25 | `image-to-webp` | image | Image to WEBP | .jpg + .jpeg + .png + .webp + .bmp → `.webp` | WORKING |
| 26 | `resize-image` | image | Resize Image | .jpg + .jpeg + .png + .webp + .bmp → `.png` | WORKING |
| 27 | `docx-to-text` | office | DOCX to Text | .docx → `.txt` | WORKING |
| 28 | `pptx-to-text` | office | PPTX to Text | .pptx → `.txt` | WORKING |
| 29 | `txt-to-docx` | office | Text to DOCX | .txt + .md → `.docx` | WORKING |
| 30 | `csv-to-xlsx` | office | CSV to XLSX | .csv → `.xlsx` | WORKING |
| 31 | `xlsx-to-csv` | office | XLSX to CSV | .xlsx → `.csv` | WORKING |
| 32 | `redact-audit` | security | Redact Audit | .pdf → `.pdf` | WORKING |
| 33 | `organize-pdf` | organize | Organize PDF | .pdf → `.pdf` | WORKING |
| 34 | `repair-pdfa` | optimize | Repair & Archive | .pdf → `.pdf` | WORKING |
| 35 | `pdf-to-excel` | convert-from-pdf | PDF to Excel | .pdf → `.xlsx` | WORKING — tables/text |
| 36 | `pdf-to-ppt` | convert-from-pdf | PDF to PPT | .pdf → `.pptx` | WORKING — slides/snapshots |
| 37 | `excel-to-pdf` | convert-to-pdf | Excel to PDF | .xlsx + .csv → `.pdf` | WORKING |
| 38 | `html-to-pdf` | convert-to-pdf | Web to PDF | .html + .htm → `.pdf` | WORKING |
| 39 | `watermark-pdf` | security | Watermark PDF | .pdf → `.pdf` | WORKING |
| 40 | `protect-unlock-pdf` | security | Lock & Unlock PDF | .pdf → `.pdf` | WORKING |
| 41 | `pdf-to-word` | convert-from-pdf | PDF to Word | .pdf → `.docx` | WORKING |
| 42 | `delete-pages` | organize | Delete Pages | .pdf → `.pdf` | WORKING |
| 43 | `add-blank-pages` | organize | Add Blank Pages | .pdf → `.pdf` | WORKING |
| 44 | `reverse-pages` | organize | Reverse Page Order | .pdf → `.pdf` | WORKING |
| 45 | `split-odd-even` | organize | Split Odd / Even Pages | .pdf → `.zip` | WORKING |
| 46 | `add-text` | edit | Add Text | .pdf → `.pdf` | WORKING |
| 47 | `annotate-pdf` | edit | Annotate PDF | .pdf → `.pdf` | WORKING |
| 48 | `bookmarks-pdf` | edit | Add Bookmarks | .pdf → `.pdf` | WORKING |
| 49 | `header-footer` | edit | Header & Footer | .pdf → `.pdf` | WORKING |
| 50 | `flatten-pdf` | edit | Flatten PDF | .pdf → `.pdf` | WORKING |
| 51 | `pdf-to-html` | convert-from-pdf | PDF to HTML | .pdf → `.html` | WORKING |
| 52 | `pdf-to-epub` | convert-from-pdf | PDF to EPUB | .pdf → `.epub` | WORKING |
| 53 | `pdf-to-social` | convert-from-pdf | PDF to Social Images | .pdf → `.zip` | WORKING |
| 54 | `compare-pdf` | convert-from-pdf | Compare PDF | .pdf → `.html` | WORKING |
| 55 | `extract-form-data` | office | Extract Form Data | .pdf → `.csv` / `.xlsx` | WORKING |
| 56 | `permissions-pdf` | security | Permissions PDF | .pdf → `.pdf` | WORKING |
| 57 | `duplicate-pages` | organize | Duplicate Pages | .pdf → `.pdf` | WORKING |
| 58 | `crop-pages` | organize | Crop Pages | .pdf → `.pdf` | WORKING |
| 59 | `clean-pdf` | security | Clean PDF | .pdf → `.pdf` | WORKING |

Notes:
- `summarize-pdf` is an offline extractive summarizer (sentence scoring); it does not call any external AI service. Scanned PDFs without selectable text need OCR first.
- `protect-pdf` requires a password of at least 4 characters and uses AES-256.
- `resize-image` preserves aspect ratio by default (`keep_aspect=1`), supports exact `width × height` (`keep_aspect=0`), applies EXIF orientation, preserves alpha for PNG, flattens CMYK/palette images safely, and enforces a 40 MP limit.
- `image-to-pdf` accepts multiple images and caps the combined decoded size at 80 MP.
- `pdf-to-docx` and `pdf-to-word` share a text-only extractor: paragraphs and page breaks, not layout, tables, headers or images.
- `docx-to-pdf` and `pptx-to-pdf` are readable text/table fallbacks; layout, fonts, images, animations and exact pagination are not preserved.
- `pdf-to-excel` extracts tables where detectable and falls back to text lines; `pdf-to-ppt` creates one slide per PDF page (with a visual snapshot where available).
- `extract-form-data` can emit CSV or XLSX and includes page and field names.
- Upload validation checks real content, not only the extension (image format, PDF readability, OOXML archive structure, page count).

## Requested but NOT IMPLEMENTED

No button or route exists for these; they are not advertised as working.

### PDF
- Sign PDF (certificate/signature fields)
- PDF to CSV
- Arbitrary page reorder (Reverse Page Order reverses the whole document; it does not reorder selected pages arbitrarily)

### Image
- Image crop
- Image compress

### Office
Nothing outstanding beyond the layout-fidelity limits noted above.

## BLOCKED BY INFRASTRUCTURE

| Capability | Why it is blocked | Free-first resolution |
|---|---|---|
| OCR (Tesseract) | Render native runtimes do not allow OS packages. Tesseract is a system binary and is not preinstalled. | Deploy with a Dockerfile (`apt-get install tesseract-ocr tesseract-ocr-eng`) or use a separate worker. Not added because it would break the current native Render deployment. |
| LibreOffice-backed Office→PDF (true layout) | LibreOffice/`soffice` is a large system package, not available on Render native runtimes, and is memory-heavy for the free tier. | Pure-Python fallbacks (`docx-to-pdf`, `pptx-to-pdf`) are available with honest fidelity limits. Docker + more RAM is required for layout fidelity. |
| Fully layout-accurate PDF→Word/Excel/PowerPoint | Requires a paid/commercial conversion engine or complex layout reconstruction. | Not implemented; do not promise perfect preservation. |

## Dependency and licence audit

All runtime dependencies are free and open source. "Commercial use" describes whether a closed-source commercial product can use the licence without extra obligations.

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

**Licence action required:** PyMuPDF is AGPL/commercial dual-licensed. A commercial closed-source deployment must either buy an Artifex commercial licence or comply with AGPL (including offering source to network users). A permissive migration path is `pypdfium2` (Apache-2.0, with BSD-licensed PDFium) plus `pypdf`, but that is an engine migration that must be fully re-tested.

## Free-first architecture

- All conversion runs locally in the Flask process; no per-conversion paid API.
- No Redis, paid queue or external conversion service. The job queue is database-backed (PostgreSQL or SQLite) with atomic claiming and bounded retries.
- PostgreSQL (Neon/Supabase) stores users, jobs, events and settings; files stay on the Render local disk under `FILEORA_UPLOAD_ROOT` and expire on the retention schedule.
- Free-tier safeguards: 50 MB per file, 40 MP per image, 80 MP per image-PDF batch, validated content, bounded PostgreSQL pool, background conversion workers and hourly cleanup.
- Render free tier is CPU/RAM constrained and its disk is ephemeral; there is no unlimited processing guarantee. Large PDFs at high DPI or OCR are not reliable there without a paid plan or Docker with system packages.

## Verification commands

```bash
# SQLite
python -m unittest discover -s tests -p "test_*.py"

# Advanced tools only
python -m unittest tests.test_advanced_tools -v

# PostgreSQL (dedicated test database)
$env:FILEORA_TEST_DATABASE_URL="postgresql://.../fileora_test"
$env:FILEORA_DB_SSLMODE="require"
python -m unittest discover -s tests -p "test_*.py"
```