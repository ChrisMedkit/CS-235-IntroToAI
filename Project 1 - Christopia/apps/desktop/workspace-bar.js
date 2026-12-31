// Compact Win98 glass-blue workspace switcher, move-to-workspace select, and snap picker.

export const WORKSPACE_COUNT = 4;
export const SNAP_MODES = [
  "left",
  "right",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
];

const SVG_NS = "http://www.w3.org/2000/svg";
const installedBars = new WeakMap();

const SNAP_META = {
  left: { label: "Snap left", rect: { x: 1.5, y: 1.5, width: 6.5, height: 11 } },
  right: { label: "Snap right", rect: { x: 8, y: 1.5, width: 6.5, height: 11 } },
  "top-left": { label: "Snap top-left", rect: { x: 1.5, y: 1.5, width: 6.5, height: 5.25 } },
  "top-right": { label: "Snap top-right", rect: { x: 8, y: 1.5, width: 6.5, height: 5.25 } },
  "bottom-left": { label: "Snap bottom-left", rect: { x: 1.5, y: 7.25, width: 6.5, height: 5.25 } },
  "bottom-right": { label: "Snap bottom-right", rect: { x: 8, y: 7.25, width: 6.5, height: 5.25 } },
};

const ARRANGE_ACTIONS = [
  {
    id: "cascade",
    label: "Cascade",
    ariaLabel: "Cascade visible windows",
    title: "Cascade visible windows (Alt+Shift+D)",
  },
  {
    id: "tile",
    label: "Tile",
    ariaLabel: "Tile visible windows",
    title: "Tile visible windows (Alt+Shift+G)",
  },
  {
    id: "restore",
    label: "Restore",
    ariaLabel: "Restore minimized windows",
    title: "Restore all minimized windows (Alt+Shift+R)",
  },
];

function clampWorkspace(value) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n >= 1 && n <= WORKSPACE_COUNT ? n : 1;
}

function getApps(shell) {
  if (!shell) return [];
  const list = typeof shell.apps === "function" ? shell.apps() : shell.apps;
  return Array.isArray(list) ? list : [];
}

function getWindowWorkspace(win, shell) {
  const raw =
    typeof shell?.workspaceOf === "function"
      ? shell.workspaceOf(win)
      : win?.dataset?.workspace ?? win?.getAttribute?.("data-workspace");
  return clampWorkspace(raw);
}

function createSnapIcon(doc, mode) {
  const meta = SNAP_META[mode];
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 14");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "12");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "workspace-snap-icon");

  const frame = doc.createElementNS(SVG_NS, "rect");
  frame.setAttribute("x", "1");
  frame.setAttribute("y", "1");
  frame.setAttribute("width", "14");
  frame.setAttribute("height", "12");
  frame.setAttribute("fill", "none");
  frame.setAttribute("stroke", "currentColor");
  frame.setAttribute("stroke-width", "1.2");

  const zone = doc.createElementNS(SVG_NS, "rect");
  zone.setAttribute("x", String(meta.rect.x));
  zone.setAttribute("y", String(meta.rect.y));
  zone.setAttribute("width", String(meta.rect.width));
  zone.setAttribute("height", String(meta.rect.height));
  zone.setAttribute("fill", "currentColor");

  svg.append(frame, zone);
  return svg;
}

function handleGroupArrowNav(event, buttons) {
  if (!buttons.length) return;
  const idx = buttons.indexOf(event.target);
  if (idx === -1) return;

  let nextIdx = -1;
  if (event.key === "ArrowRight") nextIdx = (idx + 1) % buttons.length;
  else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + buttons.length) % buttons.length;
  else if (event.key === "Home") nextIdx = 0;
  else if (event.key === "End") nextIdx = buttons.length - 1;

  if (nextIdx !== -1) {
    event.preventDefault();
    buttons[nextIdx]?.focus?.();
  }
}

export function installWorkspaceBar(shell, options = {}) {
  const doc = options.doc ?? globalThis.document;
  const win = options.win ?? globalThis.window;
  if (!doc || !shell) return null;

  const universeBar = doc.getElementById("universe-bar");
  let bar = doc.getElementById("workspace-bar");
  if (!bar) {
    if (!universeBar) return null;
    bar = doc.createElement("div");
    bar.id = "workspace-bar";
    bar.className = "workspace-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", "Workspaces and window snap");
    universeBar.insertBefore(bar, universeBar.firstChild ?? null);
  }

  const prev = installedBars.get(bar);
  if (prev) prev.destroy();

  if (universeBar) universeBar.hidden = false;
  bar.hidden = false;

  const ac = new AbortController();
  const { signal } = ac;

  const switcher = doc.createElement("div");
  switcher.className = "workspace-switcher";
  switcher.setAttribute("role", "group");
  switcher.setAttribute("aria-label", "Workspaces");

  const switchLabel = doc.createElement("span");
  switchLabel.className = "workspace-group-label";
  switchLabel.textContent = "WS";
  switcher.append(switchLabel);

  const switchButtons = [];
  const countEls = [];
  for (let n = 1; n <= WORKSPACE_COUNT; n++) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "workspace-switch-btn";
    btn.setAttribute("data-workspace-switch", String(n));
    btn.setAttribute("aria-pressed", "false");

    const num = doc.createElement("span");
    num.className = "workspace-num";
    num.textContent = String(n);

    const count = doc.createElement("span");
    count.className = "workspace-count";
    count.setAttribute("aria-hidden", "true");
    count.textContent = "0";

    btn.append(num, count);
    btn.addEventListener(
      "click",
      () => {
        shell.switchWorkspace?.(n);
        render();
      },
      { signal },
    );
    switcher.append(btn);
    switchButtons.push(btn);
    countEls.push(count);
  }

  switcher.addEventListener("keydown", (e) => handleGroupArrowNav(e, switchButtons), { signal });

  const moveWrap = doc.createElement("div");
  moveWrap.className = "workspace-move-wrap";

  const moveLabel = doc.createElement("label");
  moveLabel.className = "workspace-move-label";
  moveLabel.setAttribute("for", "workspace-move");
  moveLabel.textContent = "Move active window to workspace";

  const moveSelect = doc.createElement("select");
  moveSelect.id = "workspace-move";
  moveSelect.className = "workspace-move-select";
  moveSelect.setAttribute("aria-label", "Move active window to workspace");
  for (let n = 1; n <= WORKSPACE_COUNT; n++) {
    const opt = doc.createElement("option");
    opt.value = String(n);
    opt.textContent = `Move -> WS ${n}`;
    moveSelect.append(opt);
  }
  moveSelect.addEventListener(
    "change",
    () => {
      const activeWin = shell.active?.();
      const target = clampWorkspace(moveSelect.value);
      if (activeWin) {
        shell.moveToWorkspace?.(activeWin, target);
      }
      render();
    },
    { signal },
  );
  moveWrap.append(moveLabel, moveSelect);

  const snapGroup = doc.createElement("div");
  snapGroup.className = "workspace-snap-group";
  snapGroup.setAttribute("role", "group");
  snapGroup.setAttribute("aria-label", "Snap active window");

  const snapButtons = [];
  for (const mode of SNAP_MODES) {
    const meta = SNAP_META[mode];
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "workspace-snap-btn";
    btn.setAttribute("data-workspace-snap", mode);
    btn.setAttribute("aria-label", meta.label);
    btn.title = meta.label;
    btn.append(createSnapIcon(doc, mode));
    btn.addEventListener(
      "click",
      () => {
        if (btn.disabled) return;
        const activeWin = shell.active?.();
        if (activeWin) shell.snap?.(activeWin, mode);
        render();
      },
      { signal },
    );
    snapGroup.append(btn);
    snapButtons.push(btn);
  }
  snapGroup.addEventListener("keydown", (e) => handleGroupArrowNav(e, snapButtons), { signal });

  const arrangeGroup = doc.createElement("div");
  arrangeGroup.className = "workspace-arrange-group";
  arrangeGroup.setAttribute("role", "group");
  arrangeGroup.setAttribute("aria-label", "Arrange windows");

  const arrangeButtons = [];
  const arrangeButtonsById = {};
  for (const action of ARRANGE_ACTIONS) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "workspace-arrange-btn";
    btn.setAttribute("data-workspace-arrange", action.id);
    btn.setAttribute("aria-label", action.ariaLabel);
    btn.title = action.title;
    btn.textContent = action.label;
    btn.addEventListener(
      "click",
      () => {
        if (btn.disabled) return;
        const ws = shell.workspace?.();
        if (action.id === "cascade") shell.cascadeWindows?.(ws);
        else if (action.id === "tile") shell.tileWindows?.(ws, "grid");
        else if (action.id === "restore") shell.restoreAllMinimized?.(ws);
        render();
      },
      { signal },
    );
    arrangeGroup.append(btn);
    arrangeButtons.push(btn);
    arrangeButtonsById[action.id] = btn;
  }
  arrangeGroup.addEventListener("keydown", (e) => handleGroupArrowNav(e, arrangeButtons), { signal });

  bar.replaceChildren(switcher, moveWrap, snapGroup, arrangeGroup);

  function render() {
    const current = clampWorkspace(shell.workspace?.());
    const counts = new Array(WORKSPACE_COUNT).fill(0);
    let visibleInCurrent = 0;
    let minimizedInCurrent = 0;
    for (const appWin of getApps(shell)) {
      const ws = getWindowWorkspace(appWin, shell);
      counts[ws - 1] += 1;
      if (ws === current) {
        const isMinimized = Boolean(appWin?.hidden || appWin?.dataset?.minimized === "true");
        if (isMinimized) minimizedInCurrent += 1;
        else visibleInCurrent += 1;
      }
    }

    for (let i = 0; i < WORKSPACE_COUNT; i++) {
      const n = i + 1;
      const btn = switchButtons[i];
      const count = counts[i];
      btn.setAttribute("aria-pressed", current === n ? "true" : "false");
      btn.setAttribute(
        "aria-label",
        `Workspace ${n}, ${count} window${count === 1 ? "" : "s"}`,
      );
      countEls[i].textContent = String(count);
    }

    const activeWin = shell.active?.() ?? null;
    moveSelect.disabled = !activeWin;
    const selectWs = activeWin ? getWindowWorkspace(activeWin, shell) : current;
    if (moveSelect.value !== String(selectWs)) {
      moveSelect.value = String(selectWs);
    }

    const snapAllowed = Boolean(shell.canSnap?.());
    for (const btn of snapButtons) {
      btn.disabled = !snapAllowed;
    }

    if (arrangeButtonsById.cascade) {
      arrangeButtonsById.cascade.disabled = !snapAllowed || visibleInCurrent < 1;
    }
    if (arrangeButtonsById.tile) {
      arrangeButtonsById.tile.disabled = !snapAllowed || visibleInCurrent < 1;
    }
    if (arrangeButtonsById.restore) {
      arrangeButtonsById.restore.disabled = minimizedInCurrent < 1;
    }
  }

  doc.addEventListener("astra:change", render, { signal });
  win?.addEventListener?.("resize", render, { signal });

  render();

  const handle = {
    render,
    destroy() {
      ac.abort();
      bar.replaceChildren();
      installedBars.delete(bar);
    },
  };
  installedBars.set(bar, handle);
  return handle;
}
