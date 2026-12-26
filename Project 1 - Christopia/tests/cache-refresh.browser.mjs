// Real Chromium Playwright test for content-hashed SW cache reuse across upgrades:
// - First install fetches the complete precache manifest.
// - Subsequent version upgrades reuse verified same-scope cached assets via SHA-256 content hashes,
//   measurably reducing network requests to only changed/missing/corrupted assets.
// - Corrupted/stale cached entries and missing entries fall back to network downloads.
// - Cross-scope caches on the same origin are never reused or deleted.
// - Draft-safe update behavior is preserved (waiting SW does not clobber open drafts).
// - Upgraded deployment works offline after activation.
import assert from "node:assert/strict";
import {
  cpSync,
  createReadStream,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateOfflineManifest } from "../scripts/generate-offline-manifest.mjs";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));

const EXCLUDED_TOP_LEVEL = new Set([
  ".claude",
  ".git",
  ".vscode",
  "assignment",
  "node_modules",
  "scripts",
  "tests",
]);

const MIME = {
  ".css": "text/css; charset=utf-8",
  ".gz": "application/octet-stream",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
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

function copyRuntimeSite(destRoot) {
  cpSync(SITE_ROOT, destRoot, {
    recursive: true,
    filter: (src) => {
      if (src === SITE_ROOT) return true;
      const rel = src.slice(SITE_ROOT.length + 1);
      const top = rel.split("/")[0];
      if (EXCLUDED_TOP_LEVEL.has(top) || top.startsWith(".")) return false;
      return true;
    },
  });
}

async function startTempMultiScopeServer(rootsByPrefix) {
  const requestLogs = new Map();
  for (const prefix of Object.keys(rootsByPrefix)) {
    requestLogs.set(prefix, []);
  }

  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
    const entry = Object.entries(rootsByPrefix).find(
      ([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
    if (!entry) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const [prefix, siteRoot] = entry;
    if (pathname === prefix) {
      res.writeHead(302, { location: `${prefix}/index.html` });
      res.end();
      return;
    }

    const rel = pathname.slice(prefix.length + 1) || "index.html";
    requestLogs.get(prefix).push(rel);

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
    baseUrlFor(prefix) {
      return `${origin}${prefix}/`;
    },
    clearRequests(prefix) {
      requestLogs.get(prefix).length = 0;
    },
    getRequests(prefix) {
      return [...requestLogs.get(prefix)];
    },
    async close() {
      await new Promise((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    },
  };
}

async function getSwVersionInfo(page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const active = reg?.active;
    if (!active) return null;
    return new Promise((resolveInfo, rejectInfo) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => rejectInfo(new Error("Timed out waiting for SW GET_VERSION")), 5000);
      channel.port1.onmessage = (event) => {
        clearTimeout(timer);
        resolveInfo(event.data ?? null);
      };
      active.postMessage({ type: "GET_VERSION" }, [channel.port2]);
    });
  });
}

async function main() {
  const tempBase = mkdtempSync(join(tmpdir(), "christopia-cache-refresh-"));
  const siteOne = join(tempBase, "site-one");
  const siteTwo = join(tempBase, "site-two");
  copyRuntimeSite(siteOne);

  const v1Manifest = generateOfflineManifest({ siteRoot: siteOne });
  cpSync(siteOne, siteTwo, { recursive: true });
  const v1TwoManifest = generateOfflineManifest({ siteRoot: siteTwo });
  assert.equal(v1Manifest.version, v1TwoManifest.version);
  assert.ok(v1Manifest.assetCount > 200, "Expected full precache manifest");

  const { chromium } = loadPlaywright();
  const server = await startTempMultiScopeServer({
    "/christopia-one": siteOne,
    "/christopia-two": siteTwo,
  });
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageOne = await context.newPage();
    const pageTwo = await context.newPage();
    const pageErrors = [];
    pageOne.on("pageerror", (err) => pageErrors.push(`one: ${err.message}`));
    pageTwo.on("pageerror", (err) => pageErrors.push(`two: ${err.message}`));

    // 1. First install on /christopia-one/ must fetch all precache assets completely.
    await pageOne.goto(`${server.baseUrlFor("/christopia-one")}tools.html`, {
      waitUntil: "domcontentloaded",
    });
    await pageOne.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
      { timeout: 20000 },
    );

    const v1InfoOne = await getSwVersionInfo(pageOne);
    assert.equal(v1InfoOne?.version, v1Manifest.version);
    assert.equal(v1InfoOne?.assetCount, v1Manifest.assetCount);

    const firstInstallRequests = new Set(server.getRequests("/christopia-one"));
    const missingFromFirstInstall = v1Manifest.assets.filter((rel) => !firstInstallRequests.has(rel));
    assert.deepEqual(
      missingFromFirstInstall,
      [],
      `First install must fetch all manifest assets, missing: ${missingFromFirstInstall.join(", ")}`,
    );

    // 2. Also install /christopia-two/ so a sibling scope cache exists on the same origin.
    await pageTwo.goto(`${server.baseUrlFor("/christopia-two")}tools.html`, {
      waitUntil: "domcontentloaded",
    });
    await pageTwo.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
      { timeout: 20000 },
    );

    const scopeOneSuffix = `::${encodeURIComponent("/christopia-one/")}`;
    const scopeTwoSuffix = `::${encodeURIComponent("/christopia-two/")}`;
    const v1CacheOne = `${v1Manifest.version}${scopeOneSuffix}`;
    const v1CacheTwo = `${v1TwoManifest.version}${scopeTwoSuffix}`;

    // 3. Open Matrix Lab and create an unsaved draft to verify draft-safe update behavior.
    await pageOne.locator('.icon-grid a[data-app-id="matrix"]').click();
    const matrixWin = pageOne.locator('.app-window[data-app-id="matrix"]').first();
    await matrixWin.waitFor({ state: "visible", timeout: 10000 });
    const frameHandle = await matrixWin.locator("iframe.app-frame").elementHandle();
    const matrixFrame = await frameHandle.contentFrame();
    await matrixFrame.locator("#matrix-text").waitFor({ state: "visible", timeout: 10000 });
    const unsavedMatrixText = "1 2 3\n4 5 6\n7 8 9";
    await matrixFrame.locator("#matrix-text").fill(unsavedMatrixText);
    await pageOne.waitForFunction(() => document.documentElement.dataset.offlineDraft === "true", {
      timeout: 5000,
    });

    // 4. Simulate:
    //    - 1 asset modified on server (shared/utilities/utils.js)
    //    - 1 asset corrupted/stale in v1 cache (apps/desktop/controls.css)
    //    - 1 asset deleted from v1 cache (shared/components/dom.js)
    //    - Tamper shared/utilities/utils.js in sibling scope two cache to ensure no cross-scope reuse
    const utilsPath = join(siteOne, "shared/utilities/utils.js");
    const originalUtils = readFileSync(utilsPath, "utf8");
    const updatedUtils = `${originalUtils}\n// v2-cache-refresh-marker\n`;
    writeFileSync(utilsPath, updatedUtils, "utf8");

    const v2Manifest = generateOfflineManifest({ siteRoot: siteOne });
    assert.notEqual(v2Manifest.version, v1Manifest.version, "Modifying shared/utilities/utils.js must produce new CACHE_VERSION");

    await pageOne.evaluate(
      async ({ cacheNameOne, cacheNameTwo, baseOne, baseTwo }) => {
        const c1 = await caches.open(cacheNameOne);
        await c1.put(
          `${baseOne}apps/desktop/controls.css`,
          new Response("/* stale-corrupt-css */", {
            status: 200,
            headers: { "content-type": "text/css; charset=utf-8" },
          }),
        );
        await c1.delete(`${baseOne}shared/components/dom.js`);

        // Even if scope two has a matching URL in its own cache, scope one must never read it.
        const c2 = await caches.open(cacheNameTwo);
        await c2.put(
          `${baseTwo}shared/components/dom.js`,
          new Response("// cross-scope-poison", {
            status: 200,
            headers: { "content-type": "text/javascript; charset=utf-8" },
          }),
        );
      },
      {
        cacheNameOne: v1CacheOne,
        cacheNameTwo: v1CacheTwo,
        baseOne: server.baseUrlFor("/christopia-one"),
        baseTwo: server.baseUrlFor("/christopia-two"),
      },
    );

    // 5. Clear request log for scope one, trigger SW update, and wait for waiting state.
    server.clearRequests("/christopia-one");
    await pageOne.evaluate(() => window.__christopiaOffline.checkForUpdate());
    await pageOne.waitForFunction(
      () =>
        document.documentElement.dataset.swUpdate === "waiting" &&
        Boolean(window.__christopiaOffline?.getState?.().waiting),
      { timeout: 20000 },
    );

    const upgradeRequests = server.getRequests("/christopia-one");
    const upgradeAssetRequests = upgradeRequests.filter((rel) => rel !== "sw.js");
    const upgradeAssetSet = new Set(upgradeAssetRequests);

    // Must reuse ~262 unchanged assets and only download the 3 non-reusable assets.
    assert.ok(
      upgradeAssetRequests.length < 15,
      `Expected massive request reduction on upgrade (< 15 asset requests), got ${upgradeAssetRequests.length}: ${upgradeAssetRequests.join(", ")}`,
    );
    assert.ok(upgradeAssetSet.has("shared/utilities/utils.js"), "Modified asset shared/utilities/utils.js must be fetched");
    assert.ok(upgradeAssetSet.has("apps/desktop/controls.css"), "Corrupted cached apps/desktop/controls.css must fall back to fetch");
    assert.ok(upgradeAssetSet.has("shared/components/dom.js"), "Missing cached shared/components/dom.js must fall back to fetch");
    assert.ok(!upgradeAssetSet.has("home.html"), "Unchanged home.html must be reused from cache");
    assert.ok(
      !upgradeAssetSet.has("vendor/plotly/plotly-2.35.2.min.js"),
      "Unchanged heavy vendor asset must be reused from cache",
    );

    // Draft-safe check: active SW must still be v1 and matrix draft must be untouched.
    assert.equal((await getSwVersionInfo(pageOne))?.version, v1Manifest.version);
    assert.equal(await matrixFrame.locator("#matrix-text").inputValue(), unsavedMatrixText);

    // Verify v2 cache contents have fresh data (no stale/corrupt data) and all expected assets.
    const v2CacheOne = `${v2Manifest.version}${scopeOneSuffix}`;
    const v2Check = await pageOne.evaluate(
      async ({ cacheName, baseOne }) => {
        const cache = await caches.open(cacheName);
        const keys = await cache.keys();
        const controlsRes = await cache.match(`${baseOne}apps/desktop/controls.css`);
        const utilsRes = await cache.match(`${baseOne}shared/utilities/utils.js`);
        const homeRes = await cache.match(`${baseOne}home.html`);
        return {
          count: keys.length,
          controlsText: controlsRes ? await controlsRes.text() : null,
          utilsText: utilsRes ? await utilsRes.text() : null,
          homeOk: Boolean(homeRes && homeRes.status === 200),
        };
      },
      { cacheName: v2CacheOne, baseOne: server.baseUrlFor("/christopia-one") },
    );
    assert.equal(v2Check.count, v2Manifest.assetCount, "v2 cache must contain complete asset set");
    assert.ok(!v2Check.controlsText.includes("stale-corrupt-css"), "v2 cache must not contain stale CSS");
    assert.ok(v2Check.utilsText.includes("v2-cache-refresh-marker"), "v2 cache must contain updated shared/utilities/utils.js");
    assert.equal(v2Check.homeOk, true, "v2 cache must contain reused home.html");

    // 6. Accept the upgrade, verify v2 activates, v1 cache is cleaned, and offline reload works.
    const updateBtn = pageOne.locator(".taskbar .tray .offline-update");
    const reloadPromise = pageOne.waitForNavigation({ waitUntil: "domcontentloaded" });
    pageOne.once("dialog", (dialog) => dialog.accept());
    await updateBtn.click();
    await reloadPromise;

    await pageOne.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
      { timeout: 15000 },
    );
    assert.equal((await getSwVersionInfo(pageOne))?.version, v2Manifest.version);

    const keysAfterActivate = await pageOne.evaluate(() => caches.keys());
    assert.ok(!keysAfterActivate.includes(v1CacheOne), "v1 cache for scope one must be deleted after activation");
    assert.ok(keysAfterActivate.includes(v2CacheOne), "v2 cache for scope one must exist");
    assert.ok(keysAfterActivate.includes(v1CacheTwo), "Sibling scope two cache must remain intact");

    await context.setOffline(true);
    try {
      await pageOne.reload({ waitUntil: "domcontentloaded" });
      await pageOne.waitForFunction(() => document.documentElement.dataset.offlineState === "offline", {
        timeout: 5000,
      });
      assert.equal((await getSwVersionInfo(pageOne))?.version, v2Manifest.version);
    } finally {
      await context.setOffline(false);
    }

    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join("; ")}`);
    console.log(
      `PASS: cache-refresh verified: first install (${firstInstallRequests.size} requests) -> v2 upgrade (${upgradeAssetRequests.length} asset requests, reused ${v2Manifest.assetCount - upgradeAssetRequests.length}/${v2Manifest.assetCount}), fallback on modified/corrupt/missing, cross-scope isolation, draft-safe update, and offline reload.`,
    );
  } finally {
    await browser.close();
    await server.close();
    rmSync(tempBase, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
