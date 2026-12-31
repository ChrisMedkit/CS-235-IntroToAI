// Nonmodal single-instance glass-blue Win98 service windows for Home (Online & Assistant).
// Uses same-origin iframe embedded mode (#desktop .app-window > iframe.app-frame per core/shell/embedded.js),
// awaits window.christopiaClose() on close, and never places tokens in URLs.

const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_BASE_URL = "https://christopia.local/home.html";
const STACKED_BREAKPOINT_PX = 720;
const DOCK_CLEARANCE_PX = 42;
const MIN_TITLE_VISIBLE_PX = 36;

/**
 * Validate a same-origin relative window URL and reject any credentials, query strings, or fragments.
 * Ensures no auth tokens or secrets can ever be passed in iframe URLs.
 */
export function validateWindowHref(rawHref, baseHref = globalThis.location?.href ?? DEFAULT_BASE_URL) {
  if (typeof rawHref !== "string" || rawHref.trim().length === 0) {
    throw new Error("Window URL must be a non-empty relative path.");
  }
  const trimmed = rawHref.trim();
  const base = new URL(baseHref);
  let parsed;
  try {
    parsed = new URL(trimmed, base);
  } catch {
    throw new Error("Window URL is not valid.");
  }
  if (parsed.origin !== base.origin) {
    throw new Error("Window URL must be same-origin.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Window URL must not contain embedded credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("Window URL must not contain query parameters or fragments.");
  }
  return trimmed;
}

/**
 * Clamp window coordinates so the title bar and its action controls always remain reachable.
 */
export function clampWindowPosition({
  left,
  top,
  width,
  height = 0,
  viewportWidth,
  viewportHeight,
  minTitleVisible = MIN_TITLE_VISIBLE_PX,
}) {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 800;
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 600;
  const winW = Number.isFinite(width) && width > 0 ? width : 420;
  const maxLeft = Math.max(0, safeW - winW);
  const maxTop = Math.max(0, safeH - Math.max(minTitleVisible, Math.min(height, minTitleVisible)));
  return {
    left: Math.round(Math.min(Math.max(0, left), maxLeft)),
    top: Math.round(Math.min(Math.max(0, top), maxTop)),
  };
}

function createControlIcon(doc, kind) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 10 10");
  svg.setAttribute("width", "10");
  svg.setAttribute("height", "10");
  svg.setAttribute("aria-hidden", "true");

  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.4");
  if (kind === "minimize") {
    path.setAttribute("d", "M2 7.5H8");
  } else if (kind === "maximize") {
    path.setAttribute("d", "M2 2.2H8V8H2ZM2 3.4H8");
  } else if (kind === "restore") {
    path.setAttribute("d", "M3.2 2H8.2V6.8M1.8 3.6H6.8V8.4H1.8Z");
  } else {
    path.setAttribute("d", "M2.2 2.2L7.8 7.8M7.8 2.2L2.2 7.8");
  }
  svg.appendChild(path);
  return svg;
}

function makeEl(doc, tag, props = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key === "className") node.className = value;
    else if (key === "textContent") node.textContent = value;
    else if (key === "ariaLabel") node.setAttribute("aria-label", value);
    else if (key === "ariaHidden") node.setAttribute("aria-hidden", String(value));
    else if (key === "tabIndex") node.tabIndex = value;
    else node[key] = value;
  }
  for (const child of children) {
    if (child !== undefined && child !== null) node.append(child);
  }
  return node;
}

/**
 * Create a nonmodal single-instance service window manager bound to #desktop on Home.
 */
export function createServiceWindowManager({
  container = typeof document !== "undefined" ? document.getElementById("desktop") : null,
  doc = typeof document !== "undefined" ? document : null,
  win = typeof window !== "undefined" ? window : null,
  isStacked = null,
  onStateChange = () => {},
} = {}) {
  if (!doc) return null;

  let host = container;
  if (!host) {
    host = doc.getElementById?.("desktop") ?? null;
  }
  if (!host && doc.body) {
    host = makeEl(doc, "div", { id: "desktop", className: "service-windows-host" });
    host.setAttribute("aria-label", "Service windows");
    doc.body.append(host);
  }
  if (!host) return null;

  host.id = "desktop";
  host.classList.add("service-windows-host");

  const dock = makeEl(doc, "div", {
    className: "svc-window-dock",
    hidden: true,
  });
  dock.setAttribute("role", "region");
  dock.setAttribute("aria-label", "Open service windows");
  host.append(dock);

  const windows = new Map();
  const closingLocks = new Map();
  let topZ = 2;
  let activeId = null;

  function checkStacked() {
    if (typeof isStacked === "function") return Boolean(isStacked());
    if (win?.matchMedia) {
      return win.matchMedia(`(max-width: ${STACKED_BREAKPOINT_PX}px)`).matches;
    }
    return false;
  }

  function getHostBounds() {
    const rect = host.getBoundingClientRect?.();
    const width = rect && rect.width > 0 ? rect.width : win?.innerWidth ?? 960;
    const height = rect && rect.height > 0 ? rect.height : Math.max(320, (win?.innerHeight ?? 700) - 88);
    return {
      width,
      height: Math.max(120, height - DOCK_CLEARANCE_PX),
    };
  }

  function isFocusInside(elNode) {
    const active = doc.activeElement;
    return Boolean(active && elNode && (active === elNode || elNode.contains?.(active)));
  }

  function syncDock() {
    const entries = [...windows.values()];
    dock.hidden = entries.length === 0;
    for (const entry of entries) {
      const isMinimized = Boolean(entry.winEl.hidden);
      const isFocused = !isMinimized && activeId === entry.id;
      entry.dockBtn.setAttribute("aria-pressed", String(isFocused));
      entry.dockBtn.dataset.minimized = isMinimized ? "true" : "false";
      entry.dockBtn.textContent = isMinimized ? `${entry.title} (minimized)` : entry.title;
      entry.dockBtn.setAttribute(
        "aria-label",
        isMinimized ? `Restore ${entry.title}` : `Focus ${entry.title}`,
      );
      entry.winEl.classList.toggle("is-focused", isFocused);
    }
  }

  function emitChange() {
    syncDock();
    onStateChange(getState());
  }

  function bringToFront(id) {
    const entry = windows.get(id);
    if (!entry) return;
    topZ += 1;
    entry.winEl.style.zIndex = String(topZ);
    activeId = id;
    syncDock();
  }

  function updateMaximizeChrome(entry) {
    const isMax = entry.winEl.dataset.mode === "maximized";
    entry.maxBtn.setAttribute("aria-pressed", String(isMax));
    entry.maxBtn.setAttribute("aria-label", `${isMax ? "Restore" : "Maximize"} ${entry.title}`);
    entry.maxBtn.title = isMax ? "Restore" : "Maximize";
    entry.maxBtn.replaceChildren(createControlIcon(doc, isMax ? "restore" : "maximize"));
  }

  function placeWindow(entry, index) {
    if (checkStacked()) {
      entry.winEl.style.left = "";
      entry.winEl.style.top = "";
      return;
    }
    const bounds = getHostBounds();
    const winRect = entry.winEl.getBoundingClientRect?.();
    const width = winRect && winRect.width > 0 ? winRect.width : Math.min(520, bounds.width - 24);
    const height = winRect && winRect.height > 0 ? winRect.height : Math.min(440, bounds.height - 16);
    const offset = (index % 4) * 28;
    const desiredLeft = Math.max(16, Math.round((bounds.width - width) / 2) + offset - 20);
    const desiredTop = 16 + offset;
    const clamped = clampWindowPosition({
      left: desiredLeft,
      top: desiredTop,
      width,
      height,
      viewportWidth: bounds.width,
      viewportHeight: bounds.height,
    });
    entry.winEl.style.left = `${clamped.left}px`;
    entry.winEl.style.top = `${clamped.top}px`;
    entry.normalRect = { left: clamped.left, top: clamped.top };
  }

  function focusWindow(id, { focusElement = true } = {}) {
    const entry = windows.get(id);
    if (!entry) return null;
    if (entry.winEl.hidden) {
      return restoreWindow(id, { focusElement });
    }
    bringToFront(id);
    if (focusElement) {
      entry.winEl.focus?.({ preventScroll: false });
      if (checkStacked()) {
        entry.winEl.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
      }
    }
    emitChange();
    return entry.winEl;
  }

  function minimizeWindow(id) {
    const entry = windows.get(id);
    if (!entry || entry.winEl.hidden) return false;
    const wasFocused = activeId === id || isFocusInside(entry.winEl);
    entry.winEl.hidden = true;
    entry.winEl.dataset.minimized = "true";
    if (activeId === id) {
      activeId = null;
    }
    try {
      const frameWin = entry.frame.contentWindow;
      void Promise.resolve(frameWin?.christopiaSuspend?.()).catch(() => {});
    } catch {
      /* ignore cross-realm errors */
    }
    emitChange();
    if (wasFocused) {
      if (entry.dockBtn.isConnected) {
        entry.dockBtn.focus?.();
      } else if (entry.launcher?.isConnected) {
        entry.launcher.focus?.();
      }
    }
    return true;
  }

  function restoreWindow(id, { focusElement = true } = {}) {
    const entry = windows.get(id);
    if (!entry) return null;
    if (entry.winEl.hidden) {
      entry.winEl.hidden = false;
      delete entry.winEl.dataset.minimized;
      try {
        const frameWin = entry.frame.contentWindow;
        void Promise.resolve(frameWin?.christopiaResume?.()).catch(() => {});
      } catch {
        /* ignore */
      }
    } else if (entry.winEl.dataset.mode === "maximized") {
      entry.winEl.dataset.mode = "normal";
      if (entry.normalRect && !checkStacked()) {
        const bounds = getHostBounds();
        const winRect = entry.winEl.getBoundingClientRect?.();
        const clamped = clampWindowPosition({
          left: entry.normalRect.left,
          top: entry.normalRect.top,
          width: winRect?.width || 520,
          height: winRect?.height || 440,
          viewportWidth: bounds.width,
          viewportHeight: bounds.height,
        });
        entry.winEl.style.left = `${clamped.left}px`;
        entry.winEl.style.top = `${clamped.top}px`;
      } else {
        entry.winEl.style.left = "";
        entry.winEl.style.top = "";
      }
      updateMaximizeChrome(entry);
    }
    bringToFront(id);
    if (focusElement) {
      entry.winEl.focus?.({ preventScroll: false });
      if (checkStacked()) {
        entry.winEl.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
      }
    }
    emitChange();
    return entry.winEl;
  }

  function maximizeWindow(id) {
    const entry = windows.get(id);
    if (!entry) return null;
    if (entry.winEl.hidden) {
      entry.winEl.hidden = false;
      delete entry.winEl.dataset.minimized;
    }
    if (entry.winEl.dataset.mode !== "maximized" && !checkStacked()) {
      const left = Number.parseFloat(entry.winEl.style.left);
      const top = Number.parseFloat(entry.winEl.style.top);
      if (Number.isFinite(left) && Number.isFinite(top)) {
        entry.normalRect = { left, top };
      }
    }
    entry.winEl.dataset.mode = "maximized";
    entry.winEl.style.left = "";
    entry.winEl.style.top = "";
    updateMaximizeChrome(entry);
    bringToFront(id);
    entry.winEl.focus?.({ preventScroll: false });
    emitChange();
    return entry.winEl;
  }

  async function closeWindow(id) {
    const entry = windows.get(id);
    if (!entry) return false;
    if (closingLocks.has(id)) return closingLocks.get(id);

    const task = (async () => {
      let allowed = true;
      try {
        const result = await entry.frame.contentWindow?.christopiaClose?.();
        if (result === false) allowed = false;
      } catch {
        allowed = true;
      }
      if (!allowed || !windows.has(id)) return false;

      const wasFocused = activeId === id || isFocusInside(entry.winEl) || doc.activeElement === entry.dockBtn;
      entry.ac.abort();
      windows.delete(id);
      entry.winEl.remove();
      entry.dockBtn.remove();
      if (activeId === id) activeId = null;

      const remaining = [...windows.values()].filter((w) => !w.winEl.hidden);
      if (remaining.length > 0 && !activeId) {
        activeId = remaining[remaining.length - 1].id;
      }

      emitChange();

      if (wasFocused) {
        if (entry.launcher?.isConnected) {
          entry.launcher.focus?.();
        } else if (activeId && windows.get(activeId)) {
          windows.get(activeId).winEl.focus?.();
        }
      }
      return true;
    })();

    closingLocks.set(id, task);
    try {
      return await task;
    } finally {
      closingLocks.delete(id);
    }
  }

  function attachDrag(entry, titleBar) {
    let dragState = null;

    titleBar.addEventListener(
      "pointerdown",
      (event) => {
        if (event.button !== 0) return;
        if (event.target?.closest?.(".app-actions, a, button")) return;
        if (checkStacked() || entry.winEl.dataset.mode === "maximized") return;

        bringToFront(entry.id);
        const startLeft = Number.parseFloat(entry.winEl.style.left) || 0;
        const startTop = Number.parseFloat(entry.winEl.style.top) || 0;
        const rect = entry.winEl.getBoundingClientRect?.();
        dragState = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startLeft,
          startTop,
          width: rect?.width || 520,
          height: rect?.height || 440,
        };
        host.classList.add("is-interacting");
        titleBar.setPointerCapture?.(event.pointerId);
        event.preventDefault?.();
      },
      { signal: entry.ac.signal },
    );

    titleBar.addEventListener(
      "pointermove",
      (event) => {
        if (!dragState || event.pointerId !== dragState.pointerId) return;
        const bounds = getHostBounds();
        const clamped = clampWindowPosition({
          left: dragState.startLeft + (event.clientX - dragState.startX),
          top: dragState.startTop + (event.clientY - dragState.startY),
          width: dragState.width,
          height: dragState.height,
          viewportWidth: bounds.width,
          viewportHeight: bounds.height,
        });
        entry.winEl.style.left = `${clamped.left}px`;
        entry.winEl.style.top = `${clamped.top}px`;
        entry.normalRect = { left: clamped.left, top: clamped.top };
      },
      { signal: entry.ac.signal },
    );

    const endDrag = (event) => {
      if (!dragState || event.pointerId !== dragState.pointerId) return;
      dragState = null;
      host.classList.remove("is-interacting");
      titleBar.releasePointerCapture?.(event.pointerId);
    };

    titleBar.addEventListener("pointerup", endDrag, { signal: entry.ac.signal });
    titleBar.addEventListener("pointercancel", endDrag, { signal: entry.ac.signal });

    titleBar.addEventListener(
      "dblclick",
      (event) => {
        if (event.target?.closest?.(".app-actions, a, button")) return;
        if (entry.winEl.dataset.mode === "maximized") restoreWindow(entry.id);
        else maximizeWindow(entry.id);
      },
      { signal: entry.ac.signal },
    );
  }

  function openWindow({ id, title, href, launcher = null }) {
    if (!id || !title) throw new Error("Window id and title are required.");
    const cleanHref = validateWindowHref(href);

    if (windows.has(id)) {
      const existing = windows.get(id);
      if (launcher) existing.launcher = launcher;
      const winEl = existing.winEl.hidden
        ? restoreWindow(id, { focusElement: true })
        : focusWindow(id, { focusElement: true });
      return { winEl, created: false };
    }

    const ac = new AbortController();
    const titleId = `svc-win-title-${id}`;
    const heading = makeEl(doc, "h2", {
      className: "title-bar-text",
      id: titleId,
      textContent: title,
    });

    const newTabLink = makeEl(doc, "a", {
      className: "svc-open-tab",
      href: cleanHref,
      target: "_blank",
      rel: "noopener noreferrer",
      textContent: "Open in new tab",
    });

    const minBtn = makeEl(
      doc,
      "button",
      {
        type: "button",
        className: "app-control-btn app-minimize",
        ariaLabel: `Minimize ${title}`,
        title: "Minimize",
      },
      createControlIcon(doc, "minimize"),
    );

    const maxBtn = makeEl(
      doc,
      "button",
      {
        type: "button",
        className: "app-control-btn app-maximize",
        ariaLabel: `Maximize ${title}`,
        title: "Maximize",
      },
      createControlIcon(doc, "maximize"),
    );
    maxBtn.setAttribute("aria-pressed", "false");

    const closeBtn = makeEl(
      doc,
      "button",
      {
        type: "button",
        className: "app-control-btn app-close",
        ariaLabel: `Close ${title}`,
        title: "Close",
      },
      createControlIcon(doc, "close"),
    );

    const actions = makeEl(doc, "div", { className: "app-actions" }, newTabLink, minBtn, maxBtn, closeBtn);
    const titleBar = makeEl(doc, "div", { className: "title-bar" }, heading, actions);
    const frame = makeEl(doc, "iframe", {
      className: "app-frame",
      title,
      src: cleanHref,
      allow:
        id === "ai"
          ? "camera 'none'; microphone 'self'; geolocation 'none'; payment 'none'; usb 'none'"
          : "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; usb 'none'",
    });
    if (frame.style) {
      frame.style.opacity = "0";
      if (doc.documentElement?.dataset?.astraMotion !== "reduce") {
        frame.style.transition = "opacity 80ms ease-out";
      }
    }
    const revealFrame = () => {
      if (frame.style) frame.style.opacity = "1";
    };
    frame.addEventListener?.("load", revealFrame, { signal: ac?.signal });
    frame.addEventListener?.("error", revealFrame, { once: true, signal: ac?.signal });

    const winEl = makeEl(
      doc,
      "section",
      {
        className: "window desktop-window app-window",
        id: `svc-win-${id}`,
        tabIndex: -1,
      },
      titleBar,
      frame,
    );
    winEl.dataset.serviceId = id;
    winEl.dataset.mode = "normal";
    winEl.setAttribute("role", "region");
    winEl.setAttribute("aria-labelledby", titleId);

    const dockBtn = makeEl(doc, "button", {
      type: "button",
      className: "svc-dock-btn",
      textContent: title,
    });

    const resolvedLauncher =
      launcher ??
      (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null);

    const entry = {
      id,
      title,
      href: cleanHref,
      winEl,
      frame,
      minBtn,
      maxBtn,
      closeBtn,
      dockBtn,
      launcher: resolvedLauncher,
      ac,
      normalRect: null,
    };

    const index = windows.size;
    windows.set(id, entry);
    host.insertBefore(winEl, dock);
    dock.append(dockBtn);
    placeWindow(entry, index);

    attachDrag(entry, titleBar);

    winEl.addEventListener(
      "pointerdown",
      () => {
        bringToFront(id);
      },
      { signal: ac.signal },
    );
    winEl.addEventListener(
      "focusin",
      () => {
        bringToFront(id);
      },
      { signal: ac.signal },
    );

    minBtn.addEventListener("click", () => minimizeWindow(id), { signal: ac.signal });
    maxBtn.addEventListener(
      "click",
      () => {
        if (winEl.dataset.mode === "maximized") restoreWindow(id);
        else maximizeWindow(id);
      },
      { signal: ac.signal },
    );
    closeBtn.addEventListener("click", () => void closeWindow(id), { signal: ac.signal });
    dockBtn.addEventListener(
      "click",
      () => {
        if (winEl.hidden) restoreWindow(id);
        else if (activeId === id) minimizeWindow(id);
        else focusWindow(id);
      },
      { signal: ac.signal },
    );

    bringToFront(id);
    winEl.focus?.({ preventScroll: false });
    if (checkStacked()) {
      winEl.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
    emitChange();
    return { winEl, created: true };
  }

  const hostAc = new AbortController();
  win?.addEventListener?.(
    "resize",
    () => {
      const stacked = checkStacked();
      const bounds = getHostBounds();
      for (const entry of windows.values()) {
        if (stacked) {
          entry.winEl.style.left = "";
          entry.winEl.style.top = "";
          continue;
        }
        if (entry.winEl.dataset.mode === "maximized") continue;
        const left = Number.parseFloat(entry.winEl.style.left);
        const top = Number.parseFloat(entry.winEl.style.top);
        if (!Number.isFinite(left) || !Number.isFinite(top)) continue;
        const rect = entry.winEl.getBoundingClientRect?.();
        const clamped = clampWindowPosition({
          left,
          top,
          width: rect?.width || 520,
          height: rect?.height || 440,
          viewportWidth: bounds.width,
          viewportHeight: bounds.height,
        });
        entry.winEl.style.left = `${clamped.left}px`;
        entry.winEl.style.top = `${clamped.top}px`;
      }
    },
    { signal: hostAc.signal },
  );

  function getState() {
    const state = {};
    for (const [id, entry] of windows.entries()) {
      state[id] = {
        open: true,
        minimized: Boolean(entry.winEl.hidden),
        mode: entry.winEl.dataset.mode || "normal",
        focused: !entry.winEl.hidden && activeId === id,
        href: entry.href,
      };
    }
    return state;
  }

  async function destroy() {
    hostAc.abort();
    const ids = [...windows.keys()];
    for (const id of ids) {
      await closeWindow(id);
    }
    dock.remove();
  }

  return {
    host,
    dock,
    openWindow,
    minimizeWindow,
    restoreWindow,
    maximizeWindow,
    focusWindow,
    closeWindow,
    getState,
    destroy,
  };
}
