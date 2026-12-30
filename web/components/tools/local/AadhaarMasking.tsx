"use client";

import { useEffect, useRef, useState } from "react";
import LocalToolLayout from "./LocalToolLayout";
import { baseName, canvasToBlob, downloadBlob, formatBytes, loadImageFromBlob, loadImageFromFile } from "./utils";
import { destroyPdfDocument, loadPdfDocument } from "@/lib/pdf/pdfjs";
import type { Tool } from "@/lib/tools";

type Mask = { x: number; y: number; w: number; h: number };
type PageImage = { dataUrl: string; width: number; height: number; pageWidth: number; pageHeight: number };

export default function AadhaarMasking({ tool }: { tool: Tool }) {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<PageImage[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [masks, setMasks] = useState<Record<number, Mask[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ blob: Blob; url: string; name: string } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: "draw" | "move"; index: number; startX: number; startY: number; orig?: Mask; draft?: Mask } | null>(null);
  const [draft, setDraft] = useState<Mask | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      const stage = stageRef.current;
      if (!drag || !stage) return;
      const rect = stage.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
      if (drag.mode === "draw" && drag.draft) {
        const x = Math.min(drag.startX, nx);
        const y = Math.min(drag.startY, ny);
        const w = Math.max(0.004, Math.abs(nx - drag.startX));
        const h = Math.max(0.004, Math.abs(ny - drag.startY));
        drag.draft = { x, y, w, h };
        setDraft({ x, y, w, h });
      } else if (drag.mode === "move" && drag.orig) {
        const dx = nx - drag.startX;
        const dy = ny - drag.startY;
        const x = Math.max(0, Math.min(1 - drag.orig.w, drag.orig.x + dx));
        const y = Math.max(0, Math.min(1 - drag.orig.h, drag.orig.y + dy));
        setMasks((current) => {
          const list = [...(current[pageIndex] ?? [])];
          list[drag.index] = { ...drag.orig!, x, y };
          return { ...current, [pageIndex]: list };
        });
      }
    };
    const onUp = () => {
      const drag = dragRef.current;
      const stage = stageRef.current;
      if (drag?.mode === "draw" && drag.draft && stage) {
        const rect = stage.getBoundingClientRect();
        const box = drag.draft;
        if (box.w * rect.width > 6 && box.h * rect.height > 6) {
          setMasks((current) => ({ ...current, [pageIndex]: [...(current[pageIndex] ?? []), box] }));
        }
        setDraft(null);
      }
      dragRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [pageIndex]);

  const clearResult = () => {
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
  };

  const clearAll = () => {
    setFile(null);
    setPages([]);
    setPageIndex(0);
    setMasks({});
    setDraft(null);
    setError(null);
    clearResult();
    if (inputRef.current) inputRef.current.value = "";
  };

  const loadFile = async (next: File | null) => {
    clearAll();
    if (!next) return;
    setFile(next);
    setBusy(true);
    setError(null);
    try {
      const lower = next.name.toLowerCase();
      const isPdf = lower.endsWith(".pdf") || next.type === "application/pdf";
      if (isPdf) {
        const doc = await loadPdfDocument(await next.arrayBuffer());
        try {
          const total = doc.numPages as number;
          if (total > 30) throw new Error("This tool handles up to 30 PDF pages at a time.");
          const rendered: PageImage[] = [];
          for (let n = 1; n <= total; n += 1) {
            const page = await doc.getPage(n);
            const base = page.getViewport({ scale: 1 });
            const scale = Math.min(2, 1400 / base.width);
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Canvas is not available in this browser.");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, viewport }).promise;
            rendered.push({
              dataUrl: canvas.toDataURL("image/jpeg", 0.9),
              width: canvas.width,
              height: canvas.height,
              pageWidth: base.width,
              pageHeight: base.height,
            });
            canvas.width = 0;
            canvas.height = 0;
          }
          setPages(rendered);
        } finally {
          await destroyPdfDocument(doc);
        }
      } else if (next.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(lower)) {
        const image = await loadImageFromFile(next);
        const maxW = 1400;
        const scale = Math.min(1, maxW / image.naturalWidth);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas is not available in this browser.");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        setPages([
          {
            dataUrl: canvas.toDataURL("image/jpeg", 0.95),
            width: canvas.width,
            height: canvas.height,
            pageWidth: canvas.width,
            pageHeight: canvas.height,
          },
        ]);
      } else {
        throw new Error("Choose an Aadhaar image (JPG/PNG) or a PDF.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "That file could not be opened.");
      setFile(null);
      setPages([]);
    } finally {
      setBusy(false);
    }
  };

  const currentPage = pages[pageIndex];
  const currentMasks = masks[pageIndex] ?? [];
  const totalMasks = Object.values(masks).reduce((sum, list) => sum + list.length, 0);

  const startDraw = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const box: Mask = { x, y, w: 0, h: 0 };
    dragRef.current = { mode: "draw", index: -1, startX: x, startY: y, draft: box };
    setDraft(box);
  };

  const startMove = (event: React.PointerEvent<HTMLDivElement>, index: number) => {
    event.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    dragRef.current = { mode: "move", index, startX: x, startY: y, orig: currentMasks[index] };
    setDraft(null);
  };

  const removeMask = (index: number) => {
    setMasks((current) => ({ ...current, [pageIndex]: (current[pageIndex] ?? []).filter((_, i) => i !== index) }));
  };

  const process = async () => {
    if (!file || !pages.length) {
      setError("Choose an Aadhaar image or PDF first.");
      return;
    }
    if (totalMasks === 0) {
      setError("Drag over the part you want to hide (for example the first 8 digits) to add at least one black box.");
      return;
    }
    setBusy(true);
    setError(null);
    clearResult();
    try {
      const flattened: { bytes: Uint8Array; width: number; height: number; pageWidth: number; pageHeight: number }[] = [];
      for (let index = 0; index < pages.length; index += 1) {
        const page = pages[index];
        const image = await loadImageFromBlob(await (await fetch(page.dataUrl)).blob());
        const canvas = document.createElement("canvas");
        canvas.width = page.width;
        canvas.height = page.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas is not available in this browser.");
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        ctx.fillStyle = "#000000";
        for (const mask of masks[index] ?? []) {
          ctx.fillRect(mask.x * canvas.width, mask.y * canvas.height, mask.w * canvas.width, mask.h * canvas.height);
        }
        const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
        flattened.push({
          bytes: new Uint8Array(await blob.arrayBuffer()),
          width: canvas.width,
          height: canvas.height,
          pageWidth: page.pageWidth,
          pageHeight: page.pageHeight,
        });
      }

      const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
      if (isPdf) {
        const { PDFDocument } = await import("pdf-lib");
        const out = await PDFDocument.create();
        out.setTitle(`${baseName(file.name)} — masked`);
        out.setCreator("File to PDF");
        out.setProducer("File to PDF (pdf-lib)");
        for (const page of flattened) {
          const image = await out.embedJpg(page.bytes);
          const pdfPage = out.addPage([page.pageWidth, page.pageHeight]);
          pdfPage.drawImage(image, { x: 0, y: 0, width: page.pageWidth, height: page.pageHeight });
        }
        const saved = await out.save();
        const bytes = new Uint8Array(saved);
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
        setResult({ blob, url: URL.createObjectURL(blob), name: `${baseName(file.name)}-masked.pdf` });
      } else {
        const first = flattened[0];
        const blob = new Blob([first.bytes.buffer as ArrayBuffer], { type: "image/jpeg" });
        setResult({ blob, url: URL.createObjectURL(blob), name: `${baseName(file.name)}-masked.jpg` });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not apply the masks.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <LocalToolLayout tool={tool} wide>
      <div className="ft-local__card">
        <h2>1. Add your Aadhaar</h2>
        <p className="ft-note">
          Upload a photo/scan of your Aadhaar (front or back) or a PDF. Everything stays on your device — the masked
          copy is flattened so the hidden digits cannot be removed.
        </p>
        <label className="ft-drop">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf,.pdf"
            onChange={(event) => void loadFile(event.target.files?.[0] ?? null)}
          />
          <strong>{file ? "Choose a different file" : "Tap to choose an Aadhaar image or PDF"}</strong>
          <span>{file ? `${file.name} · ${formatBytes(file.size)}` : "JPG, PNG, WebP or PDF"}</span>
        </label>
        {busy && !pages.length ? <p className="ft-note" style={{ marginTop: 12 }}>Opening file…</p> : null}
        {error ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}
      </div>

      {currentPage ? (
        <div className="ft-local__card">
          <h2>2. Drag boxes over the digits to hide</h2>
          <p className="ft-note">
            Drag on the image to draw a black box. For Aadhaar masking, cover the first 8 digits (the first two
            groups of four) and leave the last 4 digits visible. Drag a box to move it; tap × to remove it.
          </p>
          <div className="ft-stat-grid" style={{ marginBottom: 14 }}>
            <div className="ft-stat">
              <span>Boxes on this page</span>
              <strong>{currentMasks.length}</strong>
            </div>
            <div className="ft-stat">
              <span>Total boxes</span>
              <strong>{totalMasks}</strong>
            </div>
            <div className="ft-stat">
              <span>Pages</span>
              <strong>{pages.length}</strong>
            </div>
          </div>
          {pages.length > 1 ? (
            <div className="ft-actions" style={{ marginBottom: 14 }}>
              <button
                type="button"
                className="ft-btn ft-btn--secondary"
                disabled={pageIndex === 0}
                onClick={() => { setPageIndex((i) => Math.max(0, i - 1)); setDraft(null); }}
              >
                Previous page
              </button>
              <span className="ft-note">Page {pageIndex + 1} of {pages.length}</span>
              <button
                type="button"
                className="ft-btn ft-btn--secondary"
                disabled={pageIndex >= pages.length - 1}
                onClick={() => { setPageIndex((i) => Math.min(pages.length - 1, i + 1)); setDraft(null); }}
              >
                Next page
              </button>
            </div>
          ) : null}
          <div className="ft-preview" style={{ alignItems: "flex-start" }}>
            <div
              className="ft-mask-stage"
              ref={stageRef}
              onPointerDown={startDraw}
              style={{ cursor: "crosshair" }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={currentPage.dataUrl} alt={`Aadhaar page ${pageIndex + 1}`} draggable={false} />
              {currentMasks.map((mask, index) => (
                <div
                  key={index}
                  className="ft-mask-box"
                  style={{
                    left: `${mask.x * 100}%`,
                    top: `${mask.y * 100}%`,
                    width: `${mask.w * 100}%`,
                    height: `${mask.h * 100}%`,
                  }}
                  onPointerDown={(event) => startMove(event, index)}
                >
                  <button type="button" aria-label={`Remove mask ${index + 1}`} onPointerDown={(event) => event.stopPropagation()} onClick={() => removeMask(index)}>
                    ×
                  </button>
                </div>
              ))}
              {draft ? (
                <div
                  className="ft-mask-box"
                  style={{
                    left: `${draft.x * 100}%`,
                    top: `${draft.y * 100}%`,
                    width: `${draft.w * 100}%`,
                    height: `${draft.h * 100}%`,
                    pointerEvents: "none",
                  }}
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {currentPage ? (
        <div className="ft-local__card">
          <h2>3. Mask and download</h2>
          <p className="ft-note">
            {pages.length > 1
              ? "Every page is flattened into the new PDF. Any page without a box is copied as-is."
              : "The result is a flattened image with solid black boxes burned in."}
          </p>
          <div className="ft-actions">
            <button type="button" className="ft-btn ft-btn--primary" onClick={() => void process()} disabled={busy || totalMasks === 0}>
              {busy ? "Masking…" : totalMasks === 0 ? "Add a box to mask first" : "Mask and download"}
            </button>
            <button
              type="button"
              className="ft-btn ft-btn--secondary"
              onClick={() => {
                setMasks({});
                clearResult();
              }}
            >
              Remove all boxes
            </button>
            <button type="button" className="ft-btn ft-btn--ghost" onClick={clearAll}>Clear file</button>
          </div>
          {error ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}
          {result ? (
            <div className="ft-result-box" aria-live="polite">
              <h3>Your masked file is ready</h3>
              <div className="ft-stat-grid">
                <div className="ft-stat"><span>File</span><strong style={{ fontSize: 14 }}>{result.name}</strong></div>
                <div className="ft-stat"><span>Size</span><strong>{formatBytes(result.blob.size)}</strong></div>
                <div className="ft-stat"><span>Format</span><strong>{result.blob.type === "application/pdf" ? "PDF" : "JPEG"}</strong></div>
              </div>
              <div className="ft-actions">
                <button type="button" className="ft-btn ft-btn--primary" onClick={() => downloadBlob(result.blob, result.name)}>
                  Download masked file
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </LocalToolLayout>
  );
}
