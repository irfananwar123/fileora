"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  Check,
  CircleAlert,
  Search,
  Sparkles,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import MobileAuthDialog from "@/components/auth/MobileAuthDialog";
import GuestSignInGate from "@/components/auth/GuestSignInGate";
import NativeBridge from "@/components/native/NativeBridge";
import CommandPalette from "./CommandPalette";
import RecentDrawer from "./RecentDrawer";
import MascotCrew from "@/components/mascots/MascotCrew";
import AllToolsDropdown from "@/components/layout/AllToolsDropdown";
import AppSidebar from "@/components/layout/AppSidebar";
import MobileToolsLauncher from "@/components/layout/MobileToolsLauncher";
import PiPJobMonitor from "@/components/workspace/PiPJobMonitor";
import BatchQueueDock from "@/components/ui/BatchQueueDock";
import MoreMenu from "./MoreMenu";
import HeaderProfile from "./HeaderProfile";
import { ALL_TOOLS } from "@/lib/tools";
import { SEO_PRESET_SLUGS } from "@/lib/tools-config";

const NAV = [
  { href: "/tools", label: "Tools" },
  { href: "/#history", label: "History" },
  { href: "/workflows", label: "Workflows" },
  { href: "/pricing", label: "Pricing" },
  { href: "/api-docs", label: "API" },
];

const FOOTER_POPULAR = [
  ["/merge-pdf", "Merge PDF"],
  ["/compress-pdf", "Compress PDF"],
  ["/compress-pdf-under-200kb", "Compress PDF < 200KB"],
  ["/split-pdf", "Split PDF"],
  ["/ai-pdf", "AI PDF Chat"],
  ["/ocr-pdf", "OCR PDF"],
  ["/protect-sign", "Protect & Sign"],
];

const FOOTER_CONVERT = [
  ["/convert-pdf", "Convert PDF"],
  ["/pdf-to-docx", "PDF to DOCX"],
  ["/pdf-to-png", "PDF to PNG"],
  ["/image-to-pdf", "Image to PDF"],
  ["/docx-to-pdf", "DOCX to PDF"],
  ["/csv-to-xlsx", "CSV to XLSX"],
];

const FOOTER_PRESETS = SEO_PRESET_SLUGS.slice(0, 6).map((slug) => {
  const label = slug
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  return [`/${slug}`, label];
});

export default function StudioShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  const isPricing = pathname === "/pricing" || pathname.startsWith("/pricing/");

  /* Theme the portaled overlays (All Tools, command palette, toasts) dark while on /pricing. */
  useEffect(() => {
    const body = document.body;
    if (isPricing) {
      body.dataset.theme = "dark";
      body.classList.add("pricing-route");
    } else {
      delete body.dataset.theme;
      body.classList.remove("pricing-route");
    }
    return () => {
      if (isPricing) {
        delete body.dataset.theme;
        body.classList.remove("pricing-route");
      }
    };
  }, [isPricing]);
  const { setPaletteOpen, toasts, isDragging, nativeApp, openAuth } = useStudio();

  useEffect(() => {
    let lenis: { destroy: () => void } | null = null;
    let cancelled = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    if (!reduced && !coarse) {
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      const start = () => {
        if (cancelled) return;
        void import("lenis")
          .then((module) => {
            if (cancelled) return;
            const Lenis = module.default;
            const instance = new Lenis({ duration: 1, smoothWheel: true, autoRaf: true });
            lenis = instance;
          })
          .catch(() => {
            /* native scroll remains available */
          });
      };
      if (typeof win.requestIdleCallback === "function") win.requestIdleCallback(start, { timeout: 1800 });
      else window.setTimeout(start, 600);
    }
    return () => {
      cancelled = true;
      lenis?.destroy();
    };
  }, []);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    if (href === "/#history") return pathname === "/";
    if (href === "/tools") return pathname === "/tools" || pathname.startsWith("/tools/");
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      <NativeBridge />
      <div className={`studio-frame${isPricing ? " studio-frame--pricing" : ""}`}>
        <AppSidebar />
        <div className="studio-content">
      <header className="site-header">
        <div className="shell site-header__inner">
          <div className="header-left-edge">
            <AllToolsDropdown />
          </div>
          <a className="brand" href="/" aria-label="File to PDF Studio home">
            <span className="brand__mark">
              <img src="/static/assets/logo-mark.svg" alt="" width={30} height={30} decoding="async" />
            </span>
            <span className="brand__word">
              File to PDF
              <small>PDF Studio</small>
            </span>
          </a>
          <nav className="nav" aria-label="Primary">
            {NAV.map((item) => (
              item.href === "/tools" ? (
                <a
                  key={item.href}
                  href={item.href}
                  className="nav__link"
                  data-active={isActive(item.href) ? "true" : "false"}
                >
                  {isActive(item.href) ? <span className="nav__pill" aria-hidden="true" /> : null}
                  <span className="nav__label">{item.label}</span>
                </a>
              ) : (
              <a
                key={item.href}
                href={item.href}
                className="nav__link"
                data-active={isActive(item.href) ? "true" : "false"}
              >
                {isActive(item.href) ? <span className="nav__pill" aria-hidden="true" /> : null}
                <span className="nav__label">{item.label}</span>
              </a>
              )
            ))}
          </nav>
          <div className="header-actions">
            <HeaderProfile />
            <button type="button" className="search-pill" onClick={() => setPaletteOpen(true)} aria-label="Search tools (Ctrl+K)">
              <Search size={15} aria-hidden="true" />
              <span className="search-pill__text">Search</span>
              <span className="kbd">Ctrl K</span>
            </button>
            <MoreMenu />
          </div>
        </div>
      </header>

      <MobileToolsLauncher />

      <main className="studio-main">{children}</main>

      <footer className="site-footer">
        <div className="shell">
          <div className="footer-grid">
            <div className="footer-col">
              <a className="brand" href="/">
                <span className="brand__mark">
                  <img src="/static/assets/logo-mark.svg" alt="" width={30} height={30} decoding="async" />
                </span>
                <span className="brand__word">
                  filetopdf.in
                  <small>PDF Studio</small>
                </span>
              </a>
              <p className="footer-note">
                Fast, friendly document tools with a helper crew. Files are processed on your device by default —
                no uploads, no queues, no paid APIs.
              </p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 14 }}>
                <span className="badge badge--green">Private by default</span>
                <span className="badge">{ALL_TOOLS.length} tools</span>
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
                <li><a href="/tools">All {ALL_TOOLS.length} tools</a></li>
                <li><a href="/workflows">Workflows</a></li>
                <li><a href="/api-docs">API docs</a></li>
                <li><a href="/pricing">Pricing</a></li>
                <li><a href="/contact">Contact Us</a></li>
                {nativeApp ? (
                  <li><button type="button" className="footer-link-button" onClick={openAuth}>Sign in</button></li>
                ) : (
                  <>
                    <li><a href="/login">Sign in</a></li>
                    <li><a href="/dashboard">Dashboard</a></li>
                  </>
                )}
              </ul>
            </div>
            <div className="footer-col">
              <h4>Company &amp; Legal</h4>
              <ul>
                <li><a href="/pricing">Pricing</a></li>
                <li><a href="/contact">Contact Us</a></li>
                <li><a href="/terms">Terms &amp; Conditions</a></li>
                <li><a href="/refunds-cancellations">Refunds &amp; Cancellations</a></li>
              </ul>
            </div>
            <div className="footer-col">
              <h4>Quick Presets</h4>
              <ul>
                {FOOTER_PRESETS.map(([href, label]) => (
                  <li key={href}><a href={href}>{label}</a></li>
                ))}
              </ul>
            </div>
          </div>
          <div className="footer-bottom">
            <span>© 2026 filetopdf.in. All rights reserved.</span>
            <span className="footer-bottom__links">
              <a href="/contact">Contact</a>
              <a href="/terms">Terms</a>
              <a href="/refunds-cancellations">Refunds &amp; Cancellations</a>
              <a href="/pricing">Pricing</a>
            </span>
          </div>
        </div>
      </footer>
        </div>
      </div>

      <CommandPalette />
      <RecentDrawer />
      <MobileAuthDialog />
      <GuestSignInGate />
      <BatchQueueDock />
      <PiPJobMonitor />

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
