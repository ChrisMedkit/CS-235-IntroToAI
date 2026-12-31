// Sorting page: records every step with sortSteps(), then replays them as bar animations.
import { sortSteps, applyStep, PSEUDOCODE } from "./cs-lib.js";
import { registerCSAdapter } from "./cs-bridge.js";

const AVERAGE = {
  bubble: "O(n²)",
  insertion: "O(n²)",
  selection: "O(n²)",
  merge: "O(n log n)",
  quick: "O(n log n)",
  heap: "O(n log n)",
};

const state = {
  values: [], // the unsorted array this run started from
  current: [], // values with steps[0..pos) applied
  steps: null, // computed on the first Step/Play, so changing the algorithm is free
  pos: 0,
  compares: 0,
  writes: 0,
  sorted: new Set(),
  timer: null,
  suspended: false,
  closed: false,
  resumePlayback: false,
};

let ac = null;
let initialized = false;

const $ = (id) => document.getElementById(id);
const hostWindow = () =>
  (typeof document !== "undefined" ? document.defaultView : null) ??
  (typeof window !== "undefined" ? window : null);
const algorithm = () => $("sort-algorithm").value;

/** Speed slider 1..100 -> steps per second, ~1 up to ~2200 (exponential so the slider feels even). */
const rate = () => 1.08 ** Number($("sort-speed").value);

/** New random array of `size` values in 5..100, then reset. */
function shuffle(size) {
  state.values = Array.from({ length: size }, () => 5 + Math.floor(Math.random() * 96));
  reset();
}

/** Back to the start of this array (same values), paused. */
function reset() {
  pause();
  Object.assign(state, { current: [...state.values], steps: null, pos: 0, compares: 0, writes: 0 });
  state.sorted.clear();
  $("sort-bigo").textContent = AVERAGE[algorithm()];
  $("sort-status").textContent = "Press Play, or Step to go one move at a time.";
  renderStats();
  renderBars();
  renderPseudocode(-1);
}

/** One .bar per value (height = value%); highlight the indices the current step touches. */
function renderBars(step) {
  const container = $("sort-bars");
  if (container.children.length !== state.current.length) {
    container.replaceChildren(
      ...state.current.map(() =>
        Object.assign(document.createElement("div"), { className: "bar" }),
      ),
    );
  }
  const touched = step && step.type !== "sorted" ? [step.i, step.j] : [];
  const hot = step?.type === "compare" ? "comparing" : "swapping";
  [...container.children].forEach((bar, index) => {
    bar.style.height = `${state.current[index]}%`;
    bar.className = "bar";
    if (state.sorted.has(index)) bar.classList.add("sorted");
    if (touched.includes(index)) bar.classList.add(hot);
  });
}

/** Fill #sort-code from PSEUDOCODE and highlight `line` (-1 = none). */
function renderPseudocode(line) {
  const list = $("sort-code");
  const lines = PSEUDOCODE[algorithm()];
  if (list.dataset.algorithm !== algorithm()) {
    list.dataset.algorithm = algorithm();
    list.replaceChildren(
      ...lines.map((text) => Object.assign(document.createElement("li"), { textContent: text })),
    );
  }
  [...list.children].forEach((li, index) => {
    li.classList.toggle("active", index === line);
    if (index === line) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  });
}

function renderStats() {
  $("sort-compares").textContent = state.compares;
  $("sort-writes").textContent = state.writes;
}

/** Plain-English description of a step, for the status line when stepping by hand. */
function describe(step) {
  const v = (i) => state.current[i];
  if (step.type === "compare")
    return `Compare a[${step.i}] = ${v(step.i)} with a[${step.j}] = ${v(step.j)}.`;
  if (step.type === "swap")
    return `Swap a[${step.i}] and a[${step.j}]; now ${v(step.i)}, ${v(step.j)}.`;
  if (step.type === "write") return `Write ${step.value} into a[${step.i}].`;
  return `a[${step.i}] = ${v(step.i)} is in its final place.`;
}

/** Apply the next step to the data (no drawing). Returns it, or null when there is none left. */
function advance() {
  state.steps ??= sortSteps(algorithm(), state.values);
  if (state.pos >= state.steps.length) return null;
  const s = state.steps[state.pos++];
  applyStep(state.current, s);
  if (s.type === "compare") state.compares++;
  else if (s.type === "sorted") state.sorted.add(s.i);
  else state.writes++;
  return s;
}

/**
 * Draw after one or more advance() calls.
 * @param {object} s  the last step applied
 * @param {boolean} [announce]  describe it in the status line (manual Step only; during
 *   Play that would flood screen readers)
 */
function show(s, announce = false) {
  renderStats();
  renderBars(s);
  renderPseudocode(s.line);
  if (state.pos === state.steps.length) finish();
  else if (announce) $("sort-status").textContent = describe(s);
}

function finish() {
  pause();
  renderBars();
  renderPseudocode(-1);
  $("sort-status").textContent =
    `Sorted ${state.values.length} values with ${state.compares} comparisons and ${state.writes} swaps/writes.`;
}

/** Redraw bars, stats, and pseudocode for the current step without changing playback state. */
function redrawCurrent() {
  renderStats();
  if (state.steps && state.pos >= state.steps.length) {
    renderBars();
    renderPseudocode(-1);
    return;
  }
  const last = state.pos > 0 ? state.steps?.[state.pos - 1] : undefined;
  renderBars(last);
  renderPseudocode(last ? last.line : -1);
}

/** Timers can't fire much faster than ~60/s, so fast speeds apply several steps per frame. */
function tick() {
  if (state.suspended || state.closed) return;
  const perTick = Math.max(1, Math.round(rate() / 60));
  let last = null;
  for (let k = 0; k < perTick; k++) last = advance() ?? last;
  if (last) show(last);
  // finish() already paused on the last step; only schedule while steps remain.
  if (!state.suspended && !state.closed && state.pos < state.steps.length)
    state.timer = setTimeout(tick, perTick > 1 ? 16 : 1000 / rate());
}

function play() {
  if (state.suspended || state.closed) return;
  if (state.steps && state.pos >= state.steps.length) reset(); // finished: replay the same array
  $("sort-play").textContent = "Pause";
  $("sort-status").textContent = "Playing…";
  tick();
}

function pause() {
  clearTimeout(state.timer);
  state.timer = null;
  const btn = $("sort-play");
  if (btn) btn.textContent = "Play";
}

function togglePlay() {
  if (state.timer) {
    pause();
    $("sort-status").textContent = "Paused.";
  } else {
    play();
  }
}

function readState() {
  if (state.closed) throw new Error("Sorting instance is closed.");
  return {
    algorithm: algorithm(),
    size: state.values.length,
    speed: Number($("sort-speed").value),
    values: [...state.values],
    pos: state.pos,
  };
}

async function writeState(rawState, options) {
  if (state.closed) throw new Error("Sorting instance is closed.");
  const next =
    options?.validated === true
      ? rawState
      : (await import("./cs-documents.js")).validateCSState("sorting", rawState);
  state.resumePlayback = false;
  pause();
  $("sort-algorithm").value = next.algorithm;
  $("sort-size").value = String(next.values.length);
  $("sort-size-out").value = String(next.values.length);
  $("sort-speed").value = String(next.speed);
  $("sort-bigo").textContent = AVERAGE[next.algorithm];
  state.values = [...next.values];
  state.current = [...next.values];
  state.steps = sortSteps(next.algorithm, state.values);
  state.pos = 0;
  state.compares = 0;
  state.writes = 0;
  state.sorted.clear();
  for (let k = 0; k < next.pos; k++) advance();
  redrawCurrent();
  if (state.pos >= state.steps.length) finish();
  else if (state.pos > 0) $("sort-status").textContent = "Paused.";
  else $("sort-status").textContent = "Press Play, or Step to go one move at a time.";
}

function suspend() {
  if (state.suspended || state.closed) return;
  state.suspended = true;
  state.resumePlayback = Boolean(state.timer);
  pause();
  if (state.resumePlayback && $("sort-status")) $("sort-status").textContent = "Paused.";
}

function resume() {
  if (state.closed) return;
  const shouldRestart = state.suspended && state.resumePlayback;
  state.suspended = false;
  state.resumePlayback = false;
  if (!initialized) return;
  redrawCurrent();
  if (shouldRestart && (!state.steps || state.pos < state.steps.length)) play();
}

function close() {
  if (state.closed) return;
  state.closed = true;
  state.suspended = false;
  state.resumePlayback = false;
  pause();
  ac?.abort();
  ac = null;
  state.steps = null;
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
  const size = $("sort-size");
  size.addEventListener(
    "input",
    () => {
      $("sort-size-out").value = size.value;
      shuffle(Number(size.value));
    },
    { signal },
  );
  $("sort-algorithm").addEventListener("change", reset, { signal });
  $("sort-form").addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      togglePlay();
    },
    { signal },
  );
  $("sort-step").addEventListener(
    "click",
    () => {
      pause();
      const s = advance();
      if (s) show(s, true);
      else $("sort-status").textContent = "Already sorted. Press Reset or New array.";
    },
    { signal },
  );
  $("sort-shuffle").addEventListener("click", () => shuffle(Number(size.value)), { signal });
  $("sort-reset").addEventListener("click", reset, { signal });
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
  registerCSAdapter("sorting", { read: readState, write: writeState }, hostWindow());
  shuffle(Number(size.value));
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
}
