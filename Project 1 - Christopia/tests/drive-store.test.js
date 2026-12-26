// Dependency-free unit and integration tests for core/storage/drive-store.js using a transactional
// in-memory IndexedDB fake (with atomic rollback, serialization, upgrades, and fault injection).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  DRIVE_DB_NAME,
  DRIVE_DB_VERSION,
  DriveError,
  list,
  get,
  create,
  update,
  history,
} from "../core/storage/drive-store.js";

function cloneValue(val) {
  return val === undefined ? undefined : structuredClone(val);
}

function getByKeyPath(record, keyPath) {
  return record[keyPath];
}

function makeFakeIndexedDB(options = {}) {
  const databases = new Map(); // name -> { version, stores: Map<storeName, { keyPath, indexes: Map<idxName, { keyPath, unique }>, data: Map<key, any> }> }
  const faults = {
    openThrows: options.openThrows ?? null,
    openBlocked: options.openBlocked ?? false,
    failUpgrade: options.failUpgrade ?? false,
    failOnWrite: options.failOnWrite ?? null, // ({ storeName, value, txOpCount }) => Error | null
    failOnCommit: options.failOnCommit ?? null, // () => Error | null
  };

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
    let writeCount = 0;
    const queuedOps = [];
    let runningOps = false;
    let resolveChainGate = null;

    const tx = {
      mode,
      error: null,
      oncomplete: null,
      onerror: null,
      onabort: null,
      objectStore(name) {
        if (!scopeNames.includes(name)) {
          throw new DOMException(`Store ${name} not in scope`, "NotFoundError");
        }
        return makeStoreView(name);
      },
      abort() {
        if (finished || aborted) return;
        aborted = true;
        staged = null;
        if (!tx.error) tx.error = new DOMException("Transaction aborted", "AbortError");
        finished = true;
        resolveChainGate?.();
        queueMicrotask(() => {
          tx.onabort?.({ target: tx });
        });
      },
    };

    function commitTransaction() {
      if (finished || aborted) return;
      if (mode === "readwrite" && faults.failOnCommit) {
        const err = faults.failOnCommit();
        if (err) {
          tx.error = err;
          aborted = true;
          staged = null;
          finished = true;
          resolveChainGate?.();
          queueMicrotask(() => {
            tx.onerror?.({ target: tx });
            tx.onabort?.({ target: tx });
          });
          return;
        }
      }
      if (mode === "readwrite" && staged) {
        for (const name of scopeNames) {
          state.stores.set(name, staged.get(name));
        }
      }
      finished = true;
      resolveChainGate?.();
      queueMicrotask(() => {
        tx.oncomplete?.({ target: tx });
      });
    }

    function drainQueue() {
      if (runningOps || !started || aborted || finished) return;
      if (queuedOps.length === 0) {
        commitTransaction();
        return;
      }
      runningOps = true;
      queueMicrotask(() => {
        runningOps = false;
        if (aborted || finished) return;
        const nextOp = queuedOps.shift();
        if (!nextOp) {
          commitTransaction();
          return;
        }
        const { req, fn } = nextOp;
        try {
          req.result = fn();
          req.onsuccess?.({ target: req });
        } catch (err) {
          req.error = err;
          let stopped = false;
          const event = {
            target: req,
            stopPropagation() {
              stopped = true;
            },
          };
          req.onerror?.(event);
          if (!aborted && !finished) {
            tx.error = err;
            aborted = true;
            staged = null;
            finished = true;
            resolveChainGate?.();
            queueMicrotask(() => {
              if (!stopped) tx.onerror?.({ target: tx });
              tx.onabort?.({ target: tx });
            });
            return;
          }
        }
        drainQueue();
      });
    }

    function scheduleRequest(fn) {
      if (aborted || finished) {
        throw new DOMException("Transaction is inactive or aborted", "TransactionInactiveError");
      }
      const req = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
      };
      queuedOps.push({ req, fn });
      if (started) drainQueue();
      return req;
    }

    function getStore(storeName) {
      return staged.get(storeName);
    }

    function makeStoreView(storeName) {
      return {
        get indexNames() {
          return makeDomStringList((staged ?? state.stores).get(storeName).indexes.keys());
        },
        get(key) {
          return scheduleRequest(() => cloneValue(getStore(storeName).data.get(key)));
        },
        getAll() {
          return scheduleRequest(() => Array.from(getStore(storeName).data.values(), cloneValue));
        },
        put(value) {
          if (mode !== "readwrite") throw new DOMException("Readonly transaction", "ReadOnlyError");
          return scheduleRequest(() => {
            const store = getStore(storeName);
            writeCount += 1;
            const injected = faults.failOnWrite?.({
              storeName,
              value: cloneValue(value),
              txOpCount: writeCount,
            });
            if (injected) throw injected;
            const key = getByKeyPath(value, store.keyPath);
            if (key === undefined || key === null) throw new DOMException("Invalid key", "DataError");
            store.data.set(key, cloneValue(value));
            return key;
          });
        },
        index(idxName) {
          const storeMeta = (staged ?? state.stores).get(storeName);
          const idx = storeMeta.indexes.get(idxName);
          if (!idx) throw new DOMException(`Index ${idxName} not found`, "NotFoundError");
          return {
            getAll(query) {
              return scheduleRequest(() => {
                const store = getStore(storeName);
                const out = [];
                for (const val of store.data.values()) {
                  if (query === undefined || val[idx.keyPath] === query) out.push(cloneValue(val));
                }
                return out;
              });
            },
          };
        },
      };
    }

    const start = () => {
      if (aborted || finished) {
        resolveChainGate?.();
        return;
      }
      staged = snapshotStores(state.stores);
      started = true;
      drainQueue();
    };

    if (mode === "readwrite") {
      const prev = state.writeChain;
      let gate;
      const donePromise = new Promise((resolve) => {
        gate = resolve;
      });
      resolveChainGate = gate;
      state.writeChain = prev.then(() => {
        start();
        return donePromise;
      });
    } else {
      queueMicrotask(start);
    }

    return tx;
  }

  return {
    faults,
    databases,
    open(name, version = 1) {
      if (faults.openThrows) throw faults.openThrows;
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
        if (faults.openBlocked) {
          req.onblocked?.({ target: req });
          return;
        }
        if (version > state.version) {
          for (const existingHandle of [...state.openConnections]) {
            existingHandle.onversionchange?.({ oldVersion: state.version, newVersion: version });
          }
          const workingStores = snapshotStores(state.stores);
          const oldVersion = state.version;
          const upgradeHandle = createDatabaseHandle(state, true, workingStores);
          let upgradeAborted = false;
          const upgradeTx = {
            error: null,
            onabort: null,
            onerror: null,
            objectStore(storeName) {
              const s = workingStores.get(storeName);
              return {
                getAll: () => ({ onsuccess: null, onerror: null, result: Array.from(s.data.values(), cloneValue) }),
              };
            },
            abort() {
              upgradeAborted = true;
              if (!upgradeTx.error) upgradeTx.error = new DOMException("Upgrade aborted", "AbortError");
              upgradeTx.onabort?.({ target: upgradeTx });
            },
          };

          req.result = upgradeHandle;
          req.transaction = upgradeTx;
          try {
            req.onupgradeneeded?.({ oldVersion, newVersion: version, target: req });
            if (faults.failUpgrade) {
              upgradeTx.error =
                typeof faults.failUpgrade === "function"
                  ? faults.failUpgrade()
                  : new DOMException("Upgrade storage failed", "QuotaExceededError");
              upgradeAborted = true;
            }
          } catch (err) {
            upgradeTx.error = err;
            upgradeAborted = true;
          }

          if (upgradeAborted) {
            req.result = null;
            req.transaction = null;
            req.error = upgradeTx.error ?? new DOMException("Upgrade aborted", "AbortError");
            req.onerror?.({ target: req });
            return;
          }

          state.stores = workingStores;
          state.version = version;
          req.transaction = null;
        }

        const handle = createDatabaseHandle(state, false);
        state.openConnections.add(handle);
        req.result = handle;
        req.onsuccess?.({ target: req });
      });

      return req;
    },
    deleteDatabase(name) {
      const state = databases.get(name);
      const req = { onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => {
        if (state) {
          for (const handle of [...state.openConnections]) {
            handle.onversionchange?.({ oldVersion: state.version, newVersion: null });
          }
          databases.delete(name);
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

let fakeIdb;

beforeEach(() => {
  fakeIdb = makeFakeIndexedDB();
  globalThis.indexedDB = fakeIdb;
});

afterEach(() => {
  delete globalThis.indexedDB;
});

test("create, get, and list handle folders and files with exact schema and cloning", async () => {
  assert.deepEqual(await list(), []);
  assert.equal(await get("nonexistent"), null);
  assert.equal(await get(null), null);
  assert.equal(await get(""), null);

  const folder = await create({ name: "  Math Labs  " });
  assert.deepEqual(Object.keys(folder).sort(), [
    "createdAt",
    "id",
    "name",
    "parentId",
    "record",
    "revision",
    "trashed",
    "updatedAt",
  ]);
  assert.equal(folder.name, "Math Labs");
  assert.equal(folder.parentId, null);
  assert.equal(folder.record, null);
  assert.equal(folder.trashed, false);
  assert.equal(folder.revision, 1);
  assert.equal(typeof folder.id, "string");
  assert.ok(folder.id.length > 0);
  assert.equal(typeof folder.createdAt, "number");
  assert.equal(folder.updatedAt, folder.createdAt);

  const inputRecord = { kind: "matrix", version: 1, rows: [[1, 2], [3, 4]] };
  const file = await create({ name: "RREF Demo", parentId: folder.id, record: inputRecord });
  assert.equal(file.parentId, folder.id);
  assert.deepEqual(file.record, { kind: "matrix", version: 1, rows: [[1, 2], [3, 4]] });
  assert.equal(file.revision, 1);

  // Mutating input or returned records must not leak into stored data.
  inputRecord.rows[0][0] = 999;
  file.record.rows[1][1] = 888;

  const emptyRecordFile = await create({ name: "Empty Record", record: {} });
  assert.deepEqual(emptyRecordFile.record, {});

  const fetched = await get(file.id);
  assert.deepEqual(fetched.record, { kind: "matrix", version: 1, rows: [[1, 2], [3, 4]] });

  const all = await list();
  assert.equal(all.length, 3);
  assert.deepEqual(
    all.map((item) => item.id).sort(),
    [folder.id, file.id, emptyRecordFile.id].sort(),
  );
});

test("create validates name, parentId, and JSON object record", async () => {
  await assert.rejects(() => create(), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: "" }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: "   " }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: "bad\0name" }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: 123 }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: "bad-parent", parentId: "" }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: "missing-parent", parentId: "nope" }), { code: "NOT_FOUND" });

  // Non-object or non-JSON records are rejected.
  await assert.rejects(() => create({ name: "str", record: "text" }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: "arr", record: [1, 2] }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: "date", record: new Date() }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: "fn", record: { f: () => {} } }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => create({ name: "nan", record: { x: NaN } }), { code: "VALIDATION_ERROR" });

  const circular = {};
  circular.self = circular;
  await assert.rejects(() => create({ name: "circ", record: circular }), { code: "VALIDATION_ERROR" });

  // Shared non-circular references inside JSON objects are fine.
  const row = [1, 2];
  const dag = await create({ name: "DAG", record: { a: row, b: row } });
  assert.deepEqual(dag.record, { a: [1, 2], b: [1, 2] });

  // Files cannot act as parents.
  await assert.rejects(() => create({ name: "under-file", parentId: dag.id }), {
    code: "INVALID_PARENT",
  });
});

test("duplicate names are blocked within the same active folder, allowed across folders or when trashed", async () => {
  const folderA = await create({ name: "Algebra" });
  const folderB = await create({ name: "Calculus" });
  const notes = await create({ name: "Notes", parentId: folderA.id, record: { text: "v1" } });

  // Exact and case/whitespace variants collide in same parent.
  await assert.rejects(
    () => create({ name: "Notes", parentId: folderA.id, record: { text: "v2" } }),
    { code: "DUPLICATE_NAME" },
  );
  await assert.rejects(
    () => create({ name: "  notes  ", parentId: folderA.id }),
    { code: "DUPLICATE_NAME" },
  );

  // Same name in another folder or root is allowed.
  const notesB = await create({ name: "Notes", parentId: folderB.id, record: { text: "calc" } });
  const notesRoot = await create({ name: "Notes", record: { text: "root" } });
  assert.equal(notesB.parentId, folderB.id);
  assert.equal(notesRoot.parentId, null);

  // Renaming same item's casing succeeds.
  const recased = await update(notes.id, 1, { name: "notes" });
  assert.equal(recased.name, "notes");

  // Moving notesB into folderA collides with notes.
  await assert.rejects(() => update(notesB.id, 1, { parentId: folderA.id }), {
    code: "DUPLICATE_NAME",
  });

  // Trashing notes frees the name in folderA.
  await update(notes.id, 2, { trashed: true });
  const replacement = await create({ name: "Notes", parentId: folderA.id, record: { text: "new" } });
  assert.equal(replacement.trashed, false);

  // Restoring old notes while replacement is active fails with DUPLICATE_NAME.
  await assert.rejects(() => update(notes.id, 3, { trashed: false }), {
    code: "DUPLICATE_NAME",
  });
  assert.equal((await get(notes.id)).trashed, true);

  // Restoring with a non-colliding rename succeeds atomically.
  const restored = await update(notes.id, 3, { trashed: false, name: "Notes (old)" });
  assert.equal(restored.trashed, false);
  assert.equal(restored.name, "Notes (old)");
});

test("folder moves reject self-cycles and descendant cycles while preserving state", async () => {
  const a = await create({ name: "A" });
  const b = await create({ name: "B", parentId: a.id });
  const c = await create({ name: "C", parentId: b.id });
  const leaf = await create({ name: "leaf", parentId: c.id, record: { x: 1 } });

  await assert.rejects(() => update(a.id, 1, { parentId: a.id }), { code: "CYCLE_DETECTED" });
  await assert.rejects(() => update(a.id, 1, { parentId: b.id }), { code: "CYCLE_DETECTED" });
  await assert.rejects(() => update(a.id, 1, { parentId: c.id }), { code: "CYCLE_DETECTED" });
  await assert.rejects(() => update(a.id, 1, { parentId: leaf.id }), { code: "INVALID_PARENT" });

  // Original hierarchy remains intact.
  assert.equal((await get(a.id)).revision, 1);
  assert.equal((await get(a.id)).parentId, null);

  // Valid reparenting: move C to root, then move A under C.
  const cMoved = await update(c.id, 1, { parentId: null });
  assert.equal(cMoved.parentId, null);
  const aMoved = await update(a.id, 1, { parentId: c.id });
  assert.equal(aMoved.parentId, c.id);
});

test("trash and restore cascade cleanly across nested folders and handle orphaned parents", async () => {
  const rootFolder = await create({ name: "Project" });
  const subFolder = await create({ name: "Sub", parentId: rootFolder.id });
  const activeDoc = await create({ name: "Active", parentId: subFolder.id, record: { n: 1 } });
  const preTrashed = await create({ name: "Old", parentId: subFolder.id, record: { n: 0 } });

  // Individually trash preTrashed before trashing the parent folder.
  await update(preTrashed.id, 1, { trashed: true });

  // Trashing rootFolder cascades to active descendants, not already-trashed ones.
  const trashedRoot = await update(rootFolder.id, 1, { trashed: true });
  assert.equal(trashedRoot.trashed, true);
  assert.equal((await get(subFolder.id)).trashed, true);
  assert.equal((await get(activeDoc.id)).trashed, true);
  assert.equal((await get(preTrashed.id)).revision, 2);

  // Cannot create or move active items inside a trashed folder.
  await assert.rejects(() => create({ name: "Nope", parentId: subFolder.id }), {
    code: "PARENT_TRASHED",
  });

  // Explicit restore into a trashed parent must fail.
  await assert.rejects(
    () => update(activeDoc.id, 2, { trashed: false, parentId: subFolder.id }),
    { code: "PARENT_TRASHED" },
  );

  // List still returns trashed items.
  assert.equal((await list()).filter((item) => item.trashed).length, 4);

  // Restoring rootFolder restores cascade-trashed descendants, leaving preTrashed in Trash.
  const restoredRoot = await update(rootFolder.id, 2, { trashed: false });
  assert.equal(restoredRoot.trashed, false);
  assert.equal((await get(subFolder.id)).trashed, false);
  assert.equal((await get(activeDoc.id)).trashed, false);
  assert.equal((await get(preTrashed.id)).trashed, true);

  // Renaming a cascade-trashed descendant while in Trash preserves its restore linkage with parent.
  await update(rootFolder.id, 3, { trashed: true });
  const renamedSub = await update(subFolder.id, 4, { name: "Sub Renamed" });
  assert.equal(renamedSub.trashed, true);
  await update(rootFolder.id, 4, { trashed: false });
  assert.equal((await get(subFolder.id)).trashed, false);
  assert.equal((await get(subFolder.id)).name, "Sub Renamed");
  assert.equal((await get(activeDoc.id)).trashed, false);

  // Trash rootFolder again, then restore subFolder alone: since rootFolder is still trashed,
  // subFolder is restored to root (parentId: null) along with activeDoc inside it.
  await update(rootFolder.id, 5, { trashed: true });
  const subCurrent = await get(subFolder.id);
  const restoredSub = await update(subFolder.id, subCurrent.revision, { trashed: false });
  assert.equal(restoredSub.trashed, false);
  assert.equal(restoredSub.parentId, null);
  assert.equal((await get(activeDoc.id)).trashed, false);
  assert.equal((await get(activeDoc.id)).parentId, subFolder.id);
  assert.equal((await get(rootFolder.id)).trashed, true);
});

test("folder restore rolls back all descendants if restoring creates a duplicate name", async () => {
  const folder = await create({ name: "Workspace" });
  const doc = await create({ name: "Main", parentId: folder.id, record: { v: 1 } });

  await update(folder.id, 1, { trashed: true });
  await create({ name: "Workspace" }); // collides at root when trying to restore old folder

  await assert.rejects(() => update(folder.id, 2, { trashed: false }), {
    code: "DUPLICATE_NAME",
  });

  // Both folder and descendant must remain trashed at revision 2.
  const folderAfter = await get(folder.id);
  const docAfter = await get(doc.id);
  assert.equal(folderAfter.trashed, true);
  assert.equal(folderAfter.revision, 2);
  assert.equal(docAfter.trashed, true);
  assert.equal(docAfter.revision, 2);
});

test("optimistic concurrency conflicts and full revision history", async () => {
  const doc = await create({ name: "Draft", record: { step: 1 } });
  assert.equal(doc.revision, 1);

  // Concurrent updates against revision 1: exactly one succeeds, one fails with CONFLICT.
  const results = await Promise.allSettled([
    update(doc.id, 1, { name: "Draft A", record: { step: 2 } }),
    update(doc.id, 1, { name: "Draft B", record: { step: 3 } }),
  ]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "CONFLICT");

  // Concurrent creates with identical name: exactly one succeeds, one fails with DUPLICATE_NAME.
  const createResults = await Promise.allSettled([
    create({ name: "UniqueName", record: { n: 1 } }),
    create({ name: "UniqueName", record: { n: 2 } }),
  ]);
  assert.equal(createResults.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(createResults.filter((r) => r.status === "rejected")[0].reason.code, "DUPLICATE_NAME");

  // Patch validation guards.
  await assert.rejects(() => update(doc.id, 2, { unknown: true }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => update(doc.id, 2, { revision: 99 }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => update(doc.id, 2, { record: null }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => update(doc.id, 2, { trashed: "yes" }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => update(doc.id, 1.5, { name: "x" }), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => update("missing", 1, { name: "x" }), { code: "NOT_FOUND" });

  const folder = await create({ name: "Folder" });
  await assert.rejects(() => update(folder.id, 1, { record: { illegal: true } }), {
    code: "VALIDATION_ERROR",
  });

  // Push history past 10 revisions to verify numeric sorting (not lexicographic "10" < "2").
  let current = await get(doc.id);
  for (let i = current.revision + 1; i <= 11; i++) {
    current = await update(doc.id, current.revision, { record: { step: i } });
  }
  assert.equal(current.revision, 11);

  const hist = await history(doc.id);
  assert.deepEqual(
    hist.map((entry) => entry.revision),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  );
  assert.equal(hist[0].name, "Draft");
  assert.deepEqual(hist[0].record, { step: 1 });
  assert.deepEqual(hist[10].record, { step: 11 });
  assert.deepEqual(await history("missing"), []);

  // Mutating returned history does not affect persisted history.
  hist[0].record.step = 9999;
  assert.deepEqual((await history(doc.id))[0].record, { step: 1 });
});

test("atomic rollback on QuotaExceededError and interrupted writes mid-transaction", async () => {
  const folder = await create({ name: "RootFolder" });
  const c1 = await create({ name: "Child1", parentId: folder.id, record: { k: 1 } });
  const c2 = await create({ name: "Child2", parentId: folder.id, record: { k: 2 } });

  // Case 1: create() succeeds writing items, then hits QuotaExceededError writing revisions.
  fakeIdb.faults.failOnWrite = ({ storeName }) =>
    storeName === "revisions" ? new DOMException("Storage full", "QuotaExceededError") : null;

  await assert.rejects(() => create({ name: "Uncommitted", record: { big: true } }), {
    code: "STORAGE_QUOTA",
  });
  fakeIdb.faults.failOnWrite = null;
  assert.equal((await list()).some((item) => item.name === "Uncommitted"), false);

  // Case 2: update() writes items first, then fails mid-cascade on revisions/2nd item (interrupted write).
  let writes = 0;
  fakeIdb.faults.failOnWrite = () => {
    writes += 1;
    return writes === 3 ? new DOMException("Write interrupted", "AbortError") : null;
  };

  await assert.rejects(() => update(folder.id, 1, { trashed: true }), {
    code: "TRANSACTION_ABORTED",
  });
  fakeIdb.faults.failOnWrite = null;

  // All 3 items and their histories must remain completely rolled back.
  assert.equal((await get(folder.id)).trashed, false);
  assert.equal((await get(folder.id)).revision, 1);
  assert.equal((await get(c1.id)).trashed, false);
  assert.equal((await get(c1.id)).revision, 1);
  assert.equal((await get(c2.id)).trashed, false);
  assert.equal((await get(c2.id)).revision, 1);
  assert.equal((await history(folder.id)).length, 1);
  assert.equal((await history(c1.id)).length, 1);

  // Case 3: commit-time QuotaExceededError rolls back staged writes.
  fakeIdb.faults.failOnCommit = () => new DOMException("Quota exceeded at commit", "QuotaExceededError");
  await assert.rejects(() => update(c1.id, 1, { record: { k: 99 } }), { code: "STORAGE_QUOTA" });
  fakeIdb.faults.failOnCommit = null;

  const afterCommitFail = await get(c1.id);
  assert.equal(afterCommitFail.revision, 1);
  assert.deepEqual(afterCommitFail.record, { k: 1 });
  assert.equal((await history(c1.id)).length, 1);
});

test("database versioning, failed migration rollback, blocked/unavailable handling, and deleteDatabase reopen", async () => {
  const item = await create({ name: "Preserved", record: { ok: true } });

  // Verify database version and stores were created.
  const dbState = fakeIdb.databases.get(DRIVE_DB_NAME);
  assert.equal(dbState.version, DRIVE_DB_VERSION);
  assert.ok(dbState.stores.has("items"));
  assert.ok(dbState.stores.has("revisions"));

  // deleteDatabase fires versionchange so cached handle closes cleanly and next op reopens.
  await new Promise((resolve) => {
    const req = fakeIdb.deleteDatabase(DRIVE_DB_NAME);
    req.onsuccess = resolve;
  });
  assert.deepEqual(await list(), []);
  await create({ name: "AfterDelete", record: { fresh: true } });
  assert.equal((await list()).length, 1);

  // Failed upgrade preserves version 0 and rolls back cleanly, then succeeds once cleared.
  const freshIdb = makeFakeIndexedDB({ failUpgrade: true });
  globalThis.indexedDB = freshIdb;
  await assert.rejects(() => list(), { code: "STORAGE_QUOTA" });
  assert.equal(freshIdb.databases.get(DRIVE_DB_NAME).version, 0);
  assert.equal(freshIdb.databases.get(DRIVE_DB_NAME).stores.size, 0);

  freshIdb.faults.failUpgrade = false;
  assert.deepEqual(await list(), []);
  assert.equal(freshIdb.databases.get(DRIVE_DB_NAME).version, DRIVE_DB_VERSION);

  // Blocked open rejects without hanging.
  globalThis.indexedDB = makeFakeIndexedDB({ openBlocked: true });
  await assert.rejects(() => list(), { code: "STORAGE_BLOCKED" });

  // Unavailable IndexedDB rejects cleanly and recovers when restored.
  globalThis.indexedDB = undefined;
  await assert.rejects(() => list(), { code: "STORAGE_UNAVAILABLE" });

  globalThis.indexedDB = makeFakeIndexedDB({ openThrows: new Error("SecurityError") });
  await assert.rejects(() => get(item.id), { code: "STORAGE_UNAVAILABLE" });

  globalThis.indexedDB = fakeIdb;
  assert.equal((await list()).length, 1);

  // Unexpectedly closed DB handle (InvalidStateError) recovers transparently on next operation.
  for (const conn of [...fakeIdb.databases.get(DRIVE_DB_NAME).openConnections]) {
    conn.closed = true;
  }
  assert.equal((await list()).length, 1);
});
