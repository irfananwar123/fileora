"use client";

import type { Tool } from "@/lib/tools";
import "./ToolVisualPreview.css";

const META: Record<string, { badge: string; eyebrow: string; title: string; subtitle: string }> = {
  "compress-pdf": { badge:"18.4 MB → 2.1 MB", eyebrow:"Shrink file size", title:"Compress PDF", subtitle:"Shrink size up to 90%" },
  "merge-pdf": { badge:"PDF + PDF → 1", eyebrow:"Combine into one", title:"Merge PDF", subtitle:"Combine multiple PDFs" },
  "split-pdf": { badge:"1–5 | 6–12", eyebrow:"Extract or cut pages", title:"Split PDF", subtitle:"Cut & extract pages" },
  "split-pdf-by-size": { badge:"< 2 MB parts", eyebrow:"Split by file size", title:"Split by Size", subtitle:"Make portal-ready PDF parts" },
  "remove-blank-pages": { badge:"Auto clean", eyebrow:"Remove empty pages", title:"Remove Blank Pages", subtitle:"Delete blank scanned pages" },
  "id-card-maker": { badge:"Photo + details", eyebrow:"Make ID card", title:"ID Card Maker", subtitle:"Printable ID card PDF" },
  "extract-pdf-pages": { badge:"Pick pages", eyebrow:"Pull pages out", title:"Extract Pages", subtitle:"Pull pages you need" },
  "rotate-pdf": { badge:"90° turn", eyebrow:"Fix page orientation", title:"Rotate PDF", subtitle:"Fix page orientation" },
  "add-page-numbers": { badge:"# 1 2 3", eyebrow:"Number every page", title:"Page Numbers", subtitle:"Add clean page labels" },
  "inspect-pdf": { badge:"Info / meta", eyebrow:"See file details", title:"Inspect PDF", subtitle:"See file details fast" },
  "pdf-to-png": { badge:"PDF → PNG", eyebrow:"Pages to images", title:"PDF to PNG", subtitle:"HD page images" },
  "pdf-to-jpg": { badge:"PDF → JPG", eyebrow:"Pages to JPG", title:"PDF to JPG", subtitle:"Crisp JPG exports" },
  "pdf-to-text": { badge:"PDF → TXT", eyebrow:"Extract readable text", title:"PDF to Text", subtitle:"Extract readable text" },
  "pdf-to-docx": { badge:"PDF → DOCX", eyebrow:"Editable document", title:"PDF to Word", subtitle:"Editable .DOCX layout" },
  "image-to-pdf": { badge:"IMG → PDF", eyebrow:"Photos into PDF", title:"Image to PDF", subtitle:"Photos to clean PDF" },
  "docx-to-pdf": { badge:"DOCX → PDF", eyebrow:"Lock layout", title:"Word to PDF", subtitle:".DOCX to crisp PDF" },
  "pptx-to-pdf": { badge:"PPT → PDF", eyebrow:"Slides as PDF", title:"PPT to PDF", subtitle:"Slides to fast PDF" },
  "txt-to-pdf": { badge:"TXT → PDF", eyebrow:"Plain text to PDF", title:"Text to PDF", subtitle:"Plain text to PDF" },
  "protect-pdf": { badge:"AES-256", eyebrow:"Password & watermark", title:"Protect PDF", subtitle:"Password & security" },
  "unlock-pdf": { badge:"Unlock", eyebrow:"Remove password", title:"Unlock PDF", subtitle:"Remove password lock" },
  "jpg-to-png": { badge:"JPG → PNG", eyebrow:"Convert image", title:"JPG to PNG", subtitle:"Convert image format" },
  "png-to-jpg": { badge:"PNG → JPG", eyebrow:"Convert image", title:"PNG to JPG", subtitle:"Convert image format" },
  "webp-to-png": { badge:"WEBP → PNG", eyebrow:"Convert image", title:"WEBP to PNG", subtitle:"Convert web images" },
  "image-to-webp": { badge:"IMG → WEBP", eyebrow:"Smaller web images", title:"Image to WEBP", subtitle:"Smaller web images" },
  "resize-image": { badge:"Resize px", eyebrow:"Change dimensions", title:"Resize Image", subtitle:"Change dimensions fast" },
  "docx-to-text": { badge:"DOCX → TXT", eyebrow:"Extract text", title:"DOCX to Text", subtitle:"Extract document text" },
  "pptx-to-text": { badge:"PPT → TXT", eyebrow:"Extract slide text", title:"PPT to Text", subtitle:"Extract slide text" },
  "txt-to-docx": { badge:"TXT → DOCX", eyebrow:"Text to document", title:"Text to DOCX", subtitle:"Text to editable doc" },
  "csv-to-xlsx": { badge:"CSV → XLSX", eyebrow:"Sheet-ready file", title:"CSV to Excel", subtitle:"Sheet-ready file" },
  "xlsx-to-csv": { badge:"XLSX → CSV", eyebrow:"Clean CSV export", title:"Excel to CSV", subtitle:"Clean CSV export" },
  "summarize-pdf": { badge:"AI Summary", eyebrow:"Key points fast", title:"Summarize PDF", subtitle:"Get clear key points" },
  "convert-pdf": { badge:"PDF ↔ Office", eyebrow:"Many formats", title:"Convert PDF", subtitle:"Many formats, one tool" },
  "ai-pdf": { badge:"AI ✨", eyebrow:"Chat & insights", title:"AI PDF Studio", subtitle:"Chat & insights" },
  "ocr-pdf": { badge:"Scan → Text", eyebrow:"Make text selectable", title:"Laser OCR", subtitle:"Make scans searchable" },
  "protect-sign": { badge:"Sign ✓", eyebrow:"Sign and lock PDF", title:"Protect & Sign", subtitle:"Sign and lock PDF" },
  "form-filler": { badge:"Fill form", eyebrow:"Fill PDF fields", title:"Form Filler", subtitle:"Fill & flatten forms" },
  "bates-number": { badge:"DOC-0001", eyebrow:"Legal numbering", title:"Page & Bates", subtitle:"Numbers & legal stamps" },
  "crop-repair": { badge:"Crop / Fix", eyebrow:"Trim and clean", title:"Crop & Repair", subtitle:"Trim and clean pages" },
  "print-studio": { badge:"2-Up / Book", eyebrow:"Booklets & ink saver", title:"Print Studio", subtitle:"Booklets & ink saver" },
  "edit-pdf": { badge:"Aa Edit", eyebrow:"Change text & images", title:"Edit PDF", subtitle:"Edit text & images" },
  "bank-to-excel": { badge:"PDF → XLSX", eyebrow:"Statements to sheet", title:"Bank to Excel", subtitle:"Statements & GST to .XLSX" },
  "office-convert": { badge:"PDF ↔ DOCX", eyebrow:"Word, Excel & PPT", title:"Office Convert", subtitle:"Word, Excel & PPT" },
  "scan-enhance": { badge:"Scan → Text", eyebrow:"Clean photos & text", title:"Scan Cleaner", subtitle:"Fix crooked phone photos" },
  "esign-studio": { badge:"PAdES ✓", eyebrow:"Legally signed PDF", title:"E-Sign Studio", subtitle:"Legally signed contracts" },
  "mail-merge": { badge:"CSV → 500", eyebrow:"Certificates & bills", title:"Bulk Mail-Merge", subtitle:"Certificates & 500 PDFs" },
  "study-ai": { badge:"AI ✨", eyebrow:"Chat, Audio & Mind Map", title:"AI PDF Studio", subtitle:"Summary, chat & audio" },
  "translate-pdf": { badge:"EN → HI", eyebrow:"Keep exact layout", title:"Translate PDF", subtitle:"Keep exact layout" },
  "compare-pdf": { badge:"v1 vs v2", eyebrow:"Spot every change", title:"Compare PDF", subtitle:"Spot every change" },
  "redact-audit": { badge:"███ Safe", eyebrow:"Permanently hide PII", title:"Redact PII", subtitle:"Permanently erase data" },
  "share-links": { badge:"Link • 24h", eyebrow:"View-only & expiry", title:"Share Vault", subtitle:"View-only & expiry links" },
  "organize-pdf": { badge:"Organize pages", eyebrow:"Reorder, rotate & crop", title:"Organize PDF", subtitle:"Reorder, rotate & crop" },
  "repair-pdfa": { badge:"Repair / PDF-A", eyebrow:"Fix & archive", title:"Repair & PDF/A", subtitle:"Fix broken & archive files" },
  "pdf-to-excel": { badge:"PDF → XLSX", eyebrow:"Extract tables", title:"PDF to Excel", subtitle:"Extract clean tables" },
  "pdf-to-ppt": { badge:"PDF → PPTX", eyebrow:"Editable slides", title:"PDF to PPT", subtitle:"Editable .PPTX slides" },
  "excel-to-pdf": { badge:"XLSX → PDF", eyebrow:"Sheets to PDF", title:"Excel to PDF", subtitle:"Sheets to print PDF" },
  "html-to-pdf": { badge:"HTML → PDF", eyebrow:"Web to PDF", title:"Web to PDF", subtitle:"Webpages to full PDF" },
  "watermark-pdf": { badge:"Watermark", eyebrow:"Stamp brand & text", title:"Watermark PDF", subtitle:"Stamp brand & text" },
  "protect-unlock-pdf": { badge:"AES-256", eyebrow:"Password & security", title:"Lock & Unlock PDF", subtitle:"Password & security" },
  "pdf-to-word": { badge:"PDF → DOCX", eyebrow:"Editable Word", title:"PDF to Word", subtitle:"Editable .DOCX layout" },
};

export function getToolArtMeta(toolId: string) {
  const art = META[toolId] || { badge: "PDF tool", eyebrow: "Work with PDFs", title: "PDF Tool", subtitle: "Work with PDFs" };
  return { badge: art.badge, eyebrow: art.eyebrow };
}

export default function SculptedToolImage({ tool, className = "" }: { tool: Pick<Tool, "id" | "name">; className?: string }) {
  const art = META[tool.id] || { title: tool.name, subtitle: "PDF tool" };
  return (
    <div className={`sculpt-tool ${className}`.trim()} aria-hidden="true">
      <div className="sculpt-tool__frame">
        <img
          src={`/images/tools/${tool.id}.svg`}
          alt={`${art.title} — ${art.subtitle}`}
          className="sculpt-tool__img"
          loading="lazy"
          decoding="async"
        />
      </div>
    </div>
  );
}
