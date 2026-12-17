// The Tools desktop hosts folders and independent instances of window-enabled apps.
import { TOOLS, createInstance, toolsFor } from "./tools.js";
import { el, toolLink } from "./dom.js";
import { positionApps } from "./app-layout.js";

const POSITIONS_KEY = "christopia:desktop";
const draggable = window.matchMedia("(min-width: 900px) and (pointer: fine)");

const desktop = document.getElementById("desktop");
const windows = () => [...desktop.querySelectorAll(".desktop-window")];
const folders = windows(); // only the two original folders have saved positions
let zTop = 1;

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

/** Bring a window to the front; the others get 98's grey "inactive" title bar. */
function activate(win) {
  win.style.zIndex = ++zTop;
  for (const w of windows()) w.querySelector(".title-bar").classList.toggle("inactive", w !== win);
}

/** Each frame owns its inputs and results. Opening or closing a sibling never rebuilds it. */
function openApp(tool, launcher) {
  const { instanceId, title } = createInstance(tool.id);
  const heading = el(
    "h2",
    { className: "title-bar-text", id: `${instanceId}-heading` },
    el("img", { src: tool.icon, alt: "", width: 16, height: 16 }),
    title,
  );
  const standalone = el("a", {
    href: tool.href,
    target: "_blank",
    rel: "noopener",
    textContent: "Open in new tab",
  });
  const close = el("button", {
    className: "app-close",
    type: "button",
    textContent: "Close",
    ariaLabel: `Close ${title}`,
  });
  const actions = el("div", { className: "app-actions" }, standalone, close);
  const frame = el("iframe", { className: "app-frame", title, src: tool.href });
  const win = el(
    "section",
    { className: "window desktop-window app-window", id: instanceId, tabIndex: -1 },
    el("div", { className: "title-bar" }, heading, actions),
    frame,
  );
  win.dataset.appId = tool.id;
  win.setAttribute("aria-labelledby", heading.id);

  // Events inside a frame don't bubble to the desktop. Listen on its own document.
  frame.addEventListener("load", () => {
    const raise = () => activate(win);
    frame.contentDocument?.addEventListener("pointerdown", raise, true);
    frame.contentDocument?.addEventListener("focusin", raise, true);
  });
  close.addEventListener("click", () => {
    win.remove();
    layoutApps();
    launcher.focus();
  });
  desktop.append(win);
  layoutApps();
  win.focus({ preventScroll: true });
  win.scrollIntoView({ block: draggable.matches ? "nearest" : "start" });
}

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
  openApp(tool, launcher);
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

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

/** The desktop must be tall enough to hold its absolutely positioned windows. */
function fitHeight() {
  const bottom = Math.max(...windows().map((w) => w.offsetTop + w.offsetHeight));
  desktop.style.minHeight = `${bottom + 24}px`;
}

function layoutApps() {
  positionApps(desktop, folders);
  if (draggable.matches) fitHeight();
  else desktop.style.minHeight = "";
}

/** Keep saved folder positions separate from the temporary app windows. */
function layout() {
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

function initDragging() {
  desktop.addEventListener("pointerdown", (e) => {
    const win = e.target.closest(".desktop-window");
    if (!win) return;
    activate(win);
    const bar = e.target.closest(".title-bar");
    if (!bar || e.target.closest(".app-actions") || !draggable.matches || e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    const start = { px: e.clientX, py: e.clientY, x: win.offsetLeft, y: win.offsetTop };
    try {
      bar.setPointerCapture(e.pointerId); // keep getting moves even if the pointer outruns the bar
    } catch {
      /* no live pointer (synthetic events): dragging still works while over the bar */
    }
    const move = (ev) => {
      if (win.classList.contains("app-window")) win.dataset.moved = "true";
      win.style.left = `${clamp(start.x + ev.clientX - start.px, 0, desktop.clientWidth - win.offsetWidth)}px`;
      win.style.top = `${Math.max(0, start.y + ev.clientY - start.py)}px`;
    };
    const stop = () => {
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("pointerup", stop);
      bar.removeEventListener("pointercancel", stop);
      if (folders.includes(win)) savePositions();
      fitHeight();
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", stop);
    bar.addEventListener("pointercancel", stop);
  });
  // Keyboard users bring a window forward by tabbing into it.
  desktop.addEventListener("focusin", (e) => {
    const win = e.target.closest(".desktop-window");
    if (win) activate(win);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  renderFolders();
  layout();
  initDragging();
  document.addEventListener("click", launch, true);
  // WebKit may report the grid's intrinsic width until the page styles and icons load.
  window.addEventListener("load", layout, { once: true });
  draggable.addEventListener("change", layout);
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layout, 150);
  });
  // A folder bookmark also works when apps are already open on this page.
  const showFolder = () =>
    activate(folders.find((w) => w.id === location.hash.slice(1)) ?? folders[0]);
  window.addEventListener("hashchange", showFolder);
  showFolder();
});
