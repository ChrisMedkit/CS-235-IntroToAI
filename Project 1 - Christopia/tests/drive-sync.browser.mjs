// Real Chromium Playwright integration test for cross-origin Drive sync
// against an ephemeral christopia-server with synthetic data and isolated temp dir.
import assert from "node:assert/strict";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import os from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-drive-sync-browser-"));
  const token = "synthetic-browser-sync-token-0123456789";

  const staticServer = await startStaticSiteServer();
  let syncServer = await startServer({
    host: "127.0.0.1",
    port: 0,
    token,
    allowedOrigins: [staticServer.origin],
    dataDir: tempDataDir,
  });

  const serverPort = Number(new URL(syncServer.url).port);
  assert.notEqual(
    staticServer.origin,
    syncServer.url,
    "App origin and sync server URL must be cross-origin",
  );

  const browser = await chromium.launch({ headless: true });

  try {
    const context1 = await browser.newContext();
    const page1 = await context1.newPage();

    const pageErrors = [];
    page1.on("pageerror", (err) => pageErrors.push(err.message));

    await page1.goto(`${staticServer.origin}/index.html`, { waitUntil: "domcontentloaded" });

    // 1. Guest denial: unauthenticated request and invalid bearer token are both rejected (401).
    const guestResult = await page1.evaluate(async (serverUrl) => {
      const { syncDrive } = await import("/core/networking/drive-sync.js");

      const unauthRes = await fetch(`${serverUrl}/files`, {
        method: "GET",
        cache: "no-store",
        redirect: "error",
        credentials: "omit",
      });

      let authErrorCode = null;
      try {
        await syncDrive({ baseUrl: serverUrl, token: "invalid-guest-token" });
      } catch (err) {
        authErrorCode = err?.code ?? null;
      }

      return { unauthStatus: unauthRes.status, authErrorCode };
    }, syncServer.url);

    assert.equal(guestResult.unauthStatus, 401, "Guest GET /files without token must return 401");
    assert.equal(guestResult.authErrorCode, "SYNC_AUTH_ERROR", "Bad token must throw SYNC_AUTH_ERROR");

    // 2. Cross-origin sync with synthetic data.
    const initialSync = await page1.evaluate(async ({ serverUrl, authToken }) => {
      const { create } = await import("/core/storage/drive-store.js");
      const { syncDrive } = await import("/core/networking/drive-sync.js");

      const folder = await create({ name: "Synthetic Lab" });
      const note = await create({
        name: "experiment-1.json",
        parentId: folder.id,
        record: { kind: "synthetic", step: 1, values: [10, 20, 30] },
      });

      const result = await syncDrive({ baseUrl: serverUrl, token: authToken });
      return { folderId: folder.id, noteId: note.id, noteRevision: note.revision, result };
    }, { serverUrl: syncServer.url, authToken: token });

    assert.deepEqual(initialSync.result, { uploaded: 2, downloaded: 0, conflicts: 0 });
    const serverFilesAfterInitial = await syncServer.store.listFiles();
    assert.equal(serverFilesAfterInitial.files.length, 2);

    // 3. Disconnect during local edits, then reconnect on same port & dataDir without duplicates.
    await syncServer.close();
    syncServer = null;

    const offlineEditAndSync = await page1.evaluate(
      async ({ serverUrl, authToken, folderId, noteId, noteRevision }) => {
        const { create, update } = await import("/core/storage/drive-store.js");
        const { syncDrive } = await import("/core/networking/drive-sync.js");

        await update(noteId, noteRevision, {
          record: { kind: "synthetic", step: 2, values: [10, 20, 30, 40] },
        });
        const extra = await create({
          name: "experiment-2.json",
          parentId: folderId,
          record: { kind: "synthetic", step: 1, active: true },
        });

        let disconnectCode = null;
        try {
          await syncDrive({ baseUrl: serverUrl, token: authToken });
        } catch (err) {
          disconnectCode = err?.code ?? null;
        }
        return { extraId: extra.id, disconnectCode };
      },
      {
        serverUrl: `http://127.0.0.1:${serverPort}`,
        authToken: token,
        folderId: initialSync.folderId,
        noteId: initialSync.noteId,
        noteRevision: initialSync.noteRevision,
      },
    );

    assert.equal(
      offlineEditAndSync.disconnectCode,
      "SYNC_NETWORK_ERROR",
      "Sync while server is disconnected must fail with SYNC_NETWORK_ERROR",
    );

    // Reconnect ephemeral server on the same port and isolated temp dir.
    syncServer = await startServer({
      host: "127.0.0.1",
      port: serverPort,
      token,
      allowedOrigins: [staticServer.origin],
      dataDir: tempDataDir,
    });

    const reconnectResult = await page1.evaluate(
      async ({ serverUrl, authToken }) => {
        const { list } = await import("/core/storage/drive-store.js");
        const { syncDrive } = await import("/core/networking/drive-sync.js");

        const first = await syncDrive({ baseUrl: serverUrl, token: authToken });
        const second = await syncDrive({ baseUrl: serverUrl, token: authToken });
        const items = await list();
        return { first, second, items };
      },
      { serverUrl: syncServer.url, authToken: token },
    );

    assert.deepEqual(reconnectResult.first, { uploaded: 2, downloaded: 0, conflicts: 0 });
    assert.deepEqual(reconnectResult.second, { uploaded: 0, downloaded: 0, conflicts: 0 });
    assert.equal(reconnectResult.items.length, 3, "Local store must contain exactly 3 items (no duplicates)");

    const serverFilesAfterReconnect = await syncServer.store.listFiles();
    assert.equal(serverFilesAfterReconnect.files.length, 3, "Server must contain exactly 3 items (no duplicates)");
    const updatedServerNote = serverFilesAfterReconnect.files.find((f) => f.id === initialSync.noteId);
    assert.equal(updatedServerNote?.item.record.step, 2);

    // 4. Fresh browser context syncs down from server with no duplicates.
    const context2 = await browser.newContext();
    const page2 = await context2.newPage();
    page2.on("pageerror", (err) => pageErrors.push(err.message));

    await page2.goto(`${staticServer.origin}/index.html`, { waitUntil: "domcontentloaded" });
    const freshPull = await page2.evaluate(
      async ({ serverUrl, authToken }) => {
        const { list } = await import("/core/storage/drive-store.js");
        const { syncDrive } = await import("/core/networking/drive-sync.js");

        const first = await syncDrive({ baseUrl: serverUrl, token: authToken });
        const second = await syncDrive({ baseUrl: serverUrl, token: authToken });
        const items = await list();
        return { first, second, items };
      },
      { serverUrl: syncServer.url, authToken: token },
    );

    assert.deepEqual(freshPull.first, { uploaded: 0, downloaded: 3, conflicts: 0 });
    assert.deepEqual(freshPull.second, { uploaded: 0, downloaded: 0, conflicts: 0 });
    assert.equal(freshPull.items.length, 3, "Fresh browser context must have exactly 3 items");
    assert.deepEqual(pageErrors, [], "No uncaught page errors expected");

    await context2.close();
    await context1.close();
    console.log(
      `PASS: Chromium cross-origin Drive sync (${staticServer.origin} <-> ${syncServer.url}): guest denial, disconnect/reconnect, no duplicates verified.`,
    );
  } finally {
    await browser.close().catch(() => {});
    if (syncServer) {
      await syncServer.close().catch(() => {});
    }
    await staticServer.close().catch(() => {});
    rmSync(tempDataDir, { recursive: true, force: true });
  }
}

await main();
