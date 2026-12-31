import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const ENGINES = new Set(["chromium", "firefox", "webkit"]);

/**
 * Load the Playwright module via Node's CJS resolver.
 */
export function loadPlaywright() {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch (err) {
    throw new Error(
      "Playwright is not resolvable. Run `npm install --no-save --package-lock=false playwright` or set NODE_PATH.",
      { cause: err },
    );
  }
}

/**
 * Resolve the Playwright browser engine from PLAYWRIGHT_BROWSER or BROWSER, defaulting to chromium.
 */
export function resolveEngine() {
  const explicit = process.env.PLAYWRIGHT_BROWSER;
  if (explicit) {
    if (!ENGINES.has(explicit)) throw new Error(`Unsupported PLAYWRIGHT_BROWSER: ${explicit}`);
    return explicit;
  }
  const envBrowser = process.env.BROWSER;
  return envBrowser && ENGINES.has(envBrowser) ? envBrowser : "chromium";
}

function getDefaultPlaywrightCacheDir() {
  if (process.platform === "darwin") {
    return join(os.homedir(), "Library", "Caches", "ms-playwright");
  }
  if (process.platform === "win32") {
    return join(process.env.LOCALAPPDATA || join(os.homedir(), "AppData", "Local"), "ms-playwright");
  }
  return join(os.homedir(), ".cache", "ms-playwright");
}

/**
 * Resolve headless Chromium launch options, falling back to cached Playwright binaries when
 * PLAYWRIGHT_BROWSERS_PATH points elsewhere.
 */
export function resolveChromiumLaunchOptions(chromium) {
  const defaultExecutable = chromium.executablePath();
  if (defaultExecutable && existsSync(defaultExecutable)) {
    return { headless: true };
  }

  const cacheDir = getDefaultPlaywrightCacheDir();
  if (
    process.env.PLAYWRIGHT_BROWSERS_PATH &&
    defaultExecutable?.startsWith(process.env.PLAYWRIGHT_BROWSERS_PATH)
  ) {
    const suffix = defaultExecutable
      .slice(process.env.PLAYWRIGHT_BROWSERS_PATH.length)
      .replace(/^[/\\]+/, "");
    const candidate = join(cacheDir, suffix);
    if (existsSync(candidate)) {
      return { headless: true, executablePath: candidate };
    }
  }

  if (existsSync(cacheDir)) {
    const dirs = readdirSync(cacheDir)
      .filter((name) => name.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidates = [
        join(
          cacheDir,
          dir,
          "chrome-mac-arm64",
          "Google Chrome for Testing.app",
          "Contents",
          "MacOS",
          "Google Chrome for Testing",
        ),
        join(
          cacheDir,
          dir,
          "chrome-mac",
          "Google Chrome for Testing.app",
          "Contents",
          "MacOS",
          "Google Chrome for Testing",
        ),
        join(cacheDir, dir, "chrome-linux", "chrome"),
        join(cacheDir, dir, "chrome-win", "chrome.exe"),
      ];
      for (const candidate of candidates) {
        if (existsSync(candidate)) {
          return { headless: true, executablePath: candidate };
        }
      }
    }
  }

  return { headless: true };
}

/**
 * Attach pageerror and console.error listeners to `page`, appending formatted entries into `errors`.
 */
export function attachErrorListeners(page, errors) {
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message || String(err)}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

/**
 * Create a new BrowserContext and Page with error tracking and optional initial navigation.
 */
export async function createTrackedPage(browser, options = {}) {
  const {
    url = null,
    waitUntil: gotoWaitUntil = "domcontentloaded",
    timeoutMs = null,
    errors: externalErrors = null,
    pageErrors: externalPageErrors = null,
    consoleErrors: externalConsoleErrors = null,
    contextOptions = {},
    ...restContextOptions
  } = options;

  const mergedContextOptions = { ...restContextOptions, ...contextOptions };
  const context = await browser.newContext(mergedContextOptions);
  const page = await context.newPage();
  if (timeoutMs) {
    page.setDefaultTimeout(timeoutMs);
  }

  const errors = externalErrors ?? [];
  const pageErrors = externalPageErrors ?? [];
  const consoleErrors = externalConsoleErrors ?? [];

  page.on("pageerror", (err) => {
    const msg = err?.message || String(err);
    pageErrors.push(msg);
    errors.push(`pageerror: ${msg}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      consoleErrors.push(text);
      errors.push(`console.error: ${text}`);
    }
  });

  if (url) {
    const gotoOpts = { waitUntil: gotoWaitUntil };
    if (timeoutMs) gotoOpts.timeout = timeoutMs;
    await page.goto(url, gotoOpts);
  }

  return { context, page, errors, pageErrors, consoleErrors };
}

/**
 * Poll `fn()` until it returns a truthy value or `timeoutMs` expires.
 */
export async function waitUntil(
  fn,
  { timeoutMs = 8000, intervalMs = 100, label = "condition" } = {},
) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      lastValue = await fn();
      if (lastValue) return lastValue;
      lastErr = null;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  const detail = lastErr
    ? `last error: ${lastErr.message}`
    : `last value: ${JSON.stringify(lastValue)}`;
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label} (${detail})`);
}

/**
 * Assert that a Playwright Page or Frame has no horizontal overflow (and optional maxWidth / selector checks).
 */
export async function assertNoHorizontalOverflow(
  target,
  label,
  { maxWidth = undefined, selectors = [] } = {},
) {
  const isPage = typeof target.mainFrame === "function";
  if (!isPage && typeof target.locator === "function") {
    const dims = await target.locator("html").evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    assert.ok(
      dims.scrollWidth <= dims.clientWidth,
      `Horizontal overflow on ${label}: scrollWidth=${dims.scrollWidth} > clientWidth=${dims.clientWidth}`,
    );
    return dims;
  }

  const metrics = await target.evaluate((extraSelectors) => {
    const doc = document.documentElement;
    const selectorResults = extraSelectors.map((sel) => {
      const el = document.querySelector(sel);
      return {
        sel,
        exists: Boolean(el),
        scrollWidth: el ? el.scrollWidth : 0,
        clientWidth: el ? el.clientWidth : 0,
      };
    });
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      innerWidth: window.innerWidth,
      selectorResults,
    };
  }, selectors);

  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  );
  if (maxWidth !== undefined) {
    assert.ok(
      metrics.innerWidth <= maxWidth,
      `Viewport width exceeded ${maxWidth} on ${label}: innerWidth=${metrics.innerWidth}`,
    );
  }
  for (const item of metrics.selectorResults) {
    if (item.exists) {
      assert.ok(
        item.scrollWidth <= item.clientWidth,
        `Horizontal overflow in ${item.sel} (${label}): scrollWidth=${item.scrollWidth} > clientWidth=${item.clientWidth}`,
      );
    }
  }
  return metrics;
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

/**
 * Decode an 8-bit RGB or RGBA PNG buffer into `{ width, height, bpp, pixels }`.
 */
export function decodePngPixels(buffer) {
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
