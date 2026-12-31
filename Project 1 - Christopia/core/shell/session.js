// Versioned, recoverable layout persistence and session restoration for the Astra desktop.
// Preserves desktop.js folder positions (christopia:desktop), controls.js theme state,
// Drive/social/vault data, and future-version snapshots while keeping Journal locked on reload.
import { TOOLS } from "../../shared/contracts/tools.js";
import { isPlainObject } from "../../shared/utilities/guards.js";

export const SESSION_KEY = "christopia:session";
export const SESSION_VERSION = 1;

const VALID_MODES = new Set([
  "normal",
  "maximized",
  "left",
  "right",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
]);
const SNAP_MODES = new Set([
  "left",
  "right",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
]);
const MIN_WORKSPACE = 1;
const MAX_WORKSPACE = 4;
const DEFAULT_WORKSPACE = 1;
const MAX_FILE_ID_LENGTH = 256;
const MAX_SESSION_WINDOWS = 32;
const TRANSIENT_LOAD_FAIL_SYM = Symbol.for("christopia.transientLoadFailure");
const UNKNOWN_STORAGE = Symbol("unknown-storage");
const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.id, tool]));
const SOCIAL_APPS = new Set(
  TOOLS.filter((tool) => tool.category === "social").map((tool) => tool.id),
);

const installedShells = new WeakMap();
const documentControllers = new WeakMap();

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

function finiteOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseNumericWorkspace(value) {
  return Number.isInteger(value) && value >= MIN_WORKSPACE && value <= MAX_WORKSPACE
    ? value
    : null;
}

function parseDatasetWorkspace(value) {
  if (typeof value === "number") return parseNumericWorkspace(value);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^[1-4]$/.test(trimmed)) return Number(trimmed);
  }
  return null;
}

function parsePx(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^-?\d+(?:\.\d+)?px$/.test(trimmed)) return null;
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) ? num : null;
}

function parseVersion(value) {
  if (value === Infinity) return Infinity;
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value === "string") {
    const match = value.trim().match(/^v?(\d+(?:\.\d+)?)((?:\.\d+)*)$/i);
    if (!match) return null;
    const base = Number(match[1]);
    if (!Number.isFinite(base)) return null;
    const hasNonZeroSub = match[2] && /[1-9]/.test(match[2]);
    if (hasNonZeroSub && base >= SESSION_VERSION) {
      return base + Number.EPSILON;
    }
    return base;
  }
  return null;
}

export function isSocialApp(appId) {
  return SOCIAL_APPS.has(appId);
}

function sanitizeFileId(value, appId) {
  if (isSocialApp(appId)) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_FILE_ID_LENGTH) return null;
  return trimmed;
}

function readStorageState(key) {
  try {
    const storage = globalThis.localStorage;
    if (!storage || typeof storage.getItem !== "function") {
      return { ok: false, value: null };
    }
    return { ok: true, value: storage.getItem(key) ?? null };
  } catch {
    return { ok: false, value: null };
  }
}

function writeStorage(key, value) {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function isWideDesktop(desktop, winGlobal) {
  if (desktop?.classList?.contains?.("is-draggable")) return true;
  if (typeof winGlobal?.matchMedia === "function") {
    return Boolean(winGlobal.matchMedia("(min-width: 900px) and (pointer: fine)")?.matches);
  }
  return true;
}

export function getViewportBounds(doc = globalThis.document, winGlobal = globalThis.window) {
  const desktop = doc?.getElementById?.("desktop") ?? null;
  const innerW =
    Number.isFinite(winGlobal?.innerWidth) && winGlobal.innerWidth > 0
      ? winGlobal.innerWidth
      : 1280;
  const innerH =
    Number.isFinite(winGlobal?.innerHeight) && winGlobal.innerHeight > 0
      ? winGlobal.innerHeight
      : 800;

  const desktopW =
    desktop && Number.isFinite(desktop.clientWidth) && desktop.clientWidth > 0
      ? desktop.clientWidth
      : innerW;
  const width = Math.max(1, Math.min(innerW, desktopW));

  let topOffset = 0;
  if (desktop && typeof desktop.getBoundingClientRect === "function") {
    const rect = desktop.getBoundingClientRect();
    if (rect && Number.isFinite(rect.top) && rect.top > 0) {
      topOffset = rect.top + (Number.isFinite(winGlobal?.scrollY) ? winGlobal.scrollY : 0);
    }
  }
  const taskbar = doc?.querySelector?.(".taskbar");
  const taskbarH =
    taskbar && Number.isFinite(taskbar.offsetHeight) && taskbar.offsetHeight > 0
      ? taskbar.offsetHeight
      : 0;
  const height = Math.max(1, innerH - topOffset - taskbarH);
  return { width, height, desktop, wide: isWideDesktop(desktop, winGlobal) };
}

/** Clamp saved or default window geometry so the restored window fits inside the current viewport. */
export function clampWindowBounds(bounds, tool, viewport) {
  const size = tool?.size ?? {
    minWidth: 320,
    minHeight: 280,
    width: 600,
    height: 480,
    maxWidth: 1200,
    maxHeight: 960,
  };
  const maxW = Math.max(1, viewport.width);
  const maxH = Math.max(1, viewport.height);
  const minW = Math.min(size.minWidth, maxW);
  const minH = Math.min(size.minHeight, maxH);
  const capW = Math.min(size.maxWidth, maxW);
  const capH = Math.min(size.maxHeight, maxH);

  const width = clamp(finiteOrNull(bounds?.width) ?? size.width, minW, capW);
  const height = clamp(finiteOrNull(bounds?.height) ?? size.height, minH, capH);
  const x = clamp(finiteOrNull(bounds?.x) ?? 0, 0, Math.max(0, maxW - width));
  const y = clamp(finiteOrNull(bounds?.y) ?? 0, 0, Math.max(0, maxH - height));
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

function normalizeWindowEntry(item, seenSingle) {
  if (!isPlainObject(item)) return { entry: null, repaired: true };

  const rawAppId = item.appId ?? item.app ?? item.toolId ?? item.id;
  if (typeof rawAppId !== "string" || !TOOL_MAP.has(rawAppId)) {
    return { entry: null, repaired: true };
  }

  const tool = TOOL_MAP.get(rawAppId);
  if (tool.instancePolicy === "single") {
    if (seenSingle.has(rawAppId)) return { entry: null, repaired: true };
    seenSingle.add(rawAppId);
  }

  let repaired = false;

  const rawMode =
    item.mode ??
    (item.maximized === true
      ? "maximized"
      : item.snap ??
        (VALID_MODES.has(item.state) && item.state !== "normal" ? item.state : "normal"));
  const mode = VALID_MODES.has(rawMode) ? rawMode : "normal";
  if (rawMode !== undefined && !VALID_MODES.has(rawMode)) repaired = true;

  let workspace;
  if (item.workspace !== undefined) {
    const parsedWs = parseNumericWorkspace(item.workspace);
    if (parsedWs !== null) {
      workspace = parsedWs;
    } else {
      repaired = true;
    }
  }

  const minimized = Boolean(item.minimized ?? item.hidden ?? item.state === "minimized");

  const readDim = (rawVal, positiveOnly = false) => {
    if (rawVal === undefined || rawVal === null) return null;
    const num = finiteOrNull(rawVal);
    if (num === null || (positiveOnly && num <= 0)) {
      repaired = true;
      return null;
    }
    return num;
  };

  const x = readDim(item.x ?? item.left);
  const y = readDim(item.y ?? item.top);
  const width = readDim(item.width ?? item.w, true);
  const height = readDim(item.height ?? item.h, true);
  const hasExplicitPos = x !== null || y !== null;
  const moved = item.moved !== undefined ? Boolean(item.moved) : hasExplicitPos;

  const rawFileId = item.fileId ?? item.docId ?? item.documentId;
  const fileId = sanitizeFileId(rawFileId, rawAppId);
  if (rawFileId !== undefined && rawFileId !== null && rawFileId !== "" && !fileId) {
    repaired = true;
  }

  if (item.pinned !== undefined && typeof item.pinned !== "boolean") {
    repaired = true;
  }

  // Only allowlisted layout fields survive; secrets, content, and social file refs are dropped.
  const entry = { appId: rawAppId, mode, minimized, moved };
  if (item.pinned === true) entry.pinned = true;
  if (workspace !== undefined) entry.workspace = workspace;
  if (x !== null) entry.x = x;
  if (y !== null) entry.y = y;
  if (width !== null) entry.width = width;
  if (height !== null) entry.height = height;
  if (fileId) entry.fileId = fileId;

  return { entry, repaired };
}

function resolveActiveIndex(parsed, rawWindows, indexMap, cleanWindows) {
  if (Array.isArray(parsed)) {
    const flagged = rawWindows.findIndex((item) => isPlainObject(item) && item.active === true);
    return { index: flagged >= 0 ? (indexMap.get(flagged) ?? null) : null, valid: true };
  }
  if (parsed.activeIndex === null) return { index: null, valid: true };
  if (Number.isInteger(parsed.activeIndex)) {
    return {
      index: indexMap.get(parsed.activeIndex) ?? null,
      valid: indexMap.has(parsed.activeIndex),
    };
  }
  if (typeof parsed.activeId === "string" && parsed.activeId) {
    const matched = rawWindows.findIndex(
      (item) =>
        isPlainObject(item) && (item.instanceId === parsed.activeId || item.id === parsed.activeId),
    );
    const valid = matched >= 0 && indexMap.has(matched);
    return { index: valid ? indexMap.get(matched) : null, valid };
  }
  const flagged = rawWindows.findIndex((item) => isPlainObject(item) && item.active === true);
  if (flagged >= 0) {
    const valid = indexMap.has(flagged);
    return { index: valid ? indexMap.get(flagged) : null, valid };
  }
  if (parsed.activeIndex !== undefined) return { index: null, valid: false };
  return { index: cleanWindows.length ? cleanWindows.length - 1 : null, valid: true };
}

/** Parse, migrate, validate, and recover a stored session snapshot without throwing. */
export function parseSessionSnapshot(rawText) {
  if (rawText === null || rawText === undefined) {
    return { status: "empty", version: null, migrated: false, snapshot: null, warnings: [] };
  }
  if (typeof rawText !== "string" || !rawText.trim()) {
    return {
      status: "corrupt",
      version: null,
      migrated: false,
      snapshot: null,
      warnings: ["Saved layout was damaged and could not be restored."],
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      status: "corrupt",
      version: null,
      migrated: false,
      snapshot: null,
      warnings: ["Saved layout was damaged and could not be restored."],
    };
  }

  if (!Array.isArray(parsed) && !isPlainObject(parsed)) {
    return {
      status: "corrupt",
      version: null,
      migrated: false,
      snapshot: null,
      warnings: ["Saved layout was damaged and could not be restored."],
    };
  }

  let version = 0;
  let repaired = false;
  let migrated = false;

  if (!Array.isArray(parsed)) {
    if (parsed.version !== undefined && parsed.version !== null) {
      const parsedVersion = parseVersion(parsed.version);
      if (parsedVersion === null) {
        repaired = true;
      } else {
        if (parsedVersion > SESSION_VERSION) {
          return {
            status: "future",
            version: parsedVersion,
            migrated: false,
            snapshot: null,
            warnings: [
              "Saved session uses a newer version of Christopia and was preserved unchanged.",
            ],
          };
        }
        version = parsedVersion;
        if (parsedVersion < SESSION_VERSION) migrated = true;
      }
    } else {
      migrated = true;
    }
  } else {
    migrated = true;
  }

  const rawWindows = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.windows)
      ? parsed.windows
      : Array.isArray(parsed.apps)
        ? parsed.apps
        : null;

  if (!rawWindows) {
    return {
      status: "corrupt",
      version,
      migrated: false,
      snapshot: null,
      warnings: ["Saved layout was damaged and could not be restored."],
    };
  }
  if (!Array.isArray(parsed) && !Array.isArray(parsed.windows) && Array.isArray(parsed.apps)) {
    migrated = true;
  }

  let snapshotWorkspace;
  if (!Array.isArray(parsed) && parsed.workspace !== undefined) {
    const parsedWs = parseNumericWorkspace(parsed.workspace);
    if (parsedWs !== null) {
      snapshotWorkspace = parsedWs;
    } else {
      repaired = true;
    }
  }

  const seenSingle = new Set();
  const cleanWindows = [];
  const indexMap = new Map();

  for (let i = 0; i < rawWindows.length; i++) {
    if (cleanWindows.length >= MAX_SESSION_WINDOWS) {
      repaired = true;
      break;
    }
    const result = normalizeWindowEntry(rawWindows[i], seenSingle);
    if (result.repaired) repaired = true;
    if (!result.entry) continue;
    indexMap.set(i, cleanWindows.length);
    cleanWindows.push(result.entry);
  }

  const resolved = resolveActiveIndex(parsed, rawWindows, indexMap, cleanWindows);
  let activeIndex = resolved.index;
  if (!resolved.valid) repaired = true;
  if (
    activeIndex === null &&
    cleanWindows.length > 0 &&
    (Array.isArray(parsed) || parsed.activeIndex !== null)
  ) {
    const targetWs = snapshotWorkspace ?? DEFAULT_WORKSPACE;
    const visibleOnWorkspace = cleanWindows.findLastIndex(
      (entry) => !entry.minimized && (entry.workspace ?? DEFAULT_WORKSPACE) === targetWs,
    );
    if (visibleOnWorkspace >= 0) {
      activeIndex = visibleOnWorkspace;
    } else if (snapshotWorkspace === undefined) {
      const visibleFallback = cleanWindows.findLastIndex((entry) => !entry.minimized);
      activeIndex = visibleFallback >= 0 ? visibleFallback : null;
    }
  }

  const warnings = repaired
    ? ["Some damaged session data was repaired or skipped during restore."]
    : [];

  const snapshot = { version: SESSION_VERSION, activeIndex, windows: cleanWindows };
  if (snapshotWorkspace !== undefined) snapshot.workspace = snapshotWorkspace;

  return {
    status: repaired ? "repaired" : "ok",
    version,
    migrated,
    snapshot,
    warnings,
  };
}

function readLiveNormalBounds(win, lastNormalBounds) {
  const mode = VALID_MODES.has(win?.dataset?.mode) ? win.dataset.mode : "normal";
  const hidden = Boolean(win?.hidden) || win?.dataset?.workspaceInactive === "true";
  const style = win?.style;

  if (!hidden && mode === "normal") {
    const x =
      parsePx(style?.left) ??
      (Number.isFinite(win?.offsetLeft) && (win.offsetWidth > 0 || style?.left !== undefined)
        ? win.offsetLeft
        : null);
    const y =
      parsePx(style?.top) ??
      (Number.isFinite(win?.offsetTop) && (win.offsetHeight > 0 || style?.top !== undefined)
        ? win.offsetTop
        : null);
    const styleW =
      parsePx(style?.width) ?? parsePx(style?.getPropertyValue?.("--app-width"));
    const styleH =
      parsePx(style?.height) ?? parsePx(style?.getPropertyValue?.("--app-height"));
    const width =
      styleW ??
      (Number.isFinite(win?.offsetWidth) && win.offsetWidth > 0 ? win.offsetWidth : null);
    const height =
      styleH ??
      (Number.isFinite(win?.offsetHeight) && win.offsetHeight > 0 ? win.offsetHeight : null);

    const hasInlineSize = parsePx(style?.width) !== null || parsePx(style?.height) !== null;
    const moved = Boolean(win?.dataset?.moved && win.dataset.moved !== "false");
    const bounds = { x, y, width, height, hasInlineSize, moved };
    if (x !== null || y !== null || width !== null || height !== null) {
      lastNormalBounds.set(win, bounds);
    }
    return bounds;
  }

  const cached = lastNormalBounds.get(win);
  if (cached) return cached;

  if (mode === "normal") {
    const x = parsePx(style?.left);
    const y = parsePx(style?.top);
    const width = parsePx(style?.width) ?? parsePx(style?.getPropertyValue?.("--app-width"));
    const height = parsePx(style?.height) ?? parsePx(style?.getPropertyValue?.("--app-height"));
    const hasInlineSize = parsePx(style?.width) !== null || parsePx(style?.height) !== null;
    return { x, y, width, height, hasInlineSize, moved: Boolean(win?.dataset?.moved && win.dataset.moved !== "false") };
  }

  return null;
}

/** Build a sanitized v1 layout snapshot from the shell's current window list. */
export function serializeSessionSnapshot(
  shell,
  {
    lastNormalBounds = new WeakMap(),
    pendingFileIds = new WeakMap(),
    retainedFileIds = new WeakMap(),
    pendingRestoreMeta = new WeakMap(),
    clearPositions = false,
  } = {},
) {
  const rawApps = [...(shell?.apps?.() ?? [])];
  const ordered = rawApps
    .map((win, index) => ({
      win,
      index,
      z: Number.parseFloat(win?.style?.zIndex) || 0,
    }))
    .sort((a, b) => a.z - b.z || a.index - b.index)
    .map((item) => item.win);

  const activeWin = shell?.active?.() ?? null;
  const windows = [];
  let activeIndex = null;

  for (const win of ordered) {
    const appId = win?.dataset?.appId;
    if (typeof appId !== "string" || !TOOL_MAP.has(appId)) continue;

    const pending = pendingRestoreMeta.get(win);
    const rawMode = pending?.mode ?? win?.dataset?.mode;
    const mode = clearPositions ? "normal" : VALID_MODES.has(rawMode) ? rawMode : "normal";
    const minimized = Boolean(pending ? pending.minimized : win?.hidden);
    const moved = clearPositions
      ? false
      : Boolean(win?.dataset?.moved && win.dataset.moved !== "false");

    const entry = { appId, mode, minimized, moved };
    const pinned = pending?.pinned === true || win?.dataset?.pinned === "true";
    if (pinned) entry.pinned = true;
    const winWorkspace =
      parseDatasetWorkspace(win?.dataset?.workspace) ?? pending?.workspace ?? null;
    if (winWorkspace !== null) entry.workspace = winWorkspace;

    if (!clearPositions) {
      const bounds = readLiveNormalBounds(win, lastNormalBounds);
      if (bounds) {
        if (moved && bounds.x !== null) entry.x = Math.round(bounds.x);
        if (moved && bounds.y !== null) entry.y = Math.round(bounds.y);
        if ((moved || bounds.hasInlineSize) && bounds.width !== null && bounds.width > 0) {
          entry.width = Math.round(bounds.width);
        }
        if ((moved || bounds.hasInlineSize) && bounds.height !== null && bounds.height > 0) {
          entry.height = Math.round(bounds.height);
        }
      }
    }

    const rawFileId =
      win?.dataset?.fileId || pendingFileIds.get(win) || retainedFileIds.get(win) || "";
    const fileId = sanitizeFileId(rawFileId, appId);
    if (fileId) entry.fileId = fileId;

    if (win === activeWin) activeIndex = windows.length;
    windows.push(entry);
  }

  const snapshot = { version: SESSION_VERSION, activeIndex, windows };
  const currentWorkspace =
    typeof shell?.workspace === "function" ? parseNumericWorkspace(shell.workspace()) : null;
  if (currentWorkspace !== null) snapshot.workspace = currentWorkspace;
  return snapshot;
}

function applyRestoredBounds(win, entry, viewport, lastNormalBounds, inlineSizedWindows) {
  const tool = TOOL_MAP.get(entry.appId);
  const hasSavedCoords = entry.x !== undefined || entry.y !== undefined;
  const hasSavedSize = entry.width !== undefined || entry.height !== undefined;
  const shouldPosition = entry.moved || hasSavedCoords;
  const clamped = clampWindowBounds(entry, tool, viewport);

  if (shouldPosition) {
    win.dataset.moved = "true";
    if (win.style) {
      win.style.left = `${clamped.x}px`;
      win.style.top = `${clamped.y}px`;
    }
  }

  if ((shouldPosition || hasSavedSize) && win.style) {
    win.style.setProperty?.("--app-width", `${clamped.width}px`);
    win.style.setProperty?.("--app-height", `${clamped.height}px`);
    if (viewport.wide) {
      win.style.width = `${clamped.width}px`;
      win.style.height = `${clamped.height}px`;
      inlineSizedWindows?.add(win);
    }
  }

  lastNormalBounds.set(win, {
    x: shouldPosition ? clamped.x : null,
    y: shouldPosition ? clamped.y : null,
    width: shouldPosition || hasSavedSize ? clamped.width : null,
    height: shouldPosition || hasSavedSize ? clamped.height : null,
    hasInlineSize: Boolean((shouldPosition || hasSavedSize) && viewport.wide),
    moved: shouldPosition,
  });
}

async function enforceJournalLocked(win) {
  if (!win || win.dataset?.appId !== "journal") return;
  if (win.dataset) {
    delete win.dataset.fileId;
    delete win.dataset.unlocked;
  }
  const frame = win.querySelector?.("iframe.app-frame") ?? win.querySelector?.("iframe");
  let frameWin = null;
  let frameDoc = null;
  try {
    frameWin = frame?.contentWindow ?? null;
    frameDoc = frame?.contentDocument ?? null;
  } catch {
    /* ignore inaccessible frame */
  }
  if (typeof frameWin?.christopiaSuspend === "function") {
    try {
      await frameWin.christopiaSuspend();
    } catch {
      /* ignore suspend errors */
    }
  }
  if (typeof win.christopiaSuspend === "function") {
    try {
      await win.christopiaSuspend();
    } catch {
      /* ignore suspend errors */
    }
  }
  if (typeof win.lock === "function") {
    try {
      await win.lock();
    } catch {
      /* ignore mock lock errors */
    }
  }
  const appEl = frameDoc?.getElementById?.("journal-app");
  if (appEl && !appEl.hidden) {
    frameDoc.getElementById?.("lock-now")?.click?.();
  }
}

/**
 * Install versioned layout persistence and auto-restore onto the desktop shell.
 * Called once after controls and files are installed.
 */
export async function installSession(shell) {
  if (!shell || typeof shell.apps !== "function") {
    throw new TypeError("installSession requires a shell with apps()");
  }
  if (installedShells.has(shell)) return installedShells.get(shell);

  const doc = globalThis.document;
  const winGlobal = globalThis.window;

  if (doc && documentControllers.has(doc)) {
    documentControllers.get(doc).abort();
  }
  const controller = new AbortController();
  if (doc) documentControllers.set(doc, controller);

  const lastNormalBounds = new WeakMap();
  const pendingFileIds = new WeakMap();
  const retainedFileIds = new WeakMap();
  const pendingRestoreMeta = new WeakMap();
  const inlineSizedWindows = new WeakSet();

  const initialStorage = readStorageState(SESSION_KEY);
  let lastKnownRaw = initialStorage.ok ? initialStorage.value : UNKNOWN_STORAGE;
  const parsed = parseSessionSnapshot(initialStorage.ok ? initialStorage.value : null);

  let futureVersionProtected = parsed.status === "future";
  let staleSession = false;
  let staleNotified = false;
  let hasSessionActivity = false;
  let internalDepth = 0;
  let restoring = false;
  let dirtyDuringRestore = false;
  let storageErrorNotified = false;

  const asInternal = async (fn) => {
    internalDepth++;
    try {
      return await fn();
    } finally {
      internalDepth--;
    }
  };

  const notify = (text) => {
    try {
      shell.notify?.(text);
    } catch {
      /* ignore notification failures */
    }
  };

  const persistSnapshot = (options = {}) => {
    const { quietStale = false, ...serializeOpts } = options;
    if (futureVersionProtected || staleSession) return false;

    const currentState = readStorageState(SESSION_KEY);
    if (!currentState.ok) {
      if (!storageErrorNotified) {
        storageErrorNotified = true;
        notify("Layout could not be saved (browser storage unavailable or full).");
      }
      return false;
    }

    if (parseSessionSnapshot(currentState.value).status === "future") {
      futureVersionProtected = true;
      return false;
    }

    if (
      (lastKnownRaw === UNKNOWN_STORAGE && currentState.value !== null) ||
      (lastKnownRaw !== UNKNOWN_STORAGE && currentState.value !== lastKnownRaw)
    ) {
      staleSession = true;
      if (!staleNotified && !quietStale) {
        staleNotified = true;
        notify("Saved session was updated in another tab; keeping the newer layout.");
      }
      return false;
    }

    const snapshot = serializeSessionSnapshot(shell, {
      lastNormalBounds,
      pendingFileIds,
      retainedFileIds,
      pendingRestoreMeta,
      ...serializeOpts,
    });
    const serialized = JSON.stringify(snapshot);
    const ok = writeStorage(SESSION_KEY, serialized);
    if (!ok && !storageErrorNotified) {
      storageErrorNotified = true;
      notify("Layout could not be saved (browser storage unavailable or full).");
    } else if (ok) {
      storageErrorNotified = false;
      lastKnownRaw = serialized;
    }
    return ok;
  };

  const handleResetLayout = async () => {
    await asInternal(() => shell.resetLayout?.());
    for (const win of shell.apps() ?? []) {
      lastNormalBounds.delete(win);
      pendingRestoreMeta.delete(win);
    }
    if (futureVersionProtected || staleSession) {
      notify("Layout reset for this session; newer saved session data was preserved.");
      return;
    }
    hasSessionActivity = true;
    const saved = persistSnapshot({ clearPositions: true, quietStale: true });
    if (!saved && (futureVersionProtected || staleSession)) {
      notify("Layout reset for this session; newer saved session data was preserved.");
      return;
    }
    notify("Layout reset. Saved documents and data were kept.");
  };

  if (typeof shell.addUtility === "function") {
    shell.addUtility("Reset layout", handleResetLayout);
  }

  const onChange = (event) => {
    const detail = event?.detail;
    const changedWin = detail?.win;
    if (changedWin && (detail.fileId || detail.clearedFile)) {
      retainedFileIds.delete(changedWin);
    }
    if (internalDepth > 0 || futureVersionProtected || staleSession) return;
    hasSessionActivity = true;
    if (restoring) {
      dirtyDuringRestore = true;
      return;
    }
    persistSnapshot();
  };

  doc?.addEventListener?.("astra:change", onChange, { signal: controller.signal });
  winGlobal?.addEventListener?.(
    "storage",
    (event) => {
      if (
        event?.storageArea &&
        globalThis.sessionStorage &&
        event.storageArea === globalThis.sessionStorage
      ) {
        return;
      }
      if (event && event.key !== null && event.key !== SESSION_KEY) return;
      const nextRaw =
        event?.key === SESSION_KEY ? (event.newValue ?? null) : readStorageState(SESSION_KEY).value;
      if (parseSessionSnapshot(nextRaw).status === "future") {
        futureVersionProtected = true;
      }
      if (lastKnownRaw === UNKNOWN_STORAGE || nextRaw !== lastKnownRaw) {
        staleSession = true;
      }
    },
    { signal: controller.signal },
  );
  winGlobal?.addEventListener?.(
    "pagehide",
    () => {
      if (restoring || futureVersionProtected || staleSession) return;
      const appCount = shell.apps()?.length ?? 0;
      const hadStoredSession = lastKnownRaw !== null && lastKnownRaw !== UNKNOWN_STORAGE;
      if (
        appCount > 0 ||
        hasSessionActivity ||
        (hadStoredSession && parsed.status !== "corrupt") ||
        (typeof shell.workspace === "function" && shell.workspace() !== DEFAULT_WORKSPACE)
      ) {
        persistSnapshot({ quietStale: true });
      }
    },
    { signal: controller.signal },
  );
  const mediaQuery =
    typeof winGlobal?.matchMedia === "function"
      ? winGlobal.matchMedia("(min-width: 900px) and (pointer: fine)")
      : null;
  mediaQuery?.addEventListener?.(
    "change",
    (event) => {
      if (event?.matches) return;
      for (const win of shell.apps() ?? []) {
        if (inlineSizedWindows.has(win) && win?.style) {
          win.style.width = "";
        }
      }
    },
    { signal: controller.signal },
  );

  const restorePromise = (async () => {
    for (const message of parsed.warnings) notify(message);
    if (!parsed.snapshot || parsed.status === "future" || parsed.status === "corrupt") {
      return;
    }

    const { windows: savedWindows, activeIndex, workspace: savedWorkspace } = parsed.snapshot;
    const targetWorkspace = savedWorkspace ?? DEFAULT_WORKSPACE;
    if (savedWindows.length === 0) {
      if (savedWorkspace !== undefined && typeof shell.switchWorkspace === "function") {
        await asInternal(() => shell.switchWorkspace(targetWorkspace));
      }
      if (parsed.migrated || parsed.status === "repaired") persistSnapshot();
      return;
    }

    restoring = true;
    const viewport = getViewportBounds(doc, winGlobal);
    const restoredItems = [];
    const bySavedIndex = new Map();
    let changedDuringRestore = parsed.migrated || parsed.status === "repaired";

    try {
      for (let i = 0; i < savedWindows.length; i++) {
        const entry = savedWindows[i];
        if (typeof shell.enabled === "function" && !shell.enabled(entry.appId)) {
          changedDuringRestore = true;
          continue;
        }
        const tool = TOOL_MAP.get(entry.appId);
        if (
          tool?.instancePolicy === "single" &&
          (shell.apps() ?? []).some((w) => w?.dataset?.appId === entry.appId)
        ) {
          changedDuringRestore = true;
          continue;
        }

        const entryWorkspace = entry.workspace ?? DEFAULT_WORKSPACE;
        let win = null;
        try {
          win = await asInternal(() =>
            shell.open?.(entry.appId, { workspace: entryWorkspace }),
          );
        } catch {
          win = null;
        }
        if (!win) {
          changedDuringRestore = true;
          continue;
        }
        if (win.ready && typeof win.ready.catch === "function") {
          win.ready.catch(() => {});
        }

        if (win.dataset) {
          win.dataset.appId = win.dataset.appId || entry.appId;
          win.dataset.workspace = String(entryWorkspace);
          if (entryWorkspace !== targetWorkspace) {
            win.dataset.workspaceInactive = "true";
          } else {
            delete win.dataset.workspaceInactive;
          }
        }
        if (isSocialApp(entry.appId) && win.dataset) delete win.dataset.fileId;
        if (entry.appId === "journal" && win.dataset) {
          delete win.dataset.fileId;
          delete win.dataset.unlocked;
        }

        applyRestoredBounds(win, entry, viewport, lastNormalBounds, inlineSizedWindows);

        if (entry.fileId && !isSocialApp(entry.appId)) {
          pendingFileIds.set(win, entry.fileId);
        }
        pendingRestoreMeta.set(win, {
          mode: entry.mode,
          minimized: entry.minimized,
          workspace: entryWorkspace,
          pinned: entry.pinned === true,
        });

        if (entry.pinned === true) {
          if (typeof shell.pin === "function") {
            try {
              await asInternal(() => shell.pin(win, true));
            } catch {
              if (win.dataset) win.dataset.pinned = "true";
            }
          } else if (win.dataset) {
            win.dataset.pinned = "true";
          }
        }

        let modePromise = null;
        if (entry.mode === "maximized" && typeof shell.maximize === "function") {
          modePromise = asInternal(() => shell.maximize(win));
          modePromise.catch(() => {});
        } else if (SNAP_MODES.has(entry.mode) && typeof shell.snap === "function") {
          modePromise = asInternal(() => shell.snap(win, entry.mode));
          modePromise.catch(() => {});
        } else if (win.dataset && !win.dataset.mode) {
          win.dataset.mode = "normal";
        }

        const item = { win, entry, entryWorkspace, modePromise };
        restoredItems.push(item);
        bySavedIndex.set(i, item);
      }

      if (typeof shell.switchWorkspace === "function") {
        await asInternal(() => shell.switchWorkspace(targetWorkspace));
      }

      const isEligibleActive = (item) =>
        Boolean(item && !item.entry.minimized && item.entryWorkspace === targetWorkspace);
      const requestedActive = activeIndex !== null ? bySavedIndex.get(activeIndex) : null;
      const activeItem = isEligibleActive(requestedActive)
        ? requestedActive
        : activeIndex !== null
          ? (restoredItems.findLast(isEligibleActive) ?? null)
          : null;

      if (activeItem && typeof shell.focus === "function") {
        await asInternal(() => shell.focus(activeItem.win));
      }

      await Promise.allSettled(
        restoredItems.map(async ({ win, entry, modePromise }) => {
          try {
            if (modePromise) await modePromise;
          } catch {
            changedDuringRestore = true;
          }

          try {
            if (win.ready) await Promise.resolve(win.ready);
          } catch {
            changedDuringRestore = true;
          }

          if (entry.appId === "journal") {
            await enforceJournalLocked(win);
          }

          if (entry.fileId && !isSocialApp(entry.appId) && typeof shell.loadFile === "function") {
            let transientFailure = false;
            let permanentFailure = false;
            try {
              const loaded = await asInternal(() => shell.loadFile(win, entry.fileId));
              if (
                win[TRANSIENT_LOAD_FAIL_SYM] ||
                (loaded && typeof loaded === "object" && loaded.transient)
              ) {
                transientFailure = true;
              } else if (loaded === false) {
                permanentFailure = true;
              } else if (win.dataset && !win.dataset.fileId) {
                win.dataset.fileId = entry.fileId;
              }
            } catch {
              transientFailure = true;
            } finally {
              pendingFileIds.delete(win);
            }

            if (transientFailure) {
              if (win.dataset) {
                delete win.dataset.fileId;
                delete win.dataset.revision;
              }
              retainedFileIds.set(win, entry.fileId);
              notify(
                `Could not reopen saved file for ${TOOL_MAP.get(entry.appId)?.name ?? entry.appId}; keeping saved file reference for next reload.`,
              );
            } else if (permanentFailure) {
              if (win.dataset) {
                delete win.dataset.fileId;
                delete win.dataset.revision;
              }
              retainedFileIds.delete(win);
              changedDuringRestore = true;
              notify(
                `Could not reopen saved file for ${TOOL_MAP.get(entry.appId)?.name ?? entry.appId}.`,
              );
            } else {
              retainedFileIds.delete(win);
            }
          } else {
            if (entry.fileId && !isSocialApp(entry.appId)) {
              retainedFileIds.set(win, entry.fileId);
            }
            pendingFileIds.delete(win);
          }

          if (entry.minimized && typeof shell.minimize === "function") {
            try {
              await asInternal(() => shell.minimize(win));
            } catch {
              changedDuringRestore = true;
            }
          }

          pendingRestoreMeta.delete(win);
        }),
      );

      if (
        activeItem &&
        !activeItem.entry.minimized &&
        typeof shell.focus === "function" &&
        shell.active?.() !== activeItem.win &&
        (!activeItem.win?.dataset?.workspace ||
          activeItem.win.dataset.workspace === String(targetWorkspace))
      ) {
        await asInternal(() => shell.focus(activeItem.win));
      }
    } finally {
      restoring = false;
    }

    if ((dirtyDuringRestore || changedDuringRestore) && !futureVersionProtected && !staleSession) {
      dirtyDuringRestore = false;
      persistSnapshot({ quietStale: true });
    }
  })();

  const handle = {
    ready: restorePromise,
    save: () => persistSnapshot(),
    resetLayout: handleResetLayout,
    uninstall: () => {
      controller.abort();
      installedShells.delete(shell);
    },
  };
  installedShells.set(shell, handle);

  await restorePromise;
  return handle;
}
