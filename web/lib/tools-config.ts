import { ALL_TOOLS, type Tool } from "./tools";

export type ToolCategory = "Optimize" | "Organize" | "Convert" | "AI & Study" | "Security & Sign" | "Image" | "Office";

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
  source: Tool;
};

const CATEGORY_LABEL: Record<string, ToolCategory> = {
  organize: "Organize",
  optimize: "Optimize",
  "convert-from-pdf": "Convert",
  "convert-to-pdf": "Convert",
  security: "Security & Sign",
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
  return `${tool.name} Online Free - Fast & Secure | Fileora`;
}

function h1For(tool: Tool): string {
  const map: Record<string, string> = {
    "compress-pdf": "Compress PDF without losing clarity.",
    "merge-pdf": "Merge PDF files into one clean document.",
    "split-pdf": "Split PDF pages in seconds.",
    "pdf-to-word": "Convert PDF to Word with editable text.",
    "ai-pdf-summary": "Summarize PDFs with AI, clearly and fast.",
    "bank-to-excel": "Turn bank statements into clean Excel sheets.",
    "edit-pdf": "Edit PDF files right in your browser.",
  };
  return map[tool.id] || `${tool.name} — fast, simple, and secure.`;
}

function subtitleFor(tool: Tool): string {
  return `${tool.description} Built for quick results on any device.`;
}

function descriptionFor(tool: Tool): string {
  const base = `${tool.name} online with Fileora. ${tool.description}`;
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
      question: `Is ${name} free on Fileora?`,
      answer: `${name} is available on Fileora with clear plan limits. Free users can use supported tools with server limits, while paid plans unlock higher limits and premium features.`,
    },
    {
      question: `Are my files secure when using ${name}?`,
      answer: `Fileora is designed with security in mind. File processing follows the tool's configured workflow, and account/subscription access is verified server-side for protected features.`,
    },
    {
      question: `Can I use ${name} on mobile?`,
      answer: `Yes. Fileora works on modern desktop and mobile browsers, so you can use ${name} on the device you prefer.`,
    },
    {
      question: `What makes Fileora's ${name} different?`,
      answer: `${name} on Fileora focuses on a clean workflow, fast results, and practical output. ${tool.description}`,
    },
  ];
}

export const TOOLS_CONFIG: ToolConfig[] = ALL_TOOLS.map((tool) => ({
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
}));

export function getToolConfig(slug: string): ToolConfig | undefined {
  return TOOLS_CONFIG.find((t) => t.slug === slug);
}

export const TOOL_SLUGS = TOOLS_CONFIG.map((t) => t.slug);

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://filetopdf.in";
