import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperimentSync } from "../apps/experiments/experiment-sync.js";

function makeSnapshot(overrides = {}) {
  return {
    id: "exp-1",
    title: "Sort Benchmark",
    role: "owner",
    owner: "alice",
    revision: 1,
    record: { app: "sorting", algorithm: "quicksort", size: 32 },
    presence: ["alice"],
    grants: [{ username: "bob", role: "editor" }],
    ...overrides,
  };
}

function makeHttpError(status, message, extra = {}) {
  const err = new Error(message || `HTTP ${status}`);
  err.status = status;
  err.code = extra.code || `HTTP_${status}`;
  return Object.assign(err, extra);
}

function makeOfflineError(message = "Offline") {
  const err = new Error(message);
  err.code = "OFFLINE";
  return err;
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 10) {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

test("initial state, defensive getState, and constructor validation", () => {
  assert.throws(() => createExperimentSync({}), TypeError);
  assert.throws(
    () => createExperimentSync({ client: { request: () => {} }, onChange: "nope" }),
    TypeError,
  );

  const sync = createExperimentSync({ client: { request: async () => ({}) } });
  const state = sync.getState();
  assert.deepEqual(state, {
    snapshot: null,
    pending: null,
    status: "idle",
    error: "",
  });
  state.status = "live";
  assert.equal(sync.getState().status, "idle");
  sync.destroy();
});

test("create, open, list, history, grant, revoke, and refresh use exact request ops", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const states = [];
  let currentSnap = makeSnapshot({ revision: 1 });

  const client = {
    async request(channel, body) {
      calls.push({ channel, body });
      if (body.op === "create") {
        currentSnap = makeSnapshot({
          id: "exp-new",
          title: body.title,
          record: body.record,
          revision: 0,
        });
        return currentSnap;
      }
      if (body.op === "list") {
        return {
          items: [
            { id: "exp-1", title: "Sort Benchmark", role: "owner", owner: "alice", revision: 1 },
          ],
        };
      }
      if (body.op === "get") {
        return currentSnap;
      }
      if (body.op === "grant") {
        currentSnap = makeSnapshot({
          ...currentSnap,
          grants: [...currentSnap.grants, { username: body.to, role: body.role }],
        });
        return currentSnap;
      }
      if (body.op === "revoke") {
        currentSnap = makeSnapshot({
          ...currentSnap,
          grants: currentSnap.grants.filter((g) => g.username !== body.to),
        });
        return currentSnap;
      }
      if (body.op === "history") {
        return {
          history: [
            {
              revision: 0,
              record: { app: "sorting", algorithm: "merge", size: 16 },
              author: "alice",
              updatedAt: "2026-12-18T00:00:00Z",
            },
          ],
        };
      }
      throw new Error(`Unexpected op: ${body.op}`);
    },
  };

  const sync = createExperimentSync({
    client,
    onChange: (s) => states.push(s),
  });

  const items = await sync.list();
  assert.equal(Array.isArray(items), true);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, "exp-1");

  const created = await sync.create("New Exp", { step: 1 });
  assert.equal(created.id, "exp-new");
  assert.equal(created.revision, 0);
  assert.equal(calls[1].channel, "experiments");
  assert.equal(calls[1].body.op, "create");
  assert.equal(typeof calls[1].body.mutationId, "string");
  assert.ok(calls[1].body.mutationId.length > 0);

  const opened = await sync.open("exp-1");
  assert.equal(opened.id, "exp-new");

  const granted = await sync.grant("carol", "viewer");
  assert.equal(granted.grants.some((g) => g.username === "carol" && g.role === "viewer"), true);

  const revoked = await sync.revoke("bob");
  assert.equal(revoked.grants.some((g) => g.username === "bob"), false);

  const hist = await sync.history();
  assert.equal(Array.isArray(hist), true);
  assert.equal(hist[0].revision, 0);

  const refreshed = await sync.refresh();
  assert.equal(refreshed.id, "exp-new");
  assert.equal(sync.getState().status, "live");
  assert.ok(states.length >= 4);

  sync.destroy();
});

test("polls every 2s without overlapping slow requests", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let pollCount = 0;
  let activePolls = 0;
  let maxConcurrent = 0;
  let pendingDeferred = null;

  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        pollCount += 1;
        if (pollCount === 1) {
          return makeSnapshot({ revision: 1 });
        }
        activePolls += 1;
        maxConcurrent = Math.max(maxConcurrent, activePolls);
        pendingDeferred = createDeferred();
        try {
          return await pendingDeferred.promise;
        } finally {
          activePolls -= 1;
        }
      }
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({ client });
  await sync.open("exp-1");
  assert.equal(pollCount, 1);

  // Advance 2000ms -> triggers second get (slow, remains pending).
  t.mock.timers.tick(2000);
  await Promise.resolve();
  assert.equal(pollCount, 2);
  assert.equal(activePolls, 1);

  // Advance another 4000ms while still in flight -> must NOT overlap.
  t.mock.timers.tick(4000);
  await Promise.resolve();
  assert.equal(pollCount, 2);
  assert.equal(maxConcurrent, 1);

  // Finish slow poll -> schedules next poll 2000ms later.
  pendingDeferred.resolve(makeSnapshot({ revision: 2 }));
  await flushMicrotasks();
  assert.equal(sync.getState().snapshot.revision, 2);

  t.mock.timers.tick(2000);
  await flushMicrotasks();
  assert.equal(pollCount, 3);
  pendingDeferred.resolve(makeSnapshot({ revision: 3 }));
  await flushMicrotasks();

  sync.destroy();
});

test("lifecycle suspend, resume, destroy ignore stale in-flight responses", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let getCall = 0;
  const deferreds = [];
  const emitted = [];

  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        getCall += 1;
        if (getCall === 1) return makeSnapshot({ id: "exp-1", revision: 1 });
        const d = createDeferred();
        deferreds.push(d);
        return d.promise;
      }
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({
    client,
    onChange: (s) => emitted.push(s),
  });

  await sync.open("exp-1");
  assert.equal(emitted.length, 1);

  // Trigger poll 2, then suspend before it resolves.
  t.mock.timers.tick(2000);
  await Promise.resolve();
  assert.equal(deferreds.length, 1);

  sync.suspend();
  deferreds[0].resolve(makeSnapshot({ id: "exp-1", revision: 99 }));
  await Promise.resolve();
  await Promise.resolve();

  // Stale response after suspend must be ignored.
  assert.equal(sync.getState().snapshot.revision, 1);
  assert.equal(emitted.length, 1);

  // Resume triggers immediate poll; destroy before it resolves ignores it.
  sync.resume();
  await Promise.resolve();
  assert.equal(deferreds.length, 2);

  sync.destroy();
  deferreds[1].resolve(makeSnapshot({ id: "exp-1", revision: 100 }));
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(emitted.length, 1);
  assert.equal(sync.getState().snapshot, null);
  await assert.rejects(() => sync.refresh(), /destroyed/i);
});

test("keeps in-memory pending across disconnect with stable mutationId and retries on reconnect", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let online = true;
  const saveAttempts = [];

  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        if (!online) throw makeOfflineError();
        return makeSnapshot({ revision: 1 });
      }
      if (body.op === "save") {
        saveAttempts.push({
          id: body.id,
          record: body.record,
          expectedRevision: body.expectedRevision,
          mutationId: body.mutationId,
        });
        if (!online) throw makeOfflineError("Network down");
        return makeSnapshot({ revision: 2, record: body.record });
      }
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({ client });
  await sync.open("exp-1");

  online = false;
  await assert.rejects(() => sync.save({ step: 42 }), /Network down/);

  const offlineState = sync.getState();
  assert.equal(offlineState.status, "offline");
  assert.deepEqual(offlineState.pending, { step: 42 });
  assert.equal(offlineState.snapshot.revision, 1);
  assert.equal(saveAttempts.length, 1);
  const firstMutationId = saveAttempts[0].mutationId;
  assert.ok(firstMutationId);

  // Poll while still offline retries with the exact same mutationId.
  t.mock.timers.tick(2000);
  await flushMicrotasks();
  assert.equal(saveAttempts.length, 2);
  assert.equal(saveAttempts[1].mutationId, firstMutationId);
  assert.equal(sync.getState().status, "offline");

  // Reconnect: next poll flushes pending with the same stable mutationId.
  online = true;
  t.mock.timers.tick(2000);
  await flushMicrotasks();
  assert.equal(saveAttempts.length, 3);
  assert.equal(saveAttempts[2].mutationId, firstMutationId);
  assert.equal(saveAttempts[2].expectedRevision, 1);

  const liveState = sync.getState();
  assert.equal(liveState.status, "live");
  assert.equal(liveState.pending, null);
  assert.equal(liveState.snapshot.revision, 2);
  assert.deepEqual(liveState.snapshot.record, { step: 42 });

  sync.destroy();
});

test("conflict preserves pending and requires explicit resolve('local' | 'remote')", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let serverRevision = 2;
  let serverRecord = { app: "sorting", remote: true };

  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        return makeSnapshot({ revision: serverRevision, record: serverRecord });
      }
      if (body.op === "save") {
        if (body.expectedRevision !== serverRevision) {
          throw makeHttpError(409, "Revision conflict", {
            data: {
              snapshot: makeSnapshot({ revision: serverRevision, record: serverRecord }),
            },
          });
        }
        serverRevision += 1;
        serverRecord = body.record;
        return makeSnapshot({ revision: serverRevision, record: serverRecord });
      }
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({ client });
  // Open at revision 1 while server moved to 2.
  serverRevision = 1;
  await sync.open("exp-1");
  serverRevision = 2;

  await assert.rejects(() => sync.save({ app: "sorting", local: true }), /conflict/i);

  const conflictState = sync.getState();
  assert.equal(conflictState.status, "conflict");
  assert.deepEqual(conflictState.pending, { app: "sorting", local: true });
  assert.equal(conflictState.snapshot.revision, 2);

  // Cannot overwrite with another save() while in conflict.
  await assert.rejects(() => sync.save({ app: "sorting", other: true }), /conflict/i);

  // Explicit resolve('local') saves pending against latest revision 2 -> 3.
  const resolvedLocal = await sync.resolve("local");
  assert.equal(resolvedLocal.revision, 3);
  assert.deepEqual(resolvedLocal.record, { app: "sorting", local: true });
  assert.equal(sync.getState().status, "live");
  assert.equal(sync.getState().pending, null);

  // Trigger another conflict and resolve('remote').
  serverRevision = 4;
  serverRecord = { app: "sorting", remoteWins: true };
  await assert.rejects(() => sync.save({ app: "sorting", discardMe: true }), /conflict/i);
  assert.equal(sync.getState().status, "conflict");

  const resolvedRemote = await sync.resolve("remote");
  assert.equal(resolvedRemote.revision, 4);
  assert.deepEqual(resolvedRemote.record, { app: "sorting", remoteWins: true });
  assert.equal(sync.getState().status, "live");
  assert.equal(sync.getState().pending, null);

  sync.destroy();
});

test("401, 403, and 404 clear snapshot and pending immediately and stop polling", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const statusCode of [401, 403, 404]) {
    let failWith = null;
    let pollCalls = 0;

    const client = {
      async request(_channel, body) {
        if (body.op === "get") {
          pollCalls += 1;
          if (failWith) throw makeHttpError(failWith, `Denied ${failWith}`);
          return makeSnapshot({ revision: 1 });
        }
        if (body.op === "save") {
          if (failWith) throw makeHttpError(failWith, `Denied ${failWith}`);
          throw makeOfflineError();
        }
        throw new Error("unexpected op");
      },
    };

    const sync = createExperimentSync({ client });
    await sync.open("exp-1");
    await assert.rejects(() => sync.save({ dirty: true }), /Offline/);
    assert.deepEqual(sync.getState().pending, { dirty: true });

    failWith = statusCode;
    await assert.rejects(() => sync.refresh(), new RegExp(`Denied ${statusCode}`));

    const revokedState = sync.getState();
    assert.equal(revokedState.snapshot, null);
    assert.equal(revokedState.pending, null);
    assert.equal(revokedState.status, "revoked");

    // Polling must have stopped.
    const callsBefore = pollCalls;
    t.mock.timers.tick(6000);
    await Promise.resolve();
    assert.equal(pollCalls, callsBefore);

    sync.destroy();
  }
});

test("prevents accidental open() or create() switch while pending changes exist", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let requestCount = 0;

  const client = {
    async request(_channel, body) {
      requestCount += 1;
      if (body.op === "get") return makeSnapshot({ id: body.id });
      if (body.op === "save") throw makeOfflineError();
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({ client });
  await sync.open("exp-1");
  await assert.rejects(() => sync.save({ unsaved: 1 }), /Offline/);

  const countBefore = requestCount;
  await assert.rejects(() => sync.open("exp-2"), /pending/i);
  await assert.rejects(() => sync.create("Another", { x: 1 }), /pending/i);
  assert.equal(requestCount, countBefore);
  assert.equal(sync.getState().snapshot.id, "exp-1");
  assert.deepEqual(sync.getState().pending, { unsaved: 1 });

  sync.destroy();
});

test("validates response records and never touches credential storage", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let storageTouches = 0;
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: {
      getItem() {
        storageTouches += 1;
        return null;
      },
      setItem() {
        storageTouches += 1;
      },
    },
  });

  t.after(() => {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, "localStorage", originalDescriptor);
    } else {
      delete globalThis.localStorage;
    }
  });

  const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        return makeSnapshot({ record: polluted });
      }
      if (body.op === "list") {
        return { items: [{ id: "exp-1", title: "T", role: "owner", owner: "a", revision: -1 }] };
      }
      if (body.op === "history") {
        return {
          history: [{ revision: 0, record: { bad: Number.POSITIVE_INFINITY }, author: "a", updatedAt: "now" }],
        };
      }
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({ client });
  await assert.rejects(() => sync.open("exp-1"), /forbidden key/i);
  await assert.rejects(() => sync.list(), /non-negative integer/i);

  // Open valid snapshot first, then test invalid history response.
  const validClient = {
    async request(_channel, body) {
      if (body.op === "get") return makeSnapshot();
      if (body.op === "history") {
        return {
          history: [{ revision: 0, record: { bad: Number.NaN }, author: "a", updatedAt: "now" }],
        };
      }
      throw new Error("unexpected op");
    },
  };
  const sync2 = createExperimentSync({ client: validClient });
  await sync2.open("exp-1");
  await assert.rejects(() => sync2.history(), /non-finite number/i);

  assert.equal(storageTouches, 0);
  sync.destroy();
  sync2.destroy();
});

test("409 then GET refresh then offline preserves conflict flag and never auto-replays on reconnect", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let serverRevision = 1;
  let serverRecord = { app: "sorting", v: 1 };
  let online = true;
  const saveCalls = [];

  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        if (!online) throw makeOfflineError("Network down");
        return makeSnapshot({ revision: serverRevision, record: serverRecord });
      }
      if (body.op === "save") {
        saveCalls.push({
          expectedRevision: body.expectedRevision,
          record: body.record,
        });
        if (!online) throw makeOfflineError("Network down");
        if (body.expectedRevision !== serverRevision) {
          throw makeHttpError(409, "Revision conflict", {
            data: {
              snapshot: makeSnapshot({ revision: serverRevision, record: serverRecord }),
            },
          });
        }
        serverRevision += 1;
        serverRecord = body.record;
        return makeSnapshot({ revision: serverRevision, record: serverRecord });
      }
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({ client });
  await sync.open("exp-1");

  // Remote advances to 2, local save gets 409.
  serverRevision = 2;
  serverRecord = { app: "sorting", remote: 2 };
  await assert.rejects(() => sync.save({ app: "sorting", local: true }), /conflict/i);
  assert.equal(sync.getState().status, "conflict");
  assert.equal(saveCalls.length, 1);

  // Remote advances to 3; GET refresh fetches latest while staying in conflict.
  serverRevision = 3;
  serverRecord = { app: "sorting", remote: 3 };
  await sync.refresh();
  assert.equal(sync.getState().snapshot.revision, 3);
  assert.equal(sync.getState().status, "conflict");

  // Network drops during next refresh -> status goes offline, but conflict flag remains.
  online = false;
  await assert.rejects(() => sync.refresh(), /Network down/);
  assert.equal(sync.getState().status, "offline");
  assert.deepEqual(sync.getState().pending, { app: "sorting", local: true });
  await assert.rejects(() => sync.save({ app: "sorting", other: true }), /conflict/i);

  // Back online: next refresh must NOT auto-replay pending against rev 3!
  online = true;
  await sync.refresh();
  assert.equal(saveCalls.length, 1);
  assert.equal(serverRevision, 3);
  assert.deepEqual(serverRecord, { app: "sorting", remote: 3 });
  assert.equal(sync.getState().status, "conflict");
  assert.deepEqual(sync.getState().pending, { app: "sorting", local: true });

  // Only explicit resolution resolves it.
  const resolved = await sync.resolve("local");
  assert.equal(resolved.revision, 4);
  assert.deepEqual(resolved.record, { app: "sorting", local: true });
  assert.equal(sync.getState().status, "live");
  assert.equal(sync.getState().pending, null);

  sync.destroy();
});

test("pins expectedRevision per queued mutation and supports optional save(record, baseRevision)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let serverRevision = 1;
  let serverRecord = { step: 1 };
  let online = true;
  const saveAttempts = [];

  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        return makeSnapshot({ revision: serverRevision, record: serverRecord });
      }
      if (body.op === "grant") {
        serverRevision += 1;
        return makeSnapshot({
          revision: serverRevision,
          record: serverRecord,
          grants: [{ username: body.to, role: body.role }],
        });
      }
      if (body.op === "save") {
        saveAttempts.push({
          expectedRevision: body.expectedRevision,
          record: body.record,
        });
        if (!online) throw makeOfflineError("Offline");
        if (body.expectedRevision !== serverRevision) {
          throw makeHttpError(409, "Revision conflict", {
            data: {
              snapshot: makeSnapshot({ revision: serverRevision, record: serverRecord }),
            },
          });
        }
        serverRevision += 1;
        serverRecord = body.record;
        return makeSnapshot({ revision: serverRevision, record: serverRecord });
      }
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({ client });
  await sync.open("exp-1");

  // Queue offline save at revision 1; grant bumps snapshot.revision to 2.
  online = false;
  await assert.rejects(() => sync.save({ step: 2 }), /Offline/);
  online = true;
  await sync.grant("carol", "viewer");
  assert.equal(sync.getState().snapshot.revision, 2);

  // Refresh replays queued save with pinned expectedRevision=1 (triggering 409, not overwriting rev 2).
  await assert.rejects(() => sync.refresh(), /conflict/i);
  assert.equal(saveAttempts.at(-1).expectedRevision, 1);
  assert.equal(sync.getState().status, "conflict");

  await sync.resolve("remote");
  assert.equal(sync.getState().snapshot.revision, 2);

  // Invalid baseRevision rejects without queuing pending.
  await assert.rejects(() => sync.save({ step: 99 }, -1), /non-negative integer/i);
  assert.equal(sync.getState().pending, null);

  // User edit that began at rev 1 before remote updated to rev 2 uses explicit baseRevision=1.
  await assert.rejects(() => sync.save({ step: 3 }, 1), /conflict/i);
  assert.equal(saveAttempts.at(-1).expectedRevision, 1);
  assert.equal(sync.getState().status, "conflict");

  sync.destroy();
});

test("guards overlapping saves and ignores stale GET response regression", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let slowGetDeferred = null;
  let slowSaveDeferred = null;
  let saveCallCount = 0;

  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        if (slowGetDeferred) return slowGetDeferred.promise;
        return makeSnapshot({ revision: 1, record: { v: 1 } });
      }
      if (body.op === "save") {
        saveCallCount += 1;
        if (slowSaveDeferred) return slowSaveDeferred.promise;
        return makeSnapshot({ revision: body.expectedRevision + 1, record: body.record });
      }
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({ client });
  await sync.open("exp-1");

  // Start slow save; overlapping save, refresh, and resolve must be rejected.
  slowSaveDeferred = createDeferred();
  const firstSave = sync.save({ v: 2 });
  await assert.rejects(() => sync.save({ v: 3 }), /already in progress/i);
  await assert.rejects(() => sync.refresh(), /already in progress/i);
  await assert.rejects(() => sync.resolve("remote"), /already in progress/i);
  assert.equal(saveCallCount, 1);
  assert.deepEqual(sync.getState().pending, { v: 2 });

  slowSaveDeferred.resolve(makeSnapshot({ revision: 2, record: { v: 2 } }));
  slowSaveDeferred = null;
  await firstSave;
  assert.equal(sync.getState().snapshot.revision, 2);
  assert.equal(sync.getState().pending, null);

  // Start slow GET (rev 1), then complete a save (rev 3) while GET is in flight.
  slowGetDeferred = createDeferred();
  const staleRefresh = sync.refresh();
  await Promise.resolve();

  const newerSave = await sync.save({ v: 3 });
  assert.equal(newerSave.revision, 3);

  // Resolve slow GET with older revision 1 -> must be ignored without regressing snapshot.
  slowGetDeferred.resolve(makeSnapshot({ revision: 1, record: { v: 1 } }));
  slowGetDeferred = null;
  await assert.rejects(() => staleRefresh, /stale/i);
  assert.equal(sync.getState().snapshot.revision, 3);
  assert.deepEqual(sync.getState().snapshot.record, { v: 3 });
  assert.equal(sync.getState().status, "live");

  sync.destroy();
});

test("rejected server validation on save clears pending and is not retried forever", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let saveCalls = 0;
  let getCalls = 0;

  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        getCalls += 1;
        return makeSnapshot({ revision: 1, record: { valid: true } });
      }
      if (body.op === "save") {
        saveCalls += 1;
        throw makeHttpError(422, "Invalid record schema");
      }
      throw new Error("unexpected op");
    },
  };

  const sync = createExperimentSync({ client });
  await sync.open("exp-1");
  assert.equal(getCalls, 1);

  await assert.rejects(() => sync.save({ bad: true }), /Invalid record schema/);
  assert.equal(saveCalls, 1);
  assert.equal(sync.getState().pending, null);
  assert.equal(sync.getState().status, "live");

  // Subsequent poll ticks and manual refresh must NOT retry the rejected save.
  t.mock.timers.tick(2000);
  await flushMicrotasks();
  t.mock.timers.tick(2000);
  await flushMicrotasks();
  await sync.refresh();

  assert.equal(saveCalls, 1);
  assert.equal(getCalls, 4);
  assert.equal(sync.getState().pending, null);

  sync.destroy();
});
