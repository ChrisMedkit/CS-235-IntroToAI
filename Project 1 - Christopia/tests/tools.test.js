import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { TOOLS, PLANNED_SERVICES, toolsFor, createInstance } from "../shared/contracts/tools.js";
import { readCS, writeCS } from "../apps/computer-science/cs-documents.js";
import { getBundleCoverage } from "../scripts/build-bundles.mjs";

const site = new URL("../", import.meta.url);

function checkCatalog(entries) {
  const ids = new Set();
  for (const entry of entries) {
    assert.match(entry.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(!ids.has(entry.id), `Duplicate ID: ${entry.id}`);
    ids.add(entry.id);
    if (entry.status === "planned") {
      assert.ok(!entry.href && !entry.lifecycle);
      continue;
    }
    assert.match(entry.href, /^(math|cs|social)\/[\w-]+\.html$/);
    for (const key of ["href", "preview", "icon"]) {
      assert.ok(existsSync(new URL(entry[key], site)), `${entry.id}: missing ${key} ${entry[key]}`);
    }
  }
}

function makeMockElement(tagName, props = {}) {
  const listeners = new Map();
  const el = {
    tagName: tagName.toUpperCase(),
    children: [],
    classList: { contains: () => false },
    dataset: {},
    style: {},
    hidden: false,
    textContent: "",
    value: "",
    checked: false,
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
      opts?.signal?.addEventListener?.("abort", () => {
        const cur = listeners.get(type) ?? [];
        listeners.set(
          type,
          cur.filter((item) => item !== fn),
        );
      });
    },
    dispatchEvent(ev) {
      for (const fn of [...(listeners.get(ev.type) ?? [])]) fn(ev);
      return true;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      this.children = [...nodes];
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    focus() {},
    ...props,
  };
  return el;
}

function makeMockEnvironment(elements, selectors = {}) {
  const winListeners = new Map();
  const win = {
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
      opts?.signal?.addEventListener?.("abort", () => {
        const cur = winListeners.get(type) ?? [];
        winListeners.set(
          type,
          cur.filter((item) => item !== fn),
        );
      });
    },
    listenerCount(type) {
      return (winListeners.get(type) ?? []).length;
    },
  };
  const doc = {
    readyState: "complete",
    defaultView: win,
    documentElement: {
      dataset: {},
      classList: { contains: () => true },
    },
    getElementById: (id) => elements[id] ?? null,
    querySelector: (sel) => selectors[sel] ?? null,
    querySelectorAll: (sel) => {
      const hit = selectors[sel];
      return typeof hit === "function" ? hit() : (hit ?? []);
    },
    createElement: (tag) => makeMockElement(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
    addEventListener() {},
  };
  return { doc, win };
}

test("each catalog ID is unique and every launch URL, preview and icon exists", () => {
  checkCatalog([...TOOLS, ...PLANNED_SERVICES]);
  assert.equal(TOOLS.length, 15);
  assert.deepEqual(toolsFor(), [...toolsFor("math"), ...toolsFor("cs"), ...toolsFor("social")]);
  assert.deepEqual(toolsFor("home"), []);
  for (const service of PLANNED_SERVICES) {
    assert.throws(() => createInstance(service.id), /Unknown app/);
  }
  const mathLab = TOOLS.find((t) => t.id === "math-lab");
  assert.equal(mathLab?.href, "math/lab.html");
  assert.equal(mathLab?.category, "math");
  const csLab = TOOLS.find((t) => t.id === "cs-lab");
  assert.equal(csLab?.href, "cs/lab.html");
  assert.equal(csLab?.category, "cs");
});

test("the catalog checks catch collisions with services and missing assets", () => {
  const app = TOOLS[0];
  assert.throws(() => checkCatalog([app, { ...PLANNED_SERVICES[0], id: app.id }]), /Duplicate ID/);
  for (const key of ["href", "preview", "icon"]) {
    const path = key === "href" ? "math/missing.html" : "assets/images/missing.svg";
    assert.throws(() => checkCatalog([{ ...app, [key]: path }]), new RegExp(`missing ${key}`));
  }
});

test("tools declare their file associations, size bounds, lifetime and instance policy", () => {
  for (const { id, category, size, fileTypes, lifecycle, instancePolicy } of TOOLS) {
    assert.ok(Array.isArray(fileTypes));
    assert.ok(0 < size.minWidth && size.minWidth <= size.width && size.width <= size.maxWidth);
    assert.ok(0 < size.minHeight && size.minHeight <= size.height && size.height <= size.maxHeight);
    assert.equal(instancePolicy, category === "social" ? "single" : "multiple");
    assert.equal(lifecycle.launch, "window");
    assert.equal(lifecycle.suspend, "hide");
    assert.equal(lifecycle.resume, "show");
    assert.equal(lifecycle.close, "remove");
    assert.match(lifecycle.save, /^(none|export|local|vault)$/);
    if (id === "journal") assert.equal(lifecycle.save, "vault");
  }
});

test("instance IDs distinguish independent documents and reserve one journal per desktop", () => {
  const first = createInstance("matrix");
  const second = createInstance("matrix");
  assert.notEqual(first.instanceId, second.instanceId);
  assert.notEqual(first.title, second.title);
  assert.equal(first.tool, second.tool);
  assert.notEqual(createInstance("plotter").instanceId, first.instanceId);
  assert.equal(createInstance("journal").instanceId, createInstance("journal").instanceId);
});

test("static galleries and desktop folders retain direct links without the shell", () => {
  for (const [page, tools] of [
    ["home.html", TOOLS],
    ["social/index.html", toolsFor("social")],
    ["tools.html", [...toolsFor("math"), ...toolsFor("cs")]],
  ]) {
    const url = new URL(page, site);
    const html = readFileSync(url, "utf8");
    const links = [...html.matchAll(/<a\s+href="([^"]+)"/g)].map((m) => new URL(m[1], url).href);
    for (const tool of tools) {
      assert.ok(links.includes(new URL(tool.href, site).href), `${page} needs ${tool.href}`);
    }
  }
});

test("all 15 live tool pages include embedded runtime and embedded styles while keeping standalone chrome", () => {
  const coverage = getBundleCoverage();
  for (const tool of TOOLS) {
    const html = readFileSync(new URL(tool.href, site), "utf8");
    const pageMeta = coverage.pages[tool.href];
    assert.ok(pageMeta, `${tool.href}: missing bundle coverage metadata`);
    assert.equal(pageMeta.embedded, true, `${tool.href}: must use an embedded page bundle`);

    const expectedCssHref = `../${pageMeta.cssBundle}`;
    const expectedJsSrc = `../${pageMeta.jsBundle}`;
    const cssMatch = html.match(
      new RegExp(`<link\\b[^>]*\\brel=["']stylesheet["'][^>]*\\bhref=["']${expectedCssHref.replace(/\./g, "\\.")}["']`, "i"),
    );
    const jsMatch = html.match(
      new RegExp(`<script\\b[^>]*\\btype=["']module["'][^>]*\\bsrc=["']${expectedJsSrc.replace(/\./g, "\\.")}["']`, "i"),
    );
    assert.ok(cssMatch, `${tool.href}: missing bundled stylesheet ${expectedCssHref}`);
    assert.ok(jsMatch, `${tool.href}: missing bundled page script ${expectedJsSrc}`);
    assert.ok(cssMatch.index < jsMatch.index, `${tool.href}: bundled stylesheet must precede module script`);

    const styleIdx = pageMeta.styleSources.indexOf("shared/styles/style.css");
    const embeddedCssIdx = pageMeta.styleSources.indexOf("shared/styles/embedded.css");
    assert.ok(styleIdx !== -1, `${tool.href}: styleSources missing shared/styles/style.css`);
    assert.ok(embeddedCssIdx !== -1, `${tool.href}: styleSources missing shared/styles/embedded.css`);
    assert.ok(styleIdx < embeddedCssIdx, `${tool.href}: embedded.css must load after style.css`);

    const jsBundleHead = readFileSync(new URL(pageMeta.jsBundle, site), "utf8").split("\n", 4).join("\n");
    assert.match(jsBundleHead, /classList\.add\(["']embedded["']\)/, `${tool.href}: embedded runtime must sit at top of ${pageMeta.jsBundle}`);
    assert.match(html, /class="site-header"/, `${tool.href}: missing standalone header`);
    assert.match(html, /class="site-footer"/, `${tool.href}: missing standalone footer`);
    assert.match(html, /\.\.\/tools\.html/, `${tool.href}: missing direct link to tools.html`);
  }
});

test("Big-O registers CS state hooks, redraws on resume, and cleans up on close", async () => {
  const boxes = ["1", "log n", "n", "n^2"].map((value) =>
    makeMockElement("input", { value, checked: value !== "n^2" }),
  );
  const tbody = makeMockElement("tbody");
  const benchBtn = makeMockElement("button");
  const elements = {
    "bigo-classes": makeMockElement("fieldset", {
      querySelectorAll: (sel) => (sel === "input:checked" ? boxes.filter((b) => b.checked) : boxes),
    }),
    "bigo-n": makeMockElement("input", { value: "50" }),
    "bigo-n-out": makeMockElement("output", { value: "50" }),
    "bigo-log": makeMockElement("input", { checked: true }),
    "bench-algorithm": makeMockElement("select", { value: "linear" }),
    "bench-sizes": makeMockElement("input", { value: "1000, 2000" }),
    "bench-form": makeMockElement("form", { querySelector: () => benchBtn }),
    "bench-status": makeMockElement("p"),
    "bench-table": makeMockElement("table", { tBodies: [tbody] }),
    "bench-fit": makeMockElement("p"),
    "bench-plot-heading": makeMockElement("h2", { hidden: true }),
    "bench-plot": makeMockElement("div", { hidden: true, data: [{ x: [1] }] }),
    "bigo-plot": makeMockElement("div", { data: [{ x: [1] }] }),
  };
  const { doc, win } = makeMockEnvironment(elements);

  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    Plotly: globalThis.Plotly,
    getComputedStyle: globalThis.getComputedStyle,
  };
  const reactCalls = [];
  const resizeCalls = [];
  globalThis.document = doc;
  globalThis.window = win;
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });
  globalThis.Plotly = {
    react: (id, traces) => reactCalls.push({ id, count: traces.length }),
    Plots: { resize: (el) => resizeCalls.push(el) },
  };

  try {
    await import(`../apps/computer-science/bigo.js?test=${Date.now()}`);
    assert.equal(typeof win.christopiaSuspend, "function");
    assert.equal(typeof win.christopiaResume, "function");
    assert.equal(typeof win.christopiaClose, "function");
    assert.equal(reactCalls.at(-1).id, "bigo-plot");

    await writeCS("bigo", doc, {
      version: 1,
      type: "experiment",
      data: {
        appId: "bigo",
        state: {
          classes: ["n", "n^2"],
          nMax: 250,
          logScale: false,
          benchAlgorithm: "merge",
          benchSizes: "1000, 10000, 100000",
          benchmark: {
            algorithm: "merge",
            sizes: [1000, 10000, 100000],
            times: [0.2, 2.5, 31],
          },
        },
      },
    });

    const snapshot = readCS("bigo", doc);
    assert.deepEqual(snapshot.data.state.classes, ["n", "n^2"]);
    assert.equal(snapshot.data.state.nMax, 250);
    assert.equal(snapshot.data.state.logScale, false);
    assert.equal(snapshot.data.state.benchmark.algorithm, "merge");
    assert.equal(tbody.children.length, 3);

    const reactBefore = reactCalls.length;
    win.christopiaSuspend();
    win.christopiaResume();
    assert.ok(reactCalls.length > reactBefore, "resume must redraw Plotly charts");
    assert.ok(resizeCalls.length >= 1, "resume must resize visible Plotly charts");

    win.christopiaClose();
    assert.equal(win.listenerCount("pagehide"), 0);
    assert.throws(() => readCS("bigo", doc), /closed/i);
  } finally {
    globalThis.document = prev.document;
    globalThis.window = prev.window;
    globalThis.Plotly = prev.Plotly;
    globalThis.getComputedStyle = prev.getComputedStyle;
  }
});

test("Regex registers CS state hooks, cancels jobs, and terminates workers on close", async () => {
  const workers = [];
  class MockWorker {
    constructor() {
      this.terminated = false;
      this.posted = [];
      workers.push(this);
    }
    postMessage(msg) {
      this.posted.push(msg);
    }
    terminate() {
      this.terminated = true;
    }
  }

  const tbody = makeMockElement("tbody");
  const elements = {
    "regex-pattern": makeMockElement("input", { value: "\\d+" }),
    "regex-flags": makeMockElement("input", { value: "g" }),
    "regex-preset": makeMockElement("select", { value: "" }),
    "regex-text": makeMockElement("textarea", { value: "a1 b2" }),
    "regex-replace": makeMockElement("input", { value: "[$&]" }),
    "regex-error": makeMockElement("p"),
    "regex-status": makeMockElement("p"),
    "regex-match-bar": makeMockElement("div", { hidden: true }),
    "regex-cancel": makeMockElement("button", { hidden: true }),
    "regex-explain": makeMockElement("ol"),
    "regex-count": makeMockElement("span"),
    "regex-highlight": makeMockElement("div"),
    "regex-matches": makeMockElement("table", { tBodies: [tbody] }),
    "regex-replaced": makeMockElement("pre"),
    "regex-copy": makeMockElement("button", { textContent: "Copy as JavaScript" }),
  };
  const palette = makeMockElement("div");
  const { doc, win } = makeMockEnvironment(elements, { ".token-palette": palette });

  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    Worker: globalThis.Worker,
  };
  globalThis.document = doc;
  globalThis.window = win;
  globalThis.Worker = MockWorker;

  try {
    await import(`../apps/computer-science/regex.js?test=${Date.now()}`);
    assert.equal(workers.length, 1);
    assert.equal(workers[0].posted.length, 1);
    assert.equal(elements["regex-cancel"].hidden, false);

    // Cancel via button click while worker job is in flight.
    elements["regex-cancel"].dispatchEvent({ type: "click" });
    assert.equal(workers[0].terminated, true, "cancelling must terminate busy worker");
    assert.equal(workers.length, 2, "cancelling spawns a clean replacement worker");
    assert.match(elements["regex-error"].textContent, /cancel/i);
    assert.equal(elements["regex-cancel"].hidden, true);

    await writeCS("regex", doc, {
      version: 1,
      type: "experiment",
      data: {
        appId: "regex",
        state: {
          pattern: "[a-z]+",
          flags: "gi",
          preset: "",
          text: "Hello World",
          replacement: "<$&>",
        },
      },
    });
    const snapshot = readCS("regex", doc);
    assert.deepEqual(snapshot.data.state, {
      pattern: "[a-z]+",
      flags: "gi",
      preset: "",
      text: "Hello World",
      replacement: "<$&>",
    });
    assert.equal(workers[1].posted.at(-1).pattern, "[a-z]+");

    // Suspend stops in-flight worker; resume restarts worker and re-runs interrupted match.
    win.christopiaSuspend();
    assert.equal(workers[1].terminated, true);
    win.christopiaResume();
    assert.equal(workers.length, 3);
    assert.equal(workers[2].posted.at(-1).pattern, "[a-z]+");

    // Close terminates all workers without restarting and detaches listeners.
    win.christopiaClose();
    assert.equal(workers.every((w) => w.terminated), true);
    assert.equal(workers.length, 3);
    assert.equal(win.listenerCount("pagehide"), 0);
    assert.throws(() => readCS("regex", doc), /closed/i);
  } finally {
    globalThis.document = prev.document;
    globalThis.window = prev.window;
    globalThis.Worker = prev.Worker;
  }
});

test("tools.html includes Math Lab and CS Lab launchers and updated counts", () => {
  const html = readFileSync(new URL("tools.html", site), "utf8");
  assert.match(html, /href="math\/lab\.html"/);
  assert.match(html, /src="assets\/images\/icons\/math-lab\.svg"/);
  assert.match(html, /data-count="math">5 objects</);
  assert.match(html, /href="cs\/lab\.html"/);
  assert.match(html, /src="assets\/images\/icons\/cs-lab\.svg"/);
  assert.match(html, /data-count="cs">6 objects</);
});

test("CS Lab reads and writes state via window.christopiaLab with strict validation and ready wait", async () => {
  let state = {
    category: "cs",
    labId: "finite-automata",
    input: "1010",
    seed: 7,
    index: 2,
  };
  const writeCalls = [];
  const doc = {
    readyState: "complete",
    defaultView: {
      christopiaLab: {
        readState: () => state,
        writeState: (next) => {
          state = next;
          writeCalls.push(next);
        },
      },
    },
    getElementById: () => null,
    querySelector: () => null,
  };

  const snap = readCS("cs-lab", doc);
  assert.deepEqual(snap, {
    version: 1,
    type: "experiment",
    data: {
      appId: "cs-lab",
      state: {
        category: "cs",
        labId: "finite-automata",
        input: "1010",
        seed: 7,
        index: 2,
      },
    },
  });

  // Ensure readyState === "loading" waits for DOMContentLoaded before calling writeState
  const listeners = new Map();
  const loadingDoc = {
    readyState: "loading",
    defaultView: {
      christopiaLab: {
        writeState: (next) => {
          writeCalls.push({ fromLoading: true, next });
        },
      },
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    getElementById: () => null,
    querySelector: () => null,
  };

  let settled = false;
  const pending = writeCS("cs-lab", loadingDoc, {
    version: 1,
    type: "experiment",
    data: {
      appId: "cs-lab",
      state: {
        category: "cs",
        labId: "turing-machine",
        input: "1011",
        seed: -3,
        index: 0,
      },
    },
  }).then((res) => {
    settled = true;
    return res;
  });

  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(writeCalls.length, 0);

  loadingDoc.readyState = "complete";
  listeners.get("DOMContentLoaded")();
  const written = await pending;
  assert.equal(settled, true);
  assert.equal(writeCalls.length, 1);
  assert.equal(written.data.state.labId, "turing-machine");

  // Strict validation rejects malformed states
  for (const badState of [
    null,
    { category: "math", labId: "finite-automata", input: "10", seed: 0, index: 0 },
    { category: "cs", labId: "unknown-lab", input: "10", seed: 0, index: 0 },
    { category: "cs", labId: "finite-automata", input: 123, seed: 0, index: 0 },
    { category: "cs", labId: "finite-automata", input: "10", seed: 1.5, index: 0 },
    { category: "cs", labId: "finite-automata", input: "10", seed: 0, index: -1 },
    { category: "cs", labId: "finite-automata", input: "10", seed: 0, index: 1.2 },
    { category: "cs", labId: "finite-automata", input: "10", seed: 0, index: 0, extra: 1 },
  ]) {
    await assert.rejects(
      () =>
        writeCS("cs-lab", doc, {
          version: 1,
          type: "experiment",
          data: { appId: "cs-lab", state: badState },
        }),
      Error,
    );
  }

  // Missing bridge throws
  assert.throws(
    () => readCS("cs-lab", { readyState: "complete", defaultView: {}, getElementById: () => null }),
    /christopiaLab/,
  );
});
