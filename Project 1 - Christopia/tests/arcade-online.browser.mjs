// Real Chromium Playwright integration test for two-player cooperative drawing
// against an ephemeral loopback christopia-server via createOnlineClient (no game UI dependency).
import assert from "node:assert/strict";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import os from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { provisionInviteCode } from "../../christopia-server/src/online-admin.mjs";
import { startServer } from "../../christopia-server/src/server.mjs";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const GRID_SIZE = 16 * 16;
const MIME = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

function loadPlaywright() {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch (err) {
    throw new Error(
      "Playwright is not resolvable. Set NODE_PATH (e.g. NODE_PATH=/tmp/christopia-release.GWCukG/node_modules).",
      { cause: err },
    );
  }
}

async function startStaticSiteServer() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const target = resolve(SITE_ROOT, rel);
    if (target !== SITE_ROOT && !target.startsWith(`${SITE_ROOT}/`)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const finalPath =
      existsSync(target) && statSync(target).isDirectory() ? join(target, "index.html") : target;
    if (!existsSync(finalPath) || !statSync(finalPath).isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const type = MIME[extname(finalPath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    createReadStream(finalPath).pipe(res);
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${port}`,
    async close() {
      await new Promise((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    },
  };
}

async function createAccountPage(browser, staticOrigin, pageErrors) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto(`${staticOrigin}/social/online.html`, { waitUntil: "domcontentloaded" });
  return { context, page };
}

async function arcadeRequest(page, payload) {
  return page.evaluate(async (body) => {
    try {
      const data = await window.__onlineClient.request("arcade", body);
      return { ok: true, data };
    } catch (err) {
      return { ok: false, status: err.status ?? null, code: err.code ?? null, message: err.message };
    }
  }, payload);
}

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-arcade-online-browser-"));
  const adminToken = "synthetic-arcade-online-token-0123456789";

  const prevInvitesEnv = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";

  const staticServer = await startStaticSiteServer();
  let onlineServer = await startServer({
    host: "127.0.0.1",
    port: 0,
    token: adminToken,
    allowedOrigins: [staticServer.origin],
    dataDir: tempDataDir,
  });

  const serverPort = Number(new URL(onlineServer.url).port);
  const browser = await chromium.launch({ headless: true });
  const pageErrors = [];

  try {
    // Provision one-use invite codes via online-admin.
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "arcade-synth-alice" });
    const inviteBob = await provisionInviteCode({ dataDir: tempDataDir, note: "arcade-synth-bob" });
    const inviteCarol = await provisionInviteCode({ dataDir: tempDataDir, note: "arcade-synth-carol" });

    // Separate Chromium contexts for three synthetic accounts.
    const alice = await createAccountPage(browser, staticServer.origin, pageErrors);
    const bob = await createAccountPage(browser, staticServer.origin, pageErrors);
    const carol = await createAccountPage(browser, staticServer.origin, pageErrors);

    const accounts = [
      { label: "alice", page: alice.page, username: "alice_synth", password: "synth-pass-alice-123", code: inviteAlice.code },
      { label: "bob", page: bob.page, username: "bob_synth", password: "synth-pass-bob-123", code: inviteBob.code },
      { label: "carol", page: carol.page, username: "carol_synth", password: "synth-pass-carol-123", code: inviteCarol.code },
    ];

    for (const acc of accounts) {
      const reg = await acc.page.evaluate(
        async ({ serverUrl, username, password, code }) => {
          const { createOnlineClient } = await import("/core/networking/online-client.js");
          const beforeKeys = Object.keys(localStorage);
          const client = createOnlineClient();
          client.connect(serverUrl);
          const res = await client.request("register", { username, password, code });
          window.__onlineClient = client;
          const afterKeys = Object.keys(localStorage);
          return {
            signedIn: client.isSignedIn(),
            username: res.user?.username,
            newKeys: afterKeys.filter((k) => !beforeKeys.includes(k)),
          };
        },
        {
          serverUrl: onlineServer.url,
          username: acc.username,
          password: acc.password,
          code: acc.code,
        },
      );
      assert.equal(reg.signedIn, true);
      assert.equal(reg.username, acc.username);
      assert.deepEqual(reg.newKeys, [], "Registration must not persist keys to localStorage");
    }

    // 1. Reciprocal friends (Alice <-> Bob) and cooperative drawing convergence.
    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("invite", { username: "bob_synth" });
    });
    const bobAccept = await bob.page.evaluate(async () => {
      return window.__onlineClient.request("accept", { username: "alice_synth" });
    });
    assert.equal(bobAccept.ok, true);

    const aliceInit = await arcadeRequest(alice.page, { op: "state", to: "bob_synth" });
    const bobInit = await arcadeRequest(bob.page, { op: "state", to: "alice_synth" });
    assert.equal(aliceInit.ok, true);
    assert.equal(bobInit.ok, true);
    assert.equal(aliceInit.data.revision, 0);
    assert.equal(bobInit.data.revision, 0);
    assert.equal(aliceInit.data.cells.length, GRID_SIZE);
    assert.ok(aliceInit.data.cells.every((c) => c === 0));
    assert.deepEqual(aliceInit.data, bobInit.data);

    // Choose a deterministic target cell to paint so score updates predictably.
    const targetIdx1 = aliceInit.data.target.findIndex((c) => c > 0);
    assert.ok(targetIdx1 >= 0);
    const targetColor1 = aliceInit.data.target[targetIdx1];

    const alicePaint1 = await arcadeRequest(alice.page, {
      op: "paint",
      to: "bob_synth",
      index: targetIdx1,
      color: targetColor1,
      mutationId: "m-arcade-alice-1",
      expectedRevision: 0,
    });
    assert.equal(alicePaint1.ok, true);
    assert.equal(alicePaint1.data.revision, 1);
    assert.equal(alicePaint1.data.cells[targetIdx1], targetColor1);
    assert.equal(alicePaint1.data.score, 1);

    // Stale expectedRevision from Bob must fail with 409 revision_conflict.
    const bobStale = await arcadeRequest(bob.page, {
      op: "paint",
      to: "alice_synth",
      index: 0,
      color: 2,
      mutationId: "m-arcade-bob-stale",
      expectedRevision: 0,
    });
    assert.deepEqual(
      { ok: bobStale.ok, status: bobStale.status, code: bobStale.code },
      { ok: false, status: 409, code: "revision_conflict" },
    );

    // Bob syncs state, paints a second cell, and both converge.
    const bobSync1 = await arcadeRequest(bob.page, { op: "state", to: "alice_synth" });
    assert.equal(bobSync1.ok, true);
    assert.deepEqual(bobSync1.data, alicePaint1.data);

    const targetIdx2 = bobSync1.data.target.findIndex((c, i) => i !== targetIdx1 && c > 0);
    assert.ok(targetIdx2 >= 0);
    const targetColor2 = bobSync1.data.target[targetIdx2];

    const bobPaint2 = await arcadeRequest(bob.page, {
      op: "paint",
      to: "alice_synth",
      index: targetIdx2,
      color: targetColor2,
      mutationId: "m-arcade-bob-2",
      expectedRevision: 1,
    });
    assert.equal(bobPaint2.ok, true);
    assert.equal(bobPaint2.data.revision, 2);
    assert.equal(bobPaint2.data.cells[targetIdx1], targetColor1);
    assert.equal(bobPaint2.data.cells[targetIdx2], targetColor2);
    assert.equal(bobPaint2.data.score, 2);

    const aliceSync2 = await arcadeRequest(alice.page, { op: "state", to: "bob_synth" });
    assert.equal(aliceSync2.ok, true);
    assert.deepEqual(aliceSync2.data, bobPaint2.data);

    // 2. Denied third party (Carol) cannot read, paint, or reset; friends cannot target Carol.
    for (const target of ["alice_synth", "bob_synth"]) {
      for (const payload of [
        { op: "state", to: target },
        { op: "paint", to: target, index: 0, color: 1, mutationId: `m-carol-p-${target}`, expectedRevision: 0 },
        { op: "reset", to: target, mutationId: `m-carol-r-${target}`, expectedRevision: 0 },
      ]) {
        const res = await arcadeRequest(carol.page, payload);
        assert.deepEqual(
          { ok: res.ok, status: res.status, code: res.code },
          { ok: false, status: 403, code: "share_forbidden" },
        );
      }
    }
    for (const page of [alice.page, bob.page]) {
      const res = await arcadeRequest(page, { op: "state", to: "carol_synth" });
      assert.deepEqual(
        { ok: res.ok, status: res.status, code: res.code },
        { ok: false, status: 403, code: "share_forbidden" },
      );
    }

    // 3. Convergence after server restart on same port and dataDir.
    await onlineServer.close();
    onlineServer = null;

    const offlineRes = await arcadeRequest(alice.page, { op: "state", to: "bob_synth" });
    assert.equal(offlineRes.ok, false);
    assert.equal(offlineRes.code, "OFFLINE");

    onlineServer = await startServer({
      host: "127.0.0.1",
      port: serverPort,
      token: adminToken,
      allowedOrigins: [staticServer.origin],
      dataDir: tempDataDir,
    });

    const aliceAfterRestart = await arcadeRequest(alice.page, { op: "state", to: "bob_synth" });
    const bobAfterRestart = await arcadeRequest(bob.page, { op: "state", to: "alice_synth" });
    assert.equal(aliceAfterRestart.ok, true);
    assert.equal(bobAfterRestart.ok, true);
    assert.deepEqual(aliceAfterRestart.data, bobPaint2.data);
    assert.deepEqual(bobAfterRestart.data, bobPaint2.data);

    // 4. Lost ACK retry: server processes paint, response is dropped in transit, client retries same mutationId.
    const targetIdx3 = aliceAfterRestart.data.target.findIndex(
      (c, i) => i !== targetIdx1 && i !== targetIdx2 && c > 0,
    );
    assert.ok(targetIdx3 >= 0);
    const targetColor3 = aliceAfterRestart.data.target[targetIdx3];
    const lostAckPayload = {
      op: "paint",
      to: "bob_synth",
      index: targetIdx3,
      color: targetColor3,
      mutationId: "m-arcade-alice-lost-ack-3",
      expectedRevision: 2,
    };

    let droppedOnce = false;
    const arcadeRoutePattern = `${onlineServer.url}/online/arcade`;
    await alice.page.route(arcadeRoutePattern, async (route) => {
      if (!droppedOnce) {
        droppedOnce = true;
        await route.fetch();
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    const droppedAttempt = await arcadeRequest(alice.page, lostAckPayload);
    assert.equal(droppedOnce, true);
    assert.equal(droppedAttempt.ok, false);
    assert.equal(droppedAttempt.code, "OFFLINE");

    await alice.page.unroute(arcadeRoutePattern);

    const retryAttempt = await arcadeRequest(alice.page, lostAckPayload);
    assert.equal(retryAttempt.ok, true);
    assert.equal(retryAttempt.data.revision, 3);
    assert.equal(retryAttempt.data.cells[targetIdx3], targetColor3);
    assert.equal(retryAttempt.data.score, 3);

    const bobConvergedAfterAck = await arcadeRequest(bob.page, { op: "state", to: "alice_synth" });
    assert.equal(bobConvergedAfterAck.ok, true);
    assert.deepEqual(bobConvergedAfterAck.data, retryAttempt.data);

    // 5. Revoke and re-friend must yield a clean board.
    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("revoke", { username: "bob_synth" });
    });

    const aliceAfterRevoke = await arcadeRequest(alice.page, { op: "state", to: "bob_synth" });
    const bobAfterRevoke = await arcadeRequest(bob.page, { op: "state", to: "alice_synth" });
    assert.deepEqual(
      { ok: aliceAfterRevoke.ok, status: aliceAfterRevoke.status, code: aliceAfterRevoke.code },
      { ok: false, status: 403, code: "share_forbidden" },
    );
    assert.deepEqual(
      { ok: bobAfterRevoke.ok, status: bobAfterRevoke.status, code: bobAfterRevoke.code },
      { ok: false, status: 403, code: "share_forbidden" },
    );

    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("invite", { username: "bob_synth" });
    });
    await bob.page.evaluate(async () => {
      await window.__onlineClient.request("accept", { username: "alice_synth" });
    });

    const aliceClean = await arcadeRequest(alice.page, { op: "state", to: "bob_synth" });
    const bobClean = await arcadeRequest(bob.page, { op: "state", to: "alice_synth" });
    assert.equal(aliceClean.ok, true);
    assert.equal(bobClean.ok, true);
    assert.equal(aliceClean.data.revision, 0);
    assert.equal(aliceClean.data.score, 0);
    assert.ok(aliceClean.data.cells.every((c) => c === 0));
    assert.deepEqual(aliceClean.data, bobClean.data);

    const newBoardPaint = await arcadeRequest(bob.page, {
      op: "paint",
      to: "alice_synth",
      index: targetIdx1,
      color: targetColor1,
      mutationId: "m-arcade-clean-board-1",
      expectedRevision: 0,
    });
    assert.equal(newBoardPaint.ok, true);
    assert.equal(newBoardPaint.data.revision, 1);

    const aliceNewBoardSync = await arcadeRequest(alice.page, { op: "state", to: "bob_synth" });
    assert.equal(aliceNewBoardSync.ok, true);
    assert.deepEqual(aliceNewBoardSync.data, newBoardPaint.data);

    assert.deepEqual(pageErrors, [], "No uncaught page errors expected");

    await carol.context.close();
    await bob.context.close();
    await alice.context.close();

    console.log(
      `PASS: Chromium Arcade Online integration (${staticServer.origin} <-> ${onlineServer.url}): reciprocal friends, denied third, restart convergence, lost-ACK retry, and revoke/re-friend clean board verified.`,
    );
  } finally {
    await browser.close().catch(() => {});
    if (onlineServer) {
      await onlineServer.close().catch(() => {});
    }
    await staticServer.close().catch(() => {});
    rmSync(tempDataDir, { recursive: true, force: true });
    if (prevInvitesEnv === undefined) {
      delete process.env.CHRISTOPIA_ONLINE_INVITES;
    } else {
      process.env.CHRISTOPIA_ONLINE_INVITES = prevInvitesEnv;
    }
  }
}

await main();
