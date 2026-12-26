// Browser regression suite for the Tools Universe launcher contract.
// Serve locally on loopback (or let this harness start a temporary loopback server).
// BASE_URL can include a subdirectory. PLAYWRIGHT_BROWSER or BROWSER selects the engine.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  CATALOG,
  loadPlaywright,
  press,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const DEFAULT_TIMEOUT = 5000;

function trackErrors(page) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });
  return errors;
}

async function openContextPage(browser, options = {}) {
  const context = await browser.newContext({ serviceWorkers: "block", ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(DEFAULT_TIMEOUT);
  const errors = trackErrors(page);
  return { context, page, errors };
}

async function openUniverseDialog(page, { touch = false, keyboard = false } = {}) {
  const openBtn = page.locator("#universe-open");
  await openBtn.waitFor({ state: "visible" });
  if (keyboard) {
    await openBtn.focus();
    await openBtn.press("Enter");
  } else {
    await press(openBtn, touch);
  }
  const dialog = page.locator("#universe-dialog");
  await dialog.waitFor({ state: "visible" });
  return dialog;
}

async function switchToListMode(page, { touch = false, keyboard = false } = {}) {
  const listBtn = page.locator("#universe-list");
  await listBtn.waitFor({ state: "visible" });
  if (keyboard) {
    await listBtn.focus();
    await listBtn.press("Enter");
  } else {
    await press(listBtn, touch);
  }
}

async function getVisibleUniverseAnchors(page) {
  return page.locator("#universe-dialog [data-universe-tool]:visible");
}

async function assertDialogClosed(dialog) {
  await dialog.waitFor({ state: "hidden" });
  const isOpenAttr = await dialog.evaluate((el) => el.hasAttribute("open"));
  assert.equal(isOpenAttr, false, "#universe-dialog must not retain [open] after closing");
}

async function testDesktopDefaultOpenCloseEscape(browser, base) {
  const { context, page, errors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    await page.locator("#desktop").waitFor({ state: "visible" });
    const dialog = page.locator("#universe-dialog");
    assert.equal(
      await dialog.isVisible().catch(() => false),
      false,
      "tools.html must default to desktop with #universe-dialog closed",
    );

    await openUniverseDialog(page);
    const closeBtn = page.locator("#universe-close");
    await closeBtn.waitFor({ state: "visible" });
    await closeBtn.click();
    await assertDialogClosed(dialog);
    await page.locator("#desktop").waitFor({ state: "visible" });

    await openUniverseDialog(page);
    await page.keyboard.press("Escape");
    await assertDialogClosed(dialog);
    await page.locator("#desktop").waitFor({ state: "visible" });

    assert.deepEqual(errors, [], "Unexpected JavaScript errors in desktop open/close/Escape");
  } finally {
    await context.close();
  }
}

async function testListModeCatalogAndLinks(browser, base) {
  const { context, page, errors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    await openUniverseDialog(page);
    await switchToListMode(page);

    const anchors = await getVisibleUniverseAnchors(page);
    const count = await anchors.count();
    assert.ok(count > 0, "List mode must render visible #universe-dialog [data-universe-tool] anchors");

    const seen = new Map();
    for (let i = 0; i < count; i += 1) {
      const anchor = anchors.nth(i);
      const id = await anchor.getAttribute("data-universe-tool");
      const href = await anchor.getAttribute("href");
      assert.ok(id, `Visible anchor #${i} must have non-empty data-universe-tool`);
      assert.ok(href, `Visible anchor ${id} must have href`);
      seen.set(id, new URL(href, page.url()).href);
    }

    const expectedIds = CATALOG.map((tool) => tool.id);
    assert.deepEqual(
      [...seen.keys()].sort(),
      [...expectedIds].sort(),
      "Visible #universe-dialog [data-universe-tool] anchors must match all CATALOG app IDs",
    );

    for (const tool of CATALOG) {
      const expectedUrl = url(tool.href);
      assert.equal(
        seen.get(tool.id),
        expectedUrl,
        `Catalog URL mismatch for ${tool.id}: expected ${expectedUrl}`,
      );
      const res = await page.request.get(expectedUrl);
      assert.equal(res.status(), 200, `Direct catalog URL ${expectedUrl} must return HTTP 200`);
    }

    // Modified click (Meta/Ctrl + Shift) must preserve native link behavior instead of hijacking.
    const matrixAnchor = page.locator('#universe-dialog [data-universe-tool="matrix"]:visible').first();
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    const [popup] = await Promise.all([
      context.waitForEvent("page"),
      matrixAnchor.click({ modifiers: [modifier] }),
    ]);
    await popup.waitForLoadState("domcontentloaded");
    assert.equal(popup.url(), url("math/matrix.html"), "Modified click must open standalone tool URL");
    await popup.close();
    assert.equal(
      await page.locator('.app-window[data-app-id="matrix"]').count(),
      0,
      "Modified click must not open an in-desktop app window",
    );

    // Direct navigation to a catalog URL works standalone.
    await page.goto(url("math/matrix.html"));
    await page.locator(".site-header").waitFor({ state: "visible" });
    await page.locator("#matrix-text").waitFor({ state: "visible" });

    assert.deepEqual(errors, [], "Unexpected JavaScript errors in catalog/link checks");
  } finally {
    await context.close();
  }
}

async function testLaunchMatrixPreserveStateAndMultiWindow(browser, base) {
  const { context, page, errors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    const dialog = await openUniverseDialog(page);
    await switchToListMode(page);

    const matrixAnchor = page.locator('#universe-dialog [data-universe-tool="matrix"]:visible').first();
    await matrixAnchor.click();
    await assertDialogClosed(dialog);

    const matrixWin = page.locator('.app-window[data-app-id="matrix"]').first();
    await matrixWin.waitFor({ state: "visible" });
    const matrixWinId = await matrixWin.getAttribute("id");
    assert.ok(matrixWinId, "Launched Matrix window must have an id attribute");

    const matrixFrame = await waitForEmbeddedFrame(page, matrixWin);
    const unsavedMatrix = "9 8\n7 6";
    await matrixFrame.locator("#matrix-text").fill(unsavedMatrix);

    // Stamp the iframe element in-memory to verify it is never torn down or recreated.
    const stamped = await matrixWin.locator("iframe.app-frame").evaluate((el) => {
      el.__universeFrameToken = "matrix-token-1";
      return el.__universeFrameToken;
    });
    assert.equal(stamped, "matrix-token-1");

    // Toggle Universe open -> list -> close and verify exact same window ID, frame, and unsaved content.
    await openUniverseDialog(page);
    await switchToListMode(page);
    await page.locator("#universe-close").click();
    await assertDialogClosed(dialog);

    const sameWin = page.locator(`.app-window[id="${matrixWinId}"]`);
    assert.equal(await sameWin.count(), 1, "Matrix window ID must remain intact after view toggle");
    const tokenAfterToggle = await sameWin
      .locator("iframe.app-frame")
      .evaluate((el) => el.__universeFrameToken);
    assert.equal(
      tokenAfterToggle,
      "matrix-token-1",
      "Matrix iframe element must remain the exact same instance across view toggles",
    );
    assert.equal(
      await matrixFrame.locator("#matrix-text").inputValue(),
      unsavedMatrix,
      "Matrix unsaved content must survive view toggles",
    );

    // Launch another tool via Universe list and verify Matrix is retained.
    await openUniverseDialog(page);
    await switchToListMode(page);
    const regexAnchor = page.locator('#universe-dialog [data-universe-tool="regex"]:visible').first();
    await regexAnchor.click();
    await assertDialogClosed(dialog);

    const regexWin = page.locator('.app-window[data-app-id="regex"]').first();
    await regexWin.waitFor({ state: "visible" });
    await waitForEmbeddedFrame(page, regexWin);

    assert.equal(await sameWin.count(), 1, "First Matrix window must be retained when launching another tool");
    assert.equal(
      await sameWin.locator("iframe.app-frame").evaluate((el) => el.__universeFrameToken),
      "matrix-token-1",
    );
    assert.equal(
      await matrixFrame.locator("#matrix-text").inputValue(),
      unsavedMatrix,
      "First Matrix window unsaved content must remain intact when launching another tool",
    );

    assert.deepEqual(errors, [], "Unexpected JavaScript errors in Matrix state & multi-window checks");
  } finally {
    await context.close();
  }
}

async function testKeyboardAndFocusReturn(browser, base) {
  const { context, page, errors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    const dialog = await openUniverseDialog(page, { keyboard: true });
    const focusInsideAfterOpen = await page.evaluate(() => {
      const dlg = document.getElementById("universe-dialog");
      return Boolean(dlg && (document.activeElement === dlg || dlg.contains(document.activeElement)));
    });
    assert.equal(focusInsideAfterOpen, true, "Opening #universe-dialog via keyboard must move focus into dialog");

    await switchToListMode(page, { keyboard: true });
    await page.keyboard.press("Tab");
    const focusStillInside = await page.evaluate(() => {
      const dlg = document.getElementById("universe-dialog");
      return Boolean(dlg && dlg.contains(document.activeElement));
    });
    assert.equal(focusStillInside, true, "Tab navigation must stay within #universe-dialog");

    await page.keyboard.press("Escape");
    await assertDialogClosed(dialog);
    const focusReturnedOnEscape = await page.evaluate(
      () => document.activeElement === document.getElementById("universe-open"),
    );
    assert.equal(focusReturnedOnEscape, true, "Escape must return focus to #universe-open");

    await openUniverseDialog(page, { keyboard: true });
    const closeBtn = page.locator("#universe-close");
    await closeBtn.focus();
    await closeBtn.press("Enter");
    await assertDialogClosed(dialog);
    const focusReturnedOnClose = await page.evaluate(
      () => document.activeElement === document.getElementById("universe-open"),
    );
    assert.equal(focusReturnedOnClose, true, "#universe-close must return focus to #universe-open");

    assert.deepEqual(errors, [], "Unexpected JavaScript errors in keyboard & focus return checks");
  } finally {
    await context.close();
  }
}

async function testPhoneTouchOverflow(browser, base) {
  const { context, page, errors } = await openContextPage(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    const dialog = await openUniverseDialog(page, { touch: true });
    await switchToListMode(page, { touch: true });

    const overflow = await page.evaluate(() => {
      const dlg = document.getElementById("universe-dialog");
      const docOverflow = document.documentElement.scrollWidth > window.innerWidth;
      const dlgOverflow = dlg ? dlg.scrollWidth > dlg.clientWidth : true;
      const dlgRect = dlg ? dlg.getBoundingClientRect() : null;
      const exceedsViewport = dlgRect ? dlgRect.right > window.innerWidth + 1 || dlgRect.left < -1 : true;
      return {
        docOverflow,
        dlgOverflow,
        exceedsViewport,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    });
    assert.equal(
      overflow.docOverflow,
      false,
      `Phone 390x844 must not horizontally overflow document (scrollWidth=${overflow.scrollWidth}, innerWidth=${overflow.innerWidth})`,
    );
    assert.equal(overflow.dlgOverflow, false, "#universe-dialog must not horizontally overflow on 390x844");
    assert.equal(overflow.exceedsViewport, false, "#universe-dialog must fit within 390x844 viewport");

    const closeBtn = page.locator("#universe-close");
    await press(closeBtn, true);
    await assertDialogClosed(dialog);

    assert.deepEqual(errors, [], "Unexpected JavaScript errors in phone touch overflow check");
  } finally {
    await context.close();
  }
}

async function testLowCapabilityAutomaticList(browser, base) {
  const { context, page, errors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "connection", {
        value: { saveData: true, effectiveType: "2g" },
        configurable: true,
      });
      const origGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function getContext(type, ...args) {
        if (type === "webgl" || type === "webgl2" || type === "experimental-webgl") {
          return null;
        }
        return origGetContext.call(this, type, ...args);
      };
    });

    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    await openUniverseDialog(page);
    const anchors = await getVisibleUniverseAnchors(page);
    const count = await anchors.count();
    assert.equal(
      count,
      CATALOG.length,
      "Low capability (saveData: true and WebGL blocked) must automatically open #universe-dialog in list mode",
    );

    assert.deepEqual(errors, [], "Unexpected JavaScript errors in low capability check");
  } finally {
    await context.close();
  }
}

async function testReducedMotion(browser, base) {
  const { context, page, errors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    const prefersReduced = await page.evaluate(
      () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    assert.equal(prefersReduced, true);

    await openUniverseDialog(page);
    const continuousAnimations = await page.evaluate(() => {
      const dlg = document.getElementById("universe-dialog");
      if (!dlg) return ["missing #universe-dialog"];
      return document
        .getAnimations({ subtree: true })
        .filter((anim) => {
          const target = anim.effect?.target;
          if (!target || !dlg.contains(target)) return false;
          const timing = anim.effect.getTiming();
          return anim.playState === "running" && timing.iterations === Infinity;
        })
        .map((anim) => anim.animationName || anim.id || "unnamed-infinite-animation");
    });
    assert.deepEqual(
      continuousAnimations,
      [],
      "Reduced motion must not run continuous/infinite animations inside #universe-dialog",
    );

    assert.deepEqual(errors, [], "Unexpected JavaScript errors in reduced motion check");
  } finally {
    await context.close();
  }
}

async function testJsDisabledFallbackLinks(browser, base) {
  const { context, page, errors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
    javaScriptEnabled: false,
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    const matrixFallback = page.locator('#desktop .icon-grid a[href="math/matrix.html"]');
    await matrixFallback.waitFor({ state: "visible" });
    await matrixFallback.click();
    await page.waitForURL(url("math/matrix.html"));
    await page.locator("#matrix-text").waitFor({ state: "visible" });

    assert.deepEqual(errors, [], "Unexpected JavaScript errors in JS-disabled fallback check");
  } finally {
    await context.close();
  }
}

async function testLazyUniverseLoadOnInteraction(browser, base) {
  const { context, page, errors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    const requestedPaths = [];
    page.on("request", (req) => {
      const pathname = new URL(req.url()).pathname;
      if (pathname.endsWith("/apps/universe/universe.js") || pathname.endsWith("/apps/universe/universe.css")) {
        requestedPaths.push(pathname);
      }
    });

    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"), { waitUntil: "load" });
    await page.locator("#desktop").waitFor({ state: "visible" });
    await page.locator("#universe-open").waitFor({ state: "visible" });
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 150)));

    assert.deepEqual(
      requestedPaths,
      [],
      "universe.js and universe.css must not be requested automatically after load before interaction",
    );

    const dialog = await openUniverseDialog(page);
    assert.equal(
      await dialog.evaluate((el) => el.hasAttribute("open")),
      true,
      "First activation of #universe-open must open #universe-dialog",
    );
    assert.equal(
      requestedPaths.filter((p) => p.endsWith("/apps/universe/universe.js")).length,
      1,
      "universe.js must be requested once on first interaction",
    );
    assert.ok(
      requestedPaths.some((p) => p.endsWith("/apps/universe/universe.css")),
      "universe.css must be requested on first interaction",
    );

    await page.keyboard.press("Escape");
    await assertDialogClosed(dialog);

    await openUniverseDialog(page);
    assert.equal(
      requestedPaths.filter((p) => p.endsWith("/apps/universe/universe.js")).length,
      1,
      "Subsequent activation must not re-fetch universe.js",
    );

    assert.deepEqual(errors, [], "Unexpected JavaScript errors in lazy Universe load check");
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();

  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch();
    try {
      const tests = [
        ["desktop default, open/close, Escape", testDesktopDefaultOpenCloseEscape],
        ["list mode, catalog URLs, modified/direct links", testListModeCatalogAndLinks],
        ["launch Matrix via list, unsaved state, toggle views, second tool", testLaunchMatrixPreserveStateAndMultiWindow],
        ["keyboard and focus return", testKeyboardAndFocusReturn],
        ["phone touch 390x844 overflow", testPhoneTouchOverflow],
        ["low capability saveData + WebGL blocked automatic list", testLowCapabilityAutomaticList],
        ["reduced motion no continuous motion", testReducedMotion],
        ["JS disabled fallback links", testJsDisabledFallbackLinks],
        ["lazy universe.js load only on interaction", testLazyUniverseLoadOnInteraction],
      ];

      const failures = [];
      for (const [name, fn] of tests) {
        try {
          await fn(browser, base);
          console.log(`PASS: ${name}`);
        } catch (err) {
          console.error(`FAIL: ${name} -> ${err.message}`);
          failures.push({ name, err });
        }
      }

      if (failures.length > 0) {
        console.error(`\n${failures.length}/${tests.length} Universe regression check(s) failed.`);
        process.exitCode = 1;
      } else {
        console.log(`\nPassed all ${tests.length} Universe checks on ${engine} ${browser.version()}`);
      }
    } finally {
      await browser.close();
    }
  });
}

const isMain =
  process.argv[1] &&
  pathToFileURL(realpathSync(process.argv[1])).href ===
    pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href;
if (isMain) {
  await main();
}
