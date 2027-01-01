"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { useStudio } from "@/components/providers/StudioProvider";
import { mobileFetch } from "@/lib/client/mobileAuth";
import { ADSENSE_CLIENT } from "@/lib/client/adblockDetector";

type AdConfig = {
  showAds: boolean;
  adsenseClient: string;
  slots: { home?: string; tool?: string };
  sponsor: { text?: string; link?: string; image?: string };
  paymentsEnabled?: boolean;
};

type AdSlotProps = {
  placement: "home-banner" | "native" | "tool-rail" | "processing";
  format?: "leaderboard" | "rectangle";
};

let configPromise: Promise<AdConfig | null> | null = null;
let adsenseLoaded = false;

declare global {
  interface Window {
    __fileoraAdsenseLoaded?: boolean;
  }
}

function loadConfig(): Promise<AdConfig | null> {
  if (!configPromise) {
    configPromise = mobileFetch("/api/ads", { cache: "no-store" }, { authenticated: false })
      .then((response) => (response.ok ? (response.json() as Promise<AdConfig>) : null))
      .catch(() => null);
  }
  return configPromise;
}

function loadAdsense(client: string): void {
  if (adsenseLoaded || typeof document === "undefined") return;
  // AutoAds or another slot may already have injected the exact loader. Never
  // append a second adsbygoogle.js script.
  const existing = document.querySelector<HTMLScriptElement>(
    `script[src^="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]`,
  );
  if (existing || window.__fileoraAdsenseLoaded) {
    adsenseLoaded = true;
    window.__fileoraAdsenseLoaded = true;
    return;
  }
  adsenseLoaded = true;
  window.__fileoraAdsenseLoaded = true;
  const script = document.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client || ADSENSE_CLIENT)}`;
  script.onload = () => window.dispatchEvent(new Event("fileora:adsense-load"));
  script.onerror = () => {
    adsenseLoaded = false;
    window.__fileoraAdsenseLoaded = false;
    window.dispatchEvent(new Event("fileora:adsense-error"));
    script.remove();
  };
  document.head.appendChild(script);
}

/**
 * Free-plan ad surface. Pro and admin sessions render nothing at all - no
 * markup and no third-party script - because the server tells us they are
 * ad-free and we bail out before touching the DOM.
 */
export default function AdSlot({ placement, format = "leaderboard" }: AdSlotProps) {
  const { accountReady, plan } = useStudio();
  const [config, setConfig] = useState<AdConfig | null>(null);

  const adFree = Boolean(plan.adFree);

  useEffect(() => {
    if (!accountReady || adFree) return;
    let cancelled = false;
    void loadConfig().then((value) => {
      if (!cancelled && value?.showAds) setConfig(value);
    });
    return () => {
      cancelled = true;
    };
  }, [accountReady, adFree]);

  const slotId =
    placement === "home-banner" || placement === "native" ? config?.slots.home : config?.slots.tool;
  const adsenseClient = config?.adsenseClient || ADSENSE_CLIENT;
  const useAdsense = Boolean(adsenseClient && slotId);

  useEffect(() => {
    if (!config || !useAdsense) return;
    loadAdsense(adsenseClient);
    try {
      const adsbygoogle = (window as unknown as { adsbygoogle?: unknown[] }).adsbygoogle ?? [];
      adsbygoogle.push({});
      (window as unknown as { adsbygoogle?: unknown[] }).adsbygoogle = adsbygoogle;
    } catch {
      /* the unit will retry on the next placement */
    }
  }, [config, useAdsense, adsenseClient]);

  // Zero-DOM rule: never render for Pro/Admin, and never before we know.
  if (!accountReady || adFree || !config) return null;

  const sponsorText = config.sponsor.text || "File to PDF Pro · bigger files, priority lane, no ads";
  const sponsorHref = config.sponsor.link || "/pricing";

  return (
    <aside className={`ad-slot ad-slot--${placement}`} data-ad-placement={placement} aria-label="Sponsored">
      <span className="ad-slot__label">Sponsored</span>
      {useAdsense ? (
        <ins
          className="adsbygoogle ad-slot__unit"
          style={{ display: "block" }}
          data-ad-client={adsenseClient}
          data-ad-slot={slotId}
          data-ad-format={format === "rectangle" ? "rectangle" : "auto"}
          data-full-width-responsive="true"
        />
      ) : (
        <a className="ad-slot__house" href={sponsorHref}>
          {config.sponsor.image ? <img src={config.sponsor.image} alt="" loading="lazy" /> : null}
          <span className="ad-slot__house-copy">
            <strong>{sponsorText}</strong>
            <span>Batch 50 files, 250 MB each, priority processing and zero ads.</span>
          </span>
          <span className="ad-slot__house-cta" aria-hidden="true">
            <Sparkles size={13} /> Explore <ArrowRight size={13} />
          </span>
        </a>
      )}
      <a className="ad-slot__upgrade" href="/pricing">
        Tired of ads? Upgrade to Pro for an ad-free workspace.
      </a>
    </aside>
  );
}
