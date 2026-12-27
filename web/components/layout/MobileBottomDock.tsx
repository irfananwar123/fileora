"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Camera, FilePlus2, History, Home, LayoutGrid, Search, X } from "lucide-react";
import { ALL_TOOLS, categoryName } from "@/lib/tools";
import { useStudio } from "@/components/providers/StudioProvider";

const PHONE_CHIPS = [
  { label: "Compress", id: "compress-pdf" },
  { label: "Merge", id: "merge-pdf" },
  { label: "Camera Scan", id: "image-to-pdf", camera: true },
  { label: "PDF to Word", id: "pdf-to-docx" },
  { label: "Lock PDF", id: "protect-pdf" },
];

export default function MobileBottomDock() {
  const pathname = usePathname();
  const { routeFiles, setDrawerOpen, account } = useStudio();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [scrollHidden, setScrollHidden] = useState(false);
  const [q, setQ] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setSheetOpen(false); setQuickOpen(false); }, [pathname]);
  useEffect(() => {
    const onOpen = () => { setHidden(true); setQuickOpen(false); };
    const onClose = () => setHidden(false);
    window.addEventListener("fileora:tools-menu-open", onOpen as EventListener);
    window.addEventListener("fileora:tools-menu-close", onClose as EventListener);
    return () => {
      window.removeEventListener("fileora:tools-menu-open", onOpen as EventListener);
      window.removeEventListener("fileora:tools-menu-close", onClose as EventListener);
    };
  }, []);

  useEffect(() => {
    let lastY = window.scrollY;
    let timer: number | null = null;
    const onScroll = () => {
      const y = window.scrollY;
      const d = y - lastY;
      if (Math.abs(d) > 8) { setScrollHidden(d > 0 && y > 80); lastY = y; }
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setScrollHidden(false), 220);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); if (timer) window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSheetOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheetOpen]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return ALL_TOOLS;
    return ALL_TOOLS.filter((t) => `${t.name} ${t.description} ${categoryName(t.category)}`.toLowerCase().includes(s));
  }, [q]);

  const handleFiles = (files: FileList | null) => {
    const list = Array.from(files || []);
    if (!list.length) return;
    setQuickOpen(false);
    setSheetOpen(false);
    // Route using existing app logic (stash + best tool selection).
    void routeFiles(list);
  };

  const openTool = (id: string, camera?: boolean) => {
    if (camera) {
      setSheetOpen(false);
      camRef.current?.click();
      return;
    }
    window.location.href = `/${id}`;
  };

  return (
    <>
      <input ref={fileRef} type="file" accept="application/pdf,image/*,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt" multiple hidden onChange={(e) => { handleFiles(e.target.files); e.currentTarget.value = ""; }} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { handleFiles(e.target.files); e.currentTarget.value = ""; }} />

      <div className={`mobile-dock ${(hidden || (scrollHidden && !sheetOpen && !quickOpen)) ? "is-hidden" : ""}`} aria-label="Mobile navigation">
        <a className={`mobile-dock__item ${pathname === "/" ? "is-active" : ""}`} href="/" aria-label="Home">
          <Home size={18} />
          <span>Home</span>
        </a>
        <button type="button" className={`mobile-dock__item ${pathname === "/tools" || pathname.startsWith("/tools/") || ALL_TOOLS.some((t) => pathname === `/${t.id}`) ? "is-active" : ""}`} aria-label="All tools" onClick={() => { setQuickOpen(false); setSheetOpen(false); try { window.dispatchEvent(new CustomEvent("fileora:open-tools")); } catch { /* ignore */ } }}>
          <LayoutGrid size={18} />
          <span>Tools</span>
        </button>
        <button type="button" className="mobile-dock__plus" onClick={() => setQuickOpen((v) => !v)} aria-label="Quick PDF actions" aria-expanded={quickOpen}>
          <FilePlus2 size={22} />
        </button>
        <button type="button" className="mobile-dock__item" onClick={() => { if (account) setDrawerOpen(true); else window.location.href = "/#history"; }} aria-label="History">
          <History size={18} />
          <span>History</span>
        </button>
        <a className={`mobile-dock__item ${pathname === "/pricing" ? "is-active" : ""}`} href="/pricing" aria-label="Plan">
          <span className="mobile-dock__plan-dot" aria-hidden="true">₹</span>
          <span>Plan</span>
        </a>
      </div>

      {quickOpen ? (
        <div className="mobile-quick" role="dialog" aria-label="Quick PDF">
          <button type="button" className="mobile-quick__item" onClick={() => { camRef.current?.click(); }}>
            <Camera size={18} /> <span>Scan with Camera</span>
          </button>
          <button type="button" className="mobile-quick__item" onClick={() => { fileRef.current?.click(); }}>
            <FilePlus2 size={18} /> <span>Choose file</span>
          </button>
        </div>
      ) : null}

      {sheetOpen ? (
        <div className="mobile-sheet" role="dialog" aria-label="All tools">
          <button type="button" className="mobile-sheet__backdrop" aria-label="Close tools" onClick={() => setSheetOpen(false)} />
          <div className="mobile-sheet__panel">
            <div className="mobile-sheet__handle" aria-hidden="true"><span /></div>
            <div className="mobile-sheet__head">
              <div>
                <strong>All tools</strong>
                <span>{filtered.length} tools</span>
              </div>
              <button type="button" className="icon-btn" aria-label="Close" onClick={() => setSheetOpen(false)}><X size={18} /></button>
            </div>
            <label className="all-tools-menu__search mobile-sheet__search">
              <Search size={14} aria-hidden="true" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find tool... merge, excel, shrink" aria-label="Find tool" />
            </label>
            <div className="mobile-sheet__chips" aria-label="Most used on phone">
              {PHONE_CHIPS.map((c) => (
                <button key={c.label} type="button" className="chip" onClick={() => openTool(c.id, c.camera)}>{c.label}</button>
              ))}
            </div>
            <div className="mobile-sheet__list">
              {filtered.map((tool) => (
                <a key={tool.id} className="mobile-sheet__row" href={`/${tool.id}`} onClick={() => setSheetOpen(false)}>
                  <span className="mobile-sheet__icon">
                    <img src={`/images/tools/${tool.id}.svg`} alt="" loading="lazy" width={32} height={32}
                      onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                  </span>
                  <span className="mobile-sheet__meta">
                    <span className="mobile-sheet__name">{tool.name}</span>
                    <span className="mobile-sheet__desc">{tool.description}</span>
                  </span>
                </a>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
