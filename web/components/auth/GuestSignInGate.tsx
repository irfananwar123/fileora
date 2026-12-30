"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  ArrowRight,
  Check,
  FileText,
  ShieldCheck,
  Sparkles,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { stashPendingFiles } from "@/lib/client/fileStore";

/**
 * Advanced post-upload sign-in gate for guests.
 *
 * Guests can browse every tool and open any workspace without an upfront
 * wall. The moment they choose, drop or sample a file, we stash the selection
 * and show this gate. Signing in returns to the same tool and restores the
 * file so the Free plan run continues where it left off.
 */
export default function GuestSignInGate() {
  const { signInGate, closeSignInGate, nativeApp, openAuth } = useStudio();
  const pathname = usePathname() || "/";
  const open = Boolean(signInGate);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSignInGate();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, closeSignInGate]);

  /* If the guest navigates away while the gate is open, close it and drop the
     saved selection so it cannot leak into a different tool. */
  useEffect(() => {
    if (!signInGate) return;
    const expected = `/${signInGate.toolId}`;
    if (pathname !== expected && pathname !== `${expected}/`) closeSignInGate();
  }, [pathname, signInGate, closeSignInGate]);

  if (!signInGate) return null;

  const { files, fileNames, toolName, toolId } = signInGate;
  const next = `/${toolId}`;
  const loginHref = `/login?next=${encodeURIComponent(next)}&gate=upload`;
  const registerHref = `/register?next=${encodeURIComponent(next)}&gate=upload`;
  const keepFiles = () => stashPendingFiles(files);
  const continueNative = () => {
    keepFiles();
    openAuth();
  };
  const fileCount = fileNames.length;
  const primaryName = fileNames[0] || "Selected file";
  const extraCount = Math.max(0, fileCount - 1);

  return (
    <div
      className="gate-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-gate-title"
      data-guest-gate="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeSignInGate();
      }}
    >
      <div className="gate-modal">
        <div className="gate-modal__visual">
          <div className="gate-modal__orb" aria-hidden="true" />
          <div className="gate-modal__visual-top">
            <span className="gate-modal__badge">
              <Sparkles size={12} aria-hidden="true" />
              <span>Free plan included</span>
            </span>
            <button
              type="button"
              className="gate-modal__close gate-modal__close--visual"
              aria-label="Close sign-in prompt"
              onClick={closeSignInGate}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="gate-modal__visual-copy">
            <span className="gate-modal__eyebrow">One quick step</span>
            <h2 id="guest-gate-title">Sign in to continue.</h2>
            <p>
              <strong>{toolName}</strong> uploads your file to our server for processing, so it needs a free account.
              We saved your selection and will bring you right back to this tool.
            </p>
          </div>

          <div className="gate-modal__filecard">
            <span className="gate-modal__filecard-icon" aria-hidden="true">
              <FileText size={18} />
            </span>
            <span className="gate-modal__filecard-copy">
              <strong>{primaryName}</strong>
              <small>
                {extraCount > 0 ? `+${extraCount} more file${extraCount === 1 ? "" : "s"} · ` : ""}
                {toolName}
              </small>
            </span>
            <span className="gate-modal__filecard-status">
              <Check size={12} aria-hidden="true" /> Ready
            </span>
          </div>

          <ul className="gate-modal__perks">
            <li>
              <Zap size={14} aria-hidden="true" /> Free plan — no card required
            </li>
            <li>
              <ShieldCheck size={14} aria-hidden="true" /> Uploads to server · deleted automatically after 24 hours
            </li>
            <li>
              <Check size={14} aria-hidden="true" /> Your selected file is preserved for this run
            </li>
          </ul>
        </div>

        <div className="gate-modal__panel">
          <button
            type="button"
            className="gate-modal__close gate-modal__close--panel"
            aria-label="Close sign-in prompt"
            onClick={closeSignInGate}
          >
            <X size={16} aria-hidden="true" />
          </button>

          <span className="gate-modal__panel-kicker">Guest workspace</span>
          <h3>Sign in to use the Free plan</h3>
          <p>
            Create your free account or sign in to run {toolName}. The Free plan includes everyday PDF tools, files up
            to 15 MB, 25 pages and 3 tasks a day.
          </p>

          <div className="gate-modal__actions">
            {nativeApp ? (
              <>
                <button type="button" className="gate-btn gate-btn--primary" onClick={continueNative}>
                  <span>Sign in &amp; continue</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
                <button type="button" className="gate-btn gate-btn--ghost" onClick={continueNative}>
                  <UserPlus size={15} aria-hidden="true" />
                  <span>Create free account</span>
                </button>
              </>
            ) : (
              <>
                <a href={loginHref} className="gate-btn gate-btn--primary" onClick={keepFiles}>
                  <span>Sign in &amp; continue</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </a>
                <a href={registerHref} className="gate-btn gate-btn--ghost" onClick={keepFiles}>
                  <UserPlus size={15} aria-hidden="true" />
                  <span>Create free account</span>
                </a>
              </>
            )}
          </div>

          <button type="button" className="gate-modal__dismiss" onClick={closeSignInGate}>
            Not now — keep browsing tools
          </button>

          <p className="gate-modal__fine">
            No card required. Your selection is only used to continue this tool after sign-in.
          </p>
        </div>
      </div>
    </div>
  );
}
