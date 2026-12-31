// Dependency-free unit and integration tests for core/storage/drive-store.js using a transactional
// in-memory IndexedDB fake (with atomic rollback, serialization, upgrades, and fault injection).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  DRIVE_DB_NAME,
  DRIVE_DB_VERSION,
  MAX_REVISIONS_PER_ITEM,
  DriveError,
  list,
  get,
  create,
  update,
  history,
  restoreRevision,
  restoreRevisionAsCopy,
  inspectHealth,
  purgeTrashed,
  purgeCorruptRows,
  applySyncedUpdate,
} from "../core/storage/drive-store.js";
import { makeFakeIndexedDB } from "./helpers/fake-idb.js";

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

test("restoreRevision creates monotonic revisions, respects options, validates errors, and rolls back on fault", async () => {
  const folderA = await create({ name: "Folder A" });
  const folderB = await create({ name: "Folder B" });
  const doc = await create({
    name: "Spec v1",
    parentId: folderA.id,
    record: { version: 1, type: "note", data: { text: "alpha" } },
  });
  const rev2 = await update(doc.id, 1, {
    name: "Spec v2",
    parentId: folderB.id,
    record: { version: 1, type: "note", data: { text: "beta" } },
  });
  const rev3 = await update(doc.id, rev2.revision, {
    name: "Spec v3",
    record: { version: 1, type: "note", data: { text: "gamma" } },
  });
  assert.equal(rev3.revision, 3);

  // Restore rev 1 keeping current parent (default restoreName: true, restoreParent: false).
  const restored = await restoreRevision(doc.id, 3, 1);
  assert.deepEqual(Object.keys(restored).sort(), [
    "createdAt",
    "id",
    "name",
    "parentId",
    "record",
    "revision",
    "trashed",
    "updatedAt",
  ]);
  assert.equal(restored.revision, 4);
  assert.equal(restored.name, "Spec v1");
  assert.equal(restored.parentId, folderB.id);
  assert.deepEqual(restored.record, { version: 1, type: "note", data: { text: "alpha" } });
  assert.ok(restored.updatedAt >= rev3.updatedAt);

  // Restore rev 2 with restoreName: false and restoreParent: true.
  const keepName = await restoreRevision(doc.id, 4, 2, {
    restoreName: false,
    restoreParent: true,
  });
  assert.equal(keepName.revision, 5);
  assert.equal(keepName.name, "Spec v1");
  assert.equal(keepName.parentId, folderB.id);
  assert.deepEqual(keepName.record, { version: 1, type: "note", data: { text: "beta" } });

  // Restore rev 1 with restoreParent: true when folderA is active moves back to folderA.
  const movedBack = await restoreRevision(doc.id, 5, 1, { restoreParent: true });
  assert.equal(movedBack.revision, 6);
  assert.equal(movedBack.parentId, folderA.id);

  // If original parent folderA is later trashed, restoreParent: true falls back safely to root (null).
  const movedOut = await update(doc.id, 6, { parentId: folderB.id });
  await update(folderA.id, folderA.revision, { trashed: true });
  const fallbackRoot = await restoreRevision(doc.id, movedOut.revision, 1, { restoreParent: true });
  assert.equal(fallbackRoot.parentId, null);
  assert.equal(fallbackRoot.revision, 8);

  // History preserves all 8 monotonic revisions.
  const hist = await history(doc.id);
  assert.deepEqual(
    hist.map((h) => h.revision),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );

  // Stale expectedRevision -> CONFLICT.
  await assert.rejects(() => restoreRevision(doc.id, 7, 1), { code: "CONFLICT" });
  // Missing item or missing target revision -> NOT_FOUND.
  await assert.rejects(() => restoreRevision("missing-id", 1, 1), { code: "NOT_FOUND" });
  await assert.rejects(() => restoreRevision(doc.id, 8, 999), { code: "NOT_FOUND" });
  // Invalid inputs -> VALIDATION_ERROR.
  await assert.rejects(() => restoreRevision("", 8, 1), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => restoreRevision(doc.id, 8, 0), { code: "VALIDATION_ERROR" });

  // Duplicate name collision at destination -> DUPLICATE_NAME with no mutation.
  await create({ name: "Spec v2", parentId: null, record: { version: 1, type: "note", data: { text: "other" } } });
  await assert.rejects(() => restoreRevision(doc.id, 8, 2, { restoreName: true }), {
    code: "DUPLICATE_NAME",
  });
  assert.equal((await get(doc.id)).revision, 8);

  // Trashed item cannot have a revision restored until un-trashed.
  const trashed = await update(doc.id, 8, { trashed: true });
  await assert.rejects(() => restoreRevision(doc.id, trashed.revision, 1), {
    code: "VALIDATION_ERROR",
  });
  const untrashed = await update(doc.id, trashed.revision, { trashed: false });

  // Folder/file kind mismatch in stored revision -> VALIDATION_ERROR.
  fakeIdb.injectRawItem(
    {
      key: `${doc.id}:99`,
      itemId: doc.id,
      revision: 99,
      name: "Fake Folder Rev",
      parentId: null,
      record: null,
      trashed: false,
      createdAt: doc.createdAt,
      updatedAt: Date.now(),
    },
    DRIVE_DB_NAME,
    "revisions",
  );
  await assert.rejects(() => restoreRevision(doc.id, untrashed.revision, 99), {
    code: "VALIDATION_ERROR",
  });

  // Fault injection mid-restore rolls back atomically.
  const beforeFault = await get(doc.id);
  const histLenBefore = (await history(doc.id)).length;
  fakeIdb.faults.failOnWrite = ({ storeName }) =>
    storeName === "revisions" ? new DOMException("Storage full", "QuotaExceededError") : null;
  await assert.rejects(() => restoreRevision(doc.id, beforeFault.revision, 1), {
    code: "STORAGE_QUOTA",
  });
  fakeIdb.faults.failOnWrite = null;
  assert.equal((await get(doc.id)).revision, beforeFault.revision);
  assert.equal((await history(doc.id)).length, histLenBefore);
});

test("restoreRevisionAsCopy creates independent rev-1 copies with unique names and guards folders", async () => {
  const folder = await create({ name: "Labs" });
  const otherFolder = await create({ name: "Archive" });
  const file = await create({
    name: "Notes",
    parentId: folder.id,
    record: { version: 1, type: "note", data: { text: "v1" } },
  });
  await update(file.id, 1, { record: { version: 1, type: "note", data: { text: "v2" } } });

  // Default destination inherits current item's active parent and generates unique (rev N) name.
  const copy1 = await restoreRevisionAsCopy(file.id, 1);
  assert.notEqual(copy1.id, file.id);
  assert.equal(copy1.revision, 1);
  assert.equal(copy1.parentId, folder.id);
  assert.equal(copy1.name, "Notes (rev 1)");
  assert.deepEqual(copy1.record, { version: 1, type: "note", data: { text: "v1" } });
  assert.equal((await history(copy1.id)).length, 1);

  // Second copy auto-increments suffix cleanly.
  const copy2 = await restoreRevisionAsCopy(file.id, 1);
  assert.equal(copy2.name, "Notes (rev 1 2)");
  assert.equal(copy2.parentId, folder.id);

  // Explicit name and parentId.
  const copy3 = await restoreRevisionAsCopy(file.id, 1, {
    name: "Saved Snapshot",
    parentId: otherFolder.id,
  });
  assert.equal(copy3.name, "Saved Snapshot");
  assert.equal(copy3.parentId, otherFolder.id);

  // Explicit duplicate name rejects with DUPLICATE_NAME.
  await assert.rejects(
    () => restoreRevisionAsCopy(file.id, 1, { name: "Saved Snapshot", parentId: otherFolder.id }),
    { code: "DUPLICATE_NAME" },
  );

  // Trashed source item falls back to root (parentId: null) when parentId omitted.
  await update(file.id, 2, { trashed: true });
  const copyFromTrashed = await restoreRevisionAsCopy(file.id, 1);
  assert.equal(copyFromTrashed.parentId, null);
  assert.equal(copyFromTrashed.name, "Notes (rev 1)");

  // Folder snapshot rejected; missing revision rejected.
  await assert.rejects(() => restoreRevisionAsCopy(folder.id, 1), { code: "VALIDATION_ERROR" });
  await assert.rejects(() => restoreRevisionAsCopy(file.id, 42), { code: "NOT_FOUND" });
});

test("revision retention caps history at MAX_REVISIONS_PER_ITEM while preserving rev 1 and newest revisions", async () => {
  assert.equal(MAX_REVISIONS_PER_ITEM, 50);

  let doc = await create({ name: "Iterative", record: { step: 1 } });
  for (let rev = 2; rev <= 50; rev++) {
    doc = await update(doc.id, doc.revision, { record: { step: rev } });
  }
  assert.equal(doc.revision, 50);
  const atCap = await history(doc.id);
  assert.equal(atCap.length, 50);
  assert.equal(atCap[0].revision, 1);
  assert.equal(atCap[49].revision, 50);

  // Advance past 50 to rev 55: rev 1 + newest 49 ([7..55]) must be retained.
  for (let rev = 51; rev <= 55; rev++) {
    doc = await update(doc.id, doc.revision, { record: { step: rev } });
  }
  assert.equal(doc.revision, 55);
  const pruned = await history(doc.id);
  assert.equal(pruned.length, MAX_REVISIONS_PER_ITEM);
  assert.equal(pruned[0].revision, 1);
  assert.equal(pruned[1].revision, 7);
  assert.equal(pruned[pruned.length - 1].revision, 55);

  // Pruned intermediate revision is no longer restorable, while rev 1 still is!
  await assert.rejects(() => restoreRevision(doc.id, doc.revision, 2), { code: "NOT_FOUND" });
  const restoredFromOne = await restoreRevision(doc.id, doc.revision, 1);
  assert.equal(restoredFromOne.revision, 56);
  assert.deepEqual(restoredFromOne.record, { step: 1 });

  const afterRestore = await history(doc.id);
  assert.equal(afterRestore.length, MAX_REVISIONS_PER_ITEM);
  assert.equal(afterRestore[0].revision, 1);
  assert.equal(afterRestore[1].revision, 8);
  assert.equal(afterRestore[afterRestore.length - 1].revision, 56);

  // applySyncedUpdate also enforces retention when revision exceeds MAX_REVISIONS_PER_ITEM.
  const synced = await applySyncedUpdate({
    serverKey: "https://sync.example.com",
    serverRevision: 57,
    remoteItem: {
      ...restoredFromOne,
      record: { step: 57 },
      updatedAt: restoredFromOne.updatedAt + 10,
    },
  });
  assert.equal(synced.item.revision, 57);
  const afterSync = await history(doc.id);
  assert.equal(afterSync.length, MAX_REVISIONS_PER_ITEM);
  assert.equal(afterSync[0].revision, 1);
  assert.equal(afterSync[1].revision, 9);
  assert.equal(afterSync[afterSync.length - 1].revision, 57);
});

test("inspectHealth, fail-closed purgeTrashed, and purgeCorruptRows manage storage integrity", async () => {
  const emptyHealth = await inspectHealth();
  assert.deepEqual(emptyHealth, {
    activeCount: 0,
    trashedCount: 0,
    folderCount: 0,
    fileCount: 0,
    revisionCount: 0,
    corruptItemCount: 0,
    corruptRevisionCount: 0,
    orphanedRevisionCount: 0,
    approxBytes: 0,
    latestUpdatedAt: null,
  });

  const folder = await create({ name: "Work" });
  const activeFile = await create({ name: "Keep", parentId: folder.id, record: { n: 1 } });
  const trashA = await create({ name: "TrashA", record: { n: 2 } });
  const trashB = await create({ name: "TrashB", record: { n: 3 } });
  await update(trashA.id, 1, { record: { n: 22 } });
  await update(trashA.id, 2, { trashed: true });
  await update(trashB.id, 1, { trashed: true });

  // Inject corrupt item, corrupt revision, and orphaned revision.
  fakeIdb.injectRawItem(
    { id: "bad-item", name: "   ", parentId: null, record: null, trashed: false, revision: 1, createdAt: 1, updatedAt: 1 },
    DRIVE_DB_NAME,
    "items",
  );
  fakeIdb.injectRawItem(
    { key: "bad-rev", itemId: activeFile.id, revision: 0, name: "Bad", parentId: null, record: null, trashed: false, createdAt: 1, updatedAt: 1 },
    DRIVE_DB_NAME,
    "revisions",
  );
  fakeIdb.injectRawItem(
    { key: "ghost-item:1", itemId: "ghost-item", revision: 1, name: "Ghost", parentId: null, record: { a: 1 }, trashed: false, createdAt: 1, updatedAt: 1 },
    DRIVE_DB_NAME,
    "revisions",
  );

  const health = await inspectHealth();
  assert.equal(health.activeCount, 2);
  assert.equal(health.trashedCount, 2);
  assert.equal(health.folderCount, 1);
  assert.equal(health.fileCount, 1);
  assert.equal(health.corruptItemCount, 1);
  assert.equal(health.corruptRevisionCount, 1);
  assert.equal(health.orphanedRevisionCount, 1);
  // Valid revisions: folder(1) + activeFile(1) + trashA(3) + trashB(2) + ghost(1) = 8.
  assert.equal(health.revisionCount, 8);
  assert.ok(health.approxBytes > 0);
  assert.equal(typeof health.latestUpdatedAt, "number");

  // purgeTrashed fails closed when ANY requested id is active, deleting nothing.
  await assert.rejects(() => purgeTrashed([trashA.id, activeFile.id]), { code: "VALIDATION_ERROR" });
  assert.ok(await get(trashA.id));
  assert.equal((await history(trashA.id)).length, 3);
  await assert.rejects(() => purgeTrashed("not-an-array"), { code: "VALIDATION_ERROR" });

  // Selective purgeTrashed deletes only trashA and all 3 of its revisions.
  const partialPurge = await purgeTrashed([trashA.id]);
  assert.deepEqual(partialPurge, {
    purgedItemCount: 1,
    purgedRevisionCount: 3,
    purgedIds: [trashA.id],
  });
  assert.equal(await get(trashA.id), null);
  assert.deepEqual(await history(trashA.id), []);
  assert.ok(await get(trashB.id));
  assert.ok(await get(activeFile.id));

  // purgeTrashed(null) empties remaining trashed items while keeping active items.
  const fullPurge = await purgeTrashed(null);
  assert.deepEqual(fullPurge, {
    purgedItemCount: 1,
    purgedRevisionCount: 2,
    purgedIds: [trashB.id],
  });
  assert.equal(await get(trashB.id), null);
  assert.deepEqual(await history(trashB.id), []);
  assert.ok(await get(folder.id));
  assert.ok(await get(activeFile.id));

  // purgeCorruptRows deletes ONLY corrupt items, corrupt revisions, and orphaned revisions.
  const cleaned = await purgeCorruptRows();
  assert.deepEqual(cleaned, {
    removedCorruptItems: 1,
    removedCorruptRevisions: 1,
    removedOrphanedRevisions: 1,
  });

  const healthyAfter = await inspectHealth();
  assert.equal(healthyAfter.activeCount, 2);
  assert.equal(healthyAfter.trashedCount, 0);
  assert.equal(healthyAfter.corruptItemCount, 0);
  assert.equal(healthyAfter.corruptRevisionCount, 0);
  assert.equal(healthyAfter.orphanedRevisionCount, 0);
  assert.equal(healthyAfter.revisionCount, 2);
});
