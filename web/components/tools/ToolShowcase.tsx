type ToolLike = {
  id: string;
  name: string;
  category: string;
  description: string;
  accept?: string[];
  output?: string;
  multiple?: boolean;
};

const TAGLINES: Record<string, string> = {
  organize: "combine, split and arrange pages",
  convert: "move between PDF and office or image formats",
  security: "protect, sign and redact your documents",
  ai: "ask questions, OCR and analyse your PDF",
  image: "edit and convert images",
  edit: "edit, annotate and refine your PDF",
  office: "convert and work with office files",
};

const FLOWS: Record<string, string> = {
  "merge-pdf": "2 files → 1 PDF",
  "split-pdf": "1 PDF → N files",
  "compress-pdf": "Big PDF → smaller PDF",
  "pdf-to-docx": "PDF → DOCX",
  "pdf-to-excel": "PDF → XLSX",
  "pdf-to-jpg": "PDF → JPG",
  "jpg-to-pdf": "JPG → PDF",
  "edit-pdf": "Edit → save PDF",
  "ocr-pdf": "Scan → searchable PDF",
  "ai-pdf": "Ask → answer",
  "protect-pdf": "Lock → protected PDF",
  "add-blank-pages": "Pages → pages + blanks",
  "remove-blank-pages": "Pages → pages without blanks",
  "resize-image": "Image → resized image",
  "convert-to-pdf": "File → PDF",
  "sign-pdf": "Sign → signed PDF",
  "redact-pdf": "Redact → cleaned PDF",
};

const POINTS: Record<string, string[]> = {
  organize: [
    "Combine, split or reorder pages in one flow",
    "Keep page order and content intact",
    "Download a clean, ready-to-share PDF",
  ],
  convert: [
    "Choose the output format you need",
    "Keep the content and layout readable",
    "Download the converted file",
  ],
  security: [
    "Add a password, permissions or a signature",
    "Redact or watermark where supported",
    "Download the protected file",
  ],
  ai: [
    "Ask questions or extract data from the document",
    "Get answers with page references",
    "Copy or download the result",
  ],
  image: [
    "Resize, scan or edit the image",
    "Keep the file usable for print or web",
    "Download the new image",
  ],
  edit: [
    "Add, change or remove content",
    "Annotate and flatten when needed",
    "Download the updated PDF",
  ],
  office: [
    "Convert office files to PDF or text",
    "Keep the structure readable",
    "Download the converted file",
  ],
};

export function ToolShowcase({ tool }: { tool: ToolLike }) {
  const variant = tool.category || "organize";
  const flow = FLOWS[tool.id] ?? `${tool.name} → ${tool.output || "PDF"}`;
  const points = POINTS[variant] || POINTS.edit;
  const input = tool.accept && tool.accept.length ? tool.accept.join(", ") : "PDF";
  const output = tool.output || "PDF";
  const batch = tool.multiple ? "Yes" : "Single file";

  return (
    <section className={`tool-does tool-does--${variant}`} aria-labelledby="tool-does-heading">
      <div className="shell">
        <div className="tool-does__head">
          <span className="eyebrow">What it does</span>
          <h2 id="tool-does-heading">
            {tool.name}: {TAGLINES[variant] || TAGLINES.edit}
          </h2>
          <p>{tool.description}</p>
        </div>

        <div className="tool-does__grid">
          <div className="tool-does__stage">
            <img
              src={`/images/tools/${tool.id}.svg`}
              alt={`${tool.name} preview`}
              width={1200}
              height={750}
              loading="lazy"
              decoding="async"
            />
            <div className="tool-does__float">
              <span className="tool-does__float-label">Result</span>
              <strong>{flow}</strong>
              <small>Ready to download</small>
            </div>
          </div>

          <div className="tool-does__copy">
            <h3>What you get</h3>
            <ul className="tool-does__points">
              {points.map((point) => (
                <li key={point}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  <span>{point}</span>
                </li>
              ))}
            </ul>

            <div className="tool-does__meta">
              <div>
                <span>Input</span>
                <strong>{input}</strong>
              </div>
              <div>
                <span>Output</span>
                <strong>{output}</strong>
              </div>
              <div>
                <span>Batch</span>
                <strong>{batch}</strong>
              </div>
            </div>

            <a className="btn btn--primary" href="#tool-workspace">
              Use {tool.name}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}