/* File to PDF shared interactions: navigation, command palette, drawers, toasts. */
(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

  $$("[data-shortcut]").forEach((node) => { node.textContent = isMac ? "⌘K" : "Ctrl K"; });

  /* Sticky header + back-to-top share one passive scroll listener */
  const header = $("#site-header");
  const toTop = $("[data-back-to-top]");
  const updateScrollUI = () => {
    if (header) header.classList.toggle("is-scrolled", window.scrollY > 8);
    if (toTop) {
      const show = window.scrollY > 640;
      toTop.hidden = !show;
      toTop.classList.toggle("is-visible", show);
    }
  };
  updateScrollUI();
  let scrollTicking = false;
  window.addEventListener("scroll", () => {
    if (scrollTicking) return;
    scrollTicking = true;
    window.requestAnimationFrame(() => {
      scrollTicking = false;
      updateScrollUI();
    });
  }, { passive: true });
  toTop?.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });

  /* Dropdown navigation */
  const navItems = $$("[data-nav-item]");
  const closeNavItems = (except) => {
    navItems.forEach((item) => {
      if (item === except) return;
      item.classList.remove("is-open");
      const trigger = $("[aria-expanded]", item);
      if (trigger) trigger.setAttribute("aria-expanded", "false");
    });
  };
  navItems.forEach((item) => {
    const trigger = $("[aria-expanded]", item);
    if (!trigger) return;
    trigger.addEventListener("click", (event) => {
      event.preventDefault();
      const opening = !item.classList.contains("is-open");
      closeNavItems(item);
      item.classList.toggle("is-open", opening);
      trigger.setAttribute("aria-expanded", String(opening));
    });
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest("[data-nav-item]")) closeNavItems();
  });

  /* Mobile drawer */
  const drawer = $("#mobile-drawer");
  let lastFocused = null;
  const openDrawer = () => {
    if (!drawer) return;
    lastFocused = document.activeElement;
    drawer.classList.add("is-open");
    drawer.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    $("[data-drawer-close]", drawer)?.focus();
  };
  const closeDrawer = () => {
    if (!drawer) return;
    drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    lastFocused?.focus?.();
  };
  $$("[data-drawer-open]").forEach((button) => button.addEventListener("click", openDrawer));
  $$("[data-drawer-close]").forEach((button) => button.addEventListener("click", closeDrawer));

  /* Command palette */
  const overlay = $("#command-overlay");
  const input = $("#command-input");
  const results = $("#command-results");
  let catalogue = [];
  let activeIndex = 0;
  let visibleItems = [];

  const pages = [
    { id: "home", title: "Home", desc: "File to PDF overview", href: "/", icon: "home", group: "Pages" },
    { id: "tools", title: "All tools", desc: "Browse the full catalogue", href: "/tools", icon: "grid", group: "Pages" },
    { id: "pricing", title: "Pricing & usage", desc: "Plans and limits", href: "/pricing", icon: "sliders", group: "Pages" },
    { id: "dashboard", title: "Dashboard", desc: "Your conversions and settings", href: "/dashboard", icon: "grid", group: "Pages" },
    { id: "admin", title: "Admin console", desc: "Users, jobs and security events", href: "/admin", icon: "shield", group: "Pages" },
  ];

  const loadCatalogue = async () => {
    if (catalogue.length) return;
    try {
      const response = await fetch("/api/tools", { headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const data = await response.json();
      catalogue = (data.tools || []).map((tool) => ({
        id: tool.id, title: tool.name, desc: tool.description,
        href: `/tools/${tool.id}`, icon: tool.icon, group: "Tools",
      }));
    } catch (_error) {
      /* The palette still works with pages if the catalogue is unavailable. */
    }
  };

  const makeResult = (item, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "command-result" + (index === activeIndex ? " is-active" : "");
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(index === activeIndex));
    button.dataset.index = String(index);
    button.innerHTML =
      `<span class="command-result__icon"><svg aria-hidden="true"><use href="#i-${item.icon}"/></svg></span>` +
      `<span class="command-result__body"><span class="command-result__title"></span><span class="command-result__desc"></span></span>` +
      `<span class="command-result__enter"><kbd>↵</kbd></span>`;
    $(".command-result__title", button).textContent = item.title;
    $(".command-result__desc", button).textContent = item.desc;
    button.addEventListener("click", () => openResult(item));
    return button;
  };

  const openResult = (item) => {
    closePalette();
    window.location.href = item.href;
  };

  const renderResults = (query = "") => {
    if (!results) return;
    const needle = query.trim().toLowerCase();
    const all = [...pages, ...catalogue];
    visibleItems = needle
      ? all.filter((item) => `${item.title} ${item.desc} ${item.group}`.toLowerCase().includes(needle))
      : [...catalogue.slice(0, 7), ...pages.slice(0, 3)];
    activeIndex = 0;
    results.replaceChildren();
    if (!visibleItems.length) {
      const empty = document.createElement("div");
      empty.className = "command-empty";
      empty.textContent = `No results for “${query}”.`;
      results.append(empty);
      return;
    }
    let lastGroup = "";
    visibleItems.forEach((item, index) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        const label = document.createElement("div");
        label.className = "command-group";
        label.textContent = item.group;
        results.append(label);
      }
      results.append(makeResult(item, index));
    });
  };

  const setActive = (index) => {
    if (!visibleItems.length) return;
    activeIndex = (index + visibleItems.length) % visibleItems.length;
    $$(".command-result", results).forEach((node) => {
      const active = Number(node.dataset.index) === activeIndex;
      node.classList.toggle("is-active", active);
      node.setAttribute("aria-selected", String(active));
      if (active) node.scrollIntoView({ block: "nearest" });
    });
  };

  const openPalette = (initial = "") => {
    if (!overlay) return;
    closeNavItems();
    overlay.classList.add("is-open");
    overlay.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    if (input) {
      input.value = initial;
      input.focus();
      input.setSelectionRange(initial.length, initial.length);
    }
    loadCatalogue().then(() => renderResults(initial));
    renderResults(initial);
  };

  const closePalette = () => {
    if (!overlay) return;
    overlay.classList.remove("is-open");
    overlay.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  };

  $$("[data-command-open]").forEach((button) => button.addEventListener("click", () => openPalette()));
  overlay?.addEventListener("click", (event) => { if (event.target === overlay) closePalette(); });
  input?.addEventListener("input", () => renderResults(input.value));
  input?.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setActive(activeIndex + 1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive(activeIndex - 1); }
    else if (event.key === "Enter") {
      event.preventDefault();
      const item = visibleItems[activeIndex];
      if (item) openResult(item);
    }
  });
  results?.addEventListener("mouseover", (event) => {
    const node = event.target.closest(".command-result");
    if (node) setActive(Number(node.dataset.index));
  });

  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      overlay?.classList.contains("is-open") ? closePalette() : openPalette();
      return;
    }
    if (event.key === "Escape") {
      if (overlay?.classList.contains("is-open")) closePalette();
      else if (drawer?.classList.contains("is-open")) closeDrawer();
      else closeNavItems();
    }
  });

  const heroSearch = $("#hero-search-input");
  heroSearch?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      openPalette(heroSearch.value);
    }
  });
  $("[data-hero-search-button]")?.addEventListener("click", () => openPalette(heroSearch?.value || ""));

  /* FAQ accordions */
  $$("[data-accordion-trigger]").forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const item = trigger.closest(".accordion__item");
      const opening = !item.classList.contains("is-open");
      $$(".accordion__item.is-open").forEach((open) => {
        open.classList.remove("is-open");
        $("[data-accordion-trigger]", open)?.setAttribute("aria-expanded", "false");
      });
      item.classList.toggle("is-open", opening);
      trigger.setAttribute("aria-expanded", String(opening));
    });
  });

  /* Toast helper */
  const toastRegion = $("#toast-region");
  const toast = (message, type = "info", title = "") => {
    if (!toastRegion) return;
    const node = document.createElement("div");
    node.className = `toast${type === "success" ? " is-success" : type === "error" ? " is-error" : ""}`;
    const icon = type === "success" ? "check-circle" : type === "error" ? "alert" : "info";
    node.innerHTML =
      `<span class="toast__icon"><svg aria-hidden="true"><use href="#i-${icon}"/></svg></span>` +
      `<span class="toast__body"><span class="toast__title"></span><span class="toast__desc"></span></span>` +
      `<button class="toast__close" type="button" aria-label="Dismiss"><svg aria-hidden="true"><use href="#i-close"/></svg></button>`;
    $(".toast__title", node).textContent = title || (type === "success" ? "Done" : type === "error" ? "Something went wrong" : "Notice");
    $(".toast__desc", node).textContent = message;
    $(".toast__close", node).addEventListener("click", () => node.remove());
    toastRegion.append(node);
    window.setTimeout(() => node.remove(), 6000);
  };

  window.Fileora = { toast, openPalette, closePalette };
})();
