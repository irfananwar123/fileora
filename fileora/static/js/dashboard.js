/* Fileora user dashboard — all data comes from real backend APIs. */
(() => {
  "use strict";

  const shell = document.querySelector("[data-dashboard]");
  if (!shell) return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const csrf = $('meta[name="csrf-token"]')?.content || "";
  const viewTitles = { overview: "Overview", history: "Conversions", settings: "Settings" };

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
    if (name === "settings") $("#settings", shell)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  $$("[data-view-target]", shell).forEach((button) => button.addEventListener("click", () => {
    switchView(button.dataset.viewTarget);
    if (shell.classList.contains("sidebar-open")) shell.classList.remove("sidebar-open");
  }));

  const toggle = $("[data-sidebar-toggle]", shell);
  toggle?.addEventListener("click", () => shell.classList.toggle("sidebar-open"));
  $("[data-sidebar-close]", shell)?.addEventListener("click", () => shell.classList.remove("sidebar-open"));

  const formatBytes = (bytes) => {
    if (!bytes) return "0 B";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  };
  const formatDate = (iso) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  const statusClass = (status) => ({
    COMPLETED: "success", FAILED: "danger", PROCESSING: "warning", VALIDATING: "warning", CANCELLED: "neutral",
  }[status] || "neutral");

  const badge = (status) => {
    const span = document.createElement("span");
    span.className = `badge badge--${statusClass(status)}`;
    span.innerHTML = '<span class="badge__dot"></span>';
    span.append(document.createTextNode(status.charAt(0) + status.slice(1).toLowerCase()));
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

  const setStats = (data) => {
    const values = {
      total: String(data.total || 0),
      completed: String(data.completed || 0),
      failed: String(data.failed || 0),
      output: formatBytes(data.outputBytes || 0),
    };
    Object.entries(values).forEach(([key, value]) => {
      const node = $(`[data-stat="${key}"]`, shell);
      if (node) node.textContent = value;
    });
    const plan = $("[data-plan]", shell);
    if (plan) plan.textContent = `${data.plan || "Free"} plan`;
    const usage = $("[data-usage-count]", shell);
    if (usage) usage.textContent = `${data.completed || 0} completed`;
    const bar = $("[data-usage-bar]", shell);
    if (bar) bar.style.width = `${Math.min(100, (data.total || 0) * 2)}%`;
  };

  const loadStats = async () => {
    try {
      const response = await fetch("/api/me/stats", { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("Stats unavailable");
      setStats(await response.json());
    } catch (_error) {
      window.Fileora?.toast("Could not load your statistics.", "error", "Dashboard");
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

  let searchTimer;
  $("[data-history-search]", shell)?.addEventListener("input", (event) => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => { history.query = event.target.value.trim(); history.page = 1; loadHistory(); }, 250);
  });
  $("[data-history-status]", shell)?.addEventListener("change", (event) => { history.status = event.target.value; history.page = 1; loadHistory(); });
  $("[data-history-refresh]", shell)?.addEventListener("click", () => { loadStats(); loadRecent(); loadHistory(); });
  $("[data-history-prev]", shell)?.addEventListener("click", () => { if (history.page > 1) { history.page -= 1; loadHistory(); } });
  $("[data-history-next]", shell)?.addEventListener("click", () => { history.page += 1; loadHistory(); });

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
      $(".app-header__sub", shell).textContent = `Signed in as ${data.user.email}`;
      window.Fileora?.toast("Profile updated.", "success", "Saved");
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
    } catch (err) {
      error.textContent = err.message; error.hidden = false;
    } finally { button.classList.remove("is-loading"); }
  });

  const initial = window.location.hash.replace("#", "");
  switchView(viewTitles[initial] ? initial : "overview");
  loadStats();
  loadRecent();
  loadHistory();
})();
