"use client";

import type { CSSProperties } from "react";

export type PdfProcessSceneProps = {
  accent?: string;
  progress: number;
  mood?: "processing" | "done" | "oops" | "cheer" | "idle";
  compact?: boolean;
  fromLabel?: string;
  toLabel?: string;
};

function normalizeLabel(value: string | undefined, fallback: string): string {
  const cleaned = (value ?? "").replace(/^\./, "").trim().toUpperCase();
  return cleaned ? cleaned.slice(0, 8) : fallback;
}

/**
 * Conversion animation stage. Uses a pure CSS 3D paper-flow animation driven
 * by the real progress value instead of WebGL: it starts on the very first
 * frame, runs smoothly on phones and never downloads a three.js bundle.
 */
export function CssPdfStage({
  accent,
  progress = 0,
  mood = "processing",
  fromLabel,
  toLabel,
}: {
  accent?: string;
  progress?: number;
  mood?: PdfProcessSceneProps["mood"];
  fromLabel?: string;
  toLabel?: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  const done = mood === "done" || pct >= 100;
  const from = normalizeLabel(fromLabel, "INPUT");
  const to = normalizeLabel(toLabel, "OUTPUT");
  const style = {
    ...(accent ? { "--tool-accent": accent } : {}),
    "--p": pct,
  } as CSSProperties;

  return (
    <div
      className={`css-stage${done ? " is-done" : ""}`}
      data-mood={done ? "done" : "processing"}
      style={style}
      aria-hidden="true"
    >
      <span className="css-stage__aura" />
      <span className="css-stage__orbit css-stage__orbit--1">
        <i />
      </span>
      <span className="css-stage__orbit css-stage__orbit--2">
        <i />
      </span>

      <div className="css-stage__scene">
        <div className="css-doc css-doc--source">
          <span className="css-doc__badge">{from}</span>
          <span className="css-doc__line css-doc__line--title" />
          <span className="css-doc__line" />
          <span className="css-doc__line" />
          <span className="css-doc__line css-doc__line--short" />
          <span className="css-doc__scan" />
        </div>

        <div className="css-stage__core">
          <span className="css-stage__core-ring" />
          <span className="css-stage__core-glyph" />
        </div>

        <div className="css-stage__stream">
          <span />
          <span />
          <span />
        </div>

        <div className="css-doc css-doc--target">
          <span className="css-doc__badge css-doc__badge--out">{to}</span>
          <span className="css-doc__line css-doc__line--title" />
          <span className="css-doc__line" />
          <span className="css-doc__line" />
          <span className="css-doc__line css-doc__line--short" />
          <span className="css-doc__check" />
          <span className="css-doc__gloss" />
        </div>
      </div>

      <div className="css-stage__hud">
        <span className="css-stage__state">
          <i className="css-stage__pulse" />
          {done ? "Conversion complete" : "Converting"}
        </span>
        <span className="css-stage__pct num">{pct}%</span>
      </div>
      <div className="css-stage__track">
        <span style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
    </div>
  );
}

export default function PdfProcessScene({
  accent = "#8a7ea8",
  progress,
  mood = "processing",
  fromLabel,
  toLabel,
}: PdfProcessSceneProps) {
  return (
    <CssPdfStage
      accent={accent}
      progress={progress}
      mood={mood}
      fromLabel={fromLabel}
      toLabel={toLabel}
    />
  );
}
