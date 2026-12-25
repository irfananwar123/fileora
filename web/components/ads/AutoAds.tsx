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
  return !!document.querySelector<HTMLScriptElement>(`script[data-fileora-adsense="auto"]`);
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
    const existing = document.querySelector<HTMLScriptElement>(
      `script[data-fileora-adsense="auto"][src="${ADSENSE_SRC}"]`,
    );
    if (existing) {
      window.__fileoraAdsenseLoaded = true;
      return;
    }

    const script = document.createElement("script");
    script.async = true;
    script.src = ADSENSE_SRC;
    script.crossOrigin = "anonymous";
    script.dataset.fileoraAdsense = "auto";
    script.onerror = () => {
      // Allow a future retry if the script fails to load.
      window.__fileoraAdsenseLoaded = false;
      script.remove();
    };
    document.head.appendChild(script);
    window.__fileoraAdsenseLoaded = true;
  }, [accountReady, plan.adFree]);

  return null;
}

