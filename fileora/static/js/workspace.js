/* File to PDF conversion workspace — real files, real job states, no simulated progress. */
(() => {
  "use strict";

  const root = document.querySelector("[data-workspace]");
  if (!root) return;

  const $ = (selector) => root.querySelector(selector);
  const $$ = (selector) => Array.from(root.querySelectorAll(selector));
  const csrf = document.querySelector('meta[name="csrf-token"]')?.content || "";
  const authenticated = root.dataset.authenticated === "true";
  const multiple = root.dataset.multiple === "true";
  const toolId = root.dataset.toolId;
  const accept = root.dataset.accept.split(",").map((item) => item.trim()).filter(Boolean);
  const maxFiles = multiple ? 10 : 1;
  const maxBytes = 50 * 1024 * 1024;

  const zone = $("[data-upload-zone]");
  const input = $("[data-file-input]");
  const list = $("[data-file-list]");
  const countLabel = $("[data-file-count]");
  const actionRow = $("[data-action-row]");
  const startButton = $("[data-start]");
  const clearButton = $("[data-clear-files]");
  const uploadError = $("[data-upload-error]");
  const uploadErrorText = $("[data-upload-error-text]");
  const statusBadge = $("[data-status-badge]");
  const statusMessage = $("[data-status-message]");
  const statusPercent = $("[data-status-percent]");
  const progress = $("[data-progress]");
  const progressBar = $("[data-progress-bar]");
  const jobError = $("[data-job-error]");
  const jobErrorText = $("[data-job-error-text]");
  const cancelButton = $("[data-cancel-job]");
  const retryButton = $("[data-retry]");
  const resultCard = $("[data-result-card]");
  const resultName = $("[data-result-name]");
  const resultMeta = $("[data-result-meta]");
  const downloadLink = $("[data-download]");
  const resetButton = $("[data-reset]");

  const ACTIVE_PHASES = new Set(["UPLOADING", "VALIDATING", "QUEUED", "PROCESSING", "FINALIZING"]);
  const CANCELLABLE = new Set(["QUEUED", "VALIDATING", "PROCESSING", "FINALIZING"]);
  const PHASE_LABELS = {
    IDLE: "Idle", FILE_SELECTED: "File selected", UPLOADING: "Uploading", VALIDATING: "Validating",
    QUEUED: "Queued", PROCESSING: "Processing", FINALIZING: "Finalizing", COMPLETED: "Completed",
    FAILED: "Failed", CANCELLED: "Cancelled",
  };

  const state = {
    files: [], jobId: null, phase: "IDLE", timer: null, inspecting: 0, dragDepth: 0,
    submitting: false, pollDelay: 800, lastProgress: -1, lastProgressAt: 0,
    networkFailures: 0, deadline: 0,
  };

  const formatBytes = (bytes) => {
    if (!bytes && bytes !== 0) return "—";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  };

  const describeError = (error) =>
    error?.name === "AbortError"
      ? "The request timed out. Check your connection and try again."
      : error?.message || "Something went wrong.";

  const fetchWithTimeout = async (url, options = {}, timeout = 30000) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeout);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      window.clearTimeout(timer);
    }
  };

  const showUploadError = (message) => {
    uploadErrorText.textContent = message;
    uploadError.hidden = false;
    window.Fileora?.toast(message, "error", "File not added");
  };

  const clearUploadError = () => { uploadError.hidden = true; uploadErrorText.textContent = ""; };

  const extensionOf = (name) => {
    const dot = name.lastIndexOf(".");
    return dot === -1 ? "" : name.slice(dot).toLowerCase();
  };

  const addFiles = async (incoming) => {
    if (!authenticated) return;
    clearUploadError();
    if (ACTIVE_PHASES.has(state.phase) || state.submitting) return;
    const space = maxFiles - state.files.length;
    if (space <= 0) {
      showUploadError(`This tool accepts ${maxFiles} file${maxFiles > 1 ? "s" : ""} at a time.`);
      return;
    }
    const candidates = incoming.slice(0, space);
    if (incoming.length > space) showUploadError(`Only ${space} more file${space === 1 ? "" : "s"} can be added.`);

    candidates.forEach((file) => {
      if (!accept.includes(extensionOf(file.name))) {
        showUploadError(`${file.name}: unsupported file type. Expected ${accept.join(", ")}.`);
        return;
      }
      if (file.size > maxBytes) {
        showUploadError(`${file.name} is larger than the 50 MB limit.`);
        return;
      }
      state.inspecting += 1;
      setPhase("FILE_SELECTED", "Inspecting " + file.name + "…");
      const record = { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, info: null };
      state.files.push(record);
      renderFiles();
      inspect(record);
    });
  };

  const inspect = async (record) => {
    const form = new FormData();
    form.append("tool_id", toolId);
    form.append("file", record.file, record.file.name);
    try {
      const response = await fetchWithTimeout("/api/files/inspect", {
        method: "POST", headers: { "X-CSRF-Token": csrf }, body: form,
      }, 30000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not inspect this file.");
      record.info = data;
    } catch (error) {
      state.files = state.files.filter((item) => item.id !== record.id);
      showUploadError(describeError(error));
    } finally {
      state.inspecting -= 1;
      renderFiles();
      if (!state.inspecting && state.files.length && state.phase === "FILE_SELECTED") {
        setPhase("FILE_SELECTED", `${state.files.length} file${state.files.length === 1 ? "" : "s"} ready.`);
      }
    }
  };

  const fileMeta = (info, file) => {
    const bits = [formatBytes(info?.size ?? file.size)];
    if (info?.pages) bits.push(`${info.pages} page${info.pages === 1 ? "" : "s"}`);
    if (info?.width && info?.height) bits.push(`${info.width} × ${info.height}`);
    return bits.join(" · ");
  };

  const renderFiles = () => {
    list.replaceChildren();
    state.files.forEach((record) => {
      const info = record.info;
      const item = document.createElement("div");
      item.className = "file-item";
      item.dataset.fileId = record.id;
      if (multiple) item.draggable = true;

      const preview = document.createElement("div");
      preview.className = "file-item__preview";
      if (info?.preview) {
        const image = document.createElement("img");
        image.src = info.preview;
        image.alt = "";
        preview.append(image);
      } else {
        preview.innerHTML = `<svg aria-hidden="true"><use href="#i-${info?.extension?.includes('pdf') ? 'text' : 'file'}"/></svg>`;
      }

      const body = document.createElement("div");
      body.className = "file-item__body";
      const name = document.createElement("div");
      name.className = "file-item__name";
      name.textContent = record.file.name;
      const meta = document.createElement("div");
      meta.className = "file-item__meta";
      meta.textContent = info ? fileMeta(info, record.file) : "Inspecting…";
      body.append(name, meta);

      const actions = document.createElement("div");
      actions.className = "file-item__actions";
      if (multiple) {
        const handle = document.createElement("span");
        handle.className = "file-item__handle";
        handle.title = "Drag to reorder";
        handle.innerHTML = `<svg aria-hidden="true"><use href="#i-grip"/></svg>`;
        actions.append(handle);
      }
      const remove = document.createElement("button");
      remove.className = "btn btn--icon btn--sm btn--ghost";
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${record.file.name}`);
      remove.innerHTML = `<svg aria-hidden="true"><use href="#i-trash"/></svg>`;
      remove.addEventListener("click", () => removeFile(record.id));
      actions.append(remove);

      item.append(preview, body, actions);

      if (multiple) {
        item.addEventListener("dragstart", (event) => {
          event.dataTransfer.setData("text/plain", record.id);
          item.classList.add("is-dragging");
        });
        item.addEventListener("dragend", () => {
          item.classList.remove("is-dragging");
          $$(".file-item").forEach((node) => node.classList.remove("is-drop-target"));
        });
        item.addEventListener("dragover", (event) => {
          event.preventDefault();
          item.classList.add("is-drop-target");
        });
        item.addEventListener("dragleave", () => item.classList.remove("is-drop-target"));
        item.addEventListener("drop", (event) => {
          event.preventDefault();
          item.classList.remove("is-drop-target");
          const draggedId = event.dataTransfer.getData("text/plain");
          if (!draggedId || draggedId === record.id) return;
          const from = state.files.findIndex((entry) => entry.id === draggedId);
          const to = state.files.findIndex((entry) => entry.id === record.id);
          if (from < 0 || to < 0) return;
          const [moved] = state.files.splice(from, 1);
          state.files.splice(to, 0, moved);
          renderFiles();
        });
      }
      list.append(item);
    });

    const ready = state.files.every((record) => record.info);
    list.hidden = state.files.length === 0;
    countLabel.textContent = `${state.files.length} file${state.files.length === 1 ? "" : "s"} selected`;
    actionRow.hidden = state.files.length === 0;
    startButton.disabled = !ready || state.inspecting > 0 || !authenticated || state.submitting || ACTIVE_PHASES.has(state.phase);
    clearButton.disabled = state.submitting || ACTIVE_PHASES.has(state.phase);
  };

  const removeFile = (id) => {
    if (ACTIVE_PHASES.has(state.phase) || state.submitting) return;
    const item = root.querySelector(`[data-file-id="${id}"]`);
    if (item) {
      item.classList.add("is-removing");
      window.setTimeout(() => {
        state.files = state.files.filter((record) => record.id !== id);
        renderFiles();
        if (!state.files.length) setPhase("IDLE", "Choose a file to begin.");
      }, 180);
    } else {
      state.files = state.files.filter((record) => record.id !== id);
      renderFiles();
    }
  };

  const setPhase = (phase, message) => {
    state.phase = phase;
    const label = PHASE_LABELS[phase] || phase;
    statusBadge.textContent = label;
    statusBadge.className = "badge " + (
      phase === "COMPLETED" ? "badge--success" : phase === "FAILED" ? "badge--danger" :
        ACTIVE_PHASES.has(phase) ? "badge--warning" : "badge--neutral"
    );
    statusBadge.innerHTML = `<span class="badge__dot"></span>${label}`;
    statusMessage.textContent = message;
    cancelButton.hidden = !CANCELLABLE.has(phase);
    retryButton.hidden = !(phase === "FAILED" || phase === "CANCELLED");
    progressBar.classList.toggle("is-error", phase === "FAILED");
    progressBar.classList.toggle("is-success", phase === "COMPLETED");
    if (phase === "IDLE" || phase === "FILE_SELECTED") setProgress(0);
    renderFiles();
  };

  const setProgress = (value) => {
    const percent = Math.max(0, Math.min(100, Number(value) || 0));
    progressBar.style.width = `${percent}%`;
    statusPercent.textContent = `${percent}%`;
    progress.setAttribute("aria-valuenow", String(percent));
  };

  const collectOptions = () => {
    const options = {};
    $$("[data-option-key]").forEach((field) => {
      options[field.dataset.optionKey] = field.value;
    });
    return options;
  };

  const stopPolling = () => {
    if (state.timer) window.clearTimeout(state.timer);
    state.timer = null;
  };

  const startJob = async () => {
    // Ad-block gate: never start a server job while a blocker is active.
    if (window.FileoraGuard && typeof window.FileoraGuard.ensure === "function") {
      const allowed = await window.FileoraGuard.ensure();
      if (!allowed) return;
    }
    if (!state.files.length || state.submitting || ACTIVE_PHASES.has(state.phase)) return;
    if (state.files.some((record) => !record.info)) return;
    state.submitting = true;
    clearUploadError();
    jobError.hidden = true;
    resultCard.hidden = true;
    setPhase("UPLOADING", "Uploading files…");
    setProgress(5);
    const form = new FormData();
    form.append("tool_id", toolId);
    form.append("options", JSON.stringify(collectOptions()));
    state.files.forEach((record) => form.append("files", record.file, record.file.name));
    try {
      const response = await fetchWithTimeout("/api/jobs", {
        method: "POST", headers: { "X-CSRF-Token": csrf }, body: form,
      }, 120000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not start the conversion.");
      state.jobId = data.id;
      state.pollDelay = 800;
      state.lastProgress = -1;
      state.lastProgressAt = Date.now();
      state.networkFailures = 0;
      state.deadline = Date.now() + 15 * 60 * 1000;
      setPhase("QUEUED", "Queued for processing…");
      setProgress(data.progress || 15);
      pollJob();
    } catch (error) {
      const message = describeError(error);
      setPhase("FAILED", message);
      setProgress(0);
      jobErrorText.textContent = message;
      jobError.hidden = false;
    } finally {
      state.submitting = false;
      renderFiles();
    }
  };

  const pollJob = async () => {
    if (!state.jobId) return;
    state.timer = null;
    try {
      const response = await fetchWithTimeout(`/api/jobs/${state.jobId}`, {
        headers: { Accept: "application/json" },
      }, 15000);
      if (response.status === 401) {
        stopPolling();
        setPhase("FAILED", "Your session expired. Sign in again to continue.");
        jobErrorText.textContent = "Your session expired. Sign in again to continue.";
        jobError.hidden = false;
        return;
      }
      if (response.status === 404) {
        stopPolling();
        setPhase("FAILED", "This job could not be found.");
        jobErrorText.textContent = "This job could not be found. Start a new conversion.";
        jobError.hidden = false;
        return;
      }
      if (!response.ok) throw new Error("Could not read the job status.");
      const job = await response.json();
      state.networkFailures = 0;
      if (job.progress !== state.lastProgress) {
        state.lastProgress = job.progress;
        state.lastProgressAt = Date.now();
      }
      setProgress(job.progress);
      setPhase(job.status, job.message || "Working on your files…");

      if (job.status === "COMPLETED") {
        stopPolling();
        showResult(job);
        window.Fileora?.toast("Your file is ready to download.", "success", "Conversion complete");
        return;
      }
      if (job.status === "FAILED") {
        stopPolling();
        const message = job.error || "The conversion failed. Check your file and try again.";
        statusMessage.textContent = "Conversion failed.";
        jobErrorText.textContent = message;
        jobError.hidden = false;
        return;
      }
      if (job.status === "CANCELLED") {
        stopPolling();
        jobErrorText.textContent = "This conversion was cancelled. No output was created.";
        jobError.hidden = false;
        return;
      }
      if (Date.now() > state.deadline) {
        stopPolling();
        setPhase("FAILED", "This is taking longer than expected. The job may still be running; check your dashboard.");
        jobErrorText.textContent = "The request timed out. The job may still be running; check your dashboard or try again.";
        jobError.hidden = false;
        return;
      }
      if (Date.now() - state.lastProgressAt > 3 * 60 * 1000) {
        statusMessage.textContent = "Still working… large files can take a few minutes.";
      }
    } catch (error) {
      state.networkFailures += 1;
      if (state.networkFailures >= 6) {
        stopPolling();
        setPhase("FAILED", "The connection was lost. Check your network and try again.");
        jobErrorText.textContent = "The connection was lost while checking the job. It may still finish; check your dashboard.";
        jobError.hidden = false;
        return;
      }
      statusMessage.textContent = "Connection lost. Retrying…";
    }
    state.pollDelay = Math.min(2500, Math.round(state.pollDelay * 1.25));
    state.timer = window.setTimeout(pollJob, state.pollDelay);
  };

  const showResult = (job) => {
    resultName.textContent = job.output_name || "Converted file";
    resultMeta.textContent = `${formatBytes(job.output_bytes)} · ${job.tool_name} · ready to download`;
    downloadLink.href = job.download_url || "#";
    if (job.output_name) downloadLink.setAttribute("download", job.output_name);
    resultCard.hidden = false;
    resultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const cancelJob = async () => {
    if (!state.jobId || cancelButton.hidden || cancelButton.disabled) return;
    cancelButton.disabled = true;
    cancelButton.classList.add("is-loading");
    try {
      const response = await fetchWithTimeout(`/api/jobs/${state.jobId}/cancel`, {
        method: "POST", headers: { "X-CSRF-Token": csrf },
      }, 15000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not cancel this job.");
      statusMessage.textContent = data.status === "CANCELLED" ? "Cancelled." : "Cancellation requested…";
      cancelButton.hidden = true;
    } catch (error) {
      window.Fileora?.toast(describeError(error), "error", "Cancel failed");
    } finally {
      cancelButton.disabled = false;
      cancelButton.classList.remove("is-loading");
    }
  };

  const reset = () => {
    stopPolling();
    state.jobId = null;
    state.files = [];
    state.inspecting = 0;
    state.submitting = false;
    state.pollDelay = 800;
    state.lastProgress = -1;
    state.networkFailures = 0;
    jobError.hidden = true;
    resultCard.hidden = true;
    clearUploadError();
    setPhase("IDLE", "Choose a file to begin.");
    input.value = "";
  };

  /* Events */
  zone?.addEventListener("click", (event) => {
    if (!authenticated) return;
    if (event.target.closest("input")) return;
    input.click();
  });
  zone?.addEventListener("keydown", (event) => {
    if (!authenticated) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      input.click();
    }
  });
  input?.addEventListener("change", () => {
    addFiles(Array.from(input.files || []));
    input.value = "";
  });

  ["dragenter", "dragover"].forEach((type) => zone?.addEventListener(type, (event) => {
    event.preventDefault();
    if (!authenticated) return;
    state.dragDepth += 1;
    zone.classList.add("is-dragging");
  }));
  ["dragleave", "drop"].forEach((type) => zone?.addEventListener(type, (event) => {
    event.preventDefault();
    state.dragDepth = Math.max(0, state.dragDepth - 1);
    if (!state.dragDepth) zone.classList.remove("is-dragging");
  }));
  zone?.addEventListener("drop", (event) => {
    if (!authenticated) return;
    addFiles(Array.from(event.dataTransfer?.files || []));
  });

  startButton?.addEventListener("click", startJob);
  clearButton?.addEventListener("click", reset);
  resetButton?.addEventListener("click", reset);
  cancelButton?.addEventListener("click", cancelJob);
  retryButton?.addEventListener("click", startJob);

  if (!authenticated) {
    zone?.setAttribute("tabindex", "-1");
    zone?.classList.add("is-disabled");
    startButton.disabled = true;
  }
  setPhase("IDLE", "Choose a file to begin.");
})();
