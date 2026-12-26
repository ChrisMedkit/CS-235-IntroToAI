// Real Chromium Playwright A10 test for scoped Service Worker registration on a subpath,
// synthetic or packaged service worker upgrade with open unsaved matrix draft protection,
// offline reload, Drive save while offline, and reconnect recovery.
import assert from "node:assert/strict";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Optional extracted packages exercise a real migration instead of a synthetic version bump.
const currentRoot = resolve(process.env.CHRISTOPIA_CURRENT_SITE || fileURLToPath(new URL("../", import.meta.url)));
const previousRoot = resolve(process.env.CHRISTOPIA_PREVIOUS_SITE || currentRoot);
const SUBPATH = "/christopia-subpath";
const SW_PATH_ON_DISK = resolve(previousRoot, "sw.js");
const ORIGINAL_SW_TEXT = readFileSync(SW_PATH_ON_DISK, "utf8");
const ORIGINAL_VERSION_MATCH = ORIGINAL_SW_TEXT.match(/const CACHE_VERSION = "([^"]+)";/);
assert.ok(ORIGINAL_VERSION_MATCH, "sw.js must define CACHE_VERSION");
const ORIGINAL_CACHE_VERSION = ORIGINAL_VERSION_MATCH[1];
const upgradedWorker = previousRoot === currentRoot
  ? ORIGINAL_SW_TEXT.replace(ORIGINAL_VERSION_MATCH[0], `const CACHE_VERSION = "${ORIGINAL_CACHE_VERSION}-v2";`)
  : readFileSync(resolve(currentRoot, "sw.js"), "utf8");
const UPGRADED_CACHE_VERSION = upgradedWorker.match(/const CACHE_VERSION = "([^"]+)";/)[1];
assert.notEqual(UPGRADED_CACHE_VERSION, ORIGINAL_CACHE_VERSION);

const MIME = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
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

async function startSubpathServer() {
  let upgraded = false;

  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);

    if (pathname === "/sibling.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end("<!doctype html><html><body><h1>Sibling outside scope</h1></body></html>");
      return;
    }

    if (pathname === SUBPATH) {
      res.writeHead(302, { location: `${SUBPATH}/index.html` });
      res.end();
      return;
    }

    if (!pathname.startsWith(`${SUBPATH}/`)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const rel = pathname.slice(SUBPATH.length + 1) || "index.html";
    if (rel === "sw.js") {
      const body = upgraded ? upgradedWorker : ORIGINAL_SW_TEXT;
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(body);
      return;
    }

    const siteRoot = upgraded ? currentRoot : previousRoot;
    const target = resolve(siteRoot, rel);
    if (target !== siteRoot && !target.startsWith(`${siteRoot}/`)) {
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
  const origin = `http://127.0.0.1:${port}`;
  return {
    origin,
    baseUrl: `${origin}${SUBPATH}/`,
    upgrade() {
      upgraded = true;
    },
    async close() {
      await new Promise((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    },
  };
}

async function getSwVersion(page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const active = reg?.active;
    if (!active) return null;
    return new Promise((resolveVersion, rejectVersion) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => rejectVersion(new Error("Timed out waiting for SW GET_VERSION")), 5000);
      channel.port1.onmessage = (event) => {
        clearTimeout(timer);
        resolveVersion(event.data?.version ?? null);
      };
      active.postMessage({ type: "GET_VERSION" }, [channel.port2]);
    });
  });
}

async function waitForMatrixFrame(page) {
  const win = page.locator('.app-window[data-app-id="matrix"]').first();
  await win.waitFor({ state: "visible", timeout: 10000 });
  const frameEl = win.locator("iframe.app-frame");
  await frameEl.waitFor({ state: "attached", timeout: 10000 });
  const handle = await frameEl.elementHandle();
  const frame = await handle.contentFrame();
  assert.ok(frame, "Matrix Lab iframe must have a contentFrame");
  await frame.locator("#matrix-text").waitFor({ state: "visible", timeout: 10000 });
  return { win, frame };
}

async function saveMatrixAs(page, win, docName) {
  const fileBtn = win.locator(".app-menubar button", { hasText: /^File$/ });
  await fileBtn.click();
  const saveAsBtn = win.locator('.app-menubar [role="menuitem"]', { hasText: /Save As/i });
  await saveAsBtn.click();

  const dialog = page.locator(".files-dialog").last();
  await dialog.waitFor({ state: "visible", timeout: 5000 });
  const nameInput = dialog.locator('input[type="text"], input:not([type])').first();
  await nameInput.fill(docName);
  await dialog.locator('button[type="submit"]', { hasText: /^Save$/ }).click();
  await dialog.waitFor({ state: "hidden", timeout: 5000 });
}

async function main() {
  const { chromium } = loadPlaywright();
  const server = await startSubpathServer();
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Load tools.html under synthetic subpath and verify scoped real sw.js registration.
    await page.goto(`${server.baseUrl}tools.html`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
      { timeout: 15000 },
    );

    const initialSwState = await page.evaluate(() => window.__christopiaOffline?.getState?.() ?? null);
    assert.ok(initialSwState, "__christopiaOffline.getState() must exist");
    assert.equal(initialSwState.scope, server.baseUrl);
    assert.equal(initialSwState.swUrl, `${server.baseUrl}sw.js`);
    assert.equal(initialSwState.active, true);
    assert.equal(initialSwState.waiting, false);
    assert.equal(await getSwVersion(page), ORIGINAL_CACHE_VERSION);

    // Verify sibling path outside subpath is not controlled by the subpath SW.
    const siblingPage = await context.newPage();
    await siblingPage.goto(`${server.origin}/sibling.html`, { waitUntil: "domcontentloaded" });
    const siblingController = await siblingPage.evaluate(() => navigator.serviceWorker?.controller?.scriptURL ?? null);
    assert.equal(siblingController, null, "Sibling path outside project subpath must not be controlled by sw.js");
    await siblingPage.close();

    // 2. Open Matrix Lab and create an unsaved matrix edit.
    await page.locator('.icon-grid a[data-app-id="matrix"]').click();
    const { win: matrixWin, frame: matrixFrame } = await waitForMatrixFrame(page);
    const unsavedMatrixText = "9 8 7\n6 5 4\n3 2 1";
    await matrixFrame.locator("#matrix-text").fill(unsavedMatrixText);

    await page.waitForFunction(() => document.documentElement.dataset.offlineDraft === "true", { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__christopiaOffline.hasOpenDrafts()), true);

    // 3. Switch to the next site and check for an update.
    server.upgrade();
    await page.evaluate(() => window.__christopiaOffline.checkForUpdate());
    await page.waitForFunction(
      () =>
        document.documentElement.dataset.swUpdate === "waiting" &&
        Boolean(window.__christopiaOffline?.getState?.().waiting),
      { timeout: 15000 },
    );

    const updateBtn = page.locator(".taskbar .tray .offline-update");
    await updateBtn.waitFor({ state: "visible", timeout: 5000 });
    assert.match(await updateBtn.getAttribute("title"), /protected/i);

    // Ensure open unsaved matrix survives update arrival and dismissed update prompt.
    assert.equal(await matrixFrame.locator("#matrix-text").inputValue(), unsavedMatrixText);

    let confirmMessage = null;
    page.once("dialog", async (dialog) => {
      confirmMessage = dialog.message();
      await dialog.dismiss();
    });
    await updateBtn.click();
    assert.ok(confirmMessage && /open draft|active workspace/i.test(confirmMessage));
    assert.equal(await matrixFrame.locator("#matrix-text").inputValue(), unsavedMatrixText);
    assert.equal(await getSwVersion(page), ORIGINAL_CACHE_VERSION, "Dismissing update must keep current SW active");

    // 4. Save the open matrix edit to Drive, then accept the SW upgrade.
    await saveMatrixAs(page, matrixWin, "A10 Upgrade Matrix");

    const savedBeforeUpgrade = await page.evaluate(async () => {
      const { list } = await import("./core/storage/drive-store.js");
      const items = await list();
      return items.find((item) => item.name === "A10 Upgrade Matrix") ?? null;
    });
    assert.ok(savedBeforeUpgrade, "Matrix must be saved to Drive before upgrade");
    assert.equal(savedBeforeUpgrade.record?.data?.text, unsavedMatrixText);

    const reloadPromise = page.waitForNavigation({ waitUntil: "domcontentloaded" });
    page.once("dialog", (dialog) => dialog.accept());
    await updateBtn.click();
    await reloadPromise;

    await page.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
      { timeout: 15000 },
    );
    assert.equal(await getSwVersion(page), UPGRADED_CACHE_VERSION, "Accepted upgrade must activate v2 SW");

    // 5. Go offline, reload tools.html from cache, edit Matrix Lab and save to Drive offline.
    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.documentElement.dataset.offlineState === "offline", { timeout: 5000 });
      const offlinePill = page.locator(".taskbar .tray .offline-pill");
      await offlinePill.waitFor({ state: "visible", timeout: 5000 });
      assert.equal((await offlinePill.textContent()).trim(), "Offline");

      await page.locator('.icon-grid a[data-app-id="matrix"]').click();
      const { win: offlineWin, frame: offlineFrame } = await waitForMatrixFrame(page);
      const offlineMatrixText = "2 0 1\n0 3 0\n1 0 4";
      await offlineFrame.locator("#matrix-text").fill(offlineMatrixText);
      await saveMatrixAs(page, offlineWin, "A10 Offline Edit");

      const offlineSaved = await page.evaluate(async () => {
        const { list } = await import("./core/storage/drive-store.js");
        const items = await list();
        return items.map((item) => ({ name: item.name, text: item.record?.data?.text ?? null }));
      });
      assert.ok(
        offlineSaved.some((item) => item.name === "A10 Upgrade Matrix" && item.text === unsavedMatrixText),
        "Pre-upgrade Drive save must survive upgrade and offline reload",
      );
      assert.ok(
        offlineSaved.some((item) => item.name === "A10 Offline Edit" && item.text === offlineMatrixText),
        "Offline matrix edit must save to Drive while offline",
      );
    } finally {
      // 6. Reconnect and verify online state + Drive persistence.
      await context.setOffline(false);
    }

    await page.waitForFunction(() => document.documentElement.dataset.offlineState === "online", { timeout: 5000 });
    assert.equal(await page.locator(".taskbar .tray .offline-pill").isHidden(), true);

    await page.reload({ waitUntil: "domcontentloaded" });
    const postReconnectDrive = await page.evaluate(async () => {
      const { list } = await import("./core/storage/drive-store.js");
      const items = await list();
      return items.map((item) => ({ name: item.name, text: item.record?.data?.text ?? null }));
    });
    assert.ok(
      postReconnectDrive.some((item) => item.name === "A10 Offline Edit" && item.text === "2 0 1\n0 3 0\n1 0 4"),
      "Offline-saved Drive edit must persist after reconnect and reload",
    );

    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join("; ")}`);
    console.log(
      `PASS: A10 offline-upgrade (${server.baseUrl}) verified: scoped sw.js, ${ORIGINAL_CACHE_VERSION} to ${UPGRADED_CACHE_VERSION} upgrade, open unsaved matrix draft protection, offline reload, Drive save offline, and reconnect.`,
    );
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
