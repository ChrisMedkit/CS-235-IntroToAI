import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DRIVE_DB_NAME, create, get, list, update } from "../core/storage/drive-store.js";
import { readCS } from "../apps/computer-science/cs-documents.js";
import { exampleGraph } from "../apps/assistant/assistant-graphs.js";
import { initAssistantActions } from "../apps/assistant/assistant-actions.js";

// --- Minimal IndexedDB fake (mirrors tests/assistant-core.test.js) ---
function cloneValue(val) {
  return val === undefined ? undefined : structuredClone(val);
}

function makeDomStringList(namesIterable) {
  const arr = Array.from(namesIterable);
  return {
    get length() {
      return arr.length;
    },
    contains: (name) => arr.includes(name),
    item: (i) => arr[i] ?? null,
    [Symbol.iterator]: () => arr[Symbol.iterator](),
  };
}

function makeFakeIndexedDB() {
  const databases = new Map();

  function getOrCreateDbState(name) {
    let state = databases.get(name);
    if (!state) {
      state = {
        version: 0,
        stores: new Map(),
        openConnections: new Set(),
        writeChain: Promise.resolve(),
      };
      databases.set(name, state);
    }
    return state;
  }

  function snapshotStores(stores) {
    const snap = new Map();
    for (const [name, store] of stores) {
      const data = new Map();
      for (const [k, v] of store.data) data.set(k, cloneValue(v));
      const indexes = new Map();
      for (const [idxName, idx] of store.indexes) indexes.set(idxName, { ...idx });
      snap.set(name, { keyPath: store.keyPath, indexes, data });
    }
    return snap;
  }

  function createDatabaseHandle(state, allowSchemaChanges, workingStores) {
    const activeStores = workingStores ?? state.stores;
    const handle = {
      name: DRIVE_DB_NAME,
      get version() {
        return state.version;
      },
      get objectStoreNames() {
        return makeDomStringList(activeStores.keys());
      },
      closed: false,
      onversionchange: null,
      onclose: null,
      close() {
        if (handle.closed) return;
        handle.closed = true;
        state.openConnections.delete(handle);
        queueMicrotask(() => handle.onclose?.({ target: handle }));
      },
      createObjectStore(name, { keyPath }) {
        if (!allowSchemaChanges) {
          throw new DOMException("Not in versionchange transaction", "InvalidStateError");
        }
        const store = { keyPath, indexes: new Map(), data: new Map() };
        activeStores.set(name, store);
        return makeObjectStoreHandle(store, allowSchemaChanges);
      },
      transaction(storeNames, mode = "readonly") {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        const txWorking = mode === "readwrite" ? snapshotStores(state.stores) : state.stores;
        const tx = {
          mode,
          error: null,
          aborted: false,
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore(name) {
            if (!names.includes(name)) {
              throw new DOMException(`Store ${name} not in transaction scope`, "NotFoundError");
            }
            const store = txWorking.get(name);
            if (!store) throw new DOMException(`Missing store ${name}`, "NotFoundError");
            return makeObjectStoreHandle(store, false, tx);
          },
          abort() {
            if (tx.aborted) return;
            tx.aborted = true;
            queueMicrotask(() => tx.onabort?.({ target: tx }));
          },
        };

        const run = async () => {
          await new Promise((r) => queueMicrotask(r));
          if (tx.aborted) return;
          if (mode === "readwrite") {
            state.stores = txWorking;
          }
          tx.oncomplete?.({ target: tx });
        };

        if (mode === "readwrite") {
          state.writeChain = state.writeChain.then(run, run);
        } else {
          void run();
        }
        return tx;
      },
    };

    function makeObjectStoreHandle(store, isUpgrade, tx = null) {
      return {
        get indexNames() {
          return makeDomStringList(store.indexes.keys());
        },
        createIndex(name, keyPath, opts = {}) {
          if (!isUpgrade) throw new DOMException("Not in upgrade", "InvalidStateError");
          store.indexes.set(name, { keyPath, unique: Boolean(opts.unique) });
          return { name, keyPath };
        },
        get(key) {
          const req = { result: undefined, error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => {
            req.result = cloneValue(store.data.get(key));
            req.onsuccess?.({ target: req });
          });
          return req;
        },
        getAll() {
          const req = { result: undefined, error: null, onsuccess: null, onerror: null };
          queueMicrotask(() => {
            req.result = Array.from(store.data.values(), cloneValue);
            req.onsuccess?.({ target: req });
          });
          return req;
        },
        put(value) {
          if (tx?.aborted) throw new DOMException("Transaction aborted", "TransactionInactiveError");
          const req = { result: undefined, error: null, onsuccess: null, onerror: null };
          const cloned = cloneValue(value);
          const key = cloned[store.keyPath];
          store.data.set(key, cloned);
          queueMicrotask(() => {
            req.result = key;
            req.onsuccess?.({ target: req });
          });
          return req;
        },
      };
    }

    return handle;
  }

  return {
    open(name, version) {
      const req = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        const state = getOrCreateDbState(name);
        const oldVersion = state.version;
        const targetVersion = version ?? (oldVersion || 1);
        if (targetVersion > oldVersion) {
          const workingStores = snapshotStores(state.stores);
          state.version = targetVersion;
          const db = createDatabaseHandle(state, true, workingStores);
          req.result = db;
          req.onupgradeneeded?.({
            target: req,
            oldVersion,
            newVersion: targetVersion,
          });
          state.stores = workingStores;
          const finishHandle = createDatabaseHandle(state, false);
          state.openConnections.add(finishHandle);
          req.result = finishHandle;
          req.onsuccess?.({ target: req });
        } else {
          const db = createDatabaseHandle(state, false);
          state.openConnections.add(db);
          req.result = db;
          req.onsuccess?.({ target: req });
        }
      });
      return req;
    },
  };
}

// --- Minimal fake DOM + Graphs iframe Document ---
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
          return el.children.filter(
            (c) => c.classList.contains("visited") || c.classList.contains("path"),
          );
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
    querySelector: (sel) =>
      sel === '[name="tool"]:checked' ? (radios.find((r) => r.checked) ?? null) : null,
    querySelectorAll: (sel) => (sel === '[name="tool"]' ? radios : []),
    createElement: (tag) => makeEl(tag),
  };
}

function makeFakeDOM() {
  const doc = {
    createElement(tag) {
      return createNode(tag, doc);
    },
  };

  function createNode(tagName, ownerDocument) {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const children = [];

    const node = {
      tagName: tagName.toUpperCase(),
      ownerDocument,
      parentNode: null,
      children,
      dataset: {},
      hidden: false,
      disabled: false,
      type: "",
      value: "",
      placeholder: "",
      title: "",
      _src: "",
      _textContent: "",
      contentDocument: tagName.toLowerCase() === "iframe" ? makeGraphsDoc() : null,
      get src() {
        return node._src;
      },
      set src(val) {
        node._src = val;
        if (node.tagName === "IFRAME" && val) {
          queueMicrotask(() => {
            node.dispatchEvent({ type: "load", target: node });
          });
        }
      },
      get textContent() {
        if (children.length === 0) return node._textContent;
        return children.map((c) => c.textContent).join("");
      },
      set textContent(val) {
        children.length = 0;
        node._textContent = String(val ?? "");
      },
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
      setAttribute(name, val) {
        attrs.set(name, String(val));
      },
      getAttribute(name) {
        return attrs.get(name) ?? null;
      },
      appendChild(child) {
        child.parentNode = node;
        children.push(child);
        if (node.tagName === "SELECT" && children.length === 1 && !node.value) {
          node.value = child.value;
        }
        return child;
      },
      append(...nodes) {
        for (const n of nodes) node.appendChild(n);
      },
      replaceChildren(...nodes) {
        children.length = 0;
        for (const n of nodes) node.appendChild(n);
      },
      addEventListener(type, fn, opts) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push({ fn, once: Boolean(opts?.once) });
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        listeners.set(
          type,
          list.filter((entry) => entry.fn !== fn),
        );
      },
      dispatchEvent(event) {
        event.target ??= node;
        let current = node;
        while (current) {
          const list = [...(current._listeners?.get(event.type) ?? [])];
          for (const entry of list) {
            if (entry.once) current.removeEventListener(event.type, entry.fn);
            entry.fn.call(current, event);
          }
          current = current.parentNode;
        }
      },
      _listeners: listeners,
      matches(selector) {
        if (selector === "button[data-action]") {
          return node.tagName === "BUTTON" && typeof node.dataset.action === "string";
        }
        return false;
      },
      closest(selector) {
        let cur = node;
        while (cur) {
          if (cur.matches(selector)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(selector) {
        return node.querySelectorAll(selector)[0] ?? null;
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = (cur) => {
          for (const child of cur.children) {
            if (matchesSelector(child, selector)) out.push(child);
            walk(child);
          }
        };
        walk(node);
        return out;
      },
    };
    return node;
  }

  function matchesSelector(node, selector) {
    if (selector === "iframe") return node.tagName === "IFRAME";
    const dataAction = /^button\[data-action="([^"]+)"\]$/.exec(selector);
    if (dataAction) {
      return node.tagName === "BUTTON" && node.dataset.action === dataAction[1];
    }
    const dataRole = /^\[data-role="([^"]+)"\]$/.exec(selector);
    if (dataRole) {
      return node.dataset.role === dataRole[1];
    }
    return false;
  }

  const root = createNode("div", doc);
  return { doc, root };
}

async function flushMicrotasks(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await new Promise((r) => queueMicrotask(r));
  }
}

let prevIndexedDB;
beforeEach(() => {
  prevIndexedDB = globalThis.indexedDB;
  globalThis.indexedDB = makeFakeIndexedDB();
});

afterEach(() => {
  globalThis.indexedDB = prevIndexedDB;
});

test("initAssistantActions validates root, renders controls, and destroy() cleans up", () => {
  assert.throws(() => initAssistantActions({}), TypeError);
  assert.throws(() => initAssistantActions({ root: {} }), TypeError);

  const { root } = makeFakeDOM();
  const notices = [];
  const handle = initAssistantActions({
    root,
    notify: (msg) => notices.push(msg),
    getSelectedIds: () => [],
    getLastAnswer: () => "",
  });

  assert.equal(root.children.length, 1);
  assert.ok(root.querySelector('button[data-action="compare"]'));
  assert.ok(root.querySelector('button[data-action="preview-graph"]'));
  assert.ok(root.querySelector('button[data-action="preview-note"]'));

  handle.destroy();
  assert.equal(root.children.length, 0);
});

test("compare Dijkstra/A* works on example graph and explicitly selected Drive graph, and never reads journal", async () => {
  const { root } = makeFakeDOM();
  const notices = [];
  let selectedIds = [];

  const graphItem = await create({
    name: "Saved Maze",
    parentId: null,
    record: exampleGraph(),
  });
  const journalItem = await create({
    name: "Secret Journal",
    parentId: null,
    record: {
      version: 1,
      type: "journal",
      data: { appId: "journal", state: { entry: "do not read" } },
    },
  });

  const handle = initAssistantActions({
    root,
    notify: (msg) => notices.push(msg),
    getSelectedIds: () => selectedIds,
    getLastAnswer: () => "",
  });

  // 1. Compare example graph
  root.querySelector('button[data-action="compare"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();

  const compareOutput = root.querySelector('[data-role="compare-output"]');
  assert.equal(compareOutput.hidden, false);
  assert.ok(compareOutput.textContent.includes("Dijkstra"));
  assert.ok(compareOutput.textContent.includes("A* (manhattan)"));

  // 2. Switch to Drive graph and compare selected
  const sourceSelect = root.querySelector('[data-role="source-select"]');
  sourceSelect.value = "drive";
  sourceSelect.dispatchEvent({ type: "change" });
  selectedIds = [graphItem.id];

  root.querySelector('button[data-action="compare"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  assert.ok(compareOutput.textContent.includes("Saved Maze"));

  // 3. Reject journal selection
  selectedIds = [journalItem.id];
  root.querySelector('button[data-action="compare"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  assert.ok(notices.at(-1).includes("Journal records are private"));
  assert.ok(!compareOutput.textContent.includes("do not read"));

  handle.destroy();
});

test("preview -> cancel -> confirm opens independent cs/graphs.html?embedded=1 iframe with writeCS and preserves original", async () => {
  const { root } = makeFakeDOM();
  const notices = [];
  const originalRecord = exampleGraph();
  const graphItem = await create({
    name: "Original Graph",
    parentId: null,
    record: originalRecord,
  });

  const handle = initAssistantActions({
    root,
    notify: (msg) => notices.push(msg),
    getSelectedIds: () => [graphItem.id],
    getLastAnswer: () => "",
  });

  const sourceSelect = root.querySelector('[data-role="source-select"]');
  sourceSelect.value = "drive";
  sourceSelect.dispatchEvent({ type: "change" });

  const heuristicSelect = root.querySelector('[data-role="heuristic-select"]');
  heuristicSelect.value = "euclidean";
  heuristicSelect.dispatchEvent({ type: "change" });

  // Preview does NOT open iframe yet
  root.querySelector('button[data-action="preview-graph"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();

  const previewBox = root.querySelector('[data-role="preview-box"]');
  const iframePanel = root.querySelector('[data-role="iframe-panel"]');
  assert.equal(previewBox.hidden, false);
  assert.equal(iframePanel.hidden, true);
  assert.equal(root.querySelector("iframe"), null);

  // Cancel clears preview without opening iframe
  root.querySelector('button[data-action="cancel-preview"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  assert.equal(previewBox.hidden, true);
  assert.equal(root.querySelector("iframe"), null);

  // Preview again, then confirm
  root.querySelector('button[data-action="preview-graph"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  root.querySelector('button[data-action="confirm-preview"]').dispatchEvent({ type: "click" });
  await flushMicrotasks(12);

  assert.equal(previewBox.hidden, true);
  assert.equal(iframePanel.hidden, false);

  const iframe = root.querySelector("iframe");
  assert.ok(iframe);
  assert.equal(iframe.src, "cs/graphs.html?embedded=1");

  const loadedState = readCS("graphs", iframe.contentDocument);
  assert.equal(loadedState.data.state.algorithm, "astar");
  assert.equal(loadedState.data.state.heuristic, "euclidean");

  // Original Drive item is completely preserved
  const stillOriginal = await get(graphItem.id);
  assert.equal(stillOriginal.revision, 1);
  assert.equal(stillOriginal.record.data.state.heuristic, "manhattan");

  handle.destroy();
});

test("confirmation revalidates selection, access, and revision to prevent stale graph previews", async () => {
  const { root } = makeFakeDOM();
  const notices = [];
  let selectedIds = [];

  const graphItem = await create({
    name: "Versioned Graph",
    parentId: null,
    record: exampleGraph(),
  });
  selectedIds = [graphItem.id];

  const handle = initAssistantActions({
    root,
    notify: (msg) => notices.push(msg),
    getSelectedIds: () => selectedIds,
    getLastAnswer: () => "",
  });

  const sourceSelect = root.querySelector('[data-role="source-select"]');
  sourceSelect.value = "drive";
  sourceSelect.dispatchEvent({ type: "change" });

  // Case 1: Revision changes between preview and confirm
  root.querySelector('button[data-action="preview-graph"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();

  const updatedRecord = exampleGraph();
  updatedRecord.data.state.heuristic = "zero";
  await update(graphItem.id, 1, { record: updatedRecord });

  root.querySelector('button[data-action="confirm-preview"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();

  assert.equal(root.querySelector("iframe"), null);
  assert.ok(notices.at(-1).includes("changed since preview"));

  // Case 2: Selection changes between preview and confirm
  root.querySelector('button[data-action="preview-graph"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  selectedIds = [];
  root.querySelector('button[data-action="confirm-preview"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();

  assert.equal(root.querySelector("iframe"), null);
  assert.ok(notices.at(-1).includes("selection changed"));

  // Case 3: Item is trashed between preview and confirm
  selectedIds = [graphItem.id];
  root.querySelector('button[data-action="preview-graph"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  await update(graphItem.id, 2, { trashed: true });
  root.querySelector('button[data-action="confirm-preview"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();

  assert.equal(root.querySelector("iframe"), null);
  assert.ok(notices.at(-1).includes("trashed, denied, or revoked"));

  handle.destroy();
});

test("preview -> cancel -> confirm saves assistant answer as new local Drive note and rejects stale answer", async () => {
  const { root } = makeFakeDOM();
  const notices = [];
  let lastAnswer = "Dijkstra visits more cells than A* with Manhattan heuristic.";

  const handle = initAssistantActions({
    root,
    notify: (msg) => notices.push(msg),
    getSelectedIds: () => [],
    getLastAnswer: () => lastAnswer,
  });

  const titleInput = root.querySelector('[data-role="note-title"]');
  titleInput.value = "Pathfinding Summary";

  // Preview does NOT save
  root.querySelector('button[data-action="preview-note"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  assert.equal((await list()).length, 0);

  // Cancel does NOT save
  root.querySelector('button[data-action="cancel-preview"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  assert.equal((await list()).length, 0);

  // Stale answer check
  root.querySelector('button[data-action="preview-note"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  lastAnswer = "Updated answer text";
  root.querySelector('button[data-action="confirm-preview"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  assert.equal((await list()).length, 0);
  assert.ok(notices.at(-1).includes("answer changed since preview"));

  // Valid preview -> confirm saves new local Drive note
  root.querySelector('button[data-action="preview-note"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();
  root.querySelector('button[data-action="confirm-preview"]').dispatchEvent({ type: "click" });
  await flushMicrotasks();

  const items = await list();
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "Pathfinding Summary");
  assert.equal(items[0].record.type, "note");
  assert.equal(items[0].record.data.text, "Updated answer text");

  handle.destroy();
});
