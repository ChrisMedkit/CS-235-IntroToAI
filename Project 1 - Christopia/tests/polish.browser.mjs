// Mobile/touch polish verification for index, Home, Tools, service pages, and Universe 3D.
// Serve locally on loopback (or let desktop.browser.mjs start a temporary loopback server).
// Run: NODE_PATH=/tmp/christopia-release.GWCukG/node_modules node "tests/polish.browser.mjs"
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  buildStorageState,
  getStartButton,
  loadLegacyFixtures,
  loadPlaywright,
  press,
  resolveEngine,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const TOUCH_VIEWPORTS = [
  { name: "320-touch", width: 320, height: 568 },
  { name: "390-touch", width: 390, height: 844 },
];

const PAGES = [
  {
    name: "index",
    path: "index.html",
    keyControlSelectors: ["a.autorun"],
  },
  {
    name: "home",
    path: "home.html",
    keyControlSelectors: [
      "button.nav-toggle",
      ".taskbar .start-button",
      "#launch a",
      "#services button",
    ],
  },
  {
    name: "tools",
    path: "tools.html",
    keyControlSelectors: [
      "button.nav-toggle",
      "#universe-open",
      ".taskbar .start-button",
      ".desktop-window .icon-grid a",
    ],
  },
  {
    name: "service-arcade",
    path: "arcade.html",
    keyControlSelectors: [
      "button.nav-toggle",
      ".taskbar .start-button",
      ".arcade-skin-btn",
      "#arcade-trophies-btn",
      "#arcade-coin-btn",
      "#arcade-player-name",
      '#arcade-secret-form button[type="submit"]',
    ],
  },
  {
    name: "service-assistant",
    path: "assistant.html",
    keyControlSelectors: [
      "button.nav-toggle",
      ".taskbar .start-button",
      "#toggle-mascot",
      "#ai-connect-btn",
      "#refresh-sources-btn",
      "#chat-send-btn",
      "#chat-input",
    ],
  },
  {
    name: "service-media",
    path: "media.html",
    keyControlSelectors: [
      "button.nav-toggle",
      ".taskbar .start-button",
      "#media-tab-music",
      "#media-tab-tv",
      "#media-tab-gallery",
      "#media-motion-toggle",
    ],
  },
  {
    name: "service-online",
    path: "social/online.html",
    keyControlSelectors: [
      "button.nav-toggle",
      ".taskbar .start-button",
      "#online-connect-btn",
      "#online-reconnect-btn",
      "#tab-friends",
      "#tab-account",
      "#online-server-url",
    ],
  },
];

const MIN_TOUCH_TARGET_PX = 36;

async function waitForStylesLoaded(page) {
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
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

async function assertNoHorizontalOverflow(page, label) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    dims.scrollWidth <= dims.innerWidth,
    `Horizontal overflow on ${label}: scrollWidth=${dims.scrollWidth} > innerWidth=${dims.innerWidth}`,
  );
}

async function assertVisibleKeyboardFocus(page, label) {
  let foundVisibleFocus = null;
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    const state = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) {
        return { active: false };
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return { active: false };
      }
      const cs = getComputedStyle(el);
      const outlineWidth = parseFloat(cs.outlineWidth) || 0;
      const hasOutline = cs.outlineStyle !== "none" && outlineWidth > 0;
      const hasShadow = cs.boxShadow && cs.boxShadow !== "none";
      const childSpan = el.querySelector("span");
      const childBg = childSpan ? getComputedStyle(childSpan).backgroundColor : "";
      const hasChildHighlight = Boolean(childBg && childBg !== "rgba(0, 0, 0, 0)" && childBg !== "transparent");
      const matchesFocusVisible = el.matches(":focus-visible");
      return {
        active: true,
        tag: el.tagName.toLowerCase(),
        id: el.id || "",
        cls: typeof el.className === "string" ? el.className : "",
        matchesFocusVisible,
        hasOutline,
        hasShadow,
        hasChildHighlight,
        outline: `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}`,
        boxShadow: cs.boxShadow,
      };
    });
    if (state.active) {
      assert.ok(
        state.matchesFocusVisible,
        `Focused element <${state.tag}${state.id ? "#" + state.id : ""}> on ${label} did not match :focus-visible`,
      );
      if (state.hasOutline || state.hasShadow || state.hasChildHighlight) {
        foundVisibleFocus = state;
        break;
      }
    }
  }
  assert.ok(
    foundVisibleFocus,
    `No visible keyboard focus indicator (outline, box-shadow, or selection highlight) observed via Tab on ${label}`,
  );
}

async function assertEnlargedKeyControls(page, pageSpec, label) {
  const smallControls = [];
  let checkedCount = 0;

  for (const selector of pageSpec.keyControlSelectors) {
    const loc = page.locator(selector);
    const count = await loc.count();
    for (let i = 0; i < count; i += 1) {
      const item = loc.nth(i);
      if (!(await item.isVisible())) continue;
      const box = await item.boundingBox();
      if (!box) continue;
      checkedCount += 1;
      if (box.width < MIN_TOUCH_TARGET_PX || box.height < MIN_TOUCH_TARGET_PX) {
        const desc = await item.evaluate((el) => {
          const id = el.id ? `#${el.id}` : "";
          const text = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 32);
          return `<${el.tagName.toLowerCase()}${id}> "${text}"`;
        });
        smallControls.push(
          `${selector} (${desc}) ${box.width.toFixed(1)}x${box.height.toFixed(1)}px < ${MIN_TOUCH_TARGET_PX}px`,
        );
      }
      break; // check first visible control per key selector
    }
  }

  assert.ok(checkedCount > 0, `No visible key controls matched on ${label}`);
  assert.equal(
    smallControls.length,
    0,
    `Key controls below ${MIN_TOUCH_TARGET_PX}px touch target on ${label}: ${smallControls.join("; ")}`,
  );
}

async function checkPageAtViewport(browser, base, engine, records, pageSpec, viewport) {
  const label = `${pageSpec.name} @ ${viewport.name}`;
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: true,
    isMobile: engine !== "firefox",
    storageState: buildStorageState(base.origin, records),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message || String(err)));

  try {
    await page.goto(new URL(pageSpec.path, base).href, { waitUntil: "load" });
    await waitForStylesLoaded(page);

    if (pageSpec.name === "tools") {
      // Sanity check desktop.browser.mjs helper works on touch viewport.
      await getStartButton(page).waitFor({ state: "visible" });
    }

    await assertNoHorizontalOverflow(page, label);
    await assertVisibleKeyboardFocus(page, label);
    await assertEnlargedKeyControls(page, pageSpec, label);

    assert.deepEqual(pageErrors, [], `Unexpected pageerrors on ${label}`);
  } finally {
    await context.close();
  }
}

function rectsIntersect(a, b) {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

async function checkUniverse3DPhone(browser, base, viewport) {
  const label = `Universe 3D @ ${viewport.name}`;
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message || String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  try {
    await page.goto(new URL("tools.html", base).href, { waitUntil: "load" });
    await waitForStylesLoaded(page);

    const openBtn = page.locator("#universe-open");
    await openBtn.waitFor({ state: "visible" });
    await press(openBtn, true);

    const dialog = page.locator("#universe-dialog");
    await dialog.waitFor({ state: "visible" });

    const mode3dBtn = page.locator("#universe-3d");
    await mode3dBtn.waitFor({ state: "visible" });
    await press(mode3dBtn, true);

    const canvas = dialog.locator("canvas:visible").first();
    await canvas.waitFor({ state: "visible" });

    const glOk = await canvas.evaluate(async (el) => {
      const gl = el.getContext("webgl2") || el.getContext("webgl") || el.getContext("experimental-webgl");
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return Boolean(gl && !gl.isContextLost() && el.width > 0 && el.height > 0);
    });
    assert.ok(glOk, `${label}: WebGL canvas must be active under Chromium SwiftShader`);

    await assertNoHorizontalOverflow(page, label);

    const controls = dialog.locator(".universe-controls");
    await controls.waitFor({ state: "visible" });
    const controlsBox = await controls.boundingBox();
    assert.ok(controlsBox && controlsBox.width > 0 && controlsBox.height > 0, `${label}: .universe-controls must have layout box`);

    const planets = dialog.locator(".universe-overlay [data-universe-planet]:visible");
    await planets.first().waitFor({ state: "visible" });
    const planetCount = await planets.count();
    assert.ok(planetCount >= 3, `${label}: expected >= 3 visible planet targets, got ${planetCount}`);

    for (let i = 0; i < planetCount; i += 1) {
      const planet = planets.nth(i);
      const id = await planet.getAttribute("data-universe-planet");
      const pBox = await planet.boundingBox();
      assert.ok(pBox, `${label}: planet ${id} missing boundingBox`);
      assert.equal(
        rectsIntersect(controlsBox, pBox),
        false,
        `${label}: .universe-controls (${JSON.stringify(controlsBox)}) obscures planet "${id}" (${JSON.stringify(pBox)})`,
      );

      const badge = planet.locator(".universe-planet-badge");
      if (await badge.isVisible()) {
        const bBox = await badge.boundingBox();
        if (bBox) {
          assert.equal(
            rectsIntersect(controlsBox, bBox),
            false,
            `${label}: .universe-controls obscures planet "${id}" badge (${JSON.stringify(bBox)})`,
          );
        }
      }
    }

    // Verify tapping a planet target succeeds without being obscured by controls.
    const mathPlanet = dialog.locator('.universe-overlay [data-universe-planet="math"]');
    await press(mathPlanet, true);
    await dialog.locator('.universe-overlay a[data-universe-tool="matrix"]').waitFor({ state: "visible" });

    assert.deepEqual(pageErrors, [], `Unexpected pageerrors in ${label}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console.error in ${label}`);
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  const records = loadLegacyFixtures();

  await withLoopbackBase(async (base) => {
    const failures = [];
    let total = 0;

    const browser = await playwright[engine].launch({ headless: true });
    try {
      for (const pageSpec of PAGES) {
        for (const viewport of TOUCH_VIEWPORTS) {
          const name = `${pageSpec.name} @ ${viewport.name} (overflow, focus, key controls)`;
          total += 1;
          try {
            await checkPageAtViewport(browser, base, engine, records, pageSpec, viewport);
            console.log(`PASS: ${name}`);
          } catch (err) {
            console.error(`FAIL: ${name} -> ${err.message}`);
            failures.push({ name, err });
          }
        }
      }
    } finally {
      await browser.close();
    }

    const swiftShaderBrowser = await playwright.chromium.launch({
      headless: true,
      args: ["--enable-unsafe-swiftshader"],
    });
    try {
      for (const viewport of TOUCH_VIEWPORTS) {
        const name = `Universe 3D controls vs planet targets @ ${viewport.name} (Chromium SwiftShader)`;
        total += 1;
        try {
          await checkUniverse3DPhone(swiftShaderBrowser, base, viewport);
          console.log(`PASS: ${name}`);
        } catch (err) {
          console.error(`FAIL: ${name} -> ${err.message}`);
          failures.push({ name, err });
        }
      }
    } finally {
      await swiftShaderBrowser.close();
    }

    if (failures.length > 0) {
      console.error(`\n${failures.length}/${total} polish browser check(s) failed.`);
      process.exitCode = 1;
    } else {
      console.log(`\nPassed all ${total} polish browser checks.`);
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
