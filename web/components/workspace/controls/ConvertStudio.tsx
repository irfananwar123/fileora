"use client";

import { ArrowLeftRight, FileOutput, Gauge, Image as ImageIcon } from "lucide-react";
import type { ControlProps } from "../types";
import { extensionOf, formatBytes } from "@/lib/tools";
import { defaultConvertTarget, targetsForFile, type ConvertTarget } from "@/lib/pdf/convert";

const DEFAULT_TARGETS: ConvertTarget[] = [
  { id: "png", label: "PNG", ext: ".png", description: "Lossless images, one per page" },
  { id: "jpg", label: "JPG", ext: ".jpg", description: "Compact page images in a ZIP" },
  { id: "txt", label: "TXT", ext: ".txt", description: "Plain text, page by page" },
  { id: "pdf", label: "PDF", ext: ".pdf", description: "Clean, ready-to-share PDF" },
];

export default function ConvertStudio({ files, options, setOption, runConfig, setRunConfig }: ControlProps) {
  const file = files[0]?.file;
  const targets = file ? targetsForFile(file) : DEFAULT_TARGETS;
  const requested = runConfig.convertTarget;
  const target =
    requested && targets.some((entry) => entry.id === requested)
      ? requested
      : file
        ? defaultConvertTarget(file)
        : targets[0].id;
  const active = targets.find((entry) => entry.id === target) ?? targets[0];

  return (
    <div className="compress-controls">
      <div className="staged-fan" style={{ alignItems: "center" }}>
        <div className="staged-card">
          <div className="staged-card__frame" style={{ background: "var(--sage-soft)" }}>
            <span className="badge">{file ? extensionOf(file.name).replace(".", "").toUpperCase() || "FILE" : "PDF"}</span>
          </div>
          <span className="staged-card__name" title={file?.name}>
            {file?.name ?? "Your file"}
          </span>
          <span className="staged-card__meta num">{file ? formatBytes(file.size) : "Add a file to begin"}</span>
        </div>
        <span className="badge badge--accent" style={{ transform: "rotate(-6deg)" }}>
          <ArrowLeftRight size={14} aria-hidden="true" /> morph
        </span>
        <div className="staged-card">
          <div className="staged-card__frame" style={{ background: "var(--lime)" }}>
            <span className="badge">{active?.label ?? "PNG"}</span>
          </div>
          <span className="staged-card__name">Output</span>
          <span className="staged-card__meta">{active?.description}</span>
        </div>
      </div>

      <div className="options-grid">
        <div className="option-field">
          <span className="option-field__label">
            <span className="option-icon" aria-hidden="true">
              <FileOutput size={14} />
            </span>
            Target format
          </span>
          <div className="segmented" style={{ borderRadius: 16 }}>
            {targets.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="segmented__btn"
                data-active={entry.id === target}
                onClick={() => setRunConfig({ convertTarget: entry.id })}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>

        <div className="option-field">
          <label className="option-field__label" htmlFor="convert-dpi">
            <span className="option-icon" aria-hidden="true">
              <Gauge size={14} />
            </span>
            Image DPI
          </label>
          <select
            id="convert-dpi"
            className="select"
            value={options.dpi ?? "150"}
            onChange={(event) => setOption("dpi", event.target.value)}
          >
            {["96", "150", "300"].map((value) => (
              <option key={value} value={value}>
                {value} DPI
              </option>
            ))}
          </select>
        </div>

        <div className="option-field">
          <label className="option-field__label" htmlFor="convert-quality">
            <span className="option-icon" aria-hidden="true">
              <ImageIcon size={14} />
            </span>
            Image quality
          </label>
          <div className="range-row">
            <input
              id="convert-quality"
              type="range"
              className="range"
              min={40}
              max={95}
              value={options.quality ?? "85"}
              onChange={(event) => setOption("quality", event.target.value)}
              aria-label="Image quality"
            />
            <span className="range-value num">{options.quality ?? "85"}%</span>
          </div>
        </div>
      </div>

      {files.length > 1 ? (
        <p className="field-hint">{files.length} files will be converted one by one and packed into a single ZIP.</p>
      ) : null}
    </div>
  );
}
