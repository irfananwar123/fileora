/* File to PDF Live Processor: real upload, inspection, jobs and downloads from the homepage panel. */
(() => {
  "use strict";

  const panel = document.querySelector("[data-live-panel]");
  if (!panel) return;

  const $ = (selector, root = panel) => root.querySelector(selector);
  const $$ = (selector, root = panel) => Array.from(root.querySelectorAll(selector));
  const csrf = document.querySelector('meta[name="csrf-token"]')?.content || "";
  const authenticated = document.body.dataset.authenticated === "true";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const RING = 2 * Math.PI * 30;

  let tools = [];
  try {
    tools = JSON.parse(document.querySelector("#fileora-tools")?.textContent || "[]");
  } catch (_error) {
    tools = [];
  }
  const toolMap = new Map(tools.map((tool) => [tool.id, tool]));
  if (!toolMap.size) return;

  const el = {
    toolName: $("[data-lp-tool-name]"),
    fileName: $("[data-lp-file-name]"),
    ring: $("[data-lp-ring]"),
    gaugeValue: $("[data-lp-gauge-value]"),
    timer: $("[data-lp-timer]"),
    status: $("[data-lp-status]"),
    stepper: $("[data-lp-stepper]"),
    steps: $$(".live-step"),
    tabs: $(".live-tabs"),
    tabButtons: $$("[data-lp-tab]"),
    panes: $$("[data-lp-pane]"),
    dropzone: $("[data-lp-dropzone]"),
    dropTitle: $("[data-lp-drop-title]"),
    dropDesc: $("[data-lp-drop-desc]"),
    input: $("[data-lp-input]"),
    chip: $("[data-lp-file-chip]"),
    summary: $("[data-lp-summary]"),
    pages: $("[data-lp-pages]"),
    settings: $("[data-lp-settings]"),
    error: $("[data-lp-error]"),
    action: $("[data-lp-action]"),
    auto: $("[data-lp-auto]"),
    autoLabel: $("[data-lp-auto-label]"),
    reset: $("[data-lp-reset]"),
    open: $("[data-lp-open]"),
  };

  const state = {
    tool: null,
    file: null,
    info: null,
    jobId: null,
    job: null,
    phase: "idle",
    auto: false,
    timerStart: 0,
    timerElapsed: 0,
    timerHandle: null,
    pollHandle: null,
    pollDelay: 600,
    networkFailures: 0,
    deadline: 0,
    streamId: 0,
    dragDepth: 0,
  };

  const BUSY = new Set(["uploading", "queued", "validating", "processing", "finalizing"]);
  const isBusy = () => BUSY.has(state.phase);
  const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const formatBytes = (bytes) => {
    if (!bytes && bytes !== 0) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  };
  const formatTime = (ms) => {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  };
  const extensionOf = (name) => {
    const dot = name.lastIndexOf(".");
    return dot === -1 ? "" : name.slice(dot).toLowerCase();
  };
  const loginUrl = () => `/login?next=${encodeURIComponent(window.location.pathname || "/")}`;
  const showToast = (message, type = "info", title = "") => window.Fileora?.toast(message, type, title);

  /* ------------------------------- Error + status ------------------------------ */

  const setError = (message) => {
    if (!el.error) return;
    if (!message) {
      el.error.hidden = true;
      el.error.replaceChildren();
      return;
    }
    el.error.replaceChildren();
    el.error.insertAdjacentHTML("beforeend", icon("alert"));
    const text = document.createElement("span");
    text.textContent = message;
    el.error.append(text);
    el.error.hidden = false;
  };

  const setStatus = (message) => {
    if (el.status) el.status.textContent = message;
  };

  const setProgress = (value) => {
    const percent = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
    if (el.ring) el.ring.style.strokeDashoffset = String(RING * (1 - percent / 100));
    if (el.gaugeValue) el.gaugeValue.textContent = `${percent}%`;
    if (el.stepper) {
      el.stepper.style.setProperty("--lp-progress", `${percent}%`);
      el.stepper.classList.toggle("is-busy", isBusy());
    }
    const step = percent >= 100 ? 3 : percent >= 55 ? 2 : percent >= 25 ? 1 : 0;
    el.steps.forEach((node, index) => {
      node.classList.toggle("is-active", index === step);
      node.classList.toggle("is-done", index < step || (percent >= 100 && index < 3));
    });
  };

  const setPhase = (phase, statusText) => {
    state.phase = phase;
    if (typeof statusText === "string") setStatus(statusText);
    if (el.stepper) el.stepper.classList.toggle("is-busy", isBusy());
    renderAction();
  };

  const renderAction = () => {
    if (!el.action) return;
    if (!authenticated) {
      el.action.disabled = false;
      el.action.className = "btn live-actions__main";
      el.action.innerHTML = `${icon("lock")}<span>Sign in</span>`;
      return;
    }
    const busy = isBusy() || state.phase === "inspecting";
    let iconName = "play";
    let label = state.file ? `Process ${state.tool?.output ? state.tool.output.toUpperCase() : "file"}` : "Choose a file";
    let modifier = "";
    if (state.phase === "inspecting") { iconName = "refresh"; label = "Inspecting…"; modifier = "is-loading"; }
    else if (state.phase === "uploading") { iconName = "refresh"; label = "Uploading…"; modifier = "is-loading"; }
    else if (state.phase === "queued" || state.phase === "validating") { iconName = "refresh"; label = "In queue…"; modifier = "is-loading"; }
    else if (["processing", "finalizing"].includes(state.phase)) { iconName = "refresh"; label = "Processing…"; modifier = "is-loading"; }
    else if (state.phase === "completed") { iconName = "download"; label = "Download"; modifier = "is-complete"; }
    else if (state.phase === "failed" || state.phase === "cancelled") { iconName = "refresh"; label = "Try again"; }
    else if (!state.file) { iconName = "upload"; label = "Choose a file"; }
    el.action.disabled = busy;
    el.action.className = `btn live-actions__main ${modifier}`.trim();
    el.action.innerHTML = `${icon(iconName)}<span>${label}</span>`;
  };

  /* --------------------------------- Timer ----------------------------------- */

  const paintTimer = () => {
    const elapsed = state.timerHandle ? state.timerElapsed + (performance.now() - state.timerStart) : state.timerElapsed;
    if (el.timer) el.timer.textContent = formatTime(elapsed);
  };

  const startTimer = () => {
    stopTimer(false);
    state.timerStart = performance.now();
    state.timerElapsed = 0;
    paintTimer();
    state.timerHandle = window.setInterval(paintTimer, 250);
  };

  const stopTimer = (keepElapsed = true) => {
    if (state.timerHandle) {
      state.timerElapsed += performance.now() - state.timerStart;
      window.clearInterval(state.timerHandle);
      state.timerHandle = null;
    } else if (!keepElapsed) {
      state.timerElapsed = 0;
    }
    if (keepElapsed) paintTimer();
  };

  const resetTimer = () => {
    if (state.timerHandle) window.clearInterval(state.timerHandle);
    state.timerHandle = null;
    state.timerStart = 0;
    state.timerElapsed = 0;
    if (el.timer) el.timer.textContent = "0:00";
  };

  /* ------------------------------ Panel summaries ----------------------------- */

  const makeStatus = (text, thinking = false) => {
    const node = document.createElement("div");
    node.className = `lp-summary__status${thinking ? " is-thinking" : ""}`;
    node.innerHTML = `<i></i><span></span>`;
    $("span", node).textContent = text;
    return node;
  };

  const renderIdleSummary = () => {
    const tool = state.tool;
    if (!el.summary) return;
    el.summary.replaceChildren();
    if (!authenticated) {
      el.summary.append(makeStatus("Sign in to run this tool"));
      const text = document.createElement("p");
      text.className = "lp-summary__text";
      text.textContent = `${tool.name} runs on your real files and keeps the output attached to your account. Sign in to inspect a file and start a conversion — browsing every tool stays free.`;
      const link = document.createElement("a");
      link.className = "btn btn--primary btn--sm lp-summary__cta";
      link.href = loginUrl();
      link.innerHTML = `${icon("lock")}<span>Sign in to continue</span>`;
      el.summary.append(text, link);
      return;
    }
    el.summary.append(makeStatus("Ready to process"));
    const text = document.createElement("p");
    text.className = "lp-summary__text";
    const multipleNote = tool.multiple ? " This tool can also batch files in the full workspace." : "";
    text.textContent = `${tool.description}${multipleNote} Add a file above to inspect it before processing.`;
    const specs = document.createElement("div");
    specs.className = "lp-specs";
    specs.innerHTML =
      `<span class="lp-spec"><strong>${tool.accept.join(" ")}</strong> input</span>` +
      `<span class="lp-spec"><strong>${tool.output.replace(".", "").toUpperCase()}</strong> output</span>` +
      `<span class="lp-spec"><strong>${tool.multiple ? "Up to 10" : "1 file"}</strong> at a time</span>`;
    el.summary.append(text, specs);
  };

  const renderLoadingSummary = () => {
    if (!el.summary) return;
    el.summary.replaceChildren();
    const wrap = document.createElement("div");
    wrap.className = "lp-skeleton";
    wrap.innerHTML = "<span></span><span></span><span></span><span></span>";
    el.summary.append(wrap);
  };

  const renderFileSummary = (info, stream = true) => {
    const tool = state.tool;
    if (!el.summary) return;
    state.streamId += 1;
    const streamId = state.streamId;
    el.summary.replaceChildren();
    el.summary.append(makeStatus("File inspected · ready"));
    const text = document.createElement("p");
    text.className = "lp-summary__text";
    const sentenceParts = [];
    const size = formatBytes(info.size ?? state.file?.size);
    if (info.pages) sentenceParts.push(`${info.name} is a ${info.pages}-page file (${size}).`);
    else if (info.width && info.height) sentenceParts.push(`${info.name} is a ${info.width} × ${info.height} image (${size}).`);
    else sentenceParts.push(`${info.name} is ready (${size}).`);
    sentenceParts.push(tool.description);
    if (tool.id === "merge-pdf") sentenceParts.push("The live panel runs one file at a time — open the full workspace to merge up to 10 PDFs.");
    if (tool.options?.some((option) => option.type === "password")) sentenceParts.push("Add your password in Settings before processing.");
    sentenceParts.push(`Output will be a ${tool.output.replace(".", "").toUpperCase()} file.`);
    const fullText = sentenceParts.join(" ");
    const specs = document.createElement("div");
    specs.className = "lp-specs";
    const bits = [];
    if (info.pages) bits.push(`<span class="lp-spec"><strong>${info.pages}</strong> page${info.pages === 1 ? "" : "s"}</span>`);
    if (info.width && info.height) bits.push(`<span class="lp-spec"><strong>${info.width} × ${info.height}</strong> px</span>`);
    bits.push(`<span class="lp-spec"><strong>${size}</strong> input</span>`);
    bits.push(`<span class="lp-spec"><strong>${tool.output.replace(".", "").toUpperCase()}</strong> output</span>`);
    specs.innerHTML = bits.join("");
    el.summary.append(text, specs);
    if (!stream || reduceMotion) {
      text.textContent = fullText;
      return;
    }
    text.classList.add("is-streaming");
    const start = performance.now();
    const duration = 520;
    const tick = (now) => {
      if (streamId !== state.streamId) return;
      const ratio = Math.min(1, (now - start) / duration);
      text.textContent = fullText.slice(0, Math.ceil(fullText.length * ratio));
      if (ratio < 1) window.requestAnimationFrame(tick);
      else text.classList.remove("is-streaming");
    };
    window.requestAnimationFrame(tick);
  };

  const renderCompletedSummary = (job) => {
    state.streamId += 1;
    if (!el.summary) return;
    el.summary.replaceChildren();
    el.summary.append(makeStatus("Complete · verified output"));
    const card = document.createElement("div");
    card.className = "lp-result";
    card.innerHTML = `<span class="lp-result__icon">${icon("check")}</span>`;
    const body = document.createElement("div");
    body.className = "lp-result__body";
    const title = document.createElement("div");
    title.className = "lp-result__title";
    title.textContent = job.output_name || "Converted file";
    const meta = document.createElement("div");
    meta.className = "lp-result__meta";
    meta.textContent = `${formatBytes(job.output_bytes)} · ${job.tool_name || state.tool.name} · ready to download`;
    body.append(title, meta);
    card.append(body);
    const text = document.createElement("p");
    text.className = "lp-summary__text";
    text.textContent = "Your file finished processing and passed verification. Download it now or find it again in your history — outputs are removed after the retention window.";
    const specs = document.createElement("div");
    specs.className = "lp-specs";
    const durationLabel = state.timerElapsed < 1000 ? "under 1s" : formatTime(state.timerElapsed);
    specs.innerHTML = `<span class="lp-spec">Completed in <strong>${durationLabel}</strong></span>` +
      `<span class="lp-spec"><strong>${formatBytes(job.output_bytes)}</strong> output</span>`;
    el.summary.append(card, text, specs);
  };

  const renderFileChip = () => {
    if (!el.chip) return;
    if (!state.file) {
      el.chip.hidden = true;
      el.chip.replaceChildren();
      return;
    }
    const info = state.info;
    el.chip.replaceChildren();
    const preview = document.createElement("span");
    preview.className = "lp-file-chip__preview";
    if (info?.preview) {
      const image = document.createElement("img");
      image.src = info.preview;
      image.alt = "";
      preview.append(image);
    } else {
      preview.innerHTML = icon(extensionOf(state.file.name) === ".pdf" ? "text" : "file");
    }
    const body = document.createElement("span");
    body.className = "lp-file-chip__body";
    const name = document.createElement("span");
    name.className = "lp-file-chip__name";
    name.textContent = state.file.name;
    const meta = document.createElement("span");
    meta.className = "lp-file-chip__meta";
    const bits = [formatBytes(info?.size ?? state.file.size)];
    if (info?.pages) bits.push(`${info.pages} page${info.pages === 1 ? "" : "s"}`);
    if (info?.width && info?.height) bits.push(`${info.width} × ${info.height}`);
    if (state.phase === "inspecting") bits.push("Inspecting…");
    meta.textContent = bits.join(" · ");
    body.append(name, meta);
    const change = document.createElement("button");
    change.type = "button";
    change.className = "lp-chip-btn";
    change.textContent = "Change";
    change.disabled = isBusy() || state.phase === "inspecting";
    change.addEventListener("click", () => el.input?.click());
    el.chip.append(preview, body, change);
    el.chip.hidden = false;
  };

  const renderPages = (info = state.info, loading = state.phase === "inspecting") => {
    if (!el.pages) return;
    el.pages.replaceChildren();
    if (loading) {
      const node = document.createElement("div");
      node.className = "lp-pages__loading";
      node.textContent = "Preparing page preview…";
      el.pages.append(node);
      return;
    }
    if (!state.file || !info) {
      const empty = document.createElement("div");
      empty.className = "lp-pages__empty";
      empty.innerHTML = `${icon("layers")}<span>Add a file to preview its pages here.</span>`;
      el.pages.append(empty);
      return;
    }
    const cardFor = (label, preview = "", number = null) => {
      const card = document.createElement("div");
      card.className = "lp-page-card";
      const sheet = document.createElement("div");
      sheet.className = "lp-page-card__sheet";
      if (preview) {
        const image = document.createElement("img");
        image.src = preview;
        image.alt = `Preview of ${label}`;
        sheet.append(image);
      } else {
        sheet.innerHTML = icon(extensionOf(state.file.name) === ".pdf" ? "text" : "image");
      }
      const caption = document.createElement("div");
      caption.className = "lp-page-card__label";
      caption.textContent = label;
      card.append(sheet, caption);
      return card;
    };
    if (info.pages) {
      const limit = Math.min(info.pages, 6);
      for (let index = 0; index < limit; index += 1) {
        el.pages.append(cardFor(`Page ${index + 1}`, index === 0 ? info.preview || "" : ""));
      }
      if (info.pages > limit) {
        const more = document.createElement("div");
        more.className = "lp-page-card__label";
        more.style.gridColumn = "1 / -1";
        more.textContent = `+ ${info.pages - limit} more page${info.pages - limit === 1 ? "" : "s"} in the output`;
        el.pages.append(more);
      }
    } else {
      const label = info.width && info.height ? `${info.width} × ${info.height} px` : (info.extension || "").replace(".", "").toUpperCase();
      el.pages.append(cardFor(label, info.preview || ""));
    }
  };

  const renderSettings = () => {
    const tool = state.tool;
    if (!el.settings) return;
    el.settings.replaceChildren();
    const options = (tool.options || []).filter((option) => option.type !== "hidden");
    if (!options.length) {
      const note = document.createElement("div");
      note.className = "lp-setting-note";
      note.innerHTML = icon("check");
      const body = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = "Recommended settings ready";
      const span = document.createElement("span");
      span.textContent = tool.id === "merge-pdf"
        ? "Need to combine several documents? Open the full workspace to add and reorder up to 10 PDFs."
        : "This tool runs with tuned defaults, so there is nothing else to configure. Auto-Optimize keeps these presets applied.";
      body.append(strong, span);
      note.append(body);
      el.settings.append(note);
      return;
    }
    options.forEach((option) => {
      const field = document.createElement("div");
      field.className = "lp-field";
      const id = `lp-option-${option.key}`;
      const label = document.createElement("label");
      label.htmlFor = id;
      label.textContent = option.label;
      let control;
      if (option.type === "select") {
        control = document.createElement("select");
        control.className = "select";
        (option.choices || []).forEach((choice) => {
          const [value, text] = Array.isArray(choice) ? choice : [choice.value, choice.label];
          const node = document.createElement("option");
          node.value = value;
          node.textContent = text;
          if (String(value) === String(option.default ?? "")) node.selected = true;
          control.append(node);
        });
      } else {
        control = document.createElement("input");
        control.className = "input";
        control.type = option.type === "password" ? "password" : option.type === "number" ? "number" : "text";
        if (option.type === "number") { control.min = "1"; control.max = "8000"; }
        if (option.type === "password") control.autocomplete = "new-password";
        control.value = option.default ?? option.value ?? "";
        if (option.placeholder) control.placeholder = option.placeholder;
      }
      control.id = id;
      control.dataset.lpOption = option.key;
      field.append(label, control);
      el.settings.append(field);
    });
  };

  const collectOptions = () => {
    const options = {};
    (state.tool.options || []).forEach((option) => {
      if (option.type === "hidden") {
        options[option.key] = option.value ?? option.default ?? "";
        return;
      }
      const field = $(`[data-lp-option="${option.key}"]`, el.settings);
      if (field) options[option.key] = field.value;
    });
    return options;
  };

  const applyDefaults = () => {
    (state.tool.options || []).forEach((option) => {
      if (option.type === "hidden") return;
      const field = $(`[data-lp-option="${option.key}"]`, el.settings);
      if (!field) return;
      field.value = option.default ?? "";
    });
  };

  /* ---------------------------- Tool selection / reset ----------------------- */

  const stopPolling = () => {
    if (state.pollHandle) window.clearTimeout(state.pollHandle);
    state.pollHandle = null;
  };

  const updateDropCopy = () => {
    const tool = state.tool;
    if (!tool) return;
    const firstExt = tool.accept[0] || "";
    const label = firstExt ? firstExt.replace(".", "").toUpperCase() : "file";
    if (el.dropTitle) el.dropTitle.textContent = tool.accept.length === 1 ? `Drop your ${label} here` : "Drop your file here";
    if (el.dropDesc) el.dropDesc.textContent = `or click to browse · ${tool.accept.join(", ")} · max 50 MB`;
    if (el.dropzone) el.dropzone.setAttribute("aria-label", `Choose a file for ${tool.name} or drag and drop it here`);
    if (el.input) el.input.accept = tool.accept.join(",");
  };

  const resetUI = () => {
    resetTimer();
    if (el.chip) { el.chip.hidden = true; el.chip.replaceChildren(); }
    if (el.dropzone) el.dropzone.hidden = false;
    if (el.input) el.input.value = "";
    if (el.auto) {
      el.auto.classList.remove("is-applied");
      el.auto.setAttribute("aria-pressed", "false");
    }
    if (el.autoLabel) el.autoLabel.textContent = "Auto-Optimize";
    state.auto = false;
    setError("");
    setProgress(0);
    setStatus("Ready when you are");
    renderAction();
    if (el.fileName) el.fileName.textContent = "No file selected · 0 MB";
    renderFileChip();
    renderIdleSummary();
    renderPages(null, false);
  };

  const cancelRemoteJob = () => {
    if (!state.jobId || !isBusy()) return;
    fetch(`/api/jobs/${state.jobId}/cancel`, {
      method: "POST", headers: { "X-CSRF-Token": csrf, Accept: "application/json" },
    }).catch(() => {});
  };

  const selectTool = (toolId, options = {}) => {
    const tool = toolMap.get(toolId);
    if (!tool) return;
    if (state.jobId && isBusy()) cancelRemoteJob();
    stopPolling();
    state.tool = tool;
    state.file = null;
    state.info = null;
    state.jobId = null;
    state.job = null;
    state.phase = "idle";
    state.streamId += 1;
    if (el.toolName) el.toolName.textContent = tool.name;
    if (el.open) el.open.href = `/tools/${tool.id}`;
    updateDropCopy();
    renderSettings();
    resetUI();
    $$("[data-select-tool]").forEach((node) => node.classList.toggle("is-selected", node.dataset.selectTool === tool.id));
    if (options.pulse) {
      panel.classList.remove("is-switching");
      void panel.offsetWidth;
      panel.classList.add("is-switching");
    }
    if (options.scroll) {
      const target = window.matchMedia("(max-width: 1080px)").matches ? panel : document.querySelector(".bento-hero");
      target?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
  };

  /* ------------------------------- File intake -------------------------------- */

  const goLogin = () => { window.location.href = loginUrl(); };

  const acceptFile = async (file) => {
    if (!authenticated) { goLogin(); return; }
    if (!file || isBusy() || state.phase === "inspecting") return;
    setError("");
    const ext = extensionOf(file.name);
    if (!state.tool.accept.includes(ext)) {
      setError(`${file.name} is not supported here. Choose ${state.tool.accept.join(", ")}.`);
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError(`${file.name} is larger than the 50 MB limit.`);
      return;
    }
    stopPolling();
    resetTimer();
    state.file = file;
    state.info = null;
    state.jobId = null;
    state.job = null;
    state.phase = "inspecting";
    state.streamId += 1;
    if (el.dropzone) el.dropzone.hidden = true;
    if (el.fileName) el.fileName.textContent = `${file.name} · ${formatBytes(file.size)}`;
    renderFileChip();
    renderLoadingSummary();
    renderPages(null, true);
    setProgress(3);
    setStatus("Inspecting file…");
    renderAction();
    const form = new FormData();
    form.append("tool_id", state.tool.id);
    form.append("file", file, file.name);
    try {
      const response = await fetch("/api/files/inspect", {
        method: "POST", headers: { "X-CSRF-Token": csrf, Accept: "application/json" }, body: form,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "This file could not be inspected.");
      if (state.file !== file) return;
      state.info = data;
      state.phase = "ready";
      const bits = [formatBytes(data.size ?? file.size)];
      if (data.pages) bits.push(`${data.pages} page${data.pages === 1 ? "" : "s"}`);
      if (data.width && data.height) bits.push(`${data.width} × ${data.height}`);
      if (el.fileName) el.fileName.textContent = `${data.name || file.name} · ${bits.join(" · ")}`;
      renderFileChip();
      setProgress(0);
      setStatus("File inspected · ready to process");
      renderFileSummary(data, true);
      renderPages(data, false);
      renderAction();
    } catch (error) {
      if (state.file !== file) return;
      state.file = null;
      state.info = null;
      state.phase = "idle";
      resetTimer();
      if (el.dropzone) el.dropzone.hidden = false;
      if (el.fileName) el.fileName.textContent = "No file selected · 0 MB";
      renderFileChip();
      renderIdleSummary();
      renderPages(null, false);
      setProgress(0);
      setStatus("Ready when you are");
      setError(error?.message || "This file could not be inspected.");
      renderAction();
      showToast(error?.message || "This file could not be inspected.", "error", "Could not add file");
    }
  };

  /* ----------------------------------- Tabs ---------------------------------- */

  const showTab = (name) => {
    const names = ["summary", "pages", "settings"];
    const index = Math.max(0, names.indexOf(name));
    if (el.tabs) el.tabs.style.setProperty("--lp-tab", String(index));
    el.tabButtons.forEach((button) => {
      const active = button.dataset.lpTab === names[index];
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
    el.panes.forEach((pane) => pane.classList.toggle("is-active", pane.dataset.lpPane === names[index]));
  };

  /* ------------------------------- Real job flow ------------------------------ */

  const failJob = (message) => {
    stopPolling();
    stopTimer(true);
    state.phase = "failed";
    setStatus("Conversion failed");
    setError(message);
    setPhase("failed", "Conversion failed");
    if (el.summary) {
      state.streamId += 1;
      el.summary.replaceChildren();
      el.summary.append(makeStatus("Needs attention"));
      const text = document.createElement("p");
      text.className = "lp-summary__text";
      text.textContent = "Nothing was downloaded because the conversion did not finish. Check the message above, adjust the file or settings, then try again.";
      el.summary.append(text);
    }
  };

  const downloadResult = () => {
    const job = state.job;
    if (!job?.download_url) return;
    const link = document.createElement("a");
    link.href = job.download_url;
    if (job.output_name) link.download = job.output_name;
    document.body.append(link);
    link.click();
    link.remove();
    showToast("Download started. The file is also saved in your history.", "success", "Downloading result");
  };

  const schedulePoll = (delay) => {
    stopPolling();
    state.pollHandle = window.setTimeout(pollJob, delay);
  };

  const pollJob = async () => {
    state.pollHandle = null;
    if (!state.jobId) return;
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(state.jobId)}`, { headers: { Accept: "application/json" } });
      if (response.status === 401) { failJob("Your session expired. Sign in again to continue."); return; }
      if (response.status === 404) { failJob("This job could not be found. Start a new conversion."); return; }
      if (!response.ok) throw new Error("Could not read the job status.");
      const job = await response.json();
      if (!state.jobId) return;
      state.networkFailures = 0;
      state.job = job;
      setProgress(job.progress || 0);

      if (job.status === "COMPLETED") {
        stopPolling();
        stopTimer(true);
        state.phase = "completed";
        setProgress(100);
        setError("");
        setPhase("completed", "Ready to download");
        renderCompletedSummary(job);
        window.dispatchEvent(new CustomEvent("fileora:queue"));
        showToast("Your file finished processing and is ready to download.", "success", "Conversion complete");
        return;
      }
      if (job.status === "FAILED") {
        failJob(job.error || "The conversion failed. Check your file and settings, then try again.");
        return;
      }
      if (job.status === "CANCELLED") {
        stopPolling();
        stopTimer(true);
        state.phase = "cancelled";
        setPhase("cancelled", "Cancelled");
        setError("This conversion was cancelled. No output was created.");
        return;
      }
      if (Date.now() > state.deadline) {
        failJob("This is taking longer than expected. The job may still be running — check your dashboard or try again.");
        return;
      }
      const messages = {
        QUEUED: job.message || "Queued for processing…",
        VALIDATING: job.message || "Validating your file…",
        PROCESSING: job.message || "Processing your file…",
        FINALIZING: job.message || "Finalizing output…",
      };
      setPhase(String(job.status || "processing").toLowerCase(), messages[job.status] || job.message || "Working on your file…");
      state.pollDelay = Math.min(1800, Math.round(state.pollDelay * 1.12));
      schedulePoll(state.pollDelay);
    } catch (_error) {
      state.networkFailures += 1;
      if (state.networkFailures >= 5) {
        failJob("The connection was lost while checking the job. It may still finish — check your dashboard before retrying.");
        return;
      }
      setStatus("Connection lost. Retrying…");
      schedulePoll(1400);
    }
  };

  const startJob = async () => {
    if (!authenticated) { goLogin(); return; }
    if (state.phase === "completed") { downloadResult(); return; }
    if (isBusy() || state.phase === "inspecting") return;
    if (!state.file) { el.input?.click(); return; }
    if (!state.info) return;

    setError("");
    state.jobId = null;
    state.job = null;
    state.pollDelay = 600;
    state.networkFailures = 0;
    state.deadline = Date.now() + 15 * 60 * 1000;
    state.streamId += 1;
    startTimer();
    setPhase("uploading", "Uploading file securely…");
    setProgress(4);
    if (el.summary) {
      el.summary.replaceChildren();
      el.summary.append(makeStatus("Uploading for processing", true));
      const wrapper = document.createElement("div");
      wrapper.className = "lp-skeleton";
      wrapper.innerHTML = "<span></span><span></span><span></span><span></span>";
      el.summary.append(wrapper);
    }

    const form = new FormData();
    form.append("tool_id", state.tool.id);
    form.append("options", JSON.stringify(collectOptions()));
    form.append("files", state.file, state.file.name);
    try {
      const response = await fetch("/api/jobs", {
        method: "POST", headers: { "X-CSRF-Token": csrf, Accept: "application/json" }, body: form,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not start the conversion.");
      state.jobId = data.id;
      state.job = data;
      setPhase("queued", data.message || "Queued for processing…");
      setProgress(data.progress || 12);
      schedulePoll(500);
    } catch (error) {
      if (error?.message === "Failed to fetch") {
        failJob("The upload could not reach the server. Check your connection and try again.");
      } else {
        failJob(error?.message || "Could not start the conversion.");
      }
    }
  };

  const resetAll = () => {
    if (state.jobId && isBusy()) cancelRemoteJob();
    stopPolling();
    state.jobId = null;
    state.job = null;
    state.file = null;
    state.info = null;
    state.phase = "idle";
    state.streamId += 1;
    if (state.tool) renderSettings();
    resetUI();
  };

  /* --------------------------------- Events ---------------------------------- */

  el.tabButtons.forEach((button) => button.addEventListener("click", () => showTab(button.dataset.lpTab)));

  if (el.dropzone) {
    el.dropzone.addEventListener("click", (event) => {
      if (event.target.closest("input")) return;
      if (!authenticated) { goLogin(); return; }
      if (isBusy() || state.phase === "inspecting") return;
      el.input?.click();
    });
    el.dropzone.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      el.dropzone.click();
    });
    ["dragenter", "dragover"].forEach((type) => el.dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!authenticated || isBusy() || state.phase === "inspecting") return;
      state.dragDepth += 1;
      el.dropzone.classList.add("is-dragging");
    }));
    ["dragleave"].forEach((type) => el.dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      state.dragDepth = Math.max(0, state.dragDepth - 1);
      if (!state.dragDepth) el.dropzone.classList.remove("is-dragging");
    }));
    el.dropzone.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      state.dragDepth = 0;
      el.dropzone.classList.remove("is-dragging");
      const file = event.dataTransfer?.files?.[0];
      if (file) acceptFile(file);
    });
  }

  const inner = $(".live-inner", panel);
  if (inner) {
    ["dragenter", "dragover"].forEach((type) => inner.addEventListener(type, (event) => {
      if (!event.dataTransfer?.types?.includes("Files")) return;
      event.preventDefault();
    }));
    inner.addEventListener("drop", (event) => {
      if (!event.dataTransfer?.files?.length) return;
      event.preventDefault();
      if (event.target.closest("[data-lp-dropzone]")) return;
      if (!authenticated) { goLogin(); return; }
      acceptFile(event.dataTransfer.files[0]);
    });
  }

  el.input?.addEventListener("change", () => {
    const file = el.input.files?.[0];
    el.input.value = "";
    if (file) acceptFile(file);
  });

  el.action?.addEventListener("click", startJob);
  el.reset?.addEventListener("click", resetAll);

  el.auto?.addEventListener("click", () => {
    state.auto = !state.auto;
    if (state.auto) applyDefaults();
    el.auto.classList.toggle("is-applied", state.auto);
    el.auto.setAttribute("aria-pressed", String(state.auto));
    if (el.autoLabel) el.autoLabel.textContent = state.auto ? "Applied" : "Auto-Optimize";
    if (state.auto) {
      showToast("Recommended settings are applied for this tool.", "success", "Auto-Optimize");
    }
  });

  /* Clicking a tool card preloads the processor on the homepage. */
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-select-tool]");
    if (!link) return;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!link.dataset.selectTool || !toolMap.has(link.dataset.selectTool)) return;
    if (link.closest(".related-tools")) return;
    event.preventDefault();
    selectTool(link.dataset.selectTool, { pulse: true, scroll: true });
  });

  window.FileoraBento = {
    ...(window.FileoraBento || {}),
    selectTool,
    onStrength: (index) => {
      if (state.tool?.id !== "compress-pdf" || state.file) return;
      const names = ["Light", "Balanced", "Extreme"];
      const strength = names[index] || "Balanced";
      const status = el.summary?.querySelector(".lp-summary__status span");
      if (status) status.textContent = `${strength} profile ready`;
    },
  };

  /* ---------------------------------- Init ----------------------------------- */

  showTab("summary");
  selectTool(toolMap.has("compress-pdf") ? "compress-pdf" : tools[0].id);
})();

