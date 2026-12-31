import { ALL_TOOLS, type Tool } from "./tools";
import { SEO_PRESETS, type SeoPreset, getPresetTool } from "./seo-presets";
import { requiredTierForTool } from "./plans/ui";

export type ToolCategory = "Optimize" | "Organize" | "Convert" | "AI & Study" | "Security & Sign" | "Edit" | "Image" | "Office" | "Developer";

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
  developer: "Developer",
};

function categoryFor(tool: Tool): ToolCategory {
  if (tool.id === "summarize-pdf" || tool.id === "ai-pdf" || tool.id === "study-ai" || tool.id === "translate-pdf") {
    return "AI & Study";
  }
  return CATEGORY_LABEL[tool.category] ?? "Convert";
}

function titleFor(tool: Tool): string {
  // The root layout appends "| File to PDF" via its title template, so page
  // titles must not repeat the brand suffix themselves.
  const tier = requiredTierForTool(tool.id);
  if (tier === "PRO_10") return `${tool.name} Online — Secure Pro Studio`;
  if (tier === "PLUS_5") return `${tool.name} Online — Secure Plus Studio`;
  if (tier === "STARTER_3") return `${tool.name} Online — Secure Starter Studio`;
  return `${tool.name} Online Free — Fast & Secure`;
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
    case "pdf-to-word": return "Convert PDF text into editable Word docs.";
    case "cmyk-preflight": return "Print-ready CMYK preflight for PDFs.";
    case "cad-blueprint-pdf": return "Turn CAD drawings and plans into plot-ready blueprint PDFs.";
    case "pdf-accessibility-audit": return "Audit PDF accessibility structure and metadata.";
    case "batch-auto-rename": return "Rename batches of documents from their real content.";
    case "einvoice-pdf-xml": return "Create Factur-X e-invoices with embedded XML.";
    case "resume-ats-check": return "Check resumes with explainable ATS rules.";
    case "contract-diff-ledger": return "Build a clause-by-clause contract diff ledger.";
    case "developer-api": return "Manage API keys for the File to PDF job API.";
    default: return `${tool.name} — fast, simple, and secure.`;
  }
}

function subtitleFor(tool: Tool): string {
  return `${tool.description} Built for quick results on any device.`;
}

function descriptionFor(tool: Tool): string {
  const base = `${tool.name} online with File to PDF. ${tool.description}`;
  const suffix = " Fast, secure, and easy to use on filetopdf.in.";
  const text = (base + suffix).replace(/\s+/g, " ").trim();
  return text.length > 155 ? (base + " Fast and secure on filetopdf.in.").slice(0, 155) : text;
}

function keywordsFor(tool: Tool): string[] {
  const name = tool.name.toLowerCase();
  return [name, `${name} online`, `${name} free`, "filetopdf", "fileora", "pdf tools", tool.category.replace(/-/g, " ")];
}

function faqsFor(tool: Tool): ToolFaq[] {
  const name = tool.name;
  return [
    {
      question: `Is ${name} free on File to PDF?`,
      answer: `${name} is available on File to PDF with clear plan limits. Free users can use core tools with generous limits, while paid plans unlock higher limits and premium features.`,
    },
    {
      question: `Are my files secure when using ${name}?`,
      answer: `File to PDF is designed with security in mind. File processing follows each tool's workflow, and account or subscription access is verified securely for protected features.`,
    },
    {
      question: `Can I use ${name} on mobile?`,
      answer: `Yes. File to PDF works on modern desktop and mobile devices, so you can use ${name} on the device you prefer.`,
    },
    {
      question: `What makes File to PDF's ${name} different?`,
      answer: `${name} on File to PDF focuses on a clean workflow, fast results, and practical output. ${tool.description}`,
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