import { describeTask, formatElapsed } from "./window-chrome.js";
import { SHORTCUTS, isEditableTarget, matchShortcut } from "./shortcuts.js";
export { matchShortcut };
// Desktop controls (Roadmap A4): preferences, themes, wallpapers, high contrast,
// reduced motion, optional startup/shutdown sequences, notifications, shortcuts,
// bundled catalog toggles, and Task Manager.
import { TOOLS } from "../../shared/contracts/tools.js";
import {
  PREFS_KEY,
  THEMES,
  WALLPAPERS,
  TEXT_SIZES,
  CLOCK_FORMATS,
  MAX_QUICK_LAUNCH,
  defaultPreferences,
  sanitizePreferences,
  applyPreferencesAttributes,
  loadPreferences,
  savePreferences,
} from "./preferences.js";
export {
  PREFS_KEY,
  THEMES,
  WALLPAPERS,
  TEXT_SIZES,
  CLOCK_FORMATS,
  MAX_QUICK_LAUNCH,
  defaultPreferences,
  sanitizePreferences,
  applyPreferencesAttributes,
  loadPreferences,
  savePreferences,
};
import { HOME_SERVICES } from "../../shared/contracts/service-catalog.js";
import { el } from "../../shared/components/dom.js";

const VALID_APP_IDS = new Set(TOOLS.map((tool) => tool.id));
const installedDocuments = new WeakMap();

function resolveAsset(relPath) {
  return new URL("../../" + relPath.replace(/^\/+/, ""), import.meta.url).href;
}

function linkIncludesControls(link) {
  const included =
    link?.dataset?.bundleIncludes ?? link?.getAttribute?.("data-bundle-includes") ?? "";
  return typeof included === "string" && included.split(/\s+/).includes("controls.css");
}

function injectStylesheet(doc) {
  if (!doc?.head) return null;
  const href = resolveAsset("apps/desktop/controls.css");
  const links = [...doc.querySelectorAll('link[rel="stylesheet"]')];
  let existing = links.find(
    (link) =>
      link.dataset?.astraControls === "true" ||
      link.href === href ||
      link.getAttribute?.("href")?.endsWith("apps/desktop/controls.css") ||
      linkIncludesControls(link),
  );
  if (!existing) {
    try {
      existing = doc.querySelector?.('link[data-bundle-includes~="controls.css"]') ?? null;
    } catch {
      existing = null;
    }
  }
  if (existing) return existing;
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  if (link.dataset) link.dataset.astraControls = "true";
  doc.head.append(link);
  return link;
}

function prefersSystemReducedMotion(win = globalThis.window) {
  try {
    return Boolean(win?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

function prefersFinePointer(win = globalThis.window) {
  try {
    return Boolean(win?.matchMedia?.("(min-width: 768px) and (pointer: fine)")?.matches);
  } catch {
    return false;
  }
}

const FOCUSABLE_TAGS = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY"]);

function isFocusableNode(node) {
  if (!node || typeof node !== "object" || node.hidden || node.disabled) return false;
  if (typeof node.getAttribute === "function") {
    if (node.getAttribute("disabled") !== null) return false;
    if (node.getAttribute("aria-hidden") === "true") return false;
    if (node.getAttribute("tabindex") === "-1") return false;
  }
  if (node.tabIndex === -1) return false;
  const tag = node.tagName?.toUpperCase?.() ?? "";
  if (tag === "INPUT" && node.type === "hidden") return false;
  if (tag === "A") return Boolean(node.href || node.getAttribute?.("href"));
  if (FOCUSABLE_TAGS.has(tag)) return true;
  if (typeof node.tabIndex === "number" && node.tabIndex >= 0) return true;
  const ti = node.getAttribute?.("tabindex");
  return ti !== null && ti !== undefined && Number(ti) >= 0;
}

function getFocusableElements(container, winGlobal = null) {
  if (!container) return [];
  const out = [];
  const walk = (parent) => {
    for (const child of parent.children ?? []) {
      if (!child || child.hidden || child.inert) continue;
      if (child.getAttribute?.("aria-hidden") === "true") continue;
      if (child.style?.display === "none" || child.style?.visibility === "hidden") continue;
      if (typeof winGlobal?.getComputedStyle === "function" && child.nodeType === 1) {
        const cs = winGlobal.getComputedStyle(child);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
      }
      if (isFocusableNode(child)) out.push(child);
      if (child.tagName?.toUpperCase?.() === "DETAILS" && !child.open) {
        const summary =
          child.firstElementChild?.tagName?.toUpperCase?.() === "SUMMARY"
            ? child.firstElementChild
            : null;
        if (summary && !summary.hidden && isFocusableNode(summary) && !out.includes(summary)) {
          out.push(summary);
        }
        continue;
      }
      walk(child);
    }
  };
  walk(container);
  return out;
}

function isConnectedNode(node, doc) {
  if (!node) return false;
  if (typeof node.isConnected === "boolean") return node.isConnected;
  return Boolean(node.parentNode || node === doc?.body || node === doc?.documentElement);
}

function applyPreferencesToDoc(doc, prefs, systemReduced) {
  applyPreferencesAttributes(doc, prefs, systemReduced);
}

function formatClockTime(timestamp) {
  try {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

function getWindowTitle(win) {
  const titleText = win?.querySelector?.(".title-bar-text")?.textContent?.trim();
  if (titleText) return titleText;
  const appId = win?.dataset?.appId;
  const tool = TOOLS.find((item) => item.id === appId);
  return tool?.name || win?.id || "Application";
}

function getWindowIcon(win) {
  const imgSrc = win?.querySelector?.(".title-bar-text img")?.getAttribute?.("src");
  if (imgSrc) return imgSrc;
  const appId = win?.dataset?.appId;
  const tool = TOOLS.find((item) => item.id === appId);
  return tool ? resolveAsset(tool.icon) : "";
}

/**
 * Install desktop controls onto the A3 shell.
 * Must be called when DOM is ready after existing taskbar creation.
 */
export function installControls(shell, options = {}) {
  if (!shell || typeof shell !== "object") {
    throw new TypeError("installControls requires a shell object");
  }
  const doc = options.document ?? globalThis.document;
  const winGlobal = options.window ?? doc?.defaultView ?? globalThis.window;
  const storage = options.storage;

  if (!doc) throw new Error("installControls requires a document");
  if (doc.documentElement?.classList?.contains?.("embedded")) return null;

  const existingController = installedDocuments.get(doc);
  if (existingController) {
    existingController.destroy();
  }

  injectStylesheet(doc);

  let prefs = loadPreferences(storage);
  let systemReduced = prefersSystemReducedMotion(winGlobal);
  let destroyed = false;
  let dialogZ = 1;
  let activeDialog = null;
  let activeSequence = null;
  let taskManagerTimer = null;
  let notifyCounter = 0;
  let unreadCount = 0;

  const notifications = [];
  const winTelemetry = new WeakMap();
  const observedFrames = new WeakSet();
  const observedDocs = new WeakSet();
  const windowCleanups = new Map();
  const utilityButtons = new Map();
  const toastTimers = new Map();
  const cleanupListeners = [];

  function on(target, type, handler, captureOrOpts) {
    if (!target?.addEventListener) return;
    target.addEventListener(type, handler, captureOrOpts);
    cleanupListeners.push(() => target.removeEventListener?.(type, handler, captureOrOpts));
  }

  function ensureWinCleanup(appWin) {
    let entry = windowCleanups.get(appWin);
    if (!entry) {
      entry = { frameCleanups: [], docCleanups: [], frame: null, frameDoc: null };
      windowCleanups.set(appWin, entry);
    }
    return entry;
  }

  function onWindowTarget(bucket, target, type, handler, captureOrOpts) {
    if (destroyed || !target?.addEventListener) return;
    target.addEventListener(type, handler, captureOrOpts);
    bucket.push(() => target.removeEventListener?.(type, handler, captureOrOpts));
  }

  function untrackWindow(appWin) {
    const entry = windowCleanups.get(appWin);
    if (entry) {
      for (const unlisten of entry.docCleanups.splice(0)) unlisten();
      for (const unlisten of entry.frameCleanups.splice(0)) unlisten();
      if (entry.frame) observedFrames.delete(entry.frame);
      if (entry.frameDoc) observedDocs.delete(entry.frameDoc);
      windowCleanups.delete(appWin);
    }
    winTelemetry.delete(appWin);
  }

  function pruneClosedWindows() {
    const liveApps = new Set(getApps());
    for (const appWin of [...windowCleanups.keys()]) {
      if (appWin.isConnected === false || !liveApps.has(appWin)) {
        untrackWindow(appWin);
      }
    }
  }

  const getApps = () => (typeof shell.apps === "function" ? [...(shell.apps() ?? [])] : []);
  const getActiveApp = () => (typeof shell.active === "function" ? shell.active() : null);
  const normalizeWorkspace = (value) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= 4 ? n : 1;
  };
  const getCurrentWorkspace = () =>
    typeof shell.workspace === "function" ? normalizeWorkspace(shell.workspace()) : 1;
  const getWindowWorkspace = (win) => normalizeWorkspace(win?.dataset?.workspace);
  const getWorkspaceApps = () => {
    const currentWs = getCurrentWorkspace();
    return getApps().filter((win) => getWindowWorkspace(win) === currentWs);
  };

  function isAppEnabled(appId) {
    if (typeof appId !== "string" || !VALID_APP_IDS.has(appId)) return false;
    return !prefs.disabledApps.includes(appId);
  }

  function applyAllPreferences() {
    applyPreferencesToDoc(doc, prefs, systemReduced);
    for (const appWin of getApps()) {
      const frame = appWin.querySelector?.("iframe.app-frame");
      try {
        const frameDoc = frame?.contentDocument;
        if (frameDoc?.head && frameDoc?.documentElement) {
          injectStylesheet(frameDoc);
          applyPreferencesToDoc(frameDoc, prefs, systemReduced);
        }
      } catch {
        /* ignore cross-origin or inaccessible frames */
      }
    }
  }

  applyAllPreferences();

  /* ---------- Root UI containers ---------- */
  const controlsLayer = el("div", { className: "astra-controls-layer", hidden: true });
  const toastRegion = el("div", { className: "astra-toast-region" });
  toastRegion.setAttribute("aria-live", "polite");
  toastRegion.setAttribute("aria-atomic", "false");
  doc.body?.append(controlsLayer, toastRegion);

  /* ---------- Tray button & Start menu integration ---------- */
  const tray = doc.querySelector?.(".tray");
  let trayNotifyBtn = null;
  let trayNotifyBadge = null;
  if (tray) {
    trayNotifyBadge = el("span", { className: "astra-tray-badge", hidden: true, textContent: "0" });
    trayNotifyBtn = el(
      "button",
      {
        type: "button",
        className: "astra-tray-btn astra-notify-btn",
        ariaLabel: "Notifications",
      },
      el("span", { ariaHidden: "true", textContent: "Alerts" }),
      trayNotifyBadge,
    );
    tray.prepend(trayNotifyBtn);
  }

  function updateTrayBadge() {
    if (!trayNotifyBtn || !trayNotifyBadge) return;
    trayNotifyBadge.textContent = String(unreadCount);
    trayNotifyBadge.hidden = unreadCount === 0;
    trayNotifyBtn.setAttribute(
      "aria-label",
      unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications",
    );
  }

  function closeStartMenu() {
    const startBtn = doc.querySelector?.(".start-button");
    const startMenu = doc.getElementById?.("start-menu");
    if (startBtn) startBtn.setAttribute("aria-expanded", "false");
    if (startMenu) startMenu.hidden = true;
  }

  function toggleStartMenu() {
    const startBtn = doc.querySelector?.(".start-button");
    const startMenu = doc.getElementById?.("start-menu");
    if (!startBtn || !startMenu) return;
    const willOpen = Boolean(startMenu.hidden);
    if (willOpen) startMenu.__ensureTree?.();
    startBtn.setAttribute("aria-expanded", String(willOpen));
    startMenu.hidden = !willOpen;
    if (willOpen) {
      getFocusableElements(startMenu, winGlobal)[0]?.focus?.();
    } else {
      startBtn.focus?.();
    }
  }

  const startMenuEl = doc.getElementById?.("start-menu");
  on(startMenuEl, "christopia:start-menu-populated", () => {
    syncLauncherCatalogState();
  });

  const startMenuItems = doc.querySelector?.("#start-menu .start-menu-items");
  let utilitiesSeparator = null;
  let utilitiesContainer = null;
  let controlsStartSection = null;

  if (startMenuItems) {
    controlsStartSection = el("div", {
      className: "astra-start-controls",
      role: "group",
      ariaLabel: "Desktop controls",
    });
    utilitiesSeparator = el("hr", { className: "astra-utilities-divider", hidden: true });
    utilitiesContainer = el("div", {
      className: "astra-start-utilities",
      role: "group",
      ariaLabel: "Utilities",
    });
    startMenuItems.append(
      el("hr", { className: "astra-start-divider" }),
      controlsStartSection,
      utilitiesSeparator,
      utilitiesContainer,
    );
  }

  function addStartControlItem(label, onSelect) {
    if (!controlsStartSection) return null;
    const btn = el("button", {
      type: "button",
      className: "start-item astra-start-action",
      textContent: label,
    });
    btn.addEventListener("click", () => {
      closeStartMenu();
      onSelect(btn);
    });
    controlsStartSection.append(btn);
    return btn;
  }

  function addUtility(label, callback) {
    if (typeof label !== "string" || !label.trim() || typeof callback !== "function") {
      throw new TypeError("addUtility(label, callback) requires a label and callback function");
    }
    const cleanLabel = label.trim();
    if (!utilitiesContainer) return null;
    utilitiesSeparator.hidden = false;

    const existing = utilityButtons.get(cleanLabel);
    if (existing) {
      existing.callback = callback;
      return existing.button;
    }

    const entry = { callback, button: null };
    const btn = el("button", {
      type: "button",
      className: "start-item astra-utility-item",
      textContent: cleanLabel,
    });
    btn.addEventListener("click", () => {
      closeStartMenu();
      entry.callback();
    });
    entry.button = btn;
    utilityButtons.set(cleanLabel, entry);
    utilitiesContainer.append(btn);
    return btn;
  }

  /* ---------- Notifications ---------- */
  function dismissToast(toastEl) {
    const timer = toastTimers.get(toastEl);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(toastEl);
    }
    toastEl?.remove?.();
  }

  function renderToast(entry, duration) {
    if (!prefs.notificationsEnabled || !toastRegion) return;
    while (toastRegion.children.length >= 3) {
      dismissToast(toastRegion.firstElementChild);
    }
    const closeBtn = el("button", {
      type: "button",
      className: "astra-toast-close",
      textContent: "×",
      ariaLabel: "Dismiss notification",
    });
    const title = el("span", { className: "title-bar-text", textContent: entry.title });
    const toast = el(
      "div",
      { className: `window astra-toast astra-toast-${entry.kind}`, role: "status" },
      el("div", { className: "title-bar" }, title, closeBtn),
      el("p", { className: "astra-toast-body", textContent: entry.text }),
    );
    closeBtn.addEventListener("click", () => dismissToast(toast));

    const delay = Number.isFinite(duration) ? duration : 4500;
    const schedule = () => {
      if (delay <= 0) return;
      const t = setTimeout(() => dismissToast(toast), delay);
      toastTimers.set(toast, t);
    };
    const pause = () => {
      const t = toastTimers.get(toast);
      if (t) {
        clearTimeout(t);
        toastTimers.delete(toast);
      }
    };
    toast.addEventListener("mouseenter", pause);
    toast.addEventListener("focusin", pause);
    toast.addEventListener("mouseleave", schedule);
    toast.addEventListener("focusout", schedule);

    toastRegion.append(toast);
    schedule();
  }

  function notify(text, notifyOptions = {}) {
    const message = String(text ?? "").trim();
    if (!message) return null;
    const notificationsDialogOpen = Boolean(dialogs.notifications && !dialogs.notifications.el.hidden);
    const entry = {
      id: `note-${++notifyCounter}`,
      title: String(notifyOptions.title || "Christopia Desktop"),
      text: message,
      kind: notifyOptions.kind || "info",
      time: Date.now(),
      read: notificationsDialogOpen,
    };
    notifications.unshift(entry);
    if (notifications.length > 50) notifications.length = 50;
    if (!entry.read) unreadCount += 1;
    updateTrayBadge();
    renderToast(entry, notifyOptions.duration);
    if (notificationsDialogOpen) renderNotificationsList();
    return entry;
  }

  /* ---------- Dialog Window Management ---------- */
  const dialogs = {};
  const allDialogs = [];

  function syncControlsLayerVisibility() {
    controlsLayer.hidden = allDialogs.every((d) => d.el.hidden);
  }

  function focusDialog(dialog) {
    activeDialog = dialog;
    dialog.el.style.zIndex = String(++dialogZ);
    for (const d of allDialogs) {
      d.titleBar.classList.toggle("inactive", d !== dialog);
    }
  }

  function centerDialog(dialog, index) {
    if (!prefersFinePointer(winGlobal)) {
      dialog.el.style.left = "";
      dialog.el.style.top = "";
      return;
    }
    if (dialog.el.dataset.moved === "true") {
      clampDialogPosition(dialog.el);
      return;
    }
    const vw = winGlobal?.innerWidth || 1024;
    const vh = winGlobal?.innerHeight || 768;
    const w = dialog.el.offsetWidth || 560;
    const h = dialog.el.offsetHeight || 420;
    const offset = (index % 4) * 24;
    const left = Math.max(12, Math.min(vw - w - 12, Math.round((vw - w) / 2) + offset));
    const top = Math.max(54, Math.min(vh - h - 44, Math.round((vh - h) / 2) + offset));
    dialog.el.style.left = `${left}px`;
    dialog.el.style.top = `${top}px`;
  }

  function clampDialogPosition(dialogEl) {
    const vw = winGlobal?.innerWidth || 1024;
    const vh = winGlobal?.innerHeight || 768;
    const w = dialogEl.offsetWidth || 320;
    const left = Math.max(4, Math.min(vw - w - 4, dialogEl.offsetLeft || 12));
    const top = Math.max(4, Math.min(vh - 44, dialogEl.offsetTop || 54));
    dialogEl.style.left = `${left}px`;
    dialogEl.style.top = `${top}px`;
  }

  function createDialog({ id, title, onOpen, onClose, buildBody, buildStatus }) {
    const headingId = `${id}-title`;
    const heading = el("h2", { className: "title-bar-text", id: headingId, textContent: title });
    const closeBtn = el("button", {
      type: "button",
      className: "app-close astra-dialog-close",
      textContent: "Close",
      ariaLabel: `Close ${title}`,
    });
    const titleBar = el(
      "div",
      { className: "title-bar" },
      heading,
      el("div", { className: "app-actions" }, closeBtn),
    );
    const body = el("div", { className: "window-body astra-dialog-body" });
    const status = el("div", { className: "status-bar astra-dialog-status" });
    const section = el(
      "section",
      { className: "window astra-dialog", id, tabIndex: -1, hidden: true },
      titleBar,
      body,
      status,
    );
    section.setAttribute("role", "dialog");
    section.setAttribute("aria-modal", "true");
    section.setAttribute("aria-labelledby", headingId);

    const dialog = {
      id,
      el: section,
      titleBar,
      body,
      status,
      closeBtn,
      opener: null,
      open(trigger) {
        if (section.hidden) {
          dialog.opener =
            trigger ||
            (doc.activeElement && !section.contains(doc.activeElement) ? doc.activeElement : null);
        }
        section.hidden = false;
        syncControlsLayerVisibility();
        onOpen?.(dialog);
        focusDialog(dialog);
        centerDialog(dialog, allDialogs.filter((d) => !d.el.hidden).length - 1);
        const focusTarget = getFocusableElements(body, winGlobal)[0] || closeBtn;
        focusTarget?.focus?.({ preventScroll: true });
      },
      close() {
        if (section.hidden) return;
        section.hidden = true;
        onClose?.(dialog);
        syncControlsLayerVisibility();
        if (activeDialog === dialog) {
          activeDialog = allDialogs.find((d) => !d.el.hidden) ?? null;
          if (activeDialog) focusDialog(activeDialog);
        }
        const returnTo = isConnectedNode(dialog.opener, doc)
          ? dialog.opener
          : doc.querySelector?.(".start-button");
        dialog.opener = null;
        returnTo?.focus?.({ preventScroll: true });
      },
    };

    closeBtn.addEventListener("click", () => dialog.close());
    section.addEventListener("pointerdown", () => focusDialog(dialog));
    section.addEventListener("focusin", () => focusDialog(dialog));
    section.addEventListener("keydown", (e) => {
      if (e.key !== "Tab" || section.hidden) return;
      const focusable = getFocusableElements(section, winGlobal);
      if (!focusable.length) {
        e.preventDefault();
        section.focus?.({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = doc.activeElement;
      const inside = Boolean(active && section.contains?.(active));
      if (e.shiftKey) {
        if (!inside || active === first || active === section) {
          e.preventDefault();
          last.focus?.({ preventScroll: true });
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus?.({ preventScroll: true });
      }
    });

    titleBar.addEventListener("pointerdown", (e) => {
      if (e.target.closest?.(".app-actions") || !prefersFinePointer(winGlobal) || e.button !== 0) {
        return;
      }
      e.preventDefault();
      const start = {
        px: e.clientX,
        py: e.clientY,
        x: section.offsetLeft,
        y: section.offsetTop,
      };
      try {
        titleBar.setPointerCapture?.(e.pointerId);
      } catch {
        /* ignore synthetic pointer events */
      }
      const move = (ev) => {
        section.dataset.moved = "true";
        const vw = winGlobal?.innerWidth || 1024;
        const vh = winGlobal?.innerHeight || 768;
        const maxLeft = Math.max(4, vw - section.offsetWidth - 4);
        const maxTop = Math.max(4, vh - 44);
        const nx = Math.max(4, Math.min(maxLeft, start.x + ev.clientX - start.px));
        const ny = Math.max(4, Math.min(maxTop, start.y + ev.clientY - start.py));
        section.style.left = `${nx}px`;
        section.style.top = `${ny}px`;
      };
      const stop = () => {
        titleBar.removeEventListener("pointermove", move);
        titleBar.removeEventListener("pointerup", stop);
        titleBar.removeEventListener("pointercancel", stop);
      };
      titleBar.addEventListener("pointermove", move);
      titleBar.addEventListener("pointerup", stop);
      titleBar.addEventListener("pointercancel", stop);
    });

    buildBody?.(body, dialog);
    buildStatus?.(status, dialog);
    controlsLayer.append(section);
    allDialogs.push(dialog);
    return dialog;
  }

  /* ---------- 1. Desktop Preferences Dialog ---------- */
  let prefStatusField = null;
  let prefInputs = null;

  function broadcastPreferences() {
    if (typeof CustomEvent !== "function" || typeof winGlobal?.dispatchEvent !== "function") return;
    try {
      winGlobal.dispatchEvent(new CustomEvent("astra:preferences", { detail: { ...prefs } }));
    } catch {
      /* ignore synthetic window dispatch errors */
    }
  }

  function persistPrefsChange(noteText) {
    applyAllPreferences();
    const res = savePreferences(prefs, storage);
    broadcastPreferences();
    if (prefStatusField) {
      prefStatusField.textContent = res.ok
        ? noteText || "Preferences saved."
        : "Applied for this session (browser storage unavailable).";
    }
    if (!res.ok) {
      notify("Preferences applied, but could not persist to browser storage.", { kind: "warn" });
    }
  }

  function isQuickLaunchPinned(appId) {
    if (typeof appId !== "string") return false;
    const pinned = Array.isArray(prefs.quickLaunchApps) ? prefs.quickLaunchApps : [];
    return pinned.includes(appId);
  }

  function toggleQuickLaunch(appId) {
    if (typeof appId !== "string" || !VALID_APP_IDS.has(appId)) return false;
    const current = Array.isArray(prefs.quickLaunchApps) ? prefs.quickLaunchApps : [];
    const tool = TOOLS.find((t) => t.id === appId);
    const label = tool?.name ?? appId;

    if (current.includes(appId)) {
      prefs = { ...prefs, quickLaunchApps: current.filter((id) => id !== appId) };
      syncPreferencesUI();
      persistPrefsChange(`Removed ${label} from Quick Launch.`);
      notify(`Removed ${label} from Quick Launch.`, { title: "Quick Launch" });
      return false;
    }

    if (current.length >= MAX_QUICK_LAUNCH) {
      notify(
        `Quick Launch is full (${MAX_QUICK_LAUNCH}/${MAX_QUICK_LAUNCH} pinned). Unpin an app first.`,
        { title: "Quick Launch", kind: "warn" },
      );
      return false;
    }

    prefs = { ...prefs, quickLaunchApps: [...current, appId] };
    syncPreferencesUI();
    persistPrefsChange(`Pinned ${label} to Quick Launch.`);
    notify(`Pinned ${label} to Quick Launch.`, { title: "Quick Launch" });
    return true;
  }

  function syncPreferencesUI() {
    if (!prefInputs) return;
    prefInputs.theme.value = prefs.theme;
    prefInputs.wallpaper.value = prefs.wallpaper;
    prefInputs.textSize.value = prefs.textSize;
    prefInputs.highContrast.checked = prefs.highContrast;
    prefInputs.reducedMotion.checked = prefs.reducedMotion;
    prefInputs.enhancedFocus.checked = prefs.enhancedFocus;
    prefInputs.colorVisionAssist.checked = prefs.colorVisionAssist;
    prefInputs.startupSequence.checked = prefs.startupSequence;
    prefInputs.shutdownSequence.checked = prefs.shutdownSequence;
    prefInputs.notificationsEnabled.checked = prefs.notificationsEnabled;
    prefInputs.clockFormat.value = prefs.clockFormat ?? "auto";
    prefInputs.clockShowSeconds.checked = Boolean(prefs.clockShowSeconds);
    prefInputs.taskbarCompact.checked = Boolean(prefs.taskbarCompact);
    const pinned = Array.isArray(prefs.quickLaunchApps) ? prefs.quickLaunchApps : [];
    const atCap = pinned.length >= MAX_QUICK_LAUNCH;
    if (prefInputs.quickLaunchCount) {
      prefInputs.quickLaunchCount.textContent = `${pinned.length} / ${MAX_QUICK_LAUNCH} pinned`;
    }
    for (const box of prefInputs.quickLaunchChoices ?? []) {
      const appId = box.dataset?.quickLaunchChoice;
      const isChecked = pinned.includes(appId);
      box.checked = isChecked;
      box.disabled = !isChecked && atCap;
    }
    prefInputs.swatchLabel.textContent = `${THEMES[prefs.theme].label} · ${WALLPAPERS[prefs.wallpaper]}`;
    prefInputs.motionHint.textContent = systemReduced
      ? "System preference requests reduced motion (active automatically)."
      : "Follows system unless checked above.";
    for (const btn of prefInputs.themeChoices ?? []) {
      const active = btn.dataset?.themeChoice === prefs.theme;
      btn.setAttribute("aria-pressed", String(active));
      btn.classList?.toggle?.("is-selected", active);
    }
    for (const btn of prefInputs.wallpaperChoices ?? []) {
      const active = btn.dataset?.wallpaperChoice === prefs.wallpaper;
      btn.setAttribute("aria-pressed", String(active));
      btn.classList?.toggle?.("is-selected", active);
    }
  }

  dialogs.preferences = createDialog({
    id: "astra-dialog-preferences",
    title: "Desktop Preferences",
    onOpen: syncPreferencesUI,
    buildBody(body) {
      const themeSelect = el(
        "select",
        { id: "astra-pref-theme" },
        ...Object.entries(THEMES).map(([value, info]) =>
          el("option", { value, textContent: info.label }),
        ),
      );
      const wallpaperSelect = el(
        "select",
        { id: "astra-pref-wallpaper" },
        ...Object.entries(WALLPAPERS).map(([value, label]) =>
          el("option", { value, textContent: label }),
        ),
      );
      const textSizeSelect = el(
        "select",
        { id: "astra-pref-text-size" },
        ...Object.entries(TEXT_SIZES).map(([value, label]) =>
          el("option", { value, textContent: label }),
        ),
      );

      const themeChoices = Object.entries(THEMES).map(([value, info]) => {
        const btn = el(
          "button",
          {
            type: "button",
            className: "astra-theme-choice",
            title: info.note,
          },
          el(
            "span",
            { className: "astra-theme-choice-preview", ariaHidden: "true" },
            el("span", { className: "astra-theme-choice-bar" }),
            el("span", { className: "astra-theme-choice-dot" }),
          ),
          el("span", { className: "astra-theme-choice-name", textContent: info.label }),
        );
        if (btn.dataset) btn.dataset.themeChoice = value;
        btn.setAttribute("aria-pressed", String(prefs.theme === value));
        btn.addEventListener("click", () => {
          prefs = { ...prefs, theme: value };
          syncPreferencesUI();
          persistPrefsChange(`Theme set to ${THEMES[prefs.theme].label}.`);
        });
        return btn;
      });
      const themeSwatchGrid = el(
        "div",
        { className: "astra-theme-grid" },
        ...themeChoices,
      );
      themeSwatchGrid.setAttribute("role", "group");
      themeSwatchGrid.setAttribute("aria-label", "Theme color swatches");

      const wallpaperChoices = Object.entries(WALLPAPERS).map(([value, label]) => {
        const preview = el(
          "span",
          { className: "astra-wallpaper-preview", ariaHidden: "true" },
          el(
            "span",
            { className: "astra-wallpaper-mini-win" },
            el("span", { className: "astra-wallpaper-mini-bar" }),
          ),
          el("span", { className: "astra-wallpaper-mini-taskbar" }),
        );
        const btn = el(
          "button",
          {
            type: "button",
            className: "astra-wallpaper-choice",
          },
          preview,
          el("span", { className: "astra-wallpaper-name", textContent: label }),
        );
        if (btn.dataset) btn.dataset.wallpaperChoice = value;
        btn.setAttribute("aria-pressed", String(prefs.wallpaper === value));
        btn.addEventListener("click", () => {
          prefs = { ...prefs, wallpaper: value };
          syncPreferencesUI();
          persistPrefsChange(`Wallpaper set to ${WALLPAPERS[prefs.wallpaper]}.`);
        });
        return btn;
      });
      const wallpaperThumbGrid = el(
        "div",
        { className: "astra-wallpaper-grid" },
        ...wallpaperChoices,
      );
      wallpaperThumbGrid.setAttribute("role", "group");
      wallpaperThumbGrid.setAttribute("aria-label", "Wallpaper thumbnails");

      const contrastCheck = el("input", { id: "astra-pref-contrast", type: "checkbox" });
      const motionCheck = el("input", { id: "astra-pref-motion", type: "checkbox" });
      const enhancedFocusCheck = el("input", { id: "astra-pref-enhanced-focus", type: "checkbox" });
      const colorAssistCheck = el("input", { id: "astra-pref-color-assist", type: "checkbox" });
      const motionHint = el("p", { className: "astra-hint" });
      const swatchLabel = el("span", { className: "astra-swatch-label" });
      const swatch = el(
        "div",
        { className: "astra-theme-swatch" },
        el("span", { className: "astra-swatch-chip", ariaHidden: "true" }),
        swatchLabel,
      );
      const resetAppearanceBtn = el("button", {
        id: "astra-reset-appearance",
        type: "button",
        textContent: "Reset appearance",
      });

      const startupCheck = el("input", { id: "astra-pref-startup", type: "checkbox" });
      const shutdownCheck = el("input", { id: "astra-pref-shutdown", type: "checkbox" });
      const notifyCheck = el("input", { id: "astra-pref-notify", type: "checkbox" });

      const clockFormatSelect = el(
        "select",
        { id: "astra-pref-clock-format" },
        ...Object.entries(CLOCK_FORMATS).map(([value, label]) =>
          el("option", { value, textContent: label }),
        ),
      );
      const clockSecondsCheck = el("input", { id: "astra-pref-clock-seconds", type: "checkbox" });
      const taskbarCompactCheck = el("input", { id: "astra-pref-taskbar-compact", type: "checkbox" });

      const quickLaunchCount = el("p", {
        className: "astra-hint astra-quick-launch-count",
        id: "astra-pref-quick-launch-count",
      });
      const quickLaunchChoices = [];
      const quickLaunchTools = TOOLS.filter((tool) => tool.lifecycle?.launch === "window");
      const quickLaunchItems = quickLaunchTools.map((tool) => {
        const inputId = `astra-pref-ql-${tool.id}`;
        const box = el("input", { id: inputId, type: "checkbox" });
        if (box.dataset) box.dataset.quickLaunchChoice = tool.id;
        box.setAttribute("data-quick-launch-choice", tool.id);
        box.addEventListener("change", () => {
          const current = Array.isArray(prefs.quickLaunchApps) ? prefs.quickLaunchApps : [];
          let next;
          if (box.checked) {
            if (current.includes(tool.id)) {
              next = current;
            } else if (current.length >= MAX_QUICK_LAUNCH) {
              box.checked = false;
              syncPreferencesUI();
              notify(
                `Quick Launch is full (${MAX_QUICK_LAUNCH}/${MAX_QUICK_LAUNCH} pinned). Unpin an app first.`,
                { title: "Quick Launch", kind: "warn" },
              );
              return;
            } else {
              next = [...current, tool.id];
            }
          } else {
            next = current.filter((id) => id !== tool.id);
          }
          prefs = { ...prefs, quickLaunchApps: next };
          syncPreferencesUI();
          persistPrefsChange(
            box.checked
              ? `Pinned ${tool.name} to Quick Launch.`
              : `Removed ${tool.name} from Quick Launch.`,
          );
        });
        quickLaunchChoices.push(box);
        return el(
          "label",
          { className: "astra-quick-launch-item", htmlFor: inputId },
          box,
          tool.icon
            ? el("img", {
                src: resolveAsset(tool.icon),
                alt: "",
                width: 16,
                height: 16,
              })
            : "",
          el("span", { textContent: tool.name }),
        );
      });
      const quickLaunchGrid = el("div", { className: "astra-quick-launch-grid" }, ...quickLaunchItems);

      const previewStartupBtn = el("button", {
        type: "button",
        textContent: "Preview startup sequence",
      });
      const testNotifyBtn = el("button", {
        type: "button",
        textContent: "Test notification",
      });
      const resetPrefsBtn = el("button", {
        type: "button",
        textContent: "Reset preferences",
      });

      prefInputs = {
        theme: themeSelect,
        wallpaper: wallpaperSelect,
        textSize: textSizeSelect,
        themeChoices,
        wallpaperChoices,
        highContrast: contrastCheck,
        reducedMotion: motionCheck,
        enhancedFocus: enhancedFocusCheck,
        colorVisionAssist: colorAssistCheck,
        startupSequence: startupCheck,
        shutdownSequence: shutdownCheck,
        notificationsEnabled: notifyCheck,
        clockFormat: clockFormatSelect,
        clockShowSeconds: clockSecondsCheck,
        taskbarCompact: taskbarCompactCheck,
        quickLaunchChoices,
        quickLaunchCount,
        swatchLabel,
        motionHint,
      };

      themeSelect.addEventListener("change", () => {
        prefs = { ...prefs, theme: themeSelect.value };
        syncPreferencesUI();
        persistPrefsChange(`Theme set to ${THEMES[prefs.theme].label}.`);
      });
      wallpaperSelect.addEventListener("change", () => {
        prefs = { ...prefs, wallpaper: wallpaperSelect.value };
        syncPreferencesUI();
        persistPrefsChange(`Wallpaper set to ${WALLPAPERS[prefs.wallpaper]}.`);
      });
      textSizeSelect.addEventListener("change", () => {
        prefs = { ...prefs, textSize: textSizeSelect.value };
        syncPreferencesUI();
        persistPrefsChange(`Text size set to ${TEXT_SIZES[prefs.textSize] ?? prefs.textSize}.`);
      });
      contrastCheck.addEventListener("change", () => {
        prefs = { ...prefs, highContrast: contrastCheck.checked };
        syncPreferencesUI();
        persistPrefsChange(
          prefs.highContrast ? "High contrast enabled." : "High contrast disabled.",
        );
      });
      motionCheck.addEventListener("change", () => {
        prefs = { ...prefs, reducedMotion: motionCheck.checked };
        syncPreferencesUI();
        persistPrefsChange(
          prefs.reducedMotion ? "Reduced motion enabled." : "Reduced motion follows system.",
        );
      });
      enhancedFocusCheck.addEventListener("change", () => {
        prefs = { ...prefs, enhancedFocus: enhancedFocusCheck.checked };
        syncPreferencesUI();
        persistPrefsChange(
          prefs.enhancedFocus
            ? "Enhanced focus outlines enabled."
            : "Standard focus outlines restored.",
        );
      });
      colorAssistCheck.addEventListener("change", () => {
        prefs = { ...prefs, colorVisionAssist: colorAssistCheck.checked };
        syncPreferencesUI();
        persistPrefsChange(
          prefs.colorVisionAssist
            ? "Color-vision patterns enabled."
            : "Color-vision patterns disabled.",
        );
      });
      resetAppearanceBtn.addEventListener("click", () => {
        const defaults = defaultPreferences();
        prefs = {
          ...prefs,
          theme: defaults.theme,
          wallpaper: defaults.wallpaper,
        };
        syncPreferencesUI();
        persistPrefsChange("Theme and wallpaper reset to Glass Blue 98 defaults.");
      });
      startupCheck.addEventListener("change", () => {
        prefs = { ...prefs, startupSequence: startupCheck.checked };
        persistPrefsChange(
          prefs.startupSequence ? "Startup sequence enabled." : "Startup sequence disabled.",
        );
      });
      shutdownCheck.addEventListener("change", () => {
        prefs = { ...prefs, shutdownSequence: shutdownCheck.checked };
        persistPrefsChange(
          prefs.shutdownSequence ? "Shutdown sequence enabled." : "Shutdown sequence disabled.",
        );
      });
      notifyCheck.addEventListener("change", () => {
        prefs = { ...prefs, notificationsEnabled: notifyCheck.checked };
        persistPrefsChange(
          prefs.notificationsEnabled
            ? "Notification popups enabled."
            : "Notification popups muted (still logged in Notifications).",
        );
      });
      clockFormatSelect.addEventListener("change", () => {
        prefs = { ...prefs, clockFormat: clockFormatSelect.value };
        syncPreferencesUI();
        persistPrefsChange(
          `Clock format set to ${CLOCK_FORMATS[prefs.clockFormat] ?? prefs.clockFormat}.`,
        );
      });
      clockSecondsCheck.addEventListener("change", () => {
        prefs = { ...prefs, clockShowSeconds: clockSecondsCheck.checked };
        syncPreferencesUI();
        persistPrefsChange(
          prefs.clockShowSeconds ? "Taskbar clock shows seconds." : "Taskbar clock hides seconds.",
        );
      });
      taskbarCompactCheck.addEventListener("change", () => {
        prefs = { ...prefs, taskbarCompact: taskbarCompactCheck.checked };
        syncPreferencesUI();
        persistPrefsChange(
          prefs.taskbarCompact ? "Compact taskbar enabled." : "Standard taskbar restored.",
        );
      });

      previewStartupBtn.addEventListener("click", () => runStartupSequence({ manual: true }));
      testNotifyBtn.addEventListener("click", () =>
        notify("Notifications are active on Christopia Desktop."),
      );
      resetPrefsBtn.addEventListener("click", () => {
        prefs = defaultPreferences();
        syncPreferencesUI();
        syncLauncherCatalogState();
        renderCatalogList();
        persistPrefsChange("Desktop preferences reset to defaults.");
        notify("Desktop preferences reset to Glass Blue 98 defaults.");
      });

      body.append(
        el(
          "fieldset",
          {},
          el("legend", { textContent: "Appearance & Accessibility" }),
          el(
            "div",
            { className: "astra-field-grid" },
            el("div", { className: "astra-field" }, el("label", { htmlFor: "astra-pref-theme", textContent: "Theme" }), themeSelect),
            el(
              "div",
              { className: "astra-field" },
              el("label", { htmlFor: "astra-pref-wallpaper", textContent: "Wallpaper" }),
              wallpaperSelect,
            ),
            el(
              "div",
              { className: "astra-field" },
              el("label", { htmlFor: "astra-pref-text-size", textContent: "Text size" }),
              textSizeSelect,
            ),
          ),
          el("div", { className: "astra-chooser-label", textContent: "Theme Swatches" }),
          themeSwatchGrid,
          el("div", { className: "astra-chooser-label", textContent: "Live Wallpaper Preview" }),
          wallpaperThumbGrid,
          swatch,
          el(
            "div",
            { className: "field-row" },
            contrastCheck,
            el("label", { htmlFor: "astra-pref-contrast", textContent: "High contrast mode" }),
          ),
          el(
            "div",
            { className: "field-row" },
            motionCheck,
            el("label", { htmlFor: "astra-pref-motion", textContent: "Reduced motion" }),
          ),
          el(
            "div",
            { className: "field-row" },
            enhancedFocusCheck,
            el("label", {
              htmlFor: "astra-pref-enhanced-focus",
              textContent: "Enhanced focus outlines",
            }),
          ),
          el(
            "div",
            { className: "field-row" },
            colorAssistCheck,
            el("label", {
              htmlFor: "astra-pref-color-assist",
              textContent: "Color-vision patterns (adds patterns & markers to charts and grids)",
            }),
          ),
          motionHint,
          el("div", { className: "astra-actions astra-appearance-actions" }, resetAppearanceBtn),
        ),
        el(
          "fieldset",
          {},
          el("legend", { textContent: "Sequences & Notifications" }),
          el(
            "div",
            { className: "field-row" },
            startupCheck,
            el("label", {
              htmlFor: "astra-pref-startup",
              textContent: "Play optional startup sequence on desktop load",
            }),
          ),
          el(
            "div",
            { className: "field-row" },
            shutdownCheck,
            el("label", {
              htmlFor: "astra-pref-shutdown",
              textContent: "Play optional shutdown sequence when shutting down",
            }),
          ),
          el(
            "div",
            { className: "field-row" },
            notifyCheck,
            el("label", {
              htmlFor: "astra-pref-notify",
              textContent: "Show desktop notification popups",
            }),
          ),
        ),
        el(
          "fieldset",
          {},
          el("legend", { textContent: "Taskbar & Clock" }),
          el(
            "div",
            { className: "astra-field-grid" },
            el(
              "div",
              { className: "astra-field" },
              el("label", { htmlFor: "astra-pref-clock-format", textContent: "Clock format" }),
              clockFormatSelect,
            ),
          ),
          el(
            "div",
            { className: "field-row" },
            clockSecondsCheck,
            el("label", {
              htmlFor: "astra-pref-clock-seconds",
              textContent: "Show seconds in taskbar clock",
            }),
          ),
          el(
            "div",
            { className: "field-row" },
            taskbarCompactCheck,
            el("label", {
              htmlFor: "astra-pref-taskbar-compact",
              textContent: "Compact taskbar density",
            }),
          ),
        ),
        el(
          "fieldset",
          {},
          el("legend", { textContent: "Quick Launch" }),
          quickLaunchCount,
          quickLaunchGrid,
        ),
        el("div", { className: "astra-actions" }, previewStartupBtn, testNotifyBtn, resetPrefsBtn),
      );
    },
    buildStatus(status) {
      prefStatusField = el("p", {
        className: "status-bar-field",
        textContent: `Stored under ${PREFS_KEY}`,
      });
      prefStatusField.setAttribute("role", "status");
      prefStatusField.setAttribute("aria-live", "polite");
      status.append(prefStatusField);
    },
  });

  /* ---------- 2. Bundled Apps Catalog Dialog ---------- */
  let catalogFilterCategory = "all";
  let catalogSearchQuery = "";
  let catalogListEl = null;
  let catalogStatusField = null;

  function syncLauncherCatalogState() {
    const desktop = doc.getElementById?.("desktop");
    if (desktop) {
      for (const grid of desktop.querySelectorAll(".icon-grid[data-category]")) {
        const category = grid.dataset.category;
        let visibleCount = 0;
        let disabledInCategory = 0;
        for (const item of grid.children) {
          const link = item.querySelector?.("a[data-app-id]");
          if (!link) continue;
          const enabled = isAppEnabled(link.dataset.appId);
          item.hidden = !enabled;
          if (enabled) {
            visibleCount += 1;
            link.removeAttribute("aria-disabled");
          } else {
            disabledInCategory += 1;
            link.setAttribute("aria-disabled", "true");
          }
        }
        const countEl = desktop.querySelector(`[data-count="${category}"]`);
        if (countEl) {
          const suffix = disabledInCategory ? ` (${disabledInCategory} disabled)` : "";
          countEl.textContent = `${visibleCount} object${visibleCount === 1 ? "" : "s"}${suffix}`;
        }
        const winBody = grid.closest?.(".window-body");
        if (winBody) {
          let emptyNote = winBody.querySelector(".astra-folder-empty");
          if (visibleCount === 0 && disabledInCategory > 0) {
            if (!emptyNote) {
              emptyNote = el("p", {
                className: "astra-folder-empty",
                textContent: "All apps in this folder are disabled in Bundled Apps.",
              });
              winBody.prepend(emptyNote);
            }
          } else if (emptyNote) {
            emptyNote.remove();
          }
        }
      }
    }

    const startMenu = doc.getElementById?.("start-menu");
    if (startMenu) {
      for (const link of startMenu.querySelectorAll("a[data-app-id]")) {
        const enabled = isAppEnabled(link.dataset.appId);
        const li = link.closest?.("li");
        if (li) li.hidden = !enabled;
        if (enabled) link.removeAttribute("aria-disabled");
        else link.setAttribute("aria-disabled", "true");
      }
    }

    const quickLaunch = doc.querySelector?.(".quick-launch");
    if (quickLaunch) {
      for (const link of quickLaunch.querySelectorAll("a[data-app-id]")) {
        const enabled = isAppEnabled(link.dataset.appId);
        link.hidden = !enabled;
        if (enabled) link.removeAttribute("aria-disabled");
        else link.setAttribute("aria-disabled", "true");
      }
    }
  }

  function setAppEnabled(appId, nextEnabled) {
    if (!VALID_APP_IDS.has(appId)) return false;
    const currentlyEnabled = isAppEnabled(appId);
    const targetEnabled = Boolean(nextEnabled);
    if (currentlyEnabled === targetEnabled) return targetEnabled;

    const nextDisabled = targetEnabled
      ? prefs.disabledApps.filter((id) => id !== appId)
      : [...prefs.disabledApps, appId];
    prefs = { ...prefs, disabledApps: nextDisabled };
    savePreferences(prefs, storage);
    broadcastPreferences();
    syncLauncherCatalogState();
    renderCatalogList();

    const tool = TOOLS.find((t) => t.id === appId);
    const label = tool?.name ?? appId;
    notify(
      targetEnabled ? `Enabled ${label}.` : `Disabled ${label} in launchers.`,
      { title: "Bundled Apps" },
    );
    return targetEnabled;
  }

  function renderCatalogList() {
    if (!catalogListEl) return;
    const apps = getApps();
    const query = catalogSearchQuery.trim().toLowerCase();
    const filtered = TOOLS.filter((tool) => {
      if (catalogFilterCategory !== "all" && tool.category !== catalogFilterCategory) return false;
      if (!query) return true;
      return (
        tool.name.toLowerCase().includes(query) ||
        tool.summary.toLowerCase().includes(query) ||
        tool.id.toLowerCase().includes(query)
      );
    });

    const items = filtered.map((tool) => {
      const enabled = isAppEnabled(tool.id);
      const runningCount = apps.filter((w) => w.dataset?.appId === tool.id).length;
      const checkboxId = `astra-catalog-toggle-${tool.id}`;
      const checkbox = el("input", { id: checkboxId, type: "checkbox", checked: enabled });
      checkbox.addEventListener("change", () => setAppEnabled(tool.id, checkbox.checked));

      let launchControl;
      if (tool.lifecycle.launch === "window" && typeof shell.open === "function") {
        launchControl = el("button", {
          type: "button",
          textContent: "Open",
          disabled: !enabled,
        });
        launchControl.addEventListener("click", () => {
          const opened = shell.open(tool.id);
          if (opened) shell.focus?.(opened);
        });
      } else {
        launchControl = el("a", {
          className: "button",
          href: resolveAsset(tool.href),
          textContent: "Open page",
        });
        if (!enabled) {
          launchControl.setAttribute("aria-disabled", "true");
          launchControl.addEventListener("click", (e) => {
            e.preventDefault();
            notify(`${tool.name} is disabled in Bundled Apps.`, { kind: "warn" });
          });
        }
      }

      const tags = [
        tool.category.toUpperCase(),
        tool.lifecycle.launch === "window" ? "Window" : "Page",
        tool.instancePolicy === "multiple" ? "Multi-instance" : "Single-instance",
        runningCount ? `${runningCount} running` : null,
      ]
        .filter(Boolean)
        .join(" · ");

      return el(
        "li",
        { className: `astra-catalog-item${enabled ? "" : " is-disabled"}` },
        el("img", {
          className: "astra-catalog-icon",
          src: resolveAsset(tool.icon),
          alt: "",
          width: 28,
          height: 28,
        }),
        el(
          "div",
          { className: "astra-catalog-meta" },
          el("strong", { textContent: tool.name }),
          el("span", { textContent: tool.summary }),
          el("span", { className: "astra-catalog-tags", textContent: tags }),
        ),
        el(
          "div",
          { className: "astra-catalog-controls" },
          el("div", { className: "field-row" }, checkbox, el("label", { htmlFor: checkboxId, textContent: "Enabled" })),
          launchControl,
        ),
      );
    });

    if (!items.length) {
      catalogListEl.replaceChildren(
        el("li", { className: "astra-catalog-item", textContent: "No bundled apps match that filter." }),
      );
    } else {
      catalogListEl.replaceChildren(...items);
    }

    if (catalogStatusField) {
      const enabledCount = TOOLS.length - prefs.disabledApps.length;
      catalogStatusField.textContent = `${enabledCount} of ${TOOLS.length} bundled apps enabled · ${HOME_SERVICES.length} services on Home rack`;
    }
  }

  dialogs.catalog = createDialog({
    id: "astra-dialog-catalog",
    title: "Bundled Apps Catalog",
    onOpen: renderCatalogList,
    buildBody(body) {
      const categorySelect = el(
        "select",
        { id: "astra-catalog-category", ariaLabel: "Filter by category" },
        el("option", { value: "all", textContent: "All categories" }),
        el("option", { value: "math", textContent: "Math" }),
        el("option", { value: "cs", textContent: "CS" }),
        el("option", { value: "social", textContent: "Social" }),
      );
      const searchInput = el("input", {
        id: "astra-catalog-search",
        type: "search",
        placeholder: "Filter bundled apps",
        ariaLabel: "Filter bundled apps",
      });
      const enableAllBtn = el("button", { type: "button", textContent: "Enable all" });

      categorySelect.addEventListener("change", () => {
        catalogFilterCategory = categorySelect.value;
        renderCatalogList();
      });
      searchInput.addEventListener("input", () => {
        catalogSearchQuery = searchInput.value;
        renderCatalogList();
      });
      enableAllBtn.addEventListener("click", () => {
        if (!prefs.disabledApps.length) return;
        prefs = { ...prefs, disabledApps: [] };
        savePreferences(prefs, storage);
        broadcastPreferences();
        syncLauncherCatalogState();
        renderCatalogList();
        notify("Enabled all bundled apps.");
      });

      catalogListEl = el("ul", { className: "astra-catalog-list" });
      body.append(
        el(
          "p",
          {
            className: "astra-hint",
            textContent:
              "Disabling an app hides it from desktop folders and Start without closing already running windows.",
          },
        ),
        el("div", { className: "astra-catalog-toolbar" }, categorySelect, searchInput, enableAllBtn),
        catalogListEl,
      );
    },
    buildStatus(status) {
      catalogStatusField = el("p", { className: "status-bar-field" });
      status.append(catalogStatusField);
    },
  });

  /* ---------- 3. Task Manager Dialog ---------- */
  let tmBodyEl = null;
  let tmEmptyEl = null;
  let tmTableEl = null;
  let tmLiveStatus = null;
  let tmStatusField = null;

  function renderTaskManager() {
    if (!tmBodyEl || !tmEmptyEl || !tmTableEl) return;
    const apps = getApps();
    const active = getActiveApp();
    const now = Date.now();

    for (const w of apps) trackWindow(w);

    tmEmptyEl.hidden = apps.length > 0;
    tmTableEl.hidden = apps.length === 0;

    const rows = apps.map((appWin) => {
      const appId = appWin.dataset?.appId ?? "";
      const isJournal = appId === "journal";
      const title = getWindowTitle(appWin);
      const iconSrc = getWindowIcon(appWin);
      const meta = winTelemetry.get(appWin) ?? {
        openedAt: now,
        readyAt: null,
        loadMs: null,
        status: "loading",
        interactions: 0,
        lastActivityAt: null,
        edited: false,
      };

      const { stateLabel, activityText } = describeTask(appWin, active, meta, now);
      const workspace = getWindowWorkspace(appWin);
      const appTitleNode = el(
        "span",
        { className: "astra-tm-app" },
        iconSrc ? el("img", { src: iconSrc, alt: "", width: 16, height: 16 }) : "",
        el("span", { textContent: title }),
      );
      const appCell = el(
        "td",
        {},
        appTitleNode,
        " ",
        el("span", { className: "astra-badge astra-tm-workspace", textContent: `Desktop ${workspace}` }),
      );
      appCell.dataset.label = "App";
      if (!isJournal && (meta.edited || appWin.dataset?.dirty === "true" || appWin.dataset?.unsaved === "true")) {
        appCell.append(" ", el("span", { className: "astra-badge astra-badge-warn", textContent: "Unsaved edits" }));
      } else if (!isAppEnabled(appId) && VALID_APP_IDS.has(appId)) {
        appCell.append(" ", el("span", { className: "astra-badge", textContent: "Catalog off" }));
      }

      const statusCell = el("td", { textContent: stateLabel });
      statusCell.dataset.label = "Status";

      const elapsedCell = el("td", { textContent: formatElapsed(now - meta.openedAt) });
      elapsedCell.dataset.label = "Elapsed";

      const activityCell = el("td", { textContent: activityText });
      activityCell.dataset.label = "Activity";

      const systemCell = el("td", {
        textContent: "CPU/Mem: Unavailable",
        title: "Per-window CPU and memory metrics are unavailable in browser sandboxes",
      });
      systemCell.dataset.label = "System";

      const switchBtn = el("button", { type: "button", textContent: "Switch to" });
      switchBtn.addEventListener("click", () => {
        shell.focus?.(appWin);
        renderTaskManager();
      });

      const endBtn = el("button", { type: "button", textContent: "End task" });
      endBtn.addEventListener("click", async () => {
        if (typeof shell.close !== "function") return;
        endBtn.disabled = true;
        try {
          const closed = await shell.close(appWin);
          if (closed === false) {
            if (tmLiveStatus) {
              tmLiveStatus.textContent = `Kept ${title} open — close cancelled (unsaved work).`;
            }
            notify(`Kept ${title} open (unsaved work).`, { title: "Task Manager", kind: "warn" });
          } else {
            if (tmLiveStatus) tmLiveStatus.textContent = `Ended ${title}.`;
          }
        } finally {
          if (endBtn.isConnected) endBtn.disabled = false;
          renderTaskManager();
        }
      });

      const actionsCell = el("td", {}, el("div", { className: "astra-tm-actions" }, switchBtn, endBtn));
      actionsCell.dataset.label = "Actions";

      const tr = el("tr", {}, appCell, statusCell, elapsedCell, activityCell, systemCell, actionsCell);
      if (appWin.id) tr.dataset.winId = appWin.id;
      tr.dataset.workspace = String(workspace);
      return tr;
    });

    tmBodyEl.replaceChildren(...rows);
    if (tmStatusField) {
      const activeTitle = active ? getWindowTitle(active) : "None";
      tmStatusField.textContent = `${apps.length} running · Active: ${activeTitle} · CPU/Mem unavailable in browser`;
    }
  }

  function startTaskManagerTimer() {
    stopTaskManagerTimer();
    taskManagerTimer = setInterval(() => {
      if (!destroyed && dialogs.taskManager && !dialogs.taskManager.el.hidden) {
        renderTaskManager();
      }
    }, 1000);
  }

  function stopTaskManagerTimer() {
    if (taskManagerTimer) {
      clearInterval(taskManagerTimer);
      taskManagerTimer = null;
    }
  }

  dialogs.taskManager = createDialog({
    id: "astra-dialog-task-manager",
    title: "Task Manager",
    onOpen() {
      if (tmLiveStatus) tmLiveStatus.textContent = "";
      renderTaskManager();
      startTaskManagerTimer();
    },
    onClose: stopTaskManagerTimer,
    buildBody(body) {
      tmEmptyEl = el("p", { className: "empty-state", textContent: "No running app windows." });
      tmBodyEl = el("tbody");
      tmTableEl = el(
        "table",
        { className: "data-table astra-tm-table" },
        el("caption", {
          textContent:
            "Running instances and observed frame activity. Per-window CPU and memory are unavailable in browser sandboxes.",
        }),
        el(
          "thead",
          {},
          el(
            "tr",
            {},
            el("th", { scope: "col", textContent: "Application" }),
            el("th", { scope: "col", textContent: "Status" }),
            el("th", { scope: "col", textContent: "Elapsed" }),
            el("th", { scope: "col", textContent: "Activity" }),
            el("th", { scope: "col", textContent: "System" }),
            el("th", { scope: "col", textContent: "Actions" }),
          ),
        ),
        tmBodyEl,
      );
      tmLiveStatus = el("p", { className: "astra-hint", role: "status" });
      const refreshBtn = el("button", { type: "button", textContent: "Refresh" });
      refreshBtn.addEventListener("click", renderTaskManager);
      body.append(tmEmptyEl, tmTableEl, tmLiveStatus, el("div", { className: "astra-actions" }, refreshBtn));
    },
    buildStatus(status) {
      tmStatusField = el("p", { className: "status-bar-field" });
      status.append(tmStatusField);
    },
  });

  /* ---------- 4. Notifications History Dialog ---------- */
  let notifyListEl = null;
  let notifyStatusField = null;
  let notifyDialogToggle = null;

  function renderNotificationsList() {
    if (!notifyListEl) return;
    if (notifyDialogToggle) notifyDialogToggle.checked = prefs.notificationsEnabled;
    if (!notifications.length) {
      notifyListEl.replaceChildren(
        el("li", { className: "astra-notify-item", textContent: "No notifications in this session." }),
      );
    } else {
      notifyListEl.replaceChildren(
        ...notifications.map((item) =>
          el(
            "li",
            { className: `astra-notify-item${item.read ? "" : " is-unread"}` },
            el("span", {
              className: "astra-notify-meta",
              textContent: `${item.title} · ${formatClockTime(item.time)}`,
            }),
            el("span", { textContent: item.text }),
          ),
        ),
      );
    }
    if (notifyStatusField) {
      notifyStatusField.textContent = `${notifications.length} logged · ${unreadCount} unread`;
    }
  }

  function markAllNotificationsRead() {
    for (const item of notifications) item.read = true;
    unreadCount = 0;
    updateTrayBadge();
    renderNotificationsList();
  }

  dialogs.notifications = createDialog({
    id: "astra-dialog-notifications",
    title: "Notifications",
    onOpen() {
      markAllNotificationsRead();
    },
    buildBody(body) {
      const markReadBtn = el("button", { type: "button", textContent: "Mark all read" });
      const clearBtn = el("button", { type: "button", textContent: "Clear all" });
      notifyDialogToggle = el("input", {
        id: "astra-notify-popups-inline",
        type: "checkbox",
        checked: prefs.notificationsEnabled,
      });

      markReadBtn.addEventListener("click", markAllNotificationsRead);
      clearBtn.addEventListener("click", () => {
        notifications.length = 0;
        unreadCount = 0;
        for (const toast of [...toastRegion.children]) dismissToast(toast);
        updateTrayBadge();
        renderNotificationsList();
      });
      notifyDialogToggle.addEventListener("change", () => {
        prefs = { ...prefs, notificationsEnabled: notifyDialogToggle.checked };
        syncPreferencesUI();
        savePreferences(prefs, storage);
      });

      notifyListEl = el("ul", { className: "astra-notify-list" });
      body.append(
        el(
          "div",
          { className: "astra-actions" },
          markReadBtn,
          clearBtn,
          el(
            "div",
            { className: "field-row" },
            notifyDialogToggle,
            el("label", { htmlFor: "astra-notify-popups-inline", textContent: "Popup toasts" }),
          ),
        ),
        notifyListEl,
      );
    },
    buildStatus(status) {
      notifyStatusField = el("p", { className: "status-bar-field" });
      status.append(notifyStatusField);
    },
  });

  if (trayNotifyBtn) {
    trayNotifyBtn.addEventListener("click", () => {
      if (dialogs.notifications.el.hidden) dialogs.notifications.open(trayNotifyBtn);
      else dialogs.notifications.close();
    });
  }

  /* ---------- 5. Keyboard Shortcuts Dialog ---------- */
  dialogs.shortcuts = createDialog({
    id: "astra-dialog-shortcuts",
    title: "Keyboard Shortcuts",
    buildBody(body) {
      const list = el("dl", { className: "astra-shortcut-list" });
      for (const item of SHORTCUTS) {
        const kbd = el("kbd", { textContent: item.keys });
        list.append(el("dt", {}, kbd), el("dd", { textContent: item.label }));
      }
      body.append(
        el("p", {
          className: "astra-hint",
          textContent:
            "Shortcuts using Alt + Shift and F6 work both on the desktop and inside open app windows. Ctrl/Cmd + K and Ctrl/Cmd + L remain reserved for app shortcuts.",
        }),
        list,
      );
    },
    buildStatus(status) {
      status.append(el("p", { className: "status-bar-field", textContent: "Press Escape to close dialogs" }));
    },
  });

  /* ---------- 6. Optional Startup & Shutdown Sequences ---------- */
  function closeActiveSequence() {
    if (!activeSequence) return;
    const { backdrop, timer, opener } = activeSequence;
    if (timer) clearTimeout(timer);
    backdrop.remove();
    activeSequence = null;
    const returnTo = opener?.isConnected ? opener : doc.querySelector?.(".start-button");
    returnTo?.focus?.({ preventScroll: true });
  }

  function trapFocusInSequence(backdrop, e) {
    if (e.key !== "Tab") return;
    const focusable = getFocusableElements(backdrop, winGlobal);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && doc.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && doc.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function runStartupSequence({ manual = false } = {}) {
    if (!manual && !prefs.startupSequence) return;
    closeActiveSequence();
    const opener = doc.activeElement;
    const headingId = "astra-seq-startup-title";
    const skipBtn = el("button", { type: "button", textContent: "Skip" });
    const progress = el("progress", { className: "astra-sequence-progress", max: 100, value: 35 });
    const stepText = el("p", { role: "status", textContent: "Loading bundled app catalog…" });
    const backdrop = el(
      "div",
      { className: "astra-sequence-backdrop" },
      el(
        "section",
        { className: "window astra-sequence-window", role: "dialog", ariaModal: "true" },
        el("div", { className: "title-bar" }, el("h2", { className: "title-bar-text", id: headingId, textContent: "Starting Christopia 98" })),
        el(
          "div",
          { className: "window-body astra-sequence-body" },
          el("p", { textContent: "Astra Desktop · Glass-Blue 98" }),
          progress,
          stepText,
          el("div", { className: "astra-actions" }, skipBtn),
        ),
      ),
    );
    backdrop.firstElementChild.setAttribute("aria-labelledby", headingId);
    backdrop.addEventListener("keydown", (e) => trapFocusInSequence(backdrop, e));
    skipBtn.addEventListener("click", closeActiveSequence);

    doc.body?.append(backdrop);
    skipBtn.focus({ preventScroll: true });

    const reduce = prefs.reducedMotion || systemReduced;
    if (reduce) {
      progress.value = 100;
      stepText.textContent = `${TOOLS.length} bundled apps ready.`;
    }
    const timer = setTimeout(() => {
      if (activeSequence?.backdrop !== backdrop) return;
      progress.value = 100;
      stepText.textContent = "Desktop ready.";
      const finishTimer = setTimeout(() => {
        if (activeSequence?.backdrop === backdrop) closeActiveSequence();
      }, reduce ? 120 : 450);
      if (activeSequence) activeSequence.timer = finishTimer;
    }, reduce ? 150 : 750);

    activeSequence = { kind: "startup", backdrop, timer, opener };
  }

  function runShutdownSequence(trigger) {
    closeActiveSequence();
    const opener = trigger || doc.activeElement;
    const apps = getApps();
    const headingId = "astra-seq-shutdown-title";
    const confirmBtn = el("button", { type: "button", textContent: "Shut down" });
    const cancelBtn = el("button", { type: "button", textContent: "Cancel" });
    const statusText = el("p", {
      role: "status",
      textContent: apps.length
        ? `${apps.length} app window${apps.length === 1 ? "" : "s"} currently open. Unsaved edits will prompt before closing.`
        : "No open app windows.",
    });

    const bodyChildren = [
      el("p", { textContent: "Close open desktop windows and enter standby?" }),
      statusText,
    ];
    if (apps.length) {
      bodyChildren.push(
        el(
          "ul",
          { className: "astra-sequence-open-list" },
          ...apps.map((w) => el("li", { textContent: getWindowTitle(w) })),
        ),
      );
    }
    const actionRow = el("div", { className: "astra-actions" }, confirmBtn, cancelBtn);
    bodyChildren.push(actionRow);

    const body = el("div", { className: "window-body astra-sequence-body" }, ...bodyChildren);
    const titleEl = el("h2", { className: "title-bar-text", id: headingId, textContent: "Shut down Christopia" });
    const backdrop = el(
      "div",
      { className: "astra-sequence-backdrop" },
      el(
        "section",
        { className: "window astra-sequence-window", role: "dialog", ariaModal: "true" },
        el("div", { className: "title-bar" }, titleEl),
        body,
      ),
    );
    backdrop.firstElementChild.setAttribute("aria-labelledby", headingId);
    backdrop.addEventListener("keydown", (e) => trapFocusInSequence(backdrop, e));
    cancelBtn.addEventListener("click", closeActiveSequence);

    confirmBtn.addEventListener("click", async () => {
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;
      for (const appWin of getApps()) {
        if (typeof shell.close === "function") {
          const closed = await shell.close(appWin);
          if (closed === false) {
            closeActiveSequence();
            shell.focus?.(appWin);
            notify(`Shutdown cancelled — ${getWindowTitle(appWin)} kept open.`, {
              title: "Shutdown",
              kind: "warn",
            });
            return;
          }
        }
      }

      const showStandby = () => {
        titleEl.textContent = "Christopia Standby";
        const restartBtn = el("button", { type: "button", textContent: "Restart desktop" });
        restartBtn.addEventListener("click", () => {
          closeActiveSequence();
          if (prefs.startupSequence) runStartupSequence({ manual: true });
        });
        body.replaceChildren(
          el("p", { role: "status", textContent: "It is now safe to close or restart this desktop." }),
          el("div", { className: "astra-actions" }, restartBtn),
        );
        restartBtn.focus({ preventScroll: true });
      };

      const reduce = prefs.reducedMotion || systemReduced;
      if (prefs.shutdownSequence && !reduce) {
        titleEl.textContent = "Shutting down…";
        body.replaceChildren(
          el("p", { role: "status", textContent: "Saving preferences and closing session…" }),
          el("progress", { className: "astra-sequence-progress", max: 100, value: 70 }),
        );
        const timer = setTimeout(showStandby, 700);
        if (activeSequence) activeSequence.timer = timer;
      } else {
        showStandby();
      }
    });

    doc.body?.append(backdrop);
    confirmBtn.focus({ preventScroll: true });
    activeSequence = { kind: "shutdown", backdrop, timer: null, opener };
  }

  /* ---------- Start menu actions (do NOT duplicate Reset layout or Drive) ---------- */
  addStartControlItem("Desktop Preferences...", (btn) => dialogs.preferences.open(btn));
  addStartControlItem("Bundled Apps...", (btn) => dialogs.catalog.open(btn));
  addStartControlItem("Task Manager", (btn) => dialogs.taskManager.open(btn));
  addStartControlItem("Notifications", (btn) => dialogs.notifications.open(btn));
  addStartControlItem("Keyboard Shortcuts", (btn) => dialogs.shortcuts.open(btn));
  addStartControlItem("Shut down...", (btn) => runShutdownSequence(btn));

  /* ---------- Frame tracking & shortcut bridging ---------- */
  function attachFrameHandlers(appWin, frame) {
    if (!frame || destroyed || !windowCleanups.has(appWin)) return;
    let frameDoc = null;
    try {
      frameDoc = frame.contentDocument;
    } catch {
      return;
    }
    if (!frameDoc || observedDocs.has(frameDoc)) return;
    const entry = ensureWinCleanup(appWin);
    for (const unlisten of entry.docCleanups.splice(0)) unlisten();
    if (entry.frameDoc) observedDocs.delete(entry.frameDoc);
    observedDocs.add(frameDoc);
    entry.frameDoc = frameDoc;

    injectStylesheet(frameDoc);
    applyPreferencesToDoc(frameDoc, prefs, systemReduced);

    onWindowTarget(entry.docCleanups, frameDoc, "keydown", (e) => {
      const matched = matchShortcut(e, { inFrame: true });
      if (!matched) return;
      e.preventDefault();
      executeShortcut(matched);
    });

    // Privacy boundary: never inspect journal document content or form events.
    if (appWin.dataset?.appId !== "journal") {
      const noteActivity = (isEdit) => {
        const meta = winTelemetry.get(appWin);
        if (!meta) return;
        meta.interactions += 1;
        meta.lastActivityAt = Date.now();
        if (isEdit) meta.edited = true;
      };
      onWindowTarget(entry.docCleanups, frameDoc, "pointerdown", () => noteActivity(false), {
        capture: true,
        passive: true,
      });
      onWindowTarget(entry.docCleanups, frameDoc, "keydown", () => noteActivity(false), {
        capture: true,
        passive: true,
      });
      onWindowTarget(entry.docCleanups, frameDoc, "input", () => noteActivity(true), {
        capture: true,
        passive: true,
      });
      onWindowTarget(entry.docCleanups, frameDoc, "change", () => noteActivity(true), {
        capture: true,
        passive: true,
      });
    }
  }

  function trackWindow(appWin) {
    if (!appWin || destroyed || winTelemetry.has(appWin)) return;
    const openedAt = Date.now();
    const frame = appWin.querySelector?.("iframe.app-frame");
    let alreadyComplete = false;
    try {
      alreadyComplete = frame?.contentDocument?.readyState === "complete";
    } catch {
      alreadyComplete = false;
    }

    const meta = {
      openedAt,
      readyAt: alreadyComplete ? openedAt : null,
      loadMs: alreadyComplete ? 0 : null,
      status: alreadyComplete ? "ready" : "loading",
      interactions: 0,
      lastActivityAt: null,
      edited: false,
    };
    winTelemetry.set(appWin, meta);
    const entry = ensureWinCleanup(appWin);

    const markReady = () => {
      if (destroyed || !windowCleanups.has(appWin)) return;
      const current = winTelemetry.get(appWin);
      if (current && current.status === "loading") {
        current.readyAt = Date.now();
        current.loadMs = Math.max(0, current.readyAt - current.openedAt);
        current.status = "ready";
      }
      attachFrameHandlers(appWin, frame);
      if (!dialogs.taskManager.el.hidden) renderTaskManager();
    };

    if (appWin.ready && typeof appWin.ready.then === "function") {
      appWin.ready.then(markReady, () => {
        if (destroyed || !windowCleanups.has(appWin)) return;
        const current = winTelemetry.get(appWin);
        if (current) current.status = "error";
        if (!dialogs.taskManager.el.hidden) renderTaskManager();
      });
    } else if (alreadyComplete) {
      markReady();
    }

    if (frame && !observedFrames.has(frame)) {
      observedFrames.add(frame);
      entry.frame = frame;
      onWindowTarget(entry.frameCleanups, frame, "load", markReady);
    }
  }

  /* ---------- Shortcuts execution ---------- */
  function cycleWindow(step) {
    const apps = getWorkspaceApps();
    if (!apps.length) {
      notify("No open app windows to focus.");
      return;
    }
    const active = getActiveApp();
    const idx = apps.indexOf(active);
    const nextIdx =
      idx === -1
        ? step > 0
          ? 0
          : apps.length - 1
        : (idx + step + apps.length) % apps.length;
    shell.focus?.(apps[nextIdx]);
  }

  async function executeShortcut(matched) {
    if (!matched) return;
    switch (matched.action) {
      case "dismiss":
        if (activeSequence) closeActiveSequence();
        else if (activeDialog && !activeDialog.el.hidden) activeDialog.close();
        else {
          const openDialog = [...allDialogs].reverse().find((d) => !d.el.hidden);
          if (openDialog) openDialog.close();
        }
        break;
      case "next-window":
        cycleWindow(1);
        break;
      case "prev-window":
        cycleWindow(-1);
        break;
      case "focus-window-n": {
        const apps = getWorkspaceApps();
        const target = apps[matched.index];
        if (target) shell.focus?.(target);
        else notify(`No open app window at position ${matched.index + 1}.`);
        break;
      }
      case "pin-window": {
        const active = getActiveApp();
        if (!active) {
          notify("No active app window to pin.");
          return;
        }
        if (typeof shell.pin === "function") {
          const pinned = shell.pin(active);
          const title = getWindowTitle(active);
          notify(pinned ? `Pinned ${title} on top.` : `Unpinned ${title}.`);
        }
        break;
      }
      case "tile-windows": {
        const count = shell.tileWindows?.(shell.workspace?.(), "grid") ?? 0;
        if (!count) notify("No visible windows to tile on this desktop.");
        break;
      }
      case "cascade-windows": {
        const count = shell.cascadeWindows?.(shell.workspace?.()) ?? 0;
        if (!count) notify("No visible windows to cascade on this desktop.");
        break;
      }
      case "restore-minimized": {
        const count = shell.restoreAllMinimized?.(shell.workspace?.()) ?? 0;
        if (!count) notify("No minimized windows on this desktop.");
        break;
      }
      case "close-window": {
        const active = getActiveApp();
        if (!active) {
          notify("No active app window to close.");
          return;
        }
        if (typeof shell.close === "function") await shell.close(active);
        break;
      }
      case "start-menu":
        toggleStartMenu();
        break;
      case "preferences":
        dialogs.preferences.open(doc.activeElement);
        break;
      case "task-manager":
        dialogs.taskManager.open(doc.activeElement);
        break;
      case "catalog":
        dialogs.catalog.open(doc.activeElement);
        break;
      case "notifications":
        dialogs.notifications.open(doc.activeElement);
        break;
      case "commands": {
        if (!activeDialog && !activeSequence) {
          const btn = doc.getElementById("workspace-commands");
          if (btn) {
            const opener = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : btn;
            btn.__astraReturnFocus = opener;
            btn.click();
          }
        }
        break;
      }
      case "shortcuts":
        dialogs.shortcuts.open(doc.activeElement);
        break;
    }
  }

  on(doc, "keydown", (e) => {
    if (doc.querySelector?.(".command-palette[open]")) return;
    const matched = matchShortcut(e, { inFrame: false });
    if (!matched) return;
    if (matched.action === "dismiss") {
      const hasOpenDialog = Boolean(activeSequence || allDialogs.some((d) => !d.el.hidden));
      if (!hasOpenDialog) return; // let script.js handle Start menu Escape + focus restoration
    }
    e.preventDefault();
    executeShortcut(matched);
  });

  /* ---------- Disabled app launch guard & shell attachment ---------- */
  if (typeof shell.open === "function") {
    const baseOpen = shell.open.bind(shell);
    shell.open = (appId, ...rest) => {
      if (!isAppEnabled(appId)) {
        const tool = TOOLS.find((t) => t.id === appId);
        notify(`${tool ? tool.name : appId} is disabled in Bundled Apps.`, { kind: "warn" });
        return null;
      }
      return baseOpen(appId, ...rest);
    };
  }

  // Capture on window fires before document capture listeners (desktop.js) so disabled launchers never open.
  on(
    winGlobal,
    "click",
    (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const link = e.target?.closest?.(
        "#desktop a[data-app-id], #start-menu a[data-app-id], .taskbar .quick-launch a[data-app-id]",
      );
      if (!link) return;
      const appId = link.dataset.appId;
      if (isAppEnabled(appId)) return;
      e.preventDefault();
      e.stopPropagation();
      const tool = TOOLS.find((t) => t.id === appId);
      notify(`${tool ? tool.name : appId} is disabled in Bundled Apps.`, { kind: "warn" });
    },
    true,
  );

  on(doc, "astra:open", (e) => {
    const appWin = e?.detail?.win ?? e?.detail;
    if (appWin) trackWindow(appWin);
    if (!dialogs.taskManager.el.hidden) renderTaskManager();
    if (!dialogs.catalog.el.hidden) renderCatalogList();
  });

  on(doc, "astra:change", () => {
    pruneClosedWindows();
    for (const appWin of getApps()) trackWindow(appWin);
    if (!dialogs.taskManager.el.hidden) renderTaskManager();
    if (!dialogs.catalog.el.hidden) renderCatalogList();
  });

  let desktopObserver = null;
  const desktopEl = doc.getElementById?.("desktop");
  if (desktopEl && typeof MutationObserver === "function") {
    desktopObserver = new MutationObserver(() => pruneClosedWindows());
    desktopObserver.observe(desktopEl, { childList: true });
  }

  if (winGlobal) {
    on(winGlobal, "resize", () => {
      for (const d of allDialogs) {
        if (!d.el.hidden && prefersFinePointer(winGlobal)) clampDialogPosition(d.el);
      }
    });
    const motionMedia = winGlobal.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (motionMedia?.addEventListener) {
      on(motionMedia, "change", (e) => {
        systemReduced = Boolean(e.matches);
        applyAllPreferences();
        if (!dialogs.preferences.el.hidden) syncPreferencesUI();
      });
    }
  }

  for (const appWin of getApps()) trackWindow(appWin);
  syncLauncherCatalogState();
  updateTrayBadge();

  shell.enabled = (appId, nextEnabled) =>
    typeof nextEnabled === "boolean" ? setAppEnabled(appId, nextEnabled) : isAppEnabled(appId);
  shell.notify = notify;
  shell.addUtility = addUtility;
  shell.toggleQuickLaunch = toggleQuickLaunch;
  shell.isQuickLaunchPinned = isQuickLaunchPinned;

  if (prefs.startupSequence) {
    runStartupSequence({ manual: false });
  }

  const controller = {
    openPreferences: () => dialogs.preferences.open(doc.activeElement),
    openCatalog: () => dialogs.catalog.open(doc.activeElement),
    openTaskManager: () => dialogs.taskManager.open(doc.activeElement),
    openNotifications: () => dialogs.notifications.open(doc.activeElement),
    openShortcuts: () => dialogs.shortcuts.open(doc.activeElement),
    runStartupSequence: () => runStartupSequence({ manual: true }),
    runShutdownSequence: () => runShutdownSequence(doc.activeElement),
    getPreferences: () => ({
      ...prefs,
      disabledApps: [...(prefs.disabledApps ?? [])],
      quickLaunchApps: [...(prefs.quickLaunchApps ?? [])],
    }),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopTaskManagerTimer();
      closeActiveSequence();
      desktopObserver?.disconnect();
      desktopObserver = null;
      for (const appWin of [...windowCleanups.keys()]) untrackWindow(appWin);
      for (const toast of [...toastRegion.children]) dismissToast(toast);
      for (const unlisten of cleanupListeners) unlisten();
      cleanupListeners.length = 0;
      controlsLayer.remove();
      toastRegion.remove();
      trayNotifyBtn?.remove();
      controlsStartSection?.remove();
      utilitiesSeparator?.remove();
      utilitiesContainer?.remove();
      doc.querySelector?.(".astra-start-divider")?.remove();
      installedDocuments.delete(doc);
    },
  };

  installedDocuments.set(doc, controller);
  return controller;
}
