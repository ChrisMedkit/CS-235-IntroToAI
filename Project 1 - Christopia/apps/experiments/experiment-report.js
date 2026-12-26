// Pure, deterministic experiment reporting & collaboration helpers for Christopia.
// No DOM, no storage, no network fallbacks masquerading as AI.
import { askModel, MAX_EXCERPT_CHARS } from "../assistant/assistant-core.js";
import { validateRecord } from "../../shared/contracts/records.js";
import { formatNumber, parseMatrix, rref } from "../../shared/utilities/utils.js";

const EPS = 1e-10;
const CONTROL_CHAR_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const LATEX_ESCAPE_MAP = Object.freeze({
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  "$": "\\$",
  "&": "\\&",
  "#": "\\#",
  "%": "\\%",
  "_": "\\_",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
  "<": "\\textless{}",
  ">": "\\textgreater{}",
});

function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Compute determinant of a square numeric matrix using exact formulas for 1x1-3x3
 * and Gaussian elimination with partial pivoting for larger matrices.
 * @param {number[][]} M
 * @returns {number}
 */
function determinant(M) {
  const n = M.length;
  if (n === 1) return M[0][0];
  if (n === 2) return M[0][0] * M[1][1] - M[0][1] * M[1][0];
  if (n === 3) {
    return (
      M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) -
      M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) +
      M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0])
    );
  }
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
  return det;
}

/**
 * Analyze a numeric matrix for dimensions, rank, determinant, volume/area scale,
 * orientation, trace, and invertibility.
 * @param {number[][]} rows
 */
function analyzeMatrix(rows) {
  const rowCount = rows.length;
  const colCount = rows[0].length;
  const isSquare = rowCount === colCount;
  const rrefOut = rref(rows, EPS);
  const rank = rrefOut.matrix.filter((row) => row.some((v) => Math.abs(v) >= EPS)).length;

  const info = {
    rows: rowCount,
    cols: colCount,
    isSquare,
    rank,
    matrix: rows,
    det: null,
    volumeScale: null,
    orientation: null,
    trace: null,
    invertible: null,
  };

  if (isSquare) {
    const rawDet = determinant(rows);
    const det = Math.abs(rawDet) < EPS ? 0 : rawDet;
    const volumeScale = Math.abs(det);
    const trace = rows.reduce((sum, row, idx) => sum + row[idx], 0);
    let orientation = "degenerate (singular, collapsed)";
    if (det > 0) orientation = "orientation-preserving (det > 0)";
    else if (det < 0) orientation = "orientation-reversing (det < 0)";

    info.det = det;
    info.volumeScale = volumeScale;
    info.orientation = orientation;
    info.trace = Math.abs(trace) < EPS ? 0 : trace;
    info.invertible = det !== 0 && rank === rowCount;
  }

  return info;
}

/**
 * Try to extract a numeric matrix from a validated record.
 * @param {object} record
 * @returns {number[][] | null}
 */
function extractMatrixFromRecord(record) {
  if (record.type === "matrix") {
    return parseMatrix(record.data.text);
  }
  if (record.type === "experiment" && record.data.appId === "math-lab") {
    const state = record.data.state;
    if (typeof state.input === "string" && state.input.trim().length > 0) {
      if (state.labId === "transform" || !state.labId) {
        try {
          return parseMatrix(state.input);
        } catch {
          return null;
        }
      }
    }
    if (Array.isArray(state.matrix)) {
      const text = state.matrix
        .map((row) => (Array.isArray(row) ? row.join(" ") : ""))
        .join("\n");
      if (text.trim()) {
        try {
          return parseMatrix(text);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function formatSettingValue(value) {
  if (value === null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

/**
 * Collect sorted simulation settings from an experiment state object,
 * excluding large/primary fields rendered separately.
 * @param {Record<string, unknown>} state
 * @returns {Array<[string, string]>}
 */
function collectSimulationSettings(state) {
  const excluded = new Set(["input", "notes", "note", "matrix"]);
  const keys = Object.keys(state)
    .filter((k) => !excluded.has(k) && state[k] !== undefined)
    .sort();
  return keys.map((key) => [key, formatSettingValue(state[key])]);
}

function formatMatrixPropertiesLines(analysis) {
  const lines = [
    `Matrix dimensions: ${analysis.rows}x${analysis.cols} (rank ${analysis.rank}).`,
  ];
  if (analysis.isSquare) {
    const scaleLabel =
      analysis.rows === 2
        ? "area/volume scale factor"
        : analysis.rows === 3
          ? "volume scale factor"
          : "volume scale factor";
    lines.push(
      `Determinant: ${formatNumber(analysis.det)}; ${scaleLabel}: ${formatNumber(analysis.volumeScale)}; orientation: ${analysis.orientation}.`,
    );
    lines.push(
      `Trace: ${formatNumber(analysis.trace)}; invertible: ${analysis.invertible ? "yes" : "no"}.`,
    );
  }
  return lines;
}

/**
 * Produce a deterministic offline explanation of an experiment or tool record
 * using real computed properties (determinant, volume scale, orientation, rank,
 * trace, notes, and simulation settings).
 * @param {object} record
 * @returns {string}
 */
export function describeExperiment(record) {
  const valid = validateRecord(record);
  const lines = [];

  if (valid.type === "experiment") {
    const { appId, state } = valid.data;
    const labId = typeof state.labId === "string" && state.labId ? state.labId : "default";
    lines.push(`Experiment (${appId}, lab: ${labId}).`);

    const matrix = extractMatrixFromRecord(valid);
    if (matrix) {
      const analysis = analyzeMatrix(matrix);
      lines.push(...formatMatrixPropertiesLines(analysis));
    } else if (typeof state.input === "string" && state.input.trim()) {
      lines.push(`Input: ${state.input.trim().replace(/\s+/g, " ")}`);
    }

    const settings = collectSimulationSettings(state);
    if (settings.length > 0) {
      const formatted = settings.map(([k, v]) => `${k}=${v}`).join(", ");
      lines.push(`Simulation settings: ${formatted}.`);
    }

    const notes =
      typeof state.notes === "string" && state.notes.trim()
        ? state.notes.trim()
        : typeof state.note === "string" && state.note.trim()
          ? state.note.trim()
          : "";
    if (notes) {
      lines.push(`Notes: ${notes}`);
    }
    return lines.join("\n");
  }

  if (valid.type === "matrix") {
    const matrix = parseMatrix(valid.data.text);
    const analysis = analyzeMatrix(matrix);
    lines.push(`Matrix record (operation: ${valid.data.op}).`);
    lines.push(...formatMatrixPropertiesLines(analysis));
    return lines.join("\n");
  }

  if (valid.type === "function") {
    lines.push(
      `Function plotter record (${valid.data.mode}, ${valid.data.expressions.length} expression(s)): ${valid.data.expressions.join("; ")}.`,
    );
    if (valid.data.points) {
      lines.push(`Sampled points: ${valid.data.points.length}.`);
    }
    return lines.join("\n");
  }

  if (valid.type === "table") {
    const cols = valid.data.rows[0]?.length ?? 0;
    const headerInfo = valid.data.headers ? ` headers=[${valid.data.headers.join(", ")}]` : "";
    lines.push(`Table record (${valid.data.rows.length}x${cols}${headerInfo}).`);
    return lines.join("\n");
  }

  if (valid.type === "note") {
    lines.push(`Note record: ${valid.data.text.trim()}`);
    return lines.join("\n");
  }

  lines.push(`Image record (${valid.data.src.slice(0, 32)}...).`);
  return lines.join("\n");
}

function validateSnapshot(snapshot) {
  if (!isPlainObject(snapshot)) {
    throw new TypeError("snapshot must be a plain object.");
  }
  if (!snapshot.record) {
    throw new Error("snapshot.record is required.");
  }
  const record = validateRecord(snapshot.record);
  const id =
    typeof snapshot.id === "string" && snapshot.id.trim().length > 0
      ? snapshot.id.trim()
      : "current-record";
  const title =
    typeof snapshot.title === "string" && snapshot.title.trim().length > 0
      ? snapshot.title.trim()
      : "Untitled Experiment";
  const revision =
    snapshot.revision === null || snapshot.revision === undefined
      ? "unversioned"
      : String(snapshot.revision);
  return { id, title, revision, record };
}

function buildBoundedRecordExcerpt(snap) {
  const description = describeExperiment(snap.record);
  const header = `Title: ${snap.title} | Revision: ${snap.revision}\n`;
  const combined = `${header}${description}`;
  if (combined.length <= MAX_EXCERPT_CHARS) {
    return combined;
  }
  return `${combined.slice(0, MAX_EXCERPT_CHARS - 3)}...`;
}

/**
 * Request an AI explanation of the current experiment snapshot using assistant-core.askModel.
 * Sends only the current record excerpt and a focused question. Never falls back to offline
 * text masquerading as AI.
 * @param {{id?: string, title?: string, revision?: string|number|null, record: object}} snapshot
 * @param {{baseUrl: string, token: string, signal?: AbortSignal, fetchImpl?: typeof fetch}} options
 * @returns {Promise<string>}
 */
export async function explainExperiment(snapshot, options) {
  if (!isPlainObject(options)) {
    throw new TypeError("explainExperiment requires an options object.");
  }
  const snap = validateSnapshot(snapshot);
  const excerptText = buildBoundedRecordExcerpt(snap);
  const hasMatrixSummary =
    excerptText.includes("Determinant:") && excerptText.includes("Trace:");
  const question = hasMatrixSummary
    ? `Explain "${snap.title}" (revision ${snap.revision}): matrix dimensions, determinant, volume scale, orientation, and trace.`
    : `Explain "${snap.title}" (revision ${snap.revision}) summary, settings, and notes.`;

  const result = await askModel({
    baseUrl: options.baseUrl,
    token: options.token,
    question,
    excerpts: [{ id: snap.id, text: excerptText }],
    signal: options.signal,
    fetchImpl: options.fetchImpl,
  });

  return result.answer;
}

/**
 * Escape untrusted text so it is safe to embed in LaTeX text mode without injection.
 * @param {unknown} text
 * @returns {string}
 */
export function escapeLatex(text) {
  const raw = text === null || text === undefined ? "" : String(text);
  const cleaned = raw.replace(/\r\n?/g, "\n").replace(CONTROL_CHAR_RE, "");
  return cleaned.replace(/[\\{}$&#%_^~<>]/g, (ch) => LATEX_ESCAPE_MAP[ch]);
}

function formatLatexMatrix(matrix) {
  const body = matrix
    .map((row) => row.map((v) => formatNumber(v)).join(" & "))
    .join(" \\\\\n  ");
  return `\\[\nA = \\begin{bmatrix}\n  ${body}\n\\end{bmatrix}\n\\]`;
}

/**
 * Build a safe, standalone LaTeX report for a snapshot and explanation.
 * Escapes all untrusted text (including LaTeX injection attempts) and includes
 * the matrix formula (when applicable), revision, computed summary, and explanation.
 * @param {{id?: string, title?: string, revision?: string|number|null, record: object}} snapshot
 * @param {string} [explanation=""]
 * @returns {string}
 */
export function latexReport(snapshot, explanation = "") {
  const snap = validateSnapshot(snapshot);
  const description = describeExperiment(snap.record);
  const matrix = extractMatrixFromRecord(snap.record);
  const analysis = matrix ? analyzeMatrix(matrix) : null;

  const sections = [];
  sections.push("\\documentclass{article}");
  sections.push("\\usepackage{amsmath,amssymb}");
  sections.push(`\\title{${escapeLatex(snap.title)}}`);
  sections.push(`\\date{Revision ${escapeLatex(snap.revision)}}`);
  sections.push("\\begin{document}");
  sections.push("\\maketitle");
  sections.push("");
  sections.push(`\\noindent\\textbf{Snapshot ID:} ${escapeLatex(snap.id)}\\\\`);
  sections.push(`\\textbf{Revision:} ${escapeLatex(snap.revision)}`);
  sections.push("");

  if (matrix && analysis) {
    sections.push("\\section*{Matrix Formula}");
    sections.push(formatLatexMatrix(matrix));
    if (analysis.isSquare) {
      sections.push(
        `\\[\\det(A) = ${formatNumber(analysis.det)}, \\quad |\\det(A)| = ${formatNumber(analysis.volumeScale)}\\]`,
      );
    }
    sections.push("");
  }

  sections.push("\\section*{Computed Summary}");
  sections.push(escapeLatex(description).replace(/\n/g, "\\\\\n"));
  sections.push("");

  const cleanExplanation =
    typeof explanation === "string" ? explanation.trim() : String(explanation ?? "").trim();
  if (cleanExplanation) {
    sections.push("\\section*{Explanation}");
    sections.push(escapeLatex(cleanExplanation).replace(/\n/g, "\\\\\n"));
    sections.push("");
  }

  sections.push("\\end{document}");
  return `${sections.join("\n")}\n`;
}
