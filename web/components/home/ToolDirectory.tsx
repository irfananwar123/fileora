"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, Lock, Search } from "lucide-react";
import {
  CATEGORIES,
  MASCOTS,
  TOOLS,
  accentStyle,
  categoryName,
  coverSrc,
  isGuestTool,
  type Tool,
} from "@/lib/tools";
import { useStudio } from "@/components/providers/StudioProvider";
import ToolGlyph from "@/components/ui/ToolGlyph";
import ToolVisualPreview, { TOOL_PREVIEW_META } from "@/components/tools/ToolVisualPreview";

function matches(tool: Tool, query: string): boolean {
  if (!query) return true;
  const haystack = `${tool.name} ${tool.id} ${tool.description} ${categoryName(tool.category)} ${tool.accept.join(" ")}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((part) => haystack.includes(part));
}

export default function ToolDirectory() {
  const { account, accountReady } = useStudio();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const guestLocked = accountReady && !account;

  const filtered = useMemo(
    () => TOOLS.filter((tool) => (category === "all" || tool.category === category) && matches(tool, query)),
    [query, category],
  );

  return (
    <div className="tool-toolbar">
      <div className="filter-row filter-row--chips" role="group" aria-label="Filter tools by category">
        {CATEGORIES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="chip"
            aria-pressed={category === entry.id}
            onClick={() => setCategory(entry.id)}
          >
            {entry.name}
          </button>
        ))}
      </div>
      <div className="tool-toolbar__row">
        <label className="tool-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${TOOLS.length} PDF tools…`}
            aria-label="Search tools"
          />
        </label>
        <span className="tool-toolbar__count num">
          {filtered.length} of {TOOLS.length} tools
        </span>
      </div>

      {guestLocked ? (
        <div className="notice notice--info guest-notice" role="status">
          <Lock size={16} aria-hidden="true" />
          <div>
            <strong>Guest access:</strong> Merge PDF, Split PDF and Compress PDF are ready to use.{" "}
            <a href="/register">Create a free account</a> or <a href="/login">sign in</a> to unlock all tools.
          </div>
        </div>
      ) : null}

      <div className="tool-grid" data-tool-grid="true">
        {filtered.map((tool) => {
          const locked = guestLocked && !isGuestTool(tool.id);
          return (
          <a
            key={tool.id}
            className={`tool-card${locked ? " tool-card--locked" : ""}`}
            href={`/tools/${tool.id}`}
            data-tool-card="true"
            data-select-tool={tool.id}
            data-locked={locked ? "true" : undefined}
            style={accentStyle(tool)}
          >
            <div className="tool-card__media tool-card__media--preview">
              <ToolVisualPreview tool={tool} />
              {locked ? (
                <span className="tool-card__lock" aria-label="Sign in required">
                  <Lock size={13} aria-hidden="true" /> Sign in
                </span>
              ) : null}
            </div>
            <div className="tool-card__content">
              <div className="tool-card__top">
                <span className="tool-card__cat">{categoryName(tool.category)}</span>
                <span
                  className="tool-card__mascot"
                  style={{ background: MASCOTS[tool.mascot].color }}
                  title={`${MASCOTS[tool.mascot].name} · ${MASCOTS[tool.mascot].role}`}
                  aria-hidden="true"
                >
                  {MASCOTS[tool.mascot].initial}
                </span>
              </div>
              <h3 className="tool-card__name">{tool.name}</h3>
              {TOOL_PREVIEW_META[tool.id] ? (
                <p className="tool-card__eyebrow">{TOOL_PREVIEW_META[tool.id].eyebrow}</p>
              ) : null}
              <p className="tool-card__desc">{tool.description}</p>
              <div className="tool-card__foot">
                <div className="tool-card__tags">
                  <span className="tool-card__tag">{tool.output.replace(".", "").toUpperCase()}</span>
                  {TOOL_PREVIEW_META[tool.id]?.badge ? (
                    <span className="tool-card__tag tool-card__tag--accent">{TOOL_PREVIEW_META[tool.id].badge}</span>
                  ) : (
                    <span className="tool-card__tag">{tool.serverOnly ? "Server" : "Local"}</span>
                  )}
                </div>
                <span className="tool-card__arrow" aria-hidden="true">
                  <ArrowUpRight size={15} />
                </span>
              </div>
            </div>
          </a>
          );
        })}
      </div>

      {!filtered.length ? (
        <div className="inspector" style={{ marginTop: 18 }}>
          <div className="inspector__title">
            <ToolGlyph toolId="inspect-pdf" category="optimize" size={16} /> No tool matches “{query}”
          </div>
          <p className="drawer__hint">Try “merge”, “compress”, “convert”, “ocr”, “sign” or clear the category filter.</p>
          <button
            type="button"
            className="btn btn--small"
            onClick={() => {
              setQuery("");
              setCategory("all");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : null}
    </div>
  );
}
