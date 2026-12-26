import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LIMITS,
  validateRecord,
  destinations,
  convertRecord,
} from "../shared/contracts/records.js";
import { readMath, writeMath, MATH_APPS } from "../apps/mathematics/math-documents.js";
import { parsePlotPoints, buildPointTrace } from "../apps/mathematics/plotter.js";

const VALID_PNG = "data:image/png;base64,iVBORw0KGgo=";
const VALID_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

function makeMockDoc({ elements = {}, selectorMap = {}, readyState = "complete", defaultView = null } = {}) {
  const listeners = new Map();
  const dispatched = [];

  const attachHelpers = (el) => {
    if (!el.dataset) el.dataset = {};
    if (!el.attributes) el.attributes = {};
    el.setAttribute ??= (name, value) => {
      el.attributes[name] = String(value);
      if (name === "id") el.id = String(value);
    };
    el.getAttribute ??= (name) => el.attributes[name] ?? null;
    el.dispatchEvent ??= (ev) => {
      el.dispatched ??= [];
      el.dispatched.push(ev);
      const list = el._listeners?.get(ev.type) ?? [];
      for (const fn of [...list]) fn(ev);
      return true;
    };
    el.addEventListener ??= (type, fn) => {
      el._listeners ??= new Map();
      const arr = el._listeners.get(type) ?? [];
      arr.push(fn);
      el._listeners.set(type, arr);
    };
    return el;
  };

  for (const el of Object.values(elements)) attachHelpers(el);
  for (const list of Object.values(selectorMap)) {
    for (const el of Array.isArray(list) ? list : [list]) attachHelpers(el);
  }

  const doc = {
    readyState,
    defaultView,
    dispatched,
    getElementById(id) {
      return elements[id] ?? null;
    },
    querySelector(selector) {
      const val = selectorMap[selector];
      if (typeof val === "function") return val();
      if (Array.isArray(val)) return val[0] ?? null;
      return val ?? null;
    },
    querySelectorAll(selector) {
      const val = selectorMap[selector];
      if (typeof val === "function") return val();
      if (!val) return [];
      return Array.isArray(val) ? val : [val];
    },
    createElement(tag) {
      return attachHelpers({
        tagName: tag.toUpperCase(),
        children: [],
        replaceChildren(...nodes) {
          this.children = nodes;
        },
      });
    },
    addEventListener(type, fn, opts) {
      const list = listeners.get(type) ?? [];
      list.push({ fn, once: Boolean(opts?.once) });
      listeners.set(type, list);
    },
    dispatchEvent(ev) {
      dispatched.push(ev);
      const list = listeners.get(ev.type) ?? [];
      const remaining = [];
      for (const entry of list) {
        entry.fn(ev);
        if (!entry.once) remaining.push(entry);
      }
      listeners.set(ev.type, remaining);
      return true;
    },
  };
  return doc;
}

function makePlotterDoc({
  mode = "2d",
  expressions = ["sin(x)"],
  ranges = ["-10", "10", "-10", "10"],
  points = undefined,
} = {}) {
  const mode2d = { value: "2d", checked: mode === "2d" };
  const mode3d = { value: "3d", checked: mode === "3d" };
  const rows = [];

  const makeRow = (expr, idx) => {
    const label = {
      htmlFor: `expr-${idx}`,
      children: [],
      replaceChildren(...nodes) {
        this.children = nodes;
      },
    };
    const input = { id: `expr-${idx}`, value: expr };
    const removeBtn = {
      attributes: {},
      setAttribute(name, val) {
        this.attributes[name] = String(val);
      },
      getAttribute(name) {
        return this.attributes[name] ?? null;
      },
    };
    const row = {
      _label: label,
      _input: input,
      _remove: removeBtn,
      querySelector(sel) {
        if (sel === "label") return this._label;
        if (sel === "input") return this._input;
        if (sel === ".remove-expr") return this._remove;
        return null;
      },
      cloneNode() {
        return makeRow(this._input.value, rows.length);
      },
      remove() {
        const i = rows.indexOf(this);
        if (i >= 0) rows.splice(i, 1);
      },
    };
    return row;
  };

  expressions.forEach((expr, i) => rows.push(makeRow(expr, i)));

  const list = {
    querySelectorAll(sel) {
      return sel === ".expression-row" ? [...rows] : [];
    },
    append(row) {
      rows.push(row);
    },
  };

  const plotEl = {
    dataset: points !== undefined ? { points: JSON.stringify(points) } : {},
  };
  const errorEl = { textContent: "old error" };
  const elements = {
    "expression-list": list,
    plot: plotEl,
    "plot-error": errorEl,
    "x-min": { value: ranges[0] },
    "x-max": { value: ranges[1] },
    "y-min": { value: ranges[2] },
    "y-max": { value: ranges[3] },
  };
  const selectorMap = {
    '[name="mode"]': [mode2d, mode3d],
    '[name="mode"]:checked': () => [mode2d, mode3d].find((r) => r.checked) ?? null,
    ".expression-row input": () => rows.map((r) => r._input),
  };

  return makeMockDoc({ elements, selectorMap });
}

/* ---------------- validateRecord: valid records ---------------- */

test("validateRecord accepts all 6 valid record types and returns the input reference", () => {
  const records = [
    { version: 1, type: "matrix", data: { text: "1 2\n3 1/2", op: "rref" } },
    { version: 1, type: "matrix", data: { text: "1,2,3\n4,5,6\n7,8,10", op: "eigs" } },
    {
      version: 1,
      type: "function",
      data: { expressions: ["sin(x)", "x^2"], mode: "2d", ranges: [-10, 10, -5, 5] },
    },
    {
      version: 1,
      type: "function",
      data: {
        expressions: [],
        mode: "2d",
        ranges: [0, 5, 0, 10],
        points: [
          [1, 2],
          [3, 4],
        ],
      },
    },
    {
      version: 1,
      type: "function",
      data: {
        expressions: ["x + y"],
        mode: "3d",
        ranges: [-2, 2, -2, 2],
        points: [[0, 0, 0], [1, 1, 2]],
      },
    },
    {
      version: 1,
      type: "table",
      data: {
        rows: [
          [0, 1.5],
          [-2, 3.25],
        ],
      },
    },
    { version: 1, type: "note", data: { text: "Solve $x^2 = 4$." } },
    { version: 1, type: "image", data: { src: VALID_PNG } },
    { version: 1, type: "image", data: { src: VALID_JPEG } },
    {
      version: 1,
      type: "experiment",
      data: { appId: "sorting", state: { algorithm: "merge", values: [5, 1, 4], paused: true } },
    },
    {
      version: 1,
      type: "experiment",
      data: { appId: "graphs", state: { algorithm: "astar", start: [1, 1], end: [5, 5] } },
    },
  ];
  for (const record of records) {
    assert.equal(validateRecord(record), record);
  }
});

/* ---------------- validateRecord: invalid schema & security ---------------- */

test("validateRecord rejects malformed top-level envelopes and prototype tricks", () => {
  for (const bad of [null, undefined, 42, "note", [], new Date()]) {
    assert.throws(() => validateRecord(bad), /plain object/i);
  }
  assert.throws(
    () => validateRecord({ version: 2, type: "note", data: { text: "hi" } }),
    /version/i,
  );
  assert.throws(
    () => validateRecord({ version: "1", type: "note", data: { text: "hi" } }),
    /version/i,
  );
  assert.throws(
    () => validateRecord({ version: 1, type: "video", data: { text: "hi" } }),
    /Unknown record type/i,
  );
  assert.throws(
    () => validateRecord({ version: 1, type: "note", data: { text: "hi" }, extra: 1 }),
    /unexpected property/i,
  );
  assert.throws(
    () => validateRecord(JSON.parse('{"version":1,"type":"note","data":{"text":"hi"},"__proto__":{}}')),
    /forbidden property/i,
  );
  const getterObj = { version: 1, type: "note" };
  Object.defineProperty(getterObj, "data", {
    enumerable: true,
    get() {
      return { text: "hi" };
    },
  });
  assert.throws(() => validateRecord(getterObj), /plain data property/i);
});

test("validateRecord rejects invalid matrix, function, table, note and size overflows", () => {
  // matrix
  assert.throws(
    () => validateRecord({ version: 1, type: "matrix", data: { text: "   ", op: "rref" } }),
    /matrix/i,
  );
  assert.throws(
    () => validateRecord({ version: 1, type: "matrix", data: { text: "1 2\n3", op: "det" } }),
    /row/i,
  );
  assert.throws(
    () => validateRecord({ version: 1, type: "matrix", data: { text: "1 1/0", op: "det" } }),
    /not a number/i,
  );
  assert.throws(
    () => validateRecord({ version: 1, type: "matrix", data: { text: "1 2\n3 4", op: "rank" } }),
    /operation/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "matrix",
        data: { text: "1 ".repeat(LIMITS.maxMatrixTextBytes), op: "rref" },
      }),
    /size limit/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "matrix",
        data: { text: Array(LIMITS.maxMatrixRows + 1).fill("1").join("\n"), op: "rref" },
      }),
    /rows, exceeding/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "matrix",
        data: { text: Array(LIMITS.maxMatrixCols + 1).fill("1").join(" "), op: "rref" },
      }),
    /columns, exceeding/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "matrix",
        data: {
          text: Array(100).fill(Array(30).fill("1").join(" ")).join("\n"),
          op: "rref",
        },
      }),
    /cells, exceeding/i,
  );

  // function
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "function",
        data: { expressions: [], mode: "2d", ranges: [-1, 1, -1, 1] },
      }),
    /at least one/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "function",
        data: { expressions: ["  "], mode: "2d", ranges: [-1, 1, -1, 1] },
      }),
    /empty/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "function",
        data: { expressions: ["x"], mode: "4d", ranges: [-1, 1, -1, 1] },
      }),
    /mode/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "function",
        data: { expressions: ["x"], mode: "2d", ranges: [5, 5, -1, 1] },
      }),
    /smaller/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "function",
        data: { expressions: ["x"], mode: "2d", ranges: [-1, 1, 0, NaN] },
      }),
    /finite/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "function",
        data: { expressions: [], mode: "2d", ranges: [-1, 1, -1, 1], points: [[1, 2, 3]] },
      }),
    /expected 2/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "function",
        data: { expressions: [], mode: "3d", ranges: [-1, 1, -1, 1], points: [[1, 2]] },
      }),
    /expected 3/i,
  );

  // table
  assert.throws(
    () => validateRecord({ version: 1, type: "table", data: { rows: [] } }),
    /non-empty/i,
  );
  assert.throws(
    () => validateRecord({ version: 1, type: "table", data: { rows: [[1, 2], [3]] } }),
    /expected 2/i,
  );
  assert.throws(
    () => validateRecord({ version: 1, type: "table", data: { rows: [[1, Infinity]] } }),
    /finite/i,
  );

  // note
  assert.throws(
    () => validateRecord({ version: 1, type: "note", data: { text: "  \n " } }),
    /empty/i,
  );
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "note",
        data: { text: "a".repeat(LIMITS.maxNoteBytes + 1) },
      }),
    /size limit/i,
  );
});

test("validateRecord accepts only safe bounded raster data URLs for image records", () => {
  for (const good of [
    "data:image/png;base64,AAAA",
    "data:image/webp;base64,UklGRh4AAABXRUJQVlA4",
    "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==",
    "data:image/bmp;base64,Qk0=",
  ]) {
    assert.equal(validateRecord({ version: 1, type: "image", data: { src: good } }).data.src, good);
  }

  for (const bad of [
    "",
    "https://example.com/notes.png",
    "http://127.0.0.1/notes.png",
    "javascript:alert(1)",
    "blob:https://example.com/1234",
    "data:image/svg+xml;base64,PHN2Zy8+",
    "data:image/svg+xml,<svg onload=alert(1)>",
    "data:text/html;base64,PHNjcmlwdD4=",
    "data:image/png,raw-not-base64",
    "data:image/png;charset=utf-8;base64,AAAA",
    "data:image/png;base64,",
    "data:image/png;base64,bad!chars",
    "data:image/png;base64,AAA",
    `data:image/png;base64,${"A".repeat(LIMITS.maxImageSrcLength)}`,
  ]) {
    assert.throws(
      () => validateRecord({ version: 1, type: "image", data: { src: bad } }),
      Error,
      `Expected rejection for ${bad.slice(0, 40)}`,
    );
  }
});

test("validateRecord enforces CS-only appIds and safe bounded JSON on experiments", () => {
  for (const forbidden of ["journal", "forum", "events", "friends", "matrix", "plotter", "unknown"]) {
    assert.throws(
      () => validateRecord({ version: 1, type: "experiment", data: { appId: forbidden, state: {} } }),
      Error,
    );
  }

  // Circular reference
  const cyc = { a: 1 };
  cyc.self = cyc;
  assert.throws(
    () => validateRecord({ version: 1, type: "experiment", data: { appId: "sorting", state: cyc } }),
    /circular/i,
  );

  // Prototype pollution key
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "experiment",
        data: { appId: "regex", state: JSON.parse('{"nested":{"__proto__":{"x":1}}}') },
      }),
    /forbidden property/i,
  );

  // Non-JSON types and sparse array
  for (const badState of [
    null,
    [1, 2],
    { n: NaN },
    { n: Infinity },
    { fn: () => {} },
    { u: undefined },
    { d: new Date() },
    { arr: [1, , 3] }, // eslint-disable-line no-sparse-arrays
  ]) {
    assert.throws(
      () =>
        validateRecord({
          version: 1,
          type: "experiment",
          data: { appId: "bigo", state: badState },
        }),
      Error,
    );
  }

  // Depth limit (31-level BST fits; >40 rejects)
  let bst = { value: 1, left: null, right: null };
  for (let i = 2; i <= 31; i++) bst = { value: i, left: bst, right: null };
  assert.ok(
    validateRecord({ version: 1, type: "experiment", data: { appId: "structures", state: { bst } } }),
  );
  let tooDeep = {};
  for (let i = 0; i <= LIMITS.maxExperimentDepth + 1; i++) tooDeep = { child: tooDeep };
  assert.throws(
    () =>
      validateRecord({ version: 1, type: "experiment", data: { appId: "structures", state: tooDeep } }),
    /depth/i,
  );

  // Byte size limit
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "experiment",
        data: { appId: "regex", state: { text: "x".repeat(LIMITS.maxExperimentBytes) } },
      }),
    /size limit/i,
  );

  // Exponential shared-reference DAG bomb (depth 16 <= 40, but > maxExperimentNodes)
  let dag = { leaf: 1 };
  for (let i = 0; i < 16; i++) dag = { left: dag, right: dag };
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "experiment",
        data: { appId: "structures", state: { dag } },
      }),
    /node count/i,
  );

  // Forbidden property on an Array inside state
  const pollutedArr = [1, 2];
  Object.defineProperty(pollutedArr, "constructor", { value: "evil", enumerable: false });
  assert.throws(
    () =>
      validateRecord({
        version: 1,
        type: "experiment",
        data: { appId: "sorting", state: { values: pollutedArr } },
      }),
    /forbidden property/i,
  );
});

/* ---------------- destinations & convertRecord ---------------- */

test("destinations maps types cleanly, allows 2-col matrices/tables in plotter, and excludes social", () => {
  assert.deepEqual(
    destinations({ version: 1, type: "matrix", data: { text: "1 2 3\n4 5 6", op: "rref" } }),
    ["matrix"],
  );
  assert.deepEqual(
    destinations({ version: 1, type: "matrix", data: { text: "0 1\n2 5", op: "det" } }),
    ["matrix", "plotter", "math-lab"],
  );
  assert.deepEqual(
    destinations({ version: 1, type: "matrix", data: { text: "1 2 3\n4 5 6\n7 8 9", op: "rref" } }),
    ["matrix", "math-lab"],
  );
  assert.deepEqual(
    destinations({ version: 1, type: "matrix", data: { text: "1 2\n3 4\n5 6", op: "rref" } }),
    ["matrix", "plotter"],
  );
  assert.deepEqual(
    destinations({ version: 1, type: "table", data: { rows: [[1, 2, 3]] } }),
    ["matrix"],
  );
  assert.deepEqual(
    destinations({ version: 1, type: "table", data: { rows: [[1, 2], [3, 4]] } }),
    ["matrix", "plotter"],
  );
  assert.deepEqual(
    destinations({
      version: 1,
      type: "function",
      data: { expressions: ["cos(x)"], mode: "2d", ranges: [-5, 5, -2, 2] },
    }),
    ["plotter"],
  );
  assert.deepEqual(
    destinations({ version: 1, type: "note", data: { text: "Notes" } }),
    ["latex", "scanner"],
  );
  assert.deepEqual(
    destinations({ version: 1, type: "image", data: { src: VALID_PNG } }),
    ["scanner"],
  );
  assert.deepEqual(
    destinations({ version: 1, type: "experiment", data: { appId: "graphs", state: { k: 1 } } }),
    ["graphs"],
  );
  assert.deepEqual(destinations({ version: 1, type: "note", data: { text: "" } }), []);
  assert.deepEqual(
    destinations({ version: 1, type: "experiment", data: { appId: "journal", state: {} } }),
    [],
  );
});

test("convertRecord adapts 2-column matrices and tables to plotter points and rejects incompatible targets", () => {
  const twoCol = { version: 1, type: "matrix", data: { text: "0 1/2\n2 -4", op: "rref" } };
  const plotted = convertRecord(twoCol, "plotter");
  assert.equal(plotted.type, "function");
  assert.deepEqual(plotted.data.expressions, []);
  assert.equal(plotted.data.mode, "2d");
  assert.deepEqual(plotted.data.points, [
    [0, 0.5],
    [2, -4],
  ]);
  assert.ok(plotted.data.ranges[0] < 0 && plotted.data.ranges[1] > 2);
  assert.ok(plotted.data.ranges[2] < -4 && plotted.data.ranges[3] > 0.5);

  // Single-point 1x2 matrix still creates strictly non-empty ranges (min < max)
  const singlePt = convertRecord(
    { version: 1, type: "matrix", data: { text: "3 3", op: "transpose" } },
    "plotter",
  );
  assert.ok(singlePt.data.ranges[0] < 3 && singlePt.data.ranges[1] > 3);
  assert.ok(singlePt.data.ranges[2] < 3 && singlePt.data.ranges[3] > 3);

  // Near-coincident points preserve strict min < max bounds without precision collapse
  const tinySpan = convertRecord(
    { version: 1, type: "table", data: { rows: [[1, 1], [1 + 1e-14, 1 + 1e-14]] } },
    "plotter",
  );
  assert.ok(tinySpan.data.ranges[0] <= 1 && tinySpan.data.ranges[1] >= 1 + 1e-14);
  assert.ok(tinySpan.data.ranges[0] < tinySpan.data.ranges[1]);

  // -0 normalizes cleanly in table -> matrix text
  assert.deepEqual(
    convertRecord({ version: 1, type: "table", data: { rows: [[-0, 1e-8]] } }, "matrix"),
    { version: 1, type: "matrix", data: { text: "0 1e-8", op: "rref" } },
  );

  // 3-column matrix cannot go to plotter
  assert.throws(
    () => convertRecord({ version: 1, type: "matrix", data: { text: "1 2 3\n4 5 6", op: "rref" } }, "plotter"),
    /2 columns/i,
  );

  // Table <-> matrix & plotter
  const tbl = { version: 1, type: "table", data: { rows: [[1, 10], [2, 20]] } };
  assert.deepEqual(convertRecord(tbl, "matrix"), {
    version: 1,
    type: "matrix",
    data: { text: "1 10\n2 20", op: "rref" },
  });
  assert.deepEqual(convertRecord(tbl, "plotter").data.points, [
    [1, 10],
    [2, 20],
  ]);

  // Note -> latex / scanner, Image -> scanner
  const note = { version: 1, type: "note", data: { text: "$a^2 + b^2 = c^2$" } };
  assert.deepEqual(convertRecord(note, "latex"), note);
  assert.deepEqual(convertRecord(note, "scanner"), note);
  assert.throws(() => convertRecord(note, "matrix"), /cannot be converted/i);

  const img = { version: 1, type: "image", data: { src: VALID_PNG } };
  assert.deepEqual(convertRecord(img, "scanner"), img);
  assert.throws(() => convertRecord(img, "latex"), /cannot be converted/i);

  // Experiment -> corresponding CS tool only, clones state, blocks social
  const exp = { version: 1, type: "experiment", data: { appId: "regex", state: { nested: [1, 2] } } };
  const clonedExp = convertRecord(exp, "regex");
  assert.deepEqual(clonedExp, exp);
  clonedExp.data.state.nested.push(3);
  assert.deepEqual(exp.data.state.nested, [1, 2]);
  assert.throws(() => convertRecord(exp, "sorting"), /belongs to "regex"/i);
  for (const social of ["journal", "forum", "events", "friends"]) {
    assert.throws(() => convertRecord(note, social), /Social app/i);
  }
});

/* ---------------- plotter.js point trace helpers ---------------- */

test("plotter helpers parse points safely and build 2D/3D Plotly marker traces", () => {
  assert.deepEqual(parsePlotPoints("[[0,1],[2,3]]"), [
    [0, 1],
    [2, 3],
  ]);
  assert.equal(parsePlotPoints("not json"), null);
  assert.equal(parsePlotPoints("[]"), null);
  assert.equal(parsePlotPoints("[[1, 2], [3]]"), null);
  assert.equal(parsePlotPoints('[[1, null]]'), null);

  assert.deepEqual(buildPointTrace([[1, 2], [3, 4]], "2d"), {
    type: "scatter",
    mode: "markers",
    name: "Points",
    x: [1, 3],
    y: [2, 4],
    marker: { size: 9 },
  });
  assert.deepEqual(buildPointTrace([[1, 2, 3]], "3d"), {
    type: "scatter3d",
    mode: "markers",
    name: "Points",
    x: [1],
    y: [2],
    z: [3],
    marker: { size: 5 },
  });
  assert.equal(buildPointTrace([[1, 2]], "3d"), null);
});

/* ---------------- math-documents.js readMath / writeMath ---------------- */

test("math-documents reads and writes Matrix Lab documents (including table conversion)", async () => {
  const opRref = { value: "rref", checked: true };
  const opDet = { value: "det", checked: false };
  const textarea = { value: "1 2\n3 4" };
  const form = { id: "matrix-form" };
  const errorEl = { textContent: "stale error" };
  const doc = makeMockDoc({
    elements: { "matrix-text": textarea, "matrix-form": form, "matrix-error": errorEl },
    selectorMap: {
      '[name="op"]': [opRref, opDet],
      '[name="op"]:checked': () => [opRref, opDet].find((r) => r.checked) ?? null,
    },
  });

  assert.deepEqual(readMath("matrix", doc), {
    version: 1,
    type: "matrix",
    data: { text: "1 2\n3 4", op: "rref" },
  });

  await writeMath("matrix", doc, {
    version: 1,
    type: "table",
    data: { rows: [[2, 0], [1, 5]] },
  });
  assert.equal(textarea.value, "2 0\n1 5");
  assert.equal(opRref.checked, true);
  assert.equal(errorEl.textContent, "");
  assert.equal(form.dispatched.at(-1).type, "submit");

  await writeMath("matrix", doc, {
    version: 1,
    type: "matrix",
    data: { text: "5 6\n7 8", op: "det" },
  });
  assert.equal(opDet.checked, true);
  assert.equal(opRref.checked, false);
});

test("math-documents reads and writes Function Plotter documents including matrix points", async () => {
  const doc = makePlotterDoc();
  assert.deepEqual(readMath("plotter", doc), {
    version: 1,
    type: "function",
    data: { expressions: ["sin(x)"], mode: "2d", ranges: [-10, 10, -10, 10] },
  });

  // Write multi-expression 3D function record
  await writeMath("plotter", doc, {
    version: 1,
    type: "function",
    data: { expressions: ["x^2 + y^2", "sin(x*y)"], mode: "3d", ranges: [-3, 3, -4, 4] },
  });
  assert.equal(doc.querySelector('[name="mode"]:checked').value, "3d");
  assert.deepEqual(
    doc.querySelectorAll(".expression-row input").map((el) => el.value),
    ["x^2 + y^2", "sin(x*y)"],
  );
  assert.equal(doc.dispatched.at(-1).type, "christopia:plot-update");

  // Write 2-column matrix -> collapses rows to 1 blank input, stores points, resets mode to 2d
  await writeMath("plotter", doc, {
    version: 1,
    type: "matrix",
    data: { text: "0 1\n1 3\n2 5", op: "rref" },
  });
  assert.equal(doc.querySelector('[name="mode"]:checked').value, "2d");
  assert.deepEqual(
    doc.querySelectorAll(".expression-row input").map((el) => el.value),
    [""],
  );
  const reread = readMath("plotter", doc);
  assert.deepEqual(reread.data.expressions, []);
  assert.deepEqual(reread.data.points, [
    [0, 1],
    [1, 3],
    [2, 5],
  ]);
  assert.equal(doc.getElementById("plot").dataset.plotRevision, "2");

  // Empty range input must reject rather than coercing "" to 0
  doc.getElementById("x-min").value = "";
  assert.throws(() => readMath("plotter", doc), /empty/i);
});

test("math-documents reads and writes LaTeX Scratchpad and Notes Scanner documents", async () => {
  // LaTeX
  const rendered = [];
  const latexDoc = makeMockDoc({
    elements: {
      "latex-source": { value: "Euler: $e^{i\\pi}+1=0$" },
      "latex-preview": { textContent: "" },
    },
    defaultView: {
      renderMathInElement(el, opts) {
        rendered.push({ text: el.textContent, opts });
      },
    },
  });
  assert.deepEqual(readMath("latex", latexDoc), {
    version: 1,
    type: "note",
    data: { text: "Euler: $e^{i\\pi}+1=0$" },
  });
  await writeMath("latex", latexDoc, {
    version: 1,
    type: "note",
    data: { text: "$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$" },
  });
  assert.equal(latexDoc.getElementById("latex-preview").textContent, "$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$");
  assert.equal(rendered.length, 1);
  assert.equal(latexDoc.getElementById("latex-source").dispatched.at(-1).type, "input");

  // Scanner: empty -> throws; image -> image record; text -> note record
  const scanDoc = makeMockDoc({
    elements: {
      "scan-text": { value: "" },
      "scan-preview": { hidden: true },
      "scan-image": { src: "" },
      "scan-file": {},
    },
  });
  assert.throws(() => readMath("scanner", scanDoc), /no recognized text or loaded image/i);

  await writeMath("scanner", scanDoc, {
    version: 1,
    type: "image",
    data: { src: VALID_PNG },
  });
  assert.equal(scanDoc.getElementById("scan-preview").hidden, false);
  assert.equal(scanDoc.getElementById("scan-image").src, VALID_PNG);
  assert.deepEqual(readMath("scanner", scanDoc), {
    version: 1,
    type: "image",
    data: { src: VALID_PNG },
  });

  // Writing a note sets scan-text; reading prioritizes recognized text over preview image
  await writeMath("scanner", scanDoc, {
    version: 1,
    type: "note",
    data: { text: "Clean OCR output" },
  });
  assert.deepEqual(readMath("scanner", scanDoc), {
    version: 1,
    type: "note",
    data: { text: "Clean OCR output" },
  });

  // Writing a new image clears stale OCR text
  await writeMath("scanner", scanDoc, {
    version: 1,
    type: "image",
    data: { src: VALID_JPEG },
  });
  assert.equal(scanDoc.getElementById("scan-text").value, "");
  assert.deepEqual(readMath("scanner", scanDoc), {
    version: 1,
    type: "image",
    data: { src: VALID_JPEG },
  });

  // Blob image conversion via canvas when user uploads a local file
  const blobDoc = makeMockDoc({
    elements: {
      "scan-text": { value: "" },
      "scan-preview": { hidden: false },
      "scan-image": { src: "blob:https://example.com/local", complete: true, naturalWidth: 16, naturalHeight: 16 },
    },
  });
  blobDoc.createElement = (tag) => {
    assert.equal(tag, "canvas");
    return {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage() {} }),
      toDataURL: () => VALID_PNG,
    };
  };
  assert.deepEqual(readMath("scanner", blobDoc), {
    version: 1,
    type: "image",
    data: { src: VALID_PNG },
  });

  // Reject unsafe image src in DOM
  const svgDoc = makeMockDoc({
    elements: {
      "scan-text": { value: "" },
      "scan-preview": { hidden: false },
      "scan-image": { src: "data:image/svg+xml;base64,PHN2Zy8+" },
    },
  });
  assert.throws(() => readMath("scanner", svgDoc), /raster data URL/i);
});

test("math-documents validates appIds, document presence, and loading state", async () => {
  assert.deepEqual([...MATH_APPS].sort(), ["latex", "math-lab", "matrix", "plotter", "scanner"]);
  const doc = makeMockDoc();
  assert.throws(() => readMath("journal", doc), /Unsupported math app/i);
  assert.throws(() => readMath("sorting", doc), /Unsupported math app/i);
  assert.throws(() => readMath("matrix", null), /Invalid document/i);
  await assert.rejects(() => writeMath("journal", doc, { version: 1, type: "note", data: { text: "x" } }), /Unsupported math app/i);

  // Loading document waits for DOMContentLoaded in writeMath
  const loadingDoc = makeMockDoc({
    elements: {
      "latex-source": { value: "initial" },
      "latex-preview": { textContent: "" },
    },
    readyState: "loading",
  });
  let settled = false;
  const pending = writeMath("latex", loadingDoc, {
    version: 1,
    type: "note",
    data: { text: "after ready" },
  }).then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert.equal(settled, false);
  loadingDoc.dispatchEvent({ type: "DOMContentLoaded" });
  await pending;
  assert.equal(settled, true);
  assert.equal(loadingDoc.getElementById("latex-source").value, "after ready");
});

test("math-lab and cs-lab experiment validation, 2x2/3x3 matrix Open With, and christopiaLab read/write", async () => {
  // validateRecord accepts math-lab and cs-lab experiments
  const mathExp = {
    version: 1,
    type: "experiment",
    data: {
      appId: "math-lab",
      state: { category: "math", labId: "transform", input: "1 0\n0 1", seed: 0, index: 0 },
    },
  };
  const csExp = {
    version: 1,
    type: "experiment",
    data: {
      appId: "cs-lab",
      state: { category: "cs", labId: "finite-automata", input: "101", seed: 1, index: 0 },
    },
  };
  assert.equal(validateRecord(mathExp), mathExp);
  assert.equal(validateRecord(csExp), csExp);
  assert.deepEqual(destinations(mathExp), ["math-lab"]);
  assert.deepEqual(destinations(csExp), ["cs-lab"]);

  // 2x2 and 3x3 matrices convert parsed values to plain whitespace rows for math-lab transform; plotter retained
  const mat2x2 = { version: 1, type: "matrix", data: { text: "1, 1/2\n-0 3", op: "det" } };
  const toMathLab2 = convertRecord(mat2x2, "math-lab");
  assert.deepEqual(toMathLab2, {
    version: 1,
    type: "experiment",
    data: {
      appId: "math-lab",
      state: {
        category: "math",
        labId: "transform",
        input: "1 0.5\n0 3",
        seed: 0,
        index: 0,
      },
    },
  });
  // Plotter conversion still works on 2x2 matrix
  assert.equal(convertRecord(mat2x2, "plotter").type, "function");

  const mat3x3 = { version: 1, type: "matrix", data: { text: "1,0,0\n0,2,1/4\n0,0,1", op: "rref" } };
  const toMathLab3 = convertRecord(mat3x3, "math-lab");
  assert.equal(toMathLab3.data.state.input, "1 0 0\n0 2 0.25\n0 0 1");
  assert.equal(toMathLab3.data.state.labId, "transform");

  // Non-2x2/3x3 matrices are rejected for math-lab
  assert.throws(
    () => convertRecord({ version: 1, type: "matrix", data: { text: "1 2\n3 4\n5 6", op: "rref" } }, "math-lab"),
    /2×2 or 3×3/,
  );

  // readMath / writeMath for math-lab via window.christopiaLab
  let current = {
    category: "math",
    labId: "chaos",
    input: "lorenz",
    seed: 42,
    index: 3,
  };
  const doc = makeMockDoc({
    defaultView: {
      christopiaLab: {
        readState: () => current,
        writeState: (next) => {
          current = next;
        },
      },
    },
  });
  assert.equal(MATH_APPS.includes("math-lab"), true);
  assert.deepEqual(readMath("math-lab", doc), {
    version: 1,
    type: "experiment",
    data: { appId: "math-lab", state: current },
  });

  // writeMath converts 2x2 matrix directly into math-lab transform
  const applied = await writeMath("math-lab", doc, mat2x2);
  assert.equal(applied.data.state.labId, "transform");
  assert.equal(current.input, "1 0.5\n0 3");
  assert.equal(current.seed, 0);
  assert.equal(current.index, 0);

  // Loading document waits for DOMContentLoaded before writeState
  const writeLog = [];
  const loadingLabDoc = makeMockDoc({
    readyState: "loading",
    defaultView: {
      christopiaLab: {
        writeState: (next) => writeLog.push(next),
      },
    },
  });
  let done = false;
  const pendingWrite = writeMath("math-lab", loadingLabDoc, mathExp).then(() => {
    done = true;
  });
  await Promise.resolve();
  assert.equal(done, false);
  assert.equal(writeLog.length, 0);
  loadingLabDoc.dispatchEvent({ type: "DOMContentLoaded" });
  await pendingWrite;
  assert.equal(done, true);
  assert.equal(writeLog.length, 1);

  // Strict validation rejects invalid states on writeMath and readMath
  for (const badState of [
    null,
    { category: "cs", labId: "transform", input: "1 0\n0 1", seed: 0, index: 0 },
    { category: "math", labId: "bogus", input: "1 0\n0 1", seed: 0, index: 0 },
    { category: "math", labId: "transform", input: 42, seed: 0, index: 0 },
    { category: "math", labId: "transform", input: "1\u00002", seed: 0, index: 0 },
    { category: "math", labId: "transform", input: "1 0\n0 1", seed: 1.5, index: 0 },
    { category: "math", labId: "transform", input: "1 0\n0 1", seed: 0, index: -1 },
    { category: "math", labId: "transform", input: "1 0\n0 1", seed: 0, index: 0.5 },
    { category: "math", labId: "transform", input: "1 0\n0 1", seed: 0, index: 0, extra: true },
  ]) {
    await assert.rejects(
      () =>
        writeMath("math-lab", doc, {
          version: 1,
          type: "experiment",
          data: { appId: "math-lab", state: badState },
        }),
      Error,
    );
  }
});
