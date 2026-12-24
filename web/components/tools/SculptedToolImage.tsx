"use client";

import type { CSSProperties } from "react";
import type { Tool } from "@/lib/tools";
import "./ToolVisualPreview.css";

type SliceKind = "pinch" | "merge" | "split" | "fold" | "grid" | "star" | "pen" | "shield" | "scan" | "redact" | "compare" | "waves" | "booklet" | "cascade" | "lock" | "link" | "rotate" | "pages" | "image" | "text" | "doc" | "stamp" | "generic";

type ToolArt = {
  stops: [string, string, string];
  slice: SliceKind;
  pill: string;
  title: string;
  subtitle: string;
};

const A: Record<string, ToolArt> = {
  "compress-pdf": { stops:["#09481E","#10B981","#A3E635"], slice:"pinch", pill:"18MB → 2MB", title:"Compress PDF", subtitle:"Shrink file size" },
  "merge-pdf": { stops:["#1E1B4B","#3741E1","#38BDF8"], slice:"merge", pill:"PDF + PDF", title:"Merge PDF", subtitle:"Combine into one" },
  "split-pdf": { stops:["#7F1D1D","#E02E2E","#FB923C"], slice:"split", pill:"1 → 2+", title:"Split PDF", subtitle:"Extract or cut pages" },
  "extract-pdf-pages": { stops:["#7C2D12","#EA580C","#FDBA74"], slice:"pages", pill:"Pick pages", title:"Extract Pages", subtitle:"Pull pages out" },
  "rotate-pdf": { stops:["#78350F","#D97706","#FCD34D"], slice:"rotate", pill:"90° turn", title:"Rotate PDF", subtitle:"Fix page orientation" },
  "add-page-numbers": { stops:["#334155","#64748B","#CBD5E1"], slice:"stamp", pill:"# 1 2 3", title:"Page Numbers", subtitle:"Number every page" },
  "inspect-pdf": { stops:["#1F2937","#6B7280","#D1D5DB"], slice:"scan", pill:"Info", title:"Inspect PDF", subtitle:"See file details" },
  "pdf-to-png": { stops:["#0C4A6E","#0EA5E9","#7DD3FC"], slice:"image", pill:"PDF → PNG", title:"PDF to PNG", subtitle:"Pages to images" },
  "pdf-to-jpg": { stops:["#164E63","#06B6D4","#A5F3FC"], slice:"image", pill:"PDF → JPG", title:"PDF to JPG", subtitle:"Pages to JPG" },
  "pdf-to-text": { stops:["#1E3A8A","#3B82F6","#BFDBFE"], slice:"text", pill:"PDF → TXT", title:"PDF to Text", subtitle:"Extract readable text" },
  "pdf-to-docx": { stops:["#1D4ED8","#7C3AED","#EC4899"], slice:"fold", pill:"PDF → DOCX", title:"PDF to Word", subtitle:"Editable document" },
  "image-to-pdf": { stops:["#14532D","#22C55E","#BBF7D0"], slice:"image", pill:"IMG → PDF", title:"Image to PDF", subtitle:"Photos into PDF" },
  "docx-to-pdf": { stops:["#1E40AF","#6366F1","#C4B5FD"], slice:"doc", pill:"DOCX → PDF", title:"Word to PDF", subtitle:"Lock layout" },
  "pptx-to-pdf": { stops:["#9A3412","#F97316","#FED7AA"], slice:"doc", pill:"PPT → PDF", title:"PPT to PDF", subtitle:"Slides as PDF" },
  "txt-to-pdf": { stops:["#374151","#9CA3AF","#E5E7EB"], slice:"text", pill:"TXT → PDF", title:"Text to PDF", subtitle:"Plain text to PDF" },
  "protect-pdf": { stops:["#312E81","#6366F1","#A5B4FC"], slice:"lock", pill:"AES-256", title:"Protect & Stamp", subtitle:"Password & watermark" },
  "unlock-pdf": { stops:["#3F3F46","#A1A1AA","#FDE68A"], slice:"lock", pill:"Unlock", title:"Unlock PDF", subtitle:"Remove password" },
  "jpg-to-png": { stops:["#065F46","#34D399","#D1FAE5"], slice:"image", pill:"JPG → PNG", title:"JPG to PNG", subtitle:"Convert image" },
  "png-to-jpg": { stops:["#155E75","#22D3EE","#CFFAFE"], slice:"image", pill:"PNG → JPG", title:"PNG to JPG", subtitle:"Convert image" },
  "webp-to-png": { stops:["#4D7C0F","#84CC16","#ECFCCB"], slice:"image", pill:"WEBP → PNG", title:"WEBP to PNG", subtitle:"Convert image" },
  "image-to-webp": { stops:["#166534","#4ADE80","#DCFCE7"], slice:"image", pill:"IMG → WEBP", title:"Image to WEBP", subtitle:"Smaller web images" },
  "resize-image": { stops:["#92400E","#F59E0B","#FEF3C7"], slice:"image", pill:"Resize", title:"Resize Image", subtitle:"Change dimensions" },
  "docx-to-text": { stops:["#1E40AF","#60A5FA","#DBEAFE"], slice:"text", pill:"DOCX → TXT", title:"DOCX to Text", subtitle:"Extract text" },
  "pptx-to-text": { stops:["#C2410C","#FB923C","#FFEDD5"], slice:"text", pill:"PPT → TXT", title:"PPT to Text", subtitle:"Extract slide text" },
  "txt-to-docx": { stops:["#475569","#94A3B8","#E2E8F0"], slice:"doc", pill:"TXT → DOCX", title:"Text to DOCX", subtitle:"Text to document" },
  "csv-to-xlsx": { stops:["#166534","#22C55E","#BBF7D0"], slice:"grid", pill:"CSV → XLSX", title:"CSV to Excel", subtitle:"Sheet-ready file" },
  "xlsx-to-csv": { stops:["#14532D","#86EFAC","#F0FDF4"], slice:"grid", pill:"XLSX → CSV", title:"Excel to CSV", subtitle:"Clean CSV export" },
  "convert-pdf": { stops:["#1D4ED8","#7C3AED","#EC4899"], slice:"fold", pill:"PDF ↔ Office", title:"Convert PDF", subtitle:"Many formats" },
  "ai-pdf": { stops:["#4C1D95","#DB2777","#F59E0B"], slice:"star", pill:"AI ✨", title:"AI PDF Studio", subtitle:"Chat & insights" },
  "ocr-pdf": { stops:["#0369A1","#06B6D4","#34D399"], slice:"scan", pill:"Scan → Text", title:"Scan & OCR", subtitle:"Make text selectable" },
  "protect-sign": { stops:["#030303","#42423C","#F5A822"], slice:"shield", pill:"Sign ✓", title:"Protect & Sign", subtitle:"Sign and lock PDF" },
  "form-filler": { stops:["#4338CA","#818CF8","#E0E7FF"], slice:"pen", pill:"Fill form", title:"Form Filler", subtitle:"Fill PDF fields" },
  "bates-number": { stops:["#1F2937","#F59E0B","#FDE68A"], slice:"stamp", pill:"Bates #", title:"Bates Number", subtitle:"Legal numbering" },
  "crop-repair": { stops:["#7C2D12","#F97316","#FED7AA"], slice:"scan", pill:"Crop/Fix", title:"Crop & Repair", subtitle:"Trim and clean" },
  "print-studio": { stops:["#334155","#D97706","#FDE047"], slice:"booklet", pill:"2-Up / Book", title:"Print Studio", subtitle:"Booklets & ink saver" },
  "edit-pdf": { stops:["#1E293B","#4F46E5","#C084FC"], slice:"pen", pill:"Aa Edit", title:"Edit PDF", subtitle:"Change text & images" },
  "bank-to-excel": { stops:["#0F766E","#059669","#6EE7B7"], slice:"grid", pill:"PDF → XLSX", title:"Bank to Excel", subtitle:"Statements to sheet" },
  "office-convert": { stops:["#1D4ED8","#7C3AED","#EC4899"], slice:"fold", pill:"PDF ↔ DOCX", title:"Office Convert", subtitle:"Word, Excel & PPT" },
  "scan-enhance": { stops:["#0369A1","#06B6D4","#34D399"], slice:"scan", pill:"Scan → Text", title:"Scan & OCR", subtitle:"Clean photos & text" },
  "esign-studio": { stops:["#030303","#42423C","#F5A822"], slice:"shield", pill:"Sign ✓", title:"E-Sign Studio", subtitle:"Legally signed PDF" },
  "mail-merge": { stops:["#064E3B","#0D9488","#2DD4BF"], slice:"cascade", pill:"CSV → 500", title:"Bulk Mail-Merge", subtitle:"Certificates & bills" },
  "study-ai": { stops:["#4C1D95","#DB2777","#F59E0B"], slice:"star", pill:"AI ✨", title:"AI PDF Studio", subtitle:"Chat, Audio & Mind Map" },
  "translate-pdf": { stops:["#581C87","#9333EA","#F472B6"], slice:"waves", pill:"EN → HI", title:"Translate PDF", subtitle:"Keep exact layout" },
  "compare-pdf": { stops:["#0F172A","#10B981","#EF4444"], slice:"compare", pill:"v1 vs v2", title:"Compare PDF", subtitle:"Spot every change" },
  "redact-audit": { stops:["#18181B","#DC2626","#F43F5E"], slice:"redact", pill:"███ Safe", title:"Redact PDF", subtitle:"Permanently hide PII" },
  "share-links": { stops:["#111827","#2563EB","#60A5FA"], slice:"link", pill:"Link • 24h", title:"Share Vault", subtitle:"View-only & expiry" },
};

function getArt(toolId: string): ToolArt {
  return A[toolId] || { stops:["#334155","#64748B","#CBD5E1"], slice:"generic", pill:"PDF tool", title:"PDF Tool", subtitle:"Work with PDFs" };
}

function Shape({ slice }: { slice: SliceKind }) {
  const common = { fill: "none", stroke: "rgba(255,255,255,0.35)", strokeWidth: 1.2 } as const;
  return (
    <g>
      <path d="M18 10 L82 10 Q92 10 92 20 L92 76 Q92 86 82 86 L18 86 Q8 86 8 76 L8 20 Q8 10 18 10 Z" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
      {slice === "pinch" && (<><path d="M8 38 C28 28, 40 28, 50 38 C60 48, 72 48, 92 38" {...common} /><path d="M8 58 C28 68, 40 68, 50 58 C60 48, 72 48, 92 58" {...common} /><path d="M42 24 L58 24 L54 48 L58 72 L42 72 L46 48 Z" fill="rgba(255,255,255,0.18)" /></>)}
      {slice === "merge" && (<><path d="M28 20 C40 30, 40 66, 28 76" {...common} /><path d="M72 20 C60 30, 60 66, 72 76" {...common} /><rect x="44" y="28" width="12" height="40" rx="4" fill="rgba(255,255,255,0.18)" /></>)}
      {slice === "split" && (<><path d="M30 14 L70 82" stroke="rgba(255,255,255,0.65)" strokeWidth="2" /><path d="M24 14 L64 82" {...common} /><path d="M36 14 L76 82" {...common} /></>)}
      {slice === "fold" && (<><path d="M20 22 H64 L80 38 V74 H20 Z" {...common} /><path d="M64 22 V38 H80" {...common} /><path d="M28 52 H58 M28 60 H50" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" /></>)}
      {slice === "grid" && (<><path d="M20 28 H80 M20 42 H80 M20 56 H80 M20 70 H80 M34 20 V78 M50 20 V78 M66 20 V78" {...common} /><path d="M20 28 H50 V42 H20 Z" fill="rgba(255,255,255,0.16)" /></>)}
      {slice === "star" && (<><path d="M50 18 L58 36 L78 38 L62 50 L68 70 L50 58 L32 70 L38 50 L22 38 L42 36 Z" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.45)" /><path d="M18 62 C30 54, 42 54, 54 62 C66 70, 78 70, 90 62" {...common} /></>)}
      {slice === "pen" && (<><path d="M62 22 L78 38 L40 76 L24 76 L24 60 Z" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.45)" /><path d="M56 28 L72 44" {...common} /><path d="M24 46 H46 M24 54 H40" stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" /></>)}
      {slice === "shield" && (<><path d="M50 18 L74 28 V48 C74 62 64 72 50 78 C36 72 26 62 26 48 V28 Z" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.45)" /><path d="M44 50 C44 44, 56 44, 56 50 C56 54, 52 56, 52 60 H48 C48 56, 44 54, 44 50 Z" fill="rgba(255,255,255,0.35)" /></>)}
      {slice === "scan" && (<><path d="M24 24 H40 M24 24 V40 M76 24 H60 M76 24 V40 M24 72 H40 M24 72 V56 M76 72 H60 M76 72 V56" stroke="rgba(255,255,255,0.6)" strokeWidth="1.8" /><path d="M18 48 H82" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" /></>)}
      {slice === "redact" && (<><rect x="22" y="30" width="56" height="10" rx="2" fill="rgba(0,0,0,0.28)" /><rect x="22" y="48" width="40" height="10" rx="2" fill="rgba(0,0,0,0.28)" /><path d="M22 68 H78" {...common} /></>)}
      {slice === "compare" && (<><path d="M50 16 V80" stroke="rgba(255,255,255,0.75)" strokeWidth="1.8" /><path d="M24 28 H44 M24 40 H42 M24 52 H44" stroke="#86EFAC" strokeWidth="1.8" /><path d="M56 28 H76 M58 40 H76 M56 52 H74" stroke="#FCA5A5" strokeWidth="1.8" /></>)}
      {slice === "waves" && (<><circle cx="50" cy="48" r="12" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.45)" /><path d="M18 40 C28 30, 34 30, 40 40" {...common} /><path d="M60 56 C66 66, 72 66, 82 56" {...common} /><path d="M18 56 C28 66, 34 66, 40 56" {...common} /><path d="M60 40 C66 30, 72 30, 82 40" {...common} /></>)}
      {slice === "booklet" && (<><path d="M50 24 V74" stroke="rgba(255,255,255,0.6)" strokeWidth="1.5" /><path d="M22 28 H50 V72 H22 Z" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.35)" /><path d="M50 28 H78 V72 H50 Z" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.35)" /></>)}
      {slice === "cascade" && (<><rect x="26" y="24" width="34" height="44" rx="4" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.35)" /><rect x="36" y="30" width="34" height="44" rx="4" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.35)" /><rect x="46" y="36" width="34" height="44" rx="4" fill="rgba(255,255,255,0.18)" stroke="rgba(255,255,255,0.4)" /></>)}
      {slice === "lock" && (<><rect x="32" y="42" width="36" height="28" rx="5" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.45)" /><path d="M38 42 V34 C38 26 62 26 62 34 V42" {...common} /><circle cx="50" cy="56" r="3" fill="rgba(255,255,255,0.75)" /></>)}
      {slice === "link" && (<><path d="M40 42 L30 52 C24 58 24 66 30 72 C36 78 44 78 50 72 L58 64" {...common} strokeWidth="2" /><path d="M60 54 L70 44 C76 38 76 30 70 24 C64 18 56 18 50 24 L42 32" {...common} strokeWidth="2" /><path d="M40 58 L60 38" stroke="rgba(255,255,255,0.55)" strokeWidth="2" /></>)}
      {slice === "rotate" && (<><path d="M50 24 A24 24 0 1 1 30 36" {...common} strokeWidth="2" /><path d="M30 24 V36 H42" stroke="rgba(255,255,255,0.6)" strokeWidth="2" /></>)}
      {slice === "pages" && (<><path d="M28 24 H58 L72 38 V74 H28 Z" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.4)" /><path d="M58 24 V38 H72" {...common} /><path d="M36 50 H60 M36 58 H56" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" /></>)}
      {slice === "image" && (<><rect x="24" y="28" width="52" height="40" rx="4" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.4)" /><circle cx="38" cy="40" r="4" fill="rgba(255,255,255,0.55)" /><path d="M24 60 L42 46 L52 54 L60 48 L76 60 V68 H24 Z" fill="rgba(255,255,255,0.2)" /></>)}
      {slice === "text" && (<><path d="M28 28 H72 M28 40 H72 M28 52 H58 M28 64 H50" stroke="rgba(255,255,255,0.55)" strokeWidth="2" /><path d="M62 56 H76 V72 H62 Z" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.35)" /></>)}
      {slice === "doc" && (<><path d="M30 22 H58 L72 36 V74 H30 Z" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.42)" /><path d="M58 22 V36 H72" {...common} /><path d="M38 50 H64 M38 58 H58" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" /></>)}
      {slice === "stamp" && (<><circle cx="50" cy="44" r="16" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.45)" /><path d="M42 44 H58 M50 36 V52" stroke="rgba(255,255,255,0.6)" strokeWidth="1.8" /><path d="M34 68 H66" stroke="rgba(255,255,255,0.45)" strokeWidth="2" /></>)}
      {slice === "generic" && (<><path d="M28 24 H58 L72 38 V74 H28 Z" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.42)" /><path d="M40 52 H60 M40 60 H54" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" /></>)}
    </g>
  );
}

export default function SculptedToolImage({ tool, className = "" }: { tool: Pick<Tool, "id" | "name">; className?: string }) {
  const art = getArt(tool.id);
  const id = `g_${tool.id.replace(/[^a-z0-9]/gi, "_")}`;
  const style = {
    "--tool-a": art.stops[0],
    "--tool-b": art.stops[1],
    "--tool-c": art.stops[2],
  } as CSSProperties;
  return (
    <div className={`sculpt-tool ${className}`.trim()} style={style} aria-hidden="true">
      <div className="sculpt-tool__frame">
        <div className="sculpt-tool__pill">{art.pill}</div>
        <div className="sculpt-tool__art">
          <svg className="sculpt-tool__svg" viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" role="img" focusable="false">
            <defs>
              <linearGradient id={id} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={art.stops[0]} />
                <stop offset="52%" stopColor={art.stops[1]} />
                <stop offset="100%" stopColor={art.stops[2]} />
              </linearGradient>
              <linearGradient id={`${id}_shine`} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(255,255,255,0)" />
                <stop offset="50%" stopColor="rgba(255,255,255,0.30)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </linearGradient>
              <pattern id={`${id}_grid`} width="14" height="14" patternUnits="userSpaceOnUse">
                <circle cx="1" cy="1" r="1" fill="rgba(255,255,255,0.18)" />
              </pattern>
            </defs>
            <rect x="0" y="0" width="320" height="200" rx="0" fill={`url(#${id})`} />
            <rect x="0" y="0" width="320" height="200" fill={`url(#${id}_grid)`} opacity="0.25" />
            <ellipse cx="250" cy="40" rx="90" ry="70" fill="rgba(255,255,255,0.10)" />
            <ellipse cx="70" cy="170" rx="90" ry="70" fill="rgba(0,0,0,0.10)" />
            <g transform="translate(36,44)">
              <rect x="0" y="0" width="112" height="112" rx="28" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.28)" />
              <g transform="translate(6,8) scale(1.0)">
                <Shape slice={art.slice} />
              </g>
            </g>
            <g transform="translate(186,54)">
              <rect x="0" y="0" width="104" height="92" rx="16" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.26)" />
              <rect x="10" y="10" width="84" height="72" rx="10" fill="rgba(0,0,0,0.10)" />
              {(art.slice==="merge"||art.slice==="cascade") && (<g><rect x="18" y="20" width="28" height="38" rx="4" fill="rgba(255,255,255,0.22)"/><rect x="40" y="26" width="28" height="38" rx="4" fill="rgba(255,255,255,0.34)" stroke="rgba(255,255,255,0.35)"/><path d="M46 45 L58 45 M52 39 L52 51" stroke="#fff" strokeWidth="1.8"/></g>)}
              {(art.slice==="split"||art.slice==="pages") && (<g><rect x="18" y="20" width="28" height="52" rx="4" fill="rgba(255,255,255,0.20)"/><rect x="58" y="20" width="28" height="22" rx="4" fill="rgba(255,255,255,0.32)"/><rect x="58" y="48" width="28" height="24" rx="4" fill="rgba(255,255,255,0.24)"/><path d="M50 18 L50 76" stroke="rgba(255,255,255,0.75)" strokeDasharray="3 2"/></g>)}
              {(art.slice==="pinch") && (<g><rect x="18" y="20" width="26" height="52" rx="4" fill="rgba(255,255,255,0.20)"/><rect x="60" y="28" width="26" height="36" rx="4" fill="rgba(255,255,255,0.34)"/><path d="M46 46 L58 46" stroke="#A7F3D0" strokeWidth="2"/><path d="M54 40 L58 46 L54 52" fill="none" stroke="#A7F3D0" strokeWidth="2"/></g>)}
              {(art.slice==="grid") && (<g><path d="M18 24H86 M18 36H86 M18 48H86 M18 60H86 M18 72H86 M40 24V72 M62 24V72" stroke="rgba(255,255,255,0.28)"/><rect x="18" y="24" width="22" height="12" fill="rgba(255,255,255,0.18)"/><rect x="40" y="36" width="22" height="12" fill="rgba(167,243,208,0.22)"/></g>)}
              {(art.slice==="scan"||art.slice==="image") && (<g><rect x="20" y="22" width="64" height="48" rx="6" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.28)"/><path d="M20 46H84" stroke="#67E8F9" strokeWidth="1.5"/><circle cx="38" cy="36" r="5" fill="rgba(255,255,255,0.35)"/></g>)}
              {(art.slice==="shield"||art.slice==="lock") && (<g><path d="M52 24 L72 32 V48 C72 60 64 68 52 74 C40 68 32 60 32 48 V32 Z" fill="rgba(255,255,255,0.18)" stroke="rgba(255,255,255,0.45)"/><path d="M48 50 L51 54 L58 44" fill="none" stroke="#FDE68A" strokeWidth="2"/></g>)}
              {(art.slice==="redact") && (<g><rect x="18" y="28" width="68" height="8" rx="2" fill="rgba(0,0,0,0.35)"/><rect x="18" y="42" width="46" height="8" rx="2" fill="rgba(0,0,0,0.35)"/><rect x="18" y="56" width="58" height="8" rx="2" fill="rgba(255,255,255,0.16)"/></g>)}
              {(art.slice==="compare") && (<g><rect x="18" y="22" width="30" height="50" rx="4" fill="rgba(255,255,255,0.14)"/><rect x="56" y="22" width="30" height="50" rx="4" fill="rgba(255,255,255,0.14)"/><path d="M24 34H42 M24 42H40" stroke="#86EFAC" strokeWidth="1.8"/><path d="M62 34H80 M62 42H78" stroke="#FCA5A5" strokeWidth="1.8"/></g>)}
              {(art.slice==="star"||art.slice==="waves"||art.slice==="pen"||art.slice==="fold"||art.slice==="doc"||art.slice==="text"||art.slice==="booklet"||art.slice==="rotate"||art.slice==="stamp"||art.slice==="link"||art.slice==="generic") && (<g><rect x="18" y="22" width="68" height="10" rx="4" fill="rgba(255,255,255,0.24)"/><rect x="18" y="38" width="50" height="8" rx="4" fill="rgba(255,255,255,0.18)"/><rect x="18" y="52" width="58" height="8" rx="4" fill="rgba(255,255,255,0.14)"/><rect x="18" y="66" width="34" height="8" rx="4" fill="rgba(255,255,255,0.22)"/></g>)}
            </g>
            <g className="sculpt-tool__sheen">
              <rect x="-80" y="0" width="90" height="200" fill={`url(#${id}_shine)`} transform="skewX(-18)" />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}

export function getToolArtMeta(toolId: string) {
  const art = getArt(toolId);
  return { badge: art.pill, eyebrow: art.subtitle };
}
