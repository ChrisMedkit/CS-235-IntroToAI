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

/** Classic Win98 diagonal cascade rects, wrapping columns cleanly within the desktop. */
export function computeCascadeRects(items, desktopWidth, usableHeight, firstRow = 0) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const safeW = Math.max(1, Math.round(desktopWidth || 0));
  const safeH = Math.max(1, Math.round(usableHeight || 0));
  const startTop = clamp(Math.round(firstRow || 0), 0, Math.max(0, safeH - 1));
  const step = 28;
  const defaultW = Math.min(680, Math.floor(safeW * 0.68));
  const defaultH = Math.min(480, Math.floor(safeH * 0.72));

  const rects = [];
  let colStartLeft = 0;
  let stepIndex = 0;

  for (const item of items) {
    const rawSize = item?.size && typeof item.size === "object" ? item.size : null;
    const bounds = rawSize ? { ...DEFAULT_SIZE, ...rawSize } : DEFAULT_SIZE;
    const minW = Math.min(bounds.minWidth, safeW);
    const maxW = Math.min(bounds.maxWidth, safeW);
    const prefW = clamp(
      Math.round(Number.isFinite(item?.width) ? item.width : (rawSize?.width ?? defaultW)),
      minW,
      Math.max(minW, maxW),
    );
    const prefH = clamp(
      Math.round(Number.isFinite(item?.height) ? item.height : (rawSize?.height ?? defaultH)),
      bounds.minHeight,
      bounds.maxHeight,
    );
    const minH = Math.min(bounds.minHeight, Math.max(1, safeH - startTop));

    let left = colStartLeft + stepIndex * step;
    let top = startTop + stepIndex * step;

    if (stepIndex > 0 && (top + minH > safeH || left + prefW > safeW)) {
      stepIndex = 0;
      colStartLeft += step * 2;
      if (colStartLeft + prefW > safeW) {
        colStartLeft = 0;
      }
      left = colStartLeft;
      top = startTop;
    } else if (left + prefW > safeW) {
      colStartLeft = 0;
      stepIndex = 0;
      left = 0;
      top = startTop;
    }

    const height = Math.min(prefH, Math.max(minH, safeH - top));
    rects.push(clampWindowRect({ left, top, width: prefW, height }, safeW, bounds));
    stepIndex += 1;
  }

  return rects;
}

/** Deterministic grid, horizontal, or vertical tile rects with GAP spacing inside desktop bounds. */
export function computeTileRects(items, desktopWidth, usableHeight, mode = "grid", firstRow = 0) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const n = items.length;
  const safeW = Math.max(1, Math.round(desktopWidth || 0));
  const safeH = Math.max(1, Math.round(usableHeight || 0));
  const startTop = clamp(Math.round(firstRow || 0), 0, Math.max(0, safeH - 1));
  const availH = Math.max(1, safeH - startTop);

  let cols;
  let rows;
  if (mode === "horizontal") {
    const maxCols = Math.max(1, Math.floor((safeW + GAP) / (220 + GAP)));
    cols = Math.min(n, maxCols);
    rows = Math.ceil(n / cols);
  } else if (mode === "vertical") {
    const maxRows = Math.max(1, Math.floor((availH + GAP) / (140 + GAP)));
    rows = Math.min(n, maxRows);
    cols = Math.ceil(n / rows);
  } else {
    cols = Math.ceil(Math.sqrt(n));
    rows = Math.ceil(n / cols);
  }

  const effectiveGapW = safeW > Math.max(0, cols - 1) * GAP ? GAP : 0;
  const effectiveGapH = availH > Math.max(0, rows - 1) * GAP ? GAP : 0;
  const cellW = Math.max(1, Math.floor((safeW - effectiveGapW * (cols - 1)) / cols));
  const cellH = Math.max(1, Math.floor((availH - effectiveGapH * (rows - 1)) / rows));

  const rects = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const left = clamp(col * (cellW + effectiveGapW), 0, Math.max(0, safeW - 1));
    const top = clamp(startTop + row * (cellH + effectiveGapH), 0, Math.max(0, safeH - 1));
    const width = Math.max(1, Math.min(cellW, safeW - left));
    const height = Math.max(1, Math.min(cellH, safeH - top));
    rects.push({ left, top, width, height });
  }
  return rects;
}
