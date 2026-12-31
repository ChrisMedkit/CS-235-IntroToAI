import { WORKSPACE_COUNT, SNAP_MODES } from "./workspace-bar.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const titleBars = new WeakMap();
const titleLabels = new WeakMap();

export function getTitleBar(win) {
  if (!win) return null;
  let bar = titleBars.get(win);
  if (!bar) {
    bar = win.querySelector?.(".title-bar") ?? null;
    if (bar) titleBars.set(win, bar);
  }
  return bar;
}

export function getTitle(win) {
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

export function controlIcon(kind) {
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
    case "pin":
      return makeSvg("0 0 10 10", 10, 10, [
        [
          "path",
          {
            d: "M3 1h4v1H6v2.5l1.5 1.5v1H5.5V9.5h-1V7H2.5V6L4 4.5V2H3V1z",
            fill: "currentColor",
          },
        ],
      ]);
  }
}

export function windowMenuItems(win, { shell, wide, workspace, startKeyboardMode }) {
  const mode = win.dataset?.mode || "normal";
  const pinned = win.dataset?.pinned === "true";
  const appId = win.dataset?.appId;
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
    ...SNAP_MODES.map(zone => ({
      label: "Snap " + zone.replace(/\b[a-z]/g, letter => letter.toUpperCase()),
      shortcut: zone === "left" ? "Alt+←" : zone === "right" ? "Alt+→" : "",
      disabled: !wide,
      action: () => shell.snap(win, zone),
    })),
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
    {
      label: "Always on Top",
      shortcut: "Alt+Shift+T",
      checked: pinned,
      action: () => shell?.pin?.(win),
    },
  ];

  if (typeof shell?.toggleQuickLaunch === "function" && appId) {
    items.push({
      label: shell.isQuickLaunchPinned?.(appId)
        ? "Unpin from Quick Launch"
        : "Pin to Quick Launch",
      action: () => shell.toggleQuickLaunch(appId),
    });
  }

  if (typeof shell?.cascadeWindows === "function" || typeof shell?.tileWindows === "function") {
    items.push(
      "separator",
      {
        label: "Cascade Windows",
        shortcut: "Alt+Shift+D",
        disabled: !wide,
        action: () => shell.cascadeWindows?.(),
      },
      {
        label: "Tile Windows",
        shortcut: "Alt+Shift+G",
        disabled: !wide,
        action: () => shell.tileWindows?.(),
      },
      {
        label: "Restore Minimized",
        shortcut: "Alt+Shift+R",
        action: () => (shell.restoreAllMinimized ?? shell.restoreMinimized)?.(),
      },
    );
  }

  items.push(
    "separator",
    ...Array.from({ length: WORKSPACE_COUNT }, (_, index) => index + 1).map((n) => ({
      label: `Move to Desktop ${n}`,
      disabled: workspace === n,
      action: () => shell.moveToWorkspace(win, n),
    })),
    "separator",
    {
      label: "Close",
      shortcut: "Alt+F4",
      action: () => void shell.close(win),
    },
  );
  return items;
}

export function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (totalMinutes < 60) return `${totalMinutes}m ${String(seconds).padStart(2, "0")}s`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

function isWindowMinimized(win) {
  if (!win) return false;
  return Boolean(
    win.hidden ||
      win.classList?.contains?.("is-minimized") ||
      win.dataset?.minimized === "true" ||
      win.getAttribute?.("aria-hidden") === "true",
  );
}

export function describeTask(appWin, active, meta, now) {
  const isJournal = appWin.dataset?.appId === "journal";
  const isActive = active === appWin;
  const minimized = isWindowMinimized(appWin);
  let stateLabel = "Ready";
  if (minimized) stateLabel = "Minimized";
  else if (isActive) stateLabel = "Active";
  else if (meta.status === "loading") stateLabel = "Loading…";
  else if (meta.status === "error") stateLabel = "Load error";

  let activityText;
  if (isJournal) {
    activityText = "Private (not inspected)";
  } else {
    const lastAge = meta.lastActivityAt
      ? `last ${formatElapsed(now - meta.lastActivityAt)} ago`
      : "idle";
    const loadPart = meta.loadMs != null ? ` · load ${meta.loadMs} ms` : "";
    activityText = `${meta.interactions} event${meta.interactions === 1 ? "" : "s"} (${lastAge})${loadPart}`;
  }
  return { stateLabel, activityText };
}
