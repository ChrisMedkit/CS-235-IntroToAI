import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { applyArcade, computeArcadeScore, GRID_SIZE } from "../src/arcade.mjs";
import { createOnline, ONLINE_FILENAME } from "../src/online.mjs";
import { provisionInviteCode } from "../src/online-admin.mjs";

async function makeTempDataDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "christopia-arcade-test-"));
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
    alice: { token: aliceReg.body.token, recoveryCode: aliceReg.body.recoveryCode },
    bob: { token: bobReg.body.token, recoveryCode: bobReg.body.recoveryCode },
    carol: { token: carolReg.body.token, recoveryCode: carolReg.body.recoveryCode },
  };
}

async function makeFriends(dispatch, inviterToken, inviterName, inviteeToken, inviteeName) {
  const inv = await dispatch({ action: "invite", token: inviterToken, body: { username: inviteeName } });
  assert.equal(inv.status, 200);
  const acc = await dispatch({ action: "accept", token: inviteeToken, body: { username: inviterName } });
  assert.equal(acc.status, 200);
}

test("arcade cooperative match: auth, state, paint, score, exact win, reset, 409 conflict, and validation", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const { dispatch, alice, bob } = await setupThreeUsers(dataDir, () => nowMs);

  // Unauthenticated request is denied
  const unauth = await dispatch({ action: "arcade", body: { op: "state", to: "bob" } });
  assert.equal(unauth.status, 401);

  // Non-friends are denied
  const notFriends = await dispatch({
    action: "arcade",
    token: alice.token,
    body: { op: "state", to: "bob" },
  });
  assert.equal(notFriends.status, 403);

  await makeFriends(dispatch, alice.token, "alice", bob.token, "bob");

  // Initial state for Alice and Bob is identical and deterministic
  const s1 = await dispatch({ action: "arcade", token: alice.token, body: { op: "state", to: "bob" } });
  const s2 = await dispatch({ action: "arcade", token: bob.token, body: { op: "state", to: "alice" } });
  assert.equal(s1.status, 200);
  assert.equal(s2.status, 200);
  assert.equal(s1.body.revision, 0);
  assert.equal(s1.body.score, 0);
  assert.equal(s1.body.cells.length, GRID_SIZE);
  assert.equal(s1.body.target.length, GRID_SIZE);
  assert.ok(s1.body.cells.every((v) => v === 0));
  assert.ok(s1.body.target.every((v) => Number.isInteger(v) && v >= 0 && v <= 5));
  assert.deepEqual(s1.body, s2.body);

  const target = s1.body.target;
  const nonBlankIdx = target.findIndex((v) => v !== 0);
  const blankIdx = target.findIndex((v) => v === 0);
  assert.ok(nonBlankIdx >= 0 && blankIdx >= 0);

  // Validation checks
  assert.equal(
    (await dispatch({ action: "arcade", token: alice.token, body: { op: "state", to: "alice" } })).status,
    400
  );
  assert.equal(
    (
      await dispatch({
        action: "arcade",
        token: alice.token,
        body: { op: "paint", to: "bob", index: 256, color: 1, mutationId: "bad-idx", expectedRevision: 0 },
      })
    ).status,
    400
  );
  assert.equal(
    (
      await dispatch({
        action: "arcade",
        token: alice.token,
        body: { op: "paint", to: "bob", index: 0, color: 6, mutationId: "bad-col", expectedRevision: 0 },
      })
    ).status,
    400
  );
  assert.equal(
    (await dispatch({ action: "arcade", token: alice.token, body: { op: "nope", to: "bob" } })).status,
    400
  );

  // Alice paints a correct cell (+1)
  nowMs += 1000;
  const p1 = await dispatch({
    action: "arcade",
    token: alice.token,
    body: {
      op: "paint",
      to: "bob",
      index: nonBlankIdx,
      color: target[nonBlankIdx],
      mutationId: "a-1",
      expectedRevision: 0,
    },
  });
  assert.equal(p1.status, 200);
  assert.equal(p1.body.revision, 1);
  assert.equal(p1.body.score, 1);
  assert.equal(p1.body.cells[nonBlankIdx], target[nonBlankIdx]);

  // Bob tries stale expectedRevision: 0 -> 409 conflict
  const stale = await dispatch({
    action: "arcade",
    token: bob.token,
    body: {
      op: "paint",
      to: "alice",
      index: blankIdx,
      color: 1,
      mutationId: "b-stale",
      expectedRevision: 0,
    },
  });
  assert.equal(stale.status, 409);

  // Bob paints an extra blank cell -> score decreases by 1 (1 - 1 = 0)
  nowMs += 1000;
  const p2 = await dispatch({
    action: "arcade",
    token: bob.token,
    body: {
      op: "paint",
      to: "alice",
      index: blankIdx,
      color: 2,
      mutationId: "b-1",
      expectedRevision: 1,
    },
  });
  assert.equal(p2.status, 200);
  assert.equal(p2.body.revision, 2);
  assert.equal(p2.body.score, 0);

  // Stale reset -> 409
  const staleReset = await dispatch({
    action: "arcade",
    token: alice.token,
    body: { op: "reset", to: "bob", mutationId: "r-stale", expectedRevision: 1 },
  });
  assert.equal(staleReset.status, 409);

  // Valid reset clears cells and advances revision
  nowMs += 1000;
  const resetRes = await dispatch({
    action: "arcade",
    token: alice.token,
    body: { op: "reset", to: "bob", mutationId: "r-1", expectedRevision: 2 },
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.body.revision, 3);
  assert.equal(resetRes.body.score, 0);
  assert.ok(resetRes.body.cells.every((v) => v === 0));

  // Exact match achieves maximum score (count of non-blank target cells)
  const expectedMaxScore = target.filter((v) => v !== 0).length;
  assert.equal(computeArcadeScore(target.slice(), target), expectedMaxScore);
});

test("arcade idempotency across reconnect, lost ack, and server restart", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const { dispatch, env, alice, bob } = await setupThreeUsers(dataDir, () => nowMs);
  await makeFriends(dispatch, alice.token, "alice", bob.token, "bob");

  const initial = await dispatch({ action: "arcade", token: alice.token, body: { op: "state", to: "bob" } });
  const target = initial.body.target;
  const idx0 = target.findIndex((v) => v !== 0);
  const idx1 = target.findIndex((v, i) => i !== idx0 && v !== 0);

  // Alice paints with mutationId "lost-ack-1"
  nowMs += 1000;
  const firstAck = await dispatch({
    action: "arcade",
    token: alice.token,
    body: {
      op: "paint",
      to: "bob",
      index: idx0,
      color: target[idx0],
      mutationId: "lost-ack-1",
      expectedRevision: 0,
    },
  });
  assert.equal(firstAck.status, 200);
  assert.equal(firstAck.body.revision, 1);

  // Bob advances the board to revision 2
  nowMs += 1000;
  const bobMove = await dispatch({
    action: "arcade",
    token: bob.token,
    body: {
      op: "paint",
      to: "alice",
      index: idx1,
      color: target[idx1],
      mutationId: "bob-move-1",
      expectedRevision: 1,
    },
  });
  assert.equal(bobMove.status, 200);
  assert.equal(bobMove.body.revision, 2);

  // Server restarts (new createOnline instance reading persisted online.json)
  const restartedDispatch = createOnline({ dataDir, env, now: () => nowMs });

  // Alice retries "lost-ack-1" after restart; gets original revision-1 ack
  const retryAck = await restartedDispatch({
    action: "arcade",
    token: alice.token,
    body: {
      op: "paint",
      to: "bob",
      index: idx0,
      color: target[idx0],
      mutationId: "lost-ack-1",
      expectedRevision: 0,
    },
  });
  assert.equal(retryAck.status, 200);
  assert.deepEqual(retryAck.body, firstAck.body);

  // Reusing same mutationId with a different payload returns 409 idempotency_conflict
  const conflictReuse = await restartedDispatch({
    action: "arcade",
    token: alice.token,
    body: {
      op: "paint",
      to: "bob",
      index: idx1,
      color: target[idx1],
      mutationId: "lost-ack-1",
      expectedRevision: 0,
    },
  });
  assert.equal(conflictReuse.status, 409);

  // Current board state still has both Alice's and Bob's moves at revision 2
  const afterRestartState = await restartedDispatch({
    action: "arcade",
    token: bob.token,
    body: { op: "state", to: "alice" },
  });
  assert.equal(afterRestartState.status, 200);
  assert.equal(afterRestartState.body.revision, 2);
  assert.equal(afterRestartState.body.cells[idx0], target[idx0]);
  assert.equal(afterRestartState.body.cells[idx1], target[idx1]);
  assert.deepEqual(afterRestartState.body.target, target);
});

test("arcade excludes third party, prevents old board reappearing after revoke/re-friend and block/unblock, and supports recovery", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const { dispatch, alice, bob, carol } = await setupThreeUsers(dataDir, () => nowMs);

  // Alice <-> Bob and Alice <-> Carol are friends; Bob and Carol are NOT friends
  await makeFriends(dispatch, alice.token, "alice", bob.token, "bob");
  await makeFriends(dispatch, alice.token, "alice", carol.token, "carol");

  const abState = await dispatch({ action: "arcade", token: alice.token, body: { op: "state", to: "bob" } });
  const targetAB = abState.body.target;
  const idx = targetAB.findIndex((v) => v !== 0);

  nowMs += 1000;
  const paintRes = await dispatch({
    action: "arcade",
    token: alice.token,
    body: {
      op: "paint",
      to: "bob",
      index: idx,
      color: targetAB[idx],
      mutationId: "ab-1",
      expectedRevision: 0,
    },
  });
  assert.equal(paintRes.status, 200);
  assert.equal(paintRes.body.revision, 1);

  // Third-party Carol cannot access Bob's match or see Alice+Bob's board via Alice
  const carolToBob = await dispatch({ action: "arcade", token: carol.token, body: { op: "state", to: "bob" } });
  assert.equal(carolToBob.status, 403);
  const carolToAlice = await dispatch({ action: "arcade", token: carol.token, body: { op: "state", to: "alice" } });
  assert.equal(carolToAlice.status, 200);
  assert.equal(carolToAlice.body.revision, 0);
  assert.ok(carolToAlice.body.cells.every((v) => v === 0));

  // Alice revokes Bob -> both are immediately denied
  assert.equal((await dispatch({ action: "revoke", token: alice.token, body: { username: "bob" } })).status, 200);
  assert.equal((await dispatch({ action: "arcade", token: alice.token, body: { op: "state", to: "bob" } })).status, 403);
  assert.equal((await dispatch({ action: "arcade", token: bob.token, body: { op: "state", to: "alice" } })).status, 403);
  assert.equal(
    (
      await dispatch({
        action: "arcade",
        token: alice.token,
        body: { op: "paint", to: "bob", index: idx, color: 1, mutationId: "ab-1", expectedRevision: 0 },
      })
    ).status,
    403
  );

  // Re-friend Alice & Bob -> old board MUST NOT reappear
  await makeFriends(dispatch, alice.token, "alice", bob.token, "bob");
  const refriendState = await dispatch({ action: "arcade", token: bob.token, body: { op: "state", to: "alice" } });
  assert.equal(refriendState.status, 200);
  assert.equal(refriendState.body.revision, 0);
  assert.equal(refriendState.body.score, 0);
  assert.ok(refriendState.body.cells.every((v) => v === 0));

  // Paint again, then block -> denied -> unblock & re-friend -> fresh board
  nowMs += 1000;
  assert.equal(
    (
      await dispatch({
        action: "arcade",
        token: bob.token,
        body: {
          op: "paint",
          to: "alice",
          index: idx,
          color: targetAB[idx],
          mutationId: "ab-2",
          expectedRevision: 0,
        },
      })
    ).status,
    200
  );
  assert.equal((await dispatch({ action: "block", token: alice.token, body: { username: "bob" } })).status, 200);
  assert.equal((await dispatch({ action: "arcade", token: bob.token, body: { op: "state", to: "alice" } })).status, 403);

  assert.equal((await dispatch({ action: "unblock", token: alice.token, body: { username: "bob" } })).status, 200);
  await makeFriends(dispatch, alice.token, "alice", bob.token, "bob");
  const postBlockState = await dispatch({ action: "arcade", token: alice.token, body: { op: "state", to: "bob" } });
  assert.equal(postBlockState.status, 200);
  assert.equal(postBlockState.body.revision, 0);
  assert.ok(postBlockState.body.cells.every((v) => v === 0));

  // Account recovery revokes old token; new login resumes arcade
  const recRes = await dispatch({
    action: "recover",
    body: {
      username: "alice",
      recoveryCode: alice.recoveryCode,
      password: "alice-new-password-2",
    },
  });
  assert.equal(recRes.status, 200);

  const oldTokenRes = await dispatch({ action: "arcade", token: alice.token, body: { op: "state", to: "bob" } });
  assert.equal(oldTokenRes.status, 401);

  const newLogin = await dispatch({
    action: "login",
    body: { username: "alice", password: "alice-new-password-2" },
  });
  assert.equal(newLogin.status, 200);

  const resumed = await dispatch({
    action: "arcade",
    token: newLogin.body.token,
    body: {
      op: "paint",
      to: "bob",
      index: idx,
      color: targetAB[idx],
      mutationId: "ab-after-recover",
      expectedRevision: 0,
    },
  });
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.revision, 1);

  // Verify persisted db structure on disk
  const rawDb = JSON.parse(await fs.readFile(path.join(dataDir, ONLINE_FILENAME), "utf8"));
  assert.ok(rawDb.arcade && rawDb.arcade.boards["alice:bob"]);
});

test("arcade bounds idempotency cache and board count", () => {
  const db = { arcade: {} };
  let now = 1000;
  const ctx = { db, username: "alice", canShare: () => true, now };

  for (let i = 0; i < 80; i++) {
    ctx.now = now + i;
    const res = applyArcade(ctx, {
      op: "paint",
      to: "bob",
      index: i % GRID_SIZE,
      color: (i % 5) + 1,
      mutationId: `m-${i}`,
      expectedRevision: i,
    });
    assert.equal(res.revision, i + 1);
  }
  assert.ok(Object.keys(db.arcade.boards["alice:bob"].idempotency).length <= 64);

  // Board count is bounded to <= 500
  for (let b = 0; b < 520; b++) {
    ctx.now = 10_000 + b;
    applyArcade(ctx, {
      op: "paint",
      to: `friend${String(b).padStart(4, "0")}`,
      index: 0,
      color: 1,
      mutationId: "init",
      expectedRevision: 0,
    });
  }
  assert.ok(Object.keys(db.arcade.boards).length <= 500);
});
