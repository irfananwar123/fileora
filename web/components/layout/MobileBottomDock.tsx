"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Camera, FilePlus2, History, Home, LayoutGrid } from "lucide-react";
import { ALL_TOOLS } from "@/lib/tools";
import { useStudio } from "@/components/providers/StudioProvider";

export default function MobileBottomDock() {
  const pathname = usePathname();
  const { routeFiles, setDrawerOpen, account } = useStudio();
  const [quickOpen, setQuickOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [scrollHidden, setScrollHidden] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQuickOpen(false);
  }, [pathname]);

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
    if (!quickOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setQuickOpen(false); };
    const onPointer = (e: PointerEvent) => {
      const target = e.target;
      if (target instanceof Element && target.closest(".mobile-quick, .mobile-dock__plus")) return;
      setQuickOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [quickOpen]);

  const handleFiles = (files: FileList | null) => {
    const list = Array.from(files || []);
    if (!list.length) return;
    setQuickOpen(false);
    // Route using existing app logic (stash + best tool selection).
    void routeFiles(list);
  };

  const toolsActive =
    pathname === "/tools" ||
    pathname.startsWith("/tools/") ||
    ALL_TOOLS.some((t) => pathname === `/${t.id}`);

  return (
    <>
      <input ref={fileRef} type="file" accept="application/pdf,image/*,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt" multiple hidden onChange={(e) => { handleFiles(e.target.files); e.currentTarget.value = ""; }} />
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { handleFiles(e.target.files); e.currentTarget.value = ""; }} />

      <div className={`mobile-dock ${(hidden || (scrollHidden && !quickOpen)) ? "is-hidden" : ""}`} aria-label="Mobile navigation">
        <a className={`mobile-dock__item ${pathname === "/" ? "is-active" : ""}`} href="/" aria-label="Home">
          <Home size={18} />
          <span>Home</span>
        </a>
        <a
          className={`mobile-dock__item ${toolsActive ? "is-active" : ""}`}
          href="/tools"
          aria-label="All tools"
          onClick={() => setQuickOpen(false)}
        >
          <LayoutGrid size={18} />
          <span>Tools</span>
        </a>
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
    </>
  );
}
