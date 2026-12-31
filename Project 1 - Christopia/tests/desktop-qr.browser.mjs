// Chromium regression test for Tools Settings (wallpapers, themes, reset, widgets, 390px overflow)
// and Drive (pinned folders, path/type/content filters, visual matrix/table previews).
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  getStartButton,
  getTaskbar,
  loadPlaywright,
  openStartMenu,
  withLoopbackBase,
} from "./desktop.browser.mjs";
import { assertNoHorizontalOverflow } from "./helpers/playwright.mjs";

async function waitForDesktopReady(page) {
  await page.waitForLoadState("load");
  await getTaskbar(page).locator(".start-button").waitFor({ state: "visible" });
  await page.waitForFunction(
    () => document.querySelector(".taskbar .start-button")?.hasAttribute("aria-expanded") ?? false,
  );
  await page.locator("#astra-widgets-open").waitFor({ state: "visible" });
}

async function openTaskbarStartMenu(page) {
  const start = getTaskbar(page).getByRole("button", { name: /^start$/i }).first();
  const menu = page.locator("#start-menu");
  if ((await start.getAttribute("aria-expanded")) !== "true") {
    await start.click();
  }
  await menu.waitFor({ state: "visible" });
  return menu;
}

async function openSettingsDialog(page) {
  const menu = await openTaskbarStartMenu(page);
  const settingsBtn = menu
    .getByRole("button", { name: /settings|preferences/i })
    .or(menu.getByRole("menuitem", { name: /settings|preferences/i }))
    .or(menu.getByRole("link", { name: /settings|preferences/i }))
    .first();
  assert.ok((await settingsBtn.count()) > 0, "Start menu must include Settings / Preferences");
  await settingsBtn.click();

  const dialog = page
    .getByRole("dialog", { name: /settings|preferences/i })
    .or(page.locator(".astra-controls-layer:not([hidden])"))
    .first();
  await dialog.waitFor({ state: "visible", timeout: 5000 });
  return dialog;
}

async function closeSettingsDialog(dialog) {
  const closeBtn = dialog.getByRole("button", { name: /close/i }).first();
  if ((await closeBtn.count()) > 0 && (await closeBtn.isVisible().catch(() => false))) {
    await closeBtn.click();
    await dialog.waitFor({ state: "hidden", timeout: 5000 });
  }
}

async function openDriveDialog(page) {
  const menu = await openStartMenu(page);
  const driveBtn = menu
    .getByRole("button", { name: /^drive/i })
    .or(menu.getByRole("menuitem", { name: /^drive/i }))
    .or(menu.getByRole("link", { name: /^drive/i }))
    .first();
  assert.ok((await driveBtn.count()) > 0, "Start menu must include Local Drive");
  await driveBtn.click();

  const driveUi = page.getByRole("dialog", { name: /drive/i });
  await driveUi.waitFor({ state: "visible", timeout: 5000 });
  return driveUi;
}

async function closeDriveDialog(driveUi) {
  const closeBtn = driveUi.getByRole("button", { name: /close drive/i }).first();
  if ((await closeBtn.count()) > 0 && (await closeBtn.isVisible().catch(() => false))) {
    await closeBtn.click();
    await driveUi.waitFor({ state: "hidden", timeout: 5000 });
  }
}

async function testSettingsAndWidgets(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));

  try {
    const toolsUrl = new URL("tools.html", base).href;
    await page.goto(toolsUrl, { waitUntil: "domcontentloaded" });
    await waitForDesktopReady(page);

    const beforeClickResources = await page.evaluate(() =>
      performance.getEntriesByType("resource").map((entry) => entry.name),
    );
    assert.ok(
      beforeClickResources.some((name) =>
        /\/(?:apps\/desktop\/widgets-launcher|bundles\/pages\/tools)\.js(?:$|\?)/.test(name),
      ),
      "widgets-launcher (or tools bundle) must be loaded on tools.html",
    );
    assert.ok(
      !beforeClickResources.some((name) =>
        /\/(?:apps\/desktop\/widgets|bundles\/chunks\/desktop-widgets)\.js(?:$|\?)/.test(name),
      ),
      "widgets.js must NOT be loaded before clicking #astra-widgets-open on default-off profile",
    );

    const initialAppearance = await page.evaluate(() => ({
      theme: document.documentElement.dataset.astraTheme || "",
      wallpaper: document.documentElement.dataset.astraWallpaper || "",
    }));

    // 1. Open Settings and verify wallpaper & theme choices
    let settings = await openSettingsDialog(page);

    const wallpaperChoices = settings.locator("[data-wallpaper-choice]");
    const wallpaperCount = await wallpaperChoices.count();
    assert.ok(wallpaperCount >= 2, `Expected >=2 [data-wallpaper-choice] controls, got ${wallpaperCount}`);

    let chosenWallpaper = null;
    for (let i = 0; i < wallpaperCount; i++) {
      const candidate = wallpaperChoices.nth(i);
      const val = await candidate.getAttribute("data-wallpaper-choice");
      if (val && val !== initialAppearance.wallpaper) {
        await candidate.click();
        chosenWallpaper = val;
        break;
      }
    }
    assert.ok(chosenWallpaper, "Must find a non-default [data-wallpaper-choice] option");
    await page.waitForFunction(
      (expected) => document.documentElement.dataset.astraWallpaper === expected,
      chosenWallpaper,
    );

    const themeChoices = settings.locator("[data-theme-choice]");
    const themeCount = await themeChoices.count();
    assert.ok(themeCount >= 2, `Expected >=2 [data-theme-choice] controls, got ${themeCount}`);

    let chosenTheme = null;
    for (let i = 0; i < themeCount; i++) {
      const candidate = themeChoices.nth(i);
      const val = await candidate.getAttribute("data-theme-choice");
      if (val && val !== initialAppearance.theme) {
        await candidate.click();
        chosenTheme = val;
        break;
      }
    }
    assert.ok(chosenTheme, "Must find a non-default [data-theme-choice] option");
    await page.waitForFunction(
      (expected) => document.documentElement.dataset.astraTheme === expected,
      chosenTheme,
    );

    await closeSettingsDialog(settings);

    // 2. Open widgets picker (#astra-widgets-open) and enable clock, calendar, timer
    const widgetsOpen = page.locator("#astra-widgets-open");
    await widgetsOpen.waitFor({ state: "visible" });
    await widgetsOpen.click();

    const widgetsPicker = page.locator("#astra-widgets-picker");
    await widgetsPicker.waitFor({ state: "visible" });

    const afterClickResources = await page.evaluate(() =>
      performance.getEntriesByType("resource").map((entry) => entry.name),
    );
    assert.ok(
      afterClickResources.some((name) =>
        /\/(?:apps\/desktop\/widgets|bundles\/chunks\/desktop-widgets)\.js(?:$|\?)/.test(name),
      ),
      "widgets.js must load on first #astra-widgets-open click",
    );

    for (const widgetId of ["clock", "calendar", "timer"]) {
      const checkbox = widgetsPicker.locator(`[data-widget-toggle="${widgetId}"]`);
      if (!(await checkbox.isChecked())) {
        await checkbox.check();
      }
      await page.locator(`[data-widget-id="${widgetId}"]`).first().waitFor({ state: "visible" });
    }

    await widgetsPicker.getByRole("button", { name: /^done$/i }).click();
    await widgetsPicker.waitFor({ state: "hidden" });

    // 3. Verify timer widget behavior (start and tick)
    const timerWidget = page.locator('[data-widget-id="timer"]').first();
    await timerWidget.waitFor({ state: "visible" });
    const timerDisplay = timerWidget.locator(".astra-timer-display");
    const timerBefore = (await timerDisplay.innerText()).trim();
    const startBtn = timerWidget.getByRole("button", { name: /start|play|resume|go/i }).first();
    assert.ok((await startBtn.count()) > 0, "Timer widget must have a Start button");
    await startBtn.click();
    await page.waitForFunction(
      (before) => {
        const el = document.querySelector('[data-widget-id="timer"] .astra-timer-display');
        return Boolean(el && el.textContent && el.textContent.trim() !== before);
      },
      timerBefore,
    );
    const timerAfter = (await timerDisplay.innerText()).trim();
    assert.notEqual(timerAfter, timerBefore, "Timer .astra-timer-display must advance after starting");

    // 4. Reload persistence for theme, wallpaper, and widgets
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForDesktopReady(page);

    const reloadedAppearance = await page.evaluate(() => ({
      theme: document.documentElement.dataset.astraTheme || "",
      wallpaper: document.documentElement.dataset.astraWallpaper || "",
    }));
    assert.equal(reloadedAppearance.theme, chosenTheme, "Selected theme must persist across reload");
    assert.equal(
      reloadedAppearance.wallpaper,
      chosenWallpaper,
      "Selected wallpaper must persist across reload",
    );

    for (const widgetId of ["clock", "calendar", "timer"]) {
      await page.locator(`[data-widget-id="${widgetId}"]`).first().waitFor({ state: "visible" });
    }

    const afterRestoreResources = await page.evaluate(() =>
      performance.getEntriesByType("resource").map((entry) => entry.name),
    );
    assert.ok(
      afterRestoreResources.some((name) =>
        /\/(?:apps\/desktop\/widgets|bundles\/chunks\/desktop-widgets)\.js(?:$|\?)/.test(name),
      ),
      "widgets.js must load eagerly on reload when saved widgets are enabled",
    );

    await widgetsOpen.click();
    await widgetsPicker.waitFor({ state: "visible" });
    await widgetsPicker.getByRole("button", { name: /^done$/i }).click();
    await widgetsPicker.waitFor({ state: "hidden" });

    // 5. Verify no horizontal overflow at 390px width (mobile layout with persisted widgets & appearance)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForDesktopReady(page);
    await assertNoHorizontalOverflow(page, "Desktop with widgets at 390px", { maxWidth: 390 });

    settings = await openSettingsDialog(page);
    await assertNoHorizontalOverflow(page, "Settings dialog open at 390px", { maxWidth: 390 });

    // 6. Verify #astra-reset-appearance restores defaults and persists
    const resetBtn = settings.locator("#astra-reset-appearance");
    await resetBtn.waitFor({ state: "visible" });
    await resetBtn.click();

    await page.waitForFunction(
      (expected) =>
        document.documentElement.dataset.astraTheme === expected.theme &&
        document.documentElement.dataset.astraWallpaper === expected.wallpaper,
      initialAppearance,
    );

    await closeSettingsDialog(settings);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForDesktopReady(page);

    const afterReset = await page.evaluate(() => ({
      theme: document.documentElement.dataset.astraTheme || "",
      wallpaper: document.documentElement.dataset.astraWallpaper || "",
    }));
    assert.deepEqual(afterReset, initialAppearance, "Reset appearance must persist across reload");
    assert.deepEqual(errors, [], `Unexpected pageerror(s): ${errors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testDriveFiltersPinsAndPreviews(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));

  try {
    const toolsUrl = new URL("tools.html", base).href;
    await page.goto(toolsUrl, { waitUntil: "domcontentloaded" });
    await waitForDesktopReady(page);

    const beforeClickResources = await page.evaluate(() =>
      performance.getEntriesByType("resource").map((entry) => entry.name),
    );
    assert.ok(
      beforeClickResources.some((name) =>
        /\/(?:apps\/desktop\/widgets-launcher|bundles\/pages\/tools)\.js(?:$|\?)/.test(name),
      ),
      "widgets-launcher (or tools bundle) must be loaded on tools.html",
    );
    assert.ok(
      !beforeClickResources.some((name) =>
        /\/(?:apps\/desktop\/widgets|bundles\/chunks\/desktop-widgets)\.js(?:$|\?)/.test(name),
      ),
      "widgets.js must NOT be loaded before clicking #astra-widgets-open on default-off profile",
    );

    // 1. Seed typed records and nested folders via core/storage/drive-store.js
    const storeUrl = new URL("core/storage/drive-store.js", base).href;
    const seeded = await page.evaluate(async (moduleUrl) => {
      const { create } = await import(moduleUrl);
      const alpha = await create({ name: "Alpha Folder", parentId: null, record: null });
      const nested = await create({ name: "Nested Matrices", parentId: alpha.id, record: null });
      const beta = await create({ name: "Beta Folder", parentId: null, record: null });

      const matrixItem = await create({
        name: "Eigen Matrix",
        parentId: nested.id,
        record: {
          version: 1,
          type: "matrix",
          data: { text: "11 22\n33 44", op: "rref" },
        },
      });
      const fnItem = await create({
        name: "Wave Function",
        parentId: nested.id,
        record: {
          version: 1,
          type: "function",
          data: { expressions: ["sin(x) + cos(2*x)"], mode: "2d", ranges: [-10, 10, -5, 5] },
        },
      });
      const tableItem = await create({
        name: "Lab Data Table",
        parentId: beta.id,
        record: {
          version: 1,
          type: "table",
          data: {
            rows: [
              [101, 202, 303],
              [404, 505, 606],
            ],
          },
        },
      });
      const noteItem = await create({
        name: "Lab Observation",
        parentId: beta.id,
        record: {
          version: 1,
          type: "note",
          data: { text: "Unique content needle ALPHA_991 in Beta" },
        },
      });

      return {
        alphaId: alpha.id,
        nestedId: nested.id,
        betaId: beta.id,
        matrixId: matrixItem.id,
        fnId: fnItem.id,
        tableId: tableItem.id,
        noteId: noteItem.id,
      };
    }, storeUrl);
    assert.ok(seeded.nestedId && seeded.matrixId && seeded.tableId, "Seeded items must be created");

    // 2. Open Drive and test pinning + reopening a nested folder
    let driveUi = await openDriveDialog(page);
    await driveUi.locator(".drive-list").getByText("Alpha Folder").click();
    await driveUi.getByRole("button", { name: /open folder/i }).click();
    const nestedRow = driveUi.locator(".drive-list").getByText("Nested Matrices");
    await nestedRow.waitFor({ state: "visible" });
    await nestedRow.click();

    const pinBtn = driveUi.getByRole("button", { name: /pin folder/i }).first();
    assert.ok((await pinBtn.count()) > 0, "Drive must provide a Pin folder button");
    await pinBtn.click();

    const pinnedSection = driveUi.locator(".drive-quick-access");
    await pinnedSection.waitFor({ state: "visible" });
    await pinnedSection.getByRole("button", { name: "Nested Matrices" }).waitFor({ state: "visible" });

    await closeDriveDialog(driveUi);
    await page.reload({ waitUntil: "domcontentloaded" });
    await getStartButton(page).waitFor({ state: "visible" });

    driveUi = await openDriveDialog(page);
    const pinnedAfterReload = driveUi.locator(".drive-quick-access");
    await pinnedAfterReload.waitFor({ state: "visible" });
    await pinnedAfterReload.getByRole("button", { name: "Nested Matrices" }).click();
    await driveUi.locator(".drive-list").getByText("Eigen Matrix").waitFor({ state: "visible" });

    // 3. Test path, type, and content filters
    const searchInput = driveUi.locator("#drive-search");
    const scopeFilter = driveUi.locator("#drive-scope-filter");
    const typeFilter = driveUi.locator("#drive-type-filter");

    // Content filter: search by note body text ("ALPHA_991") not present in item name
    await searchInput.fill("ALPHA_991");
    await driveUi.locator(".drive-list").getByText("Lab Observation").waitFor({ state: "visible" });
    assert.equal(
      await driveUi.locator(".drive-list").getByText("Eigen Matrix").count(),
      0,
      "Content filter must exclude non-matching items",
    );
    await searchInput.fill("");

    // Path filter: scope=subtree inside Nested Matrices excludes Beta Folder items,
    // and path search ("Beta Folder") across All Drive matches Beta Folder items only
    await scopeFilter.selectOption("subtree");
    await typeFilter.selectOption("matrix");
    await driveUi.locator(".drive-list").getByText("Eigen Matrix").waitFor({ state: "visible" });
    await typeFilter.selectOption("table");
    assert.equal(
      await driveUi.locator(".drive-list").getByText("Lab Data Table").count(),
      0,
      "Subtree scope filter inside Nested Matrices must exclude Lab Data Table in Beta Folder",
    );
    await scopeFilter.selectOption("all");
    await typeFilter.selectOption("all");

    await searchInput.fill("Beta Folder");
    await driveUi.locator(".drive-list").getByText("Lab Data Table").waitFor({ state: "visible" });
    assert.equal(
      await driveUi.locator(".drive-list").getByText("Eigen Matrix").count(),
      0,
      "Path filter must exclude items outside the filtered path",
    );
    await searchInput.fill("");

    // Type filter
    await typeFilter.selectOption("matrix");
    await driveUi.locator(".drive-list").getByText("Eigen Matrix").waitFor({ state: "visible" });
    assert.equal(
      await driveUi.locator(".drive-list").getByText("Lab Data Table").count(),
      0,
      "Type filter 'matrix' must exclude table items",
    );

    // 4. Test visual matrix preview
    await driveUi.locator(".drive-list").getByText("Eigen Matrix").click();
    const richPreview = driveUi.locator(".drive-rich-preview").first();
    await richPreview.waitFor({ state: "visible" });
    const matrixCells = richPreview.locator("table.drive-preview-matrix-grid td");
    assert.ok(
      (await matrixCells.count()) >= 4,
      "Matrix preview must render visual matrix cells rather than raw text",
    );
    await richPreview.getByText("11").waitFor({ state: "visible" });
    await richPreview.getByText("44").waitFor({ state: "visible" });

    // 5. Test visual table preview
    await typeFilter.selectOption("table");
    await driveUi.locator(".drive-list").getByText("Lab Data Table").click();
    const tablePreview = driveUi.locator(".drive-rich-preview").first();
    await tablePreview.waitFor({ state: "visible" });
    const tableCells = tablePreview.locator("table td");
    assert.ok(
      (await tableCells.count()) >= 6,
      "Table preview must render a visual HTML table with all seeded cells",
    );
    await tablePreview.getByText("101").waitFor({ state: "visible" });
    await tablePreview.getByText("606").waitFor({ state: "visible" });

    await closeDriveDialog(driveUi);
    assert.deepEqual(errors, [], `Unexpected pageerror(s): ${errors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testDriveDoubleClickFirstFolder(browser, base) {
  for (const viewport of [
    { width: 1152, height: 790 },
    { width: 320, height: 790 },
  ]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    try {
      const toolsUrl = new URL("tools.html", base).href;
      await page.goto(toolsUrl, { waitUntil: "domcontentloaded" });
      await waitForDesktopReady(page);

      const storeUrl = new URL("core/storage/drive-store.js", base).href;
      await page.evaluate(async (moduleUrl) => {
        const { create } = await import(moduleUrl);
        const folder = await create({ name: "Single Folder", parentId: null, record: null });
        await create({
          name: "Nested Matrix",
          parentId: folder.id,
          record: {
            version: 1,
            type: "matrix",
            data: { text: "1 2\n3 4", op: "rref" },
          },
        });
      }, storeUrl);

      const driveUi = await openDriveDialog(page);
      const firstRow = driveUi.locator(".drive-list .drive-row-btn").first();
      await firstRow.waitFor({ state: "visible" });
      assert.equal(
        await driveUi.locator('.drive-list .drive-row-btn[aria-current="true"]').count(),
        0,
        `Drive must open with no preselection (${viewport.width}x${viewport.height})`,
      );

      await firstRow.dblclick();
      await driveUi.locator(".drive-list").getByText("Nested Matrix").waitFor({ state: "visible" });

      await closeDriveDialog(driveUi);
      assert.deepEqual(errors, [], `Unexpected pageerror(s): ${errors.join("; ")}`);
    } finally {
      await context.close();
    }
  }
}

async function main() {
  const { chromium } = loadPlaywright();
  await withLoopbackBase(async (base) => {
    const browser = await chromium.launch({ headless: true });
    const failures = [];
    try {
      const suites = [
        ["Tools Settings, widgets, timer, reset & 390px overflow", testSettingsAndWidgets],
        ["Drive pinned folders, path/type/content filters & visual previews", testDriveFiltersPinsAndPreviews],
        ["Drive double-click first unselected folder at desktop & phone viewports", testDriveDoubleClickFirstFolder],
      ];
      for (const [name, fn] of suites) {
        try {
          await fn(browser, base);
          console.log(`[PASS] ${name}`);
        } catch (err) {
          console.error(`[FAIL] ${name}: ${err.message}`);
          failures.push({ name, error: err });
        }
      }
      if (failures.length > 0) {
        process.exitCode = 1;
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
