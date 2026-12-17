// Offline support (A10): scoped Service Worker registration, upgrade draft protection,
// tray offline/update status, and explicit network-only OCR guidance via #scan-status.

export const OCR_ONLINE_MSG =
  "OCR is network-only: scanning requires an internet connection to load the Tesseract worker, engine, and language data.";
export const OCR_OFFLINE_MSG =
  "Offline: OCR is network-only and requires an internet connection (Tesseract worker, engine, and language data are not cached offline). You can still edit, copy, download, or send existing text to LaTeX.";
export const OCR_RECONNECTED_MSG =
  "Back online: OCR is network-only and ready to scan (requires downloading the Tesseract worker, engine, and language data if not yet loaded).";

const OCR_SUFFIX = " (Offline: new OCR scans require a network connection.)";
const FILTER_IDS = new Set(["forum-search", "forum-filter", "forum-sort", "page-search"]);
const NON_DRAFT_INPUT_TYPES = new Set(["button", "submit", "reset", "image", "hidden"]);
const MANAGED_OCR_MESSAGES = new Set([OCR_ONLINE_MSG, OCR_OFFLINE_MSG, OCR_RECONNECTED_MSG]);

/** Resolve the Service Worker script URL and subpath scope from this module's location. */
export function getOfflinePaths(moduleUrl = import.meta.url) {
  return {
    swUrl: new URL("../sw.js", moduleUrl).href,
    scopeUrl: new URL("../", moduleUrl).href,
  };
}

function findEditableRoot(node) {
  const el = node?.nodeType === 1 ? node : node?.parentElement;
  const match = el?.closest?.("[contenteditable]");
  return match?.isContentEditable ? match : null;
}

function isTrackableControl(node) {
  if (!node || node.disabled || node.readOnly) return false;
  const tag = node.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return !FILTER_IDS.has(node.id);
  if (tag === "INPUT") {
    const type = (node.type || "text").toLowerCase();
    return !NON_DRAFT_INPUT_TYPES.has(type) && !FILTER_IDS.has(node.id);
  }
  return Boolean(node.isContentEditable);
}

function controlDiffersFromDefault(node, initialValues) {
  if (!node.isConnected) return false;
  const tag = node.tagName;
  if (tag === "TEXTAREA") return node.value !== node.defaultValue;
  if (tag === "INPUT") {
    const type = (node.type || "text").toLowerCase();
    if (type === "checkbox" || type === "radio") return node.checked !== node.defaultChecked;
    if (type === "file") return (node.files?.length ?? 0) > 0;
    return node.value !== node.defaultValue;
  }
  if (tag === "SELECT") {
    const initial = initialValues?.get(node);
    if (initial !== undefined) return node.selectedIndex !== initial;
    return Array.from(node.options ?? []).some((opt) => opt.selected !== opt.defaultSelected);
  }
  if (node.isContentEditable) {
    const initial = initialValues?.get(node);
    return initial !== undefined ? node.textContent !== initial : false;
  }
  return false;
}

/**
 * Detect whether a document (and any same-origin embedded iframes) currently has unsaved
 * drafts, active tool windows, or an unlocked Private Journal session.
 */
export function inspectDocumentDrafts(doc, dirtyControls, initialValues) {
  if (!doc) return false;

  if (doc.querySelector?.('[data-draft-dirty="true"], [data-unsaved="true"], [data-dirty="true"]')) {
    return true;
  }

  const journalApp = doc.getElementById?.("journal-app");
  if (journalApp && !journalApp.hidden) return true;

  const saveStatus = doc.getElementById?.("save-status")?.textContent ?? "";
  if (/saving|not saved/i.test(saveStatus)) return true;

  const scanFile = doc.getElementById?.("scan-file");
  if ((scanFile?.files?.length ?? 0) > 0) return true;

  const scanText = doc.getElementById?.("scan-text");
  if (scanText && scanText.value !== scanText.defaultValue) return true;

  const latexSource = doc.getElementById?.("latex-source");
  if (latexSource && latexSource.value !== latexSource.defaultValue) return true;

  if (dirtyControls) {
    for (const node of dirtyControls) {
      if (node.ownerDocument === doc && controlDiffersFromDefault(node, initialValues)) {
        return true;
      }
    }
  } else if (doc.querySelectorAll) {
    for (const node of doc.querySelectorAll("input, textarea, select")) {
      if (isTrackableControl(node) && controlDiffersFromDefault(node, initialValues)) return true;
    }
  }

  for (const frame of doc.querySelectorAll?.("iframe") ?? []) {
    try {
      const childHasDraft = frame.contentWindow?.__christopiaOffline?.hasOpenDrafts?.();
      if (childHasDraft) return true;
      if (
        frame.contentDocument &&
        inspectDocumentDrafts(frame.contentDocument, dirtyControls, initialValues)
      ) {
        return true;
      }
    } catch {
      /* ignore cross-origin or unloading frames */
    }
  }

  // Open embedded desktop windows hold in-memory tool state that a reload would discard.
  if (doc.querySelector?.("#desktop .app-window")) return true;

  return false;
}

function initBrowserOffline() {
  const isEmbedded = () => document.documentElement.classList.contains("embedded");
  const dirtyControls = new Set();
  const initialValues = new WeakMap();
  const { swUrl, scopeUrl } = getOfflinePaths(import.meta.url);

  let registration = null;
  let userRequestedUpdate = false;
  let reloading = false;
  let trayPill = null;
  let trayUpdateButton = null;

  const hasOpenDrafts = () => inspectDocumentDrafts(document, dirtyControls, initialValues);

  function syncDraftAttribute() {
    document.documentElement.dataset.offlineDraft = String(hasOpenDrafts());
    if (trayUpdateButton && !trayUpdateButton.hidden) {
      trayUpdateButton.title = hasOpenDrafts()
        ? "Site update ready (your open drafts are protected until you choose to reload)"
        : "Reload to apply the cached site update";
    }
  }

  function recordInitial(node) {
    if (!node || initialValues.has(node)) return;
    if (node.tagName === "SELECT") initialValues.set(node, node.selectedIndex);
    else if (node.isContentEditable) initialValues.set(node, node.textContent);
  }

  function recordAllInitial(root = document) {
    for (const node of root.querySelectorAll?.("select, [contenteditable]") ?? []) {
      if (isTrackableControl(node)) recordInitial(node);
    }
  }

  function handleControlChange(target) {
    const control = findEditableRoot(target) ?? target;
    if (!isTrackableControl(control)) return;
    recordInitial(control);
    if (controlDiffersFromDefault(control, initialValues)) dirtyControls.add(control);
    else dirtyControls.delete(control);
    syncDraftAttribute();
  }

  const recordTargetInitial = (e) => {
    const editableRoot = findEditableRoot(e.target);
    if (editableRoot) recordInitial(editableRoot);
    else if (e.target?.tagName === "SELECT") recordInitial(e.target);
  };
  document.addEventListener("focusin", recordTargetInitial, true);
  document.addEventListener("pointerdown", recordTargetInitial, true);
  document.addEventListener("input", (e) => handleControlChange(e.target), true);
  document.addEventListener("change", (e) => handleControlChange(e.target), true);
  document.addEventListener("click", () => queueMicrotask(syncDraftAttribute), true);
  document.addEventListener(
    "reset",
    (e) => {
      const form = e.target;
      if (!form?.elements) return;
      for (const el of form.elements) dirtyControls.delete(el);
      queueMicrotask(syncDraftAttribute);
    },
    true,
  );

  function renderTrayStatus() {
    const online = navigator.onLine;
    document.documentElement.dataset.offlineState = online ? "online" : "offline";
    if (trayPill) {
      trayPill.hidden = online;
      trayPill.textContent = "Offline";
    }
    if (trayUpdateButton) {
      const waiting = Boolean(registration?.waiting);
      trayUpdateButton.hidden = !waiting;
    }
    syncDraftAttribute();
  }

  function attachTrayUI() {
    if (isEmbedded()) return true;
    const tray = document.querySelector(".taskbar .tray");
    if (!tray) return false;
    if (tray.querySelector(".offline-pill")) return true;

    trayPill = document.createElement("span");
    trayPill.className = "offline-pill";
    trayPill.setAttribute("role", "status");
    trayPill.title = "Offline mode: cached pages and local tools work; OCR requires network.";
    Object.assign(trayPill.style, {
      marginRight: "6px",
      padding: "0 5px",
      background: "#ffffe1",
      border: "1px solid #808080",
      font: "11px var(--font-ui)",
      lineHeight: "17px",
    });

    trayUpdateButton = document.createElement("button");
    trayUpdateButton.type = "button";
    trayUpdateButton.className = "offline-update";
    trayUpdateButton.textContent = "Update";
    trayUpdateButton.hidden = true;
    Object.assign(trayUpdateButton.style, {
      minWidth: "0",
      minHeight: "0",
      height: "19px",
      padding: "0 6px",
      marginRight: "6px",
      font: "11px var(--font-ui)",
    });
    trayUpdateButton.addEventListener("click", () => applyPendingUpdate());

    const clock = tray.querySelector(".clock");
    if (clock) tray.insertBefore(trayUpdateButton, clock);
    else tray.prepend(trayUpdateButton);
    tray.insertBefore(trayPill, trayUpdateButton);
    renderTrayStatus();
    return true;
  }

  function initScannerStatus() {
    const statusEl = document.getElementById("scan-status");
    const formEl = document.getElementById("scan-form");
    if (!statusEl || !formEl) return;

    const updateOcrNotice = () => {
      const text = statusEl.textContent.trim();
      if (!navigator.onLine) {
        if (!text || MANAGED_OCR_MESSAGES.has(text) || text.startsWith("Scan failed:")) {
          statusEl.textContent = OCR_OFFLINE_MSG;
        } else if (!text.endsWith(OCR_SUFFIX)) {
          statusEl.textContent = text + OCR_SUFFIX;
        }
      } else if (text === OCR_OFFLINE_MSG) {
        statusEl.textContent = OCR_RECONNECTED_MSG;
      } else if (text.endsWith(OCR_SUFFIX)) {
        statusEl.textContent = text.slice(0, -OCR_SUFFIX.length);
      } else if (!text) {
        statusEl.textContent = OCR_ONLINE_MSG;
      }
    };

    updateOcrNotice();
    window.addEventListener("online", updateOcrNotice);
    window.addEventListener("offline", updateOcrNotice);
    document.getElementById("scan-file")?.addEventListener("change", () => {
      queueMicrotask(() => {
        if (!navigator.onLine && !statusEl.textContent.trim()) {
          updateOcrNotice();
        }
      });
    });

    formEl.addEventListener(
      "submit",
      (event) => {
        if (navigator.onLine) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        statusEl.textContent = OCR_OFFLINE_MSG;
      },
      true,
    );
  }

  function notifyWaiting(reg) {
    if (!reg?.waiting) return;
    document.documentElement.dataset.swUpdate = "waiting";
    renderTrayStatus();
    window.dispatchEvent(
      new CustomEvent("christopia:offline-update", {
        detail: { state: "waiting", hasOpenDrafts: hasOpenDrafts() },
      }),
    );
  }

  async function applyPendingUpdate({ force = false } = {}) {
    const reg = registration ?? (await readyRegistration);
    const waiting = reg?.waiting;
    if (!waiting) return false;
    if (!force && hasOpenDrafts()) {
      const ok = window.confirm(
        "You have an open draft or active workspace. Save or export your changes first, or select OK to reload and apply the update.",
      );
      if (!ok) return false;
    }
    userRequestedUpdate = true;
    if (!navigator.serviceWorker.controller) {
      waiting.addEventListener("statechange", () => {
        if (waiting.state === "activated" && userRequestedUpdate && !reloading) {
          reloading = true;
          window.location.reload();
        }
      });
    }
    waiting.postMessage({ type: "SKIP_WAITING" });
    return true;
  }

  const watchedWorkers = new WeakSet();

  function watchInstalling(reg, worker) {
    if (!worker || watchedWorkers.has(worker)) return;
    watchedWorkers.add(worker);
    worker.addEventListener("statechange", () => {
      if (worker.state === "installed") {
        if (navigator.serviceWorker.controller) {
          notifyWaiting(reg);
        } else {
          document.documentElement.dataset.swState = "installed";
        }
      } else if (worker.state === "activated") {
        document.documentElement.dataset.swState = "active";
        renderTrayStatus();
      }
    });
  }

  async function registerServiceWorker() {
    if (isEmbedded() || !("serviceWorker" in navigator)) return null;
    if (location.protocol !== "https:" && location.protocol !== "http:") return null;
    try {
      registration = await navigator.serviceWorker.register(swUrl, {
        scope: scopeUrl,
        updateViaCache: "none",
      });
      document.documentElement.dataset.swScope = registration.scope;
      if (registration.installing) watchInstalling(registration, registration.installing);
      if (registration.waiting) notifyWaiting(registration);
      if (registration.active && navigator.serviceWorker.controller) {
        document.documentElement.dataset.swState = "active";
      }

      registration.addEventListener("updatefound", () => {
        watchInstalling(registration, registration.installing);
      });

      navigator.serviceWorker.addEventListener("controllerchange", () => {
        document.documentElement.dataset.swState = "active";
        // Never discard an open draft on an unsolicited controllerchange.
        if (userRequestedUpdate && !reloading) {
          reloading = true;
          window.location.reload();
          return;
        }
        if (!registration?.waiting) {
          if (hasOpenDrafts() && document.documentElement.dataset.swUpdate === "waiting") {
            document.documentElement.dataset.swUpdate = "deferred";
          } else {
            delete document.documentElement.dataset.swUpdate;
          }
        }
        renderTrayStatus();
      });

      return registration;
    } catch {
      document.documentElement.dataset.swState = "unavailable";
      return null;
    }
  }

  function observeWorkspaceDrafts() {
    const desktop = document.getElementById("desktop");
    const journalApp = document.getElementById("journal-app");
    if (!desktop && !journalApp) return;
    const observer = new MutationObserver(() => syncDraftAttribute());
    if (desktop) {
      observer.observe(desktop, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-dirty", "data-unsaved", "data-draft-dirty", "hidden"],
      });
    }
    if (journalApp) observer.observe(journalApp, { attributes: true, attributeFilter: ["hidden"] });
  }

  window.addEventListener("online", renderTrayStatus);
  window.addEventListener("offline", renderTrayStatus);

  let initialized = false;
  let trayObserver = null;
  const setupPageHooks = ({ captureInitial = false } = {}) => {
    if (!initialized) {
      initialized = true;
      initScannerStatus();
      observeWorkspaceDrafts();
    }
    if (captureInitial) recordAllInitial(document);
    syncDraftAttribute();
    if (!attachTrayUI() && !isEmbedded() && !trayObserver) {
      const target = document.body ?? document.documentElement;
      if (target) {
        trayObserver = new MutationObserver(() => {
          if (attachTrayUI()) {
            trayObserver.disconnect();
            trayObserver = null;
          }
        });
        trayObserver.observe(target, { childList: true, subtree: true });
      }
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      () => queueMicrotask(() => setupPageHooks({ captureInitial: true })),
      { once: true },
    );
  } else {
    queueMicrotask(() =>
      setupPageHooks({ captureInitial: document.readyState === "complete" }),
    );
    if (document.readyState === "interactive") {
      document.addEventListener(
        "DOMContentLoaded",
        () => queueMicrotask(() => setupPageHooks({ captureInitial: true })),
        { once: true },
      );
    }
  }

  const readyRegistration = registerServiceWorker();

  window.__christopiaOffline = {
    hasOpenDrafts,
    applyPendingUpdate,
    checkForUpdate: async () => (await readyRegistration)?.update() ?? null,
    getRegistration: () => readyRegistration,
    getState: () => ({
      online: navigator.onLine,
      scope: scopeUrl,
      swUrl,
      controllerUrl: navigator.serviceWorker?.controller?.scriptURL ?? null,
      waiting: Boolean(registration?.waiting),
      active: Boolean(registration?.active),
      hasOpenDrafts: hasOpenDrafts(),
      embedded: isEmbedded(),
    }),
  };
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  initBrowserOffline();
}
