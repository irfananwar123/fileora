"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, Star, X } from "lucide-react";
import { ALL_TOOLS, CATEGORIES } from "@/lib/tools";

function groupByCategory() {
  return CATEGORIES.filter((c) => c.id !== "all").map((c) => ({
    ...c,
    tools: ALL_TOOLS.filter((t) => t.category === c.id),
  })).filter((g) => g.tools.length > 0);
}

const GROUPS = groupByCategory();
const PIN_KEY = "fileora-pinned-tools";

function loadPins(): string[] {
  try { return JSON.parse(localStorage.getItem(PIN_KEY) || "[]"); } catch { return []; }
}
function savePins(ids: string[]) { try { localStorage.setItem(PIN_KEY, JSON.stringify(ids.slice(0, 12))); } catch {} }

export default function AllToolsDropdown() {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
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
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      panelRef.current?.querySelector<HTMLInputElement>(".tools-dd__search input")?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); }, []);

  const togglePin = (id: string) => {
    setPins((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      savePins(next);
      return next;
    });
  };

  const filteredGroups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return GROUPS;
    return GROUPS.map((g) => ({
      ...g,
      tools: g.tools.filter((t) =>
        t.name.toLowerCase().includes(needle) ||
        t.description.toLowerCase().includes(needle) ||
        g.name.toLowerCase().includes(needle)),
    })).filter((g) => g.tools.length > 0);
  }, [q]);

  const flat = useMemo(() => filteredGroups.flatMap((g) => g.tools), [filteredGroups]);
  useEffect(() => { if (flat.length && !flat.find((t) => t.id === activeId)) setActiveId(flat[0].id); }, [flat, activeId]);
  const active = ALL_TOOLS.find((t) => t.id === activeId) || ALL_TOOLS[0];
  const activePinned = active ? pins.includes(active.id) : false;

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
            <strong>All Tools</strong>
            <span>{ALL_TOOLS.length} tools</span>
          </div>
          <button type="button" className="tools-dd__close" aria-label="Close" onClick={() => setOpen(false)}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="tools-dd__layout">
          <div className="tools-dd__left">
            <div className="tools-dd__search">
              <Search size={15} aria-hidden="true" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tools..." aria-label="Search tools" />
            </div>
            <div className="tools-dd__list" ref={listRef} onMouseMove={onListMouseMove} onMouseLeave={stopAuto}>
              {pins.length > 0 && !q.trim() ? (
                <div className="tools-dd__group">
                  <div className="tools-dd__group-label">★ Pinned</div>
                  {pins.map((id) => ALL_TOOLS.find((t) => t.id === id)).filter(Boolean).map((t: any) => (
                    <a key={`pin-${t.id}`} className={`tools-dd__row ${activeId === t.id ? "is-active" : ""}`} href={`/${t.id}`} onMouseEnter={() => setActiveId(t.id)} onClick={() => setOpen(false)}>
                      <span className="tools-dd__icon"><img src={`/images/tools/${t.id}.svg`} alt="" loading="lazy" /></span>
                      <span className="tools-dd__text"><span className="tools-dd__name">{t.name}</span><span className="tools-dd__hint">{t.description}</span></span>
                    </a>
                  ))}
                </div>
              ) : null}

              {filteredGroups.map((group) => (
                <div className="tools-dd__group" key={group.id}>
                  <div className="tools-dd__group-label">{group.name}</div>
                  {group.tools.map((t) => (
                    <a key={t.id} className={`tools-dd__row ${activeId === t.id ? "is-active" : ""}`} href={`/${t.id}`} onMouseEnter={() => setActiveId(t.id)} onClick={() => setOpen(false)}>
                      <span className="tools-dd__icon"><img src={`/images/tools/${t.id}.svg`} alt="" loading="lazy" /></span>
                      <span className="tools-dd__text"><span className="tools-dd__name">{t.name}</span><span className="tools-dd__hint">{t.description}</span></span>
                    </a>
                  ))}
                </div>
              ))}
              {filteredGroups.length === 0 ? <div className="tools-dd__empty">No tools found.</div> : null}
            </div>
          </div>

          <div className="tools-dd__preview" aria-hidden={!active}>
            {active ? (
              <>
                <div className="tools-dd__preview-media">
                  <img src={`/images/tools/${active.id}.svg`} alt={active.name} />
                </div>
                <div className="tools-dd__preview-body">
                  <div className="tools-dd__preview-kicker">Live preview</div>
                  <h3>{active.name}</h3>
                  <p>{active.description}</p>
                  <div className="tools-dd__preview-actions">
                    <button type="button" className="btn btn--small btn--ghost" onClick={() => togglePin(active.id)}>
                      <Star size={14} /> {activePinned ? "Pinned" : "Pin to top"}
                    </button>
                    <a className="btn btn--small btn--primary" href={`/${active.id}`} onClick={() => setOpen(false)}>Open tool →</a>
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
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1"></circle><circle cx="12" cy="5" r="1"></circle><circle cx="12" cy="19" r="1"></circle></svg>
        <span className="tools-dd__trigger-text">All Tools</span>
      </button>
      {overlay}
    </div>
  );
}
