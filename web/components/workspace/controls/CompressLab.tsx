"use client";

import { useEffect, useMemo, useState } from "react";
import { Gauge, Image as ImageIcon, SlidersHorizontal, Zap } from "lucide-react";
import BeforeAfterSlider from "../BeforeAfterSlider";
import type { ControlProps } from "../types";
import { COMPRESS_PRESETS, renderCompressedPreviewDataUrl } from "@/lib/pdf/engine";
import { getPdfPreview } from "@/lib/pdf/pdfjs";
import { formatBytes } from "@/lib/tools";

const PRESETS = ["email", "balanced", "print", "extreme", "custom"] as const;

const ESTIMATE_RATIO: Record<string, number> = {
  email: 0.42,
  balanced: 0.6,
  print: 0.82,
  extreme: 0.24,
  custom: 0.55,
};

export default function CompressLab({ files, runConfig, setRunConfig }: ControlProps) {
  const file = files[0]?.file;
  const preset = runConfig.compressPreset ?? "balanced";
  const dpi = runConfig.compressDpi ?? 132;
  const quality = runConfig.compressQuality ?? 74;

  const [original, setOriginal] = useState<string | null>(null);
  const [compressed, setCompressed] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setOriginal(null);
    setCompressed(null);
    if (!file) return;
    void getPdfPreview(file, 1, 900)
      .then((preview) => {
        if (!cancelled) setOriginal(preview.pagePreviews[0] ?? null);
      })
      .catch(() => {});
    setPreviewBusy(true);
    const timer = window.setTimeout(() => {
      void renderCompressedPreviewDataUrl(file, { preset, dpi, quality }, 1)
        .then((url) => {
          if (!cancelled) setCompressed(url);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setPreviewBusy(false);
        });
    }, 420);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [file, preset, dpi, quality]);

  const estimate = useMemo(() => {
    if (!file) return 0;
    const ratio = ESTIMATE_RATIO[preset] ?? 0.55;
    return Math.min(file.size, Math.max(8 * 1024, Math.round(file.size * ratio)));
  }, [file, preset]);

  return (
    <div className="compress-controls">
      <div className="option-field">
        <span className="option-field__label">
          <span className="option-icon" aria-hidden="true">
            <Zap size={14} />
          </span>
          Preset recipe
        </span>
        <div className="preset-grid">
          {PRESETS.map((id) => {
            const meta =
              id === "custom"
                ? { label: "Custom", description: "Dial DPI and quality yourself" }
                : COMPRESS_PRESETS[id];
            return (
              <button
                key={id}
                type="button"
                className="preset-card"
                data-active={preset === id}
                onClick={() => setRunConfig({ compressPreset: id })}
              >
                <span className="preset-card__title">{meta.label}</span>
                <span className="preset-card__desc">{meta.description}</span>
                {id === "balanced" ? <span className="badge badge--green">Recommended</span> : null}
              </button>
            );
          })}
        </div>
      </div>

      {preset === "custom" ? (
        <div className="options-grid">
          <div className="option-field">
            <span className="option-field__label">
              <span className="option-icon" aria-hidden="true">
                <SlidersHorizontal size={14} />
              </span>
              Raster DPI
            </span>
            <div className="range-row">
              <input
                type="range"
                className="range"
                min={60}
                max={260}
                step={4}
                value={dpi}
                aria-label="Compression DPI"
                onChange={(event) => setRunConfig({ compressPreset: "custom", compressDpi: Number(event.target.value) })}
              />
              <span className="range-value num">{dpi} dpi</span>
            </div>
          </div>
          <div className="option-field">
            <span className="option-field__label">
              <span className="option-icon" aria-hidden="true">
                <ImageIcon size={14} />
              </span>
              JPEG quality
            </span>
            <div className="range-row">
              <input
                type="range"
                className="range"
                min={30}
                max={92}
                value={quality}
                aria-label="JPEG quality"
                onChange={(event) =>
                  setRunConfig({ compressPreset: "custom", compressQuality: Number(event.target.value) })
                }
              />
              <span className="range-value num">{quality}%</span>
            </div>
          </div>
        </div>
      ) : null}

      <div className="estimate-box">
        <div>
          <div className="estimate-box__label">Estimated output</div>
          <div className="estimate-box__big num">{file ? `~${(estimate / 1024 / 1024).toFixed(2)} MB` : "Add a PDF"}</div>
        </div>
        <div className="estimate-meter" aria-hidden="true">
          <div
            className="estimate-meter__fill"
            style={{ width: `${file ? Math.max(4, Math.round((estimate / file.size) * 100)) : 0}%` }}
          />
        </div>
        <span className="badge">{file ? `${Math.max(0, Math.round((1 - estimate / file.size) * 100))}% smaller` : "estimate"}</span>
      </div>

      {file ? (
        <p className="field-hint">
          Source: {file.name} · {formatBytes(file.size)}. The estimate is a heuristic - the real size appears after
          the run.
        </p>
      ) : null}

      {original && compressed ? (
        <BeforeAfterSlider
          before={original}
          after={compressed}
          beforeLabel="Original"
          afterLabel={`Compressed · ${preset}${previewBusy ? " …" : ""}`}
        />
      ) : file ? (
        <div className="page-loader">
          <Gauge size={16} className={previewBusy ? "spin" : undefined} aria-hidden="true" /> Rendering the
          before/after preview…
        </div>
      ) : null}
    </div>
  );
}
