import * as orbit from "./orbit.js";
import * as life from "./life.js";

const VALID_SKINS = new Set(["blue", "amber", "mint"]);

const SKIN_PALETTES = {
  blue: {
    bg: "#050c18",
    grid: "rgba(148, 197, 235, 0.14)",
    bounds: "rgba(56, 189, 248, 0.32)",
    cell: "#38bdf8",
    cellCore: "#e0f2fe",
    preview: "rgba(56, 189, 248, 0.42)",
    cursor: "#facc15",
  },
  amber: {
    bg: "#120b04",
    grid: "rgba(251, 191, 36, 0.14)",
    bounds: "rgba(251, 191, 36, 0.34)",
    cell: "#fbbf24",
    cellCore: "#fef3c7",
    preview: "rgba(251, 191, 36, 0.42)",
    cursor: "#38bdf8",
  },
  mint: {
    bg: "#041412",
    grid: "rgba(52, 211, 153, 0.14)",
    bounds: "rgba(52, 211, 153, 0.34)",
    cell: "#34d399",
    cellCore: "#d1fae5",
    preview: "rgba(52, 211, 153, 0.42)",
    cursor: "#facc15",
  },
};

const ORBIT_PRESETS = [
  { value: "solar", label: "Solar System" },
  { value: "binary", label: "Binary Stars" },
  { value: "figure8", label: "Figure-8" },
  { value: "ring", label: "Planetary Ring" },
  { value: "collision", label: "Head-On" },
  { value: "empty", label: "Empty Space" },
];

const LIFE_PRESETS = [
  { value: "random", label: "Seeded Soup" },
  { value: "gliderGun", label: "Glider Gun" },
  { value: "oscillators", label: "Oscillators" },
  { value: "spaceships", label: "Spaceships" },
  { value: "methuselah", label: "R-Pentomino" },
  { value: "empty", label: "Empty Grid" },
];

const LIFE_PATTERNS = {
  glider: [".O.", "..O", "OOO"],
  lwss: [".O..O", "O....", "O...O", "OOOO."],
  blinker: ["OOO"],
  toad: [".OOO", "OOO."],
  beacon: ["OO..", "OO..", "..OO", "..OO"],
  pulsar: [
    "..OOO...OOO..",
    ".............",
    "O....O.O....O",
    "O....O.O....O",
    "O....O.O....O",
    "..OOO...OOO..",
    ".............",
    "..OOO...OOO..",
    "O....O.O....O",
    "O....O.O....O",
    "O....O.O....O",
    ".............",
    "..OOO...OOO..",
  ],
  block: ["OO", "OO"],
  beehive: [".OO.", "O..O", ".OO."],
  rPentomino: [".OO", "OO.", ".O."],
  acorn: [".O.....", "...O...", "OO..OOO"],
  gosperGun: [
    "........................O...........",
    "......................O.O...........",
    "............OO......OO............OO",
    "...........O...O....OO............OO",
    "OO........O.....O...OO..............",
    "OO........O...O.OO....O.O...........",
    "..........O.....O.......O...........",
    "...........O...O....................",
    "............OO......................",
  ],
};

const LIFE_RULES = [
  { key: "B3/S23", label: "Conway (B3/S23)", birth: [3], survive: [2, 3] },
  { key: "B36/S23", label: "HighLife (B36/S23)", birth: [3, 6], survive: [2, 3] },
  { key: "B2/S", label: "Seeds (B2/S)", birth: [2], survive: [] },
  { key: "B3678/S34678", label: "Day & Night", birth: [3, 6, 7, 8], survive: [3, 4, 6, 7, 8] },
];

const LIFE_GRID_SIZES = [
  { key: "32x24", label: "32 x 24", w: 32, h: 24 },
  { key: "48x32", label: "48 x 32", w: 48, h: 32 },
  { key: "64x48", label: "64 x 48", w: 64, h: 48 },
];

function cloneState(value) {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "className") {
      node.className = v;
    } else if (k === "textContent") {
      node.textContent = v;
    } else if (k === "dataset" && typeof v === "object") {
      for (const [dk, dv] of Object.entries(v)) {
        node.dataset[dk] = dv;
      }
    } else if (v === true) {
      node.setAttribute(k, "");
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function createStarfield(seed, count = 90) {
  let s = (Math.trunc(seed) >>> 0) || 1;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const tints = ["#ffffff", "#dbeafe", "#fef08a", "#bae6fd", "#fed7aa"];
  const stars = [];
  for (let i = 0; i < count; i++) {
    stars.push({
      x: rand(),
      y: rand(),
      r: 0.6 + rand() * 1.3,
      a: 0.25 + rand() * 0.65,
      color: tints[Math.floor(rand() * tints.length)],
    });
  }
  return stars;
}

function transformAsciiPattern(name, rotate, flip) {
  const raw = LIFE_PATTERNS[name] || LIFE_PATTERNS.glider;
  let m = raw.map((row) => Array.from(row, (ch) => (ch === "O" ? 1 : 0)));
  if (flip) {
    m = m.map((r) => r.slice().reverse());
  }
  const turns = ((rotate % 4) + 4) % 4;
  for (let t = 0; t < turns; t++) {
    const rows = m.length;
    const cols = m[0]?.length || 0;
    const rot = Array.from({ length: cols }, () => Array(rows).fill(0));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        rot[c][rows - 1 - r] = m[r][c];
      }
    }
    m = rot;
  }
  return m;
}

function formatRuleKey(rule) {
  const b = (rule?.birth || []).join("");
  const s = (rule?.survive || []).join("");
  return `B${b}/S${s}`;
}

/**
 * Mount an interactive orbital sandbox or artificial life simulation view.
 * @param {object} options
 * @param {HTMLElement} options.root
 * @param {"orbit"|"life"} options.id
 * @param {number} [options.seed=1]
 * @param {object} [options.initial]
 * @param {"blue"|"amber"|"mint"} [options.skin="blue"]
 * @param {(msg: string) => void} [options.notify]
 * @param {(score: number, label: string) => void} [options.finish]
 */
export function mount({ root, id, seed = 1, initial, skin = "blue", notify, finish } = {}) {
  if (!root || typeof root.appendChild !== "function") {
    throw new Error("simulation-view.mount requires a valid DOM root element.");
  }
  if (id !== "orbit" && id !== "life") {
    throw new Error(`Unsupported simulation id: ${String(id)}`);
  }

  const engine = id === "orbit" ? orbit : life;
  const activeSkin = VALID_SKINS.has(skin) ? skin : "blue";
  const palette = SKIN_PALETTES[activeSkin];
  const prefersReducedMotion = Boolean(
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
  );

  let state = initial != null && engine.validate(initial) ? cloneState(initial) : engine.create(seed);
  if (prefersReducedMotion) {
    state.paused = true;
  }

  let destroyed = false;
  let suspended = false;
  let finished = false;
  let rafId = 0;
  let lastFrameTs = 0;
  const cleanups = [];

  const emitNotify = (msg) => {
    if (typeof notify === "function" && msg) {
      notify(String(msg));
    }
  };

  const emitFinish = (score, label) => {
    if (finished) return;
    finished = true;
    if (typeof finish === "function") {
      finish(score, label);
    }
  };

  const listen = (target, type, handler, opts) => {
    if (!target || typeof target.addEventListener !== "function") return;
    target.addEventListener(type, handler, opts);
    cleanups.push(() => target.removeEventListener(type, handler, opts));
  };

  // Shared UI state
  let speedMultiplier = 1;
  let lifeGenPerSec = 10;
  let lifeAccumulator = 0;

  // Orbit UI state
  let showTrails = true;
  let showStars = true;
  let spawnMass = 2;
  let spawnFixed = false;
  let selectedBodyId = null;
  let dragLaunch = null;
  const stars = id === "orbit" ? createStarfield(state.seed) : [];

  // Life UI state
  let lifeMode = "paint"; // "paint" | "stamp"
  let selectedPattern = "glider";
  let stampRotate = 0;
  let stampFlip = false;
  let paintState = null; // { pointerId, value }
  let hoverCell = null; // { x, y }
  let kbCell = { x: Math.floor((state.width || 48) / 2), y: Math.floor((state.height || 32) / 2) };

  // Build DOM
  root.replaceChildren();

  const statusBadge = el("span", { className: "sim-badge", textContent: state.paused ? "PAUSED" : "LIVE" });
  const header = el(
    "div",
    { className: "sim-header" },
    el("span", {
      className: "sim-title",
      textContent: id === "orbit" ? "ORBITAL SANDBOX // N-BODY" : "ARTIFICIAL LIFE // CELLULAR",
    }),
    statusBadge
  );

  const playBtn = el("button", {
    type: "button",
    className: "sim-btn sim-btn--primary",
    textContent: state.paused ? "Play" : "Pause",
    title: "Play / Pause (Space)",
    "aria-pressed": String(!state.paused),
  });
  const stepBtn = el("button", {
    type: "button",
    className: "sim-btn",
    textContent: "Step",
    title: "Advance 1 step (.)",
  });
  const resetBtn = el("button", {
    type: "button",
    className: "sim-btn",
    textContent: "Reset",
    title: "Reset current preset (R)",
  });
  const clearBtn = el("button", {
    type: "button",
    className: "sim-btn",
    textContent: "Clear",
    title: "Clear simulation (C)",
  });

  const speedSelect = el("select", { className: "sim-select", "aria-label": "Simulation speed" });
  if (id === "orbit") {
    for (const [val, lbl] of [
      ["0.25", "0.25x"],
      ["0.5", "0.5x"],
      ["1", "1x"],
      ["2", "2x"],
      ["4", "4x"],
    ]) {
      speedSelect.appendChild(el("option", { value: val, textContent: lbl, selected: val === "1" }));
    }
  } else {
    for (const [val, lbl] of [
      ["2", "2 gen/s"],
      ["5", "5 gen/s"],
      ["10", "10 gen/s"],
      ["20", "20 gen/s"],
      ["60", "Max"],
    ]) {
      speedSelect.appendChild(el("option", { value: val, textContent: lbl, selected: val === "10" }));
    }
  }

  const presetSelect = el("select", { className: "sim-select", "aria-label": "Preset" });
  const presetList = id === "orbit" ? ORBIT_PRESETS : LIFE_PRESETS;
  for (const p of presetList) {
    presetSelect.appendChild(
      el("option", { value: p.value, textContent: p.label, selected: p.value === state.preset })
    );
  }

  const toolbar = el(
    "div",
    { className: "sim-toolbar", role: "toolbar", "aria-label": "Simulation controls" },
    el("div", { className: "sim-group" }, playBtn, stepBtn, resetBtn, clearBtn),
    el(
      "div",
      { className: "sim-group" },
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Speed" }), speedSelect),
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Preset" }), presetSelect)
    )
  );

  const canvas = el("canvas", {
    className: "sim-canvas",
    tabindex: "0",
    role: "img",
    "aria-label":
      id === "orbit"
        ? "Interactive orbital sandbox canvas. Drag on empty space to launch a body, click a body to edit."
        : "Interactive artificial life grid canvas. Drag to paint cells or click to stamp patterns.",
  });

  const hintLeft = el("span", {
    textContent:
      id === "orbit"
        ? "Drag empty space to launch • Tap body to edit"
        : "Drag to paint • Arrow keys + Enter on grid",
  });
  const hintRight = el("span", {
    textContent: prefersReducedMotion ? "Reduced motion: paused" : "Space: Play/Pause • .: Step",
  });

  const stageWrap = el(
    "div",
    { className: "sim-stage-wrap" },
    canvas,
    el("div", { className: "sim-hint" }, hintLeft, hintRight)
  );

  // Readouts (4 compact chips)
  const statValues = [];
  const readoutLabels =
    id === "orbit"
      ? ["Time", "Bodies", "Energy", "Merges"]
      : ["Generation", "Population", "Density", "Rule"];
  const readouts = el(
    "div",
    { className: "sim-readouts", "aria-live": "off" },
    ...readoutLabels.map((lbl) => {
      const valNode = el("span", { className: "sim-stat-v", textContent: "--" });
      statValues.push(valNode);
      return el("div", { className: "sim-stat" }, el("span", { className: "sim-stat-k", textContent: lbl }), valNode);
    })
  );

  // Mode-specific secondary panels
  const panel = el("div", { className: "sim-panel" });
  const inspector = el("div", { className: "sim-inspector", hidden: true });

  // Orbit controls references
  let gravityRange, gravityVal, trailsCheck, starsCheck, clearTrailsBtn, boundarySelect, spawnMassSelect, spawnFixedCheck;
  let inspName, inspMass, inspFixed, inspColor, inspDeleteBtn, inspCloseBtn;

  // Life controls references
  let paintModeBtn, stampModeBtn, patternSelect, rotateBtn, flipBtn, ruleSelect, wrapCheck, sizeSelect;

  if (id === "orbit") {
    gravityRange = el("input", {
      type: "range",
      className: "sim-range",
      min: "0.2",
      max: "4",
      step: "0.1",
      value: String(state.G),
      "aria-label": "Gravity constant",
    });
    gravityVal = el("span", { className: "sim-stat-v", textContent: state.G.toFixed(1) });
    trailsCheck = el("input", { type: "checkbox", checked: true });
    starsCheck = el("input", { type: "checkbox", checked: true });
    clearTrailsBtn = el("button", { type: "button", className: "sim-btn", textContent: "Clear Trails" });

    boundarySelect = el("select", { className: "sim-select", "aria-label": "Boundary mode" });
    for (const [val, lbl] of [
      ["bounce", "Bounce"],
      ["wrap", "Wrap"],
      ["remove", "Escape"],
      ["none", "Open"],
    ]) {
      boundarySelect.appendChild(el("option", { value: val, textContent: lbl, selected: val === state.boundaryMode }));
    }

    spawnMassSelect = el("select", { className: "sim-select", "aria-label": "Launch mass" });
    for (const [val, lbl] of [
      ["0.5", "Moon (0.5)"],
      ["2", "Planet (2)"],
      ["15", "Gas Giant (15)"],
      ["300", "Mini Star (300)"],
      ["1500", "Star (1500)"],
    ]) {
      spawnMassSelect.appendChild(el("option", { value: val, textContent: lbl, selected: val === "2" }));
    }
    spawnFixedCheck = el("input", { type: "checkbox", checked: false });

    panel.append(
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Gravity" }), gravityRange, gravityVal),
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Bounds" }), boundarySelect),
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Launch" }), spawnMassSelect),
      el("label", { className: "sim-check" }, spawnFixedCheck, el("span", { textContent: "Fixed Star" })),
      el("label", { className: "sim-check" }, trailsCheck, el("span", { textContent: "Trails" })),
      el("label", { className: "sim-check" }, starsCheck, el("span", { textContent: "Stars" })),
      clearTrailsBtn
    );

    inspName = el("input", { type: "text", className: "sim-input sim-input--text", "aria-label": "Body name" });
    inspMass = el("input", {
      type: "number",
      className: "sim-input sim-input--num",
      min: "0.1",
      step: "any",
      "aria-label": "Body mass",
    });
    inspFixed = el("input", { type: "checkbox" });
    inspColor = el("input", { type: "color", className: "sim-swatch", "aria-label": "Body color" });
    inspDeleteBtn = el("button", { type: "button", className: "sim-btn sim-btn--danger", textContent: "Remove" });
    inspCloseBtn = el("button", { type: "button", className: "sim-btn", textContent: "Done" });

    inspector.append(
      el("strong", { textContent: "Selected:" }),
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Name" }), inspName),
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Mass" }), inspMass),
      el("label", { className: "sim-check" }, inspFixed, el("span", { textContent: "Fixed" })),
      inspColor,
      inspDeleteBtn,
      inspCloseBtn
    );
  } else {
    paintModeBtn = el("button", {
      type: "button",
      className: "sim-btn is-active",
      textContent: "Paint",
      "aria-pressed": "true",
    });
    stampModeBtn = el("button", {
      type: "button",
      className: "sim-btn",
      textContent: "Stamp",
      "aria-pressed": "false",
    });
    patternSelect = el("select", { className: "sim-select", "aria-label": "Pattern stamp" });
    for (const key of Object.keys(LIFE_PATTERNS)) {
      patternSelect.appendChild(el("option", { value: key, textContent: key, selected: key === selectedPattern }));
    }
    rotateBtn = el("button", { type: "button", className: "sim-btn", textContent: "Rot 90" });
    flipBtn = el("button", { type: "button", className: "sim-btn", textContent: "Flip" });

    ruleSelect = el("select", { className: "sim-select", "aria-label": "Life rule" });
    const currentRuleKey = formatRuleKey(state.rule);
    for (const r of LIFE_RULES) {
      ruleSelect.appendChild(el("option", { value: r.key, textContent: r.label, selected: r.key === currentRuleKey }));
    }

    wrapCheck = el("input", { type: "checkbox", checked: Boolean(state.wrap) });
    sizeSelect = el("select", { className: "sim-select", "aria-label": "Grid size" });
    const currentSizeKey = `${state.width}x${state.height}`;
    let hasSizeMatch = false;
    for (const sz of LIFE_GRID_SIZES) {
      if (sz.key === currentSizeKey) hasSizeMatch = true;
      sizeSelect.appendChild(el("option", { value: sz.key, textContent: sz.label, selected: sz.key === currentSizeKey }));
    }
    if (!hasSizeMatch) {
      sizeSelect.appendChild(el("option", { value: currentSizeKey, textContent: `${state.width} x ${state.height}`, selected: true }));
    }

    panel.append(
      el("div", { className: "sim-group" }, paintModeBtn, stampModeBtn),
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Pattern" }), patternSelect),
      el("div", { className: "sim-group" }, rotateBtn, flipBtn),
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Rule" }), ruleSelect),
      el("label", { className: "sim-field" }, el("span", { className: "sim-label", textContent: "Grid" }), sizeSelect),
      el("label", { className: "sim-check" }, wrapCheck, el("span", { textContent: "Wrap" }))
    );
  }

  const shell = el(
    "div",
    { className: "sim-shell", dataset: { skin: activeSkin, sim: id } },
    header,
    toolbar,
    stageWrap,
    readouts,
    panel,
    id === "orbit" ? inspector : null
  );
  root.appendChild(shell);

  // Canvas geometry helpers
  let canvasCssW = 400;
  let canvasCssH = 260;

  function resizeCanvas() {
    if (destroyed) return;
    const rect = canvas.getBoundingClientRect?.();
    const w = rect && rect.width > 0 ? rect.width : canvas.clientWidth || 400;
    const h = rect && rect.height > 0 ? rect.height : canvas.clientHeight || 260;
    const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2);
    canvasCssW = w;
    canvasCssH = h;
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext?.("2d");
    if (ctx && typeof ctx.setTransform === "function") {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function getOrbitTransform() {
    const b = state.bounds;
    const worldW = Math.max(1, b.maxX - b.minX);
    const worldH = Math.max(1, b.maxY - b.minY);
    const scale = Math.min(canvasCssW / worldW, canvasCssH / worldH) * 0.95;
    const midX = (b.minX + b.maxX) / 2;
    const midY = (b.minY + b.maxY) / 2;
    const cx = canvasCssW / 2;
    const cy = canvasCssH / 2;
    return {
      scale,
      toScreen: (wx, wy) => ({ sx: cx + (wx - midX) * scale, sy: cy + (wy - midY) * scale }),
      toWorld: (sx, sy) => ({ wx: midX + (sx - cx) / scale, wy: midY + (sy - cy) / scale }),
    };
  }

  function getLifeTransform() {
    const cellSize = Math.max(2, Math.min(canvasCssW / state.width, canvasCssH / state.height));
    const gridW = cellSize * state.width;
    const gridH = cellSize * state.height;
    const offsetX = (canvasCssW - gridW) / 2;
    const offsetY = (canvasCssH - gridH) / 2;
    return {
      cellSize,
      gridW,
      gridH,
      offsetX,
      offsetY,
      toCell: (sx, sy) => {
        const gx = Math.floor((sx - offsetX) / cellSize);
        const gy = Math.floor((sy - offsetY) / cellSize);
        if (gx < 0 || gx >= state.width || gy < 0 || gy >= state.height) return null;
        return { x: gx, y: gy };
      },
    };
  }

  function syncReadouts() {
    const isPaused = Boolean(state.paused);
    statusBadge.textContent = isPaused ? "PAUSED" : "LIVE";
    playBtn.textContent = isPaused ? "Play" : "Pause";
    playBtn.setAttribute("aria-pressed", String(!isPaused));

    if (id === "orbit") {
      statValues[0].textContent = `${state.time.toFixed(1)}s`;
      statValues[1].textContent = String(state.bodies.length);
      statValues[2].textContent = state.energy.total.toFixed(0);
      statValues[3].textContent = String(state.stats.merges);
    } else {
      const total = Math.max(1, state.width * state.height);
      const pct = ((state.population / total) * 100).toFixed(1);
      statValues[0].textContent = String(state.generation);
      statValues[1].textContent = String(state.population);
      statValues[2].textContent = `${pct}%`;
      statValues[3].textContent = formatRuleKey(state.rule);
    }
  }

  function syncInspector() {
    if (id !== "orbit") return;
    const body = selectedBodyId != null ? state.bodies.find((b) => b.id === selectedBodyId) : null;
    if (!body) {
      selectedBodyId = null;
      inspector.hidden = true;
      return;
    }
    inspector.hidden = false;
    inspName.value = body.name;
    inspMass.value = String(Number(body.mass.toFixed(2)));
    inspFixed.checked = Boolean(body.fixed);
    inspColor.value = /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : "#38bdf8";
  }

  function checkMilestones() {
    if (finished) return;
    if (id === "orbit") {
      if ((state.tickCount >= 180 && state.bodies.length >= 2) || state.stats.merges >= 1) {
        const score = Math.round(state.time * 10 + state.bodies.length * 25 + state.stats.merges * 50);
        emitFinish(score, "Orbital Architect");
        emitNotify("Milestone reached: Orbital Architect!");
      }
    } else {
      if (state.generation >= 40 && state.population > 0) {
        const score = state.generation + state.population;
        emitFinish(score, "Life Cultivator");
        emitNotify("Milestone reached: Life Cultivator!");
      }
    }
  }

  function renderOrbit(ctx) {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, canvasCssW, canvasCssH);

    if (showStars) {
      for (const st of stars) {
        ctx.globalAlpha = st.a;
        ctx.fillStyle = st.color;
        ctx.beginPath();
        ctx.arc(st.x * canvasCssW, st.y * canvasCssH, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    const { scale, toScreen } = getOrbitTransform();
    const b = state.bounds;
    const topLeft = toScreen(b.minX, b.minY);
    const botRight = toScreen(b.maxX, b.maxY);

    ctx.strokeStyle = palette.bounds;
    ctx.lineWidth = 1;
    ctx.strokeRect(topLeft.sx, topLeft.sy, botRight.sx - topLeft.sx, botRight.sy - topLeft.sy);

    // Trails
    if (showTrails) {
      for (const body of state.bodies) {
        const trail = body.trail;
        if (!trail || trail.length < 2) continue;
        ctx.lineWidth = Math.max(1, Math.min(2.5, body.radius * scale * 0.35));
        for (let i = 1; i < trail.length; i++) {
          const p0 = toScreen(trail[i - 1].x, trail[i - 1].y);
          const p1 = toScreen(trail[i].x, trail[i].y);
          ctx.globalAlpha = (i / trail.length) * 0.55;
          ctx.strokeStyle = body.color;
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }

    // Bodies
    for (const body of state.bodies) {
      const { sx, sy } = toScreen(body.x, body.y);
      const r = Math.max(2.5, body.radius * scale);

      // Glow
      if (typeof ctx.createRadialGradient === "function") {
        const grad = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, r * 2.4);
        grad.addColorStop(0, body.color);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = body.mass >= 200 ? 0.55 : 0.32;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, r * 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Core
      ctx.fillStyle = body.color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();

      if (body.fixed) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx - r - 4, sy);
        ctx.lineTo(sx + r + 4, sy);
        ctx.moveTo(sx, sy - r - 4);
        ctx.lineTo(sx, sy + r + 4);
        ctx.stroke();
      }

      if (body.id === selectedBodyId) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.font = "10px monospace";
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(body.name, sx + r + 8, sy + 3);
      }
    }

    // Slingshot drag preview
    if (dragLaunch) {
      const from = toScreen(dragLaunch.fromX, dragLaunch.fromY);
      const to = toScreen(dragLaunch.toX, dragLaunch.toY);
      const aimX = from.sx + (from.sx - to.sx);
      const aimY = from.sy + (from.sy - to.sy);

      ctx.strokeStyle = "rgba(250, 204, 21, 0.85)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(to.sx, to.sy);
      ctx.lineTo(from.sx, from.sy);
      ctx.lineTo(aimX, aimY);
      ctx.stroke();

      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.arc(from.sx, from.sy, Math.max(4, Math.cbrt(spawnMass) * 2.2 * scale), 0, Math.PI * 2);
      ctx.fill();

      const vx = (dragLaunch.fromX - dragLaunch.toX) * 0.05;
      const vy = (dragLaunch.fromY - dragLaunch.toY) * 0.05;
      const speed = Math.hypot(vx, vy);
      ctx.font = "10px monospace";
      ctx.fillStyle = "#fef08a";
      ctx.fillText(`v=${speed.toFixed(1)}`, from.sx + 8, from.sy - 8);
    }
  }

  function renderLife(ctx) {
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, canvasCssW, canvasCssH);

    const { cellSize, gridW, gridH, offsetX, offsetY } = getLifeTransform();

    // Grid border
    ctx.strokeStyle = palette.bounds;
    ctx.lineWidth = 1;
    ctx.strokeRect(offsetX, offsetY, gridW, gridH);

    // Subtle grid lines
    if (cellSize >= 5) {
      ctx.strokeStyle = palette.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < state.width; x++) {
        const px = Math.round(offsetX + x * cellSize) + 0.5;
        ctx.moveTo(px, offsetY);
        ctx.lineTo(px, offsetY + gridH);
      }
      for (let y = 1; y < state.height; y++) {
        const py = Math.round(offsetY + y * cellSize) + 0.5;
        ctx.moveTo(offsetX, py);
        ctx.lineTo(offsetX + gridW, py);
      }
      ctx.stroke();
    }

    // Live cells
    const pad = cellSize >= 6 ? 1 : 0;
    const size = Math.max(1, cellSize - pad * 2);
    ctx.fillStyle = palette.cell;
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        if (state.cells[y * state.width + x] === 1) {
          ctx.fillRect(offsetX + x * cellSize + pad, offsetY + y * cellSize + pad, size, size);
        }
      }
    }

    // Hover / Stamp preview
    const activeCell = hoverCell || (document.activeElement === canvas ? kbCell : null);
    if (activeCell) {
      if (lifeMode === "stamp") {
        const mat = transformAsciiPattern(selectedPattern, stampRotate, stampFlip);
        ctx.fillStyle = palette.preview;
        for (let dy = 0; dy < mat.length; dy++) {
          for (let dx = 0; dx < mat[dy].length; dx++) {
            if (mat[dy][dx] !== 1) continue;
            let cx = activeCell.x + dx;
            let cy = activeCell.y + dy;
            if (state.wrap) {
              cx = ((cx % state.width) + state.width) % state.width;
              cy = ((cy % state.height) + state.height) % state.height;
            } else if (cx < 0 || cx >= state.width || cy < 0 || cy >= state.height) {
              continue;
            }
            ctx.fillRect(offsetX + cx * cellSize + pad, offsetY + cy * cellSize + pad, size, size);
          }
        }
      } else {
        ctx.strokeStyle = palette.cursor;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(
          offsetX + activeCell.x * cellSize + 0.5,
          offsetY + activeCell.y * cellSize + 0.5,
          cellSize - 1,
          cellSize - 1
        );
      }
    }
  }

  function render() {
    if (destroyed) return;
    const ctx = canvas.getContext?.("2d");
    if (ctx) {
      if (id === "orbit") renderOrbit(ctx);
      else renderLife(ctx);
    }
    syncReadouts();
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastFrameTs = 0;
  }

  function frame(ts) {
    if (destroyed || suspended || state.paused) {
      rafId = 0;
      return;
    }
    if (!lastFrameTs) lastFrameTs = ts;
    const rawDt = Math.min(0.05, Math.max(0, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;

    if (id === "orbit") {
      engine.step(state, { type: "tick", dt: rawDt * speedMultiplier });
      syncInspector();
    } else {
      lifeAccumulator += rawDt * lifeGenPerSec;
      const steps = Math.min(8, Math.floor(lifeAccumulator));
      if (steps > 0) {
        lifeAccumulator -= steps;
        engine.step(state, { type: "tick", steps });
      }
    }

    checkMilestones();
    render();
    rafId = requestAnimationFrame(frame);
  }

  function startLoop() {
    if (destroyed || suspended || state.paused || rafId) return;
    lastFrameTs = 0;
    rafId = requestAnimationFrame(frame);
  }

  function togglePlay() {
    engine.step(state, { type: "setConfig", paused: !state.paused });
    if (state.paused) {
      stopLoop();
      render();
    } else {
      render();
      startLoop();
    }
  }

  function stepOnce() {
    const wasPaused = state.paused;
    if (wasPaused) state.paused = false;
    if (id === "orbit") {
      engine.step(state, { type: "tick", dt: (1 / 60) * speedMultiplier });
      syncInspector();
    } else {
      engine.step(state, { type: "tick", steps: 1 });
    }
    if (wasPaused) state.paused = true;
    checkMilestones();
    render();
  }

  function loadPreset(name) {
    engine.step(state, { type: "preset", name, seed });
    selectedBodyId = null;
    syncInspector();
    render();
    emitNotify(`Loaded ${name} preset`);
  }

  function clearSim() {
    engine.step(state, { type: "clear" });
    presetSelect.value = "empty";
    selectedBodyId = null;
    syncInspector();
    render();
    emitNotify("Cleared simulation");
  }

  // Transport listeners
  listen(playBtn, "click", togglePlay);
  listen(stepBtn, "click", stepOnce);
  listen(resetBtn, "click", () => {
    const name = presetSelect.value || state.preset || (id === "orbit" ? "solar" : "random");
    loadPreset(name);
  });
  listen(clearBtn, "click", clearSim);

  listen(speedSelect, "change", () => {
    const val = Number(speedSelect.value);
    if (id === "orbit") {
      speedMultiplier = Number.isFinite(val) && val > 0 ? val : 1;
    } else {
      lifeGenPerSec = Number.isFinite(val) && val > 0 ? val : 10;
    }
  });

  listen(presetSelect, "change", () => {
    loadPreset(presetSelect.value);
  });

  // Mode-specific control listeners
  if (id === "orbit") {
    listen(gravityRange, "input", () => {
      const G = Number(gravityRange.value);
      engine.step(state, { type: "setConfig", G });
      gravityVal.textContent = state.G.toFixed(1);
      render();
    });
    listen(boundarySelect, "change", () => {
      engine.step(state, { type: "setConfig", boundaryMode: boundarySelect.value });
      render();
    });
    listen(spawnMassSelect, "change", () => {
      const m = Number(spawnMassSelect.value);
      if (Number.isFinite(m) && m > 0) spawnMass = m;
    });
    listen(spawnFixedCheck, "change", () => {
      spawnFixed = Boolean(spawnFixedCheck.checked);
    });
    listen(trailsCheck, "change", () => {
      showTrails = Boolean(trailsCheck.checked);
      render();
    });
    listen(starsCheck, "change", () => {
      showStars = Boolean(starsCheck.checked);
      render();
    });
    listen(clearTrailsBtn, "click", () => {
      engine.step(state, { type: "clearTrails" });
      render();
      emitNotify("Cleared orbital trails");
    });

    const applyInspector = () => {
      if (selectedBodyId == null) return;
      const mass = Number(inspMass.value);
      engine.step(state, {
        type: "updateBody",
        id: selectedBodyId,
        patch: {
          name: inspName.value.trim() || undefined,
          mass: Number.isFinite(mass) && mass > 0 ? mass : undefined,
          fixed: Boolean(inspFixed.checked),
          color: inspColor.value,
        },
      });
      render();
    };
    listen(inspName, "change", applyInspector);
    listen(inspMass, "change", applyInspector);
    listen(inspFixed, "change", applyInspector);
    listen(inspColor, "input", applyInspector);
    listen(inspDeleteBtn, "click", () => {
      if (selectedBodyId == null) return;
      const target = state.bodies.find((b) => b.id === selectedBodyId);
      engine.step(state, { type: "removeBody", id: selectedBodyId });
      selectedBodyId = null;
      syncInspector();
      render();
      if (target) emitNotify(`Removed ${target.name}`);
    });
    listen(inspCloseBtn, "click", () => {
      selectedBodyId = null;
      syncInspector();
      render();
    });
  } else {
    const setLifeMode = (mode) => {
      lifeMode = mode;
      paintModeBtn.classList.toggle("is-active", mode === "paint");
      paintModeBtn.setAttribute("aria-pressed", String(mode === "paint"));
      stampModeBtn.classList.toggle("is-active", mode === "stamp");
      stampModeBtn.setAttribute("aria-pressed", String(mode === "stamp"));
      render();
    };
    listen(paintModeBtn, "click", () => setLifeMode("paint"));
    listen(stampModeBtn, "click", () => setLifeMode("stamp"));
    listen(patternSelect, "change", () => {
      selectedPattern = patternSelect.value;
      setLifeMode("stamp");
    });
    listen(rotateBtn, "click", () => {
      stampRotate = (stampRotate + 1) % 4;
      setLifeMode("stamp");
    });
    listen(flipBtn, "click", () => {
      stampFlip = !stampFlip;
      setLifeMode("stamp");
    });
    listen(ruleSelect, "change", () => {
      const found = LIFE_RULES.find((r) => r.key === ruleSelect.value);
      if (found) {
        engine.step(state, { type: "setConfig", rule: { birth: found.birth, survive: found.survive } });
        render();
        emitNotify(`Rule set to ${found.key}`);
      }
    });
    listen(wrapCheck, "change", () => {
      engine.step(state, { type: "setConfig", wrap: Boolean(wrapCheck.checked) });
      render();
    });
    listen(sizeSelect, "change", () => {
      const [w, h] = sizeSelect.value.split("x").map(Number);
      if (Number.isInteger(w) && Number.isInteger(h)) {
        engine.step(state, { type: "resize", width: w, height: h });
        kbCell = { x: Math.floor(state.width / 2), y: Math.floor(state.height / 2) };
        render();
        emitNotify(`Resized grid to ${w}x${h}`);
      }
    });
  }

  // Canvas Pointer / Touch interactions
  function getCanvasCoords(e) {
    const rect = canvas.getBoundingClientRect();
    return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  }

  listen(canvas, "pointerdown", (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    canvas.focus?.();
    const { sx, sy } = getCanvasCoords(e);

    if (id === "orbit") {
      const { scale, toScreen, toWorld } = getOrbitTransform();
      let hit = null;
      let bestDist = Infinity;
      for (const body of state.bodies) {
        const pos = toScreen(body.x, body.y);
        const hitR = Math.max(14, body.radius * scale + 4);
        const d = Math.hypot(sx - pos.sx, sy - pos.sy);
        if (d <= hitR && d < bestDist) {
          hit = body;
          bestDist = d;
        }
      }
      if (hit) {
        selectedBodyId = hit.id;
        syncInspector();
        render();
        return;
      }

      const { wx, wy } = toWorld(sx, sy);
      dragLaunch = {
        pointerId: e.pointerId,
        startSx: sx,
        startSy: sy,
        fromX: wx,
        fromY: wy,
        toX: wx,
        toY: wy,
      };
      canvas.setPointerCapture?.(e.pointerId);
      render();
    } else {
      const cell = getLifeTransform().toCell(sx, sy);
      if (!cell) return;
      hoverCell = cell;
      if (lifeMode === "stamp") {
        engine.step(state, {
          type: "placePattern",
          pattern: selectedPattern,
          x: cell.x,
          y: cell.y,
          rotate: stampRotate,
          flip: stampFlip,
        });
        render();
        emitNotify(`Stamped ${selectedPattern}`);
      } else {
        const current = state.cells[cell.y * state.width + cell.x];
        const nextVal = current === 1 ? 0 : 1;
        paintState = { pointerId: e.pointerId, value: nextVal };
        engine.step(state, { type: "setCell", x: cell.x, y: cell.y, alive: nextVal });
        canvas.setPointerCapture?.(e.pointerId);
        render();
      }
    }
  });

  listen(canvas, "pointermove", (e) => {
    const { sx, sy } = getCanvasCoords(e);
    if (id === "orbit") {
      if (!dragLaunch || dragLaunch.pointerId !== e.pointerId) return;
      const { wx, wy } = getOrbitTransform().toWorld(sx, sy);
      dragLaunch.toX = wx;
      dragLaunch.toY = wy;
      render();
    } else {
      const cell = getLifeTransform().toCell(sx, sy);
      hoverCell = cell;
      if (paintState && paintState.pointerId === e.pointerId && cell) {
        engine.step(state, { type: "setCell", x: cell.x, y: cell.y, alive: paintState.value });
      }
      render();
    }
  });

  const endPointer = (e) => {
    if (id === "orbit" && dragLaunch && dragLaunch.pointerId === e.pointerId) {
      const { sx, sy } = getCanvasCoords(e);
      const dist = Math.hypot(sx - dragLaunch.startSx, sy - dragLaunch.startSy);
      const { fromX, fromY, toX, toY } = dragLaunch;
      dragLaunch = null;
      canvas.releasePointerCapture?.(e.pointerId);

      if (dist >= 6) {
        const prevCount = state.bodies.length;
        engine.step(state, {
          type: "launch",
          fromX,
          fromY,
          toX,
          toY,
          speedScale: 0.05,
          mass: spawnMass,
          fixed: spawnFixed,
        });
        const newest = state.bodies[state.bodies.length - 1];
        if (state.bodies.length > prevCount && newest) {
          selectedBodyId = newest.id;
          syncInspector();
          emitNotify(`Launched ${newest.name}`);
        }
      } else if (selectedBodyId != null) {
        selectedBodyId = null;
        syncInspector();
      } else {
        engine.step(state, {
          type: "addBody",
          body: { x: fromX, y: fromY, vx: 0, vy: 0, mass: spawnMass, fixed: spawnFixed },
        });
        const newest = state.bodies[state.bodies.length - 1];
        if (newest) {
          selectedBodyId = newest.id;
          syncInspector();
          emitNotify(`Added ${newest.name}`);
        }
      }
      render();
    }

    if (id === "life" && paintState && paintState.pointerId === e.pointerId) {
      paintState = null;
      canvas.releasePointerCapture?.(e.pointerId);
    }
  };

  listen(canvas, "pointerup", endPointer);
  listen(canvas, "pointercancel", (e) => {
    if (dragLaunch && dragLaunch.pointerId === e.pointerId) dragLaunch = null;
    if (paintState && paintState.pointerId === e.pointerId) paintState = null;
    render();
  });
  listen(canvas, "pointerleave", () => {
    if (id === "life") {
      hoverCell = null;
      render();
    }
  });

  // Keyboard shortcuts
  listen(shell, "keydown", (e) => {
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

    if (e.code === "Space") {
      e.preventDefault();
      togglePlay();
      return;
    }
    if (e.key === ".") {
      e.preventDefault();
      stepOnce();
      return;
    }
    if (e.key === "r" || e.key === "R") {
      e.preventDefault();
      loadPreset(presetSelect.value || state.preset);
      return;
    }
    if (e.key === "c" || e.key === "C") {
      e.preventDefault();
      clearSim();
      return;
    }
    if (e.key === "Escape") {
      dragLaunch = null;
      selectedBodyId = null;
      syncInspector();
      render();
      return;
    }

    if (id === "orbit") {
      if ((e.key === "Delete" || e.key === "Backspace") && selectedBodyId != null) {
        e.preventDefault();
        engine.step(state, { type: "removeBody", id: selectedBodyId });
        selectedBodyId = null;
        syncInspector();
        render();
        emitNotify("Removed selected body");
      } else if ((e.key === "[" || e.key === "]") && state.bodies.length > 0) {
        e.preventDefault();
        const idx = state.bodies.findIndex((b) => b.id === selectedBodyId);
        const dir = e.key === "]" ? 1 : -1;
        const nextIdx = idx === -1 ? 0 : (idx + dir + state.bodies.length) % state.bodies.length;
        selectedBodyId = state.bodies[nextIdx].id;
        syncInspector();
        render();
      }
    } else {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        kbCell.x = (kbCell.x - 1 + state.width) % state.width;
        render();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        kbCell.x = (kbCell.x + 1) % state.width;
        render();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        kbCell.y = (kbCell.y - 1 + state.height) % state.height;
        render();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        kbCell.y = (kbCell.y + 1) % state.height;
        render();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (lifeMode === "stamp") {
          engine.step(state, {
            type: "placePattern",
            pattern: selectedPattern,
            x: kbCell.x,
            y: kbCell.y,
            rotate: stampRotate,
            flip: stampFlip,
          });
        } else {
          engine.step(state, { type: "toggle", x: kbCell.x, y: kbCell.y });
        }
        render();
      }
    }
  });

  // Resize handling
  const onResize = () => {
    resizeCanvas();
    render();
  };
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(onResize);
    ro.observe(stageWrap);
    cleanups.push(() => ro.disconnect());
  } else if (typeof window !== "undefined") {
    listen(window, "resize", onResize);
  }

  // Initial draw & start
  resizeCanvas();
  syncInspector();
  render();
  if (!state.paused) {
    startLoop();
  }

  return {
    snapshot() {
      return cloneState(state);
    },
    suspend() {
      if (destroyed || suspended) return;
      suspended = true;
      stopLoop();
    },
    resume() {
      if (destroyed || !suspended) return;
      suspended = false;
      resizeCanvas();
      render();
      if (!state.paused) {
        startLoop();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      while (cleanups.length > 0) {
        const fn = cleanups.pop();
        try {
          fn();
        } catch {
          // Ignore cleanup errors during teardown
        }
      }
      shell.remove?.();
      root.replaceChildren?.();
    },
  };
}
