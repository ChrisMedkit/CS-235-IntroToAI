// AE Wave 2 adversarial security, validation, isolation, and recovery test suite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import vm from "node:vm";

import {
  FORBIDDEN_KEYS,
  isLoopbackHostname,
  isPlainObject,
  validateToken,
} from "../shared/utilities/guards.js";
import {
  MAX_PBKDF2_ITERATIONS,
  MAX_VAULT_BYTES,
  MIN_REMOTE_PBKDF2_ITERATIONS,
  isValidConflictEntry,
  isValidVault,
} from "../shared/contracts/journal-vault.js";
import { buildPageTree } from "../apps/social/social-lib.js";
import { createOnlineClient, downloadVault } from "../core/networking/online-client.js";
import { sanitizeImageSrc } from "../apps/social/online-sharing.js";
import { createExperimentSync } from "../apps/experiments/experiment-sync.js";
import { createExperiments } from "../apps/experiments/experiments.js";
import { createServicesController } from "../apps/home/services.js";
import { buildSyncServerKey, syncDrive } from "../core/networking/drive-sync.js";
import {
  DRIVE_DB_NAME,
  DriveError,
  create as driveCreate,
  get as driveGet,
  getSyncMeta,
  list as driveList,
} from "../core/storage/drive-store.js";
import {
  MEDIA_DB_NAME,
  MediaError,
  addPhoto,
  listPhotos,
} from "../apps/media/library.js";
import { ArcadeSaveError, StorageConflictError, createArcadeStore } from "../apps/arcade/saves.js";
import { save as storageSave } from "../core/storage/storage.js";
import { installSession, parseSessionSnapshot } from "../core/shell/session.js";
import { waitForFrameLoad } from "../core/security/frame-access.js";
import { inspectDocumentDrafts } from "../core/offline/offline.js";

import { createMockDom } from "./helpers/fake-dom.js";
import { makeFakeIndexedDB } from "./helpers/fake-idb.js";
import { createMemoryStorage, installMockGlobals, withMockGlobals } from "./helpers/fake-storage.js";
import { readSiteFile } from "./helpers/site.js";

function jsonResponse(body, { status = 200, redirected = false } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected,
    async json() {
      return body;
    },
  };
}

function makeVault({
  saltBytes = 16,
  ivBytes = 12,
  dataBytes = 16,
  iterations = MIN_REMOTE_PBKDF2_ITERATIONS,
  tag = "1",
} = {}) {
  const fill = (prefix, len) => `${prefix}-${tag}`.padEnd(len, "x").slice(0, len);
  return {
    salt: btoa(fill("s", saltBytes)),
    iterations,
    check: { iv: btoa(fill("c", ivBytes)), data: btoa(fill("d", dataBytes)) },
    pages: { iv: btoa(fill("p", ivBytes)), data: btoa(fill("q", dataBytes)) },
  };
}

/* ---------------- 1. guards.js ---------------- */

test("guards.js: validateToken rejects CR, LF, whitespace-only, and non-strings; isPlainObject & loopback guards hold", () => {
  for (const bad of ["", "   ", "\t", "\f", "\v", "tok\r", "tok\n", "tok\r\nval", "\nleading", null, undefined, 42]) {
    assert.throws(() => validateToken(bad), Error, `Expected validateToken to reject ${JSON.stringify(bad)}`);
  }

  class CustomTokenError extends Error {}
  assert.throws(
    () => validateToken("bad\ntoken", { createError: (msg) => new CustomTokenError(msg) }),
    CustomTokenError,
  );
  assert.throws(
    () => validateToken("   ", { message: "Need token", createError: (msg) => new CustomTokenError(msg) }),
    (err) => err instanceof CustomTokenError && err.message === "Need token",
  );

  assert.equal(validateToken("  valid-bearer-token  "), "valid-bearer-token");

  for (const key of FORBIDDEN_KEYS) {
    const obj = JSON.parse(`{"${key}":{"polluted":true}}`);
    assert.equal(isPlainObject(obj, { rejectForbiddenKeys: true }), false);
  }
  assert.equal(isLoopbackHostname("127.0.0.1"), true);
  assert.equal(isLoopbackHostname("localhost"), true);
  assert.equal(isLoopbackHostname("[::1]"), true);
  assert.equal(isLoopbackHostname("127.0.0.256"), false);
  assert.equal(isLoopbackHostname("0.0.0.0"), false);
});

/* ---------------- 2. journal-vault.js ---------------- */

test("journal-vault.js: enforces strict base64 format, byte lengths, PBKDF2 bounds, and forbidden keys", () => {
  const validLocal = makeVault({ iterations: 1 });
  assert.equal(isValidVault(validLocal), true);
  assert.equal(isValidVault(makeVault({ iterations: MIN_REMOTE_PBKDF2_ITERATIONS }), { minIterations: MIN_REMOTE_PBKDF2_ITERATIONS }), true);

  // Whitespace / malformed base64 rejected
  for (const badB64 of ["   ", "AAAA\n", "ab cd", "AAA", "====", "$$$$"]) {
    const v1 = makeVault();
    v1.salt = badB64;
    assert.equal(isValidVault(v1), false);

    const v2 = makeVault();
    v2.check.iv = badB64;
    assert.equal(isValidVault(v2), false);

    const v3 = makeVault();
    v3.pages.data = badB64;
    assert.equal(isValidVault(v3), false);
  }

  // Byte length boundaries: salt in [16..64], iv === 12, data >= 16
  assert.equal(isValidVault(makeVault({ saltBytes: 15 })), false);
  assert.equal(isValidVault(makeVault({ saltBytes: 65 })), false);
  assert.equal(isValidVault(makeVault({ saltBytes: 64 })), true);
  assert.equal(isValidVault(makeVault({ ivBytes: 11 })), false);
  assert.equal(isValidVault(makeVault({ ivBytes: 13 })), false);
  assert.equal(isValidVault(makeVault({ dataBytes: 15 })), false);

  // PBKDF2 bounds & minIterations downgrade protection
  assert.equal(isValidVault(makeVault({ iterations: MAX_PBKDF2_ITERATIONS + 1 })), false);
  assert.equal(isValidVault(makeVault({ iterations: MAX_PBKDF2_ITERATIONS })), true);
  assert.equal(isValidVault(makeVault({ iterations: 0 })), false);
  assert.equal(isValidVault(makeVault({ iterations: 1.5 })), false);
  assert.equal(
    isValidVault(makeVault({ iterations: 1000 }), { minIterations: MIN_REMOTE_PBKDF2_ITERATIONS }),
    false,
  );

  // Prototype pollution and extra keys rejected
  const polluted = JSON.parse(JSON.stringify(makeVault()));
  Object.defineProperty(polluted, "__proto__", { value: { admin: true }, enumerable: true });
  assert.equal(isValidVault(polluted), false);
  assert.equal(isValidVault({ ...makeVault(), extra: "nope" }), false);

  // Conflict entry validation follows same bounds
  assert.equal(
    isValidConflictEntry(
      {
        id: "c1",
        salt: btoa("s".repeat(16)),
        iterations: 1000,
        payload: { iv: btoa("i".repeat(12)), data: btoa("d".repeat(16)) },
      },
      { minIterations: MIN_REMOTE_PBKDF2_ITERATIONS },
    ),
    false,
  );
});

/* ---------------- 3. social-lib.js ---------------- */

test("social-lib.js: buildPageTree survives self-loops and 2-node/3-node cyclic parentId graphs", () => {
  const selfLoop = buildPageTree([
    { id: "self", parentId: "self", order: 1, title: "Self" },
    { id: "ok", parentId: null, order: 2, title: "OK" },
  ]);
  assert.deepEqual(
    selfLoop.map((n) => n.page.id),
    ["ok", "self"],
  );
  assert.deepEqual(selfLoop[1].children, []);

  const twoCycle = buildPageTree([
    { id: "a", parentId: "b", order: 1 },
    { id: "b", parentId: "a", order: 2 },
    { id: "root", parentId: null, order: 0 },
    { id: "child", parentId: "root", order: 1 },
    { id: "trash", parentId: "a", order: 3, trashed: true },
  ]);
  const collectIds = (nodes) => nodes.flatMap((n) => [n.page.id, ...collectIds(n.children)]);
  assert.deepEqual(collectIds(twoCycle).sort(), ["a", "b", "child", "root"]);

  const threeCycle = buildPageTree([
    { id: "n1", parentId: "n3", order: 1 },
    { id: "n2", parentId: "n1", order: 2 },
    { id: "n3", parentId: "n2", order: 3 },
    { id: "leaf", parentId: "n2", order: 1 },
  ]);
  assert.deepEqual(collectIds(threeCycle).sort(), ["leaf", "n1", "n2", "n3"]);
});

/* ---------------- 4. online-client.js ---------------- */

test("online-client.js: onAuthInvalidated drops token & aborts siblings on 401 and account_suspended; downloadVault rejects oversized/downgraded vaults", async (t) => {
  const storage = createMemoryStorage();
  installMockGlobals(t, { localStorage: storage });

  const invalidatedEvents = [];
  let releaseSlow;
  let slowAborted = false;
  let failMode = "401";

  const client = createOnlineClient({
    onAuthInvalidated: (info) => {
      invalidatedEvents.push(info);
      throw new Error("Observer error must not mask HTTP error");
    },
    fetchImpl: (url, init) => {
      if (url.endsWith("/online/login")) {
        if (failMode === "login-401") {
          return Promise.resolve(jsonResponse({ error: "invalid_credentials" }, { status: 401 }));
        }
        return Promise.resolve(jsonResponse({ token: "tok-active" }));
      }
      if (url.endsWith("/online/state")) {
        return new Promise((resolve) => {
          init.signal?.addEventListener("abort", () => {
            slowAborted = true;
          });
          releaseSlow = () => resolve(jsonResponse({ ok: true }));
        });
      }
      if (url.endsWith("/online/social")) {
        if (failMode === "401") {
          return Promise.resolve(jsonResponse({ error: "unauthorized", message: "Expired" }, { status: 401 }));
        }
        if (failMode === "suspended") {
          return Promise.resolve(
            jsonResponse({ error: "account_suspended", message: "Suspended" }, { status: 403 }),
          );
        }
      }
      return Promise.resolve(jsonResponse({ ok: true }));
    },
  });

  // Failed login must NOT trigger onAuthInvalidated
  failMode = "login-401";
  await assert.rejects(() => client.request("login", { username: "ada", password: "bad" }), { status: 401 });
  assert.equal(invalidatedEvents.length, 0);

  // Authenticated 401 fires onAuthInvalidated, drops token, and aborts sibling requests
  failMode = "401";
  await client.request("login", { username: "ada", password: "good" });
  assert.equal(client.isSignedIn(), true);
  const pendingState = client.request("state");
  await assert.rejects(
    () => client.request("social", { op: "ping" }),
    (err) => err.status === 401 && err.code === "unauthorized",
  );
  assert.equal(client.isSignedIn(), false);
  assert.equal(slowAborted, true);
  assert.deepEqual(invalidatedEvents, [{ status: 401, code: "unauthorized", action: "social" }]);
  releaseSlow();
  await assert.rejects(pendingState, { name: "AbortError" });

  // account_suspended on authenticated request fires onAuthInvalidated & drops token
  failMode = "suspended";
  await client.request("login", { username: "ada", password: "good" });
  assert.equal(client.isSignedIn(), true);
  await assert.rejects(
    () => client.request("social", { op: "ping" }),
    (err) => err.status === 403 && err.code === "account_suspended",
  );
  assert.equal(client.isSignedIn(), false);
  assert.deepEqual(invalidatedEvents[1], { status: 403, code: "account_suspended", action: "social" });

  // downloadVault rejects downgraded (iterations: 1000) and oversized (> 5 MiB) remote vaults
  let remoteVault = makeVault({ iterations: 1000 });
  const vaultClient = createOnlineClient({
    fetchImpl: async (url) => {
      if (url.endsWith("/online/login")) return jsonResponse({ token: "tok-vault" });
      return jsonResponse({ vault: remoteVault, revision: 1 });
    },
  });
  await vaultClient.request("login", { username: "ada", password: "good" });

  await assert.rejects(() => downloadVault(vaultClient), { code: "INVALID_REMOTE_VAULT" });

  remoteVault = makeVault({ iterations: MIN_REMOTE_PBKDF2_ITERATIONS });
  remoteVault.pages.data = btoa("A".repeat(MAX_VAULT_BYTES + 100));
  await assert.rejects(() => downloadVault(vaultClient), { code: "INVALID_REMOTE_VAULT" });
  assert.equal(storage.map.has("christopia:journal-vault"), false);
});

/* ---------------- 5. online-sharing.js ---------------- */

test("online-sharing.js: sanitizeImageSrc allows raster data URLs only and rejects http/https/javascript/svg", () => {
  for (const unsafe of [
    "http://example.com/photo.png",
    "https://example.com/photo.png",
    "javascript:alert(1)",
    "data:image/svg+xml;base64,PHN2Zz4=",
    "data:image/svg+xml,<svg></svg>",
    "data:image/png;base64,not!valid",
    "data:image/png;base64,",
    null,
    123,
  ]) {
    assert.equal(sanitizeImageSrc(unsafe), "", `Expected empty string for ${String(unsafe)}`);
  }

  for (const safe of [
    "data:image/png;base64,iVBORw0KGgo=",
    "data:image/jpeg;base64,/9j/4AAQ",
    "data:image/jpg;base64,/9j/4AAQ",
    "data:image/gif;base64,R0lGODlh",
    "data:image/webp;base64,UklGRh4=",
  ]) {
    assert.equal(sanitizeImageSrc(`  ${safe}  `), safe);
  }
});

/* ---------------- 6. experiment-sync.js & experiments.js ---------------- */

test("experiment-sync.js & experiments.js: resolve('local') offline retry, stable mutationId, 401 auth_expired preserves recovery draft", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });

  // 6A. resolve("local") updates pendingExpectedRevision & clears hasConflict on offline failure
  let serverRevision = 2;
  let serverRecord = { app: "sorting", remote: true };
  let online = true;
  const saveCalls = [];

  const client = {
    async request(_channel, body) {
      if (body.op === "get") {
        if (!online) {
          const err = new Error("Offline");
          err.code = "OFFLINE";
          throw err;
        }
        return {
          id: "exp-1",
          title: "Exp",
          role: "owner",
          owner: "alice",
          revision: serverRevision,
          record: serverRecord,
          presence: ["alice"],
          grants: [],
        };
      }
      if (body.op === "save") {
        saveCalls.push({ expectedRevision: body.expectedRevision, mutationId: body.mutationId, record: body.record });
        if (!online) {
          const err = new Error("Network lost");
          err.code = "OFFLINE";
          throw err;
        }
        if (body.expectedRevision !== serverRevision) {
          const err = new Error("Conflict");
          err.status = 409;
          err.data = {
            snapshot: {
              id: "exp-1",
              title: "Exp",
              role: "owner",
              owner: "alice",
              revision: serverRevision,
              record: serverRecord,
              presence: ["alice"],
              grants: [],
            },
          };
          throw err;
        }
        serverRevision += 1;
        serverRecord = body.record;
        return {
          id: "exp-1",
          title: "Exp",
          role: "owner",
          owner: "alice",
          revision: serverRevision,
          record: serverRecord,
          presence: ["alice"],
          grants: [],
        };
      }
      throw new Error(`Unexpected op ${body.op}`);
    },
  };

  const sync = createExperimentSync({ client });
  serverRevision = 1;
  await sync.open("exp-1");
  serverRevision = 2;

  // Trigger 409 conflict
  await assert.rejects(() => sync.save({ app: "sorting", local: 1 }), /conflict/i);
  assert.equal(sync.getState().status, "conflict");

  // During resolve("local"), GET succeeds (rev 2) then PUT fails offline
  const origReq = client.request;
  let forceNextSaveOffline = true;
  client.request = async (ch, body) => {
    if (body.op === "save" && forceNextSaveOffline) {
      forceNextSaveOffline = false;
      online = false;
    }
    return origReq(ch, body);
  };
  await assert.rejects(() => sync.resolve("local"), /Network lost/);
  assert.equal(sync.getState().status, "offline");
  assert.deepEqual(sync.getState().pending, { app: "sorting", local: 1 });
  assert.equal(saveCalls.at(-1).expectedRevision, 2);

  // Back online -> refresh() retries cleanly with updated pendingExpectedRevision = 2!
  online = true;
  const resolved = await sync.refresh();
  assert.equal(resolved.revision, 3);
  assert.equal(saveCalls.at(-1).expectedRevision, 2);
  assert.equal(sync.getState().status, "live");
  assert.equal(sync.getState().pending, null);

  // 6B. Identical retry in save() reuses pendingMutationId
  online = false;
  await assert.rejects(() => sync.save({ app: "sorting", retryMe: true }), /Network lost/);
  const firstMutId = saveCalls.at(-1).mutationId;
  await assert.rejects(() => sync.save({ app: "sorting", retryMe: true }, 3), /Network lost/);
  assert.equal(saveCalls.at(-1).mutationId, firstMutId);

  // Modified payload gets a fresh mutationId
  await assert.rejects(() => sync.save({ app: "sorting", retryMe: false }, 3), /Network lost/);
  assert.notEqual(saveCalls.at(-1).mutationId, firstMutId);
  sync.destroy();

  // 6C. experiments.js preserves local recovery draft on 401 auth_expired while clearing on 403 revoked
  const dom = createMockDom();
  const storage = createMemoryStorage();
  const expiredEvents = [];
  let failStatus = null;

  await withMockGlobals({ document: dom.doc, window: dom.win }, async () => {
    const expClient = {
      async request(_ch, body) {
        if (body.op === "list") return { items: [] };
        if (body.op === "get") {
          if (failStatus) {
            const err = new Error(`HTTP ${failStatus}`);
            err.status = failStatus;
            throw err;
          }
          return {
            id: "exp-rec",
            title: "Recovered Note",
            role: "owner",
            owner: "alice",
            revision: 1,
            record: { version: 1, type: "note", data: { text: "initial" } },
            presence: ["alice"],
            grants: [],
          };
        }
        return {};
      },
    };
    const exp = createExperiments({
      root: dom.root,
      client: expClient,
      notify: () => {},
      getBaseUrl: () => "http://127.0.0.1:8787",
      recoveryStorage: storage,
      onAuthExpired: (info) => expiredEvents.push(info),
    });

    try {
      exp.render({ user: { username: "alice" }, friends: [] });
      const checkbox = dom.root.querySelector("#exp-recovery-enable");
      checkbox.checked = true;
      checkbox.dispatchEvent({ type: "change" });

      await exp.open("exp-rec");
      const textarea = dom.root.querySelector(".exp-editor-host").querySelector("textarea");
      textarea.value = "unsaved work before 401";
      textarea.dispatchEvent({ type: "input" });

      const draftKeysBefore = [...storage.map.keys()].filter((k) => k.includes(":draft:"));
      assert.equal(draftKeysBefore.length, 1);

      failStatus = 401;
      t.mock.timers.tick(2000);
      for (let i = 0; i < 15; i++) await Promise.resolve();

      assert.equal(expiredEvents.length, 1);
      assert.match(dom.root.querySelector(".exp-status-text").textContent, /auth expired/i);
      assert.equal(storage.map.has(draftKeysBefore[0]), true, "401 auth_expired must preserve recovery draft");
    } finally {
      exp.destroy();
    }
  });
});

/* ---------------- 7. services.js & drive-sync.js ---------------- */

test("services.js: disconnect resets driveOptIn/drivePendingRetry and aborts active sync; SYNC_AUTH_ERROR disconnects without retry", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith("/health")) return jsonResponse({ ok: true });
    if (url.endsWith("/status")) return jsonResponse({ metrics: [], jobs: [], lastBackupAt: null });
    throw new Error(`Unexpected URL: ${url}`);
  };

  let syncSignal = null;
  let releaseSync = null;
  let syncMode = "hang";

  const controller = createServicesController({
    fetchImpl,
    syncDriveImpl: async ({ signal }) => {
      syncSignal = signal;
      if (syncMode === "auth_error") {
        const err = new Error("Drive sync unauthorized (401).");
        err.code = "SYNC_AUTH_ERROR";
        throw err;
      }
      return new Promise((resolve) => {
        releaseSync = () => resolve({ uploaded: 1, downloaded: 0, conflicts: 0 });
      });
    },
  });

  await controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-1" });
  controller.setDriveOptIn(true);

  const inFlightSync = controller.syncDriveNow();
  assert.ok(syncSignal);
  assert.equal(syncSignal.aborted, false);

  const afterDisconnect = controller.disconnect();
  assert.equal(syncSignal.aborted, true);
  assert.equal(afterDisconnect.connected, false);
  assert.equal(afterDisconnect.driveOptIn, false);
  assert.equal(afterDisconnect.drivePendingRetry, false);

  releaseSync();
  assert.deepEqual(await inFlightSync, { cancelled: true });

  // SYNC_AUTH_ERROR disconnects cleanly without scheduling retry
  syncMode = "auth_error";
  await controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-2" });
  controller.setDriveOptIn(true);
  await assert.rejects(() => controller.syncDriveNow(), { code: "SYNC_AUTH_ERROR" });

  const snapAfterAuthErr = controller.getSnapshot();
  assert.equal(snapAfterAuthErr.connected, false);
  assert.equal(snapAfterAuthErr.driveOptIn, false);
  assert.equal(snapAfterAuthErr.drivePendingRetry, false);

  // HTTP 401 on refreshStatus() also disconnects immediately
  let failStatus401 = false;
  const controller2 = createServicesController({
    fetchImpl: async (url) => {
      if (url.endsWith("/health")) return jsonResponse({ ok: true });
      if (url.endsWith("/status")) {
        if (failStatus401) return jsonResponse({ error: "unauthorized" }, { status: 401 });
        return jsonResponse({ metrics: [], jobs: [], lastBackupAt: null });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });
  await controller2.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-3" });
  controller2.setDriveOptIn(true);
  failStatus401 = true;
  await assert.rejects(() => controller2.refreshStatus(), { status: 401, code: "SYNC_AUTH_ERROR" });
  assert.equal(controller2.getSnapshot().connected, false);
  assert.equal(controller2.getSnapshot().driveOptIn, false);
});

test("drive-sync.js: isolates accountScope keys, rejects depth > 32 & FORBIDDEN_TYPES, and refreshes Phase 2 localById on sibling collision rename", async (t) => {
  const fakeIdb = makeFakeIndexedDB();
  installMockGlobals(t, { indexedDB: fakeIdb });

  // 7A. buildSyncServerKey isolates scopes and validates inputs
  const keyAlice = buildSyncServerKey("https://drive.example.com/", "alice");
  const keyBob = buildSyncServerKey("https://drive.example.com", "bob");
  assert.notEqual(keyAlice, keyBob);
  assert.equal(buildSyncServerKey("https://drive.example.com/"), "https://drive.example.com");
  for (const badScope of ["   ", "bad\nscope", "bad\0scope", "x".repeat(129)]) {
    assert.throws(() => buildSyncServerKey("https://drive.example.com", badScope), { code: "VALIDATION_ERROR" });
  }

  // 7B. Reject depth > 32 remote records and FORBIDDEN_TYPES
  let remoteFiles = [];
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
  });

  globalThis.fetch = async (url, init) => {
    if (init.method === "GET" && url.endsWith("/files")) {
      return jsonResponse({ files: remoteFiles });
    }
    throw new Error(`Unexpected request: ${init.method} ${url}`);
  };

  let deepObj = { leaf: 1 };
  for (let i = 0; i < 33; i++) deepObj = { next: deepObj };
  remoteFiles = [
    {
      id: "deep-1",
      revision: 1,
      item: {
        id: "deep-1",
        name: "deep.json",
        parentId: null,
        record: deepObj,
        trashed: false,
        revision: 1,
        createdAt: 100,
        updatedAt: 100,
      },
    },
  ];
  await assert.rejects(
    () => syncDrive({ baseUrl: "https://drive.example.com", token: "tok" }),
    (err) => err instanceof DriveError && err.code === "VALIDATION_ERROR" && /depth/i.test(err.message),
  );

  remoteFiles = [
    {
      id: "wide-1",
      revision: 1,
      item: {
        id: "wide-1",
        name: "wide.json",
        parentId: null,
        record: { arr: new Array(10_005).fill(1) },
        trashed: false,
        revision: 1,
        createdAt: 100,
        updatedAt: 100,
      },
    },
  ];
  await assert.rejects(
    () => syncDrive({ baseUrl: "https://drive.example.com", token: "tok" }),
    (err) => err instanceof DriveError && err.code === "VALIDATION_ERROR" && /node count/i.test(err.message),
  );

  for (const badRecord of [
    { type: "journal", data: { secret: 1 } },
    { appId: "Journal", data: {} },
    { version: 1, type: "experiment", data: { appId: "online" } },
  ]) {
    remoteFiles = [
      {
        id: "forbidden-1",
        revision: 1,
        item: {
          id: "forbidden-1",
          name: "bad.json",
          parentId: null,
          record: badRecord,
          trashed: false,
          revision: 1,
          createdAt: 100,
          updatedAt: 100,
        },
      },
    ];
    await assert.rejects(
      () => syncDrive({ baseUrl: "https://drive.example.com", token: "tok" }),
      (err) => err instanceof DriveError && err.code === "VALIDATION_ERROR" && /not allowed/i.test(err.message),
    );
  }

  // 7C. Phase 2 refreshes localById from applySyncedUpdate affectedItems on sibling name collision
  // Seed local sibling s1 synced at rev 1 with name "Notes.txt", then server returns new r1 ("Notes.txt")
  // followed by an update to s1 (rev 2, "Renamed.txt"). Because Phase 2 refreshes localById.get("s1")
  // to rev 2 after r1's collision renames local s1 to "Notes (conflict).txt", s1 sees localChanged = true
  // and preserves local s1 content as a conflict copy instead of overwriting it!
  const serverFiles = new Map();
  globalThis.fetch = async (url, init) => {
    if (init.method === "GET" && url.endsWith("/files")) {
      return jsonResponse({ files: [...serverFiles.values()] });
    }
    if (init.method === "PUT" && url.includes("/files/")) {
      const id = decodeURIComponent(url.split("/files/").pop());
      const body = JSON.parse(init.body);
      const cur = serverFiles.get(id);
      const nextRev = (cur?.revision ?? 0) + 1;
      const saved = { id, revision: nextRev, item: { ...body.item, id, revision: nextRev } };
      serverFiles.set(id, saved);
      return jsonResponse(saved);
    }
    throw new Error(`Unexpected ${init.method} ${url}`);
  };

  const s1 = await driveCreate({ name: "Notes.txt", record: { v: "local-s1" } });
  await syncDrive({ baseUrl: "https://drive.example.com", token: "tok", accountScope: "alice" });

  // Server gets new r1 ("Notes.txt") and updates s1 (rev 2)
  serverFiles.clear();
  serverFiles.set("r1", {
    id: "r1",
    revision: 1,
    item: {
      id: "r1",
      name: "Notes.txt",
      parentId: null,
      record: { v: "remote-r1" },
      trashed: false,
      revision: 1,
      createdAt: 200,
      updatedAt: 200,
    },
  });
  serverFiles.set(s1.id, {
    id: s1.id,
    revision: 2,
    item: {
      id: s1.id,
      name: "RenamedOnServer.txt",
      parentId: null,
      record: { v: "remote-s1-v2" },
      trashed: false,
      revision: 2,
      createdAt: s1.createdAt,
      updatedAt: 300,
    },
  });

  const phase2Res = await syncDrive({
    baseUrl: "https://drive.example.com",
    token: "tok",
    accountScope: "alice",
  });
  assert.equal(phase2Res.downloaded, 2);
  assert.ok(phase2Res.conflicts >= 2);

  const localAfter = await driveList();
  assert.equal(localAfter.some((it) => it.record?.v === "local-s1"), true, "renamed sibling content must be preserved");
  assert.equal(localAfter.some((it) => it.id === "r1" && it.name === "Notes.txt"), true);
  assert.equal(localAfter.some((it) => it.id === s1.id && it.name === "RenamedOnServer.txt"), true);

  // Separate accountScope ("bob") on same baseUrl maintains isolated sync_meta
  const bobMeta = await getSyncMeta(keyBob);
  const aliceMeta = await getSyncMeta(keyAlice);
  assert.deepEqual(bobMeta.items, {});
  assert.ok(Object.keys(aliceMeta.items).length >= 2);
});

/* ---------------- 8. drive-store.js & media/library.js ---------------- */

test("drive-store.js: list() and getSyncMeta() skip corrupted rows without crashing", async (t) => {
  const fakeIdb = makeFakeIndexedDB();
  installMockGlobals(t, { indexedDB: fakeIdb });

  const valid = await driveCreate({ name: "Healthy.json", record: { ok: true } });

  fakeIdb.injectRawItem({ id: "corrupt-empty-name", name: "   ", parentId: null, record: null, trashed: false, revision: 1, createdAt: 1, updatedAt: 1 }, DRIVE_DB_NAME, "items");
  fakeIdb.injectRawItem(
    JSON.parse('{"id":"corrupt-proto","name":"evil","parentId":null,"record":{"__proto__":{"p":1}},"trashed":false,"revision":1,"createdAt":1,"updatedAt":1}'),
    DRIVE_DB_NAME,
    "items",
  );

  const items = await driveList();
  assert.equal(items.length, 1);
  assert.equal(items[0].id, valid.id);
  assert.equal(await driveGet("corrupt-proto"), null);

  fakeIdb.injectRawItem(
    JSON.parse(
      '{"serverKey":"https://corrupt.test","items":{"__proto__":{"lastSyncedServerRevision":9},"bad":"str","good":{"lastSyncedServerRevision":2,"lastSyncedLocalRevision":3}},"pendingMutations":{"__proto__":{},"badMut":{"item":{"id":""}}},"updatedAt":"nope"}',
    ),
    DRIVE_DB_NAME,
    "sync_meta",
  );

  const meta = await getSyncMeta("https://corrupt.test");
  assert.equal(meta.serverKey, "https://corrupt.test");
  assert.deepEqual(meta.items.good, { lastSyncedServerRevision: 2, lastSyncedLocalRevision: 3 });
  assert.equal(Object.hasOwn(meta.items, "bad"), false);
  assert.deepEqual(meta.pendingMutations, {});
});

test("media/library.js: skips corrupted rows, coalesces concurrent opens, retries InvalidStateError, maps QuotaExceededError to STORAGE_QUOTA", async (t) => {
  const fakeIdb = makeFakeIndexedDB();
  let openCalls = 0;
  const origOpen = fakeIdb.open.bind(fakeIdb);
  fakeIdb.open = (...args) => {
    openCalls += 1;
    return origOpen(...args);
  };

  installMockGlobals(t, {
    indexedDB: fakeIdb,
    createImageBitmap: async () => ({ width: 100, height: 100, close() {} }),
    document: {
      createElement() {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ fillStyle: "", fillRect() {}, drawImage() {} }),
          toDataURL: () => `data:image/jpeg;base64,${Buffer.from("jpeg-bytes").toString("base64")}`,
        };
      },
    },
  });

  // Coalesce concurrent opens before first open settles
  const [a, b, c] = await Promise.all([listPhotos(), listPhotos(), listPhotos()]);
  assert.deepEqual([a, b, c], [[], [], []]);
  assert.equal(openCalls, 1);

  const added = await addPhoto(new Blob(["img"], { type: "image/jpeg" }), { title: "Valid Photo" });

  // Inject corrupted rows into photos store
  fakeIdb.injectRawItem({ id: "bad-url", src: "javascript:alert(1)" }, MEDIA_DB_NAME, "photos");
  fakeIdb.injectRawItem({ id: "bad-coord", x: 5, src: added.src }, MEDIA_DB_NAME, "photos");
  fakeIdb.injectRawItem({ id: "" }, MEDIA_DB_NAME, "photos");

  const photos = await listPhotos();
  assert.equal(photos.length, 1);
  assert.equal(photos[0].id, added.id);

  // Close cached connection to force InvalidStateError on transaction -> must reopen & succeed
  for (const conn of [...fakeIdb.databases.get(MEDIA_DB_NAME).openConnections]) {
    conn.closed = true;
  }
  const afterReopen = await listPhotos();
  assert.equal(afterReopen.length, 1);
  assert.equal(openCalls, 2);

  // QuotaExceededError maps to STORAGE_QUOTA
  fakeIdb.faults.failOnWrite = () => new DOMException("Disk full", "QuotaExceededError");
  await assert.rejects(
    () => addPhoto(new Blob(["img"], { type: "image/jpeg" }), { title: "Quota Photo" }),
    (err) => err instanceof MediaError && err.code === "STORAGE_QUOTA",
  );
  fakeIdb.faults.failOnWrite = null;
});

/* ---------------- 9. arcade/saves.js ---------------- */

test("arcade/saves.js: clear() guards corrupt/future saves unless forced, conflict preserves knownRevisions, FORBIDDEN_KEYS rejected", (t) => {
  const storage = createMemoryStorage();
  installMockGlobals(t, { localStorage: storage });

  // Corrupt save protected unless { force: true }
  storage.map.set("christopia:arcade-save:rpg", "{corrupt");
  const storeAfterCorrupt = createArcadeStore({ storage });
  assert.throws(
    () => storeAfterCorrupt.clear("rpg"),
    (err) => err instanceof ArcadeSaveError && err.code === "CORRUPT_SAVE",
  );
  assert.equal(storage.map.get("christopia:arcade-save:rpg"), "{corrupt");
  storeAfterCorrupt.clear("rpg", { force: true });
  assert.equal(storage.map.has("christopia:arcade-save:rpg"), false);

  // Future save protected unless { force: true }
  const futurePayload = JSON.stringify({ version: 99, id: "math", state: { level: 9 } });
  storage.map.set("christopia:arcade-save:math", futurePayload);
  const storeAfterFuture = createArcadeStore({ storage });
  assert.throws(
    () => storeAfterFuture.clear("math"),
    (err) => err instanceof ArcadeSaveError && err.code === "FUTURE_SAVE",
  );
  assert.equal(storage.map.get("christopia:arcade-save:math"), futurePayload);
  storeAfterFuture.clear("math", { force: true });
  assert.equal(storage.map.has("christopia:arcade-save:math"), false);

  // award() & setSkin() conflict must NOT fast-forward knownRevisions
  const storeA = createArcadeStore({ storage });
  const storeB = createArcadeStore({ storage });
  storeA.getProfile();
  storeB.setSkin("mint");
  assert.throws(() => storeA.award("orbit", "Ace"), StorageConflictError);
  // Repeating without refreshing via getProfile() must STILL conflict!
  assert.throws(() => storeA.setSkin("amber"), StorageConflictError);
  assert.throws(() => storeA.award("orbit", "Ace"), StorageConflictError);
  assert.equal(storeB.getProfile().skin, "mint");

  // FORBIDDEN_KEYS rejected
  for (const key of ["__proto__", "constructor", "prototype"]) {
    const evil = JSON.parse(`{"${key}":{"x":1}}`);
    assert.throws(
      () => storeA.save("life", evil),
      (err) => err instanceof ArcadeSaveError && err.code === "INVALID_DATA",
    );
  }
});

/* ---------------- 10. storage.js ---------------- */

test("storage.js: save('k', undefined) throws TypeError instead of writing 'undefined'", async (t) => {
  const storage = createMemoryStorage();
  installMockGlobals(t, { localStorage: storage });

  await assert.rejects(() => storageSave("k", undefined), TypeError);
  await assert.rejects(() => storageSave("fn", () => {}), TypeError);
  assert.equal(storage.map.has("christopia:k"), false);
  assert.equal(storage.map.has("christopia:fn"), false);
});

/* ---------------- 11. session.js, frame-access.js, offline.js, sw.js ---------------- */

test("session.js: parseSessionSnapshot caps windows at 32 and installSession survives throwing shell.open()", async (t) => {
  const manyWindows = Array.from({ length: 40 }, () => ({ appId: "matrix" }));
  const parsed = parseSessionSnapshot(JSON.stringify({ version: 1, windows: manyWindows }));
  assert.equal(parsed.status, "repaired");
  assert.equal(parsed.snapshot.windows.length, 32);

  const storage = createMemoryStorage();
  storage.setItem(
    "christopia:session",
    JSON.stringify({
      version: 1,
      activeIndex: 1,
      windows: [{ appId: "matrix" }, { appId: "plotter" }],
    }),
  );
  const docListeners = new Map();
  const winListeners = new Map();
  installMockGlobals(t, {
    localStorage: storage,
    document: {
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
      getElementById: () => null,
      querySelector: () => null,
    },
    window: {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
    },
  });

  const opened = [];
  const handle = await installSession({
    apps: () => opened,
    open: async (appId) => {
      if (appId === "matrix") throw new Error("Simulated open failure");
      const w = { dataset: { appId, mode: "normal" }, style: {}, hidden: false, ready: Promise.resolve() };
      opened.push(w);
      return w;
    },
  });
  assert.equal(opened.length, 1);
  assert.equal(opened[0].dataset.appId, "plotter");
  handle.uninstall();
});

test("frame-access.js: waitForFrameLoad rejects on error event and detached window", async (t) => {
  const docListeners = new Map();
  installMockGlobals(t, {
    document: {
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        docListeners.get(type)?.delete(fn);
      },
    },
  });

  const makeFrame = () => {
    const listeners = new Map();
    return {
      isConnected: true,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      emit(type) {
        for (const fn of [...(listeners.get(type) ?? [])]) fn();
      },
    };
  };

  // Error event rejects immediately
  const frameErr = makeFrame();
  const winOk = { isConnected: true };
  const pErr = waitForFrameLoad(frameErr, { win: winOk, timeoutMs: 2000 });
  frameErr.emit("error");
  await assert.rejects(pErr, /failed to load/i);

  // Initially detached window rejects immediately
  await assert.rejects(waitForFrameLoad(makeFrame(), { win: { isConnected: false } }), /closed before frame/i);

  // Window detached mid-load via astra:change rejects fast
  const frameDetached = makeFrame();
  const winDetach = { isConnected: true };
  const pDetach = waitForFrameLoad(frameDetached, { win: winDetach, timeoutMs: 2000 });
  winDetach.isConnected = false;
  for (const fn of [...(docListeners.get("astra:change") ?? [])]) fn();
  await assert.rejects(pDetach, /closed before frame/i);
});

test("offline.js: ignores password inputs and #journal-app, and prunes disconnected nodes", () => {
  const journalRoot = { id: "journal-app", hidden: true };
  const makeControl = ({
    tagName = "INPUT",
    type = "text",
    value = "new",
    defaultValue = "",
    isConnected = true,
    inJournal = false,
  } = {}) => ({
    tagName,
    type,
    value,
    defaultValue,
    isConnected,
    disabled: false,
    readOnly: false,
    closest(sel) {
      if (inJournal && sel.includes("#journal-app")) return journalRoot;
      return null;
    },
  });

  const passwordInput = makeControl({ type: "password", value: "hunter2" });
  const journalInput = makeControl({ type: "text", value: "secret", inJournal: true });
  const disconnectedInput = makeControl({ type: "text", value: "stale", isConnected: false });

  const doc = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [passwordInput, journalInput],
  };

  // Fallback querySelectorAll path ignores password and #journal-app controls
  assert.equal(inspectDocumentDrafts(doc), false);

  // dirtyControls path prunes disconnected & #journal-app controls
  passwordInput.ownerDocument = doc;
  journalInput.ownerDocument = doc;
  disconnectedInput.ownerDocument = doc;
  const dirty = new Set([disconnectedInput, journalInput]);
  assert.equal(inspectDocumentDrafts(doc, dirty, new WeakMap()), false);
  assert.equal(dirty.size, 0);

  // Active normal text input IS detected as an open draft
  const activeInput = makeControl({ type: "text", value: "draft text" });
  activeInput.ownerDocument = doc;
  dirty.add(activeInput);
  assert.equal(inspectDocumentDrafts(doc, dirty, new WeakMap()), true);
});

test("offline.js: browser init ignores password/#journal-app input events and exposes pruneDisconnected()", async (t) => {
  const docListeners = new Map();
  const winListeners = new Map();
  const trayEl = {
    querySelector: () => ({ className: "offline-pill" }),
  };
  const docEl = {
    classList: { contains: () => false },
    dataset: {},
  };
  const makeTarget = ({ tagName = "INPUT", type = "text", value = "x", inJournal = false } = {}) => ({
    tagName,
    type,
    value,
    defaultValue: "",
    isConnected: true,
    disabled: false,
    readOnly: false,
    ownerDocument: null,
    closest(sel) {
      if (inJournal && sel.includes("#journal-app")) return { id: "journal-app", hidden: true };
      return null;
    },
  });

  const mockDoc = {
    readyState: "complete",
    documentElement: docEl,
    getElementById: () => null,
    querySelector: (sel) => (sel === ".taskbar .tray" ? trayEl : null),
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
  };
  const mockWin = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent() {},
  };
  installMockGlobals(t, {
    document: mockDoc,
    window: mockWin,
    navigator: { onLine: true },
    location: { protocol: "http:" },
  });

  await import(`../core/offline/offline.js?ae-offline=${Date.now()}`);
  await new Promise((r) => setTimeout(r, 0));

  const pw = makeTarget({ type: "password", value: "secret" });
  const jn = makeTarget({ type: "text", value: "journal", inJournal: true });
  const normal = makeTarget({ type: "text", value: "note" });
  pw.ownerDocument = mockDoc;
  jn.ownerDocument = mockDoc;
  normal.ownerDocument = mockDoc;

  for (const fn of docListeners.get("input") ?? []) {
    fn({ target: pw });
    fn({ target: jn });
  }
  assert.equal(mockWin.__christopiaOffline.hasOpenDrafts(), false);

  for (const fn of docListeners.get("input") ?? []) {
    fn({ target: normal });
  }
  assert.equal(mockWin.__christopiaOffline.hasOpenDrafts(), true);

  normal.isConnected = false;
  mockWin.__christopiaOffline.pruneDisconnected();
  assert.equal(mockWin.__christopiaOffline.hasOpenDrafts(), false);
});

test("sw.js: enforces message source origin/url check, redirect:'error', !res.redirected, and SHA-256 verification on precache", async () => {
  const swSource = readSiteFile("sw.js");
  assert.match(swSource, /if\s*\(!event\.source\?\.url\)\s*return;/);
  assert.match(swSource, /redirect:\s*"error"/);
  assert.match(swSource, /res\.redirected/);
  assert.match(swSource, /!response\.redirected/);
  assert.match(swSource, /!vendorRes\.redirected/);
  assert.match(swSource, /crypto\.subtle\.digest\(\s*"SHA-256"/);
  assert.match(swSource, /Precache hash mismatch/);

  // Execute sw.js in an isolated VM ServiceWorkerGlobalScope to verify runtime enforcement
  const listeners = new Map();
  let skipWaitingCalls = 0;
  const storedUrls = new Set();

  const fakeCache = {
    async match() {
      return null;
    },
    async put(url) {
      storedUrls.add(url);
    },
  };

  let fetchMode = "mismatch";
  const sandbox = {
    URL,
    Request: class MockRequest {
      constructor(url, init = {}) {
        this.url = url;
        this.cache = init.cache;
        this.redirect = init.redirect;
      }
    },
    Response: class MockResponse {
      constructor(body, init = {}) {
        this.body = body;
        this.status = init.status ?? 200;
        this.statusText = init.statusText ?? "OK";
        this.headers = init.headers;
      }
    },
    Headers: class MockHeaders extends Map {
      constructor(init) {
        super(init instanceof Map ? init.entries() : undefined);
      }
    },
    crypto: globalThis.crypto,
    caches: {
      async keys() {
        return [];
      },
      async open() {
        return fakeCache;
      },
    },
    fetch: async (req) => {
      if (req.redirect !== "error") {
        throw new Error("Expected redirect:'error' on precache fetch");
      }
      if (fetchMode === "redirected") {
        return { ok: true, status: 200, redirected: true, type: "basic", headers: new Map() };
      }
      return {
        ok: true,
        status: 200,
        redirected: false,
        type: "basic",
        headers: new Map(),
        async arrayBuffer() {
          return new TextEncoder().encode("tampered-bytes").buffer;
        },
      };
    },
    self: null,
  };
  sandbox.self = {
    location: { href: "https://christopia.example/sub/sw.js" },
    registration: { scope: "https://christopia.example/sub/" },
    clients: { async claim() {} },
    skipWaiting() {
      skipWaitingCalls += 1;
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
  };
  sandbox.globalThis = sandbox;

  vm.runInNewContext(swSource, sandbox);

  // message handler ignores missing event.source.url and cross-origin/out-of-scope sources
  const onMessage = listeners.get("message");
  onMessage({ data: { type: "SKIP_WAITING" } });
  onMessage({ source: {}, data: { type: "SKIP_WAITING" } });
  onMessage({ source: { url: "https://evil.example/sub/home.html" }, data: { type: "SKIP_WAITING" } });
  onMessage({ source: { url: "https://christopia.example/other/home.html" }, data: { type: "SKIP_WAITING" } });
  assert.equal(skipWaitingCalls, 0);

  onMessage({ source: { url: "https://christopia.example/sub/tools.html" }, data: { type: "SKIP_WAITING" } });
  assert.equal(skipWaitingCalls, 1);

  // install -> precacheAll rejects tampered asset hash and redirected responses
  const onInstall = listeners.get("install");
  let installPromise;
  onInstall({
    waitUntil(p) {
      installPromise = p;
    },
  });
  await assert.rejects(installPromise, /Precache hash mismatch/);
  assert.equal(storedUrls.size, 0);

  fetchMode = "redirected";
  onInstall({
    waitUntil(p) {
      installPromise = p;
    },
  });
  await assert.rejects(installPromise, /Precache failed/);
  assert.equal(createHash("sha256").update("ok").digest("hex").length, 64);
});
