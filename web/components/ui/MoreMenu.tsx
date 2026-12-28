"use client";

import { useEffect, useRef, useState } from "react";
import { MoreHorizontal, X } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";

/**
 * MoreMenu - a kebab (⋮) menu for the mobile header.
 * Opens a dropdown with advanced options: sign in / create account,
 * dashboard, account & billing, sign out, theme toggle, pricing, all tools.
 */
export default function MoreMenu({ onClose }: { onClose?: () => void }) {
  const studio = useStudio();
  const { account, accountReady, nativeApp, openAuth, signOut, theme, toggleTheme } = studio;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  return (
    <div className="moremenu" ref={ref}>
      <button
        type="button"
        className="icon-btn moremenu__trigger"
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreHorizontal size={18} aria-hidden="true" />
      </button>

      {open ? (
        <div className="moremenu__dropdown" role="menu">
          <div className="moremenu__header">
            <strong>
              {account && account.name ? account.name : accountReady ? "Account" : "Guest workspace"}
            </strong>
            <button type="button" className="moremenu__close" aria-label="Close" onClick={() => setOpen(false)}>
              <X size={14} aria-hidden="true" />
            </button>
          </div>

          {account && account.name ? (
            <>
              <a role="menuitem" className="moremenu__item" href="/dashboard" onClick={() => { setOpen(false); onClose?.(); }}>
                Dashboard
              </a>
              <a role="menuitem" className="moremenu__item" href="/billing" onClick={() => { setOpen(false); onClose?.(); }}>
                Account &amp; billing
              </a>
              <button
                role="menuitem"
                className="moremenu__item"
                onClick={() => { setOpen(false); onClose?.(); signOut(); }}
              >
                Sign out
              </button>
            </>
          ) : accountReady ? null : (
            <>
              {nativeApp ? (
                <button
                  role="menuitem"
                  className="moremenu__item"
                  onClick={() => { setOpen(false); onClose?.(); openAuth(); }}
                >
                  Sign in
                </button>
              ) : (
                <a
                  role="menuitem"
                  className="moremenu__item"
                  href="/login?next=%2F"
                  onClick={() => { setOpen(false); onClose?.(); }}
                >
                  Sign in to Fileora
                </a>
              )}
              <a
                role="menuitem"
                className="moremenu__item"
                href="/register"
                onClick={() => { setOpen(false); onClose?.(); }}
              >
                Create free account
              </a>
            </>
          )}

          <button
            role="menuitem"
            className="moremenu__item"
            onClick={() => { setOpen(false); onClose?.(); toggleTheme(); }}
          >
            {theme === "light" ? "Dark mode" : "Light mode"}
          </button>
          <a role="menuitem" className="moremenu__item" href="/pricing" onClick={() => { setOpen(false); onClose?.(); }}>
            Pricing
          </a>
          <a role="menuitem" className="moremenu__item" href="/tools" onClick={() => { setOpen(false); onClose?.(); }}>
            All tools
          </a>
        </div>
      ) : null}
    </div>
  );
}
