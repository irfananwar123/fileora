from __future__ import annotations

CATEGORIES = [
    {"id": "all", "name": "All tools"},
    {"id": "organize", "name": "Organize PDF"},
    {"id": "optimize", "name": "Optimize PDF"},
    {"id": "convert-from-pdf", "name": "Convert from PDF"},
    {"id": "convert-to-pdf", "name": "Convert to PDF"},
    {"id": "security", "name": "Security & Sign"},
        {"id": "edit", "name": "Edit PDF"},
        {"id": "image", "name": "Image tools"},
        {"id": "office", "name": "Office tools"},
        {"id": "developer", "name": "Developer"},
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
        "id": "pdf-to-word",
        "name": "PDF to Word",
        "category": "convert-from-pdf",
        "description": "Convert PDF text into an editable Word document, page by page.",
        "accept": [".pdf"], "multiple": False, "output": ".docx", "operation": "pdf_to_docx",
        "icon": "doc", "popular": False, "options": [],
    },
    # Advanced organise / edit / conversion additions
    {
        "id": "delete-pages",
        "name": "Delete Pages",
        "category": "organize",
        "description": "Remove selected pages from a PDF and keep the rest in order.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "delete_pages",
        "icon": "eraser", "popular": False,
        "options": [
            {"key": "pages", "label": "Pages to delete", "type": "text", "placeholder": "e.g. 2,4-6"},
        ],
    },
    {
        "id": "add-blank-pages",
        "name": "Add Blank Pages",
        "category": "organize",
        "description": "Insert blank pages before chosen pages, or append one at the end.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "add_blank_pages",
        "icon": "file-plus", "popular": False,
        "options": [
            {"key": "pages", "label": "Insert before page", "type": "text", "default": "", "placeholder": "e.g. 3,7 (blank = append at end)"},
            {"key": "size", "label": "Blank page size", "type": "select", "default": "a4",
             "choices": [["a4", "A4"], ["letter", "US Letter"], ["custom", "Custom size"]]},
            {"key": "width_mm", "label": "Custom width (mm)", "type": "number", "default": "210", "min": 50, "max": 500},
            {"key": "height_mm", "label": "Custom height (mm)", "type": "number", "default": "297", "min": 50, "max": 500},
        ],
    },
    {
        "id": "reverse-pages",
        "name": "Reverse Page Order",
        "category": "organize",
        "description": "Flip a PDF so the last page becomes the first, and so on.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "reverse_pages",
        "icon": "repeat-2", "popular": False, "options": [],
    },
    {
        "id": "split-odd-even",
        "name": "Split Odd / Even Pages",
        "category": "organize",
        "description": "Pull odd pages or even pages into their own PDF inside a ZIP.",
        "accept": [".pdf"], "multiple": False, "output": ".zip", "operation": "split_odd_even",
        "icon": "scissors", "popular": False,
        "options": [
            {"key": "mode", "label": "Pages to keep", "type": "select", "default": "odd",
             "choices": [["odd", "Odd pages (1, 3, 5…)"], ["even", "Even pages (2, 4, 6…)"]]},
        ],
    },
    {
        "id": "add-text",
        "name": "Add Text",
        "category": "edit",
        "description": "Overlay your own text at the top, bottom or centre of selected pages.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "add_text",
        "icon": "type", "popular": False,
        "options": [
            {"key": "text", "label": "Text to add", "type": "text", "default": "", "placeholder": "e.g. DRAFT — not for issuance"},
            {"key": "position", "label": "Position", "type": "select", "default": "bottom-center",
             "choices": [["top-left", "Top left"], ["top-center", "Top center"], ["top-right", "Top right"],
                         ["bottom-left", "Bottom left"], ["bottom-center", "Bottom center"], ["bottom-right", "Bottom right"],
                         ["center-left", "Centre left"], ["center-right", "Centre right"]]},
            {"key": "font_size", "label": "Font size", "type": "number", "default": "12", "min": 6, "max": 72, "step": 1},
            {"key": "color", "label": "Colour", "type": "select", "default": "#111111",
             "choices": [["#111111", "Near black"], ["#b91c1c", "Red"], ["#1d4ed8", "Blue"], ["#111827", "Black"]]},
            {"key": "pages", "label": "Pages", "type": "text", "default": "", "placeholder": "All pages — e.g. 1,3-5"},
        ],
    },
    {
        "id": "annotate-pdf",
        "name": "Annotate PDF",
        "category": "edit",
        "description": "Highlight, underline or strike through matching text across the document.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "annotate_pdf",
        "icon": "type", "popular": False,
                "options": [
                    {"key": "text", "label": "Text to find", "type": "text", "default": "", "placeholder": "e.g. Draft"},
            {"key": "annotation", "label": "Annotation", "type": "select", "default": "highlight",
             "choices": [["highlight", "Highlight"], ["underline", "Underline"], ["strikeout", "Strike through"]]},
            {"key": "color", "label": "Colour", "type": "select", "default": "yellow",
             "choices": [["yellow", "Yellow"], ["red", "Red"], ["green", "Green"], ["blue", "Blue"]]},
            {"key": "pages", "label": "Pages", "type": "text", "default": "", "placeholder": "All pages — e.g. 1,3-5"},
        ],
    },
    {
        "id": "bookmarks-pdf",
        "name": "Add Bookmarks",
        "category": "edit",
        "description": "Build a clickable outline from the largest text on each page.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "bookmarks_pdf",
        "icon": "bookmark", "popular": False,
        "options": [
            {"key": "mode", "label": "Bookmark source", "type": "select", "default": "auto",
             "choices": [["auto", "Auto — biggest text per page"], ["pages", "One bookmark per page"]]},
        ],
    },
    {
        "id": "header-footer",
        "name": "Header & Footer",
        "category": "edit",
        "description": "Add a header or footer line with page numbers, placement and an optional rule.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "header_footer",
        "icon": "moving", "popular": False,
        "options": [
            {"key": "text", "label": "Header / footer text", "type": "text", "default": "File to PDF", "placeholder": "e.g. Confidential — Acme Ltd"},
            {"key": "position", "label": "Position", "type": "select", "default": "footer",
             "choices": [["header", "Header"], ["footer", "Footer"]]},
            {"key": "placement", "label": "Placement", "type": "select", "default": "center",
             "choices": [["left", "Left"], ["center", "Center"], ["right", "Right"]]},
            {"key": "page_numbers", "label": "Include page numbers", "type": "select", "default": "1",
             "choices": [["1", "Yes"], ["0", "No"]]},
            {"key": "font_size", "label": "Font size", "type": "number", "default": "9", "min": 6, "max": 48, "step": 1},
            {"key": "color", "label": "Colour", "type": "select", "default": "#444444",
             "choices": [["#444444", "Gray"], ["#111111", "Black"], ["#1d4ed8", "Blue"]]},
            {"key": "line", "label": "Draw a rule", "type": "select", "default": "0",
             "choices": [["0", "No"], ["1", "Yes"]]},
            {"key": "pages", "label": "Pages", "type": "text", "default": "", "placeholder": "All pages — e.g. 1,3-5"},
        ],
    },
    {
        "id": "flatten-pdf",
        "name": "Flatten PDF",
        "category": "edit",
        "description": "Bake annotations and form fields into the page content so they cannot be moved.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "flatten_pdf",
        "icon": "package", "popular": False, "options": [],
    },
    {
        "id": "pdf-to-html",
        "name": "PDF to HTML",
        "category": "convert-from-pdf",
        "description": "Export PDF text, links and optional images as a clean, responsive HTML file.",
        "accept": [".pdf"], "multiple": False, "output": ".html", "operation": "pdf_to_html",
        "icon": "code", "popular": False,
        "options": [
            {"key": "images", "label": "Include images", "type": "select", "default": "0",
             "choices": [["0", "Text and links only"], ["1", "Embed images too"]]},
        ],
    },
    {
        "id": "pdf-to-epub",
        "name": "PDF to EPUB",
        "category": "convert-from-pdf",
        "description": "Turn a PDF into a reflowable EPUB ebook with a table of contents.",
        "accept": [".pdf"], "multiple": False, "output": ".epub", "operation": "pdf_to_epub",
        "icon": "book-open", "popular": False,
        "options": [
            {"key": "chapter_size", "label": "Pages per chapter", "type": "number", "default": "4", "min": 1, "max": 20, "step": 1},
            {"key": "title", "label": "Book title", "type": "text", "default": "", "placeholder": "Auto from file name"},
        ],
    },
    {
        "id": "pdf-to-social",
        "name": "PDF to Social Images",
        "category": "convert-from-pdf",
        "description": "Resize PDF pages into story, post or banner images for social media.",
        "accept": [".pdf"], "multiple": False, "output": ".zip", "operation": "pdf_to_social",
        "icon": "share-2", "popular": False,
        "options": [
            {"key": "size", "label": "Canvas", "type": "select", "default": "story",
             "choices": [["story", "Story 1080 × 1920"], ["post", "Post 1080 × 1350"], ["banner", "Banner 1200 × 630"]]},
            {"key": "format", "label": "Format", "type": "select", "default": "jpg",
             "choices": [["jpg", "JPG"], ["png", "PNG"]]},
            {"key": "quality", "label": "JPG quality", "type": "select", "default": "90",
             "choices": [["70", "Smaller file"], ["85", "Balanced"], ["95", "Highest quality"]]},
        ],
    },
    {
        "id": "compare-pdf",
        "name": "Compare PDF",
        "category": "convert-from-pdf",
        "description": "Diff two PDFs page by page and get a colour-coded HTML report of every change.",
        "accept": [".pdf"], "multiple": True, "output": ".html", "operation": "compare_pdf",
        "icon": "compare", "popular": False, "options": [],
    },
    {
        "id": "extract-form-data",
        "name": "Extract Form Data",
        "category": "office",
        "description": "Pull fillable PDF form fields into CSV or Excel with page and field names.",
        "accept": [".pdf"], "multiple": False, "output": ".csv", "operation": "extract_form_data",
        "icon": "table", "popular": False,
        "options": [
            {"key": "format", "label": "Output format", "type": "select", "default": "csv",
             "choices": [["csv", "CSV"], ["xlsx", "Excel (.xlsx)"]]},
            {"key": "sheet", "label": "Excel sheet name", "type": "text", "default": "Form data"},
        ],
    },
    {
        "id": "permissions-pdf",
        "name": "Permissions PDF",
        "category": "security",
        "description": "Lock a PDF with a password and choose printing, copying, editing and annotation rights.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "permissions_pdf",
        "icon": "lock-keyhole", "popular": False,
        "options": [
            {"key": "user_password", "label": "User password (to open)", "type": "password", "default": "", "placeholder": "At least 4 characters"},
            {"key": "owner_password", "label": "Owner password (full access)", "type": "password", "default": "", "placeholder": "Optional — defaults to user password"},
            {"key": "allow_print", "label": "Allow printing", "type": "select", "default": "1", "choices": [["1", "Yes"], ["0", "No"]]},
            {"key": "allow_copy", "label": "Allow copying", "type": "select", "default": "0", "choices": [["1", "Yes"], ["0", "No"]]},
            {"key": "allow_modify", "label": "Allow editing", "type": "select", "default": "0", "choices": [["1", "Yes"], ["0", "No"]]},
            {"key": "allow_annotate", "label": "Allow commenting", "type": "select", "default": "0", "choices": [["1", "Yes"], ["0", "No"]]},
            {"key": "allow_forms", "label": "Allow form filling", "type": "select", "default": "0", "choices": [["1", "Yes"], ["0", "No"]]},
        ],
    },
    {
        "id": "duplicate-pages",
        "name": "Duplicate Pages",
        "category": "organize",
        "description": "Copy selected pages and place the copies right after them.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "duplicate_pages",
        "icon": "copy", "popular": False,
        "options": [
            {"key": "pages", "label": "Pages to duplicate", "type": "text", "default": "", "placeholder": "Leave blank to duplicate every page — e.g. 2,4-5"},
        ],
    },
    {
        "id": "crop-pages",
        "name": "Crop Pages",
        "category": "organize",
        "description": "Trim margins off selected pages, either visually (crop box) or physically (media box).",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "crop_pages",
        "icon": "scan-search", "popular": False,
        "options": [
            {"key": "pages", "label": "Pages to crop", "type": "text", "default": "", "placeholder": "Leave blank for all pages — e.g. 1,3-5"},
            {"key": "mode", "label": "Crop mode", "type": "select", "default": "cropbox",
             "choices": [["cropbox", "Crop box (keep media box)"], ["trim", "Trim media box too"]]},
            {"key": "left_mm", "label": "Left margin (mm)", "type": "number", "default": "0", "min": 0, "max": 200, "step": 1},
            {"key": "top_mm", "label": "Top margin (mm)", "type": "number", "default": "0", "min": 0, "max": 200, "step": 1},
            {"key": "right_mm", "label": "Right margin (mm)", "type": "number", "default": "0", "min": 0, "max": 200, "step": 1},
            {"key": "bottom_mm", "label": "Bottom margin (mm)", "type": "number", "default": "0", "min": 0, "max": 200, "step": 1},
        ],
    },
    {
        "id": "clean-pdf",
        "name": "Clean PDF",
        "category": "security",
        "description": "Strip metadata, annotations, links and embedded attachments for privacy.",
        "accept": [".pdf"], "multiple": False, "output": ".pdf", "operation": "clean_pdf",
        "icon": "shield-check", "popular": False,
        "options": [
            {"key": "remove_metadata", "label": "Remove metadata", "type": "select", "default": "1", "choices": [["1", "Yes"], ["0", "No"]]},
            {"key": "remove_annotations", "label": "Remove annotations", "type": "select", "default": "1", "choices": [["1", "Yes"], ["0", "No"]]},
            {"key": "remove_links", "label": "Remove links", "type": "select", "default": "1", "choices": [["1", "Yes"], ["0", "No"]]},
            {"key": "remove_attachments", "label": "Remove attachments", "type": "select", "default": "1", "choices": [["1", "Yes"], ["0", "No"]]},
        ],
    },
    # ---- MASTER UPGRADE: advanced paid studio tools -------------------------
    {
        "id": "cmyk-preflight", "name": "CMYK Preflight", "category": "optimize",
        "description": "Audit a PDF for print colour spaces, fonts and images, then convert it to a CMYK print PDF with Ghostscript and ICC profiles.",
        "accept": [".pdf"], "multiple": False, "output": ".zip", "operation": "cmyk_preflight",
        "icon": "printer", "popular": False,
        "options": [
            {"key": "action", "label": "Action", "type": "select", "default": "audit",
             "choices": [["audit", "Audit only (PDF + JSON report)"], ["convert", "Audit + convert to CMYK PDF"]]},
            {"key": "profile", "label": "Output intent", "type": "select", "default": "coated_fogra39",
             "choices": [["coated_fogra39", "Coated FOGRA39 (ISO 12647-2)"], ["default_cmyk", "Generic CMYK (printer default)"]]},
        ],
    },
    {
        "id": "cad-blueprint-pdf", "name": "CAD Blueprint PDF", "category": "convert-to-pdf",
        "description": "Convert DXF drawings or PDF plans into a plot-ready blueprint PDF with sheet size, orientation and monochrome or blueprint theme.",
        "accept": [".dxf", ".pdf"], "multiple": False, "output": ".pdf", "operation": "cad_blueprint_pdf",
        "icon": "ruler", "popular": False,
        "options": [
            {"key": "paper_size", "label": "Sheet size", "type": "select", "default": "a3",
             "choices": [["a4", "A4"], ["a3", "A3"], ["letter", "Letter"]]},
            {"key": "orientation", "label": "Orientation", "type": "select", "default": "auto",
             "choices": [["auto", "Auto"], ["portrait", "Portrait"], ["landscape", "Landscape"]]},
            {"key": "theme", "label": "Plot theme", "type": "select", "default": "blueprint",
             "choices": [["blueprint", "Blueprint (white on blue)"], ["monochrome", "Monochrome line art"]]},
            {"key": "dpi", "label": "Rasterisation DPI", "type": "select", "default": "200",
             "choices": [["150", "150 DPI"], ["200", "200 DPI"], ["300", "300 DPI"]]},
        ],
    },
    {
        "id": "pdf-accessibility-audit", "name": "PDF Accessibility Audit", "category": "optimize",
        "description": "Check a PDF against PDF/UA and WCAG structure checks, run veraPDF when available, and export findings with optional metadata remediation.",
        "accept": [".pdf"], "multiple": False, "output": ".zip", "operation": "pdf_accessibility_audit",
        "icon": "accessibility", "popular": False,
        "options": [
            {"key": "standard", "label": "Standard", "type": "select", "default": "pdfua",
             "choices": [["pdfua", "PDF/UA-1 structure"], ["wcag", "WCAG 2.2 document checks"]]},
            {"key": "remediate", "label": "Apply safe metadata fixes", "type": "select", "default": "1",
             "choices": [["1", "Yes - set title and language"], ["0", "No - audit only"]]},
        ],
    },
    {
        "id": "batch-auto-rename", "name": "Batch Auto-Rename", "category": "organize",
        "description": "Read document content and OCR images to rename a batch of files by date, vendor, document type and index; download renamed files and a CSV manifest.",
        "accept": [".pdf", ".docx", ".xlsx", ".pptx", ".txt", ".png", ".jpg", ".jpeg", ".tif", ".tiff"],
        "multiple": True, "output": ".zip", "operation": "batch_auto_rename",
        "icon": "tags", "popular": False,
        "options": [
            {"key": "pattern", "label": "Filename pattern", "type": "text", "default": "{date}_{vendor}_{doctype}_{index}",
             "placeholder": "Use {date} {vendor} {doctype} {index} {title}"},
            {"key": "use_ocr", "label": "OCR images", "type": "select", "default": "auto",
             "choices": [["auto", "Use OCR when available"], ["off", "Filename and metadata only"]]},
            {"key": "start_index", "label": "Start index", "type": "number", "default": "1", "min": 1, "max": 9999, "step": 1},
            {"key": "dry_run", "label": "Output", "type": "select", "default": "rename",
             "choices": [["rename", "Renamed files + manifest"], ["manifest", "Manifest only"]]},
        ],
    },
    {
        "id": "einvoice-pdf-xml", "name": "E-Invoice PDF + XML", "category": "office",
        "description": "Generate an EN 16931 / Factur-X CII XML invoice and attach it to a PDF/A-3 e-invoice with validation report.",
        "accept": [".pdf"], "multiple": False, "output": ".zip", "operation": "einvoice_pdf_xml",
        "icon": "receipt", "popular": False,
        "options": [
            {"key": "standard", "label": "Standard", "type": "select", "default": "factur-x",
             "choices": [["factur-x", "Factur-X / ZUGFeRD (CII)"], ["xrechnung", "XRechnung (CII profile)"]]},
            {"key": "profile", "label": "Profile", "type": "select", "default": "basicwl",
             "choices": [["minimum", "MINIMUM"], ["basicwl", "BASIC WL"], ["en16931", "EN 16931 (COMFORT)"], ["extended", "EXTENDED"]]},
            {"key": "currency", "label": "Currency", "type": "select", "default": "EUR",
             "choices": [["EUR", "EUR"], ["INR", "INR"], ["USD", "USD"], ["GBP", "GBP"]]},
            {"key": "invoice_number", "label": "Invoice number", "type": "text", "default": "", "placeholder": "Auto-detected from PDF"},
            {"key": "invoice_date", "label": "Invoice date", "type": "text", "default": "", "placeholder": "YYYY-MM-DD - auto-detected"},
            {"key": "seller", "label": "Seller name", "type": "text", "default": "", "placeholder": "Auto-detected from PDF"},
            {"key": "buyer", "label": "Buyer name", "type": "text", "default": "", "placeholder": "Auto-detected from PDF"},
            {"key": "total", "label": "Invoice total", "type": "text", "default": "", "placeholder": "Auto-detected from PDF"},
            {"key": "vat_rate", "label": "VAT / GST rate (%)", "type": "text", "default": "0", "placeholder": "e.g. 19"},
        ],
    },
    {
        "id": "resume-ats-check", "name": "Resume ATS Check", "category": "office",
        "description": "Parse a resume, run real ATS checks on contact details, sections, dates, tables and keyword coverage, and export an explainable report.",
        "accept": [".pdf", ".docx"], "multiple": False, "output": ".zip", "operation": "resume_ats_check",
        "icon": "user-check", "popular": False,
        "options": [
            {"key": "keywords", "label": "Job keywords (comma separated)", "type": "text", "default": "",
             "placeholder": "e.g. Python, SQL, project management"},
            {"key": "target_role", "label": "Target role", "type": "text", "default": "", "placeholder": "Optional role title"},
        ],
    },
    {
        "id": "contract-diff-ledger", "name": "Contract Diff Ledger", "category": "office",
        "description": "Compare two contract versions clause by clause and export an Excel ledger with change type, similarity, page references and reviewer columns.",
        "accept": [".pdf", ".docx"], "multiple": True, "output": ".xlsx", "operation": "contract_diff_ledger",
        "icon": "file-diff", "popular": False,
        "options": [
            {"key": "sensitivity", "label": "Matching sensitivity", "type": "select", "default": "balanced",
             "choices": [["strict", "Strict (exact clause matching)"], ["balanced", "Balanced"], ["loose", "Loose (renumbered clauses)"]]},
            {"key": "include_visual", "label": "Visual layout diff", "type": "select", "default": "0",
             "choices": [["0", "Text ledger only"], ["1", "Include rendered page-change sheet"]]},
            {"key": "reviewer", "label": "Reviewer name", "type": "text", "default": "", "placeholder": "Optional reviewer"},
        ],
    },
    {
        "id": "developer-api", "name": "Developer API", "category": "developer",
        "description": "Create and manage scoped API keys for the File to PDF job API, inspect rate limits and test authenticated endpoints from a secure studio.",
        "accept": [], "multiple": False, "output": ".json", "operation": "developer_api",
        "icon": "code", "popular": False, "options": [],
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
