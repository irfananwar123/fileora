"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Search, Star, X } from "lucide-react";
import { ALL_TOOLS, CATEGORIES, categoryName, type Tool } from "@/lib/tools";
import { requiredTierForTool, tierLabel } from "@/lib/plans/ui";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import ToolLogo from "@/components/ui/ToolLogo";

function groupByCategory() {
  return CATEGORIES.filter((c) => c.id !== "all").map((c) => ({
    ...c,
    tools: ALL_TOOLS.filter((t) => t.category === c.id),
  })).filter((g) => g.tools.length > 0);
}

const GROUPS = groupByCategory();
const CATEGORY_COUNTS = GROUPS.map((g) => ({ id: g.id, name: g.name, count: g.tools.length }));
const PIN_KEY = "fileora-pinned-tools";

function loadPins(): string[] {
  try { return JSON.parse(localStorage.getItem(PIN_KEY) || "[]"); } catch { return []; }
}
function savePins(ids: string[]) {
  try { localStorage.setItem(PIN_KEY, JSON.stringify(ids.slice(0, 12))); } catch {}
  try { window.dispatchEvent(new CustomEvent("fileora:pins-changed")); } catch {}
}

function ToolRow({
  tool,
  active,
  onHover,
  onSelect,
}: {
  tool: Tool;
  active: boolean;
  onHover: (id: string) => void;
  onSelect: () => void;
}) {
  const requiredTier = requiredTierForTool(tool.id);
  return (
    <a
      className={`tools-dd__row ${active ? "is-active" : ""}`}
      href={`/${tool.id}`}
      onMouseEnter={() => onHover(tool.id)}
      onFocus={() => onHover(tool.id)}
      onClick={onSelect}
    >
      <ToolLogo toolId={tool.id} category={tool.category} accent={tool.accent} size={38} />
      <span className="tools-dd__text">
        <span className="tools-dd__name">{tool.name}</span>
        <span className="tools-dd__hint">{tool.description}</span>
      </span>
      <span className={`tools-dd__tier ${requiredTier === "FREE" ? "is-free" : ""}`}>{tierLabel(requiredTier)}</span>
      <span className="tools-dd__arrow" aria-hidden="true">
        <ArrowUpRight size={15} />
      </span>
    </a>
  );
}

export default function AllToolsDropdown() {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 120);
  const [cat, setCat] = useState("all");
  const [activeId, setActiveId] = useState<string>(ALL_TOOLS[0]?.id || "merge-pdf");
  const [pins, setPins] = useState<string[]>([]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const speedRef = useRef(0);

  useEffect(() => { setMounted(true); setPins(loadPins()); }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onOpen = () => { setOpen(true); setPins(loadPins()); };
    document.addEventListener("keydown", onKey);
    window.addEventListener("fileora:open-tools", onOpen as EventListener);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("fileora:open-tools", onOpen as EventListener);
    };
  }, []);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = open ? "hidden" : previous;
    try {
      window.dispatchEvent(new CustomEvent(open ? "fileora:tools-menu-open" : "fileora:tools-menu-close"));
    } catch {
      /* ignore */
    }
    if (open) {
      setQ("");
      setCat("all");
    } else {
      speedRef.current = 0;
      if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    }
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      panelRef.current?.querySelector<HTMLInputElement>(".tools-dd__search input")?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); }, []);

  const togglePin = (id: string) => {
    const next = pins.includes(id) ? pins.filter((x) => x !== id) : [id, ...pins];
    setPins(next);
    savePins(next);
  };

  const filteredGroups = useMemo(() => {
    const needle = debouncedQ.trim().toLowerCase();
    return GROUPS.map((g) => ({
      ...g,
      tools: g.tools.filter((t) => {
        if (cat !== "all" && t.category !== cat) return false;
        if (!needle) return true;
        return (
          t.name.toLowerCase().includes(needle) ||
          t.description.toLowerCase().includes(needle) ||
          categoryName(t.category).toLowerCase().includes(needle)
        );
      }),
    })).filter((g) => g.tools.length > 0);
  }, [debouncedQ, cat]);

  const flat = useMemo(() => filteredGroups.flatMap((g) => g.tools), [filteredGroups]);
  useEffect(() => {
    if (flat.length && !flat.some((t) => t.id === activeId)) setActiveId(flat[0].id);
  }, [flat, activeId]);

  const active = flat.find((t) => t.id === activeId) || flat[0] || null;
  const activePinned = active ? pins.includes(active.id) : false;

  const pinnedTools = useMemo(
    () => pins
      .map((id) => ALL_TOOLS.find((t) => t.id === id))
      .filter((t): t is Tool => Boolean(t))
      .filter((t) => cat === "all" || t.category === cat),
    [pins, cat],
  );

  const stopAuto = () => { speedRef.current = 0; if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; } };
  const ensureAuto = () => {
    if (rafRef.current) return;
    const tick = () => {
      const el = listRef.current;
      if (el && speedRef.current !== 0) el.scrollTop += speedRef.current;
      if (speedRef.current !== 0) { rafRef.current = requestAnimationFrame(tick); } else { rafRef.current = null; }
    };
    rafRef.current = requestAnimationFrame(tick);
  };
  const onListMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = listRef.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const y = e.clientY - r.top;
    const edge = 64;
    const max = 14;
    if (y < edge) { speedRef.current = -max * (1 - y / edge); ensureAuto(); }
    else if (y > r.height - edge) { speedRef.current = max * (1 - (r.height - y) / edge); ensureAuto(); }
    else { stopAuto(); }
  };

  const overlay = open && mounted ? createPortal(
    <div className="tools-dd__overlay" role="dialog" aria-modal="true" aria-label="All tools menu" ref={panelRef}>
      <div className="tools-dd__panel tools-dd__panel--full">
        <div className="tools-dd__full-head">
          <div className="tools-dd__full-title">
            <span className="tools-dd__eyebrow">File to PDF Tool Library</span>
            <div className="tools-dd__title-row">
              <strong>All tools</strong>
              <span className="tools-dd__count">{ALL_TOOLS.length} tools</span>
            </div>
          </div>
          <button type="button" className="tools-dd__close" aria-label="Close all tools" onClick={() => setOpen(false)}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="tools-dd__layout">
          <div className="tools-dd__left">
            <div className="tools-dd__search">
              <Search size={17} aria-hidden="true" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={`Search ${ALL_TOOLS.length} tools - merge, OCR, sign...`}
                aria-label="Search tools"
              />
              {q ? (
                <button type="button" className="tools-dd__search-clear" onClick={() => setQ("")} aria-label="Clear search">
                  <X size={13} aria-hidden="true" />
                </button>
              ) : (
                <span className="tools-dd__kbd" aria-hidden="true">Esc</span>
              )}
            </div>

            <div className="tools-dd__chips" role="group" aria-label="Filter tools by category">
              <button
                type="button"
                className={`tools-dd__chip ${cat === "all" ? "is-active" : ""}`}
                aria-pressed={cat === "all"}
                onClick={() => setCat("all")}
              >
                All <em>{ALL_TOOLS.length}</em>
              </button>
              {CATEGORY_COUNTS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`tools-dd__chip ${cat === c.id ? "is-active" : ""}`}
                  aria-pressed={cat === c.id}
                  onClick={() => setCat(c.id)}
                >
                  {c.name} <em>{c.count}</em>
                </button>
              ))}
            </div>

            <div className="tools-dd__list" ref={listRef} onMouseMove={onListMouseMove} onMouseLeave={stopAuto}>
              {pinnedTools.length > 0 && !q.trim() ? (
                <div className="tools-dd__group">
                  <div className="tools-dd__group-label">
                    <span>Pinned</span>
                    <span className="tools-dd__group-count">{pinnedTools.length}</span>
                  </div>
                  {pinnedTools.map((t) => (
                    <ToolRow
                      key={`pin-${t.id}`}
                      tool={t}
                      active={active?.id === t.id}
                      onHover={setActiveId}
                      onSelect={() => setOpen(false)}
                    />
                  ))}
                </div>
              ) : null}

              {filteredGroups.map((group) => (
                <div className="tools-dd__group" key={group.id}>
                  <div className="tools-dd__group-label">
                    <span>{group.name}</span>
                    <span className="tools-dd__group-count">{group.tools.length}</span>
                  </div>
                  {group.tools.map((t) => (
                    <ToolRow
                      key={t.id}
                      tool={t}
                      active={active?.id === t.id}
                      onHover={setActiveId}
                      onSelect={() => setOpen(false)}
                    />
                  ))}
                </div>
              ))}

              {filteredGroups.length === 0 ? (
                <div className="tools-dd__empty">
                  <strong>No tools match{debouncedQ.trim() ? ` "${debouncedQ.trim()}"` : " these filters"}.</strong>
                  <span>Try “merge”, “compress”, “ocr”, “sign” or clear the filters.</span>
                  <button type="button" className="btn btn--small" onClick={() => { setQ(""); setCat("all"); }}>
                    Reset filters
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <div className="tools-dd__preview" aria-hidden={!active}>
            {active ? (
              <>
                <div className="tools-dd__preview-media">
                  <span className="tools-dd__preview-logo">
                    <ToolLogo toolId={active.id} category={active.category} accent={active.accent} size={46} />
                  </span>
                  <img
                  src={`/images/tools/${active.id}.svg`}
                  alt={active.name}
                  width={500}
                  height={300}
                  loading="eager"
                  decoding="async"
                  onError={(event) => {
                    const image = event.currentTarget;
                    if (image.dataset.fallback === "1") return;
                    image.dataset.fallback = "1";
                    image.src = "/images/tools/merge-pdf.svg";
                  }}
                />
                </div>
                <div className="tools-dd__preview-body">
                  <div className="tools-dd__preview-kicker">
                    {categoryName(active.category)} · {tierLabel(requiredTierForTool(active.id))}
                  </div>
                  <h3>{active.name}</h3>
                  <p>{active.description}</p>
                  <div className="tools-dd__meta">
                    <span><small>Output</small>{active.output.replace(".", "").toUpperCase()}</span>
                    <span><small>Input</small>{active.accept.slice(0, 3).map((a) => a.replace(".", "").toUpperCase()).join(" / ")}</span>
                    <span><small>Access</small>{tierLabel(requiredTierForTool(active.id))}</span>
                  </div>
                  <div className="tools-dd__preview-actions">
                    <button type="button" className="btn btn--small btn--ghost" onClick={() => togglePin(active.id)}>
                      <Star size={14} fill={activePinned ? "currentColor" : "none"} /> {activePinned ? "Pinned" : "Pin to top"}
                    </button>
                    <a className="btn btn--small btn--primary" href={`/${active.id}`} onClick={() => setOpen(false)}>
                      Open tool →
                    </a>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  ) : null;

  return (
    <div className="tools-dd">
      <button type="button" className="tools-dd__trigger" aria-haspopup="dialog" aria-expanded={open} aria-label="All tools" onClick={() => setOpen((v) => !v)}>
        <svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="2"></rect><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"></rect><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"></rect><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"></rect></svg>
        <span className="tools-dd__trigger-text">All Tools</span>
      </button>
      {overlay}
    </div>
  );
}
