// Graphs page: draw on a grid, then animate gridSearch() (visited order, then the path).
import { gridSearch, generateMaze } from "./cs-lib.js";
import { registerCSAdapter } from "./cs-bridge.js";

const DEFAULT_ROWS = 21; // odd, for generateMaze
// Phones get a square grid so cells stay big enough to tap (~15 px instead of ~6 px).
const defaultCols = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(max-width: 600px)").matches
    ? 21
    : 41;
const WEIGHT = 5;
const NAMES = { bfs: "BFS", dfs: "DFS", dijkstra: "Dijkstra", astar: "A*" };

const state = {
  rows: DEFAULT_ROWS,
  cols: 41,
  grid: [], // grid[r][c] = cost to enter: 0 wall, 1 open, WEIGHT weighted
  start: [10, 5],
  end: [10, 35],
  heuristic: "manhattan",
  cells: [], // cells[r][c] = <button>
  result: null, // last gridSearch result
  frames: [], // [{r, c, kind: "visited"|"path"}] still to show
  shown: 0,
  timer: null,
  paint: null, // what a drag paints this time: "wall" | "weight" | "open" | "start" | "end"
  suspended: false,
  closed: false,
  resumeRun: false,
};

let ac = null;
let initialized = false;

const $ = (id) => document.getElementById(id);
const hostWindow = () =>
  (typeof document !== "undefined" ? document.defaultView : null) ??
  (typeof window !== "undefined" ? window : null);
const tool = () => document.querySelector('[name="tool"]:checked').value;
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
/** Speed 1..100 -> cells per second, ~1 up to ~14000 (exponential so the slider feels even). */
const rate = () => 1.1 ** Number($("graph-speed").value);

/** Fill #graph-grid with rows x cols buttons. Only one is in the Tab order (arrow keys move). */
function buildGrid(rows = state.rows, cols = state.cols) {
  state.rows = rows;
  state.cols = cols;
  const board = $("graph-grid");
  board.style.setProperty("--cols", cols);
  board.setAttribute("role", "group");
  board.setAttribute(
    "aria-label",
    `Grid, ${rows} rows by ${cols} columns. Arrow keys move, Enter or Space draws.`,
  );
  state.grid = Array.from({ length: rows }, () => Array(cols).fill(1));
  state.cells = state.grid.map((row, r) =>
    row.map((_, c) => {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "cell";
      cell.dataset.r = r;
      cell.dataset.c = c;
      cell.tabIndex = -1;
      return cell;
    }),
  );
  board.replaceChildren(...state.cells.flat());
  state.start = [Math.min(state.start[0], rows - 1), Math.min(state.start[1], cols - 1)];
  state.end = [Math.min(state.end[0], rows - 1), Math.min(state.end[1], cols - 1)];
  if (same(state.start, state.end)) state.end = [rows - 1, cols - 1];
  state.cells[state.start[0]][state.start[1]].tabIndex = 0;
  renderAll();
}

/** Base look of one cell (start / end / wall / weight / open) and its accessible name. */
function renderCell(r, c) {
  const kind = same([r, c], state.start)
    ? "start"
    : same([r, c], state.end)
      ? "end"
      : state.grid[r][c] === 0
        ? "wall"
        : state.grid[r][c] === WEIGHT
          ? "weight"
          : "open";
  const cell = state.cells[r][c];
  cell.className = kind === "open" ? "cell" : `cell ${kind}`;
  cell.setAttribute("aria-label", `Row ${r + 1}, column ${c + 1}, ${kind}`);
}

function renderAll() {
  for (let r = 0; r < state.rows; r++) for (let c = 0; c < state.cols; c++) renderCell(r, c);
}

function redrawGrid() {
  renderAll();
  for (let k = 0; k < state.shown && k < state.frames.length; k++) {
    const { r, c, kind } = state.frames[k];
    state.cells[r]?.[c]?.classList.add(kind);
  }
}

/** What this drag will paint, decided once on press: dragging from a wall erases walls, etc. */
function choosePaint(r, c) {
  const t = tool();
  if (t === "start" || t === "end") return t;
  if (t === "erase") return "open";
  const value = t === "wall" ? 0 : WEIGHT;
  return state.grid[r][c] === value ? "open" : t;
}

/** Apply state.paint to one cell. Start/end move instead of painting; walls never cover them. */
function paint(r, c) {
  const p = state.paint;
  if (p === "start" || p === "end") {
    const other = p === "start" ? state.end : state.start;
    if (same([r, c], other)) return;
    const old = state[p];
    state[p] = [r, c];
    state.grid[r][c] = Math.max(state.grid[r][c], 1); // moving onto a wall clears it
    renderCell(...old);
  } else {
    if (same([r, c], state.start) || same([r, c], state.end)) return;
    state.grid[r][c] = p === "wall" ? 0 : p === "weight" ? WEIGHT : 1;
  }
  renderCell(r, c);
  clearPath(); // the old result no longer matches the grid
}

/** Remove .visited / .path, stop any animation, reset stats (walls stay). */
function clearPath() {
  clearTimeout(state.timer);
  state.timer = null;
  state.resumeRun = false;
  state.result = null;
  state.frames = [];
  state.shown = 0;
  for (const cell of $("graph-grid").querySelectorAll(".visited, .path"))
    cell.classList.remove("visited", "path");
  $("graph-run").textContent = "Run";
  $("graph-visited").textContent = 0;
  $("graph-length").textContent = 0;
  $("graph-cost").textContent = 0;
  $("graph-status").textContent = "";
}

/** Run the search once and queue its frames: visited cells first, then the path. */
function prepare() {
  const algorithm = $("graph-algorithm").value;
  state.result = gridSearch(state.grid, state.start, state.end, algorithm, state.heuristic);
  state.frames = [
    ...state.result.visited.map(([r, c]) => ({ r, c, kind: "visited" })),
    ...state.result.path.map(([r, c]) => ({ r, c, kind: "path" })),
  ];
  state.shown = 0;
}

/** Show the next `n` frames. Returns false once everything is shown. */
function showFrames(n) {
  const { frames } = state;
  for (let k = 0; k < n && state.shown < frames.length; k++) {
    const { r, c, kind } = frames[state.shown++];
    state.cells[r][c].classList.add(kind);
    if (kind === "visited")
      $("graph-visited").textContent = Number($("graph-visited").textContent) + 1;
  }
  if (state.shown < frames.length) return true;
  finish();
  return false;
}

function finish() {
  clearTimeout(state.timer);
  state.timer = null;
  $("graph-run").textContent = "Run";
  const { path, cost, visited } = state.result;
  const name = NAMES[$("graph-algorithm").value];
  $("graph-visited").textContent = visited.length;
  $("graph-length").textContent = Math.max(path.length - 1, 0);
  $("graph-cost").textContent = cost;
  $("graph-status").textContent = path.length
    ? `${name} found a path: ${path.length - 1} moves, cost ${cost}, after visiting ${visited.length} cells.`
    : `${name} visited ${visited.length} cells: the end can't be reached.`;
}

/** Timers fire ~60/s at most, so fast speeds show several cells per frame. */
function tick() {
  if (state.suspended || state.closed) return;
  const perTick = Math.max(1, Math.round(rate() / 60));
  if (showFrames(perTick) && !state.suspended && !state.closed) {
    state.timer = setTimeout(tick, perTick > 1 ? 16 : 1000 / rate());
  }
}

/** Run / Pause / Resume. Running again after it finished starts over. */
function run() {
  if (state.suspended || state.closed) return;
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
    $("graph-run").textContent = "Resume";
    $("graph-status").textContent = "Paused.";
    return;
  }
  if (!state.result || state.shown >= state.frames.length) {
    clearPath();
    prepare();
  }
  $("graph-run").textContent = "Pause";
  $("graph-status").textContent = `Searching with ${NAMES[$("graph-algorithm").value]}…`;
  tick();
}

function step() {
  if (state.timer) run(); // pause first
  if (!state.result || state.shown >= state.frames.length) {
    clearPath();
    prepare();
  }
  if (showFrames(1)) {
    const { r, c, kind } = state.frames[state.shown - 1];
    $("graph-status").textContent =
      `${kind === "visited" ? "Visit" : "Path"}: row ${r + 1}, column ${c + 1}.`;
  }
}

function randomMaze() {
  clearPath();
  if (state.rows < 5 || state.cols < 5 || state.rows % 2 === 0 || state.cols % 2 === 0) {
    buildGrid(DEFAULT_ROWS, defaultCols());
  }
  state.grid = generateMaze(state.rows, state.cols, Math.random);
  state.start = [1, 1];
  state.end = [state.rows - 2, state.cols - 2];
  for (const row of state.cells) for (const cell of row) cell.tabIndex = -1;
  state.cells[state.start[0]][state.start[1]].tabIndex = 0;
  renderAll();
  $("graph-status").textContent = "New maze. Every open cell is reachable; press Run.";
}

function clearAll() {
  clearPath();
  state.grid = Array.from({ length: state.rows }, () => Array(state.cols).fill(1));
  renderAll();
}

/* ---------- Pointer + keyboard drawing ---------- */

/** The cell under a pointer (works for touch drags too, where the target doesn't change). */
function cellAt(x, y) {
  const el = document.elementFromPoint(x, y);
  return el?.classList.contains("cell") && el.closest("#graph-grid")
    ? [Number(el.dataset.r), Number(el.dataset.c)]
    : null;
}

function initDrawing(signal) {
  const board = $("graph-grid");
  let last = null;
  board.addEventListener(
    "pointerdown",
    (e) => {
      const at = cellAt(e.clientX, e.clientY);
      if (!at) return;
      e.preventDefault(); // no text selection / focus scroll while dragging
      state.paint = choosePaint(...at);
      paint(...at);
      last = at;
    },
    { signal },
  );
  board.addEventListener(
    "pointermove",
    (e) => {
      if (!state.paint) return;
      const at = cellAt(e.clientX, e.clientY);
      if (at && !same(at, last)) {
        paint(...at);
        last = at;
      }
    },
    { signal },
  );
  document.addEventListener("pointerup", () => (state.paint = null), { signal });
  document.addEventListener("pointercancel", () => (state.paint = null), { signal });

  board.addEventListener(
    "keydown",
    (e) => {
      const cell = e.target.closest(".cell");
      if (!cell) return;
      let r = Number(cell.dataset.r);
      let c = Number(cell.dataset.c);
      const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
      if (moves[e.key]) {
        e.preventDefault();
        r = Math.min(state.rows - 1, Math.max(0, r + moves[e.key][0]));
        c = Math.min(state.cols - 1, Math.max(0, c + moves[e.key][1]));
        cell.tabIndex = -1;
        state.cells[r][c].tabIndex = 0;
        state.cells[r][c].focus();
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        state.paint = choosePaint(r, c);
        paint(r, c);
        state.paint = null;
      }
    },
    { signal },
  );
}

function readState() {
  if (state.closed) throw new Error("Graphs instance is closed.");
  return {
    algorithm: $("graph-algorithm").value,
    heuristic: $("graph-heuristic")?.value ?? state.heuristic,
    tool: tool(),
    speed: Number($("graph-speed").value),
    rows: state.rows,
    cols: state.cols,
    grid: state.grid.map((row) => [...row]),
    start: [...state.start],
    end: [...state.end],
    shown: state.result ? state.shown : 0,
  };
}

async function writeState(rawState, options) {
  if (state.closed) throw new Error("Graphs instance is closed.");
  const next =
    options?.validated === true
      ? rawState
      : (await import("./cs-documents.js")).validateCSState("graphs", rawState);
  clearPath();
  state.paint = null;
  state.resumeRun = false;
  $("graph-algorithm").value = next.algorithm;
  state.heuristic = next.heuristic;
  if ($("graph-heuristic")) $("graph-heuristic").value = next.heuristic;
  for (const radio of document.querySelectorAll('[name="tool"]')) {
    radio.checked = radio.value === next.tool;
  }
  $("graph-speed").value = String(next.speed);

  if (state.cells.length !== next.rows || state.cells[0]?.length !== next.cols) {
    buildGrid(next.rows, next.cols);
  }
  state.rows = next.rows;
  state.cols = next.cols;
  state.start = [...next.start];
  state.end = [...next.end];
  state.grid = next.grid.map((row) => [...row]);
  for (const row of state.cells) for (const cell of row) cell.tabIndex = -1;
  state.cells[state.start[0]][state.start[1]].tabIndex = 0;
  renderAll();

  if (next.shown > 0) {
    prepare();
    if (showFrames(Math.min(next.shown, state.frames.length))) {
      $("graph-run").textContent = "Resume";
      $("graph-status").textContent = "Paused.";
    }
  } else {
    $("graph-status").textContent = "Draw walls (drag), then press Run.";
  }
}

function suspend() {
  if (state.suspended || state.closed) return;
  state.suspended = true;
  state.paint = null;
  state.resumeRun = Boolean(state.timer);
  clearTimeout(state.timer);
  state.timer = null;
  if (state.resumeRun) {
    if ($("graph-run")) $("graph-run").textContent = "Resume";
    if ($("graph-status")) $("graph-status").textContent = "Paused.";
  }
}

function resume() {
  if (state.closed) return;
  const shouldResume = state.suspended && state.resumeRun;
  state.suspended = false;
  state.resumeRun = false;
  if (!initialized) return;
  redrawGrid();
  if (shouldResume && state.shown < state.frames.length) {
    $("graph-run").textContent = "Pause";
    $("graph-status").textContent = `Searching with ${NAMES[$("graph-algorithm").value]}…`;
    tick();
  }
}

function close() {
  if (state.closed) return;
  state.closed = true;
  state.suspended = false;
  state.resumeRun = false;
  state.paint = null;
  clearTimeout(state.timer);
  state.timer = null;
  ac?.abort();
  ac = null;
}

const win = hostWindow();
if (win) {
  win.christopiaSuspend = suspend;
  win.christopiaResume = resume;
  win.christopiaClose = close;
}

function init() {
  if (initialized || state.closed) return;
  initialized = true;
  ac = new AbortController();
  const { signal } = ac;
  const cols = defaultCols();
  state.start = [10, 5];
  state.end = [10, cols - 6];
  buildGrid(DEFAULT_ROWS, cols);
  initDrawing(signal);
  $("graph-run").addEventListener("click", run, { signal });
  $("graph-step").addEventListener("click", step, { signal });
  $("graph-clear-path").addEventListener("click", clearPath, { signal });
  $("graph-clear-all").addEventListener("click", clearAll, { signal });
  $("graph-maze").addEventListener("click", randomMaze, { signal });
  $("graph-algorithm").addEventListener("change", clearPath, { signal });
  win?.addEventListener?.(
    "pagehide",
    (e) => {
      if (!e.persisted) close();
      else suspend();
    },
    { signal },
  );
  win?.addEventListener?.(
    "pageshow",
    (e) => {
      if (e.persisted) resume();
    },
    { signal },
  );
  registerCSAdapter("graphs", { read: readState, write: writeState }, hostWindow());
  $("graph-status").textContent = "Draw walls (drag), then press Run.";
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
}
