"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ShieldAlert } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { adBlockDetector, type BrowserId } from "@/lib/client/adblockDetector";

const BROWSER_NAMES: Record<BrowserId, string> = {
  chrome: "Google Chrome",
  edge: "Microsoft Edge",
  firefox: "Mozilla Firefox",
  safari: "Safari",
  opera: "Opera",
  brave: "Brave",
};

const BROWSER_TIPS: Record<BrowserId, string> = {
  chrome:
    "Click the puzzle-piece Extensions icon in the top-right, open your ad blocker's menu and choose Pause on this site (or disable it), then press Recheck below.",
  edge:
    "Open the Extensions icon (or Settings → Extensions), select your ad blocker, turn it off for this site, then press Recheck.",
  firefox:
    "Click the puzzle-piece Extensions icon, open your ad blocker's menu and choose Disable / Pause protection for this site, then press Recheck.",
  safari:
    "Open Safari → Settings → Websites → Content Blockers (or the extension's settings), turn the blocker off for Fileora, then press Recheck.",
  opera:
    "Click the Extensions (cube) icon, open your ad blocker and disable it for this page, then press Recheck.",
  brave:
    "Click the Brave Shields lion icon and lower Shields for this site, or disable the ad-block extension, then press Recheck.",
};

/**
 * Non-dismissible ad-block warning for the studio. The detector only runs for
 * server-confirmed free/guest sessions; paid/admin sessions stay disarmed and
 * this component renders nothing.
 */
export default function AdBlockGate() {
  const { accountReady, plan } = useStudio();
  const snapshot = useSyncExternalStore(
    adBlockDetector.subscribe,
    adBlockDetector.getSnapshot,
    adBlockDetector.getServerSnapshot,
  );
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; tone: "error" | "ok" | "info" } | null>(null);
  const [shake, setShake] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const recheckRef = useRef<HTMLButtonElement | null>(null);

  // Install capture-phase action guards once.
  useEffect(() => {
    adBlockDetector.installGuards();
  }, []);

  // Arm/disarm detection from server-verified entitlements.
  useEffect(() => {
    if (!accountReady) return;
    if (plan.adFree) adBlockDetector.stop();
    else adBlockDetector.start();
  }, [accountReady, plan.adFree]);

  const blocked = snapshot.blocked;

  // Scroll lock + initial focus while the gate is open.
  useEffect(() => {
    if (!blocked) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => recheckRef.current?.focus(), 60);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
    };
  }, [blocked]);

  useEffect(() => {
    if (blocked) setStatus(null);
  }, [blocked]);

  if (!blocked) return null;

  const runRecheck = async () => {
    if (busy) return;
    setBusy(true);
    setStatus({ text: "Rechecking for ad blockers…", tone: "info" });
    const stillBlocked = await adBlockDetector.recheck();
    if (stillBlocked) {
      setBusy(false);
      setStatus({
        text: "Ad blocker is still active. Disable it for this site, then try again.",
        tone: "error",
      });
      setShake(false);
      requestAnimationFrame(() => setShake(true));
      window.setTimeout(() => setShake(false), 480);
    }
    // On success the detector reloads the page, so keep the busy state.
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key !== "Tab" || !cardRef.current) return;
    const focusables = cardRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const browser = snapshot.browser;

  return (
    <div
      className="fg-overlay"
      data-access-gate="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fg-title"
      onKeyDown={onKeyDown}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <div className={`fg-card${shake ? " is-shaking" : ""}`} ref={cardRef} data-guard-card="true">
        <div className="fg-icon" aria-hidden="true">
          <ShieldAlert size={28} strokeWidth={1.9} />
        </div>
        <span className="fg-kicker">Ad blocker detected</span>
        <h2 className="fg-title" id="fg-title">
          Please turn off your ad blocker to continue
        </h2>
        <p className="fg-text">
          Fileora keeps every tool free by showing a few unobtrusive ads. Ad blockers can stop sign-in and
          file processing from working. Disable the blocker for this site, then recheck.
        </p>
        <ol className="fg-steps">
          <li>Click your ad blocker&rsquo;s icon in the browser toolbar.</li>
          <li>Choose to disable or pause it on this site (or on all sites).</li>
          <li>
            Select <strong>Recheck</strong> below. The page reloads automatically once ads are allowed.
          </li>
        </ol>
        <div className="fg-browser">
          <span className="fg-browser-label" data-guard-browser-label>
            {BROWSER_NAMES[browser]} instructions
          </span>
          <p className="fg-browser-tip" data-guard-browser-tip>
            {BROWSER_TIPS[browser]}
          </p>
        </div>
        <p
          className="fg-status"
          data-guard-status="true"
          data-tone={status?.tone ?? undefined}
          role="status"
          aria-live="assertive"
        >
          {status?.text ?? ""}
        </p>
        <div className="fg-actions">
          <button
            type="button"
            className="fg-btn"
            data-guard-recheck="true"
            ref={recheckRef}
            onClick={runRecheck}
            disabled={busy}
            aria-busy={busy}
          >
            <span data-guard-recheck-label="true">
              {busy ? "Checking…" : "I've disabled it — Recheck"}
            </span>
          </button>
        </div>
        <p className="fg-note">
          Still stuck? Whitelist <strong>filetopdf.in</strong> in your blocker, then reload. Signed-in Pro
          and admin accounts never see ads.
        </p>
      </div>
    </div>
  );
}
