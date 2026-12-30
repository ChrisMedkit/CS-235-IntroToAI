// Real Chromium Playwright integration test for apps/media/library.js:
// - Offline IndexedDB CRUD (addPhoto, listPhotos, updatePhoto, removePhoto) with zero network upload
// - EXIF/metadata stripping via canvas re-encoding (JPEG data URL <= 200000 chars)
// - Real browser 3-account share / revoke / access denied against ephemeral local christopia-server
// - Zero local persistence/caching of remote shared images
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

async function registerAndSignIn(page, serverUrl, { username, password, code }) {
  return page.evaluate(
    async ({ serverUrl: url, username: u, password: p, code: c }) => {
      const { createOnlineClient } = await import("/core/networking/online-client.js");
      const client = createOnlineClient();
      client.connect(url);
      await client.request("register", { username: u, password: p, code: c });
      window.__mediaTestClient = client;
      return { signedIn: client.isSignedIn(), username: u };
    },
    { serverUrl, username, password, code },
  );
}

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-media-privacy-"));
  const adminToken = "synthetic-media-privacy-token-0123456789";

  const prevInvitesEnv = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";

  const staticServer = await startStaticSiteServer();
  const onlineServer = await startServer({
    host: "127.0.0.1",
    port: 0,
    token: adminToken,
    allowedOrigins: [staticServer.origin],
    dataDir: tempDataDir,
  });

  const browser = await chromium.launch({ headless: true });
  const pageErrors = [];

  try {
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "synthetic-alice" });
    const inviteBob = await provisionInviteCode({ dataDir: tempDataDir, note: "synthetic-bob" });
    const inviteCarol = await provisionInviteCode({ dataDir: tempDataDir, note: "synthetic-carol" });

    const alice = await createAccountPage(browser, staticServer.origin, pageErrors);
    const bob = await createAccountPage(browser, staticServer.origin, pageErrors);
    const carol = await createAccountPage(browser, staticServer.origin, pageErrors);

    const onlineRequestsDuringOffline = [];
    alice.page.on("request", (req) => {
      if (req.url().startsWith(onlineServer.url)) {
        onlineRequestsDuringOffline.push(req.url());
      }
    });

    // 1. Offline CRUD + EXIF/GPS metadata stripping in real IndexedDB & Canvas.
    const offlineResult = await alice.page.evaluate(async () => {
      const { addPhoto, listPhotos, updatePhoto, removePhoto } = await import("/apps/media/library.js");

      // Create a real PNG via canvas, then append synthetic EXIF/GPS bytes after IEND.
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 48;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#1f7a3f";
      ctx.fillRect(0, 0, 64, 48);
      const cleanBlob = await new Promise((resolveBlob) => canvas.toBlob(resolveBlob, "image/png"));
      const rawBytes = new Uint8Array(await cleanBlob.arrayBuffer());
      const marker = new TextEncoder().encode("EXIF_GPS_LAT_44.87_LON_-91.92_SECRET");
      const combined = new Uint8Array(rawBytes.length + marker.length);
      combined.set(rawBytes, 0);
      combined.set(marker, rawBytes.length);
      const dirtyFile = new File([combined], "campus-gps.png", { type: "image/png" });

      const added = await addPhoto(dirtyFile, {
        title: "Synthetic Tower",
        album: "Travel",
        place: "Menomonie",
        x: 0.25,
        y: 0.75,
        featured: true,
      });

      const afterAdd = await listPhotos();
      const updated = await updatePhoto(added.id, {
        title: "Synthetic Museum",
        x: 0.5,
        featured: false,
      });
      const afterUpdate = await listPhotos();

      // Add a second photo that will remain in IndexedDB for explicit sharing.
      const shareTarget = await addPhoto(dirtyFile, {
        title: "Shared Museum",
        album: "Campus",
        place: "Gallery",
        x: 0.35,
        y: 0.65,
        featured: true,
      });

      const removed = await removePhoto(added.id);
      const afterRemove = await listPhotos();

      return { added, afterAdd, updated, afterUpdate, removed, afterRemove, shareTarget };
    });

    assert.equal(onlineRequestsDuringOffline.length, 0, "Offline CRUD must make zero online requests");
    assert.equal(offlineResult.afterAdd.length, 1);
    assert.match(offlineResult.added.src, /^data:image\/jpeg;base64,/);
    assert.ok(offlineResult.added.src.length <= 200_000);
    const decodedJpeg = Buffer.from(offlineResult.added.src.split(",")[1], "base64").toString("latin1");
    assert.ok(!decodedJpeg.includes("EXIF_GPS_LAT_44.87"), "Re-encoded JPEG must strip appended metadata");
    assert.equal(offlineResult.updated.title, "Synthetic Museum");
    assert.equal(offlineResult.updated.x, 0.5);
    assert.equal(offlineResult.updated.featured, false);
    assert.deepEqual(offlineResult.removed, { removed: true, id: offlineResult.added.id });
    assert.equal(offlineResult.afterRemove.length, 1);
    assert.equal(offlineResult.afterRemove[0].id, offlineResult.shareTarget.id);

    // Reload Alice's page to confirm IndexedDB persistence across reloads.
    await alice.page.reload({ waitUntil: "domcontentloaded" });
    const persistedAfterReload = await alice.page.evaluate(async () => {
      const { listPhotos } = await import("/apps/media/library.js");
      return listPhotos();
    });
    assert.equal(persistedAfterReload.length, 1);
    assert.equal(persistedAfterReload[0].id, offlineResult.shareTarget.id);

    // 2. Register 3 synthetic accounts: Alice, Bob, Carol.
    const aliceUser = "alice_media";
    const bobUser = "bob_media";
    const carolUser = "carol_media";
    const password = "synthetic-password-12345";

    await registerAndSignIn(alice.page, onlineServer.url, {
      username: aliceUser,
      password,
      code: inviteAlice.code,
    });
    await registerAndSignIn(bob.page, onlineServer.url, {
      username: bobUser,
      password,
      code: inviteBob.code,
    });
    await registerAndSignIn(carol.page, onlineServer.url, {
      username: carolUser,
      password,
      code: inviteCarol.code,
    });

    // Make Alice and Bob friends; Carol remains a non-friend.
    await alice.page.evaluate(async (username) => {
      await window.__mediaTestClient.request("invite", { username });
    }, bobUser);
    await bob.page.evaluate(async (username) => {
      await window.__mediaTestClient.request("accept", { username });
    }, aliceUser);

    // 3. Access denied: Alice cannot share with non-friend Carol.
    const deniedShare = await alice.page.evaluate(
      async ({ id, to }) => {
        const { sharePhoto } = await import("/apps/media/library.js");
        try {
          await sharePhoto(window.__mediaTestClient, id, to, "mut-denied-carol");
          return { ok: true };
        } catch (err) {
          return { ok: false, code: err?.code, status: err?.status };
        }
      },
      { id: offlineResult.shareTarget.id, to: carolUser },
    );
    assert.equal(deniedShare.ok, false);
    assert.equal(deniedShare.status, 403);

    // 4. Explicit share: Alice shares with friend Bob.
    const shared = await alice.page.evaluate(
      async ({ id, to }) => {
        const { sharePhoto } = await import("/apps/media/library.js");
        return sharePhoto(window.__mediaTestClient, id, to, "mut-share-bob");
      },
      { id: offlineResult.shareTarget.id, to: bobUser },
    );
    assert.ok(shared?.id);
    assert.equal(shared.from, aliceUser);
    assert.equal(shared.to, bobUser);

    // Bob sees the shared photo via listShares, and local IndexedDB stays empty (no caching).
    const bobView = await bob.page.evaluate(async () => {
      const { listShares, listPhotos } = await import("/apps/media/library.js");
      const shares = await listShares(window.__mediaTestClient);
      const local = await listPhotos();
      return { shares, local };
    });
    assert.equal(bobView.shares.length, 1);
    assert.equal(bobView.shares[0].id, shared.id);
    assert.equal(bobView.shares[0].title, "Shared Museum");
    assert.match(bobView.shares[0].image, /^data:image\/jpeg;base64,/);
    assert.equal(bobView.local.length, 0, "Remote shared photos must never be cached in local IndexedDB");

    // Carol sees nothing via listShares.
    const carolShares = await carol.page.evaluate(async () => {
      const { listShares } = await import("/apps/media/library.js");
      return listShares(window.__mediaTestClient);
    });
    assert.equal(carolShares.length, 0);

    // 5. Revoke access denied for non-author (Bob and Carol), allowed for author (Alice).
    const bobRevokeAttempt = await bob.page.evaluate(async (remoteId) => {
      const { revokePhoto } = await import("/apps/media/library.js");
      try {
        await revokePhoto(window.__mediaTestClient, remoteId);
        return { ok: true };
      } catch (err) {
        return { ok: false, status: err?.status, code: err?.code };
      }
    }, shared.id);
    assert.equal(bobRevokeAttempt.ok, false);
    assert.equal(bobRevokeAttempt.status, 403);

    const carolRevokeAttempt = await carol.page.evaluate(async (remoteId) => {
      const { revokePhoto } = await import("/apps/media/library.js");
      try {
        await revokePhoto(window.__mediaTestClient, remoteId);
        return { ok: true };
      } catch (err) {
        return { ok: false, status: err?.status, code: err?.code };
      }
    }, shared.id);
    assert.equal(carolRevokeAttempt.ok, false);
    assert.equal(carolRevokeAttempt.status, 403);

    const aliceRevoke = await alice.page.evaluate(async (remoteId) => {
      const { revokePhoto, listShares } = await import("/apps/media/library.js");
      const res = await revokePhoto(window.__mediaTestClient, remoteId);
      const remaining = await listShares(window.__mediaTestClient);
      return { res, remaining };
    }, shared.id);
    assert.deepEqual(aliceRevoke.res, { removed: true, id: shared.id });
    assert.equal(aliceRevoke.remaining.length, 0);

    const bobAfterRevoke = await bob.page.evaluate(async () => {
      const { listShares } = await import("/apps/media/library.js");
      return listShares(window.__mediaTestClient);
    });
    assert.equal(bobAfterRevoke.length, 0);

    assert.deepEqual(pageErrors, [], "Expected zero uncaught browser pageerrors");
    console.log("media-privacy.browser.mjs: ALL CHECKS PASSED");
  } finally {
    await browser.close();
    await onlineServer.close();
    await staticServer.close();
    rmSync(tempDataDir, { recursive: true, force: true });
    if (prevInvitesEnv === undefined) {
      delete process.env.CHRISTOPIA_ONLINE_INVITES;
    } else {
      process.env.CHRISTOPIA_ONLINE_INVITES = prevInvitesEnv;
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
