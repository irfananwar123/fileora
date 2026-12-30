import { ALL_TOOLS, type Tool } from "./tools";
import { SEO_PRESETS, type SeoPreset, getPresetTool } from "./seo-presets";

export type ToolCategory = "Optimize" | "Organize" | "Convert" | "AI & Study" | "Security & Sign" | "Edit" | "Image" | "Office";

export type ToolFaq = { question: string; answer: string };

export type ToolSeo = {
  title: string;
  description: string;
  h1: string;
  subtitle: string;
  keywords: string[];
};

export type ToolConfig = {
  slug: string;
  name: string;
  category: ToolCategory;
  isPro: boolean;
  seo: ToolSeo;
  faqs: ToolFaq[];
  source: Tool | undefined;
  preset?: SeoPreset;
};

/**
 * Central tool registry — every PDF tool with SEO‑optimized metadata,
 * FAQ schema data, and category. Used by the dynamic `[tool]/page.tsx`,
 * sitemap, robots, and all internal links.
 */
const CATEGORY_LABEL: Record<string, ToolCategory> = {
  organize: "Organize",
  optimize: "Optimize",
  "convert-from-pdf": "Convert",
  "convert-to-pdf": "Convert",
  security: "Security & Sign",
  edit: "Edit",
  image: "Image",
  office: "Office",
};

function categoryFor(tool: Tool): ToolCategory {
  if (tool.id === "summarize-pdf" || tool.id === "ai-pdf" || tool.id === "study-ai" || tool.id === "translate-pdf") {
    return "AI & Study";
  }
  return CATEGORY_LABEL[tool.category] ?? "Convert";
}

function titleFor(tool: Tool): string {
  return `${tool.name} Online Free | File to PDF`;
}

function h1For(tool: Tool): string {
  switch (tool.id) {
    case "compress-pdf": return "Compress PDF without losing clarity.";
    case "merge-pdf": return "Merge PDF files into one clean document.";
    case "split-pdf": return "Split PDF pages in seconds.";
    case "pdf-to-word": return "Convert PDF to Word with editable text.";
    case "pdf-to-excel": return "Extract PDF tables into editable Excel.";
    case "pdf-to-png": return "Render PDF pages as sharp PNG images.";
    case "pdf-to-jpg": return "Export PDF pages as JPG images.";
    case "pdf-to-text": return "Extract selectable text from a PDF.";
    case "pdf-to-docx": return "Create an editable Word doc from PDF.";
    case "image-to-pdf": return "Combine images into a PDF document.";
    case "docx-to-pdf": return "Create a PDF from Word files.";
    case "pptx-to-pdf": return "Create a PDF from PowerPoint slides.";
    case "txt-to-pdf": return "Create a clean PDF from text or Markdown.";
    case "protect-pdf": return "Encrypt a PDF with a password.";
    case "unlock-pdf": return "Remove password protection from a PDF.";
    case "jpg-to-png": return "Convert JPG photos to lossless PNG.";
    case "png-to-jpg": return "Convert PNG artwork to JPEG.";
    case "webp-to-png": return "Turn WebP images into PNGs.";
    case "image-to-webp": return "Convert images to modern WebP.";
    case "resize-image": return "Scale an image by width or height.";
    case "docx-to-text": return "Extract clean text from Word documents.";
    case "pptx-to-text": return "Extract text and tables from PowerPoint.";
    case "txt-to-docx": return "Turn plain text into Word docs.";
    case "csv-to-xlsx": return "Convert CSV spreadsheets to XLSX.";
    case "xlsx-to-csv": return "Export XLSX worksheets as CSV.";
    case "bank-to-excel": return "Pull bank statements into clean Excel.";
    case "office-convert": return "Convert between PDF and Office formats.";
    case "scan-enhance": return "Clean phone photos and build a PDF.";
    case "esign-studio": return "Sign, watermark and lock PDFs.";
    case "mail-merge": return "Create personalized PDFs from a template.";
    case "study-ai": return "Summarize PDFs and pull out study notes.";
    case "translate-pdf": return "Translate PDF text into another language.";
    case "redact-audit": return "Find and permanently destroy PII in PDFs.";
    case "edit-pdf": return "Find and replace text in PDF files.";
    case "organize-pdf": return "Reorder, rotate and trim PDF pages.";
    case "convert-pdf": return "Convert PDFs into images, text, Word or HTML.";
    case "ai-pdf": return "Ask questions about PDFs with page numbers.";
    case "ocr-pdf": return "Make scanned pages searchable with OCR.";
    case "convert": return "Convert PDFs to images, text, Word or HTML.";
    case "protect-sign": return "Sign, watermark, clean metadata and lock PDFs.";
    case "form-filler": return "Fill and flatten interactive PDF forms.";
    case "bates-number": return "Add legal Bates page IDs to PDFs.";
    case "repair-pdfa": return "Rebuild damaged PDFs and clean metadata.";
    case "pdf-to-excel": return "Extract tables or text lines into Excel.";
    case "pdf-to-ppt": return "Turn PDF pages into editable PowerPoint slides.";
    case "excel-to-pdf": return "Convert spreadsheets to printable PDFs.";
    case "html-to-pdf": return "Convert HTML files to PDF documents.";
    case "watermark-pdf": return "Stamp text watermarks across PDF pages.";
    case "protect-unlock-pdf": return "Encrypt or remove passwords from PDFs.";
    case "delete-pages": return "Delete PDF pages you do not want to share.";
    case "compare-pdf": return "Compare two PDFs and see exactly what changed.";
    case "exam-photo-signature": return "Resize exam photos and signatures to the form’s limits.";
    case "passport-photo-maker": return "Make a passport photo with background removal.";
    case "aadhaar-masking": return "Hide Aadhaar digits before sharing a copy.";
    case "hindi-urdu-ocr": return "Extract Hindi and Urdu text from scans.";
    case "read-pdf-aloud": return "Listen to any text PDF in your browser.";
    case "resume-builder": return "Build a clean resume PDF in minutes.";
    case "gst-invoice-maker": return "Create a GST invoice with tax totals.";
    case "pdf-to-word": return "Convert PDF text into editable Word docs.";
    default: return `${tool.name} — simple PDF tools with clear privacy labels.`;
  }
}

function subtitleFor(tool: Tool): string {
  return `${tool.description} Works on mobile and desktop.`;
}

function descriptionFor(tool: Tool): string {
  const processing = tool.serverOnly
    ? "Uploads to our server. Files are deleted automatically on a 24-hour schedule."
    : "Runs on your device — your file is not uploaded.";
  const base = `${tool.name} online free on File to PDF. ${processing}`;
  return base.length > 160 ? `${base.slice(0, 157)}...` : base;
}

function keywordsFor(tool: Tool): string[] {
  const name = tool.name.toLowerCase();
  return [name, `${name} online`, `${name} free`, "file to pdf", "filetopdf.in", "pdf tools", tool.category.replace(/-/g, " ")];
}

function faqsFor(tool: Tool): ToolFaq[] {
  const name = tool.name;
  const privacyAnswer = tool.serverOnly
    ? `${name} is labelled “Uploads to server”. The file is sent to our server to produce the result, then deleted automatically on a 24-hour schedule. You can press “Delete my file now” on the result screen to remove it immediately.`
    : `${name} is labelled “Runs on your device”. The file is processed in your browser tab and is not uploaded to File to PDF. You can confirm this in your browser’s Network tab.`;
  return [
    {
      question: `Is ${name} free on File to PDF?`,
      answer: `${name} is free to use on File to PDF. On-device tools work without an account; server tools need a free account and follow the plan limits shown on the Pricing page.`,
    },
    {
      question: `Where is my file processed when I use ${name}?`,
      answer: privacyAnswer,
    },
    {
      question: `Can I use ${name} on mobile?`,
      answer: `Yes. ${name} works in modern browsers on Android, iPhone, Windows, macOS and Linux.`,
    },
    {
      question: `What does ${name} do?`,
      answer: `${tool.description} Every tool page shows whether it runs on your device or uploads to the server before you add a file.`,
    },
  ];
}

/* ── SEO‑optimized config for every tool ─────────────────────────────────────── */
export const TOOLS_CONFIG: ToolConfig[] = [
  ...ALL_TOOLS.map((tool) => ({
    slug: tool.id,
    name: tool.name,
    category: categoryFor(tool),
    isPro: Boolean(tool.pro),
    seo: {
      title: titleFor(tool),
      description: descriptionFor(tool),
      h1: h1For(tool),
      subtitle: subtitleFor(tool),
      keywords: keywordsFor(tool),
    },
    faqs: faqsFor(tool),
    source: tool,
  })),
  ...SEO_PRESETS.map((preset) => {
    const source = getPresetTool(preset);
    return {
      slug: preset.slug,
      name: preset.name,
      category: preset.category as ToolCategory,
      isPro: preset.isPro,
      seo: {
        title: preset.seo.title,
        description: preset.seo.description,
        h1: preset.seo.h1,
        subtitle: preset.seo.subtitle,
        keywords: preset.seo.keywords,
      },
      faqs: preset.faqs,
      source,
      preset,
    };
  }),
];

export function getToolConfig(slug: string): ToolConfig | undefined {
  return TOOLS_CONFIG.find((t) => t.slug === slug);
}

export const TOOL_SLUGS = TOOLS_CONFIG.map((t) => t.slug);
export const SEO_PRESET_SLUGS = SEO_PRESETS.map((p) => p.slug);
export const ALL_PAGE_SLUGS = [...TOOL_SLUGS];

/* ── Site URL ─────────────────────────────────────────────────────────────────── */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.filetopdf.in";

export function getSeoPreset(slug: string): SeoPreset | undefined {
  return SEO_PRESETS.find((p) => p.slug === slug);
}

export function isSeoPreset(slug: string): boolean {
  return SEO_PRESET_SLUGS.includes(slug);
}