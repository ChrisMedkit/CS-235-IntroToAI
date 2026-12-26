import { validateSharedRecord } from "./experiment-records.js";
import { RECORD_VERSION, MATRIX_OPS } from "../../shared/contracts/records.js";
import { labs as mathLabs } from "../labs/math.js";
import { labs as csLabs } from "../labs/cs.js";
import { createPlayback } from "../labs/playback.js";
import { createLabRenderer } from "../labs/render.js";
import { parseMatrix, rref, formatNumber } from "../../shared/utilities/utils.js";

const LABS_BY_CATEGORY = Object.freeze({
  math: mathLabs,
  cs: csLabs,
});

const APP_TO_CATEGORY = Object.freeze({
  "math-lab": "math",
  "cs-lab": "cs",
});

const DEFAULT_TRANSFORM_INDEX = 12;
const LIVE_PREVIEW_DEBOUNCE_MS = 180;
const EPS = 1e-10;

function getDefaultLabId(category) {
  const list = LABS_BY_CATEGORY[category] || mathLabs;
  if (category === "math") {
    return list.find((lab) => lab.id === "transform")?.id ?? list[0]?.id ?? "";
  }
  return list[0]?.id ?? "";
}

function getDefaultIndex(category, labId) {
  if (category === "math" && labId === "transform") {
    return DEFAULT_TRANSFORM_INDEX;
  }
  return 0;
}

function findLab(category, labId) {
  const list = LABS_BY_CATEGORY[category] || [];
  return list.find((lab) => lab.id === labId) ?? list[0] ?? null;
}

function parseNonNegIntStrict(raw, label) {
  const trimmed = String(raw ?? "").trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error(`${label} must be a non-negative safe integer.`);
  }
  return n;
}

function parseNonNegIntLoose(raw, fallback = 0) {
  const trimmed = String(raw ?? "").trim();
  if (!/^\d+$/.test(trimmed)) return fallback;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
}

function pureDeterminant(M) {
  const n = M.length;
  if (n === 1) return M[0][0];
  if (n === 2) return M[0][0] * M[1][1] - M[0][1] * M[1][0];
  const A = M.map((row) => [...row]);
  let det = 1;
  for (let i = 0; i < n; i++) {
    let pivotRow = i;
    let maxAbs = Math.abs(A[i][i]);
    for (let r = i + 1; r < n; r++) {
      const absVal = Math.abs(A[r][i]);
      if (absVal > maxAbs) {
        maxAbs = absVal;
        pivotRow = r;
      }
    }
    if (maxAbs < EPS) return 0;
    if (pivotRow !== i) {
      [A[i], A[pivotRow]] = [A[pivotRow], A[i]];
      det = -det;
    }
    const pivot = A[i][i];
    det *= pivot;
    for (let r = i + 1; r < n; r++) {
      const factor = A[r][i] / pivot;
      for (let c = i + 1; c < n; c++) {
        A[r][c] -= factor * A[i][c];
      }
    }
  }
  return Math.abs(det) < EPS ? 0 : det;
}

function pureInverse(M) {
  const n = M.length;
  const aug = M.map((row, r) => [
    ...row,
    ...Array.from({ length: n }, (_, c) => (r === c ? 1 : 0)),
  ]);
  for (let i = 0; i < n; i++) {
    let pivotRow = i;
    let maxAbs = Math.abs(aug[i][i]);
    for (let r = i + 1; r < n; r++) {
      const absVal = Math.abs(aug[r][i]);
      if (absVal > maxAbs) {
        maxAbs = absVal;
        pivotRow = r;
      }
    }
    if (maxAbs < EPS) return null;
    if (pivotRow !== i) {
      [aug[i], aug[pivotRow]] = [aug[pivotRow], aug[i]];
    }
    const pivot = aug[i][i];
    for (let c = 0; c < 2 * n; c++) {
      aug[i][c] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = aug[r][i];
      if (Math.abs(factor) < EPS) continue;
      for (let c = 0; c < 2 * n; c++) {
        aug[r][c] -= factor * aug[i][c];
      }
    }
  }
  return aug.map((row) =>
    row.slice(n).map((v) => (Math.abs(v) < EPS ? 0 : v)),
  );
}

function pureTranspose(M) {
  const rows = M.length;
  const cols = M[0].length;
  return Array.from({ length: cols }, (_, c) =>
    Array.from({ length: rows }, (__, r) => M[r][c]),
  );
}

function formatEigenValue(v) {
  if (typeof v === "number") return formatNumber(v);
  const re = formatNumber(v.re);
  const im = formatNumber(Math.abs(v.im));
  if (im === "0") return re;
  if (re === "0") return `${v.im < 0 ? "-" : ""}${im}i`;
  return `${re} ${v.im < 0 ? "-" : "+"} ${im}i`;
}

function computeMatrixPreview(text, op) {
  const rows = parseMatrix(text);
  const rCount = rows.length;
  const cCount = rows[0].length;
  const size = `${rCount}x${cCount}`;

  if (op === "rref") {
    const out = rref(rows);
    const rank = out.matrix.filter((row) => row.some((v) => Math.abs(v) >= EPS)).length;
    return {
      title: `Matrix ${size} (RREF)`,
      detail: `Rank ${rank}, ${out.steps.length} step(s)`,
      matrix: out.matrix,
      lines: [`RREF (${size}), rank = ${rank}`],
    };
  }
  if (op === "transpose") {
    const t = pureTranspose(rows);
    return {
      title: `Matrix ${size} (Transpose)`,
      detail: `Transposed to ${cCount}x${rCount}`,
      matrix: t,
      lines: [`Transpose (${cCount}x${rCount})`],
    };
  }
  if (rCount !== cCount) {
    throw new Error(`Operation "${op}" requires a square matrix (got ${size}).`);
  }
  if (op === "det") {
    const d = pureDeterminant(rows);
    return {
      title: `Matrix ${size} (Determinant)`,
      detail: `det(A) = ${formatNumber(d)}`,
      matrix: rows,
      lines: [`det(A) = ${formatNumber(d)}`],
    };
  }
  if (op === "inv") {
    const inv = pureInverse(rows);
    if (!inv) {
      return {
        title: `Matrix ${size} (Inverse)`,
        detail: "Matrix is singular (no inverse)",
        matrix: rows,
        lines: ["Singular matrix: det(A) = 0, no inverse."],
      };
    }
    return {
      title: `Matrix ${size} (Inverse)`,
      detail: "Computed A^-1",
      matrix: inv,
      lines: [`Inverse A^-1 (${size})`],
    };
  }
  if (op === "eigs") {
    if (typeof globalThis.math?.eigs === "function") {
      const { values } = globalThis.math.eigs(rows);
      const formatted = values.map((v) => formatEigenValue(v));
      return {
        title: `Matrix ${size} (Eigenvalues)`,
        detail: `lambda = ${formatted.join(", ")}`,
        matrix: rows,
        lines: formatted.map((v, i) => `lambda_${i + 1} = ${v}`),
      };
    }
    if (rCount === 2) {
      const tr = rows[0][0] + rows[1][1];
      const det = rows[0][0] * rows[1][1] - rows[0][1] * rows[1][0];
      const disc = tr * tr - 4 * det;
      const vals =
        disc >= 0
          ? [
              formatNumber((tr + Math.sqrt(disc)) / 2),
              formatNumber((tr - Math.sqrt(disc)) / 2),
            ]
          : [
              formatEigenValue({ re: tr / 2, im: Math.sqrt(-disc) / 2 }),
              formatEigenValue({ re: tr / 2, im: -Math.sqrt(-disc) / 2 }),
            ];
      return {
        title: `Matrix ${size} (Eigenvalues)`,
        detail: `lambda = ${vals.join(", ")}`,
        matrix: rows,
        lines: vals.map((v, i) => `lambda_${i + 1} = ${v}`),
      };
    }
    return {
      title: `Matrix ${size} (Eigenvalues)`,
      detail: `Trace = ${formatNumber(rows.reduce((s, r, i) => s + r[i], 0))}`,
      matrix: rows,
      lines: ["Eigenvalue preview requires 2x2 or math.js runtime."],
    };
  }
  throw new Error(`Unsupported matrix operation "${String(op)}".`);
}

function buildEl(tag, attrs = {}, text) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === "className") el.className = v;
    else el.setAttribute(k, String(v));
  }
  if (text !== undefined) el.textContent = String(text);
  return el;
}

/**
 * Create a self-contained, synchronous experiment editor inside `root`.
 * Supports matrix, note, and math-lab/cs-lab experiment records.
 */
export function createExperimentEditor({ root, onDirty, notify } = {}) {
  if (!root || typeof root.appendChild !== "function") {
    throw new TypeError("createExperimentEditor requires a valid DOM root element.");
  }

  const ac = new AbortController();
  const { signal } = ac;

  let destroyed = false;
  let readOnly = false;
  let suspended = false;
  let isProgrammatic = false;
  let currentType = "experiment";
  let currentCategory = "math";
  let currentStatus = "stopped";
  let currentIndex = 0;
  let currentTotal = 0;
  let previewTimer = null;
  let hasActiveFrames = false;

  // Build scoped DOM
  const container = buildEl("div", {
    className: "exp-editor",
    "data-exp-editor": "1",
  });

  // Left pane: controls & main #exp-input
  const controlsPane = buildEl("section", { className: "exp-controls" });

  // Type & operation/lab settings
  const settingsGrid = buildEl("div", { className: "exp-settings" });

  const typeField = buildEl("div", { className: "exp-field" });
  const typeLabel = buildEl("label", { for: "exp-type" }, "Record Type");
  const typeSelect = buildEl("select", { id: "exp-type" });
  for (const [val, label] of [
    ["experiment", "Lab Experiment"],
    ["matrix", "Matrix"],
    ["note", "Note"],
  ]) {
    typeSelect.appendChild(buildEl("option", { value: val }, label));
  }
  typeField.append(typeLabel, typeSelect);
  settingsGrid.appendChild(typeField);

  // Matrix op field
  const opField = buildEl("div", { className: "exp-field exp-matrix-only" });
  const opLabel = buildEl("label", { for: "exp-matrix-op" }, "Operation");
  const opSelect = buildEl("select", { id: "exp-matrix-op" });
  for (const op of MATRIX_OPS) {
    opSelect.appendChild(buildEl("option", { value: op }, op.toUpperCase()));
  }
  opField.append(opLabel, opSelect);
  settingsGrid.appendChild(opField);

  // Experiment app/lab/seed/index fields
  const appField = buildEl("div", { className: "exp-field exp-lab-only" });
  const appLabel = buildEl("label", { for: "exp-app-id" }, "Lab Suite");
  const appSelect = buildEl("select", { id: "exp-app-id" });
  appSelect.appendChild(buildEl("option", { value: "math-lab" }, "Math Lab"));
  appSelect.appendChild(buildEl("option", { value: "cs-lab" }, "CS Lab"));
  appField.append(appLabel, appSelect);
  settingsGrid.appendChild(appField);

  const labField = buildEl("div", { className: "exp-field exp-lab-only" });
  const labLabel = buildEl("label", { for: "exp-lab-id" }, "Experiment Lab");
  const labSelect = buildEl("select", { id: "exp-lab-id" });
  labField.append(labLabel, labSelect);
  settingsGrid.appendChild(labField);

  const seedIndexRow = buildEl("div", { className: "exp-row exp-lab-only" });

  const seedField = buildEl("div", { className: "exp-field" });
  const seedLabel = buildEl("label", { for: "exp-seed" }, "Seed");
  const seedInput = buildEl("input", {
    id: "exp-seed",
    type: "number",
    min: "0",
    step: "1",
    value: "0",
  });
  seedField.append(seedLabel, seedInput);

  const indexField = buildEl("div", { className: "exp-field" });
  const indexLabel = buildEl("label", { for: "exp-index" }, "Frame Index");
  const indexInput = buildEl("input", {
    id: "exp-index",
    type: "number",
    min: "0",
    step: "1",
    value: String(DEFAULT_TRANSFORM_INDEX),
  });
  indexField.append(indexLabel, indexInput);

  const exampleBtn = buildEl(
    "button",
    { type: "button", className: "exp-example-btn" },
    "Example",
  );
  seedIndexRow.append(seedField, indexField, exampleBtn);
  settingsGrid.appendChild(seedIndexRow);

  // Main #exp-input textarea (ALWAYS present)
  const inputField = buildEl("div", { className: "exp-field exp-input-field" });
  const inputLabel = buildEl("label", { for: "exp-input" }, "Content / Input");
  const inputEl = buildEl("textarea", {
    id: "exp-input",
    rows: "7",
    spellcheck: "false",
  });
  inputField.append(inputLabel, inputEl);

  // Transport controls (for experiment live preview)
  const transportBar = buildEl("div", { className: "exp-transport exp-lab-only" });
  const runBtn = buildEl("button", { type: "button" }, "Run");
  const playBtn = buildEl("button", { type: "button" }, "Play");
  const pauseBtn = buildEl("button", { type: "button" }, "Pause");
  const stepBtn = buildEl("button", { type: "button" }, "Step");
  const rewindBtn = buildEl("button", { type: "button" }, "Rewind");
  const stopBtn = buildEl("button", { type: "button" }, "Stop");
  transportBar.append(runBtn, playBtn, pauseBtn, stepBtn, rewindBtn, stopBtn);

  const metaBar = buildEl("div", { className: "exp-meta exp-lab-only" });
  const progressTextEl = buildEl("span", { className: "exp-progress-text" }, "0 / 0");
  const statusEl = buildEl("span", { className: "exp-status" }, "Status: stopped");
  metaBar.append(progressTextEl, statusEl);

  const errorEl = buildEl("p", {
    className: "exp-error",
    role: "alert",
    "aria-live": "polite",
  });

  controlsPane.append(settingsGrid, inputField, transportBar, metaBar, errorEl);

  // Right pane: preview stage (#exp-preview canvas ALWAYS present)
  const stagePane = buildEl("section", { className: "exp-stage" });

  const frameHeader = buildEl("div", { className: "exp-frame-header" });
  const frameTitleEl = buildEl("h3", { className: "exp-frame-title" }, "Preview");
  const frameDetailEl = buildEl("p", { className: "exp-frame-detail" }, "");
  frameHeader.append(frameTitleEl, frameDetailEl);

  const canvasWrap = buildEl("div", { className: "exp-canvas-wrap" });
  const canvasToolbar = buildEl("div", { className: "exp-canvas-toolbar" });
  const viewModeEl = buildEl("span", { className: "exp-view-badge" }, "2D");
  const canvasActions = buildEl("div", { className: "exp-canvas-actions" });
  const zoomInBtn = buildEl("button", { type: "button", title: "Zoom In" }, "+");
  const zoomOutBtn = buildEl("button", { type: "button", title: "Zoom Out" }, "-");
  const resetViewBtn = buildEl("button", { type: "button" }, "Reset View");
  canvasActions.append(zoomInBtn, zoomOutBtn, resetViewBtn);
  canvasToolbar.append(viewModeEl, canvasActions);

  const canvasEl = buildEl("canvas", { id: "exp-preview" });
  canvasWrap.append(canvasToolbar, canvasEl);

  const safeTextPreview = buildEl("pre", {
    className: "exp-safe-text-preview",
    hidden: "hidden",
  });
  const tableWrap = buildEl("div", { className: "exp-table-wrap" });

  stagePane.append(frameHeader, canvasWrap, safeTextPreview, tableWrap);
  container.append(controlsPane, stagePane);
  root.replaceChildren(container);

  const renderer = createLabRenderer({
    canvas: canvasEl,
    tableWrap,
    frameTitleEl,
    frameDetailEl,
    viewModeEl,
    resetViewBtn,
    zoomInBtn,
    zoomOutBtn,
  });

  function updateTransportButtons(status) {
    const isComputing = status === "computing";
    const isPlaying = status === "playing";
    runBtn.disabled = isComputing || suspended;
    playBtn.disabled = isComputing || isPlaying || !hasActiveFrames || suspended;
    pauseBtn.disabled = isComputing || !isPlaying;
    stepBtn.disabled =
      isComputing || !hasActiveFrames || currentIndex >= currentTotal - 1 || suspended;
    rewindBtn.disabled = isComputing || !hasActiveFrames || suspended;
    stopBtn.disabled = status === "stopped";
  }

  function updateProgress(index, total) {
    currentTotal = total;
    currentIndex = total > 0 ? Math.max(0, Math.min(total - 1, index)) : 0;
    progressTextEl.textContent = total > 0 ? `${currentIndex + 1} / ${total}` : "0 / 0";
  }

  const playback = createPlayback({
    onFrame(frame, index, total) {
      if (destroyed) return;
      hasActiveFrames = true;
      errorEl.textContent = "";
      updateProgress(index, total);
      renderer.renderFrame(frame);
      updateTransportButtons(currentStatus);
    },
    onStatus(nextStatus) {
      if (destroyed) return;
      currentStatus = nextStatus;
      statusEl.textContent = `Status: ${nextStatus}`;
      if (nextStatus === "stopped") {
        hasActiveFrames = false;
        updateProgress(0, 0);
        if (currentType === "experiment") {
          renderer.renderFrame(null);
        }
      }
      updateTransportButtons(nextStatus);
    },
    onError(message) {
      if (destroyed) return;
      hasActiveFrames = false;
      updateProgress(0, 0);
      renderer.renderFrame(null);
      const msg = String(message || "Simulation failed.");
      errorEl.textContent = msg;
      notify?.(msg, "error");
      updateTransportButtons("stopped");
    },
  });

  function populateLabPicker(category, selectedId) {
    const list = LABS_BY_CATEGORY[category] || mathLabs;
    labSelect.replaceChildren();
    for (const lab of list) {
      labSelect.appendChild(buildEl("option", { value: lab.id }, lab.title));
    }
    const resolved = findLab(category, selectedId);
    if (resolved) {
      labSelect.value = resolved.id;
    }
    return resolved;
  }

  function syncModeVisibility() {
    container.dataset.expType = currentType;
    typeSelect.value = currentType;

    const isMatrix = currentType === "matrix";
    const isLab = currentType === "experiment";
    const isNote = currentType === "note";

    opField.hidden = !isMatrix;
    for (const el of container.querySelectorAll(".exp-lab-only")) {
      el.hidden = !isLab;
    }
    canvasToolbar.hidden = !isLab;
    safeTextPreview.hidden = !isNote;

    if (isMatrix) inputLabel.textContent = "Matrix (rows by line)";
    else if (isNote) inputLabel.textContent = "Note Text";
    else inputLabel.textContent = "Lab Input";
  }

  function drawCanvasTextPreview(title, lines) {
    const ctx = canvasEl.getContext?.("2d");
    if (!ctx) return;
    const width = canvasEl.clientWidth || canvasEl.width || 360;
    const height = canvasEl.clientHeight || canvasEl.height || 220;
    if (canvasEl.width !== width) canvasEl.width = width;
    if (canvasEl.height !== height) canvasEl.height = height;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#0b5f8f";
    ctx.font = "bold 13px monospace";
    ctx.fillText(String(title || ""), 12, 22);

    ctx.fillStyle = "#1f2933";
    ctx.font = "12px monospace";
    let y = 44;
    for (const line of lines.slice(0, 12)) {
      if (y > height - 10) break;
      ctx.fillText(String(line).slice(0, 90), 12, y);
      y += 18;
    }
  }

  function renderMatrixTableSafe(matrix) {
    tableWrap.replaceChildren();
    if (!Array.isArray(matrix) || matrix.length === 0) return;
    const table = buildEl("table", { className: "exp-table" });
    const tbody = document.createElement("tbody");
    for (const row of matrix) {
      const tr = document.createElement("tr");
      for (const cell of row) {
        tr.appendChild(buildEl("td", {}, formatNumber(cell)));
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tableWrap.appendChild(table);
  }

  function updateNonLabPreview() {
    if (destroyed) return;
    errorEl.textContent = "";

    if (currentType === "note") {
      tableWrap.replaceChildren();
      const text = inputEl.value;
      frameTitleEl.textContent = "Note Preview";
      frameDetailEl.textContent = `${text.length} character(s)`;
      safeTextPreview.textContent = text;
      const lines = text ? text.split(/\r?\n/) : ["(empty note)"];
      drawCanvasTextPreview("Note Preview", lines);
      return;
    }

    if (currentType === "matrix") {
      safeTextPreview.textContent = "";
      try {
        const preview = computeMatrixPreview(inputEl.value, opSelect.value);
        frameTitleEl.textContent = preview.title;
        frameDetailEl.textContent = preview.detail;
        renderMatrixTableSafe(preview.matrix);
        const matrixLines = preview.matrix.map((row) =>
          row.map((v) => formatNumber(v)).join("  "),
        );
        drawCanvasTextPreview(preview.title, [...preview.lines, "", ...matrixLines]);
      } catch (err) {
        tableWrap.replaceChildren();
        frameTitleEl.textContent = "Matrix Preview";
        frameDetailEl.textContent = "";
        const msg = err instanceof Error ? err.message : String(err);
        errorEl.textContent = msg;
        drawCanvasTextPreview("Matrix Preview (invalid)", [msg]);
      }
    }
  }

  function runExperimentPreview() {
    if (destroyed || suspended || currentType !== "experiment") return;
    errorEl.textContent = "";
    const category = APP_TO_CATEGORY[appSelect.value] || "math";
    const lab = findLab(category, labSelect.value);
    if (!lab) return;
    const seed = parseNonNegIntLoose(seedInput.value, 0);
    const index = parseNonNegIntLoose(
      indexInput.value,
      getDefaultIndex(category, lab.id),
    );
    playback.run({
      category,
      labId: lab.id,
      input: inputEl.value,
      seed,
      index,
    });
  }

  function triggerLivePreview({ immediate = false } = {}) {
    if (destroyed || suspended) return;
    if (previewTimer !== null) {
      globalThis.clearTimeout(previewTimer);
      previewTimer = null;
    }
    if (currentType !== "experiment") {
      updateNonLabPreview();
      return;
    }
    if (immediate) {
      runExperimentPreview();
    } else {
      previewTimer = globalThis.setTimeout(() => {
        previewTimer = null;
        runExperimentPreview();
      }, LIVE_PREVIEW_DEBOUNCE_MS);
    }
  }

  function markUserDirty() {
    if (destroyed || readOnly || isProgrammatic) return;
    onDirty?.();
  }

  // Initialize default state (math-lab transform, index 12)
  populateLabPicker("math", "transform");
  syncModeVisibility();
  updateTransportButtons("stopped");

  // Wire user events
  typeSelect.addEventListener(
    "change",
    () => {
      if (readOnly || destroyed) return;
      currentType = typeSelect.value;
      playback.stop();
      syncModeVisibility();
      markUserDirty();
      triggerLivePreview({ immediate: true });
    },
    { signal },
  );

  opSelect.addEventListener(
    "change",
    () => {
      if (readOnly || destroyed) return;
      markUserDirty();
      triggerLivePreview({ immediate: true });
    },
    { signal },
  );

  appSelect.addEventListener(
    "change",
    () => {
      if (readOnly || destroyed) return;
      const category = APP_TO_CATEGORY[appSelect.value] || "math";
      currentCategory = category;
      const lab = populateLabPicker(category, getDefaultLabId(category));
      const seed = parseNonNegIntLoose(seedInput.value, 0);
      if (lab && typeof lab.example === "function") {
        inputEl.value = lab.example(seed);
      }
      indexInput.value = String(getDefaultIndex(category, lab?.id));
      markUserDirty();
      triggerLivePreview({ immediate: true });
    },
    { signal },
  );

  labSelect.addEventListener(
    "change",
    () => {
      if (readOnly || destroyed) return;
      const category = APP_TO_CATEGORY[appSelect.value] || "math";
      const lab = findLab(category, labSelect.value);
      const seed = parseNonNegIntLoose(seedInput.value, 0);
      if (lab && typeof lab.example === "function") {
        inputEl.value = lab.example(seed);
      }
      indexInput.value = String(getDefaultIndex(category, lab?.id));
      markUserDirty();
      triggerLivePreview({ immediate: true });
    },
    { signal },
  );

  seedInput.addEventListener(
    "input",
    () => {
      if (readOnly || destroyed) return;
      markUserDirty();
      triggerLivePreview();
    },
    { signal },
  );

  indexInput.addEventListener(
    "input",
    () => {
      if (readOnly || destroyed) return;
      markUserDirty();
      triggerLivePreview();
    },
    { signal },
  );

  inputEl.addEventListener(
    "input",
    () => {
      if (readOnly || destroyed) return;
      markUserDirty();
      triggerLivePreview();
    },
    { signal },
  );

  exampleBtn.addEventListener(
    "click",
    () => {
      if (readOnly || destroyed || currentType !== "experiment") return;
      const category = APP_TO_CATEGORY[appSelect.value] || "math";
      const lab = findLab(category, labSelect.value);
      if (!lab || typeof lab.example !== "function") return;
      const seed = parseNonNegIntLoose(seedInput.value, 0);
      inputEl.value = lab.example(seed);
      indexInput.value = String(getDefaultIndex(category, lab.id));
      markUserDirty();
      triggerLivePreview({ immediate: true });
    },
    { signal },
  );

  runBtn.addEventListener("click", () => runExperimentPreview(), { signal });
  playBtn.addEventListener("click", () => playback.play(), { signal });
  pauseBtn.addEventListener("click", () => playback.pause(), { signal });
  stepBtn.addEventListener("click", () => playback.step(), { signal });
  rewindBtn.addEventListener("click", () => playback.rewind(), { signal });
  stopBtn.addEventListener("click", () => playback.stop(), { signal });

  function setRecord(record) {
    if (destroyed) return;
    const validated = validateSharedRecord(record);

    if (previewTimer !== null) {
      globalThis.clearTimeout(previewTimer);
      previewTimer = null;
    }
    playback.stop();

    isProgrammatic = true;
    try {
      currentType = validated.type;
      errorEl.textContent = "";

      if (validated.type === "matrix") {
        opSelect.value = validated.data.op;
        inputEl.value = validated.data.text;
        syncModeVisibility();
        updateNonLabPreview();
        return;
      }

      if (validated.type === "note") {
        inputEl.value = validated.data.text;
        syncModeVisibility();
        updateNonLabPreview();
        return;
      }

      // experiment (math-lab | cs-lab)
      const { appId, state } = validated.data;
      currentCategory = state.category;
      appSelect.value = appId;
      populateLabPicker(state.category, state.labId);
      seedInput.value = String(state.seed);
      indexInput.value = String(state.index);
      inputEl.value = state.input;
      syncModeVisibility();
      if (!suspended) {
        runExperimentPreview();
      }
    } finally {
      isProgrammatic = false;
    }
  }

  function getRecord() {
    if (destroyed) {
      throw new Error("Experiment editor has been destroyed.");
    }
    if (currentType === "matrix") {
      return validateSharedRecord({
        version: RECORD_VERSION,
        type: "matrix",
        data: {
          text: inputEl.value,
          op: opSelect.value,
        },
      });
    }
    if (currentType === "note") {
      return validateSharedRecord({
        version: RECORD_VERSION,
        type: "note",
        data: {
          text: inputEl.value,
        },
      });
    }
    const appId = appSelect.value;
    const category = APP_TO_CATEGORY[appId] || "math";
    const seed = parseNonNegIntStrict(seedInput.value, "Seed");
    const index = parseNonNegIntStrict(indexInput.value, "Index");
    return validateSharedRecord({
      version: RECORD_VERSION,
      type: "experiment",
      data: {
        appId,
        state: {
          category,
          labId: labSelect.value,
          input: inputEl.value,
          seed,
          index,
        },
      },
    });
  }

  function setReadOnly(flag) {
    if (destroyed) return;
    readOnly = Boolean(flag);
    inputEl.readOnly = readOnly;
    inputEl.setAttribute("aria-readonly", String(readOnly));
    typeSelect.disabled = readOnly;
    opSelect.disabled = readOnly;
    appSelect.disabled = readOnly;
    labSelect.disabled = readOnly;
    seedInput.disabled = readOnly;
    indexInput.disabled = readOnly;
    exampleBtn.disabled = readOnly;
    container.classList.toggle("is-readonly", readOnly);
  }

  function clear() {
    if (destroyed) return;
    if (previewTimer !== null) {
      globalThis.clearTimeout(previewTimer);
      previewTimer = null;
    }
    isProgrammatic = true;
    try {
      playback.stop();
      renderer.renderFrame(null);
      const ctx = canvasEl.getContext?.("2d");
      if (ctx) {
        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
      }
      inputEl.value = "";
      seedInput.value = "0";
      indexInput.value = String(
        getDefaultIndex(
          APP_TO_CATEGORY[appSelect.value] || "math",
          labSelect.value,
        ),
      );
      errorEl.textContent = "";
      frameTitleEl.textContent = "Preview";
      frameDetailEl.textContent = "";
      safeTextPreview.textContent = "";
      tableWrap.replaceChildren();
      updateProgress(0, 0);
      updateTransportButtons("stopped");
    } finally {
      isProgrammatic = false;
    }
  }

  function suspend() {
    if (destroyed || suspended) return;
    suspended = true;
    if (previewTimer !== null) {
      globalThis.clearTimeout(previewTimer);
      previewTimer = null;
    }
    if (currentStatus === "computing") {
      playback.stop();
    } else {
      playback.pause();
    }
    renderer.setSuspended(true);
    updateTransportButtons(currentStatus);
  }

  function resume() {
    if (destroyed || !suspended) return;
    suspended = false;
    renderer.setSuspended(false);
    if (currentType === "experiment") {
      if (hasActiveFrames) {
        renderer.redraw();
      } else if (inputEl.value.trim().length > 0) {
        runExperimentPreview();
      }
    } else {
      updateNonLabPreview();
    }
    updateTransportButtons(currentStatus);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (previewTimer !== null) {
      globalThis.clearTimeout(previewTimer);
      previewTimer = null;
    }
    ac.abort();
    playback.destroy();
    renderer.destroy();
    root.replaceChildren();
  }

  return {
    setRecord,
    getRecord,
    setReadOnly,
    clear,
    suspend,
    resume,
    destroy,
  };
}
