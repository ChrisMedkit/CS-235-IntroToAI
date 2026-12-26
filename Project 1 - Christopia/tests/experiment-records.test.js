import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DRIVE_DB_NAME, create, update } from "../core/storage/drive-store.js";
import {
  validateSharedRecord,
  listDriveExperiments,
  readDriveExperiment,
  saveDriveCopy,
  experimentMessage,
  parseExperimentMessage,
} from "../apps/experiments/experiment-records.js";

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
      state = { version: 0, stores: new Map(), openConnections: new Set(), writeChain: Promise.resolve() };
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
        if (!allowSchemaChanges) throw new DOMException("Not in versionchange transaction", "InvalidStateError");
        if (activeStores.has(name)) throw new DOMException("Store exists", "ConstraintError");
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
        if (handle.closed) throw new DOMException("Database connection is closing", "InvalidStateError");
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        for (const name of names) {
          if (!state.stores.has(name)) {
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
            if (mode !== "readwrite" && mode !== "versionchange") {
              throw new DOMException("ReadOnlyError", "ReadOnlyError");
            }
            return runOp(() => {
              const store = getStore();
              const copy = cloneValue(value);
              store.data.set(copy[store.keyPath], copy);
              return copy[store.keyPath];
            });
          },
          index(idxName) {
            const idx = getStore().indexes.get(idxName);
            if (!idx) throw new DOMException(`Index ${idxName} not found`, "NotFoundError");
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
        if (aborted || finished) {
          runningOps = false;
          return;
        }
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
          if (aborted || finished) return;
          flush();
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
          const upgradeTx = {
            error: null,
            onabort: null,
            onerror: null,
            abort() {
              upgradeTx.error = new DOMException("Upgrade aborted", "AbortError");
              req.error = upgradeTx.error;
              upgradeTx.onabort?.({ target: upgradeTx });
            },
          };
          req.result = dbHandle;
          req.transaction = upgradeTx;
          req.onupgradeneeded?.({ oldVersion, newVersion: version, target: req });
          if (upgradeTx.error) {
            req.onerror?.({ target: req });
            return;
          }
          state.stores = working;
          state.version = version;
        }
        const liveHandle = createDatabaseHandle(state, false, null);
        state.openConnections.add(liveHandle);
        req.result = liveHandle;
        req.transaction = null;
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

const VALID_MATRIX = {
  version: 1,
  type: "matrix",
  data: { text: "1 0\n0 1", op: "rref" },
};

const VALID_NOTE = {
  version: 1,
  type: "note",
  data: { text: "Gauss-Jordan elimination notes" },
};

const VALID_MATH_LAB = {
  version: 1,
  type: "experiment",
  data: {
    appId: "math-lab",
    state: {
      category: "math",
      labId: "transform",
      input: "1 0\n0 1",
      seed: 0,
      index: 0,
    },
  },
};

const VALID_CS_LAB = {
  version: 1,
  type: "experiment",
  data: {
    appId: "cs-lab",
    state: {
      category: "cs",
      labId: "finite-automata",
      input: "101",
      seed: 42,
      index: 2,
    },
  },
};

let savedIndexedDB;
let fakeIdb;

beforeEach(() => {
  savedIndexedDB = globalThis.indexedDB;
  fakeIdb = makeFakeIndexedDB();
  globalThis.indexedDB = fakeIdb;
});

afterEach(() => {
  globalThis.indexedDB = savedIndexedDB;
});

test("validateSharedRecord accepts matrix, note, math-lab, and cs-lab records", () => {
  assert.equal(validateSharedRecord(VALID_MATRIX), VALID_MATRIX);
  assert.equal(validateSharedRecord(VALID_NOTE), VALID_NOTE);
  assert.equal(validateSharedRecord(VALID_MATH_LAB), VALID_MATH_LAB);
  assert.equal(validateSharedRecord(VALID_CS_LAB), VALID_CS_LAB);
});

test("validateSharedRecord rejects unsupported record types and non-lab experiments", () => {
  const unsupported = [
    { version: 1, type: "function", data: { mode: "2d", expressions: ["x^2"] } },
    { version: 1, type: "table", data: { rows: [[1, 2], [3, 4]] } },
    { version: 1, type: "image", data: { src: "data:image/png;base64,AAAA" } },
    { version: 1, type: "experiment", data: { appId: "sorting", state: { n: 5 } } },
    { version: 1, type: "experiment", data: { appId: "structures", state: { list: [1, 2] } } },
    { version: 1, type: "experiment", data: { appId: "forum", state: {} } },
  ];
  for (const rec of unsupported) {
    assert.throws(() => validateSharedRecord(rec));
  }
});

test("validateSharedRecord validates math-lab and cs-lab category, labId, seed, index, and input", () => {
  const badStates = [
    // Mismatched categories
    {
      appId: "math-lab",
      state: { category: "cs", labId: "transform", input: "1 0\n0 1", seed: 0, index: 0 },
    },
    {
      appId: "cs-lab",
      state: { category: "math", labId: "finite-automata", input: "101", seed: 0, index: 0 },
    },
    // Unknown or cross-category labId
    {
      appId: "math-lab",
      state: { category: "math", labId: "unknown-lab", input: "1 0\n0 1", seed: 0, index: 0 },
    },
    {
      appId: "math-lab",
      state: { category: "math", labId: "finite-automata", input: "1 0\n0 1", seed: 0, index: 0 },
    },
    {
      appId: "cs-lab",
      state: { category: "cs", labId: "transform", input: "101", seed: 0, index: 0 },
    },
    // Invalid seed
    {
      appId: "math-lab",
      state: { category: "math", labId: "transform", input: "1 0\n0 1", seed: -1, index: 0 },
    },
    {
      appId: "math-lab",
      state: { category: "math", labId: "transform", input: "1 0\n0 1", seed: 1.5, index: 0 },
    },
    {
      appId: "math-lab",
      state: { category: "math", labId: "transform", input: "1 0\n0 1", seed: "0", index: 0 },
    },
    // Invalid index
    {
      appId: "cs-lab",
      state: { category: "cs", labId: "finite-automata", input: "101", seed: 0, index: -1 },
    },
    {
      appId: "cs-lab",
      state: { category: "cs", labId: "finite-automata", input: "101", seed: 0, index: 0.5 },
    },
    // Invalid input
    {
      appId: "cs-lab",
      state: { category: "cs", labId: "finite-automata", input: 101, seed: 0, index: 0 },
    },
    {
      appId: "math-lab",
      state: { category: "math", labId: "transform", input: "1\x00 0", seed: 0, index: 0 },
    },
    // Extra property
    {
      appId: "math-lab",
      state: { category: "math", labId: "transform", input: "1 0\n0 1", seed: 0, index: 0, extra: 1 },
    },
  ];

  for (const data of badStates) {
    assert.throws(() =>
      validateSharedRecord({ version: 1, type: "experiment", data }),
    );
  }

  // Prototype pollution / malformed envelope
  assert.throws(() =>
    validateSharedRecord(JSON.parse('{"version":1,"type":"note","data":{"text":"ok"},"__proto__":{}}')),
  );
  assert.throws(() => validateSharedRecord(null));
});

test("listDriveExperiments returns eligible non-trashed [{id,name,revision}] only", async () => {
  const folder = await create({ name: "Experiments", record: null });
  const m = await create({ name: "Identity Matrix", record: VALID_MATRIX });
  const n = await create({ name: "Notes", record: VALID_NOTE });
  const mathItem = await create({ name: "Transform Lab", parentId: folder.id, record: VALID_MATH_LAB });
  const csItem = await create({ name: "DFA Lab", record: VALID_CS_LAB });
  const trashedItem = await create({ name: "Old Lab", record: VALID_MATH_LAB });
  await update(trashedItem.id, trashedItem.revision, { trashed: true });
  await create({
    name: "Plotter Func",
    record: { version: 1, type: "function", data: { mode: "2d", expressions: ["sin(x)"] } },
  });
  await create({
    name: "Sorting Exp",
    record: { version: 1, type: "experiment", data: { appId: "sorting", state: { items: [3, 1, 2] } } },
  });

  const list = await listDriveExperiments();
  const byId = (a, b) => a.id.localeCompare(b.id);
  assert.deepEqual(
    [...list].sort(byId),
    [
      { id: m.id, name: "Identity Matrix", revision: m.revision },
      { id: n.id, name: "Notes", revision: n.revision },
      { id: mathItem.id, name: "Transform Lab", revision: mathItem.revision },
      { id: csItem.id, name: "DFA Lab", revision: csItem.revision },
    ].sort(byId),
  );
});

test("readDriveExperiment returns freshly validated record or throws for invalid/missing/trashed", async () => {
  const item = await create({ name: "Shared CS Lab", record: VALID_CS_LAB });
  const loaded = await readDriveExperiment(item.id);
  assert.deepEqual(loaded, VALID_CS_LAB);

  const folder = await create({ name: "Folder", record: null });
  const trashed = await create({ name: "Trashed Lab", record: VALID_MATH_LAB });
  await update(trashed.id, trashed.revision, { trashed: true });
  const unsupported = await create({
    name: "Table Doc",
    record: { version: 1, type: "table", data: { rows: [[1, 2]] } },
  });

  // Corrupt a stored record directly in IndexedDB to verify fresh re-validation on read
  const corrupted = await create({ name: "Corruptable", record: VALID_MATH_LAB });
  const dbState = fakeIdb.databases.get(DRIVE_DB_NAME);
  const itemsMap = dbState.stores.get("items").data;
  const rawStored = itemsMap.get(corrupted.id);
  rawStored.record.data.state.labId = "nonexistent-lab";

  await assert.rejects(() => readDriveExperiment(""));
  await assert.rejects(() => readDriveExperiment("missing-id"));
  await assert.rejects(() => readDriveExperiment(folder.id));
  await assert.rejects(() => readDriveExperiment(trashed.id));
  await assert.rejects(() => readDriveExperiment(unsupported.id));
  await assert.rejects(() => readDriveExperiment(corrupted.id));
});

test("saveDriveCopy creates new Drive file without overwriting and suffixes duplicate names", async () => {
  const first = await saveDriveCopy("Transform Copy", VALID_MATH_LAB);
  assert.equal(first.name, "Transform Copy");
  assert.deepEqual(first.record, VALID_MATH_LAB);

  // Duplicate name (including case/whitespace equivalence) gets a suffix without overwriting first
  const second = await saveDriveCopy("  transform copy  ", VALID_CS_LAB);
  assert.equal(second.name, "transform copy (2)");
  assert.notEqual(second.id, first.id);
  assert.deepEqual(second.record, VALID_CS_LAB);

  const third = await saveDriveCopy("Transform Copy", VALID_NOTE);
  assert.equal(third.name, "Transform Copy (3)");
  assert.notEqual(third.id, first.id);
  assert.notEqual(third.id, second.id);

  // Original remains intact
  assert.deepEqual(await readDriveExperiment(first.id), VALID_MATH_LAB);

  // Rejects invalid title or unsupported record
  await assert.rejects(() => saveDriveCopy("   ", VALID_MATH_LAB));
  await assert.rejects(() =>
    saveDriveCopy("Bad", { version: 1, type: "function", data: { mode: "2d", expressions: ["x"] } }),
  );
});

test("experimentMessage and parseExperimentMessage format and validate bounded safe IDs", () => {
  assert.equal(experimentMessage("abc_123-XYZ"), "Christopia experiment: abc_123-XYZ");
  const maxId = "a".repeat(128);
  const msg = experimentMessage(maxId);
  assert.equal(msg, `Christopia experiment: ${maxId}`);
  assert.equal(parseExperimentMessage(msg), maxId);

  // Rejects invalid IDs in experimentMessage
  for (const badId of ["", "a".repeat(129), "has space", "a/b", "a:b", "a\nb", null, 123]) {
    assert.throws(() => experimentMessage(badId));
  }

  // parseExperimentMessage returns null for invalid/unbounded/extra text
  for (const badText of [
    null,
    undefined,
    123,
    "",
    "Christopia experiment: ",
    `Christopia experiment: ${"a".repeat(129)}`,
    "Christopia experiment: bad id",
    "Christopia experiment: abc\n",
    "Christopia experiment: ../secret",
    "Wrong prefix: abc123",
    "Christopia experiment:abc123",
  ]) {
    assert.equal(parseExperimentMessage(badText), null);
  }
});
