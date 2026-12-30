"use client";

import { useRef, useState } from "react";
import LocalToolLayout from "./LocalToolLayout";
import { downloadBlob, formatBytes } from "./utils";
import { runOcr, type OcrOutput } from "@/lib/pdf/ocr";
import type { Tool } from "@/lib/tools";

const LANGUAGES: [string, string][] = [
  ["hin", "Hindi (Devanagari)"],
  ["urd", "Urdu"],
  ["hin+urd", "Hindi + Urdu"],
  ["eng+hin", "English + Hindi"],
];

export default function HindiUrduOcr({ tool }: { tool: Tool }) {
  const [file, setFile] = useState<File | null>(null);
  const [language, setLanguage] = useState("hin");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: "" });
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<OcrOutput | null>(null);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    if (busy) return;
    setFile(null);
    setOutput(null);
    setError(null);
    setProgress({ percent: 0, label: "" });
    setCopied(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const run = async () => {
    if (!file) {
      setError("Choose a scanned PDF or image first.");
      return;
    }
    setBusy(true);
    setError(null);
    setOutput(null);
    setCopied(false);
    setProgress({ percent: 0, label: "Starting OCR…" });
    try {
      const result = await runOcr(
        file,
        { language, output: "text" },
        (percent, label) => {
          setProgress({ percent: Math.max(0, Math.min(100, Math.round(percent))), label: label ?? "" });
        },
      );
      setOutput(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "OCR could not read this file.");
    } finally {
      setBusy(false);
    }
  };

  const fullText = output ? output.pages.map((page) => page.text).join("\n\n") : "";

  const copyText = async () => {
    if (!fullText) return;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setError("Clipboard access was blocked. Select the text and copy it manually.");
    }
  };

  return (
    <LocalToolLayout tool={tool}>
      <div className="ft-local__card">
        <h2>1. Choose language and file</h2>
        <p className="ft-note">
          Extract Hindi or Urdu text from a scanned PDF or photo. OCR runs in your browser with Tesseract.js; the
          language files are downloaded from this site and your file is not uploaded.
        </p>
        <div className="ft-form-grid">
          <label className="ft-field">
            Language
            <select value={language} onChange={(event) => setLanguage(event.target.value)}>
              {LANGUAGES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="ft-drop" style={{ marginTop: 14 }}>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,application/pdf,.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setOutput(null);
              setError(null);
            }}
          />
          <strong>{file ? "Choose a different file" : "Tap to choose a scanned PDF or image"}</strong>
          <span>{file ? `${file.name} · ${formatBytes(file.size)}` : "PDF, JPG, PNG or WebP"}</span>
        </label>
      </div>

      <div className="ft-local__card">
        <h2>2. Extract Hindi or Urdu text</h2>
        <p className="ft-note">
          Handwriting is not supported — use clear printed or scanned text. Hindi/Urdu text is downloaded as a plain
          UTF-8 text file (not a searchable PDF, which needs an embedded Hindi/Urdu font).
        </p>
        <div className="ft-actions">
          <button type="button" className="ft-btn ft-btn--primary" onClick={() => void run()} disabled={busy || !file}>
            {busy ? `Reading… ${progress.percent}%` : "Extract text"}
          </button>
          {file || output ? (
            <button type="button" className="ft-btn ft-btn--secondary" onClick={reset} disabled={busy}>
              Clear
            </button>
          ) : null}
        </div>

        {busy ? (
          <div style={{ marginTop: 16 }}>
            <div className="ft-progress" aria-hidden="true">
              <span style={{ width: `${Math.max(3, progress.percent)}%` }} />
            </div>
            <p className="ft-note" style={{ marginTop: 8 }} aria-live="polite">
              {progress.label || "Working…"} · {progress.percent}%
            </p>
          </div>
        ) : null}

        {error ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}

        {output ? (
          <div className="ft-result-box" aria-live="polite">
            <h3>Text extracted</h3>
            <div className="ft-stat-grid">
              <div className="ft-stat"><span>Pages</span><strong>{output.pages.length}</strong></div>
              <div className="ft-stat"><span>Confidence</span><strong>{Math.round(output.confidence)}%</strong></div>
              <div className="ft-stat"><span>Language</span><strong style={{ fontSize: 15 }}>{language.toUpperCase()}</strong></div>
            </div>
            {output.confidence < 60 ? (
              <p className="ft-note">
                Confidence is low. Try a sharper scan, a straighter page, or a single language instead of a combined
                language.
              </p>
            ) : null}
            <div className="ft-actions">
              <button
                type="button"
                className="ft-btn ft-btn--primary"
                onClick={() => downloadBlob(output.result.blob, output.result.name)}
              >
                Download .txt ({formatBytes(output.result.size)})
              </button>
              <button type="button" className="ft-btn ft-btn--secondary" onClick={() => void copyText()}>
                {copied ? "Copied" : "Copy text"}
              </button>
            </div>
            {output.pages.map((page) => (
              <div key={page.page} style={{ marginTop: 10 }}>
                <div className="ft-note" style={{ fontWeight: 700 }}>Page {page.page} · {Math.round(page.confidence)}% confidence</div>
                <div
                  className="ft-diff"
                  style={{
                    marginTop: 6,
                    padding: "10px 12px",
                    fontFamily: "'Noto Nastaliq Urdu', 'Noto Sans Devanagari', system-ui, sans-serif",
                    fontSize: 16,
                    lineHeight: 1.9,
                    whiteSpace: "pre-wrap",
                    minHeight: 46,
                  }}
                  dir={language === "urd" ? "rtl" : "auto"}
                >
                  {page.text || "(No text recognised on this page)"}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </LocalToolLayout>
  );
}
