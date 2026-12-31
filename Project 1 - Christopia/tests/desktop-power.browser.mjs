// Real browser Playwright verification for Phase AH — Desktop Power Features & Taskbar Customization:
// 1. Quick Launch bar (pin via Desktop Settings, live render on tools.html & home.html, click opens window on tools.html).
// 2. 24-hour clock with live seconds & compact taskbar density (data-astra-taskbar="compact").
// 3. Window arrangement: Cascade, Tile (Grid), Tile Side-by-Side (via Command Palette), Minimize + Restore Minimized.
// 4. Always on Top (pin): computed z-index stays strictly above newly clicked normal windows & persists across reload.
// 5. Named Layouts JSON Export & Import roundtrip preserving pinned state.
// 6. 390px phone viewport 0px horizontal overflow with Quick Launch & dialogs open.
import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  gotoAcceptingUnload,
  loadPlaywright,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";
import {
  assertNoHorizontalOverflow,
  resolveChromiumLaunchOptions,
} from "./helpers/playwright.mjs";

async function launchFolderApp(page, appId, expectedTitle) {
  await page.locator(`.icon-grid a[data-app-id="${appId}"]`).first().click();
  const candidate = page.locator(`.app-window[data-app-id="${appId}"]`).filter({
    has: page.getByRole("heading", { name: expectedTitle, exact: true }),
  });
  await candidate.waitFor({ state: "visible" });
  const winId = await candidate.getAttribute("id");
  const win = winId ? page.locator(`.app-window[id="${winId}"]`) : candidate;
  await waitForEmbeddedFrame(page, win, expectedTitle);
  return win;
}

async function runDesktopPowerJourney(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 860 },
    serviceWorkers: "block",
    acceptDownloads: true,
  });

  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto(new URL("tools.html", base).href, { waitUntil: "domcontentloaded" });
    await page.locator("#workspace-commands").waitFor({ state: "visible" });

    // 1. Configure Quick Launch (matrix, plotter), 24h clock with seconds, and compact taskbar via Desktop Settings.
    await page.keyboard.press("Alt+Shift+P");
    const prefsDialog = page.locator("#astra-dialog-preferences");
    await prefsDialog.waitFor({ state: "visible" });

    await prefsDialog.locator("#astra-pref-clock-format").selectOption("24h");
    await prefsDialog.locator('label[for="astra-pref-clock-seconds"]').click();
    await prefsDialog.locator('label[for="astra-pref-taskbar-compact"]').click();
    await prefsDialog.locator('[data-quick-launch-choice="matrix"]').check();
    await prefsDialog.locator('[data-quick-launch-choice="plotter"]').check();
    await prefsDialog.locator(".astra-dialog-close").click();
    await prefsDialog.waitFor({ state: "hidden" });

    // Verify compact taskbar attribute, Quick Launch links, and 24h clock with live seconds.
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.astraTaskbar),
      "compact",
      "Compact taskbar should set data-astra-taskbar='compact'",
    );

    const qlLinks = page.locator(".taskbar .quick-launch a.quick-launch-btn");
    assert.equal(await qlLinks.count(), 2, "Quick Launch should render 2 pinned links");
    assert.equal(await qlLinks.nth(0).getAttribute("data-app-id"), "matrix");
    assert.equal(await qlLinks.nth(1).getAttribute("data-app-id"), "plotter");

    const clock = page.locator(".taskbar .clock");
    await page.waitForFunction(() => {
      const text = document.querySelector(".taskbar .clock")?.textContent?.trim() ?? "";
      return /^\d{1,2}:\d{2}:\d{2}$/.test(text);
    });
    const firstClockText = (await clock.textContent()).trim();
    assert.match(firstClockText, /^\d{1,2}:\d{2}:\d{2}$/, "Clock should render 24h time with seconds");
    await page.waitForFunction(
      (prev) => (document.querySelector(".taskbar .clock")?.textContent?.trim() ?? "") !== prev,
      firstClockText,
      { timeout: 3500 },
    );

    // Clicking Quick Launch icon on tools.html opens Matrix Lab in a desktop window.
    await page.locator('.taskbar .quick-launch a[data-app-id="matrix"]').click();
    const matrixWin = page.locator('.app-window[data-app-id="matrix"]').first();
    await matrixWin.waitFor({ state: "visible" });
    await waitForEmbeddedFrame(page, matrixWin, "Matrix Lab 1");
    assert.ok(page.url().includes("tools.html"), "Quick Launch on tools.html must open window in-place");

    // 2. Verify Quick Launch bar and compact taskbar propagate to standalone home.html with direct links.
    const homePage = await context.newPage();
    homePage.setDefaultTimeout(15000);
    const homeErrors = [];
    homePage.on("pageerror", (err) => homeErrors.push(err.message));
    await homePage.goto(new URL("home.html", base).href, { waitUntil: "domcontentloaded" });
    const homeQl = homePage.locator(".taskbar .quick-launch a.quick-launch-btn");
    await homeQl.first().waitFor({ state: "visible" });
    assert.equal(await homeQl.count(), 2, "home.html should render both Quick Launch links");
    assert.match(await homeQl.nth(0).getAttribute("href"), /math\/matrix\.html$/);
    assert.match(await homeQl.nth(1).getAttribute("href"), /math\/plotter\.html$/);
    assert.equal(
      await homePage.evaluate(() => document.documentElement.dataset.astraTaskbar),
      "compact",
    );
    assert.deepEqual(homeErrors, [], `home.html pageerror(s): ${homeErrors.join("; ")}`);
    await homePage.close();

    // 3. Open 2 more windows on Workspace 1 (total 3: Matrix Lab 1, Function Plotter 1, LaTeX Scratchpad 1).
    await page.locator('.taskbar .quick-launch a[data-app-id="plotter"]').click();
    const plotterWin = page.locator('.app-window[data-app-id="plotter"]').first();
    await plotterWin.waitFor({ state: "visible" });
    await waitForEmbeddedFrame(page, plotterWin, "Function Plotter 1");

    const latexWin = await launchFolderApp(page, "latex", "LaTeX Scratchpad 1");

    // Cascade windows via workspace bar button.
    await page.locator('[data-workspace-arrange="cascade"]').click();
    const cascadeBoxes = await Promise.all([
      matrixWin.boundingBox(),
      plotterWin.boundingBox(),
      latexWin.boundingBox(),
    ]);
    const xs = cascadeBoxes.map((b) => Math.round(b.x)).sort((a, b) => a - b);
    const ys = cascadeBoxes.map((b) => Math.round(b.y)).sort((a, b) => a - b);
    assert.ok(xs[0] < xs[1] && xs[1] < xs[2], `Cascade x offsets must increase: ${xs}`);
    assert.ok(ys[0] < ys[1] && ys[1] < ys[2], `Cascade y offsets must increase: ${ys}`);

    // Tile (Grid) via workspace bar button.
    await page.locator('[data-workspace-arrange="tile"]').click();
    const gridBoxes = await Promise.all([
      matrixWin.boundingBox(),
      plotterWin.boundingBox(),
      latexWin.boundingBox(),
    ]);
    for (let i = 0; i < gridBoxes.length; i++) {
      for (let j = i + 1; j < gridBoxes.length; j++) {
        const a = gridBoxes[i];
        const b = gridBoxes[j];
        const overlaps =
          a.x < b.x + b.width - 2 &&
          a.x + a.width > b.x + 2 &&
          a.y < b.y + b.height - 2 &&
          a.y + a.height > b.y + 2;
        assert.equal(overlaps, false, `Tiled grid windows ${i} and ${j} must not overlap`);
      }
    }

    // Tile Side-by-Side via Command Palette.
    await page.keyboard.press("Alt+Shift+F");
    const cmdSearch = page.locator(".command-palette input");
    await cmdSearch.waitFor({ state: "visible" });
    await cmdSearch.fill("Side-by-Side");
    await cmdSearch.press("Enter");
    await page.locator(".command-palette").waitFor({ state: "detached" });

    const sideBoxes = await Promise.all([
      matrixWin.boundingBox(),
      plotterWin.boundingBox(),
      latexWin.boundingBox(),
    ]);
    const topDiff =
      Math.max(...sideBoxes.map((b) => b.y)) - Math.min(...sideBoxes.map((b) => b.y));
    assert.ok(topDiff <= 4, `Side-by-side windows should share the same top row (diff=${topDiff})`);
    const sideXs = sideBoxes.map((b) => Math.round(b.x)).sort((a, b) => a - b);
    assert.ok(sideXs[0] < sideXs[1] && sideXs[1] < sideXs[2], `Side-by-side columns must be distinct: ${sideXs}`);

    // Minimize 2 windows and Restore Minimized via workspace bar.
    await plotterWin.locator(".app-minimize").click();
    await latexWin.locator(".app-minimize").click();
    assert.equal(await plotterWin.isVisible(), false);
    assert.equal(await latexWin.isVisible(), false);

    const restoreBtn = page.locator('[data-workspace-arrange="restore"]');
    assert.equal(await restoreBtn.isDisabled(), false, "Restore button must enable when windows are minimized");
    await restoreBtn.click();
    await plotterWin.waitFor({ state: "visible" });
    await latexWin.waitFor({ state: "visible" });
    assert.equal(await restoreBtn.isDisabled(), true, "Restore button disables once no windows are minimized");

    // 4. Always on Top (pin): stays strictly above clicked normal windows and persists across reload.
    await matrixWin.locator(".title-bar").click();
    await matrixWin.locator(".app-menu-btn").click();
    const pinItem = page.locator('.window-menu [role="menuitemcheckbox"]', { hasText: "Always on Top" });
    await pinItem.waitFor({ state: "visible" });
    await pinItem.click();
    assert.equal(await matrixWin.getAttribute("data-pinned"), "true", "Matrix Lab should be pinned");

    // Click normal Plotter window to focus it; pinned Matrix Lab must stay strictly higher in z-order.
    await plotterWin.locator(".title-bar").click();
    const zBeforeReload = await page.evaluate(() => {
      const m = document.querySelector('.app-window[data-app-id="matrix"]');
      const p = document.querySelector('.app-window[data-app-id="plotter"]');
      return {
        matrixZ: Number.parseInt(getComputedStyle(m).zIndex, 10),
        plotterZ: Number.parseInt(getComputedStyle(p).zIndex, 10),
      };
    });
    assert.ok(
      zBeforeReload.matrixZ > zBeforeReload.plotterZ,
      `Pinned z-index (${zBeforeReload.matrixZ}) must exceed clicked normal window (${zBeforeReload.plotterZ})`,
    );

    // 5. Named Layouts Export JSON & Import JSON roundtrip with pinned window.
    await page.locator("#workspace-layouts").click();
    const layoutsDialog = page.locator(".named-layouts");
    await layoutsDialog.waitFor({ state: "visible" });
    await layoutsDialog.getByLabel("Layout name").fill("Power Desk");
    await layoutsDialog.getByRole("button", { name: /^Save layout$/ }).click();
    await layoutsDialog.getByText("Power Desk", { exact: true }).waitFor();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      layoutsDialog.getByRole("button", { name: /^Export JSON$/ }).click(),
    ]);
    assert.equal(download.suggestedFilename(), "christopia-layouts.json");
    const exportPath = await download.path();
    assert.ok(exportPath, "Expected downloaded JSON file path");
    const exportedJson = JSON.parse(readFileSync(exportPath, "utf8"));
    assert.equal(exportedJson.version, 1);
    assert.equal(exportedJson.layouts[0].name, "Power Desk");
    assert.ok(
      exportedJson.layouts[0].windows.some((w) => w.appId === "matrix" && w.pinned === true),
      "Exported layout must preserve pinned: true on Matrix Lab",
    );

    // Delete saved layout, then import it back from the exported JSON file.
    page.once("dialog", (d) => d.accept());
    await layoutsDialog.getByRole("button", { name: /^Delete$/ }).click();
    assert.equal(await page.evaluate(() => localStorage.getItem("christopia:layouts:v1")), "[]");

    await layoutsDialog.locator('input[type="file"]').setInputFiles(exportPath);
    await layoutsDialog.getByText("Power Desk", { exact: true }).waitFor();
    const reimported = await page.evaluate(() => JSON.parse(localStorage.getItem("christopia:layouts:v1")));
    assert.equal(reimported.length, 1);
    assert.ok(reimported[0].windows.some((w) => w.appId === "matrix" && w.pinned === true));
    await layoutsDialog.getByRole("button", { name: /^Close$/ }).click();
    await layoutsDialog.waitFor({ state: "detached" });

    // Wait for session persistence and reload tools.html to confirm pinned window survives reload.
    await page.waitForTimeout(350);
    await gotoAcceptingUnload(page, new URL("tools.html", base).href);

    const restoredMatrix = page.locator('.app-window[data-app-id="matrix"]').first();
    const restoredPlotter = page.locator('.app-window[data-app-id="plotter"]').first();
    await restoredMatrix.waitFor({ state: "visible" });
    await restoredPlotter.waitFor({ state: "visible" });
    assert.equal(
      await restoredMatrix.getAttribute("data-pinned"),
      "true",
      "Pinned state must persist across reload",
    );

    await restoredPlotter.locator(".title-bar").click();
    const zAfterReload = await page.evaluate(() => {
      const m = document.querySelector('.app-window[data-app-id="matrix"]');
      const p = document.querySelector('.app-window[data-app-id="plotter"]');
      return {
        matrixZ: Number.parseInt(getComputedStyle(m).zIndex, 10),
        plotterZ: Number.parseInt(getComputedStyle(p).zIndex, 10),
      };
    });
    assert.ok(
      zAfterReload.matrixZ > zAfterReload.plotterZ,
      `Restored pinned z-index (${zAfterReload.matrixZ}) must stay strictly above clicked normal window (${zAfterReload.plotterZ})`,
    );

    assert.deepEqual(errors, [], `tools.html desktop pageerror(s): ${errors.join("; ")}`);
    await page.close();
  } finally {
    await context.close();
  }
}

async function runPhoneOverflowCheck(browser, base, engine) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: engine !== "firefox",
    serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.addInitScript(() => {
      localStorage.setItem(
        "christopia:controls:v1",
        JSON.stringify({
          version: 1,
          quickLaunchApps: ["matrix", "plotter", "latex", "graphs"],
          clockFormat: "24h",
          clockShowSeconds: true,
          taskbarCompact: true,
        }),
      );
    });

    await page.goto(new URL("tools.html", base).href, { waitUntil: "domcontentloaded" });
    await page.locator(".taskbar .quick-launch a.quick-launch-btn").first().waitFor({ state: "visible" });
    await assertNoHorizontalOverflow(page, "tools.html 390px with Quick Launch & arrange bar");

    // Check Named Layouts dialog at 390px
    await page.locator("#workspace-layouts").tap();
    await page.locator(".named-layouts").waitFor({ state: "visible" });
    await assertNoHorizontalOverflow(page, "tools.html 390px with Named Layouts open");
    await page.locator(".named-layouts").getByRole("button", { name: /^Close$/ }).tap();
    await page.locator(".named-layouts").waitFor({ state: "detached" });

    // Check home.html at 390px with Quick Launch
    await page.goto(new URL("home.html", base).href, { waitUntil: "domcontentloaded" });
    await page.locator(".taskbar .quick-launch a.quick-launch-btn").first().waitFor({ state: "visible" });
    await assertNoHorizontalOverflow(page, "home.html 390px with Quick Launch");

    assert.deepEqual(errors, [], `390px phone pageerror(s): ${errors.join("; ")}`);
    await page.close();
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  await withLoopbackBase(async (base) => {
    const launchOpts =
      engine === "chromium" ? resolveChromiumLaunchOptions(playwright.chromium) : { headless: true };
    const browser = await playwright[engine].launch(launchOpts);
    try {
      await runDesktopPowerJourney(browser, base);
      console.log(`Passed ${engine} ${browser.version()} desktop power features journey`);
      await runPhoneOverflowCheck(browser, base, engine);
      console.log(`Passed ${engine} ${browser.version()} desktop power 390px phone check`);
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
