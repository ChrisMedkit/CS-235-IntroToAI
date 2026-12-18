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

test("event rsvp supports going/maybe/declined, is idempotent, visible to both, and enforces recipient/friend/live checks", () => {
  const db = { social: {} };
  const graph = makeGraph();

  const event = applySocial(
    { db, username: "alice", canShare: graph.canShare("alice"), now: 100 },
    {
      op: "create",
      kind: "event",
      to: "bob",
      title: "Game Night",
      date: "2026-11-20T19:30:00Z",
      text: "Board games",
      mutationId: "ev-rsvp-1",
    }
  ).item;

  const msg = applySocial(
    { db, username: "alice", canShare: graph.canShare("alice"), now: 101 },
    {
      op: "create",
      kind: "message",
      to: "bob",
      text: "Not an event",
      mutationId: "msg-rsvp-1",
    }
  ).item;

  // Sender (alice) cannot RSVP to her own event.
  assert.throws(
    () =>
      applySocial(
        { db, username: "alice", canShare: graph.canShare("alice"), now: 102 },
        { op: "rsvp", id: event.id, response: "going" }
      ),
    (err) => err instanceof Error && err.status === 403
  );

  // Third account (carol, who is friends with bob) cannot RSVP to alice->bob event.
  assert.throws(
    () =>
      applySocial(
        { db, username: "carol", canShare: graph.canShare("carol"), now: 103 },
        { op: "rsvp", id: event.id, response: "going" }
      ),
    (err) => err instanceof Error && err.status === 403
  );

  // Cannot RSVP to a non-event item or unknown id.
  assert.throws(
    () =>
      applySocial(
        { db, username: "bob", canShare: graph.canShare("bob"), now: 104 },
        { op: "rsvp", id: msg.id, response: "going" }
      ),
    (err) => err instanceof Error && err.status === 400
  );
  assert.throws(
    () =>
      applySocial(
        { db, username: "bob", canShare: graph.canShare("bob"), now: 105 },
        { op: "rsvp", id: "missing-event-id", response: "going" }
      ),
    (err) => err instanceof Error && err.status === 404
  );

  // Invalid response values or unexpected fields throw 400.
  for (const badRsvp of [
    { op: "rsvp", id: event.id, response: "yes" },
    { op: "rsvp", id: event.id, response: "" },
    { op: "rsvp", id: event.id, response: 123 },
    { op: "rsvp", id: event.id, response: "going", extra: true },
  ]) {
    assert.throws(
      () =>
        applySocial(
          { db, username: "bob", canShare: graph.canShare("bob"), now: 106 },
          badRsvp
        ),
      (err) => err instanceof Error && err.status === 400
    );
  }

  // Recipient (bob) RSVPs going, idempotent on repeat.
  const firstGoing = applySocial(
    { db, username: "bob", canShare: graph.canShare("bob"), now: 110 },
    { op: "rsvp", id: event.id, response: "going" }
  );
  assert.equal(firstGoing.item.rsvp, "going");

  const repeatGoing = applySocial(
    { db, username: "bob", canShare: graph.canShare("bob"), now: 111 },
    { op: "rsvp", id: event.id, response: "going" }
  );
  assert.deepEqual(repeatGoing, firstGoing);

  // Both alice and bob see event.rsvp as a string on readSocial; carol sees nothing.
  for (const user of ["alice", "bob"]) {
    const view = readSocial({ db, username: user, canShare: graph.canShare(user) });
    const found = view.items.find((it) => it.id === event.id);
    assert.equal(typeof found.rsvp, "string");
    assert.equal(found.rsvp, "going");
  }
  assert.equal(readSocial({ db, username: "carol", canShare: graph.canShare("carol") }).items.length, 0);

  // Recipient can update to maybe and declined, reflected for both.
  for (const nextResponse of ["maybe", "declined"]) {
    const res = applySocial(
      { db, username: "bob", canShare: graph.canShare("bob"), now: 120 },
      { op: "rsvp", id: event.id, response: nextResponse }
    );
    assert.equal(res.item.rsvp, nextResponse);
    assert.equal(
      readSocial({ db, username: "alice", canShare: graph.canShare("alice") }).items.find((it) => it.id === event.id)
        .rsvp,
      nextResponse
    );
    assert.equal(
      readSocial({ db, username: "bob", canShare: graph.canShare("bob") }).items.find((it) => it.id === event.id).rsvp,
      nextResponse
    );
  }

  // Block denies RSVP and hides event from both; unblock restores.
  graph.blocked.get("alice").add("bob");
  assert.throws(
    () =>
      applySocial(
        { db, username: "bob", canShare: graph.canShare("bob"), now: 130 },
        { op: "rsvp", id: event.id, response: "going" }
      ),
    (err) => err instanceof Error && err.status === 403
  );
  assert.equal(readSocial({ db, username: "alice", canShare: graph.canShare("alice") }).items.length, 0);
  assert.equal(readSocial({ db, username: "bob", canShare: graph.canShare("bob") }).items.length, 0);

  graph.blocked.get("alice").delete("bob");
  assert.equal(readSocial({ db, username: "bob", canShare: graph.canShare("bob") }).items.length, 2);

  // Unfriend (non-reciprocal) also denies RSVP.
  graph.friends.get("alice").delete("bob");
  assert.throws(
    () =>
      applySocial(
        { db, username: "bob", canShare: graph.canShare("bob"), now: 135 },
        { op: "rsvp", id: event.id, response: "going" }
      ),
    (err) => err instanceof Error && err.status === 403
  );
  graph.friends.get("alice").add("bob");

  // Revoke (remove) makes event non-live: RSVP fails with 404 and both lose visibility.
  applySocial(
    { db, username: "alice", canShare: graph.canShare("alice"), now: 140 },
    { op: "remove", id: event.id }
  );
  assert.throws(
    () =>
      applySocial(
        { db, username: "bob", canShare: graph.canShare("bob"), now: 141 },
        { op: "rsvp", id: event.id, response: "going" }
      ),
    (err) => err instanceof Error && err.status === 404
  );
  assert.equal(
    readSocial({ db, username: "alice", canShare: graph.canShare("alice") }).items.some((it) => it.id === event.id),
    false
  );
  assert.equal(
    readSocial({ db, username: "bob", canShare: graph.canShare("bob") }).items.some((it) => it.id === event.id),
    false
  );
});

test("event dates strictly validate ISO 8601 calendar dates and times", () => {
  const db = { social: {} };
  const graph = makeGraph();
  let n = 0;

  for (const goodDate of [
    "2026-10-15",
    "2024-02-29",
    "2026-10-15T18:00",
    "2026-10-15T18:00:00Z",
    "2026-10-15T18:00:00.123+05:30",
  ]) {
    const res = applySocial(
      { db, username: "alice", canShare: graph.canShare("alice"), now: ++n },
      { op: "create", kind: "event", to: "bob", title: "Valid", date: goodDate, mutationId: `good-${n}` }
    );
    assert.equal(res.item.date, goodDate);
  }

  for (const badDate of [
    "not-a-date",
    "1",
    "hello 2026",
    "Oct 15, 2026",
    "2026-02-30",
    "2026-04-31",
    "2025-02-29",
    "2026-13-01",
    "2026-10-15T25:00:00Z",
    " 2026-10-15 ",
  ]) {
    assert.throws(
      () =>
        applySocial(
          { db, username: "alice", canShare: graph.canShare("alice"), now: ++n },
          { op: "create", kind: "event", to: "bob", title: "Bad", date: badDate, mutationId: `bad-${n}` }
        ),
      (err) => err instanceof Error && err.status === 400
    );
  }
});
