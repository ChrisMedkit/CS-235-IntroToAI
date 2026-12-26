import { test } from "node:test";
import assert from "node:assert/strict";
import { gridSearch } from "../apps/computer-science/cs-lib.js";
import { readCS, writeCS, validateCSRecord, validateCSState } from "../apps/computer-science/cs-documents.js";
import { exampleGraph, compareRuns, previewGraphCopy } from "../apps/assistant/assistant-graphs.js";

function makeGraphsDoc() {
  const makeEl = (tagName, id = "") => {
    const classes = new Set();
    const el = {
      tagName: tagName.toUpperCase(),
      id,
      value: "",
      checked: false,
      textContent: "",
      dataset: {},
      style: { setProperty() {} },
      children: [],
      tabIndex: -1,
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        contains: (name) => classes.has(name),
      },
      get className() {
        return [...classes].join(" ");
      },
      set className(val) {
        classes.clear();
        for (const cls of String(val).split(/\s+/).filter(Boolean)) classes.add(cls);
      },
      setAttribute() {},
      replaceChildren(...nodes) {
        el.children = nodes;
      },
      querySelectorAll(sel) {
        if (sel === ".visited, .path") {
          return el.children.filter((c) => c.classList.contains("visited") || c.classList.contains("path"));
        }
        return [];
      },
    };
    return el;
  };

  const radios = ["wall", "weight", "start", "end", "erase"].map((value) => {
    const r = makeEl("input");
    r.name = "tool";
    r.value = value;
    r.checked = value === "wall";
    return r;
  });

  const ids = new Map([
    ["graph-algorithm", makeEl("select", "graph-algorithm")],
    ["graph-speed", makeEl("input", "graph-speed")],
    ["graph-grid", makeEl("div", "graph-grid")],
    ["graph-status", makeEl("p", "graph-status")],
  ]);
  ids.get("graph-algorithm").value = "bfs";
  ids.get("graph-speed").value = "60";

  return {
    readyState: "complete",
    defaultView: {},
    getElementById: (id) => ids.get(id) ?? null,
    querySelector: (sel) => (sel === '[name="tool"]:checked' ? radios.find((r) => r.checked) ?? null : null),
    querySelectorAll: (sel) => (sel === '[name="tool"]' ? radios : []),
    createElement: (tag) => makeEl(tag),
  };
}

test("gridSearch supports optional manhattan (default), euclidean, and zero heuristics", () => {
  const grid = [
    [1, 1, 1, 1, 1],
    [1, 5, 5, 5, 1],
    [1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1],
  ];
  const start = [0, 0];
  const end = [3, 4];

  const aDefault = gridSearch(grid, start, end, "astar");
  const aManhattan = gridSearch(grid, start, end, "astar", "manhattan");
  const aEuclidean = gridSearch(grid, start, end, "astar", "euclidean");
  const aZero = gridSearch(grid, start, end, "astar", "zero");
  const dijkstra = gridSearch(grid, start, end, "dijkstra");

  assert.deepEqual(aManhattan, aDefault);
  assert.deepEqual(aZero, dijkstra);
  assert.equal(aEuclidean.cost, dijkstra.cost);
  assert.equal(aManhattan.cost, dijkstra.cost);
  assert.throws(() => gridSearch(grid, start, end, "astar", "chebyshev"), RangeError);
});

test("cs-documents validates, reads, and writes graph heuristic while preserving defaults", async () => {
  const defaultState = validateCSState("graphs", {
    algorithm: "astar",
    grid: [
      [1, 1, 1],
      [1, 5, 1],
      [1, 1, 1],
    ],
    start: [0, 0],
    end: [2, 2],
  });
  assert.equal(defaultState.heuristic, "manhattan");

  const doc = makeGraphsDoc();
  const base = exampleGraph();
  const { record: euclideanCopy } = previewGraphCopy(base, "euclidean");

  await writeCS("graphs", doc, euclideanCopy);
  const readBack = readCS("graphs", doc);
  assert.equal(readBack.data.state.algorithm, "astar");
  assert.equal(readBack.data.state.heuristic, "euclidean");

  // Opening with shown > 0 executes gridSearch with the intended heuristic.
  const fullRun = gridSearch(
    euclideanCopy.data.state.grid,
    euclideanCopy.data.state.start,
    euclideanCopy.data.state.end,
    "astar",
    "euclidean",
  );
  const withShown = structuredClone(euclideanCopy);
  withShown.data.state.shown = fullRun.visited.length + fullRun.path.length;
  await writeCS("graphs", doc, withShown);
  const visitedCells = doc
    .getElementById("graph-grid")
    .children.filter((c) => c.classList.contains("visited"));
  assert.equal(visitedCells.length, fullRun.visited.length);
});

test("exampleGraph returns fresh valid graphs experiment records", () => {
  const a = exampleGraph();
  const b = exampleGraph();
  assert.deepEqual(a, b);
  assert.notEqual(a, b);
  assert.notEqual(a.data.state.grid, b.data.state.grid);

  const validated = validateCSRecord("graphs", a);
  assert.equal(validated.data.appId, "graphs");
  assert.equal(validated.data.state.algorithm, "astar");
  assert.equal(validated.data.state.heuristic, "manhattan");
});

test("compareRuns returns actual Dijkstra and A* traces and summary on known examples", () => {
  const record = exampleGraph();
  const result = compareRuns(record);

  const expectedDijkstra = gridSearch(
    record.data.state.grid,
    record.data.state.start,
    record.data.state.end,
    "dijkstra",
  );
  const expectedAstar = gridSearch(
    record.data.state.grid,
    record.data.state.start,
    record.data.state.end,
    "astar",
    "manhattan",
  );

  assert.deepEqual(result.dijkstra, expectedDijkstra);
  assert.deepEqual(result.astar, expectedAstar);
  assert.equal(result.dijkstra.cost, result.astar.cost);
  assert.ok(result.astar.visited.length <= result.dijkstra.visited.length);
  assert.equal(typeof result.summary, "string");
  assert.ok(result.summary.includes("Dijkstra"));
  assert.ok(result.summary.includes("A* (manhattan)"));

  // Unreachable grid example
  const blocked = validateCSRecord("graphs", {
    version: 1,
    type: "experiment",
    data: {
      appId: "graphs",
      state: {
        algorithm: "astar",
        heuristic: "zero",
        grid: [
          [1, 0, 1],
          [0, 0, 1],
          [1, 1, 1],
        ],
        start: [0, 0],
        end: [2, 2],
      },
    },
  });
  const blockedComparison = compareRuns(blocked);
  assert.deepEqual(blockedComparison.dijkstra.path, []);
  assert.deepEqual(blockedComparison.astar.path, []);
  assert.equal(blockedComparison.dijkstra.cost, 0);
  assert.equal(blockedComparison.astar.cost, 0);
  assert.ok(blockedComparison.summary.includes("unreachable"));
});

test("previewGraphCopy returns a deep independent copy with intended heuristic and leaves original unchanged", () => {
  const original = exampleGraph();
  original.data.state.algorithm = "dijkstra";
  original.data.state.shown = 3;
  const originalSnapshot = structuredClone(original);

  const { record: copied, summary } = previewGraphCopy(original, "zero");
  assert.deepEqual(original, originalSnapshot);
  assert.equal(typeof summary, "string");
  assert.ok(summary.includes("zero"));

  assert.equal(copied.data.state.algorithm, "astar");
  assert.equal(copied.data.state.heuristic, "zero");
  assert.equal(copied.data.state.shown, 0);

  // Deep independence: mutating copied arrays does not affect original.
  copied.data.state.grid[0][0] = 0;
  copied.data.state.start[0] = 0;
  copied.data.state.end[0] = 0;
  assert.deepEqual(original, originalSnapshot);

  // Compare runs on the zero-heuristic copy matches Dijkstra exactly.
  const zeroComparison = compareRuns(copied);
  assert.deepEqual(zeroComparison.astar, zeroComparison.dijkstra);
});

test("compareRuns and previewGraphCopy reject malformed records and invalid heuristics", () => {
  const valid = exampleGraph();
  assert.throws(() => previewGraphCopy(valid, "chebyshev"), RangeError);
  assert.throws(() => previewGraphCopy(valid, undefined), RangeError);
  assert.throws(() => previewGraphCopy(valid, null), RangeError);

  const malformed = [
    null,
    undefined,
    42,
    "graphs",
    [],
    { version: 2, type: "experiment", data: valid.data },
    { version: 1, type: "note", data: valid.data },
    { version: 1, type: "experiment", data: { appId: "sorting", state: valid.data.state } },
    JSON.parse('{"version":1,"type":"experiment","data":{"appId":"graphs","state":{"algorithm":"astar","grid":[[1,1],[1,1]],"start":[0,0],"end":[1,1]},"__proto__":{"polluted":true}}}'),
    {
      version: 1,
      type: "experiment",
      data: {
        appId: "graphs",
        state: {
          algorithm: "astar",
          heuristic: "bad",
          grid: [
            [1, 1],
            [1, 1],
          ],
          start: [0, 0],
          end: [1, 1],
        },
      },
    },
    {
      version: 1,
      type: "experiment",
      data: {
        appId: "graphs",
        state: {
          algorithm: "astar",
          grid: [
            [0, 1],
            [1, 1],
          ],
          start: [0, 0],
          end: [1, 1],
        },
      },
    },
    {
      version: 1,
      type: "experiment",
      data: {
        appId: "graphs",
        state: {
          algorithm: "astar",
          grid: [
            [1, 1],
            [1, 1],
          ],
          start: [0, 0],
          end: [0, 0],
        },
      },
    },
    {
      version: 1,
      type: "experiment",
      data: {
        appId: "graphs",
        state: {
          algorithm: "astar",
          grid: [
            [1, 1],
            [1, 1],
          ],
          start: [0, 0],
          end: [1, 1],
          shown: 999,
        },
      },
    },
  ];

  for (const bad of malformed) {
    assert.throws(() => compareRuns(bad));
    assert.throws(() => previewGraphCopy(bad, "euclidean"));
  }
});
