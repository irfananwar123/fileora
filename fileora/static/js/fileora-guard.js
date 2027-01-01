/*!
 * Fileora access guard — advanced ad-block detection + action gate.
 *
 * Loaded only on server-confirmed free/guest pages. Paid/ad-free sessions do
 * not render this script or any ad probe. The guard combines several
 * independent signals (cosmetic bait, the real AdSense loader's network
 * result, same-origin + Google reachability controls and DOM mutation
 * monitoring) and blocks sign-in/tool actions until the blocker is disabled.
 *
 * Public API: window.FileoraGuard / window.FileoraAds
 *   .blocked, .status, .reasons, .detect(), .recheck(), .ensure(), .show()
 */
(function () {
  "use strict";

  var DEFAULT_CLIENT = "ca-pub-9399625968173273";
  var ADSENSE_HOST = "pagead2.googlesyndication.com";
  var HEALTH_URL = "/health";
  var GOOGLE_PROBE_URL = "https://www.google.com/generate_204";

  /* ------------------------------------------------------------------ config */

  function readConfig() {
    var el = document.getElementById("fileora-ad-config");
    if (el) {
      try {
        var parsed = JSON.parse(el.textContent || "{}");
        if (parsed && typeof parsed === "object") return parsed;
      } catch (error) {
        /* fall through to meta tags */
      }
    }
    var meta = document.querySelector('meta[name="fileora-show-ads"]');
    if (meta && meta.getAttribute("content") === "1") {
      var clientMeta = document.querySelector('meta[name="fileora-adsense-client"]');
      return {
        showAds: true,
        adFree: false,
        client: clientMeta ? clientMeta.getAttribute("content") || DEFAULT_CLIENT : DEFAULT_CLIENT
      };
    }
    return null;
  }

  var CONFIG = readConfig() || {};
  var ENABLED = CONFIG.showAds !== false && CONFIG.adFree !== true;
  var CLIENT = CONFIG.client || DEFAULT_CLIENT;
  var ADSENSE_URL =
    "https://" + ADSENSE_HOST + "/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(CLIENT);

  /* ------------------------------------------------------------- public state */

  var state = {
    status: ENABLED ? "checking" : "clear", // checking | clear | blocked
    blocked: false,
    reasons: [],
    browser: "chrome"
  };

  var detection = {
    started: false,
    adsenseState: "pending", // pending | loaded | error | absent
    controlOk: null,
    googleOk: null,
    adDomainOk: null,
    initialSettled: false
  };

  var bait = { root: null, nodes: [] };
  var gateWired = false;
  var lastFocused = null;
  var evaluateTimer = null;

  var listeners = { change: [], blocked: [], clear: [] };

  function on(event, callback) {
    if (typeof callback !== "function") return function () {};
    (listeners[event] || (listeners[event] = [])).push(callback);
    return function () {
      var list = listeners[event] || [];
      var index = list.indexOf(callback);
      if (index >= 0) list.splice(index, 1);
    };
  }

  function emit(event) {
    var detail = { blocked: state.blocked, status: state.status, reasons: state.reasons.slice() };
    try {
      window.dispatchEvent(new CustomEvent("fileora:adblock-" + event, { detail: detail }));
      window.dispatchEvent(new CustomEvent("fileora:adblock-change", { detail: detail }));
    } catch (error) {
      /* CustomEvent unavailable — ignore */
    }
    (listeners[event] || []).forEach(function (callback) {
      try {
        callback(detail);
      } catch (error) {
        /* listener errors must not break the guard */
      }
    });
    (listeners.change || []).forEach(function (callback) {
      try {
        callback(detail);
      } catch (error) {
        /* ignore */
      }
    });
  }

  /* ------------------------------------------------------------ browser detect */

  function detectBrowser() {
    var ua = navigator.userAgent || "";
    if (/Edg\//.test(ua)) return "edge";
    if (/OPR\/|Opera/.test(ua)) return "opera";
    if (typeof navigator.brave === "object" || /Brave\//.test(ua)) return "brave";
    if (/Firefox\//.test(ua)) return "firefox";
    if (/CriOS\//.test(ua)) return "chrome";
    if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) return "chrome";
    if (/Chromium\//.test(ua)) return "chrome";
    if (/Safari\//.test(ua) && /Version\//.test(ua)) return "safari";
    return "chrome";
  }
  state.browser = detectBrowser();

  var BROWSER_TIPS = {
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
      "Click the Brave Shields lion icon and lower Shields for this site, or disable the ad-block extension, then press Recheck."
  };
  var BROWSER_NAMES = {
    chrome: "Google Chrome",
    edge: "Microsoft Edge",
    firefox: "Mozilla Firefox",
    safari: "Safari",
    opera: "Opera",
    brave: "Brave"
  };

  /* ------------------------------------------------------------------- styles */

  var CSS_TEXT = [
    ".fg-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;",
    "background:rgba(8,10,14,.66);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);",
    "animation:fgFade .18s ease-out;overflow-y:auto;}",
    ".fg-overlay[hidden]{display:none!important;}",
    ".fg-card{width:min(560px,100%);max-height:calc(100dvh - 40px);overflow-y:auto;background:#fff;color:#15181d;",
    "border:1px solid rgba(10,12,16,.1);border-radius:24px;padding:30px 30px 26px;box-shadow:0 40px 90px -30px rgba(0,0,0,.55);",
    "font-family:'Plus Jakarta Sans Variable','Plus Jakarta Sans',system-ui,-apple-system,Segoe UI,Roboto,sans-serif;",
    "animation:fgPop .22s cubic-bezier(.2,.9,.3,1.2);}",
    ".fg-icon{width:54px;height:54px;border-radius:16px;display:flex;align-items:center;justify-content:center;",
    "background:#fdeceb;color:#d92d20;margin-bottom:16px;}",
    ".fg-icon svg{width:28px;height:28px;}",
    ".fg-kicker{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:800;letter-spacing:.12em;",
    "text-transform:uppercase;color:#b42318;background:#fef3f2;border:1px solid #fecdca;border-radius:999px;padding:5px 11px;margin:0 0 10px;}",
    ".fg-title{font-size:25px;line-height:1.18;letter-spacing:-.02em;font-weight:800;margin:0 0 10px;color:#0b0d12;}",
    ".fg-text{font-size:14.5px;line-height:1.65;color:#475467;margin:0 0 16px;}",
    ".fg-steps{list-style:none;counter-reset:fgstep;margin:0 0 16px;padding:0;display:grid;gap:9px;}",
    ".fg-steps li{counter-increment:fgstep;position:relative;padding:11px 13px 11px 44px;background:#f8fafc;",
    "border:1px solid #eef1f5;border-radius:13px;font-size:13.5px;line-height:1.5;color:#344054;}",
    ".fg-steps li::before{content:counter(fgstep);position:absolute;left:12px;top:11px;width:22px;height:22px;border-radius:50%;",
    "background:#1f6f5c;color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;}",
    ".fg-browser{background:#f4f7f6;border:1px solid #dce8e3;border-radius:13px;padding:12px 14px;margin:0 0 14px;}",
    ".fg-browser-label{display:block;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#1f6f5c;margin-bottom:4px;}",
    ".fg-browser-tip{font-size:13px;line-height:1.55;color:#33443d;margin:0;}",
    ".fg-status{min-height:20px;font-size:13px;font-weight:600;margin:0 0 12px;color:#b42318;}",
    ".fg-status[data-tone='ok']{color:#1a7f4b;}",
    ".fg-status[data-tone='info']{color:#1f6f5c;}",
    ".fg-actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center;}",
    ".fg-btn{appearance:none;border:0;cursor:pointer;border-radius:13px;padding:13px 20px;font-size:14.5px;font-weight:800;",
    "background:linear-gradient(135deg,#23826b,#175c4c);color:#fff;box-shadow:0 14px 26px -12px rgba(23,92,76,.7);",
    "transition:transform .12s ease,box-shadow .12s ease,opacity .12s ease;}",
    ".fg-btn:hover{transform:translateY(-1px);box-shadow:0 18px 30px -12px rgba(23,92,76,.8);}",
    ".fg-btn:active{transform:translateY(0);}",
    ".fg-btn[disabled]{opacity:.65;cursor:wait;transform:none;}",
    ".fg-btn:focus-visible{outline:3px solid rgba(35,130,107,.45);outline-offset:2px;}",
    ".fg-note{font-size:12px;line-height:1.5;color:#98a2b3;margin:12px 0 0;}",
    ".fg-card.is-shaking{animation:fgShake .42s ease;}",
    "@keyframes fgFade{from{opacity:0}to{opacity:1}}",
    "@keyframes fgPop{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}",
    "@keyframes fgShake{0%,100%{transform:translateX(0)}20%{transform:translateX(-7px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}",
    "@media (max-width:560px){.fg-card{padding:24px 20px 20px;border-radius:20px}.fg-title{font-size:21px}}",
    "@media (prefers-reduced-motion:reduce){.fg-overlay,.fg-card{animation:none}.fg-card.is-shaking{animation:none}}"
  ].join("");

  function injectStyles() {
    if (document.getElementById("fg-guard-styles")) return;
    var style = document.createElement("style");
    style.id = "fg-guard-styles";
    style.setAttribute("data-fg-guard", "");
    style.textContent = CSS_TEXT;
    (document.head || document.documentElement).appendChild(style);
  }

  /* ------------------------------------------------------------- gate markup */

  function gateMarkup() {
    return (
      '<div class="fg-overlay" id="fileora-access-gate" data-access-gate role="dialog" aria-modal="true" aria-labelledby="fg-title" hidden>' +
      '<div class="fg-card" data-guard-card>' +
      '<div class="fg-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v4"/><path d="M12 17.5h.01"/></svg></div>' +
      '<span class="fg-kicker">Ad blocker detected</span>' +
      '<h2 class="fg-title" id="fg-title">Please turn off your ad blocker to continue</h2>' +
      '<p class="fg-text">Fileora keeps every tool free by showing a few unobtrusive ads. Ad blockers prevent the site from working correctly and block sign-in and file processing. Disable the blocker for this site, then recheck.</p>' +
      '<ol class="fg-steps">' +
      "<li>Click your ad blocker&rsquo;s icon in the browser toolbar.</li>" +
      "<li>Choose to disable or pause it on this site (or on all sites).</li>" +
      "<li>Press <strong>Recheck</strong> below. The page reloads automatically once ads are allowed.</li>" +
      "</ol>" +
      '<div class="fg-browser"><span class="fg-browser-label" data-guard-browser-label>Browser</span><p class="fg-browser-tip" data-guard-browser-tip></p></div>' +
      '<p class="fg-status" data-guard-status role="status" aria-live="assertive"></p>' +
      '<div class="fg-actions"><button type="button" class="fg-btn" data-guard-recheck><span data-guard-recheck-label>I&rsquo;ve disabled it — Recheck</span></button></div>' +
      '<p class="fg-note">Still stuck? Whitelist <strong>filetopdf.in</strong> (and this domain) in your blocker, then reload. Signed-in Pro and admin accounts never see ads.</p>' +
      "</div></div>"
    );
  }

  function gateElement() {
    return document.querySelector("[data-access-gate]");
  }

  function ensureGate() {
    var gate = gateElement();
    if (!gate) {
      var holder = document.createElement("div");
      holder.innerHTML = gateMarkup();
      gate = holder.firstElementChild;
      document.body.appendChild(gate);
    }
    if (!gateWired) wireGate(gate);
    return gate;
  }

  function wireGate(gate) {
    gateWired = true;
    var label = gate.querySelector("[data-guard-browser-label]");
    var tip = gate.querySelector("[data-guard-browser-tip]");
    if (label) label.textContent = (BROWSER_NAMES[state.browser] || "Your browser") + " instructions";
    if (tip) tip.textContent = BROWSER_TIPS[state.browser] || BROWSER_TIPS.chrome;

    var button = gate.querySelector("[data-guard-recheck]");
    if (button) {
      button.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        recheck();
      });
    }
    // Never allow backdrop click / Escape to dismiss the gate.
    gate.addEventListener("mousedown", function (event) {
      if (event.target === gate) event.preventDefault();
    });
  }

  function setStatus(message, tone) {
    var gate = gateElement();
    var status = gate ? gate.querySelector("[data-guard-status]") : null;
    if (!status) return;
    status.textContent = message || "";
    if (tone) status.setAttribute("data-tone", tone);
    else status.removeAttribute("data-tone");
  }

  function setRecheckBusy(busy) {
    var gate = gateElement();
    var button = gate ? gate.querySelector("[data-guard-recheck]") : null;
    var label = gate ? gate.querySelector("[data-guard-recheck-label]") : null;
    if (button) {
      button.disabled = !!busy;
      button.setAttribute("aria-busy", busy ? "true" : "false");
    }
    if (label) label.textContent = busy ? "Checking…" : "I've disabled it — Recheck";
  }

  function lockScroll() {
    try {
      if (document.body) {
        document.body.setAttribute("data-fg-overflow", document.body.style.overflow || "");
        document.body.style.overflow = "hidden";
      }
      document.documentElement.classList.add("fg-lock");
    } catch (error) {
      /* ignore */
    }
  }

  function unlockScroll() {
    try {
      if (document.body) {
        var previous = document.body.getAttribute("data-fg-overflow");
        document.body.style.overflow = previous || "";
        document.body.removeAttribute("data-fg-overflow");
      }
      document.documentElement.classList.remove("fg-lock");
    } catch (error) {
      /* ignore */
    }
  }

  function showGate() {
    if (!ENABLED) return;
    injectStyles();
    var gate = ensureGate();
    if (!gate) return;
    if (gate.hasAttribute("hidden")) gate.removeAttribute("hidden");
    lockScroll();
    if (!gate.contains(document.activeElement)) {
      var button = gate.querySelector("[data-guard-recheck]");
      if (button) {
        try {
          button.focus({ preventScroll: true });
        } catch (error) {
          button.focus();
        }
      }
    }
  }

  function hideGate() {
    var gate = gateElement();
    if (gate) gate.setAttribute("hidden", "");
    unlockScroll();
  }

  function shakeCard() {
    var gate = gateElement();
    var card = gate ? gate.querySelector("[data-guard-card]") : null;
    if (!card) return;
    card.classList.remove("is-shaking");
    void card.offsetWidth;
    card.classList.add("is-shaking");
  }

  /* ------------------------------------------------------------- bait signals */

  var BAIT_CLASSES = [
    "ad", "ads", "adsbox", "adsbygoogle", "ad-banner", "ad-container", "ad-slot",
    "ad-unit", "ad-wrapper", "ad-placeholder", "adzone", "ad-zone", "advert",
    "advertisement", "advertisement-banner", "google-ad", "google_ads",
    "google_ads_iframe", "sponsored", "textads", "text-ad", "banner-ad",
    "banner_ads", "pub_300x250", "pub_728x90", "ad-middle", "ad-header",
    "ad-footer", "ad-sidebar", "dfp-ad", "gpt-ad", "doubleclick", "adsense",
    "adthrive", "carbonads", "adsterra"
  ];
  var BAIT_IDS = [
    "ad", "ads", "adsense", "advert", "advertisement", "banner_ad", "ad-banner",
    "google_ads_iframe_1", "div-gpt-ad-1", "ad-slot", "ad-container", "adsbox",
    "sponsored-ad", "top-ad", "side-ad"
  ];

  function removeBait() {
    if (bait.root && bait.root.parentNode) bait.root.parentNode.removeChild(bait.root);
    bait.root = null;
    bait.nodes = [];
  }

  function buildBait() {
    removeBait();
    var root = document.createElement("div");
    root.id = "fg-bait";
    root.setAttribute("aria-hidden", "true");
    root.style.cssText =
      "position:absolute!important;left:-10000px!important;top:-10000px!important;" +
      "width:1px!important;height:1px!important;overflow:hidden!important;pointer-events:none!important;";

    BAIT_CLASSES.forEach(function (token) {
      var node = document.createElement("div");
      node.className = token;
      node.setAttribute("data-fg-bait", "class");
      node.style.width = "300px";
      node.style.height = "250px";
      root.appendChild(node);
      bait.nodes.push(node);
    });
    BAIT_IDS.forEach(function (token) {
      var node = document.createElement("div");
      node.id = token;
      node.setAttribute("data-fg-bait", "id");
      node.style.width = "300px";
      node.style.height = "250px";
      root.appendChild(node);
      bait.nodes.push(node);
    });

    (document.body || document.documentElement).appendChild(root);
    bait.root = root;
  }

  function measureBait() {
    // Distinguish "not built yet" from "built and then removed by a blocker":
    // an early ad-script error must not look like removed bait.
    if (!bait.root) {
      return { uninitialized: true, removed: false, hidden: 0, total: bait.nodes.length };
    }
    if (!document.body || !document.body.contains(bait.root)) {
      return { uninitialized: false, removed: true, hidden: bait.nodes.length, total: bait.nodes.length };
    }
    var hidden = 0;
    for (var i = 0; i < bait.nodes.length; i += 1) {
      var node = bait.nodes[i];
      if (!document.body.contains(node)) {
        hidden += 1;
        continue;
      }
      var style = window.getComputedStyle(node);
      var rect = node.getBoundingClientRect();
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
    return { removed: false, hidden: hidden, total: bait.nodes.length };
  }

  function baitBlocked(result) {
    var measure = result || measureBait();
    if (measure.uninitialized) return false;
    // Two or more independently-named decoys hidden is a strong cosmetic-block
    // signal; a single match could be a site style and is not enough. A bait
    // root that existed and was removed is also a strong signal.
    return Boolean(measure.removed || measure.hidden >= 2);
  }

  /* ------------------------------------------------------------ network probes */

  function fetchResolves(url, options, timeoutMs) {
    return new Promise(function (resolve) {
      var settled = false;
      var controller = null;
      var timer = null;
      try {
        if (typeof window.AbortController === "function") controller = new AbortController();
      } catch (error) {
        controller = null;
      }
      timer = window.setTimeout(function () {
        if (settled) return;
        settled = true;
        try {
          if (controller) controller.abort();
        } catch (error) {
          /* ignore */
        }
        resolve(false);
      }, timeoutMs || 6000);

      var init = options || {};
      if (controller) init.signal = controller.signal;
      fetch(url, init)
        .then(function () {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(true); // any HTTP response (incl. opaque no-cors) means reachable
        })
        .catch(function () {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve(false);
        });
    });
  }

  function probeControl() {
    return fetchResolves(HEALTH_URL, { method: "GET", credentials: "same-origin", cache: "no-store" }, 6000)
      .then(function (reachable) {
        detection.controlOk = reachable;
        return reachable;
      });
  }

  function probeGoogle() {
    return fetchResolves(
      GOOGLE_PROBE_URL,
      { method: "GET", mode: "no-cors", credentials: "omit", cache: "no-store" },
      6000
    ).then(function (reachable) {
      detection.googleOk = reachable;
      return reachable;
    });
  }

  function probeAdDomain() {
    return fetchResolves(
      ADSENSE_URL,
      { method: "GET", mode: "no-cors", credentials: "omit", cache: "no-store" },
      7000
    ).then(function (reachable) {
      detection.adDomainOk = reachable;
      return reachable;
    });
  }

  function attachAdScript() {
    var script = document.querySelector(
      'script[src*="' + ADSENSE_HOST + '/pagead/js/adsbygoogle.js"]'
    );
    if (!script) {
      detection.adsenseState = "absent";
      return;
    }
    if (script.__fgTracked) return;
    script.__fgTracked = true;
    script.addEventListener(
      "load",
      function () {
        detection.adsenseState = "loaded";
        evaluate("adsense-load");
      },
      false
    );
    script.addEventListener(
      "error",
      function () {
        detection.adsenseState = "error";
        evaluate("adsense-error");
      },
      false
    );
    // The loader may already have executed before this script attached.
    window.setTimeout(function () {
      try {
        if (window.adsbygoogle && window.adsbygoogle.loaded) {
          detection.adsenseState = "loaded";
        }
      } catch (error) {
        /* ignore */
      }
    }, 1200);
  }

  function networkBlocked() {
    // The real loader was blocked while our origin and Google itself respond.
    if (detection.adsenseState === "error" && detection.controlOk === true && detection.googleOk === true) {
      return true;
    }
    // A direct ad-domain probe that fails while the origin is healthy.
    if (detection.adDomainOk === false && detection.controlOk === true) {
      return true;
    }
    return false;
  }

  /* --------------------------------------------------------------- evaluation */

  function block(reasons) {
    var list = Array.isArray(reasons) ? reasons : [String(reasons || "detected")];
    list.forEach(function (reason) {
      if (state.reasons.indexOf(reason) === -1) state.reasons.push(reason);
    });
    var wasBlocked = state.blocked;
    state.blocked = true;
    state.status = "blocked";
    detection.initialSettled = true;
    showGate();
    if (!wasBlocked) emit("blocked");
    emit("change");
  }

  function markClear() {
    if (state.blocked) return; // never auto-dismiss an active gate without reload
    if (state.status !== "clear") {
      state.status = "clear";
      detection.initialSettled = true;
      emit("clear");
      emit("change");
    }
  }

  function evaluate(trigger) {
    if (!ENABLED) return false;
    if (state.blocked) return true;

    var baitResult = measureBait();
    if (baitBlocked(baitResult)) {
      block(["cosmetic:" + baitResult.hidden + "/" + baitResult.total + (trigger ? ":" + trigger : "")]);
      return true;
    }
    if (networkBlocked()) {
      block(["network:adsense-unreachable" + (trigger ? ":" + trigger : "")]);
      return true;
    }
    return false;
  }

  function scheduleEvaluate(delay) {
    if (evaluateTimer) window.clearTimeout(evaluateTimer);
    evaluateTimer = window.setTimeout(function () {
      evaluateTimer = null;
      evaluate("scheduled");
    }, typeof delay === "number" ? delay : 220);
  }

  function setupObserver() {
    if (typeof window.MutationObserver !== "function") return;
    var observer = new MutationObserver(function () {
      if (state.blocked) return;
      scheduleEvaluate(180);
    });
    try {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "class", "id"]
      });
    } catch (error) {
      /* observer unsupported */
    }
  }

  function start() {
    if (!ENABLED || detection.started) return;
    detection.started = true;
    state.browser = detectBrowser();

    attachAdScript();

    var begin = function () {
      injectStyles();
      buildBait();
      setupObserver();
      evaluate("dom-ready");
      window.setTimeout(function () { evaluate("t+120"); }, 120);
      window.setTimeout(function () { evaluate("t+500"); }, 500);
      window.setTimeout(function () { evaluate("t+1400"); }, 1400);
      window.setTimeout(function () {
        if (!evaluate("t+2800")) markClear();
      }, 2800);

      // Background revalidation catches blockers that initialise late. The
      // fast cadence stops after ~32s; a slow cadence keeps watching.
      var ticks = 0;
      var fastTimer = window.setInterval(function () {
        if (state.blocked) return;
        ticks += 1;
        evaluate("interval");
        if (ticks >= 8) window.clearInterval(fastTimer);
      }, 4000);
      window.setInterval(function () {
        if (!state.blocked) evaluate("slow-interval");
      }, 30000);

      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") scheduleEvaluate(60);
      });
      window.addEventListener("focus", function () {
        scheduleEvaluate(60);
      });
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", begin, { once: true });
    } else {
      begin();
    }

    // Network controls run in parallel; they only contribute a block once the
    // ad loader has actually errored or a direct probe fails. Re-evaluate as
    // soon as a control settles so a network blocker is reported promptly.
    probeControl().then(function () { evaluate("control"); });
    probeGoogle().then(function () { evaluate("google-control"); });
  }

  /* ------------------------------------------------------------- action guard */

  function isGateNode(node) {
    return Boolean(node && node.closest && node.closest("[data-access-gate]"));
  }

  function protectedForm(form) {
    if (!form || form.nodeType !== 1 || form.tagName !== "FORM") return false;
    if (form.hasAttribute("data-adblock-protect")) return true;
    var action = form.getAttribute("action") || "";
    if (/\/(login|register|forgot-password|forgot-password\/verify|reset-password|auth\/google)(\/|\?|$)/i.test(action)) {
      return true;
    }
    if (/\/api\/jobs(\/|\?|$)/i.test(action)) return true;
    if (form.closest("[data-workspace]")) return true;
    return false;
  }

  function authHref(href) {
    if (!href || typeof href !== "string") return false;
    if (/^(javascript:|mailto:|tel:|#)/i.test(href)) return false;
    try {
      var url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return false;
      return /^\/(login|register|auth\/google|forgot-password|forgot-password\/verify)(\/|$)/.test(url.pathname);
    } catch (error) {
      return /^\/(login|register|auth\/google|forgot-password)/.test(href);
    }
  }

  function protectedSurface(node) {
    if (!node || !node.closest) return null;
    var explicit = node.closest("[data-adblock-guard]");
    if (explicit) return explicit;
    var protect = node.closest("[data-adblock-protect]");
    if (protect) return protect;
    var workspace = node.closest("[data-workspace]");
    if (workspace) return workspace;
    var form = node.closest("form");
    if (form && protectedForm(form)) return form;
    return null;
  }

  function quickBaitBlocked() {
    // A submit can only happen once the body exists; build the decoys on demand
    // so an ultra-fast/scripted submit still gets a synchronous verdict.
    if (!bait.root && document.body) {
      try {
        buildBait();
      } catch (error) {
        return false;
      }
    }
    if (!bait.root) return false;
    return baitBlocked(measureBait());
  }

  function installGuards() {
    // Capture-phase guards run before page-level handlers (auth.js,
    // workspace.js, inline handlers) so a blocked session cannot submit.
    document.addEventListener(
      "submit",
      function (event) {
        if (!ENABLED) return;
        var form = event.target;
        if (!form || form.tagName !== "FORM" || !protectedForm(form)) return;
        if (state.blocked || quickBaitBlocked()) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          block(["submit-guard"]);
        }
      },
      true
    );

    document.addEventListener(
      "click",
      function (event) {
        if (!ENABLED) return;
        var target = event.target;
        if (isGateNode(target)) return;
        if (!state.blocked) return;

        var anchor = target.closest ? target.closest("a[href]") : null;
        if (anchor && authHref(anchor.getAttribute("href"))) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          showGate();
          return;
        }

        var control = target.closest
          ? target.closest(
              'button, [role="button"], input[type="submit"], input[type="button"], label, [data-upload-zone], [data-start], [data-retry], a.btn'
            )
          : null;
        if (control && protectedSurface(control)) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          showGate();
        }
      },
      true
    );

    document.addEventListener(
      "keydown",
      function (event) {
        if (!ENABLED) return;
        var gate = gateElement();
        if (state.blocked && gate && !gate.hasAttribute("hidden")) {
          // Focus trap inside the non-dismissible gate.
          if (event.key === "Tab") {
            var focusables = gate.querySelectorAll(
              'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
            );
            if (focusables.length) {
              var first = focusables[0];
              var last = focusables[focusables.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
              }
            }
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (isGateNode(event.target)) return;
        }

        if (!state.blocked) return;
        if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
          var node = event.target;
          var control = node && node.closest
            ? node.closest("[data-upload-zone], [data-start], [data-retry], [role='button'], button")
            : null;
          if (control && protectedSurface(control)) {
            event.preventDefault();
            event.stopPropagation();
            showGate();
          }
        }
      },
      true
    );

    document.addEventListener(
      "change",
      function (event) {
        if (!ENABLED || !state.blocked) return;
        var input = event.target;
        if (input && input.type === "file" && protectedSurface(input)) {
          try {
            input.value = "";
          } catch (error) {
            /* ignore */
          }
          event.preventDefault();
          event.stopPropagation();
          showGate();
        }
      },
      true
    );
  }

  /* --------------------------------------------------------------- public API */

  function detect() {
    if (!ENABLED) return Promise.resolve(false);
    start();
    return new Promise(function (resolve) {
      var finished = false;
      var finish = function () {
        if (finished) return;
        finished = true;
        resolve(state.blocked);
      };
      if (state.blocked) {
        finish();
        return;
      }
      // Give the cosmetic + network signals a moment to settle.
      window.setTimeout(function () {
        evaluate("detect");
        finish();
      }, 900);
    });
  }

  function ensure() {
    if (!ENABLED) return Promise.resolve(true);
    start();
    if (state.blocked) {
      showGate();
      return Promise.resolve(false);
    }
    if (state.status === "clear") return Promise.resolve(true);
    return new Promise(function (resolve) {
      var began = Date.now();
      var timer = window.setInterval(function () {
        if (state.blocked) {
          window.clearInterval(timer);
          showGate();
          resolve(false);
        } else if (state.status === "clear" || Date.now() - began > 4500) {
          window.clearInterval(timer);
          evaluate("ensure-timeout");
          resolve(!state.blocked);
        }
      }, 120);
    });
  }

  function recheck() {
    if (!ENABLED) return Promise.resolve(false);
    setRecheckBusy(true);
    setStatus("Rechecking for ad blockers…", "info");
    try {
      buildBait();
    } catch (error) {
      /* ignore */
    }
    detection.controlOk = null;
    detection.googleOk = null;
    detection.adDomainOk = null;

    return new Promise(function (resolve) {
      window.setTimeout(function () {
        var baitResult = measureBait();
        if (baitBlocked(baitResult)) {
          setRecheckBusy(false);
          block(["recheck-cosmetic:" + baitResult.hidden]);
          setStatus("Ad blocker is still active. Disable it for this site, then try again.");
          shakeCard();
          resolve(true);
          return;
        }

        Promise.all([probeAdDomain(), probeControl(), probeGoogle()]).then(function (results) {
          var adReachable = results[0];
          var controlReachable = results[1];
          if (!adReachable && controlReachable) {
            setRecheckBusy(false);
            block(["recheck-network"]);
            setStatus("Requests to the ad network are still blocked. Disable the blocker and try again.");
            shakeCard();
            resolve(true);
            return;
          }

          // Clear: reload so the AdSense loader and page state start clean.
          state.reasons = [];
          setStatus("Ad blocker disabled — reloading…", "ok");
          window.setTimeout(function () {
            try {
              window.location.reload();
            } catch (error) {
              window.location.href = window.location.href;
            }
          }, 750);
          resolve(false);
        });
      }, 500);
    });
  }

  var api = {
    version: 1,
    enabled: ENABLED,
    get status() {
      return state.status;
    },
    get blocked() {
      return state.blocked;
    },
    get reasons() {
      return state.reasons.slice();
    },
    get browser() {
      return state.browser;
    },
    on: on,
    detect: detect,
    ensure: ensure,
    recheck: recheck,
    show: function () {
      if (ENABLED) block(["manual-show"]);
    },
    hide: hideGate
  };

  window.FileoraGuard = api;
  window.FileoraAds = api;

  /* ------------------------------------------------------------------- boot */

  if (ENABLED) {
    installGuards();
    start();
  }
})();
