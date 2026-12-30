"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import {
  Code2,
  Crown,
  History,
  LayoutDashboard,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  Moon,
  ReceiptText,
  Search,
  ShieldCheck,
  Sun,
  UserPlus,
  Workflow,
  X,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { ALL_TOOLS } from "@/lib/tools";
import UserAvatar from "@/components/ui/UserAvatar";

function displayPlanName(plan: { planName?: string; name?: string }): string {
  return (plan.planName || plan.name || "Free").replace(/\s*yearly$/i, "").trim() || "Free";
}

/**
 * Unified header menu. One button (the hamburger / close icon) replaces the
 * separate hamburger + account dropdown and opens a single advanced sheet
 * containing profile, plan, navigation, account actions, search and theme.
 */
export default function MoreMenu() {
  const {
    account,
    accountReady,
    plan,
    nativeApp,
    openAuth,
    signOut,
    setPaletteOpen,
    setDrawerOpen,
    theme,
    toggleTheme,
  } = useStudio();
  const pathname = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const close = () => setOpen(false);
  const planName = displayPlanName(plan);
  const paid = plan.effective === "PRO" || plan.tier !== "free";
  const isAdmin = Boolean(account && (account.role === "admin" || account.admin));

  const signIn = () => {
    close();
    if (nativeApp) openAuth();
    else window.location.href = `/login?next=${encodeURIComponent(pathname)}`;
  };

  const panel = open && mounted
    ? createPortal(
        <>
          <div className="moremenu__scrim" onClick={close} aria-hidden="true" />
          <div className="moremenu__dropdown" role="menu" aria-label="Site menu">
            <div className="moremenu__profile-card">
              <span className="moremenu__avatar">
                <UserAvatar name={account?.name} email={account?.email} id={account?.id} size={46} online={Boolean(account)} />
              </span>
              <div className="moremenu__profile-copy">
                <strong>{accountReady ? (account?.name || "Guest workspace") : "Loading…"}</strong>
                <small>
                  {account?.email || "Sign in when you add a file to use the Free plan"}
                </small>
              </div>
              <span className="moremenu__plan-chip" data-tier={plan.tier} data-paid={paid ? "true" : "false"}>
                {paid ? <Crown size={11} aria-hidden="true" /> : null}
                {planName}
              </span>
              <button type="button" className="moremenu__close" aria-label="Close menu" onClick={close}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            {!account && accountReady ? (
              <div className="moremenu__auth">
                <button type="button" className="moremenu__auth-primary" onClick={signIn}>
                  <LogIn size={15} aria-hidden="true" /> Sign in
                </button>
                {nativeApp ? (
                  <button
                    type="button"
                    className="moremenu__auth-secondary"
                    onClick={() => {
                      close();
                      openAuth();
                    }}
                  >
                    <UserPlus size={15} aria-hidden="true" /> Create free account
                  </button>
                ) : (
                  <a className="moremenu__auth-secondary" href="/register" onClick={close}>
                    <UserPlus size={15} aria-hidden="true" /> Create free account
                  </a>
                )}
              </div>
            ) : null}

            <div className="moremenu__group">
              <span className="moremenu__label">Browse</span>
              <a role="menuitem" className="moremenu__item" href="/tools" onClick={close}>
                <span className="moremenu__item-icon"><LayoutGrid size={16} aria-hidden="true" /></span>
                <span className="moremenu__item-copy">
                  <strong>All tools</strong>
                  <small>{ALL_TOOLS.length} PDF, image &amp; office tools</small>
                </span>
              </a>
              <a role="menuitem" className="moremenu__item" href="/#history" onClick={close}>
                <span className="moremenu__item-icon"><History size={16} aria-hidden="true" /></span>
                <span className="moremenu__item-copy">
                  <strong>History</strong>
                  <small>Recent files &amp; runs</small>
                </span>
              </a>
              <a role="menuitem" className="moremenu__item" href="/workflows" onClick={close}>
                <span className="moremenu__item-icon"><Workflow size={16} aria-hidden="true" /></span>
                <span className="moremenu__item-copy">
                  <strong>Workflows</strong>
                  <small>Chain multiple tools together</small>
                </span>
              </a>
              <a role="menuitem" className="moremenu__item" href="/pricing" onClick={close}>
                <span className="moremenu__item-icon"><Crown size={16} aria-hidden="true" /></span>
                <span className="moremenu__item-copy">
                  <strong>Pricing &amp; plans</strong>
                  <small>Unlock everything from ₹1999/year</small>
                </span>
              </a>
              <a role="menuitem" className="moremenu__item" href="/api-docs" onClick={close}>
                <span className="moremenu__item-icon"><Code2 size={16} aria-hidden="true" /></span>
                <span className="moremenu__item-copy">
                  <strong>API docs</strong>
                  <small>Integrate File to PDF tools</small>
                </span>
              </a>
            </div>

            {account ? (
              <div className="moremenu__group">
                <span className="moremenu__label">Your account</span>
                <a role="menuitem" className="moremenu__item" href="/dashboard" onClick={close}>
                  <span className="moremenu__item-icon"><LayoutDashboard size={16} aria-hidden="true" /></span>
                  <span className="moremenu__item-copy">
                    <strong>Dashboard</strong>
                    <small>Usage, limits &amp; profile</small>
                  </span>
                </a>
                <a role="menuitem" className="moremenu__item" href="/billing" onClick={close}>
                  <span className="moremenu__item-icon"><ReceiptText size={16} aria-hidden="true" /></span>
                  <span className="moremenu__item-copy">
                    <strong>Account &amp; billing</strong>
                    <small>{planName} plan · manage subscription</small>
                  </span>
                </a>
                <button
                  role="menuitem"
                  type="button"
                  className="moremenu__item"
                  onClick={() => {
                    close();
                    setDrawerOpen(true);
                  }}
                >
                  <span className="moremenu__item-icon"><History size={16} aria-hidden="true" /></span>
                  <span className="moremenu__item-copy">
                    <strong>Recent files</strong>
                    <small>Open the activity drawer</small>
                  </span>
                </button>
                {isAdmin ? (
                  <a role="menuitem" className="moremenu__item" href="/admin" onClick={close}>
                    <span className="moremenu__item-icon"><ShieldCheck size={16} aria-hidden="true" /></span>
                    <span className="moremenu__item-copy">
                      <strong>Admin console</strong>
                      <small>Users &amp; payments</small>
                    </span>
                  </a>
                ) : null}
                <button
                  role="menuitem"
                  type="button"
                  className="moremenu__item moremenu__item--danger"
                  onClick={() => {
                    close();
                    signOut();
                  }}
                >
                  <span className="moremenu__item-icon"><LogOut size={16} aria-hidden="true" /></span>
                  <span className="moremenu__item-copy">
                    <strong>Sign out</strong>
                    <small>End this session on this device</small>
                  </span>
                </button>
              </div>
            ) : null}

            <div className="moremenu__utilities">
              <button
                type="button"
                className="moremenu__utility"
                onClick={() => {
                  close();
                  setPaletteOpen(true);
                }}
              >
                <Search size={15} aria-hidden="true" /> Search tools
              </button>
              <button type="button" className="moremenu__utility" onClick={toggleTheme}>
                {theme === "light" ? <Moon size={15} aria-hidden="true" /> : <Sun size={15} aria-hidden="true" />}
                {theme === "light" ? "Dark mode" : "Light mode"}
              </button>
            </div>
          </div>
        </>,
        document.body,
      )
    : null;

  return (
    <div className="moremenu">
      <button
        type="button"
        className="icon-btn moremenu__trigger"
        data-open={open ? "true" : "false"}
        aria-label={open ? "Close menu" : "Open menu"}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
      </button>
      {panel}
    </div>
  );
}
