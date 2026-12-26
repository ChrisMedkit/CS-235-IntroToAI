// Experiment Report UI panel for Christopia.
// Renders computed offline summaries, optional memory-only Home AI explanations,
// and LaTeX (.tex) exports with Blob URL cleanup. No storage, no untrusted HTML.

import {
  describeExperiment,
  explainExperiment,
  latexReport,
} from "./experiment-report.js";

function getSnapshotKey(snapshot) {
  const id =
    typeof snapshot?.id === "string" && snapshot.id.trim().length > 0
      ? snapshot.id.trim()
      : "current-record";
  const revision =
    snapshot?.revision === null || snapshot?.revision === undefined
      ? "unversioned"
      : String(snapshot.revision);
  return `${id}::${revision}`;
}

function getSnapshotTitle(snapshot) {
  return typeof snapshot?.title === "string" && snapshot.title.trim().length > 0
    ? snapshot.title.trim()
    : "Untitled Experiment";
}

function getSnapshotRevision(snapshot) {
  return snapshot?.revision === null || snapshot?.revision === undefined
    ? "unversioned"
    : String(snapshot.revision);
}

function buildExportFilename(snapshot) {
  const rawBase =
    typeof snapshot?.id === "string" && snapshot.id.trim().length > 0
      ? snapshot.id.trim()
      : getSnapshotTitle(snapshot);
  const slug = rawBase
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const rev = getSnapshotRevision(snapshot)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = slug || "experiment-report";
  return rev ? `${base}-rev-${rev}.tex` : `${base}.tex`;
}

/**
 * Mount the Experiment Report UI inside `root`.
 *
 * @param {object} options
 * @param {HTMLElement} options.root
 * @param {(message: string) => void} [options.notify]
 * @param {() => string} [options.getBaseUrl]
 * @param {typeof fetch} [options.fetchImpl]
 * @returns {{ setSnapshot: (snapshot: object | null) => void, clear: () => void, destroy: () => void }}
 */
export function createExperimentReport({
  root,
  notify,
  getBaseUrl,
  fetchImpl,
} = {}) {
  if (!root || typeof root.append !== "function" || typeof root.replaceChildren !== "function") {
    throw new TypeError("createExperimentReport({ root }) requires a valid DOM root element.");
  }

  const doc = root.ownerDocument || globalThis.document;
  if (!doc || typeof doc.createElement !== "function") {
    throw new TypeError("createExperimentReport requires a Document.");
  }

  const emitNotify = typeof notify === "function" ? notify : () => {};
  const resolveBaseUrl = typeof getBaseUrl === "function" ? getBaseUrl : () => "";
  const lifecycleController = new AbortController();

  let destroyed = false;
  let currentSnapshot = null;
  let currentSnapshotKey = "";
  let currentAiAnswer = "";
  let activeRequestController = null;
  let requestGen = 0;

  // Build DOM using createElement + textContent only (no innerHTML).
  const container = doc.createElement("section");
  container.className = "exp-report window";
  container.setAttribute("aria-label", "Experiment Report");

  const header = doc.createElement("div");
  header.className = "exp-report-header";

  const heading = doc.createElement("h3");
  heading.className = "exp-report-title";
  heading.textContent = "Experiment Report";

  const metaEl = doc.createElement("span");
  metaEl.id = "exp-meta";
  metaEl.className = "exp-report-meta";
  metaEl.textContent = "No saved revision loaded";

  header.append(heading, metaEl);

  const summaryPanel = doc.createElement("div");
  summaryPanel.className = "exp-report-panel";

  const summaryLabel = doc.createElement("div");
  summaryLabel.className = "exp-report-label";
  summaryLabel.textContent = "Computed Offline Summary";

  const summaryEl = doc.createElement("pre");
  summaryEl.id = "exp-summary";
  summaryEl.className = "exp-report-summary";
  summaryEl.textContent = "Save or select an experiment snapshot to view its computed summary.";

  summaryPanel.append(summaryLabel, summaryEl);

  const controlsPanel = doc.createElement("div");
  controlsPanel.className = "exp-report-panel exp-report-controls";

  const tokenRow = doc.createElement("div");
  tokenRow.className = "exp-report-token-row";

  const tokenLabel = doc.createElement("label");
  tokenLabel.htmlFor = "exp-ai-token";
  tokenLabel.className = "exp-report-label";
  tokenLabel.textContent = "Home AI Token (memory-only, never Online)";

  const tokenInput = doc.createElement("input");
  tokenInput.id = "exp-ai-token";
  tokenInput.className = "exp-report-token";
  tokenInput.type = "password";
  tokenInput.autocomplete = "off";
  tokenInput.spellcheck = false;
  tokenInput.placeholder = "Optional Home AI bearer token";

  tokenRow.append(tokenLabel, tokenInput);

  const actionsRow = doc.createElement("div");
  actionsRow.className = "exp-report-actions";

  const askButton = doc.createElement("button");
  askButton.id = "exp-ai-ask";
  askButton.className = "exp-report-btn";
  askButton.type = "button";
  askButton.textContent = "Ask Home AI";
  askButton.disabled = true;

  const exportButton = doc.createElement("button");
  exportButton.id = "exp-export";
  exportButton.className = "exp-report-btn";
  exportButton.type = "button";
  exportButton.textContent = "Export .tex";
  exportButton.disabled = true;

  actionsRow.append(askButton, exportButton);

  const statusEl = doc.createElement("p");
  statusEl.id = "exp-status";
  statusEl.className = "exp-report-status";
  statusEl.setAttribute("role", "status");
  statusEl.textContent = "";

  const errorEl = doc.createElement("p");
  errorEl.id = "exp-error";
  errorEl.className = "exp-report-error";
  errorEl.setAttribute("role", "alert");
  errorEl.hidden = true;
  errorEl.textContent = "";

  const answerPanel = doc.createElement("div");
  answerPanel.className = "exp-report-panel";

  const answerLabel = doc.createElement("div");
  answerLabel.className = "exp-report-label";
  answerLabel.textContent = "Home AI Explanation";

  const answerEl = doc.createElement("div");
  answerEl.id = "exp-ai-answer";
  answerEl.className = "exp-report-answer";
  answerEl.textContent = "";

  answerPanel.append(answerLabel, answerEl);
  controlsPanel.append(tokenRow, actionsRow, statusEl, errorEl);
  container.append(header, summaryPanel, controlsPanel, answerPanel);
  root.replaceChildren(container);

  function setError(message) {
    const text = typeof message === "string" ? message.trim() : String(message ?? "").trim();
    errorEl.textContent = text;
    errorEl.hidden = text.length === 0;
  }

  function setStatus(message) {
    statusEl.textContent = typeof message === "string" ? message : String(message ?? "");
  }

  function abortInFlight() {
    requestGen += 1;
    if (activeRequestController) {
      activeRequestController.abort();
      activeRequestController = null;
    }
  }

  function scrubCredentials() {
    tokenInput.value = "";
  }

  function updateButtonStates() {
    const hasSnapshot = currentSnapshot !== null;
    const isBusy = activeRequestController !== null;
    askButton.disabled = destroyed || !hasSnapshot || isBusy;
    exportButton.disabled = destroyed || !hasSnapshot;
  }

  function clear() {
    if (destroyed) return;
    abortInFlight();
    currentSnapshot = null;
    currentSnapshotKey = "";
    currentAiAnswer = "";
    scrubCredentials();
    metaEl.textContent = "No saved revision loaded";
    summaryEl.textContent = "Save or select an experiment snapshot to view its computed summary.";
    answerEl.textContent = "";
    setStatus("");
    setError("");
    updateButtonStates();
  }

  function setSnapshot(snapshot) {
    if (destroyed) return;
    if (snapshot === null || snapshot === undefined) {
      clear();
      return;
    }

    const summaryText = describeExperiment(snapshot.record);
    const nextKey = getSnapshotKey(snapshot);
    const title = getSnapshotTitle(snapshot);
    const revision = getSnapshotRevision(snapshot);

    if (nextKey !== currentSnapshotKey) {
      abortInFlight();
      currentAiAnswer = "";
      answerEl.textContent = "";
      setStatus("");
      setError("");
    }

    currentSnapshot = snapshot;
    currentSnapshotKey = nextKey;
    metaEl.textContent = `${title} (rev ${revision})`;
    summaryEl.textContent = summaryText;
    updateButtonStates();
  }

  async function handleAskAI() {
    if (destroyed || !currentSnapshot) return;

    setError("");
    const rawBaseUrl = resolveBaseUrl();
    const baseUrl = typeof rawBaseUrl === "string" ? rawBaseUrl.trim() : "";
    if (!baseUrl) {
      const msg = "Home AI base URL is not configured.";
      setError(msg);
      emitNotify(msg);
      return;
    }

    const token = typeof tokenInput.value === "string" ? tokenInput.value.trim() : "";
    if (!token) {
      const msg = "Enter a Home AI token in memory before asking AI.";
      setError(msg);
      emitNotify(msg);
      return;
    }

    abortInFlight();
    const controller = new AbortController();
    activeRequestController = controller;
    const gen = requestGen;
    const targetSnapshot = currentSnapshot;
    const targetKey = currentSnapshotKey;

    setStatus("Asking Home AI for current saved revision...");
    updateButtonStates();

    try {
      const answer = await explainExperiment(targetSnapshot, {
        baseUrl,
        token,
        signal: controller.signal,
        fetchImpl,
      });

      if (
        destroyed ||
        gen !== requestGen ||
        controller.signal.aborted ||
        currentSnapshotKey !== targetKey
      ) {
        return;
      }

      const answerText = typeof answer === "string" ? answer : String(answer ?? "");
      currentAiAnswer = answerText;
      answerEl.textContent = answerText;
      setStatus("Home AI response received.");
      emitNotify("Home AI explanation updated.");
    } catch (err) {
      if (
        destroyed ||
        gen !== requestGen ||
        controller.signal.aborted ||
        err?.name === "AbortError"
      ) {
        return;
      }
      const message = err?.message || "Home AI request failed.";
      setStatus("");
      setError(message);
      emitNotify(message);
    } finally {
      if (activeRequestController === controller) {
        activeRequestController = null;
      }
      if (!destroyed) {
        updateButtonStates();
      }
    }
  }

  function handleExportTex() {
    if (destroyed || !currentSnapshot) return;
    setError("");

    const urlApi = doc.defaultView?.URL || globalThis.URL;
    const BlobCtor = doc.defaultView?.Blob || globalThis.Blob;
    if (!urlApi || typeof urlApi.createObjectURL !== "function" || typeof urlApi.revokeObjectURL !== "function") {
      const msg = "Blob URL export is unavailable in this environment.";
      setError(msg);
      emitNotify(msg);
      return;
    }
    if (typeof BlobCtor !== "function") {
      const msg = "Blob export is unavailable in this environment.";
      setError(msg);
      emitNotify(msg);
      return;
    }

    const tex = latexReport(currentSnapshot, currentAiAnswer);
    const filename = buildExportFilename(currentSnapshot);
    const blob = new BlobCtor([tex], { type: "application/x-tex;charset=utf-8" });
    const blobUrl = urlApi.createObjectURL(blob);
    const link = doc.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    link.hidden = true;

    try {
      const host = doc.body || root;
      host.append(link);
      link.click();
    } finally {
      link.remove?.();
      urlApi.revokeObjectURL(blobUrl);
    }

    setStatus(`Exported ${filename}`);
    emitNotify(`Exported ${filename}`);
  }

  askButton.addEventListener("click", handleAskAI, {
    signal: lifecycleController.signal,
  });
  exportButton.addEventListener("click", handleExportTex, {
    signal: lifecycleController.signal,
  });

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    abortInFlight();
    lifecycleController.abort();
    currentSnapshot = null;
    currentSnapshotKey = "";
    currentAiAnswer = "";
    scrubCredentials();
    root.replaceChildren();
  }

  return {
    setSnapshot,
    clear,
    destroy,
  };
}
