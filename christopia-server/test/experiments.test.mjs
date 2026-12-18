import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  applyExperiments,
  MAX_CREATE_IDEMPOTENCY,
  MAX_EXPERIMENTS,
  MAX_HISTORY_PER_EXPERIMENT,
  MAX_IDEMPOTENCY_PER_EXPERIMENT,
  PRESENCE_TTL_MS,
} from "../src/experiments.mjs";
import { createOnline, ONLINE_FILENAME } from "../src/online.mjs";
import { provisionInviteCode } from "../src/online-admin.mjs";

async function makeTempDataDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "christopia-experiments-test-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function setupThreeUsers(dataDir, nowFn) {
  const env = { CHRISTOPIA_ONLINE_INVITES: "1" };
  const [aliceCode, bobCode, carolCode] = await Promise.all([
    provisionInviteCode({ dataDir, role: "user" }),
    provisionInviteCode({ dataDir, role: "user" }),
    provisionInviteCode({ dataDir, role: "user" }),
  ]);

  const dispatch = createOnline({ dataDir, env, now: nowFn });

  const aliceReg = await dispatch({
    action: "register",
    body: { username: "alice", password: "alice-password-1", code: aliceCode.code },
  });
  const bobReg = await dispatch({
    action: "register",
    body: { username: "bob", password: "bob-password-1", code: bobCode.code },
  });
  const carolReg = await dispatch({
    action: "register",
    body: { username: "carol", password: "carol-password-1", code: carolCode.code },
  });

  assert.equal(aliceReg.status, 201);
  assert.equal(bobReg.status, 201);
  assert.equal(carolReg.status, 201);

  return {
    dispatch,
    env,
    alice: { token: aliceReg.body.token },
    bob: { token: bobReg.body.token },
    carol: { token: carolReg.body.token },
  };
}

async function makeFriends(dispatch, inviterToken, inviterName, inviteeToken, inviteeName) {
  const inv = await dispatch({ action: "invite", token: inviterToken, body: { username: inviteeName } });
  assert.equal(inv.status, 200);
  const acc = await dispatch({ action: "accept", token: inviteeToken, body: { username: inviterName } });
  assert.equal(acc.status, 200);
}

const NOTE_RECORD = {
  version: 1,
  type: "note",
  data: { text: "Initial experiment note" },
};

const MATRIX_RECORD = {
  version: 1,
  type: "matrix",
  data: { text: "1 2\n3 4", op: "rref" },
};

const MATH_LAB_RECORD = {
  version: 1,
  type: "experiment",
  data: {
    appId: "math-lab",
    state: {
      category: "math",
      labId: "transform",
      input: "1 0\n0 1",
      seed: 42,
      index: 0,
    },
  },
};

const CS_LAB_RECORD = {
  version: 1,
  type: "experiment",
  data: {
    appId: "cs-lab",
    state: {
      category: "cs",
      labId: "finite-automata",
      input: "aba",
      seed: 7,
      index: 1,
    },
  },
};

test("experiments lifecycle: auth, create, list, get heartbeat, save, grant, revoke, history, 409, and presence expiry", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const { dispatch, alice, bob, carol } = await setupThreeUsers(dataDir, () => nowMs);

  // Invitations remain disabled by default when env flag is not set
  const defaultDispatch = createOnline({ dataDir, now: () => nowMs });
  const defaultInvite = await defaultDispatch({
    action: "invite",
    token: alice.token,
    body: { username: "bob" },
  });
  assert.equal(defaultInvite.status, 403);

  // Unauthenticated request is denied
  const unauth = await dispatch({ action: "experiments", body: { op: "list" } });
  assert.equal(unauth.status, 401);

  // Create experiment (revision starts at 1, grants only for owner)
  const created = await dispatch({
    action: "experiments",
    token: alice.token,
    body: {
      op: "create",
      title: "Transform Lab 1",
      record: MATH_LAB_RECORD,
      mutationId: "create-1",
    },
  });
  assert.equal(created.status, 200);
  const expId = created.body.id;
  assert.equal(typeof expId, "string");
  assert.equal(created.body.title, "Transform Lab 1");
  assert.equal(created.body.role, "owner");
  assert.equal(created.body.owner, "alice");
  assert.equal(created.body.revision, 1);
  assert.deepEqual(created.body.record, MATH_LAB_RECORD);
  assert.deepEqual(created.body.presence, ["alice"]);
  assert.deepEqual(created.body.grants, []);

  // Cannot grant to non-friend
  const grantNonFriend = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "grant", id: expId, to: "bob", role: "viewer" },
  });
  assert.equal(grantNonFriend.status, 403);

  // Non-friend cannot get, save, or read history
  assert.equal(
    (await dispatch({ action: "experiments", token: bob.token, body: { op: "get", id: expId } })).status,
    403
  );
  assert.equal(
    (await dispatch({ action: "experiments", token: bob.token, body: { op: "history", id: expId } })).status,
    403
  );

  // Make Alice & Bob friends, grant Bob viewer
  await makeFriends(dispatch, alice.token, "alice", bob.token, "bob");
  const grantedViewer = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "grant", id: expId, to: "bob", role: "viewer" },
  });
  assert.equal(grantedViewer.status, 200);
  assert.deepEqual(grantedViewer.body.grants, [{ username: "bob", role: "viewer" }]);

  // Bob lists and gets snapshot (no grants exposed to viewer!)
  const bobList = await dispatch({ action: "experiments", token: bob.token, body: { op: "list" } });
  assert.equal(bobList.status, 200);
  assert.deepEqual(bobList.body, {
    items: [
      {
        id: expId,
        title: "Transform Lab 1",
        role: "viewer",
        owner: "alice",
        revision: 1,
      },
    ],
  });

  nowMs += 1000;
  const bobGet = await dispatch({ action: "experiments", token: bob.token, body: { op: "get", id: expId } });
  assert.equal(bobGet.status, 200);
  assert.equal(bobGet.body.role, "viewer");
  assert.equal(bobGet.body.owner, "alice");
  assert.equal(bobGet.body.revision, 1);
  assert.deepEqual(bobGet.body.presence, ["alice", "bob"]);
  assert.equal(Object.hasOwn(bobGet.body, "grants"), false);

  // Viewer cannot save, grant, or revoke
  const viewerSave = await dispatch({
    action: "experiments",
    token: bob.token,
    body: {
      op: "save",
      id: expId,
      record: CS_LAB_RECORD,
      expectedRevision: 1,
      mutationId: "bob-viewer-save",
    },
  });
  assert.equal(viewerSave.status, 403);
  assert.equal(
    (
      await dispatch({
        action: "experiments",
        token: bob.token,
        body: { op: "grant", id: expId, to: "carol", role: "viewer" },
      })
    ).status,
    403
  );
  assert.equal(
    (await dispatch({ action: "experiments", token: bob.token, body: { op: "revoke", id: expId, to: "bob" } })).status,
    403
  );

  // Upgrade Bob to editor
  const grantedEditor = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "grant", id: expId, to: "bob", role: "editor" },
  });
  assert.equal(grantedEditor.status, 200);
  assert.deepEqual(grantedEditor.body.grants, [{ username: "bob", role: "editor" }]);

  // Stale expectedRevision returns 409
  const staleSave = await dispatch({
    action: "experiments",
    token: bob.token,
    body: {
      op: "save",
      id: expId,
      record: CS_LAB_RECORD,
      expectedRevision: 0,
      mutationId: "bob-stale-save",
    },
  });
  assert.equal(staleSave.status, 409);

  // Editor saves revision 2 (grants still omitted for editor)
  nowMs += 1000;
  const bobSave = await dispatch({
    action: "experiments",
    token: bob.token,
    body: {
      op: "save",
      id: expId,
      record: CS_LAB_RECORD,
      expectedRevision: 1,
      mutationId: "bob-save-1",
    },
  });
  assert.equal(bobSave.status, 200);
  assert.equal(bobSave.body.revision, 2);
  assert.equal(bobSave.body.role, "editor");
  assert.deepEqual(bobSave.body.record, CS_LAB_RECORD);
  assert.equal(Object.hasOwn(bobSave.body, "grants"), false);

  // History returns both revisions
  const hist = await dispatch({ action: "experiments", token: bob.token, body: { op: "history", id: expId } });
  assert.equal(hist.status, 200);
  assert.equal(hist.body.history.length, 2);
  assert.equal(hist.body.history[0].revision, 1);
  assert.equal(hist.body.history[0].author, "alice");
  assert.equal(hist.body.history[1].revision, 2);
  assert.equal(hist.body.history[1].author, "bob");

  // Presence expires after PRESENCE_TTL_MS
  nowMs += PRESENCE_TTL_MS + 1;
  const aliceGetAfterExpiry = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "get", id: expId },
  });
  assert.equal(aliceGetAfterExpiry.status, 200);
  assert.deepEqual(aliceGetAfterExpiry.body.presence, ["alice"]);
  assert.deepEqual(aliceGetAfterExpiry.body.grants, [{ username: "bob", role: "editor" }]);

  // Carol (third party) is completely isolated
  assert.equal(
    (await dispatch({ action: "experiments", token: carol.token, body: { op: "get", id: expId } })).status,
    403
  );
  const carolList = await dispatch({ action: "experiments", token: carol.token, body: { op: "list" } });
  assert.deepEqual(carolList.body, { items: [] });

  // Revoke Bob removes access
  const revoked = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "revoke", id: expId, to: "bob" },
  });
  assert.equal(revoked.status, 200);
  assert.deepEqual(revoked.body.grants, []);
  assert.equal(
    (await dispatch({ action: "experiments", token: bob.token, body: { op: "get", id: expId } })).status,
    403
  );
});

test("experiments validation: matrix, note, math-lab/cs-lab settings validated without execution", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const { dispatch, alice } = await setupThreeUsers(dataDir, () => nowMs);

  // Valid matrix and note records
  const rMatrix = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "create", title: "Matrix", record: MATRIX_RECORD, mutationId: "m-matrix" },
  });
  assert.equal(rMatrix.status, 200);

  const rNote = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "create", title: "Note", record: NOTE_RECORD, mutationId: "m-note" },
  });
  assert.equal(rNote.status, 200);

  // Reject disallowed record types (function, table, image)
  const badTypes = [
    {
      version: 1,
      type: "function",
      data: { expressions: ["x^2"], mode: "2d", ranges: { x: [-5, 5], y: [-5, 5] }, points: [] },
    },
    {
      version: 1,
      type: "table",
      data: { headers: ["x"], rows: [[1]] },
    },
    {
      version: 1,
      type: "image",
      data: { src: "data:image/png;base64,AAAA" },
    },
  ];
  for (let i = 0; i < badTypes.length; i++) {
    const res = await dispatch({
      action: "experiments",
      token: alice.token,
      body: { op: "create", title: `Bad ${i}`, record: badTypes[i], mutationId: `bad-type-${i}` },
    });
    assert.equal(res.status, 400);
  }

  // Reject disallowed experiment appId (e.g. finite-automata instead of cs-lab)
  const badApp = await dispatch({
    action: "experiments",
    token: alice.token,
    body: {
      op: "create",
      title: "Bad App",
      record: {
        version: 1,
        type: "experiment",
        data: {
          appId: "finite-automata",
          state: { category: "cs", labId: "finite-automata", input: "ab", seed: 0, index: 0 },
        },
      },
      mutationId: "bad-app",
    },
  });
  assert.equal(badApp.status, 400);

  // Reject invalid lab settings (wrong category, unknown labId, non-string input, non-int/negative seed, negative index, extra key)
  const badStates = [
    { category: "cs", labId: "transform", input: "", seed: 0, index: 0 },
    { category: "math", labId: "nonexistent-lab", input: "", seed: 0, index: 0 },
    { category: "math", labId: "transform", input: 123, seed: 0, index: 0 },
    { category: "math", labId: "transform", input: "ok", seed: 1.5, index: 0 },
    { category: "math", labId: "transform", input: "ok", seed: -1, index: 0 },
    { category: "math", labId: "transform", input: "ok", seed: 0, index: -1 },
    { category: "math", labId: "transform", input: "ok", seed: 0, index: 0, extra: 1 },
  ];
  for (let i = 0; i < badStates.length; i++) {
    const res = await dispatch({
      action: "experiments",
      token: alice.token,
      body: {
        op: "create",
        title: `Bad State ${i}`,
        record: { version: 1, type: "experiment", data: { appId: "math-lab", state: badStates[i] } },
        mutationId: `bad-state-${i}`,
      },
    });
    assert.equal(res.status, 400);
  }
});

test("experiments idempotency across restart, conflict, and permission-first check", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const { dispatch, env, alice, bob } = await setupThreeUsers(dataDir, () => nowMs);
  await makeFriends(dispatch, alice.token, "alice", bob.token, "bob");

  // Create and retry create across server restart
  const c1 = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "create", title: "Persist Test", record: NOTE_RECORD, mutationId: "c-idem-1" },
  });
  assert.equal(c1.status, 200);
  const expId = c1.body.id;

  const grantRes = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "grant", id: expId, to: "bob", role: "editor" },
  });
  assert.equal(grantRes.status, 200);

  // Bob saves with mutationId "s-idem-1"
  const s1 = await dispatch({
    action: "experiments",
    token: bob.token,
    body: {
      op: "save",
      id: expId,
      record: MATRIX_RECORD,
      expectedRevision: 1,
      mutationId: "s-idem-1",
    },
  });
  assert.equal(s1.status, 200);
  assert.equal(s1.body.revision, 2);

  // Restart server (new dispatcher reading online.json)
  const rawDb = JSON.parse(await fs.readFile(path.join(dataDir, ONLINE_FILENAME), "utf8"));
  assert.ok(rawDb.experiments.items[expId]);
  const restarted = createOnline({ dataDir, env, now: () => nowMs });

  // Retry create after restart returns same snapshot
  const c1Retry = await restarted({
    action: "experiments",
    token: alice.token,
    body: { op: "create", title: "Persist Test", record: NOTE_RECORD, mutationId: "c-idem-1" },
  });
  assert.equal(c1Retry.status, 200);
  assert.equal(c1Retry.body.id, expId);
  assert.equal(c1Retry.body.revision, 1);

  // Retry create with different payload returns 409
  const c1Conflict = await restarted({
    action: "experiments",
    token: alice.token,
    body: { op: "create", title: "Different Title", record: NOTE_RECORD, mutationId: "c-idem-1" },
  });
  assert.equal(c1Conflict.status, 409);

  // Retry save after restart returns same revision 2
  const s1Retry = await restarted({
    action: "experiments",
    token: bob.token,
    body: {
      op: "save",
      id: expId,
      record: MATRIX_RECORD,
      expectedRevision: 1,
      mutationId: "s-idem-1",
    },
  });
  assert.equal(s1Retry.status, 200);
  assert.equal(s1Retry.body.revision, 2);

  // Retry save with different payload returns 409
  const s1Conflict = await restarted({
    action: "experiments",
    token: bob.token,
    body: {
      op: "save",
      id: expId,
      record: MATH_LAB_RECORD,
      expectedRevision: 1,
      mutationId: "s-idem-1",
    },
  });
  assert.equal(s1Conflict.status, 409);

  // Permission-first check: revoke Bob, then Bob retries "s-idem-1" -> must get 403, NOT cached 200
  const rev = await restarted({
    action: "experiments",
    token: alice.token,
    body: { op: "revoke", id: expId, to: "bob" },
  });
  assert.equal(rev.status, 200);

  const s1AfterRevoke = await restarted({
    action: "experiments",
    token: bob.token,
    body: {
      op: "save",
      id: expId,
      record: MATRIX_RECORD,
      expectedRevision: 1,
      mutationId: "s-idem-1",
    },
  });
  assert.equal(s1AfterRevoke.status, 403);
});

test("removeFriendPair purges experiment grants and prevents reappearance after re-friend", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const { dispatch, alice, bob } = await setupThreeUsers(dataDir, () => nowMs);
  await makeFriends(dispatch, alice.token, "alice", bob.token, "bob");

  const c1 = await dispatch({
    action: "experiments",
    token: alice.token,
    body: { op: "create", title: "Friend Purge", record: NOTE_RECORD, mutationId: "fp-1" },
  });
  assert.equal(c1.status, 200);
  const expId = c1.body.id;

  assert.equal(
    (
      await dispatch({
        action: "experiments",
        token: alice.token,
        body: { op: "grant", id: expId, to: "bob", role: "editor" },
      })
    ).status,
    200
  );
  assert.equal(
    (await dispatch({ action: "experiments", token: bob.token, body: { op: "get", id: expId } })).status,
    200
  );

  // Unfriend Alice and Bob (action: "revoke") -> grants and presence are purged
  const unfriend = await dispatch({ action: "revoke", token: alice.token, body: { username: "bob" } });
  assert.equal(unfriend.status, 200);

  assert.equal(
    (await dispatch({ action: "experiments", token: bob.token, body: { op: "get", id: expId } })).status,
    403
  );
  const aliceGet = await dispatch({ action: "experiments", token: alice.token, body: { op: "get", id: expId } });
  assert.deepEqual(aliceGet.body.grants, []);
  assert.deepEqual(aliceGet.body.presence, ["alice"]);

  // Re-friend Alice and Bob -> old grant must NOT reappear
  await makeFriends(dispatch, alice.token, "alice", bob.token, "bob");
  assert.equal(
    (await dispatch({ action: "experiments", token: bob.token, body: { op: "get", id: expId } })).status,
    403
  );
  assert.deepEqual(
    (await dispatch({ action: "experiments", token: bob.token, body: { op: "list" } })).body,
    { items: [] }
  );
});

test("experiments bounds storage, history, and idempotency caches", () => {
  const db = {};
  const ctx = {
    db,
    username: "alice",
    canShare: () => false,
    now: 1000,
  };

  // Bound history and idempotency per experiment
  const created = applyExperiments(ctx, {
    op: "create",
    title: "Bounded Exp",
    record: NOTE_RECORD,
    mutationId: "bound-create",
  });
  const totalSaves = MAX_IDEMPOTENCY_PER_EXPERIMENT + 10;
  for (let i = 1; i <= totalSaves; i++) {
    ctx.now += 1;
    applyExperiments(ctx, {
      op: "save",
      id: created.id,
      record: { version: 1, type: "note", data: { text: `rev ${i + 1}` } },
      expectedRevision: i,
      mutationId: `save-${i}`,
    });
  }
  const exp = db.experiments.items[created.id];
  assert.equal(exp.history.length, MAX_HISTORY_PER_EXPERIMENT);
  assert.equal(Object.keys(exp.idempotency).length, MAX_IDEMPOTENCY_PER_EXPERIMENT);

  // Bound createIdempotency and total experiments
  for (let i = 0; i < MAX_EXPERIMENTS + 5; i++) {
    ctx.now += 1;
    applyExperiments(ctx, {
      op: "create",
      title: `Exp ${i}`,
      record: NOTE_RECORD,
      mutationId: `bulk-create-${i}`,
    });
  }
  assert.equal(Object.keys(db.experiments.items).length, MAX_EXPERIMENTS);
  assert.equal(Object.keys(db.experiments.createIdempotency).length, MAX_CREATE_IDEMPOTENCY);
});
