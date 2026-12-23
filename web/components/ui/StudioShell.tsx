"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  Check,
  CircleAlert,
  History,
  Menu,
  Moon,
  Search,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import CommandPalette from "./CommandPalette";
import BatchQueueDock from "./BatchQueueDock";
import RecentDrawer from "./RecentDrawer";
import MascotCrew from "@/components/mascots/MascotCrew";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/tools", label: "All tools" },
  { href: "/tools/ai-pdf", label: "AI PDF" },
  { href: "/tools/ocr-pdf", label: "OCR" },
  { href: "/pricing", label: "Pricing" },
];

const FOOTER_POPULAR = [
  ["/tools/merge-pdf", "Merge PDF"],
  ["/tools/compress-pdf", "Compress PDF"],
  ["/tools/split-pdf", "Split PDF"],
  ["/tools/ai-pdf", "AI PDF Chat"],
  ["/tools/ocr-pdf", "OCR PDF"],
  ["/tools/protect-sign", "Protect & Sign"],
];

const FOOTER_CONVERT = [
  ["/tools/convert-pdf", "Convert PDF"],
  ["/tools/pdf-to-docx", "PDF to DOCX"],
  ["/tools/pdf-to-png", "PDF to PNG"],
  ["/tools/image-to-pdf", "Image to PDF"],
  ["/tools/docx-to-pdf", "DOCX to PDF"],
  ["/tools/csv-to-xlsx", "CSV to XLSX"],
];

export default function StudioShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  const { theme, toggleTheme, setPaletteOpen, setDrawerOpen, isDragging, toasts } = useStudio();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    let lenis: { destroy: () => void } | null = null;
    let cancelled = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced) {
      void import("lenis")
        .then((module) => {
          if (cancelled) return;
          const Lenis = module.default;
          const instance = new Lenis({ duration: 1.05, smoothWheel: true, autoRaf: true });
          lenis = instance;
        })
        .catch(() => {
          /* native scroll remains available */
        });
    }
    return () => {
      cancelled = true;
      lenis?.destroy();
    };
  }, []);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/tools") return pathname === "/tools" || pathname.startsWith("/tools/");
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      <header className="site-header">
        <div className="shell site-header__inner">
          <a className="brand" href="/" aria-label="Fileora Studio home">
            <span className="brand__mark">
              <img src="/static/assets/logo-mark.svg" alt="" width={30} height={30} />
            </span>
            <span className="brand__word">
              Fileora
              <small>PDF Studio</small>
            </span>
          </a>
          <nav className="nav" aria-label="Primary">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className="nav__link" data-active={isActive(item.href) ? "true" : "false"}>
                {item.label}
              </a>
            ))}
          </nav>
          <div className="header-actions">
            <button type="button" className="search-pill" onClick={() => setPaletteOpen(true)} aria-label="Search tools (Ctrl+K)">
              <Search size={15} aria-hidden="true" />
              <span className="search-pill__text">Search tools</span>
              <span className="kbd">Ctrl K</span>
            </button>
            <button type="button" className="icon-btn" aria-label="Recent files" title="Recent files (on-device)" onClick={() => setDrawerOpen(true)}>
              <History size={17} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              title={theme === "light" ? "Dark mode" : "Warm mode"}
              onClick={toggleTheme}
            >
              {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
            </button>
            <a className="btn btn--small btn--ink header-signin" href="/login">
              Sign in
            </a>
            <button
              type="button"
              className="icon-btn menu-toggle"
              aria-label="Toggle navigation menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((value) => !value)}
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
        {menuOpen ? (
          <div className="mobile-nav mobile-nav__open">
            <div className="shell">
              <div className="mobile-nav__row">
                {NAV.map((item) => (
                  <a key={item.href} href={item.href} className="chip" onClick={() => setMenuOpen(false)}>
                    {item.label}
                  </a>
                ))}
                <button type="button" className="chip" onClick={() => { setMenuOpen(false); setPaletteOpen(true); }}>
                  <Search size={13} /> Search
                </button>
                <a className="chip" href="/login">Sign in</a>
              </div>
            </div>
          </div>
        ) : null}
      </header>

      <main>{children}</main>

      <footer className="site-footer">
        <div className="shell">
          <div className="footer-grid">
            <div className="footer-col">
              <a className="brand" href="/">
                <span className="brand__mark">
                  <img src="/static/assets/logo-mark.svg" alt="" width={30} height={30} />
                </span>
                <span className="brand__word">
                  Fileora
                  <small>PDF Studio</small>
                </span>
              </a>
              <p className="footer-note">
                Fast, friendly document tools with a helper crew. Files are processed on your device by default —
                no uploads, no queues, no paid APIs.
              </p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 14 }}>
                <span className="badge badge--green">Private by default</span>
                <span className="badge">32 tools</span>
              </div>
            </div>
            <div className="footer-col">
              <h4>Popular</h4>
              <ul>
                {FOOTER_POPULAR.map(([href, label]) => (
                  <li key={href}><a href={href}>{label}</a></li>
                ))}
              </ul>
            </div>
            <div className="footer-col">
              <h4>Convert & create</h4>
              <ul>
                {FOOTER_CONVERT.map(([href, label]) => (
                  <li key={href}><a href={href}>{label}</a></li>
                ))}
              </ul>
            </div>
            <div className="footer-col">
              <h4>Studio</h4>
              <ul>
                <li><a href="/tools">All 28 tools</a></li>
                <li><a href="/tools/convert-pdf">Format transformer</a></li>
                <li><a href="/pricing">Pricing</a></li>
                <li><a href="/login">Sign in</a></li>
                <li><a href="/dashboard">Dashboard</a></li>
              </ul>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© 2026 Fileora Studio · Crafted with the mascot crew</span>
            <span>On-device PDF engine · Web Workers · Zero tracking</span>
          </div>
        </div>
      </footer>

      <CommandPalette />
      <RecentDrawer />
      <BatchQueueDock />

      {isDragging ? (
        <div className="drag-overlay" aria-hidden="true">
          <div className="drag-overlay__panel">
            <div className="drag-overlay__mascots">
              <MascotCrew mascots={["squish", "stitch", "spark"]} size={72} showNames={false} dragging />
            </div>
            <h3>Drop it anywhere!</h3>
            <p>We&apos;ll open the right workspace instantly — 0 ms to add, nothing uploaded.</p>
          </div>
        </div>
      ) : null}

      <div className="toasts" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className="toast" data-tone={toast.tone}>
            {toast.tone === "error" ? <CircleAlert size={16} /> : toast.tone === "success" ? <Check size={16} /> : <Sparkles size={16} />}
            <span className="toast__msg">{toast.message}</span>
          </div>
        ))}
      </div>
    </>
  );
}
