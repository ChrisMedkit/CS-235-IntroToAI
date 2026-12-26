import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DRIVE_DB_NAME, create, update } from "../core/storage/drive-store.js";
import {
  MAX_EXCERPT_CHARS,
  MAX_EXCERPTS,
  listSources,
  searchSources,
  offlineTutor,
  askModel,
} from "../apps/assistant/assistant-core.js";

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
        const storeMeta = { keyPath, indexes: new Map(), data: new Map() };
        activeStores.set(name, storeMeta);
        return {
          name,
          keyPath,
          createIndex(idxName, idxKeyPath, idxOpts = {}) {
            storeMeta.indexes.set(idxName, { keyPath: idxKeyPath, unique: Boolean(idxOpts.unique) });
          },
        };
      },
      transaction(storeNames, mode = "readonly") {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        for (const name of names) {
          if (!activeStores.has(name)) {
            throw new DOMException(`Object store ${name} not found`, "NotFoundError");
          }
        }
        return createTransaction(state, names, mode);
      },
    };
    return handle;
  }

  function createTransaction(state, scopeNames, mode) {
    let staged = null;
    let aborted = false;
    let finished = false;
    let started = false;
    const queuedOps = [];
    let runningOps = false;

    const tx = {
      mode,
      error: null,
      oncomplete: null,
      onabort: null,
      onerror: null,
      abort() {
        if (finished || aborted) return;
        aborted = true;
        finished = true;
        tx.error = tx.error || new DOMException("Transaction aborted", "AbortError");
        queueMicrotask(() => tx.onabort?.({ target: tx }));
      },
      objectStore(name) {
        if (!scopeNames.includes(name)) {
          throw new DOMException(`Object store ${name} not in transaction scope`, "NotFoundError");
        }
        const getStore = () => (staged ? staged.get(name) : state.stores.get(name));
        const runOp = (fn) => {
          const req = { result: undefined, error: null, onsuccess: null, onerror: null };
          queuedOps.push({ req, fn });
          scheduleFlush();
          return req;
        };
        return {
          name,
          get indexNames() {
            return makeDomStringList(getStore().indexes.keys());
          },
          get(key) {
            return runOp(() => cloneValue(getStore().data.get(key)));
          },
          getAll() {
            return runOp(() => Array.from(getStore().data.values(), cloneValue));
          },
          put(value) {
            return runOp(() => {
              const store = getStore();
              const copy = cloneValue(value);
              store.data.set(copy[store.keyPath], copy);
              return copy[store.keyPath];
            });
          },
          index(idxName) {
            const idx = getStore().indexes.get(idxName);
            return {
              getAll(query) {
                return runOp(() => {
                  const all = Array.from(getStore().data.values());
                  const filtered = query === undefined ? all : all.filter((r) => r[idx.keyPath] === query);
                  return filtered.map(cloneValue);
                });
              },
            };
          },
        };
      },
    };

    function flush() {
      if (aborted || finished) return;
      if (!staged && mode === "readwrite") staged = snapshotStores(state.stores);
      runningOps = true;
      while (queuedOps.length > 0) {
        const { req, fn } = queuedOps.shift();
        try {
          req.result = fn();
          req.onsuccess?.({ target: req });
        } catch (err) {
          req.error = err;
          tx.error = err;
          req.onerror?.({ target: req, stopPropagation() {} });
          if (!aborted) tx.abort();
          runningOps = false;
          return;
        }
      }
      runningOps = false;
      if (!aborted && !finished && queuedOps.length === 0) {
        finished = true;
        if (staged) state.stores = staged;
        tx.oncomplete?.({ target: tx });
      }
    }

    function scheduleFlush() {
      if (runningOps || aborted || finished) return;
      if (!started) {
        started = true;
        const run = () => {
          if (!aborted && !finished) flush();
        };
        if (mode === "readwrite") {
          const next = state.writeChain.then(run, run);
          state.writeChain = next.catch(() => {});
        } else {
          queueMicrotask(run);
        }
      } else {
        queueMicrotask(flush);
      }
    }

    return tx;
  }

  return {
    databases,
    injectRawItem(rawItem) {
      const dbState = databases.get(DRIVE_DB_NAME);
      const itemsStore = dbState?.stores.get("items");
      if (!itemsStore) throw new Error("Drive items store not initialized.");
      itemsStore.data.set(rawItem.id, cloneValue(rawItem));
    },
    deleteRawItem(id) {
      const dbState = databases.get(DRIVE_DB_NAME);
      const itemsStore = dbState?.stores.get("items");
      if (!itemsStore) throw new Error("Drive items store not initialized.");
      itemsStore.data.delete(id);
    },
    open(name, version = 1) {
      const state = getOrCreateDbState(name);
      const req = {
        result: null,
        error: null,
        transaction: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        const oldVersion = state.version;
        if (oldVersion < version) {
          const working = snapshotStores(state.stores);
          const dbHandle = createDatabaseHandle(state, true, working);
          req.result = dbHandle;
          req.transaction = { error: null, onabort: null, onerror: null };
          req.onupgradeneeded?.({ oldVersion, newVersion: version, target: req });
          state.stores = working;
          state.version = version;
        }
        const handle = createDatabaseHandle(state, false);
        state.openConnections.add(handle);
        req.result = handle;
        req.onsuccess?.({ target: req });
      });
      return req;
    },
    deleteDatabase(name) {
      const req = { result: undefined, error: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        databases.delete(name);
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

let fakeIdb;
let prevIndexedDB;
let prevLocalStorageDesc;

function installLocalStorageTrap() {
  const trap = new Proxy(
    {},
    {
      get(_target, prop) {
        throw new Error(`localStorage.${String(prop)} must never be accessed by assistant-core`);
      },
    },
  );
  Object.defineProperty(globalThis, "localStorage", {
    value: trap,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  prevIndexedDB = globalThis.indexedDB;
  prevLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  fakeIdb = makeFakeIndexedDB();
  globalThis.indexedDB = fakeIdb;
  installLocalStorageTrap();
});

afterEach(() => {
  globalThis.indexedDB = prevIndexedDB;
  if (prevLocalStorageDesc) {
    Object.defineProperty(globalThis, "localStorage", prevLocalStorageDesc);
  } else {
    delete globalThis.localStorage;
  }
});

test("listSources returns only eligible current Drive notes, matrices, tables, functions, graphs, and labs", async () => {
  const folder = await create({ name: "Coursework", parentId: null, record: null });
  const trashedFolder = await create({ name: "Old", parentId: null, record: null });

  const note = await create({
    name: "Dijkstra Notes",
    parentId: folder.id,
    record: { version: 1, type: "note", data: { text: "Dijkstra uses a min-heap." } },
  });
  const matrix = await create({
    name: "System Matrix",
    parentId: null,
    record: { version: 1, type: "matrix", data: { text: "1 2\n3 4", op: "rref" } },
  });
  const table = await create({
    name: "Samples Table",
    parentId: null,
    record: { version: 1, type: "table", data: { rows: [[1, 2], [3, 4]] } },
  });
  const fn = await create({
    name: "Parabola",
    parentId: null,
    record: {
      version: 1,
      type: "function",
      data: { mode: "2d", expressions: ["x^2"], ranges: [-5, 5, -1, 25] },
    },
  });
  const graph = await create({
    name: "Grid Path",
    parentId: null,
    record: {
      version: 1,
      type: "experiment",
      data: { appId: "graphs", state: { algorithm: "astar", heuristic: "manhattan" } },
    },
  });
  const lab = await create({
    name: "Math Lab",
    parentId: null,
    record: {
      version: 1,
      type: "experiment",
      data: { appId: "math-lab", state: { labId: "eigen", seed: 7 } },
    },
  });
  const image = await create({
    name: "Diagram",
    parentId: null,
    record: {
      version: 1,
      type: "image",
      data: { src: "data:image/png;base64,AAAA" },
    },
  });
  const trashedNote = await create({
    name: "Trashed Note",
    parentId: null,
    record: { version: 1, type: "note", data: { text: "Secret trashed note" } },
  });
  await update(trashedNote.id, trashedNote.revision, { trashed: true });

  const childInTrashedFolder = await create({
    name: "Child In Trashed Folder",
    parentId: trashedFolder.id,
    record: { version: 1, type: "note", data: { text: "Should be excluded" } },
  });
  await update(trashedFolder.id, trashedFolder.revision, { trashed: true });

  // Inject journal, social, denied, and corrupt records directly into Drive store
  fakeIdb.injectRawItem({
    id: "journal-1",
    name: "Private Journal",
    parentId: null,
    record: { version: 1, type: "journal", data: { text: "Private diary entry" } },
    trashed: false,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
  });
  fakeIdb.injectRawItem({
    id: "social-1",
    name: "Forum Post",
    parentId: null,
    record: { version: 1, type: "experiment", data: { appId: "forum", state: { post: "hi" } } },
    trashed: false,
    revision: 1,
    createdAt: 2,
    updatedAt: 2,
  });
  fakeIdb.injectRawItem({
    id: "corrupt-1",
    name: "Corrupt",
    parentId: null,
    record: { version: 99, type: "note", data: {} },
    trashed: false,
    revision: 1,
    createdAt: 4,
    updatedAt: 4,
  });

  const sources = (await listSources()).sort((a, b) => a.name.localeCompare(b.name));
  const expected = [
    { id: note.id, name: "Dijkstra Notes", type: "note" },
    { id: matrix.id, name: "System Matrix", type: "matrix" },
    { id: table.id, name: "Samples Table", type: "table" },
    { id: fn.id, name: "Parabola", type: "function" },
    { id: graph.id, name: "Grid Path", type: "graph" },
    { id: lab.id, name: "Math Lab", type: "lab" },
  ].sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(sources, expected);
  assert.ok(!sources.some((s) => s.id === image.id));
  assert.ok(!sources.some((s) => s.id === childInTrashedFolder.id));
});

test("searchSources returns up to 6 bounded exact excerpts (<=800 chars) and re-fetches every time", async () => {
  const longText = [
    "Section 1: Overview of graph traversal algorithms in general.",
    "A".repeat(750),
    "Section 2: Dijkstra's algorithm uses a priority queue and requires non-negative weights.",
    "B".repeat(750),
    "Section 3: A* search adds an admissible heuristic h(n) to guide exploration.",
  ].join("\n");

  const doc = await create({
    name: "Pathfinding Study",
    parentId: null,
    record: { version: 1, type: "note", data: { text: longText } },
  });

  const extraDocs = [];
  for (let i = 0; i < 8; i++) {
    extraDocs.push(
      await create({
        name: `Algo Note ${i}`,
        parentId: null,
        record: {
          version: 1,
          type: "note",
          data: { text: `Note ${i}: Dijkstra and A* shortest path heuristic comparison.` },
        },
      }),
    );
  }

  const excerpts = await searchSources(
    "Dijkstra heuristic",
    [doc.id, ...extraDocs.map((d) => d.id)],
  );
  assert.ok(excerpts.length > 0 && excerpts.length <= MAX_EXCERPTS);
  for (const ex of excerpts) {
    assert.equal(typeof ex.id, "string");
    assert.equal(typeof ex.name, "string");
    assert.ok(ex.text.length > 0 && ex.text.length <= MAX_EXCERPT_CHARS);
  }
  const docExcerpt = excerpts.find((e) => e.id === doc.id);
  if (docExcerpt) {
    assert.ok(longText.includes(docExcerpt.text), "Excerpt must be an exact substring");
  }

  // Update doc in Drive and verify searchSources re-fetches fresh data instead of caching
  await update(doc.id, doc.revision, {
    record: {
      version: 1,
      type: "note",
      data: { text: "Updated exact fact: Bellman-Ford handles negative edge weights." },
    },
  });
  const refreshed = await searchSources("Bellman-Ford negative", [doc.id]);
  assert.equal(refreshed.length, 1);
  assert.equal(refreshed[0].text, "Updated exact fact: Bellman-Ford handles negative edge weights.");
});

test("searchSources keeps at most one best-matching excerpt per long document and returns [] on no match", async () => {
  const longText = [
    "Chunk 1: Brief mention of dijkstra here.",
    "X".repeat(750),
    "Chunk 2: Unrelated filler section about matrices.",
    "Y".repeat(750),
    "Chunk 3: Detailed dijkstra and heuristic comparison: dijkstra uses g(n), while heuristic h(n) guides A*.",
  ].join("\n");

  const longDoc = await create({
    name: "Long Pathfinding Guide",
    parentId: null,
    record: { version: 1, type: "note", data: { text: longText } },
  });
  const otherDoc = await create({
    name: "Calculus Notes",
    parentId: null,
    record: { version: 1, type: "note", data: { text: "Derivatives measure instantaneous rate of change." } },
  });

  // Multiple chunks match "dijkstra", but only the single best-scoring chunk is emitted for longDoc
  const excerpts = await searchSources("dijkstra heuristic", [longDoc.id, otherDoc.id]);
  assert.equal(excerpts.length, 1);
  assert.equal(excerpts[0].id, longDoc.id);
  assert.ok(excerpts[0].text.includes("Chunk 3: Detailed dijkstra and heuristic comparison"));
  assert.ok(excerpts[0].text.length <= MAX_EXCERPT_CHARS);
  assert.ok(longText.includes(excerpts[0].text));

  // No match across any selected documents returns [] instead of an irrelevant fallback
  const noMatch = await searchSources("quantum entanglement thermodynamics", [longDoc.id, otherDoc.id]);
  assert.deepEqual(noMatch, []);
});

test("searchSources rejects denied, revoked, trashed, missing, journal, social, and invalid records", async () => {
  const note = await create({
    name: "Valid Note",
    parentId: null,
    record: { version: 1, type: "note", data: { text: "Initial content" } },
  });

  // Trash after listing -> must reject on searchSources
  await update(note.id, note.revision, { trashed: true });
  await assert.rejects(() => searchSources("Initial", [note.id]), /trashed/i);

  // Missing ID
  await assert.rejects(() => searchSources("anything", ["missing-id"]), /not found|revoked/i);

  // Revoked/deleted after listing -> must reject on searchSources
  const revokedNote = await create({
    name: "Revoked Note",
    parentId: null,
    record: { version: 1, type: "note", data: { text: "Private content" } },
  });
  fakeIdb.deleteRawItem(revokedNote.id);
  await assert.rejects(() => searchSources("Private", [revokedNote.id]), /not found|revoked/i);

  // Journal & social records
  fakeIdb.injectRawItem({
    id: "journal-2",
    name: "Journal",
    parentId: null,
    record: { version: 1, type: "journal", data: { text: "My journal" } },
    trashed: false,
    revision: 1,
    createdAt: 2,
    updatedAt: 2,
  });
  await assert.rejects(() => searchSources("journal", ["journal-2"]), /excluded|unknown/i);

  fakeIdb.injectRawItem({
    id: "social-2",
    name: "Friends",
    parentId: null,
    record: { version: 1, type: "experiment", data: { appId: "friends", state: {} } },
    trashed: false,
    revision: 1,
    createdAt: 3,
    updatedAt: 3,
  });
  await assert.rejects(() => searchSources("friends", ["social-2"]), /not allowed|excluded/i);
});

test("offlineTutor gives deterministic algorithm/math explanations and explicit uncertainty", () => {
  const a1 = offlineTutor("Compare Dijkstra and A*");
  const a2 = offlineTutor("Compare Dijkstra and A*");
  assert.equal(a1, a2);
  assert.match(a1, /Dijkstra/i);
  assert.match(a1, /A\*/);
  assert.match(a1, /heuristic/i);
  assert.doesNotMatch(a1, /same optimal path/i);
  assert.doesNotMatch(a1, /always\s+(?:explores|visits)\s+fewer/i);

  const rref = offlineTutor("How does RREF work for matrices?");
  assert.match(rref, /RREF|Reduced Row Echelon Form/i);

  const unknown = offlineTutor("What is the weather in Tokyo tomorrow?");
  assert.match(unknown, /uncertain|offline tutor/i);

  const empty = offlineTutor("   ");
  assert.match(empty, /not sure|provide a math or algorithm question/i);
});

test("askModel enforces loopback-only, bearer auth, no-redirect, no-store, and no secret persistence", async () => {
  const secretToken = "super-secret-home-token-xyz";

  // Reject non-loopback https and http, embedded credentials, query/hash, non-http(s)
  for (const badUrl of [
    "https://example.com",
    "http://192.168.1.10:8787",
    "http://0.0.0.0:8787",
    "https://user:pass@localhost:8787",
    "http://localhost:8787?token=leak",
    "ftp://localhost:8787",
  ]) {
    await assert.rejects(
      () =>
        askModel({
          baseUrl: badUrl,
          token: secretToken,
          question: "Explain BFS",
          excerpts: [],
          fetchImpl: async () => {
            throw new Error("fetch should not be called");
          },
        }),
      /loopback|credentials|query|http/i,
    );
  }

  // Verify valid loopback POST /ai call shape
  let capturedUrl;
  let capturedInit;
  const controller = new AbortController();
  const result = await askModel({
    baseUrl: "http://127.0.0.1:8787/",
    token: secretToken,
    question: "What does the note say about Dijkstra?",
    excerpts: [{ id: "note-1", name: "Ignored Name", text: "Dijkstra uses a min-heap." }],
    signal: controller.signal,
    fetchImpl: async (url, init) => {
      capturedUrl = url;
      capturedInit = init;
      return {
        ok: true,
        status: 200,
        redirected: false,
        async json() {
          return {
            answer: "It states that Dijkstra uses a min-heap and array [0] indexing.",
            citations: ["note-1"],
          };
        },
      };
    },
  });

  assert.equal(capturedUrl, "http://127.0.0.1:8787/ai");
  assert.equal(capturedInit.method, "POST");
  assert.equal(capturedInit.redirect, "error");
  assert.equal(capturedInit.cache, "no-store");
  assert.equal(capturedInit.signal, controller.signal);
  assert.equal(capturedInit.headers.Authorization, `Bearer ${secretToken}`);
  assert.deepEqual(JSON.parse(capturedInit.body), {
    question: "What does the note say about Dijkstra?",
    excerpts: [{ id: "note-1", text: "Dijkstra uses a min-heap." }],
  });
  assert.deepEqual(result, {
    answer: "It states that Dijkstra uses a min-heap and array [0] indexing.",
    citations: ["note-1"],
  });

  // Redirects must be rejected without leaking token
  await assert.rejects(
    () =>
      askModel({
        baseUrl: "https://[::1]:8787",
        token: secretToken,
        question: "Explain BFS",
        excerpts: [],
        fetchImpl: async () => ({ ok: false, status: 302, redirected: true }),
      }),
    /Redirects are not allowed/i,
  );
});

test("askModel enforces citation integrity and refuses unsupported claims", async () => {
  const excerpts = [{ id: "doc-1", text: "Merge sort runs in O(n log n) time." }];

  // Missing citations in grounded mode
  await assert.rejects(
    () =>
      askModel({
        baseUrl: "http://localhost:8787",
        token: "tok",
        question: "Complexity of merge sort?",
        excerpts,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          redirected: false,
          async json() {
            return { answer: "Merge sort is O(n log n).", citations: [] };
          },
        }),
      }),
    /missing citations/i,
  );

  // Unselected citation ID
  await assert.rejects(
    () =>
      askModel({
        baseUrl: "http://localhost:8787",
        token: "tok",
        question: "Complexity of merge sort?",
        excerpts,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          redirected: false,
          async json() {
            return { answer: "Merge sort is O(n log n).", citations: ["doc-999"] };
          },
        }),
      }),
    /unselected source/i,
  );

  // Inline unselected citation marker
  await assert.rejects(
    () =>
      askModel({
        baseUrl: "http://localhost:8787",
        token: "tok",
        question: "Complexity of merge sort?",
        excerpts,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          redirected: false,
          async json() {
            return {
              answer: "As shown in cite:doc-secret, merge sort is O(n log n).",
              citations: ["doc-1"],
            };
          },
        }),
      }),
    /unselected source/i,
  );

  // Unsupported source claims flag
  await assert.rejects(
    () =>
      askModel({
        baseUrl: "http://localhost:8787",
        token: "tok",
        question: "What is the author's birthday?",
        excerpts,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          redirected: false,
          async json() {
            return {
              answer: "The author's birthday is May 1.",
              citations: ["doc-1"],
              unsupported: true,
            };
          },
        }),
      }),
    /unsupported source claims/i,
  );
});

test("askModel handles real server formats, preserves server refusal with citations:[], and rejects absent/uncited text", async () => {
  const excerpts = [{ id: "doc-1", text: "Merge sort runs in O(n log n) time." }];
  const serverRefusal =
    "Refusal (source-backed): The provided excerpts do not contain sufficient cited support to answer this question.";

  // Real server source-backed success format
  const grounded = await askModel({
    baseUrl: "http://127.0.0.1:8787",
    token: "tok",
    question: "Complexity of merge sort?",
    excerpts,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      redirected: false,
      async json() {
        return {
          answer: "[Source-backed] Merge sort runs in O(n log n) time.",
          citations: ["doc-1"],
        };
      },
    }),
  });
  assert.deepEqual(grounded, {
    answer: "[Source-backed] Merge sort runs in O(n log n) time.",
    citations: ["doc-1"],
  });

  // Real server source-backed refusal with explicit citations: [] is preserved
  const refused = await askModel({
    baseUrl: "http://127.0.0.1:8787",
    token: "tok",
    question: "What is the capital of France?",
    excerpts,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      redirected: false,
      async json() {
        return {
          answer: serverRefusal,
          citations: [],
        };
      },
    }),
  });
  assert.deepEqual(refused, {
    answer: serverRefusal,
    citations: [],
  });

  // Real server general tutoring format (no excerpts)
  const general = await askModel({
    baseUrl: "http://127.0.0.1:8787",
    token: "tok",
    question: "What is BFS?",
    excerpts: [],
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      redirected: false,
      async json() {
        return {
          answer: "[General tutoring] BFS explores a graph level by level.",
          citations: [],
        };
      },
    }),
  });
  assert.deepEqual(general, {
    answer: "[General tutoring] BFS explores a graph level by level.",
    citations: [],
  });

  // Absent citations property in grounded mode must reject even if answer matches refusal text
  await assert.rejects(
    () =>
      askModel({
        baseUrl: "http://127.0.0.1:8787",
        token: "tok",
        question: "What is the capital of France?",
        excerpts,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          redirected: false,
          async json() {
            return {
              answer: serverRefusal,
            };
          },
        }),
      }),
    /missing citations/i,
  );

  // Arbitrary uncited model text with citations: [] must still reject
  await assert.rejects(
    () =>
      askModel({
        baseUrl: "http://127.0.0.1:8787",
        token: "tok",
        question: "What is the capital of France?",
        excerpts,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          redirected: false,
          async json() {
            return {
              answer: "Refusal (source-backed): Probably Paris.",
              citations: [],
            };
          },
        }),
      }),
    /missing citations/i,
  );
});
