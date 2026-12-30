"use client";

import { useEffect, useRef, useState } from "react";
import LocalToolLayout from "./LocalToolLayout";
import { baseName, canvasToBlob, downloadBlob, formatBytes, loadImageFromFile } from "./utils";
import type { Tool } from "@/lib/tools";

type Mode = "photo" | "signature";

type Preset = { id: string; label: string; width: number; height: number; minKb: number; maxKb: number };

const PRESETS: Record<Mode, Preset[]> = {
  photo: [
    { id: "photo-200x230", label: "Exam photo — 200 × 230 px (20–50 KB)", width: 200, height: 230, minKb: 20, maxKb: 50 },
    { id: "photo-240x320", label: "Exam photo — 240 × 320 px (20–50 KB)", width: 240, height: 320, minKb: 20, maxKb: 50 },
    { id: "photo-300x300", label: "Square photo — 300 × 300 px (20–50 KB)", width: 300, height: 300, minKb: 20, maxKb: 50 },
    { id: "photo-custom", label: "Custom size", width: 200, height: 230, minKb: 20, maxKb: 50 },
  ],
  signature: [
    { id: "sign-140x60", label: "Signature — 140 × 60 px (10–20 KB)", width: 140, height: 60, minKb: 10, maxKb: 20 },
    { id: "sign-560x240", label: "Signature — 560 × 240 px (10–20 KB)", width: 560, height: 240, minKb: 10, maxKb: 20 },
    { id: "sign-custom", label: "Custom size", width: 140, height: 60, minKb: 10, maxKb: 20 },
  ],
};

export default function ExamPhotoSignature({ tool }: { tool: Tool }) {
  const [mode, setMode] = useState<Mode>("photo");
  const [file, setFile] = useState<File | null>(null);
  const [presetId, setPresetId] = useState("photo-200x230");
  const [width, setWidth] = useState(200);
  const [height, setHeight] = useState(230);
  const [minKb, setMinKb] = useState(20);
  const [maxKb, setMaxKb] = useState(50);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ blob: Blob; url: string; name: string; width: number; height: number } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const presets = PRESETS[mode];

  const switchMode = (next: Mode) => {
    setMode(next);
    const first = PRESETS[next][0];
    setPresetId(first.id);
    setWidth(first.width);
    setHeight(first.height);
    setMinKb(first.minKb);
    setMaxKb(first.maxKb);
    setResult(null);
    setError(null);
  };

  const choosePreset = (id: string) => {
    setPresetId(id);
    const found = presets.find((item) => item.id === id);
    if (found) {
      setWidth(found.width);
      setHeight(found.height);
      setMinKb(found.minKb);
      setMaxKb(found.maxKb);
    }
    setResult(null);
  };

  const pickFile = (next: File | null) => {
    setResult(null);
    setError(null);
    setFile(next);
  };

  const process = async () => {
    if (!file) {
      setError("Choose a photo or signature image first.");
      return;
    }
    if (width < 20 || height < 20 || width > 4000 || height > 4000) {
      setError("Width and height must be between 20 and 4000 pixels.");
      return;
    }
    setBusy(true);
    setError(null);
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    try {
      const image = await loadImageFromFile(file);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(width);
      canvas.height = Math.round(height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available in this browser.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      const scale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
      const drawW = Math.max(1, Math.round(image.naturalWidth * scale));
      const drawH = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.drawImage(image, Math.round((canvas.width - drawW) / 2), Math.round((canvas.height - drawH) / 2), drawW, drawH);

      const maxBytes = maxKb * 1024;
      let quality = 0.92;
      let blob = await canvasToBlob(canvas, "image/jpeg", quality);
      if (maxKb > 0 && blob.size > maxBytes) {
        let lo = 0.25;
        let hi = 0.92;
        for (let i = 0; i < 10; i += 1) {
          quality = (lo + hi) / 2;
          blob = await canvasToBlob(canvas, "image/jpeg", quality);
          if (blob.size > maxBytes) hi = quality;
          else lo = quality;
        }
        quality = lo;
        blob = await canvasToBlob(canvas, "image/jpeg", quality);
      }
      if (maxKb > 0 && blob.size > maxBytes) {
        throw new Error(
          `The image is ${formatBytes(blob.size)} even at low quality, above the ${maxKb} KB limit. Try smaller dimensions.`,
        );
      }
      const url = URL.createObjectURL(blob);
      const suffix = mode === "photo" ? "photo" : "signature";
      setResult({
        blob,
        url,
        name: `${baseName(file.name)}-${suffix}-${canvas.width}x${canvas.height}.jpg`,
        width: canvas.width,
        height: canvas.height,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The image could not be resized.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <LocalToolLayout tool={tool}>
      <div className="ft-local__card">
        <h2>1. Choose what to resize</h2>
        <p className="ft-note">Pick a preset used by common exam and application forms, or enter your own size.</p>
        <div className="ft-chip-row" role="group" aria-label="Image type">
          <button type="button" className={`ft-choice${mode === "photo" ? " is-active" : ""}`} onClick={() => switchMode("photo")}>
            Photo
          </button>
          <button type="button" className={`ft-choice${mode === "signature" ? " is-active" : ""}`} onClick={() => switchMode("signature")}>
            Signature
          </button>
        </div>

        <div className="ft-form-grid" style={{ marginTop: 16 }}>
          <label className="ft-field">
            Size preset
            <select value={presetId} onChange={(event) => choosePreset(event.target.value)}>
              {presets.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <div className="ft-row ft-row--3">
            <label className="ft-field">
              Width (px)
              <input
                type="number"
                min={20}
                max={4000}
                value={width}
                onChange={(event) => {
                  setWidth(Number(event.target.value));
                  setPresetId(presets[presets.length - 1].id);
                }}
              />
            </label>
            <label className="ft-field">
              Height (px)
              <input
                type="number"
                min={20}
                max={4000}
                value={height}
                onChange={(event) => {
                  setHeight(Number(event.target.value));
                  setPresetId(presets[presets.length - 1].id);
                }}
              />
            </label>
            <label className="ft-field">
              Max file size (KB)
              <input type="number" min={1} max={5000} value={maxKb} onChange={(event) => setMaxKb(Number(event.target.value))} />
            </label>
          </div>
          <p className="ft-note">
            Suggested minimum: {minKb} KB. The image is placed on a white background and saved as JPEG at the exact
            pixel size you choose.
          </p>
        </div>
      </div>

      <div className="ft-local__card">
        <h2>2. Add your image</h2>
        <p className="ft-note">JPG, PNG or WebP. The image is not uploaded.</p>
        <label className="ft-drop">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
          />
          <strong>{file ? "Choose a different image" : "Tap to choose a photo or signature"}</strong>
          <span>{file ? `${file.name} · ${formatBytes(file.size)}` : "or drop it here"}</span>
        </label>
        {file && previewUrl ? (
          <div className="ft-preview">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewUrl} alt="Selected image preview" />
            <span className="ft-note">{file.name}</span>
          </div>
        ) : null}
      </div>

      <div className="ft-local__card">
        <h2>3. Resize and download</h2>
        <div className="ft-actions">
          <button type="button" className="ft-btn ft-btn--primary" onClick={() => void process()} disabled={busy || !file}>
            {busy ? "Resizing…" : `Resize to ${width} × ${height} px`}
          </button>
          {file ? (
            <button
              type="button"
              className="ft-btn ft-btn--secondary"
              onClick={() => {
                pickFile(null);
                if (inputRef.current) inputRef.current.value = "";
              }}
            >
              Clear
            </button>
          ) : null}
        </div>
        {error ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}
        {result ? (
          <div className="ft-result-box" aria-live="polite">
            <h3>Your resized image is ready</h3>
            <div className="ft-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={result.url} alt="Resized result preview" />
            </div>
            <div className="ft-stat-grid">
              <div className="ft-stat"><span>Dimensions</span><strong>{result.width} × {result.height} px</strong></div>
              <div className="ft-stat"><span>File size</span><strong>{formatBytes(result.blob.size)}</strong></div>
              <div className="ft-stat"><span>Format</span><strong>JPEG</strong></div>
            </div>
            {result.blob.size < minKb * 1024 ? (
              <p className="ft-note">
                The result is {formatBytes(result.blob.size)}, below the {minKb} KB minimum some portals ask for.
                Choose the same preset on a larger source image or raise the pixel size if the form allows it.
              </p>
            ) : null}
            <div className="ft-actions">
              <button type="button" className="ft-btn ft-btn--primary" onClick={() => downloadBlob(result.blob, result.name)}>
                Download image
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </LocalToolLayout>
  );
}
