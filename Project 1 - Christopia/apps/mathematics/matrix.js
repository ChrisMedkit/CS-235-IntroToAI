// Matrix Lab page. RREF (utils.js), transpose, determinant, and inverse run natively;
// eigenvalues lazily load bundled math.js on demand.
import { parseMatrix, rref, formatNumber } from "../../shared/utilities/utils.js";
import { loadScriptOnce } from "../../core/networking/vendor-loader.js";

const MATHJS_URL = new URL("../../vendor/mathjs/math.min.js", import.meta.url).href;
const $ = (id) => document.getElementById(id);

async function ensureMathJs() {
  if (typeof globalThis.math === "undefined") {
    await loadScriptOnce(MATHJS_URL);
  }
  return globalThis.math;
}

/** Exact-enough Gaussian elimination with partial pivoting for real square matrices. */
function nativeDet(A) {
  const n = A.length;
  const M = A.map((row) => row.slice());
  let det = 1;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) return 0;
    if (pivotRow !== col) {
      [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
      det = -det;
    }
    const pivot = M[col][col];
    det *= pivot;
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      if (factor === 0) continue;
      for (let c = col + 1; c < n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return Object.is(det, -0) ? 0 : det;
}

/** Gauss-Jordan inverse with partial pivoting on [A | I]. */
function nativeInv(A) {
  const n = A.length;
  const aug = A.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(aug[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) return null;
    if (pivotRow !== col) [aug[col], aug[pivotRow]] = [aug[pivotRow], aug[col]];
    const pivot = aug[col][col];
    for (let c = 0; c < 2 * n; c++) aug[col][c] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let c = 0; c < 2 * n; c++) aug[r][c] -= factor * aug[col][c];
    }
  }
  return aug.map((row) => row.slice(n));
}

/** A number, or a math.js Complex from eigs, as text: 2, 0.5, 1 + 2i. */
function formatValue(v) {
  if (typeof v === "number") return formatNumber(v);
  const re = formatNumber(v.re);
  const im = formatNumber(Math.abs(v.im));
  if (im === "0") return re;
  if (re === "0") return `${v.im < 0 ? "−" : ""}${im}i`;
  return `${re} ${v.im < 0 ? "−" : "+"} ${im}i`;
}

/**
 * Build a <table class="matrix"> for a 2D array (numbers via formatNumber).
 * @param {number[][]} M
 * @returns {HTMLTableElement}
 */
function matrixTable(M) {
  const table = document.createElement("table");
  table.className = "matrix";
  for (const row of M) {
    const tr = table.insertRow();
    for (const v of row) tr.insertCell().textContent = formatNumber(v);
  }
  return table;
}

function requireSquare(A, what) {
  if (A.length !== A[0].length)
    throw new Error(`${what} needs a square matrix; this one is ${A.length}×${A[0].length}.`);
}

const para = (text) => Object.assign(document.createElement("p"), { textContent: text });

/**
 * Run the chosen operation and render into #matrix-result / #matrix-steps.
 * @param {number[][]} A
 * @param {"rref"|"det"|"inv"|"eigs"|"transpose"} op
 */
async function compute(A, op) {
  const result = $("matrix-result");
  const steps = $("matrix-steps");
  result.replaceChildren();
  steps.replaceChildren();
  const size = `${A.length}×${A[0].length}`;

  if (op === "rref") {
    const out = rref(A);
    const rank = out.matrix.filter((row) => row.some((v) => v !== 0)).length;
    result.append(para(`RREF of the ${size} matrix (rank ${rank}):`), matrixTable(out.matrix));
    if (!out.steps.length)
      steps.append(
        Object.assign(document.createElement("li"), { textContent: "Already in RREF." }),
      );
    for (const step of out.steps) {
      const li = document.createElement("li");
      li.append(
        Object.assign(document.createElement("code"), { textContent: step.op }),
        matrixTable(step.matrix),
      );
      steps.append(li);
    }
    return;
  }

  steps.append(
    Object.assign(document.createElement("li"), { textContent: "Steps are shown for RREF only." }),
  );
  if (op === "transpose") {
    const transposed = A[0].map((_, j) => A.map((row) => row[j]));
    result.append(para(`Transpose (${A[0].length}×${A.length}):`), matrixTable(transposed));
  } else if (op === "det") {
    requireSquare(A, "The determinant");
    result.append(para(`det(A) = ${formatNumber(nativeDet(A))}`));
  } else if (op === "inv") {
    requireSquare(A, "The inverse");
    // A zero row in the RREF means singular; safer than det ≈ 0, which depends on the entries' scale.
    const inv = rref(A).matrix.some((row) => row.every((v) => v === 0)) ? null : nativeInv(A);
    if (!inv) {
      result.append(para("This matrix is singular (determinant 0), so it has no inverse."));
    } else {
      result.append(para("A⁻¹ ="), matrixTable(inv));
    }
  } else if (op === "eigs") {
    requireSquare(A, "Eigenvalues");
    const mathLib = await ensureMathJs();
    const { values } = mathLib.eigs(A);
    const list = document.createElement("ul");
    for (const v of values) {
      list.append(
        Object.assign(document.createElement("li"), { textContent: `λ = ${formatValue(v)}` }),
      );
    }
    result.append(para(`Eigenvalues (with repeats):`), list);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const form = $("matrix-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("matrix-error").textContent = "";
    try {
      const A = parseMatrix($("matrix-text").value);
      await compute(A, document.querySelector('[name="op"]:checked').value);
    } catch (err) {
      $("matrix-result").replaceChildren();
      $("matrix-steps").replaceChildren();
      $("matrix-error").textContent = err.message;
    }
  });
  form.querySelector('[type="submit"]').disabled = false;
});
