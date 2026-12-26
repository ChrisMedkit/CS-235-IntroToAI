// Typed document exchange and validation for Christopia's CS experiments (A5/A6).
import {
  PSEUDOCODE,
  GROWTH,
  PRESETS,
  sortSteps,
  applyStep,
  hashIndex,
  gridSearch,
  fitComplexity,
  explainRegex,
} from "./cs-lib.js";
import { CS_LAB_IDS as KNOWN_CS_LAB_IDS } from "../../shared/contracts/ids.js";

export const CS_ADAPTER_SYMBOL = Symbol.for("christopia.csAdapter");
export const CS_APP_IDS = Object.freeze(["sorting", "structures", "graphs", "bigo", "regex", "cs-lab"]);
const CS_LAB_IDS = new Set(KNOWN_CS_LAB_IDS);
const CS_LAB_STATE_KEYS = new Set(["category", "labId", "input", "seed", "index"]);
const CS_LAB_MAX_INPUT = 64 * 1024;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const SORT_ALGORITHMS = new Set(Object.keys(PSEUDOCODE));
const SORT_AVERAGE = {
  bubble: "O(n²)",
  insertion: "O(n²)",
  selection: "O(n²)",
  merge: "O(n log n)",
  quick: "O(n log n)",
  heap: "O(n log n)",
};
const SORT_MIN_SIZE = 5;
const SORT_MAX_SIZE = 120;

const DS_KINDS = new Set(["stack", "queue", "list", "bst", "heap", "hash"]);
const DS_MAX = { stack: 12, queue: 12, list: 10, bst: 31, heap: 31, hash: 32 };
const DS_HASH_BUCKETS = 8;
const DS_MAX_ITEM_LEN = 24;
const DS_MAX_NUM = 9999;
const DS_MAX_LOG = 40;
const DS_MAX_LOG_LEN = 200;

const GRAPH_ALGORITHMS = new Set(["bfs", "dfs", "dijkstra", "astar"]);
const GRAPH_HEURISTICS = new Set(["manhattan", "euclidean", "zero"]);
const GRAPH_TOOLS = new Set(["wall", "weight", "start", "end", "erase"]);
const GRAPH_MAX_ROWS = 50;
const GRAPH_MAX_COLS = 60;
const GRAPH_WEIGHT = 5;
const GRAPH_NAMES = { bfs: "BFS", dfs: "DFS", dijkstra: "Dijkstra", astar: "A*" };

const GROWTH_KEYS = new Set(Object.keys(GROWTH));
const BENCH_LIMITS = {
  linear: { maxN: 10_000_000, sizes: "100000, 200000, 400000, 800000, 1600000" },
  binary: { maxN: 10_000_000, sizes: "1000, 10000, 100000, 1000000" },
  bubble: { maxN: 20_000, sizes: "500, 1000, 2000, 4000, 8000" },
  insertion: { maxN: 20_000, sizes: "500, 1000, 2000, 4000, 8000" },
  merge: { maxN: 1_000_000, sizes: "1000, 10000, 100000, 1000000" },
  quick: { maxN: 1_000_000, sizes: "1000, 10000, 100000, 1000000" },
  builtin: { maxN: 1_000_000, sizes: "1000, 10000, 100000, 1000000" },
};
const BIGO_MIN_N = 5;
const BIGO_MAX_N = 1000;
const BIGO_MAX_BENCH_POINTS = 8;
const BIGO_MAX_SIZES_LEN = 120;

const REGEX_PRESET_KEYS = new Set(["", ...Object.keys(PRESETS)]);
const REGEX_MAX_PATTERN = 2000;
const REGEX_MAX_FLAGS = 7;
const REGEX_MAX_TEXT = 50_000;
const REGEX_MAX_REPLACE = 2000;
const REGEX_ALLOWED_FLAGS = new Set(["d", "g", "i", "m", "s", "u", "v", "y"]);

/* ---------------- Shared validation helpers ---------------- */

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  // Works across same-origin iframe realms where iframe Object.prototype !== parent Object.prototype.
  return proto === null || Object.getPrototypeOf(proto) === null;
}

function assertPlainObject(value, label) {
  if (!isPlainObject(value)) throw new TypeError(`${label} must be a plain object.`);
  for (const key of FORBIDDEN_KEYS) {
    if (Object.hasOwn(value, key)) {
      throw new TypeError(`${label} contains forbidden property "${key}".`);
    }
  }
  return value;
}

function assertAppId(appId) {
  if (typeof appId !== "string" || !CS_APP_IDS.includes(appId)) {
    throw new RangeError(`Unknown CS app: ${String(appId)}`);
  }
}

function assertDoc(doc) {
  if (
    !doc ||
    typeof doc !== "object" ||
    (typeof doc.getElementById !== "function" && typeof doc.querySelector !== "function")
  ) {
    throw new TypeError("doc must be a valid Document.");
  }
}

function assertEnum(value, allowed, label) {
  if (typeof value !== "string" || !allowed.has(value)) {
    throw new RangeError(`Invalid ${label}: ${String(value)}`);
  }
  return value;
}

function assertFiniteNumber(value, min, max, label, { integer = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number.`);
  }
  if (integer && !Number.isInteger(value)) {
    throw new RangeError(`${label} must be an integer.`);
  }
  if (value < min || value > max) {
    throw new RangeError(`${label} must be between ${min} and ${max}.`);
  }
  return value === 0 ? 0 : value;
}

function hasControlChars(str, allowNewlines) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0 || code === 0x7f) return true;
    if (code < 0x20) {
      if (allowNewlines && (code === 0x09 || code === 0x0a || code === 0x0d)) continue;
      return true;
    }
  }
  return false;
}

function assertBoundedString(
  value,
  maxLen,
  label,
  { allowEmpty = true, trim = false, allowNewlines = false } = {},
) {
  if (typeof value !== "string") throw new TypeError(`${label} must be a string.`);
  if (hasControlChars(value, allowNewlines)) {
    throw new RangeError(`${label} contains disallowed control characters.`);
  }
  const normalized = trim ? value.trim() : value;
  if (!allowEmpty && normalized.length === 0) {
    throw new RangeError(`${label} must not be empty.`);
  }
  if (normalized.length > maxLen) {
    throw new RangeError(`${label} exceeds maximum length of ${maxLen}.`);
  }
  return normalized;
}

function assertBoundedArray(value, minLen, maxLen, label) {
  if (!Array.isArray(value)) throw new TypeError(`${label} must be an array.`);
  if (value.length < minLen || value.length > maxLen) {
    throw new RangeError(`${label} length must be between ${minLen} and ${maxLen}.`);
  }
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) {
      throw new TypeError(`${label} must not contain sparse holes.`);
    }
  }
  return value;
}

function own(obj, key) {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/* ---------------- Per-app state validators ---------------- */

function validateSortingState(raw) {
  const obj = assertPlainObject(raw, "sorting state");
  const algorithm = assertEnum(own(obj, "algorithm"), SORT_ALGORITHMS, "sorting algorithm");
  const rawValues = assertBoundedArray(
    own(obj, "values"),
    SORT_MIN_SIZE,
    SORT_MAX_SIZE,
    "sorting values",
  );
  const values = rawValues.map((v, i) =>
    assertFiniteNumber(v, 0, 100, `sorting values[${i}]`),
  );
  const rawSize = own(obj, "size");
  if (rawSize !== undefined) {
    const size = assertFiniteNumber(rawSize, SORT_MIN_SIZE, SORT_MAX_SIZE, "sorting size", {
      integer: true,
    });
    if (size !== values.length) {
      throw new RangeError("sorting size must match values.length.");
    }
  }
  const rawSpeed = own(obj, "speed");
  const speed =
    rawSpeed === undefined ? 50 : assertFiniteNumber(rawSpeed, 1, 100, "sorting speed");
  const rawPos = own(obj, "pos");
  const pos =
    rawPos === undefined
      ? 0
      : assertFiniteNumber(rawPos, 0, Number.MAX_SAFE_INTEGER, "sorting pos", { integer: true });
  const totalSteps = sortSteps(algorithm, values).length;
  if (pos > totalSteps) {
    throw new RangeError(`sorting pos (${pos}) exceeds total steps (${totalSteps}).`);
  }
  return { algorithm, size: values.length, speed, values, pos };
}

function validateBst(raw) {
  if (raw === null || raw === undefined) return null;
  const seen = new Set();
  let count = 0;

  // Iterative validation with explicit bounds so deep or cyclic untrusted trees cannot overflow the stack.
  let rootCopy = null;
  const stack = [
    {
      raw,
      min: -Infinity,
      max: Infinity,
      assign: (node) => {
        rootCopy = node;
      },
    },
  ];

  while (stack.length > 0) {
    const { raw: node, min, max, assign } = stack.pop();
    assertPlainObject(node, "bst node");
    if (seen.has(node)) throw new TypeError("bst contains a cycle.");
    seen.add(node);
    count++;
    if (count > DS_MAX.bst) {
      throw new RangeError(`bst exceeds maximum of ${DS_MAX.bst} nodes.`);
    }
    for (const k of Object.keys(node)) {
      if (k !== "value" && k !== "left" && k !== "right") {
        throw new TypeError(`bst node contains unexpected property "${k}".`);
      }
    }
    const value = assertFiniteNumber(own(node, "value"), -DS_MAX_NUM, DS_MAX_NUM, "bst node value");
    if (!(value > min && value < max)) {
      throw new RangeError(`bst invariant violated at value ${value}.`);
    }
    const copy = { value, left: null, right: null };
    assign(copy);
    const left = own(node, "left");
    if (left !== null && left !== undefined) {
      stack.push({
        raw: left,
        min,
        max: value,
        assign: (child) => {
          copy.left = child;
        },
      });
    }
    const right = own(node, "right");
    if (right !== null && right !== undefined) {
      stack.push({
        raw: right,
        min: value,
        max,
        assign: (child) => {
          copy.right = child;
        },
      });
    }
  }
  return rootCopy;
}

function validateStructuresState(raw) {
  const obj = assertPlainObject(raw, "structures state");
  const kind = assertEnum(own(obj, "kind"), DS_KINDS, "structure kind");
  const rawValue = own(obj, "value");
  const value =
    rawValue === undefined
      ? ""
      : assertBoundedString(rawValue, DS_MAX_ITEM_LEN, "structures value");

  const stringList = (key, max) => {
    const arr = own(obj, key);
    if (arr === undefined) return [];
    const checked = assertBoundedArray(arr, 0, max, `structures.${key}`);
    return checked.map((item, i) =>
      assertBoundedString(item, DS_MAX_ITEM_LEN, `structures.${key}[${i}]`, {
        allowEmpty: false,
        trim: true,
      }),
    );
  };

  const stack = stringList("stack", DS_MAX.stack);
  const queue = stringList("queue", DS_MAX.queue);
  const list = stringList("list", DS_MAX.list);
  const bst = validateBst(own(obj, "bst"));

  const rawHeap = own(obj, "heap");
  const heap =
    rawHeap === undefined
      ? []
      : assertBoundedArray(rawHeap, 0, DS_MAX.heap, "structures.heap").map((n, i) =>
          assertFiniteNumber(n, -DS_MAX_NUM, DS_MAX_NUM, `structures.heap[${i}]`),
        );
  for (let i = 1; i < heap.length; i++) {
    const parent = Math.floor((i - 1) / 2);
    if (heap[parent] > heap[i]) {
      throw new RangeError("structures.heap violates min-heap order.");
    }
  }

  const rawHash = own(obj, "hash");
  let hash;
  if (rawHash === undefined) {
    hash = Array.from({ length: DS_HASH_BUCKETS }, () => []);
  } else {
    const buckets = assertBoundedArray(rawHash, DS_HASH_BUCKETS, DS_HASH_BUCKETS, "structures.hash");
    const uniqueKeys = new Set();
    let totalKeys = 0;
    hash = buckets.map((bucket, b) => {
      const items = assertBoundedArray(bucket, 0, DS_MAX.hash, `structures.hash[${b}]`);
      return items.map((item, s) => {
        const key = assertBoundedString(item, DS_MAX_ITEM_LEN, `structures.hash[${b}][${s}]`, {
          allowEmpty: false,
          trim: true,
        });
        if (hashIndex(key, DS_HASH_BUCKETS) !== b) {
          throw new RangeError(`structures.hash key "${key}" is in bucket ${b}, expected ${hashIndex(key, DS_HASH_BUCKETS)}.`);
        }
        if (uniqueKeys.has(key)) {
          throw new RangeError(`structures.hash contains duplicate key "${key}".`);
        }
        uniqueKeys.add(key);
        totalKeys++;
        if (totalKeys > DS_MAX.hash) {
          throw new RangeError(`structures.hash exceeds maximum of ${DS_MAX.hash} keys.`);
        }
        return key;
      });
    });
  }

  const rawLog = own(obj, "log");
  const log =
    rawLog === undefined
      ? []
      : assertBoundedArray(rawLog, 0, DS_MAX_LOG, "structures.log").map((entry, i) =>
          assertBoundedString(entry, DS_MAX_LOG_LEN, `structures.log[${i}]`),
        );

  return { kind, value, stack, queue, list, bst, heap, hash, log };
}

function validateGraphsState(raw) {
  const obj = assertPlainObject(raw, "graphs state");
  const algorithm = assertEnum(own(obj, "algorithm"), GRAPH_ALGORITHMS, "graphs algorithm");
  const rawHeuristic = own(obj, "heuristic");
  const heuristic =
    rawHeuristic === undefined
      ? "manhattan"
      : assertEnum(rawHeuristic, GRAPH_HEURISTICS, "graphs heuristic");
  const rawTool = own(obj, "tool");
  const tool = rawTool === undefined ? "wall" : assertEnum(rawTool, GRAPH_TOOLS, "graphs tool");
  const rawSpeed = own(obj, "speed");
  const speed = rawSpeed === undefined ? 60 : assertFiniteNumber(rawSpeed, 1, 100, "graphs speed");

  const rawGrid = assertBoundedArray(own(obj, "grid"), 2, GRAPH_MAX_ROWS, "graphs grid");
  const rows = rawGrid.length;
  const firstRow = assertBoundedArray(rawGrid[0], 2, GRAPH_MAX_COLS, "graphs grid[0]");
  const cols = firstRow.length;

  const rawRows = own(obj, "rows");
  if (rawRows !== undefined) {
    const r = assertFiniteNumber(rawRows, 2, GRAPH_MAX_ROWS, "graphs rows", { integer: true });
    if (r !== rows) throw new RangeError("graphs rows must match grid.length.");
  }
  const rawCols = own(obj, "cols");
  if (rawCols !== undefined) {
    const c = assertFiniteNumber(rawCols, 2, GRAPH_MAX_COLS, "graphs cols", { integer: true });
    if (c !== cols) throw new RangeError("graphs cols must match grid[0].length.");
  }

  const grid = rawGrid.map((row, r) => {
    const checkedRow = assertBoundedArray(row, cols, cols, `graphs grid[${r}]`);
    return checkedRow.map((cell, c) => {
      if (cell !== 0 && cell !== 1 && cell !== GRAPH_WEIGHT) {
        throw new RangeError(`graphs grid[${r}][${c}] must be 0, 1, or ${GRAPH_WEIGHT}.`);
      }
      return cell;
    });
  });

  const validateCoord = (coord, label) => {
    const pair = assertBoundedArray(coord, 2, 2, label);
    const r = assertFiniteNumber(pair[0], 0, rows - 1, `${label}[0]`, { integer: true });
    const c = assertFiniteNumber(pair[1], 0, cols - 1, `${label}[1]`, { integer: true });
    if (grid[r][c] === 0) {
      throw new RangeError(`${label} cannot be placed on a wall.`);
    }
    return [r, c];
  };

  const start = validateCoord(own(obj, "start"), "graphs start");
  const end = validateCoord(own(obj, "end"), "graphs end");
  if (start[0] === end[0] && start[1] === end[1]) {
    throw new RangeError("graphs start and end must be distinct cells.");
  }

  const rawShown = own(obj, "shown");
  const shown =
    rawShown === undefined
      ? 0
      : assertFiniteNumber(rawShown, 0, rows * cols * 2, "graphs shown", { integer: true });
  if (shown > 0) {
    const res = gridSearch(grid, start, end, algorithm, heuristic);
    const maxFrames = res.visited.length + res.path.length;
    if (shown > maxFrames) {
      throw new RangeError(`graphs shown (${shown}) exceeds frame count (${maxFrames}).`);
    }
  }

  return { algorithm, heuristic, tool, speed, rows, cols, grid, start, end, shown };
}

function validateBigOState(raw) {
  const obj = assertPlainObject(raw, "bigo state");
  const rawClasses = assertBoundedArray(own(obj, "classes"), 0, GROWTH_KEYS.size, "bigo classes");
  const seen = new Set();
  const classes = rawClasses.map((cls, i) => {
    const name = assertEnum(cls, GROWTH_KEYS, `bigo classes[${i}]`);
    if (seen.has(name)) throw new RangeError(`bigo classes contains duplicate "${name}".`);
    seen.add(name);
    return name;
  });

  const nMax = assertFiniteNumber(own(obj, "nMax"), BIGO_MIN_N, BIGO_MAX_N, "bigo nMax", {
    integer: true,
  });
  const logScale = own(obj, "logScale");
  if (typeof logScale !== "boolean") throw new TypeError("bigo logScale must be a boolean.");

  const rawAlgo = own(obj, "benchAlgorithm");
  const benchAlgorithm =
    rawAlgo === undefined ? "linear" : assertEnum(rawAlgo, new Set(Object.keys(BENCH_LIMITS)), "bigo benchAlgorithm");

  const rawSizesStr = own(obj, "benchSizes");
  const benchSizes =
    rawSizesStr === undefined
      ? BENCH_LIMITS[benchAlgorithm].sizes
      : assertBoundedString(rawSizesStr, BIGO_MAX_SIZES_LEN, "bigo benchSizes");

  const rawBench = own(obj, "benchmark");
  let benchmark = null;
  if (rawBench !== null && rawBench !== undefined) {
    const b = assertPlainObject(rawBench, "bigo benchmark");
    const algorithm = assertEnum(
      own(b, "algorithm"),
      new Set(Object.keys(BENCH_LIMITS)),
      "bigo benchmark.algorithm",
    );
    const maxN = BENCH_LIMITS[algorithm].maxN;
    const rawSizes = assertBoundedArray(
      own(b, "sizes"),
      2,
      BIGO_MAX_BENCH_POINTS,
      "bigo benchmark.sizes",
    );
    const sizes = rawSizes.map((s, i) =>
      assertFiniteNumber(s, 10, maxN, `bigo benchmark.sizes[${i}]`, { integer: true }),
    );
    for (let i = 1; i < sizes.length; i++) {
      if (sizes[i] <= sizes[i - 1]) {
        throw new RangeError("bigo benchmark.sizes must be strictly increasing.");
      }
    }
    const rawTimes = assertBoundedArray(
      own(b, "times"),
      sizes.length,
      sizes.length,
      "bigo benchmark.times",
    );
    const times = rawTimes.map((t, i) =>
      assertFiniteNumber(t, 0, 1e9, `bigo benchmark.times[${i}]`),
    );
    benchmark = { algorithm, sizes, times };
  }

  return { classes, nMax, logScale, benchAlgorithm, benchSizes, benchmark };
}

function validateRegexState(raw) {
  const obj = assertPlainObject(raw, "regex state");
  const pattern = assertBoundedString(own(obj, "pattern"), REGEX_MAX_PATTERN, "regex pattern", {
    allowNewlines: true,
  });
  const rawFlags = own(obj, "flags");
  const flags =
    rawFlags === undefined
      ? ""
      : assertBoundedString(rawFlags, REGEX_MAX_FLAGS, "regex flags");
  const seenFlags = new Set();
  for (const ch of flags) {
    if (!REGEX_ALLOWED_FLAGS.has(ch)) {
      throw new RangeError(`Invalid regex flag "${ch}".`);
    }
    if (seenFlags.has(ch)) {
      throw new RangeError(`Duplicate regex flag "${ch}".`);
    }
    seenFlags.add(ch);
  }
  const rawPreset = own(obj, "preset");
  const preset =
    rawPreset === undefined ? "" : assertEnum(rawPreset, REGEX_PRESET_KEYS, "regex preset");
  const rawText = own(obj, "text");
  const text =
    rawText === undefined
      ? ""
      : assertBoundedString(rawText, REGEX_MAX_TEXT, "regex text", { allowNewlines: true });
  const rawReplacement = own(obj, "replacement");
  const replacement =
    rawReplacement === undefined
      ? ""
      : assertBoundedString(rawReplacement, REGEX_MAX_REPLACE, "regex replacement", {
          allowNewlines: true,
        });

  return { pattern, flags, preset, text, replacement };
}

function validateCsLabState(raw) {
  const obj = assertPlainObject(raw, "cs-lab state");
  if (Object.getOwnPropertySymbols(obj).length > 0) {
    throw new TypeError("cs-lab state must not contain symbol keys.");
  }
  for (const key of Object.getOwnPropertyNames(obj)) {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (desc && (desc.get || desc.set)) {
      throw new TypeError(`cs-lab state property "${key}" must be a plain data property.`);
    }
    if (!CS_LAB_STATE_KEYS.has(key)) {
      throw new TypeError(`cs-lab state contains unexpected property "${key}".`);
    }
  }
  const category = own(obj, "category");
  if (category !== "cs") {
    throw new RangeError(`cs-lab state category must be "cs", got "${String(category)}".`);
  }
  const labId = assertEnum(own(obj, "labId"), CS_LAB_IDS, "cs-lab labId");
  const input = assertBoundedString(own(obj, "input"), CS_LAB_MAX_INPUT, "cs-lab input", {
    allowNewlines: true,
  });
  const seed = assertFiniteNumber(
    own(obj, "seed"),
    Number.MIN_SAFE_INTEGER,
    Number.MAX_SAFE_INTEGER,
    "cs-lab seed",
    { integer: true },
  );
  const index = assertFiniteNumber(own(obj, "index"), 0, Number.MAX_SAFE_INTEGER, "cs-lab index", {
    integer: true,
  });
  return { category, labId, input, seed, index };
}

function requireCsLabBridge(doc, method) {
  const lab = doc.defaultView?.christopiaLab;
  if (!lab || typeof lab[method] !== "function") {
    throw new Error(`Cannot access window.christopiaLab.${method}() in cs-lab document.`);
  }
  return lab;
}

const VALIDATORS = {
  sorting: validateSortingState,
  structures: validateStructuresState,
  graphs: validateGraphsState,
  bigo: validateBigOState,
  regex: validateRegexState,
  "cs-lab": validateCsLabState,
};

export function validateCSState(appId, rawState) {
  assertAppId(appId);
  return VALIDATORS[appId](rawState);
}

export function validateCSRecord(appId, record) {
  assertAppId(appId);
  const root = assertPlainObject(record, "experiment record");
  if (own(root, "version") !== 1) {
    throw new RangeError(`Unsupported experiment record version: ${String(own(root, "version"))}`);
  }
  if (own(root, "type") !== "experiment") {
    throw new RangeError(`Unsupported experiment record type: ${String(own(root, "type"))}`);
  }
  const data = assertPlainObject(own(root, "data"), "record.data");
  const recordAppId = own(data, "appId");
  if (recordAppId !== appId) {
    throw new RangeError(`Record appId "${String(recordAppId)}" does not match "${appId}".`);
  }
  const state = validateCSState(appId, own(data, "state"));
  return { version: 1, type: "experiment", data: { appId, state } };
}

/* ---------------- Adapter registration ---------------- */

export function registerCSAdapter(appId, adapter, win = globalThis.window) {
  assertAppId(appId);
  if (!win || typeof win !== "object") return;
  win[CS_ADAPTER_SYMBOL] = { appId, ...adapter };
}

function getAdapter(appId, doc) {
  const adapter = doc.defaultView?.[CS_ADAPTER_SYMBOL];
  if (!adapter) return null;
  if (adapter.appId !== appId) {
    throw new RangeError(`Document belongs to "${adapter.appId}", expected "${appId}".`);
  }
  return adapter;
}

/* ---------------- DOM fallback readers / writers ---------------- */

const DOM_ANCHORS = {
  sorting: "sort-algorithm",
  structures: "ds-value",
  graphs: "graph-grid",
  bigo: "bigo-n",
  regex: "regex-pattern",
};

function requireDomAnchor(appId, doc) {
  const id = DOM_ANCHORS[appId];
  const el = doc.getElementById?.(id);
  if (!el) {
    throw new Error(`Document does not contain expected "${appId}" element (#${id}).`);
  }
}

function readDomFallback(appId, doc) {
  requireDomAnchor(appId, doc);
  const byId = (id) => doc.getElementById?.(id);
  const q = (sel) => doc.querySelector?.(sel);
  const qAll = (sel) => [...(doc.querySelectorAll?.(sel) ?? [])];

  if (appId === "sorting") {
    const bars = [...(byId("sort-bars")?.children ?? [])];
    const values = bars.map((bar) => Number.parseFloat(bar.style?.height ?? ""));
    return {
      algorithm: byId("sort-algorithm")?.value,
      size: Number(byId("sort-size")?.value ?? values.length),
      speed: Number(byId("sort-speed")?.value ?? 50),
      values,
      pos: 0,
    };
  }
  if (appId === "structures") {
    const kind = q('[name="ds"]:checked')?.value ?? "stack";
    const log = [...(byId("ds-log")?.children ?? [])].map((li) => li.textContent ?? "");
    return {
      kind,
      value: byId("ds-value")?.value ?? "",
      stack: [],
      queue: [],
      list: [],
      bst: null,
      heap: [],
      hash: Array.from({ length: DS_HASH_BUCKETS }, () => []),
      log,
    };
  }
  if (appId === "graphs") {
    const children = [...(byId("graph-grid")?.children ?? [])];
    if (!children.length) throw new Error("Graph grid is empty.");
    let maxR = -1;
    let maxC = -1;
    const entries = children.map((cell) => {
      const r = Number(cell.dataset?.r ?? cell.getAttribute?.("data-r"));
      const c = Number(cell.dataset?.c ?? cell.getAttribute?.("data-c"));
      maxR = Math.max(maxR, r);
      maxC = Math.max(maxC, c);
      return { r, c, cell };
    });
    const rows = maxR + 1;
    const cols = maxC + 1;
    if (rows < 2 || rows > GRAPH_MAX_ROWS || cols < 2 || cols > GRAPH_MAX_COLS) {
      throw new RangeError("Graph grid dimensions out of bounds.");
    }
    const grid = Array.from({ length: rows }, () => Array(cols).fill(1));
    let start = null;
    let end = null;
    const hasClass = (el, cls) =>
      typeof el.classList?.contains === "function"
        ? el.classList.contains(cls)
        : String(el.className ?? "").split(/\s+/).includes(cls);
    for (const { r, c, cell } of entries) {
      if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0) {
        throw new TypeError("Invalid graph cell coordinates.");
      }
      if (hasClass(cell, "start")) start = [r, c];
      else if (hasClass(cell, "end")) end = [r, c];
      else if (hasClass(cell, "wall")) grid[r][c] = 0;
      else if (hasClass(cell, "weight")) grid[r][c] = GRAPH_WEIGHT;
    }
    const heuristic =
      byId("graph-heuristic")?.value ?? byId("graph-grid")?.dataset?.heuristic ?? "manhattan";
    return {
      algorithm: byId("graph-algorithm")?.value ?? "bfs",
      heuristic,
      tool: q('[name="tool"]:checked')?.value ?? "wall",
      speed: Number(byId("graph-speed")?.value ?? 60),
      rows,
      cols,
      grid,
      start,
      end,
      shown: 0,
    };
  }
  if (appId === "bigo") {
    const classes = qAll("#bigo-classes input:checked").map((box) => box.value);
    return {
      classes,
      nMax: Number(byId("bigo-n")?.value),
      logScale: Boolean(byId("bigo-log")?.checked),
      benchAlgorithm: byId("bench-algorithm")?.value ?? "linear",
      benchSizes: byId("bench-sizes")?.value ?? BENCH_LIMITS.linear.sizes,
      benchmark: null,
    };
  }
  // regex
  const rawFlags = (byId("regex-flags")?.value ?? "").trim();
  const safeFlags = [...new Set(rawFlags)].filter((c) => REGEX_ALLOWED_FLAGS.has(c)).join("");
  return {
    pattern: byId("regex-pattern")?.value ?? "",
    flags: safeFlags,
    preset: byId("regex-preset")?.value ?? "",
    text: byId("regex-text")?.value ?? "",
    replacement: byId("regex-replace")?.value ?? "",
  };
}

function writeDomFallback(appId, doc, state) {
  requireDomAnchor(appId, doc);
  const byId = (id) => doc.getElementById?.(id);
  const qAll = (sel) => [...(doc.querySelectorAll?.(sel) ?? [])];

  if (appId === "sorting") {
    byId("sort-algorithm").value = state.algorithm;
    if (byId("sort-size")) byId("sort-size").value = String(state.values.length);
    if (byId("sort-size-out")) byId("sort-size-out").value = String(state.values.length);
    if (byId("sort-speed")) byId("sort-speed").value = String(state.speed);
    if (byId("sort-bigo")) byId("sort-bigo").textContent = SORT_AVERAGE[state.algorithm];

    const steps = sortSteps(state.algorithm, state.values);
    const current = [...state.values];
    let compares = 0;
    let writes = 0;
    const sorted = new Set();
    let lastStep = null;
    for (let i = 0; i < state.pos; i++) {
      lastStep = steps[i];
      applyStep(current, lastStep);
      if (lastStep.type === "compare") compares++;
      else if (lastStep.type === "sorted") sorted.add(lastStep.i);
      else writes++;
    }
    if (byId("sort-compares")) byId("sort-compares").textContent = String(compares);
    if (byId("sort-writes")) byId("sort-writes").textContent = String(writes);
    const bars = byId("sort-bars");
    if (bars && typeof doc.createElement === "function") {
      const touched = lastStep && lastStep.type !== "sorted" ? [lastStep.i, lastStep.j] : [];
      const hot = lastStep?.type === "compare" ? "comparing" : "swapping";
      bars.replaceChildren(
        ...current.map((val, idx) => {
          const bar = doc.createElement("div");
          bar.className = "bar";
          if (sorted.has(idx)) bar.className += " sorted";
          if (touched.includes(idx)) bar.className += ` ${hot}`;
          bar.style.height = `${val}%`;
          return bar;
        }),
      );
    }
    return;
  }

  if (appId === "structures") {
    for (const radio of qAll('[name="ds"]')) radio.checked = radio.value === state.kind;
    if (byId("ds-value")) byId("ds-value").value = state.value;
    if (byId("ds-error")) byId("ds-error").textContent = "";
    if (byId("ds-cost")) byId("ds-cost").textContent = "-";
    const list = byId("ds-log");
    if (list && typeof doc.createElement === "function") {
      list.replaceChildren(
        ...state.log.map((text) => Object.assign(doc.createElement("li"), { textContent: text })),
      );
    }
    return;
  }

  if (appId === "graphs") {
    if (byId("graph-algorithm")) byId("graph-algorithm").value = state.algorithm;
    if (byId("graph-heuristic")) byId("graph-heuristic").value = state.heuristic;
    for (const radio of qAll('[name="tool"]')) radio.checked = radio.value === state.tool;
    if (byId("graph-speed")) byId("graph-speed").value = String(state.speed);
    const board = byId("graph-grid");
    if (board && typeof doc.createElement === "function") {
      if (board.dataset) board.dataset.heuristic = state.heuristic;
      board.style?.setProperty?.("--cols", state.cols);
      const res =
        state.shown > 0
          ? gridSearch(state.grid, state.start, state.end, state.algorithm, state.heuristic)
          : null;
      const frames = res
        ? [
            ...res.visited.map(([r, c]) => ({ r, c, kind: "visited" })),
            ...res.path.map(([r, c]) => ({ r, c, kind: "path" })),
          ].slice(0, state.shown)
        : [];
      const overlays = new Map();
      for (const f of frames) {
        const key = `${f.r},${f.c}`;
        const set = overlays.get(key) ?? new Set();
        set.add(f.kind);
        overlays.set(key, set);
      }
      const cells = [];
      for (let r = 0; r < state.rows; r++) {
        for (let c = 0; c < state.cols; c++) {
          const isStart = r === state.start[0] && c === state.start[1];
          const isEnd = r === state.end[0] && c === state.end[1];
          const kind = isStart
            ? "start"
            : isEnd
              ? "end"
              : state.grid[r][c] === 0
                ? "wall"
                : state.grid[r][c] === GRAPH_WEIGHT
                  ? "weight"
                  : "open";
          const cell = doc.createElement("button");
          cell.type = "button";
          const extra = overlays.get(`${r},${c}`);
          const classes = ["cell"];
          if (kind !== "open") classes.push(kind);
          if (extra) classes.push(...extra);
          cell.className = classes.join(" ");
          cell.dataset.r = r;
          cell.dataset.c = c;
          cell.tabIndex = isStart ? 0 : -1;
          cell.setAttribute?.("aria-label", `Row ${r + 1}, column ${c + 1}, ${kind}`);
          cells.push(cell);
        }
      }
      board.replaceChildren(...cells);
      if (res && byId("graph-status")) {
        const name = GRAPH_NAMES[state.algorithm];
        if (state.shown >= res.visited.length + res.path.length) {
          byId("graph-status").textContent = res.path.length
            ? `${name} found a path: ${res.path.length - 1} moves, cost ${res.cost}, after visiting ${res.visited.length} cells.`
            : `${name} visited ${res.visited.length} cells: the end can't be reached.`;
        } else {
          byId("graph-status").textContent = "Paused.";
        }
      }
    }
    return;
  }

  if (appId === "bigo") {
    for (const box of qAll("#bigo-classes input")) box.checked = state.classes.includes(box.value);
    byId("bigo-n").value = String(state.nMax);
    if (byId("bigo-n-out")) byId("bigo-n-out").value = String(state.nMax);
    if (byId("bigo-log")) byId("bigo-log").checked = state.logScale;
    if (byId("bench-algorithm")) byId("bench-algorithm").value = state.benchAlgorithm;
    if (byId("bench-sizes")) byId("bench-sizes").value = state.benchSizes;
    const tbody = byId("bench-table")?.tBodies?.[0];
    if (state.benchmark && tbody && typeof doc.createElement === "function") {
      const { sizes, times } = state.benchmark;
      const formatMs = (t) => (t < 0.01 ? t.toExponential(2) : t < 100 ? t.toFixed(3) : t.toFixed(0));
      tbody.replaceChildren(
        ...sizes.map((n, i) => {
          const row = doc.createElement("tr");
          const ratio = i
            ? `×${(times[i] / times[i - 1]).toFixed(2)} for ×${(n / sizes[i - 1]).toFixed(1)} n`
            : "-";
          for (const text of [n.toLocaleString(), formatMs(times[i]), ratio]) {
            row.append(Object.assign(doc.createElement("td"), { textContent: text }));
          }
          return row;
        }),
      );
      const fit = fitComplexity(sizes, times);
      if (byId("bench-fit")) {
        byId("bench-fit").textContent = fit ? `Best fit: ${fit.best}` : "Too fast to measure; try bigger sizes.";
      }
      if (byId("bench-plot-heading")) byId("bench-plot-heading").hidden = !fit;
      if (byId("bench-plot")) byId("bench-plot").hidden = !fit;
    } else if (!state.benchmark) {
      tbody?.replaceChildren();
      if (byId("bench-fit")) byId("bench-fit").textContent = "";
      if (byId("bench-plot-heading")) byId("bench-plot-heading").hidden = true;
      if (byId("bench-plot")) byId("bench-plot").hidden = true;
    }
    return;
  }

  // regex
  byId("regex-pattern").value = state.pattern;
  if (byId("regex-flags")) byId("regex-flags").value = state.flags;
  if (byId("regex-preset")) byId("regex-preset").value = state.preset;
  if (byId("regex-text")) byId("regex-text").value = state.text;
  if (byId("regex-replace")) byId("regex-replace").value = state.replacement;
  const explainList = byId("regex-explain");
  if (explainList && typeof doc.createElement === "function") {
    const tokens = state.pattern ? explainRegex(state.pattern) : [];
    if (!tokens.length) {
      explainList.replaceChildren(
        Object.assign(doc.createElement("li"), {
          textContent: "Type a pattern or click a building block.",
        }),
      );
    } else {
      explainList.replaceChildren(
        ...tokens.map(({ token, meaning }) => {
          const li = doc.createElement("li");
          li.append(Object.assign(doc.createElement("code"), { textContent: token }), ` ${meaning}`);
          return li;
        }),
      );
    }
  }
  if (byId("regex-error")) {
    try {
      if (state.pattern) new RegExp(state.pattern, state.flags);
      byId("regex-error").textContent = "";
    } catch (error) {
      byId("regex-error").textContent = error.message;
    }
  }
}

/* ---------------- Public API ---------------- */

/**
 * Read, validate, and normalize an experiment record from an iframe's contentDocument.
 * @param {"sorting"|"structures"|"graphs"|"bigo"|"regex"} appId
 * @param {Document} doc
 * @returns {{version: 1, type: "experiment", data: {appId: string, state: object}}}
 */
export function readCS(appId, doc) {
  assertAppId(appId);
  assertDoc(doc);
  const adapter = getAdapter(appId, doc);
  const rawState = adapter
    ? adapter.read()
    : appId === "cs-lab"
      ? requireCsLabBridge(doc, "readState").readState()
      : readDomFallback(appId, doc);
  const state = validateCSState(appId, rawState);
  return { version: 1, type: "experiment", data: { appId, state } };
}

/**
 * Validate an untrusted experiment record and apply it safely to an iframe's contentDocument.
 * @param {"sorting"|"structures"|"graphs"|"bigo"|"regex"|"cs-lab"} appId
 * @param {Document} doc
 * @param {unknown} record
 * @returns {Promise<{version: 1, type: "experiment", data: {appId: string, state: object}}>}
 */
export async function writeCS(appId, doc, record) {
  assertAppId(appId);
  assertDoc(doc);
  const validated = validateCSRecord(appId, record);

  if (doc.readyState === "loading" && typeof doc.addEventListener === "function") {
    await new Promise((resolve) => {
      doc.addEventListener("DOMContentLoaded", resolve, { once: true });
    });
  }

  const adapter = getAdapter(appId, doc);
  if (adapter) {
    await adapter.write(validated.data.state);
  } else if (appId === "cs-lab") {
    await requireCsLabBridge(doc, "writeState").writeState({ ...validated.data.state });
  } else {
    writeDomFallback(appId, doc, validated.data.state);
  }
  return validated;
}
