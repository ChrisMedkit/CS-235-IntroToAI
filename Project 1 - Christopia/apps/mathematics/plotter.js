// Function Plotter page. Fast 2D rendering via expr2d.js + chart2d.js; lazily loads
// bundled vendor/mathjs/math.min.js for advanced expressions and vendor/plotly/plotly-2.35.2.min.js for 3D mode.
import { sample2D, sampleSurface } from "../../shared/utilities/utils.js";
import { compileFastExpression, UnsupportedExpressionError } from "../../shared/utilities/expr2d.js";
import { renderChart2D, resizeChart2D } from "../../shared/components/chart2d.js";
import { loadScriptOnce } from "../../core/networking/vendor-loader.js";

const MATHJS_URL = new URL("../../vendor/mathjs/math.min.js", import.meta.url).href;
const PLOTLY_URL = new URL("../../vendor/plotly/plotly-2.35.2.min.js", import.meta.url).href;
let redrawEpoch = 0;

const POINTS_2D = 1000;
const POINTS_3D = 60; // per axis; 60x60 = 3600 evaluations, keeps rotation smooth
const $ = (id) => document.getElementById(id);
let nextId = 1; // expr-0 is in the HTML

/**
 * Validate and normalize plotted points from raw JSON or an array.
 * @param {unknown} raw
 * @returns {number[][]|null}
 */
export function parsePlotPoints(raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const arity = Array.isArray(parsed[0]) ? parsed[0].length : 0;
  if (arity !== 2 && arity !== 3) return null;
  for (const point of parsed) {
    if (!Array.isArray(point) || point.length !== arity) return null;
    if (!point.every((coord) => typeof coord === "number" && Number.isFinite(coord))) return null;
  }
  return parsed.map((point) => [...point]);
}

/**
 * Convert validated coordinate tuples into a Plotly markers trace for the current mode.
 * @param {number[][]} points
 * @param {"2d"|"3d"} mode
 * @returns {object|null}
 */
export function buildPointTrace(points, mode) {
  if (!Array.isArray(points) || points.length === 0) return null;
  const arity = mode === "3d" ? 3 : 2;
  if (
    !points.every(
      (p) =>
        Array.isArray(p) &&
        p.length === arity &&
        p.every((v) => typeof v === "number" && Number.isFinite(v)),
    )
  ) {
    return null;
  }
  if (mode === "3d") {
    return {
      type: "scatter3d",
      mode: "markers",
      name: "Points",
      x: points.map((p) => p[0]),
      y: points.map((p) => p[1]),
      z: points.map((p) => p[2]),
      marker: { size: 5 },
    };
  }
  return {
    type: "scatter",
    mode: "markers",
    name: "Points",
    x: points.map((p) => p[0]),
    y: points.map((p) => p[1]),
    marker: { size: 9 },
  };
}

/** Give each row its f₁, f₂, … label and a matching Remove label, in order. */
function renumberRows() {
  document.querySelectorAll(".expression-row").forEach((row, i) => {
    row.querySelector("label").innerHTML = `f<sub>${i + 1}</sub>`;
    row.querySelector(".remove-expr").setAttribute("aria-label", `Remove f${i + 1}`);
  });
}

/** Clone the last .expression-row with a fresh id/label (f2, f3, ...) and empty input. */
function addExpressionRow() {
  const rows = document.querySelectorAll(".expression-row");
  const row = rows[rows.length - 1].cloneNode(true);
  while ($(`expr-${nextId}`)) nextId++;
  const id = `expr-${nextId++}`;
  row.querySelector("label").htmlFor = id;
  Object.assign(row.querySelector("input"), { id, value: "" });
  $("expression-list").append(row);
  renumberRows();
  row.querySelector("input").focus();
}

/** Remove a row; keep at least one. */
function removeExpressionRow(button) {
  const rows = document.querySelectorAll(".expression-row");
  if (rows.length === 1) {
    rows[0].querySelector("input").value = "";
  } else {
    button.closest(".expression-row").remove();
    renumberRows();
  }
  $("add-expr").focus(); // the pressed button is gone; don't drop focus to <body>
  redraw();
}

/** Read #x-min..#y-max; return null and show an error if min >= max. */
function readWindow() {
  const [xMin, xMax, yMin, yMax] = ["x-min", "x-max", "y-min", "y-max"].map((id) =>
    Number($(id).value),
  );
  if (![xMin, xMax, yMin, yMax].every(Number.isFinite)) {
    $("plot-error").textContent = "Fill in all four window numbers.";
    return null;
  }
  if (xMin >= xMax || yMin >= yMax) {
    $("plot-error").textContent = "Each min must be smaller than its max.";
    return null;
  }
  return { xMin, xMax, yMin, yMax };
}

/**
 * Compile one expression using the fast local parser, falling back to math.js for advanced syntax.
 * 2D: scope {x}; 3D: scope {x, y}. Throw a readable Error for bad syntax.
 * @param {string} expr
 * @param {"2d"|"3d"} mode
 * @returns {Promise<Function>}
 */
async function compileExpression(expr, mode) {
  try {
    return compileFastExpression(expr, mode);
  } catch (err) {
    if (!(err instanceof UnsupportedExpressionError)) {
      throw err;
    }
  }
  if (typeof globalThis.math === "undefined") {
    await loadScriptOnce(MATHJS_URL);
  }
  // Desmos habit: accept "y = ...", "f(x) = ...", "z = ...".
  const code = globalThis.math.compile(expr.replace(/^\s*[a-z]\s*(\([^)]*\))?\s*=(?!=)/i, ""));
  const f = mode === "2d" ? (x) => code.evaluate({ x }) : (x, y) => code.evaluate({ x, y });
  f(0.5, 0.5); // a typo like "sinx" only fails when evaluated: surface "Undefined symbol sinx" now
  return f;
}

function layout(mode, win) {
  const embedded = document.documentElement.classList.contains("embedded");
  const base = {
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#ffffff",
    // Plotly measures labels before web fonts finish loading in a new frame.
    font: {
      family: embedded ? "system-ui, sans-serif" : "M PLUS Rounded 1c, system-ui, sans-serif",
      color: "#000000",
    },
    margin: { l: 50, r: 20, t: 20, b: 40 },
    showlegend: true,
    legend: { orientation: "h", y: embedded ? -0.36 : -0.12 },
    // The classic 16-color VGA palette, as on the Big-O page.
    colorway: [
      "#000080",
      "#008000",
      "#800000",
      "#008080",
      "#800080",
      "#808000",
      "#ff0000",
      "#0000ff",
    ],
    uirevision: `${mode}:${$("plot")?.dataset?.plotRevision || "0"}`, // keep the user's zoom / 3D camera across redraws
  };
  const axis = (range, title) => ({
    range,
    title: { text: title },
    zerolinecolor: "#000000",
    gridcolor: "#dfdfdf",
  });
  if (mode === "2d")
    return {
      ...base,
      xaxis: axis([win.xMin, win.xMax], "x"),
      yaxis: axis([win.yMin, win.yMax], "y"),
    };
  return {
    ...base,
    margin: { l: 0, r: 0, t: 0, b: 0 },
    scene: { xaxis: axis(null, "x"), yaxis: axis(null, "y"), zaxis: axis(null, "z") },
  };
}

/** Read all rows, sample each with sample2D / sampleSurface, and render into #plot. */
async function redraw() {
  const epoch = ++redrawEpoch;
  const mode = document.querySelector('[name="mode"]:checked').value;
  $("plot-error").textContent = "";
  const win = readWindow();
  if (!win) return;
  const errors = [];
  const traces = [];
  const inputs = [...document.querySelectorAll(".expression-row input")];
  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i];
    const expr = input.value.trim();
    input.removeAttribute("aria-invalid");
    if (!expr) continue;
    let f;
    try {
      f = await compileExpression(expr, mode);
    } catch (err) {
      if (epoch !== redrawEpoch) return;
      input.setAttribute("aria-invalid", "true");
      errors.push(`f${i + 1}: ${err.message}`);
      continue;
    }
    if (epoch !== redrawEpoch) return;
    const name = `f${i + 1}: ${expr}`;
    if (mode === "2d") {
      const { x, y } = sample2D(f, win.xMin, win.xMax, POINTS_2D);
      // Asymptotes (1/x, tan x): samples rarely hit the pole exactly, so Plotly would join +big to −big
      // with a vertical line. Break the line where neighbors are off-screen on opposite sides.
      const off = (v) => (v === null ? 0 : v > win.yMax ? 1 : v < win.yMin ? -1 : 0);
      for (let k = 1; k < y.length; k++) if (off(y[k]) * off(y[k - 1]) === -1) y[k] = null;
      traces.push({ type: "scatter", mode: "lines", name, x, y });
    } else {
      const surface = sampleSurface(f, [win.xMin, win.xMax], [win.yMin, win.yMax], POINTS_3D);
      // Only the first surface gets a color bar; more would pile up on the right.
      traces.push({
        type: "surface",
        name,
        showscale: traces.length === 0,
        colorscale: "Blues",
        ...surface,
      });
    }
  }
  const points = parsePlotPoints($("plot")?.dataset?.points);
  const pointTrace = points ? buildPointTrace(points, mode) : null;
  if (pointTrace) traces.push(pointTrace);
  else if (points && traces.length === 0) {
    errors.push(`Stored ${points[0].length}D points cannot be shown in ${mode.toUpperCase()} mode.`);
  }
  $("plot-error").textContent = errors.join(" ");
  const chartLayout = layout(mode, win);

  if (mode === "2d" && typeof globalThis.Plotly === "undefined") {
    renderChart2D("plot", traces, chartLayout);
    return;
  }

  if (typeof globalThis.Plotly === "undefined") {
    $("plot-error").textContent = errors.length
      ? `${errors.join(" ")} Loading 3D renderer…`
      : "Loading 3D renderer…";
    try {
      await loadScriptOnce(PLOTLY_URL);
    } catch {
      if (epoch === redrawEpoch) {
        $("plot-error").textContent = "Couldn't load the 3D renderer.";
      }
      return;
    }
    if (epoch !== redrawEpoch) return;
    $("plot-error").textContent = errors.join(" ");
  }

  globalThis.Plotly.react("plot", traces, chartLayout, { responsive: true, displaylogo: false });
}

let timer = null;
let resizeObserver = null;
if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    $("add-expr").addEventListener("click", addExpressionRow);
    $("expression-list").addEventListener("click", (e) => {
      if (e.target.closest(".remove-expr")) removeExpressionRow(e.target.closest(".remove-expr"));
    });
    // Typing redraws 250 ms after the last key, not on every key.
    $("plot-controls").addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(redraw, 250);
    });
    document.addEventListener("christopia:plot-update", () => {
      clearTimeout(timer);
      redraw();
    });
    const plotEl = $("plot");
    let lastW = 0;
    let lastH = 0;
    if (typeof ResizeObserver !== "undefined" && plotEl) {
      resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect) return;
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        if (w === 0 || h === 0 || (w === lastW && h === lastH)) return;
        lastW = w;
        lastH = h;
        if (plotEl.data) {
          if (globalThis.Plotly?.Plots?.resize) globalThis.Plotly.Plots.resize(plotEl);
          else resizeChart2D(plotEl, { width: w, height: h });
        }
      });
      resizeObserver.observe(plotEl);
    }
    redraw();
  });
  globalThis.window?.addEventListener?.("pagehide", () => {
    clearTimeout(timer);
    timer = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
  });
}
