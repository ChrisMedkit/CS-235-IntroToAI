import { isEditableTarget } from "./shortcuts.js";
import { getTitleBar, getTitle, controlIcon, windowMenuItems } from "./window-chrome.js";
// The Tools desktop hosts folders and independent instances of window-enabled apps.
import { TOOLS, createInstance, toolsFor } from "../../shared/contracts/tools.js";
import { el, toolLink } from "../../shared/components/dom.js";
import {
  GAP,
  arrangeApps,
  clamp,
  clampWindowRect,
  computeCascadeRects,
  computeMaximizeRect,
  computeResizeRect,
  computeSnapRectWithQuarters,
  computeTileRects,
  detectSnapZoneWithCorners,
  toolSize,
  usableDesktopHeight,
} from "../../core/shell/app-layout.js";
import { installControls } from "./controls.js";
import { installFiles } from "./files.js";
import { installSession } from "../../core/shell/session.js";
import { installWorkspaceBar, WORKSPACE_COUNT, SNAP_MODES } from "./workspace-bar.js";

const POSITIONS_KEY = "christopia:desktop";
const RESIZE_EDGES = ["n", "s", "e", "w", "nw", "ne", "sw", "se"];
const SNAP_ZONES = new Set(SNAP_MODES);
const draggable = window.matchMedia("(min-width: 900px) and (pointer: fine)");

const desktop = document.getElementById("desktop");
const windows = () => (desktop ? [...desktop.querySelectorAll(".desktop-window")] : []);
const apps = () => (desktop ? [...desktop.querySelectorAll("section.app-window")] : []);
const folders = windows(); // only the two original folders have saved positions

const NORMAL_Z_MIN = 10;
const NORMAL_Z_MAX = 999;
const PINNED_Z_MIN = 1000;
const PINNED_Z_MAX = 1999;

let normalZTop = NORMAL_Z_MIN;
let pinnedZTop = PINNED_Z_MIN;
let currentWorkspace = 1;
let activeDesktopWindow = null;
let focusOrder = [];
let openWindowMenu = null;
let keyboardMode = null;
let snapPreviewEl = null;
let titleBarsInitialized = false;
let lastMinHeight = null;

const toolsById = new Map(TOOLS.map((item) => [item.id, item]));
const customRects = new WeakMap();
const savedNormalRects = new WeakMap();
const launchers = new WeakMap();
const winControllers = new WeakMap();
const closingLocks = new WeakMap();
const taskButtonState = new WeakMap();
const showDesktopByWorkspace = new Map();
const taskButtons = new Map();

let taskbarEl = null;
let taskbarWindowsEl = null;
let showDesktopBtn = null;

function parsePx(value) {
  if (typeof value !== "string" || !value.endsWith("px")) return null;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

function getFrameWindow(win) {
  try {
    return win?.querySelector?.("iframe.app-frame")?.contentWindow ?? null;
  } catch {
    return null;
  }
}

function getFrameDocument(win) {
  try {
    return win?.querySelector?.("iframe.app-frame")?.contentDocument ?? null;
  } catch {
    return null;
  }
}

function isFocusInsideWindow(win) {
  const activeEl = document.activeElement;
  if (activeEl && win.contains(activeEl)) return true;
  const frameDoc = getFrameDocument(win);
  try {
    return Boolean(frameDoc?.hasFocus?.());
  } catch {
    return false;
  }
}

function isPinned(win) {
  return Boolean(win?.dataset?.pinned === "true");
}

function normalizeZBand(pinned) {
  const base = pinned ? PINNED_Z_MIN : NORMAL_Z_MIN;
  const bandWins = windows()
    .filter((w) => isPinned(w) === pinned)
    .map((w, index) => ({ w, index, z: Number.parseInt(w.style.zIndex, 10) || 0 }))
    .sort((a, b) => a.z - b.z || a.index - b.index);
  let z = base;
  for (const { w } of bandWins) {
    w.style.zIndex = String(++z);
  }
  if (pinned) pinnedZTop = z;
  else normalZTop = z;
}

function bumpZIndex(win) {
  if (!win) return;
  if (isPinned(win)) {
    if (pinnedZTop >= PINNED_Z_MAX) normalizeZBand(true);
    win.style.zIndex = String(++pinnedZTop);
  } else {
    if (normalZTop >= NORMAL_Z_MAX) normalizeZBand(false);
    win.style.zIndex = String(++normalZTop);
  }
}

function pinWindow(win, force) {
  if (!win?.isConnected || !win.classList.contains("app-window")) return false;
  const prev = isPinned(win);
  const next = force === undefined ? !prev : Boolean(force);
  if (next) {
    win.dataset.pinned = "true";
    bumpZIndex(win);
  } else {
    delete win.dataset.pinned;
    bumpZIndex(win);
    if (
      activeDesktopWindow &&
      activeDesktopWindow !== win &&
      activeDesktopWindow.isConnected &&
      !isPinned(activeDesktopWindow)
    ) {
      bumpZIndex(activeDesktopWindow);
    }
  }
  updateWindowChrome(win);
  syncTaskbar();
  if (prev !== next) emitChange();
  return next;
}

function emitChange() {
  document.dispatchEvent(new CustomEvent("astra:change"));
}

function normalizeWorkspace(value) {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(n) && n >= 1 && n <= WORKSPACE_COUNT ? n : null;
}

function getWindowWorkspace(win) {
  return normalizeWorkspace(win?.dataset?.workspace) ?? currentWorkspace;
}

function getShowDesktopState(ws = currentWorkspace) {
  let state = showDesktopByWorkspace.get(ws);
  if (!state) {
    state = { active: false, saved: new Set(), savedActive: null };
    showDesktopByWorkspace.set(ws, state);
  }
  return state;
}

function suspendWindowFrame(win) {
  return getFrameWindow(win)?.christopiaSuspend?.();
}

function resumeWindowFrame(win) {
  void Promise.resolve(getFrameWindow(win)?.christopiaResume?.()).catch(() => {});
}

/** Each folder's icons and object count come from TOOLS, so a new tool appears by itself. */
function renderFolders() {
  for (const grid of desktop.querySelectorAll(".icon-grid[data-category]")) {
    const tools = toolsFor(grid.dataset.category);
    const existingItems = [...grid.querySelectorAll(":scope > li")];
    let matches = existingItems.length === tools.length;
    if (matches) {
      for (let i = 0; i < tools.length; i++) {
        const link = existingItems[i].querySelector("a");
        if (!link || link.getAttribute("href") !== tools[i].href) {
          matches = false;
          break;
        }
      }
    }
    if (matches) {
      for (let i = 0; i < tools.length; i++) {
        const link = existingItems[i].querySelector("a");
        if (link) link.dataset.appId = tools[i].id;
      }
    } else {
      grid.replaceChildren(
        ...tools.map((tool) => {
          const img = el("img", { src: tool.icon, alt: "", width: 48, height: 48 });
          const label = el("span", { textContent: tool.name });
          return el("li", {}, toolLink(tool, img, label));
        }),
      );
    }
    const count = desktop.querySelector(`[data-count="${grid.dataset.category}"]`);
    const nextCount = `${tools.length} object${tools.length === 1 ? "" : "s"}`;
    if (count && count.textContent !== nextCount) count.textContent = nextCount;
  }
}

function updateWindowChrome(win) {
  const maxBtn = win.querySelector(".app-maximize");
  if (!maxBtn) return;
  const title = getTitle(win);
  const isMax = win.dataset.mode === "maximized";
  maxBtn.setAttribute("aria-label", isMax ? `Restore ${title}` : `Maximize ${title}`);
  maxBtn.title = isMax ? "Restore" : "Maximize";
  maxBtn.setAttribute("aria-pressed", String(isMax));
  maxBtn.replaceChildren(controlIcon(isMax ? "restore" : "maximize"));
}

function syncTaskbar() {
  if (!taskbarEl || !taskbarWindowsEl) return;
  const currentApps = apps();
  const activeWsApps = currentApps.filter((w) => getWindowWorkspace(w) === currentWorkspace);
  const hasApps = activeWsApps.length > 0;
  if (taskbarEl.classList.contains("has-apps") !== hasApps) {
    taskbarEl.classList.toggle("has-apps", hasApps);
  }
  desktop?.classList.toggle("has-many-apps", activeWsApps.length >= 4);

  if (taskButtons.size > currentApps.length || currentApps.length === 0) {
    const liveSet = new Set(currentApps);
    for (const [win, btn] of taskButtons) {
      if (!liveSet.has(win)) {
        btn.remove();
        taskButtons.delete(win);
        taskButtonState.delete(win);
      }
    }
  }

  for (const win of currentApps) {
    let btn = taskButtons.get(win);
    const title = getTitle(win);
    if (!btn) {
      const tool = toolsById.get(win.dataset.appId);
      btn = el(
        "button",
        { type: "button", className: "app-task-button" },
        tool ? el("img", { src: tool.icon, alt: "", width: 14, height: 14 }) : "",
        el("span", { className: "task-button-label", textContent: title }),
        el("span", { className: "task-dirty-dot", ariaHidden: "true" }),
      );
      btn.addEventListener("click", () => {
        if (win.hidden) {
          shell.restore(win);
        } else if (shell.active() === win) {
          void shell.minimize(win);
        } else {
          shell.focus(win);
        }
      });
      taskButtons.set(win, btn);
      taskbarWindowsEl.append(btn);
    }

    const inactive = getWindowWorkspace(win) !== currentWorkspace;
    if (inactive) {
      if (win.dataset.workspaceInactive !== "true") win.dataset.workspaceInactive = "true";
    } else if (win.dataset.workspaceInactive !== undefined) {
      delete win.dataset.workspaceInactive;
    }

    const pressed = win === activeDesktopWindow && !win.hidden && !inactive;
    const minimized = win.hidden;
    const dirty = win.dataset.dirty === "true" && win.dataset.appId !== "journal";
    const pinned = isPinned(win);
    const prev = taskButtonState.get(win);
    if (!prev || prev.pressed !== pressed) {
      btn.setAttribute("aria-pressed", String(pressed));
    }
    if (!prev || prev.minimized !== minimized) {
      btn.dataset.minimized = minimized ? "true" : "false";
    }
    if (!prev || prev.inactive !== inactive) {
      if (inactive) btn.dataset.workspaceInactive = "true";
      else delete btn.dataset.workspaceInactive;
    }
    if (!prev || prev.dirty !== dirty) {
      if (dirty) btn.dataset.dirty = "true";
      else delete btn.dataset.dirty;
    }
    if (!prev || prev.pinned !== pinned) {
      if (pinned) btn.dataset.pinned = "true";
      else delete btn.dataset.pinned;
    }
    if (!prev || prev.dirty !== dirty || prev.title !== title) {
      btn.title = dirty ? `${title} (unsaved changes)` : title;
    }
    if (
      !prev ||
      prev.pressed !== pressed ||
      prev.minimized !== minimized ||
      prev.inactive !== inactive ||
      prev.dirty !== dirty ||
      prev.pinned !== pinned ||
      prev.title !== title
    ) {
      taskButtonState.set(win, { pressed, minimized, inactive, dirty, pinned, title });
    }
  }

  if (showDesktopBtn) {
    const showStr = String(getShowDesktopState().active);
    if (showDesktopBtn.getAttribute("aria-pressed") !== showStr) {
      showDesktopBtn.setAttribute("aria-pressed", showStr);
    }
  }
}

/** Bring a window to the front; the others get 98's grey "inactive" title bar. */
function activate(win, { focusElement = false } = {}) {
  if (win && !win.isConnected) return;
  const prev = activeDesktopWindow;
  if (win) {
    const currentZ = Number.parseInt(win.style.zIndex, 10);
    const inWrongBand = isPinned(win)
      ? !Number.isFinite(currentZ) || currentZ < PINNED_Z_MIN
      : !Number.isFinite(currentZ) || currentZ < NORMAL_Z_MIN || currentZ >= PINNED_Z_MIN;
    if (win !== prev || inWrongBand) {
      bumpZIndex(win);
    }
  }
  activeDesktopWindow = win ?? null;

  if (!titleBarsInitialized) {
    for (const w of windows()) {
      getTitleBar(w)?.classList.toggle("inactive", w !== win);
      if (w.classList.contains("app-window")) {
        w.classList.toggle("is-focused", w === win);
      }
    }
    titleBarsInitialized = true;
  } else {
    if (prev && prev !== win && prev.isConnected) {
      getTitleBar(prev)?.classList.add("inactive");
      if (prev.classList.contains("app-window")) {
        prev.classList.remove("is-focused");
      }
    }
    if (win) {
      getTitleBar(win)?.classList.remove("inactive");
      if (win.classList.contains("app-window")) {
        win.classList.add("is-focused");
      }
    }
  }

  if (win?.classList.contains("app-window")) {
    if (focusOrder[focusOrder.length - 1] !== win) {
      focusOrder = [...focusOrder.filter((w) => w !== win && w.isConnected), win];
    }
    if (!win.hidden && getWindowWorkspace(win) === currentWorkspace) {
      const sd = getShowDesktopState();
      sd.active = false;
      sd.saved.clear();
      sd.savedActive = null;
    }
    if (focusElement && !win.contains(document.activeElement)) {
      win.focus({ preventScroll: true });
    }
  }

  syncTaskbar();
}

function nextVisibleApp(excludeWin = null, workspace = currentWorkspace) {
  for (let i = focusOrder.length - 1; i >= 0; i--) {
    const candidate = focusOrder[i];
    if (
      candidate !== excludeWin &&
      candidate.isConnected &&
      !candidate.hidden &&
      getWindowWorkspace(candidate) === workspace
    ) {
      return candidate;
    }
  }
  return (
    apps().find(
      (w) => w !== excludeWin && !w.hidden && getWindowWorkspace(w) === workspace,
    ) ?? null
  );
}

function snapshotNormalRect(win) {
  if ((win.dataset.mode || "normal") !== "normal") return;
  const custom = customRects.get(win);
  const inlineW = parsePx(win.style.width);
  const inlineH = parsePx(win.style.height);
  const width = custom?.width ?? inlineW ?? parsePx(win.style.getPropertyValue("--app-width")) ?? win.offsetWidth;
  const height = custom?.height ?? inlineH ?? parsePx(win.style.getPropertyValue("--app-height")) ?? win.offsetHeight;
  const left = custom?.left ?? parsePx(win.style.left) ?? win.offsetLeft;
  const top = custom?.top ?? parsePx(win.style.top) ?? win.offsetTop;
  const moved = win.dataset.moved === "true";
  const resized = win.dataset.resized === "true" || inlineW !== null || inlineH !== null;
  savedNormalRects.set(win, { left, top, width, height, moved, resized });
}

function restoreNormalRect(win) {
  const saved = savedNormalRects.get(win);
  if (saved) {
    if (saved.moved) {
      win.dataset.moved = "true";
      win.style.left = `${saved.left}px`;
      win.style.top = `${saved.top}px`;
    } else {
      delete win.dataset.moved;
      win.style.left = "";
      win.style.top = "";
    }
    if (saved.resized) {
      win.dataset.resized = "true";
      win.style.width = `${saved.width}px`;
      win.style.height = `${saved.height}px`;
      customRects.set(win, { left: saved.left, top: saved.top, width: saved.width, height: saved.height });
    } else {
      delete win.dataset.resized;
      win.style.width = "";
      win.style.height = "";
      customRects.delete(win);
    }
  } else {
    win.style.width = "";
    win.style.height = "";
    customRects.delete(win);
  }
}

function showSnapPreview(zone) {
  if (!zone || !draggable.matches) {
    snapPreviewEl?.remove();
    snapPreviewEl = null;
    return;
  }
  if (!snapPreviewEl) {
    snapPreviewEl = el("div", { className: "snap-preview", ariaHidden: "true" });
  }
  const width = desktop.clientWidth;
  const height = usableDesktopHeight(desktop);
  const rect =
    zone === "top"
      ? computeMaximizeRect(width, height)
      : computeSnapRectWithQuarters(zone, width, height, toolSize());
  snapPreviewEl.style.left = `${rect.left}px`;
  snapPreviewEl.style.top = `${rect.top}px`;
  snapPreviewEl.style.width = `${rect.width}px`;
  snapPreviewEl.style.height = `${rect.height}px`;
  if (!snapPreviewEl.isConnected) desktop.append(snapPreviewEl);
}

function closeWindowMenu({ restoreFocus = false } = {}) {
  if (!openWindowMenu) return;
  const { menu, anchor, win } = openWindowMenu;
  openWindowMenu = null;
  anchor?.setAttribute?.("aria-expanded", "false");
  menu.remove();
  if (restoreFocus) {
    if (anchor?.isConnected && anchor.offsetParent !== null) anchor.focus();
    else if (win?.isConnected && !win.hidden) win.focus({ preventScroll: true });
  }
}

function exitKeyboardMode({ commit = true } = {}) {
  if (!keyboardMode) return;
  const { win, kind, startRect } = keyboardMode;
  keyboardMode = null;
  win.classList.remove("is-keyboard-mode");
  if (!commit && win.isConnected) {
    customRects.set(win, startRect);
    win.style.setProperty("--app-width", `${startRect.width}px`);
    win.style.setProperty("--app-height", `${startRect.height}px`);
    win.style.left = `${startRect.left}px`;
    win.style.top = `${startRect.top}px`;
    if (kind === "resize") {
      win.style.width = `${startRect.width}px`;
      win.style.height = `${startRect.height}px`;
    }
    fitHeight();
  } else if (commit && win.isConnected) {
    fitHeight();
    emitChange();
  }
}

function startKeyboardMode(win, kind) {
  if (!draggable.matches || !win?.isConnected || win.hidden) return;
  if (kind === "resize" && win.dataset.mode === "maximized") return;
  exitKeyboardMode({ commit: true });
  closeWindowMenu();

  if ((win.dataset.mode || "normal") !== "normal") {
    win.dataset.mode = "normal";
    restoreNormalRect(win);
    updateWindowChrome(win);
    layoutApps();
  }

  const startRect = {
    left: win.offsetLeft,
    top: win.offsetTop,
    width: win.offsetWidth,
    height: win.offsetHeight,
  };
  win.classList.add("is-keyboard-mode");
  keyboardMode = { win, kind, startRect };
  shell.focus(win);
}

function toggleWindowMenu(win, anchor, coords = null) {
  if (openWindowMenu?.win === win) {
    closeWindowMenu({ restoreFocus: true });
    return;
  }
  closeWindowMenu();
  shell.focus(win, { focusElement: false });

  const items = windowMenuItems(win, {
    shell, wide: draggable.matches, workspace: getWindowWorkspace(win), startKeyboardMode,
  });
  const menu = el("div", {
    className: "window-menu",
    role: "menu",
    ariaLabel: `${getTitle(win)} window menu`,
  });

  for (const entry of items) {
    if (entry === "separator") {
      menu.append(el("hr", { role: "separator" }));
      continue;
    }
    const isCheckable = typeof entry.checked === "boolean";
    const btn = el(
      "button",
      {
        type: "button",
        role: isCheckable ? "menuitemcheckbox" : "menuitem",
        disabled: Boolean(entry.disabled),
      },
      el(
        "span",
        {},
        isCheckable ? el("span", { ariaHidden: "true", textContent: entry.checked ? "✓ " : "" }) : "",
        entry.label,
      ),
      entry.shortcut ? el("span", { className: "menu-shortcut", textContent: entry.shortcut }) : "",
    );
    if (isCheckable) {
      btn.setAttribute("aria-checked", String(entry.checked));
    }
    btn.addEventListener("click", () => {
      closeWindowMenu();
      entry.action();
    });
    menu.append(btn);
  }

  const menuItemSelector = 'button[role="menuitem"]:not(:disabled), button[role="menuitemcheckbox"]:not(:disabled)';
  menu.addEventListener("keydown", (e) => {
    const enabled = [...menu.querySelectorAll(menuItemSelector)];
    if (!enabled.length) return;
    const idx = enabled.indexOf(document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      enabled[(idx + 1) % enabled.length].focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      enabled[(idx - 1 + enabled.length) % enabled.length].focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      enabled[0].focus();
    } else if (e.key === "End") {
      e.preventDefault();
      enabled[enabled.length - 1].focus();
    } else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      closeWindowMenu({ restoreFocus: true });
    }
  });

  document.body.append(menu);
  const rect = anchor?.getBoundingClientRect?.() ?? win.querySelector(".title-bar").getBoundingClientRect();
  const left = clamp(coords ? coords.x : rect.left, 4, window.innerWidth - menu.offsetWidth - 4);
  const top = clamp(coords ? coords.y : rect.bottom + 2, 4, window.innerHeight - menu.offsetHeight - 4);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  anchor?.setAttribute?.("aria-expanded", "true");
  openWindowMenu = { menu, anchor, win };
  menu.querySelector(menuItemSelector)?.focus();
}

function confirmUnsavedClose(win) {
  const title = getTitle(win);
  const headingId = `${win.id}-unsaved-heading`;
  const msgId = `${win.id}-unsaved-msg`;
  const returnFocus =
    document.activeElement && document.activeElement !== document.body
      ? document.activeElement
      : null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (confirmed) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      if (!confirmed) {
        if (returnFocus?.isConnected && returnFocus.offsetParent !== null) {
          returnFocus.focus({ preventScroll: true });
        } else if (win?.isConnected && !win.hidden) {
          win.focus({ preventScroll: true });
        }
      }
      resolve(confirmed);
    };

    const closeBtn = el("button", {
      type: "button",
      className: "app-control-btn app-close",
      ariaLabel: "Dismiss",
    }, controlIcon("close"));
    const keepBtn = el("button", { type: "button", textContent: "Keep open" });
    const discardBtn = el("button", { type: "button", textContent: "Discard & close" });

    const dialog = el(
      "dialog",
      { className: "window desktop-dialog" },
      el(
        "div",
        { className: "title-bar" },
        el("h2", { className: "title-bar-text", id: headingId, textContent: "Unsaved changes" }),
        closeBtn,
      ),
      el(
        "div",
        { className: "window-body" },
        el("p", {
          className: "dialog-message",
          id: msgId,
          textContent: `"${title}" has unsaved changes. Closing this window will discard your edits.`,
        }),
        el("div", { className: "button-row" }, keepBtn, discardBtn),
      ),
    );
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-labelledby", headingId);
    dialog.setAttribute("aria-describedby", msgId);

    closeBtn.addEventListener("click", () => finish(false));
    keepBtn.addEventListener("click", () => finish(false));
    discardBtn.addEventListener("click", () => finish(true));
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish(false);
    });

    document.body.append(dialog);
    dialog.showModal();
    keepBtn.focus();
  });
}

function handleKeyboardShortcut(e, fallbackWin = null) {
  if (document.querySelector(".command-palette[open]")) return;
  if (e.defaultPrevented) return;
  if (document.getElementById("universe-dialog")?.open || document.querySelector(".named-layouts[open]")) return;

  if (keyboardMode) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const { win, kind } = keyboardMode;
    if (!win.isConnected || win.hidden) {
      exitKeyboardMode({ commit: false });
      return;
    }
    const step = e.shiftKey ? 48 : 16;
    const deltas = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (e.key in deltas) {
      e.preventDefault();
      const [dx, dy] = deltas[e.key];
      const desktopW = desktop.clientWidth;
      const size = toolSize(win.dataset.appId);
      const cur = { left: win.offsetLeft, top: win.offsetTop, width: win.offsetWidth, height: win.offsetHeight };
      if (kind === "move") {
        const left = clamp(cur.left + dx, 0, Math.max(0, desktopW - cur.width));
        const top = Math.max(0, cur.top + dy);
        win.dataset.moved = "true";
        win.style.left = `${left}px`;
        win.style.top = `${top}px`;
        customRects.set(win, { ...cur, left, top });
      } else {
        const next = computeResizeRect(cur, "se", dx, dy, desktopW, size);
        win.dataset.moved = "true";
        win.dataset.resized = "true";
        customRects.set(win, next);
        win.style.setProperty("--app-width", `${next.width}px`);
        win.style.setProperty("--app-height", `${next.height}px`);
        win.style.width = `${next.width}px`;
        win.style.height = `${next.height}px`;
        win.style.left = `${next.left}px`;
        win.style.top = `${next.top}px`;
      }
      fitHeight();
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      exitKeyboardMode({ commit: true });
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      exitKeyboardMode({ commit: false });
      return;
    }
    return;
  }

  if (e.ctrlKey || e.metaKey) return;
  const targetWin = e.target?.closest?.(".app-window") ?? fallbackWin ?? shell.active();
  if (!targetWin || !targetWin.isConnected) return;

  if (e.shiftKey && !e.altKey && e.key === "F10" && e.target?.closest?.(".app-window > .title-bar")) {
    e.preventDefault();
    toggleWindowMenu(targetWin, targetWin.querySelector(".app-menu-btn"));
    return;
  }

  if (!e.altKey || e.shiftKey) return;

  if (e.code === "Space" || e.key === " ") {
    e.preventDefault();
    toggleWindowMenu(targetWin, targetWin.querySelector(".app-menu-btn"));
    return;
  }
  if (e.key === "F4") {
    e.preventDefault();
    void shell.close(targetWin);
    return;
  }
  if (e.key === "F5") {
    e.preventDefault();
    shell.restore(targetWin);
    return;
  }
  if (e.key === "F9") {
    e.preventDefault();
    void shell.minimize(targetWin);
    return;
  }
  if (e.key === "F10") {
    e.preventDefault();
    if (targetWin.dataset.mode === "maximized") shell.restore(targetWin);
    else shell.maximize(targetWin);
    return;
  }

  if (isEditableTarget(e.target)) return;
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    if (draggable.matches) shell.snap(targetWin, "left");
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    if (draggable.matches) shell.snap(targetWin, "right");
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    shell.maximize(targetWin);
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    if ((targetWin.dataset.mode || "normal") !== "normal") shell.restore(targetWin);
    else void shell.minimize(targetWin);
  }
}

function attachFrameListeners(win, frame, signal) {
  const doc = getFrameDocument(win);
  if (!doc) return;
  const raise = () => {
    closeWindowMenu();
    if (activeDesktopWindow !== win) {
      activate(win, { focusElement: false });
      emitChange();
    }
  };
  doc.addEventListener("pointerdown", raise, { capture: true, signal });
  doc.addEventListener("focusin", raise, { capture: true, signal });
  doc.addEventListener("keydown", (e) => handleKeyboardShortcut(e, win), { signal });
  if (win.dataset.appId !== "journal") {
    const markDirty = () => {
      if (win.dataset.dirty !== "true") {
        win.dataset.dirty = "true";
        syncTaskbar();
      }
    };
    doc.addEventListener("input", markDirty, { capture: true, passive: true, signal });
    doc.addEventListener("change", markDirty, { capture: true, passive: true, signal });
  }
}

/** Each frame owns its inputs and results. Opening or closing a sibling never rebuilds it. */
function openApp(appId, { launcher, workspace } = {}) {
  const tool = TOOLS.find((item) => item.id === appId);
  if (!tool || tool.lifecycle.launch !== "window") return null;
  if (shell.enabled && !shell.enabled(appId)) return null;

  if (tool.instancePolicy === "single") {
    const existing = apps().find((w) => w.dataset.appId === appId);
    if (existing) {
      if (existing.hidden) shell.restore(existing);
      else shell.focus(existing);
      return existing;
    }
  }

  const targetWorkspace = normalizeWorkspace(workspace) ?? currentWorkspace;
  const { instanceId, title } = createInstance(tool.id);
  const heading = el(
    "h2",
    { className: "title-bar-text", id: `${instanceId}-heading` },
    el("img", { src: tool.icon, alt: "", width: 16, height: 16 }),
    el("span", { className: "app-title-label", textContent: title }),
    el("span", { className: "app-dirty-dot", ariaHidden: "true" }),
  );
  const standalone = el("a", {
    href: tool.href,
    target: "_blank",
    rel: "noopener noreferrer",
    textContent: "Open in new tab",
  });
  const menuBtn = el(
    "button",
    {
      className: "app-control-btn app-menu-btn",
      type: "button",
      ariaLabel: `Window menu for ${title}`,
      title: "Window menu",
    },
    controlIcon("menu"),
  );
  menuBtn.setAttribute("aria-haspopup", "menu");
  menuBtn.setAttribute("aria-expanded", "false");

  const minBtn = el(
    "button",
    {
      className: "app-control-btn app-minimize",
      type: "button",
      ariaLabel: `Minimize ${title}`,
      title: "Minimize",
    },
    controlIcon("minimize"),
  );
  const maxBtn = el(
    "button",
    {
      className: "app-control-btn app-maximize",
      type: "button",
      ariaLabel: `Maximize ${title}`,
      title: "Maximize",
    },
    controlIcon("maximize"),
  );
  maxBtn.setAttribute("aria-pressed", "false");

  const closeBtn = el(
    "button",
    {
      className: "app-control-btn app-close",
      type: "button",
      ariaLabel: `Close ${title}`,
      title: "Close",
    },
    controlIcon("close"),
  );

  const actions = el("div", { className: "app-actions" }, standalone, menuBtn, minBtn, maxBtn, closeBtn);
  const frame = el("iframe", {
    className: "app-frame",
    title,
    src: tool.href,
    allow:
      tool.id === "scanner"
        ? "camera 'self'; microphone 'none'; geolocation 'none'; payment 'none'; usb 'none'"
        : "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; usb 'none'",
  });
  frame.style.opacity = "0";
  if (document.documentElement.dataset?.astraMotion !== "reduce") {
    frame.style.transition = "opacity 80ms ease-out";
  }
  const handles = RESIZE_EDGES.map((edge) => {
    const h = el("div", { className: "app-resize", ariaHidden: "true" });
    h.dataset.edge = edge;
    return h;
  });

  const win = el(
    "section",
    { className: "window desktop-window app-window", id: instanceId, tabIndex: -1 },
    el("div", { className: "title-bar" }, heading, actions),
    frame,
    ...handles,
  );
  win.dataset.appId = tool.id;
  win.dataset.mode = "normal";
  win.dataset.workspace = String(targetWorkspace);
  if (targetWorkspace !== currentWorkspace) {
    win.dataset.workspaceInactive = "true";
  }
  win.setAttribute("aria-labelledby", heading.id);

  let resolveReady;
  let rejectReady;
  win.ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  win.ready.catch(() => {});

  const ac = new AbortController();
  const observer = new MutationObserver(() => syncTaskbar());
  observer.observe(win, { attributes: true, attributeFilter: ["data-dirty"] });
  winControllers.set(win, { ac, observer, rejectReady });

  const resolvedLauncher =
    launcher ??
    (document.activeElement &&
    document.activeElement !== document.body &&
    !document.activeElement.closest(".astra-controls-layer, #start-menu")
      ? document.activeElement
      : desktop.querySelector(`a[data-app-id="${tool.id}"]`) ??
        document.querySelector(".start-button"));
  if (resolvedLauncher) launchers.set(win, resolvedLauncher);

  frame.addEventListener(
    "load",
    () => {
      frame.style.opacity = "1";
      attachFrameListeners(win, frame, ac.signal);
      if (win.hidden || getWindowWorkspace(win) !== currentWorkspace) {
        void Promise.resolve(suspendWindowFrame(win)).catch(() => {});
      }
      resolveReady(win);
    },
    { signal: ac.signal },
  );
  frame.addEventListener(
    "error",
    () => {
      frame.style.opacity = "1";
      rejectReady(new Error(`Failed to load ${tool.href}`));
    },
    { once: true, signal: ac.signal },
  );

  menuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleWindowMenu(win, menuBtn);
  });
  minBtn.addEventListener("click", () => void shell.minimize(win));
  maxBtn.addEventListener("click", () => {
    if (win.dataset.mode === "maximized") shell.restore(win);
    else shell.maximize(win);
  });
  closeBtn.addEventListener("click", () => void shell.close(win));

  desktop.append(win);
  document.dispatchEvent(new CustomEvent("astra:open", { detail: win }));

  if (targetWorkspace === currentWorkspace) {
    layoutApps();
    activate(win, { focusElement: true });
    scrollWindowIntoView(win);
  } else {
    syncTaskbar();
  }
  emitChange();
  return win;
}

function scrollWindowIntoView(win) {
  if (!win?.isConnected || win.hidden || getWindowWorkspace(win) !== currentWorkspace) return;
  requestAnimationFrame(() => {
    if (!win.isConnected || win.hidden || getWindowWorkspace(win) !== currentWorkspace) return;
    if (draggable.matches) {
      const rect = win.getBoundingClientRect();
      if (rect.top >= 52 && rect.bottom <= window.innerHeight - 40) return;
      win.scrollIntoView({ block: "nearest" });
    } else {
      win.scrollIntoView({ block: "start" });
    }
  });
}

function switchWorkspace(n) {
  const target = normalizeWorkspace(n);
  if (!target) return currentWorkspace;
  if (target === currentWorkspace) {
    syncTaskbar();
    return currentWorkspace;
  }

  const prev = currentWorkspace;
  closeWindowMenu();
  if (keyboardMode) exitKeyboardMode({ commit: true });

  currentWorkspace = target;

  for (const win of apps()) {
    const winWs = getWindowWorkspace(win);
    if (winWs === prev && !win.hidden) {
      void Promise.resolve(suspendWindowFrame(win)).catch(() => {});
    }
    if (winWs === target) {
      delete win.dataset.workspaceInactive;
      if (!win.hidden) resumeWindowFrame(win);
    } else {
      win.dataset.workspaceInactive = "true";
    }
  }

  const nextActive = nextVisibleApp(null, target);
  activate(nextActive, { focusElement: false });
  layoutApps();
  syncTaskbar();
  emitChange();
  return currentWorkspace;
}

function moveToWorkspace(win, n) {
  if (!win?.isConnected || !win.classList.contains("app-window")) return null;
  const target = normalizeWorkspace(n);
  if (!target) return null;

  const prev = getWindowWorkspace(win);
  if (prev === target) return win;

  if (openWindowMenu?.win === win) closeWindowMenu();
  if (keyboardMode?.win === win) exitKeyboardMode({ commit: true });

  const prevSd = showDesktopByWorkspace.get(prev);
  if (prevSd) {
    prevSd.saved.delete(win);
    if (prevSd.savedActive === win) prevSd.savedActive = null;
  }

  win.dataset.workspace = String(target);
  if (target !== currentWorkspace) {
    win.dataset.workspaceInactive = "true";
    if (prev === currentWorkspace && !win.hidden) {
      void Promise.resolve(suspendWindowFrame(win)).catch(() => {});
    }
    if (activeDesktopWindow === win) {
      activate(nextVisibleApp(win, currentWorkspace), { focusElement: false });
    }
  } else {
    delete win.dataset.workspaceInactive;
    if (!win.hidden) resumeWindowFrame(win);
  }

  layoutApps();
  syncTaskbar();
  emitChange();
  return win;
}

function focusWindow(win, { focusElement = true } = {}) {
  if (!win?.isConnected || !win.classList.contains("app-window")) return null;
  const winWs = getWindowWorkspace(win);
  let changed = activeDesktopWindow !== win;
  if (winWs !== currentWorkspace) {
    switchWorkspace(winWs);
    changed = false; // switchWorkspace already emitted
  }
  if (win.hidden) {
    win.hidden = false;
    resumeWindowFrame(win);
    fitHeight();
    changed = true;
  }
  activate(win, { focusElement });
  if (focusElement) scrollWindowIntoView(win);
  if (changed) emitChange();
  return win;
}

async function minimizeWindow(win, { moveFocusToTaskbar = true } = {}) {
  if (!win?.isConnected || !win.classList.contains("app-window")) return false;
  if (win.hidden) return true;

  const allowed = await suspendWindowFrame(win);
  if (allowed === false) return false;

  const hadFocus = isFocusInsideWindow(win);
  if (openWindowMenu?.win === win) closeWindowMenu();
  if (keyboardMode?.win === win) exitKeyboardMode({ commit: true });

  win.hidden = true;
  if (getWindowWorkspace(win) === currentWorkspace) {
    const fallback = nextVisibleApp(win);
    activate(fallback, { focusElement: false });
    fitHeight();
  } else {
    syncTaskbar();
  }

  if (moveFocusToTaskbar && hadFocus) {
    const taskBtn = taskButtons.get(win);
    if (taskBtn?.isConnected) taskBtn.focus();
  }
  emitChange();
  return true;
}

function restoreWindow(win) {
  if (!win?.isConnected || !win.classList.contains("app-window")) return null;
  const winWs = getWindowWorkspace(win);
  let changed = false;
  let modeChanged = false;

  if (winWs !== currentWorkspace) {
    switchWorkspace(winWs);
  }

  if (win.hidden) {
    win.hidden = false;
    resumeWindowFrame(win);
    changed = true;
  } else if ((win.dataset.mode || "normal") !== "normal") {
    win.dataset.mode = "normal";
    restoreNormalRect(win);
    updateWindowChrome(win);
    changed = true;
    modeChanged = true;
  }

  if (modeChanged) layoutApps();
  else fitHeight();
  activate(win, { focusElement: true });
  scrollWindowIntoView(win);
  if (changed || activeDesktopWindow !== win) emitChange();
  return win;
}

function setWindowMode(win, mode) {
  if (!win?.isConnected || !win.classList.contains("app-window")) return null;
  const onCurrent = getWindowWorkspace(win) === currentWorkspace;
  if (win.hidden) {
    win.hidden = false;
    if (onCurrent) resumeWindowFrame(win);
  }
  if ((win.dataset.mode || "normal") === "normal") snapshotNormalRect(win);
  win.dataset.mode = mode;
  win.style.width = "";
  win.style.height = "";
  updateWindowChrome(win);
  layoutApps();
  if (onCurrent) {
    activate(win, { focusElement: true });
    scrollWindowIntoView(win);
  } else {
    syncTaskbar();
  }
  emitChange();
  return win;
}

function maximizeWindow(win) {
  return setWindowMode(win, "maximized");
}

function snapWindow(win, side) {
  if (!SNAP_ZONES.has(side)) return null;
  return setWindowMode(win, side);
}

async function closeWindow(win) {
  if (!win?.isConnected || !win.classList.contains("app-window")) return false;
  if (closingLocks.has(win)) return closingLocks.get(win);

  const task = (async () => {
    if (win.dataset.dirty === "true" && win.dataset.appId !== "journal") {
      const confirmed = await confirmUnsavedClose(win);
      if (!confirmed || !win.isConnected) return false;
    }

    const allowed = await getFrameWindow(win)?.christopiaClose?.();
    if (allowed === false || !win.isConnected) return false;

    const wasActiveOrFocused = win === activeDesktopWindow || isFocusInsideWindow(win);
    const launcher = launchers.get(win);

    if (openWindowMenu?.win === win) closeWindowMenu();
    if (keyboardMode?.win === win) exitKeyboardMode({ commit: false });

    const entry = winControllers.get(win);
    entry?.ac?.abort();
    entry?.observer?.disconnect();
    entry?.rejectReady?.(new Error("Window closed before ready."));
    winControllers.delete(win);
    customRects.delete(win);
    savedNormalRects.delete(win);
    launchers.delete(win);
    for (const sd of showDesktopByWorkspace.values()) {
      sd.saved.delete(win);
      if (sd.savedActive === win) sd.savedActive = null;
    }

    focusOrder = focusOrder.filter((w) => w !== win);
    win.remove();
    layoutApps();

    const fallback = nextVisibleApp();
    activate(fallback, { focusElement: false });

    const modalOpen = Boolean(
      document.querySelector(".astra-controls-layer:not([hidden]), .astra-sequence-backdrop, dialog[open]"),
    );
    if (!modalOpen && wasActiveOrFocused && launcher?.isConnected && launcher.offsetParent !== null) {
      launcher.focus();
    }

    emitChange();
    return true;
  })();

  closingLocks.set(win, task);
  try {
    return await task;
  } finally {
    closingLocks.delete(win);
  }
}

function resetLayout() {
  exitKeyboardMode({ commit: false });
  closeWindowMenu();
  try {
    localStorage.removeItem(POSITIONS_KEY);
  } catch {
    /* ignore storage errors */
  }
  for (const win of apps()) {
    delete win.dataset.moved;
    delete win.dataset.resized;
    win.dataset.mode = "normal";
    win.style.left = "";
    win.style.top = "";
    win.style.width = "";
    win.style.height = "";
    customRects.delete(win);
    savedNormalRects.delete(win);
    updateWindowChrome(win);
  }
  layout();
  syncTaskbar();
  emitChange();
}

async function toggleShowDesktop() {
  const ws = currentWorkspace;
  const sd = getShowDesktopState(ws);
  const currentApps = apps().filter((w) => getWindowWorkspace(w) === ws);
  const visibleApps = currentApps.filter((w) => !w.hidden);

  if (visibleApps.length > 0) {
    sd.saved.clear();
    for (const w of visibleApps) sd.saved.add(w);
    sd.savedActive = shell.active();
    for (const w of visibleApps) {
      await minimizeWindow(w, { moveFocusToTaskbar: false });
    }
    const stillVisible = apps().some((w) => getWindowWorkspace(w) === ws && !w.hidden);
    sd.active = !stillVisible && sd.saved.size > 0;
    syncTaskbar();
    return;
  }

  const toRestore = [...sd.saved].filter(
    (w) => w.isConnected && w.hidden && getWindowWorkspace(w) === ws,
  );
  const targets = toRestore.length ? toRestore : currentApps.filter((w) => w.hidden);
  const preferredActive =
    sd.savedActive && sd.savedActive.isConnected && getWindowWorkspace(sd.savedActive) === ws
      ? sd.savedActive
      : targets[targets.length - 1];

  sd.saved.clear();
  sd.savedActive = null;
  sd.active = false;

  for (const w of targets) {
    w.hidden = false;
    resumeWindowFrame(w);
  }
  layoutApps();
  if (preferredActive?.isConnected) {
    activate(preferredActive, { focusElement: true });
  } else {
    syncTaskbar();
  }
  if (targets.length) emitChange();
}

function visibleWorkspaceWindows(ws) {
  return apps()
    .filter((w) => !w.hidden && getWindowWorkspace(w) === ws)
    .map((win, index) => ({
      win,
      index,
      focusIdx: focusOrder.indexOf(win),
      z: Number.parseInt(win.style.zIndex, 10) || 0,
    }))
    .sort((a, b) => a.z - b.z || a.focusIdx - b.focusIdx || a.index - b.index)
    .map((item) => item.win);
}

function cascadeWindows(workspace = currentWorkspace) {
  if (!desktop || !draggable.matches) return 0;
  const ws = normalizeWorkspace(workspace) ?? currentWorkspace;
  const wins = visibleWorkspaceWindows(ws);
  if (!wins.length) return 0;

  exitKeyboardMode({ commit: true });
  closeWindowMenu();

  const width = desktop.clientWidth;
  const height = usableDesktopHeight(desktop);
  const rects = computeCascadeRects(
    wins.map((w) => ({ size: toolSize(w.dataset.appId) })),
    width,
    height,
  );
  for (let i = 0; i < wins.length; i++) {
    const win = wins[i];
    const rect = rects[i];
    if (!rect) continue;
    const nextRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    win.dataset.mode = "normal";
    win.dataset.moved = "true";
    win.dataset.resized = "true";
    customRects.set(win, nextRect);
    savedNormalRects.set(win, { ...nextRect, moved: true, resized: true });
    applyWindowRect(win, nextRect, true);
    updateWindowChrome(win);
    bumpZIndex(win);
  }
  fitHeight();
  syncTaskbar();
  emitChange();
  return wins.length;
}

function tileWindows(workspace = currentWorkspace, mode = "grid") {
  if (!desktop || !draggable.matches) return 0;
  const ws = normalizeWorkspace(workspace) ?? currentWorkspace;
  const wins = visibleWorkspaceWindows(ws);
  if (!wins.length) return 0;

  exitKeyboardMode({ commit: true });
  closeWindowMenu();

  const width = desktop.clientWidth;
  const height = usableDesktopHeight(desktop);
  const rects = computeTileRects(
    wins.map((w) => ({ size: toolSize(w.dataset.appId) })),
    width,
    height,
    mode,
  );
  for (let i = 0; i < wins.length; i++) {
    const win = wins[i];
    const rect = rects[i];
    if (!rect) continue;
    const nextRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    win.dataset.mode = "normal";
    win.dataset.moved = "true";
    win.dataset.resized = "true";
    customRects.set(win, nextRect);
    savedNormalRects.set(win, { ...nextRect, moved: true, resized: true });
    applyWindowRect(win, nextRect, true);
    updateWindowChrome(win);
  }
  fitHeight();
  syncTaskbar();
  emitChange();
  return wins.length;
}

function restoreAllMinimized(workspace = currentWorkspace) {
  const ws = normalizeWorkspace(workspace) ?? currentWorkspace;
  const minimized = apps().filter((w) => w.hidden && getWindowWorkspace(w) === ws);
  if (!minimized.length) return 0;

  const sd = showDesktopByWorkspace.get(ws);
  if (sd) {
    sd.active = false;
    sd.saved.clear();
    sd.savedActive = null;
  }

  for (const win of minimized) {
    win.hidden = false;
    if (ws === currentWorkspace) {
      resumeWindowFrame(win);
    }
  }

  layoutApps();
  if (ws === currentWorkspace) {
    const last = minimized[minimized.length - 1];
    if (last?.isConnected) {
      activate(last, { focusElement: true });
      scrollWindowIntoView(last);
    }
  }
  syncTaskbar();
  emitChange();
  return minimized.length;
}

const shell = {
  apps,
  active: () =>
    activeDesktopWindow?.isConnected &&
    activeDesktopWindow.classList.contains("app-window") &&
    !activeDesktopWindow.hidden &&
    getWindowWorkspace(activeDesktopWindow) === currentWorkspace
      ? activeDesktopWindow
      : null,
  enabled: (appId) => TOOLS.some((t) => t.id === appId && t.lifecycle.launch === "window"),
  workspace: () => currentWorkspace,
  switchWorkspace,
  moveToWorkspace,
  describeWindow(win) {
    snapshotNormalRect(win);
    const desc = {
      appId: win.dataset.appId,
      workspace: getWindowWorkspace(win),
      mode: win.dataset.mode || "normal",
      minimized: win.hidden,
      rect: savedNormalRects.get(win),
    };
    if (isPinned(win)) desc.pinned = true;
    return desc;
  },
  async placeWindow(win, entry) {
    moveToWorkspace(win, entry.workspace);
    if (entry.rect) savedNormalRects.set(win, entry.rect);
    else savedNormalRects.delete(win);
    restoreNormalRect(win);
    win.dataset.mode = entry.mode;
    pinWindow(win, entry.pinned === true);
    if (!entry.minimized && win.hidden) {
      win.hidden = false;
      if (entry.workspace === currentWorkspace) resumeWindowFrame(win);
    }
    updateWindowChrome(win);
    layoutApps();
    syncTaskbar();
    emitChange();
    return !entry.minimized || minimizeWindow(win, { moveFocusToTaskbar: false });
  },
  canSnap: () => draggable.matches,
  open: openApp,
  focus: focusWindow,
  close: closeWindow,
  minimize: minimizeWindow,
  restore: restoreWindow,
  maximize: maximizeWindow,
  snap: snapWindow,
  pin: pinWindow,
  isPinned,
  cascadeWindows,
  tileWindows,
  restoreAllMinimized,
  resetLayout,
};

/** Leave modified clicks, standalone links and all other apps to the browser. */
function launch(event) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const link = event.target.closest(
    "#desktop a[data-app-id], #start-menu a[data-app-id], .taskbar .quick-launch a[data-app-id]",
  );
  if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin)
    return;
  const tool = TOOLS.find((item) => item.id === link.dataset.appId);
  if (tool?.lifecycle.launch !== "window") return;
  const launcher =
    desktop.contains(link) || link.closest(".taskbar .quick-launch")
      ? link
      : document.querySelector(".start-button");
  if (!launcher) return;
  shell.open(tool.id, { launcher });
  event.preventDefault();
}

function loadPositions() {
  try {
    const parsed = JSON.parse(localStorage.getItem(POSITIONS_KEY));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function savePositions() {
  const positions = Object.fromEntries(
    folders.map((w) => [w.id, { x: w.offsetLeft, y: w.offsetTop }]),
  );
  try {
    localStorage.setItem(POSITIONS_KEY, JSON.stringify(positions));
  } catch {
    /* private mode: positions last for this visit only */
  }
}

/** The desktop must be tall enough to hold its absolutely positioned windows. */
function fitHeight() {
  if (!desktop) return;
  if (!draggable.matches) {
    if (lastMinHeight !== "") {
      lastMinHeight = "";
      desktop.style.minHeight = "";
    }
    return;
  }
  const bottoms = windows()
    .filter((w) => !w.hidden && w.dataset.workspaceInactive !== "true")
    .map((w) => w.offsetTop + w.offsetHeight);
  const bottom = bottoms.length ? Math.max(...bottoms) : 0;
  const nextMinHeight = `${Math.max(280, bottom + 24)}px`;
  if (lastMinHeight !== nextMinHeight) {
    lastMinHeight = nextMinHeight;
    desktop.style.minHeight = nextMinHeight;
  }
}

function applyWindowRect(win, rect, preserveInlineSize = false) {
  win.style.setProperty("--app-width", `${rect.width}px`);
  win.style.setProperty("--app-height", `${rect.height}px`);
  win.style.left = `${rect.left}px`;
  win.style.top = `${rect.top}px`;
  if (preserveInlineSize) {
    win.style.width = `${rect.width}px`;
    win.style.height = `${rect.height}px`;
  } else {
    win.style.width = "";
    win.style.height = "";
  }
}

function layoutApps() {
  if (!desktop) return;
  const allApps = apps();
  if (allApps.length) {
    const wide = desktop.classList.contains("is-draggable");
    const width = desktop.clientWidth;
    const available = usableDesktopHeight(desktop);
    const folderBottoms = folders
      .filter((w) => !w.hidden && w.dataset.workspaceInactive !== "true")
      .map((w) => w.offsetTop + w.offsetHeight);
    const belowFolders = (folderBottoms.length ? Math.max(...folderBottoms) : 0) + GAP;
    const firstRow = Math.min(belowFolders, Math.max(0, Math.floor(available / 2)));

    const normalByWorkspace = new Map();

    for (const win of allApps) {
      const size = toolSize(win.dataset.appId);
      const mode = win.dataset.mode || "normal";

      if (!wide) {
        const height = mode === "maximized" ? Math.max(size.height, available) : size.height;
        win.style.setProperty("--app-height", `${height}px`);
        win.style.removeProperty("--app-width");
        win.style.width = "";
        win.style.height = "";
        win.style.left = "";
        win.style.top = "";
        continue;
      }

      if (mode === "maximized") {
        applyWindowRect(win, computeMaximizeRect(width, available, size), false);
        continue;
      }
      if (SNAP_ZONES.has(mode)) {
        applyWindowRect(win, computeSnapRectWithQuarters(mode, width, available, size), false);
        continue;
      }

      const ws = getWindowWorkspace(win);
      let group = normalByWorkspace.get(ws);
      if (!group) {
        group = { wins: [], sizes: [] };
        normalByWorkspace.set(ws, group);
      }
      group.wins.push(win);
      const custom = customRects.get(win);
      const inlineW = parsePx(win.style.width);
      const inlineH = parsePx(win.style.height);
      const hasCustomSize = win.dataset.resized === "true" || inlineW !== null || inlineH !== null;
      const preferredHeight = hasCustomSize
        ? clamp(custom?.height ?? inlineH ?? size.height, size.minHeight, size.maxHeight)
        : Math.min(size.height, Math.max(size.minHeight, available - firstRow));
      const preferredWidth = hasCustomSize
        ? clamp(
            custom?.width ?? inlineW ?? size.width,
            Math.min(size.minWidth, width),
            Math.min(size.maxWidth, width),
          )
        : size.width;
      group.sizes.push({ ...size, width: preferredWidth, height: preferredHeight });
    }

    if (wide) {
      const pendingWrites = [];
      for (const { wins, sizes } of normalByWorkspace.values()) {
        const slots = arrangeApps(sizes, width);
        wins.forEach((win, i) => {
          const size = toolSize(win.dataset.appId);
          const slot = slots[i];
          const custom = customRects.get(win);
          const inlineW = parsePx(win.style.width);
          const inlineH = parsePx(win.style.height);
          const preserveInline = win.dataset.resized === "true" || inlineW !== null || inlineH !== null;
          const fallbackLeft = Number.parseFloat(win.style.left);
          const fallbackTop = Number.parseFloat(win.style.top);
          const rect = clampWindowRect(
            {
              left:
                win.dataset.moved === "true"
                  ? (custom?.left ?? (Number.isFinite(fallbackLeft) ? fallbackLeft : win.offsetLeft))
                  : slot.left,
              top:
                win.dataset.moved === "true"
                  ? (custom?.top ?? (Number.isFinite(fallbackTop) ? fallbackTop : win.offsetTop))
                  : firstRow + slot.top,
              width: preserveInline ? (custom?.width ?? inlineW ?? slot.width) : slot.width,
              height: sizes[i].height,
            },
            width,
            size,
          );
          pendingWrites.push([win, rect, preserveInline]);
        });
      }
      for (const [win, rect, preserveInline] of pendingWrites) {
        applyWindowRect(win, rect, preserveInline);
      }
    }
  }
  fitHeight();
}

/** Keep saved folder positions separate from the temporary app windows. */
function layout() {
  if (!desktop) return;
  if (!draggable.matches) {
    exitKeyboardMode({ commit: true });
    closeWindowMenu();
    showSnapPreview(null);
  }
  desktop.classList.toggle("is-draggable", draggable.matches);
  if (!draggable.matches) return layoutApps();
  const saved = loadPositions();
  const desktopWidth = desktop.clientWidth;
  const folderMetrics = folders.map((w) => ({
    w,
    width: w.offsetWidth,
    height: w.offsetHeight,
  }));
  const placements = folderMetrics.map(({ w, width, height }, i) => {
    const fallback = { x: i === 0 ? 16 : desktopWidth - width - 16, y: 16 + i * 56 };
    const pos = Object.hasOwn(saved, w.id) ? saved[w.id] : null;
    const { x, y } = Number.isFinite(pos?.x) && Number.isFinite(pos?.y) ? pos : fallback;
    const left = clamp(x, 0, desktopWidth - width);
    const top = Math.max(0, y);
    return { w, left, top, bottom: top + height };
  });
  for (const { w, left, top } of placements) {
    w.style.left = `${left}px`;
    w.style.top = `${top}px`;
  }
  if (apps().length === 0) {
    const bottoms = placements
      .filter(({ w }) => !w.hidden && w.dataset.workspaceInactive !== "true")
      .map(({ bottom }) => bottom);
    const bottom = bottoms.length ? Math.max(...bottoms) : 0;
    const nextMinHeight = `${Math.max(280, bottom + 24)}px`;
    if (lastMinHeight !== nextMinHeight) {
      lastMinHeight = nextMinHeight;
      desktop.style.minHeight = nextMinHeight;
    }
    return;
  }
  layoutApps();
}

function initInteractions() {
  desktop.addEventListener("pointerdown", (e) => {
    closeWindowMenu();
    const win = e.target.closest(".desktop-window");
    if (!win) return;
    if (keyboardMode && keyboardMode.win !== win) exitKeyboardMode({ commit: true });
    const changedActive = activeDesktopWindow !== win;
    activate(win, { focusElement: false });
    if (changedActive && win.classList.contains("app-window")) emitChange();

    if (!draggable.matches || e.button !== 0) return;

    const resizeHandle = e.target.closest(".app-resize");
    if (resizeHandle && win.classList.contains("app-window") && win.dataset.mode !== "maximized") {
      e.preventDefault();
      const edge = resizeHandle.dataset.edge;
      const startRect = { left: win.offsetLeft, top: win.offsetTop, width: win.offsetWidth, height: win.offsetHeight };
      const start = { px: e.clientX, py: e.clientY };
      const size = toolSize(win.dataset.appId);
      desktop.classList.add("is-interacting");
      try {
        resizeHandle.setPointerCapture(e.pointerId);
      } catch {
        /* ignore synthetic pointer capture failure */
      }
      const move = (ev) => {
        if ((win.dataset.mode || "normal") !== "normal") {
          win.dataset.mode = "normal";
          updateWindowChrome(win);
        }
        const next = computeResizeRect(
          startRect,
          edge,
          ev.clientX - start.px,
          ev.clientY - start.py,
          desktop.clientWidth,
          size,
        );
        win.dataset.moved = "true";
        win.dataset.resized = "true";
        customRects.set(win, next);
        win.style.setProperty("--app-width", `${next.width}px`);
        win.style.setProperty("--app-height", `${next.height}px`);
        win.style.width = `${next.width}px`;
        win.style.height = `${next.height}px`;
        win.style.left = `${next.left}px`;
        win.style.top = `${next.top}px`;
      };
      const stop = () => {
        desktop.classList.remove("is-interacting");
        resizeHandle.removeEventListener("pointermove", move);
        resizeHandle.removeEventListener("pointerup", stop);
        resizeHandle.removeEventListener("pointercancel", stop);
        fitHeight();
        emitChange();
      };
      resizeHandle.addEventListener("pointermove", move);
      resizeHandle.addEventListener("pointerup", stop);
      resizeHandle.addEventListener("pointercancel", stop);
      return;
    }

    const bar = e.target.closest(".title-bar");
    if (!bar || e.target.closest(".app-actions")) return;
    e.preventDefault(); // no text selection while dragging
    const start = { px: e.clientX, py: e.clientY, x: win.offsetLeft, y: win.offsetTop, w: win.offsetWidth };
    let dragged = false;
    let snapZone = null;
    try {
      bar.setPointerCapture(e.pointerId); // keep getting moves even if the pointer outruns the bar
    } catch {
      /* no live pointer (synthetic events): dragging still works while over the bar */
    }
    const move = (ev) => {
      const dx = ev.clientX - start.px;
      const dy = ev.clientY - start.py;
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      if (!dragged) {
        dragged = true;
        desktop.classList.add("is-interacting");
        if (win.classList.contains("app-window") && (win.dataset.mode || "normal") !== "normal") {
          const size = toolSize(win.dataset.appId);
          win.dataset.mode = "normal";
          restoreNormalRect(win);
          if (win.dataset.resized !== "true") {
            const fallbackW = clamp(
              size.width,
              Math.min(size.minWidth, desktop.clientWidth),
              Math.min(size.maxWidth, desktop.clientWidth),
            );
            const fallbackH = clamp(size.height, size.minHeight, size.maxHeight);
            win.style.setProperty("--app-width", `${fallbackW}px`);
            win.style.setProperty("--app-height", `${fallbackH}px`);
          } else {
            const r = customRects.get(win);
            if (r) {
              win.style.setProperty("--app-width", `${r.width}px`);
              win.style.setProperty("--app-height", `${r.height}px`);
            }
          }
          updateWindowChrome(win);
          const desktopRect = desktop.getBoundingClientRect();
          const newW = win.offsetWidth || size.width;
          start.x = clamp(ev.clientX - desktopRect.left - newW / 2, 0, Math.max(0, desktop.clientWidth - newW));
          start.px = ev.clientX;
        }
      }
      if (win.classList.contains("app-window")) {
        win.dataset.moved = "true";
        snapZone = detectSnapZoneWithCorners(ev.clientX, ev.clientY, desktop.getBoundingClientRect());
        showSnapPreview(snapZone);
      }
      const left = clamp(start.x + ev.clientX - start.px, 0, Math.max(0, desktop.clientWidth - win.offsetWidth));
      const top = Math.max(0, start.y + ev.clientY - start.py);
      win.style.left = `${left}px`;
      win.style.top = `${top}px`;
      if (win.classList.contains("app-window")) {
        customRects.set(win, { left, top, width: win.offsetWidth, height: win.offsetHeight });
      }
    };
    const stop = () => {
      desktop.classList.remove("is-interacting");
      showSnapPreview(null);
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", stop);
      bar.removeEventListener("pointercancel", stop);
      if (dragged && win.classList.contains("app-window") && snapZone) {
        if (snapZone === "top") shell.maximize(win);
        else shell.snap(win, snapZone);
        return;
      }
      if (dragged && folders.includes(win)) savePositions();
      fitHeight();
      if (dragged && win.classList.contains("app-window")) emitChange();
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", stop);
    bar.addEventListener("pointercancel", stop);
  });

  desktop.addEventListener("dblclick", (e) => {
    if (!draggable.matches) return;
    const bar = e.target.closest(".app-window > .title-bar");
    if (!bar || e.target.closest(".app-actions")) return;
    const win = bar.closest(".app-window");
    if (!win) return;
    if (win.dataset.mode === "maximized") shell.restore(win);
    else shell.maximize(win);
  });

  desktop.addEventListener("contextmenu", (e) => {
    const bar = e.target.closest(".app-window > .title-bar");
    if (!bar || e.target.closest(".app-actions")) return;
    const win = bar.closest(".app-window");
    if (!win) return;
    e.preventDefault();
    toggleWindowMenu(win, win.querySelector(".app-menu-btn"), { x: e.clientX, y: e.clientY });
  });

  // Keyboard users bring a window forward by tabbing into it.
  desktop.addEventListener("focusin", (e) => {
    const win = e.target.closest(".desktop-window");
    if (!win) return;
    const changed = activeDesktopWindow !== win;
    activate(win, { focusElement: false });
    if (changed && win.classList.contains("app-window")) emitChange();
  });

  document.addEventListener("pointerdown", (e) => {
    if (openWindowMenu && !openWindowMenu.menu.contains(e.target) && !openWindowMenu.anchor?.contains?.(e.target)) {
      closeWindowMenu();
    }
    if (keyboardMode && !keyboardMode.win.contains(e.target)) {
      exitKeyboardMode({ commit: true });
    }
  });

  document.addEventListener("keydown", (e) => handleKeyboardShortcut(e));
}

function initTaskbarDesktopControls() {
  taskbarEl = document.querySelector(".taskbar");
  if (!taskbarEl) return;

  taskbarWindowsEl = el("div", { className: "taskbar-windows" });
  const tray = taskbarEl.querySelector(".tray");
  if (tray) taskbarEl.insertBefore(taskbarWindowsEl, tray);
  else taskbarEl.append(taskbarWindowsEl);

  showDesktopBtn = el(
    "button",
    {
      type: "button",
      className: "show-desktop-btn",
      ariaLabel: "Show desktop",
      title: "Show desktop (minimize/restore all)",
    },
    controlIcon("desktop"),
    el("span", { className: "show-desktop-label", textContent: "Show desktop" }),
  );
  showDesktopBtn.setAttribute("aria-pressed", "false");
  showDesktopBtn.addEventListener("click", () => void toggleShowDesktop());

  if (tray) tray.append(showDesktopBtn);
  else taskbarEl.append(showDesktopBtn);
}

document.addEventListener("DOMContentLoaded", async () => {
  if (!desktop) return;
  renderFolders();
  initTaskbarDesktopControls();
  layout();
  initInteractions();
  document.addEventListener("click", launch, true);
  // WebKit may report the grid's intrinsic width until the page styles and icons load.
  window.addEventListener("load", layout, { once: true });
  draggable.addEventListener("change", layout);
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layout, 100);
  });
  // A folder bookmark also works when apps are already open on this page.
  const showFolder = () =>
    activate(folders.find((w) => w.id === location.hash.slice(1)) ?? folders[0]);
  window.addEventListener("hashchange", showFolder);
  showFolder();

  const controls = installControls(shell);
  installFiles(shell);
  await installWorkspaceBar(shell);
  const layouts = el("button", { textContent: "Layouts", id: "workspace-layouts" });
  layouts.setAttribute("aria-haspopup", "dialog");
  document.getElementById("workspace-bar")?.append(layouts);
  layouts.onclick = async () => {
    layouts.disabled = true;
    try {
      const { showLayouts } = await import("./named-layouts.js");
      layouts.disabled = false;
      layouts.focus();
      showLayouts(shell);
    } catch {
      layouts.disabled = false;
      alert("Could not open layouts. Please retry.");
    }
  };
  const commands = el("button", { id: "workspace-commands", textContent: "Commands",
    title: "Search commands (Alt + Shift + F)" });
  commands.setAttribute("aria-haspopup", "dialog");
  commands.setAttribute("aria-keyshortcuts", "Alt+Shift+f");
  layouts.after(commands);
  commands.onclick = async () => {
    const returnFocus =
      commands.__astraReturnFocus ??
      (document.activeElement && document.activeElement !== document.body
        ? document.activeElement
        : commands);
    delete commands.__astraReturnFocus;
    commands.disabled = true;
    try {
      const { showPalette } = await import("./command-palette.js");
      if (!document.querySelector("dialog[open], .astra-dialog:not([hidden])")) {
        showPalette(shell, controls, { returnFocus });
      }
    } catch {
      alert("Commands unavailable. Please try again.");
    } finally {
      commands.disabled = false;
    }
  };
  await installSession(shell);

  const universeBar = document.getElementById("universe-bar");
  const universeOpenBtn = document.getElementById("universe-open");
  if (universeBar && universeOpenBtn) {
    universeBar.hidden = false;
    universeOpenBtn.hidden = false;
    let universeBoot = null;
    let universeOpening = false;
    const ensureUniverse = () => {
      if (!universeBoot) {
        universeBoot = import("../universe/universe.js")
          .then(({ installUniverse }) => installUniverse?.(shell) ?? null)
          .catch(() => {
            universeBoot = null;
            return null;
          });
      }
      return universeBoot;
    };
    universeOpenBtn.addEventListener("pointerenter", () => void ensureUniverse(), { once: true });
    universeOpenBtn.addEventListener("focus", () => void ensureUniverse(), { once: true });
    universeOpenBtn.addEventListener(
      "click",
      async (e) => {
        if (universeOpenBtn.dataset.universeWired === "true") return;
        e.preventDefault();
        if (universeOpening) return;
        universeOpening = true;
        try {
          const handle = await ensureUniverse();
          if (handle) {
            universeOpenBtn.dataset.universeWired = "true";
            handle.open?.();
          }
        } finally {
          universeOpening = false;
        }
      },
      { capture: true },
    );
  }
});
