"use client";

import { useRef, useState } from "react";
import LocalToolLayout from "./LocalToolLayout";
import { baseName, downloadBlob, formatBytes } from "./utils";
import { destroyPdfDocument, getPdfPageCount } from "@/lib/pdf/pdfjs";
import type { Tool } from "@/lib/tools";

function parsePageList(input: string, total: number): Set<number> {
  const pages = new Set<number>();
  const parts = input.split(/[,\s]+/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length) throw new Error("Enter the page numbers to delete, for example 2,4-6.");
  for (const part of parts) {
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (start < 1 || end < start) throw new Error(`“${part}” is not a valid page range.`);
      if (end > total) throw new Error(`Page ${end} is beyond the last page (${total}).`);
      for (let page = start; page <= end; page += 1) pages.add(page);
    } else if (/^\d+$/.test(part)) {
      const page = Number(part);
      if (page < 1 || page > total) throw new Error(`Page ${page} is not in this PDF (1–${total}).`);
      pages.add(page);
    } else {
      throw new Error(`“${part}” is not a page number or range. Use numbers like 2,4-6.`);
    }
  }
  if (pages.size >= total) throw new Error("You cannot delete every page — keep at least one page.");
  return pages;
}

export default function DeletePdfPages({ tool }: { tool: Tool }) {
  const [file, setFile] = useState<File | null>(null);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [pagesInput, setPagesInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ blob: Blob; name: string; remaining: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setFile(null);
    setTotalPages(null);
    setPagesInput("");
    setError(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const pickFile = async (next: File | null) => {
    reset();
    if (!next) return;
    if (!next.name.toLowerCase().endsWith(".pdf") && next.type !== "application/pdf") {
      setError("Choose a PDF file.");
      return;
    }
    setFile(next);
    setLoading(true);
    try {
      const count = await getPdfPageCount(next);
      setTotalPages(count);
    } catch {
      setError("This PDF could not be opened. It may be damaged or password-protected.");
      setFile(null);
      setTotalPages(null);
    } finally {
      setLoading(false);
    }
  };

  const removePages = async () => {
    if (!file || !totalPages) {
      setError("Choose a PDF first.");
      return;
    }
    setError(null);
    setResult(null);
    let toDelete: Set<number>;
    try {
      toDelete = parsePageList(pagesInput, totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check the page numbers.");
      return;
    }
    setBusy(true);
    try {
      const { PDFDocument } = await import("pdf-lib");
      const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      const keep: number[] = [];
      for (let page = 1; page <= totalPages; page += 1) {
        if (!toDelete.has(page)) keep.push(page - 1);
      }
      const out = await PDFDocument.create();
      const copied = await out.copyPages(source, keep);
      copied.forEach((page) => out.addPage(page));
      out.setTitle(`${baseName(file.name)} - pages removed`);
      out.setCreator("File to PDF");
      out.setProducer("File to PDF (pdf-lib)");
      const bytes = await out.save();
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
      setResult({
        blob,
        name: `${baseName(file.name)}-pages-removed.pdf`,
        remaining: keep.length,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The pages could not be removed from this PDF.");
    } finally {
      setBusy(false);
    }
  };

  // Preview which pages will stay, when the input is valid.
  let previewRemaining: number | null = null;
  let previewError: string | null = null;
  if (totalPages && pagesInput.trim()) {
    try {
      const set = parsePageList(pagesInput, totalPages);
      previewRemaining = totalPages - set.size;
    } catch (err) {
      previewError = err instanceof Error ? err.message : null;
    }
  }

  return (
    <LocalToolLayout tool={tool}>
      <div className="ft-local__card">
        <h2>1. Choose a PDF</h2>
        <p className="ft-note">Remove pages you do not want to share. The PDF stays in this browser tab and is not uploaded.</p>
        <label className="ft-drop">
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,application/pdf"
            onChange={(event) => void pickFile(event.target.files?.[0] ?? null)}
          />
          <strong>{file ? "Choose a different PDF" : "Tap to choose a PDF"}</strong>
          <span>
            {loading
              ? "Opening PDF…"
              : file
                ? `${file.name} · ${formatBytes(file.size)}${totalPages ? ` · ${totalPages} page${totalPages === 1 ? "" : "s"}` : ""}`
                : "PDF file"}
          </span>
        </label>
        {error && !file ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}
      </div>

      {file && totalPages ? (
        <div className="ft-local__card">
          <h2>2. Pages to delete</h2>
          <p className="ft-note">
            This PDF has {totalPages} page{totalPages === 1 ? "" : "s"}. Enter page numbers or ranges, for example{" "}
            <strong>2,4-6</strong>.
          </p>
          <label className="ft-field">
            Delete pages
            <input
              value={pagesInput}
              onChange={(event) => setPagesInput(event.target.value)}
              placeholder="e.g. 2,4-6"
              inputMode="numeric"
              autoComplete="off"
            />
          </label>
          <p className="ft-note" style={{ marginTop: 8 }}>
            {previewError
              ? previewError
              : previewRemaining !== null
                ? `${previewRemaining} page${previewRemaining === 1 ? "" : "s"} will remain in the new PDF.`
                : "Pages you list here will be removed; everything else stays in the same order."}
          </p>
        </div>
      ) : null}

      {file && totalPages ? (
        <div className="ft-local__card">
          <h2>3. Remove pages and download</h2>
          <div className="ft-actions">
            <button
              type="button"
              className="ft-btn ft-btn--primary"
              onClick={() => void removePages()}
              disabled={busy || !pagesInput.trim()}
            >
              {busy ? "Removing pages…" : "Remove pages"}
            </button>
            <button type="button" className="ft-btn ft-btn--secondary" onClick={reset}>
              Clear
            </button>
          </div>
          {error ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}
          {result ? (
            <div className="ft-result-box" aria-live="polite">
              <h3>Your edited PDF is ready</h3>
              <div className="ft-stat-grid">
                <div className="ft-stat"><span>Pages remaining</span><strong>{result.remaining}</strong></div>
                <div className="ft-stat"><span>File size</span><strong>{formatBytes(result.blob.size)}</strong></div>
                <div className="ft-stat"><span>Format</span><strong>PDF</strong></div>
              </div>
              <div className="ft-actions">
                <button type="button" className="ft-btn ft-btn--primary" onClick={() => downloadBlob(result.blob, result.name)}>
                  Download PDF
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </LocalToolLayout>
  );
}
