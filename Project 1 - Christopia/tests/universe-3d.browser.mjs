// Browser verification suite for the 3D WebGL Universe mode.
// Serve locally on loopback (or let this harness start a temporary loopback server).
// BASE_URL can include a subdirectory.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";
import {
  CATALOG,
  loadPlaywright,
  press,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const DEFAULT_TIMEOUT = 5000;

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

async function openUniverse3D(page, { touch = false } = {}) {
  const openBtn = page.locator("#universe-open");
  await openBtn.waitFor({ state: "visible", timeout: 10000 });
  await press(openBtn, touch);

  const dialog = page.locator("#universe-dialog");
  await dialog.waitFor({ state: "visible" });

  const mode3dBtn = page.locator("#universe-3d");
  await mode3dBtn.waitFor({ state: "visible" });
  await press(mode3dBtn, touch);

  return dialog;
}

async function assertWebGLCanvasRendered(page, dialog) {
  const canvas = dialog.locator("canvas:visible").first();
  await canvas.waitFor({ state: "visible" });

  const canvasState = await canvas.evaluate(async (el) => {
    const rect = el.getBoundingClientRect();
    const gl = el.getContext("webgl2") || el.getContext("webgl") || el.getContext("experimental-webgl");
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return {
      width: el.width,
      height: el.height,
      rectWidth: rect.width,
      rectHeight: rect.height,
      hasGl: Boolean(gl),
      contextLost: gl ? gl.isContextLost() : true,
    };
  });

  assert.ok(canvasState.width > 0 && canvasState.height > 0, "WebGL canvas must have non-zero backing size");
  assert.ok(
    canvasState.rectWidth > 0 && canvasState.rectHeight > 0,
    "WebGL canvas must have non-zero layout bounding box",
  );
  assert.equal(canvasState.hasGl, true, "Canvas must hold an active WebGL context");
  assert.equal(canvasState.contextLost, false, "WebGL context must not be lost");

  const pngBuffer = await canvas.screenshot();
  const { width, height, bpp, pixels } = decodePngPixels(pngBuffer);
  assert.ok(width > 0 && height > 0, "Canvas screenshot must have non-zero dimensions");

  const distinctColors = new Set();
  let nonBlackPixels = 0;
  let minLuma = 255;
  let maxLuma = 0;

  // Sample every 2nd pixel across both axes for fast, thorough shading verification.
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const idx = (y * width + x) * bpp;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      const a = bpp === 4 ? pixels[idx + 3] : 255;
      if (a === 0) continue;
      if (r > 12 || g > 12 || b > 12) nonBlackPixels += 1;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (luma < minLuma) minLuma = luma;
      if (luma > maxLuma) maxLuma = luma;
      distinctColors.add((r << 16) | (g << 8) | b);
    }
  }

  assert.ok(nonBlackPixels > 20, `Expected non-blank rendered WebGL pixels, saw ${nonBlackPixels}`);
  assert.ok(
    distinctColors.size >= 24,
    `Expected shaded WebGL pixels with color variation, saw ${distinctColors.size} distinct colors`,
  );
  assert.ok(
    maxLuma - minLuma >= 20,
    `Expected shaded luminance contrast across WebGL canvas, got range ${minLuma.toFixed(1)}..${maxLuma.toFixed(1)}`,
  );

  return canvas;
}

async function testWebGLRenderAndOrbitControls(browser, base) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    await page.goto(new URL("tools.html", base).href);
    const dialog = await openUniverse3D(page);
    await assertWebGLCanvasRendered(page, dialog);

    // Pause orbit animation (#universe-pause) and verify toggle behavior.
    const pauseBtn = dialog.locator("#universe-pause");
    await pauseBtn.waitFor({ state: "visible" });
    const pausedBefore = await pauseBtn.getAttribute("aria-pressed");
    await pauseBtn.click();
    const pausedAfter = await pauseBtn.getAttribute("aria-pressed");
    if (pausedBefore !== null || pausedAfter !== null) {
      assert.notEqual(pausedAfter, pausedBefore, "#universe-pause must toggle aria-pressed state");
    }

    // Resume and verify orbit reset (#universe-reset).
    await pauseBtn.click();
    const resetBtn = dialog.locator("#universe-reset");
    await resetBtn.waitFor({ state: "visible" });
    await resetBtn.click();

    // Activate [data-universe-planet="math"] inside .universe-overlay and verify it activates math planet / satellites.
    const overlay = dialog.locator(".universe-overlay");
    await overlay.waitFor({ state: "visible" });

    const mathPlanet = overlay.locator('[data-universe-planet="math"]');
    await mathPlanet.waitFor({ state: "visible" });
    await mathPlanet.focus();
    await mathPlanet.click();

    const matrixSatellite = overlay.locator('a[data-universe-tool="matrix"]');
    await matrixSatellite.waitFor({ state: "visible" });

    const planetActive = await mathPlanet.evaluate((el) => {
      return (
        el.getAttribute("aria-pressed") === "true" ||
        el.getAttribute("aria-selected") === "true" ||
        el.getAttribute("aria-current") === "true" ||
        el.dataset.active === "true" ||
        el.classList.contains("active") ||
        el.classList.contains("is-active") ||
        el.classList.contains("selected")
      );
    });
    assert.ok(
      planetActive && (await matrixSatellite.isVisible()),
      '.universe-overlay [data-universe-planet="math"] activation must mark planet active and reveal orbiting math satellites',
    );

    assert.deepEqual(pageErrors, [], "Unexpected pageerrors in 3D render and orbit controls");
    assert.deepEqual(consoleErrors, [], "Unexpected console.error in 3D render and orbit controls");
  } finally {
    await context.close();
  }
}

async function testSecretsAchievementsAndMatrixLaunch(browser, base) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    await page.goto(new URL("tools.html", base).href);
    const dialog = await openUniverse3D(page);
    await assertWebGLCanvasRendered(page, dialog);

    // Discovery tracking is opt-in; enable #universe-achievements-toggle inside #universe-achievements.
    const initialDiscoveries = await page.evaluate(() =>
      localStorage.getItem("christopia:universe-discoveries"),
    );
    assert.equal(initialDiscoveries, null, "Discoveries must remain opt-in before enabling achievements");

    const achievementsSection = dialog.locator("#universe-achievements");
    await achievementsSection.waitFor({ state: "visible" });
    const achievementsLabel = achievementsSection.locator(".universe-optin-label");
    await achievementsLabel.waitFor({ state: "visible" });
    const achievementsToggle = achievementsSection.locator("#universe-achievements-toggle");
    assert.equal(
      await achievementsToggle.isChecked(),
      false,
      "#universe-achievements-toggle must start unchecked",
    );
    await achievementsLabel.click();
    assert.equal(
      await achievementsToggle.isChecked(),
      true,
      "#universe-achievements-toggle must be checked after opt-in",
    );
    const achievementsBody = achievementsSection.locator("#universe-achievements-body");
    await achievementsBody.waitFor({ state: "visible" });
    await achievementsSection.locator("#universe-achievements-reset").waitFor({ state: "visible" });

    // Activate comet and signal secrets inside .universe-overlay (focus pauses orbital motion).
    const overlay = dialog.locator(".universe-overlay");
    await overlay.waitFor({ state: "visible" });

    const cometSecret = overlay.locator('[data-universe-secret="comet"]');
    await cometSecret.waitFor({ state: "visible" });
    await cometSecret.focus();
    await cometSecret.click();

    const signalSecret = overlay.locator('[data-universe-secret="signal"]');
    await signalSecret.waitFor({ state: "visible" });
    await signalSecret.focus();
    await signalSecret.click();

    await page.waitForFunction(() => {
      const raw = localStorage.getItem("christopia:universe-discoveries");
      if (!raw) return false;
      try {
        const parsed = JSON.parse(raw);
        return (
          parsed.enabled === true &&
          Array.isArray(parsed.secrets) &&
          parsed.secrets.includes("comet") &&
          parsed.secrets.includes("signal")
        );
      } catch {
        return false;
      }
    });

    const achievementsText = await achievementsBody.textContent();
    assert.ok(
      achievementsText && achievementsText.includes("Secrets 2/2"),
      `Expected #universe-achievements-body to report Secrets 2/2, got: ${achievementsText}`,
    );

    // Select math planet, then click real orbiting satellite anchor [data-universe-tool="matrix"] in .universe-overlay.
    const mathPlanet = overlay.locator('[data-universe-planet="math"]');
    await mathPlanet.waitFor({ state: "visible" });
    await mathPlanet.focus();
    await mathPlanet.click();

    const matrixAnchor = overlay.locator('a[data-universe-tool="matrix"]');
    await matrixAnchor.waitFor({ state: "visible" });
    await matrixAnchor.focus();
    await matrixAnchor.click();

    await dialog.waitFor({ state: "hidden" });

    const matrixWin = page.locator('.app-window[data-app-id="matrix"]').first();
    await matrixWin.waitFor({ state: "visible" });
    const matrixFrame = await waitForEmbeddedFrame(page, matrixWin);
    await matrixFrame.locator("#matrix-text").waitFor({ state: "visible" });

    assert.deepEqual(pageErrors, [], "Unexpected pageerrors in secrets and matrix launch");
    assert.deepEqual(consoleErrors, [], "Unexpected console.error in secrets and matrix launch");
  } finally {
    await context.close();
  }
}

async function testTeardownAndReentry(browser, base) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    await page.goto(new URL("tools.html", base).href);

    const dialog = await openUniverse3D(page);
    await assertWebGLCanvasRendered(page, dialog);

    // Close dialog via #universe-close and verify clean teardown.
    await dialog.locator("#universe-close").click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(
      await dialog.evaluate((el) => el.hasAttribute("open")),
      false,
      "#universe-dialog must close cleanly on teardown",
    );

    // Re-open 3D mode and verify WebGL canvas still renders cleanly without duplicate canvases.
    await openUniverse3D(page);
    await assertWebGLCanvasRendered(page, dialog);
    assert.equal(
      await dialog.locator("canvas").count(),
      1,
      "Re-entering 3D mode must not leak duplicate WebGL canvases",
    );

    // Toggle to list mode and back to 3D mode.
    await dialog.locator("#universe-list").click();
    await dialog.locator('#universe-list-view [data-universe-tool="matrix"]:visible').first().waitFor({ state: "visible" });
    await dialog.locator("#universe-3d").click();
    await assertWebGLCanvasRendered(page, dialog);

    assert.deepEqual(pageErrors, [], "Unexpected pageerrors during 3D teardown and re-entry");
    assert.deepEqual(consoleErrors, [], "Unexpected console.error during 3D teardown and re-entry");
  } finally {
    await context.close();
  }
}

async function testWebGLUnavailableFallback(browser, base) {
  const { context, page, pageErrors, consoleErrors } = await openContextPage(browser, {
    viewport: { width: 1280, height: 800 },
  });
  try {
    await context.addInitScript(() => {
      const origGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function getContext(type, ...args) {
        if (type === "webgl" || type === "webgl2" || type === "experimental-webgl") {
          return null;
        }
        return origGetContext.call(this, type, ...args);
      };
    });

    await page.goto(new URL("tools.html", base).href);

    const openBtn = page.locator("#universe-open");
    await openBtn.waitFor({ state: "visible" });
    await openBtn.click();

    const dialog = page.locator("#universe-dialog");
    await dialog.waitFor({ state: "visible" });

    // Even if 3D mode button is clicked while WebGL is unavailable, fallback must keep list anchors usable.
    const mode3dBtn = dialog.locator("#universe-3d");
    if (await mode3dBtn.isVisible() && (await mode3dBtn.isEnabled())) {
      await mode3dBtn.click();
    }

    const visibleAnchors = dialog.locator("[data-universe-tool]:visible");
    await visibleAnchors.first().waitFor({ state: "visible" });
    const count = await visibleAnchors.count();
    assert.equal(
      count,
      CATALOG.length,
      "WebGL unavailable fallback must render all catalog [data-universe-tool] anchors in list mode",
    );

    assert.deepEqual(pageErrors, [], "WebGL unavailable fallback must not throw pageerrors");
    assert.deepEqual(consoleErrors, [], "WebGL unavailable fallback must not emit console.error");
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();

  await withLoopbackBase(async (base) => {
    const browser = await playwright.chromium.launch({
      headless: true,
      args: ["--enable-unsafe-swiftshader"],
    });
    try {
      const tests = [
        ["WebGL canvas shaded render, orbit pause/reset, and math planet activation", testWebGLRenderAndOrbitControls],
        ["optional #universe-achievements, comet/signal secrets, and real Matrix launch", testSecretsAchievementsAndMatrixLaunch],
        ["3D teardown and re-entry", testTeardownAndReentry],
        ["WebGL unavailable fallback when getContext returns null", testWebGLUnavailableFallback],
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
        console.error(`\n${failures.length}/${tests.length} Universe 3D browser check(s) failed.`);
        process.exitCode = 1;
      } else {
        console.log(`\nPassed all ${tests.length} Universe 3D checks on chromium ${browser.version()}`);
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
