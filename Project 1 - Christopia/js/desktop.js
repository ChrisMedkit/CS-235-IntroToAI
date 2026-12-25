// The Tools desktop hosts folders and independent instances of window-enabled apps.
import { TOOLS, createInstance, toolsFor } from "./tools.js";
import { el, toolLink } from "./dom.js";
import {
  clamp,
  computeMaximizeRect,
  computeResizeRect,
  computeSnapRect,
  detectSnapZone,
  positionApps,
  toolSize,
  usableDesktopHeight,
} from "./app-layout.js";
import { installControls } from "./controls.js";
import { installFiles } from "./files.js";
import { installSession } from "./session.js";

const POSITIONS_KEY = "christopia:desktop";
const RESIZE_EDGES = ["n", "s", "e", "w", "nw", "ne", "sw", "se"];
const SVG_NS = "http://www.w3.org/2000/svg";
const draggable = window.matchMedia("(min-width: 900px) and (pointer: fine)");

const desktop = document.getElementById("desktop");
const windows = () => (desktop ? [...desktop.querySelectorAll(".desktop-window")] : []);
const apps = () => (desktop ? [...desktop.querySelectorAll("section.app-window")] : []);
const folders = windows(); // only the two original folders have saved positions

let zTop = 1;
let activeDesktopWindow = null;
let focusOrder = [];
let showDesktopActive = false;
let showDesktopSavedActive = null;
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
const titleBars = new WeakMap();
const titleLabels = new WeakMap();
const taskButtonState = new WeakMap();
const showDesktopSaved = new Set();
const taskButtons = new Map();

let taskbarEl = null;
let taskbarWindowsEl = null;
let showDesktopBtn = null;

function parsePx(value) {
  if (typeof value !== "string" || !value.endsWith("px")) return null;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

function getTitleBar(win) {
  if (!win) return null;
  let bar = titleBars.get(win);
  if (!bar) {
    bar = win.querySelector?.(".title-bar") ?? null;
    if (bar) titleBars.set(win, bar);
  }
  return bar;
}

function getTitle(win) {
  if (!win) return "Application";
  let label = titleLabels.get(win);
  if (label === undefined) {
    label = win.querySelector?.(".app-title-label") ?? null;
    titleLabels.set(win, label);
  }
  return (
    label?.textContent ||
    getTitleBar(win)?.querySelector?.(".title-bar-text")?.textContent?.trim() ||
    win.id ||
    "Application"
  );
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

function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  const tag = target.tagName?.toUpperCase?.() ?? "";
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(target.isContentEditable);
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

function makeSvg(viewBox, width, height, nodes) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, attrs] of nodes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    svg.append(node);
  }
  return svg;
}

function controlIcon(kind) {
  switch (kind) {
    case "menu":
      return makeSvg("0 0 10 10", 10, 10, [["path", { d: "M2 3h6L5 7z", fill: "currentColor" }]]);
    case "minimize":
      return makeSvg("0 0 10 10", 10, 10, [
        ["rect", { x: "1", y: "7", width: "8", height: "2", fill: "currentColor" }],
      ]);
    case "maximize":
      return makeSvg("0 0 10 10", 10, 10, [
        ["path", { d: "M1 1h8v8H1V1zm1 2v5h6V3H2z", fill: "currentColor" }],
      ]);
    case "restore":
      return makeSvg("0 0 10 10", 10, 10, [
        [
          "path",
          {
            d: "M3 1h6v6H7v2H1V3h2V1zm1 2v1h3v2h1V3H4zM2 5v3h4V5H2z",
            fill: "currentColor",
          },
        ],
      ]);
    case "close":
      return makeSvg("0 0 10 10", 10, 10, [
        [
          "path",
          {
            d: "M2 2l6 6m0-6l-6 6",
            stroke: "currentColor",
            "stroke-width": "1.6",
            "stroke-linecap": "square",
            fill: "none",
          },
        ],
      ]);
    case "desktop":
      return makeSvg("0 0 12 12", 12, 12, [
        [
          "path",
          {
            d: "M1 2h10v7H1V2zm1 1v5h8V3H2zm2 7h4v1H4v-1z",
            fill: "currentColor",
          },
        ],
      ]);
  }
}

function emitChange() {
  document.dispatchEvent(new CustomEvent("astra:change"));
}

/** Each folder's icons and object count come from TOOLS, so a new tool appears by itself. */
function renderFolders() {
  for (const grid of desktop.querySelectorAll(".icon-grid[data-category]")) {
    const tools = toolsFor(grid.dataset.category);
    grid.replaceChildren(
      ...tools.map((tool) => {
        const img = el("img", { src: tool.icon, alt: "", width: 48, height: 48 });
        const label = el("span", { textContent: tool.name });
        return el("li", {}, toolLink(tool, img, label));
      }),
    );
    const count = desktop.querySelector(`[data-count="${grid.dataset.category}"]`);
    if (count) count.textContent = `${tools.length} object${tools.length === 1 ? "" : "s"}`;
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
  const hasApps = currentApps.length > 0;
  if (taskbarEl.classList.contains("has-apps") !== hasApps) {
    taskbarEl.classList.toggle("has-apps", hasApps);
  }
  desktop?.classList.toggle("has-many-apps", currentApps.length >= 4);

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

    const pressed = win === activeDesktopWindow && !win.hidden;
    const minimized = win.hidden;
    const dirty = win.dataset.dirty === "true" && win.dataset.appId !== "journal";
    const prev = taskButtonState.get(win);
    if (!prev || prev.pressed !== pressed) {
      btn.setAttribute("aria-pressed", String(pressed));
    }
    if (!prev || prev.minimized !== minimized) {
      btn.dataset.minimized = minimized ? "true" : "false";
    }
    if (!prev || prev.dirty !== dirty) {
      if (dirty) btn.dataset.dirty = "true";
      else delete btn.dataset.dirty;
    }
    if (!prev || prev.dirty !== dirty || prev.title !== title) {
      btn.title = dirty ? `${title} (unsaved changes)` : title;
    }
    if (
      !prev ||
      prev.pressed !== pressed ||
      prev.minimized !== minimized ||
      prev.dirty !== dirty ||
      prev.title !== title
    ) {
      taskButtonState.set(win, { pressed, minimized, dirty, title });
    }
  }

  if (showDesktopBtn) {
    const showStr = String(showDesktopActive);
    if (showDesktopBtn.getAttribute("aria-pressed") !== showStr) {
      showDesktopBtn.setAttribute("aria-pressed", showStr);
    }
  }
}

/** Bring a window to the front; the others get 98's grey "inactive" title bar. */
function activate(win, { focusElement = false } = {}) {
  if (win && !win.isConnected) return;
  const prev = activeDesktopWindow;
  if (win && (win !== prev || !win.style.zIndex)) {
    win.style.zIndex = ++zTop;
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
    if (!win.hidden) {
      showDesktopActive = false;
      showDesktopSaved.clear();
      showDesktopSavedActive = null;
    }
    if (focusElement && !win.contains(document.activeElement)) {
      win.focus({ preventScroll: true });
    }
  }

  syncTaskbar();
}

function nextVisibleApp(excludeWin = null) {
  for (let i = focusOrder.length - 1; i >= 0; i--) {
    const candidate = focusOrder[i];
    if (candidate !== excludeWin && candidate.isConnected && !candidate.hidden) {
      return candidate;
    }
  }
  return apps().find((w) => w !== excludeWin && !w.hidden) ?? null;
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
      : computeSnapRect(zone, width, height);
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

  const mode = win.dataset.mode || "normal";
  const wide = draggable.matches;
  const items = [
    {
      label: "Restore",
      shortcut: "Alt+F5",
      disabled: !win.hidden && mode === "normal",
      action: () => shell.restore(win),
    },
    {
      label: "Move",
      shortcut: "Arrows",
      disabled: !wide || win.hidden,
      action: () => startKeyboardMode(win, "move"),
    },
    {
      label: "Resize",
      shortcut: "Arrows",
      disabled: !wide || win.hidden || mode === "maximized",
      action: () => startKeyboardMode(win, "resize"),
    },
    {
      label: "Snap Left",
      shortcut: "Alt+←",
      disabled: !wide,
      action: () => shell.snap(win, "left"),
    },
    {
      label: "Snap Right",
      shortcut: "Alt+→",
      disabled: !wide,
      action: () => shell.snap(win, "right"),
    },
    {
      label: "Minimize",
      shortcut: "Alt+F9",
      disabled: win.hidden,
      action: () => void shell.minimize(win),
    },
    {
      label: "Maximize",
      shortcut: "Alt+↑",
      disabled: mode === "maximized",
      action: () => shell.maximize(win),
    },
    "separator",
    {
      label: "Close",
      shortcut: "Alt+F4",
      action: () => void shell.close(win),
    },
  ];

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
    const btn = el(
      "button",
      { type: "button", role: "menuitem", disabled: Boolean(entry.disabled) },
      el("span", { textContent: entry.label }),
      entry.shortcut ? el("span", { className: "menu-shortcut", textContent: entry.shortcut }) : "",
    );
    btn.addEventListener("click", () => {
      closeWindowMenu();
      entry.action();
    });
    menu.append(btn);
  }

  menu.addEventListener("keydown", (e) => {
    const enabled = [...menu.querySelectorAll('button[role="menuitem"]:not(:disabled)')];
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
  menu.querySelector('button[role="menuitem"]:not(:disabled)')?.focus();
}

function confirmUnsavedClose(win) {
  const title = getTitle(win);
  const headingId = `${win.id}-unsaved-heading`;
  const msgId = `${win.id}-unsaved-msg`;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (confirmed) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      dialog.remove();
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
  if (e.defaultPrevented) return;
  if (document.getElementById("universe-dialog")?.open) return;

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
function openApp(appId, { launcher } = {}) {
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
  win.setAttribute("aria-labelledby", heading.id);

  let resolveReady;
  let rejectReady;
  win.ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  const ac = new AbortController();
  const observer = new MutationObserver(() => syncTaskbar());
  observer.observe(win, { attributes: true, attributeFilter: ["data-dirty"] });
  winControllers.set(win, { ac, observer });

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
      attachFrameListeners(win, frame, ac.signal);
      resolveReady(win);
    },
    { signal: ac.signal },
  );
  frame.addEventListener(
    "error",
    () => rejectReady(new Error(`Failed to load ${tool.href}`)),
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

  layoutApps();
  activate(win, { focusElement: true });
  scrollWindowIntoView(win);
  emitChange();
  return win;
}

function scrollWindowIntoView(win) {
  if (!win?.isConnected || win.hidden) return;
  requestAnimationFrame(() => {
    if (!win.isConnected || win.hidden) return;
    if (draggable.matches) {
      const rect = win.getBoundingClientRect();
      if (rect.top >= 52 && rect.bottom <= window.innerHeight - 40) return;
      win.scrollIntoView({ block: "nearest" });
    } else {
      win.scrollIntoView({ block: "start" });
    }
  });
}

function focusWindow(win, { focusElement = true } = {}) {
  if (!win?.isConnected || !win.classList.contains("app-window")) return null;
  let changed = activeDesktopWindow !== win;
  if (win.hidden) {
    win.hidden = false;
    void Promise.resolve(getFrameWindow(win)?.christopiaResume?.()).catch(() => {});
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

  const allowed = await getFrameWindow(win)?.christopiaSuspend?.();
  if (allowed === false) return false;

  const hadFocus = isFocusInsideWindow(win);
  if (openWindowMenu?.win === win) closeWindowMenu();
  if (keyboardMode?.win === win) exitKeyboardMode({ commit: true });

  win.hidden = true;
  const fallback = nextVisibleApp(win);
  activate(fallback, { focusElement: false });
  fitHeight();

  if (moveFocusToTaskbar && hadFocus) {
    const taskBtn = taskButtons.get(win);
    if (taskBtn?.isConnected) taskBtn.focus();
  }
  emitChange();
  return true;
}

function restoreWindow(win) {
  if (!win?.isConnected || !win.classList.contains("app-window")) return null;
  let changed = false;
  let modeChanged = false;

  if (win.hidden) {
    win.hidden = false;
    void Promise.resolve(getFrameWindow(win)?.christopiaResume?.()).catch(() => {});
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
  if (win.hidden) {
    win.hidden = false;
    void Promise.resolve(getFrameWindow(win)?.christopiaResume?.()).catch(() => {});
  }
  if ((win.dataset.mode || "normal") === "normal") snapshotNormalRect(win);
  win.dataset.mode = mode;
  win.style.width = "";
  win.style.height = "";
  updateWindowChrome(win);
  layoutApps();
  activate(win, { focusElement: true });
  scrollWindowIntoView(win);
  emitChange();
  return win;
}

function maximizeWindow(win) {
  return setWindowMode(win, "maximized");
}

function snapWindow(win, side) {
  if (side !== "left" && side !== "right") return null;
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
    winControllers.delete(win);
    customRects.delete(win);
    savedNormalRects.delete(win);
    launchers.delete(win);
    showDesktopSaved.delete(win);
    if (showDesktopSavedActive === win) showDesktopSavedActive = null;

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
  const currentApps = apps();
  const visibleApps = currentApps.filter((w) => !w.hidden);

  if (visibleApps.length > 0) {
    showDesktopSaved.clear();
    for (const w of visibleApps) showDesktopSaved.add(w);
    showDesktopSavedActive = shell.active();
    for (const w of visibleApps) {
      await minimizeWindow(w, { moveFocusToTaskbar: false });
    }
    showDesktopActive = apps().some((w) => !w.hidden) === false && showDesktopSaved.size > 0;
    syncTaskbar();
    return;
  }

  const toRestore = [...showDesktopSaved].filter((w) => w.isConnected && w.hidden);
  const targets = toRestore.length ? toRestore : currentApps.filter((w) => w.hidden);
  const preferredActive =
    showDesktopSavedActive && showDesktopSavedActive.isConnected ? showDesktopSavedActive : targets[targets.length - 1];

  showDesktopSaved.clear();
  showDesktopSavedActive = null;
  showDesktopActive = false;

  for (const w of targets) {
    w.hidden = false;
    void Promise.resolve(getFrameWindow(w)?.christopiaResume?.()).catch(() => {});
  }
  layoutApps();
  if (preferredActive?.isConnected) {
    activate(preferredActive, { focusElement: true });
  } else {
    syncTaskbar();
  }
  if (targets.length) emitChange();
}

const shell = {
  apps,
  active: () =>
    activeDesktopWindow?.isConnected &&
    activeDesktopWindow.classList.contains("app-window") &&
    !activeDesktopWindow.hidden
      ? activeDesktopWindow
      : null,
  enabled: (appId) => TOOLS.some((t) => t.id === appId && t.lifecycle.launch === "window"),
  open: openApp,
  focus: focusWindow,
  close: closeWindow,
  minimize: minimizeWindow,
  restore: restoreWindow,
  maximize: maximizeWindow,
  snap: snapWindow,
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
  const link = event.target.closest("#desktop a[data-app-id], #start-menu a[data-app-id]");
  if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin)
    return;
  const tool = TOOLS.find((item) => item.id === link.dataset.appId);
  if (tool?.lifecycle.launch !== "window") return;
  const launcher = desktop.contains(link) ? link : document.querySelector(".start-button");
  if (!launcher) return;
  shell.open(tool.id, { launcher });
  event.preventDefault();
}

function loadPositions() {
  try {
    return JSON.parse(localStorage.getItem(POSITIONS_KEY)) ?? {};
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
    .filter((w) => !w.hidden)
    .map((w) => w.offsetTop + w.offsetHeight);
  const bottom = bottoms.length ? Math.max(...bottoms) : 0;
  const nextMinHeight = `${Math.max(280, bottom + 24)}px`;
  if (lastMinHeight !== nextMinHeight) {
    lastMinHeight = nextMinHeight;
    desktop.style.minHeight = nextMinHeight;
  }
}

function layoutApps() {
  if (!desktop) return;
  positionApps(desktop, folders, customRects);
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
  folders.forEach((w, i) => {
    const fallback = { x: i === 0 ? 16 : desktop.clientWidth - w.offsetWidth - 16, y: 16 + i * 56 };
    const { x, y } = saved[w.id] ?? fallback;
    w.style.left = `${clamp(x, 0, desktop.clientWidth - w.offsetWidth)}px`;
    w.style.top = `${Math.max(0, y)}px`;
  });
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
        snapZone = detectSnapZone(ev.clientX, ev.clientY, desktop.getBoundingClientRect());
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

  installControls(shell);
  installFiles(shell);
  await installSession(shell);

  const universeBar = document.getElementById("universe-bar");
  const universeOpenBtn = document.getElementById("universe-open");
  if (universeBar && universeOpenBtn) {
    universeBar.hidden = false;
    universeOpenBtn.hidden = false;
    let universeBoot = null;
    const ensureUniverse = () => {
      if (!universeBoot) {
        universeBoot = import("./universe.js")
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
    const warmUniverse = () => setTimeout(() => void ensureUniverse(), 0);
    if (document.readyState === "complete") warmUniverse();
    else window.addEventListener("load", warmUniverse, { once: true });
    universeOpenBtn.addEventListener(
      "click",
      async (e) => {
        if (universeOpenBtn.dataset.universeWired === "true") return;
        e.preventDefault();
        const handle = await ensureUniverse();
        if (handle) {
          universeOpenBtn.dataset.universeWired = "true";
          handle.open?.();
        }
      },
      { capture: true },
    );
  }
});
