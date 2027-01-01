"use client";

import { useEffect } from "react";
import { useStudio } from "@/components/providers/StudioProvider";

const ADSENSE_CLIENT = "ca-pub-9399625968173273";
const ADSENSE_SRC = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
const RELOAD_GUARD = "fileora-adsense-paid-reload";

declare global {
  interface Window {
    __fileoraAdsenseLoaded?: boolean;
  }
}

function adsScriptPresent(): boolean {
  if (typeof window === "undefined") return false;
  if (window.__fileoraAdsenseLoaded) return true;
  return !!document.querySelector<HTMLScriptElement>(`script[src^="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]`);
}

export default function AutoAds() {
  const { accountReady, plan } = useStudio();

  useEffect(() => {
    // Do not act until server-verified session/entitlements are known.
    if (!accountReady) return;
    if (typeof window === "undefined") return;

    if (plan.adFree) {
      // Paid/ad-free (active Starter/Plus/Pro/admin): never initialize ads.
      // If Auto ads were already loaded in this SPA session (e.g. visitor/Free
      // then logged into a paid account), do one safe full reload so the page
      // restarts clean without the AdSense script. Do not remove Google scripts.
      if (adsScriptPresent()) {
        try {
          if (window.sessionStorage.getItem(RELOAD_GUARD) !== "1") {
            window.sessionStorage.setItem(RELOAD_GUARD, "1");
            window.location.reload();
          }
        } catch {
          // If storage is unavailable, avoid a reload loop; do not load ads.
        }
      } else {
        try {
          window.sessionStorage.removeItem(RELOAD_GUARD);
        } catch {
          /* ignore */
        }
      }
      return;
    }

    // Free/logged-out/expired (server-confirmed): allow one-time Auto ads load.
    try {
      window.sessionStorage.removeItem(RELOAD_GUARD);
    } catch {
      /* ignore */
    }

    if (window.__fileoraAdsenseLoaded) return;

    let cancelled = false;
    let idleId: number | undefined;
    let fallbackTimer: number | undefined;
    let loadTimer: number | undefined;

    const inject = () => {
      if (cancelled || window.__fileoraAdsenseLoaded) return;
      const existing = document.querySelector<HTMLScriptElement>(
        `script[src^="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]`,
      );
      if (existing) {
        window.__fileoraAdsenseLoaded = true;
        // The detector may be waiting on loader events; re-emit for a script
        // that was injected by another surface (e.g. an AdSlot).
        existing.dispatchEvent(new Event("load"));
        return;
      }

      const script = document.createElement("script");
      script.async = true;
      script.src = ADSENSE_SRC;
      script.crossOrigin = "anonymous";
      script.onload = () => {
        window.dispatchEvent(new Event("fileora:adsense-load"));
      };
      script.onerror = () => {
        // Allow a future retry if the script fails to load. The ad-block
        // detector uses this failure as one of its network signals.
        window.__fileoraAdsenseLoaded = false;
        window.dispatchEvent(new Event("fileora:adsense-error"));
        script.remove();
      };
      document.head.appendChild(script);
      window.__fileoraAdsenseLoaded = true;
    };

    /* Load AdSense after the page is interactive and the main thread is idle.
       Injecting it during hydration made first paint and clicks feel sluggish
       on desktop; ads still load a moment later for free visitors. */
    const schedule = () => {
      if (cancelled) return;
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof win.requestIdleCallback === "function") {
        idleId = win.requestIdleCallback(() => inject(), { timeout: 2600 });
      } else {
        fallbackTimer = window.setTimeout(inject, 1800);
      }
    };

    if (document.readyState === "complete") {
      loadTimer = window.setTimeout(schedule, 350);
    } else {
      window.addEventListener("load", schedule, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", schedule);
      if (loadTimer) window.clearTimeout(loadTimer);
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      const win = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idleId !== undefined && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleId);
      }
    };
  }, [accountReady, plan.adFree]);

  return null;
}

