// Big-O page: growth curves (fast local 2D SVG chart, or global Plotly when present) and a benchmark that times real code.
import { GROWTH, fitComplexity } from "./cs-lib.js";
import { registerCSAdapter } from "./cs-bridge.js";
import { renderChart2D, resizeChart2D } from "../../shared/components/chart2d.js";

function renderPlot(id, traces, layout) {
  if (typeof globalThis.Plotly?.react === "function") {
    globalThis.Plotly.react(id, traces, layout, CONFIG);
  } else {
    renderChart2D(id, traces, layout);
  }
}

function resizePlot(el, sizeHint = null) {
  if (typeof globalThis.Plotly?.Plots?.resize === "function") {
    globalThis.Plotly.Plots.resize(el);
  } else {
    resizeChart2D(el, sizeHint);
  }
}

const PRETTY = {
  1: "O(1)",
  "log n": "O(log n)",
  n: "O(n)",
  "n log n": "O(n log n)",
  "n^2": "O(n²)",
  "n^3": "O(n³)",
  "2^n": "O(2ⁿ)",
  "n!": "O(n!)",
};
const EXPLODING = ["2^n", "n!"];
const VGA_COLORS = [
  "#000080",
  "#008000",
  "#800000",
  "#008080",
  "#800080",
  "#808000",
  "#ff0000",
  "#0000ff",
];
const DARK_COLORS = [
  "#7cc9ff",
  "#5ee69c",
  "#ff8e8e",
  "#5ce1e6",
  "#e19bff",
  "#ffe94a",
  "#ffb86c",
  "#ffffff",
];

const state = {
  suspended: false,
  closed: false,
  benchEpoch: 0,
  lastBench: null, // { algorithm, sizes, times, fit }
  rafId: null,
  frameTimer: null,
  cancelFrame: null,
  resumeWaiter: null,
};

let ac = null;
let resizeObserver = null;
let themeObserver = null;
let initialized = false;

const $ = (id) => document.getElementById(id);
const hostWindow = () =>
  (typeof document !== "undefined" ? document.defaultView : null) ??
  (typeof window !== "undefined" ? window : null);

/* ---------------- Growth curves ---------------- */

let cachedThemeKey = null;
let cachedThemeTokens = null;

function readThemeTokens(root) {
  const themeName = root.dataset?.astraTheme || "";
  const contrast = root.dataset?.astraContrast || "";
  const key = `${themeName}|${contrast}`;
  if (cachedThemeKey === key && cachedThemeTokens) return cachedThemeTokens;
  let surface = "#ffffff";
  let text = "#000000";
  if ((themeName || contrast) && typeof getComputedStyle === "function") {
    const css = getComputedStyle(root);
    surface = css.getPropertyValue("--surface").trim() || surface;
    text = css.getPropertyValue("--text").trim() || text;
  }
  cachedThemeKey = key;
  cachedThemeTokens = { surface, text };
  return cachedThemeTokens;
}

/** Plotly colors from the site's CSS tokens, so charts match the page. */
function theme() {
  const root = document.documentElement;
  const dark =
    root.dataset.astraContrast === "high" || root.dataset.astraTheme === "midnight-glass";
  const { surface, text } = readThemeTokens(root);
  const embedded = root.classList.contains("embedded");
  return {
    // White plot area inside the sunken .plot frame, like a 98 chart control.
    paper_bgcolor: surface,
    plot_bgcolor: surface,
    font: {
      family: embedded ? "system-ui, sans-serif" : "M PLUS Rounded 1c, system-ui, sans-serif",
      color: text,
    },
    colorway: dark ? DARK_COLORS : VGA_COLORS,
    margin: embedded ? { l: 52, r: 16, t: 16, b: 44 } : { l: 60, r: 20, t: 20, b: 50 },
    legend: { orientation: "h", y: embedded ? -0.3 : -0.2 },
    gridcolor: dark ? "#365573" : "#dfdfdf",
  };
}

const CONFIG = { responsive: true, displaylogo: false };

/** Redraw the checked growth curves for n = 1..nMax. */
function drawCurves() {
  if (state.closed || state.suspended || !$("bigo-plot")) return;
  const nMax = Number($("bigo-n").value);
  const log = $("bigo-log").checked;
  const checked = [...$("bigo-classes").querySelectorAll("input:checked")].map((box) => box.value);
  const step = Math.max(1, Math.ceil(nMax / 200)); // ~200 points is smooth enough
  const xs = [];
  for (let n = 1; n < nMax; n += step) xs.push(n);
  xs.push(nMax);
  const traces = checked.map((name) => ({
    x: xs,
    // Values past ~1e300 (2^n, n! for big n) aren't plottable: leave a gap.
    y: xs.map((n) => {
      const y = GROWTH[name](n);
      return Number.isFinite(y) && y < 1e300 ? y : null;
    }),
    name: PRETTY[name],
    mode: "lines",
    line: { width: 3 },
  }));
  // Linear scale: zoom to the tallest *polynomial* curve so 2^n and n! visibly shoot off the top.
  const tame = checked.filter((name) => !EXPLODING.includes(name));
  const yMax = tame.length
    ? Math.max(...tame.map((name) => GROWTH[name](nMax)), 1)
    : Math.max(...checked.map((name) => GROWTH[name](Math.min(nMax, 20))), 1);
  const { gridcolor, ...base } = theme();
  renderPlot(
    "bigo-plot",
    traces,
    {
      ...base,
      xaxis: { title: { text: "n (input size)" }, gridcolor },
      yaxis: log
        ? {
            title: { text: "steps (log scale)" },
            type: "log",
            dtick: 1,
            exponentformat: "power",
            gridcolor,
          }
        : { title: { text: "steps" }, range: [0, yMax * 1.05], gridcolor },
    },
  );
}

/* ---------------- Benchmark ---------------- */

const bubble = (a) => {
  for (let i = 0; i < a.length - 1; i++)
    for (let j = 0; j < a.length - 1 - i; j++)
      if (a[j] > a[j + 1]) [a[j], a[j + 1]] = [a[j + 1], a[j]];
};
const insertion = (a) => {
  for (let i = 1; i < a.length; i++) {
    const v = a[i];
    let j = i - 1;
    for (; j >= 0 && a[j] > v; j--) a[j + 1] = a[j];
    a[j + 1] = v;
  }
};
const merge = (a) => {
  if (a.length < 2) return a;
  const mid = a.length >> 1;
  const left = merge(a.slice(0, mid));
  const right = merge(a.slice(mid));
  let i = 0;
  let j = 0;
  let k = 0;
  while (i < left.length && j < right.length) a[k++] = left[i] <= right[j] ? left[i++] : right[j++];
  while (i < left.length) a[k++] = left[i++];
  while (j < right.length) a[k++] = right[j++];
  return a;
};
const quick = (a, lo = 0, hi = a.length - 1) => {
  while (lo < hi) {
    let i = lo;
    for (let j = lo; j < hi; j++) {
      if (a[j] < a[hi]) {
        [a[i], a[j]] = [a[j], a[i]];
        i++;
      }
    }
    [a[i], a[hi]] = [a[hi], a[i]];
    // Recurse into the smaller side, loop on the bigger one: stack depth stays O(log n).
    if (i - lo < hi - i) {
      quick(a, lo, i - 1);
      lo = i + 1;
    } else {
      quick(a, i + 1, hi);
      hi = i - 1;
    }
  }
};

/**
 * What each benchmark runs, its largest allowed n (bigger would freeze the tab), the textbook
 * answer, and default sizes. n log n needs a ~1000x range to tell it apart from n: over 16x the
 * two differ by only ~1.3x, which timer noise swamps.
 */
const ALGORITHMS = {
  linear: {
    expect: "n",
    sizes: "100000, 200000, 400000, 800000, 1600000",
    maxN: 10_000_000,
    sorted: false,
    mutates: false,
    run: (a) => a.indexOf(-1),
  }, // never found: full scan
  binary: {
    expect: "log n",
    sizes: "1000, 10000, 100000, 1000000",
    maxN: 10_000_000,
    sorted: true,
    mutates: false,
    run: (a) => {
      let lo = 0;
      let hi = a.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (a[mid] < 0.5)
          lo = mid + 1; // 0.5 is never in the array (integers): worst case
        else hi = mid - 1;
      }
      return lo;
    },
  },
  bubble: {
    expect: "n^2",
    sizes: "500, 1000, 2000, 4000, 8000",
    maxN: 20_000,
    sorted: false,
    mutates: true,
    run: bubble,
  },
  insertion: {
    expect: "n^2",
    sizes: "500, 1000, 2000, 4000, 8000",
    maxN: 20_000,
    sorted: false,
    mutates: true,
    run: insertion,
  },
  merge: {
    expect: "n log n",
    sizes: "1000, 10000, 100000, 1000000",
    maxN: 1_000_000,
    sorted: false,
    mutates: true,
    run: merge,
  },
  quick: {
    expect: "n log n",
    sizes: "1000, 10000, 100000, 1000000",
    maxN: 1_000_000,
    sorted: false,
    mutates: true,
    run: quick,
  },
  builtin: {
    expect: "n log n",
    sizes: "1000, 10000, 100000, 1000000",
    maxN: 1_000_000,
    sorted: false,
    mutates: true,
    run: (a) => a.sort((x, y) => x - y),
  },
};

const randomArray = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 1e9));

function clearPendingFrame() {
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  if (state.frameTimer !== null) {
    clearTimeout(state.frameTimer);
    state.frameTimer = null;
  }
  if (state.cancelFrame) {
    const resolve = state.cancelFrame;
    state.cancelFrame = null;
    resolve();
  }
  if (state.resumeWaiter) {
    const resolve = state.resumeWaiter;
    state.resumeWaiter = null;
    resolve();
  }
}

function cancelBenchmark() {
  state.benchEpoch++;
  clearPendingFrame();
  const btn = $("bench-form")?.querySelector("button");
  if (btn) btn.disabled = false;
}

async function waitForNextFrame(epoch) {
  while (!state.closed && epoch === state.benchEpoch) {
    if (state.suspended) {
      await new Promise((resolve) => {
        state.resumeWaiter = resolve;
      });
      state.resumeWaiter = null;
      continue;
    }
    await new Promise((resolve) => {
      state.cancelFrame = resolve;
      state.rafId = requestAnimationFrame(() => {
        state.rafId = null;
        state.frameTimer = setTimeout(() => {
          state.frameTimer = null;
          state.cancelFrame = null;
          resolve();
        }, 0);
      });
    });
    if (!state.suspended) break;
  }
  return !state.closed && epoch === state.benchEpoch;
}

/**
 * Average time of one run at size n. Repeats until at least 25 ms have passed, because one
 * fast run can be shorter than the browser's timer resolution (0.1 ms or worse).
 */
function measureOnce(algorithm, base) {
  let runs = 0;
  const t0 = performance.now();
  let elapsed = 0;
  do {
    algorithm.run(algorithm.mutates ? base.slice() : base);
    runs++;
    elapsed = performance.now() - t0;
  } while (elapsed < 25);
  return elapsed / runs;
}

/**
 * Time one algorithm on each size: median of 3 measurements (1 if a run is slow), with a short
 * warm-up so the JIT compiler has optimized the code first.
 * @returns {Promise<number[]|null>} ms per run, one per size, or null if cancelled/closed
 */
async function benchmark(name, sizes, epoch) {
  const algorithm = ALGORITHMS[name];
  const times = [];
  let warm = false;
  for (const [index, n] of sizes.entries()) {
    if (state.closed || epoch !== state.benchEpoch) return null;
    $("bench-status").textContent =
      `Timing n = ${n.toLocaleString()} (${index + 1} of ${sizes.length})…`;
    if (!(await waitForNextFrame(epoch))) return null; // let the status paint before the busy loop
    const base = randomArray(n);
    if (algorithm.sorted) base.sort((x, y) => x - y);
    if (!warm) {
      measureOnce(algorithm, base); // warm-up at a real size, so the JIT has optimized the code; result discarded
      warm = true;
    }
    const first = measureOnce(algorithm, base);
    if (first > 200) {
      times.push(first);
      continue;
    }
    const samples = [first, measureOnce(algorithm, base), measureOnce(algorithm, base)].sort(
      (x, y) => x - y,
    );
    times.push(samples[1]);
  }
  return state.closed || epoch !== state.benchEpoch ? null : times;
}

/** "1000, 2000 4000" -> sorted unique positive integers, or an error message. */
function parseSizes(text, maxN) {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  const sizes = parts.map(Number);
  if (sizes.some((n) => !Number.isInteger(n) || n < 10))
    return { error: "Sizes must be whole numbers of at least 10." };
  const unique = [...new Set(sizes)].sort((a, b) => a - b);
  if (unique.length < 2 || unique.length > 8)
    return { error: "Give between 2 and 8 different sizes." };
  if (unique.at(-1) > maxN)
    return {
      error: `Keep sizes at or below ${maxN.toLocaleString()} for this algorithm, or the tab will freeze.`,
    };
  return { sizes: unique };
}

const formatMs = (t) => (t < 0.01 ? t.toExponential(2) : t < 100 ? t.toFixed(3) : t.toFixed(0));

function clearBenchmarkResults() {
  state.lastBench = null;
  $("bench-table")?.tBodies?.[0]?.replaceChildren();
  if ($("bench-fit")) $("bench-fit").textContent = "";
  if ($("bench-plot-heading")) $("bench-plot-heading").hidden = true;
  if ($("bench-plot")) $("bench-plot").hidden = true;
}

/** Table of times and growth ratios, the best-fit class, and the measured-vs-fit chart. */
function showResults(name, sizes, times) {
  const body = $("bench-table").tBodies[0];
  body.replaceChildren(
    ...sizes.map((n, i) => {
      const row = document.createElement("tr");
      const ratio = i
        ? `×${(times[i] / times[i - 1]).toFixed(2)} for ×${(n / sizes[i - 1]).toFixed(1)} n`
        : "-";
      for (const text of [n.toLocaleString(), formatMs(times[i]), ratio]) {
        row.append(Object.assign(document.createElement("td"), { textContent: text }));
      }
      return row;
    }),
  );

  const fit = fitComplexity(sizes, times);
  const expected = ALGORITHMS[name].expect;
  if (!fit) {
    state.lastBench = null;
    $("bench-plot-heading").hidden = true;
    $("bench-plot").hidden = true;
    $("bench-fit").textContent = "Too fast to measure; try bigger sizes.";
    return;
  }
  let text = `Looks like ${PRETTY[fit.best]}; the textbook answer is ${PRETTY[expected]}.`;
  if (fit.best !== expected) {
    text +=
      expected === "log n"
        ? " log n grows so slowly that timer noise and loop overhead can hide it."
        : " Real timings include caches, the JIT compiler and noise; try a wider range of sizes.";
  }
  $("bench-fit").textContent = text;
  state.lastBench = { algorithm: name, sizes: [...sizes], times: [...times], fit };
  $("bench-plot-heading").hidden = false;
  $("bench-plot").hidden = false;
  drawBench();
}

function drawBench() {
  if (state.closed || state.suspended || !state.lastBench || !$("bench-plot")) return;
  const { sizes, times, fit } = state.lastBench;
  const lo = sizes[0];
  const hi = sizes.at(-1);
  const xs = Array.from({ length: 60 }, (_, k) => lo + ((hi - lo) * k) / 59);
  const { gridcolor, ...base } = theme();
  $("bench-plot-heading").hidden = false;
  $("bench-plot").hidden = false;
  renderPlot(
    "bench-plot",
    [
      { x: sizes, y: times, mode: "markers", name: "measured", marker: { size: 11 } },
      {
        x: xs,
        y: xs.map((n) => fit.c * GROWTH[fit.best](n)),
        mode: "lines",
        name: `best fit: ${PRETTY[fit.best]}`,
      },
    ],
    {
      ...base,
      xaxis: { title: { text: "n (input size)" }, gridcolor },
      yaxis: { title: { text: "time per run (ms)" }, rangemode: "tozero", gridcolor },
    },
  );
}

/* ---------------- Lifecycle & state adapter ---------------- */

function readState() {
  if (state.closed) throw new Error("Big-O instance is closed.");
  const classes = [...$("bigo-classes").querySelectorAll("input:checked")].map((box) => box.value);
  return {
    classes,
    nMax: Number($("bigo-n").value),
    logScale: Boolean($("bigo-log").checked),
    benchAlgorithm: $("bench-algorithm").value,
    benchSizes: $("bench-sizes").value,
    benchmark: state.lastBench
      ? {
          algorithm: state.lastBench.algorithm,
          sizes: [...state.lastBench.sizes],
          times: [...state.lastBench.times],
        }
      : null,
  };
}

async function writeState(rawState, options) {
  if (state.closed) throw new Error("Big-O instance is closed.");
  const next =
    options?.validated === true
      ? rawState
      : (await import("./cs-documents.js")).validateCSState("bigo", rawState);
  cancelBenchmark();
  for (const box of $("bigo-classes").querySelectorAll("input")) {
    box.checked = next.classes.includes(box.value);
  }
  $("bigo-n").value = String(next.nMax);
  $("bigo-n-out").value = String(next.nMax);
  $("bigo-log").checked = next.logScale;
  $("bench-algorithm").value = next.benchAlgorithm;
  $("bench-sizes").value = next.benchSizes;

  if (next.benchmark) {
    showResults(next.benchmark.algorithm, [...next.benchmark.sizes], [...next.benchmark.times]);
    $("bench-status").textContent = "Done.";
  } else {
    clearBenchmarkResults();
    $("bench-status").textContent = "";
  }
  drawCurves();
}

function suspend() {
  if (state.suspended || state.closed) return;
  state.suspended = true;
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  if (state.frameTimer !== null) {
    clearTimeout(state.frameTimer);
    state.frameTimer = null;
  }
  if (state.cancelFrame) {
    const resolve = state.cancelFrame;
    state.cancelFrame = null;
    resolve();
  }
}

function resume() {
  if (state.closed) return;
  state.suspended = false;
  if (state.resumeWaiter) {
    const resolve = state.resumeWaiter;
    state.resumeWaiter = null;
    resolve();
  }
  if (!initialized) return;
  drawCurves();
  if (state.lastBench) drawBench();
  for (const id of ["bigo-plot", "bench-plot"]) {
    const el = $(id);
    if (el && !el.hidden && el.data) resizePlot(el);
  }
}

function close() {
  if (state.closed) return;
  state.closed = true;
  state.suspended = false;
  cancelBenchmark();
  resizeObserver?.disconnect();
  resizeObserver = null;
  themeObserver?.disconnect();
  themeObserver = null;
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

  const n = $("bigo-n");
  n.addEventListener(
    "input",
    () => {
      $("bigo-n-out").value = n.value;
      drawCurves();
    },
    { signal },
  );
  $("bigo-classes").addEventListener("change", drawCurves, { signal });
  $("bigo-log").addEventListener("change", drawCurves, { signal });
  const defaultSizes = () =>
    ($("bench-sizes").value = ALGORITHMS[$("bench-algorithm").value].sizes);
  $("bench-algorithm").addEventListener("change", defaultSizes, { signal });
  $("bench-sizes").defaultValue = ALGORITHMS[$("bench-algorithm").value].sizes;
  defaultSizes();

  $("bench-form").addEventListener(
    "submit",
    async (e) => {
      e.preventDefault();
      if (state.closed) return;
      const name = $("bench-algorithm").value;
      const parsed = parseSizes($("bench-sizes").value, ALGORITHMS[name].maxN);
      if (parsed.error) {
        $("bench-status").textContent = parsed.error;
        return;
      }
      cancelBenchmark();
      const epoch = state.benchEpoch;
      const button = e.submitter ?? e.target.querySelector("button");
      button.disabled = true;
      try {
        const times = await benchmark(name, parsed.sizes, epoch);
        if (!times || state.closed || epoch !== state.benchEpoch) return;
        showResults(name, parsed.sizes, times);
        $("bench-status").textContent = "Done.";
      } finally {
        if (!state.closed && epoch === state.benchEpoch) button.disabled = false;
      }
    },
    { signal },
  );

  if (typeof ResizeObserver !== "undefined") {
    const lastSizes = new WeakMap();
    resizeObserver = new ResizeObserver((entries) => {
      if (state.suspended || state.closed) return;
      for (const entry of entries) {
        const target = entry.target;
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        const prev = lastSizes.get(target);
        if (w === 0 || h === 0 || (prev && prev.w === w && prev.h === h)) continue;
        lastSizes.set(target, { w, h });
        if (target.data && !target.hidden) resizePlot(target, { width: w, height: h });
      }
    });
    if ($("bigo-plot")) resizeObserver.observe($("bigo-plot"));
    if ($("bench-plot")) resizeObserver.observe($("bench-plot"));
  }

  if (typeof MutationObserver !== "undefined") {
    themeObserver = new MutationObserver(() => {
      cachedThemeKey = null;
      cachedThemeTokens = null;
      if (state.suspended || state.closed) return;
      drawCurves();
      if (state.lastBench) drawBench();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-astra-theme", "data-astra-contrast"],
    });
  }

  win?.addEventListener?.(
    "pagehide",
    (e) => {
      if (!e.persisted) close();
      else suspend();
    },
    { signal },
  );

  registerCSAdapter("bigo", { read: readState, write: writeState }, hostWindow());
  drawCurves();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
}
