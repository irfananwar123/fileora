"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useStudio } from "@/components/providers/StudioProvider";
import MobileAuthDialog from "@/components/auth/MobileAuthDialog";
import GuestSignInGate from "@/components/auth/GuestSignInGate";
import NativeBridge from "@/components/native/NativeBridge";
import CommandPalette from "./CommandPalette";
import RecentDrawer from "./RecentDrawer";
import PiPJobMonitor from "@/components/workspace/PiPJobMonitor";
import BatchQueueDock from "@/components/ui/BatchQueueDock";
import BrandIcon from "@/components/brand/BrandIcon";

const NAV = [
  { href: "/tools", label: "Tools" },
  { href: "/#privacy", label: "How files are handled" },
  { href: "/#how", label: "How it works" },
  { href: "/contact", label: "Contact" },
];

export default function StudioShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  const { setPaletteOpen, toasts, isDragging, account, accountReady } = useStudio();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [setPaletteOpen]);

  useEffect(() => {
    document.body.classList.toggle("ft-drawer-open", drawerOpen);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("ft-drawer-open");
      document.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen]);

  const signInHref = `/login?next=${encodeURIComponent(pathname)}`;
  const signInLabel = !accountReady ? "Sign in" : account ? "Dashboard" : "Sign in";
  const signInTarget = account ? "/dashboard" : signInHref;

  return (
    <>
      <NativeBridge />
      <div className="fts-shell">
        <a className="ft-sr" href="#main-content">Skip to content</a>
        <header className="fts-header">
          <div className="fts-container fts-header-inner">
            <a className="fts-brand" href="/" aria-label="File to PDF home">
              <img src="/brand/logo-light.svg" alt="File to PDF" width={211} height={56} />
            </a>
            <nav className="fts-nav" aria-label="Primary">
              {NAV.map((item) => (
                <a key={item.href} href={item.href}>{item.label}</a>
              ))}
            </nav>
            <div className="fts-header-actions">
              <button
                type="button"
                className="fts-icon-btn"
                onClick={() => setPaletteOpen(true)}
                aria-label="Search tools (Ctrl+K)"
                title="Search tools (Ctrl+K)"
              >
                <BrandIcon name="search" size={19} />
              </button>
              <a className="ft-btn ft-btn--ghost fts-signin" href={signInTarget}>{signInLabel}</a>
              <button
                className="fts-menu-btn"
                type="button"
                aria-label="Open menu"
                aria-controls="fts-drawer"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen(true)}
              >
                <BrandIcon name="menu" size={21} />
              </button>
            </div>
          </div>
        </header>

        <div className={`fts-drawer${drawerOpen ? " is-open" : ""}`} id="fts-drawer" aria-hidden={!drawerOpen}>
          <div className="fts-drawer__backdrop" onClick={() => setDrawerOpen(false)} />
          <div className="fts-drawer__panel" role="dialog" aria-modal="true" aria-label="Menu">
            <div className="fts-drawer__head">
              <img src="/brand/logo-light.svg" alt="File to PDF" width={180} height={48} />
              <button className="fts-drawer__close" type="button" aria-label="Close menu" onClick={() => setDrawerOpen(false)}>
                <BrandIcon name="x" size={20} />
              </button>
            </div>
            <nav className="fts-drawer__links" aria-label="Mobile">
              <a href="/tools">Tools</a>
              <a href="/#privacy">How files are handled</a>
              <a href="/#how">How it works</a>
              <a href="/contact">Contact</a>
              <a href="/about">About</a>
            </nav>
            <div className="fts-drawer__foot">
              <a className="ft-btn ft-btn--primary" href={signInTarget}>{signInLabel}</a>
              <p>Every tool is labelled “Runs on your device” or “Uploads to server”.</p>
            </div>
          </div>
        </div>

        <main className="fts-shell__main" id="main-content">{children}</main>

        <footer className="fts-footer" id="contact">
          <div className="fts-container fts-footer-grid">
            <div className="fts-footer-brand">
              <a href="/" aria-label="File to PDF home">
                <img src="/brand/logo-light.svg" alt="File to PDF" width={199} height={53} />
              </a>
              <p>Simple PDF tools with clear privacy labels.</p>
            </div>
            <div className="fts-footer-col">
              <h4>Popular tools</h4>
              <a href="/merge-pdf">Merge PDF</a>
              <a href="/compress-pdf">Compress PDF</a>
              <a href="/exam-photo-signature">Exam Photo Resizer</a>
              <a href="/aadhaar-masking">Aadhaar Masking</a>
              <a href="/hindi-urdu-ocr">Hindi &amp; Urdu OCR</a>
            </div>
            <div className="fts-footer-col">
              <h4>Company</h4>
              <a href="/about">About</a>
              <a href="/contact">Contact</a>
              <a href="/pricing">Pricing</a>
              <a href="/tools">All tools</a>
            </div>
            <div className="fts-footer-col fts-footer-col--legal">
              <h4>Legal</h4>
              <a href="/privacy">Privacy Policy</a>
              <a href="/terms">Terms</a>
              <a href="/refunds-cancellations">Refunds &amp; Cancellations</a>
            </div>
          </div>
          <div className="fts-container fts-footer-bottom">
            <span>© 2026 File to PDF. All rights reserved.</span>
            <span>Made for everyday paperwork in India.</span>
          </div>
        </footer>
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
            <h3>Drop your file anywhere</h3>
            <p>We will open the right tool for it.</p>
          </div>
        </div>
      ) : null}

      <div className="toasts" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className="toast" data-tone={toast.tone}>
            <span className="toast__msg">{toast.message}</span>
          </div>
        ))}
      </div>
    </>
  );
}
