"use client";

import { useRef, useState } from "react";
import LocalToolLayout from "./LocalToolLayout";
import { baseName, downloadBlob, formatBytes } from "./utils";
import { destroyPdfDocument, loadPdfDocument } from "@/lib/pdf/pdfjs";
import type { Tool } from "@/lib/tools";

type DiffLine = { type: "same" | "add" | "del"; text: string };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function extractLines(file: File): Promise<string[]> {
  const doc = await loadPdfDocument(await file.arrayBuffer());
  try {
    const pages = doc.numPages as number;
    if (pages > 150) throw new Error(`${file.name} has ${pages} pages. Compare PDFs handles up to 150 pages.`);
    const lines: string[] = [];
    for (let pageNumber = 1; pageNumber <= pages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      let current = "";
      for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
        if (typeof item.str !== "string") continue;
        current += item.str;
        if (item.hasEOL) {
          const cleaned = current.replace(/\s+/g, " ").trim();
          if (cleaned) lines.push(cleaned);
          current = "";
        }
      }
      const rest = current.replace(/\s+/g, " ").trim();
      if (rest) lines.push(rest);
      if (pageNumber < pages) lines.push("");
    }
    return lines;
  } finally {
    await destroyPdfDocument(doc);
  }
}

function buildDiff(a: string[], b: string[], maxLines = 2500): DiffLine[] {
  const left = a.slice(0, maxLines);
  const right = b.slice(0, maxLines);
  const n = left.length;
  const m = right.length;
  const width = m + 1;
  const table = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        left[i] === right[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (left[i] === right[j]) {
      out.push({ type: "same", text: left[i] });
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      out.push({ type: "del", text: left[i] });
      i += 1;
    } else {
      out.push({ type: "add", text: right[j] });
      j += 1;
    }
  }
  while (i < n) {
    out.push({ type: "del", text: left[i] });
    i += 1;
  }
  while (j < m) {
    out.push({ type: "add", text: right[j] });
    j += 1;
  }
  return out;
}

export default function ComparePdfs({ tool }: { tool: Tool }) {
  const [fileA, setFileA] = useState<File | null>(null);
  const [fileB, setFileB] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diff, setDiff] = useState<DiffLine[] | null>(null);
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const inputARef = useRef<HTMLInputElement>(null);
  const inputBRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setFileA(null);
    setFileB(null);
    setDiff(null);
    setError(null);
    setTruncated(false);
    if (inputARef.current) inputARef.current.value = "";
    if (inputBRef.current) inputBRef.current.value = "";
  };

  const compare = async () => {
    if (!fileA || !fileB) {
      setError("Choose two PDF files to compare.");
      return;
    }
    setBusy(true);
    setError(null);
    setDiff(null);
    try {
      const [a, b] = await Promise.all([extractLines(fileA), extractLines(fileB)]);
      if (a.length + b.length === 0) {
        throw new Error("No selectable text was found in these PDFs. They may be scanned images — run OCR first.");
      }
      setTruncated(a.length > 2500 || b.length > 2500);
      setDiff(buildDiff(a, b));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The PDFs could not be compared.");
    } finally {
      setBusy(false);
    }
  };

  const stats = diff
    ? {
        added: diff.filter((line) => line.type === "add").length,
        removed: diff.filter((line) => line.type === "del").length,
        same: diff.filter((line) => line.type === "same").length,
      }
    : null;

  const visible = diff ? (onlyChanges ? diff.filter((line) => line.type !== "same") : diff) : [];

  const downloadReport = () => {
    if (!diff) return;
    const rows = visible
      .map((line) => {
        const mark = line.type === "add" ? "+" : line.type === "del" ? "-" : " ";
        return `<div class="line ${line.type}"><span class="tag">${mark}</span>${escapeHtml(line.text) || "&nbsp;"}</div>`;
      })
      .join("\n");
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Compare PDFs report</title>
<style>
body{font-family:system-ui,Segoe UI,sans-serif;margin:24px;color:#111827}
h1{font-size:20px;margin:0 0 4px}p{color:#5b6474;font-size:13px;margin:0 0 16px}
.line{display:flex;gap:10px;padding:3px 10px;font:12.5px/1.55 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-word}
.add{background:#eaf7ef;color:#0b513b}.del{background:#fdf0ee;color:#8f2a1c}.same{color:#4b5565}
.tag{flex:none;width:12px;font-weight:700}
</style></head><body>
<h1>Compare PDFs report</h1>
<p>${escapeHtml(fileA?.name ?? "A")} compared with ${escapeHtml(fileB?.name ?? "B")} · +${stats?.added ?? 0} added · -${stats?.removed ?? 0} removed · made with File to PDF (on-device)</p>
${rows}
</body></html>`;
    downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), `${baseName(fileA?.name ?? "document")}-compare-report.html`);
  };

  const pick = (which: "a" | "b", file: File | null) => {
    if (which === "a") setFileA(file);
    else setFileB(file);
    setDiff(null);
    setError(null);
  };

  return (
    <LocalToolLayout tool={tool} wide>
      <div className="ft-local__card">
        <h2>1. Choose the two PDFs</h2>
        <p className="ft-note">
          Compare an older version with a newer one. Text is extracted in this browser tab; neither PDF is uploaded.
        </p>
        <div className="ft-row">
          <div>
            <label className="ft-drop">
              <input
                ref={inputARef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={(event) => pick("a", event.target.files?.[0] ?? null)}
              />
              <strong>{fileA ? "Original PDF" : "Choose original PDF"}</strong>
              <span>{fileA ? `${fileA.name} · ${formatBytes(fileA.size)}` : "Older version (A)"}</span>
            </label>
          </div>
          <div>
            <label className="ft-drop">
              <input
                ref={inputBRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={(event) => pick("b", event.target.files?.[0] ?? null)}
              />
              <strong>{fileB ? "Changed PDF" : "Choose changed PDF"}</strong>
              <span>{fileB ? `${fileB.name} · ${formatBytes(fileB.size)}` : "Newer version (B)"}</span>
            </label>
          </div>
        </div>
      </div>

      <div className="ft-local__card">
        <h2>2. Compare text</h2>
        <p className="ft-note">Added lines are green, removed lines are red. Blank lines are ignored when comparing.</p>
        <div className="ft-actions">
          <button type="button" className="ft-btn ft-btn--primary" onClick={() => void compare()} disabled={busy || !fileA || !fileB}>
            {busy ? "Comparing…" : "Compare PDFs"}
          </button>
          {fileA || fileB || diff ? (
            <button type="button" className="ft-btn ft-btn--secondary" onClick={reset}>
              Clear
            </button>
          ) : null}
          {diff ? (
            <label className="ft-note" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={onlyChanges} onChange={(event) => setOnlyChanges(event.target.checked)} />
              Show only changes
            </label>
          ) : null}
        </div>
        {error ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}

        {diff && stats ? (
          <div className="ft-result-box" aria-live="polite">
            <h3>Comparison ready</h3>
            <div className="ft-stat-grid">
              <div className="ft-stat"><span>Added lines</span><strong>+{stats.added}</strong></div>
              <div className="ft-stat"><span>Removed lines</span><strong>-{stats.removed}</strong></div>
              <div className="ft-stat"><span>Unchanged lines</span><strong>{stats.same}</strong></div>
            </div>
            {stats.added === 0 && stats.removed === 0 ? (
              <p className="ft-note">Both PDFs have the same text.</p>
            ) : null}
            {truncated ? (
              <p className="ft-note">Only the first 2,500 lines of each PDF were compared to keep this fast.</p>
            ) : null}
            <div className="ft-diff" role="log" aria-label="Text differences">
              {visible.length ? (
                visible.map((line, index) => (
                  <div key={index} className={`ft-diff__line ft-diff__line--${line.type}`}>
                    <span className="ft-diff__tag">{line.type === "add" ? "+" : line.type === "del" ? "-" : " "}</span>
                    <span>{line.text || "\u00a0"}</span>
                  </div>
                ))
              ) : (
                <div className="ft-diff__line">No changed lines to show.</div>
              )}
            </div>
            <div className="ft-actions">
              <button type="button" className="ft-btn ft-btn--primary" onClick={downloadReport}>
                Download HTML report
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </LocalToolLayout>
  );
}
