/* File to PDF bento interactions: nav pill, reveals, counters, strength meter, chart, live queue. */
(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const csrf = $('meta[name="csrf-token"]')?.content || "";
  const authenticated = document.body.dataset.authenticated === "true";

  /* Greeting */
  const greeting = $("[data-greeting]");
  if (greeting) {
    const hour = new Date().getHours();
    greeting.textContent = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  }

  /* Scroll progress (throttled with rAF) */
  const progressBar = $("[data-scroll-progress]");
  if (progressBar) {
    let ticking = false;
    const update = () => {
      ticking = false;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      progressBar.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
    };
    window.addEventListener("scroll", () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(update);
    }, { passive: true });
    window.addEventListener("resize", update, { passive: true });
    update();
  }

  /* Floating nav sliding pill */
  const tabs = $(".nav__tabs");
  if (tabs) {
    const pill = $("[data-nav-pill]", tabs);
    const activeTab = () => $(".nav__tab.is-active", tabs);
    const positionPill = () => {
      const active = activeTab();
      if (!pill || !active || !active.offsetWidth) {
        tabs.classList.remove("has-pill");
        return;
      }
      pill.style.width = `${active.offsetWidth}px`;
      pill.style.transform = `translateX(${active.offsetLeft}px)`;
      tabs.classList.add("has-pill");
    };
    window.requestAnimationFrame(positionPill);
    window.addEventListener("resize", positionPill, { passive: true });
    if (document.fonts?.ready) document.fonts.ready.then(positionPill).catch(() => {});
    $$(".nav__tab", tabs).forEach((tab) => {
      tab.addEventListener("mouseenter", () => {
        if (window.matchMedia("(hover: hover)").matches) {
          pill && (pill.style.width = `${tab.offsetWidth}px`, pill.style.transform = `translateX(${tab.offsetLeft}px)`);
        }
      });
    });
    tabs.addEventListener("mouseleave", positionPill);
  }

  /* Scroll reveals */
  const revealItems = $$("[data-reveal], [data-tool-card]");
  if (revealItems.length && !reduceMotion) {
    document.documentElement.classList.add("reveal-ready");
    $$(".tool-grid").forEach((grid) => {
      $$("[data-tool-card]", grid).forEach((card, index) => {
        card.style.setProperty("--reveal-delay", `${(index % 4) * 65}ms`);
      });
    });
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-revealed");
          observer.unobserve(entry.target);
        });
      }, { threshold: 0.1, rootMargin: "0px 0px -36px 0px" });
      revealItems.forEach((item) => observer.observe(item));
    } else {
      revealItems.forEach((item) => item.classList.add("is-revealed"));
    }
  } else {
    revealItems.forEach((item) => item.classList.add("is-revealed"));
  }

  /* Animated counters */
  const animateNumber = (node) => {
    const target = Number(node.dataset.target || "0");
    const decimals = Number(node.dataset.decimals || "0");
    if (!Number.isFinite(target) || reduceMotion) {
      node.textContent = target.toFixed(decimals);
      return;
    }
    const start = performance.now();
    const duration = 1100;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      node.textContent = (target * eased).toFixed(decimals);
      if (t < 1) window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  };
  const counters = $$("[data-animated-number]");
  if (counters.length) {
    if ("IntersectionObserver" in window && !reduceMotion) {
      const counterObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          animateNumber(entry.target);
          counterObserver.unobserve(entry.target);
        });
      }, { threshold: 0.4 });
      counters.forEach((counter) => counterObserver.observe(counter));
    } else {
      counters.forEach(animateNumber);
    }
  }

  /* Compression strength segmented meter */
  const strength = $("[data-strength]");
  if (strength) {
    const presets = [
      { label: "Light", copy: "Smaller savings, maximum visual fidelity." },
      { label: "Balanced", copy: "Best balance of quality and size." },
      { label: "Extreme", copy: "Maximum savings for sharing and archiving." },
    ];
    const segments = $$("[data-strength-seg]", strength);
    const pointer = $("[data-strength-pointer]", strength);
    const label = $("[data-strength-label]", strength);
    const copy = $("[data-strength-copy]", strength);
    const select = (index) => {
      const safe = Math.max(0, Math.min(segments.length - 1, index));
      segments.forEach((segment, i) => {
        const active = i === safe;
        segment.classList.toggle("is-active", active);
        segment.setAttribute("aria-pressed", String(active));
      });
      strength.style.setProperty("--strength-step", String(safe));
      if (pointer) pointer.style.left = `${((safe + 0.5) / segments.length) * 100}%`;
      if (label) label.textContent = presets[safe].label;
      if (copy) copy.textContent = presets[safe].copy;
      window.FileoraBento?.onStrength?.(safe);
    };
    segments.forEach((segment, index) => {
      segment.addEventListener("click", () => select(index));
      segment.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const next = (index + (event.key === "ArrowRight" ? 1 : -1) + segments.length) % segments.length;
        segments[next].focus();
        select(next);
      });
    });
    select(Math.max(0, segments.findIndex((segment) => segment.classList.contains("is-active"))));
  }

  /* Interactive spline chart */
  const chart = $("[data-spline-chart]");
  if (chart) {
    const data = [
      { day: "Mon", value: 61 },
      { day: "Tue", value: 58 },
      { day: "Wed", value: 67 },
      { day: "Thu", value: 64 },
      { day: "Fri", value: 74 },
      { day: "Sat", value: 79 },
      { day: "Sun", value: 84 },
    ];
    const W = 600;
    const H = 150;
    const padX = 20;
    const top = 20;
    const bottom = 122;
    const min = 50;
    const max = 90;
    const points = data.map((item, index) => ({
      ...item,
      x: padX + (index * (W - padX * 2)) / (data.length - 1),
      y: top + ((max - item.value) / (max - min)) * (bottom - top),
    }));
    const pathFor = (pts) => {
      let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const p0 = pts[i - 1] || pts[i];
        const p1 = pts[i];
        const p2 = pts[i + 1];
        const p3 = pts[i + 2] || p2;
        const c1x = p1.x + (p2.x - p0.x) / 6;
        const c1y = p1.y + (p2.y - p0.y) / 6;
        const c2x = p2.x - (p3.x - p1.x) / 6;
        const c2y = p2.y - (p3.y - p1.y) / 6;
        d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
      }
      return d;
    };
    const linePath = pathFor(points);
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${bottom + 8} L ${points[0].x.toFixed(1)} ${bottom + 8} Z`;
    const gridLines = [50, 65, 80, 90].map((value) => {
      const y = top + ((max - value) / (max - min)) * (bottom - top);
      return `<line class="spline-grid" x1="${padX}" x2="${W - padX}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>` +
        `<text class="spline-axis-label" x="0" y="${(y + 3).toFixed(1)}">${value}%</text>`;
    }).join("");
    const dayLabels = points.map((p) => `<text class="spline-axis-label" x="${p.x.toFixed(1)}" y="${H - 8}" text-anchor="middle">${p.day}</text>`).join("");
    chart.innerHTML =
      `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Weekly savings curve: Monday 61 percent rising to Sunday 84 percent">` +
        `<defs>` +
          `<linearGradient id="spline-stroke" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#94a3b8"/><stop offset=".55" stop-color="#475569"/><stop offset="1" stop-color="#0f172a"/></linearGradient>` +
          `<linearGradient id="spline-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#94a3b8"/><stop offset="1" stop-color="#f1f5f9" stop-opacity="0"/></linearGradient>` +
        `</defs>` +
        gridLines +
        `<path class="spline-area" d="${areaPath}"/>` +
        `<path class="spline-line" d="${linePath}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/>` +
        `<line class="spline-hover-line" y1="${top}" y2="${bottom + 6}"/>` +
        `<circle class="spline-dot" r="4.5"/>` +
        dayLabels +
      `</svg><div class="spline-tip" aria-hidden="true"></div>`;
    const svg = $("svg", chart);
    const hoverLine = $(".spline-hover-line", chart);
    const dot = $(".spline-dot", chart);
    const tip = $(".spline-tip", chart);
    const line = $(".spline-line", chart);
    if (!reduceMotion && line) {
      line.style.transition = "stroke-dashoffset 1.2s cubic-bezier(0.2, 0.7, 0.2, 1)";
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => { line.style.strokeDashoffset = "0"; }));
    } else if (line) {
      line.style.strokeDashoffset = "0";
    }
    const scrub = (clientX) => {
      const rect = chart.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const xView = ratio * W;
      let nearest = points[0];
      points.forEach((point) => { if (Math.abs(point.x - xView) < Math.abs(nearest.x - xView)) nearest = point; });
      chart.classList.add("is-scrubbing");
      hoverLine.setAttribute("x1", nearest.x.toFixed(1));
      hoverLine.setAttribute("x2", nearest.x.toFixed(1));
      dot.setAttribute("cx", nearest.x.toFixed(1));
      dot.setAttribute("cy", nearest.y.toFixed(1));
      tip.innerHTML = `<span>${nearest.day}</span><strong>${nearest.value}%</strong>`;
      const leftPx = Math.min(rect.width - 34, Math.max(34, (nearest.x / W) * rect.width));
      tip.style.left = `${leftPx}px`;
    };
    let scrubFrame = 0;
    let pendingX = 0;
    const scheduleScrub = (clientX) => {
      pendingX = clientX;
      if (scrubFrame) return;
      scrubFrame = window.requestAnimationFrame(() => {
        scrubFrame = 0;
        scrub(pendingX);
      });
    };
    chart.addEventListener("pointermove", (event) => scheduleScrub(event.clientX));
    chart.addEventListener("pointerdown", (event) => scheduleScrub(event.clientX));
    chart.addEventListener("pointerleave", () => {
      if (scrubFrame) { window.cancelAnimationFrame(scrubFrame); scrubFrame = 0; }
      chart.classList.remove("is-scrubbing");
    });
    chart.addEventListener("pointercancel", () => {
      if (scrubFrame) { window.cancelAnimationFrame(scrubFrame); scrubFrame = 0; }
      chart.classList.remove("is-scrubbing");
    });
  }

  /* Live queue: real recent jobs when signed in, presentational preview otherwise */
  const queue = $("[data-live-queue]");
  if (queue) {
    const badge = (kind, text) => {
      const icon = kind === "done" ? '<svg aria-hidden="true"><use href="#i-check"/></svg>' : kind === "running" || kind === "thinking" ? "<i></i>" : "";
      return `<span class="queue-badge queue-badge--${kind}">${icon}${text}</span>`;
    };
    const makeRow = (label, badgeHtml, linkHtml = "") => {
      const row = document.createElement("div");
      row.className = "queue-row";
      const text = document.createElement("span");
      text.className = "queue-text";
      text.textContent = label;
      row.append(text);
      if (linkHtml) row.insertAdjacentHTML("beforeend", linkHtml);
      else row.insertAdjacentHTML("beforeend", badgeHtml);
      return row;
    };
    const queueCount = $("[data-queue-count]");
    const loadQueue = async () => {
      try {
        const response = await fetch("/api/me/jobs?per_page=4", { headers: { Accept: "application/json" } });
        if (!response.ok) return;
        const data = await response.json();
        const jobs = data.jobs || [];
        if (queueCount && Number.isFinite(data.total)) queueCount.textContent = String(data.total);
        if (!jobs.length) {
          queue.replaceChildren();
          const empty = document.createElement("div");
          empty.className = "queue-empty";
          empty.textContent = "No conversions yet — drop a file in the live processor to start.";
          queue.append(empty);
          return;
        }
        queue.replaceChildren();
        jobs.forEach((job) => {
          const name = job.output_name || (job.source_names && job.source_names[0]) || job.tool_name || "File";
          const label = job.source_names?.[0] || name;
          if (job.status === "COMPLETED") {
            const url = job.download_url || "#";
            queue.append(makeRow(label, "", `<a class="queue-btn" href="${url}" download>Download</a>`));
          } else if (["QUEUED", "VALIDATING"].includes(job.status)) {
            queue.append(makeRow(label, badge("thinking", "Queued")));
          } else if (["UPLOADING", "PROCESSING", "FINALIZING"].includes(job.status)) {
            queue.append(makeRow(label, badge("running", `${job.progress || 0}%`)));
          } else if (job.status === "FAILED") {
            queue.append(makeRow(label, badge("failed", "Failed")));
          } else {
            queue.append(makeRow(label, badge("neutral", "Cancelled")));
          }
        });
      } catch (_error) {
        /* Keep the preview rows if the request fails. */
      }
    };
    if (authenticated) loadQueue();
    window.addEventListener("fileora:queue", loadQueue);
    queue.addEventListener("click", (event) => {
      const button = event.target.closest("[data-queue-download]");
      if (!button) return;
      if (authenticated) {
        window.location.href = "/dashboard";
      } else {
        window.Fileora?.toast("Sign in to process your own files and track them here.", "info", "Preview queue");
      }
    });
  }
})();
