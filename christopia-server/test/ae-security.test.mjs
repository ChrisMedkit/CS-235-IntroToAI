import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { PassThrough, Readable } from "node:stream";
import test from "node:test";
import { promisify } from "node:util";
import { askAi, defaultOllamaTransport } from "../src/ai.mjs";
import { applyArcade } from "../src/arcade.mjs";
import { MAX_BACKUP_FILE_BYTES, restoreBackup, verifyBackup } from "../src/backup.mjs";
import { loadConfig, MIN_TOKEN_LENGTH, resolveDataDir } from "../src/config.mjs";
import {
  applyExperiments,
  MAX_CREATE_IDEMPOTENCY_PER_USER,
  MAX_EXPERIMENTS_PER_OWNER,
  MAX_GLOBAL_EXPERIMENTS,
} from "../src/experiments.mjs";
import { createAppServer } from "../src/http.mjs";
import {
  acquireOnlineLock,
  createOnline,
  ONLINE_FILENAME,
  ONLINE_LOCK_FILENAME,
  validateOnlineDb,
  verifySecret,
} from "../src/online.mjs";
import { provisionInviteCode, setUserRole } from "../src/online-admin.mjs";
import { applySocial, SOCIAL_LIMITS } from "../src/social.mjs";
import {
  canonicalize,
  hasForbiddenPrototypeKey,
  LOCK_FILENAME,
  Store,
  StoreError,
  validateState,
} from "../src/store.mjs";
import {
  ALLOWED_ORIGIN,
  makeFriends,
  makeTempDir,
  setupThreeUsers,
  startTestServer,
  TEST_TOKEN,
} from "./helpers/server-test.mjs";

const execFileAsync = promisify(execFile);

test("1. verifySecret strictly enforces scrypt salt/hash hex format and lengths", async (t) => {
  const validSalt = "0123456789abcdef0123456789abcdef";
  const validDerived = crypto.scryptSync("correct-horse-battery", validSalt, 64).toString("hex");
  const validStored = `scrypt$${validSalt}$${validDerived}`;

  assert.equal(await verifySecret("correct-horse-battery", validStored), true);
  assert.equal(await verifySecret("wrong-password", validStored), false);

  const malformedHashes = [
    "",
    "not-scrypt",
    `scrypt$${validSalt}$`,
    `scrypt$${validSalt}$zz`,
    `scrypt$${validSalt}$${"a".repeat(64)}`, // truncated (32 bytes instead of 64)
    `scrypt$${validSalt}$${"g".repeat(128)}`, // non-hex
    `scrypt$short$${validDerived}`,
    `scrypt$${"z".repeat(32)}$${validDerived}`,
    `scrypt$${validSalt}$${validDerived}$extra`,
    null,
    undefined,
    123,
  ];

  for (const bad of malformedHashes) {
    assert.equal(await verifySecret("anything", bad), false, `Expected false for ${String(bad)}`);
  }

  // Verify corrupted stored hash in online.json cannot authenticate via login or recover.
  const dataDir = await makeTempDir(t, "christopia-ae-scrypt-");
  const { dispatch } = await setupThreeUsers(dataDir);
  const dbPath = path.join(dataDir, ONLINE_FILENAME);
  const db = JSON.parse(await fs.readFile(dbPath, "utf8"));
  db.users.alice.passwordHash = `scrypt$${validSalt}$zz`;
  db.users.alice.recoveryCodeHash = `scrypt$${validSalt}$${"a".repeat(64)}`;
  await fs.writeFile(dbPath, JSON.stringify(db), "utf8");

  const loginRes = await dispatch({
    action: "login",
    body: { username: "alice", password: "alice-password-1" },
  });
  assert.equal(loginRes.status, 401);

  const recoverRes = await dispatch({
    action: "recover",
    body: { username: "alice", recoveryCode: "anything", password: "new-password-123" },
  });
  assert.equal(recoverRes.status, 401);
});

test("2. prototype-key depth caps, null-prototype canonicalize, DB validators, and HTTP JSON limits", async (t) => {
  // hasForbiddenPrototypeKey rejects depth > 32 instead of silently returning false
  let depth32 = { leaf: "ok" };
  for (let i = 0; i < 32; i++) {
    depth32 = { nested: depth32 };
  }
  assert.equal(hasForbiddenPrototypeKey(depth32), false);

  const depth33 = { nested: depth32 };
  assert.equal(hasForbiddenPrototypeKey(depth33), true);

  // Prototype key hidden at depth 10 is caught
  let deepProto = JSON.parse('{"__proto__":{"polluted":true}}');
  for (let i = 0; i < 10; i++) {
    deepProto = { wrap: deepProto };
  }
  assert.equal(hasForbiddenPrototypeKey(deepProto), true);

  // canonicalize uses null-prototype objects, rejects forbidden keys, and caps depth at 64
  const canon = canonicalize({ b: 2, a: { y: 1, x: 0 } });
  assert.equal(Object.getPrototypeOf(canon), null);
  assert.equal(JSON.stringify(canon), '{"a":{"x":0,"y":1},"b":2}');

  for (const key of ["__proto__", "constructor", "prototype"]) {
    const evil = JSON.parse(`{"${key}":{"admin":true}}`);
    assert.throws(() => canonicalize(evil), /Forbidden prototype key/i);
  }

  let depth65 = { leaf: 1 };
  for (let i = 0; i < 65; i++) {
    depth65 = { next: depth65 };
  }
  assert.throws(() => canonicalize(depth65), /Maximum canonicalization depth/i);

  // validateState & validateOnlineDb reject prototype keys and excessive nesting
  const badState = JSON.parse(
    '{"version":1,"files":{"a":{"__proto__":{"x":1}}},"idempotency":{},"jobs":[],"metrics":[],"lastBackupAt":null}'
  );
  assert.throws(() => validateState(badState), /disallowed property keys/i);

  const badOnlineDb = JSON.parse(
    '{"version":1,"users":{},"sessions":{},"inviteCodes":{},"friends":{},"incoming":{},"outgoing":{},"blocked":{},"social":{"__proto__":{"x":1}},"reports":[]}'
  );
  assert.throws(() => validateOnlineDb(badOnlineDb), /disallowed property keys/i);

  // HTTP readJsonBody enforces depth <= 32, keys <= 10_000, nodes <= 20_000 without stack overflow
  const dataDir = await makeTempDir(t, "christopia-ae-json-limits-");
  const srv = await startTestServer(dataDir);
  t.after(() => srv.close());

  const headers = {
    Authorization: `Bearer ${TEST_TOKEN}`,
    "Content-Type": "application/json",
  };

  // Deeply nested JSON (5000 levels) must fail cleanly with 400 (no stack overflow)
  const hugeDepthRaw = `${'{"a":'.repeat(5000)}1${"}".repeat(5000)}`;
  const hugeDepthRes = await fetch(`${srv.url}/jobs`, {
    method: "POST",
    headers,
    body: hugeDepthRaw,
  });
  assert.equal(hugeDepthRes.status, 400);

  // Depth 33 JSON object
  const depth33Raw = `${'{"a":'.repeat(33)}1${"}".repeat(33)}`;
  const depth33Res = await fetch(`${srv.url}/jobs`, {
    method: "POST",
    headers,
    body: depth33Raw,
  });
  assert.equal(depth33Res.status, 400);

  // > 10,000 keys must return 400
  const manyKeysObj = {};
  for (let i = 0; i < 10_001; i++) {
    manyKeysObj[`k${i}`] = 1;
  }
  const manyKeysRes = await fetch(`${srv.url}/files/many-keys`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ expectedRevision: 0, mutationId: "mk-1", item: manyKeysObj }),
  });
  assert.equal(manyKeysRes.status, 400);

  // > 20,000 nodes must return 400
  const manyNodesRes = await fetch(`${srv.url}/files/many-nodes`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ expectedRevision: 0, mutationId: "mn-1", item: { arr: new Array(20_001).fill(0) } }),
  });
  assert.equal(manyNodesRes.status, 400);

  // Legitimate POST /jobs with 10,000 values continues to pass
  const maxJobRes = await fetch(`${srv.url}/jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ values: new Array(10_000).fill(1) }),
  });
  assert.equal(maxJobRes.status, 201);
});

test("3. username normalization, reserved usernames, and strict raster data-URL image validation", () => {
  const db = { social: {}, arcade: {}, experiments: {} };
  const canShare = () => true;

  // Normalization works in social.mjs
  const msg = applySocial(
    { db, username: " Alice ", canShare, now: 1000 },
    { op: "create", kind: "message", to: " BOB ", text: "hi", mutationId: "norm-1" }
  );
  assert.equal(msg.item.from, "alice");
  assert.equal(msg.item.to, "bob");

  // Reserved and malformed usernames rejected across social, arcade, and experiments
  const badNames = ["__proto__", "constructor", "prototype", "toString", "valueOf", "a@b", "ab", "a".repeat(33)];
  for (const bad of badNames) {
    assert.throws(
      () =>
        applySocial(
          { db, username: "alice", canShare, now: 1001 },
          { op: "create", kind: "message", to: bad, text: "hi", mutationId: `s-${bad}` }
        ),
      (err) => err.status === 400
    );
    assert.throws(
      () =>
        applySocial(
          { db, username: bad, canShare, now: 1001 },
          { op: "journalGet" }
        ),
      (err) => err.status === 400
    );
    assert.throws(
      () => applyArcade({ db, username: "alice", canShare, now: 1001 }, { op: "state", to: bad }),
      (err) => err.status === 400
    );
    assert.throws(
      () => applyArcade({ db, username: bad, canShare, now: 1001 }, { op: "state", to: "bob" }),
      (err) => err.status === 400
    );
    assert.throws(
      () =>
        applyExperiments(
          { db, username: bad, canShare, now: 1001 },
          { op: "list" }
        ),
      (err) => err.status === 400
    );
  }

  // validateImage: reject http://, https://, credentials, loopback/private, SVG, bad base64
  const badImages = [
    "http://example.com/a.png",
    "https://example.com/a.png",
    "https://user:pass@example.com/a.png",
    "https://127.0.0.1/a.png",
    "https://localhost/a.png",
    "https://192.168.1.1/a.png",
    "data:image/svg+xml;base64,PHN2Zz4=",
    "data:image/png;base64,AAA",
    "data:image/png;base64,====",
    "javascript:alert(1)",
  ];
  for (let i = 0; i < badImages.length; i++) {
    assert.throws(
      () =>
        applySocial(
          { db, username: "alice", canShare, now: 2000 + i },
          { op: "create", kind: "photo", to: "bob", image: badImages[i], mutationId: `img-bad-${i}` }
        ),
      (err) => err.status === 400,
      `Expected 400 for image ${badImages[i]}`
    );
  }

  // Valid raster data URLs succeed
  for (const goodImage of [
    "data:image/png;base64,iVBORw0KGgo=",
    "data:image/jpeg;base64,/9j/4AAQ",
    "data:image/gif;base64,R0lGODlh",
    "data:image/webp;base64,UklGRh4=",
  ]) {
    const res = applySocial(
      { db, username: "alice", canShare, now: 3000 },
      { op: "create", kind: "photo", to: "bob", image: goodImage, mutationId: `img-good-${goodImage}` }
    );
    assert.equal(res.item.image, goodImage);
  }
});

test("4. per-owner experiment quotas isolate users from cross-user eviction", () => {
  const db = {};
  const note = { version: 1, type: "note", data: { text: "keep me" } };

  const bobCtx = { db, username: "bob", canShare: () => false, now: 100 };
  const bobExp = applyExperiments(bobCtx, {
    op: "create",
    title: "Bob Protected",
    record: note,
    mutationId: "bob-keep-1",
  });

  // Alice creates past both MAX_CREATE_IDEMPOTENCY_PER_USER and MAX_EXPERIMENTS_PER_OWNER
  const aliceCtx = { db, username: "alice", canShare: () => false, now: 200 };
  for (let i = 0; i < MAX_EXPERIMENTS_PER_OWNER + 15; i++) {
    aliceCtx.now += 1;
    applyExperiments(aliceCtx, {
      op: "create",
      title: `Alice Exp ${i}`,
      record: note,
      mutationId: `alice-bulk-${i}`,
    });
  }

  // Bob's experiment and idempotency record must remain completely intact!
  const bobFetched = applyExperiments(bobCtx, { op: "get", id: bobExp.id });
  assert.equal(bobFetched.id, bobExp.id);
  assert.equal(bobFetched.title, "Bob Protected");
  const bobReplay = applyExperiments(bobCtx, {
    op: "create",
    title: "Bob Protected",
    record: note,
    mutationId: "bob-keep-1",
  });
  assert.equal(bobReplay.id, bobExp.id);

  // Alice's items & idempotency entries are strictly bounded to her per-user caps
  const aliceOwned = Object.values(db.experiments.items).filter((e) => e.owner === "alice");
  const aliceIdems = Object.keys(db.experiments.createIdempotency).filter((k) => k.startsWith("alice:"));
  assert.equal(aliceOwned.length, MAX_EXPERIMENTS_PER_OWNER);
  assert.equal(aliceIdems.length, MAX_CREATE_IDEMPOTENCY_PER_USER);

  // Fill remaining global capacity across 4 owners, then verify a 5th owner gets 413 instead of evicting others
  const owners = ["user_c", "user_d", "user_e"];
  let currentTotal = Object.keys(db.experiments.items).length;
  for (const owner of owners) {
    const ctx = { db, username: owner, canShare: () => false, now: 10_000 };
    while (
      currentTotal < MAX_GLOBAL_EXPERIMENTS &&
      Object.values(db.experiments.items).filter((e) => e.owner === owner).length < MAX_EXPERIMENTS_PER_OWNER
    ) {
      ctx.now += 1;
      applyExperiments(ctx, {
        op: "create",
        title: `${owner} Exp`,
        record: note,
        mutationId: `${owner}-${ctx.now}`,
      });
      currentTotal += 1;
    }
  }
  assert.equal(Object.keys(db.experiments.items).length, MAX_GLOBAL_EXPERIMENTS);

  assert.throws(
    () =>
      applyExperiments(
        { db, username: "new_user", canShare: () => false, now: 99_999 },
        { op: "create", title: "Overflow", record: note, mutationId: "overflow-1" }
      ),
    (err) => err.status === 413 && err.code === "experiment_limit_exceeded"
  );
  assert.ok(Object.hasOwn(db.experiments.items, bobExp.id));
});

test("5. rate limiter prevents eviction bypass, constant-work scrypt, suspended recover/invite/accept, reports isolation, profile/password checks, prunePresence", async (t) => {
  const dataDir = await makeTempDir(t, "christopia-ae-online-sec-");
  let nowMs = 1_700_000_000_000;
  const env = { CHRISTOPIA_ONLINE_INVITES: "1" };

  const aliceInv = await provisionInviteCode({ dataDir, role: "moderator" });
  const bobInv = await provisionInviteCode({ dataDir, role: "user" });
  const carolInv = await provisionInviteCode({ dataDir, role: "user" });
  const extraInv = await provisionInviteCode({ dataDir, role: "user" });

  const dispatch = createOnline({
    dataDir,
    env,
    now: () => nowMs,
    rateLimits: { authWindowMs: 60_000, authMax: 3, actionWindowMs: 60_000, actionMax: 2000 },
  });

  const alice = await dispatch({
    action: "register",
    body: { username: "alice", password: "alice-password-1", code: aliceInv.code },
  });
  const bob = await dispatch({
    action: "register",
    body: { username: "bob", password: "bob-password-1", code: bobInv.code },
  });
  const carol = await dispatch({
    action: "register",
    body: { username: "carol", password: "carol-password-1", code: carolInv.code },
  });
  assert.equal(alice.status, 201);
  assert.equal(bob.status, 201);
  assert.equal(carol.status, 201);

  // Password validation rejects whitespace-only and control chars (advance window to avoid authMax=3)
  nowMs += 61_000;
  for (const badPass of ["        ", "pass\nword1", "pass\x00word1", "pass\x7fword1"]) {
    nowMs += 61_000;
    const res = await dispatch({
      action: "register",
      body: { username: "badpassuser", password: badPass, code: extraInv.code },
    });
    assert.equal(res.status, 400);
  }

  // Lock out login:alice with 3 failed attempts
  for (let i = 0; i < 3; i++) {
    assert.equal(
      (await dispatch({ action: "login", body: { username: "alice", password: "wrong-password" } })).status,
      401
    );
  }
  assert.equal(
    (await dispatch({ action: "login", body: { username: "alice", password: "wrong-password" } })).status,
    429
  );

  // Flood 4200 bogus usernames -> routed to shared login:__unknown__, must NOT evict blocked login:alice
  for (let i = 0; i < 4200; i++) {
    const res = await dispatch({
      action: "login",
      body: { username: `bogus_user_${i}`, password: "wrong-password" },
    });
    assert.equal(res.status, i < 3 ? 401 : 429);
  }
  assert.equal(
    (await dispatch({ action: "login", body: { username: "alice", password: "alice-password-1" } })).status,
    429
  );

  // Same for recover: lock out recover:alice, flood bogus usernames, verify recover:alice stays blocked
  for (let i = 0; i < 3; i++) {
    assert.equal(
      (
        await dispatch({
          action: "recover",
          body: { username: "alice", recoveryCode: "wrong-code", password: "new-password-123" },
        })
      ).status,
      401
    );
  }
  assert.equal(
    (
      await dispatch({
        action: "recover",
        body: { username: "alice", recoveryCode: "wrong-code", password: "new-password-123" },
      })
    ).status,
    429
  );
  for (let i = 0; i < 4200; i++) {
    const res = await dispatch({
      action: "recover",
      body: { username: `unknown_rec_${i}`, recoveryCode: "wrong-code", password: "new-password-123" },
    });
    assert.equal(res.status, i < 3 ? 401 : 429);
  }
  assert.equal(
    (
      await dispatch({
        action: "recover",
        body: { username: "alice", recoveryCode: alice.body.recoveryCode, password: "new-password-123" },
      })
    ).status,
    429
  );

  // Advance window and test constant-work scrypt on nonexistent user (verify real scrypt execution time > 2ms for 3 calls)
  nowMs += 61_000;
  const t0 = performance.now();
  for (let i = 0; i < 3; i++) {
    const r = await dispatch({
      action: "login",
      body: { username: "nonexistent_acct", password: "some-password-123" },
    });
    assert.equal(r.status, 401);
  }
  assert.ok(performance.now() - t0 >= 5, "Expected real scrypt work on nonexistent usernames");

  // Profile validation: control chars and prototype keys in displayName, bio, decoration
  for (const badProfile of [
    { displayName: "Bob\nBuilder" },
    { displayName: "Bob\u0000" },
    { bio: "null\u0000bio" },
    { bio: "esc\x1bbio" },
    { decoration: "gold\tframe" },
    { decoration: { badge: "ok\nno" } },
    JSON.parse('{"decoration":{"__proto__":{"polluted":true}}}'),
  ]) {
    const res = await dispatch({
      action: "profile",
      token: bob.body.token,
      body: badProfile,
    });
    assert.equal(res.status, 400);
  }
  // Multiline bio with \n is permitted
  const multilineBioRes = await dispatch({
    action: "profile",
    token: bob.body.token,
    body: { bio: "Line 1\nLine 2" },
  });
  assert.equal(multilineBioRes.status, 200);
  assert.equal(multilineBioRes.body.user.bio, "Line 1\nLine 2");

  // Invite & accept: reject nonexistent/suspended targets; suspended recover returns 403 after verifying recoveryCode
  assert.equal(
    (await dispatch({ action: "invite", token: alice.body.token, body: { username: "ghost_user" } })).status,
    404
  );

  // Alice invites Carol, then moderator suspends Carol -> invite/accept checks
  assert.equal(
    (await dispatch({ action: "invite", token: alice.body.token, body: { username: "carol" } })).status,
    200
  );
  // Bob invites Alice before Bob is suspended, then Alice tries to accept after Bob is suspended
  assert.equal(
    (await dispatch({ action: "invite", token: bob.body.token, body: { username: "alice" } })).status,
    200
  );
  assert.equal(
    (
      await dispatch({
        action: "moderate",
        token: alice.body.token,
        body: { username: "bob", suspended: true },
      })
    ).status,
    200
  );
  assert.equal(
    (await dispatch({ action: "invite", token: carol.body.token, body: { username: "bob" } })).status,
    403
  );
  assert.equal(
    (await dispatch({ action: "accept", token: alice.body.token, body: { username: "bob" } })).status,
    403
  );

  // Suspended user recover: wrong code -> 401; valid code -> 403 without rotating code/password
  assert.equal(
    (
      await dispatch({
        action: "recover",
        body: { username: "bob", recoveryCode: "wrong-code", password: "bob-password-2" },
      })
    ).status,
    401
  );
  const suspendedRecover = await dispatch({
    action: "recover",
    body: { username: "bob", recoveryCode: bob.body.recoveryCode, password: "bob-password-2" },
  });
  assert.equal(suspendedRecover.status, 403);
  assert.equal(suspendedRecover.body.error, "account_suspended");

  // Unsuspend Bob -> original password & recovery code still intact!
  assert.equal(
    (
      await dispatch({
        action: "moderate",
        token: alice.body.token,
        body: { username: "bob", suspended: false },
      })
    ).status,
    200
  );
  const bobLoginAfterUnsuspend = await dispatch({
    action: "login",
    body: { username: "bob", password: "bob-password-1" },
  });
  assert.equal(bobLoginAfterUnsuspend.status, 200);
  const bobToken = bobLoginAfterUnsuspend.body.token;

  // Report flooding by Carol must NOT evict Bob's report
  assert.equal(
    (
      await dispatch({
        action: "report",
        token: bobToken,
        body: { username: "carol", reason: "Bob's preserved report" },
      })
    ).status,
    201
  );
  for (let i = 0; i < 65; i++) {
    const r = await dispatch({
      action: "report",
      token: carol.body.token,
      body: { username: "bob", reason: `Carol spam ${i}` },
    });
    assert.equal(r.status, 201);
  }
  const modState = await dispatch({ action: "state", token: alice.body.token, body: {} });
  assert.ok(modState.body.reports.some((r) => r.reporter === "bob" && r.reason === "Bob's preserved report"));
  assert.equal(modState.body.reports.filter((r) => r.reporter === "carol").length, 50);

  // prunePresence filters suspended & blocked users in experiments
  assert.equal(
    (await dispatch({ action: "accept", token: carol.body.token, body: { username: "alice" } })).status,
    200
  );
  assert.equal(
    (await dispatch({ action: "accept", token: alice.body.token, body: { username: "bob" } })).status,
    200
  );
  const expCreate = await dispatch({
    action: "experiments",
    token: alice.body.token,
    body: {
      op: "create",
      title: "Presence Filter",
      record: { version: 1, type: "note", data: { text: "hello" } },
      mutationId: "exp-pres-1",
    },
  });
  assert.equal(expCreate.status, 200);
  const expId = expCreate.body.id;

  await dispatch({
    action: "experiments",
    token: alice.body.token,
    body: { op: "grant", id: expId, to: "bob", role: "viewer" },
  });
  await dispatch({
    action: "experiments",
    token: alice.body.token,
    body: { op: "grant", id: expId, to: "carol", role: "viewer" },
  });
  await dispatch({ action: "experiments", token: bobToken, body: { op: "get", id: expId } });
  const carolGet = await dispatch({ action: "experiments", token: carol.body.token, body: { op: "get", id: expId } });
  assert.deepEqual(carolGet.body.presence, ["alice", "bob", "carol"]);

  // Suspend Bob -> Bob disappears from presence immediately
  await dispatch({
    action: "moderate",
    token: alice.body.token,
    body: { username: "bob", suspended: true },
  });
  const aliceGetAfterSuspend = await dispatch({
    action: "experiments",
    token: alice.body.token,
    body: { op: "get", id: expId },
  });
  assert.deepEqual(aliceGetAfterSuspend.body.presence, ["alice", "carol"]);
});

test("6. lockfile 0-byte recovery, reclaim race safety, withOnlineDb consistency, and store.mjs lock/ID checks", async (t) => {
  // 6A. 0-byte online lockfile recovery (> 5s mtime) & concurrent stale-lock reclaim race
  const lockDir = await makeTempDir(t, "christopia-ae-lock-");
  const onlineLockPath = path.join(lockDir, ONLINE_LOCK_FILENAME);

  // Fresh 0-byte lockfile is NOT reclaimed immediately when someone creates it right now
  await fs.writeFile(onlineLockPath, "", "utf8");
  const past = new Date(Date.now() - 10_000);
  await fs.utimes(onlineLockPath, past, past);

  // Persistently 0-byte lockfile older than 5s IS recovered cleanly
  const releaseRecovered = await acquireOnlineLock(lockDir);
  await releaseRecovered();

  // Concurrent stale lock reclaim race: two callers must NEVER steal each other's live lock
  await fs.writeFile(
    onlineLockPath,
    JSON.stringify({ pid: 99999999, token: "stale-dead-token", acquiredAt: Date.now() - 1000 }),
    "utf8"
  );
  let active = 0;
  let maxActive = 0;
  const worker = async (holdMs) => {
    const release = await acquireOnlineLock(lockDir);
    try {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, holdMs));
      active -= 1;
    } finally {
      await release();
    }
  };
  await Promise.all([worker(120), worker(20)]);
  assert.equal(maxActive, 1);

  // 6B. withOnlineDb: avoid double rate-limit charge on retry, drop cache on readOnly error, sync presence on reload
  const dbDir = await makeTempDir(t, "christopia-ae-withdb-");
  let nowMs = 1_700_000_000_000;
  const { code } = await provisionInviteCode({ dataDir: dbDir, role: "user" });
  const dispatch = createOnline({
    dataDir: dbDir,
    env: { CHRISTOPIA_ONLINE_INVITES: "1" },
    now: () => nowMs,
    rateLimits: { authWindowMs: 60_000, authMax: 10, actionWindowMs: 200_000, actionMax: 2 },
  });
  const reg = await dispatch({
    action: "register",
    body: { username: "alice", password: "alice-password-1", code },
  });
  assert.equal(reg.status, 201);
  const tok = reg.body.token;

  // Warm cache (1st action)
  assert.equal((await dispatch({ action: "me", token: tok, body: {} })).status, 200);

  // Advance past LAST_ACTIVE_PERSIST_INTERVAL_MS (60s) so next `me` triggers dirty flush,
  // and inject an out-of-band online.json change right when the lock file is opened so
  // withOnlineDb detects latestSig !== cachedFileSig and exercises the retry path!
  nowMs += 65_000;
  const origOpen = fs.open.bind(fs);
  let injectedExternalUpdate = false;
  t.mock.method(fs, "open", async (filePath, ...rest) => {
    if (!injectedExternalUpdate && String(filePath).endsWith(ONLINE_LOCK_FILENAME)) {
      injectedExternalUpdate = true;
      const dbPath = path.join(dbDir, ONLINE_FILENAME);
      const raw = JSON.parse(await fs.readFile(dbPath, "utf8"));
      raw.users.alice.bio = "Updated right before lock";
      await fs.writeFile(dbPath, JSON.stringify(raw), "utf8");
    }
    return origOpen(filePath, ...rest);
  });

  // 2nd action hits retry reload — must NOT double-charge rate limiter (must succeed with 200!)
  const retryMe = await dispatch({ action: "me", token: tok, body: {} });
  t.mock.restoreAll();
  assert.equal(injectedExternalUpdate, true);
  assert.equal(retryMe.status, 200);
  assert.equal(retryMe.body.user.bio, "Updated right before lock");

  // 3rd action within 200s window hits actionMax=2 -> 429
  assert.equal((await dispatch({ action: "me", token: tok, body: {} })).status, 429);

  // Advance past rate window & test readOnly error invalidates cachedDb cleanly
  nowMs += 205_000;
  const badRoleErr = await dispatch({ action: "me", token: "invalid-token", body: {} });
  assert.equal(badRoleErr.status, 401);
  await setUserRole({ dataDir: dbDir, username: "alice", role: "moderator" });
  const afterErrorReload = await dispatch({ action: "me", token: tok, body: {} });
  assert.equal(afterErrorReload.status, 200);
  assert.equal(afterErrorReload.body.user.role, "moderator");

  // 6C. store.mjs: assert lock ownership in mutating methods, reject "." / "..", reject control chars in mutationId
  const storeDir = await makeTempDir(t, "christopia-ae-store-");
  const store = new Store(storeDir);
  await assert.rejects(
    store.putFile({ id: "a", expectedRevision: 0, mutationId: "m1", item: { x: 1 } }),
    (err) => err instanceof StoreError && err.code === "lock_lost"
  );
  await assert.rejects(
    store.runSummaryJob([1, 2]),
    (err) => err instanceof StoreError && err.code === "lock_lost"
  );

  await store.init();
  for (const dotId of [".", ".."]) {
    await assert.rejects(
      store.putFile({ id: dotId, expectedRevision: 0, mutationId: "m-dot", item: { x: 1 } }),
      (err) => err instanceof StoreError && err.code === "invalid_file_id"
    );
  }
  for (const badMut of ["mut\n1", "mut\x001", "mut\x7f1"]) {
    await assert.rejects(
      store.putFile({ id: "good-id", expectedRevision: 0, mutationId: badMut, item: { x: 1 } }),
      (err) => err instanceof StoreError && err.code === "invalid_mutation_id"
    );
  }

  // Simulate external lock loss while open -> mutating methods refuse with lock_lost
  await fs.rm(path.join(storeDir, LOCK_FILENAME), { force: true });
  await assert.rejects(
    store.putFile({ id: "good-id", expectedRevision: 0, mutationId: "m-lost", item: { x: 1 } }),
    (err) => err instanceof StoreError && err.code === "lock_lost"
  );
  await assert.rejects(
    store.runSummaryJob([1, 2, 3]),
    (err) => err instanceof StoreError && err.code === "lock_lost"
  );
  await store.close();
});

test("7. social.mjs bounds items/idempotency/removed and cascade-deletes orphaned replies", () => {
  const db = { social: {} };
  const canShare = () => true;

  // Cascade-delete multi-level replies when parent post is removed
  const p1 = applySocial(
    { db, username: "alice", canShare, now: 100 },
    { op: "create", kind: "post", to: "bob", text: "Parent", mutationId: "p1" }
  ).item;
  const r1 = applySocial(
    { db, username: "bob", canShare, now: 101 },
    { op: "create", kind: "reply", to: "alice", parentId: p1.id, text: "Child", mutationId: "r1" }
  ).item;
  const r2 = applySocial(
    { db, username: "alice", canShare, now: 102 },
    { op: "create", kind: "reply", to: "bob", parentId: r1.id, text: "Grandchild", mutationId: "r2" }
  ).item;
  assert.equal(db.social.items.length, 3);

  applySocial({ db, username: "alice", canShare, now: 103 }, { op: "remove", id: p1.id });
  assert.equal(db.social.items.length, 0);
  assert.equal(r2.parentId, r1.id);

  // Per-author isolation & bounds on items and numeric-key idempotency with frozen timestamp
  const bobMsg = applySocial(
    { db, username: "bob", canShare, now: 200 },
    { op: "create", kind: "message", to: "alice", text: "Bob protected", mutationId: "bob-1" }
  ).item;

  for (let i = 1; i <= SOCIAL_LIMITS.maxItemsPerAuthor + 10; i++) {
    applySocial(
      { db, username: "alice", canShare, now: 300 },
      { op: "create", kind: "message", to: "bob", text: `Msg ${i}`, mutationId: String(i) }
    );
  }
  assert.equal(
    db.social.items.filter((it) => it.from === "alice").length,
    SOCIAL_LIMITS.maxItemsPerAuthor
  );
  assert.ok(db.social.items.some((it) => it.id === bobMsg.id));
  assert.equal(
    Object.keys(db.social.idempotency.alice).length,
    SOCIAL_LIMITS.maxIdempotencyPerUser
  );
  // Newest numeric mutationId still replays idempotently
  const newestId = String(SOCIAL_LIMITS.maxItemsPerAuthor + 10);
  const replayNewest = applySocial(
    { db, username: "alice", canShare, now: 301 },
    { op: "create", kind: "message", to: "bob", text: `Msg ${newestId}`, mutationId: newestId }
  );
  assert.equal(replayNewest.item.createdAt, 300);

  // Bound social.removed FIFO
  for (let i = 0; i < SOCIAL_LIMITS.maxRemoved + 10; i++) {
    const m = applySocial(
      { db, username: "carol", canShare, now: 1000 + i },
      { op: "create", kind: "message", to: "bob", text: `rm ${i}`, mutationId: `rm-c-${i}` }
    ).item;
    applySocial({ db, username: "carol", canShare, now: 2000 + i }, { op: "remove", id: m.id });
  }
  assert.equal(Object.keys(db.social.removed).length, SOCIAL_LIMITS.maxRemoved);
});

test("8. HTTP hardening, config symlink/token length, ai.mjs wall-clock timeout/proto-keys, backup stat check, and server isMain", async (t) => {
  // 8A. config.mjs: symlink into REPO_ROOT rejected; short/whitespace token rejected
  const outsideDir = await makeTempDir(t, "christopia-ae-symlink-");
  const repoInside = path.resolve(import.meta.dirname, "../src");
  const symlinkPath = path.join(outsideDir, "repo-link");
  await fs.symlink(repoInside, symlinkPath);
  assert.throws(
    () => resolveDataDir(path.join(symlinkPath, "nested-data")),
    /outside the repository/i
  );

  assert.throws(
    () => loadConfig({ CHRISTOPIA_TOKEN: "short", CHRISTOPIA_DATA_DIR: outsideDir }),
    new RegExp(`at least ${MIN_TOKEN_LENGTH}`, "i")
  );
  assert.throws(
    () => loadConfig({ CHRISTOPIA_TOKEN: "has space inside token123", CHRISTOPIA_DATA_DIR: outsideDir }),
    /non-whitespace/i
  );

  // 8B. HTTP hardening: chunked 413, /online/<unknown> before body/lock, Content-Type enforcement, Home auth rate limit
  const httpDataDir = await makeTempDir(t, "christopia-ae-http-");
  const store = new Store(httpDataDir, {
    maxBodyBytes: 256,
    maxFileIdLength: 128,
    maxMutationIdLength: 128,
    maxItemBytes: 256,
    maxFiles: 50,
    maxJobValues: 50,
    maxJobsHistory: 50,
    maxMetricsHistory: 50,
    maxIdempotencyEntries: 50,
  });
  await store.init();
  const cfg = loadConfig(process.env, {
    host: "127.0.0.1",
    port: 0,
    token: TEST_TOKEN,
    allowedOrigins: [ALLOWED_ORIGIN],
    dataDir: httpDataDir,
    limits: { maxBodyBytes: 256 },
  });
  const server = createAppServer(cfg, store, {
    authRateLimit: { windowMs: 60_000, max: 3 },
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await store.close();
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Unknown /online/<action> returns 404 BEFORE reading 1 MiB body or acquiring online lock
  const unknownOnlineRes = await fetch(`${baseUrl}/online/not_a_valid_action`, {
    method: "POST",
    headers: { Origin: ALLOWED_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ huge: "x".repeat(10_000) }),
  });
  assert.equal(unknownOnlineRes.status, 404);
  await assert.rejects(fs.access(path.join(httpDataDir, ONLINE_LOCK_FILENAME)), { code: "ENOENT" });

  // Non-JSON Content-Type with body > 0 returns 415
  const badCtRes = await fetch(`${baseUrl}/jobs`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TEST_TOKEN}`,
      "Content-Type": "text/plain",
    },
    body: '{"values":[1,2,3]}',
  });
  assert.equal(badCtRes.status, 415);

  // Empty POST /online/me without Content-Type reaches online auth (401, not 415)
  const emptyMeRes = await fetch(`${baseUrl}/online/me`, {
    method: "POST",
    headers: { Origin: ALLOWED_ORIGIN },
  });
  assert.equal(emptyMeRes.status, 401);

  // Chunked upload > maxBodyBytes returns clean 413 JSON response (no ECONNRESET)
  const chunkStream = Readable.from(
    (async function* () {
      for (let i = 0; i < 20; i++) {
        yield Buffer.from("a".repeat(64));
        await new Promise((r) => setTimeout(r, 1));
      }
    })()
  );
  const chunked413 = await fetch(`${baseUrl}/jobs`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TEST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: chunkStream,
    duplex: "half",
  });
  assert.equal(chunked413.status, 413);
  const chunkedBody = await chunked413.json();
  assert.equal(chunkedBody.error, "payload_too_large");

  // Home bearer auth rate limiting: 3 failures -> 401, 4th -> 429
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${baseUrl}/status`, {
      headers: { Authorization: "Bearer wrong-home-token" },
    });
    assert.equal(r.status, 401);
  }
  const homeLimited = await fetch(`${baseUrl}/status`, {
    headers: { Authorization: `Bearer ${TEST_TOKEN}` },
  });
  assert.equal(homeLimited.status, 429);

  // 8C. ai.mjs: wall-clock timeout destroys req, maxResponseBytes destroys req & res, prototype keys rejected
  let destroyedReq = false;
  let destroyedRes = false;
  t.mock.method(http, "request", (_url, _opts, cb) => {
    const req = new EventEmitter();
    req.write = () => {};
    req.end = () => {
      const res = new PassThrough();
      res.statusCode = 200;
      res.headers = {};
      const origResDestroy = res.destroy.bind(res);
      res.destroy = () => {
        destroyedRes = true;
        return origResDestroy();
      };
      cb(res);
      // Drip 1 byte every 25ms forever so socket never idles, triggering wall-clock timer
      const drip = setInterval(() => {
        if (!res.destroyed) res.write("{");
      }, 25);
      res.on("close", () => clearInterval(drip));
      req.once("close", () => clearInterval(drip));
    };
    req.destroy = () => {
      destroyedReq = true;
      req.emit("close");
    };
    return req;
  });

  await assert.rejects(
    () => defaultOllamaTransport({ model: "m" }, { timeoutMs: 90 }),
    (err) => err.statusCode === 503 && err.code === "ai_offline"
  );
  assert.equal(destroyedReq, true);

  t.mock.restoreAll();

  // maxResponseBytes destroys both res and req
  destroyedReq = false;
  destroyedRes = false;
  t.mock.method(http, "request", (_url, _opts, cb) => {
    const req = new EventEmitter();
    req.write = () => {};
    req.end = () => {
      const res = new PassThrough();
      res.statusCode = 200;
      res.headers = {};
      const origResDestroy = res.destroy.bind(res);
      res.destroy = () => {
        destroyedRes = true;
        return origResDestroy();
      };
      cb(res);
      res.write("x".repeat(200));
    };
    req.destroy = () => {
      destroyedReq = true;
    };
    return req;
  });
  await assert.rejects(
    () => defaultOllamaTransport({ model: "m" }, { maxResponseBytes: 64, timeoutMs: 1000 }),
    (err) => err.statusCode === 502 && err.code === "ai_response_too_large"
  );
  assert.equal(destroyedRes, true);
  assert.equal(destroyedReq, true);

  t.mock.restoreAll();

  // askAi rejects prototype keys in AI JSON response
  await assert.rejects(
    () =>
      askAi(
        { question: "What is 2+2?" },
        {
          model: "llama3.2",
          transport: async () => ({
            message: {
              content: '{"answer":"4","citations":[],"__proto__":{"polluted":true}}',
            },
          }),
        }
      ),
    (err) => err.statusCode === 502 && err.code === "ai_invalid_response"
  );

  // 8D. backup.mjs: rejects non-regular-file and oversized backup files, and prototype keys
  const bkpDir = await makeTempDir(t, "christopia-ae-bkp-");
  await assert.rejects(() => verifyBackup({ inFile: bkpDir }), /regular file/i);
  await assert.rejects(() => restoreBackup({ inFile: bkpDir, dataDir: outsideDir }), /regular file/i);

  const oversizedPath = path.join(bkpDir, "oversized.json");
  await fs.writeFile(oversizedPath, "{}", "utf8");
  const origStat = fs.stat.bind(fs);
  t.mock.method(fs, "stat", async (p) => {
    const st = await origStat(p);
    if (String(p) === oversizedPath) {
      return {
        isFile: () => true,
        size: MAX_BACKUP_FILE_BYTES + 1,
        ino: st.ino,
        dev: st.dev,
        mtimeMs: st.mtimeMs,
      };
    }
    return st;
  });
  await assert.rejects(() => verifyBackup({ inFile: oversizedPath }), /exceeds maximum/i);
  t.mock.restoreAll();

  // Backup file with __proto__ is rejected even with a forged checksum
  const protoBkpPath = path.join(bkpDir, "proto-bkp.json");
  await fs.writeFile(
    protoBkpPath,
    `{"format":"christopia-backup-v1","sha256":"${"0".repeat(64)}","state":{"version":1,"files":{},"idempotency":{},"jobs":[],"metrics":[],"lastBackupAt":null,"__proto__":{"p":1}}}`,
    "utf8"
  );
  await assert.rejects(() => verifyBackup({ inFile: protoBkpPath }), /disallowed property keys/i);

  // 8E. server.mjs: relative path `node src/server.mjs` executes isMain cleanly
  const serverCwd = path.resolve(import.meta.dirname, "..");
  const serverDataDir = await makeTempDir(t, "christopia-ae-srv-main-");
  const child = spawn(process.execPath, ["src/server.mjs"], {
    cwd: serverCwd,
    env: {
      ...process.env,
      CHRISTOPIA_HOST: "127.0.0.1",
      CHRISTOPIA_PORT: "0",
      CHRISTOPIA_TOKEN: TEST_TOKEN,
      CHRISTOPIA_DATA_DIR: serverDataDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stdout = "";
  let stderr = "";
  let stopping = false;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Timed out waiting for server.mjs startup. stdout=${stdout} stderr=${stderr}`));
    }, 5000);
    child.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
      if (!stopping && stdout.includes("christopia-server listening on")) {
        stopping = true;
        clearTimeout(timer);
        child.kill("SIGTERM");
      }
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      if (stdout.includes("christopia-server listening on") && code === 0) {
        resolve();
      } else {
        reject(new Error(`server.mjs exited unexpectedly with code ${code} (signal ${signal}): ${stderr}`));
      }
    });
  });
  assert.match(stdout, /christopia-server listening on http:\/\/127\.0\.0\.1:\d+/);
});
