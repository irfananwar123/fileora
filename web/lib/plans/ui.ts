export type PlanTier = "FREE" | "STARTER_3" | "PLUS_5" | "PRO_10";

export type PlanUi = {
  id: PlanTier;
  name: string;
  priceUsd: number;
  priceLabel: string;
  inrPrice: number;
  inrLabel: string;
  periodLabel: string;
  idealFor: string;
  cta: string;
  featured?: boolean;
  power?: boolean;
  limits: string[];
  unlocks: string[];
};

export const PLAN_TIERS: PlanUi[] = [
  {
    id: "FREE",
    name: "Free",
    priceUsd: 0,
    priceLabel: "$0",
    inrPrice: 0,
    inrLabel: "₹0",
    periodLabel: "forever",
    idealFor: "Casual single tasks",
    cta: "Use Free",
    limits: [
      "Ads shown on every page",
      "Max 15 MB file, 25 pages, 3 tasks/day",
      "1 high-tier server tool trial per day",
      "Standard queue · 2.5 s processing delay · 96 KB/s downloads",
    ],
    unlocks: ["Core PDF tools", "On-device processing where supported", "No card required"],
  },
  {
    id: "STARTER_3",
    name: "Starter",
    priceUsd: 3,
    priceLabel: "$3",
    inrPrice: 249,
    inrLabel: "₹249",
    periodLabel: "30 days (one-time)",
    idealFor: "Students & daily users",
    cta: "Get Starter",
    limits: [
      "100% ad-free workspace",
      "Max 50 MB file, 20 tasks/day, 20 high-tier tool runs/day",
      "Batch up to 5 files",
      "Priority queue · no processing delay · 1 MB/s downloads",
    ],
    unlocks: ["Print Studio (Booklet / N-Up / Dark Ink Saver)", "Scan Enhance (Dewarp)", "Crop & Repair", "Form Filler", "Bates Numbering", "7-day history"],
  },
  {
    id: "PLUS_5",
    name: "Plus",
    priceUsd: 5,
    priceLabel: "$5",
    inrPrice: 449,
    inrLabel: "₹449",
    periodLabel: "30 days (one-time)",
    idealFor: "Office & professionals",
    cta: "Get Plus",
    featured: true,
    limits: [
      "100% ad-free workspace",
      "Max 150 MB file, unlimited daily tasks",
      "Batch up to 25 files + ZIP",
      "Higher priority queue · no delay · 4 MB/s downloads",
    ],
    unlocks: ["Everything in Starter", "PDF ↔ Word/Excel/PPT", "100+ Lang OCR", "Visual In-Place PDF Editor", "Extreme Compression + Before/After Lab", "30 AI summaries/mo", "30-day history"],
  },
  {
    id: "PRO_10",
    name: "Pro",
    priceUsd: 10,
    priceLabel: "$10",
    inrPrice: 999,
    inrLabel: "₹999",
    periodLabel: "30 days (one-time)",
    idealFor: "Power users, CAs, teams",
    cta: "Get Pro",
    power: true,
    limits: [
      "100% ad-free + highest-priority queue lane",
      "Max 500 MB file, unlimited tasks + high-tier tool runs",
      "Batch up to 50 files + ZIP",
      "No processing delay · unthrottled downloads",
    ],
    unlocks: ["Everything in Plus", "Bank Statement & GST to Excel", "Permanent PII Redactor + Audit", "Contract Visual Diff Compare", "E-Sign PAdES Studio", "Bulk Mail-Merge (500 PDFs)", "Smart Automated Recipes", "Tracked Share Links", "Unlimited AI Chat + Audio + Mind Map + Layout Translator", "90-day encrypted cloud vault"],
  },
];

export const COMPARISON_ROWS = [
  { group: "Core Limits", label: "Ads", values: ["Shown", "No ads", "No ads", "No ads"] },
  { group: "Core Limits", label: "Max file size", values: ["15 MB", "50 MB", "150 MB", "500 MB"] },
  { group: "Core Limits", label: "Daily tasks", values: ["3/day", "20/day", "Unlimited", "Unlimited"] },
  { group: "Core Limits", label: "Batch / ZIP", values: ["2 files", "5 files", "25 files + ZIP", "50 files + ZIP"] },
  { group: "Server Queue", label: "High-tier tool runs", values: ["1 trial/day", "20/day", "Unlimited", "Unlimited"] },
  { group: "Server Queue", label: "Queue priority", values: ["Standard", "Priority", "Higher priority", "Highest priority"] },
  { group: "Server Queue", label: "Processing delay", values: ["2.5 s", "None", "None", "None"] },
  { group: "Server Queue", label: "Download speed", values: ["96 KB/s", "1 MB/s", "4 MB/s", "Unthrottled"] },
  { group: "Office & Editing", label: "Print / Scan / Forms", values: ["—", "Included", "Included", "Included"] },
  { group: "Office & Editing", label: "Office convert + editor", values: ["—", "—", "Included", "Included"] },
  { group: "AI & Automation", label: "AI summaries / OCR", values: ["Basic", "—", "30/mo + 100+ OCR", "Unlimited + Audio/Mind Map"] },
  { group: "Security & Vault", label: "Redaction / E-Sign / Vault", values: ["—", "—", "—", "Included + 90-day vault"] },
];

export const TIER_RANK: Record<PlanTier, number> = { FREE: 0, STARTER_3: 1, PLUS_5: 2, PRO_10: 3 };

const FREE_TOOLS = new Set(["merge-pdf","split-pdf","split-pdf-by-size","remove-blank-pages","compress-pdf","rotate-pdf","extract-pdf-pages","inspect-pdf","add-page-numbers","jpg-to-png","png-to-jpg","webp-to-png","image-to-webp","resize-image","id-card-maker"]);
const STARTER_TOOLS = new Set(["print-studio","scan-enhance","crop-repair","form-filler","bates-number","pdf-to-png","pdf-to-jpg","pdf-to-text","image-to-pdf","txt-to-pdf","organize-pdf","excel-to-pdf","html-to-pdf","watermark-pdf","protect-unlock-pdf"]);
const PLUS_TOOLS = new Set(["pdf-to-docx","docx-to-pdf","pptx-to-pdf","office-convert","convert-pdf","ocr-pdf","edit-pdf","summarize-pdf","ai-pdf","docx-to-text","pptx-to-text","txt-to-docx","csv-to-xlsx","xlsx-to-csv","pdf-to-word"]);
const PRO_TOOLS = new Set(["bank-to-excel","redact-audit","esign-studio","protect-sign","protect-pdf","unlock-pdf","mail-merge","study-ai","translate-pdf","share-links","repair-pdfa","pdf-to-excel","pdf-to-ppt"]);

export function requiredTierForTool(toolId: string): PlanTier {
  if (PRO_TOOLS.has(toolId)) return "PRO_10";
  if (PLUS_TOOLS.has(toolId)) return "PLUS_5";
  if (STARTER_TOOLS.has(toolId)) return "STARTER_3";
  if (FREE_TOOLS.has(toolId)) return "FREE";
  // Unknown tool IDs fail closed instead of silently granting FREE access.
  return "PRO_10";
}

export function tierLabel(tier: PlanTier): string {
  return tier === "FREE" ? "Free" : tier === "STARTER_3" ? "Starter ₹249" : tier === "PLUS_5" ? "Plus ₹449" : "Pro ₹999";
}
