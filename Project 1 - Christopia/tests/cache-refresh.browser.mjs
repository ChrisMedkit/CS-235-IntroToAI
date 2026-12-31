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
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateOfflineManifest } from "../scripts/generate-offline-manifest.mjs";
import { loadPlaywright } from "./helpers/playwright.mjs";
import { SITE_ROOT } from "./helpers/site.js";
import { startStaticServer } from "./helpers/static-server.mjs";

const EXCLUDED_TOP_LEVEL = new Set([
  ".claude",
  ".git",
  ".vscode",
  "assignment",
  "node_modules",
  "scripts",
  "tests",
]);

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
  const server = await startStaticServer({
    mountMap: {
      "/christopia-one": siteOne,
      "/christopia-two": siteTwo,
    },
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
    //    - 1 asset modified on server (bundles/pages/shell.js)
    //    - 1 asset corrupted/stale in v1 cache (apps/desktop/controls.css)
    //    - 1 asset deleted from v1 cache (bundles/chunks/stickers.js)
    //    - Tamper bundles/chunks/stickers.js in sibling scope two cache to ensure no cross-scope reuse
    const shellPath = join(siteOne, "bundles/pages/shell.js");
    const originalShell = readFileSync(shellPath, "utf8");
    const updatedShell = `${originalShell}\n// v2-cache-refresh-marker\n`;
    writeFileSync(shellPath, updatedShell, "utf8");

    const v2Manifest = generateOfflineManifest({ siteRoot: siteOne });
    assert.notEqual(v2Manifest.version, v1Manifest.version, "Modifying bundles/pages/shell.js must produce new CACHE_VERSION");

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
        await c1.delete(`${baseOne}bundles/chunks/stickers.js`);

        // Even if scope two has a matching URL in its own cache, scope one must never read it.
        const c2 = await caches.open(cacheNameTwo);
        await c2.put(
          `${baseTwo}bundles/chunks/stickers.js`,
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
    assert.ok(upgradeAssetSet.has("bundles/pages/shell.js"), "Modified asset bundles/pages/shell.js must be fetched");
    assert.ok(upgradeAssetSet.has("apps/desktop/controls.css"), "Corrupted cached apps/desktop/controls.css must fall back to fetch");
    assert.ok(upgradeAssetSet.has("bundles/chunks/stickers.js"), "Missing cached bundles/chunks/stickers.js must fall back to fetch");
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
        const shellRes = await cache.match(`${baseOne}bundles/pages/shell.js`);
        const homeRes = await cache.match(`${baseOne}home.html`);
        return {
          count: keys.length,
          controlsText: controlsRes ? await controlsRes.text() : null,
          shellText: shellRes ? await shellRes.text() : null,
          homeOk: Boolean(homeRes && homeRes.status === 200),
        };
      },
      { cacheName: v2CacheOne, baseOne: server.baseUrlFor("/christopia-one") },
    );
    assert.equal(v2Check.count, v2Manifest.assetCount, "v2 cache must contain complete asset set");
    assert.ok(!v2Check.controlsText.includes("stale-corrupt-css"), "v2 cache must not contain stale CSS");
    assert.ok(v2Check.shellText.includes("v2-cache-refresh-marker"), "v2 cache must contain updated bundles/pages/shell.js");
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
