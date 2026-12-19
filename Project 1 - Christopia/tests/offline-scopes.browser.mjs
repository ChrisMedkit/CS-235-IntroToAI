// Real Chromium Playwright regression test for scoped Service Worker cache isolation:
// - Two deployments under the same origin (one on an encoded subpath) use distinct cache buckets
//   even when sharing the same CACHE_VERSION.
// - GET_VERSION retains CACHE_VERSION for update UI.
// - Upgrading one deployment cleans only its own previous-version cache, preserving sibling
//   deployment caches and unowned caches (with or without the christopia-offline- prefix).
// - Both the upgraded deployment and the encoded-subpath sibling work offline after upgrade.
import assert from "node:assert/strict";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const SW_PATH_ON_DISK = resolve(SITE_ROOT, "sw.js");
const ORIGINAL_SW_TEXT = readFileSync(SW_PATH_ON_DISK, "utf8");
const ORIGINAL_VERSION_MATCH = ORIGINAL_SW_TEXT.match(/const CACHE_VERSION = "([^"]+)";/);
assert.ok(ORIGINAL_VERSION_MATCH, "sw.js must define CACHE_VERSION");
const ORIGINAL_CACHE_VERSION = ORIGINAL_VERSION_MATCH[1];
const UPGRADED_CACHE_VERSION = `${ORIGINAL_CACHE_VERSION}-v2`;

const DEPLOYMENTS = [
  { key: "one", rawPath: "/christopia-one", encodedPath: "/christopia-one" },
  { key: "two", rawPath: "/christopia two", encodedPath: "/christopia%20two" },
];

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

async function startMultiDeploymentServer() {
  const versionOverrides = new Map();

  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);

    const deployment = DEPLOYMENTS.find(
      (item) => pathname === item.rawPath || pathname.startsWith(`${item.rawPath}/`),
    );
    if (!deployment) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    if (pathname === deployment.rawPath) {
      res.writeHead(302, { location: `${deployment.encodedPath}/index.html` });
      res.end();
      return;
    }

    const rel = pathname.slice(deployment.rawPath.length + 1) || "index.html";
    if (rel === "sw.js") {
      const override = versionOverrides.get(deployment.key);
      const body = override
        ? ORIGINAL_SW_TEXT.replace(
            `const CACHE_VERSION = "${ORIGINAL_CACHE_VERSION}";`,
            `const CACHE_VERSION = "${override}";`,
          )
        : ORIGINAL_SW_TEXT;
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(body);
      return;
    }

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
  const origin = `http://127.0.0.1:${port}`;
  return {
    origin,
    baseUrlFor(key) {
      const dep = DEPLOYMENTS.find((item) => item.key === key);
      assert.ok(dep, `Unknown deployment key: ${key}`);
      return `${origin}${dep.encodedPath}/`;
    },
    setCacheVersion(key, version) {
      versionOverrides.set(key, version);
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
  const { chromium } = loadPlaywright();
  const server = await startMultiDeploymentServer();
  const browser = await chromium.launch({ headless: true });

  const unownedCustomCache = "unowned-app-cache-v1";
  const unownedPrefixedCache = "christopia-offline-unowned-external";
  const scopeOneSuffix = `::${encodeURIComponent("/christopia-one/")}`;
  const scopeTwoSuffix = `::${encodeURIComponent("/christopia%20two/")}`;

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageOne = await context.newPage();
    const pageTwo = await context.newPage();
    const pageErrors = [];
    pageOne.on("pageerror", (err) => pageErrors.push(`one: ${err.message}`));
    pageTwo.on("pageerror", (err) => pageErrors.push(`two: ${err.message}`));

    // 1. Load deployment one and seed unowned caches on the same origin.
    await pageOne.goto(`${server.baseUrlFor("one")}tools.html`, { waitUntil: "domcontentloaded" });
    await pageOne.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
      { timeout: 15000 },
    );

    const infoOne = await getSwVersionInfo(pageOne);
    assert.equal(infoOne?.version, ORIGINAL_CACHE_VERSION, "GET_VERSION must retain CACHE_VERSION for update UI");
    assert.equal(infoOne?.scope, server.baseUrlFor("one"));

    await pageOne.evaluate(
      async ({ customName, prefixedName }) => {
        const customCache = await caches.open(customName);
        await customCache.put("/unowned-marker.txt", new Response("keep-custom"));
        const prefixedCache = await caches.open(prefixedName);
        await prefixedCache.put("/unowned-prefixed-marker.txt", new Response("keep-prefixed"));
      },
      { customName: unownedCustomCache, prefixedName: unownedPrefixedCache },
    );

    const keysAfterOne = await pageOne.evaluate(() => caches.keys());
    const expectedOneV1 = `${ORIGINAL_CACHE_VERSION}${scopeOneSuffix}`;
    assert.ok(keysAfterOne.includes(expectedOneV1), `Expected scoped cache ${expectedOneV1}, got ${keysAfterOne}`);

    // 2. Load deployment two on an encoded subpath under the same origin and same CACHE_VERSION.
    await pageTwo.goto(`${server.baseUrlFor("two")}tools.html`, { waitUntil: "domcontentloaded" });
    await pageTwo.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
      { timeout: 15000 },
    );

    const infoTwo = await getSwVersionInfo(pageTwo);
    assert.equal(infoTwo?.version, ORIGINAL_CACHE_VERSION, "Encoded subpath GET_VERSION must retain CACHE_VERSION");
    assert.equal(infoTwo?.scope, server.baseUrlFor("two"));

    const keysAfterTwo = await pageTwo.evaluate(() => caches.keys());
    const expectedTwoV1 = `${ORIGINAL_CACHE_VERSION}${scopeTwoSuffix}`;
    assert.ok(keysAfterTwo.includes(expectedOneV1), "Activating deployment two must not delete deployment one cache");
    assert.ok(keysAfterTwo.includes(expectedTwoV1), `Expected scoped cache ${expectedTwoV1}, got ${keysAfterTwo}`);
    assert.ok(keysAfterTwo.includes(unownedCustomCache), "Unowned custom cache must remain intact");
    assert.ok(keysAfterTwo.includes(unownedPrefixedCache), "Unowned prefixed cache must remain intact");

    // 3. Upgrade deployment one only, and verify selective cache cleanup.
    server.setCacheVersion("one", UPGRADED_CACHE_VERSION);
    await pageOne.evaluate(() => window.__christopiaOffline.checkForUpdate());
    await pageOne.waitForFunction(
      () =>
        document.documentElement.dataset.swUpdate === "waiting" &&
        Boolean(window.__christopiaOffline?.getState?.().waiting),
      { timeout: 15000 },
    );

    const updateBtn = pageOne.locator(".taskbar .tray .offline-update");
    await updateBtn.waitFor({ state: "visible", timeout: 5000 });
    const reloadPromise = pageOne.waitForNavigation({ waitUntil: "domcontentloaded" });
    await updateBtn.click();
    await reloadPromise;

    await pageOne.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
      { timeout: 15000 },
    );

    const upgradedInfoOne = await getSwVersionInfo(pageOne);
    assert.equal(upgradedInfoOne?.version, UPGRADED_CACHE_VERSION);
    assert.equal((await getSwVersionInfo(pageTwo))?.version, ORIGINAL_CACHE_VERSION);

    const keysAfterUpgrade = await pageOne.evaluate(() => caches.keys());
    const expectedOneV2 = `${UPGRADED_CACHE_VERSION}${scopeOneSuffix}`;
    assert.ok(!keysAfterUpgrade.includes(expectedOneV1), "Old cache for upgraded deployment one must be deleted");
    assert.ok(keysAfterUpgrade.includes(expectedOneV2), "New v2 cache for deployment one must exist");
    assert.ok(keysAfterUpgrade.includes(expectedTwoV1), "Sibling deployment two cache must not be deleted");
    assert.ok(keysAfterUpgrade.includes(unownedCustomCache), "Unowned custom cache must survive upgrade");
    assert.ok(keysAfterUpgrade.includes(unownedPrefixedCache), "Unowned prefixed cache must survive upgrade");

    const unownedIntact = await pageOne.evaluate(
      async ({ customName, prefixedName }) => {
        const customRes = await (await caches.open(customName)).match("/unowned-marker.txt");
        const prefixedRes = await (await caches.open(prefixedName)).match("/unowned-prefixed-marker.txt");
        return {
          customText: customRes ? await customRes.text() : null,
          prefixedText: prefixedRes ? await prefixedRes.text() : null,
        };
      },
      { customName: unownedCustomCache, prefixedName: unownedPrefixedCache },
    );
    assert.equal(unownedIntact.customText, "keep-custom");
    assert.equal(unownedIntact.prefixedText, "keep-prefixed");

    // 4. Go offline and verify both upgraded deployment one and encoded-subpath deployment two reload cleanly.
    await context.setOffline(true);
    try {
      await pageOne.reload({ waitUntil: "domcontentloaded" });
      await pageOne.waitForFunction(() => document.documentElement.dataset.offlineState === "offline", { timeout: 5000 });
      assert.equal((await getSwVersionInfo(pageOne))?.version, UPGRADED_CACHE_VERSION);

      await pageTwo.reload({ waitUntil: "domcontentloaded" });
      await pageTwo.waitForFunction(() => document.documentElement.dataset.offlineState === "offline", { timeout: 5000 });
      assert.equal((await getSwVersionInfo(pageTwo))?.version, ORIGINAL_CACHE_VERSION);
    } finally {
      await context.setOffline(false);
    }

    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join("; ")}`);
    console.log(
      `PASS: offline-scopes (${server.origin}) verified: scoped cache buckets (${expectedOneV2}, ${expectedTwoV1}), selective cleanup, unowned cache preservation, and offline reload for both deployments.`,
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
