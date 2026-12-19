// Real Chromium Playwright test for offline Notes Scanner OCR:
// - Fresh isolated browser context
// - Install and activate Service Worker from tools.html
// - Disconnect (context.setOffline(true)) before first-ever scanner open
// - Exercise real Tesseract OCR on a synthetic high-contrast text canvas PNG through the scanner UI
//   in both embedded (Tools desktop window) and standalone (math/scanner.html) modes
// - Verify recognized words and zero external network requests (no OCR mocks)
import assert from "node:assert/strict";
import {
  CATALOG,
  launchFromStart,
  loadPlaywright,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const EXPECTED_LINES = ["HELLO WORLD", "OFFLINE NOTES", "SCANNER TEST"];
const EXPECTED_WORDS = ["hello", "world", "offline", "notes", "scanner", "test"];
const OCR_TIMEOUT_MS = 60000;

function requireScannerTool() {
  const tool = CATALOG.find((entry) => entry.id === "scanner");
  assert.ok(tool, 'Tools catalog missing "scanner" entry');
  return tool;
}

async function createSyntheticNotesPng(page) {
  const dataUrl = await page.evaluate((lines) => {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 360;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "#000000";
    ctx.font = "bold 56px Arial, Helvetica, sans-serif";
    ctx.textBaseline = "top";

    lines.forEach((line, index) => {
      ctx.fillText(line, 64, 52 + index * 96);
    });

    return canvas.toDataURL("image/png");
  }, EXPECTED_LINES);

  const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
  return Buffer.from(base64, "base64");
}

function attachNetworkMonitor(context, baseOrigin) {
  const externalRequests = [];
  const failedRequests = [];

  context.on("request", (request) => {
    const rawUrl = request.url();
    if (rawUrl.startsWith("data:") || rawUrl.startsWith("blob:")) return;
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return;
    }
    if (parsed.origin !== baseOrigin) {
      externalRequests.push(`${request.method()} ${rawUrl}`);
    }
  });

  context.on("requestfailed", (request) => {
    const rawUrl = request.url();
    if (rawUrl.startsWith("data:") || rawUrl.startsWith("blob:")) return;
    const reason = request.failure()?.errorText || "failed";
    failedRequests.push(`${request.method()} ${rawUrl} (${reason})`);
  });

  return { externalRequests, failedRequests };
}

async function runScannerOcrFlow(root, pngBuffer, modeLabel) {
  const fileInput = root.locator("#scan-file");
  const submitBtn = root.locator('#scan-form [type="submit"]');
  const preview = root.locator("#scan-preview");
  const statusEl = root.locator("#scan-status");
  const textEl = root.locator("#scan-text");

  await fileInput.waitFor({ state: "visible", timeout: 10000 });
  await submitBtn.waitFor({ state: "visible", timeout: 10000 });

  // Wait for scanner.js init() to enable the submit button.
  const enableDeadline = Date.now() + 10000;
  while (await submitBtn.isDisabled()) {
    if (Date.now() > enableDeadline) {
      throw new Error(`[${modeLabel}] Scanner submit button stayed disabled`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }

  await fileInput.setInputFiles({
    name: "synthetic-notes.png",
    mimeType: "image/png",
    buffer: pngBuffer,
  });

  await preview.waitFor({ state: "visible", timeout: 5000 });
  await submitBtn.click();

  const deadline = Date.now() + OCR_TIMEOUT_MS;
  let lastStatus = "";
  while (Date.now() < deadline) {
    lastStatus = (await statusEl.textContent())?.trim() || "";
    const currentText = (await textEl.inputValue())?.trim() || "";
    const isBusy = await submitBtn.isDisabled();

    if (
      lastStatus.startsWith("Scan failed:") ||
      lastStatus.startsWith("OCR engine didn't load") ||
      (!isBusy && lastStatus.startsWith("Offline:"))
    ) {
      throw new Error(`[${modeLabel}] Offline OCR failed: ${lastStatus}`);
    }
    if (!isBusy && lastStatus.startsWith("Done (") && currentText.length > 0) {
      const normalized = currentText.toLowerCase();
      const missingWords = EXPECTED_WORDS.filter((word) => !normalized.includes(word));
      assert.equal(
        missingWords.length,
        0,
        `[${modeLabel}] OCR text missing expected words [${missingWords.join(", ")}]. Got: ${JSON.stringify(currentText)}`,
      );
      return { text: currentText, status: lastStatus };
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  throw new Error(
    `[${modeLabel}] Timed out waiting for offline OCR completion (last status: ${JSON.stringify(lastStatus)})`,
  );
}

async function main() {
  const { chromium } = loadPlaywright();
  const scannerTool = requireScannerTool();

  await withLoopbackBase(async (base) => {
    const baseOrigin = base.origin;
    const browser = await chromium.launch({ headless: true });

    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const { externalRequests, failedRequests } = attachNetworkMonitor(context, baseOrigin);
      const pageErrors = [];

      const page = await context.newPage();
      page.on("pageerror", (err) => pageErrors.push(`[tools] ${err.message}`));

      // 1. Install and activate Service Worker from tools.html while online.
      await page.goto(new URL("tools.html", base).href, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(
        () =>
          Boolean(navigator.serviceWorker?.controller) &&
          document.documentElement.dataset.swState === "active",
        { timeout: 20000 },
      );

      const pngBuffer = await createSyntheticNotesPng(page);

      // 2. Disconnect before the first-ever scanner open.
      await context.setOffline(true);

      // 3. Embedded mode: launch Notes Scanner from Tools desktop while offline.
      const launched = await launchFromStart(page, scannerTool);
      assert.equal(
        launched.status,
        "window",
        `Expected Notes Scanner to open in an embedded window, got ${launched.status}: ${launched.reason || ""}`,
      );
      const embeddedFrame = await waitForEmbeddedFrame(page, launched.win);
      const embeddedResult = await runScannerOcrFlow(embeddedFrame, pngBuffer, "embedded");
      console.log(`  [PASS] (embedded) ${embeddedResult.status}`);

      // 4. Standalone mode: open math/scanner.html directly while offline.
      const standalonePage = await context.newPage();
      standalonePage.on("pageerror", (err) => pageErrors.push(`[standalone] ${err.message}`));
      await standalonePage.goto(new URL("math/scanner.html", base).href, {
        waitUntil: "domcontentloaded",
      });
      const standaloneResult = await runScannerOcrFlow(standalonePage, pngBuffer, "standalone");
      console.log(`  [PASS] (standalone) ${standaloneResult.status}`);
      await standalonePage.close();

      assert.equal(
        externalRequests.length,
        0,
        `Expected zero external network requests, saw:\n  ${externalRequests.join("\n  ")}`,
      );
      assert.equal(
        failedRequests.length,
        0,
        `Expected zero failed requests while offline, saw:\n  ${failedRequests.join("\n  ")}`,
      );
      assert.equal(
        pageErrors.length,
        0,
        `Expected zero uncaught page errors, saw:\n  ${pageErrors.join("\n  ")}`,
      );

      console.log("Passed offline Notes Scanner real OCR check (embedded + standalone, zero external network).");
      await context.close();
    } finally {
      await browser.close();
    }
  });
}

await main();
