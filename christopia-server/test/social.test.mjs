import assert from "node:assert/strict";
import test from "node:test";
import { applySocial, readSocial } from "../src/social.mjs";

function makeGraph() {
  const friends = new Map([
    ["alice", new Set(["bob"])],
    ["bob", new Set(["alice", "carol"])],
    ["carol", new Set(["bob"])],
  ]);
  const blocked = new Map([
    ["alice", new Set()],
    ["bob", new Set()],
    ["carol", new Set()],
  ]);

  const canShare = (viewer) => (other) => {
    if (viewer === other) return false;
    const viewerFriends = friends.get(viewer);
    const otherFriends = friends.get(other);
    if (!viewerFriends?.has(other) || !otherFriends?.has(viewer)) return false;
    if (blocked.get(viewer)?.has(other) || blocked.get(other)?.has(viewer)) return false;
    return true;
  };

  return { friends, blocked, canShare };
}

function makeValidVault(tag = "AAAA") {
  const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
  return {
    salt: b64(`salt-${tag}`),
    iterations: 100000,
    check: {
      iv: b64(`chk-iv-${tag}`),
      data: b64(`chk-data-${tag}`),
    },
    pages: {
      iv: b64(`pg-iv-${tag}`),
      data: b64(`pg-data-${tag}`),
    },
  };
}

test("all 7 social kinds validate, persist in db.social, and isolate to single-friend audience", () => {
  const db = { social: {} };
  const graph = makeGraph();
  let now = 1_700_000_000_000;

  const ctxAlice = () => ({ db, username: "alice", canShare: graph.canShare("alice"), now: ++now });
  const ctxBob = () => ({ db, username: "bob", canShare: graph.canShare("bob"), now: ++now });
  const ctxCarol = () => ({ db, username: "carol", canShare: graph.canShare("carol"), now: ++now });

  const msg = applySocial(ctxAlice(), {
    op: "create",
    kind: "message",
    to: "bob",
    text: "Hello Bob!",
    mutationId: "m-msg-1",
  }).item;
  assert.equal(msg.from, "alice");
  assert.equal(msg.to, "bob");
  assert.equal(msg.kind, "message");
  assert.equal(msg.text, "Hello Bob!");
  assert.ok(typeof msg.id === "string" && msg.id.length > 0);
  assert.equal(msg.createdAt, 1_700_000_000_001);

  const post = applySocial(ctxAlice(), {
    op: "create",
    kind: "post",
    to: "bob",
    title: "Update",
    text: "First post",
    mutationId: "m-post-1",
  }).item;

  const reply = applySocial(ctxBob(), {
    op: "create",
    kind: "reply",
    to: "alice",
    parentId: post.id,
    text: "Nice post!",
    mutationId: "m-reply-1",
  }).item;
  assert.equal(reply.parentId, post.id);

  const guestbook = applySocial(ctxBob(), {
    op: "create",
    kind: "guestbook",
    to: "alice",
    text: "Signed your guestbook",
    mutationId: "m-gb-1",
  }).item;

  const event = applySocial(ctxAlice(), {
    op: "create",
    kind: "event",
    to: "bob",
    title: "Study Jam",
    date: "2026-10-15T18:00:00Z",
    text: "Bring snacks",
    mutationId: "m-ev-1",
  }).item;

  const photo = applySocial(ctxAlice(), {
    op: "create",
    kind: "photo",
    to: "bob",
    album: "Fall",
    title: "Campus",
    text: "Leaves",
    image: "data:image/png;base64,iVBORw0KGgo=",
    mutationId: "m-ph-1",
  }).item;

  const stroke = applySocial(ctxBob(), {
    op: "create",
    kind: "stroke",
    to: "alice",
    color: "#ff5500",
    points: [
      { x: 10, y: 20 },
      { x: 30, y: 40 },
    ],
    mutationId: "m-st-1",
  }).item;

  const bobView = readSocial(ctxBob());
  const aliceView = readSocial(ctxAlice());
  const carolView = readSocial(ctxCarol());

  assert.equal(bobView.items.length, 7);
  assert.equal(aliceView.items.length, 7);
  assert.equal(carolView.items.length, 0);
  assert.deepEqual(
    bobView.items.map((i) => i.id),
    [msg.id, post.id, reply.id, guestbook.id, event.id, photo.id, stroke.id]
  );

  // Carol and Bob can share separately without Alice seeing it.
  const carolToBob = applySocial(ctxCarol(), {
    op: "create",
    kind: "message",
    to: "bob",
    text: "Hey Bob, secret from Alice",
    mutationId: "c-msg-1",
  }).item;

  assert.equal(readSocial(ctxCarol()).items.length, 1);
  assert.equal(readSocial(ctxCarol()).items[0].id, carolToBob.id);
  assert.equal(readSocial(ctxAlice()).items.length, 7);
  assert.equal(readSocial(ctxBob()).items.length, 8);
});

test("idempotent disconnect retries return original item and reject conflicting payload reuse", () => {
  const db = { social: {} };
  const graph = makeGraph();

  const first = applySocial(
    { db, username: "alice", canShare: graph.canShare("alice"), now: 1000 },
    {
      op: "create",
      kind: "message",
      to: "bob",
      text: "Retryable message",
      mutationId: "retry-1",
    }
  );

  // Simulated disconnect: client retries with same mutationId and later timestamp.
  const retry = applySocial(
    { db, username: "alice", canShare: graph.canShare("alice"), now: 2000 },
    {
      op: "create",
      kind: "message",
      to: "bob",
      text: "Retryable message",
      mutationId: "retry-1",
    }
  );

  assert.deepEqual(retry, first);
  assert.equal(retry.item.createdAt, 1000);
  assert.equal(readSocial({ db, username: "bob", canShare: graph.canShare("bob") }).items.length, 1);

  // Same mutationId with different payload throws 409.
  assert.throws(
    () =>
      applySocial(
        { db, username: "alice", canShare: graph.canShare("alice"), now: 3000 },
        {
          op: "create",
          kind: "message",
          to: "bob",
          text: "Different text",
          mutationId: "retry-1",
        }
      ),
    (err) => err instanceof Error && err.status === 409
  );

  // Different user can use the same mutationId string independently.
  const bobFirst = applySocial(
    { db, username: "bob", canShare: graph.canShare("bob"), now: 3500 },
    {
      op: "create",
      kind: "message",
      to: "carol",
      text: "Bob's own message",
      mutationId: "retry-1",
    }
  );
  assert.notEqual(bobFirst.item.id, first.item.id);
});

test("revocation via remove and blocking hides items and replies while preserving privacy", () => {
  const db = { social: {} };
  const graph = makeGraph();

  const post = applySocial(
    { db, username: "alice", canShare: graph.canShare("alice"), now: 100 },
    { op: "create", kind: "post", to: "bob", text: "Hello", mutationId: "p1" }
  ).item;

  const reply = applySocial(
    { db, username: "bob", canShare: graph.canShare("bob"), now: 200 },
    { op: "create", kind: "reply", to: "alice", parentId: post.id, text: "Reply!", mutationId: "r1" }
  ).item;

  // Carol cannot reply to Alice<->Bob post.
  assert.throws(
    () =>
      applySocial(
        { db, username: "carol", canShare: graph.canShare("carol"), now: 250 },
        { op: "create", kind: "reply", to: "bob", parentId: post.id, text: "Snooping", mutationId: "r2" }
      ),
    (err) => err instanceof Error && err.status === 403
  );

  // Bob cannot remove Alice's post.
  assert.throws(
    () =>
      applySocial(
        { db, username: "bob", canShare: graph.canShare("bob"), now: 260 },
        { op: "remove", id: post.id }
      ),
    (err) => err instanceof Error && err.status === 403
  );

  // Bob blocks Alice: both lose visibility of post AND reply, and cannot share new items.
  graph.blocked.get("bob").add("alice");
  assert.equal(readSocial({ db, username: "bob", canShare: graph.canShare("bob") }).items.length, 0);
  assert.equal(readSocial({ db, username: "alice", canShare: graph.canShare("alice") }).items.length, 0);

  assert.throws(
    () =>
      applySocial(
        { db, username: "alice", canShare: graph.canShare("alice"), now: 300 },
        { op: "create", kind: "message", to: "bob", text: "Are you there?", mutationId: "m-blocked" }
      ),
    (err) => err instanceof Error && err.status === 403
  );

  // Unblock restores visibility, then Alice removes the post.
  graph.blocked.get("bob").delete("alice");
  assert.equal(readSocial({ db, username: "bob", canShare: graph.canShare("bob") }).items.length, 2);

  const removed = applySocial(
    { db, username: "alice", canShare: graph.canShare("alice"), now: 400 },
    { op: "remove", id: post.id }
  );
  assert.deepEqual(removed, { removed: true, id: post.id });

  // Idempotent retry of remove succeeds.
  const removedRetry = applySocial(
    { db, username: "alice", canShare: graph.canShare("alice"), now: 401 },
    { op: "remove", id: post.id }
  );
  assert.deepEqual(removedRetry, { removed: true, id: post.id });

  // Both post and orphan reply are hidden after parent removal.
  assert.equal(readSocial({ db, username: "bob", canShare: graph.canShare("bob") }).items.length, 0);
  assert.equal(readSocial({ db, username: "alice", canShare: graph.canShare("alice") }).items.length, 0);
  assert.notEqual(reply.id, "");

  // Replying to removed post fails with 404.
  assert.throws(
    () =>
      applySocial(
        { db, username: "bob", canShare: graph.canShare("bob"), now: 402 },
        { op: "create", kind: "reply", to: "alice", parentId: post.id, text: "Late", mutationId: "r-late" }
      ),
    (err) => err instanceof Error && err.status === 404
  );
});

test("journal operations are encrypted-only, per-user isolated, revision-checked, and never in readSocial", () => {
  const db = { social: {} };
  const graph = makeGraph();

  const aliceCtx = { db, username: "alice", canShare: graph.canShare("alice"), now: 500 };
  const bobCtx = { db, username: "bob", canShare: graph.canShare("bob"), now: 501 };

  assert.deepEqual(applySocial(aliceCtx, { op: "journalGet" }), { vault: null, revision: 0 });

  // Reject plaintext journal payloads.
  for (const badVault of [
    { pages: [{ id: "1", title: "Plaintext" }] },
    { salt: "not-base64!", check: { iv: "AAAA", data: "AAAA" }, pages: { iv: "AAAA", data: "AAAA" } },
    {
      ...makeValidVault("1"),
      plaintext: "leak",
    },
    {
      salt: makeValidVault("1").salt,
      check: { iv: "AAAA", data: "AAAA", plain: "nope" },
      pages: { iv: "AAAA", data: "AAAA" },
    },
  ]) {
    assert.throws(
      () => applySocial(aliceCtx, { op: "journalPut", vault: badVault, expectedRevision: 0 }),
      (err) => err instanceof Error && err.status === 400
    );
  }

  const v1 = makeValidVault("v1");
  const put1 = applySocial(aliceCtx, { op: "journalPut", vault: v1, expectedRevision: 0 });
  assert.deepEqual(put1, { vault: v1, revision: 1 });
  assert.deepEqual(applySocial(aliceCtx, { op: "journalGet" }), { vault: v1, revision: 1 });

  // Stale revision throws 409.
  assert.throws(
    () => applySocial(aliceCtx, { op: "journalPut", vault: makeValidVault("v2"), expectedRevision: 0 }),
    (err) => err instanceof Error && err.status === 409
  );

  // Bob's journal is completely separate.
  assert.deepEqual(applySocial(bobCtx, { op: "journalGet" }), { vault: null, revision: 0 });

  // readSocial never includes journal data.
  const aliceRead = readSocial(aliceCtx);
  assert.deepEqual(aliceRead, { items: [] });
  assert.equal(JSON.stringify(aliceRead).includes("salt"), false);
  assert.equal(JSON.stringify(aliceRead).includes("vault"), false);
});

test("bad inputs and bounds violations throw Error with .status", () => {
  const db = { social: {} };
  const graph = makeGraph();
  const ctx = { db, username: "alice", canShare: graph.canShare("alice"), now: 100 };

  const badCalls = [
    () => applySocial(null, { op: "journalGet" }),
    () => applySocial({ db, username: "alice", canShare: graph.canShare("alice"), now: -1 }, { op: "journalGet" }),
    () => applySocial(ctx, null),
    () => applySocial(ctx, { op: "unknown" }),
    () => applySocial(ctx, { op: "create", kind: "unknown", to: "bob", mutationId: "1" }),
    () => applySocial(ctx, { op: "create", kind: "message", to: "alice", text: "hi", mutationId: "2" }),
    () => applySocial(ctx, { op: "create", kind: "message", to: "carol", text: "hi", mutationId: "3" }),
    () => applySocial(ctx, { op: "create", kind: "message", to: "bob", text: "   ", mutationId: "4" }),
    () => applySocial(ctx, { op: "create", kind: "message", to: "bob", text: "x".repeat(2001), mutationId: "5" }),
    () => applySocial(ctx, { op: "create", kind: "event", to: "bob", title: "Party", date: "not-a-date", mutationId: "6" }),
    () => applySocial(ctx, { op: "create", kind: "photo", to: "bob", image: "javascript:alert(1)", mutationId: "7" }),
    () => applySocial(ctx, { op: "create", kind: "stroke", to: "bob", points: [], mutationId: "8" }),
    () => applySocial(ctx, { op: "create", kind: "stroke", to: "bob", points: [{ x: Infinity, y: 0 }], mutationId: "9" }),
    () => applySocial(ctx, { op: "create", kind: "stroke", to: "bob", points: [{ x: 1, y: 2 }], color: "red;background:url(x)", mutationId: "10" }),
    () => applySocial(ctx, { op: "create", kind: "message", to: "bob", text: "ok", extra: "bad", mutationId: "11" }),
    () => applySocial(ctx, { op: "remove", id: "missing-id" }),
  ];

  for (const fn of badCalls) {
    assert.throws(fn, (err) => err instanceof Error && Number.isInteger(err.status) && err.status >= 400);
  }
});
