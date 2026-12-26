// Tests for core/storage/storage.js, with a tiny stand-in for the browser's localStorage.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const store = new Map();
let full = false;
let blockedRead = false;
globalThis.localStorage = {
  getItem: (key) => {
    if (blockedRead) throw new Error("SecurityError");
    return store.has(key) ? store.get(key) : null;
  },
  setItem: (key, value) => {
    if (full || blockedRead) throw new Error(blockedRead ? "SecurityError" : "QuotaExceededError");
    store.set(key, String(value));
  },
};
const {
  StorageConflictError,
  ConflictError,
  isConflictError,
  getRevision,
  load,
  loadRecord,
  save,
  saveRecord,
} = await import("../core/storage/storage.js");

beforeEach(() => {
  store.clear();
  full = false;
  blockedRead = false;
});

test("save then load round-trips, under the christopia: prefix", async () => {
  await save("guestbook", [{ name: "Ana", message: "hi" }]);
  assert.ok(store.has("christopia:guestbook"));
  assert.deepEqual(await load("guestbook", []), [{ name: "Ana", message: "hi" }]);
});

test("load returns the fallback when nothing is saved or the JSON is corrupt", async () => {
  assert.deepEqual(await load("missing", ["fallback"]), ["fallback"]);
  store.set("christopia:broken", "{not json");
  assert.deepEqual(await load("broken", []), []);
});

test("save rejects when storage is full, so the page can say 'Not saved'", async () => {
  full = true;
  await assert.rejects(() => save("guestbook", []));
});

test("legacy fixture data loads unmodified and saves preserve legacy JSON shape", async () => {
  const fixture = JSON.parse(
    readFileSync(new URL("./fixtures/legacy-storage.json", import.meta.url), "utf8"),
  );
  for (const [k, v] of Object.entries(fixture)) store.set(k, JSON.stringify(v));

  const forum = await loadRecord("forum", []);
  const events = await loadRecord("events", []);
  const vault = await loadRecord("journal-vault", null);
  assert.deepEqual(forum.data, fixture["christopia:forum"]);
  assert.deepEqual(events.data, fixture["christopia:events"]);
  assert.deepEqual(vault.data, fixture["christopia:journal-vault"]);
  assert.ok(forum.exists && forum.revision);
  // Reading legacy data must not write or mutate storage.
  assert.equal(store.size, Object.keys(fixture).length);

  const updated = [...forum.data, { id: "t2", title: "Second", replies: [] }];
  const saved = await saveRecord("forum", updated, forum.revision);
  assert.notEqual(saved.revision, forum.revision);
  assert.deepEqual(JSON.parse(store.get("christopia:forum")), updated);
});

test("conflict detection prevents silent overwrites across concurrent instances", async () => {
  await save("forum", [{ id: "t1", title: "Initial", replies: [] }]);

  const tabA = await loadRecord("forum", []);
  const tabB = await loadRecord("forum", []);

  // Tab B saves first.
  const tabBNext = [...tabB.data, { id: "t2", title: "From Tab B", replies: [] }];
  await saveRecord("forum", tabBNext, tabB.revision);

  // Tab A attempts to save with its stale revision.
  const tabANext = [...tabA.data, { id: "t3", title: "From Tab A", replies: [] }];
  await assert.rejects(
    () => saveRecord("forum", tabANext, tabA.revision),
    (err) => {
      assert.ok(err instanceof StorageConflictError);
      assert.equal(ConflictError, StorageConflictError);
      assert.equal(isConflictError(err), true);
      assert.equal(err.code, "CONFLICT");
      assert.equal(err.collection, "forum");
      assert.match(err.message, /forum/);
      assert.match(err.message, /another tab or window/);
      return true;
    },
  );
  // Tab B's data must remain intact.
  assert.deepEqual(await load("forum", []), tabBNext);
});

test("conflict detection catches empty-start races, direct localStorage writes, and ABA updates", async () => {
  // Empty-start race
  const tab1 = await loadRecord("guestbook", []);
  const tab2 = await loadRecord("guestbook", []);
  assert.equal(tab1.exists, false);
  await saveRecord("guestbook", [{ name: "B", message: "first" }], tab2.revision);
  await assert.rejects(() => saveRecord("guestbook", [{ name: "A", message: "second" }], tab1.revision), isConflictError);

  // Direct localStorage write bypassing storage.js
  const loaded = await loadRecord("guestbook", []);
  store.set("christopia:guestbook", JSON.stringify([{ name: "External", message: "edit" }]));
  await assert.rejects(
    () => saveRecord("guestbook", [{ name: "Local", message: "overwrite" }], loaded.revision),
    isConflictError,
  );

  // ABA edit via storage.js (A -> B -> A)
  const fresh = await loadRecord("guestbook", []);
  const rev1 = (await saveRecord("guestbook", [{ name: "X", message: "1" }], fresh.revision)).revision;
  const tabStale = await loadRecord("guestbook", []);
  const rev2 = (await saveRecord("guestbook", [{ name: "Y", message: "2" }], rev1)).revision;
  await saveRecord("guestbook", [{ name: "X", message: "1" }], rev2);
  await assert.rejects(
    () => saveRecord("guestbook", [{ name: "Z", message: "3" }], tabStale.revision),
    isConflictError,
  );
});

test("blocked storage surfaces storage errors rather than false conflicts, and saveRecord requires revision", async () => {
  blockedRead = true;
  const rec = await loadRecord("forum", []);
  assert.deepEqual(rec, { data: [], revision: null, exists: false, status: "blocked" });
  assert.equal(await getRevision("forum"), null);
  await assert.rejects(() => saveRecord("forum", [], rec.revision), /SecurityError/);

  blockedRead = false;
  await assert.rejects(() => saveRecord("forum", []), TypeError);
});

test("loadRecord distinguishes missing, ok, corrupt JSON, invalid shapes/null, and blocked storage", async () => {
  const missing = await loadRecord("forum", []);
  assert.equal(missing.status, "missing");
  assert.equal(missing.exists, false);
  assert.deepEqual(missing.data, []);
  assert.equal(missing.revision, "0:none");

  store.set("christopia:forum", "{not json");
  const corrupt = await loadRecord("forum", []);
  assert.equal(corrupt.status, "corrupt");
  assert.equal(corrupt.exists, true);
  assert.equal(corrupt.revision, null);
  assert.deepEqual(corrupt.data, []);

  store.set("christopia:forum", "");
  assert.equal((await loadRecord("forum", [])).status, "corrupt");

  store.set("christopia:journal-vault", "null");
  const nullRecord = await loadRecord("journal-vault", null);
  assert.equal(nullRecord.status, "invalid");
  assert.equal(nullRecord.exists, true);
  assert.equal(nullRecord.revision, null);
  assert.equal(nullRecord.data, null);

  store.set("christopia:forum", JSON.stringify({ wrong: "object" }));
  const wrongShape = await loadRecord("forum", []);
  assert.equal(wrongShape.status, "invalid");
  assert.equal(wrongShape.exists, true);
  assert.equal(wrongShape.revision, null);

  store.set("christopia:forum-votes", JSON.stringify([1, 2]));
  const wrongObjShape = await loadRecord("forum-votes", {});
  assert.equal(wrongObjShape.status, "invalid");
  assert.equal(wrongObjShape.exists, true);
  assert.equal(wrongObjShape.revision, null);

  store.set("christopia:forum", JSON.stringify([{ bad: true }]));
  const customInvalid = await loadRecord("forum", [], {
    validate: (items) => Array.isArray(items) && items.every((x) => typeof x?.title === "string"),
  });
  assert.equal(customInvalid.status, "invalid");
  assert.equal(customInvalid.exists, true);
  assert.equal(customInvalid.revision, null);

  // saveRecord with revision from corrupt/invalid record must reject and preserve raw value.
  await assert.rejects(() => saveRecord("forum", [], customInvalid.revision), isConflictError);
  assert.equal(store.get("christopia:forum"), JSON.stringify([{ bad: true }]));

  store.set("christopia:forum", JSON.stringify([{ title: "Valid" }]));
  const valid = await loadRecord("forum", [], {
    validate: (items) => Array.isArray(items) && items.every((x) => typeof x?.title === "string"),
  });
  assert.equal(valid.status, "ok");
  assert.equal(valid.exists, true);
  assert.ok(typeof valid.revision === "string" && valid.revision.length > 0);
  assert.deepEqual(valid.data, [{ title: "Valid" }]);

  blockedRead = true;
  const blocked = await loadRecord("forum", []);
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.exists, false);
  assert.equal(blocked.revision, null);
});
