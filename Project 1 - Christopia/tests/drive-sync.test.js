// Unit and integration tests for core/networking/drive-sync.js and core/storage/drive-store.js sync metadata.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  DRIVE_DB_NAME,
  DriveError,
  list,
  get,
  create,
  update,
  history,
  restoreRevision,
  restoreRevisionAsCopy,
  getSyncMeta,
} from "../core/storage/drive-store.js";
import { syncDrive } from "../core/networking/drive-sync.js";
import { makeFakeIndexedDB } from "./helpers/fake-idb.js";

function cloneValue(val) {
  return val === undefined ? undefined : structuredClone(val);
}

function makeMockSyncServer(options = {}) {
  const files = new Map(); // id -> { id, revision, item }
  const mutations = new Map(); // `${id}:${mutationId}` -> { id, revision, item }
  const requests = [];
  const expectedToken = options.token ?? "secret-token";
  let onBeforePut = options.onBeforePut ?? null;
  let onAfterPut = options.onAfterPut ?? null;
  let customGetResponse = options.customGetResponse ?? null;

  function seed(item, revision = 1) {
    files.set(item.id, {
      id: item.id,
      revision,
      item: cloneValue(item),
    });
  }

  async function fetch(url, init = {}) {
    requests.push({
      url,
      init: cloneValue({
        method: init.method,
        cache: init.cache,
        redirect: init.redirect,
        credentials: init.credentials,
        headers: init.headers,
      }),
    });

    const auth = init.headers?.Authorization ?? init.headers?.authorization;
    if (auth !== `Bearer ${expectedToken}`) {
      return {
        ok: false,
        status: 401,
        async json() {
          return { error: "Unauthorized" };
        },
      };
    }

    const parsed = new URL(url);
    if (init.method === "GET" && parsed.pathname.endsWith("/files")) {
      if (customGetResponse) {
        return {
          ok: true,
          status: 200,
          async json() {
            return customGetResponse();
          },
        };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return { files: Array.from(files.values(), cloneValue) };
        },
      };
    }

    if (init.method === "PUT" && parsed.pathname.includes("/files/")) {
      const id = decodeURIComponent(parsed.pathname.split("/files/").pop());
      const body = JSON.parse(init.body);

      if (onBeforePut) {
        await onBeforePut({ id, body, files, mutations });
      }

      const mutKey = `${id}:${body.mutationId}`;
      if (mutations.has(mutKey)) {
        const cached = cloneValue(mutations.get(mutKey));
        if (onAfterPut) await onAfterPut({ id, body, response: cached });
        return {
          ok: true,
          status: 200,
          async json() {
            return cached;
          },
        };
      }

      const existing = files.get(id);
      const currentRev = existing ? existing.revision : 0;
      if (body.expectedRevision !== currentRev) {
        return {
          ok: false,
          status: 409,
          async json() {
            return { error: "Stale revision" };
          },
        };
      }

      const nextRev = currentRev + 1;
      const saved = {
        id,
        revision: nextRev,
        item: cloneValue({ ...body.item, id }),
      };
      files.set(id, saved);
      mutations.set(mutKey, cloneValue(saved));

      if (onAfterPut) {
        await onAfterPut({ id, body, response: cloneValue(saved) });
      }

      return {
        ok: true,
        status: 200,
        async json() {
          return cloneValue(saved);
        },
      };
    }

    return {
      ok: false,
      status: 404,
      async json() {
        return { error: "Not found" };
      },
    };
  }

  return {
    files,
    mutations,
    requests,
    seed,
    fetch,
    setOnBeforePut(fn) {
      onBeforePut = fn;
    },
    setOnAfterPut(fn) {
      onAfterPut = fn;
    },
    setCustomGetResponse(fn) {
      customGetResponse = fn;
    },
  };
}

let origIndexedDB;
let origFetch;

beforeEach(() => {
  origIndexedDB = globalThis.indexedDB;
  origFetch = globalThis.fetch;
  globalThis.indexedDB = makeFakeIndexedDB();
});

afterEach(() => {
  globalThis.indexedDB = origIndexedDB;
  globalThis.fetch = origFetch;
});

test("local-only default: offline CRUD works without fetch or sync metadata", async () => {
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("Network should not be called in local-only mode");
  };

  const folder = await create({ name: "Offline Folder" });
  const file = await create({
    name: "notes.json",
    parentId: folder.id,
    record: { text: "local only" },
  });
  const updated = await update(file.id, file.revision, {
    record: { text: "updated offline" },
  });

  const all = await list();
  assert.equal(all.length, 2);
  assert.equal((await get(file.id)).record.text, "updated offline");
  assert.equal((await history(file.id)).length, 2);
  assert.equal(updated.revision, 2);
  assert.equal(fetchCalled, false);
});

test("validates baseUrl (loopback http or https only), bearer header, no-store cache, and never stores token", async () => {
  const server = makeMockSyncServer({ token: "my-secret-token" });
  globalThis.fetch = server.fetch;

  await assert.rejects(
    () => syncDrive({ baseUrl: "http://example.com/drive", token: "my-secret-token" }),
    (err) => err instanceof DriveError && err.code === "VALIDATION_ERROR",
  );
  await assert.rejects(
    () => syncDrive({ baseUrl: "http://192.168.1.50:8080", token: "my-secret-token" }),
    (err) => err instanceof DriveError && err.code === "VALIDATION_ERROR",
  );
  await assert.rejects(
    () => syncDrive({ baseUrl: "https://user:pass@sync.example.com", token: "my-secret-token" }),
    (err) => err instanceof DriveError && err.code === "VALIDATION_ERROR",
  );
  await assert.rejects(
    () => syncDrive({ baseUrl: "https://sync.example.com", token: "" }),
    (err) => err instanceof DriveError && err.code === "VALIDATION_ERROR",
  );

  await create({ name: "doc.json", record: { ok: true } });

  const res = await syncDrive({ baseUrl: "http://127.0.0.1:8787/", token: "my-secret-token" });
  assert.deepEqual(res, { uploaded: 1, downloaded: 0, conflicts: 0 });

  assert.equal(server.requests.length, 2);
  for (const req of server.requests) {
    assert.equal(req.init.cache, "no-store");
    assert.equal(req.init.redirect, "error");
    assert.equal(req.init.credentials, "omit");
    assert.equal(req.init.headers.Authorization, "Bearer my-secret-token");
    assert.equal("Cache-Control" in req.init.headers, false);
  }

  const meta = await getSyncMeta("http://127.0.0.1:8787");
  assert.equal(JSON.stringify(meta).includes("my-secret-token"), false);
});

test("synthetic disconnect during save and reconnect resumes without duplicates", async () => {
  const server = makeMockSyncServer();
  globalThis.fetch = server.fetch;

  const folder = await create({ name: "Projects" });
  const file = await create({ name: "plan.json", parentId: folder.id, record: { step: 1 } });

  let putAttempts = 0;
  server.setOnBeforePut(({ id }) => {
    putAttempts += 1;
    if (id === file.id && putAttempts === 2) {
      throw new TypeError("Simulated network disconnect mid-save");
    }
  });

  await assert.rejects(
    () => syncDrive({ baseUrl: "http://localhost:3000", token: "secret-token" }),
    (err) => err instanceof DriveError && err.code === "SYNC_NETWORK_ERROR",
  );

  // Folder was uploaded before disconnect; file was not.
  assert.equal(server.files.has(folder.id), true);
  assert.equal(server.files.has(file.id), false);

  // Reconnect: clear fault and sync again.
  server.setOnBeforePut(null);
  const res2 = await syncDrive({ baseUrl: "http://localhost:3000", token: "secret-token" });
  assert.deepEqual(res2, { uploaded: 1, downloaded: 0, conflicts: 0 });
  assert.equal(server.files.size, 2);
  assert.equal(server.files.get(file.id).item.record.step, 1);

  // Subsequent sync is a no-op.
  const res3 = await syncDrive({ baseUrl: "http://localhost:3000", token: "secret-token" });
  assert.deepEqual(res3, { uploaded: 0, downloaded: 0, conflicts: 0 });
});

test("lost acknowledgement retries idempotently without duplicates or false conflicts", async () => {
  const server = makeMockSyncServer();
  globalThis.fetch = server.fetch;

  const file = await create({ name: "journal-note.json", record: { v: 1 } });

  // Server applies PUT and saves mutationId, then connection drops before client gets response.
  let droppedAck = false;
  server.setOnAfterPut(() => {
    if (!droppedAck) {
      droppedAck = true;
      throw new TypeError("Connection reset before ack");
    }
  });

  await assert.rejects(
    () => syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" }),
    (err) => err instanceof DriveError && err.code === "SYNC_NETWORK_ERROR",
  );

  // Server already has the item at revision 1.
  assert.equal(server.files.size, 1);
  assert.equal(server.files.get(file.id).revision, 1);

  // Local client edits again while still offline before reconnecting!
  await update(file.id, file.revision, { record: { v: 2 } });

  // Reconnect: pending mutation (v: 1) replays idempotently, then v: 2 uploads cleanly!
  const res = await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });
  assert.deepEqual(res, { uploaded: 2, downloaded: 0, conflicts: 0 });
  assert.equal(server.files.size, 1);
  assert.equal(server.files.get(file.id).revision, 2);
  assert.equal(server.files.get(file.id).item.record.v, 2);
});

test("divergent edits preserve both sides with conflict copies and converge", async () => {
  const server = makeMockSyncServer();
  globalThis.fetch = server.fetch;

  const file = await create({ name: "notes.txt", record: { body: "v1" } });
  const initSync = await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });
  assert.deepEqual(initSync, { uploaded: 1, downloaded: 0, conflicts: 0 });

  // Local edit
  await update(file.id, file.revision, { record: { body: "local-v2" } });

  // Concurrent remote edit on server
  const remoteEntry = server.files.get(file.id);
  server.seed(
    {
      ...remoteEntry.item,
      record: { body: "remote-v2" },
      revision: 2,
      updatedAt: Date.now() + 100,
    },
    2,
  );

  const res = await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });
  assert.deepEqual(res, { uploaded: 1, downloaded: 1, conflicts: 1 });

  const localItems = await list();
  assert.equal(localItems.length, 2);
  const original = localItems.find((i) => i.id === file.id);
  const conflictCopy = localItems.find((i) => i.id !== file.id);
  assert.equal(original.record.body, "remote-v2");
  assert.equal(conflictCopy.name, "notes (conflict).txt");
  assert.equal(conflictCopy.record.body, "local-v2");
  assert.equal(server.files.size, 2);

  // Subsequent sync is clean.
  const res2 = await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });
  assert.deepEqual(res2, { uploaded: 0, downloaded: 0, conflicts: 0 });
});

test("409 stale revision during PUT resolves conflict and preserves both sides", async () => {
  const server = makeMockSyncServer();
  globalThis.fetch = server.fetch;

  const file = await create({ name: "data.json", record: { count: 1 } });
  await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });

  await update(file.id, file.revision, { record: { count: 2 } });

  // Inject a concurrent edit on the server right before PUT arrives.
  let injected = false;
  server.setOnBeforePut(({ id, files }) => {
    if (id === file.id && !injected) {
      injected = true;
      const cur = files.get(id);
      files.set(id, {
        id,
        revision: cur.revision + 1,
        item: { ...cur.item, record: { count: 99 }, revision: cur.revision + 1 },
      });
    }
  });

  const res = await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });
  assert.deepEqual(res, { uploaded: 1, downloaded: 1, conflicts: 1 });

  const localItems = await list();
  assert.equal(localItems.length, 2);
  assert.equal(localItems.find((i) => i.id === file.id).record.count, 99);
  assert.equal(localItems.find((i) => i.id !== file.id).record.count, 2);
  assert.equal(server.files.size, 2);
});

test("preserves folder hierarchy (even out-of-order) and folder trash cascade", async () => {
  const server = makeMockSyncServer();
  globalThis.fetch = server.fetch;

  const now = Date.now();
  const folder = {
    id: "folder-1",
    name: "Coursework",
    parentId: null,
    record: null,
    trashed: false,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
  const child = {
    id: "file-1",
    name: "hw1.json",
    parentId: "folder-1",
    record: { grade: "A" },
    trashed: false,
    revision: 1,
    createdAt: now + 1,
    updatedAt: now + 1,
  };

  // Seed child before parent to verify topological sort on download.
  server.seed(child, 1);
  server.seed(folder, 1);

  const res1 = await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });
  assert.deepEqual(res1, { uploaded: 0, downloaded: 2, conflicts: 0 });
  assert.equal((await get("file-1")).parentId, "folder-1");

  // Remote trashes folder and child.
  server.seed({ ...folder, trashed: true, revision: 2 }, 2);
  server.seed({ ...child, trashed: true, revision: 2 }, 2);

  const res2 = await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });
  assert.equal(res2.conflicts, 0);
  assert.equal((await get("folder-1")).trashed, true);
  assert.equal((await get("file-1")).trashed, true);
});

test("validates untrusted server records and rejects prototype pollution or invalid schemas", async () => {
  const server = makeMockSyncServer();
  globalThis.fetch = server.fetch;

  server.setCustomGetResponse(() => ({
    files: [
      {
        id: "evil-1",
        revision: 1,
        item: {
          id: "evil-1",
          name: "evil.json",
          parentId: null,
          record: JSON.parse('{"__proto__":{"polluted":true}}'),
          trashed: false,
          revision: 1,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      },
    ],
  }));

  await assert.rejects(
    () => syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" }),
    (err) => err instanceof DriveError && err.code === "VALIDATION_ERROR",
  );
  assert.equal((await list()).length, 0);
  assert.equal({}.polluted, undefined);
});

test("maintains separate durable metadata per server", async () => {
  const serverA = makeMockSyncServer();
  const serverB = makeMockSyncServer();

  const file = await create({ name: "shared.json", record: { hello: "world" } });

  globalThis.fetch = serverA.fetch;
  const resA = await syncDrive({ baseUrl: "https://server-a.example.com", token: "secret-token" });
  assert.deepEqual(resA, { uploaded: 1, downloaded: 0, conflicts: 0 });

  globalThis.fetch = serverB.fetch;
  const resB = await syncDrive({ baseUrl: "https://server-b.example.com", token: "secret-token" });
  assert.deepEqual(resB, { uploaded: 1, downloaded: 0, conflicts: 0 });

  assert.equal(serverA.files.has(file.id), true);
  assert.equal(serverB.files.has(file.id), true);
});

test("Drive rejects redirected responses before reading their content", async () => {
  for (const response of [{ redirected: true, status: 200 }, { status: 307 }]) {
    let read = false;
    globalThis.fetch = async () => ({ ...response, ok: true, json() { read = true; } });
    await assert.rejects(syncDrive({ baseUrl: "https://sync.example.com", token: "test" }),
      { code: "SYNC_HTTP_ERROR", message: /redirect/i });
    assert.equal(read, false);
  }
});

test("restoring a prior revision locally uploads a new monotonic revision cleanly during syncDrive", async () => {
  const server = makeMockSyncServer();
  globalThis.fetch = server.fetch;

  const doc = await create({
    name: "Lab Notes",
    record: { version: 1, type: "note", data: { text: "initial version" } },
  });
  assert.deepEqual(
    await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" }),
    { uploaded: 1, downloaded: 0, conflicts: 0 },
  );

  // Advance to rev 2 and sync.
  const rev2 = await update(doc.id, 1, {
    name: "Lab Notes (edited)",
    record: { version: 1, type: "note", data: { text: "broken edit" } },
  });
  assert.deepEqual(
    await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" }),
    { uploaded: 1, downloaded: 0, conflicts: 0 },
  );
  assert.equal(server.files.get(doc.id).revision, 2);

  // Restore rev 1 locally -> produces monotonic local rev 3 with rev 1 content & name.
  const restored = await restoreRevision(doc.id, rev2.revision, 1);
  assert.equal(restored.revision, 3);
  assert.equal(restored.name, "Lab Notes");
  assert.equal(restored.record.data.text, "initial version");

  // syncDrive uploads the restored monotonic revision with zero conflicts.
  const syncRes = await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });
  assert.deepEqual(syncRes, { uploaded: 1, downloaded: 0, conflicts: 0 });
  assert.equal(server.files.get(doc.id).revision, 3);
  assert.equal(server.files.get(doc.id).item.name, "Lab Notes");
  assert.equal(server.files.get(doc.id).item.record.data.text, "initial version");

  // Restoring rev 2 as an independent copy also uploads cleanly alongside the original.
  const copy = await restoreRevisionAsCopy(doc.id, 2);
  const copySync = await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" });
  assert.deepEqual(copySync, { uploaded: 1, downloaded: 0, conflicts: 0 });
  assert.equal(server.files.size, 2);
  assert.equal(server.files.get(copy.id).item.record.data.text, "broken edit");

  // Subsequent sync is a clean no-op.
  assert.deepEqual(
    await syncDrive({ baseUrl: "https://drive.example.com", token: "secret-token" }),
    { uploaded: 0, downloaded: 0, conflicts: 0 },
  );
});
