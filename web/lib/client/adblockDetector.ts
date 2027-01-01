"use client";

/**
 * Advanced ad-block detection for the Next.js studio.
 *
 * This is the React/TypeScript counterpart of the vanilla
 * `fileora/static/js/fileora-guard.js` used by Jinja pages. It combines
 * cosmetic bait elements, the real AdSense loader's network result,
 * same-origin/Google reachability controls and DOM mutation monitoring.
 *
 * The detector only runs for server-confirmed free/guest sessions. Paid,
 * admin and otherwise ad-free sessions call `stop()` and never create bait,
 * network probes or ad requests.
 */

export const ADSENSE_CLIENT = "ca-pub-9399625968173273";
export const ADSENSE_SRC = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;

export type GuardStatus = "idle" | "checking" | "clear" | "blocked";
export type BrowserId = "chrome" | "edge" | "firefox" | "safari" | "opera" | "brave";

export type GuardSnapshot = {
  status: GuardStatus;
  active: boolean;
  blocked: boolean;
  reasons: readonly string[];
  browser: BrowserId;
};

const IDLE_SNAPSHOT: GuardSnapshot = {
  status: "idle",
  active: false,
  blocked: false,
  reasons: [],
  browser: "chrome",
};

const HEALTH_URL = "/health";
const GOOGLE_PROBE_URL = "https://www.google.com/generate_204";
const ADSENSE_HOST = "pagead2.googlesyndication.com";

const BAIT_CLASSES = [
  "ad", "ads", "adsbox", "adsbygoogle", "ad-banner", "ad-container", "ad-slot",
  "ad-unit", "ad-wrapper", "ad-placeholder", "adzone", "ad-zone", "advert",
  "advertisement", "advertisement-banner", "google-ad", "google_ads",
  "google_ads_iframe", "sponsored", "textads", "text-ad", "banner-ad",
  "banner_ads", "pub_300x250", "pub_728x90", "ad-middle", "ad-header",
  "ad-footer", "ad-sidebar", "dfp-ad", "gpt-ad", "doubleclick", "adsense",
  "adthrive", "carbonads", "adsterra",
];

const BAIT_IDS = [
  "ad", "ads", "adsense", "advert", "advertisement", "banner_ad", "ad-banner",
  "google_ads_iframe_1", "div-gpt-ad-1", "ad-slot", "ad-container", "adsbox",
  "sponsored-ad", "top-ad", "side-ad",
];

function detectBrowser(): BrowserId {
  if (typeof navigator === "undefined") return "chrome";
  const ua = navigator.userAgent || "";
  if (/Edg\//.test(ua)) return "edge";
  if (/OPR\/|Opera/.test(ua)) return "opera";
  if (typeof (navigator as Navigator & { brave?: unknown }).brave === "object" || /Brave\//.test(ua)) {
    return "brave";
  }
  if (/Firefox\//.test(ua)) return "firefox";
  if (/CriOS\//.test(ua) || /Chrome\//.test(ua) || /Chromium\//.test(ua)) return "chrome";
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return "safari";
  return "chrome";
}

type BaitState = { root: HTMLDivElement | null; nodes: HTMLElement[] };

class AdBlockDetector {
  private snapshot: GuardSnapshot = { ...IDLE_SNAPSHOT, browser: detectBrowser() };
  private listeners = new Set<() => void>();
  private started = false;
  private guardsInstalled = false;
  private evaluateTimer: number | null = null;
  private intervals = new Set<number>();
  private scriptPollTimer: number | null = null;
  private scriptObserver: MutationObserver | null = null;
  private bait: BaitState = { root: null, nodes: [] };
  private adsenseState: "pending" | "loaded" | "error" | "absent" = "pending";
  private controlOk: boolean | null = null;
  private googleOk: boolean | null = null;
  private adDomainOk: boolean | null = null;

  /* ------------------------------------------------------------ store plumbing */

  subscribe = (callback: () => void): (() => void) => {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  };

  getSnapshot = (): GuardSnapshot => this.snapshot;

  getServerSnapshot = (): GuardSnapshot => IDLE_SNAPSHOT;

  private publish(patch: Partial<GuardSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  /* ------------------------------------------------------------------ lifecycle */

  /** Begin detection for a free/guest session. Safe to call repeatedly. */
  start = (): void => {
    if (typeof window === "undefined" || this.started) return;
    this.started = true;
    this.publish({ active: true, status: "checking", browser: detectBrowser() });

    this.attachAdScript();
    this.buildBait();
    this.setupObserver();
    this.evaluate("start");
    window.setTimeout(() => this.evaluate("t+120"), 120);
    window.setTimeout(() => this.evaluate("t+500"), 500);
    window.setTimeout(() => this.evaluate("t+1400"), 1400);
    window.setTimeout(() => {
      if (!this.evaluate("t+2800")) this.markClear();
    }, 2800);

    let ticks = 0;
    const fastTimer = window.setInterval(() => {
      if (this.snapshot.blocked) return;
      ticks += 1;
      this.evaluate("interval");
      if (ticks >= 8) {
        window.clearInterval(fastTimer);
        this.intervals.delete(fastTimer);
      }
    }, 4000);
    this.intervals.add(fastTimer);
    const slowTimer = window.setInterval(() => {
      if (!this.snapshot.blocked) this.evaluate("slow-interval");
    }, 30000);
    this.intervals.add(slowTimer);

    document.addEventListener("visibilitychange", this.handleVisibility);
    window.addEventListener("focus", this.handleFocus);

    void this.probeControl().then(() => this.evaluate("control"));
    void this.probeGoogle().then(() => this.evaluate("google-control"));
  };

  /** Fully disarm for paid/admin sessions: no probes, bait or gate. */
  stop = (): void => {
    if (typeof window === "undefined") return;
    this.started = false;
    this.removeBait();
    this.intervals.forEach((id) => window.clearInterval(id));
    this.intervals.clear();
    if (this.scriptPollTimer !== null) {
      window.clearInterval(this.scriptPollTimer);
      this.scriptPollTimer = null;
    }
    if (this.evaluateTimer !== null) {
      window.clearTimeout(this.evaluateTimer);
      this.evaluateTimer = null;
    }
    if (this.scriptObserver) {
      this.scriptObserver.disconnect();
      this.scriptObserver = null;
    }
    document.removeEventListener("visibilitychange", this.handleVisibility);
    window.removeEventListener("focus", this.handleFocus);
    window.removeEventListener("fileora:adsense-load", this.handleAdLoad);
    window.removeEventListener("fileora:adsense-error", this.handleAdError);
    this.adsenseState = "pending";
    this.controlOk = null;
    this.googleOk = null;
    this.adDomainOk = null;
    this.publish({ ...IDLE_SNAPSHOT, browser: detectBrowser() });
  };

  private handleVisibility = (): void => {
    if (document.visibilityState === "visible") this.scheduleEvaluate(60);
  };

  private handleFocus = (): void => {
    this.scheduleEvaluate(60);
  };

  private handleAdLoad = (): void => {
    this.adsenseState = "loaded";
    this.evaluate("adsense-load-event");
  };

  private handleAdError = (): void => {
    this.adsenseState = "error";
    this.evaluate("adsense-error-event");
  };

  /* ------------------------------------------------------------------ bait DOM */

  private removeBait(): void {
    if (this.bait.root?.parentNode) this.bait.root.parentNode.removeChild(this.bait.root);
    this.bait = { root: null, nodes: [] };
  }

  private buildBait(): void {
    if (typeof document === "undefined" || !document.body) return;
    this.removeBait();
    const root = document.createElement("div");
    root.id = "fg-bait";
    root.setAttribute("aria-hidden", "true");
    root.style.cssText =
      "position:absolute!important;left:-10000px!important;top:-10000px!important;" +
      "width:1px!important;height:1px!important;overflow:hidden!important;pointer-events:none!important;";

    const add = (token: string, asId: boolean): void => {
      const node = document.createElement("div");
      if (asId) node.id = token;
      else node.className = token;
      node.setAttribute("data-fg-bait", asId ? "id" : "class");
      node.style.width = "300px";
      node.style.height = "250px";
      root.appendChild(node);
      this.bait.nodes.push(node);
    };

    BAIT_CLASSES.forEach((token) => add(token, false));
    BAIT_IDS.forEach((token) => add(token, true));
    document.body.appendChild(root);
    this.bait.root = root;
  }

  private measureBait(): { uninitialized: boolean; removed: boolean; hidden: number; total: number } {
    // An unbuilt bait root is "not measured yet", not "removed by a blocker".
    if (!this.bait.root) {
      return { uninitialized: true, removed: false, hidden: 0, total: this.bait.nodes.length };
    }
    if (!document.body?.contains(this.bait.root)) {
      return { uninitialized: false, removed: true, hidden: this.bait.nodes.length, total: this.bait.nodes.length };
    }
    let hidden = 0;
    for (const node of this.bait.nodes) {
      if (!document.body.contains(node)) {
        hidden += 1;
        continue;
      }
      const style = window.getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse" ||
        style.opacity === "0" ||
        node.offsetHeight === 0 ||
        node.offsetWidth === 0 ||
        rect.height === 0 ||
        rect.width === 0
      ) {
        hidden += 1;
      }
    }
    return { uninitialized: false, removed: false, hidden, total: this.bait.nodes.length };
  }

  private baitBlocked(result?: { uninitialized?: boolean; removed: boolean; hidden: number }): boolean {
    const measure = result ?? this.measureBait();
    if (measure.uninitialized) return false;
    return measure.removed || measure.hidden >= 2;
  }

  /* ------------------------------------------------------------- ad script watch */

  private trackScript(script: HTMLScriptElement): void {
    if (script.dataset.fgTracked === "1") return;
    script.dataset.fgTracked = "1";
    script.addEventListener("load", () => {
      this.adsenseState = "loaded";
      this.evaluate("adsense-load");
    });
    script.addEventListener("error", () => {
      this.adsenseState = "error";
      this.evaluate("adsense-error");
    });
    window.setTimeout(() => {
      const adsbygoogle = (window as unknown as { adsbygoogle?: { loaded?: boolean } }).adsbygoogle;
      if (adsbygoogle?.loaded) this.adsenseState = "loaded";
    }, 1200);
  }

  private attachAdScript(): void {
    if (typeof document === "undefined") return;
    window.addEventListener("fileora:adsense-load", this.handleAdLoad);
    window.addEventListener("fileora:adsense-error", this.handleAdError);

    const find = (): HTMLScriptElement | null =>
      document.querySelector<HTMLScriptElement>(
        `script[src*="${ADSENSE_HOST}/pagead/js/adsbygoogle.js"]`,
      );

    const existing = find();
    if (existing) this.trackScript(existing);

    this.scriptObserver = new MutationObserver(() => {
      const script = find();
      if (script) {
        this.trackScript(script);
        this.scriptObserver?.disconnect();
        this.scriptObserver = null;
      }
    });
    this.scriptObserver.observe(document.documentElement, { childList: true, subtree: true });

    // Fallback polling in case the observer is disconnected by a blocker.
    let attempts = 0;
    this.scriptPollTimer = window.setInterval(() => {
      attempts += 1;
      const script = find();
      if (script) {
        this.trackScript(script);
        if (this.scriptPollTimer !== null) window.clearInterval(this.scriptPollTimer);
        this.scriptPollTimer = null;
      } else if (attempts > 20) {
        if (this.scriptPollTimer !== null) window.clearInterval(this.scriptPollTimer);
        this.scriptPollTimer = null;
      }
    }, 500);
  }

  /* --------------------------------------------------------------- network probes */

  private fetchResolves(url: string, init: RequestInit, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const controller = new AbortController();
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        controller.abort();
        resolve(false);
      }, timeoutMs);
      fetch(url, { ...init, signal: controller.signal })
        .then(() => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(true); // any response, including opaque no-cors, means reachable
        })
        .catch(() => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(false);
        });
    });
  }

  private probeControl(): Promise<boolean> {
    return this.fetchResolves(
      HEALTH_URL,
      { method: "GET", credentials: "same-origin", cache: "no-store" },
      6000,
    ).then((reachable) => {
      this.controlOk = reachable;
      return reachable;
    });
  }

  private probeGoogle(): Promise<boolean> {
    return this.fetchResolves(
      GOOGLE_PROBE_URL,
      { method: "GET", mode: "no-cors", credentials: "omit", cache: "no-store" },
      6000,
    ).then((reachable) => {
      this.googleOk = reachable;
      return reachable;
    });
  }

  private probeAdDomain(): Promise<boolean> {
    return this.fetchResolves(
      ADSENSE_SRC,
      { method: "GET", mode: "no-cors", credentials: "omit", cache: "no-store" },
      7000,
    ).then((reachable) => {
      this.adDomainOk = reachable;
      return reachable;
    });
  }

  private networkBlocked(): boolean {
    if (this.adsenseState === "error" && this.controlOk === true && this.googleOk === true) {
      return true;
    }
    if (this.adDomainOk === false && this.controlOk === true) return true;
    return false;
  }

  /* ------------------------------------------------------------------ evaluation */

  private block(reasons: string[]): void {
    const merged = Array.from(new Set([...this.snapshot.reasons, ...reasons]));
    const wasBlocked = this.snapshot.blocked;
    this.publish({ status: "blocked", blocked: true, active: true, reasons: merged });
    if (!wasBlocked) {
      try {
        window.dispatchEvent(new CustomEvent("fileora:adblock-blocked", { detail: { reasons: merged } }));
      } catch {
        /* ignore */
      }
    }
  }

  private markClear(): void {
    if (this.snapshot.blocked || this.snapshot.status === "clear") return;
    this.publish({ status: "clear" });
    try {
      window.dispatchEvent(new CustomEvent("fileora:adblock-clear"));
    } catch {
      /* ignore */
    }
  }

  /** Run one detection pass. Returns true when a blocker is detected. */
  evaluate = (trigger?: string): boolean => {
    if (typeof window === "undefined" || !this.snapshot.active) return false;
    if (this.snapshot.blocked) return true;

    const baitResult = this.measureBait();
    if (this.baitBlocked(baitResult)) {
      this.block([`cosmetic:${baitResult.hidden}/${baitResult.total}${trigger ? `:${trigger}` : ""}`]);
      return true;
    }
    if (this.networkBlocked()) {
      this.block([`network:adsense-unreachable${trigger ? `:${trigger}` : ""}`]);
      return true;
    }
    return false;
  };

  private scheduleEvaluate(delay: number): void {
    if (this.evaluateTimer !== null) window.clearTimeout(this.evaluateTimer);
    this.evaluateTimer = window.setTimeout(() => {
      this.evaluateTimer = null;
      this.evaluate("scheduled");
    }, delay);
  }

  private setupObserver(): void {
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => {
      if (this.snapshot.blocked) return;
      this.scheduleEvaluate(180);
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "id"],
    });
  }

  /* --------------------------------------------------------- async action gate */

  /** Resolve true when the session may proceed; false when blocked. */
  ensureAllowed = (): Promise<boolean> => {
    if (typeof window === "undefined") return Promise.resolve(true);
    if (!this.snapshot.active) return Promise.resolve(true);
    this.start();
    if (this.snapshot.blocked) return Promise.resolve(false);
    if (this.snapshot.status === "clear") return Promise.resolve(true);

    return new Promise((resolve) => {
      const began = Date.now();
      const timer = window.setInterval(() => {
        if (this.snapshot.blocked) {
          window.clearInterval(timer);
          resolve(false);
        } else if (this.snapshot.status === "clear" || Date.now() - began > 4500) {
          window.clearInterval(timer);
          this.evaluate("ensure-timeout");
          resolve(!this.snapshot.blocked);
        }
      }, 120);
    });
  };

  /** Force a fresh check after the user disables their blocker. */
  recheck = async (): Promise<boolean> => {
    if (typeof window === "undefined") return false;
    this.buildBait();
    this.controlOk = null;
    this.googleOk = null;
    this.adDomainOk = null;

    await new Promise((resolve) => window.setTimeout(resolve, 500));
    const baitResult = this.measureBait();
    if (this.baitBlocked(baitResult)) {
      this.block([`recheck-cosmetic:${baitResult.hidden}`]);
      return true;
    }

    const [adReachable, controlReachable] = await Promise.all([
      this.probeAdDomain(),
      this.probeControl(),
      this.probeGoogle(),
    ]).then(([ad, control]) => [ad, control] as const);

    if (!adReachable && controlReachable) {
      this.block(["recheck-network"]);
      return true;
    }

    // Clear: reload so Auto Ads and all studio state restart cleanly.
    this.publish({ status: "clear", blocked: false, reasons: [] });
    window.setTimeout(() => window.location.reload(), 700);
    return false;
  };

  /* ------------------------------------------------------- global action guards */

  private isGateNode(node: EventTarget | null): boolean {
    return node instanceof Element && Boolean(node.closest("[data-access-gate]"));
  }

  private authHref(href: string | null): boolean {
    if (!href) return false;
    if (/^(javascript:|mailto:|tel:|#)/i.test(href)) return false;
    try {
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return false;
      return /^\/(login|register|auth\/google|forgot-password|forgot-password\/verify)(\/|$)/.test(
        url.pathname,
      );
    } catch {
      return /^\/(login|register|auth\/google|forgot-password)/.test(href);
    }
  }

  private protectedForm(form: EventTarget | null): boolean {
    if (!(form instanceof HTMLFormElement)) return false;
    if (form.hasAttribute("data-adblock-protect")) return true;
    const action = form.getAttribute("action") || "";
    if (/\/(login|register|forgot-password|forgot-password\/verify|reset-password|auth\/google)(\/|\?|$)/i.test(action)) {
      return true;
    }
    if (/\/api\/jobs(\/|\?|$)/i.test(action)) return true;
    if (form.closest("[data-workspace]")) return true;
    return false;
  }

  private protectedSurface(node: EventTarget | null): Element | null {
    if (!(node instanceof Element)) return null;
    return (
      node.closest("[data-adblock-guard]") ||
      node.closest("[data-adblock-protect]") ||
      node.closest("[data-workspace]") ||
      (node.closest("form") && this.protectedForm(node.closest("form")) ? node.closest("form") : null)
    );
  }

  private handleSubmit = (event: SubmitEvent): void => {
    if (!this.snapshot.active || !this.snapshot.blocked) return;
    if (!this.protectedForm(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };

  private handleClick = (event: MouseEvent): void => {
    if (!this.snapshot.active || !this.snapshot.blocked) return;
    if (this.isGateNode(event.target)) return;
    const target = event.target;
    if (!(target instanceof Element)) return;

    const anchor = target.closest("a[href]");
    if (anchor && this.authHref(anchor.getAttribute("href"))) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      return;
    }

    const control = target.closest(
      'button, [role="button"], input[type="submit"], input[type="button"], label, [data-upload-zone], [data-start], [data-retry], a.btn',
    );
    if (control && this.protectedSurface(control)) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    }
  };

  private handleKeydown = (event: KeyboardEvent): void => {
    if (!this.snapshot.active || !this.snapshot.blocked) return;
    if (event.key !== "Enter" && event.key !== " " && event.key !== "Spacebar") return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const control = target.closest(
      "[data-upload-zone], [data-start], [data-retry], [role='button'], button",
    );
    if (control && this.protectedSurface(control)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  private handleChange = (event: Event): void => {
    if (!this.snapshot.active || !this.snapshot.blocked) return;
    const input = event.target;
    if (input instanceof HTMLInputElement && input.type === "file" && this.protectedSurface(input)) {
      try {
        input.value = "";
      } catch {
        /* ignore */
      }
      event.preventDefault();
      event.stopPropagation();
    }
  };

  /** Install capture-phase document guards once for the SPA lifetime. */
  installGuards = (): void => {
    if (this.guardsInstalled || typeof document === "undefined") return;
    this.guardsInstalled = true;
    document.addEventListener("submit", this.handleSubmit, true);
    document.addEventListener("click", this.handleClick, true);
    document.addEventListener("keydown", this.handleKeydown, true);
    document.addEventListener("change", this.handleChange, true);
  };
}

export const adBlockDetector = new AdBlockDetector();
