/* File to PDF user dashboard — all data comes from real backend APIs. */
(() => {
  "use strict";

  const shell = document.querySelector("[data-dashboard]");
  if (!shell) return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const csrf = $('meta[name="csrf-token"]')?.content || "";
  const viewTitles = {
    overview: "Overview",
    history: "Conversions",
    pricing: "Plans & pricing",
    payments: "Payments & receipts",
    settings: "Settings",
  };
  const state = { plan: null, user: null, orders: [], ordersLoaded: false, activityLoaded: false };
  let busyCheckout = null;
  let ordersLoading = false;

  const PLAN_PRICES = {
    FREE: { price: "₹0", period: "forever", note: "No card required on Free." },
    STARTER_3: { price: "₹249", period: "/ 30 days", note: "One-time 30-day purchase · no auto-renew." },
    PLUS_5: { price: "₹449", period: "/ 30 days", note: "One-time 30-day purchase · no auto-renew." },
    PRO_10: { price: "₹999", period: "/ 30 days", note: "One-time 30-day purchase · no auto-renew." },
  };
  const YEARLY_PRICE = { price: "₹1999", period: "/ year", note: "Regular ₹3000/year · save ₹1001 · one-time payment." };
  const PLAN_TIER_LABELS = { FREE: "Free", STARTER_3: "Starter", PLUS_5: "Plus", PRO_10: "Pro" };

  const switchView = (name) => {
    if (!viewTitles[name]) return;
    $$("[data-dashboard-view]", shell).forEach((view) => view.classList.toggle("is-active", view.dataset.dashboardView === name));
    $$("[data-view-target]", shell).forEach((button) => {
      const active = button.dataset.viewTarget === name;
      if (button.classList.contains("dashboard-tab")) {
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-selected", String(active));
      } else if (button.classList.contains("app-sidebar__link")) {
        button.classList.toggle("is-active", active);
      }
    });
    const title = $("[data-page-title]", shell);
    if (title) title.textContent = viewTitles[name];
    if (window.location.hash !== `#${name}`) window.history.replaceState({}, "", `#${name}`);
    if (name === "payments" && !state.ordersLoaded) loadOrders();
  };

  const setSidebarOpen = (open) => {
    shell.classList.toggle("sidebar-open", open);
    $("[data-sidebar-toggle]", shell)?.setAttribute("aria-expanded", String(open));
  };

  $$("[data-view-target]", shell).forEach((button) => button.addEventListener("click", () => {
    switchView(button.dataset.viewTarget);
    setSidebarOpen(false);
  }));

  const toggle = $("[data-sidebar-toggle]", shell);
  toggle?.addEventListener("click", () => setSidebarOpen(!shell.classList.contains("sidebar-open")));
  $("[data-sidebar-close]", shell)?.addEventListener("click", () => setSidebarOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setSidebarOpen(false);
  });

  const formatBytes = (bytes) => {
    if (!bytes) return "0 B";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  };
  const formatDate = (iso) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  const formatDateLong = (iso) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  const formatNumber = (value) => Number(value || 0).toLocaleString();
  const relativeTime = (iso) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    const seconds = Math.round((date.getTime() - Date.now()) / 1000);
    const units = [
      ["year", 31536000], ["month", 2592000], ["week", 604800],
      ["day", 86400], ["hour", 3600], ["minute", 60],
    ];
    for (const [unit, size] of units) {
      if (Math.abs(seconds) >= size) {
        if (typeof Intl !== "undefined" && Intl.RelativeTimeFormat) {
          return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(Math.round(seconds / size), unit);
        }
        return formatDate(iso);
      }
    }
    return "just now";
  };
  const emptyNode = (message) => {
    const node = document.createElement("div");
    node.className = "dash-empty";
    node.textContent = message;
    return node;
  };
  const statusClass = (status) => ({
    COMPLETED: "success", FAILED: "danger", PROCESSING: "warning", VALIDATING: "warning", CANCELLED: "neutral",
    PAID: "success", PENDING: "warning", CREATED: "warning", FAILED_PAYMENT: "danger", REFUNDED: "neutral", EXPIRED: "neutral",
  }[status] || "neutral");

  const badge = (status) => {
    const span = document.createElement("span");
    span.className = `badge badge--${statusClass(status)}`;
    span.innerHTML = '<span class="badge__dot"></span>';
    const label = String(status || "UNKNOWN").toLowerCase().replace(/_/g, " ");
    span.append(document.createTextNode(label.charAt(0).toUpperCase() + label.slice(1)));
    return span;
  };

  const resultCell = (job) => {
    const cell = document.createElement("td");
    cell.className = "text-right";
    if (job.can_download && job.download_url) {
      const link = document.createElement("a");
      link.className = "btn btn--ghost btn--sm";
      link.href = job.download_url;
      link.innerHTML = '<svg aria-hidden="true"><use href="#i-download"/></svg>';
      link.append(document.createTextNode(" Download"));
      link.setAttribute("aria-label", `Download ${job.output_name || "result"}`);
      cell.append(link);
    } else {
      const span = document.createElement("span");
      span.className = "text-xs subtle";
      span.textContent = job.status === "FAILED" ? (job.error || "Failed") : "—";
      cell.append(span);
    }
    return cell;
  };

  const jobRow = (job, compact = false) => {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    const nameWrap = document.createElement("div");
    nameWrap.className = "truncate";
    nameWrap.textContent = job.source_names?.join(", ") || "Untitled";
    name.append(nameWrap);
    const detail = document.createElement("div");
    detail.className = "text-xs subtle";
    detail.textContent = `${job.source_count} file${job.source_count === 1 ? "" : "s"} · ${formatBytes(job.total_bytes)}`;
    name.append(detail);
    row.append(name);
    const tool = document.createElement("td");
    tool.textContent = job.tool_name;
    row.append(tool);
    const status = document.createElement("td");
    status.append(badge(job.status));
    row.append(status);
    const created = document.createElement("td");
    created.className = "text-sm muted";
    created.textContent = formatDate(job.created_at);
    row.append(created);
    row.append(resultCell(job));
    void compact;
    return row;
  };

  const setText = (selector, text) => {
    $$(selector, shell).forEach((node) => { node.textContent = text; });
  };
  const setWidth = (selector, percent) => {
    $$(selector, shell).forEach((node) => { node.style.width = `${Math.max(0, Math.min(100, percent))}%`; });
  };
  const meterPercent = (used, limit) => (limit === null || limit === undefined ? 100 : Math.min(100, Math.round((used / Math.max(1, limit)) * 100)));

  const renderActivityChart = (daily) => {
    const root = $("[data-activity-chart]", shell);
    if (!root) return;
    const days = Array.isArray(daily) ? daily : [];
    const weekTotal = days.reduce((sum, day) => sum + Number(day.total || 0), 0);
    setText("[data-week-total]", `${formatNumber(weekTotal)} this week`);
    root.replaceChildren();
    if (!days.length) {
      root.append(emptyNode("No activity data is available yet."));
      return;
    }
    const max = Math.max(1, ...days.map((day) => Number(day.total || 0)));
    days.forEach((day) => {
      const total = Math.max(0, Number(day.total || 0));
      const completed = Math.max(0, Number(day.completed || 0));
      const failed = Math.max(0, Number(day.failed || 0));
      const other = Math.max(0, total - completed - failed);
      const col = document.createElement("div");
      col.className = "dash-chart__col";
      const dateValue = String(day.date || "");
      let label = dateValue.slice(5) || "—";
      const parsed = new Date(`${dateValue}T00:00:00`);
      if (!Number.isNaN(parsed.getTime()) && dateValue) {
        label = parsed.toLocaleDateString(undefined, { weekday: "short" });
      }
      col.title = `${dateValue || "Day"}: ${completed} completed, ${failed} failed, ${other} other`;
      col.setAttribute("aria-label", col.title);

      const track = document.createElement("div");
      track.className = "dash-chart__track";
      const stack = document.createElement("div");
      stack.className = "dash-chart__stack";
      const addSegment = (className, count) => {
        if (count <= 0) return;
        const segment = document.createElement("span");
        segment.className = `dash-chart__seg ${className}`;
        segment.style.flexGrow = String(count);
        stack.append(segment);
      };
      addSegment("dash-chart__seg--done", completed);
      addSegment("dash-chart__seg--failed", failed);
      addSegment("dash-chart__seg--other", other);
      if (total > 0 && total < max) {
        const spacer = document.createElement("span");
        spacer.style.flexGrow = String(max - total);
        spacer.setAttribute("aria-hidden", "true");
        stack.append(spacer);
      }
      if (!total) {
        const baseline = document.createElement("span");
        baseline.className = "dash-chart__seg dash-chart__seg--other";
        baseline.style.flexGrow = "0";
        baseline.style.minHeight = "3px";
        baseline.style.opacity = "0.45";
        stack.append(baseline);
      }
      track.append(stack);
      col.append(track);

      const count = document.createElement("span");
      count.className = "dash-chart__count";
      count.textContent = String(total);
      col.append(count);

      const labelNode = document.createElement("span");
      labelNode.className = "dash-chart__label";
      labelNode.textContent = label;
      col.append(labelNode);
      root.append(col);
    });
  };

  const renderTopTools = (tools) => {
    const root = $("[data-top-tools]", shell);
    if (!root) return;
    const items = Array.isArray(tools) ? tools : [];
    root.replaceChildren();
    if (!items.length) {
      root.append(emptyNode("No tools used yet. Run a conversion and your most-used tools will appear here."));
      return;
    }
    const max = Math.max(1, ...items.map((tool) => Number(tool.total || 0)));
    items.forEach((tool, index) => {
      const row = document.createElement(tool.toolId ? "a" : "div");
      row.className = "dash-tool";
      if (tool.toolId) {
        row.href = `/tools/${encodeURIComponent(tool.toolId)}`;
        row.setAttribute("aria-label", `Open ${tool.name || tool.toolId}`);
      }
      const rank = document.createElement("span");
      rank.className = "dash-tool__rank";
      rank.textContent = `#${index + 1}`;
      const body = document.createElement("span");
      body.className = "dash-tool__body";
      const name = document.createElement("span");
      name.className = "dash-tool__name";
      name.textContent = tool.name || tool.toolId || "Unknown tool";
      const bar = document.createElement("span");
      bar.className = "dash-tool__bar";
      const fill = document.createElement("span");
      fill.style.width = `${Math.max(6, Math.round((Number(tool.total || 0) / max) * 100))}%`;
      bar.append(fill);
      body.append(name, bar);
      const meta = document.createElement("span");
      meta.className = "dash-tool__meta";
      const total = document.createElement("strong");
      total.textContent = formatNumber(tool.total);
      meta.append(total, document.createTextNode(`${formatNumber(tool.completed)} completed`));
      row.append(rank, body, meta);
      root.append(row);
    });
  };

  const setStats = (data) => {
    const total = Number(data.total || 0);
    const completed = Number(data.completed || 0);
    const failed = Number(data.failed || 0);
    const active = Number(data.active || 0);
    const successRate = Number(data.successRate || 0);
    const values = {
      total: formatNumber(total),
      completed: formatNumber(completed),
      failed: formatNumber(failed),
      output: formatBytes(data.outputBytes || 0),
    };
    Object.entries(values).forEach(([key, value]) => {
      const node = $(`[data-stat="${key}"]`, shell);
      if (node) node.textContent = value;
    });
    setText("[data-stat-note='total']", `${formatBytes(data.inputBytes || 0)} uploaded all time`);
    setText("[data-stat-note='completed']", `${successRate}% success rate`);
    setText("[data-stat-note='failed']", active ? `${formatNumber(active)} in progress` : "No jobs in progress");
    setText("[data-stat-note='output']", `${formatNumber(failed)} failed · ${formatNumber(completed)} completed`);
    setText("[data-success-rate]", `${successRate}%`);
    renderActivityChart(data.daily);
    renderTopTools(data.byTool);
    if (!state.plan) {
      setText("[data-plan]", `${data.plan || "Free"} plan`);
      setText("[data-usage-count]", `${formatNumber(completed)} completed`);
      setWidth("[data-usage-bar]", Math.min(100, total * 2));
    }
  };

  const loadStats = async () => {
    try {
      const response = await fetch("/api/me/stats", { headers: { Accept: "application/json" }, cache: "no-store" });
      if (!response.ok) throw new Error("Stats unavailable");
      setStats(await response.json());
    } catch (_error) {
      const chart = $("[data-activity-chart]", shell);
      const tools = $("[data-top-tools]", shell);
      if (chart) chart.replaceChildren(emptyNode("Activity insights are temporarily unavailable."));
      if (tools) tools.replaceChildren(emptyNode("Tool insights are temporarily unavailable."));
      window.Fileora?.toast("Could not load your statistics.", "error", "Dashboard");
    }
  };

  const renderActivity = (events) => {
    const root = $("[data-activity-list]", shell);
    if (!root) return;
    const items = Array.isArray(events) ? events : [];
    root.replaceChildren();
    if (!items.length) {
      root.append(emptyNode("No account activity yet. Security events will appear here."));
      setText("[data-last-password-change]", "No password change recorded");
      return;
    }
    items.forEach((item) => {
      const type = String(item.type || "event");
      const row = document.createElement("div");
      row.className = "dash-activity__item";
      const dot = document.createElement("span");
      dot.className = "dash-activity__dot";
      if (/^(password|sessions|profile|login|logout|security|mfa)/.test(type)) dot.classList.add("is-security");
      else if (/(fail|error|ban|revok|warn|block)/.test(type)) dot.classList.add("is-warning");
      const body = document.createElement("div");
      body.className = "dash-activity__body";
      const title = document.createElement("div");
      title.className = "dash-activity__title";
      title.textContent = item.message || type.replace(/_/g, " ");
      const meta = document.createElement("div");
      meta.className = "dash-activity__meta";
      const typeLabel = document.createElement("span");
      typeLabel.textContent = type.replace(/_/g, " ");
      const time = document.createElement("time");
      if (item.createdAt) time.dateTime = String(item.createdAt);
      time.title = formatDateLong(item.createdAt);
      time.textContent = relativeTime(item.createdAt);
      meta.append(typeLabel, document.createTextNode("·"), time);
      if (item.ip) {
        const ip = document.createElement("code");
        ip.textContent = item.ip;
        meta.append(document.createTextNode("·"), ip);
      }
      body.append(title, meta);
      row.append(dot, body);
      root.append(row);
    });
    const changed = items.find((item) => item.type === "password_changed" || item.type === "password_reset");
    setText("[data-last-password-change]", changed ? formatDateLong(changed.createdAt) : "No password change recorded");
  };

  const loadActivity = async (silent = false) => {
    try {
      const response = await fetch("/api/me/activity", { headers: { Accept: "application/json" }, cache: "no-store" });
      if (!response.ok) throw new Error("Activity unavailable");
      const data = await response.json();
      state.activityLoaded = true;
      renderActivity(data.events);
    } catch (_error) {
      const root = $("[data-activity-list]", shell);
      if (root) root.replaceChildren(emptyNode("Account activity is temporarily unavailable."));
      if (!silent) window.Fileora?.toast("Could not load account activity.", "error", "Dashboard");
    }
  };

  const loadRecent = async () => {
    try {
      const response = await fetch("/api/me/jobs?per_page=5", { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("History unavailable");
      const data = await response.json();
      const body = $("[data-recent-body]", shell);
      body.replaceChildren();
      if (!data.jobs.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.className = "text-center muted text-sm";
        cell.textContent = "No conversions yet. Choose a tool to get started.";
        row.append(cell); body.append(row);
        return;
      }
      data.jobs.forEach((job) => body.append(jobRow(job, true)));
    } catch (_error) {
      window.Fileora?.toast("Could not load recent conversions.", "error", "Dashboard");
    }
  };

  const history = { page: 1, perPage: 10, query: "", status: "all" };
  const loadHistory = async () => {
    const body = $("[data-history-body]", shell);
    body.innerHTML = '<tr><td colspan="5"><div class="skeleton skeleton--line"></div></td></tr>';
    const params = new URLSearchParams({ page: history.page, per_page: history.perPage, q: history.query, status: history.status });
    try {
      const response = await fetch(`/api/me/jobs?${params}`, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("History unavailable");
      const data = await response.json();
      body.replaceChildren();
      if (!data.jobs.length) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 5;
        cell.className = "text-center muted text-sm";
        cell.textContent = "No conversions match these filters.";
        row.append(cell); body.append(row);
      } else {
        data.jobs.forEach((job) => body.append(jobRow(job)));
      }
      const start = data.total ? (data.page - 1) * data.perPage + 1 : 0;
      const end = Math.min(data.page * data.perPage, data.total);
      $("[data-history-range]", shell).textContent = `${start}–${end} of ${data.total}`;
      $("[data-history-page]", shell).textContent = `${data.page} / ${Math.max(1, Math.ceil(data.total / data.perPage))}`;
      $("[data-history-total]", shell).textContent = `${data.total} job${data.total === 1 ? "" : "s"}`;
      $("[data-history-prev]", shell).disabled = data.page <= 1;
      $("[data-history-next]", shell).disabled = end >= data.total;
    } catch (_error) {
      body.replaceChildren();
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.className = "text-center text-sm";
      cell.textContent = "Could not load conversion history.";
      row.append(cell); body.append(row);
    }
  };

  const csvCell = (value) => `"${String(value ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportHistoryCsv = async () => {
    const button = $("[data-history-export]", shell);
    if (!button || button.disabled) return;
    button.disabled = true;
    button.classList.add("is-loading");
    try {
      const jobs = [];
      let cursor = null;
      let pages = 0;
      const params = new URLSearchParams({ per_page: "100", status: history.status });
      if (history.query) params.set("q", history.query);
      do {
        if (cursor) params.set("cursor", cursor);
        else params.delete("cursor");
        const response = await fetch(`/api/me/jobs?${params}`, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("Export unavailable");
        const data = await response.json();
        if (Array.isArray(data.jobs)) jobs.push(...data.jobs);
        cursor = data.nextCursor || null;
        pages += 1;
      } while (cursor && pages < 20);
      const header = ["Created", "Tool", "Status", "Source files", "Input bytes", "Output bytes", "Output name", "Download URL"];
      const rows = jobs.map((job) => [
        job.created_at || "",
        job.tool_name || job.tool || "",
        job.status || "",
        (job.source_names || []).join("; "),
        Number(job.total_bytes || 0),
        Number(job.output_bytes || 0),
        job.output_name || "",
        job.download_url || "",
      ]);
      const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
      const stamp = new Date().toISOString().slice(0, 10);
      downloadBlob(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }), `fileora-conversions-${stamp}.csv`);
      window.Fileora?.toast(`Exported ${jobs.length} conversion${jobs.length === 1 ? "" : "s"}.`, "success", "Export");
    } catch (_error) {
      window.Fileora?.toast("Could not export conversion history.", "error", "Export");
    } finally {
      button.disabled = false;
      button.classList.remove("is-loading");
    }
  };

  let searchTimer;
  $("[data-history-search]", shell)?.addEventListener("input", (event) => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => { history.query = event.target.value.trim(); history.page = 1; loadHistory(); }, 250);
  });
  $("[data-history-status]", shell)?.addEventListener("change", (event) => { history.status = event.target.value; history.page = 1; loadHistory(); });
  $("[data-history-refresh]", shell)?.addEventListener("click", () => { loadStats(); loadRecent(); loadHistory(); loadActivity(true); });
  $("[data-history-export]", shell)?.addEventListener("click", () => void exportHistoryCsv());
  $("[data-history-prev]", shell)?.addEventListener("click", () => { if (history.page > 1) { history.page -= 1; loadHistory(); } });
  $("[data-history-next]", shell)?.addEventListener("click", () => { history.page += 1; loadHistory(); });

  /* ------------------------------- Plan state ------------------------------ */

  const effectiveTier = () => {
    const plan = state.plan || {};
    if (plan.planTier) return String(plan.planTier).toUpperCase();
    return plan.effective === "PRO" ? "PRO_10" : "FREE";
  };

  const effectiveCycle = () => {
    const plan = state.plan || {};
    if (effectiveTier() === "FREE") return null;
    if (plan.billingCycle === "yearly" || plan.billingCycle === "monthly") return plan.billingCycle;
    const label = `${plan.planLabel || ""} ${plan.name || ""} ${plan.planName || ""}`.toLowerCase();
    return label.includes("yearly") || label.includes("annual") ? "yearly" : "monthly";
  };

  const applyPlan = () => {
    const plan = state.plan || {};
    const user = state.user || {};
    const tier = effectiveTier();
    const cycle = effectiveCycle();
    const isPaid = tier !== "FREE";
    const isYearly = isPaid && tier === "PRO_10" && cycle === "yearly";
    const rawLabel = String(plan.planLabel || plan.planName || plan.name || user.plan || "Free").trim() || "Free";
    const planLabel = plan.admin && rawLabel.toLowerCase() === "free" ? "Pro (Admin)" : rawLabel;
    const statusRaw = String(plan.subscriptionStatus || (isPaid ? "ACTIVE" : "INACTIVE")).toUpperCase();
    const statusLabel = statusRaw === "ACTIVE"
      ? (isPaid ? "Active" : "Active (Free)")
      : statusRaw === "EXPIRED" ? "Expired" : statusRaw === "REVOKED" ? "Revoked" : "Inactive";
    const price = isYearly ? YEARLY_PRICE : (PLAN_PRICES[tier] || PLAN_PRICES.FREE);
    const expiry = plan.currentPeriodEnd
      ? formatDateLong(plan.currentPeriodEnd)
      : (isPaid ? "—" : "Never expires");
    const cycleLabel = cycle === "yearly" ? "Annual · 365 days" : cycle === "monthly" ? "Monthly · 30 days" : "No billing cycle";
    const adsLabel = plan.adFree ? "Ad-free" : "Ads shown on Free plan";
    const renewalLabel = isPaid ? "No auto-renew — one-time purchase" : "No paid renewal";

    setText("[data-plan-name]", planLabel);
    setText("[data-plan-pill-text]", `${planLabel} plan`);
    setText("[data-plan-tier]", `Tier ${tier}${plan.admin ? " · Admin" : ""}${plan.enforced === false ? " · Preview" : ""}`);
    setText("[data-plan-status]", statusLabel);
    setText("[data-plan-cycle]", cycleLabel);
    setText("[data-plan-ads]", adsLabel);
    setText("[data-plan-expiry]", expiry);
    setText("[data-plan-renewal]", renewalLabel);
    setText("[data-plan-price]", price.price);
    setText("[data-plan-period]", price.period);
    setText("[data-plan-price-note]", isPaid ? price.note : (plan.paymentsEnabled ? price.note : "Online checkout is currently unavailable."));

    setText("[data-plan-email]", user.email || plan.email || "");
    setText("[data-account-email]", user.email || "");
    setText("[data-account-plan]", planLabel);
    setText("[data-account-tier]", tier);
    setText("[data-account-status]", statusLabel);
    setText("[data-account-role]", String(user.role || "User").replace(/^./, (c) => c.toUpperCase()));
    setText("[data-account-cycle]", cycleLabel);
    setText("[data-account-expiry]", expiry);
    setText("[data-account-ads]", adsLabel);
    $$("[data-account-since]", shell).forEach((node) => {
      const raw = user.created_at || node.textContent || "";
      node.textContent = raw ? String(raw).slice(0, 10) : "—";
    });
    $$("[data-profile-plan]", shell).forEach((node) => { node.value = planLabel; });
    setText("[data-plan]", `${planLabel} plan`);

    const statusBadge = $("[data-plan-status]", shell);
    if (statusBadge) statusBadge.classList.toggle("is-active", statusRaw === "ACTIVE" || (!isPaid && statusRaw !== "EXPIRED"));
    const pill = $("[data-plan-pill]", shell);
    if (pill) {
      pill.classList.toggle("is-paid", isPaid);
      pill.classList.toggle("is-yearly", isYearly);
    }

    const daily = plan.dailyTasks;
    const usedToday = Math.max(0, Number(plan.usedToday || 0));
    const remaining = daily === null || daily === undefined ? null : Math.max(0, Number(plan.remaining ?? (daily - usedToday)));
    const blocked = daily !== null && daily !== undefined && remaining <= 0;
    const dailyPct = daily === null || daily === undefined ? 100 : meterPercent(usedToday, daily);
    if (daily === null || daily === undefined) {
      setText("[data-usage-count]", `${usedToday} cloud tasks today - unlimited`);
    } else if (blocked) {
      setText("[data-usage-count]", `${usedToday} of ${daily} cloud tasks used today - daily limit reached. Come back tomorrow or upgrade.`);
    } else {
      setText("[data-usage-count]", `${usedToday} of ${daily} cloud tasks today - ${remaining} remaining`);
    }
    setText("[data-usage-daily]", daily === null || daily === undefined ? "Unlimited" : `${usedToday} / ${daily}${blocked ? " (limit reached)" : ` (${remaining} left)`}`);
    setWidth("[data-usage-daily-bar]", dailyPct);
    setWidth("[data-usage-bar]", dailyPct);
    const countNode = $("[data-usage-count]", shell);
    if (countNode) countNode.style.color = blocked ? "#b91c1c" : "";

    const highLimit = plan.highToolsPerDay;
    const highUsed = Math.max(0, Number(plan.highToolsUsedToday || 0));
    setText("[data-usage-high]", highLimit === null || highLimit === undefined ? "Unlimited" : `${highUsed} / ${highLimit}`);
    setWidth("[data-usage-high-bar]", highLimit === null || highLimit === undefined ? 100 : meterPercent(highUsed, highLimit));

    const maxFileMb = Number(plan.maxFileMb || 0);
    setText("[data-usage-files]", maxFileMb ? `${maxFileMb} MB` : "—");
    setWidth("[data-usage-files-bar]", maxFileMb ? (maxFileMb / 500) * 100 : 0);
    setText("[data-usage-batch]", plan.batch ? `Batch up to ${plan.batch} files · ${plan.historyDays || 0}-day history.` : "");

    const displayName = user.name || "";
    if (displayName) {
      setText("[data-profile-display-name]", displayName);
      $$("[data-avatar], [data-avatar-large]", shell).forEach((node) => { node.textContent = displayName.slice(0, 1).toUpperCase(); });
    }
    refreshCheckoutButtons();
  };

  const planKeyFor = (tier, cycle) => `${String(tier).toUpperCase()}:${tier === "PRO_10" ? cycle : "monthly"}`;
  const currentPlanKey = () => {
    if (!state.plan) return null;
    return planKeyFor(effectiveTier(), effectiveCycle() || "monthly");
  };

  const refreshCheckoutButtons = () => {
    const plan = state.plan;
    $$("[data-checkout-plan]", shell).forEach((button) => {
      const tier = String(button.dataset.checkoutPlan || "").toUpperCase();
      const cycle = button.dataset.checkoutCycle === "yearly" ? "yearly" : "monthly";
      const key = planKeyFor(tier, cycle);
      const label = button.dataset.checkoutLabel || button.dataset.defaultLabel || button.textContent.trim();
      if (!button.dataset.defaultLabel) button.dataset.defaultLabel = label;
      button.classList.remove("is-current");
      if (busyCheckout === key) return;
      if (!plan) {
        button.disabled = true;
        button.textContent = button.dataset.defaultLabel;
        return;
      }
      if (currentPlanKey() === key) {
        button.disabled = true;
        button.textContent = "Current plan";
        button.classList.add("is-current");
        button.removeAttribute("title");
        return;
      }
      if (!plan.paymentsEnabled) {
        button.disabled = true;
        button.textContent = "Checkout unavailable";
        button.title = "Online checkout is currently unavailable.";
        return;
      }
      button.disabled = false;
      button.textContent = button.dataset.defaultLabel;
      button.removeAttribute("title");
    });
  };

  const loadCashfreeSdk = async () => {
    if (window.Cashfree) return;
    await new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-cashfree-sdk="1"]');
      if (existing) {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", () => reject(new Error("The payment SDK could not be loaded.")), { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
      script.async = true;
      script.dataset.cashfreeSdk = "1";
      script.onload = resolve;
      script.onerror = () => reject(new Error("The payment SDK could not be loaded."));
      document.head.appendChild(script);
    });
  };

  const startCheckout = async (button) => {
    if (busyCheckout) return;
    const tier = String(button.dataset.checkoutPlan || "").toUpperCase();
    const cycle = button.dataset.checkoutCycle === "yearly" ? "yearly" : "monthly";
    const key = planKeyFor(tier, cycle);
    busyCheckout = key;
    button.disabled = true;
    button.classList.add("is-busy");
    button.textContent = "Starting secure checkout…";
    try {
      const response = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf, Accept: "application/json" },
        body: JSON.stringify({ provider: "cashfree", planTier: tier, billingCycle: cycle }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.href = `/login?next=${encodeURIComponent("/dashboard#pricing")}`;
        return;
      }
      if (!response.ok) throw new Error(data.error || "Checkout could not be started. Please try again.");
      if (data.paymentSessionId) {
        await loadCashfreeSdk();
        const cashfree = window.Cashfree?.({ mode: data.mode === "production" ? "production" : "sandbox" });
        if (!cashfree) throw new Error("The payment SDK is unavailable in this browser.");
        window.Fileora?.toast("Opening secure Cashfree checkout…", "success", "Checkout");
        cashfree.checkout({ paymentSessionId: data.paymentSessionId, redirectTarget: "_self" });
        window.setTimeout(() => {
          if (busyCheckout === key) {
            busyCheckout = null;
            button.classList.remove("is-busy");
            refreshCheckoutButtons();
          }
        }, 45000);
        return;
      }
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      throw new Error("The payment provider returned no checkout session. Please try again.");
    } catch (error) {
      window.Fileora?.toast(error instanceof Error ? error.message : "Checkout could not be started.", "error", "Checkout");
      busyCheckout = null;
      button.classList.remove("is-busy");
      refreshCheckoutButtons();
    }
  };

  $$("[data-checkout-plan]", shell).forEach((button) => {
    button.addEventListener("click", () => void startCheckout(button));
  });

  /* ---------------------------- Payments & orders -------------------------- */

  const setOrdersVisibility = (hasPaid) => {
    const tableWrap = $("[data-orders-table-wrap]", shell);
    const empty = $("[data-orders-empty]", shell);
    if (tableWrap) tableWrap.hidden = !hasPaid;
    if (empty) empty.hidden = hasPaid;
  };

  const renderOrders = () => {
    const body = $("[data-orders-body]", shell);
    if (!body) return;
    const paidOrders = state.orders
      .filter((order) => order.status === "PAID")
      .sort((left, right) => {
        const leftTime = new Date(left.paid_at || left.created_at).getTime();
        const rightTime = new Date(right.paid_at || right.created_at).getTime();
        return rightTime - leftTime;
      });
    const totalPaise = paidOrders.reduce((sum, order) => sum + Number(order.amount_paise || 0), 0);
    const currency = paidOrders[0]?.currency || "INR";
    const currencySymbol = currency === "INR" ? "₹" : `${currency} `;
    const planTier = effectiveTier();
    const tierLabel = PLAN_TIER_LABELS[planTier] || planTier.replace(/_/g, " ");
    const cycle = effectiveCycle();
    const planLabel = !state.plan ? "—" : tierLabel === "Free" ? "Free" : `${tierLabel} · ${cycle === "yearly" ? "yearly" : "30 days"}`;
    setText("[data-orders-total]", String(paidOrders.length));
    setText("[data-orders-paid]", paidOrders.length ? `${currencySymbol}${(totalPaise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "—");
    setText("[data-orders-latest]", paidOrders.length ? formatDate(paidOrders[0].paid_at || paidOrders[0].created_at) : "—");
    setText("[data-orders-plan]", planLabel);
    setText("[data-orders-sub]", `${paidOrders.length} paid receipt${paidOrders.length === 1 ? "" : "s"}`);
    setOrdersVisibility(paidOrders.length > 0);

    body.replaceChildren();
    if (!paidOrders.length) return;
    paidOrders.forEach((order) => {
      const row = document.createElement("tr");
      const date = document.createElement("td");
      date.textContent = formatDate(order.paid_at || order.created_at);
      row.append(date);

      const plan = document.createElement("td");
      plan.textContent = order.plan || "—";
      row.append(plan);

      const cycle = document.createElement("td");
      const yearly = order.billingCycle === "yearly" || Number(order.duration_days || 0) >= 365;
      cycle.textContent = yearly ? "Yearly · 365 days" : `Monthly · ${Number(order.duration_days || 30)} days`;
      row.append(cycle);

      const amount = document.createElement("td");
      const orderCurrency = order.currency || "INR";
      amount.textContent = `${orderCurrency === "INR" ? "₹" : `${orderCurrency} `}${(Number(order.amount_paise || 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
      row.append(amount);

      const status = document.createElement("td");
      status.append(badge(order.status));
      row.append(status);

      const reference = document.createElement("td");
      const code = document.createElement("code");
      code.textContent = order.order_id || "—";
      reference.append(code);
      row.append(reference);

      const receipt = document.createElement("td");
      receipt.className = "text-right";
      const link = document.createElement("a");
      link.className = "btn btn--ghost btn--sm";
      link.href = `/api/billing/orders/${encodeURIComponent(order.order_id)}/receipt`;
      link.innerHTML = '<svg aria-hidden="true"><use href="#i-download"/></svg>';
      link.append(document.createTextNode(" PDF"));
      link.setAttribute("aria-label", `Download receipt for ${order.order_id}`);
      receipt.append(link);
      row.append(receipt);
      body.append(row);
    });
  };

  const loadOrders = async (force = false) => {
    if (ordersLoading) return;
    if (state.ordersLoaded && !force) { renderOrders(); return; }
    ordersLoading = true;
    const body = $("[data-orders-body]", shell);
    if (body && force) body.innerHTML = '<tr><td colspan="7"><div class="skeleton skeleton--line"></div></td></tr>';
    try {
      const response = await fetch("/api/billing/orders", { headers: { Accept: "application/json" }, cache: "no-store" });
      if (!response.ok) throw new Error("Orders unavailable");
      const data = await response.json();
      state.orders = Array.isArray(data.orders) ? data.orders : [];
      state.ordersLoaded = true;
      renderOrders();
    } catch (_error) {
      const tableWrap = $("[data-orders-table-wrap]", shell);
      const empty = $("[data-orders-empty]", shell);
      if (tableWrap) tableWrap.hidden = false;
      if (empty) empty.hidden = true;
      if (body) {
        body.replaceChildren();
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 7;
        cell.className = "text-center text-sm";
        cell.textContent = "Could not load payment history.";
        row.append(cell); body.append(row);
      }
      window.Fileora?.toast("Could not load payment history.", "error", "Payments");
    } finally {
      ordersLoading = false;
    }
  };

  $("[data-orders-refresh]", shell)?.addEventListener("click", () => void loadOrders(true));

  const loadSession = async () => {
    try {
      const response = await fetch("/api/session", { headers: { Accept: "application/json" }, cache: "no-store" });
      if (!response.ok) throw new Error("Session unavailable");
      const data = await response.json();
      state.plan = data.plan || {};
      state.user = data.user || null;
      if (state.user?.csrfToken) { /* session cookie token stays in meta */ }
      applyPlan();
      loadOrders();
    } catch (_error) {
      refreshCheckoutButtons();
      window.Fileora?.toast("Could not load your plan details.", "error", "Dashboard");
    }
  };

  /* ------------------------------- Profile/security ------------------------ */

  const submitJson = async (url, payload) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not save changes.");
    return data;
  };

  const revokeButton = $("[data-revoke-sessions]", shell);
  revokeButton?.addEventListener("click", async () => {
    if (revokeButton.disabled) return;
    if (typeof window.confirm === "function" && !window.confirm("Sign out every other browser and mobile app? Your current browser will stay signed in.")) return;
    const status = $("[data-revoke-status]", shell);
    if (status) status.textContent = "Signing out other sessions…";
    revokeButton.classList.add("is-loading");
    try {
      const data = await submitJson("/api/account/sessions/revoke", {});
      if (status) status.textContent = `Other sessions signed out ${formatDate(data.revokedAt || new Date().toISOString())}`;
      window.Fileora?.toast("All other sessions were signed out.", "success", "Security");
      await loadActivity(true);
    } catch (error) {
      if (status) status.textContent = error instanceof Error ? error.message : "Could not sign out other sessions.";
      window.Fileora?.toast(error instanceof Error ? error.message : "Could not sign out other sessions.", "error", "Security");
    } finally {
      revokeButton.classList.remove("is-loading");
    }
  });

  const profileForm = $("[data-profile-form]", shell);
  profileForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const error = $("[data-profile-error]", shell);
    error.hidden = true;
    const button = $("button[type=submit]", profileForm);
    button.classList.add("is-loading");
    try {
      const data = await submitJson("/api/account/profile", {
        name: $("#profile-name", shell).value, email: $("#profile-email", shell).value,
      });
      if (state.user) {
        state.user.name = data.user.name;
        state.user.email = data.user.email;
      }
      $(".app-header__sub", shell).textContent = `Signed in as ${data.user.email}`;
      setText("[data-profile-display-name]", data.user.name);
      setText("[data-account-email]", data.user.email);
      setText("[data-plan-email]", data.user.email);
      $$("[data-avatar], [data-avatar-large]", shell).forEach((node) => { node.textContent = data.user.name.slice(0, 1).toUpperCase(); });
      window.Fileora?.toast("Profile updated.", "success", "Saved");
      loadActivity(true);
    } catch (err) {
      error.textContent = err.message; error.hidden = false;
    } finally { button.classList.remove("is-loading"); }
  });

  const passwordForm = $("[data-password-form]", shell);
  passwordForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const error = $("[data-password-error]", shell);
    error.hidden = true;
    const button = $("button[type=submit]", passwordForm);
    button.classList.add("is-loading");
    try {
      await submitJson("/api/account/password", {
        current: $("#current-password", shell).value, new: $("#new-password", shell).value,
      });
      passwordForm.reset();
      window.Fileora?.toast("Password updated.", "success", "Saved");
      loadActivity(true);
    } catch (err) {
      error.textContent = err.message; error.hidden = false;
    } finally { button.classList.remove("is-loading"); }
  });

  const refreshAll = () => Promise.allSettled([
    loadSession(),
    loadStats(),
    loadRecent(),
    loadHistory(),
    loadActivity(true),
    state.ordersLoaded ? loadOrders(true) : Promise.resolve(),
  ]);

  const refreshButton = $("[data-dashboard-refresh]", shell);
  refreshButton?.addEventListener("click", async () => {
    if (refreshButton.disabled) return;
    refreshButton.disabled = true;
    refreshButton.classList.add("is-loading");
    try {
      await refreshAll();
      window.Fileora?.toast("Dashboard refreshed.", "success", "Dashboard");
    } finally {
      refreshButton.disabled = false;
      refreshButton.classList.remove("is-loading");
    }
  });

  window.addEventListener("hashchange", () => {
    const next = window.location.hash.replace("#", "");
    if (viewTitles[next]) switchView(next);
  });

  const initial = window.location.hash.replace("#", "");
  switchView(viewTitles[initial] ? initial : "overview");
  loadSession();
  loadStats();
  loadRecent();
  loadHistory();
  loadActivity();
})();
