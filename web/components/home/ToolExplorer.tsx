"use client";

import { useMemo, useState } from "react";
import BrandIcon from "@/components/brand/BrandIcon";
import { PUBLIC_CATEGORIES, PUBLIC_TOOLS, type PublicToolCategory } from "@/lib/publicTools";

function matches(tool: (typeof PUBLIC_TOOLS)[number], query: string, category: "all" | PublicToolCategory) {
  if (category !== "all" && tool.category !== category) return false;
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = `${tool.name} ${tool.description} ${tool.keywords}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export default function ToolExplorer({
  query = "",
  onQueryChange,
  resetSignal = 0,
  showResultCount = true,
}: {
  query?: string;
  onQueryChange?: (value: string) => void;
  resetSignal?: number;
  showResultCount?: boolean;
}) {
  const [category, setCategory] = useState<"all" | PublicToolCategory>("all");
  const [localQuery, setLocalQuery] = useState("");
  const [lastReset, setLastReset] = useState(resetSignal);

  if (resetSignal !== lastReset) {
    setLastReset(resetSignal);
    setCategory("all");
  }

  const activeQuery = onQueryChange ? query : localQuery;
  const setActiveQuery = onQueryChange ?? setLocalQuery;

  const tools = useMemo(
    () => PUBLIC_TOOLS.filter((tool) => matches(tool, activeQuery, category)),
    [activeQuery, category],
  );

  const reset = () => {
    setActiveQuery("");
    setCategory("all");
  };

  return (
    <div className="ft-explorer">
      {!onQueryChange ? (
        <div className="ft-search ft-search--inline">
          <BrandIcon name="search" size={22} className="ft-search__icon" />
          <label className="ft-sr" htmlFor="tools-page-search">Search tools</label>
          <input
            id="tools-page-search"
            type="search"
            value={localQuery}
            onChange={(event) => setLocalQuery(event.target.value)}
            placeholder="Search tools — exam photo, Aadhaar, GST invoice"
            autoComplete="off"
            spellCheck={false}
          />
          {localQuery ? (
            <button className="ft-search__clear" type="button" aria-label="Clear search" onClick={() => setLocalQuery("")}>
              <BrandIcon name="x" size={17} />
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="ft-filter-row">
        <div className="ft-tabs" role="tablist" aria-label="Tool categories">
          {PUBLIC_CATEGORIES.map((tab) => (
            <button
              key={tab.id}
              className={`ft-tab${category === tab.id ? " is-active" : ""}`}
              type="button"
              role="tab"
              aria-selected={category === tab.id}
              onClick={() => setCategory(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {showResultCount ? (
          <p className="ft-result-count" aria-live="polite">
            {tools.length} {tools.length === 1 ? "tool" : "tools"}
          </p>
        ) : null}
      </div>

      {tools.length ? (
        <div className="ft-tool-grid">
          {tools.map((tool) => (
            <a
              key={tool.id}
              className="ft-tool-card"
              href={tool.href}
              data-cats={tool.category}
              data-kind={tool.kind}
            >
              <div className="ft-tool-top">
                <span className="ft-tool-icon">
                  <BrandIcon name={tool.icon} size={22} />
                </span>
                <BrandIcon name="arrow-up-right" size={18} className="ft-tool-arrow" />
              </div>
              <h3>{tool.name}</h3>
              <p>{tool.description}</p>
              <span className={`ft-label ${tool.kind === "device" ? "ft-label--device" : "ft-label--server"}`}>
                <BrandIcon name={tool.kind === "device" ? "laptop" : "cloud"} size={13} />
                {tool.kind === "device" ? "Runs on your device" : "Uploads to server"}
              </span>
            </a>
          ))}
        </div>
      ) : (
        <div className="ft-empty">
          <div className="ft-empty__icon">
            <BrandIcon name="search" size={24} />
          </div>
          <h3>No tools match “{activeQuery.trim()}”</h3>
          <p>Try “merge”, “passport photo”, “Aadhaar” or “GST”.</p>
          <button className="ft-btn ft-btn--secondary" type="button" onClick={reset}>
            Clear search
          </button>
        </div>
      )}
    </div>
  );
}
