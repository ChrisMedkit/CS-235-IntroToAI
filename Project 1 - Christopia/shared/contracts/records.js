// Typed, versioned, size-limited data-exchange records for Christopia tools.
// Pure JS (no DOM, no CDN globals) so it runs both in browsers and in Node tests.
import { parseMatrix } from "../utilities/utils.js";
import { TOOLS } from "./tools.js";

export const RECORD_VERSION = 1;
export const RECORD_TYPES = Object.freeze([
  "matrix",
  "function",
  "table",
  "note",
  "image",
  "experiment",
]);
export const MATRIX_OPS = Object.freeze(["rref", "det", "inv", "eigs", "transpose"]);
export const PLOTTER_MODES = Object.freeze(["2d", "3d"]);

export const MATH_APP_IDS = Object.freeze(
  TOOLS.filter((tool) => tool.category === "math").map((tool) => tool.id),
);
export const CS_APP_IDS = Object.freeze(
  TOOLS.filter((tool) => tool.category === "cs").map((tool) => tool.id),
);
export const SOCIAL_APP_IDS = Object.freeze(
  TOOLS.filter((tool) => tool.category === "social").map((tool) => tool.id),
);
export const EXPERIMENT_APP_IDS = Object.freeze(["math-lab", ...CS_APP_IDS]);

export const LIMITS = Object.freeze({
  maxMatrixTextBytes: 64 * 1024,
  maxMatrixRows: 500,
  maxMatrixCols: 50,
  maxMatrixCells: 2500,
  maxExpressions: 16,
  maxExpressionLength: 512,
  maxPoints: 2000,
  maxTableRows: 1000,
  maxTableCols: 50,
  maxTableCells: 5000,
  maxNoteBytes: 64 * 1024,
  maxImageSrcLength: 2 * 1024 * 1024,
  maxExperimentBytes: 64 * 1024,
  maxExperimentDepth: 40,
  maxExperimentNodes: 10_000,
});

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,([A-Za-z0-9+/]+={0,2})$/i;
// Control characters other than tab, LF, CR.
const CONTROL_CHAR_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

const encoder = new TextEncoder();
const utf8Bytes = (text) => encoder.encode(text).length;

function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertSafeObjectKeys(obj, label, allowedKeys = null) {
  if (Object.getOwnPropertySymbols(obj).length > 0) {
    throw new Error(`${label} must not contain symbol keys.`);
  }
  const keys = Object.getOwnPropertyNames(obj);
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new Error(`${label} contains forbidden property "${key}".`);
    }
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (desc && (desc.get || desc.set)) {
      throw new Error(`${label} property "${key}" must be a plain data property.`);
    }
    if (allowedKeys && !allowedKeys.has(key)) {
      throw new Error(`${label} contains unexpected property "${key}".`);
    }
  }
  return keys;
}

function validateNumericGrid(rows, label, { maxRows, maxCols, maxCells, exactCols = null }) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`${label} must be a non-empty array of numeric rows.`);
  }
  if (rows.length > maxRows) {
    throw new Error(`${label} has ${rows.length} rows, exceeding the limit of ${maxRows}.`);
  }
  let expectedCols = exactCols;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || row.length === 0) {
      throw new Error(`${label} row ${r + 1} must be a non-empty array of numbers.`);
    }
    if (expectedCols === null) {
      expectedCols = row.length;
      if (expectedCols > maxCols) {
        throw new Error(`${label} has ${expectedCols} columns, exceeding the limit of ${maxCols}.`);
      }
    } else if (row.length !== expectedCols) {
      throw new Error(
        `${label} row ${r + 1} has ${row.length} entries, expected ${expectedCols}.`,
      );
    }
    for (let c = 0; c < row.length; c++) {
      const val = row[c];
      if (typeof val !== "number" || !Number.isFinite(val)) {
        throw new Error(`${label} row ${r + 1}, column ${c + 1} must be a finite number.`);
      }
    }
  }
  const cells = rows.length * expectedCols;
  if (cells > maxCells) {
    throw new Error(`${label} has ${cells} cells, exceeding the limit of ${maxCells}.`);
  }
  return { rows: rows.length, cols: expectedCols };
}

function validateMatrixData(data) {
  assertSafeObjectKeys(data, "Matrix data", new Set(["text", "op"]));
  if (typeof data.text !== "string") {
    throw new Error("Matrix text must be a string.");
  }
  if (utf8Bytes(data.text) > LIMITS.maxMatrixTextBytes) {
    throw new Error(
      `Matrix text exceeds the ${LIMITS.maxMatrixTextBytes} byte size limit.`,
    );
  }
  if (typeof data.op !== "string" || !MATRIX_OPS.includes(data.op)) {
    throw new Error(
      `Invalid matrix operation "${String(data.op)}"; expected one of: ${MATRIX_OPS.join(", ")}.`,
    );
  }
  const parsed = parseMatrix(data.text);
  validateNumericGrid(parsed, "Matrix", {
    maxRows: LIMITS.maxMatrixRows,
    maxCols: LIMITS.maxMatrixCols,
    maxCells: LIMITS.maxMatrixCells,
  });
}

function validateFunctionData(data) {
  const allowed = new Set(["expressions", "mode", "ranges", "points"]);
  assertSafeObjectKeys(data, "Function data", allowed);

  if (typeof data.mode !== "string" || !PLOTTER_MODES.includes(data.mode)) {
    throw new Error(`Invalid function mode "${String(data.mode)}"; expected "2d" or "3d".`);
  }

  if (!Array.isArray(data.expressions)) {
    throw new Error("Function expressions must be an array of strings.");
  }
  if (data.expressions.length > LIMITS.maxExpressions) {
    throw new Error(
      `Function has ${data.expressions.length} expressions, exceeding the limit of ${LIMITS.maxExpressions}.`,
    );
  }
  for (let i = 0; i < data.expressions.length; i++) {
    const expr = data.expressions[i];
    if (typeof expr !== "string") {
      throw new Error(`Function expression ${i + 1} must be a string.`);
    }
    if (!expr.trim()) {
      throw new Error(`Function expression ${i + 1} must not be empty.`);
    }
    if (expr.length > LIMITS.maxExpressionLength) {
      throw new Error(
        `Function expression ${i + 1} exceeds ${LIMITS.maxExpressionLength} characters.`,
      );
    }
    if (CONTROL_CHAR_RE.test(expr)) {
      throw new Error(`Function expression ${i + 1} contains invalid control characters.`);
    }
  }

  if (!Array.isArray(data.ranges) || data.ranges.length !== 4) {
    throw new Error("Function ranges must be an array of 4 finite numbers [xMin, xMax, yMin, yMax].");
  }
  for (let i = 0; i < 4; i++) {
    if (typeof data.ranges[i] !== "number" || !Number.isFinite(data.ranges[i])) {
      throw new Error(`Function range[${i}] must be a finite number.`);
    }
  }
  const [xMin, xMax, yMin, yMax] = data.ranges;
  if (xMin >= xMax) {
    throw new Error(`Function x range is invalid: ${xMin} must be smaller than ${xMax}.`);
  }
  if (yMin >= yMax) {
    throw new Error(`Function y range is invalid: ${yMin} must be smaller than ${yMax}.`);
  }

  if (data.points !== undefined) {
    if (!Array.isArray(data.points)) {
      throw new Error("Function points must be an array of coordinate arrays.");
    }
    if (data.points.length === 0) {
      if (data.expressions.length === 0) {
        throw new Error("Function record requires at least one expression or one point.");
      }
    } else {
      const arity = data.mode === "3d" ? 3 : 2;
      validateNumericGrid(data.points, "Function points", {
        maxRows: LIMITS.maxPoints,
        maxCols: arity,
        maxCells: LIMITS.maxPoints * arity,
        exactCols: arity,
      });
    }
  } else if (data.expressions.length === 0) {
    throw new Error("Function record requires at least one expression or one point.");
  }
}

function validateTableData(data) {
  assertSafeObjectKeys(data, "Table data", new Set(["rows"]));
  validateNumericGrid(data.rows, "Table", {
    maxRows: LIMITS.maxTableRows,
    maxCols: LIMITS.maxTableCols,
    maxCells: LIMITS.maxTableCells,
  });
}

function validateNoteData(data) {
  assertSafeObjectKeys(data, "Note data", new Set(["text"]));
  if (typeof data.text !== "string") {
    throw new Error("Note text must be a string.");
  }
  if (!data.text.trim()) {
    throw new Error("Note text must not be empty.");
  }
  if (utf8Bytes(data.text) > LIMITS.maxNoteBytes) {
    throw new Error(`Note text exceeds the ${LIMITS.maxNoteBytes} byte size limit.`);
  }
}

function validateImageData(data) {
  assertSafeObjectKeys(data, "Image data", new Set(["src"]));
  if (typeof data.src !== "string" || !data.src) {
    throw new Error("Image src must be a non-empty string.");
  }
  if (data.src.length > LIMITS.maxImageSrcLength) {
    throw new Error(`Image src exceeds the ${LIMITS.maxImageSrcLength} character size limit.`);
  }
  const match = data.src.match(RASTER_DATA_URL_RE);
  if (!match) {
    throw new Error(
      "Image src must be a safe base64 raster data URL (png, jpeg, webp, gif, or bmp).",
    );
  }
  const payload = match[2];
  if (payload.length < 4 || payload.length % 4 !== 0) {
    throw new Error("Image data URL has invalid base64 payload length.");
  }
}

function validateSafeJsonValue(value, depth, ancestors, counter) {
  if (depth > LIMITS.maxExperimentDepth) {
    throw new Error(
      `Experiment state exceeds maximum nesting depth of ${LIMITS.maxExperimentDepth}.`,
    );
  }
  counter.nodes += 1;
  if (counter.nodes > LIMITS.maxExperimentNodes) {
    throw new Error(
      `Experiment state exceeds maximum node count of ${LIMITS.maxExperimentNodes}.`,
    );
  }

  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("Experiment state must not contain NaN or Infinity.");
    }
    return;
  }
  if (typeof value !== "object") {
    throw new Error(
      `Experiment state contains unsupported value of type "${typeof value}".`,
    );
  }
  if (ancestors.has(value)) {
    throw new Error("Experiment state must not contain circular references.");
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) {
        throw new Error("Experiment state arrays must be plain Arrays.");
      }
      if (Object.getOwnPropertySymbols(value).length > 0) {
        throw new Error("Experiment state arrays must not contain symbol properties.");
      }
      for (const key of Object.getOwnPropertyNames(value)) {
        if (FORBIDDEN_KEYS.has(key)) {
          throw new Error(`Experiment state array contains forbidden property "${key}".`);
        }
        const desc = Object.getOwnPropertyDescriptor(value, key);
        if (desc && (desc.get || desc.set)) {
          throw new Error(`Experiment state array property "${key}" must not be an accessor.`);
        }
      }
      for (let i = 0; i < value.length; i++) {
        if (!Object.hasOwn(value, i)) {
          throw new Error("Experiment state arrays must not contain sparse holes.");
        }
        validateSafeJsonValue(value[i], depth + 1, ancestors, counter);
      }
      return;
    }

    if (!isPlainObject(value)) {
      throw new Error("Experiment state must contain only plain JSON objects and arrays.");
    }
    const keys = assertSafeObjectKeys(value, "Experiment state");
    for (const key of keys) {
      validateSafeJsonValue(value[key], depth + 1, ancestors, counter);
    }
  } finally {
    ancestors.delete(value);
  }
}

function validateExperimentData(data) {
  assertSafeObjectKeys(data, "Experiment data", new Set(["appId", "state"]));
  if (typeof data.appId !== "string" || !data.appId) {
    throw new Error("Experiment appId must be a non-empty string.");
  }
  if (SOCIAL_APP_IDS.includes(data.appId)) {
    throw new Error(`Social app "${data.appId}" is not allowed in experiment records.`);
  }
  if (!EXPERIMENT_APP_IDS.includes(data.appId)) {
    throw new Error(
      `Experiment appId "${data.appId}" is not a supported experiment tool (${EXPERIMENT_APP_IDS.join(", ")}).`,
    );
  }
  if (!isPlainObject(data.state)) {
    throw new Error("Experiment state must be a plain JSON object.");
  }
  validateSafeJsonValue(data.state, 0, new Set(), { nodes: 0 });
  const serialized = JSON.stringify(data.state);
  if (utf8Bytes(serialized) > LIMITS.maxExperimentBytes) {
    throw new Error(
      `Experiment state exceeds the ${LIMITS.maxExperimentBytes} byte size limit.`,
    );
  }
}

const VALIDATORS = {
  matrix: validateMatrixData,
  function: validateFunctionData,
  table: validateTableData,
  note: validateNoteData,
  image: validateImageData,
  experiment: validateExperimentData,
};

/**
 * Validate a versioned exchange record against schema, type rules and size bounds.
 * @template T
 * @param {T} record
 * @returns {T} the validated record
 * @throws {Error} with a descriptive message when invalid
 */
export function validateRecord(record) {
  if (!isPlainObject(record)) {
    throw new Error("Record must be a plain object with { version, type, data }.");
  }
  assertSafeObjectKeys(record, "Record", new Set(["version", "type", "data"]));
  if (record.version !== RECORD_VERSION) {
    throw new Error(
      `Unsupported record version ${String(record.version)}; expected ${RECORD_VERSION}.`,
    );
  }
  if (typeof record.type !== "string" || !RECORD_TYPES.includes(record.type)) {
    throw new Error(
      `Unknown record type "${String(record.type)}"; expected one of: ${RECORD_TYPES.join(", ")}.`,
    );
  }
  if (!isPlainObject(record.data)) {
    throw new Error(`Record data for "${record.type}" must be a plain object.`);
  }
  VALIDATORS[record.type](record.data);
  return record;
}

function isTransformMatrix(rows) {
  return (rows.length === 2 && rows[0].length === 2) || (rows.length === 3 && rows[0].length === 3);
}

/**
 * Return compatible non-social destination app IDs for a record, or [] if invalid.
 * @param {unknown} record
 * @returns {string[]}
 */
export function destinations(record) {
  try {
    validateRecord(record);
  } catch {
    return [];
  }
  switch (record.type) {
    case "matrix": {
      const rows = parseMatrix(record.data.text);
      const dest = ["matrix"];
      if (rows[0].length === 2) dest.push("plotter");
      if (isTransformMatrix(rows)) dest.push("math-lab");
      return dest;
    }
    case "function":
      return ["plotter"];
    case "table":
      return record.data.rows[0].length === 2 ? ["matrix", "plotter"] : ["matrix"];
    case "note":
      return ["latex", "scanner"];
    case "image":
      return ["scanner"];
    case "experiment":
      return EXPERIMENT_APP_IDS.includes(record.data.appId) ? [record.data.appId] : [];
    default:
      return [];
  }
}

function cleanBound(value, fallback) {
  const rounded = Number(value.toPrecision(12));
  return Object.is(rounded, -0) ? 0 : Number.isFinite(rounded) ? rounded : fallback;
}

function padAxisBounds(lo, hi) {
  const span = hi - lo;
  if (!Number.isFinite(span)) {
    throw new Error("Point coordinates exceed plottable numeric range.");
  }
  const pad = span === 0 ? Math.max(1, Math.abs(lo) * 0.25) : span * 0.15;
  const rawMin = lo - pad;
  const rawMax = hi + pad;
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || rawMin >= rawMax) {
    throw new Error("Point coordinates exceed plottable numeric range.");
  }
  const niceMin = cleanBound(rawMin, rawMin);
  const niceMax = cleanBound(rawMax, rawMax);
  if (niceMin < niceMax && niceMin <= lo && niceMax >= hi) {
    return [niceMin, niceMax];
  }
  return [rawMin, rawMax];
}

function rangesForPoints(points) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const [xMin, xMax] = padAxisBounds(minX, maxX);
  const [yMin, yMax] = padAxisBounds(minY, maxY);
  return [xMin, xMax, yMin, yMax];
}

function rowsToMatrixText(rows) {
  return rows
    .map((row) => row.map((n) => (Object.is(n, -0) ? "0" : String(n))).join(" "))
    .join("\n");
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function cloneFunctionRecord(data) {
  const cloned = {
    expressions: [...data.expressions],
    mode: data.mode,
    ranges: [...data.ranges],
  };
  if (data.points !== undefined) {
    cloned.points = data.points.map((point) => [...point]);
  }
  return { version: RECORD_VERSION, type: "function", data: cloned };
}

/**
 * Validate a record and convert it for a specific destination app ID, or throw a descriptive Error.
 * @param {unknown} record
 * @param {string} appId
 * @returns {object}
 */
export function convertRecord(record, appId) {
  validateRecord(record);
  if (typeof appId !== "string" || !appId) {
    throw new Error("Destination appId must be a non-empty string.");
  }
  if (SOCIAL_APP_IDS.includes(appId)) {
    throw new Error(`Social app "${appId}" cannot receive typed exchange records.`);
  }
  const knownApps = new Set([...MATH_APP_IDS, ...CS_APP_IDS]);
  if (!knownApps.has(appId)) {
    throw new Error(`Unknown destination app "${appId}".`);
  }

  if (appId === "matrix") {
    if (record.type === "matrix") {
      return validateRecord({
        version: RECORD_VERSION,
        type: "matrix",
        data: { text: record.data.text, op: record.data.op },
      });
    }
    if (record.type === "table") {
      return validateRecord({
        version: RECORD_VERSION,
        type: "matrix",
        data: { text: rowsToMatrixText(record.data.rows), op: "rref" },
      });
    }
  }

  if (appId === "plotter") {
    if (record.type === "function") {
      return validateRecord(cloneFunctionRecord(record.data));
    }
    if (record.type === "matrix") {
      const rows = parseMatrix(record.data.text);
      if (rows[0].length !== 2) {
        throw new Error(
          `Cannot plot a ${rows.length}×${rows[0].length} matrix as points: Function Plotter requires exactly 2 columns (x and y).`,
        );
      }
      return validateRecord({
        version: RECORD_VERSION,
        type: "function",
        data: {
          expressions: [],
          mode: "2d",
          ranges: rangesForPoints(rows),
          points: rows,
        },
      });
    }
    if (record.type === "table") {
      const rows = record.data.rows;
      if (rows[0].length !== 2) {
        throw new Error(
          `Cannot plot a ${rows.length}×${rows[0].length} table as points: Function Plotter requires exactly 2 columns (x and y).`,
        );
      }
      const points = rows.map((row) => [...row]);
      return validateRecord({
        version: RECORD_VERSION,
        type: "function",
        data: {
          expressions: [],
          mode: "2d",
          ranges: rangesForPoints(points),
          points,
        },
      });
    }
  }

  if (appId === "latex") {
    if (record.type === "note") {
      return validateRecord({
        version: RECORD_VERSION,
        type: "note",
        data: { text: record.data.text },
      });
    }
  }

  if (appId === "scanner") {
    if (record.type === "note") {
      return validateRecord({
        version: RECORD_VERSION,
        type: "note",
        data: { text: record.data.text },
      });
    }
    if (record.type === "image") {
      return validateRecord({
        version: RECORD_VERSION,
        type: "image",
        data: { src: record.data.src },
      });
    }
  }

  if (appId === "math-lab") {
    if (record.type === "experiment") {
      if (record.data.appId !== "math-lab") {
        throw new Error(
          `Experiment belongs to "${record.data.appId}" and cannot be opened in "math-lab".`,
        );
      }
      return validateRecord({
        version: RECORD_VERSION,
        type: "experiment",
        data: { appId: "math-lab", state: cloneJson(record.data.state) },
      });
    }
    if (record.type === "matrix") {
      const rows = parseMatrix(record.data.text);
      if (!isTransformMatrix(rows)) {
        throw new Error(
          `Cannot open a ${rows.length}×${rows[0].length} matrix in Math Lab: Linear Transform requires a 2×2 or 3×3 matrix.`,
        );
      }
      return validateRecord({
        version: RECORD_VERSION,
        type: "experiment",
        data: {
          appId: "math-lab",
          state: {
            category: "math",
            labId: "transform",
            input: rowsToMatrixText(rows),
            seed: 0,
            index: 0,
          },
        },
      });
    }
  }

  if (CS_APP_IDS.includes(appId)) {
    if (record.type === "experiment") {
      if (record.data.appId !== appId) {
        throw new Error(
          `Experiment belongs to "${record.data.appId}" and cannot be opened in "${appId}".`,
        );
      }
      return validateRecord({
        version: RECORD_VERSION,
        type: "experiment",
        data: { appId, state: cloneJson(record.data.state) },
      });
    }
  }

  const compatible = destinations(record);
  const hint = compatible.length ? ` Compatible destinations: ${compatible.join(", ")}.` : "";
  throw new Error(`Record of type "${record.type}" cannot be converted for "${appId}".${hint}`);
}
