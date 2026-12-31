/* File to PDF admin console — driven entirely by database-backed APIs. */
(() => {
  "use strict";

  const shell = document.querySelector("[data-admin]");
  if (!shell) return;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const csrf = $('meta[name="csrf-token"]')?.content || "";
  const titles = { overview: "Overview", users: "Users", subscriptions: "Subscriptions", "daily-usage": "Daily usage", jobs: "Job monitoring", events: "Security events", settings: "Settings" };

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

  const fetchJson = async (url, options = {}) => {
    const response = await fetch(url, { ...options, headers: { Accept: "application/json", ...(options.headers || {}) } });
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

  const loadMetrics = async () => {
    const status = $("[data-metrics-status]", shell);
    const set = (key, value) => {
      const node = $(`[data-metrics="${key}"]`, shell);
      if (node) node.textContent = value;
    };
    try {
      const data = await fetchJson("/api/admin/metrics");
      const latency = data.latencyMs || {};
      const thresholds = data.thresholds || {};
      const breached = Array.isArray(data.breached) ? data.breached : [];
      set("p95", `${Number(latency.p95 || 0).toFixed(1)} ms`);
      set("p50", `${Number(latency.p50 || 0).toFixed(1)} ms`);
      set("p95Threshold", Number(thresholds.p95Ms || 0).toFixed(0));
      set("errorRate", `${(Number(data.errorRate || 0) * 100).toFixed(2)}%`);
      set("errorThreshold", `${(Number(thresholds.errorRate || 0) * 100).toFixed(1)}`);
      set("requests", String(data.requestCount || 0));
      set("alerts", breached.length ? breached.join(", ") : "Clear");
      if (status) {
        const minutes = Math.max(1, Math.round(Number(data.windowSeconds || 300) / 60));
        const uptime = Number(data.lifetime?.uptimeSeconds || 0);
        status.textContent = `Last ${minutes} min | p99 ${Number(latency.p99 || 0).toFixed(1)} ms | worker up ${Math.round(uptime / 60)} min | refreshes every 30s`;
      }
      const card = $("[data-metrics-card]", shell);
      if (card) card.dataset.alert = breached.length ? "true" : "false";

      const alertBox = $("[data-metrics-alerts]", shell);
      if (alertBox) {
        const alerts = Array.isArray(data.alerts) ? data.alerts : [];
        alertBox.textContent = alerts.length
          ? `Recent alerts: ${alerts.slice(-3).map((item) => item.message).join(" | ")}`
          : "No alert thresholds have fired in this worker.";
      }

      const routes = $("[data-metrics-routes]", shell);
      if (!routes) return;
      routes.replaceChildren();
      const rows = Array.isArray(data.routes) ? data.routes.slice(0, 8) : [];
      if (!rows.length) {
        const empty = document.createElement("div");
        empty.className = "text-sm muted";
        empty.textContent = "No requests recorded in this window yet.";
        routes.append(empty);
        return;
      }
      rows.forEach((item) => {
        const row = document.createElement("div");
        row.className = "mini-bar";
        const label = document.createElement("span");
        label.className = "text-sm muted truncate";
        label.style.width = "190px";
        label.textContent = item.route;
        const track = document.createElement("div");
        track.className = "mini-bar__track";
        const fill = document.createElement("div");
        fill.className = "mini-bar__fill";
        fill.style.width = `${Math.min(100, (item.count / Math.max(1, data.requestCount)) * 100)}%`;
        track.append(fill);
        const value = document.createElement("span");
        value.className = "mini-bar__value";
        value.textContent = `${item.count} | p95 ${Number(item.p95Ms || 0).toFixed(0)} ms`;
        row.append(label, track, value);
        routes.append(row);
      });
    } catch (_error) {
      if (status) status.textContent = "Metrics unavailable.";
    }
  };

  const pager = (name, endpoint, bodySelector, renderRow, columns) => {
    // Cursor pagination keeps every page bounded and stable even while rows
    // are inserted; page=1 compatibility remains in the API for old clients.
    const state = { page: 1, query: "", filter: "", cursor: null, prevCursors: [], nextCursor: null };
    const body = $(bodySelector, shell);
    let controller = null;
    let requestSeq = 0;
    const resetPaging = () => {
      state.page = 1;
      state.cursor = null;
      state.prevCursors = [];
      state.nextCursor = null;
    };
    const load = async () => {
      body.innerHTML = skeletonRow(columns);
      const params = new URLSearchParams({ per_page: 10 });
      if (state.cursor) params.set("cursor", state.cursor);
      if (state.query) params.set("q", state.query);
      if (state.filter) params.set(name === "users" ? "role" : "status", state.filter);
      if (name === "users") {
        const statusSel = $("[data-users-status]", shell);
        if (statusSel && statusSel.value && statusSel.value !== "all") params.set("account_status", statusSel.value);
      }
      if (controller) controller.abort();
      controller = new AbortController();
      const seq = ++requestSeq;
      try {
        const data = await fetchJson(`/api/admin/${endpoint}?${params}`, { signal: controller.signal });
        if (seq !== requestSeq) return;
        body.replaceChildren();
        const rows = data[name] || [];
        if (!rows.length) {
          const row = document.createElement("tr");
          const cell = document.createElement("td");
          cell.colSpan = columns;
          cell.className = "text-center muted text-sm";
          cell.textContent = state.query || state.filter ? "No records match these filters." : "Nothing recorded yet.";
          row.append(cell); body.append(row);
        } else rows.forEach((item) => body.append(renderRow(item)));
        state.nextCursor = data.nextCursor || null;
        const perPage = Number(data.perPage) || 10;
        const totalCount = Number(data.total) || 0;
        const start = totalCount ? (state.page - 1) * perPage + 1 : 0;
        const end = Math.min(start + rows.length - (totalCount ? 1 : 0), totalCount);
        const label = $(`[data-${name}-range]`, shell);
        if (label) label.textContent = `${start}-${end} of ${totalCount}`;
        const total = $(`[data-${name}-total]`, shell);
        if (total) total.textContent = `${totalCount} record${totalCount === 1 ? "" : "s"}`;
        const page = $(`[data-${name}-page]`, shell);
        if (page) page.textContent = `${state.page} / ${Math.max(1, Math.ceil(totalCount / perPage))}`;
        const prev = $(`[data-${name}-prev]`, shell);
        const next = $(`[data-${name}-next]`, shell);
        if (prev) prev.disabled = state.page <= 1;
        if (next) next.disabled = !state.nextCursor;
      } catch (error) {
        if (error && error.name === "AbortError") return;
        if (seq !== requestSeq) return;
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
      timer = window.setTimeout(() => {
        state.query = event.target.value.trim();
        resetPaging();
        load();
      }, 250);
    });
    $(`[data-${name}-${name === "users" ? "role" : "status"}]`, shell)?.addEventListener("change", (event) => {
      state.filter = event.target.value; resetPaging(); load();
    });
    if (name === "users") {
      $("[data-users-status]", shell)?.addEventListener("change", () => { resetPaging(); load(); });
    }
    $(`[data-${name}-prev]`, shell)?.addEventListener("click", () => {
      if (state.page <= 1) return;
      state.cursor = state.prevCursors.pop() ?? null;
      state.page -= 1;
      load();
    });
    $(`[data-${name}-next]`, shell)?.addEventListener("click", () => {
      if (!state.nextCursor) return;
      state.prevCursors.push(state.cursor);
      state.cursor = state.nextCursor;
      state.page += 1;
      load();
    });
    return { load, state };
  };

  const planButton = (user) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn--ghost btn--sm";
    const pro = ["pro", "team", "enterprise", "business", "premium", "pro_10", "plus_5", "starter_3"].includes(String(user.plan || "").toLowerCase()) || String(user.plan_tier || "").toUpperCase() !== "FREE";
    const originalLabel = pro ? "Set Free" : "Grant Pro";
    button.textContent = originalLabel;
    button.addEventListener("click", async () => {
      if (button.dataset.busy === "1") return;
      button.dataset.busy = "1";
      button.disabled = true;
      button.classList.add("is-loading");
      button.textContent = pro ? "Grant Pro" : "Set Free";
      try {
        const response = await fetch(`/api/admin/users/${user.id}/plan`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify({ plan: pro ? "Free" : "Pro" }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not change plan.");
        usersPager.load(); loadSummary();
        window.Fileora?.toast("Plan updated.", "success", "Saved");
      } catch (error) {
        button.textContent = originalLabel;
        window.Fileora?.toast((error && error.message) || "Plan change failed.", "error", "Plan change failed");
      } finally {
        button.dataset.busy = ""; button.disabled = false; button.classList.remove("is-loading");
      }
    });
    return button;
  };

  const banButton = (user) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `btn btn--sm ${user.isBanned ? "btn--secondary" : "btn--ghost"}`;
    const original = user.isBanned ? "Unban" : "Ban";
    button.textContent = original;
    button.addEventListener("click", async () => {
      if (button.dataset.busy === "1") return;
      const action = user.isBanned ? "unban" : "ban";
      let reason = "";
      if (action === "ban") {
        reason = window.prompt(`Reason for banning ${user.email} (optional):`, "") || "";
      } else {
        if (!window.confirm(`Unban ${user.email}?`)) return;
      }
      button.dataset.busy = "1"; button.disabled = true; button.classList.add("is-loading");
      try {
        const response = await fetch(`/api/admin/users/${user.id}/${action}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify(action === "ban" ? { reason } : {}),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || `Could not ${action} user.`);
        usersPager.load(); loadSummary();
        if (typeof subscriptionsPager !== "undefined" && subscriptionsPager.load) subscriptionsPager.load();
        if (typeof fakeSubsPager !== "undefined" && fakeSubsPager.load) fakeSubsPager.load();
        window.Fileora?.toast(action === "ban" ? "User banned." : "User unbanned.", "success", "Saved");
      } catch (error) {
        window.Fileora?.toast((error && error.message) || "Action failed.", "error", "Admin action failed");
      } finally {
        button.dataset.busy = ""; button.disabled = false; button.classList.remove("is-loading");
      }
    });
    return button;
  };

  const roleButton = (user) => {
    const cell = document.createElement("td");
    cell.className = "text-right";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn--ghost btn--sm";
    const originalLabel = user.role === "admin" ? "Make user" : "Make admin";
    button.textContent = originalLabel;
    button.addEventListener("click", async () => {
      if (button.dataset.busy === "1") return;
      button.dataset.busy = "1";
      button.disabled = true;
      button.classList.add("is-loading");
      button.textContent = user.role === "admin" ? "Make admin" : "Make user";
      try {
        const response = await fetch(`/api/admin/users/${user.id}/role`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
          body: JSON.stringify({ role: user.role === "admin" ? "user" : "admin" }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Could not change role.");
        usersPager.load(); loadSummary();
        window.Fileora?.toast("Role updated.", "success", "Saved");
      } catch (error) {
        button.textContent = originalLabel;
        window.Fileora?.toast((error && error.message) || "Role change failed.", "error", "Role change failed");
      } finally {
        button.dataset.busy = ""; button.disabled = false; button.classList.remove("is-loading");
      }
    });
    const wrap = document.createElement("div");
    wrap.style.display = "inline-flex";
    wrap.style.gap = "6px";
    wrap.style.flexWrap = "wrap";
    wrap.style.justifyContent = "flex-end";
    wrap.append(button, planButton(user), banButton(user));
    cell.append(wrap);
    return cell;
  };

  const usersPager = pager("users", "users", "[data-users-body]", (user) => {
    const row = document.createElement("tr");
    const identity = document.createElement("td");
    const name = document.createElement("div");
    name.className = "truncate";
    name.textContent = user.name || "(no name)";
    const email = document.createElement("div");
    email.className = "text-xs subtle truncate";
    email.textContent = user.email || "?";
    identity.append(name, email);
    row.append(identity);
    row.append(textCell(user.role || "user"));
    row.append(textCell(user.plan_tier || user.plan || "FREE"));
    const sub = document.createElement("td");
    sub.className = "text-sm";
    const subStatus = (user.subscription_status || "?").toString();
    const verified = user.subscriptionVerified ? "verified" : "unverified";
    const fake = user.fakeSubscriptionDetected ? " ? FAKE" : "";
    sub.textContent = `${subStatus} (${verified}${fake})`;
    row.append(sub);
    const status = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = `badge ${user.isBanned ? "badge--danger" : "badge--success"}`;
    pill.textContent = user.isBanned ? "Banned" : "Active";
    status.append(pill);
    if (user.isBanned && user.ban_reason) {
      const reason = document.createElement("div");
      reason.className = "text-xs subtle truncate";
      reason.title = user.ban_reason;
      reason.textContent = user.ban_reason;
      status.append(reason);
    }
    row.append(status);
    row.append(textCell(String(user.jobs ?? 0)));
    row.append(textCell(formatDate(user.created_at), "text-sm muted"));
    row.append(roleButton(user));
    return row;
  }, 8);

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
    if (job.status === "FAILED") {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "btn btn--ghost btn--sm";
      retry.textContent = "Requeue";
      retry.addEventListener("click", async () => {
        retry.disabled = true;
        retry.textContent = "Requeuing...";
        try {
          const response = await fetch(`/api/admin/jobs/${encodeURIComponent(job.id)}/requeue`, {
            method: "POST",
            headers: { "X-CSRF-Token": csrf },
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error || "Could not requeue job.");
          window.Fileora?.toast("Job requeued.", "success", "Dead-letter queue");
          jobsPager.load();
          loadSummary();
        } catch (error) {
          retry.disabled = false;
          retry.textContent = "Requeue";
          window.Fileora?.toast(error.message, "error", "Requeue failed");
        }
      });
      output.append(retry);
    } else if (job.can_download) {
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

  // --- Ban by email (admin quick action) ---
  $("[data-ban-email-btn]", shell)?.addEventListener("click", async () => {
    const emailInput = $("[data-ban-email]", shell);
    const reasonInput = $("[data-ban-reason]", shell);
    const email = (emailInput?.value || "").trim().toLowerCase();
    const reason = (reasonInput?.value || "").trim();
    if (!email) { window.Fileora?.toast("Enter an email to ban.", "error", "Ban user"); return; }
    if (!window.confirm(`Ban ${email}? They will not be able to log in.`)) return;
    const btn = $("[data-ban-email-btn]", shell);
    btn.disabled = true; btn.classList.add("is-loading");
    try {
      // Find user by email from current users list first, else search via API.
      const lookup = await fetchJson(`/api/admin/users?q=${encodeURIComponent(email)}&per_page=10`);
      const match = (lookup.users || []).find((u) => String(u.email || "").toLowerCase() === email);
      if (!match) throw new Error("No user found with that email.");
      if (match.isBanned) throw new Error("That user is already banned.");
      const response = await fetch(`/api/admin/users/${match.id}/ban`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        body: JSON.stringify({ reason }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not ban user.");
      if (emailInput) emailInput.value = "";
      if (reasonInput) reasonInput.value = "";
      window.Fileora?.toast(`Banned ${email}.`, "success", "User banned");
      usersPager.load(); subscriptionsPager.load(); fakeSubsPager.load(); loadSummary();
    } catch (err) {
      window.Fileora?.toast(err.message || "Could not ban user.", "error", "Ban failed");
    } finally {
      btn.disabled = false; btn.classList.remove("is-loading");
    }
  });

  // --- Subscriptions pager ---
  const subscriptionsPager = (() => {
    const state = { page: 1, query: "", tier: "all", verified: "all", cursor: null, prevCursors: [], nextCursor: null };
    const body = $("[data-subs-body]", shell);
    let controller = null; let seq = 0;
    const reset = () => { state.page = 1; state.cursor = null; state.prevCursors = []; state.nextCursor = null; };
    const load = async () => {
      if (!body) return;
      body.innerHTML = skeletonRow(7);
      const params = new URLSearchParams({ per_page: 10 });
      if (state.cursor) params.set("cursor", state.cursor);
      if (state.query) params.set("q", state.query);
      if (state.tier !== "all") params.set("tier", state.tier);
      if (state.verified !== "all") params.set("verified", state.verified);
      if (controller) controller.abort(); controller = new AbortController();
      const mySeq = ++seq;
      try {
        const data = await fetchJson(`/api/admin/subscriptions?${params}`, { signal: controller.signal });
        if (mySeq !== seq) return;
        body.replaceChildren();
        const rows = data.subscriptions || [];
        if (!rows.length) { const tr=document.createElement("tr"); const td=document.createElement("td"); td.colSpan=7; td.className="text-center muted text-sm"; td.textContent="No subscriptions found."; tr.append(td); body.append(tr); }
        rows.forEach((u) => {
          const tr = document.createElement("tr");
          const id = document.createElement("td");
          const nm = document.createElement("div"); nm.className="truncate"; nm.textContent=u.name || "(no name)";
          const em = document.createElement("div"); em.className="text-xs subtle truncate"; em.textContent=u.email || "";
          id.append(nm, em); tr.append(id);
          tr.append(textCell(u.plan_tier || u.plan || "FREE"));
          tr.append(textCell(u.subscription_status || "?"));
          tr.append(textCell(u.fake_subscription_detected ? "FAKE" : (u.subscription_verified ? "Verified" : "Unverified")));
          tr.append(textCell(u.subscription_source || "?", "text-sm muted"));
          tr.append(textCell(u.current_period_end ? formatDate(u.current_period_end) : "?", "text-sm muted"));
          const actions = document.createElement("td"); actions.className="text-right";
          const wrap = document.createElement("div"); wrap.style.display="inline-flex"; wrap.style.gap="6px"; wrap.style.flexWrap="wrap"; wrap.style.justifyContent="flex-end";
          const isPaidClaim = String(u.plan_tier || u.plan || "FREE").toUpperCase() !== "FREE";
          const isFlagged = !!u.fake_subscription_detected;
          const verifyBtn = document.createElement("button"); verifyBtn.type="button"; verifyBtn.className="btn btn--ghost btn--sm"; verifyBtn.textContent="Verify";
          verifyBtn.disabled = !isPaidClaim || isFlagged;
          verifyBtn.addEventListener("click", async () => {
            verifyBtn.disabled=true;
            try {
              const r = await fetch(`/api/admin/subscriptions/${u.id}/verify`, { method:"POST", headers:{"Content-Type":"application/json","X-CSRF-Token":csrf}, body:"{}" });
              const d = await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||"Failed");
              window.Fileora?.toast("Subscription verified.", "success", "Saved"); load(); usersPager.load();
            } catch(e){ window.Fileora?.toast(e.message||"Failed","error","Error"); }
            finally{ verifyBtn.disabled=false; }
          });
          const flagBtn = document.createElement("button"); flagBtn.type="button"; flagBtn.className="btn btn--ghost btn--sm"; flagBtn.textContent="Flag fake";
          flagBtn.disabled = isFlagged;
          flagBtn.addEventListener("click", async () => {
            const reason = window.prompt(`Reason for flagging ${u.email} as fake (optional):`, "") || "";
            flagBtn.disabled=true;
            try {
              const r = await fetch(`/api/admin/subscriptions/${u.id}/flag-fake`, { method:"POST", headers:{"Content-Type":"application/json","X-CSRF-Token":csrf}, body:JSON.stringify({reason}) });
              const d = await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||"Failed");
              window.Fileora?.toast("Subscription flagged as fake and revoked.", "success", "Saved"); load(); fakeSubsPager.load(); usersPager.load(); loadSummary();
            } catch(e){ window.Fileora?.toast(e.message||"Failed","error","Error"); }
            finally{ flagBtn.disabled=false; }
          });
          const revokeBtn = document.createElement("button"); revokeBtn.type="button"; revokeBtn.className="btn btn--ghost btn--sm"; revokeBtn.textContent="Revoke";
          revokeBtn.disabled = !isPaidClaim && !isFlagged;
          revokeBtn.addEventListener("click", async () => {
            const reason = window.prompt(`Reason for revoking ${u.email}'s subscription (optional):`, "") || "";
            revokeBtn.disabled=true;
            try {
              const r = await fetch(`/api/admin/subscriptions/${u.id}/revoke`, { method:"POST", headers:{"Content-Type":"application/json","X-CSRF-Token":csrf}, body:JSON.stringify({reason}) });
              const d = await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||"Failed");
              window.Fileora?.toast("Subscription revoked and API keys disabled.", "success", "Saved"); load(); fakeSubsPager.load(); usersPager.load(); loadSummary();
            } catch(e){ window.Fileora?.toast(e.message||"Failed","error","Error"); }
            finally{ revokeBtn.disabled=false; }
          });
          wrap.append(verifyBtn, flagBtn, revokeBtn); actions.append(wrap); tr.append(actions);
          body.append(tr);
        });
        state.nextCursor = data.nextCursor || null;
        const perPage = Number(data.perPage)||10; const totalCount = Number(data.total)||0;
        const start = totalCount ? (state.page - 1) * perPage + 1 : 0;
        const end = Math.min(start + rows.length - (totalCount ? 1 : 0), totalCount);
        const label = $("[data-subs-range]", shell); if (label) label.textContent = `${start}-${end} of ${totalCount}`;
        const total = $("[data-subs-total]", shell); if (total) total.textContent = `${totalCount} record${totalCount===1?"":"s"}`;
        const page = $("[data-subs-page]", shell); if (page) page.textContent = `${state.page} / ${Math.max(1, Math.ceil(totalCount / perPage))}`;
        const prev = $("[data-subs-prev]", shell); const next = $("[data-subs-next]", shell);
        if (prev) prev.disabled = state.page <= 1; if (next) next.disabled = !state.nextCursor;
      } catch (e) { if (e && e.name === "AbortError") return; body.innerHTML = `<tr><td colspan="7" class="text-center text-sm">Could not load subscriptions.</td></tr>`; }
    };
    let t; $("[data-subs-search]", shell)?.addEventListener("input", (e)=>{ clearTimeout(t); t=setTimeout(()=>{ state.query=e.target.value.trim(); reset(); load(); },250); });
    $("[data-subs-tier]", shell)?.addEventListener("change", (e)=>{ state.tier=e.target.value; reset(); load(); });
    $("[data-subs-verified]", shell)?.addEventListener("change", (e)=>{ state.verified=e.target.value; reset(); load(); });
    $("[data-subs-prev]", shell)?.addEventListener("click", ()=>{ if(state.page<=1) return; state.cursor=state.prevCursors.pop() ?? null; state.page-=1; load(); });
    $("[data-subs-next]", shell)?.addEventListener("click", ()=>{ if(!state.nextCursor) return; state.prevCursors.push(state.cursor); state.cursor=state.nextCursor; state.page+=1; load(); });
    return { load };
  })();

  $("[data-detect-fakes-btn]", shell)?.addEventListener("click", async () => {
    const btn = $("[data-detect-fakes-btn]", shell);
    if (!btn || btn.dataset.busy === "1") return;
    btn.dataset.busy = "1"; btn.disabled = true; btn.classList.add("is-loading");
    try {
      const r = await fetch("/api/admin/subscriptions/detect-fakes", { method:"POST", headers:{"Content-Type":"application/json","X-CSRF-Token":csrf}, body:"{}" });
      const d = await r.json().catch(()=>({}));
      if (!r.ok) throw new Error(d.error || "Detection failed.");
      window.Fileora?.toast(`Detection complete. Flagged ${d.flaggedCount || 0} fake/bypassed subscription(s), verified ${d.verifiedCount || 0} from paid orders.`, "success", "Security scan");
      subscriptionsPager.load(); fakeSubsPager.load(); usersPager.load(); loadSummary();
    } catch (e) {
      window.Fileora?.toast(e.message || "Detection failed.", "error", "Security scan");
    } finally {
      btn.dataset.busy = ""; btn.disabled = false; btn.classList.remove("is-loading");
    }
  });

  // --- Fake subscriptions list ---
  const fakeSubsPager = (() => {
    const body = $("[data-fake-body]", shell);
    const load = async () => {
      if (!body) return;
      body.innerHTML = skeletonRow(6);
      try {
        const data = await fetchJson(`/api/admin/fake-subscriptions?per_page=10`);
        body.replaceChildren();
        const rows = data.fakeSubscriptions || [];
        const total = $("[data-fake-total]", shell); if (total) total.textContent = `${Number(data.total||0)} flagged`;
        if (!rows.length) { const tr=document.createElement("tr"); const td=document.createElement("td"); td.colSpan=6; td.className="text-center muted text-sm"; td.textContent="No fake subscriptions detected."; tr.append(td); body.append(tr); return; }
        rows.forEach((u) => {
          const tr = document.createElement("tr");
          const id = document.createElement("td"); const nm=document.createElement("div"); nm.className="truncate"; nm.textContent=u.name||"(no name)"; const em=document.createElement("div"); em.className="text-xs subtle truncate"; em.textContent=u.email||""; id.append(nm,em); tr.append(id);
          tr.append(textCell(u.plan_tier || u.plan || "FREE"));
          tr.append(textCell(u.subscription_status || "?"));
          tr.append(textCell(u.subscription_source || "?", "text-sm muted"));
          tr.append(textCell("Flagged", "text-sm"));
          const actions = document.createElement("td"); actions.className="text-right";
          const wrap = document.createElement("div"); wrap.style.display="inline-flex"; wrap.style.gap="6px"; wrap.style.flexWrap="wrap"; wrap.style.justifyContent="flex-end";
          if (u.is_banned) {
            const banned = document.createElement("span"); banned.className="text-xs subtle"; banned.textContent = "Banned";
            wrap.append(banned);
          }
          const unflagBtn = document.createElement("button"); unflagBtn.type="button"; unflagBtn.className="btn btn--ghost btn--sm"; unflagBtn.textContent="Unflag";
          unflagBtn.addEventListener("click", async () => {
            const reason = window.prompt(`Reason for clearing the fake flag on ${u.email} (optional):`, "") || "";
            unflagBtn.disabled=true;
            try {
              const r = await fetch(`/api/admin/subscriptions/${u.id}/unflag`, { method:"POST", headers:{"Content-Type":"application/json","X-CSRF-Token":csrf}, body:JSON.stringify({reason}) });
              const d = await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||"Failed");
              window.Fileora?.toast("Fake subscription flag cleared; account remains on FREE.", "success", "Saved");
              load(); subscriptionsPager.load(); usersPager.load(); loadSummary();
            } catch(e){ window.Fileora?.toast(e.message||"Failed","error","Error"); }
            finally{ unflagBtn.disabled=false; }
          });
          wrap.append(unflagBtn); actions.append(wrap); tr.append(actions);
          body.append(tr);
        });
      } catch (_e) { body.innerHTML = `<tr><td colspan="6" class="text-center text-sm">Could not load.</td></tr>`; }
    };
    return { load };
  })();

  // --- Daily usage pager ---
  const dailyUsagePager = (() => {
    const state = { page: 1, query: "", date: "", cursor: null, prevCursors: [], nextCursor: null };
    const body = $("[data-usage-body]", shell);
    let controller = null; let seq = 0;
    const reset = () => { state.page = 1; state.cursor = null; state.prevCursors = []; state.nextCursor = null; };
    const load = async () => {
      if (!body) return;
      body.innerHTML = skeletonRow(7);
      const params = new URLSearchParams({ per_page: 10 });
      if (state.cursor) params.set("cursor", state.cursor);
      if (state.query) params.set("q", state.query);
      if (state.date) params.set("date", state.date);
      if (controller) controller.abort(); controller = new AbortController();
      const mySeq = ++seq;
      try {
        const data = await fetchJson(`/api/admin/daily-usage?${params}`, { signal: controller.signal });
        if (mySeq !== seq) return;
        body.replaceChildren();
        const rows = data.dailyUsage || [];
        if (!rows.length) { const tr=document.createElement("tr"); const td=document.createElement("td"); td.colSpan=7; td.className="text-center muted text-sm"; td.textContent="No usage recorded for this date."; tr.append(td); body.append(tr); }
        rows.forEach((u) => {
          const tr = document.createElement("tr");
          const id = document.createElement("td"); const nm=document.createElement("div"); nm.className="truncate"; nm.textContent=u.name||"(no name)"; const em=document.createElement("div"); em.className="text-xs subtle truncate"; em.textContent=u.email||""; id.append(nm,em); tr.append(id);
          tr.append(textCell(u.plan_tier || u.plan || "FREE"));
          tr.append(textCell(String(u.tasks_count ?? 0)));
          tr.append(textCell(String(u.high_tools_count ?? 0)));
          tr.append(textCell(u.usage_date || "?", "text-sm muted"));
          tr.append(textCell(u.updated_at ? formatDate(u.updated_at) : "?", "text-sm muted"));
          const st = document.createElement("td"); const pill=document.createElement("span"); pill.className=`badge ${u.is_banned ? "badge--danger":"badge--success"}`; pill.textContent = u.is_banned ? "Banned" : "Active"; st.append(pill); tr.append(st);
          body.append(tr);
        });
        state.nextCursor = data.nextCursor || null;
        const perPage = Number(data.perPage)||10; const totalCount = Number(data.total)||0;
        const start = totalCount ? (state.page - 1) * perPage + 1 : 0;
        const end = Math.min(start + rows.length - (totalCount ? 1 : 0), totalCount);
        const label = $("[data-usage-range]", shell); if (label) label.textContent = `${start}-${end} of ${totalCount}`;
        const total = $("[data-usage-total]", shell); if (total) total.textContent = `${totalCount} record${totalCount===1?"":"s"}`;
        const page = $("[data-usage-page]", shell); if (page) page.textContent = `${state.page} / ${Math.max(1, Math.ceil(totalCount / perPage))}`;
        const prev = $("[data-usage-prev]", shell); const next = $("[data-usage-next]", shell);
        if (prev) prev.disabled = state.page <= 1; if (next) next.disabled = !state.nextCursor;
      } catch (e) { if (e && e.name === "AbortError") return; body.innerHTML = `<tr><td colspan="7" class="text-center text-sm">Could not load usage.</td></tr>`; }
    };
    let t; $("[data-usage-search]", shell)?.addEventListener("input", (e)=>{ clearTimeout(t); t=setTimeout(()=>{ state.query=e.target.value.trim(); reset(); load(); },250); });
    $("[data-usage-date]", shell)?.addEventListener("change", (e)=>{ state.date=e.target.value; reset(); load(); });
    $("[data-usage-prev]", shell)?.addEventListener("click", ()=>{ if(state.page<=1) return; state.cursor=state.prevCursors.pop() ?? null; state.page-=1; load(); });
    $("[data-usage-next]", shell)?.addEventListener("click", ()=>{ if(!state.nextCursor) return; state.prevCursors.push(state.cursor); state.cursor=state.nextCursor; state.page+=1; load(); });
    return { load };
  })();

  // Load new sections on tab switch
  const _origSwitch = switchView;
  // (switchView already defined; we hook by listening to clicks again is messy) 
  // Instead, trigger loads when buttons clicked.
  $$("[data-admin-target]", shell).forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = btn.dataset.adminTarget;
      if (t === "subscriptions") { subscriptionsPager.load(); fakeSubsPager.load(); }
      if (t === "daily-usage") { dailyUsagePager.load(); }
      if (t === "users") { usersPager.load(); }
    });
  });

  loadSummary();
  loadMetrics();
  window.setInterval(() => {
    if (document.visibilityState === "visible") loadMetrics();
  }, 30000);
  usersPager.load();
  jobsPager.load();
  eventsPager.load();
  loadSettings();
  const initial = window.location.hash.replace("#", "");
  switchView(initial in titles ? initial : "overview", false);
  if (initial === "subscriptions") { subscriptionsPager.load(); fakeSubsPager.load(); }
  if (initial === "daily-usage") { dailyUsagePager.load(); }
})();
