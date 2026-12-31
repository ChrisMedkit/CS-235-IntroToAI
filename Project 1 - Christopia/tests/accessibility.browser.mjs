// Real Chromium Playwright verification for Phase AG:
// 1. Skip links visible on Tab and focus <main> on home.html, tools.html, arcade.html.
// 2. Start menu keyboard navigation (Enter, ArrowDown/Up/Left/Right, Home/End, Escape focus restore).
// 3. Desktop Settings modal: aria-modal, Tab/Shift+Tab focus trap, wrapped checkboxes visibility,
//    Text Size / Enhanced Focus / Color-Vision Assist / High Contrast persistence & propagation
//    to embedded tool iframe (math/matrix.html) and standalone page (cs/graphs.html).
// 4. Command palette (Alt+Shift+F) Home/End navigation and Escape focus restoration.
// 5. Widgets picker Escape focus restoration and Named Layouts Close focus restoration.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  getStartButton,
  loadPlaywright,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";
import {
  assertNoHorizontalOverflow,
  resolveChromiumLaunchOptions,
} from "./helpers/playwright.mjs";

async function verifySkipLinks(context, base) {
  for (const relPath of ["home.html", "tools.html", "arcade.html"]) {
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto(new URL(relPath, base).href, { waitUntil: "domcontentloaded" });
    await page.keyboard.press("Tab");

    const skipInfo = await page.evaluate(() => {
      const active = document.activeElement;
      if (!active || !active.classList.contains("skip-link")) {
        return { focused: false, tag: active?.tagName ?? null, cls: active?.className ?? null };
      }
      const rect = active.getBoundingClientRect();
      return {
        focused: true,
        width: rect.width,
        height: rect.height,
        top: rect.top,
        left: rect.left,
      };
    });
    assert.equal(skipInfo.focused, true, `${relPath}: first Tab stop must focus .skip-link`);
    assert.ok(
      skipInfo.width > 0 && skipInfo.height > 0 && skipInfo.top >= 0 && skipInfo.left >= 0,
      `${relPath}: focused .skip-link must be visible on screen (${JSON.stringify(skipInfo)})`,
    );

    await page.keyboard.press("Enter");
    const mainFocused = await page.evaluate(() => document.activeElement?.tagName === "MAIN");
    assert.equal(mainFocused, true, `${relPath}: activating .skip-link must focus <main>`);
    assert.deepEqual(errors, [], `${relPath} pageerror(s): ${errors.join("; ")}`);
    await page.close();
  }
}

async function verifyStartMenuKeyboard(page) {
  const startBtn = getStartButton(page);
  await startBtn.waitFor({ state: "visible" });
  await startBtn.focus();
  await page.keyboard.press("Enter");

  const menu = page.locator("#start-menu");
  await menu.waitFor({ state: "visible" });
  assert.equal(await startBtn.getAttribute("aria-expanded"), "true");

  const firstInside = await page.evaluate(() => {
    const m = document.getElementById("start-menu");
    return Boolean(m && m.contains(document.activeElement));
  });
  assert.equal(firstInside, true, "Opening Start menu must move focus inside #start-menu");

  const firstLabel = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");

  // ArrowDown advances through visible items; find a <summary> to exercise ArrowRight/ArrowLeft.
  let foundSummary = false;
  for (let i = 0; i < 10; i += 1) {
    const tag = await page.evaluate(() => document.activeElement?.tagName);
    if (tag === "SUMMARY") {
      foundSummary = true;
      break;
    }
    await page.keyboard.press("ArrowDown");
  }
  assert.equal(foundSummary, true, "ArrowDown must reach a collapsible <summary> inside #start-menu");

  // ArrowRight opens <details>, second ArrowRight focuses first child link inside it.
  await page.keyboard.press("ArrowRight");
  const detailsOpen = await page.evaluate(() => document.activeElement?.parentElement?.open === true);
  assert.equal(detailsOpen, true, "ArrowRight on closed <summary> must open its <details>");

  await page.keyboard.press("ArrowRight");
  const inDetailsChild = await page.evaluate(() => {
    const active = document.activeElement;
    return active?.tagName === "A" && Boolean(active.closest("details")?.open);
  });
  assert.equal(inDetailsChild, true, "ArrowRight on open <summary> must move to first child link");

  // ArrowLeft returns to parent <summary>, second ArrowLeft closes <details>.
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), "SUMMARY");
  await page.keyboard.press("ArrowLeft");
  assert.equal(
    await page.evaluate(() => document.activeElement?.parentElement?.open === false),
    true,
    "ArrowLeft on open <summary> must close its <details>",
  );

  // End jumps to last item, Home jumps back to first item, ArrowUp wraps to last item.
  await page.keyboard.press("End");
  const lastLabel = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
  assert.notEqual(lastLabel, firstLabel, "End must jump to last Start menu item");

  await page.keyboard.press("Home");
  assert.equal(
    await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ""),
    firstLabel,
    "Home must return to first Start menu item",
  );

  await page.keyboard.press("ArrowUp");
  assert.equal(
    await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ""),
    lastLabel,
    "ArrowUp from first item must wrap to last item",
  );

  // Escape closes Start menu and restores focus to .start-button.
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await startBtn.getAttribute("aria-expanded"), "false");
  const restoredStart = await page.evaluate(() =>
    document.activeElement?.classList.contains("start-button"),
  );
  assert.equal(restoredStart, true, "Escape on Start menu must restore focus to .start-button");
}

async function verifySettingsModalAndPropagation(context, page, base) {
  // Open Matrix Lab inside desktop so we can verify iframe preference propagation.
  await page.locator('.icon-grid a[data-app-id="matrix"]').first().click();
  const matrixWin = page.locator('.app-window[data-app-id="matrix"]').first();
  await matrixWin.waitFor({ state: "visible" });
  await waitForEmbeddedFrame(page, matrixWin, "Matrix Lab 1");

  // Open Desktop Preferences via Alt+Shift+P from a known opener.
  const openerBtn = page.locator("#workspace-commands");
  await openerBtn.focus();
  await page.keyboard.press("Alt+Shift+P");

  const dialog = page.locator("#astra-dialog-preferences");
  await dialog.waitFor({ state: "visible" });
  assert.equal(await dialog.getAttribute("role"), "dialog");
  assert.equal(await dialog.getAttribute("aria-modal"), "true");

  // Verify Tab and Shift+Tab focus trap stays inside the modal.
  const trapBounds = await dialog.evaluate((el) => {
    const closeBtn = el.querySelector(".astra-dialog-close");
    closeBtn?.focus();
    return Boolean(closeBtn);
  });
  assert.equal(trapBounds, true);

  await page.keyboard.press("Shift+Tab");
  const wrappedBackward = await page.evaluate(() => {
    const d = document.getElementById("astra-dialog-preferences");
    return Boolean(d && d.contains(document.activeElement) && document.activeElement !== d.querySelector(".astra-dialog-close"));
  });
  assert.equal(wrappedBackward, true, "Shift+Tab from first control must wrap inside Settings modal");

  await page.keyboard.press("Tab");
  const wrappedForward = await page.evaluate(() => {
    const d = document.getElementById("astra-dialog-preferences");
    return Boolean(d && document.activeElement === d.querySelector(".astra-dialog-close"));
  });
  assert.equal(wrappedForward, true, "Tab from last control must wrap to first control in Settings modal");

  // Toggle Text Size (large), Enhanced Focus, Color-Vision Assist, and High Contrast.
  await dialog.locator("#astra-pref-text-size").selectOption("large");
  await dialog.locator('label[for="astra-pref-enhanced-focus"]').click();
  await dialog.locator('label[for="astra-pref-color-assist"]').click();
  await dialog.locator('label[for="astra-pref-contrast"]').click();

  const expectedAttrs = {
    astraTextSize: "large",
    astraFocus: "strong",
    astraColorAssist: "patterns",
    astraContrast: "high",
  };

  const toolsAttrs = await page.evaluate(() => ({
    astraTextSize: document.documentElement.dataset.astraTextSize,
    astraFocus: document.documentElement.dataset.astraFocus,
    astraColorAssist: document.documentElement.dataset.astraColorAssist,
    astraContrast: document.documentElement.dataset.astraContrast,
  }));
  assert.deepEqual(toolsAttrs, expectedAttrs, "tools.html must apply all accessibility data-astra-* attributes");

  const frameAttrs = await matrixWin.evaluate((win) => {
    const ds = win.querySelector("iframe.app-frame")?.contentDocument?.documentElement?.dataset ?? {};
    return {
      astraTextSize: ds.astraTextSize,
      astraFocus: ds.astraFocus,
      astraColorAssist: ds.astraColorAssist,
      astraContrast: ds.astraContrast,
    };
  });
  assert.deepEqual(
    frameAttrs,
    expectedAttrs,
    "Embedded math/matrix.html iframe must receive all accessibility data-astra-* attributes",
  );

  // Close Settings with Escape and verify opener focus restoration.
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  const restoredOpener = await page.evaluate(() => document.activeElement?.id === "workspace-commands");
  assert.equal(restoredOpener, true, "Closing Settings with Escape must restore focus to opener");

  // Verify wrapped checkboxes (label > input[type="checkbox"]) in Widgets picker have non-zero box & opacity 1.
  const widgetsOpen = page.locator("#astra-widgets-open");
  await widgetsOpen.focus();
  await widgetsOpen.click();
  const picker = page.locator("#astra-widgets-picker");
  await picker.waitFor({ state: "visible" });

  const wrappedCheckboxes = await picker.evaluate((el) =>
    [...el.querySelectorAll('label > input[type="checkbox"]')].map((cb) => {
      const rect = cb.getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        opacity: getComputedStyle(cb).opacity,
      };
    }),
  );
  assert.ok(wrappedCheckboxes.length >= 3, "Expected wrapped checkboxes in Widgets picker");
  for (const cb of wrappedCheckboxes) {
    assert.ok(cb.width > 0 && cb.height > 0, `Wrapped checkbox must have non-zero bounding box (${JSON.stringify(cb)})`);
    assert.equal(cb.opacity, "1", `Wrapped checkbox must have opacity === "1" (${JSON.stringify(cb)})`);
  }

  // Toggle a widget checkbox via keyboard and verify focus stays inside picker, then Escape restores #astra-widgets-open.
  const firstToggle = picker.locator('input[data-widget-toggle]').first();
  await firstToggle.focus();
  await page.keyboard.press("Space");
  const focusPreserved = await page.evaluate(() =>
    Boolean(document.activeElement?.matches?.("#astra-widgets-picker input[data-widget-toggle]")),
  );
  assert.equal(focusPreserved, true, "Toggling widget checkbox must preserve focus across picker re-render");

  await page.keyboard.press("Escape");
  await picker.waitFor({ state: "hidden" });
  const restoredWidgetsBtn = await page.evaluate(() => document.activeElement?.id === "astra-widgets-open");
  assert.equal(restoredWidgetsBtn, true, "Widgets picker Escape must restore focus to #astra-widgets-open");

  // Verify standalone page (cs/graphs.html) inherits preferences without layout breakage.
  const graphsPage = await context.newPage();
  graphsPage.setDefaultTimeout(10000);
  const graphErrors = [];
  graphsPage.on("pageerror", (err) => graphErrors.push(err.message));

  await graphsPage.goto(new URL("cs/graphs.html", base).href, { waitUntil: "domcontentloaded" });
  const graphsAttrs = await graphsPage.evaluate(() => ({
    astraTextSize: document.documentElement.dataset.astraTextSize,
    astraFocus: document.documentElement.dataset.astraFocus,
    astraColorAssist: document.documentElement.dataset.astraColorAssist,
    astraContrast: document.documentElement.dataset.astraContrast,
    hasThemeSheet: Boolean(document.head.querySelector('link[data-astra-theme-sheet="true"]')),
  }));
  assert.equal(graphsAttrs.astraTextSize, "large");
  assert.equal(graphsAttrs.astraFocus, "strong");
  assert.equal(graphsAttrs.astraColorAssist, "patterns");
  assert.equal(graphsAttrs.astraContrast, "high");
  assert.equal(graphsAttrs.hasThemeSheet, true, "High contrast on standalone page must lazily inject controls.css");
  await assertNoHorizontalOverflow(graphsPage, "cs/graphs.html with AG accessibility prefs");
  assert.deepEqual(graphErrors, [], `cs/graphs.html pageerror(s): ${graphErrors.join("; ")}`);

  // Clear preferences and verify default load injects 0 extra controls.css sheets.
  await graphsPage.evaluate(() => localStorage.removeItem("christopia:controls:v1"));
  await graphsPage.reload({ waitUntil: "domcontentloaded" });
  const defaultSheetCount = await graphsPage.evaluate(
    () => document.head.querySelectorAll('link[data-astra-theme-sheet="true"]').length,
  );
  assert.equal(defaultSheetCount, 0, "Default standalone page must not inject controls.css");
  await graphsPage.close();
}

async function verifyCommandPaletteAndLayouts(page) {
  // Command palette: Alt+Shift+F, Home/End navigation, Escape restores focus to opener.
  const widgetsBtn = page.locator("#astra-widgets-open");
  await widgetsBtn.focus();
  await page.keyboard.press("Alt+Shift+F");

  const search = page.locator(".command-palette input");
  await search.waitFor({ state: "visible" });

  const count = await page.locator("#command-results > div").count();
  assert.ok(count > 2, "Command palette should show multiple commands");

  await search.press("End");
  assert.equal(
    await search.getAttribute("aria-activedescendant"),
    `command-${count - 1}`,
    "End must select last command",
  );
  await search.press("Home");
  assert.equal(
    await search.getAttribute("aria-activedescendant"),
    "command-0",
    "Home must select first command",
  );

  await search.press("Escape");
  await page.locator(".command-palette").waitFor({ state: "detached" });
  assert.equal(
    await page.evaluate(() => document.activeElement?.id),
    "astra-widgets-open",
    "Escape in command palette must restore focus to opener",
  );

  // Named Layouts: Close restores focus to #workspace-layouts.
  const layoutsBtn = page.locator("#workspace-layouts");
  await layoutsBtn.focus();
  await layoutsBtn.click();
  const layoutsDialog = page.locator(".named-layouts");
  await layoutsDialog.waitFor({ state: "visible" });
  await layoutsDialog.getByRole("button", { name: /^Close$/ }).click();
  await layoutsDialog.waitFor({ state: "detached" });
  assert.equal(
    await page.evaluate(() => document.activeElement?.id),
    "workspace-layouts",
    "Closing Named Layouts must restore focus to #workspace-layouts",
  );
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  await withLoopbackBase(async (base) => {
    const launchOpts = engine === "chromium" ? resolveChromiumLaunchOptions(playwright.chromium) : { headless: true };
    const browser = await playwright[engine].launch(launchOpts);
    try {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 840 },
        serviceWorkers: "block",
      });
      try {
        await verifySkipLinks(context, base);

        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const errors = [];
        page.on("pageerror", (err) => errors.push(err.message));

        await page.goto(new URL("tools.html", base).href, { waitUntil: "domcontentloaded" });
        await page.locator("#workspace-commands").waitFor({ state: "visible" });

        await verifyStartMenuKeyboard(page);
        await verifySettingsModalAndPropagation(context, page, base);
        await verifyCommandPaletteAndLayouts(page);

        assert.deepEqual(errors, [], `tools.html pageerror(s): ${errors.join("; ")}`);
        await page.close();
        console.log(`Passed ${engine} accessibility, keyboard navigation, and customization journey.`);
      } finally {
        await context.close();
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
