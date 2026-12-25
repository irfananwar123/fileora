"use client";

import { useEffect } from "react";
import { useStudio } from "@/components/providers/StudioProvider";

const ADSENSE_CLIENT = "ca-pub-9399625968173273";
const ADSENSE_SRC = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;

declare global {
  interface Window {
    __fileoraAdsenseLoaded?: boolean;
  }
}

export default function AutoAds() {
  const { accountReady, plan } = useStudio();

  useEffect(() => {
    // Do not load ads until the server-verified session/entitlements are known.
    // This prevents briefly showing ads to active paid subscribers.
    if (!accountReady) return;
    if (plan.adFree) return;
    if (typeof window === "undefined") return;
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
