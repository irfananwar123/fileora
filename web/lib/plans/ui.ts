export type PlanTier = "FREE" | "STARTER_3" | "PLUS_5" | "PRO_10";

export type PlanUi = {
  id: PlanTier;
  name: string;
  priceUsd: number;
  priceLabel: string;
  inrApprox: string;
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
    inrApprox: "₹0",
    idealFor: "Casual single tasks",
    cta: "Use Free",
    limits: ["Ads shown on every page", "Max 15 MB file, 25 pages, 3 tasks/day", "Basic Merge, Split, Compress (Standard), Rotate, View"],
    unlocks: ["Core PDF tools", "On-device processing where supported", "No card required"],
  },
  {
    id: "STARTER_3",
    name: "Starter",
    priceUsd: 3,
    priceLabel: "$3",
    inrApprox: "₹249 approx.",
    idealFor: "Students & daily users",
    cta: "Join Starter waitlist",
    limits: ["100% ad-free workspace", "Max 50 MB file, 20 tasks/day", "Batch up to 5 files"],
    unlocks: ["Print Studio (Booklet / N-Up / Dark Ink Saver)", "Scan Enhance (Dewarp)", "Crop & Repair", "Form Filler", "Bates Numbering", "7-day history"],
  },
  {
    id: "PLUS_5",
    name: "Plus",
    priceUsd: 5,
    priceLabel: "$5",
    inrApprox: "₹449 approx.",
    idealFor: "Office & professionals",
    cta: "Join Plus waitlist",
    featured: true,
    limits: ["100% ad-free workspace", "Max 150 MB file, unlimited daily tasks", "Batch up to 25 files + ZIP"],
    unlocks: ["Everything in Starter", "PDF ↔ Word/Excel/PPT", "100+ Lang OCR", "Visual In-Place PDF Editor", "Extreme Compression + Before/After Lab", "30 AI summaries/mo", "30-day history"],
  },
  {
    id: "PRO_10",
    name: "Pro",
    priceUsd: 10,
    priceLabel: "$10",
    inrApprox: "₹899 approx.",
    idealFor: "Power users, CAs, teams",
    cta: "Join Pro waitlist",
    power: true,
    limits: ["100% ad-free + priority fast queue lane", "Max 500 MB file, unlimited tasks", "Batch up to 50 files + ZIP"],
    unlocks: ["Everything in Plus", "Bank Statement & GST to Excel", "Permanent PII Redactor + Audit", "Contract Visual Diff Compare", "E-Sign PAdES Studio", "Bulk Mail-Merge (500 PDFs)", "Smart Automated Recipes", "Tracked Share Links", "Unlimited AI Chat + Audio + Mind Map + Layout Translator", "90-day encrypted cloud vault"],
  },
];

export const COMPARISON_ROWS = [
  { group: "Core Limits", label: "Ads", values: ["Shown", "No ads", "No ads", "No ads"] },
  { group: "Core Limits", label: "Max file size", values: ["15 MB", "50 MB", "150 MB", "500 MB"] },
  { group: "Core Limits", label: "Daily tasks", values: ["3/day", "20/day", "Unlimited", "Unlimited"] },
  { group: "Core Limits", label: "Batch / ZIP", values: ["No batch", "5 files", "25 files + ZIP", "50 files + ZIP"] },
  { group: "Office & Editing", label: "Print / Scan / Forms", values: ["—", "Included", "Included", "Included"] },
  { group: "Office & Editing", label: "Office convert + editor", values: ["—", "—", "Included", "Included"] },
  { group: "AI & Automation", label: "AI summaries / OCR", values: ["Basic", "—", "30/mo + 100+ OCR", "Unlimited + Audio/Mind Map"] },
  { group: "Security & Vault", label: "Redaction / E-Sign / Vault", values: ["—", "—", "—", "Included + 90-day vault"] },
];

export const TIER_RANK: Record<PlanTier, number> = { FREE: 0, STARTER_3: 1, PLUS_5: 2, PRO_10: 3 };

export function requiredTierForTool(toolId: string): PlanTier {
  const free = new Set(["merge-pdf","split-pdf","compress-pdf","rotate-pdf","extract-pdf-pages","inspect-pdf"]);
  const starter = new Set(["print-studio","scan-enhance","crop-repair","form-filler","bates-number","add-page-numbers","pdf-to-png","pdf-to-jpg","pdf-to-text","image-to-pdf","txt-to-pdf"]);
  const plus = new Set(["pdf-to-docx","docx-to-pdf","pptx-to-pdf","office-convert","convert-pdf","ocr-pdf","edit-pdf","summarize-pdf","ai-pdf","docx-to-text","pptx-to-text","txt-to-docx","csv-to-xlsx","xlsx-to-csv","jpg-to-png","png-to-jpg","webp-to-png","image-to-webp","resize-image"]);
  const pro = new Set(["bank-to-excel","redact-audit","esign-studio","protect-sign","protect-pdf","unlock-pdf","mail-merge","study-ai","translate-pdf"]);
  if (pro.has(toolId)) return "PRO_10";
  if (plus.has(toolId)) return "PLUS_5";
  if (starter.has(toolId)) return "STARTER_3";
  if (free.has(toolId)) return "FREE";
  return "FREE";
}

export function tierLabel(tier: PlanTier): string {
  return tier === "FREE" ? "Free" : tier === "STARTER_3" ? "Starter $3" : tier === "PLUS_5" ? "Plus $5" : "Pro $10";
}
