import type { CSSProperties } from "react";

export type MascotName = "squish" | "stitch" | "snip" | "spark" | "morph" | "vault";

export type ToolOption = {
  key: string;
  label: string;
  type: "text" | "select" | "number" | "password" | "hidden" | "range";
  default?: string;
  value?: string;
  placeholder?: string;
  choices?: [string, string][];
  min?: number;
  max?: number;
  step?: number;
};

export type WorkspaceSpecial =
  | "merge"
  | "compress"
  | "split"
  | "ai"
  | "ocr"
  | "convert"
  | "protect"
  | "form"
  | "generic";

export type Tool = {
  id: string;
  name: string;
  category: string;
  description: string;
  accept: string[];
  multiple: boolean;
  output: string;
  popular: boolean;
  options: ToolOption[];
  mascot: MascotName;
  accent: string;
  accentSoft: string;
  special: WorkspaceSpecial;
  serverOnly?: boolean;
  extra?: boolean;
  pro?: boolean;
  /** Advanced paid tool that renders inside the 3-pane studio workspace. */
  studio?: boolean;
};

export type MascotMeta = {
  id: MascotName;
  name: string;
  role: string;
  color: string;
  soft: string;
  highlight: string;
  initial: string;
};

export const MASCOTS: Record<MascotName, MascotMeta> = {
  squish: {
    id: "squish",
    name: "Squish",
    role: "Compression helper",
    color: "#3A5644",
    soft: "#E2ECD9",
    highlight: "#D8F36B",
    initial: "S",
  },
  stitch: {
    id: "stitch",
    name: "Stitch",
    role: "Merge helper",
    color: "#2327D6",
    soft: "#E0E1FF",
    highlight: "#A9ACFF",
    initial: "T",
  },
  snip: {
    id: "snip",
    name: "Snip",
    role: "Split helper",
    color: "#E02E2E",
    soft: "#FADDD7",
    highlight: "#FFB19B",
    initial: "N",
  },
  spark: {
    id: "spark",
    name: "Spark",
    role: "AI & OCR helper",
    color: "#F5A822",
    soft: "#FCEBC6",
    highlight: "#FFE28A",
    initial: "K",
  },
  morph: {
    id: "morph",
    name: "Morph",
    role: "Convert helper",
    color: "#758A89",
    soft: "#DDE7E4",
    highlight: "#BFD3CE",
    initial: "M",
  },
  vault: {
    id: "vault",
    name: "Vault",
    role: "Protect & sign helper",
    color: "#060606",
    soft: "#E2DED8",
    highlight: "#C6B6B5",
    initial: "V",
  },
};

export const CATEGORIES = [
  { id: "all", name: "All tools" },
  { id: "organize", name: "Organize PDF" },
  { id: "optimize", name: "Optimize PDF" },
  { id: "convert-from-pdf", name: "Convert from PDF" },
  { id: "convert-to-pdf", name: "Convert to PDF" },
  { id: "security", name: "Security & Sign" },
    { id: "edit", name: "Edit PDF" },
    { id: "image", name: "Image tools" },
    { id: "office", name: "Office tools" },
    { id: "developer", name: "Developer" },
  ];

const MASCOT_BY_ID: Record<string, MascotName> = {
  "merge-pdf": "stitch",
  "split-pdf": "snip",
  "extract-pdf-pages": "snip",
  "rotate-pdf": "stitch",
  "add-page-numbers": "stitch",
  "compress-pdf": "squish",
  "summarize-pdf": "spark",
  "inspect-pdf": "morph",
  "pdf-to-png": "morph",
  "pdf-to-jpg": "morph",
  "pdf-to-text": "morph",
  "pdf-to-docx": "morph",
  "image-to-pdf": "morph",
  "docx-to-pdf": "morph",
  "pptx-to-pdf": "morph",
  "txt-to-pdf": "morph",
  "protect-pdf": "vault",
  "unlock-pdf": "vault",
  "jpg-to-png": "morph",
  "png-to-jpg": "morph",
  "webp-to-png": "morph",
  "image-to-webp": "morph",
  "resize-image": "morph",
  "docx-to-text": "spark",
  "pptx-to-text": "spark",
  "txt-to-docx": "spark",
  "csv-to-xlsx": "spark",
  "xlsx-to-csv": "spark",
  "bates-number": "snip",
  "crop-repair": "morph",
  "form-filler": "stitch",
  "print-studio": "squish",
  "edit-pdf": "stitch",
  "bank-to-excel": "spark",
  "office-convert": "morph",
  "scan-enhance": "morph",
  "esign-studio": "vault",
  "mail-merge": "spark",
  "study-ai": "spark",
  "translate-pdf": "morph",
  "redact-audit": "vault",
};

const SPECIAL_BY_ID: Record<string, WorkspaceSpecial> = {
  "merge-pdf": "merge",
  "compress-pdf": "compress",
  "split-pdf": "split",
  "summarize-pdf": "ai",
  "ai-pdf": "ai",
  "ocr-pdf": "ocr",
  "convert-pdf": "convert",
  "protect-sign": "protect",
  "form-filler": "form",
  "office-convert": "convert",
  "esign-studio": "protect",
  "study-ai": "ai",
};

function makeTool(
  input: Omit<Tool, "mascot" | "accent" | "accentSoft" | "special" | "options"> & {
    options?: ToolOption[];
    special?: WorkspaceSpecial;
  },
): Tool {
  const mascot = MASCOT_BY_ID[input.id] ?? "morph";
  const meta = MASCOTS[mascot];
  return {
    ...input,
    options: input.options ?? [],
    mascot,
    accent: meta.color,
    accentSoft: meta.soft,
    special: input.special ?? SPECIAL_BY_ID[input.id] ?? "generic",
  };
}

export const TOOLS: Tool[] = [
  makeTool({
    id: "merge-pdf",
    name: "Merge PDF",
    category: "organize",
    description: "Combine multiple PDF files into one document.",
    accept: [".pdf"],
    multiple: true,
    output: ".pdf",
    popular: true,
  }),
  makeTool({
    id: "split-pdf",
    name: "Split PDF",
    category: "organize",
    description: "Separate every page into its own PDF file.",
    accept: [".pdf"],
    multiple: false,
    output: ".zip",
    popular: false,
  }),
  makeTool({
    id: "split-pdf-by-size",
    name: "Split by Size",
    category: "organize",
    description: "Split a PDF into parts under a target size (like 2 MB) for portals and uploads.",
    accept: [".pdf"],
    multiple: false,
    output: ".zip",
    popular: true,
    options: [
      { key: "max_mb", label: "Max size per part (MB)", type: "number", default: "2", min: 0.5, max: 100, step: 0.5 },
    ],
  }),
  makeTool({
    id: "remove-blank-pages",
    name: "Remove Blank Pages",
    category: "organize",
    description: "Detect and remove blank or near-empty pages from a PDF automatically.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: true,
  }),
  makeTool({
    id: "id-card-maker",
    name: "ID Card Maker",
    category: "image",
    description: "Create a printable ID card PDF from a photo and your details (local).",
    accept: [".jpg", ".jpeg", ".png", ".webp"],
    multiple: false,
    output: ".pdf",
    popular: true,
    options: [
      { key: "full_name", label: "Full name", type: "text", default: "", placeholder: "Your name" },
      { key: "id_number", label: "ID number", type: "text", default: "", placeholder: "ID-12345" },
      { key: "role", label: "Role / Title", type: "text", default: "", placeholder: "Student / Staff" },
      { key: "org", label: "Organization", type: "text", default: "File to PDF", placeholder: "Company / School" },
    ],
  }),
  makeTool({
    id: "extract-pdf-pages",
    name: "Extract PDF Pages",
    category: "organize",
    description: "Keep only the pages you need in a new PDF.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    options: [
      { key: "pages", label: "Pages to keep", type: "text", default: "1", placeholder: "e.g. 1,3-5" },
    ],
  }),
  makeTool({
    id: "rotate-pdf",
    name: "Rotate PDF",
    category: "organize",
    description: "Rotate all pages or select specific page numbers.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    options: [
      {
        key: "angle",
        label: "Rotation",
        type: "select",
        default: "90",
        choices: [
          ["90", "90° clockwise"],
          ["180", "180°"],
          ["270", "270° clockwise"],
        ],
      },
      { key: "pages", label: "Pages", type: "text", default: "", placeholder: "All pages — e.g. 1,3-5" },
    ],
  }),
  makeTool({
    id: "add-page-numbers",
    name: "Add Page Numbers",
    category: "organize",
    description: "Add clean page numbers to every page of a PDF.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    options: [
      {
        key: "font_size",
        label: "Font size",
        type: "select",
        default: "11",
        choices: [
          ["9", "Small (9 pt)"],
          ["11", "Standard (11 pt)"],
          ["14", "Large (14 pt)"],
        ],
      },
      { key: "start_number", label: "Start at page", type: "number", default: "1", placeholder: "1" },
    ],
  }),
  makeTool({
    id: "compress-pdf",
    name: "Compress PDF",
    category: "optimize",
    description: "Recompress PDF content streams to reduce size.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: true,
  }),
  makeTool({
    id: "summarize-pdf",
    name: "Summarize PDF",
    category: "optimize",
    description: "Create a concise summary from a PDF's key sentences — locally, with no external AI service.",
    accept: [".pdf"],
    multiple: false,
    output: ".txt",
    popular: true,
    options: [
      {
        key: "sentences",
        label: "Summary sentences",
        type: "select",
        default: "5",
        choices: [
          ["3", "3 sentences"],
          ["5", "5 sentences"],
          ["8", "8 sentences"],
        ],
      },
    ],
  }),
  makeTool({
    id: "inspect-pdf",
    name: "Inspect PDF",
    category: "optimize",
    description: "Generate a report with pages, metadata and size.",
    accept: [".pdf"],
    multiple: false,
    output: ".txt",
    popular: false,
  }),
  makeTool({
    id: "pdf-to-png",
    name: "PDF to PNG",
    category: "convert-from-pdf",
    description: "Render every PDF page as a sharp PNG image.",
    accept: [".pdf"],
    multiple: false,
    output: ".zip",
    popular: true,
    options: [
      {
        key: "dpi",
        label: "Resolution",
        type: "select",
        default: "150",
        choices: [
          ["96", "Standard (96 DPI)"],
          ["150", "High (150 DPI)"],
          ["300", "Print (300 DPI)"],
        ],
      },
    ],
  }),
  makeTool({
    id: "pdf-to-jpg",
    name: "PDF to JPG",
    category: "convert-from-pdf",
    description: "Export each PDF page as a lightweight JPG image.",
    accept: [".pdf"],
    multiple: false,
    output: ".zip",
    popular: true,
    options: [
      {
        key: "dpi",
        label: "Resolution",
        type: "select",
        default: "150",
        choices: [
          ["96", "Standard (96 DPI)"],
          ["150", "High (150 DPI)"],
          ["300", "Print (300 DPI)"],
        ],
      },
      {
        key: "quality",
        label: "JPG quality",
        type: "select",
        default: "85",
        choices: [
          ["70", "Smaller file"],
          ["85", "Balanced"],
          ["95", "Highest quality"],
        ],
      },
    ],
  }),
  makeTool({
    id: "pdf-to-text",
    name: "PDF to Text",
    category: "convert-from-pdf",
    description: "Extract selectable text from a PDF document.",
    accept: [".pdf"],
    multiple: false,
    output: ".txt",
    popular: true,
  }),
  makeTool({
    id: "pdf-to-docx",
    name: "PDF to DOCX",
    category: "convert-from-pdf",
    description: "Create an editable Word document from a PDF's text.",
    accept: [".pdf"],
    multiple: false,
    output: ".docx",
    popular: false,
  }),
  makeTool({
    id: "image-to-pdf",
    name: "Image to PDF",
    category: "convert-to-pdf",
    description: "Place images into a single PDF document.",
    accept: [".jpg", ".jpeg", ".png", ".webp", ".bmp"],
    multiple: true,
    output: ".pdf",
    popular: true,
  }),
  makeTool({
    id: "docx-to-pdf",
    name: "DOCX to PDF",
    category: "convert-to-pdf",
    description: "Create a readable PDF from Word text and tables.",
    accept: [".docx"],
    multiple: false,
    output: ".pdf",
    popular: true,
  }),
  makeTool({
    id: "pptx-to-pdf",
    name: "PPTX to PDF",
    category: "convert-to-pdf",
    description: "Create a readable PDF from slide text (layout and images are not preserved).",
    accept: [".pptx"],
    multiple: false,
    output: ".pdf",
    popular: false,
  }),
  makeTool({
    id: "txt-to-pdf",
    name: "Text to PDF",
    category: "convert-to-pdf",
    description: "Create a clean PDF from plain text or Markdown.",
    accept: [".txt", ".md"],
    multiple: false,
    output: ".pdf",
    popular: false,
  }),
  makeTool({
    id: "protect-pdf",
    name: "Protect PDF",
    category: "security",
    description: "Encrypt a PDF with a password using AES-256.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    serverOnly: true,
    options: [
      {
        key: "password",
        label: "Password",
        type: "password",
        default: "",
        placeholder: "At least 4 characters",
      },
    ],
  }),
  makeTool({
    id: "unlock-pdf",
    name: "Unlock PDF",
    category: "security",
    description: "Remove password protection from a PDF you can open.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    serverOnly: true,
    options: [
      {
        key: "password",
        label: "Current password",
        type: "password",
        default: "",
        placeholder: "Leave empty if there is no password",
      },
    ],
  }),
  makeTool({
    id: "jpg-to-png",
    name: "JPG to PNG",
    category: "image",
    description: "Convert JPEG photos to lossless PNG files.",
    accept: [".jpg", ".jpeg"],
    multiple: false,
    output: ".png",
    popular: true,
    options: [{ key: "format", label: "Output", value: "PNG", type: "hidden" }],
  }),
  makeTool({
    id: "png-to-jpg",
    name: "PNG to JPG",
    category: "image",
    description: "Convert PNG artwork to a compact JPEG.",
    accept: [".png"],
    multiple: false,
    output: ".jpg",
    popular: true,
    options: [
      { key: "format", label: "Output", value: "JPEG", type: "hidden" },
      {
        key: "quality",
        label: "Quality",
        type: "select",
        default: "90",
        choices: [
          ["75", "Smaller file"],
          ["90", "Balanced"],
          ["98", "Highest quality"],
        ],
      },
    ],
  }),
  makeTool({
    id: "webp-to-png",
    name: "WEBP to PNG",
    category: "image",
    description: "Turn WebP images into widely supported PNGs.",
    accept: [".webp"],
    multiple: false,
    output: ".png",
    popular: false,
    options: [{ key: "format", label: "Output", value: "PNG", type: "hidden" }],
  }),
  makeTool({
    id: "image-to-webp",
    name: "Image to WEBP",
    category: "image",
    description: "Convert images to modern, efficient WebP.",
    accept: [".jpg", ".jpeg", ".png", ".webp", ".bmp"],
    multiple: false,
    output: ".webp",
    popular: false,
    options: [
      { key: "format", label: "Output", value: "WEBP", type: "hidden" },
      {
        key: "quality",
        label: "Quality",
        type: "select",
        default: "85",
        choices: [
          ["70", "Smaller file"],
          ["85", "Balanced"],
          ["95", "Highest quality"],
        ],
      },
    ],
  }),
  makeTool({
    id: "resize-image",
    name: "Resize Image",
    category: "image",
    description: "Scale an image by width, height or both, preserving proportions by default.",
    accept: [".jpg", ".jpeg", ".png", ".webp", ".bmp"],
    multiple: false,
    output: ".png",
    popular: false,
    options: [
      { key: "width", label: "Width (px)", type: "number", default: "1200", placeholder: "Auto" },
      { key: "height", label: "Height (px)", type: "number", default: "", placeholder: "Auto" },
      {
        key: "keep_aspect",
        label: "Aspect ratio",
        type: "select",
        default: "1",
        choices: [
          ["1", "Keep proportions"],
          ["0", "Exact width × height"],
        ],
      },
    ],
  }),
  makeTool({
    id: "docx-to-text",
    name: "DOCX to Text",
    category: "office",
    description: "Extract clean text from a Word document.",
    accept: [".docx"],
    multiple: false,
    output: ".txt",
    popular: true,
  }),
  makeTool({
    id: "pptx-to-text",
    name: "PPTX to Text",
    category: "office",
    description: "Extract all text and tables from a PowerPoint, slide by slide.",
    accept: [".pptx"],
    multiple: false,
    output: ".txt",
    popular: false,
  }),
  makeTool({
    id: "txt-to-docx",
    name: "Text to DOCX",
    category: "office",
    description: "Turn plain text into an editable Word document.",
    accept: [".txt", ".md"],
    multiple: false,
    output: ".docx",
    popular: false,
  }),
  makeTool({
    id: "csv-to-xlsx",
    name: "CSV to XLSX",
    category: "office",
    description: "Convert a CSV file into a formatted spreadsheet.",
    accept: [".csv"],
    multiple: false,
    output: ".xlsx",
    popular: true,
    options: [{ key: "sheet", label: "Sheet name", type: "text", default: "Sheet1" }],
  }),
  makeTool({
    id: "xlsx-to-csv",
    name: "XLSX to CSV",
    category: "office",
    description: "Export a spreadsheet worksheet as CSV.",
    accept: [".xlsx"],
    multiple: false,
    output: ".csv",
    popular: false,
    options: [{ key: "sheet_index", label: "Worksheet number", type: "number", default: "1" }],
  }),
];

export const STUDIO_EXTRAS: Tool[] = [
  makeTool({
    id: "convert-pdf",
    name: "Convert PDF",
    category: "convert-from-pdf",
    description: "Turn PDFs into images, text, Word or HTML - or build a PDF from images and documents.",
    accept: [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".md", ".docx"],
    multiple: true,
    output: ".zip",
    popular: true,
    extra: true,
  }),
  makeTool({
    id: "ai-pdf",
    name: "AI PDF Chat",
    category: "optimize",
    description: "Ask questions about a PDF and get answers with page numbers - or pull out tables and action items.",
    accept: [".pdf", ".txt", ".md"],
    multiple: false,
    output: ".txt",
    popular: true,
    extra: true,
  }),
  makeTool({
    id: "ocr-pdf",
    name: "OCR PDF",
    category: "optimize",
    description: "Make scanned pages searchable and copyable with built-in OCR.",
    accept: [".pdf", ".png", ".jpg", ".jpeg"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    options: [
      {
        key: "language",
        label: "OCR language",
        type: "select",
        default: "eng",
        choices: [
          ["eng", "English"],
          ["spa", "Spanish"],
          ["fra", "French"],
          ["deu", "German"],
        ],
      },
    ],
  }),
  makeTool({
    id: "protect-sign",
    name: "Protect & Sign",
    category: "security",
    description: "Sign, watermark, clean metadata and lock your PDF with a password.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
  }),
  makeTool({
    id: "form-filler",
    name: "Form Filler",
    category: "organize",
    description: "Fill interactive PDF forms and flatten them so they can't be edited.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: true,
    extra: true,
  }),
  makeTool({
    id: "bates-number",
    name: "Bates Numbering",
    category: "organize",
    description: "Add legal page IDs like CASE-2026-0001 to every page.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    options: [
      { key: "prefix", label: "Bates prefix", type: "text", default: "CASE-2026-" },
      { key: "start", label: "Start number", type: "number", default: "1" },
      { key: "digits", label: "Number padding", type: "number", default: "4" },
      {
        key: "position",
        label: "Stamp position",
        type: "select",
        default: "bottom-right",
        choices: [
          ["bottom-right", "Bottom right"],
          ["bottom-center", "Bottom center"],
          ["bottom-left", "Bottom left"],
          ["top-right", "Top right"],
          ["top-center", "Top center"],
          ["top-left", "Top left"],
        ],
      },
      {
        key: "font_size",
        label: "Font size",
        type: "select",
        default: "10",
        choices: [
          ["8", "Small (8)"],
          ["10", "Standard (10)"],
          ["12", "Large (12)"],
        ],
      },
      { key: "header", label: "Header text", type: "text", default: "", placeholder: "Optional · {date} becomes today" },
      {
        key: "include_date",
        label: "Include date",
        type: "select",
        default: "0",
        choices: [
          ["0", "No"],
          ["1", "Yes · next to the Bates ID"],
        ],
      },
    ],
  }),
  makeTool({
    id: "crop-repair",
    name: "Crop & Repair",
    category: "optimize",
    description: "Trim margins, resize pages or rebuild a broken PDF.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    options: [
      { key: "top", label: "Top margin (mm)", type: "number", default: "0" },
      { key: "right", label: "Right margin (mm)", type: "number", default: "0" },
      { key: "bottom", label: "Bottom margin (mm)", type: "number", default: "0" },
      { key: "left", label: "Left margin (mm)", type: "number", default: "0" },
      {
        key: "target",
        label: "Resize target",
        type: "select",
        default: "keep",
        choices: [
          ["keep", "Keep original size"],
          ["a4", "A4"],
          ["letter", "US Letter"],
          ["kindle", "Kindle"],
        ],
      },
    ],
  }),
  makeTool({
    id: "print-studio",
    name: "Print Studio",
    category: "optimize",
    description: "Make booklets, 2/4/6-up study sheets, poster tiles or ink-saving inverted pages.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: true,
    extra: true,
    options: [
      {
        key: "mode",
        label: "Layout",
        type: "select",
        default: "2-up",
        choices: [
          ["2-up", "2-up · side by side"],
          ["4-up", "4-up · study sheet"],
          ["6-up", "6-up · handout"],
          ["booklet", "Booklet · saddle stitch"],
          ["poster", "Poster · tiled"],
          ["invert", "Invert · ink saver"],
        ],
      },
      {
        key: "page_size",
        label: "Paper",
        type: "select",
        default: "a4",
        choices: [
          ["a4", "A4"],
          ["letter", "US Letter"],
        ],
      },
      {
        key: "poster_grid",
        label: "Poster grid",
        type: "select",
        default: "2x2",
        choices: [
          ["2x2", "2 × 2"],
          ["3x3", "3 × 3"],
          ["2x3", "2 × 3"],
        ],
      },
    ],
  }),
  makeTool({
    id: "edit-pdf",
    name: "Edit PDF",
    category: "organize",
    description: "Find text and replace it in place, page by page.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: true,
    extra: true,
    options: [
      { key: "find", label: "Text to find", type: "text", default: "", placeholder: "e.g. Draft" },
      { key: "replace", label: "Replace with", type: "text", default: "", placeholder: "Leave empty to remove" },
    ],
  }),
  makeTool({
    id: "bank-to-excel",
    name: "Bank to Excel",
    category: "office",
    description: "Pull bank statement and invoice tables into a clean spreadsheet.",
    accept: [".pdf"],
    multiple: false,
    output: ".xlsx",
    popular: true,
    extra: true,
    pro: true,
    options: [
      {
        key: "format",
        label: "Output",
        type: "select",
        default: "xlsx",
        choices: [
          ["xlsx", "Excel (.xlsx)"],
          ["csv", "CSV"],
        ],
      },
      { key: "sheet", label: "Sheet name", type: "text", default: "Extracted" },
    ],
  }),
  makeTool({
    id: "office-convert",
    name: "Office Convert",
    category: "convert-from-pdf",
    description: "Convert between PDF and Word, PowerPoint, Excel, images and text in one workspace.",
    accept: [".pdf", ".docx", ".pptx", ".xlsx", ".txt", ".md", ".csv", ".png", ".jpg", ".jpeg", ".webp"],
    multiple: true,
    output: ".zip",
    popular: true,
    extra: true,
    pro: true,
  }),
  makeTool({
    id: "scan-enhance",
    name: "Scan Enhance",
    category: "image",
    description: "Clean phone photos: remove shadows, boost contrast and build a printable PDF.",
    accept: [".jpg", ".jpeg", ".png", ".webp", ".bmp", ".pdf"],
    multiple: true,
    output: ".pdf",
    popular: false,
    extra: true,
    options: [
      { key: "threshold", label: "Ink threshold", type: "range", default: "170", min: 80, max: 230, step: 5 },
      { key: "contrast", label: "Contrast boost", type: "range", default: "25", min: 0, max: 100, step: 5 },
    ],
  }),
  makeTool({
    id: "esign-studio",
    name: "E-Sign Studio",
    category: "security",
    description: "Draw or type a signature, watermark, scrub metadata and lock the PDF.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    pro: true,
  }),
  makeTool({
    id: "mail-merge",
    name: "Mail Merge",
    category: "office",
    description: "Turn one template PDF + a spreadsheet into hundreds of personalized PDFs.",
    accept: [".pdf", ".csv", ".xlsx"],
    multiple: true,
    output: ".zip",
    popular: true,
    extra: true,
    pro: true,
    options: [{ key: "limit", label: "Max documents", type: "number", default: "50" }],
  }),
  makeTool({
    id: "study-ai",
    name: "Study AI",
    category: "optimize",
    description: "Summarize a PDF, chat with it and pull out study notes with page citations.",
    accept: [".pdf", ".txt", ".md"],
    multiple: false,
    output: ".txt",
    popular: true,
    extra: true,
    pro: true,
  }),
  makeTool({
    id: "translate-pdf",
    name: "Translate PDF",
    category: "convert-from-pdf",
    description: "Translate a PDF's text and rebuild a clean PDF in the target language.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    pro: true,
    options: [
      {
        key: "language",
        label: "Target language",
        type: "select",
        default: "es",
        choices: [
          ["es", "Spanish"],
          ["fr", "French"],
          ["de", "German"],
          ["hi", "Hindi"],
          ["ar", "Arabic"],
          ["en", "English"],
        ],
      },
    ],
  }),
  makeTool({
    id: "redact-audit",
    name: "Redact Audit",
    category: "security",
    description: "Find emails, phones, IDs and card numbers, then permanently destroy them.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: true,
    extra: true,
    pro: true,
    serverOnly: true,
    options: [
      {
        key: "scan",
        label: "What to scan",
        type: "select",
        default: "all",
        choices: [
          ["all", "All PII patterns"],
          ["contact", "Emails & phone numbers"],
          ["financial", "Cards, IFSC & PAN"],
          ["identity", "Aadhaar, PAN & SSN"],
        ],
      },
      {
        key: "mode",
        label: "Mode",
        type: "select",
        default: "redact",
        choices: [
          ["redact", "Redact & rebuild"],
          ["audit", "Audit only (report)"],
        ],
      },
    ],
  }),
  makeTool({
    id: "organize-pdf",
    name: "Organize PDF",
    category: "organize",
    description: "Reorder, rotate and trim PDF pages in one clean workspace.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    serverOnly: true,
    options: [
      { key: "order", label: "Page order", type: "text", default: "", placeholder: "e.g. 3,1,2 or 2,1,3-4 (blank = keep order)" },
      {
        key: "rotation",
        label: "Rotate all pages",
        type: "select",
        default: "0",
        choices: [
          ["0", "No rotation"],
          ["90", "90 clockwise"],
          ["180", "180"],
          ["270", "270 clockwise"],
        ],
      },
      { key: "margin_mm", label: "Trim margins (mm)", type: "number", default: "0", min: 0, max: 50, step: 1 },
    ],
  }),
  makeTool({
    id: "repair-pdfa",
    name: "Repair & Archive",
    category: "optimize",
    description: "Rebuild a damaged PDF, clean its metadata and optimize its structure.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    serverOnly: true,
    options: [
      {
        key: "remove_metadata",
        label: "Remove metadata",
        type: "select",
        default: "1",
        choices: [
          ["1", "Yes - clean author and timestamps"],
          ["0", "Keep existing metadata"],
        ],
      },
    ],
  }),
  makeTool({
    id: "pdf-to-excel",
    name: "PDF to Excel",
    category: "convert-from-pdf",
    description: "Extract tables or text lines from a PDF into an editable Excel workbook.",
    accept: [".pdf"],
    multiple: false,
    output: ".xlsx",
    popular: false,
    extra: true,
    serverOnly: true,
    options: [
      {
        key: "mode",
        label: "Extraction mode",
        type: "select",
        default: "tables",
        choices: [
          ["tables", "Detect tables"],
          ["text", "Text lines"],
        ],
      },
      { key: "sheet", label: "Sheet name", type: "text", default: "Extracted" },
    ],
  }),
  makeTool({
    id: "pdf-to-ppt",
    name: "PDF to PPT",
    category: "convert-from-pdf",
    description: "Turn each PDF page into an editable PowerPoint slide or visual snapshot.",
    accept: [".pdf"],
    multiple: false,
    output: ".pptx",
    popular: false,
    extra: true,
    serverOnly: true,
    options: [
      {
        key: "layout",
        label: "Slide style",
        type: "select",
        default: "editable",
        choices: [
          ["editable", "Editable text boxes"],
          ["image", "Visual page snapshot"],
        ],
      },
    ],
  }),
  makeTool({
    id: "excel-to-pdf",
    name: "Excel to PDF",
    category: "convert-to-pdf",
    description: "Convert XLSX or CSV spreadsheets into clean printable PDFs.",
    accept: [".xlsx", ".csv"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    serverOnly: true,
    options: [
      {
        key: "orientation",
        label: "Page orientation",
        type: "select",
        default: "landscape",
        choices: [
          ["landscape", "Landscape"],
          ["portrait", "Portrait"],
        ],
      },
      {
        key: "paper",
        label: "Paper size",
        type: "select",
        default: "a4",
        choices: [
          ["a4", "A4"],
          ["letter", "US Letter"],
        ],
      },
    ],
  }),
  makeTool({
    id: "html-to-pdf",
    name: "Web to PDF",
    category: "convert-to-pdf",
    description: "Convert saved HTML files into clean printable PDF documents.",
    accept: [".html", ".htm"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    serverOnly: true,
    options: [
      {
        key: "paper",
        label: "Paper size",
        type: "select",
        default: "a4",
        choices: [
          ["a4", "A4"],
          ["letter", "US Letter"],
        ],
      },
    ],
  }),
  makeTool({
    id: "watermark-pdf",
    name: "Watermark PDF",
    category: "security",
    description: "Stamp text watermarks across every PDF page.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    serverOnly: true,
    options: [
      { key: "text", label: "Watermark text", type: "text", default: "CONFIDENTIAL", placeholder: "e.g. CONFIDENTIAL" },
      {
        key: "position",
        label: "Placement",
        type: "select",
        default: "diagonal",
        choices: [
          ["diagonal", "Diagonal"],
          ["center", "Centered"],
          ["tile", "Tiled across page"],
        ],
      },
      {
        key: "opacity",
        label: "Opacity",
        type: "select",
        default: "0.2",
        choices: [
          ["0.1", "Light"],
          ["0.2", "Balanced"],
          ["0.35", "Bold"],
        ],
      },
      {
        key: "color",
        label: "Color",
        type: "select",
        default: "gray",
        choices: [
          ["gray", "Gray"],
          ["red", "Red"],
          ["blue", "Blue"],
        ],
      },
    ],
  }),
  makeTool({
    id: "protect-unlock-pdf",
    name: "Lock & Unlock PDF",
    category: "security",
    description: "Encrypt a PDF with a password or remove a known password in one place.",
    accept: [".pdf"],
    multiple: false,
    output: ".pdf",
    popular: false,
    extra: true,
    serverOnly: true,
    options: [
      {
        key: "action",
        label: "Action",
        type: "select",
        default: "protect",
        choices: [
          ["protect", "Lock with password"],
          ["unlock", "Unlock PDF"],
        ],
      },
      { key: "password", label: "Password", type: "password", default: "", placeholder: "At least 4 characters" },
    ],
  }),
  makeTool({
      id: "pdf-to-word",
      name: "PDF to Word",
      category: "convert-from-pdf",
      description: "Convert PDF text into an editable Word document, page by page.",
      accept: [".pdf"],
      multiple: false,
      output: ".docx",
      popular: false,
      extra: true,
      serverOnly: true,
    }),
    makeTool({
      id: "delete-pages",
      name: "Delete Pages",
      category: "organize",
      description: "Remove selected pages from a PDF and keep the rest in order.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "pages", label: "Pages to delete", type: "text", placeholder: "e.g. 2,4-6" },
      ],
    }),
    makeTool({
      id: "add-blank-pages",
      name: "Add Blank Pages",
      category: "organize",
      description: "Insert blank pages before chosen pages, or append one at the end.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "pages", label: "Insert before page", type: "text", default: "", placeholder: "e.g. 3,7 (blank = append at end)" },
        { key: "size", label: "Blank page size", type: "select", default: "a4",
          choices: [["a4", "A4"], ["letter", "US Letter"], ["custom", "Custom size"]] },
        { key: "width_mm", label: "Custom width (mm)", type: "number", default: "210", min: 50, max: 500 },
        { key: "height_mm", label: "Custom height (mm)", type: "number", default: "297", min: 50, max: 500 },
      ],
    }),
    makeTool({
      id: "reverse-pages",
      name: "Reverse Page Order",
      category: "organize",
      description: "Flip a PDF so the last page becomes the first, and so on.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
    }),
    makeTool({
      id: "split-odd-even",
      name: "Split Odd / Even Pages",
      category: "organize",
      description: "Pull odd pages or even pages into their own PDF inside a ZIP.",
      accept: [".pdf"],
      multiple: false,
      output: ".zip",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "mode", label: "Pages to keep", type: "select", default: "odd",
          choices: [["odd", "Odd pages (1, 3, 5…)"], ["even", "Even pages (2, 4, 6…)"]] },
      ],
    }),
    makeTool({
      id: "add-text",
      name: "Add Text",
      category: "edit",
      description: "Overlay your own text at the top, bottom or centre of selected pages.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "text", label: "Text to add", type: "text", default: "", placeholder: "e.g. DRAFT — not for issuance" },
        { key: "position", label: "Position", type: "select", default: "bottom-center",
          choices: [
            ["top-left", "Top left"], ["top-center", "Top center"], ["top-right", "Top right"],
            ["bottom-left", "Bottom left"], ["bottom-center", "Bottom center"], ["bottom-right", "Bottom right"],
            ["center-left", "Centre left"], ["center-right", "Centre right"],
          ] },
        { key: "font_size", label: "Font size", type: "number", default: "12", min: 6, max: 72, step: 1 },
        { key: "color", label: "Colour", type: "select", default: "#111111",
          choices: [["#111111", "Near black"], ["#b91c1c", "Red"], ["#1d4ed8", "Blue"], ["#111827", "Black"]] },
        { key: "pages", label: "Pages", type: "text", default: "", placeholder: "All pages — e.g. 1,3-5" },
      ],
    }),
    makeTool({
      id: "annotate-pdf",
      name: "Annotate PDF",
      category: "edit",
      description: "Highlight, underline or strike through matching text across the document.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "text", label: "Text to find", type: "text", default: "", placeholder: "e.g. Draft" },
        { key: "annotation", label: "Annotation", type: "select", default: "highlight",
          choices: [["highlight", "Highlight"], ["underline", "Underline"], ["strikeout", "Strike through"]] },
        { key: "color", label: "Colour", type: "select", default: "yellow",
          choices: [["yellow", "Yellow"], ["red", "Red"], ["green", "Green"], ["blue", "Blue"]] },
        { key: "pages", label: "Pages", type: "text", default: "", placeholder: "All pages — e.g. 1,3-5" },
      ],
    }),
    makeTool({
      id: "bookmarks-pdf",
      name: "Add Bookmarks",
      category: "edit",
      description: "Build a clickable outline from the largest text on each page.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "mode", label: "Bookmark source", type: "select", default: "auto",
          choices: [["auto", "Auto — biggest text per page"], ["pages", "One bookmark per page"]] },
      ],
    }),
    makeTool({
      id: "header-footer",
      name: "Header & Footer",
      category: "edit",
      description: "Add a header or footer line with page numbers, placement and an optional rule.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "text", label: "Header / footer text", type: "text", default: "File to PDF", placeholder: "e.g. Confidential — Acme Ltd" },
        { key: "position", label: "Position", type: "select", default: "footer",
          choices: [["header", "Header"], ["footer", "Footer"]] },
        { key: "placement", label: "Placement", type: "select", default: "center",
          choices: [["left", "Left"], ["center", "Center"], ["right", "Right"]] },
        { key: "page_numbers", label: "Include page numbers", type: "select", default: "1", choices: [["1", "Yes"], ["0", "No"]] },
        { key: "font_size", label: "Font size", type: "number", default: "9", min: 6, max: 48, step: 1 },
        { key: "color", label: "Colour", type: "select", default: "#444444",
          choices: [["#444444", "Gray"], ["#111111", "Black"], ["#1d4ed8", "Blue"]] },
        { key: "line", label: "Draw a rule", type: "select", default: "0", choices: [["0", "No"], ["1", "Yes"]] },
        { key: "pages", label: "Pages", type: "text", default: "", placeholder: "All pages — e.g. 1,3-5" },
      ],
    }),
    makeTool({
      id: "flatten-pdf",
      name: "Flatten PDF",
      category: "edit",
      description: "Bake annotations and form fields into the page content so they cannot be moved.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
    }),
    makeTool({
      id: "pdf-to-html",
      name: "PDF to HTML",
      category: "convert-from-pdf",
      description: "Export PDF text, links and optional images as a clean, responsive HTML file.",
      accept: [".pdf"],
      multiple: false,
      output: ".html",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "images", label: "Include images", type: "select", default: "0",
          choices: [["0", "Text and links only"], ["1", "Embed images too"]] },
      ],
    }),
    makeTool({
      id: "pdf-to-epub",
      name: "PDF to EPUB",
      category: "convert-from-pdf",
      description: "Turn a PDF into a reflowable EPUB ebook with a table of contents.",
      accept: [".pdf"],
      multiple: false,
      output: ".epub",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "chapter_size", label: "Pages per chapter", type: "number", default: "4", min: 1, max: 20, step: 1 },
        { key: "title", label: "Book title", type: "text", default: "", placeholder: "Auto from file name" },
      ],
    }),
    makeTool({
      id: "pdf-to-social",
      name: "PDF to Social Images",
      category: "convert-from-pdf",
      description: "Resize PDF pages into story, post or banner images for social media.",
      accept: [".pdf"],
      multiple: false,
      output: ".zip",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "size", label: "Canvas", type: "select", default: "story",
          choices: [["story", "Story 1080 × 1920"], ["post", "Post 1080 × 1350"], ["banner", "Banner 1200 × 630"]] },
        { key: "format", label: "Format", type: "select", default: "jpg", choices: [["jpg", "JPG"], ["png", "PNG"]] },
        { key: "quality", label: "JPG quality", type: "select", default: "90",
          choices: [["70", "Smaller file"], ["85", "Balanced"], ["95", "Highest quality"]] },
      ],
    }),
    makeTool({
      id: "compare-pdf",
      name: "Compare PDF",
      category: "convert-from-pdf",
      description: "Diff two PDFs page by page and get a colour-coded HTML report of every change.",
      accept: [".pdf"],
      multiple: true,
      output: ".html",
      popular: false,
      extra: true,
      serverOnly: true,
    }),
    makeTool({
      id: "extract-form-data",
      name: "Extract Form Data",
      category: "office",
      description: "Pull fillable PDF form fields into CSV or Excel with page and field names.",
      accept: [".pdf"],
      multiple: false,
      output: ".csv",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "format", label: "Output format", type: "select", default: "csv",
          choices: [["csv", "CSV"], ["xlsx", "Excel (.xlsx)"]] },
        { key: "sheet", label: "Excel sheet name", type: "text", default: "Form data" },
      ],
    }),
    makeTool({
      id: "permissions-pdf",
      name: "Permissions PDF",
      category: "security",
      description: "Lock a PDF with a password and choose printing, copying, editing and annotation rights.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "user_password", label: "User password (to open)", type: "password", default: "", placeholder: "At least 4 characters" },
        { key: "owner_password", label: "Owner password (full access)", type: "password", default: "", placeholder: "Optional — defaults to user password" },
        { key: "allow_print", label: "Allow printing", type: "select", default: "1", choices: [["1", "Yes"], ["0", "No"]] },
        { key: "allow_copy", label: "Allow copying", type: "select", default: "0", choices: [["1", "Yes"], ["0", "No"]] },
        { key: "allow_modify", label: "Allow editing", type: "select", default: "0", choices: [["1", "Yes"], ["0", "No"]] },
        { key: "allow_annotate", label: "Allow commenting", type: "select", default: "0", choices: [["1", "Yes"], ["0", "No"]] },
        { key: "allow_forms", label: "Allow form filling", type: "select", default: "0", choices: [["1", "Yes"], ["0", "No"]] },
      ],
    }),
    makeTool({
      id: "duplicate-pages",
      name: "Duplicate Pages",
      category: "organize",
      description: "Copy selected pages and place the copies right after them.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "pages", label: "Pages to duplicate", type: "text", default: "", placeholder: "Leave blank to duplicate every page — e.g. 2,4-5" },
      ],
    }),
    makeTool({
      id: "crop-pages",
      name: "Crop Pages",
      category: "organize",
      description: "Trim margins off selected pages, either visually (crop box) or physically (media box).",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "pages", label: "Pages to crop", type: "text", default: "", placeholder: "Leave blank for all pages — e.g. 1,3-5" },
        { key: "mode", label: "Crop mode", type: "select", default: "cropbox",
          choices: [["cropbox", "Crop box (keep media box)"], ["trim", "Trim media box too"]] },
        { key: "left_mm", label: "Left margin (mm)", type: "number", default: "0", min: 0, max: 200, step: 1 },
        { key: "top_mm", label: "Top margin (mm)", type: "number", default: "0", min: 0, max: 200, step: 1 },
        { key: "right_mm", label: "Right margin (mm)", type: "number", default: "0", min: 0, max: 200, step: 1 },
        { key: "bottom_mm", label: "Bottom margin (mm)", type: "number", default: "0", min: 0, max: 200, step: 1 },
      ],
    }),
    makeTool({
      id: "clean-pdf",
      name: "Clean PDF",
      category: "security",
      description: "Strip metadata, annotations, links and embedded attachments for privacy.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      options: [
        { key: "remove_metadata", label: "Remove metadata", type: "select", default: "1", choices: [["1", "Yes"], ["0", "No"]] },
        { key: "remove_annotations", label: "Remove annotations", type: "select", default: "1", choices: [["1", "Yes"], ["0", "No"]] },
        { key: "remove_links", label: "Remove links", type: "select", default: "1", choices: [["1", "Yes"], ["0", "No"]] },
        { key: "remove_attachments", label: "Remove attachments", type: "select", default: "1", choices: [["1", "Yes"], ["0", "No"]] },
      ],
    }),
    // ---- MASTER UPGRADE: advanced paid studio tools -------------------------
    makeTool({
      id: "cmyk-preflight",
      name: "CMYK Preflight",
      category: "optimize",
      description: "Audit a PDF for print colour spaces, fonts and images, then convert it to a CMYK print PDF with Ghostscript and ICC profiles.",
      accept: [".pdf"],
      multiple: false,
      output: ".zip",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: true,
      options: [
        { key: "action", label: "Action", type: "select", default: "audit",
          choices: [["audit", "Audit only (PDF + JSON report)"], ["convert", "Audit + convert to CMYK PDF"]] },
        { key: "profile", label: "Output intent", type: "select", default: "coated_fogra39",
          choices: [["coated_fogra39", "Coated FOGRA39 (ISO 12647-2)"], ["default_cmyk", "Generic CMYK (printer default)"]] },
      ],
    }),
    makeTool({
      id: "cad-blueprint-pdf",
      name: "CAD Blueprint PDF",
      category: "convert-to-pdf",
      description: "Convert DXF drawings or PDF plans into a plot-ready blueprint PDF with sheet size, orientation and monochrome or blueprint theme.",
      accept: [".dxf", ".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: true,
      options: [
        { key: "paper_size", label: "Sheet size", type: "select", default: "a3",
          choices: [["a4", "A4"], ["a3", "A3"], ["letter", "Letter"]] },
        { key: "orientation", label: "Orientation", type: "select", default: "auto",
          choices: [["auto", "Auto"], ["portrait", "Portrait"], ["landscape", "Landscape"]] },
        { key: "theme", label: "Plot theme", type: "select", default: "blueprint",
          choices: [["blueprint", "Blueprint (white on blue)"], ["monochrome", "Monochrome line art"]] },
        { key: "dpi", label: "Rasterisation DPI", type: "select", default: "200",
          choices: [["150", "150 DPI"], ["200", "200 DPI"], ["300", "300 DPI"]] },
      ],
    }),
    makeTool({
      id: "pdf-accessibility-audit",
      name: "PDF Accessibility Audit",
      category: "optimize",
      description: "Check a PDF against PDF/UA and WCAG structure checks, run veraPDF when available, and export findings with optional metadata remediation.",
      accept: [".pdf"],
      multiple: false,
      output: ".zip",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: true,
      options: [
        { key: "standard", label: "Standard", type: "select", default: "pdfua",
          choices: [["pdfua", "PDF/UA-1 structure"], ["wcag", "WCAG 2.2 document checks"]] },
        { key: "remediate", label: "Apply safe metadata fixes", type: "select", default: "1",
          choices: [["1", "Yes - set title and language"], ["0", "No - audit only"]] },
      ],
    }),
    makeTool({
      id: "batch-auto-rename",
      name: "Batch Auto-Rename",
      category: "organize",
      description: "Read document content and OCR images to rename a batch of files by date, vendor, document type and index; download renamed files and a CSV manifest.",
      accept: [".pdf", ".docx", ".xlsx", ".pptx", ".txt", ".png", ".jpg", ".jpeg", ".tif", ".tiff"],
      multiple: true,
      output: ".zip",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      options: [
        { key: "pattern", label: "Filename pattern", type: "text", default: "{date}_{vendor}_{doctype}_{index}",
          placeholder: "Use {date} {vendor} {doctype} {index} {title}" },
        { key: "use_ocr", label: "OCR images", type: "select", default: "auto",
          choices: [["auto", "Use OCR when available"], ["off", "Filename and metadata only"]] },
        { key: "start_index", label: "Start index", type: "number", default: "1", min: 1, max: 9999, step: 1 },
        { key: "dry_run", label: "Output", type: "select", default: "rename",
          choices: [["rename", "Renamed files + manifest"], ["manifest", "Manifest only"]] },
      ],
    }),
    makeTool({
      id: "einvoice-pdf-xml",
      name: "E-Invoice PDF + XML",
      category: "office",
      description: "Generate an EN 16931 / Factur-X CII XML invoice and attach it to a PDF/A-3 e-invoice with validation report.",
      accept: [".pdf"],
      multiple: false,
      output: ".zip",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: true,
      options: [
        { key: "standard", label: "Standard", type: "select", default: "factur-x",
          choices: [["factur-x", "Factur-X / ZUGFeRD (CII)"], ["xrechnung", "XRechnung (CII profile)"]] },
        { key: "profile", label: "Profile", type: "select", default: "basicwl",
          choices: [["minimum", "MINIMUM"], ["basicwl", "BASIC WL"], ["en16931", "EN 16931 (COMFORT)"], ["extended", "EXTENDED"]] },
        { key: "currency", label: "Currency", type: "select", default: "EUR",
          choices: [["EUR", "EUR"], ["INR", "INR"], ["USD", "USD"], ["GBP", "GBP"]] },
        { key: "invoice_number", label: "Invoice number", type: "text", default: "", placeholder: "Auto-detected from PDF" },
        { key: "invoice_date", label: "Invoice date", type: "text", default: "", placeholder: "YYYY-MM-DD - auto-detected" },
        { key: "seller", label: "Seller name", type: "text", default: "", placeholder: "Auto-detected from PDF" },
        { key: "buyer", label: "Buyer name", type: "text", default: "", placeholder: "Auto-detected from PDF" },
        { key: "total", label: "Invoice total", type: "text", default: "", placeholder: "Auto-detected from PDF" },
        { key: "vat_rate", label: "VAT / GST rate (%)", type: "text", default: "0", placeholder: "e.g. 19" },
      ],
    }),
    makeTool({
      id: "resume-ats-check",
      name: "Resume ATS Check",
      category: "office",
      description: "Parse a resume, run real ATS checks on contact details, sections, dates, tables and keyword coverage, and export an explainable report.",
      accept: [".pdf", ".docx"],
      multiple: false,
      output: ".zip",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      options: [
        { key: "keywords", label: "Job keywords (comma separated)", type: "text", default: "",
          placeholder: "e.g. Python, SQL, project management" },
        { key: "target_role", label: "Target role", type: "text", default: "", placeholder: "Optional role title" },
      ],
    }),
    makeTool({
      id: "contract-diff-ledger",
      name: "Contract Diff Ledger",
      category: "office",
      description: "Compare two contract versions clause by clause and export an Excel ledger with change type, similarity, page references and reviewer columns.",
      accept: [".pdf", ".docx"],
      multiple: true,
      output: ".xlsx",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: true,
      options: [
        { key: "sensitivity", label: "Matching sensitivity", type: "select", default: "balanced",
          choices: [["strict", "Strict (exact clause matching)"], ["balanced", "Balanced"], ["loose", "Loose (renumbered clauses)"]] },
        { key: "include_visual", label: "Visual layout diff", type: "select", default: "0",
          choices: [["0", "Text ledger only"], ["1", "Include rendered page-change sheet"]] },
        { key: "reviewer", label: "Reviewer name", type: "text", default: "", placeholder: "Optional reviewer" },
      ],
    }),
    makeTool({
      id: "developer-api",
      name: "Developer API",
      category: "developer",
      description: "Create and manage scoped API keys for the File to PDF job API, inspect rate limits and test authenticated endpoints from a secure studio.",
      accept: [],
      multiple: false,
      output: ".json",
      popular: false,
      extra: true,
      serverOnly: false,
      studio: true,
      pro: true,
    }),
    makeTool({
      id: "pdf-link-checker",
      name: "PDF Link Checker",
      category: "optimize",
      description: "Extract, test and fix internal and external PDF links with live HTTP status and an exportable report.",
      accept: [".pdf"],
      multiple: false,
      output: ".xlsx",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: false,
      special: "generic",
      options: [
        { key: "check_external", label: "Check external links", type: "select", default: "1", choices: [["1", "Yes - test HTTP status"], ["0", "No - list only"]] },
        { key: "timeout", label: "Timeout (seconds)", type: "select", default: "8", choices: [["5", "5 seconds"], ["8", "8 seconds"], ["12", "12 seconds"]] },
        { key: "broken_only", label: "Report filter", type: "select", default: "0", choices: [["0", "All links"], ["1", "Broken/redirected only"]] },
      ],
    }),
    makeTool({
      id: "pdf-reader-notes",
      name: "PDF Reader & Notes",
      category: "edit",
      description: "Read PDFs in a distraction-free studio with highlights, margin notes and one-click export to Markdown, Word or annotated PDF.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: false,
      special: "generic",
      options: [
        { key: "theme", label: "Reader theme", type: "select", default: "paper", choices: [["paper", "Paper Cream"], ["white", "Crisp White"], ["slate", "Night Slate"]] },
        { key: "export_format", label: "Export format", type: "select", default: "annotated_pdf", choices: [["annotated_pdf", "Annotated PDF"], ["markdown", "Markdown notes"], ["docx", "Word notes"]] },
        { key: "notes_json", label: "Notes payload", type: "text", default: "[]" },
      ],
    }),
    makeTool({
      id: "create-pdf-form",
      name: "Create PDF Form",
      category: "edit",
      description: "Build a real AcroForm PDF with text, checkbox, radio, dropdown, date and signature fields, snap grid IDs and required rules.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: true,
      special: "generic",
      options: [
        { key: "fields_json", label: "Form fields (JSON)", type: "text", default: "[]" },
        { key: "page_size", label: "Page size (blank form)", type: "select", default: "A4", choices: [["A4", "A4"], ["Letter", "US Letter"], ["source", "Use source PDF size"]] },
      ],
    }),
    makeTool({
      id: "pdf-portfolio",
      name: "PDF Portfolio",
      category: "security",
      description: "Bundle PDFs and attachments into one portfolio with a cover sheet, embedded file tree and optional AES-256 encryption.",
      accept: [".pdf", ".docx", ".xlsx", ".csv", ".txt", ".png", ".jpg", ".jpeg", ".dxf"],
      multiple: true,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: true,
      special: "generic",
      options: [
        { key: "portfolio_title", label: "Portfolio title", type: "text", default: "Fileora Portfolio" },
        { key: "cover_note", label: "Cover note", type: "text", default: "Bundled by Fileora" },
        { key: "password", label: "Encrypt (optional)", type: "password", default: "" },
      ],
    }),
    makeTool({
      id: "qr-verify-stamp",
      name: "QR Verify Stamp",
      category: "security",
      description: "Stamp a SHA-256 verification QR into a PDF. Scanning opens a Fileora verify page for the document hash.",
      accept: [".pdf"],
      multiple: false,
      output: ".pdf",
      popular: false,
      extra: true,
      serverOnly: true,
      studio: true,
      pro: true,
      special: "generic",
      options: [
        { key: "stamp_position", label: "Stamp position", type: "select", default: "bottom-right", choices: [["bottom-right", "Bottom right"], ["bottom-left", "Bottom left"], ["top-right", "Top right"], ["top-left", "Top left"]] },
        { key: "stamp_label", label: "Stamp label", type: "text", default: "Scan to verify" },
        { key: "base_url", label: "Verify base URL", type: "text", default: "https://www.filetopdf.in" },
      ],
    }),
  ];

export const ALL_TOOLS = [...TOOLS, ...STUDIO_EXTRAS];
export const TOOL_MAP: Record<string, Tool> = Object.fromEntries(ALL_TOOLS.map((tool) => [tool.id, tool]));
export const POPULAR_TOOLS = TOOLS.filter((tool) => tool.popular);
export const ALL_SLUGS = ALL_TOOLS.map((tool) => tool.id);

// Guests may use only this starter set. Keep in sync with
// fileora/tools.py GUEST_TOOL_IDS; the server enforces page access too.
export const GUEST_TOOL_IDS = ["merge-pdf", "split-pdf", "compress-pdf"] as const;
const GUEST_TOOL_SET = new Set<string>(GUEST_TOOL_IDS);

export function isGuestTool(toolId: string): boolean {
  return GUEST_TOOL_SET.has(toolId);
}

export function getTool(id: string): Tool | undefined {
  return TOOL_MAP[id];
}

export function coverId(id: string): string {
  if (id === "convert-pdf") return "pdf-to-docx";
  if (id === "ai-pdf") return "summarize-pdf";
  if (id === "ocr-pdf") return "pdf-to-text";
  if (id === "protect-sign") return "protect-pdf";
  return id;
}

export function coverSrc(id: string): string {
  return `/images/tools/${id}.svg`;
}

export function samplePath(tool: Tool): string {
  if (tool.id === "ocr-pdf") return "/static/samples/sample-scanned.pdf";
  if (tool.id === "split-pdf" || tool.id === "extract-pdf-pages") return "/static/samples/sample-multipage.pdf";
  if (tool.id === "print-studio") return "/static/samples/sample-multipage.pdf";
  if (tool.id === "scan-enhance") return "/static/samples/sample.jpg";
  if (tool.id === "form-filler") return "/static/samples/sample-form.pdf";
  const accept = tool.accept;
  const normalized = tool.id === "image-to-pdf" || tool.accept.some((ext) => [".jpg", ".jpeg", ".png", ".webp", ".bmp"].includes(ext))
    ? tool.id === "image-to-pdf"
      ? [".jpg"]
      : accept
    : accept;
  if (tool.id === "jpg-to-png") return "/static/samples/sample.jpg";
  if (tool.id === "image-to-pdf") return "/static/samples/sample.jpg";
  if (tool.id === "png-to-jpg") return "/static/samples/sample.png";
  if (tool.id === "webp-to-png") return "/static/samples/sample.webp";
  if (tool.id === "image-to-webp") return "/static/samples/sample.png";
  if (tool.id === "resize-image") return "/static/samples/sample.jpg";
  if (normalized.includes(".pdf")) return "/static/samples/sample.pdf";
  if (normalized.includes(".docx")) return "/static/samples/sample.docx";
  if (normalized.includes(".pptx")) return "/static/samples/sample.pptx";
  if (normalized.includes(".xlsx")) return "/static/samples/sample.xlsx";
  if (normalized.includes(".csv")) return "/static/samples/sample.csv";
  if (normalized.includes(".txt") || normalized.includes(".md")) {
    return tool.id === "txt-to-docx" ? "/static/samples/sample.txt" : "/static/samples/sample.txt";
  }
  return "/static/samples/sample.pdf";
}

export function sampleName(tool: Tool): string {
  const path = samplePath(tool);
  return path.split("/").pop() || "sample.pdf";
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot).toLowerCase();
}

export function stripExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? name : name.slice(0, dot);
}

export function categoryName(id: string): string {
  return CATEGORIES.find((category) => category.id === id)?.name ?? "Tool";
}

export function accentStyle(tool: Pick<Tool, "accent" | "accentSoft" | "mascot">): CSSProperties {
  return {
    ["--tool-accent" as string]: tool.accent,
    ["--tool-accent-soft" as string]: tool.accentSoft,
    ["--tool-highlight" as string]: MASCOTS[tool.mascot].highlight,
  };
}
