/* Fileora admin console — driven entirely by database-backed APIs. */
(() => {
  "use strict";

  const shell = document.querySelector("[data-admin]");
  if (!shell) return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const csrf = $('meta[name="csrf-token"]')?.content || "";
  const titles = { overview: "Overview", users: "Users", jobs: "Job monitoring", events: "Security events", settings: "Settings" };

  const switchView = (name, updateHash = true) => {
    if (!titles[name]) return;
    $$("[data-admin-view]", shell).forEach((view) => view.classList.toggle("is-active", view.dataset.adminView === name));
    $$("[data-admin-target]", shell).forEach((button) => {
      const active = button.dataset.adminTarget === name;
      button.classList.toggle("is-active", active);
      if (button.getAttribute("role") === "tab") button.setAttribute("aria-selected", String(active));
    });
    $("[data-admin-title]", shell).textContent = titles[name];
    if (updateHash) window.history.replaceState({}, "", `#${name}`);
    shell.classList.remove("sidebar-open");
  };

  $$("[data-admin-target]", shell).forEach((button) => button.addEventListener("click", () => switchView(button.dataset.adminTarget)));
  $("[data-sidebar-toggle]", shell)?.addEventListener("click", () => shell.classList.toggle("sidebar-open"));
  $("[data-sidebar-close]", shell)?.addEventListener("click", () => shell.classList.remove("sidebar-open"));

  const formatBytes = (bytes) => {
    bytes = Number(bytes) || 0;
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  };
  const formatDate = (iso) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };
  const statusClass = (status) => ({ COMPLETED: "success", FAILED: "danger", PROCESSING: "warning", VALIDATING: "warning", CANCELLED: "neutral" }[status] || "neutral");
  const badge = (status) => {
    const span = document.createElement("span");
    span.className = `badge badge--${statusClass(status)}`;
    span.innerHTML = '<span class="badge__dot"></span>';
    span.append(document.createTextNode(status.charAt(0) + status.slice(1).toLowerCase()));
    return span;
  };
  const textCell = (text, className = "") => {
    const cell = document.createElement("td");
    cell.className = className;
    cell.textContent = text ?? "—";
    return cell;
  };
  const skeletonRow = (colspan) => `<tr><td colspan="${colspan}"><div class="skeleton skeleton--line"></div></td></tr>`;

  const fetchJson = async (url) => {
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Could not load data.");
    return response.json();
  };

  const loadSummary = async () => {
    try {
      const data = await fetchJson("/api/admin/summary");
      Object.entries(data).forEach(([key, value]) => {
        if (key === "outputBytes" || key === "storageBytes") {
          const node = $(`[data-summary="${key}"]`, shell);
          if (node) node.textContent = formatBytes(value);
        } else if (!Array.isArray(value)) {
          const node = $(`[data-summary="${key}"]`, shell);
          if (node) node.textContent = String(value);
        }
      });
      const statuses = $("[data-status-breakdown]", shell);
      statuses.replaceChildren();
      (data.byStatus || []).forEach((item) => {
        const row = document.createElement("div");
        row.className = "mini-bar";
        const label = document.createElement("span");
        label.className = "text-sm muted";
        label.style.width = "92px";
        label.textContent = item.status.charAt(0) + item.status.slice(1).toLowerCase();
        const track = document.createElement("div");
        track.className = "mini-bar__track";
        const fill = document.createElement("div");
        fill.className = "mini-bar__fill";
        fill.style.width = `${Math.min(100, (item.n / Math.max(1, data.jobs)) * 100)}%`;
        track.append(fill);
        const value = document.createElement("span");
        value.className = "mini-bar__value";
        value.textContent = item.n;
        row.append(label, track, value);
        statuses.append(row);
      });
      const tools = $("[data-tool-breakdown]", shell);
      tools.replaceChildren();
      (data.byTool || []).forEach((item) => {
        const row = document.createElement("div");
        row.className = "mini-bar";
        const label = document.createElement("span");
        label.className = "text-sm muted";
        label.style.width = "110px";
        label.className = "text-sm muted truncate";
        label.textContent = item.tool_id;
        const track = document.createElement("div");
        track.className = "mini-bar__track";
        const fill = document.createElement("div");
        fill.className = "mini-bar__fill";
        fill.style.width = `${Math.min(100, (item.n / Math.max(1, data.jobs)) * 100)}%`;
        track.append(fill);
        const value = document.createElement("span");
        value.className = "mini-bar__value";
        value.textContent = item.n;
        row.append(label, track, value);
        tools.append(row);
      });
    } catch (_error) {
      window.Fileora?.toast("Could not load admin summary.", "error", "Admin console");
    }
  };

  const pager = (name, endpoint, bodySelector, renderRow, columns) => {
    const state = { page: 1, query: "", filter: "" };
    const body = $(bodySelector, shell);
    const load = async () => {
      body.innerHTML = skeletonRow(columns);
      const params = new URLSearchParams({ page: state.page, per_page: 10 });
      if (state.query) params.set("q", state.query);
      if (state.filter) params.set(name === "users" ? "role" : "status", state.filter);
      try {
        const data = await fetchJson(`/api/admin/${endpoint}?${params}`);
        body.replaceChildren();
        const rows = data[name] || [];
        if (!rows.length) {
          const row = document.createElement("tr");
          const cell = document.createElement("td");
          cell.colSpan = columns;
          cell.className = "text-center muted text-sm";
          cell.textContent = "No records match these filters.";
          row.append(cell); body.append(row);
        } else rows.forEach((item) => body.append(renderRow(item)));
        const start = data.total ? (data.page - 1) * data.perPage + 1 : 0;
        const end = Math.min(data.page * data.perPage, data.total);
        const label = $(`[data-${name}-range]`, shell);
        if (label) label.textContent = `${start}–${end} of ${data.total}`;
        const total = $(`[data-${name}-total]`, shell);
        if (total) total.textContent = `${data.total} record${data.total === 1 ? "" : "s"}`;
        const page = $(`[data-${name}-page]`, shell);
        if (page) page.textContent = `${data.page} / ${Math.max(1, Math.ceil(data.total / data.perPage))}`;
        const prev = $(`[data-${name}-prev]`, shell);
        const next = $(`[data-${name}-next]`, shell);
        if (prev) prev.disabled = data.page <= 1;
        if (next) next.disabled = end >= data.total;
      } catch (_error) {
        body.replaceChildren();
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = columns;
        cell.className = "text-center text-sm";
        cell.textContent = "Could not load records.";
        row.append(cell); body.append(row);
      }
    };

    let timer;
    $(`[data-${name}-search]`, shell)?.addEventListener("input", (event) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { state.query = event.target.value.trim(); state.page = 1; load(); }, 250);
    });
    $(`[data-${name}-${name === "users" ? "role" : "status"}]`, shell)?.addEventListener("change", (event) => {
      state.filter = event.target.value; state.page = 1; load();
    });
    $(`[data-${name}-prev]`, shell)?.addEventListener("click", () => { if (state.page > 1) { state.page -= 1; load(); } });
    $(`[data-${name}-next]`, shell)?.addEventListener("click", () => { state.page += 1; load(); });
    return { load, state };
  };

  const planButton = (user) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn--ghost btn--sm";
    const pro = ["pro", "team", "enterprise", "business", "premium"].includes(String(user.plan || "").toLowerCase());
    button.textContent = pro ? "Set Free" : "Grant Pro";
    button.addEventListener("click", async () => {
      button.classList.add("is-loading");
      try {
        const response = await fetch(`/api/admin/users/${user.id}/plan`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify({ plan: pro ? "Free" : "Pro" }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not change plan.");
        usersPager.load();
        loadSummary();
        window.Fileora?.toast("Plan updated.", "success", "Saved");
      } catch (error) {
        window.Fileora?.toast(error.message, "error", "Plan change failed");
      } finally { button.classList.remove("is-loading"); }
    });
    return button;
  };

  const roleButton = (user) => {
    const cell = document.createElement("td");
    cell.className = "text-right";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn--ghost btn--sm";
    button.textContent = user.role === "admin" ? "Make user" : "Make admin";
    button.addEventListener("click", async () => {
      button.classList.add("is-loading");
      try {
        const response = await fetch(`/api/admin/users/${user.id}/role`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify({ role: user.role === "admin" ? "user" : "admin" }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not change role.");
        usersPager.load();
        loadSummary();
        window.Fileora?.toast("Role updated.", "success", "Saved");
      } catch (error) {
        window.Fileora?.toast(error.message, "error", "Role change failed");
      } finally { button.classList.remove("is-loading"); }
    });
    const wrap = document.createElement("div");
    wrap.style.display = "inline-flex";
    wrap.style.gap = "6px";
    wrap.append(button, planButton(user));
    cell.append(wrap);
    return cell;
  };

  const usersPager = pager("users", "users", "[data-users-body]", (user) => {
    const row = document.createElement("tr");
    const identity = document.createElement("td");
    const name = document.createElement("div");
    name.className = "truncate";
    name.textContent = user.name;
    const email = document.createElement("div");
    email.className = "text-xs subtle truncate";
    email.textContent = user.email;
    identity.append(name, email);
    row.append(identity);
    row.append(textCell(user.role));
    row.append(textCell(user.plan));
    row.append(textCell(String(user.jobs)));
    row.append(textCell(formatBytes(user.bytes)));
    row.append(textCell(formatDate(user.created_at), "text-sm muted"));
    row.append(roleButton(user));
    return row;
  }, 7);

  const jobsPager = pager("jobs", "jobs", "[data-jobs-body]", (job) => {
    const row = document.createElement("tr");
    const file = document.createElement("td");
    const name = document.createElement("div");
    name.className = "truncate";
    name.textContent = job.source_names?.join(", ") || "—";
    const size = document.createElement("div");
    size.className = "text-xs subtle";
    size.textContent = `${job.source_count} file${job.source_count === 1 ? "" : "s"} · ${formatBytes(job.total_bytes)}`;
    file.append(name, size);
    row.append(file);
    row.append(textCell(job.tool_name));
    row.append(textCell(job.user || "—", "text-sm muted"));
    const status = document.createElement("td");
    status.append(badge(job.status));
    if (job.error) {
      const error = document.createElement("div");
      error.className = "text-xs subtle truncate";
      error.textContent = job.error;
      status.append(error);
    }
    row.append(status);
    row.append(textCell(formatDate(job.created_at), "text-sm muted"));
    const output = document.createElement("td");
    output.className = "text-right";
    if (job.can_download) {
      const link = document.createElement("a");
      link.className = "btn btn--ghost btn--sm";
      link.href = job.download_url;
      link.textContent = "Download";
      output.append(link);
    } else output.textContent = "—";
    row.append(output);
    return row;
  }, 6);

  const eventsPager = pager("events", "events", "[data-events-body]", (event) => {
    const row = document.createElement("tr");
    row.append(textCell(event.type));
    const message = document.createElement("td");
    const wrap = document.createElement("div");
    wrap.className = "truncate";
    wrap.textContent = event.message;
    message.append(wrap);
    row.append(message);
    row.append(textCell(event.user_email || "—", "text-sm muted"));
    row.append(textCell(event.ip || "—", "text-sm muted"));
    row.append(textCell(formatDate(event.created_at), "text-sm muted"));
    return row;
  }, 5);

  const settingsForm = $("[data-settings-form]", shell);
  const loadSettings = async () => {
    try {
      const data = await fetchJson("/api/admin/settings");
      (data.settings || []).forEach((item) => {
        const field = $(`[data-setting="${item.key}"]`, settingsForm);
        if (field) field.value = item.value;
      });
    } catch (_error) { /* Summary toast already covers connectivity issues. */ }
  };
  settingsForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const error = $("[data-settings-error]", shell);
    error.hidden = true;
    const payload = {};
    $$("[data-setting]", settingsForm).forEach((field) => { payload[field.dataset.setting] = field.value; });
    const button = $("button[type=submit]", settingsForm);
    button.classList.add("is-loading");
    try {
      const response = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not save settings.");
      window.Fileora?.toast("Settings saved.", "success", "Saved");
      loadSummary();
    } catch (err) { error.textContent = err.message; error.hidden = false; }
    finally { button.classList.remove("is-loading"); }
  });

  loadSummary();
  usersPager.load();
  jobsPager.load();
  eventsPager.load();
  loadSettings();
  const initial = window.location.hash.replace("#", "");
  switchView(initial in titles ? initial : "overview", false);
})();
