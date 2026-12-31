// Home Services rack controller and UI (Release C).
// No secrets are ever persisted or logged. Exact loopback http:// or https:// only, no redirects,
// no implicit Drive uploads, and explicit disconnect cancels stale responses.

import { el } from "../../shared/components/dom.js";
import { HOME_SERVICES } from "../../shared/contracts/service-catalog.js";
import { createServiceWindowManager } from "../../core/shell/service-windows.js";
import {
  isPlainObject as isBasePlainObject,
  isLoopbackHostname,
  validateToken,
} from "../../shared/utilities/guards.js";

export { HOME_SERVICES, isLoopbackHostname, validateToken };

let cachedSyncDrive = null;
async function loadSyncDrive() {
  if (!cachedSyncDrive) {
    const mod = await import("../../core/networking/drive-sync.js");
    cachedSyncDrive = mod.syncDrive;
  }
  return cachedSyncDrive;
}

export const MAX_JOB_VALUES = 10_000;
const MAX_METRICS_SHOWN = 200;
const MAX_JOBS_SHOWN = 100;

const isPlainObject = (value) => isBasePlainObject(value, { rejectForbiddenKeys: true });

/**
 * Validate and normalize a Home Server base URL.
 * Allows https:// or exact loopback http:// (localhost, 127.x.y.z, [::1]).
 * Rejects embedded credentials, query strings, fragments, and non-loopback http://.
 */
export function validateServiceBaseUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new Error("Server URL must be a non-empty URL.");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Server URL is not a valid URL.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Server URL must not contain embedded credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("Server URL must not contain query parameters or fragments.");
  }
  if (parsed.protocol !== "https:") {
    if (parsed.protocol !== "http:" || !isLoopbackHostname(parsed.hostname)) {
      throw new Error(
        "Server URL must use https:// or exact loopback http:// (localhost, 127.0.0.1, [::1]).",
      );
    }
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

/**
 * Parse comma- or whitespace-separated finite numbers for POST /jobs (1..10,000 values).
 */
export function parseSummaryValues(rawText) {
  if (typeof rawText !== "string" || rawText.trim().length === 0) {
    throw new Error("Enter at least one finite number.");
  }
  const tokens = rawText.trim().split(/[\s,]+/);
  if (tokens.length > MAX_JOB_VALUES) {
    throw new Error(`Summary job is bounded to ${MAX_JOB_VALUES.toLocaleString()} values.`);
  }
  const values = [];
  for (const tok of tokens) {
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(tok)) {
      throw new Error(`Invalid number: "${tok}".`);
    }
    const num = Number(tok);
    if (!Number.isFinite(num)) {
      throw new Error(`Value must be finite: "${tok}".`);
    }
    values.push(num);
  }
  return values;
}

function validateJobResult(result) {
  if (!isPlainObject(result)) throw new Error("Invalid job result payload.");
  const keys = ["count", "sum", "mean", "min", "max", "median"];
  const clean = {};
  for (const k of keys) {
    if (typeof result[k] !== "number" || !Number.isFinite(result[k])) {
      throw new Error(`Invalid job result field: ${k}.`);
    }
    clean[k] = result[k];
  }
  return clean;
}

function validateJobRecord(job) {
  if (!isPlainObject(job)) throw new Error("Invalid job record.");
  if (typeof job.id !== "string" || !job.id) throw new Error("Invalid job id.");
  if (typeof job.status !== "string" || !job.status) throw new Error("Invalid job status.");
  return {
    id: job.id,
    status: job.status,
    result: job.result ? validateJobResult(job.result) : null,
  };
}

function validateMetricRecord(metric) {
  if (!isPlainObject(metric)) throw new Error("Invalid metric record.");
  for (const k of ["at", "files", "jobs"]) {
    if (typeof metric[k] !== "number" || !Number.isFinite(metric[k])) {
      throw new Error(`Invalid metric field: ${k}.`);
    }
  }
  return { at: metric.at, files: metric.files, jobs: metric.jobs };
}

export function validateHealthPayload(data) {
  if (!isPlainObject(data) || data.ok !== true) {
    throw new Error("Unexpected /health response.");
  }
  return { ok: true };
}

export function validateStatusPayload(data) {
  if (!isPlainObject(data)) throw new Error("Unexpected /status response.");
  if (!Array.isArray(data.metrics) || !Array.isArray(data.jobs)) {
    throw new Error("Invalid /status metrics or jobs list.");
  }
  const metrics = data.metrics.slice(-MAX_METRICS_SHOWN).map(validateMetricRecord);
  const jobs = data.jobs.slice(-MAX_JOBS_SHOWN).map(validateJobRecord);
  let lastBackupAt = null;
  if (data.lastBackupAt !== null && data.lastBackupAt !== undefined) {
    if (typeof data.lastBackupAt !== "number" || !Number.isFinite(data.lastBackupAt)) {
      throw new Error("Invalid lastBackupAt timestamp.");
    }
    lastBackupAt = data.lastBackupAt;
  }
  return { metrics, jobs, lastBackupAt };
}

export function formatTimestamp(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "Never";
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return String(ms);
  }
}

/**
 * Stateful, memory-only controller for the 6 Home services.
 * Never persists or logs secrets. Rejects redirects and cancels stale responses on disconnect.
 */
export function createServicesController({
  fetchImpl = globalThis.fetch,
  syncDriveImpl = null,
  onUpdate = () => {},
} = {}) {
  let connectionGen = 0;
  let token = "";
  let baseUrl = "";
  let connected = false;
  let connecting = false;
  let health = null;
  let metrics = [];
  let jobs = [];
  let lastBackupAt = null;
  let lastJobResult = null;
  let serverError = "";

  let driveOptIn = false;
  let driveSyncing = false;
  let drivePendingRetry = false;
  let driveSyncResult = null;
  let driveSyncError = "";

  const activeControllers = new Set();

  function notify() {
    onUpdate(getSnapshot());
  }

  function getSnapshot() {
    return {
      connected,
      connecting,
      baseUrl: connected ? baseUrl : "",
      health: health ? { ...health } : null,
      metrics: metrics.map((m) => ({ ...m })),
      jobs: jobs.map((j) => ({ ...j, result: j.result ? { ...j.result } : null })),
      lastBackupAt,
      lastJobResult: lastJobResult ? { ...lastJobResult, result: lastJobResult.result ? { ...lastJobResult.result } : null } : null,
      serverError,
      driveOptIn,
      driveSyncing,
      drivePendingRetry,
      driveSyncResult: driveSyncResult ? { ...driveSyncResult } : null,
      driveSyncError,
      services: HOME_SERVICES,
    };
  }

  async function safeFetch(url, init = {}, gen) {
    if (typeof fetchImpl !== "function") {
      throw new Error("Fetch API is unavailable.");
    }
    const controller = new AbortController();
    activeControllers.add(controller);
    try {
      const res = await fetchImpl(url, {
        ...init,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      });
      if (gen !== connectionGen) {
        return { cancelled: true, res: null };
      }
      if (res.redirected || (res.status >= 300 && res.status < 400)) {
        throw new Error("Redirects are not allowed.");
      }
      return { cancelled: false, res };
    } finally {
      activeControllers.delete(controller);
    }
  }

  function isAuthError(err) {
    return err?.status === 401 || err?.code === "SYNC_AUTH_ERROR";
  }

  function abortAllInFlight() {
    for (const controller of activeControllers) {
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
    }
    activeControllers.clear();
  }

  /**
   * Explicit disconnect: clears auth token, baseUrl, opt-in/retry flags, all operational info,
   * and aborts/invalidates any in-flight responses or Drive syncs.
   */
  function disconnect({ serverError: nextServerError = "", driveSyncError: nextDriveSyncError = "" } = {}) {
    connectionGen += 1;
    abortAllInFlight();
    token = "";
    baseUrl = "";
    connected = false;
    connecting = false;
    health = null;
    metrics = [];
    jobs = [];
    lastBackupAt = null;
    lastJobResult = null;
    serverError = nextServerError;
    driveOptIn = false;
    driveSyncing = false;
    drivePendingRetry = false;
    driveSyncResult = null;
    driveSyncError = nextDriveSyncError;
    notify();
    return getSnapshot();
  }

  async function checkHealth(rawUrl) {
    const myGen = connectionGen;
    let normalized;
    try {
      normalized = validateServiceBaseUrl(rawUrl || baseUrl);
      serverError = "";
    } catch (err) {
      serverError = err.message;
      notify();
      throw err;
    }

    try {
      const { cancelled, res } = await safeFetch(`${normalized}/health`, { method: "GET" }, myGen);
      if (cancelled) return { cancelled: true };
      if (!res.ok) {
        throw new Error(`Health check failed (HTTP ${res.status}).`);
      }
      const data = validateHealthPayload(await res.json());
      if (myGen !== connectionGen) return { cancelled: true };
      health = data;
      serverError = "";
      notify();
      return { cancelled: false, health: data };
    } catch (err) {
      if (myGen !== connectionGen || err?.name === "AbortError") {
        return { cancelled: true };
      }
      health = { ok: false };
      serverError = err?.message || "Health check failed.";
      notify();
      throw err;
    }
  }

  async function fetchAuthenticatedStatus(targetUrl, authToken, myGen) {
    const { cancelled, res } = await safeFetch(
      `${targetUrl}/status`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${authToken}` },
      },
      myGen,
    );
    if (cancelled) return { cancelled: true };
    if (res.status === 401) {
      const err = new Error("Authentication failed (401 Unauthorized).");
      err.status = 401;
      err.code = "SYNC_AUTH_ERROR";
      throw err;
    }
    if (res.status === 403) throw new Error("Origin rejected by server (403 Forbidden).");
    if (!res.ok) throw new Error(`Status request failed (HTTP ${res.status}).`);
    const status = validateStatusPayload(await res.json());
    if (myGen !== connectionGen) return { cancelled: true };
    return { cancelled: false, status };
  }

  async function connect({ baseUrl: rawUrl, token: rawToken }) {
    connectionGen += 1;
    abortAllInFlight();
    const myGen = connectionGen;

    let normalized;
    let cleanToken;
    try {
      normalized = validateServiceBaseUrl(rawUrl);
      cleanToken = validateToken(rawToken);
    } catch (err) {
      token = "";
      baseUrl = "";
      connected = false;
      connecting = false;
      serverError = err.message;
      notify();
      throw err;
    }

    connecting = true;
    connected = false;
    health = null;
    metrics = [];
    jobs = [];
    lastBackupAt = null;
    lastJobResult = null;
    serverError = "";
    notify();

    try {
      const healthOutcome = await safeFetch(`${normalized}/health`, { method: "GET" }, myGen);
      if (healthOutcome.cancelled) return { cancelled: true };
      if (!healthOutcome.res.ok) {
        throw new Error(`Health check failed (HTTP ${healthOutcome.res.status}).`);
      }
      const nextHealth = validateHealthPayload(await healthOutcome.res.json());
      if (myGen !== connectionGen) return { cancelled: true };

      const statusOutcome = await fetchAuthenticatedStatus(normalized, cleanToken, myGen);
      if (statusOutcome.cancelled) return { cancelled: true };

      baseUrl = normalized;
      token = cleanToken;
      connected = true;
      connecting = false;
      health = nextHealth;
      metrics = statusOutcome.status.metrics;
      jobs = statusOutcome.status.jobs;
      lastBackupAt = statusOutcome.status.lastBackupAt;
      serverError = "";
      notify();

      // Retry pending Drive sync on reconnect ONLY while opted in.
      if (driveOptIn && drivePendingRetry) {
        await syncDriveNow().catch(() => {});
      }

      return { cancelled: false, snapshot: getSnapshot() };
    } catch (err) {
      if (myGen !== connectionGen || err?.name === "AbortError") {
        return { cancelled: true };
      }
      token = "";
      baseUrl = "";
      connected = false;
      connecting = false;
      health = null;
      metrics = [];
      jobs = [];
      lastBackupAt = null;
      serverError = err?.message || "Connection failed.";
      notify();
      throw err;
    }
  }

  async function refreshStatus() {
    if (!connected || !token || !baseUrl) {
      const err = new Error("Connect to Home Server first.");
      serverError = err.message;
      notify();
      throw err;
    }
    const myGen = connectionGen;
    try {
      const outcome = await fetchAuthenticatedStatus(baseUrl, token, myGen);
      if (outcome.cancelled) return { cancelled: true };
      metrics = outcome.status.metrics;
      jobs = outcome.status.jobs;
      lastBackupAt = outcome.status.lastBackupAt;
      serverError = "";
      notify();
      return { cancelled: false, snapshot: getSnapshot() };
    } catch (err) {
      if (myGen !== connectionGen || err?.name === "AbortError") {
        return { cancelled: true };
      }
      if (isAuthError(err)) {
        disconnect({ serverError: err?.message || "Authentication failed (401 Unauthorized)." });
        throw err;
      }
      serverError = err?.message || "Failed to refresh status.";
      notify();
      throw err;
    }
  }

  async function submitSummaryJob(rawValues) {
    if (!connected || !token || !baseUrl) {
      const err = new Error("Connect to Home Server before submitting a job.");
      serverError = err.message;
      notify();
      throw err;
    }
    let values;
    try {
      values = parseSummaryValues(rawValues);
    } catch (err) {
      serverError = err.message;
      notify();
      throw err;
    }

    const myGen = connectionGen;
    try {
      const { cancelled, res } = await safeFetch(
        `${baseUrl}/jobs`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ values }),
        },
        myGen,
      );
      if (cancelled) return { cancelled: true };
      if (res.status === 401) {
        const err = new Error("Authentication failed (401 Unauthorized).");
        err.status = 401;
        err.code = "SYNC_AUTH_ERROR";
        throw err;
      }
      if (res.status === 413) throw new Error("Job payload exceeds server limit (413).");
      if (!res.ok) throw new Error(`Job submission failed (HTTP ${res.status}).`);

      const job = validateJobRecord(await res.json());
      if (myGen !== connectionGen) return { cancelled: true };

      lastJobResult = job;
      serverError = "";
      // Refresh status to include updated metrics and bounded job history.
      try {
        const outcome = await fetchAuthenticatedStatus(baseUrl, token, myGen);
        if (!outcome.cancelled && myGen === connectionGen) {
          metrics = outcome.status.metrics;
          jobs = outcome.status.jobs;
          lastBackupAt = outcome.status.lastBackupAt;
        }
      } catch (statusErr) {
        if (isAuthError(statusErr)) {
          throw statusErr;
        }
        if (myGen === connectionGen) {
          jobs = [...jobs, job].slice(-MAX_JOBS_SHOWN);
        }
      }
      if (myGen !== connectionGen) return { cancelled: true };
      notify();
      return { cancelled: false, job };
    } catch (err) {
      if (myGen !== connectionGen || err?.name === "AbortError") {
        return { cancelled: true };
      }
      if (isAuthError(err)) {
        disconnect({ serverError: err?.message || "Authentication failed (401 Unauthorized)." });
        throw err;
      }
      serverError = err?.message || "Job submission failed.";
      notify();
      throw err;
    }
  }

  function setDriveOptIn(enabled) {
    driveOptIn = Boolean(enabled);
    if (!driveOptIn) {
      drivePendingRetry = false;
      driveSyncError = "";
    }
    notify();
    return getSnapshot();
  }

  async function syncDriveNow() {
    if (!driveOptIn) {
      const err = new Error("Drive sync is opt-in. Enable opt-in sync first.");
      driveSyncError = err.message;
      notify();
      throw err;
    }
    if (!connected || !token || !baseUrl) {
      drivePendingRetry = true;
      const err = new Error("Server disconnected. Sync will retry after reconnect while opted in.");
      driveSyncError = err.message;
      notify();
      throw err;
    }

    const myGen = connectionGen;
    const syncController = new AbortController();
    activeControllers.add(syncController);
    driveSyncing = true;
    driveSyncError = "";
    notify();

    try {
      const syncFn = syncDriveImpl ?? (await loadSyncDrive());
      if (myGen !== connectionGen || syncController.signal.aborted) return { cancelled: true };
      const raw = await syncFn({ baseUrl, token, signal: syncController.signal });
      if (myGen !== connectionGen || syncController.signal.aborted) return { cancelled: true };
      if (
        !isPlainObject(raw) ||
        typeof raw.uploaded !== "number" ||
        !Number.isFinite(raw.uploaded) ||
        typeof raw.downloaded !== "number" ||
        !Number.isFinite(raw.downloaded) ||
        typeof raw.conflicts !== "number" ||
        !Number.isFinite(raw.conflicts)
      ) {
        throw new Error("Invalid syncDrive() result counts.");
      }
      driveSyncing = false;
      drivePendingRetry = false;
      driveSyncResult = {
        uploaded: raw.uploaded,
        downloaded: raw.downloaded,
        conflicts: raw.conflicts,
      };
      driveSyncError = "";
      notify();
      return { cancelled: false, result: { ...driveSyncResult } };
    } catch (err) {
      if (myGen !== connectionGen || syncController.signal.aborted || err?.name === "AbortError") {
        return { cancelled: true };
      }
      if (isAuthError(err)) {
        const msg = err?.message || "Authentication failed (401 Unauthorized).";
        disconnect({ serverError: msg, driveSyncError: msg });
        throw err;
      }
      driveSyncing = false;
      drivePendingRetry = driveOptIn;
      driveSyncError = err?.message || "Drive sync failed.";
      notify();
      throw err;
    } finally {
      activeControllers.delete(syncController);
    }
  }

  return {
    connect,
    disconnect,
    checkHealth,
    refreshStatus,
    submitSummaryJob,
    setDriveOptIn,
    syncDriveNow,
    getSnapshot,
  };
}

/**
 * Hydrate the #services rack in home.html with the 6 matching glass-blue Windows 98 service panels.
 */
export function initServicesRack({
  container = typeof document !== "undefined" ? document.getElementById("services") : null,
  fetchImpl = globalThis.fetch,
  syncDriveImpl = null,
  windowManager = undefined,
} = {}) {
  if (!container) return null;

  const rackRoot = container.querySelector("#rack-units");
  const summaryEl = container.querySelector("#rack-summary");
  if (!rackRoot || !summaryEl) return null;

  const expandedState = new Map(HOME_SERVICES.map((s) => [s.id, Boolean(s.defaultExpanded)]));
  const refs = { launchers: {}, launcherBays: {} };

  const controller = createServicesController({
    fetchImpl,
    syncDriveImpl,
    onUpdate: render,
  });

  const manager =
    windowManager === undefined
      ? createServiceWindowManager({
          onStateChange: () => render(controller.getSnapshot()),
        })
      : windowManager;

  function makeRackBay(service, buildBody) {
    const panelId = `service-panel-${service.id}`;
    const btnId = `service-toggle-${service.id}`;
    const isExpanded = expandedState.get(service.id) ?? false;

    const led = el("span", { className: "led", ariaHidden: "true" });
    const name = el("span", { className: "unit-name", textContent: service.name });
    const status = el("span", { className: "unit-status", textContent: "Offline" });
    const chevron = el("span", { className: "unit-chevron", ariaHidden: "true", textContent: isExpanded ? "▾" : "▸" });

    const toggleBtn = el(
      "button",
      {
        type: "button",
        id: btnId,
        className: "rack-unit-toggle",
      },
      led,
      name,
      status,
      chevron,
    );
    toggleBtn.setAttribute("aria-expanded", String(isExpanded));
    toggleBtn.setAttribute("aria-controls", panelId);

    const panel = el("div", {
      id: panelId,
      className: "service-panel",
      hidden: !isExpanded,
    });
    panel.setAttribute("aria-labelledby", btnId);

    toggleBtn.addEventListener("click", () => {
      const next = !(expandedState.get(service.id) ?? false);
      expandedState.set(service.id, next);
      toggleBtn.setAttribute("aria-expanded", String(next));
      chevron.textContent = next ? "▾" : "▸";
      panel.hidden = !next;
    });

    buildBody(panel, { led, status });

    const li = el("li", { className: `rack-unit service-${service.kind}` }, toggleBtn, panel);
    li.dataset.serviceId = service.id;
    return li;
  }

  function buildHomeServerPanel(panel, header) {
    refs.serverLed = header.led;
    refs.serverStatus = header.status;

    const urlInput = el("input", {
      id: "hs-base-url",
      type: "url",
      value: "http://127.0.0.1:8787",
      placeholder: "http://127.0.0.1:8787",
      autocomplete: "off",
      spellcheck: false,
    });
    const tokenInput = el("input", {
      id: "hs-token",
      type: "password",
      placeholder: "Bearer token (memory only)",
      autocomplete: "off",
    });

    const connectBtn = el("button", { type: "submit", className: "svc-btn", textContent: "Connect" });
    const disconnectBtn = el("button", {
      type: "button",
      className: "svc-btn",
      textContent: "Disconnect",
      disabled: true,
    });
    const healthBtn = el("button", {
      type: "button",
      className: "svc-btn",
      textContent: "Health",
    });
    const refreshBtn = el("button", {
      type: "button",
      className: "svc-btn",
      textContent: "Refresh",
      disabled: true,
    });

    const connectForm = el(
      "form",
      { className: "svc-form" },
      el(
        "div",
        { className: "svc-field" },
        el("label", { htmlFor: "hs-base-url", textContent: "Server URL" }),
        urlInput,
      ),
      el(
        "div",
        { className: "svc-field" },
        el("label", { htmlFor: "hs-token", textContent: "Token" }),
        tokenInput,
      ),
      el("div", { className: "svc-actions" }, connectBtn, disconnectBtn, healthBtn, refreshBtn),
    );

    const serverMsg = el("p", { className: "svc-message", ariaLive: "polite", textContent: "Offline. Loopback http:// or https:// only." });
    const healthReadout = el("dd", { textContent: "Unknown" });
    const backupReadout = el("dd", { textContent: "—" });
    const infoGrid = el(
      "dl",
      { className: "svc-meta" },
      el("dt", { textContent: "Health" }),
      healthReadout,
      el("dt", { textContent: "Last backup" }),
      backupReadout,
    );

    const metricsList = el("ul", { className: "svc-list" }, el("li", { className: "svc-empty", textContent: "Connect to view metric history." }));
    const jobsList = el("ul", { className: "svc-list" }, el("li", { className: "svc-empty", textContent: "Connect to view jobs." }));

    const jobInput = el("input", {
      id: "hs-job-values",
      type: "text",
      placeholder: "10, 20, 30, 40 (max 10,000)",
      autocomplete: "off",
    });
    const jobBtn = el("button", {
      type: "submit",
      className: "svc-btn",
      textContent: "Run Summary Job",
      disabled: true,
    });
    const jobForm = el(
      "form",
      { className: "svc-job-form" },
      el("label", { htmlFor: "hs-job-values", textContent: "Bounded summary job" }),
      el("div", { className: "svc-inline" }, jobInput, jobBtn),
    );

    connectForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const submittedUrl = urlInput.value;
      const submittedToken = tokenInput.value;
      tokenInput.value = "";
      try {
        await controller.connect({ baseUrl: submittedUrl, token: submittedToken });
      } catch {
        /* error surfaced in snapshot */
      }
    });

    disconnectBtn.addEventListener("click", () => {
      tokenInput.value = "";
      controller.disconnect();
    });

    healthBtn.addEventListener("click", async () => {
      try {
        await controller.checkHealth(urlInput.value);
      } catch {
        /* error surfaced in snapshot */
      }
    });

    refreshBtn.addEventListener("click", async () => {
      try {
        await controller.refreshStatus();
      } catch {
        /* error surfaced in snapshot */
      }
    });

    jobForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await controller.submitSummaryJob(jobInput.value);
      } catch {
        /* error surfaced in snapshot */
      }
    });

    panel.append(
      connectForm,
      serverMsg,
      infoGrid,
      el("h4", { className: "svc-subhead", textContent: "Metric history" }),
      metricsList,
      jobForm,
      el("h4", { className: "svc-subhead", textContent: "Recent jobs" }),
      jobsList,
    );

    Object.assign(refs, {
      urlInput,
      tokenInput,
      connectBtn,
      disconnectBtn,
      refreshBtn,
      serverMsg,
      healthReadout,
      backupReadout,
      metricsList,
      jobsList,
      jobBtn,
    });
  }

  function buildSmartHomePanel(panel, header) {
    header.led.className = "led led-amber";
    header.status.textContent = "Read-only · Offline";
    panel.append(
      el("p", {
        className: "svc-note",
        textContent:
          "Read-only status panel. Device controls remain disabled until devices and permissions are defined.",
      }),
      el(
        "dl",
        { className: "svc-meta" },
        el("dt", { textContent: "Mode" }),
        el("dd", { textContent: "Read-only" }),
        el("dt", { textContent: "Devices" }),
        el("dd", { textContent: "0 paired" }),
      ),
    );
  }

  function buildDrivePanel(panel, header) {
    refs.driveLed = header.led;
    refs.driveStatus = header.status;

    const optInCheckbox = el("input", { id: "drive-opt-in", type: "checkbox", checked: false });
    const optInLabel = el(
      "label",
      { className: "svc-check", htmlFor: "drive-opt-in" },
      optInCheckbox,
      el("span", { textContent: "Enable opt-in server sync (no implicit upload)" }),
    );
    const syncBtn = el("button", {
      type: "button",
      className: "svc-btn",
      textContent: "Sync Drive Now",
      disabled: true,
    });
    const driveMsg = el("p", {
      className: "svc-message",
      ariaLive: "polite",
      textContent: "Local-first IndexedDB storage active offline.",
    });

    const uploadedEl = el("dd", { textContent: "0" });
    const downloadedEl = el("dd", { textContent: "0" });
    const conflictsEl = el("dd", { textContent: "0" });
    const countsGrid = el(
      "dl",
      { className: "svc-meta svc-counts" },
      el("dt", { textContent: "Uploaded" }),
      uploadedEl,
      el("dt", { textContent: "Downloaded" }),
      downloadedEl,
      el("dt", { textContent: "Conflicts" }),
      conflictsEl,
    );

    optInCheckbox.addEventListener("change", () => {
      controller.setDriveOptIn(optInCheckbox.checked);
    });

    syncBtn.addEventListener("click", async () => {
      try {
        await controller.syncDriveNow();
      } catch {
        /* error surfaced in snapshot */
      }
    });

    panel.append(
      el("p", { className: "svc-note", textContent: "Works offline with local IndexedDB storage." }),
      optInLabel,
      el("div", { className: "svc-actions" }, syncBtn),
      driveMsg,
      countsGrid,
    );

    Object.assign(refs, {
      optInCheckbox,
      syncBtn,
      driveMsg,
      uploadedEl,
      downloadedEl,
      conflictsEl,
    });
  }

  function buildLauncherPanel(service) {
    return (panel, header) => {
      header.led.className = "led led-green";
      header.status.textContent = "Launcher · Ready";

      const entries =
        Array.isArray(service.windows) && service.windows.length > 0
          ? service.windows
          : [{ id: service.id, title: service.windowTitle, href: service.href }];

      const actionGroups = entries.map((entry) => {
        const launchBtn = el("button", {
          type: "button",
          className: "svc-btn svc-launch-btn",
          textContent: `Open ${entry.title}`,
        });
        const newTabLink = el("a", {
          className: "svc-btn svc-link",
          href: entry.href,
          target: "_blank",
          rel: "noopener noreferrer",
          textContent: "Open in new tab",
          ariaLabel: `Open ${entry.title} in new tab`,
        });

        launchBtn.addEventListener("click", () => {
          if (!manager) {
            globalThis.location?.assign?.(entry.href);
            return;
          }
          manager.openWindow({
            id: entry.id,
            title: entry.title,
            href: entry.href,
            launcher: launchBtn,
          });
        });

        refs.launchers[entry.id] = {
          launchBtn,
          title: entry.title,
        };

        return el("div", { className: "svc-actions" }, launchBtn, newTabLink);
      });

      const actionsWrap =
        actionGroups.length > 1
          ? el("div", { className: "svc-launcher-stack" }, ...actionGroups)
          : actionGroups[0];

      panel.append(el("p", { className: "svc-note", textContent: service.summary }), actionsWrap);

      refs.launcherBays[service.id] = {
        led: header.led,
        status: header.status,
        windowIds: entries.map((e) => e.id),
      };
    };
  }

  function buildReservedPanel(service) {
    return (panel, header) => {
      header.led.className = "led led-amber";
      header.status.textContent = `Reserved · ${service.release}`;
      panel.append(el("p", { className: "svc-note", textContent: service.summary }));
    };
  }

  const bays = HOME_SERVICES.map((service) => {
    if (service.id === "home-server") return makeRackBay(service, buildHomeServerPanel);
    if (service.id === "smart-home") return makeRackBay(service, buildSmartHomePanel);
    if (service.id === "drive") return makeRackBay(service, buildDrivePanel);
    if (service.kind === "launcher") return makeRackBay(service, buildLauncherPanel(service));
    return makeRackBay(service, buildReservedPanel(service));
  });

  rackRoot.replaceChildren(...bays);

  function render(snap) {
    // Home Server
    if (snap.connected) {
      refs.serverLed.className = "led led-green";
      refs.serverStatus.textContent = "Online · Connected";
      refs.serverMsg.textContent = snap.serverError || `Connected to ${snap.baseUrl}`;
    } else if (snap.connecting) {
      refs.serverLed.className = "led led-amber";
      refs.serverStatus.textContent = "Connecting…";
      refs.serverMsg.textContent = "Checking health and authenticating…";
    } else {
      refs.serverLed.className = snap.serverError ? "led led-red" : "led";
      refs.serverStatus.textContent = "Offline";
      refs.serverMsg.textContent = snap.serverError || "Offline. Loopback http:// or https:// only.";
    }

    refs.connectBtn.disabled = snap.connecting;
    refs.disconnectBtn.disabled = !snap.connected && !snap.connecting;
    refs.refreshBtn.disabled = !snap.connected;
    refs.jobBtn.disabled = !snap.connected;

    refs.healthReadout.textContent = snap.health ? (snap.health.ok ? "OK" : "Unhealthy") : "Unknown";
    refs.backupReadout.textContent = snap.connected ? formatTimestamp(snap.lastBackupAt) : "—";

    if (!snap.connected) {
      refs.metricsList.replaceChildren(
        el("li", { className: "svc-empty", textContent: "Connect to view metric history." }),
      );
      refs.jobsList.replaceChildren(
        el("li", { className: "svc-empty", textContent: "Connect to view jobs." }),
      );
    } else {
      if (snap.metrics.length === 0) {
        refs.metricsList.replaceChildren(
          el("li", { className: "svc-empty", textContent: "No metric snapshots yet." }),
        );
      } else {
        const recentMetrics = snap.metrics.slice(-5).reverse();
        refs.metricsList.replaceChildren(
          ...recentMetrics.map((m) =>
            el("li", {
              textContent: `${formatTimestamp(m.at)} · ${m.files} files · ${m.jobs} jobs`,
            }),
          ),
        );
      }

      if (snap.jobs.length === 0) {
        refs.jobsList.replaceChildren(
          el("li", { className: "svc-empty", textContent: "No summary jobs yet." }),
        );
      } else {
        const recentJobs = snap.jobs.slice(-5).reverse();
        refs.jobsList.replaceChildren(
          ...recentJobs.map((j) => {
            const summary = j.result
              ? `count=${j.result.count}, sum=${j.result.sum}, mean=${j.result.mean}, min=${j.result.min}, max=${j.result.max}, median=${j.result.median}`
              : j.status;
            return el("li", { textContent: `${j.status}: ${summary}` });
          }),
        );
      }
    }

    // Drive
    refs.optInCheckbox.checked = snap.driveOptIn;
    refs.syncBtn.disabled = !snap.driveOptIn || snap.driveSyncing;
    if (snap.driveSyncing) {
      refs.driveLed.className = "led led-amber";
      refs.driveStatus.textContent = "Local-first · Syncing…";
      refs.driveMsg.textContent = "Synchronizing Drive with server…";
    } else if (snap.driveSyncError) {
      refs.driveLed.className = "led led-amber";
      refs.driveStatus.textContent = snap.drivePendingRetry ? "Local-first · Retry pending" : "Local-first · Sync error";
      refs.driveMsg.textContent = snap.driveSyncError;
    } else if (snap.driveSyncResult) {
      refs.driveLed.className = "led led-green";
      refs.driveStatus.textContent = "Local-first · Synced";
      refs.driveMsg.textContent = "Opt-in sync complete.";
    } else {
      refs.driveLed.className = "led led-green";
      refs.driveStatus.textContent = snap.driveOptIn ? "Local-first · Opted in" : "Local-first · Ready";
      refs.driveMsg.textContent = snap.driveOptIn
        ? snap.connected
          ? "Opt-in enabled. Ready to sync."
          : "Opt-in enabled. Connect to Home Server to sync."
        : "Local-first IndexedDB storage active offline.";
    }

    refs.uploadedEl.textContent = String(snap.driveSyncResult ? snap.driveSyncResult.uploaded : 0);
    refs.downloadedEl.textContent = String(snap.driveSyncResult ? snap.driveSyncResult.downloaded : 0);
    refs.conflictsEl.textContent = String(snap.driveSyncResult ? snap.driveSyncResult.conflicts : 0);

    const winStates = manager?.getState?.() ?? {};
    for (const [id, entry] of Object.entries(refs.launchers)) {
      const state = winStates[id];
      if (!state) {
        entry.launchBtn.textContent = `Open ${entry.title}`;
      } else if (state.minimized) {
        entry.launchBtn.textContent = `Restore ${entry.title}`;
      } else {
        entry.launchBtn.textContent = `Focus ${entry.title}`;
      }
    }

    for (const bay of Object.values(refs.launcherBays)) {
      let openCount = 0;
      let minimizedCount = 0;
      for (const winId of bay.windowIds) {
        const state = winStates[winId];
        if (!state) continue;
        if (state.minimized) minimizedCount += 1;
        else openCount += 1;
      }
      if (openCount > 0) {
        bay.led.className = "led led-green";
        bay.status.textContent = openCount > 1 ? `${openCount} windows · Open` : "Window · Open";
      } else if (minimizedCount > 0) {
        bay.led.className = "led led-amber";
        bay.status.textContent =
          minimizedCount > 1 ? `${minimizedCount} windows · Minimized` : "Window · Minimized";
      } else {
        bay.led.className = "led led-green";
        bay.status.textContent = "Launcher · Ready";
      }
    }

    const onlineCount = snap.connected ? 1 : 0;
    summaryEl.textContent = `${onlineCount} online · 1 local-first · 1 read-only · 3 launchers`;
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", () => {
      if (refs.tokenInput) refs.tokenInput.value = "";
      controller.disconnect();
    });
  }

  render(controller.getSnapshot());
  return controller;
}
