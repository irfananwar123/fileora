export type PlanTier = "FREE" | "STARTER_3" | "PLUS_5" | "PRO_10";
export type BillingCycle = "monthly" | "yearly";

export type PlanUi = {
  id: PlanTier;
  /** Unique pricing-card key (monthly tier id or PRO_YEARLY). */
  key?: string;
  planTier?: PlanTier;
  billingCycle?: BillingCycle;
  name: string;
  priceUsd: number;
  priceLabel: string;
  inrPrice: number;
  inrLabel: string;
  listInrLabel?: string;
  periodLabel: string;
  idealFor: string;
  cta: string;
  featured?: boolean;
  power?: boolean;
  yearlyOffer?: boolean;
  limits: string[];
  unlocks: string[];
};

export const PLAN_TIERS: PlanUi[] = [
  {
    id: "FREE",
    key: "FREE",
    planTier: "FREE",
    billingCycle: "monthly",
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
      "1 high-tier cloud tool trial per day",
      "Batch up to 2 files · standard queue",
      "1-day conversion history",
    ],
    unlocks: [
      "Core browser tools (merge, split, compress, images)",
      "Private local processing where supported",
      "No card required",
    ],
  },
  {
    id: "STARTER_3",
    key: "STARTER_3",
    planTier: "STARTER_3",
    billingCycle: "monthly",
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
      "Max 50 MB file, 100 pages, 20 tasks/day",
      "20 high-tier tool runs/day",
      "Batch up to 5 files · priority queue",
      "7-day conversion history",
    ],
    unlocks: [
      "Print Studio, Scan Enhance, Crop & Repair",
      "Form Filler, Bates Numbering, Organize PDF",
      "PDF to PNG / JPG / Text · Image & Text to PDF",
      "Excel to PDF, Web to PDF, Watermark PDF",
      "Lock & Unlock PDF",
    ],
  },
  {
    id: "PLUS_5",
    key: "PLUS_5",
    planTier: "PLUS_5",
    billingCycle: "monthly",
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
      "Higher priority queue · faster downloads",
      "30-day conversion history",
    ],
    unlocks: [
      "Everything in Starter",
      "PDF to Word / DOCX · DOCX to PDF",
      "PDF to Excel / PPT & Office Convert",
      "OCR PDF · Find & Replace PDF Editor",
      "Summarize PDF, AI PDF Chat, Study AI",
    ],
  },
  {
    id: "PRO_10",
    key: "PRO_10",
    planTier: "PRO_10",
    billingCycle: "monthly",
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
      "Max 500 MB file, unlimited tasks & high-tier runs",
      "Batch up to 50 files + ZIP",
      "No processing delay · unthrottled downloads",
      "90-day conversion history",
    ],
    unlocks: [
      "Everything in Plus",
      "Bank Statement to Excel, PDF to Excel & PPT",
      "Redact Audit (PII redaction + audit report)",
      "E-Sign Studio, Protect & Sign, Mail Merge",
      "Repair & Archive PDF · Translate PDF",
    ],
  },
];

export const YEARLY_PLAN: PlanUi = {
  id: "PRO_10",
  key: "PRO_YEARLY",
  planTier: "PRO_10",
  billingCycle: "yearly",
  name: "Pro Yearly",
  priceUsd: 24,
  priceLabel: "$24",
  inrPrice: 1999,
  inrLabel: "₹1999",
  listInrLabel: "₹3000",
  periodLabel: "full year (365 days)",
  idealFor: "Best value — every tool for a full year",
  cta: "Get Pro Yearly",
  power: true,
  yearlyOffer: true,
  limits: [
    "Everything in Pro for a full year (365 days)",
    "All 57 tools + advanced features unlocked",
    "Max 500 MB file, unlimited tasks & high-tool runs",
    "Batch up to 50 files + ZIP · highest-priority queue",
    "90-day conversion history · 100% ad-free",
  ],
  unlocks: [
    "All Pro tools: Bank Statement to Excel, Redact Audit, E-Sign, Mail Merge",
    "PDF to Word / Excel / PPT, OCR PDF, Repair & Archive, Translate PDF",
    "One-time yearly payment — no auto-renew",
    "Offer price ₹1999/year (regular ₹3000/year)",
  ],
};

export const PRICING_PLANS: PlanUi[] = [...PLAN_TIERS, YEARLY_PLAN];

export function planKey(plan: PlanUi): string {
  return plan.key || plan.id;
}

export function planTierOf(plan: PlanUi): PlanTier {
  return plan.planTier || plan.id;
}

export function planCycleOf(plan: PlanUi): BillingCycle {
  return plan.billingCycle || "monthly";
}

export function planPriceLabel(plan: PlanUi, currency: "INR" | "USD" = "INR"): string {
  return currency === "USD" ? plan.priceLabel : plan.inrLabel;
}

export const COMPARISON_ROWS = [
  { group: "Core Limits", label: "Ads", values: ["Shown", "No ads", "No ads", "No ads"] },
  { group: "Core Limits", label: "Max file size", values: ["15 MB", "50 MB", "150 MB", "500 MB"] },
  { group: "Core Limits", label: "Daily tasks", values: ["3/day", "20/day", "Unlimited", "Unlimited"] },
  { group: "Core Limits", label: "Batch / ZIP", values: ["2 files", "5 files", "25 files + ZIP", "50 files + ZIP"] },
  { group: "Core Limits", label: "History retention", values: ["1 day", "7 days", "30 days", "90 days"] },
  { group: "Cloud Queue", label: "High-tier tool runs", values: ["1 trial/day", "20/day", "Unlimited", "Unlimited"] },
  { group: "Cloud Queue", label: "Queue priority", values: ["Standard", "Priority", "Higher priority", "Highest priority"] },
  { group: "Cloud Queue", label: "Processing delay", values: ["2.5 s", "None", "None", "None"] },
  { group: "Cloud Queue", label: "Download speed", values: ["96 KB/s", "1 MB/s", "4 MB/s", "Unthrottled"] },
  { group: "Office & Editing", label: "Print / Scan / Forms", values: ["—", "Included", "Included", "Included"] },
  { group: "Office & Editing", label: "OCR + Office conversions", values: ["—", "—", "Included", "Included"] },
  { group: "Security", label: "Redaction / E-Sign / Mail Merge", values: ["—", "—", "—", "Included"] },
];

export const TIER_RANK: Record<PlanTier, number> = { FREE: 0, STARTER_3: 1, PLUS_5: 2, PRO_10: 3 };

const FREE_TOOLS = new Set(["merge-pdf","split-pdf","split-pdf-by-size","remove-blank-pages","compress-pdf","rotate-pdf","extract-pdf-pages","inspect-pdf","add-page-numbers","jpg-to-png","png-to-jpg","webp-to-png","image-to-webp","resize-image","id-card-maker","pdf-reader-notes"]);
const STARTER_TOOLS = new Set(["print-studio","scan-enhance","crop-repair","form-filler","bates-number","pdf-to-png","pdf-to-jpg","pdf-to-text","image-to-pdf","txt-to-pdf","organize-pdf","excel-to-pdf","html-to-pdf","watermark-pdf","protect-unlock-pdf","resume-ats-check","pdf-link-checker"]);
const PLUS_TOOLS = new Set(["pdf-to-docx","docx-to-pdf","pptx-to-pdf","office-convert","convert-pdf","ocr-pdf","edit-pdf","summarize-pdf","ai-pdf","docx-to-text","pptx-to-text","txt-to-docx","csv-to-xlsx","xlsx-to-csv","pdf-to-word","batch-auto-rename","create-pdf-form"]);
const PRO_TOOLS = new Set(["bank-to-excel","redact-audit","esign-studio","protect-sign","protect-pdf","unlock-pdf","mail-merge","study-ai","translate-pdf","repair-pdfa","pdf-to-excel","pdf-to-ppt","cmyk-preflight","cad-blueprint-pdf","pdf-accessibility-audit","einvoice-pdf-xml","contract-diff-ledger","developer-api","pdf-portfolio","qr-verify-stamp"]);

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
