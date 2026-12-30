import type { Tool } from "./tools";
import { ALL_TOOLS } from "./tools";

/**
 * SEO presets — high-intent search URLs that open a real working tool
 * pre-configured to an exact user preset. Each preset has a unique slug,
 * unique H1, unique copy, and unique FAQs so they are NOT thin/duplicate
 * doorway pages.
 *
 * Presets render via app/[tool]/page.tsx (generateStaticParams includes them).
 * The `toolId` references a real Tool from lib/tools.ts, and `presetOptions`
 * are the option overrides applied when the workspace loads.
 */

export type SeoPreset = {
  slug: string;
  name: string;
  toolId: string;
  category: string;
  isPro: boolean;
  seo: {
    title: string;      // <title> tag, 50-60 chars
    description: string;// meta description, 140-158 chars
    h1: string;         // unique H1
    subtitle: string;   // unique subtitle
    keywords: string[]; // primary + LSI keywords
  };
  faqs: { question: string; answer: string }[];
  presetOptions: Record<string, string | number | boolean>;
  /**
   * Optional: option key whose select value is forced on page load.
   * When set, the workspace reads presetOptions[forceOptionKey] and applies it.
   */
  forceOptionKey?: string;
};

/**
 * Compress PDF size-target presets (massive India/govt/exam traffic).
 */
const COMPRESS_PRESETS: SeoPreset[] = [
  {
    slug: "compress-pdf-under-100kb",
    name: "Compress PDF Under 100KB",
    toolId: "compress-pdf",
    category: "optimize",
    isPro: false,
    seo: {
      title: "Compress PDF Under 100KB Online Free – No Quality Loss",
      description: "Compress any PDF to under 100 KB for government forms, exams and portals. Fast, secure, no quality loss. Free online tool.",
      h1: "Compress PDF Under 100 KB Online Free",
      subtitle: "Shrink your PDF to under 100 KB in seconds — perfect for government forms, exam portals and visa applications.",
      keywords: ["compress pdf under 100kb", "pdf compressor 100 kb", "reduce pdf size online free", "compress pdf for exam form", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I compress a PDF to under 100 KB for free?",
        answer: "Yes. filetopdf.in lets you compress any PDF to under 100 KB online for free, with no watermark and no signup required.",
      },
      {
        question: "Is it safe to compress PDFs on filetopdf.in?",
        answer: "Yes. Files are processed privately on your device by default and can be purged from the server with one click.",
      },
      {
        question: "Will quality be lost when compressing to under 100 KB?",
        answer: "Compression balances file size and clarity. For under 100 KB, images are downsampled but text stays sharp and selectable.",
      },
      {
        question: "Can I use this on mobile?",
        answer: "Yes. filetopdf.in works on any modern phone or desktop browser — no app install needed.",
      },
    ],
    presetOptions: { target_kb: 100 },
  },
  {
    slug: "compress-pdf-under-200kb",
    name: "Compress PDF Under 200KB",
    toolId: "compress-pdf",
    category: "optimize",
    isPro: false,
    seo: {
      title: "Compress PDF Under 200KB Online Free – Fast & Secure",
      description: "Compress PDF to under 200 KB for job portals, visa applications and uploads. Free, secure, instant online tool.",
      h1: "Compress PDF Under 200 KB Online Free",
      subtitle: "Shrink your PDF to under 200 KB in seconds — ideal for job portals, visa forms and document uploads.",
      keywords: ["compress pdf under 200kb", "pdf compressor 200 kb", "reduce pdf size online", "compress pdf for job portal", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I compress a PDF to under 200 KB for free?",
        answer: "Yes. Compress any PDF to under 200 KB online for free on filetopdf.in — no signup, no watermark.",
      },
      {
        question: "Is my file secure?",
        answer: "Yes. Processing is private by default, and you can delete files from the server anytime.",
      },
      {
        question: "Does compression reduce quality?",
        answer: "Images are optimized but text remains sharp and selectable. You control the balance between size and clarity.",
      },
      {
        question: "Works on mobile?",
        answer: "Yes, fully responsive on phones and tablets.",
      },
    ],
    presetOptions: { target_kb: 200 },
  },
  {
    slug: "compress-pdf-under-500kb",
    name: "Compress PDF Under 500KB",
    toolId: "compress-pdf",
    category: "optimize",
    isPro: false,
    seo: {
      title: "Compress PDF Under 500KB Online Free – Secure",
      description: "Compress any PDF to under 500 KB quickly. Free online PDF compressor with secure processing and one-click purge.",
      h1: "Compress PDF Under 500 KB Online Free",
      subtitle: "Reduce your PDF to under 500 KB in seconds while keeping text crisp and images clear.",
      keywords: ["compress pdf under 500kb", "pdf compressor 500 kb", "reduce pdf size free online", "compress pdf online", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I compress a PDF to under 500 KB for free?",
        answer: "Yes. filetopdf.in compresses PDFs to under 500 KB free, with no registration required.",
      },
      {
        question: "Are files kept private?",
        answer: "Yes. Files stay on your device by default and can be purged from the server instantly.",
      },
      {
        question: "Is quality preserved?",
        answer: "Yes — text stays selectable and images are optimized for a good size-to-quality balance.",
      },
    ],
    presetOptions: { target_kb: 500 },
  },
  {
    slug: "compress-pdf-under-1mb",
    name: "Compress PDF Under 1MB",
    toolId: "compress-pdf",
    category: "optimize",
    isPro: false,
    seo: {
      title: "Compress PDF Under 1 MB Online Free – No Signup",
      description: "Compress PDF to under 1 MB for free. Fast, secure online tool — shrink large PDFs without losing quality.",
      h1: "Compress PDF Under 1 MB Online Free",
      subtitle: "Shrink bulky PDFs to under 1 MB in seconds — great for email attachments and cloud uploads.",
      keywords: ["compress pdf under 1mb", "pdf compressor 1 mb", "reduce pdf size online free", "compress large pdf", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I compress a PDF to under 1 MB for free?",
        answer: "Yes. Compress any PDF under 1 MB online at no cost on filetopdf.in.",
      },
      {
        question: "Is it secure?",
        answer: "Yes — private processing by default, with one-click server purge.",
      },
    ],
    presetOptions: { target_kb: 1024 },
  },
  {
    slug: "compress-pdf-under-2mb",
    name: "Compress PDF Under 2MB",
    toolId: "compress-pdf",
    category: "optimize",
    isPro: false,
    seo: {
      title: "Compress PDF Under 2MB Online Free – Visa & Job Portals",
      description: "Compress PDF to under 2 MB for visa, job and government portals. Free, secure, instant.",
      h1: "Compress PDF Under 2 MB Online Free",
      subtitle: "Reduce PDFs to under 2 MB for visa applications, job portals and government uploads — free and secure.",
      keywords: ["compress pdf under 2mb", "pdf compressor 2 mb", "reduce pdf size for visa", "compress pdf job portal", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I compress a PDF to under 2 MB for free?",
        answer: "Yes. filetopdf.in compresses PDFs to under 2 MB free — ideal for visa and job portal uploads.",
      },
      {
        question: "Is my data safe?",
        answer: "Yes. Private processing by default, with instant server purge available.",
      },
    ],
    presetOptions: { target_kb: 2048 },
  },
];

/**
 * Image-to-PDF preset presets.
 */
const IMAGE_PRESETS: SeoPreset[] = [
  {
    slug: "jpg-to-pdf-under-200kb",
    name: "JPG to PDF Under 200KB",
    toolId: "image-to-pdf",
    category: "convert-to-pdf",
    isPro: false,
    seo: {
      title: "JPG to PDF Under 200KB Online Free – Auto Compress",
      description: "Convert JPG images to PDF and auto-compress under 200 KB. Free, secure, batch processing online.",
      h1: "JPG to PDF Under 200 KB — Auto-Compress",
      subtitle: "Turn JPG photos into a PDF and auto-compress to under 200 KB — perfect for form uploads and portals.",
      keywords: ["jpg to pdf under 200kb", "convert jpg to pdf compress", "jpg to pdf online free", "image to pdf under 200 kb", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I convert JPG to PDF under 200 KB for free?",
        answer: "Yes. Convert JPG images to PDF and auto-compress to under 200 KB for free on filetopdf.in.",
      },
      {
        question: "Can I convert multiple JPGs at once?",
        answer: "Yes — batch convert multiple JPG images into a single PDF.",
      },
      {
        question: "Is it secure?",
        answer: "Yes. Files are processed privately and can be purged from the server.",
      },
    ],
    presetOptions: { target_kb: 200 },
  },
  {
    slug: "combine-photos-to-pdf",
    name: "Combine Photos to PDF",
    toolId: "image-to-pdf",
    category: "convert-to-pdf",
    isPro: false,
    seo: {
      title: "Combine Photos to PDF Online Free – A4 Layout",
      description: "Combine JPG, PNG and WEBP photos into a single A4 PDF. Free, secure, online photo-to-PDF combiner.",
      h1: "Combine Photos to PDF Online Free",
      subtitle: "Merge multiple photos (JPG, PNG, WEBP) into one clean A4 PDF document — free and secure.",
      keywords: ["combine photos to pdf", "jpg to pdf converter", "image to pdf online", "photos to pdf a4", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I combine multiple photos into one PDF?",
        answer: "Yes. Select multiple photos and combine them into a single PDF document.",
      },
      {
        question: "Is it free?",
        answer: "Yes, combining photos to PDF is free on filetopdf.in.",
      },
    ],
    presetOptions: {},
  },
];

/**
 * ID card preset.
 */
const ID_CARD_PRESETS: SeoPreset[] = [
  {
    slug: "aadhaar-pan-id-card-pdf",
    name: "Aadhaar PAN ID Card PDF",
    toolId: "id-card-maker",
    category: "image",
    isPro: false,
    seo: {
      title: "Aadhaar PAN ID Card PDF – Front & Back on One A4",
      description: "Create a printable ID card PDF with Aadhaar and PAN front+back on one A4 page. Free online ID card maker.",
      h1: "Aadhaar PAN ID Card PDF — Front + Back on One A4",
      subtitle: "Generate a printable ID card PDF with your photo, Aadhaar and PAN details — front and back on a single A4 page.",
      keywords: ["aadhaar pan id card pdf", "id card maker online", "aadhaar pan card pdf", "printable id card", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I make an Aadhaar PAN ID card PDF for free?",
        answer: "Yes. filetopdf.in lets you create a printable ID card PDF with Aadhaar and PAN details free.",
      },
      {
        question: "Does it fit front and back on one A4 page?",
        answer: "Yes — the layout places front and back of the ID card on one A4 sheet for printing.",
      },
    ],
    presetOptions: {},
  },
];

/**
 * Bank statement / invoice to Excel presets.
 */
const BANK_PRESETS: SeoPreset[] = [
  {
    slug: "bank-statement-to-excel",
    name: "Bank Statement to Excel",
    toolId: "bank-to-excel",
    category: "office",
    isPro: true,
    seo: {
      title: "Bank Statement to Excel Online – PDF to XLSX",
      description: "Convert bank statement PDFs to clean Excel spreadsheets. Extract tables, dates and amounts accurately. Free trial.",
      h1: "Bank Statement to Excel — PDF to XLSX",
      subtitle: "Pull bank statement tables into a clean, editable Excel spreadsheet in seconds.",
      keywords: ["bank statement to excel", "pdf to excel converter", "bank statement to xlsx", "convert pdf bank statement", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I convert a bank statement to Excel for free?",
        answer: "Yes — filetopdf.in offers a free tier for bank statement to Excel conversion.",
      },
      {
        question: "Are tables preserved?",
        answer: "Yes — table structure, dates and amounts are extracted into clean Excel rows.",
      },
    ],
    presetOptions: {},
  },
  {
    slug: "gst-invoice-to-excel",
    name: "GST Invoice to Excel",
    toolId: "bank-to-excel",
    category: "office",
    isPro: true,
    seo: {
      title: "GST Invoice to Excel Online – PDF to XLSX",
      description: "Convert GST invoice PDFs to Excel. Extract tax details, invoice numbers and amounts. Free online tool.",
      h1: "GST Invoice to Excel — PDF to XLSX",
      subtitle: "Extract GST invoice data — tax details, invoice numbers and amounts — into an editable spreadsheet.",
      keywords: ["gst invoice to excel", "invoice to excel converter", "gst bill to xlsx", "pdf invoice to excel", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I convert a GST invoice to Excel?",
        answer: "Yes. Convert GST invoice PDFs to Excel spreadsheets on filetopdf.in.",
      },
      {
        question: "Is tax data extracted?",
        answer: "Yes — GST numbers, tax amounts and invoice details are extracted.",
      },
    ],
    presetOptions: {},
  },
];

/**
 * Protect / unlock PDF presets.
 */
const SECURITY_PRESETS: SeoPreset[] = [
  {
    slug: "unlock-pdf-online-free",
    name: "Unlock PDF Online Free",
    toolId: "unlock-pdf",
    category: "security",
    isPro: false,
    seo: {
      title: "Unlock PDF Online Free – Remove Password Protection",
      description: "Unlock password-protected PDFs online for free. Remove known passwords and access your PDF instantly.",
      h1: "Unlock PDF Online Free — Remove Password",
      subtitle: "Remove password protection from a PDF you can open. Fast, secure, no software install needed.",
      keywords: ["unlock pdf online free", "remove pdf password", "unlock pdf file", "pdf password remover", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I unlock a PDF for free?",
        answer: "Yes. Unlock password-protected PDFs free on filetopdf.in — no install required.",
      },
      {
        question: "Is it safe?",
        answer: "Yes. Files are processed privately and can be purged after use.",
      },
    ],
    presetOptions: {},
  },
  {
    slug: "password-protect-pdf",
    name: "Password Protect PDF",
    toolId: "protect-pdf",
    category: "security",
    isPro: false,
    seo: {
      title: "Password Protect PDF Online Free – AES-256 Encryption",
      description: "Encrypt a PDF with a password using AES-256. Free, secure, online PDF locker — lock your files in seconds.",
      h1: "Password Protect PDF — AES-256 Encryption",
      subtitle: "Lock your PDF with a strong password using AES-256 encryption. Free and secure online.",
      keywords: ["password protect pdf", "encrypt pdf online", "pdf locker", "protect pdf with password", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I password protect a PDF for free?",
        answer: "Yes. Encrypt any PDF with a password free on filetopdf.in.",
      },
      {
        question: "What encryption is used?",
        answer: "AES-256 encryption secures your PDF.",
      },
    ],
    presetOptions: {},
  },
];

/**
 * Translate PDF preset.
 */
const TRANSLATE_PRESETS: SeoPreset[] = [
  {
    slug: "translate-pdf-english-to-hindi",
    name: "Translate PDF English to Hindi",
    toolId: "translate-pdf",
    category: "convert-from-pdf",
    isPro: true,
    seo: {
      title: "Translate PDF English to Hindi Online – Free",
      description: "Translate PDF documents from English to Hindi and rebuild a clean PDF. Free online PDF translator.",
      h1: "Translate PDF English to Hindi — Free",
      subtitle: "Translate your PDF text from English to Hindi and download a clean translated PDF — free online.",
      keywords: ["translate pdf english to hindi", "pdf translator english hindi", "translate pdf online free", "english to hindi pdf", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I translate a PDF from English to Hindi for free?",
        answer: "Yes. Translate PDF documents from English to Hindi on filetopdf.in.",
      },
      {
        question: "Is the layout preserved?",
        answer: "Yes — text is translated and rebuilt into a clean PDF.",
      },
    ],
    presetOptions: { language: "hi" },
    forceOptionKey: "language",
  },
];

/**
 * Print studio presets.
 */
const PRINT_PRESETS: SeoPreset[] = [
  {
    slug: "invert-pdf-dark-to-white",
    name: "Invert PDF Dark to White",
    toolId: "print-studio",
    category: "optimize",
    isPro: false,
    seo: {
      title: "Invert PDF Dark to White – Ink Saver Online",
      description: "Invert dark PDF slides to white backgrounds to save ink. Free online PDF invert tool for printing.",
      h1: "Invert PDF Dark to White — Ink Saver",
      subtitle: "Turn dark-slide PDFs into white-background pages to save printer ink. Free online tool.",
      keywords: ["invert pdf dark to white", "pdf invert colors", "ink saver pdf", "invert pdf online", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I invert a PDF from dark to white?",
        answer: "Yes. filetopdf.in inverts dark PDF pages to white backgrounds to save ink.",
      },
      {
        question: "Is it free?",
        answer: "Yes, inverting PDFs is free on filetopdf.in.",
      },
    ],
    presetOptions: { mode: "invert" },
    forceOptionKey: "mode",
  },
  {
    slug: "booklet-pdf-maker",
    name: "Booklet PDF Maker",
    toolId: "print-studio",
    category: "optimize",
    isPro: false,
    seo: {
      title: "Booklet PDF Maker Online – Saddle Stitch Layout",
      description: "Create print-ready booklet PDFs with saddle-stitch layout. Free online booklet maker for A4 and Letter.",
      h1: "Booklet PDF Maker — Saddle Stitch Layout",
      subtitle: "Turn your PDF into a print-ready booklet with saddle-stitch pagination. Free online.",
      keywords: ["booklet pdf maker", "saddle stitch booklet pdf", "create booklet pdf", "pdf booklet layout", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I make a booklet PDF for free?",
        answer: "Yes. Create saddle-stitch booklet PDFs free on filetopdf.in.",
      },
    ],
    presetOptions: { mode: "booklet" },
    forceOptionKey: "mode",
  },
  {
    slug: "two-pages-per-sheet-pdf",
    name: "Two Pages Per Sheet PDF",
    toolId: "print-studio",
    category: "optimize",
    isPro: false,
    seo: {
      title: "Two Pages Per Sheet PDF – 2-Up Study Sheet",
      description: "Print 2 pages per sheet (2-up) study handouts from any PDF. Free online PDF n-up tool.",
      h1: "Two Pages Per Sheet PDF — 2-Up Study Sheet",
      subtitle: "Fit 2 PDF pages on one sheet for study handouts and printing. Free online tool.",
      keywords: ["two pages per sheet pdf", "2-up pdf", "pdf n-up tool", "pages per sheet pdf", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I print 2 pages per sheet?",
        answer: "Yes. Fit 2 PDF pages onto one sheet for study handouts.",
      },
    ],
    presetOptions: { mode: "2-up" },
    forceOptionKey: "mode",
  },
];

/**
 * ePub to PDF preset.
 */
const EBOOK_PRESETS: SeoPreset[] = [
  {
    slug: "epub-to-pdf-converter",
    name: "EPUB to PDF Converter",
    toolId: "office-convert",
    category: "convert-to-pdf",
    isPro: true,
    seo: {
      title: "EPUB to PDF Converter Online Free",
      description: "Convert EPUB eBooks to PDF documents. Free online ebook to PDF converter — preserve formatting and layout.",
      h1: "EPUB to PDF Converter — Free Online",
      subtitle: "Convert EPUB eBooks into clean PDF documents while preserving formatting. Free online.",
      keywords: ["epub to pdf converter", "ebook to pdf", "convert epub to pdf online", "epub to pdf free", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I convert EPUB to PDF for free?",
        answer: "Yes. Convert EPUB eBooks to PDF free on filetopdf.in.",
      },
    ],
    presetOptions: {},
  },
];

/**
 * PDF to editable Word preset.
 */
const WORD_PRESETS: SeoPreset[] = [
  {
    slug: "pdf-to-docx-editable",
    name: "PDF to DOCX Editable",
    toolId: "pdf-to-docx",
    category: "convert-from-pdf",
    isPro: false,
    seo: {
      title: "PDF to DOCX Editable – Convert PDF to Word Online",
      description: "Convert PDF to editable Word DOCX online. Extract text and layout into a fully editable Word document. Free.",
      h1: "PDF to DOCX Editable — Convert to Word",
      subtitle: "Turn your PDF into an editable Word document — text and layout preserved. Free online tool.",
      keywords: ["pdf to docx editable", "convert pdf to word", "pdf to word online free", "editable word from pdf", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I convert PDF to editable Word for free?",
        answer: "Yes. Convert PDF to DOCX free on filetopdf.in — fully editable output.",
      },
    ],
    presetOptions: {},
  },
];

/**
 * Resume PDF editor preset.
 */
const RESUME_PRESETS: SeoPreset[] = [
  {
    slug: "resume-pdf-editor",
    name: "Resume PDF Editor",
    toolId: "edit-pdf",
    category: "organize",
    isPro: false,
    seo: {
      title: "Resume PDF Editor Online – Edit Text In-Place",
      description: "Edit resume PDFs online — find and replace text in place. Free, secure, no signup needed.",
      h1: "Resume PDF Editor — Edit Text In-Place",
      subtitle: "Find and replace text directly in your resume PDF. Free, secure online editor.",
      keywords: ["resume pdf editor", "edit pdf text online", "edit resume pdf", "pdf text editor", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I edit a resume PDF for free?",
        answer: "Yes. Edit text in resume PDFs free on filetopdf.in.",
      },
    ],
    presetOptions: {},
  },
];

/**
 * Sign PDF preset.
 */
const SIGN_PRESETS: SeoPreset[] = [
  {
    slug: "sign-pdf-online-free",
    name: "Sign PDF Online Free",
    toolId: "esign-studio",
    category: "security",
    isPro: true,
    seo: {
      title: "Sign PDF Online Free – Draw or Type Signature",
      description: "Sign PDFs online for free — draw, type or stamp your signature. Secure e-signature tool, no install needed.",
      h1: "Sign PDF Online Free — E-Signature",
      subtitle: "Draw, type or stamp your signature on any PDF. Free, secure e-signature tool.",
      keywords: ["sign pdf online free", "esign pdf", "pdf signature tool", "sign pdf document", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I sign a PDF for free?",
        answer: "Yes. Sign any PDF free on filetopdf.in — draw, type or stamp your signature.",
      },
    ],
    presetOptions: {},
  },
];

/**
 * Delete pages preset.
 */
const ORGANIZE_PRESETS: SeoPreset[] = [
  {
    slug: "delete-pages-from-pdf",
    name: "Delete Pages from PDF",
    toolId: "organize-pdf",
    category: "organize",
    isPro: true,
    seo: {
      title: "Delete Pages from PDF Online – Free Page Remover",
      description: "Delete pages from PDFs online for free. Remove unwanted pages and download a clean PDF. Secure and instant.",
      h1: "Delete Pages from PDF — Free Page Remover",
      subtitle: "Remove unwanted pages from any PDF and download a clean result. Free online tool.",
      keywords: ["delete pages from pdf", "remove pdf pages", "pdf page remover", "delete pdf pages online", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I delete pages from a PDF for free?",
        answer: "Yes. Remove pages from any PDF free on filetopdf.in.",
      },
    ],
    presetOptions: {},
  },
  {
    slug: "rotate-pdf-permanently",
    name: "Rotate PDF Permanently",
    toolId: "rotate-pdf",
    category: "organize",
    isPro: false,
    seo: {
      title: "Rotate PDF Permanently Online – Free Page Rotator",
      description: "Rotate PDF pages permanently online. Turn pages 90°, 180° or 270° and save. Free, secure, instant.",
      h1: "Rotate PDF Permanently — Free Page Rotator",
      subtitle: "Rotate PDF pages 90°, 180° or 270° and save the result. Free online PDF rotator.",
      keywords: ["rotate pdf permanently", "rotate pdf pages online", "pdf rotator free", "turn pdf pages", "filetopdf"],
    },
    faqs: [
      {
        question: "Can I rotate a PDF permanently for free?",
        answer: "Yes. Rotate PDF pages and save permanently free on filetopdf.in.",
      },
    ],
    presetOptions: {},
  },
];

export const SEO_PRESETS: SeoPreset[] = [
  ...COMPRESS_PRESETS,
  ...IMAGE_PRESETS,
  ...ID_CARD_PRESETS,
  ...BANK_PRESETS,
  ...SECURITY_PRESETS,
  ...TRANSLATE_PRESETS,
  ...PRINT_PRESETS,
  ...EBOOK_PRESETS,
  ...WORD_PRESETS,
  ...RESUME_PRESETS,
  ...SIGN_PRESETS,
  ...ORGANIZE_PRESETS,
];

export function getSeoPreset(slug: string): SeoPreset | undefined {
  return SEO_PRESETS.find((p) => p.slug === slug);
}

export const SEO_PRESET_SLUGS = SEO_PRESETS.map((p) => p.slug);

// Tool lookup helper for preset rendering
export function getPresetTool(preset: SeoPreset): Tool | undefined {
  return ALL_TOOLS.find((t) => t.id === preset.toolId);
}
