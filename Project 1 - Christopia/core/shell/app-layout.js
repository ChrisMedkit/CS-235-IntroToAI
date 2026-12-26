import { TOOLS } from "../../shared/contracts/tools.js";

export const GAP = 16;
const DEFAULT_SIZE = {
  minWidth: 320,
  minHeight: 280,
  width: 720,
  height: 560,
  maxWidth: 1200,
  maxHeight: 960,
};

export const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

export function toolSize(appId) {
  return TOOLS.find((tool) => tool.id === appId)?.size ?? DEFAULT_SIZE;
}

/** Share a row between preferred widths, giving every editor at least its minimum. */
export function arrangeApps(sizes, width) {
  const result = [];
  let top = 0;
  for (let start = 0; start < sizes.length; ) {
    let end = start;
    let minimum = 0;
    while (end < sizes.length) {
      const next = minimum + (end > start ? GAP : 0) + sizes[end].minWidth;
      if (end > start && next > width) break;
      minimum = next;
      end++;
    }
    const row = sizes.slice(start, end);
    const extra = row.reduce((sum, size) => sum + size.width - size.minWidth, 0);
    const scale = extra ? Math.max(0, Math.min(1, (width - minimum) / extra)) : 0;
    let left = 0;
    for (const size of row) {
      const w = Math.min(width, size.minWidth + Math.floor((size.width - size.minWidth) * scale));
      result.push({ left, top, width: w });
      left += w + GAP;
    }
    top += Math.max(...row.map((size) => size.height)) + GAP;
    start = end;
  }
  return result;
}

/** Keep a floating window within the horizontal desktop bounds with its title bar reachable. */
export function clampWindowRect(rect, desktopWidth, sizeBounds = DEFAULT_SIZE) {
  const minW = Math.min(sizeBounds.minWidth, desktopWidth);
  const maxW = Math.min(sizeBounds.maxWidth, desktopWidth);
  const width = clamp(Math.round(rect.width), minW, Math.max(minW, maxW));
  const height = clamp(Math.round(rect.height), sizeBounds.minHeight, sizeBounds.maxHeight);
  const left = clamp(Math.round(rect.left), 0, Math.max(0, desktopWidth - width));
  const top = Math.max(0, Math.round(rect.top));
  return { left, top, width, height };
}

/** Half-width snapped geometry for left or right side of the desktop. */
export function computeSnapRect(side, desktopWidth, usableHeight, sizeBounds = DEFAULT_SIZE) {
  const half = Math.floor((desktopWidth - GAP) / 2);
  const minW = Math.min(sizeBounds.minWidth, desktopWidth);
  const maxW = Math.min(sizeBounds.maxWidth, desktopWidth);
  const width = clamp(half, minW, Math.max(minW, maxW));
  const height = clamp(Math.round(usableHeight), sizeBounds.minHeight, sizeBounds.maxHeight);
  const left = side === "right" ? Math.max(0, desktopWidth - width) : 0;
  return { left, top: 0, width, height };
}

/** Full-desktop maximized geometry within size bounds. */
export function computeMaximizeRect(desktopWidth, usableHeight, sizeBounds = DEFAULT_SIZE) {
  const minW = Math.min(sizeBounds.minWidth, desktopWidth);
  const maxW = Math.min(sizeBounds.maxWidth, desktopWidth);
  const width = clamp(desktopWidth, minW, Math.max(minW, maxW));
  const height = clamp(Math.round(usableHeight), sizeBounds.minHeight, sizeBounds.maxHeight);
  return { left: 0, top: 0, width, height };
}

/** Pure 8-edge resize step keeping opposite edges anchored and title bars reachable. */
export function computeResizeRect(
  startRect,
  edge,
  dx,
  dy,
  desktopWidth,
  sizeBounds = DEFAULT_SIZE,
) {
  const minW = Math.min(sizeBounds.minWidth, desktopWidth);
  const maxW = Math.min(sizeBounds.maxWidth, desktopWidth);
  const minH = sizeBounds.minHeight;
  const maxH = sizeBounds.maxHeight;

  let left = startRect.left;
  let top = startRect.top;
  let width = startRect.width;
  let height = startRect.height;

  if (edge.includes("e")) {
    const availW = Math.max(minW, Math.min(maxW, desktopWidth - startRect.left));
    width = clamp(startRect.width + dx, minW, availW);
  } else if (edge.includes("w")) {
    const right = startRect.left + startRect.width;
    const availW = Math.min(maxW, right);
    width = clamp(startRect.width - dx, minW, Math.max(minW, availW));
    left = right - width;
  }

  if (edge.includes("s")) {
    height = clamp(startRect.height + dy, minH, maxH);
  } else if (edge.includes("n")) {
    const bottom = startRect.top + startRect.height;
    const availH = Math.min(maxH, bottom);
    height = clamp(startRect.height - dy, minH, Math.max(minH, availH));
    top = Math.max(0, bottom - height);
  }

  return clampWindowRect({ left, top, width, height }, desktopWidth, sizeBounds);
}

/** Return the snap zone when a dragged pointer nears a desktop edge. */
export function detectSnapZone(clientX, clientY, desktopRect, threshold = 18) {
  if (!desktopRect) return null;
  if (clientX <= desktopRect.left + threshold) return "left";
  if (clientX >= desktopRect.right - threshold) return "right";
  if (clientY <= Math.max(0, desktopRect.top) + threshold) return "top";
  return null;
}

/** Usable desktop height inside the current viewport above the fixed taskbar. */
export function usableDesktopHeight(desktop) {
  const top = desktop.getBoundingClientRect().top + window.scrollY;
  return Math.max(280, window.innerHeight - top - 48);
}

function parsePx(value) {
  if (typeof value !== "string" || !value.endsWith("px")) return null;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

function applyRect(win, rect, preserveInlineSize = false) {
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

/** Move and size windows with CSS, never by reparenting an iframe and reloading its document. */
export function positionApps(desktop, folders, customRects) {
  const apps = [...desktop.querySelectorAll(".app-window")];
  if (!apps.length) return;
  const wide = desktop.classList.contains("is-draggable");
  const width = desktop.clientWidth;
  const available = usableDesktopHeight(desktop);
  const folderBottoms = folders.filter((w) => !w.hidden).map((w) => w.offsetTop + w.offsetHeight);
  const belowFolders = (folderBottoms.length ? Math.max(...folderBottoms) : 0) + GAP;
  const firstRow = Math.min(belowFolders, Math.max(0, Math.floor(available / 2)));

  const normalApps = [];
  const normalSizes = [];

  for (const win of apps) {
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
      applyRect(win, computeMaximizeRect(width, available, size), false);
      continue;
    }
    if (mode === "left" || mode === "right") {
      applyRect(win, computeSnapRect(mode, width, available, size), false);
      continue;
    }

    normalApps.push(win);
    const custom = customRects?.get(win);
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
    normalSizes.push({
      ...size,
      width: preferredWidth,
      height: preferredHeight,
    });
  }

  if (!wide || !normalApps.length) return;

  const slots = arrangeApps(normalSizes, width);
  normalApps.forEach((win, i) => {
    const size = toolSize(win.dataset.appId);
    const slot = slots[i];
    const custom = customRects?.get(win);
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
        height: normalSizes[i].height,
      },
      width,
      size,
    );
    applyRect(win, rect, preserveInline);
  });
}

const CORNER_SNAP_THRESHOLD = 48;

export function computeSnapRectWithQuarters(zone, desktopWidth, usableHeight, sizeBounds) {
  if (zone === "left" || zone === "right") {
    return computeSnapRect(zone, desktopWidth, usableHeight, sizeBounds);
  }
  const halfW = Math.floor((desktopWidth - GAP) / 2);
  const minW = Math.min(sizeBounds.minWidth, desktopWidth);
  const maxW = Math.min(sizeBounds.maxWidth, desktopWidth);
  const width = clamp(halfW, minW, Math.max(minW, maxW));

  const totalH = Math.round(usableHeight);
  const halfH = Math.floor((totalH - GAP) / 2);
  // Snapped panes can scroll inside the iframe. Normal resize minima would overlap rows.
  const height = Math.min(halfH, sizeBounds.maxHeight);

  const left = zone.endsWith("right") ? Math.max(0, desktopWidth - width) : 0;
  const top = zone.startsWith("bottom-") ? Math.max(0, totalH - height) : 0;
  return { left, top, width, height };
}

export function detectSnapZoneWithCorners(clientX, clientY, desktopRect, threshold = 18) {
  if (!desktopRect) return null;
  const topBound = Math.max(0, desktopRect.top);
  const bottomBound = Math.min(window.innerHeight - 48, desktopRect.bottom);
  const nearLeft = clientX <= desktopRect.left + CORNER_SNAP_THRESHOLD;
  const nearRight = clientX >= desktopRect.right - CORNER_SNAP_THRESHOLD;
  const nearTop = clientY <= topBound + CORNER_SNAP_THRESHOLD;
  const nearBottom = clientY >= bottomBound - CORNER_SNAP_THRESHOLD;

  if (nearLeft && nearTop) return "top-left";
  if (nearRight && nearTop) return "top-right";
  if (nearLeft && nearBottom) return "bottom-left";
  if (nearRight && nearBottom) return "bottom-right";
  return detectSnapZone(clientX, clientY, desktopRect, threshold);
}
