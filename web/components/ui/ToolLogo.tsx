"use client";

import type { CSSProperties } from "react";
import ToolGlyph from "./ToolGlyph";
import "./ToolLogo.css";

/**
 * ToolLogo renders a realistic app-icon style mark for a tool: layered gradient
 * tile, blueprint grid, gloss highlight and the tool's own glyph. It is purely
 * decorative and derives its colour from the tool's accent so every surface
 * (cards, workspace header, command palette, sidebars) stays consistent.
 */
export default function ToolLogo({
  toolId,
  category,
  accent = "#1F6F5C",
  size = 40,
  badge,
  className = "",
}: {
  toolId: string;
  category?: string;
  accent?: string;
  size?: number;
  badge?: string;
  className?: string;
}) {
  const style = {
    "--tool-logo-accent": accent,
    "--tool-logo-size": `${size}px`,
  } as CSSProperties;

  return (
    <span
      className={`tool-logo ${className}`.trim()}
      style={style}
      data-tool-logo={toolId}
      aria-hidden="true"
    >
      <span className="tool-logo__tile">
        <span className="tool-logo__grid" />
        <span className="tool-logo__gloss" />
        <span className="tool-logo__glyph">
          <ToolGlyph toolId={toolId} category={category} size={Math.max(12, Math.round(size * 0.48))} strokeWidth={2.15} />
        </span>
      </span>
      {badge ? <span className="tool-logo__badge">{badge}</span> : null}
    </span>
  );
}
