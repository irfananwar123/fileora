from __future__ import annotations

CATEGORIES = [
    {"id": "all", "name": "All tools"},
    {"id": "organize", "name": "Organize PDF"},
    {"id": "optimize", "name": "Optimize PDF"},
    {"id": "convert-from-pdf", "name": "Convert from PDF"},
    {"id": "convert-to-pdf", "name": "Convert to PDF"},
    {"id": "security", "name": "Security & Sign"},
    {"id": "image", "name": "Image tools"},
    {"id": "office", "name": "Office tools"},
]

TOOLS = [
    # Organize PDF
    {
        "id": "merge-pdf", "name": "Merge PDF", "category": "organize",
        "description": "Combine multiple PDF files into one document.",
        "accept": [".pdf"], "multiple": True, "output": ".pdf", "operation": "merge_pdf",
        "icon": "layers", "popular": True, "options": [],
    },
    {
        "id": "split-pdf", "name": "Split PDF", "category": "organize",
        "description": "Separate every page into its own PDF file.",
        "accept": [".pdf"], "multiple": False, "output": ".zip", "operation": "split_pdf",
        "icon": "scissors", "popular": False, "options": [],
    },
    {
        "id": "split-pdf-by-size", "name": "Split by Size", "category": "organize",
        "description": "Split a PDF into parts under a target size (e.g. 2 MB) for portals and uploads.",
        "accept": [".pdf"], "multiple": False, "output": ".zip", "operation": "split_pdf_by_size",
        "icon": "scissors", "popular": True,
        "options": [
            {"key": "max_mb", "label": "Max size per part (MB)", "type": "number", "default": "2", "min": 0.5, "max": 100, "step": 0.5},
        ],
    },
    {
        "id": "remove-blank-pages", "name": "Remove Blank Pages", "category": "organize",
        "description": "Detect and remove blank or near-empty pages from a PDF automatically.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "remove_blank_pages",
        "icon": "eraser", "popular": True, "options": [],
    },
    {
        "id": "id-card-maker", "name": "ID Card Maker", "category": "image",
        "description": "Create a printable ID card PDF from photo and details. Runs locally in your browser workflow.",
        "accept": [".jpg",".jpeg",".png",".webp"], "multiple": False, "output": ".pdf", "operation": "id_card_make",
        "icon": "id-card", "popular": True, "options": [],
    },
    {
        "id": "extract-pdf-pages", "name": "Extract PDF Pages", "category": "organize",
        "description": "Keep only the pages you need in a new PDF.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "extract_pages",
        "icon": "filter", "popular": False,
        "options": [
            {"key": "pages", "label": "Pages to keep", "type": "text", "default": "1",
             "placeholder": "e.g. 1,3-5"},
        ],
    },
    {
        "id": "rotate-pdf", "name": "Rotate PDF", "category": "organize",
        "description": "Rotate all pages or select specific page numbers.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "rotate_pdf",
        "icon": "rotate", "popular": False,
        "options": [
            {"key": "angle", "label": "Rotation", "type": "select", "default": "90",
             "choices": [("90", "90° clockwise"), ("180", "180°"), ("270", "270° clockwise")]},
            {"key": "pages", "label": "Pages", "type": "text", "default": "", "placeholder": "All pages — e.g. 1,3-5"},
        ],
    },
    {
        "id": "add-page-numbers", "name": "Add Page Numbers", "category": "organize",
        "description": "Add clean page numbers to every page of a PDF.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "add_page_numbers",
        "icon": "hash", "popular": False,
        "options": [
            {"key": "font_size", "label": "Font size", "type": "select", "default": "11",
             "choices": [("9", "Small (9 pt)"), ("11", "Standard (11 pt)"), ("14", "Large (14 pt)")]},
            {"key": "start_number", "label": "Start at page", "type": "number", "default": "1", "placeholder": "1"},
        ],
    },
    # Optimize PDF
    {
        "id": "compress-pdf", "name": "Compress PDF", "category": "optimize",
        "description": "Recompress PDF content streams to reduce size.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "compress_pdf",
        "icon": "compress", "popular": True, "options": [],
    },
    {
        "id": "summarize-pdf", "name": "Summarize PDF", "category": "optimize",
        "description": "Create a concise summary from a PDF's key sentences — locally, with no external AI service.",
        "accept": [".pdf"], "multiple": False, "output": ".txt", "operation": "summarize_pdf",
        "icon": "sparkles", "popular": True,
        "options": [
            {"key": "sentences", "label": "Summary sentences", "type": "select", "default": "5",
             "choices": [("3", "3 sentences"), ("5", "5 sentences"), ("8", "8 sentences")]},
        ],
    },
    {
        "id": "inspect-pdf", "name": "Inspect PDF", "category": "optimize",
        "description": "Generate a report with pages, metadata and size.",
        "accept": [".pdf"], "multiple": False, "output": ".txt", "operation": "inspect_pdf",
        "icon": "info", "popular": False, "options": [],
    },
    # Convert from PDF
    {
        "id": "pdf-to-png", "name": "PDF to PNG", "category": "convert-from-pdf",
        "description": "Render every PDF page as a sharp PNG image.",
        "accept": [".pdf"], "multiple": False, "output": ".zip", "operation": "pdf_to_png",
        "icon": "image", "popular": True,
        "options": [
            {"key": "dpi", "label": "Resolution", "type": "select", "default": "150",
             "choices": [("96", "Standard (96 DPI)"), ("150", "High (150 DPI)"), ("300", "Print (300 DPI)")]},
        ],
    },
    {
        "id": "pdf-to-jpg", "name": "PDF to JPG", "category": "convert-from-pdf",
        "description": "Export each PDF page as a lightweight JPG image.",
        "accept": [".pdf"], "multiple": False, "output": ".zip", "operation": "pdf_to_jpg",
        "icon": "image", "popular": True,
        "options": [
            {"key": "dpi", "label": "Resolution", "type": "select", "default": "150",
             "choices": [("96", "Standard (96 DPI)"), ("150", "High (150 DPI)"), ("300", "Print (300 DPI)")]},
            {"key": "quality", "label": "JPG quality", "type": "select", "default": "85",
             "choices": [("70", "Smaller file"), ("85", "Balanced"), ("95", "Highest quality")]},
        ],
    },
    {
        "id": "pdf-to-text", "name": "PDF to Text", "category": "convert-from-pdf",
        "description": "Extract selectable text from a PDF document.",
        "accept": [".pdf"], "multiple": False, "output": ".txt", "operation": "pdf_to_text",
        "icon": "text", "popular": True, "options": [],
    },
    {
        "id": "pdf-to-docx", "name": "PDF to DOCX", "category": "convert-from-pdf",
        "description": "Create an editable Word document from a PDF's text.",
        "accept": [".pdf"], "multiple": False, "output": ".docx", "operation": "pdf_to_docx",
        "icon": "doc", "popular": False, "options": [],
    },
    # Convert to PDF
    {
        "id": "image-to-pdf", "name": "Image to PDF", "category": "convert-to-pdf",
        "description": "Place images into a single PDF document.",
        "accept": [".jpg", ".jpeg", ".png", ".webp", ".bmp"], "multiple": True,
        "output": ".pdf", "operation": "image_to_pdf", "icon": "file", "popular": True, "options": [],
    },
    {
        "id": "docx-to-pdf", "name": "DOCX to PDF", "category": "convert-to-pdf",
        "description": "Create a readable PDF from Word text and tables.",
        "accept": [".docx"], "multiple": False, "output": ".pdf", "operation": "docx_to_pdf",
        "icon": "doc", "popular": True, "options": [],
    },
    {
        "id": "pptx-to-pdf", "name": "PPTX to PDF", "category": "convert-to-pdf",
        "description": "Create a readable PDF from slide text (layout and images are not preserved).",
        "accept": [".pptx"], "multiple": False, "output": ".pdf", "operation": "pptx_to_pdf",
        "icon": "doc", "popular": False, "options": [],
    },
    {
        "id": "txt-to-pdf", "name": "Text to PDF", "category": "convert-to-pdf",
        "description": "Create a clean PDF from plain text or Markdown.",
        "accept": [".txt", ".md"], "multiple": False, "output": ".pdf", "operation": "txt_to_pdf",
        "icon": "text", "popular": False, "options": [],
    },
    # Security
    {
        "id": "protect-pdf", "name": "Protect PDF", "category": "security",
        "description": "Encrypt a PDF with a password using AES-256.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "protect_pdf",
        "icon": "lock", "popular": False,
        "options": [
            {"key": "password", "label": "Password", "type": "password", "default": "",
             "placeholder": "At least 4 characters"},
        ],
    },
    {
        "id": "unlock-pdf", "name": "Unlock PDF", "category": "security",
        "description": "Remove password protection from a PDF you can open.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "unlock_pdf",
        "icon": "key", "popular": False,
        "options": [
            {"key": "password", "label": "Current password", "type": "password", "default": "",
             "placeholder": "Leave empty if there is no password"},
        ],
    },
    # Image
    {
        "id": "jpg-to-png", "name": "JPG to PNG", "category": "image",
        "description": "Convert JPEG photos to lossless PNG files.",
        "accept": [".jpg", ".jpeg"], "multiple": False, "output": ".png", "operation": "image_convert",
        "icon": "image", "popular": True, "options": [{"key": "format", "label": "Output", "value": "PNG", "type": "hidden"}],
    },
    {
        "id": "png-to-jpg", "name": "PNG to JPG", "category": "image",
        "description": "Convert PNG artwork to a compact JPEG.",
        "accept": [".png"], "multiple": False, "output": ".jpg", "operation": "image_convert",
        "icon": "image", "popular": True,
        "options": [
            {"key": "format", "label": "Output", "value": "JPEG", "type": "hidden"},
            {"key": "quality", "label": "Quality", "type": "select", "default": "90",
             "choices": [("75", "Smaller file"), ("90", "Balanced"), ("98", "Highest quality")]},
        ],
    },
    {
        "id": "webp-to-png", "name": "WEBP to PNG", "category": "image",
        "description": "Turn WebP images into widely supported PNGs.",
        "accept": [".webp"], "multiple": False, "output": ".png", "operation": "image_convert",
        "icon": "image", "popular": False, "options": [{"key": "format", "label": "Output", "value": "PNG", "type": "hidden"}],
    },
    {
        "id": "image-to-webp", "name": "Image to WEBP", "category": "image",
        "description": "Convert images to modern, efficient WebP.",
        "accept": [".jpg", ".jpeg", ".png", ".webp", ".bmp"], "multiple": False,
        "output": ".webp", "operation": "image_convert", "icon": "image", "popular": False,
        "options": [
            {"key": "format", "label": "Output", "value": "WEBP", "type": "hidden"},
            {"key": "quality", "label": "Quality", "type": "select", "default": "85",
             "choices": [("70", "Smaller file"), ("85", "Balanced"), ("95", "Highest quality")]},
        ],
    },
    {
        "id": "resize-image", "name": "Resize Image", "category": "image",
        "description": "Scale an image by width, height or both, preserving proportions by default.",
        "accept": [".jpg", ".jpeg", ".png", ".webp", ".bmp"], "multiple": False,
        "output": ".png", "operation": "resize_image", "icon": "crop", "popular": False,
        "options": [
            {"key": "width", "label": "Width (px)", "type": "number", "default": "", "placeholder": "Auto"},
            {"key": "height", "label": "Height (px)", "type": "number", "default": "", "placeholder": "Auto"},
            {"key": "keep_aspect", "label": "Aspect ratio", "type": "select", "default": "1",
             "choices": [("1", "Keep proportions"), ("0", "Exact width × height")]},
        ],
    },
    # Office
    {
        "id": "docx-to-text", "name": "DOCX to Text", "category": "office",
        "description": "Extract clean text from a Word document.",
        "accept": [".docx"], "multiple": False, "output": ".txt", "operation": "docx_to_text",
        "icon": "doc", "popular": True, "options": [],
    },
    {
        "id": "pptx-to-text", "name": "PPTX to Text", "category": "office",
        "description": "Extract all text and tables from a PowerPoint, slide by slide.",
        "accept": [".pptx"], "multiple": False, "output": ".txt", "operation": "pptx_to_text",
        "icon": "doc", "popular": False, "options": [],
    },
    {
        "id": "txt-to-docx", "name": "Text to DOCX", "category": "office",
        "description": "Turn plain text into an editable Word document.",
        "accept": [".txt", ".md"], "multiple": False, "output": ".docx", "operation": "txt_to_docx",
        "icon": "doc", "popular": False, "options": [],
    },
    {
        "id": "csv-to-xlsx", "name": "CSV to XLSX", "category": "office",
        "description": "Convert a CSV file into a formatted spreadsheet.",
        "accept": [".csv"], "multiple": False, "output": ".xlsx", "operation": "csv_to_xlsx",
        "icon": "table", "popular": True,
        "options": [{"key": "sheet", "label": "Sheet name", "type": "text", "default": "Sheet1"}],
    },
    {
        "id": "xlsx-to-csv", "name": "XLSX to CSV", "category": "office",
        "description": "Export a spreadsheet worksheet as CSV.",
        "accept": [".xlsx"], "multiple": False, "output": ".csv", "operation": "xlsx_to_csv",
        "icon": "table", "popular": False,
        "options": [{"key": "sheet_index", "label": "Worksheet number", "type": "number", "default": "1"}],
    },
]



# Advanced server-side Studio extras. They share TOOL_MAP (for job validation and
# the API) but stay out of the core 31-tool catalogue rendered on the home grid.
EXTRA_SERVER_TOOLS = [
    {
        "id": "redact-audit", "name": "Redact Audit", "category": "security",
        "description": "Find emails, phones, IDs and card numbers, then permanently destroy them.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "redact_pdf",
        "icon": "shield", "popular": True,
        "options": [
            {"key": "scan", "label": "What to scan", "type": "select", "default": "all",
             "choices": [("all", "All PII patterns"), ("contact", "Emails & phone numbers"), ("financial", "Cards, IFSC & PAN"), ("identity", "Aadhaar, PAN & SSN")]},
            {"key": "mode", "label": "Mode", "type": "select", "default": "redact",
             "choices": [("redact", "Redact & rebuild"), ("audit", "Audit only (report)")]},
        ],
    },
    {
        "id": "organize-pdf", "name": "Organize PDF", "category": "organize",
        "description": "Reorder, rotate and trim PDF pages in one clean workspace.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "organize_pdf",
        "icon": "layers", "popular": False,
        "options": [
            {"key": "order", "label": "Page order", "type": "text", "default": "", "placeholder": "e.g. 3,1,2 or 2,1,3-4 (blank = keep order)"},
            {"key": "rotation", "label": "Rotate all pages", "type": "select", "default": "0",
             "choices": [("0", "No rotation"), ("90", "90 clockwise"), ("180", "180"), ("270", "270 clockwise")]},
            {"key": "margin_mm", "label": "Trim margins (mm)", "type": "number", "default": "0", "min": 0, "max": 50, "step": 1},
        ],
    },
    {
        "id": "repair-pdfa", "name": "Repair & Archive", "category": "optimize",
        "description": "Rebuild a damaged PDF, clean its metadata and optimize its structure.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "repair_pdf",
        "icon": "vault", "popular": False,
        "options": [
            {"key": "remove_metadata", "label": "Remove metadata", "type": "select", "default": "1",
             "choices": [("1", "Yes - clean author and timestamps"), ("0", "Keep existing metadata")]},
        ],
    },
    {
        "id": "pdf-to-excel", "name": "PDF to Excel", "category": "convert-from-pdf",
        "description": "Extract tables or text lines from a PDF into an editable Excel workbook.",
        "accept": [".pdf"], "multiple": False, "output": ".xlsx", "operation": "pdf_to_excel",
        "icon": "table", "popular": False,
        "options": [
            {"key": "mode", "label": "Extraction mode", "type": "select", "default": "tables",
             "choices": [("tables", "Detect tables"), ("text", "Text lines")]},
            {"key": "sheet", "label": "Sheet name", "type": "text", "default": "Extracted"},
        ],
    },
    {
        "id": "pdf-to-ppt", "name": "PDF to PPT", "category": "convert-from-pdf",
        "description": "Turn each PDF page into an editable PowerPoint slide or visual snapshot.",
        "accept": [".pdf"], "multiple": False, "output": ".pptx", "operation": "pdf_to_ppt",
        "icon": "presentation", "popular": False,
        "options": [
            {"key": "layout", "label": "Slide style", "type": "select", "default": "editable",
             "choices": [("editable", "Editable text boxes"), ("image", "Visual page snapshot")]},
        ],
    },
    {
        "id": "excel-to-pdf", "name": "Excel to PDF", "category": "convert-to-pdf",
        "description": "Convert XLSX or CSV spreadsheets into clean printable PDFs.",
        "accept": [".xlsx", ".csv"], "multiple": False, "output": ".pdf", "operation": "excel_to_pdf",
        "icon": "table", "popular": False,
        "options": [
            {"key": "orientation", "label": "Page orientation", "type": "select", "default": "landscape",
             "choices": [("landscape", "Landscape"), ("portrait", "Portrait")]},
            {"key": "paper", "label": "Paper size", "type": "select", "default": "a4",
             "choices": [("a4", "A4"), ("letter", "US Letter")]},
        ],
    },
    {
        "id": "html-to-pdf", "name": "Web to PDF", "category": "convert-to-pdf",
        "description": "Convert saved HTML files into clean printable PDF documents.",
        "accept": [".html", ".htm"], "multiple": False, "output": ".pdf", "operation": "html_to_pdf",
        "icon": "globe", "popular": False,
        "options": [
            {"key": "paper", "label": "Paper size", "type": "select", "default": "a4",
             "choices": [("a4", "A4"), ("letter", "US Letter")]},
        ],
    },
    {
        "id": "watermark-pdf", "name": "Watermark PDF", "category": "security",
        "description": "Stamp text watermarks across every PDF page.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "watermark_pdf",
        "icon": "stamp", "popular": False,
        "options": [
            {"key": "text", "label": "Watermark text", "type": "text", "default": "CONFIDENTIAL", "placeholder": "e.g. CONFIDENTIAL"},
            {"key": "position", "label": "Placement", "type": "select", "default": "diagonal",
             "choices": [("diagonal", "Diagonal"), ("center", "Centered"), ("tile", "Tiled across page")]},
            {"key": "opacity", "label": "Opacity", "type": "select", "default": "0.2",
             "choices": [("0.1", "Light"), ("0.2", "Balanced"), ("0.35", "Bold")]},
            {"key": "color", "label": "Color", "type": "select", "default": "gray",
             "choices": [("gray", "Gray"), ("red", "Red"), ("blue", "Blue")]},
        ],
    },
    {
        "id": "protect-unlock-pdf", "name": "Lock & Unlock PDF", "category": "security",
        "description": "Encrypt a PDF with a password or remove a known password in one place.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "protect_unlock_pdf",
        "icon": "lock", "popular": False,
        "options": [
            {"key": "action", "label": "Action", "type": "select", "default": "protect",
             "choices": [("protect", "Lock with password"), ("unlock", "Unlock PDF")]},
            {"key": "password", "label": "Password", "type": "password", "default": "", "placeholder": "At least 4 characters"},
        ],
    },
    {
        "id": "pdf-to-word", "name": "PDF to Word", "category": "convert-from-pdf",
        "description": "Convert PDF text into an editable Word document, page by page.",
        "accept": [".pdf"], "multiple": False, "output": ".docx", "operation": "pdf_to_docx",
        "icon": "doc", "popular": False, "options": [],
    },
]

TOOL_MAP = {tool["id"]: tool for tool in [*TOOLS, *EXTRA_SERVER_TOOLS]}
POPULAR_TOOLS = [tool for tool in TOOLS if tool.get("popular")]
CATEGORY_LABELS = {category["id"]: category["name"] for category in CATEGORIES}

# Guests may use only this small set of starter tools. Everything else requires
# a signed-in account. Keep this in sync with web/lib/tools.ts.
GUEST_TOOL_IDS = frozenset({"merge-pdf", "split-pdf", "compress-pdf"})


def is_guest_tool(tool_id: str) -> bool:
    return str(tool_id or "").strip() in GUEST_TOOL_IDS


def public_tools() -> list[dict]:
    return [
        {
            "id": tool["id"], "name": tool["name"], "category": tool["category"],
            "description": tool["description"], "accept": tool["accept"],
            "multiple": tool["multiple"], "output": tool["output"],
            "icon": tool["icon"], "popular": bool(tool.get("popular")),
            "guest": is_guest_tool(tool["id"]),
        }
        for tool in TOOLS
    ]
