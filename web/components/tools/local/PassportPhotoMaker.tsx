"use client";

import { useEffect, useRef, useState } from "react";
import LocalToolLayout from "./LocalToolLayout";
import { baseName, canvasToBlob, downloadBlob, formatBytes, loadImageFromFile } from "./utils";
import type { Tool } from "@/lib/tools";

type SizePreset = { id: string; label: string; width: number; height: number };

const PRESETS: SizePreset[] = [
  { id: "in-35x45", label: "India / Schengen — 35 × 45 mm (413 × 531 px)", width: 413, height: 531 },
  { id: "us-2x2", label: "US passport — 2 × 2 in (600 × 600 px)", width: 600, height: 600 },
  { id: "in-51x51", label: "India OCI / square — 51 × 51 mm (602 × 602 px)", width: 602, height: 602 },
  { id: "uk-35x45", label: "UK / EU — 35 × 45 mm (413 × 531 px)", width: 413, height: 531 },
  { id: "custom", label: "Custom size", width: 413, height: 531 },
];

const BACKGROUNDS: { id: string; label: string; color: string }[] = [
  { id: "white", label: "White", color: "#ffffff" },
  { id: "lightblue", label: "Light blue", color: "#dbeafe" },
  { id: "lightgrey", label: "Light grey", color: "#e5e7eb" },
  { id: "transparent", label: "Transparent (PNG)", color: "transparent" },
];

function removePlainBackground(ctx: CanvasRenderingContext2D, width: number, height: number, tolerance: number) {
  const data = ctx.getImageData(0, 0, width, height);
  const px = data.data;
  const visited = new Uint8Array(width * height);
  const stack: number[] = [];

  const seeds: number[] = [];
  for (let x = 0; x < width; x += 1) {
    seeds.push(x, (height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    seeds.push(y * width, y * width + width - 1);
  }
  // Average border colour as the background seed colour.
  let sr = 0, sg = 0, sb = 0, count = 0;
  for (const index of seeds) {
    const p = index * 4;
    sr += px[p]; sg += px[p + 1]; sb += px[p + 2]; count += 1;
  }
  const br = sr / count, bg = sg / count, bb = sb / count;
  const tol2 = tolerance * tolerance * 3;

  for (const index of seeds) {
    if (!visited[index]) {
      visited[index] = 1;
      stack.push(index);
    }
  }

  while (stack.length) {
    const index = stack.pop() as number;
    const p = index * 4;
    const r = px[p], g = px[p + 1], b = px[p + 2];
    const dr = r - br, dg = g - bg, db = b - bb;
    if (dr * dr + dg * dg + db * db <= tol2) {
      px[p + 3] = 0;
      const x = index % width;
      const y = (index - x) / width;
      if (x > 0) { const n = index - 1; if (!visited[n]) { visited[n] = 1; stack.push(n); } }
      if (x < width - 1) { const n = index + 1; if (!visited[n]) { visited[n] = 1; stack.push(n); } }
      if (y > 0) { const n = index - width; if (!visited[n]) { visited[n] = 1; stack.push(n); } }
      if (y < height - 1) { const n = index + width; if (!visited[n]) { visited[n] = 1; stack.push(n); } }
    }
  }
  ctx.putImageData(data, 0, 0);
}

export default function PassportPhotoMaker({ tool }: { tool: Tool }) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [presetId, setPresetId] = useState("in-35x45");
  const [width, setWidth] = useState(413);
  const [height, setHeight] = useState(531);
  const [background, setBackground] = useState("white");
  const [removeBg, setRemoveBg] = useState(true);
  const [tolerance, setTolerance] = useState(42);
  const [offsetY, setOffsetY] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ blob: Blob; url: string; name: string } | null>(null);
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

  const choosePreset = (id: string) => {
    setPresetId(id);
    const found = PRESETS.find((item) => item.id === id);
    if (found) {
      setWidth(found.width);
      setHeight(found.height);
    }
    setResult(null);
  };

  const process = async () => {
    if (!file) {
      setError("Choose a photo first.");
      return;
    }
    if (width < 50 || height < 50 || width > 4000 || height > 4000) {
      setError("Width and height must be between 50 and 4000 pixels.");
      return;
    }
    setBusy(true);
    setError(null);
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    try {
      const image = await loadImageFromFile(file);
      const out = document.createElement("canvas");
      out.width = Math.round(width);
      out.height = Math.round(height);
      const octx = out.getContext("2d");
      if (!octx) throw new Error("Canvas is not available in this browser.");

      const work = document.createElement("canvas");
      work.width = out.width;
      work.height = out.height;
      const wctx = work.getContext("2d");
      if (!wctx) throw new Error("Canvas is not available in this browser.");
      wctx.imageSmoothingEnabled = true;
      wctx.imageSmoothingQuality = "high";

      // Cover-crop the photo to the target aspect ratio, with a vertical offset control.
      const scale = Math.max(out.width / image.naturalWidth, out.height / image.naturalHeight);
      const drawW = image.naturalWidth * scale;
      const drawH = image.naturalHeight * scale;
      const extraX = Math.max(0, drawW - out.width);
      const extraY = Math.max(0, drawH - out.height);
      wctx.drawImage(image, -extraX / 2, -extraY * ((offsetY + 50) / 100), drawW, drawH);

      if (removeBg) removePlainBackground(wctx, out.width, out.height, tolerance);

      const bg = BACKGROUNDS.find((item) => item.id === background) ?? BACKGROUNDS[0];
      const transparent = bg.id === "transparent";
      if (!transparent) {
        octx.fillStyle = bg.color;
        octx.fillRect(0, 0, out.width, out.height);
      }
      octx.drawImage(work, 0, 0);

      const blob = await canvasToBlob(out, transparent ? "image/png" : "image/jpeg", 0.92);
      const url = URL.createObjectURL(blob);
      setResult({
        blob,
        url,
        name: `${baseName(file.name)}-passport-${out.width}x${out.height}.${transparent ? "png" : "jpg"}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The photo could not be processed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <LocalToolLayout tool={tool}>
      <div className="ft-local__card">
        <h2>1. Choose size</h2>
        <p className="ft-note">Pick a standard passport or visa size, or enter your own pixel dimensions.</p>
        <div className="ft-form-grid">
          <label className="ft-field">
            Photo size
            <select value={presetId} onChange={(event) => choosePreset(event.target.value)}>
              {PRESETS.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <div className="ft-row">
            <label className="ft-field">
              Width (px)
              <input
                type="number"
                min={50}
                max={4000}
                value={width}
                onChange={(event) => { setWidth(Number(event.target.value)); setPresetId("custom"); }}
              />
            </label>
            <label className="ft-field">
              Height (px)
              <input
                type="number"
                min={50}
                max={4000}
                value={height}
                onChange={(event) => { setHeight(Number(event.target.value)); setPresetId("custom"); }}
              />
            </label>
          </div>
        </div>
      </div>

      <div className="ft-local__card">
        <h2>2. Add your photo</h2>
        <p className="ft-note">Use a front-facing photo with a plain, even background for the best automatic background removal.</p>
        <label className="ft-drop">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setResult(null);
              setError(null);
            }}
          />
          <strong>{file ? "Choose a different photo" : "Tap to choose a photo"}</strong>
          <span>{file ? `${file.name} · ${formatBytes(file.size)}` : "JPG, PNG or WebP — stays on your device"}</span>
        </label>
        {file && previewUrl ? (
          <div className="ft-preview">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewUrl} alt="Selected photo preview" />
          </div>
        ) : null}
      </div>

      <div className="ft-local__card">
        <h2>3. Background and framing</h2>
        <div className="ft-form-grid">
          <label className="ft-field">
            Background colour
            <select value={background} onChange={(event) => setBackground(event.target.value)}>
              {BACKGROUNDS.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <div className="ft-row">
            <label className="ft-field" style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: 26 }}>
              <input
                type="checkbox"
                checked={removeBg}
                onChange={(event) => setRemoveBg(event.target.checked)}
                style={{ width: 18, minHeight: 18, height: 18 }}
              />
              Remove plain background
            </label>
            <label className="ft-field">
              Background tolerance: {tolerance}
              <input
                type="range"
                min={10}
                max={90}
                value={tolerance}
                disabled={!removeBg}
                onChange={(event) => setTolerance(Number(event.target.value))}
                style={{ padding: 0, minHeight: 30 }}
              />
            </label>
          </div>
          <label className="ft-field">
            Vertical framing: {offsetY > 0 ? `${offsetY}% down` : offsetY < 0 ? `${Math.abs(offsetY)}% up` : "Centre"}
            <input
              type="range"
              min={-50}
              max={50}
              value={offsetY}
              onChange={(event) => setOffsetY(Number(event.target.value))}
              style={{ padding: 0, minHeight: 30 }}
            />
          </label>
          <p className="ft-note">
            Background removal replaces areas connected to the photo’s edges that are close to the edge colour. It
            works best on plain walls; if parts of your clothing or hair get removed, lower the tolerance or turn it
            off.
          </p>
        </div>
      </div>

      <div className="ft-local__card">
        <h2>4. Make and download</h2>
        <div className="ft-actions">
          <button type="button" className="ft-btn ft-btn--primary" onClick={() => void process()} disabled={busy || !file}>
            {busy ? "Making photo…" : "Make passport photo"}
          </button>
          {file ? (
            <button
              type="button"
              className="ft-btn ft-btn--secondary"
              onClick={() => {
                setFile(null);
                setResult(null);
                setError(null);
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
            <h3>Your passport photo is ready</h3>
            <div className="ft-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={result.url} alt="Passport photo result preview" />
            </div>
            <div className="ft-stat-grid">
              <div className="ft-stat"><span>Dimensions</span><strong>{width} × {height} px</strong></div>
              <div className="ft-stat"><span>File size</span><strong>{formatBytes(result.blob.size)}</strong></div>
              <div className="ft-stat"><span>Format</span><strong>{result.blob.type === "image/png" ? "PNG (transparent)" : "JPEG"}</strong></div>
            </div>
            <div className="ft-actions">
              <button type="button" className="ft-btn ft-btn--primary" onClick={() => downloadBlob(result.blob, result.name)}>
                Download photo
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </LocalToolLayout>
  );
}
