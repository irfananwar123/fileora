"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import {
  Check,
  ChevronDown,
  CircleAlert,
  Crown,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
  Zap,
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
import { ALL_TOOLS } from "@/lib/tools";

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
  const {
    theme, toggleTheme, setPaletteOpen, setDrawerOpen, isDragging, toasts, account, accountReady,
    plan, signOut, nativeApp, openAuth,
  } = useStudio();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
    setAccountOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!accountOpen) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".account")) return;
      setAccountOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAccountOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [accountOpen]);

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
          <a className="brand" href="/" aria-label="Fileora Studio home">
            <span className="brand__mark">
              <img src="/static/assets/logo-mark.svg" alt="" width={30} height={30} decoding="async" />
            </span>
            <span className="brand__word">
              Fileora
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
                  onClick={() => { setMenuOpen(false); }}
                >
                  {isActive(item.href) ? (
                    <motion.span
                      className="nav__pill"
                      layoutId="studio-nav-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    />
                  ) : null}
                  <span className="nav__label">{item.label}</span>
                </a>
              ) : (
              <a
                key={item.href}
                href={item.href}
                className="nav__link"
                data-active={isActive(item.href) ? "true" : "false"}
              >
                {isActive(item.href) ? (
                  <motion.span
                    className="nav__pill"
                    layoutId="studio-nav-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  />
                ) : null}
                <span className="nav__label">{item.label}</span>
              </a>
              )
            ))}
          </nav>
          <div className="header-actions">
            <a
              className="plan-badge"
              data-tier={plan.tier}
              href="/pricing"
              title={plan.effective === "PRO" ? `${plan.name} plan` : "Free plan - see what plans unlock"}
            >
              {plan.effective === "PRO" ? (
                <>
                  <Zap size={12} aria-hidden="true" /> {plan.name.toUpperCase()}
                </>
              ) : (
                <>
                  Free
                  {account && plan.dailyTasks !== null ? (
                    <span className="plan-badge__count num">
                      {plan.remaining}/{plan.dailyTasks} left
                    </span>
                  ) : null}
                </>
              )}            </a>
            <button type="button" className="search-pill" onClick={() => setPaletteOpen(true)} aria-label="Search tools (Ctrl+K)">
              <Search size={15} aria-hidden="true" />
              <span className="search-pill__text">Search</span>
              <span className="kbd">Ctrl K</span>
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
            {!accountReady ? (
              <span className="account-skeleton" aria-hidden="true" />
            ) : account ? (
              <div className="account">
                <button
                  type="button"
                  className="account__trigger"
                  aria-haspopup="menu"
                  aria-expanded={accountOpen}
                  aria-label={`Account menu for ${account.name || account.email}`}
                  onClick={() => setAccountOpen((value) => !value)}
                >
                  <span className="account__avatar" aria-hidden="true">
                    {(account.name?.trim()?.[0] || account.email?.[0] || "U").toUpperCase()}
                  </span>
                  <span className="account__name">
                    {account.name?.trim().split(/\s+/)[0] || account.email?.split("@")[0] || "Account"}
                  </span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
                {accountOpen ? (
                  <div className="account__menu" role="menu" aria-label="Account">
                    <div className="account__head">
                      <strong>{account.name || "Fileora account"}</strong>
                      <span>{account.email}</span>
                      <span className="badge badge--green">{plan.name}</span>
                    </div>
                    {nativeApp ? (
                      <button
                        className="account__item"
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setAccountOpen(false);
                          setDrawerOpen(true);
                        }}
                      >
                        <LayoutDashboard size={16} aria-hidden="true" /> Profile &amp; history
                      </button>
                    ) : (
                      <a
                        className="account__item"
                        role="menuitem"
                        href="/dashboard"
                        onClick={() => setAccountOpen(false)}
                      >
                        <LayoutDashboard size={16} aria-hidden="true" /> Profile &amp; history
                      </a>
                    )}
                    <a
                      className="account__item"
                      role="menuitem"
                      href="/billing"
                      onClick={() => setAccountOpen(false)}
                    >
                      <Crown size={16} aria-hidden="true" /> Subscription
                    </a>
                    <button
                      className="account__item"
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        setDrawerOpen(true);
                      }}
                    >
                      <History size={16} aria-hidden="true" /> Recent files
                    </button>
                    {!nativeApp && account.role === "admin" ? (
                      <a
                        className="account__item"
                        role="menuitem"
                        href="/admin"
                        onClick={() => setAccountOpen(false)}
                      >
                        <ShieldCheck size={16} aria-hidden="true" /> Admin console
                      </a>
                    ) : null}
                    <button
                      className="account__item account__signout"
                      role="menuitem"
                      type="button"
                      onClick={signOut}
                    >
                      <LogOut size={16} aria-hidden="true" /> Sign out
                    </button>
                  </div>
                ) : null}
              </div>
            ) : nativeApp ? (
              <button
                type="button"
                className="btn btn--small btn--ghost header-signin"
                aria-label="Sign in to Fileora"
                onClick={openAuth}
              >
                Sign in
              </button>
            ) : (
              <a
                className="btn btn--small btn--ghost header-signin"
                aria-label="Sign in to Fileora"
                href={`/login?next=${encodeURIComponent(pathname)}`}
              >
                Sign in
              </a>
            )}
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
              <div className="mobile-nav__panel">
                <a className="mobile-nav__featured" href="/tools" onClick={() => setMenuOpen(false)}>
                  <span className="mobile-nav__featured-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg></span>
                  <span className="mobile-nav__featured-text">
                    <span className="mobile-nav__featured-kicker">Tool library · {ALL_TOOLS.length} tools</span>
                    <strong>Open the tools shelf</strong>
                    <small>Search, filter and launch every PDF tool</small>
                  </span>
                </a>
                <div className="mobile-nav__row">
                  {NAV.filter((item) => item.href !== "/tools").map((item) => (
                    <a key={item.href} href={item.href} className="chip" onClick={() => setMenuOpen(false)}>
                      {item.label}
                    </a>
                  ))}
                  <a className="chip" href="/pricing">
                    {plan.effective === "PRO" ? `${plan.name} plan` : "Free plan"}
                  </a>
                  <button type="button" className="chip" onClick={() => { setMenuOpen(false); setPaletteOpen(true); }}>
                    <Search size={13} /> Search
                  </button>
                  {account ? (
                    <>
                      {nativeApp ? (
                        <button type="button" className="chip" onClick={() => { setMenuOpen(false); setDrawerOpen(true); }}>Dashboard</button>
                      ) : (
                        <a className="chip" href="/dashboard" onClick={() => setMenuOpen(false)}>Dashboard</a>
                      )}
                      <button type="button" className="chip" onClick={() => { setMenuOpen(false); setDrawerOpen(true); }}>Recent files</button>
                      <button type="button" className="chip" onClick={signOut}>Sign out</button>
                    </>
                  ) : nativeApp ? (
                    <button type="button" className="chip" onClick={openAuth}>Sign in</button>
                  ) : (
                    <a className="chip" href={`/login?next=${encodeURIComponent(pathname)}`}>Sign in</a>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}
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
          </div>
          <div className="footer-bottom">
            <span>© 2026 Fileora. All rights reserved.</span>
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
