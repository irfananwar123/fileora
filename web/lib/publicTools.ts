import type { BrandIconName } from "@/components/brand/BrandIcon";

export type PublicToolCategory = "pdf" | "convert" | "id" | "create" | "secure";

export type PublicTool = {
  id: string;
  href: string;
  name: string;
  description: string;
  kind: "device" | "server";
  category: PublicToolCategory;
  icon: BrandIconName;
  keywords: string;
};

/**
 * Tools shown on the homepage and /tools. Every entry here has a working
 * implementation behind it. Unfinished tools stay hidden from these lists
 * (their old URLs still resolve so existing links do not break).
 */
export const PUBLIC_TOOLS: PublicTool[] = [
  {
    id: "merge-pdf",
    href: "/merge-pdf",
    name: "Merge PDF",
    description: "Combine PDF files in the order you choose.",
    kind: "device",
    category: "pdf",
    icon: "merge",
    keywords: "merge combine join pdf files together",
  },
  {
    id: "compress-pdf",
    href: "/compress-pdf",
    name: "Compress PDF",
    description: "Reduce PDF size for portals that set a limit.",
    kind: "device",
    category: "pdf",
    icon: "compress",
    keywords: "compress reduce shrink smaller pdf size mb kb",
  },
  {
    id: "split-pdf",
    href: "/split-pdf",
    name: "Split PDF",
    description: "Split a PDF by page range or into single pages.",
    kind: "device",
    category: "pdf",
    icon: "split",
    keywords: "split separate pages cut pdf",
  },
  {
    id: "pdf-to-word",
    href: "/pdf-to-word",
    name: "PDF to Word",
    description: "Turn PDF text into an editable Word document.",
    kind: "server",
    category: "convert",
    icon: "file-text",
    keywords: "pdf to word docx editable convert office",
  },
  {
    id: "hindi-urdu-ocr",
    href: "/hindi-urdu-ocr",
    name: "Hindi & Urdu OCR",
    description: "Extract text from scanned Hindi or Urdu pages.",
    kind: "device",
    category: "convert",
    icon: "scan-text",
    keywords: "hindi urdu ocr scanned pdf text extract language",
  },
  {
    id: "compare-pdf",
    href: "/compare-pdf",
    name: "Compare PDFs",
    description: "See added, removed and changed text side by side.",
    kind: "device",
    category: "pdf",
    icon: "compare",
    keywords: "compare diff changes versions two pdf review",
  },
  {
    id: "read-pdf-aloud",
    href: "/read-pdf-aloud",
    name: "Read PDF Aloud",
    description: "Listen to a PDF with your browser’s voice.",
    kind: "device",
    category: "convert",
    icon: "volume",
    keywords: "read pdf aloud listen voice speech accessibility",
  },
  {
    id: "exam-photo-signature",
    href: "/exam-photo-signature",
    name: "Exam Photo & Signature Resizer",
    description: "Resize a photo and signature to the exam’s limits.",
    kind: "device",
    category: "id",
    icon: "id-photo",
    keywords: "exam photo signature resizer form upload size",
  },
  {
    id: "passport-photo-maker",
    href: "/passport-photo-maker",
    name: "Passport Photo Maker",
    description: "Crop to a photo size and remove the background.",
    kind: "device",
    category: "id",
    icon: "passport",
    keywords: "passport photo maker background removal size visa",
  },
  {
    id: "aadhaar-masking",
    href: "/aadhaar-masking",
    name: "Aadhaar Masking",
    description: "Hide the first 8 Aadhaar digits before sharing.",
    kind: "device",
    category: "id",
    icon: "eye-off",
    keywords: "aadhaar mask hide number uidai redact first 8 digits",
  },
  {
    id: "image-to-pdf",
    href: "/image-to-pdf",
    name: "Image to PDF",
    description: "Combine JPG, PNG or WebP images into one PDF.",
    kind: "device",
    category: "convert",
    icon: "image",
    keywords: "image jpg png webp to pdf photos combine",
  },
  {
    id: "resume-builder",
    href: "/resume-builder",
    name: "Resume Builder",
    description: "Fill in your details and download a clean PDF.",
    kind: "device",
    category: "create",
    icon: "file-pen",
    keywords: "resume builder cv biodata job template pdf",
  },
  {
    id: "gst-invoice-maker",
    href: "/gst-invoice-maker",
    name: "GST Invoice Maker",
    description: "Create a GST invoice with tax totals and download it.",
    kind: "device",
    category: "create",
    icon: "receipt",
    keywords: "gst invoice maker bill tax receipt business pdf",
  },
  {
    id: "protect-pdf",
    href: "/protect-pdf",
    name: "Protect PDF",
    description: "Add a password to a PDF before sending it.",
    kind: "server",
    category: "secure",
    icon: "lock",
    keywords: "protect password lock encrypt pdf security",
  },
  {
    id: "delete-pages",
    href: "/delete-pages",
    name: "Delete PDF Pages",
    description: "Remove pages you do not want to share.",
    kind: "device",
    category: "pdf",
    icon: "trash",
    keywords: "delete remove pages pdf unwanted",
  },
];

export const PUBLIC_TOOL_IDS = PUBLIC_TOOLS.map((tool) => tool.id);
export const PUBLIC_TOOL_SET = new Set(PUBLIC_TOOL_IDS);

export const PUBLIC_CATEGORIES: { id: "all" | PublicToolCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pdf", label: "PDF basics" },
  { id: "convert", label: "Convert & OCR" },
  { id: "id", label: "Images & ID" },
  { id: "create", label: "Create" },
  { id: "secure", label: "Sign & secure" },
];
