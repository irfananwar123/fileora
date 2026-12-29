"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import {
  ALL_TOOLS,
  CATEGORIES,
  MASCOTS,
  TOOLS,
  accentStyle,
  categoryName,
  type Tool,
} from "@/lib/tools";
import { useStudio } from "@/components/providers/StudioProvider";
import ToolGlyph from "@/components/ui/ToolGlyph";
import ToolVisualPreview, { TOOL_PREVIEW_META } from "@/components/tools/ToolVisualPreview";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { requiredTierForTool, tierLabel, TIER_RANK, type PlanTier } from "@/lib/plans/ui";

const INTENTS = [
  { id: "all", label: "All My Tools", ids: null as null | Set<string> },
  { id: "shrink", label: "Shrink & Clean", ids: new Set(["compress-pdf","scan-enhance","crop-repair","inspect-pdf","repair-pdfa"]) },
  { id: "combine", label: "Combine & Cut", ids: new Set(["merge-pdf","split-pdf","extract-pdf-pages","rotate-pdf","add-page-numbers","print-studio","organize-pdf"]) },
  { id: "office", label: "Word & Excel", ids: new Set(["pdf-to-docx","docx-to-pdf","pptx-to-pdf","office-convert","convert-pdf","bank-to-excel","csv-to-xlsx","xlsx-to-csv","docx-to-text","pptx-to-text","txt-to-docx","txt-to-pdf","pdf-to-text","pdf-to-excel","pdf-to-ppt","excel-to-pdf","html-to-pdf","pdf-to-word"]) },
  { id: "ai", label: "AI & Translate", ids: new Set(["ai-pdf","study-ai","summarize-pdf","translate-pdf","ocr-pdf"]) },
  { id: "secure", label: "Sign & Hide", ids: new Set(["protect-pdf","unlock-pdf","protect-sign","esign-studio","redact-audit","form-filler","bates-number","mail-merge","watermark-pdf","protect-unlock-pdf"]) },
] as const;

const AI_TOOL_IDS = new Set(["ai-pdf", "study-ai", "summarize-pdf", "translate-pdf", "ocr-pdf"]);

/** Sidebar category shortcuts that map onto the Tools hub. */
const HUB_GROUPS: Record<string, { label: string; match: (tool: Tool) => boolean }> = {
  organize: {
    label: "Organize & Merge",
    match: (tool) => tool.category === "organize",
  },
  optimize: {
    label: "Compress & Scan",
    match: (tool) => tool.category === "optimize" || tool.id === "scan-enhance",
  },
  "office-ai": {
    label: "Office & AI",
    match: (tool) =>
      tool.category === "office" ||
      tool.category === "convert-from-pdf" ||
      tool.category === "convert-to-pdf" ||
      AI_TOOL_IDS.has(tool.id),
  },
  security: {
    label: "Sign & Security",
    match: (tool) => tool.category === "security",
  },
};

const KEYWORD_SYNONYMS: Record<string, string[]> = {
  "make smaller": ["compress", "shrink"],
  "smaller": ["compress", "shrink"],
  "shrink": ["compress"],
  "join": ["merge", "combine"],
  "combine": ["merge"],
  "bank statement": ["bank", "excel", "statement"],
  "hide number": ["redact", "hide", "pii"],
  "hide": ["redact"],
  "sign": ["esign", "sign", "signature"],
  "hindi": ["translate"],
};

function matches(tool: Tool, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase().trim();
  const haystack = `${tool.name} ${tool.id} ${tool.description} ${categoryName(tool.category)} ${tool.accept.join(" ")} ${(TOOL_PREVIEW_META[tool.id]?.badge || "")} ${(TOOL_PREVIEW_META[tool.id]?.eyebrow || "")}`.toLowerCase();
  const expanded = new Set<string>(q.split(/\s+/).filter(Boolean));
  for (const [phrase, words] of Object.entries(KEYWORD_SYNONYMS)) {
    if (q.includes(phrase)) words.forEach((w) => expanded.add(w));
  }
  return [...expanded].every((part) => haystack.includes(part));
}

export default function ToolDirectory({ includeExtras = false }: { includeExtras?: boolean }) {
  const { plan } = useStudio();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 140);
  const [category, setCategory] = useState("all");
  const [intent, setIntent] = useState<string>("all");
  const [group, setGroup] = useState("all");
  const [view, setView] = useState<"my" | "all">("all");
  const [access, setAccess] = useState<"all" | "browser-free" | "cloud-limit">("all");
  const myTier: PlanTier = (plan.planTier as PlanTier) || (plan.effective === "PRO" ? "PRO_10" : "FREE");
  const sourceTools = includeExtras ? ALL_TOOLS : TOOLS;

  const isCloudTool = (tool: Tool) => Boolean((tool as Tool & { serverOnly?: boolean }).serverOnly) || tool.id === "protect-sign" || tool.id === "esign-studio";
  const accessKind = (tool: Tool) => {
    const required = requiredTierForTool(tool.id);
    const cloud = isCloudTool(tool);
    if (!cloud && required === "FREE") return "browser-free" as const;
    if (cloud) return "cloud-limit" as const;
    return "premium-browser" as const;
  };

  useEffect(() => {
    const applyFromUrl = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const nextGroup = params.get("group") || "all";
        if (nextGroup in HUB_GROUPS) {
          setGroup(nextGroup);
          setCategory("all");
          setIntent("all");
        } else {
          setGroup("all");
        }
        const nextCategory = params.get("category") || "all";
        if (CATEGORIES.some((entry) => entry.id === nextCategory)) setCategory(nextCategory);
        const nextIntent = params.get("intent") || "all";
        if (nextIntent === "all" || INTENTS.some((entry) => entry.id === nextIntent)) setIntent(nextIntent);
        const nextQuery = params.get("q");
        if (nextQuery !== null) setQuery(nextQuery);
      } catch {
        /* URL parsing is optional */
      }
    };
    applyFromUrl();
    window.addEventListener("fileora:tools-filter", applyFromUrl);
    window.addEventListener("popstate", applyFromUrl);
    return () => {
      window.removeEventListener("fileora:tools-filter", applyFromUrl);
      window.removeEventListener("popstate", applyFromUrl);
    };
  }, []);

  const clearGroup = () => {
    setGroup("all");
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("group")) {
        url.searchParams.delete("group");
        window.history.replaceState({}, "", url.pathname + url.search + url.hash);
      }
    } catch {
      /* URL cleanup is optional */
    }
    try {
      window.dispatchEvent(new CustomEvent("fileora:tools-filter"));
    } catch {
      /* ignore */
    }
  };

  // "My plan tools" keeps tier-gated tools the user may actually use:
  // tier rank must be satisfied, and FREE users may run one high-tier
  // server tool per day as a trial while quota remains.
  const canUseToolByTier = (toolId: string) => {
    const required = requiredTierForTool(toolId);
    if (TIER_RANK[required] <= TIER_RANK[myTier]) return true;
    if (myTier === "FREE" && required !== "FREE" && (plan.highToolsRemaining ?? 0) > 0) return true;
    return false;
  };

  const groupDef = HUB_GROUPS[group];

  const filtered = useMemo(
    () => sourceTools.filter((tool) => {
      if (groupDef && !groupDef.match(tool)) return false;
      if (category !== "all" && tool.category !== category) return false;
      const intentDef = INTENTS.find((i) => i.id === intent);
      if (intentDef?.ids && !intentDef.ids.has(tool.id)) return false;
      if (!matches(tool, debouncedQuery)) return false;
      if (access === "browser-free" && accessKind(tool) !== "browser-free") return false;
      if (access === "cloud-limit" && accessKind(tool) !== "cloud-limit") return false;
      if (view === "my") return canUseToolByTier(tool.id);
      return true;
    }),
    [sourceTools, debouncedQuery, category, intent, groupDef, view, myTier, access],
  );

  return (
    <div className="tool-shelf">
      <div className="tool-toolbar">
        {groupDef ? (
          <div className="tool-toolbar__row" style={{ justifyContent: "space-between" }}>
            <span className="badge">Filtered: {groupDef.label}</span>
            <button type="button" className="chip" onClick={clearGroup}>Clear filter</button>
          </div>
        ) : null}
        <div className="filter-row filter-row--chips filter-row--intent" role="group" aria-label="Filter tools by intent">
          {INTENTS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`chip${group === "all" && intent === entry.id ? " is-active" : ""}`}
              aria-pressed={group === "all" && intent === entry.id}
              onClick={() => { if (group !== "all") clearGroup(); setIntent(entry.id); setCategory("all"); }}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div className="filter-row filter-row--chips filter-row--categories" role="group" aria-label="Filter tools by category">
          {CATEGORIES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`chip${group === "all" && category === entry.id ? " is-active" : ""}`}
              aria-pressed={group === "all" && category === entry.id}
              onClick={() => { if (group !== "all") clearGroup(); setCategory(entry.id); setIntent("all"); }}
            >
              {entry.name}
            </button>
          ))}
        </div>
        <div className="filter-row filter-row--chips" role="group" aria-label="Filter by access type" style={{ marginTop: 10 }}>
          <button type="button" className={`chip${access === "all" ? " is-active" : ""}`} aria-pressed={access === "all"} onClick={() => setAccess("all")}>All access types</button>
          <button type="button" className={`chip${access === "browser-free" ? " is-active" : ""}`} aria-pressed={access === "browser-free"} onClick={() => setAccess("browser-free")}>Free browser ? Unlimited</button>
          <button type="button" className={`chip${access === "cloud-limit" ? " is-active" : ""}`} aria-pressed={access === "cloud-limit"} onClick={() => setAccess("cloud-limit")}>Cloud tools ? Daily free limit</button>
        </div>
      </div>

      <div className="tool-access-guide" aria-label="Free access guide">
        <div className="tool-access-guide__card tool-access-guide__card--browser">
          <div className="tool-access-guide__eyebrow">Free browser tools</div>
          <div className="tool-access-guide__title">Unlimited local use</div>
          <p className="tool-access-guide__text">Run on your device. No cloud-task quota used.</p>
        </div>
        <div className="tool-access-guide__card tool-access-guide__card--cloud">
          <div className="tool-access-guide__eyebrow">Cloud tools</div>
          <div className="tool-access-guide__title">Daily free limit</div>
          <p className="tool-access-guide__text">Free plan: 3 cloud tasks/day + 1 high-tier trial/day.</p>
        </div>
      </div>

      <div className="tool-shelf__searchbar">
        <div className="tool-toolbar__row">
          <label className="tool-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Type what you want: shrink, excel, hindi, sign..."
              aria-label="Search tools"
            />
          </label>
          <div className="tool-shelf__controls">
            <div className="billing-currency" aria-label="Tool visibility">
              <button type="button" className={`chip ${view === "my" ? "is-active" : ""}`} onClick={() => setView("my")}>My Plan Tools</button>
              <button type="button" className={`chip ${view === "all" ? "is-active" : ""}`} onClick={() => setView("all")}>All Plans</button>
            </div>
            <span className="tool-toolbar__count num">
              {filtered.length} of {sourceTools.length} tools
            </span>
          </div>
        </div>
      </div>

      <div className="tool-grid" data-tool-grid="true" aria-busy={query !== debouncedQuery}>
        {filtered.map((tool) => {
          const requiredTier = requiredTierForTool(tool.id);
          const tierLocked = !canUseToolByTier(tool.id);
          return (
          <div key={tool.id} className="tool-card-tilt">
          <a
            className={`tool-card${tierLocked ? " tool-card--locked" : ""}`}
            href={`/${tool.id}`}
            data-tool-card="true"
            data-select-tool={tool.id}
            style={accentStyle(tool)}
          >
            <div className="tool-card__media tool-card__media--preview">
              <ToolVisualPreview tool={tool} />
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
                  ) : null}
                  {(() => {
                    const kind = accessKind(tool);
                    if (kind === "browser-free") return <span className="tool-card__tag tool-card__tag--free">Browser ? Unlimited</span>;
                    if (kind === "cloud-limit") return <span className="tool-card__tag tool-card__tag--pro">Cloud ? Daily limit</span>;
                    return <span className="tool-card__tag">Browser tool</span>;
                  })()}
                  {tierLocked ? <span className="tool-card__tag tool-card__tag--pro">{tierLabel(requiredTier)}</span> : null}
                </div>
                <span className="tool-card__arrow" aria-hidden="true">
                  <ArrowUpRight size={15} />
                </span>
              </div>
            </div>
          </a>
          </div>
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
