"use client";

import { ScanLine, ShieldCheck } from "lucide-react";
import type { ControlProps } from "../types";

export default function OcrStudio({ detail }: ControlProps) {
  const pages = detail.ocrPages ?? [];
  const confidence = detail.ocrConfidence ?? 0;
  if (!pages.length) return null;

  const words = pages.reduce((sum, page) => sum + page.words.length, 0);

  return (
    <div className="ocr-layout">
      <div className="summary-bar" aria-label="OCR summary">
        <span className="summary-bar__item">
          <ScanLine size={14} aria-hidden="true" /> <strong>{pages.length}</strong> pages scanned
        </span>
        <span className="summary-bar__item">
          <strong className="num">{confidence.toFixed(1)}%</strong> confidence
        </span>
        <span className="summary-bar__item">
          <strong className="num">{words}</strong> words indexed
        </span>
        <span className="summary-bar__item">
          <ShieldCheck size={14} aria-hidden="true" /> Runs on your device
        </span>
      </div>

      <div className="ocr-pages">
        {pages.map((page, index) => (
          <div key={page.page} className="ocr-page-card">
            <div className="scan-frame">
              <img src={page.preview} alt={`Scanned page ${page.page}`} />
              {index === 0 ? <span className="scan-frame__line" aria-hidden="true" /> : null}
              <div className="ocr-overlay" aria-hidden="true">
                {page.words.slice(0, 80).map((word, wordIndex) => (
                  <span
                    key={wordIndex}
                    className="ocr-overlay__box"
                    style={{
                      left: `${(word.bbox.x0 / page.width) * 100}%`,
                      top: `${(word.bbox.y0 / page.height) * 100}%`,
                      width: `${((word.bbox.x1 - word.bbox.x0) / page.width) * 100}%`,
                      height: `${((word.bbox.y1 - word.bbox.y0) / page.height) * 100}%`,
                      opacity: Math.max(0.25, word.confidence / 100),
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="ocr-page-meta">
              <span>Page {page.page}</span>
              <span className="num">{Math.round(page.confidence)}%</span>
            </div>
          </div>
        ))}
      </div>

      <div>
        <div className="ai-row" style={{ marginBottom: 8 }}>
          <strong className="panel__title">
            <ScanLine size={15} aria-hidden="true" /> Selectable text layer
          </strong>
          <span className="badge">searchable PDF ready</span>
        </div>
        <div className="ocr-text">
          {pages.map((page) => `--- Page ${page.page} ---\n${page.text || "(no text detected)"}`).join("\n\n")}
        </div>
      </div>
    </div>
  );
}
