// Continuous Release A demonstration walkthrough (Christopia-Roadmap.md):
// Single persistent Chromium profile through:
//   1. Two Matrix Labs + typed data exchange ("Open With" -> Function Plotter) + Save As both documents
//   2. Deleted file staged in Drive Recycle Bin + Private Journal unlocked with synthetic canary + Theme change
//   3. Close browser completely, reopen offline in the same profile
//   4. Restore session, verify theme & two matrices + plotter, verify Journal stays locked & no canary leak
//   5. Recover deleted file from Drive Recycle Bin while offline
//   6. Open original standalone URLs (and verify standalone Journal stays locked)
//   7. Reset layout (leaving saved documents intact) and repeat the Matrix -> Plotter workflow
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CATALOG,
  closeWindow,
  getStartButton,
  gotoAcceptingUnload,
  launchFromStart,
  loadLegacyFixtures,
  loadPlaywright,
  openStartMenu,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const PRIVATE_CANARY = "SYNTHETIC_WALKTHROUGH_CANARY_4821";

async function saveWindowAs(page, win, docName) {
  const fileBtn = win.locator(".app-menubar button", { hasText: /^File$/ });
  await fileBtn.click();
  const saveAsBtn = win.locator('.app-menubar [role="menuitem"]', { hasText: /Save As/i });
  await saveAsBtn.click();

  const dialog = page.locator(".files-dialog").last();
  await dialog.waitFor({ state: "visible", timeout: 5000 });
  const nameInput = dialog.locator('input[type="text"], input:not([type])').first();
  await nameInput.fill(docName);
  await dialog.locator('button[type="submit"]', { hasText: /^Save$/ }).click();
  await dialog.waitFor({ state: "hidden", timeout: 5000 });
}

async function openDriveDialog(page) {
  const menu = await openStartMenu(page);
  const driveBtn = menu
    .getByRole("button", { name: /drive|my files|documents/i })
    .or(menu.getByRole("menuitem", { name: /drive|my files|documents/i }))
    .or(menu.getByRole("link", { name: /drive|my files|documents/i }))
    .first();
  assert.ok((await driveBtn.count()) > 0, "Start menu must include Local Drive");
  await driveBtn.click();
  const driveUi = page.getByRole("dialog", { name: /drive/i });
  await driveUi.waitFor({ state: "visible" });
  return driveUi;
}

async function closeDriveDialog(driveUi) {
  const closeDriveBtn = driveUi.getByRole("button", { name: /close drive/i });
  if ((await closeDriveBtn.count()) > 0 && (await closeDriveBtn.isVisible().catch(() => false))) {
    await closeDriveBtn.click();
  }
}

async function checkCanaryIsolation(page, canary) {
  const hits = await page.evaluate((needle) => {
    const found = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key === "christopia:journal-vault") continue;
      if ((localStorage.getItem(key) || "").includes(needle)) found.push(`localStorage:${key}`);
    }
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if ((sessionStorage.getItem(key) || "").includes(needle)) found.push(`sessionStorage:${key}`);
    }
    if ((document.body.innerText || "").includes(needle)) found.push("desktopDOM");
    return found;
  }, canary);
  assert.deepEqual(hits, [], `Plaintext journal canary leaked to: ${hits.join(", ")}`);
}

async function main() {
  const { chromium } = loadPlaywright();
  const fixtures = loadLegacyFixtures();
  const profileDir = mkdtempSync(join(tmpdir(), "christopia-walkthrough-"));

  const matrixTool = CATALOG.find((t) => t.id === "matrix");
  const plotterTool = CATALOG.find((t) => t.id === "plotter");
  const journalTool = CATALOG.find((t) => t.id === "journal");
  assert.ok(matrixTool && plotterTool && journalTool, "Catalog must include matrix, plotter, and journal");

  const pageErrors = [];
  let chosenTheme = null;

  try {
    await withLoopbackBase(async (base) => {
      const url = (path) => new URL(path, base).href;
      console.log(`Running Release A walkthrough in persistent Chromium profile (${profileDir}) at ${base.href}`);

      // =====================================================================
      // Phase 1: Online session — build workspace, save docs, stage deleted
      // file, unlock journal, change theme, then close browser.
      // =====================================================================
      const context = await chromium.launchPersistentContext(profileDir, {
        viewport: { width: 1440, height: 900 },
      });
      try {
        const page = context.pages()[0] || (await context.newPage());
        page.setDefaultTimeout(15000);
        page.on("pageerror", (err) => pageErrors.push(err.message));

        // 1. Load tools.html, seed legacy fixtures (including locked journal vault), and wait for active SW.
        await page.goto(url("tools.html"), { waitUntil: "domcontentloaded" });
        await page.waitForFunction(
          () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
          { timeout: 15000 },
        );
        await page.evaluate((records) => {
          for (const [key, value] of Object.entries(records)) {
            localStorage.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
          }
        }, fixtures);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForFunction(
          () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
          { timeout: 15000 },
        );

        // 2. Open two Matrix Labs independently.
        const m1 = await launchFromStart(page, matrixTool);
        assert.equal(m1.status, "window");
        const m1Frame = await waitForEmbeddedFrame(page, m1.win);
        await m1Frame.getByLabel("Matrix A").fill("1 2\n2 4\n3 6");

        const m2 = await launchFromStart(page, matrixTool);
        assert.equal(m2.status, "window");
        const m2Frame = await waitForEmbeddedFrame(page, m2.win);
        await m2Frame.getByLabel("Matrix A").fill("9 8\n7 6");

        // 3. Send points from Matrix Lab 1 to Function Plotter via Edit -> Open With...
        await m1.win.locator(".app-menubar").getByRole("button", { name: "Edit" }).click();
        await m1.win.locator(".app-menubar").getByRole("menuitem", { name: /open with/i }).click();
        const openWithDialog = page.getByRole("dialog", { name: /open with/i });
        await openWithDialog.waitFor({ state: "visible" });
        await openWithDialog.getByRole("button", { name: /Function Plotter/i }).first().click();

        const plotWin = page.locator('.app-window[data-app-id="plotter"]').first();
        await plotWin.waitFor({ state: "visible" });
        const plotFrame = await waitForEmbeddedFrame(page, plotWin);
        await plotFrame
          .locator("#plot .scatterlayer path, #plot .scatterlayer .point")
          .first()
          .waitFor({ state: "attached" });
        assert.equal(await m2Frame.getByLabel("Matrix A").inputValue(), "9 8\n7 6");

        // 4. Save both documents (Matrix Lab 1 & Function Plotter, plus Matrix Lab 2) to Drive.
        await saveWindowAs(page, m1.win, "Walkthrough Matrix 1");
        await saveWindowAs(page, m2.win, "Walkthrough Matrix 2");
        await saveWindowAs(page, plotWin, "Walkthrough Plotter");

        // 5. Create a Drive document and move it to Recycle Bin so we can recover it offline.
        const driveUi = await openDriveDialog(page);
        try {
          await driveUi.getByRole("button", { name: "+ Document" }).click();
          await driveUi.getByLabel("Document name").fill("Walkthrough Deleted Note");
          await driveUi.getByRole("button", { name: "Create document" }).click();
          await driveUi.locator(".drive-list").getByText("Walkthrough Deleted Note").waitFor();

          await driveUi.locator(".drive-list").getByText("Walkthrough Deleted Note").click();
          await driveUi.getByRole("button", { name: "Delete", exact: true }).click();
          await driveUi.getByRole("button", { name: "Move to Recycle Bin" }).click();
        } finally {
          await closeDriveDialog(driveUi);
        }

        // 6. Open Private Journal, unlock with fixture password, write canary, and leave window open.
        const jLaunch = await launchFromStart(page, journalTool);
        assert.equal(jLaunch.status, "window");
        const jFrame = await waitForEmbeddedFrame(page, jLaunch.win);
        await jFrame.locator("#unlock-password").fill("fixture-only");
        await jFrame.getByRole("button", { name: "Unlock" }).click();
        await jFrame.locator("#journal-app").waitFor({ state: "visible" });
        await jFrame.getByRole("button", { name: /\+ New page/i }).click();
        await jFrame.getByLabel("Page title").fill("Walkthrough Secret");
        await jFrame.locator("#blocks .block").first().click();
        await page.keyboard.type(PRIVATE_CANARY);
        await checkCanaryIsolation(page, PRIVATE_CANARY);

        // 7. Change theme via Desktop Settings.
        const menu = await openStartMenu(page);
        const settingsBtn = menu
          .getByRole("button", { name: /settings|preferences|themes/i })
          .or(menu.getByRole("menuitem", { name: /settings|preferences|themes/i }))
          .or(menu.getByRole("link", { name: /settings|preferences/i }))
          .first();
        assert.ok((await settingsBtn.count()) > 0, "Start menu must include Settings / Themes");
        await settingsBtn.click();

        const settingsDialog = page
          .getByRole("dialog", { name: /settings|preferences/i })
          .or(page.locator(".window, .app-window").filter({ hasText: /theme|wallpaper/i }))
          .first();
        await settingsDialog.waitFor({ state: "visible" });
        const themeSelect = settingsDialog.locator("#astra-pref-theme").or(settingsDialog.getByLabel(/theme/i)).first();
        const opts = await themeSelect.locator("option").allTextContents();
        assert.ok(opts.length > 1, "Settings must offer multiple themes");
        await themeSelect.selectOption({ index: 1 });
        chosenTheme = await page.evaluate(() => document.documentElement.dataset.astraTheme);
        assert.ok(chosenTheme, "Theme attribute must be set on documentElement");

        const closeSettingsBtn = settingsDialog.getByRole("button", { name: /close/i }).first();
        if ((await closeSettingsBtn.count()) > 0) {
          await closeSettingsBtn.click();
        }

        // Allow debounced session snapshot persistence to settle before closing browser.
        await page.waitForTimeout(400);
        console.log(`  [PASS] Phase 1 (Online): 2 matrices + plotter saved, deleted file staged, journal unlocked, theme=${chosenTheme}`);
      } finally {
        await context.close();
      }

      // =====================================================================
      // Phase 2: Reopen offline in the same Playwright profile.
      // =====================================================================
      const offlineContext = await chromium.launchPersistentContext(profileDir, {
        viewport: { width: 1440, height: 900 },
        offline: true,
      });
      try {
        const page = offlineContext.pages()[0] || (await offlineContext.newPage());
        page.setDefaultTimeout(15000);
        page.on("pageerror", (err) => pageErrors.push(err.message));

        // 8. Reopen tools.html while offline and verify offline status + SW control.
        await page.goto(url("tools.html"), { waitUntil: "domcontentloaded" });
        await getStartButton(page).waitFor({ state: "visible" });
        await page.waitForFunction(() => document.documentElement.dataset.offlineState === "offline", { timeout: 5000 });
        const offlinePill = page.locator(".taskbar .tray .offline-pill");
        await offlinePill.waitFor({ state: "visible", timeout: 5000 });
        assert.equal((await offlinePill.textContent()).trim(), "Offline");

        // 9. Verify theme & restored session (2 matrices, 1 plotter, 1 locked journal).
        const restoredTheme = await page.evaluate(() => document.documentElement.dataset.astraTheme);
        assert.equal(restoredTheme, chosenTheme, "Theme must persist across close and offline reopen");

        await page.waitForFunction(
          () =>
            document.querySelectorAll('.app-window[data-app-id="matrix"]').length === 2 &&
            document.querySelectorAll('.app-window[data-app-id="plotter"]').length === 1 &&
            document.querySelectorAll('.app-window[data-app-id="journal"]').length === 1,
          { timeout: 10000 },
        );

        // Verify Journal stays locked on restore and canary did not leak.
        const restoredJournalWin = page.locator('.app-window[data-app-id="journal"]').first();
        const restoredJFrame = await waitForEmbeddedFrame(page, restoredJournalWin);
        assert.equal(await restoredJFrame.locator("#journal-app").isHidden(), true, "Restored journal must stay locked");
        await restoredJFrame.locator("#unlock-password").waitFor({ state: "visible" });
        await checkCanaryIsolation(page, PRIVATE_CANARY);

        // 10. Recover the deleted file from Drive Recycle Bin while offline.
        const driveUi = await openDriveDialog(page);
        try {
          await driveUi.locator(".drive-list").getByText("Walkthrough Matrix 1").waitFor();
          await driveUi.locator(".drive-list").getByText("Walkthrough Plotter").waitFor();
          await driveUi.getByRole("button", { name: /^Recycle Bin/i }).click();
          await driveUi.locator(".drive-list").getByText("Walkthrough Deleted Note").click();
          await driveUi.getByRole("button", { name: "Restore", exact: true }).click();
          await driveUi.locator(".drive-list").getByText("Walkthrough Deleted Note").waitFor();
        } finally {
          await closeDriveDialog(driveUi);
        }
        console.log("  [PASS] Phase 2 (Offline reopen): session & theme restored, journal locked, deleted file recovered");

        // 11. Open original standalone URLs (offline via SW cache, and verify standalone journal stays locked).
        for (const tool of CATALOG) {
          await gotoAcceptingUnload(page, url(tool.href));
          await page.locator(".site-header").waitFor({ state: "visible" });
          assert.equal(
            await page.evaluate(() => document.documentElement.classList.contains("embedded")),
            false,
            `${tool.href} must load in standalone mode`,
          );
          if (tool.id === "journal") {
            assert.equal(await page.locator("#journal-app").isHidden(), true, "Standalone journal must stay locked");
            await page.locator("#unlock-password").waitFor({ state: "visible" });
          }
        }
        console.log(`  [PASS] Phase 3 (Standalone URLs): all ${CATALOG.length} standalone pages loaded offline & journal stayed locked`);

        // 12. Return to tools.html, Reset layout, verify saved documents remain, and repeat Matrix -> Plotter workflow.
        await gotoAcceptingUnload(page, url("tools.html"));
        await getStartButton(page).waitFor({ state: "visible" });

        const resetMenu = await openStartMenu(page);
        const resetBtn = resetMenu
          .getByRole("button", { name: /reset layout/i })
          .or(page.getByRole("button", { name: /reset layout/i }))
          .first();
        assert.ok((await resetBtn.count()) > 0, "Desktop must include Reset layout control");
        await resetBtn.click();

        // Close existing windows by specific id and verify Drive documents survived Reset layout.
        const openIds = await page
          .locator(".app-window")
          .evaluateAll((els) => els.map((el) => el.getAttribute("id")).filter(Boolean));
        for (const winId of openIds) {
          await closeWindow(page, page.locator(`.app-window[id="${winId}"]`));
        }
        const postResetDrive = await openDriveDialog(page);
        try {
          await postResetDrive.locator(".drive-list").getByText("Walkthrough Matrix 1").waitFor();
          await postResetDrive.locator(".drive-list").getByText("Walkthrough Plotter").waitFor();
          await postResetDrive.locator(".drive-list").getByText("Walkthrough Deleted Note").waitFor();
        } finally {
          await closeDriveDialog(postResetDrive);
        }

        // Repeat the two-matrix -> Plotter workflow after clearing the layout.
        const r1 = await launchFromStart(page, matrixTool);
        assert.equal(r1.status, "window");
        const r1Frame = await waitForEmbeddedFrame(page, r1.win);
        await r1Frame.getByLabel("Matrix A").fill("2 4\n4 8");

        const r2 = await launchFromStart(page, matrixTool);
        assert.equal(r2.status, "window");
        const r2Frame = await waitForEmbeddedFrame(page, r2.win);
        await r2Frame.getByLabel("Matrix A").fill("5 1\n0 3");

        await r1.win.locator(".app-menubar").getByRole("button", { name: "Edit" }).click();
        await r1.win.locator(".app-menubar").getByRole("menuitem", { name: /open with/i }).click();
        const rOpenWith = page.getByRole("dialog", { name: /open with/i });
        await rOpenWith.waitFor({ state: "visible" });
        await rOpenWith.getByRole("button", { name: /Function Plotter/i }).first().click();

        const rPlotWin = page.locator('.app-window[data-app-id="plotter"]').first();
        await rPlotWin.waitFor({ state: "visible" });
        const rPlotFrame = await waitForEmbeddedFrame(page, rPlotWin);
        await rPlotFrame
          .locator("#plot .scatterlayer path, #plot .scatterlayer .point")
          .first()
          .waitFor({ state: "attached" });
        assert.equal(await r2Frame.getByLabel("Matrix A").inputValue(), "5 1\n0 3");

        assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join("; ")}`);
        console.log("  [PASS] Phase 4 (Reset layout & repeat): layout cleared, saved docs intact, workflow repeated cleanly");
      } finally {
        await offlineContext.close();
      }
    });
  } finally {
    rmSync(profileDir, { recursive: true, force: true });
  }
}

await main();
