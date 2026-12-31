"use client";

import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from "react";
import { ArrowUpRight, Search, SlidersHorizontal, Sparkles, Star, X } from "lucide-react";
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
import ToolLogo from "@/components/ui/ToolLogo";
import ToolVisualPreview, { TOOL_PREVIEW_META } from "@/components/tools/ToolVisualPreview";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { requiredTierForTool, tierLabel, TIER_RANK, type PlanTier } from "@/lib/plans/ui";

const INTENTS = [
  { id: "all", label: "All Tools", ids: null as null | Set<string> },
  { id: "shrink", label: "Shrink & Clean", ids: new Set(["compress-pdf","scan-enhance","crop-repair","inspect-pdf","repair-pdfa"]) },
  { id: "combine", label: "Combine & Cut", ids: new Set(["merge-pdf","split-pdf","extract-pdf-pages","rotate-pdf","add-page-numbers","print-studio","organize-pdf"]) },
  { id: "office", label: "Word & Excel", ids: new Set(["pdf-to-docx","docx-to-pdf","pptx-to-pdf","office-convert","convert-pdf","bank-to-excel","csv-to-xlsx","xlsx-to-csv","docx-to-text","pptx-to-text","txt-to-docx","txt-to-pdf","pdf-to-text","pdf-to-excel","pdf-to-ppt","excel-to-pdf","html-to-pdf","pdf-to-word"]) },
  { id: "ai", label: "AI & Translate", ids: new Set(["ai-pdf","study-ai","summarize-pdf","translate-pdf","ocr-pdf"]) },
  { id: "secure", label: "Sign & Protect", ids: new Set(["protect-pdf","unlock-pdf","protect-sign","esign-studio","redact-audit","form-filler","bates-number","mail-merge","watermark-pdf","protect-unlock-pdf"]) },
] as const;

const AI_TOOL_IDS = new Set(["ai-pdf", "study-ai", "summarize-pdf", "translate-pdf", "ocr-pdf"]);
const PIN_KEY = "fileora-pinned-tools";

function readPins(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(PIN_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

const HUB_GROUPS: Record<string, { label: string; match: (tool: Tool) => boolean }> = {
  organize: { label: "Organize & Merge", match: (tool) => tool.category === "organize" },
  optimize: { label: "Compress & Scan", match: (tool) => tool.category === "optimize" || tool.id === "scan-enhance" },
  "office-ai": { label: "Office & AI", match: (tool) => tool.category === "office" || tool.category === "convert-from-pdf" || tool.category === "convert-to-pdf" || AI_TOOL_IDS.has(tool.id) },
  security: { label: "Sign & Security", match: (tool) => tool.category === "security" },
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

type AccessFilter = "all" | "available" | "free" | "paid";
type TypeFilter = "all" | "browser" | "cloud";

export default function ToolDirectory({ includeExtras = false }: { includeExtras?: boolean }) {
  const { plan, toast } = useStudio();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 140);
  const [category, setCategory] = useState("all");
  const [intent, setIntent] = useState<string>("all");
  const [group, setGroup] = useState("all");
  const [view, setView] = useState<"my" | "all">("all");
  const [access, setAccess] = useState<AccessFilter>("all");
  const [toolType, setToolType] = useState<TypeFilter>("all");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [pins, setPins] = useState<string[]>([]);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const myTier: PlanTier = (plan.planTier as PlanTier) || (plan.effective === "PRO" ? "PRO_10" : "FREE");
  const sourceTools = includeExtras ? ALL_TOOLS : TOOLS;

  const isCloudTool = (tool: Tool) => Boolean((tool as Tool & { serverOnly?: boolean }).serverOnly) || tool.id === "protect-sign" || tool.id === "esign-studio";

  useEffect(() => {
    const syncPins = () => setPins(readPins());
    syncPins();
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === PIN_KEY) syncPins();
    };
    window.addEventListener("fileora:pins-changed", syncPins);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("fileora:pins-changed", syncPins);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const togglePin = (event: ReactMouseEvent<HTMLButtonElement>, toolId: string, toolName: string) => {
    event.preventDefault();
    event.stopPropagation();
    const next = pins.includes(toolId) ? pins.filter((id) => id !== toolId) : [toolId, ...pins].slice(0, 12);
    setPins(next);
    try {
      window.localStorage.setItem(PIN_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("fileora:pins-changed"));
    } catch {
      /* storage can be unavailable in private mode */
    }
    toast(next.includes(toolId) ? `${toolName} pinned to the sidebar` : `${toolName} unpinned`, "success");
  };

  useEffect(() => {
    const applyFromUrl = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const nextGroup = params.get("group") || "all";
        if (nextGroup in HUB_GROUPS) {
          setGroup(nextGroup); setCategory("all"); setIntent("all");
        } else { setGroup("all"); }
        const nextCategory = params.get("category") || "all";
        if (CATEGORIES.some((entry) => entry.id === nextCategory)) setCategory(nextCategory);
        const nextIntent = params.get("intent") || "all";
        if (nextIntent === "all" || INTENTS.some((entry) => entry.id === nextIntent)) setIntent(nextIntent);
        const nextQuery = params.get("q");
        if (nextQuery !== null) setQuery(nextQuery);
        const nextAccess = params.get("access") as AccessFilter | null;
        if (nextAccess && ["all","available","free","paid"].includes(nextAccess)) setAccess(nextAccess);
        const nextType = params.get("type") as TypeFilter | null;
        if (nextType && ["all","browser","cloud"].includes(nextType)) setToolType(nextType);
      } catch { /* URL parsing is optional */ }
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
    } catch { /* optional */ }
    try { window.dispatchEvent(new CustomEvent("fileora:tools-filter")); } catch { /* ignore */ }
  };

  const resetAll = () => {
    setQuery(""); setCategory("all"); setIntent("all"); setGroup("all"); setAccess("all"); setToolType("all"); setView("all"); setPinnedOnly(false);
    try {
      const url = new URL(window.location.href);
      ["group","category","intent","q","access","type"].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    } catch { /* optional */ }
    try { window.dispatchEvent(new CustomEvent("fileora:tools-filter")); } catch { /* ignore */ }
  };

  const canUseToolByTier = (toolId: string) => {
    const required = requiredTierForTool(toolId);
    if (TIER_RANK[required] <= TIER_RANK[myTier]) return true;
    if (myTier === "FREE" && required !== "FREE" && (plan.highToolsRemaining ?? 0) > 0) return true;
    return false;
  };

  const groupDef = HUB_GROUPS[group];
  const activeFilterCount = [category !== "all", intent !== "all", access !== "all", toolType !== "all", view !== "all", group !== "all", pinnedOnly, debouncedQuery.trim() !== ""].filter(Boolean).length;

  const filtered = useMemo(
    () => sourceTools.filter((tool) => {
      if (pinnedOnly && !pins.includes(tool.id)) return false;
      if (groupDef && !groupDef.match(tool)) return false;
      if (category !== "all" && tool.category !== category) return false;
      const intentDef = INTENTS.find((i) => i.id === intent);
      if (intentDef?.ids && !intentDef.ids.has(tool.id)) return false;
      if (!matches(tool, debouncedQuery)) return false;
      const required = requiredTierForTool(tool.id);
      const cloud = isCloudTool(tool);
      const available = canUseToolByTier(tool.id);
      if (access === "available" && !available) return false;
      if (access === "free" && required !== "FREE") return false;
      if (access === "paid" && required === "FREE") return false;
      if (toolType === "browser" && cloud) return false;
      if (toolType === "cloud" && !cloud) return false;
      if (view === "my") return available;
      return true;
    }),
    [sourceTools, debouncedQuery, category, intent, groupDef, view, myTier, access, toolType, plan.highToolsRemaining, pinnedOnly, pins],
  );

  const setSingleFilter = (next: { category?: string; intent?: string; access?: AccessFilter; type?: TypeFilter; view?: "my" | "all" }) => {
    if (group !== "all") clearGroup();
    if (next.category !== undefined) { setCategory(next.category); setIntent("all"); }
    if (next.intent !== undefined) { setIntent(next.intent); setCategory("all"); }
    if (next.access !== undefined) setAccess(next.access);
    if (next.type !== undefined) setToolType(next.type);
    if (next.view !== undefined) setView(next.view);
  };

  return (
    <div className="tool-shelf">
      <div className="tool-toolbar tool-toolbar--pro">
        <div className="tool-shelf__searchbar tool-shelf__searchbar--pro">
          <label className="tool-search tool-search--pro">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search a tool or task? merge, compress, excel, sign, ocr"
              aria-label="Search tools"
            />
            {query ? (
              <button type="button" className="tool-search__clear" aria-label="Clear search" onClick={() => setQuery("")}>
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </label>
          <div className="tool-shelf__controls tool-shelf__controls--pro">
            <button type="button" className={`chip chip--pro${showAdvanced ? " is-active" : ""}`} onClick={() => setShowAdvanced((v) => !v)} aria-pressed={showAdvanced}>
              <SlidersHorizontal size={14} aria-hidden="true" /> Filters{activeFilterCount > 0 ? <span className="chip__count">{activeFilterCount}</span> : null}
            </button>
            <span className="tool-toolbar__count num">{filtered.length} / {sourceTools.length}</span>
          </div>
        </div>

        <div className="tool-filter-row tool-filter-row--primary" role="group" aria-label="Quick filters">
          <button type="button" className={`chip${view === "all" && access === "all" && toolType === "all" && intent === "all" && category === "all" && group === "all" && !query ? " is-active" : ""}`} onClick={resetAll}>All tools</button>
          <button type="button" className={`chip${view === "my" ? " is-active" : ""}`} aria-pressed={view === "my"} onClick={() => setSingleFilter({ view: view === "my" ? "all" : "my" })}><Sparkles size={13} aria-hidden="true" /> Available for me</button>
          <button type="button" className={`chip${access === "free" ? " is-active" : ""}`} aria-pressed={access === "free"} onClick={() => setSingleFilter({ access: access === "free" ? "all" : "free" })}>Free tools</button>
          <button type="button" className={`chip${access === "paid" ? " is-active" : ""}`} aria-pressed={access === "paid"} onClick={() => setSingleFilter({ access: access === "paid" ? "all" : "paid" })}>Paid tools</button>
          <button type="button" className={`chip${toolType === "browser" ? " is-active" : ""}`} aria-pressed={toolType === "browser"} onClick={() => setSingleFilter({ type: toolType === "browser" ? "all" : "browser" })}>Browser tools</button>
          <button type="button" className={`chip${toolType === "cloud" ? " is-active" : ""}`} aria-pressed={toolType === "cloud"} onClick={() => setSingleFilter({ type: toolType === "cloud" ? "all" : "cloud" })}>Cloud tools</button>
          <button type="button" className={`chip${pinnedOnly ? " is-active" : ""}`} aria-pressed={pinnedOnly} onClick={() => setPinnedOnly((value) => !value)}><Star size={13} fill={pinnedOnly ? "currentColor" : "none"} aria-hidden="true" /> Pinned{pins.length ? ` (${pins.length})` : ""}</button>
        </div>

        {showAdvanced ? (
          <div className="tool-filter-panel">
            {groupDef ? (
              <div className="tool-filter-panel__row">
                <span className="tool-filter-panel__label">Group</span>
                <div className="tool-filter-panel__chips">
                  <span className="badge">Filtered: {groupDef.label}</span>
                  <button type="button" className="chip" onClick={clearGroup}>Clear group</button>
                </div>
              </div>
            ) : null}
            <div className="tool-filter-panel__row">
              <span className="tool-filter-panel__label">Task</span>
              <div className="tool-filter-panel__chips" role="group" aria-label="Filter tools by intent">
                {INTENTS.map((entry) => (
                  <button key={entry.id} type="button" className={`chip${group === "all" && intent === entry.id ? " is-active" : ""}`} aria-pressed={group === "all" && intent === entry.id} onClick={() => { if (group !== "all") clearGroup(); setIntent(entry.id); setCategory("all"); }}>
                    {entry.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="tool-filter-panel__row">
              <span className="tool-filter-panel__label">Category</span>
              <div className="tool-filter-panel__chips" role="group" aria-label="Filter tools by category">
                {CATEGORIES.map((entry) => (
                  <button key={entry.id} type="button" className={`chip${group === "all" && category === entry.id ? " is-active" : ""}`} aria-pressed={group === "all" && category === entry.id} onClick={() => { if (group !== "all") clearGroup(); setCategory(entry.id); setIntent("all"); }}>
                    {entry.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="tool-filter-panel__row tool-filter-panel__row--footer">
              <span className="tool-filter-panel__hint">Tip: combine search + filters for exact results.</span>
              <button type="button" className="chip" onClick={resetAll}>Reset all filters</button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="tool-grid" data-tool-grid="true" aria-busy={query !== debouncedQuery}>
        {filtered.map((tool) => {
          const requiredTier = requiredTierForTool(tool.id);
          const available = canUseToolByTier(tool.id);
          const cloud = isCloudTool(tool);
          const isFree = requiredTier === "FREE";
          const pinned = pins.includes(tool.id);
          return (
          <div key={tool.id} className="tool-card-tilt">
          <a className={`tool-card${!available ? " tool-card--locked" : ""}`} href={`/${tool.id}`} data-tool-card="true" data-select-tool={tool.id} style={accentStyle(tool)}>
            <div className="tool-card__media tool-card__media--preview">
              <ToolVisualPreview tool={tool} />
            </div>
            <div className="tool-card__content">
              <div className="tool-card__top">
                <span className="tool-card__identity">
                  <ToolLogo toolId={tool.id} category={tool.category} accent={tool.accent} size={26} />
                  <span className="tool-card__cat">{categoryName(tool.category)}</span>
                </span>
                <span className="tool-card__mascot" style={{ background: MASCOTS[tool.mascot].color }} title={`${MASCOTS[tool.mascot].name} - ${MASCOTS[tool.mascot].role}`} aria-hidden="true">
                  {MASCOTS[tool.mascot].initial}
                </span>
              </div>
              <h3 className="tool-card__name">{tool.name}</h3>
              {TOOL_PREVIEW_META[tool.id] ? <p className="tool-card__eyebrow">{TOOL_PREVIEW_META[tool.id].eyebrow}</p> : null}
              <p className="tool-card__desc">{tool.description}</p>
              <div className="tool-card__foot">
                <div className="tool-card__tags">
                  <span className="tool-card__tag">{tool.output.replace(".", "").toUpperCase()}</span>
                  {cloud ? <span className="tool-card__tag tool-card__tag--accent">Cloud</span> : <span className="tool-card__tag">Browser</span>}
                  {isFree ? <span className="tool-card__tag tool-card__tag--free">Free</span> : <span className="tool-card__tag tool-card__tag--pro">Paid ? {tierLabel(requiredTier)}</span>}
                  {!available ? <span className="tool-card__tag tool-card__tag--pro">Locked</span> : null}
                </div>
                <span className="tool-card__arrow" aria-hidden="true"><ArrowUpRight size={15} /></span>
              </div>
            </div>
          </a>
          <button
            type="button"
            className={`tool-card__pin${pinned ? " is-pinned" : ""}`}
            aria-label={pinned ? `Unpin ${tool.name} from sidebar` : `Pin ${tool.name} to sidebar`}
            aria-pressed={pinned}
            title={pinned ? "Unpin from sidebar" : "Pin to sidebar"}
            onClick={(event) => togglePin(event, tool.id, tool.name)}
          >
            <Star size={14} fill={pinned ? "currentColor" : "none"} aria-hidden="true" />
          </button>
          </div>
          );
        })}
      </div>

      {!filtered.length ? (
        <div className="inspector" style={{ marginTop: 18 }}>
          <div className="inspector__title"><ToolGlyph toolId="inspect-pdf" category="optimize" size={16} /> No tools match ?{query || "this filter"}?</div>
          <p className="drawer__hint">Try a different search, or reset filters to see all tools.</p>
          <button type="button" className="btn btn--small" onClick={resetAll}>Reset all filters</button>
        </div>
      ) : null}
    </div>
  );
}
