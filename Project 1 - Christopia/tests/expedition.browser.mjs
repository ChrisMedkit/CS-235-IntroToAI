// Browser verification suite for the Tools Universe Expedition mode.
// Serve locally on loopback (or let this harness start a temporary loopback server).
// BASE_URL can include a subdirectory. PLAYWRIGHT_BROWSER or BROWSER selects the engine.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";
import {
  CATALOG,
  loadPlaywright,
  press,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const DEFAULT_TIMEOUT = 5000;
const WORLDS = ["math", "cs", "social"];
const DISCOVERIES_KEY = "christopia:universe-discoveries";

function trackErrors(page) {
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message || String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  return { pageErrors, consoleErrors };
}

async function openContextPage(browser, options = {}) {
  const context = await browser.newContext({ serviceWorkers: "block", ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(DEFAULT_TIMEOUT);
  const errors = trackErrors(page);
  return { context, page, ...errors };
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngPixels(buffer) {
  const sig = "89504e470d0a1a0a";
  assert.equal(buffer.subarray(0, 8).toString("hex"), sig, "Expected valid PNG signature");

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
  }

  assert.equal(bitDepth, 8, `Unsupported PNG bit depth: ${bitDepth}`);
  assert.ok(colorType === 2 || colorType === 6, `Unsupported PNG colorType: ${colorType}`);
  const bpp = colorType === 6 ? 4 : 3;
  const rowBytes = width * bpp;
  const raw = inflateSync(Buffer.concat(idatChunks));
  const pixels = new Uint8Array(width * height * bpp);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (rowBytes + 1);
    const filter = raw[rowStart];
    const currOffset = y * rowBytes;
    const prevOffset = (y - 1) * rowBytes;

    for (let i = 0; i < rowBytes; i += 1) {
      const x = raw[rowStart + 1 + i];
      const left = i >= bpp ? pixels[currOffset + i - bpp] : 0;
      const up = y > 0 ? pixels[prevOffset + i] : 0;
      const upLeft = y > 0 && i >= bpp ? pixels[prevOffset + i - bpp] : 0;

      let recon = x;
      if (filter === 1) recon = (x + left) & 0xff;
      else if (filter === 2) recon = (x + up) & 0xff;
      else if (filter === 3) recon = (x + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) recon = (x + paethPredictor(left, up, upLeft)) & 0xff;
      else if (filter !== 0) throw new Error(`Unsupported PNG filter: ${filter}`);

      pixels[currOffset + i] = recon;
    }
  }

  return { width, height, bpp, pixels };
}

async function openUniverseList(page, { touch = false, keyboard = false } = {}) {
  const openBtn = page.locator("#universe-open");
  await openBtn.waitFor({ state: "visible", timeout: 10000 });
  if (keyboard) {
    await openBtn.focus();
    await openBtn.press("Enter");
  } else {
    await press(openBtn, touch);
  }

  const dialog = page.locator("#universe-dialog");
  await dialog.waitFor({ state: "visible" });

  const listBtn = page.locator("#universe-list");
  await listBtn.waitFor({ state: "visible" });
  if (keyboard) {
    await listBtn.focus();
    await listBtn.press("Enter");
  } else {
    await press(listBtn, touch);
  }

  return dialog;
}

async function enterExpeditionWorld(page, world, { touch = false, keyboard = false } = {}) {
  const enterBtn = page.locator(`#universe-dialog [data-expedition-enter="${world}"]`).first();
  await enterBtn.waitFor({ state: "visible" });
  if (keyboard) {
    await enterBtn.focus();
    await enterBtn.press("Enter");
  } else {
    await press(enterBtn, touch);
  }

  const host = page.locator("#universe-expedition");
  await host.waitFor({ state: "visible" });
  return host;
}

async function exitExpeditionWorld(page, { touch = false, keyboard = false } = {}) {
  const host = page.locator("#universe-expedition");
  const exitBtn = host.locator("[data-expedition-exit]").first();
  await exitBtn.waitFor({ state: "visible" });
  if (keyboard) {
    await exitBtn.focus();
    await exitBtn.press("Enter");
  } else {
    await press(exitBtn, touch);
  }

  await host.waitFor({ state: "hidden" });
  await page.locator("#universe-dialog").waitFor({ state: "visible" });
}

async function captureExpeditionCanvasRender(host, world) {
  const canvas = host.locator("canvas:visible").first();
  await canvas.waitFor({ state: "visible" });

  const metrics = await canvas.evaluate(async (el) => {
    const rect = el.getBoundingClientRect();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return {
      width: el.width,
      height: el.height,
      rectWidth: rect.width,
      rectHeight: rect.height,
    };
  });

  assert.ok(
    metrics.width > 0 && metrics.height > 0,
    `Expedition (${world}) canvas must have non-zero backing size`,
  );
  assert.ok(
    metrics.rectWidth > 0 && metrics.rectHeight > 0,
    `Expedition (${world}) canvas must have non-zero layout bounding box`,
  );

  const pngBuffer = await canvas.screenshot();
  const decoded = decodePngPixels(pngBuffer);
  assert.ok(decoded.width > 0 && decoded.height > 0, `Expedition (${world}) screenshot must be non-empty`);

  const distinctColors = new Set();
  let nonBlackPixels = 0;
  let minLuma = 255;
  let maxLuma = 0;

  for (let y = 0; y < decoded.height; y += 2) {
    for (let x = 0; x < decoded.width; x += 2) {
      const idx = (y * decoded.width + x) * decoded.bpp;
      const r = decoded.pixels[idx];
      const g = decoded.pixels[idx + 1];
      const b = decoded.pixels[idx + 2];
      const a = decoded.bpp === 4 ? decoded.pixels[idx + 3] : 255;
      if (a === 0) continue;
      if (r > 12 || g > 12 || b > 12) nonBlackPixels += 1;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (luma < minLuma) minLuma = luma;
      if (luma > maxLuma) maxLuma = luma;
      distinctColors.add((r << 16) | (g << 8) | b);
    }
  }

  assert.ok(
    nonBlackPixels > 20,
    `Expedition (${world}) canvas must render non-blank pixels (saw ${nonBlackPixels})`,
  );
  assert.ok(
    distinctColors.size >= 16,
    `Expedition (${world}) canvas must render shaded colors (saw ${distinctColors.size})`,
  );
  assert.ok(
    maxLuma - minLuma >= 15,
    `Expedition (${world}) canvas must have luminance contrast (got ${minLuma.toFixed(1)}..${maxLuma.toFixed(1)})`,
  );

  return decoded;
}

function assertDistinctWorldRenders(rendersByWorld) {
  const pairs = [
    ["math", "cs"],
    ["math", "social"],
    ["cs", "social"],
  ];

  for (const [worldA, worldB] of pairs) {
    const a = rendersByWorld.get(worldA);
    const b = rendersByWorld.get(worldB);
    assert.ok(a && b, `Missing rendered buffers for ${worldA}/${worldB}`);

    const width = Math.min(a.width, b.width);
    const height = Math.min(a.height, b.height);
    let sampled = 0;
    let differing = 0;
    let totalDiff = 0;

    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const idxA = (y * a.width + x) * a.bpp;
        const idxB = (y * b.width + x) * b.bpp;
        const dr = Math.abs(a.pixels[idxA] - b.pixels[idxB]);
        const dg = Math.abs(a.pixels[idxA + 1] - b.pixels[idxB + 1]);
        const db = Math.abs(a.pixels[idxA + 2] - b.pixels[idxB + 2]);
        const diff = dr + dg + db;
        totalDiff += diff;
        if (diff > 18) differing += 1;
        sampled += 1;
      }
    }

    const diffRatio = sampled > 0 ? differing / sampled : 0;
    const meanAbsDiff = sampled > 0 ? totalDiff / (sampled * 3) : 0;
    assert.ok(
      diffRatio > 0.05 || meanAbsDiff > 2.0,
      `Expedition worlds ${worldA} and ${worldB} must render distinct scenes (diffRatio=${diffRatio.toFixed(3)}, meanAbsDiff=${meanAbsDiff.toFixed(2)})`,
    );
  }
}

async function testAllWorldsDistinctRenderAndExit(browser, base) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));
    await openUniverseList(page);

    const rendersByWorld = new Map();

    for (const world of WORLDS) {
      const host = await enterExpeditionWorld(page, world);
      rendersByWorld.set(world, await captureExpeditionCanvasRender(host, world));

      const secretBtn = host.locator("[data-expedition-secret]").first();
      await secretBtn.waitFor({ state: "visible" });

      const links = host.locator("a[data-universe-tool]:visible");
      const linkCount = await links.count();
      const expectedTools = CATALOG.filter((tool) => tool.category === world);
      const seenIds = new Set();

      for (let i = 0; i < linkCount; i += 1) {
        const anchor = links.nth(i);
        const id = await anchor.getAttribute("data-universe-tool");
        const href = await anchor.getAttribute("href");
        assert.ok(id, `Expedition (${world}) tool link #${i} must have data-universe-tool`);
        assert.ok(href, `Expedition (${world}) tool link ${id} must have href`);
        const resolved = new URL(href, page.url()).href;
        const expected = expectedTools.find((tool) => tool.id === id);
        assert.ok(expected, `Expedition (${world}) rendered unexpected tool ${id}`);
        assert.equal(resolved, url(expected.href), `Expedition (${world}) link URL mismatch for ${id}`);
        const res = await page.request.get(resolved);
        assert.equal(res.status(), 200, `Expedition (${world}) tool URL ${resolved} must return HTTP 200`);
        seenIds.add(id);
      }

      assert.deepEqual(
        [...seenIds].sort(),
        expectedTools.map((tool) => tool.id).sort(),
        `Expedition (${world}) must expose real links for all ${world} catalog tools`,
      );

      await exitExpeditionWorld(page);
    }

    assertDistinctWorldRenders(rendersByWorld);

    assert.deepEqual(pageErrors, [], "Unexpected pageerrors in all-worlds render/exit");
    assert.deepEqual(consoleErrors, [], "Unexpected console.error in all-worlds render/exit");
  } finally {
    await context.close();
  }
}

async function testKeyboardNavigationAndExit(browser, base) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    const dialog = await openUniverseList(page, { keyboard: true });
    const host = await enterExpeditionWorld(page, "math", { keyboard: true });

    const focusInDialog = await page.evaluate(() => {
      const dlg = document.getElementById("universe-dialog");
      return Boolean(dlg && (document.activeElement === dlg || dlg.contains(document.activeElement)));
    });
    assert.equal(focusInDialog, true, "Entering expedition via keyboard must keep focus in #universe-dialog");

    await page.keyboard.press("Tab");
    const focusAfterTab = await page.evaluate(() => {
      const dlg = document.getElementById("universe-dialog");
      return Boolean(dlg && dlg.contains(document.activeElement));
    });
    assert.equal(focusAfterTab, true, "Tab inside expedition must stay within #universe-dialog");

    const secretBtn = host.locator("[data-expedition-secret]").first();
    await secretBtn.waitFor({ state: "visible" });
    await secretBtn.focus();
    await secretBtn.press("Enter");

    await exitExpeditionWorld(page, { keyboard: true });

    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    const focusReturned = await page.evaluate(
      () => document.activeElement === document.getElementById("universe-open"),
    );
    assert.equal(focusReturned, true, "Escape after exiting expedition must return focus to #universe-open");

    assert.deepEqual(pageErrors, [], "Unexpected pageerrors in keyboard navigation/exit");
    assert.deepEqual(consoleErrors, [], "Unexpected console.error in keyboard navigation/exit");
  } finally {
    await context.close();
  }
}

async function testPhone390TouchFit(browser, base, engine) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: engine !== "firefox",
  });
  try {
    await page.goto(new URL("tools.html", base).href);
    await openUniverseList(page, { touch: true });
    const host = await enterExpeditionWorld(page, "math", { touch: true });

    await host.locator("canvas:visible").first().waitFor({ state: "visible" });
    await host.locator("[data-expedition-exit]").first().waitFor({ state: "visible" });

    const fit = await page.evaluate(() => {
      const dlg = document.getElementById("universe-dialog");
      const exp = document.getElementById("universe-expedition");
      const canvas = exp?.querySelector("canvas");
      const exitBtn = exp?.querySelector("[data-expedition-exit]");
      const vw = window.innerWidth;
      const within = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.left >= -1 && r.right <= vw + 1;
      };
      return {
        docOverflow: document.documentElement.scrollWidth > vw,
        dlgOverflow: dlg ? dlg.scrollWidth > dlg.clientWidth : true,
        expOverflow: exp ? exp.scrollWidth > exp.clientWidth : true,
        dlgFit: within(dlg),
        expFit: within(exp),
        canvasFit: within(canvas),
        exitFit: within(exitBtn),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: vw,
      };
    });

    assert.equal(
      fit.docOverflow,
      false,
      `Phone 390x844 must not horizontally overflow document (scrollWidth=${fit.scrollWidth}, innerWidth=${fit.innerWidth})`,
    );
    assert.equal(fit.dlgOverflow, false, "#universe-dialog must not horizontally overflow on 390x844");
    assert.equal(fit.expOverflow, false, "#universe-expedition must not horizontally overflow on 390x844");
    assert.equal(fit.dlgFit, true, "#universe-dialog must fit within 390px viewport");
    assert.equal(fit.expFit, true, "#universe-expedition must fit within 390px viewport");
    assert.equal(fit.canvasFit, true, "Expedition canvas must fit within 390px viewport");
    assert.equal(fit.exitFit, true, "Expedition exit control must fit within 390px viewport");

    await exitExpeditionWorld(page, { touch: true });

    assert.deepEqual(pageErrors, [], "Unexpected pageerrors in phone 390 touch fit");
    assert.deepEqual(consoleErrors, [], "Unexpected console.error in phone 390 touch fit");
  } finally {
    await context.close();
  }
}

async function testReducedMotion(browser, base) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  try {
    await page.goto(new URL("tools.html", base).href);
    const prefersReduced = await page.evaluate(
      () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    assert.equal(prefersReduced, true);

    await openUniverseList(page);
    const host = await enterExpeditionWorld(page, "math");
    await captureExpeditionCanvasRender(host, "math");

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
      "Reduced motion must not run continuous/infinite animations inside #universe-dialog / #universe-expedition",
    );

    await exitExpeditionWorld(page);

    assert.deepEqual(pageErrors, [], "Unexpected pageerrors in reduced motion check");
    assert.deepEqual(consoleErrors, [], "Unexpected console.error in reduced motion check");
  } finally {
    await context.close();
  }
}

async function testAchievementOptInPrivacy(browser, base) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    await page.goto(new URL("tools.html", base).href);

    const initialRaw = await page.evaluate((key) => localStorage.getItem(key), DISCOVERIES_KEY);
    assert.equal(initialRaw, null, "Discoveries must remain null before achievement opt-in");

    await openUniverseList(page);

    const toggle = page.locator("#universe-achievements-toggle");
    await toggle.waitFor({ state: "attached" });
    assert.equal(await toggle.isChecked(), false, "#universe-achievements-toggle must start unchecked");

    // Trigger expedition secret while opted out -> must NOT persist anything.
    const hostOptOut = await enterExpeditionWorld(page, "cs");
    const secretOptOut = hostOptOut.locator("[data-expedition-secret]").first();
    await secretOptOut.waitFor({ state: "visible" });
    await secretOptOut.click();
    await exitExpeditionWorld(page);

    const afterOptOutRaw = await page.evaluate((key) => localStorage.getItem(key), DISCOVERIES_KEY);
    assert.equal(
      afterOptOutRaw,
      null,
      "Expedition secret activation while opted out must not write to localStorage",
    );

    // Opt in and trigger expedition secret -> must persist opt-in state.
    const optInLabel = page.locator("#universe-achievements .universe-optin-label");
    await optInLabel.waitFor({ state: "visible" });
    await optInLabel.click();
    assert.equal(await toggle.isChecked(), true, "#universe-achievements-toggle must be checked after opt-in");

    const hostOptIn = await enterExpeditionWorld(page, "cs");
    const secretOptIn = hostOptIn.locator("[data-expedition-secret]").first();
    await secretOptIn.waitFor({ state: "visible" });
    await secretOptIn.click();

    await page.waitForFunction((key) => {
      const raw = localStorage.getItem(key);
      if (!raw) return false;
      try {
        const parsed = JSON.parse(raw);
        return parsed.enabled === true;
      } catch {
        return false;
      }
    }, DISCOVERIES_KEY);

    await exitExpeditionWorld(page);

    assert.deepEqual(pageErrors, [], "Unexpected pageerrors in achievement opt-in privacy");
    assert.deepEqual(consoleErrors, [], "Unexpected console.error in achievement opt-in privacy");
  } finally {
    await context.close();
  }
}

async function testRealToolLaunchAndPreserveMatrixState(browser, base) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    const url = (path) => new URL(path, base).href;
    await page.goto(url("tools.html"));

    // Launch Matrix from desktop and create unsaved state + stamped iframe token.
    await page.locator('.icon-grid a[data-app-id="matrix"]').click();
    const matrixWin = page.locator('.app-window[data-app-id="matrix"]').first();
    await matrixWin.waitFor({ state: "visible" });
    const matrixWinId = await matrixWin.getAttribute("id");
    assert.ok(matrixWinId, "Desktop Matrix window must have an id");

    const matrixFrame = await waitForEmbeddedFrame(page, matrixWin);
    const unsavedMatrix = "9 8\n7 6";
    await matrixFrame.locator("#matrix-text").fill(unsavedMatrix);

    const token = await matrixWin.locator("iframe.app-frame").evaluate((el) => {
      el.__expeditionFrameToken = "matrix-token-1";
      return el.__expeditionFrameToken;
    });
    assert.equal(token, "matrix-token-1");

    // Enter math expedition and verify modified click opens standalone tool URL without hijacking.
    const dialog = await openUniverseList(page);
    const host = await enterExpeditionWorld(page, "math");

    const matrixAnchor = host.locator('a[data-universe-tool="matrix"]:visible').first();
    await matrixAnchor.waitFor({ state: "visible" });
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    const [popup] = await Promise.all([
      context.waitForEvent("page"),
      matrixAnchor.click({ modifiers: [modifier] }),
    ]);
    await popup.waitForLoadState("domcontentloaded");
    assert.equal(popup.url(), url("math/matrix.html"), "Modified click must open standalone tool URL");
    await popup.close();

    // Launch Function Plotter via real [data-universe-tool="plotter"] link inside expedition.
    const plotterAnchor = host.locator('a[data-universe-tool="plotter"]:visible').first();
    await plotterAnchor.waitFor({ state: "visible" });
    await plotterAnchor.click();

    await dialog.waitFor({ state: "hidden" });

    const plotterWin = page.locator('.app-window[data-app-id="plotter"]').first();
    await plotterWin.waitFor({ state: "visible" });
    await waitForEmbeddedFrame(page, plotterWin);

    // Verify existing Matrix window, iframe instance, and unsaved input are preserved.
    const sameMatrixWin = page.locator(`.app-window[id="${matrixWinId}"]`);
    assert.equal(await sameMatrixWin.count(), 1, "Existing Matrix window must be preserved");
    assert.equal(
      await sameMatrixWin.locator("iframe.app-frame").evaluate((el) => el.__expeditionFrameToken),
      "matrix-token-1",
      "Existing Matrix iframe element must not be torn down or recreated",
    );
    assert.equal(
      await matrixFrame.locator("#matrix-text").inputValue(),
      unsavedMatrix,
      "Existing Matrix unsaved content must be preserved after expedition tool launch",
    );

    assert.deepEqual(pageErrors, [], "Unexpected pageerrors in real tool launch / Matrix preservation");
    assert.deepEqual(consoleErrors, [], "Unexpected console.error in real tool launch / Matrix preservation");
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
        ["all worlds (math/cs/social), distinct actual render, links, and exit", testAllWorldsDistinctRenderAndExit],
        ["keyboard navigation, secret, exit, and Escape focus return", testKeyboardNavigationAndExit],
        ["phone 390x844 touch fit and no horizontal overflow", (b, u) => testPhone390TouchFit(b, u, engine)],
        ["reduced motion disables continuous animations", testReducedMotion],
        ["achievement opt-in privacy", testAchievementOptInPrivacy],
        ["real tool launch and preserve existing unsaved Matrix state", testRealToolLaunchAndPreserveMatrixState],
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
        console.error(`\n${failures.length}/${tests.length} Expedition browser check(s) failed.`);
        process.exitCode = 1;
      } else {
        console.log(`\nPassed all ${tests.length} Expedition browser checks on ${engine} ${browser.version()}`);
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
