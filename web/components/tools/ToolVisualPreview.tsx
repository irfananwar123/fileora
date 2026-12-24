"use client";

import type { CSSProperties, ReactElement } from "react";
import type { Tool } from "@/lib/tools";
import "./ToolVisualPreview.css";

type PreviewMeta = {
  eyebrow: string;
  badge: string;
};

export const TOOL_PREVIEW_META: Record<string, PreviewMeta> = {
  "compress-pdf": { eyebrow: "Lossless & Extreme Sub-Pixel Compression", badge: "Up to 90% Smaller" },
  "merge-pdf": { eyebrow: "Cross-Document Page Assembler & Bookmark Builder", badge: "Zero-Lag Web Worker" },
  "bank-to-excel": { eyebrow: "AI TableFormer Extraction to Formula-Ready .XLSX", badge: "Docling Engine" },
  "office-convert": { eyebrow: "Layout-True Word, Excel & PowerPoint Conversion", badge: "Editable Tables" },
  "convert-pdf": { eyebrow: "Layout-True Word, Excel & PowerPoint Conversion", badge: "Editable Tables" },
  "edit-pdf": { eyebrow: "Direct Glyph & Layout Editing Inside Any PDF", badge: "Font-Matched" },
  "esign-studio": { eyebrow: "Cryptographic PAdES Signatures & Multi-Signer Audit Trail", badge: "Tamper-Proof" },
  "protect-sign": { eyebrow: "Cryptographic PAdES Signatures & Multi-Signer Audit Trail", badge: "Tamper-Proof" },
  "redact-audit": { eyebrow: "True Byte-Level PII Destruction & Fake-Redaction Audit", badge: "Zero Text Leaks" },
  "study-ai": { eyebrow: "Executive Briefs, Interactive Mind Maps & Audio Summaries", badge: "Citation Linked" },
  "scan-enhance": { eyebrow: "4-Point Perspective Dewarp, Shadow Removal & 100+ Lang OCR", badge: "OpenCV + Tesseract" },
  "compare-pdf": { eyebrow: "Pixel-True Contract Diff with Red/Green Change Marks", badge: "Side-by-Side" },
  "mail-merge": { eyebrow: "Template + CSV to Personalized PDF Batches", badge: "500 PDFs" },
  "translate-pdf": { eyebrow: "Layout-Mirrored Translation Across Languages", badge: "EN → HI" },
  "print-studio": { eyebrow: "2-Up, Booklet, Poster & Ink-Saver Print Layouts", badge: "Print-Ready" },
  "share-links": { eyebrow: "Protected Sharing with Expiry & Access Controls", badge: "24h Expiry" },
};

function Frame({ children, style }: { children: React.ReactNode; style?: CSSProperties }) {
  return (
    <div className="tvp" style={style} aria-hidden="true">
      <div className="tvp__chrome">
        <span /><span /><span />
      </div>
      <div className="tvp__body">{children}</div>
    </div>
  );
}

function Pill({ children, tone = "ink" }: { children: React.ReactNode; tone?: "ink" | "green" | "lilac" | "sand" }) {
  return <span className={`tvp-pill tvp-pill--${tone}`}>{children}</span>;
}

function CompressPreview() {
  return (
    <Frame>
      <div className="tvp-compress">
        <div className="tvp-compress__doc">
          <div className="tvp-doc">
            <div className="tvp-doc__line" style={{ width: "70%" }} />
            <div className="tvp-doc__line" />
            <div className="tvp-doc__line" style={{ width: "84%" }} />
            <div className="tvp-doc__chart">
              <i style={{ height: "60%" }} /><i style={{ height: "100%" }} /><i style={{ height: "45%" }} /><i style={{ height: "78%" }} /><i style={{ height: "35%" }} />
            </div>
            <div className="tvp-doc__line" style={{ width: "62%" }} />
          </div>
          <div className="tvp-compress__meter">
            <div className="tvp-compress__sizes"><span>18.4 MB</span><strong>2.1 MB</strong></div>
            <div className="tvp-compress__track"><div className="tvp-compress__fill" /><div className="tvp-compress__knob" /></div>
            <div className="tvp-compress__delta"><Pill tone="green">-88%</Pill><span>crisp DPI waveform</span></div>
          </div>
        </div>
      </div>
    </Frame>
  );
}

function MergePreview() {
  return (
    <Frame>
      <div className="tvp-merge">
        <div className="tvp-merge__stack">
          {["PDF 01", "PDF 02", "PDF 03"].map((label, i) => (
            <div key={label} className={`tvp-sheet tvp-sheet--${i + 1}`}>
              <div className="tvp-sheet__tag">{label}</div>
              <div className="tvp-doc__line" style={{ width: "65%" }} />
              <div className="tvp-doc__line" />
              <div className="tvp-doc__line" style={{ width: "50%" }} />
            </div>
          ))}
          <div className="tvp-merge__result">
            <div className="tvp-sheet tvp-sheet--result">
              <div className="tvp-sheet__tag">Master</div>
              <div className="tvp-doc__line" style={{ width: "65%" }} />
              <div className="tvp-doc__line" />
              <div className="tvp-doc__line" style={{ width: "70%" }} />
              <Pill tone="green">42 Pages</Pill>
            </div>
          </div>
        </div>
      </div>
    </Frame>
  );
}

function BankPreview() {
  return (
    <Frame>
      <div className="tvp-bank">
        <div className="tvp-bank__scan">
          <div className="tvp-bank__row muted"><span>Date</span><span>Narration</span><span>Amt</span></div>
          <div className="tvp-bank__row"><span>01/04</span><span>UPI/Store</span><span>-420</span></div>
          <div className="tvp-bank__row"><span>02/04</span><span>Salary</span><span>+85k</span></div>
          <div className="tvp-bank__row"><span>03/04</span><span>GST Inv</span><span>-2.1k</span></div>
        </div>
        <div className="tvp-bank__arrow">→</div>
        <div className="tvp-bank__sheet">
          <div className="tvp-bank__gridhead"><span>Date</span><span>Narration</span><span>Debit</span><span>Balance</span></div>
          {["#F8FAF8", "#FFFFFF", "#F8FAF8"].map((bg, i) => (
            <div key={i} className="tvp-bank__gridrow" style={{ background: bg }}><span /><span /><span /><span /></div>
          ))}
          <Pill tone="green">.XLSX ready</Pill>
        </div>
      </div>
    </Frame>
  );
}

function OfficePreview() {
  return (
    <Frame>
      <div className="tvp-office">
        <div className="tvp-office__card tvp-office__card--pdf">
          <Pill tone="ink">PDF</Pill>
          <div className="tvp-doc__line" style={{ width: "70%" }} />
          <div className="tvp-doc__line" />
          <div className="tvp-office__cols"><span /><span /></div>
        </div>
        <div className="tvp-office__morph">⇄</div>
        <div className="tvp-office__card tvp-office__card--doc">
          <div className="tvp-office__badges"><Pill tone="lilac">DOCX</Pill><Pill tone="green">XLSX</Pill><Pill tone="sand">PPTX</Pill></div>
          <div className="tvp-office__layout">
            <div className="tvp-office__block" />
            <div className="tvp-office__block tvp-office__block--chart" />
          </div>
        </div>
      </div>
    </Frame>
  );
}

function EditPreview() {
  return (
    <Frame>
      <div className="tvp-edit">
        <div className="tvp-edit__page">
          <div className="tvp-doc__line" style={{ width: "55%" }} />
          <div className="tvp-edit__active">
            <span>Agreement terms updated</span>
            <i className="tvp-edit__cursor" />
          </div>
          <div className="tvp-doc__line" style={{ width: "88%" }} />
          <div className="tvp-doc__line" style={{ width: "72%" }} />
          <div className="tvp-edit__stamp">Signature</div>
        </div>
        <div className="tvp-edit__tooltip"><strong>Inter</strong> 11pt <span className="tvp-edit__swatch" /> #050505</div>
      </div>
    </Frame>
  );
}

function EsignPreview() {
  return (
    <Frame>
      <div className="tvp-esign">
        <div className="tvp-esign__contract">
          <div className="tvp-doc__line" style={{ width: "60%" }} />
          <div className="tvp-doc__line" />
          <div className="tvp-doc__line" style={{ width: "75%" }} />
          <div className="tvp-esign__signhere">Sign Here</div>
          <svg className="tvp-esign__sig" viewBox="0 0 180 60" fill="none">
            <path d="M10 42 C 28 10, 45 10, 58 34 S 92 50, 108 28 C 120 10, 140 14, 170 30" stroke="#050505" strokeWidth="2.6" strokeLinecap="round" />
          </svg>
        </div>
        <div className="tvp-esign__badge"><span className="tvp-esign__check">✓</span> PAdES-LTA • Valid</div>
      </div>
    </Frame>
  );
}

function RedactPreview() {
  return (
    <Frame>
      <div className="tvp-redact">
        <div className="tvp-redact__doc">
          <div className="tvp-redact__row"><span>Name: Priya S.</span></div>
          <div className="tvp-redact__row"><span>PAN</span><b className="tvp-redact__bar">██████████</b></div>
          <div className="tvp-redact__row"><span>Email</span><b className="tvp-redact__bar">████████████</b></div>
          <div className="tvp-redact__row"><span>Phone</span><b className="tvp-redact__bar">██████████</b></div>
        </div>
        <div className="tvp-redact__status"><Pill tone="green">0 Hidden Bytes Left</Pill></div>
      </div>
    </Frame>
  );
}

function StudyPreview() {
  return (
    <Frame>
      <div className="tvp-study">
        <div className="tvp-study__doc">
          <div className="tvp-doc__line" style={{ width: "80%" }} />
          <div className="tvp-doc__line" />
          <div className="tvp-doc__line" style={{ width: "65%" }} />
          <Pill tone="lilac">cited p.3</Pill>
        </div>
        <div className="tvp-study__map">
          <div className="tvp-study__node tvp-study__node--root">Brief</div>
          <div className="tvp-study__node">Risks</div>
          <div className="tvp-study__node">Actions</div>
          <svg className="tvp-study__links" viewBox="0 0 120 90"><path d="M60 28 L28 68 M60 28 L92 68" stroke="#B2B3CD" strokeWidth="2"/></svg>
        </div>
        <div className="tvp-study__audio"><span className="tvp-study__wave"><i/><i/><i/><i/><i/></span> 04:12 • AI Brief</div>
      </div>
    </Frame>
  );
}

function ScanPreview() {
  return (
    <Frame>
      <div className="tvp-scan">
        <div className="tvp-scan__photo">
          <div className="tvp-scan__skew">
            <div className="tvp-doc__line" style={{ width: "60%" }} />
            <div className="tvp-doc__line" />
            <div className="tvp-doc__line" style={{ width: "50%" }} />
          </div>
          <i className="tvp-scan__pin tl" /><i className="tvp-scan__pin tr" /><i className="tvp-scan__pin bl" /><i className="tvp-scan__pin br" />
        </div>
        <div className="tvp-scan__arrow">→</div>
        <div className="tvp-scan__clean">
          <div className="tvp-doc__line" style={{ width: "60%" }} />
          <div className="tvp-doc__line" />
          <div className="tvp-doc__line" style={{ width: "75%" }} />
          <Pill tone="green">Searchable PDF</Pill>
        </div>
      </div>
    </Frame>
  );
}

function ComparePreview() {
  return (
    <Frame>
      <div className="tvp-compare">
        <div className="tvp-compare__page"><div className="tvp-doc__line" /><div className="tvp-compare__del">Old clause removed</div><div className="tvp-doc__line" style={{width:"70%"}}/></div>
        <div className="tvp-compare__page"><div className="tvp-doc__line" /><div className="tvp-compare__add">New clause added</div><div className="tvp-doc__line" style={{width:"70%"}}/></div>
      </div>
    </Frame>
  );
}

function MailMergePreview() {
  return (
    <Frame>
      <div className="tvp-mail">
        <div className="tvp-mail__csv"><Pill tone="lilac">CSV</Pill><div className="tvp-doc__line" /><div className="tvp-doc__line" style={{width:"60%"}}/></div>
        <div className="tvp-mail__arrow">→</div>
        <div className="tvp-mail__fan">
          <span /><span /><span />
          <Pill tone="green">500 PDFs</Pill>
        </div>
      </div>
    </Frame>
  );
}

function TranslatePreview() {
  return (
    <Frame>
      <div className="tvp-translate">
        <div className="tvp-translate__page"><Pill tone="ink">EN</Pill><div className="tvp-doc__line" /><div className="tvp-doc__line" style={{width:"75%"}}/></div>
        <div className="tvp-translate__arrow">→</div>
        <div className="tvp-translate__page"><Pill tone="green">HI</Pill><div className="tvp-doc__line" /><div className="tvp-doc__line" style={{width:"75%"}}/></div>
      </div>
    </Frame>
  );
}

function PrintPreview() {
  return (
    <Frame>
      <div className="tvp-print">
        <div className="tvp-print__sheet">
          <div className="tvp-print__grid"><span>1</span><span>2</span><span>3</span><span>4</span></div>
        </div>
        <div className="tvp-print__meta"><Pill tone="sand">2-Up / Booklet</Pill><span>fold-ready layout</span></div>
      </div>
    </Frame>
  );
}

function SharePreview() {
  return (
    <Frame>
      <div className="tvp-share">
        <div className="tvp-share__link"><span className="tvp-share__url">fileora.link/contract</span><Pill tone="green">Protected</Pill></div>
        <div className="tvp-share__controls">
          <div className="tvp-share__toggle"><i /></div><span>24h Expiry</span>
          <Pill tone="ink">Password</Pill>
        </div>
      </div>
    </Frame>
  );
}

function GenericPreview({ tool }: { tool: Tool }) {
  return (
    <Frame>
      <div className="tvp-generic">
        <div className="tvp-generic__doc">
          <div className="tvp-sheet__tag">{tool.output.replace(".", "").toUpperCase()}</div>
          <div className="tvp-doc__line" style={{ width: "68%" }} />
          <div className="tvp-doc__line" />
          <div className="tvp-doc__line" style={{ width: "52%" }} />
        </div>
        <Pill tone="lilac">{tool.serverOnly ? "Secure server" : "On-device"}</Pill>
      </div>
    </Frame>
  );
}

const PREVIEWS: Record<string, () => ReactElement> = {
  "compress-pdf": CompressPreview,
  "merge-pdf": MergePreview,
  "bank-to-excel": BankPreview,
  "office-convert": OfficePreview,
  "convert-pdf": OfficePreview,
  "edit-pdf": EditPreview,
  "esign-studio": EsignPreview,
  "protect-sign": EsignPreview,
  "redact-audit": RedactPreview,
  "study-ai": StudyPreview,
  "ai-pdf": StudyPreview,
  "summarize-pdf": StudyPreview,
  "scan-enhance": ScanPreview,
  "compare-pdf": ComparePreview,
  "mail-merge": MailMergePreview,
  "translate-pdf": TranslatePreview,
  "print-studio": PrintPreview,
  "share-links": SharePreview,
};

export default function ToolVisualPreview({ tool, className }: { tool: Tool; className?: string }) {
  const Preview = PREVIEWS[tool.id];
  return <div className={className}>{Preview ? <Preview /> : <GenericPreview tool={tool} />}</div>;
}
