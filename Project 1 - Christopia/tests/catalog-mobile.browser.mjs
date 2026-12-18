// Repeatable 390px touch Playwright regression for all 15 tools derived from TOOLS.
// Serve locally on loopback (or let desktop.browser.mjs start a temporary loopback server).
// Run: NODE_PATH=/tmp/christopia-release.GWCukG/node_modules node "tests/catalog-mobile.browser.mjs"
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  CATALOG,
  buildStorageState,
  closeWindow,
  escapeRegex,
  launchFromStart,
  loadLegacyFixtures,
  loadPlaywright,
  minimizeAndRestore,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const MOBILE_VIEWPORT = { width: 390, height: 844 };

async function waitForStylesLoaded(page, frameEl) {
  await page.evaluate(async () => {
    const waitLinks = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map((link) => {
      if (link.sheet) return Promise.resolve();
      return new Promise((resolve) => {
        const done = () => resolve();
        link.addEventListener("load", done, { once: true });
        link.addEventListener("error", done, { once: true });
        setTimeout(done, 3000);
      });
    });
    await Promise.all(waitLinks);
    if (document.fonts?.ready) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 3000))]);
    }
  });

  if (frameEl) {
    const handle = await frameEl.elementHandle();
    if (handle) {
      await page.evaluate(async (el) => {
        const doc = el?.contentDocument;
        if (!doc) return;
        const waitLinks = Array.from(doc.querySelectorAll('link[rel="stylesheet"]')).map((link) => {
          if (link.sheet) return Promise.resolve();
          return new Promise((resolve) => {
            const done = () => resolve();
            link.addEventListener("load", done, { once: true });
            link.addEventListener("error", done, { once: true });
            setTimeout(done, 3000);
          });
        });
        await Promise.all(waitLinks);
        if (doc.fonts?.ready) {
          await Promise.race([doc.fonts.ready, new Promise((r) => setTimeout(r, 3000))]);
        }
      }, handle);
    }
  }
}

async function assertNoPageHorizontalOverflow(page, label) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    dims.scrollWidth <= dims.innerWidth,
    `Page-wide horizontal overflow (${label}): scrollWidth=${dims.scrollWidth} > innerWidth=${dims.innerWidth}`,
  );
}

async function assertKeyboardFocusReachesTool(page, win, tool) {
  await win.focus();
  let reached = false;
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press("Tab");
    reached = await win.evaluate((winEl) => {
      const frame = winEl.querySelector("iframe.app-frame");
      if (!frame || document.activeElement !== frame) return false;
      const doc = frame.contentDocument;
      const active = doc?.activeElement;
      return Boolean(active && active !== doc.body && active !== doc.documentElement);
    });
    if (reached) break;
  }
  assert.ok(
    reached,
    `Keyboard focus (Tab) did not reach an interactive element inside ${tool.name} (${tool.id})`,
  );
}

async function verifyTool(browser, base, engine, records, tool) {
  const page = await browser.newPage({
    viewport: MOBILE_VIEWPORT,
    hasTouch: true,
    isMobile: engine !== "firefox",
    storageState: buildStorageState(base.origin, records),
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));

  const url = (path) => new URL(path, base).href;
  const expectedTitle = (n) => (tool.instancePolicy === "multiple" ? `${tool.name} ${n}` : tool.name);

  try {
    await page.goto(url("tools.html"), { waitUntil: "load" });
    await waitForStylesLoaded(page);
    await assertNoPageHorizontalOverflow(page, `${tool.id} initial`);

    // 1. Embedded launch
    const launch1 = await launchFromStart(page, tool, { touch: true });
    assert.equal(
      launch1.status,
      "window",
      launch1.reason || `Expected embedded window for ${tool.id}, got ${launch1.status}`,
    );
    const title1 = expectedTitle(1);
    const win1 = launch1.win;
    await waitForEmbeddedFrame(page, win1, title1);
    await waitForStylesLoaded(page, win1.locator("iframe.app-frame"));

    // 2. No page-wide horizontal overflow after styles load
    await assertNoPageHorizontalOverflow(page, `${tool.id} after launch & styles`);

    // 3. Keyboard focus reaches tool
    await assertKeyboardFocusReachesTool(page, win1, tool);

    // 4. Minimize / restore
    await minimizeAndRestore(page, win1, new RegExp(`^${escapeRegex(title1)}$`, "i"), {
      touch: true,
    });
    await assertNoPageHorizontalOverflow(page, `${tool.id} after restore`);

    // 5. Close and reopen new frame
    const win1Id = await win1.getAttribute("id");
    const closeRes = await closeWindow(page, win1, { touch: true });
    assert.ok(closeRes.closed, `Expected ${tool.id} window to close`);

    const launch2 = await launchFromStart(page, tool, { touch: true });
    assert.equal(
      launch2.status,
      "window",
      launch2.reason || `Expected reopened window for ${tool.id}, got ${launch2.status}`,
    );
    const title2 = expectedTitle(2);
    const win2 = launch2.win;
    const win2Id = await win2.getAttribute("id");
    if (tool.instancePolicy === "multiple") {
      assert.notEqual(win2Id, win1Id, `Reopened ${tool.id} must create a new window instance`);
    }
    await waitForEmbeddedFrame(page, win2, title2);
    await waitForStylesLoaded(page, win2.locator("iframe.app-frame"));
    await assertNoPageHorizontalOverflow(page, `${tool.id} after reopen`);

    // 6. Simultaneous instances where multiple
    if (tool.instancePolicy === "multiple") {
      const launch3 = await launchFromStart(page, tool, { touch: true });
      assert.equal(
        launch3.status,
        "window",
        launch3.reason || `Expected simultaneous instance for ${tool.id}, got ${launch3.status}`,
      );
      const title3 = expectedTitle(3);
      const win3 = launch3.win;
      await waitForEmbeddedFrame(page, win3, title3);
      await waitForStylesLoaded(page, win3.locator("iframe.app-frame"));

      const openCount = await page.locator(`.app-window[data-app-id="${tool.id}"]`).count();
      assert.equal(openCount, 2, `Expected 2 simultaneous instances for ${tool.id}`);
      await assertNoPageHorizontalOverflow(page, `${tool.id} simultaneous instances`);

      await closeWindow(page, win3, { touch: true });
    }

    await closeWindow(page, win2, { touch: true });
    assert.deepEqual(errors, [], `Unexpected page errors for ${tool.id}`);
  } finally {
    await page.close();
  }
}

async function main() {
  assert.equal(CATALOG.length, 15, `Expected 15 tools in CATALOG, got ${CATALOG.length}`);
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  const records = loadLegacyFixtures();

  const failures = [];
  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch();
    try {
      for (const tool of CATALOG) {
        try {
          await verifyTool(browser, base, engine, records, tool);
          console.log(`PASS ${tool.id} (${tool.name})`);
        } catch (err) {
          console.error(`FAIL ${tool.id} (${tool.name}): ${err.message}`);
          failures.push({ id: tool.id, name: tool.name, message: err.message });
        }
      }
    } finally {
      await browser.close();
    }
  });

  if (failures.length > 0) {
    console.error(`\n${failures.length}/${CATALOG.length} tools failed:`);
    for (const f of failures) {
      console.error(`  - ${f.id}: ${f.message}`);
    }
    process.exitCode = 1;
  } else {
    console.log(`\nPassed all ${CATALOG.length} tools on ${engine} 390px touch.`);
  }
}

const isMain =
  process.argv[1] &&
  pathToFileURL(realpathSync(process.argv[1])).href ===
    pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href;
if (isMain) {
  await main();
}
