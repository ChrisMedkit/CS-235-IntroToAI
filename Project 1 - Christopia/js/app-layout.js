import { TOOLS } from "./tools.js";

const GAP = 16;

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

/** Move windows with CSS, never by reparenting an iframe and reloading its document. */
export function positionApps(desktop, folders) {
  const apps = [...desktop.querySelectorAll(".app-window")];
  if (!apps.length) return;
  const wide = desktop.classList.contains("is-draggable");
  const width = desktop.clientWidth;
  // Start below the folders where possible. Reserve at least half the usable
  // desktop for editors if a folder has been moved far down the page.
  const available = window.innerHeight - (desktop.getBoundingClientRect().top + scrollY) - 48;
  const belowFolders = Math.max(...folders.map((w) => w.offsetTop + w.offsetHeight)) + GAP;
  const firstRow = Math.min(belowFolders, Math.max(0, Math.floor(available / 2)));
  const sizes = apps.map((win) => {
    const { size } = TOOLS.find((tool) => tool.id === win.dataset.appId);
    const height = Math.min(size.height, Math.max(size.minHeight, available - firstRow));
    return wide ? { ...size, height } : size;
  });
  const positions = wide ? arrangeApps(sizes, width) : [];
  apps.forEach((win, i) => {
    win.style.setProperty("--app-height", `${sizes[i].height}px`);
    if (!wide) return;
    const slot = positions[i];
    win.style.setProperty("--app-width", `${slot.width}px`);
    if (win.dataset.moved) {
      win.style.left = `${Math.min(win.offsetLeft, width - slot.width)}px`;
    } else {
      win.style.left = `${slot.left}px`;
      win.style.top = `${firstRow + slot.top}px`;
    }
  });
}
