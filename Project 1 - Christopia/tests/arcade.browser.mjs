// Real Chromium browser smoke regression for Christopia Arcade:
// - Launch Arcade via Home Media bay (home.html -> embedded arcade.html window) & single-instance
// - Unlock hidden cabinets (starlight & courier) via #arcade-secret-code Enter
// - Launch all 9 cabinets, verify game stage content, and exercise actions in each
// - Save / Load / Return to lobby, and verify reload persistence
// - Reduced motion and 390px touch viewport fit (no horizontal overflow)
// - Zero uncaught pageerror or console.error events
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  loadPlaywright,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const ALL_GAME_IDS = [
  "orbit",
  "life",
  "rpg",
  "dungeon",
  "math",
  "code",
  "draw",
  "secret",
  "bonus",
];

function attachErrorListeners(page, errors) {
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
}

async function exerciseGameStage(frame, gameId) {
  const stageRoot = frame.locator("#arcade-game-root");
  await stageRoot.waitFor({ state: "visible" });
  assert.equal(
    await stageRoot.locator(".arcade-stage-fallback").count(),
    0,
    `Cabinet "${gameId}" rendered fallback instead of game stage`,
  );

  switch (gameId) {
    case "orbit": {
      const shell = stageRoot.locator('.sim-shell[data-sim="orbit"]');
      await shell.waitFor({ state: "visible" });
      await shell.locator("canvas.sim-canvas").waitFor({ state: "visible" });
      await shell.getByRole("button", { name: "Step" }).click();
      await shell.locator(".sim-toolbar button.sim-btn--primary").click();
      break;
    }
    case "life": {
      const shell = stageRoot.locator('.sim-shell[data-sim="life"]');
      await shell.waitFor({ state: "visible" });
      await shell.locator("canvas.sim-canvas").waitFor({ state: "visible" });
      await shell.getByRole("button", { name: "Step" }).click();
      await shell.getByRole("button", { name: "Rot 90" }).click();
      break;
    }
    case "rpg":
    case "dungeon": {
      const shell = stageRoot.locator(".adv-shell");
      await shell.waitFor({ state: "visible" });
      await shell.locator("canvas").waitFor({ state: "visible" });
      const moveBtn = shell.getByRole("button", {
        name: gameId === "rpg" ? "Move Right" : "Move Up",
      });
      await moveBtn.click();
      await shell.getByRole("button", { name: "Wait" }).click();
      const statusText = await shell.locator(".adv-status").textContent();
      assert.ok((statusText || "").trim().length > 0, `${gameId} status should be non-empty`);
      break;
    }
    case "math": {
      const root = stageRoot.locator(".apz-root");
      await root.waitFor({ state: "visible" });
      await root.locator(".apz-math-input").waitFor({ state: "visible" });
      await root.locator('button[data-act="hint"]').click();
      await root.locator(".apz-math-input").fill("42");
      await root.locator('form[data-act="math-form"] button[type="submit"]').click();
      break;
    }
    case "code": {
      const root = stageRoot.locator(".apz-root");
      await root.waitFor({ state: "visible" });
      await root.locator(".apz-code-grid").waitFor({ state: "visible" });
      await root.locator('.apz-code-chip[data-insert="MOVE"]').click();
      await root.locator('button[data-act="run"]').click();
      break;
    }
    case "draw": {
      const sw = stageRoot.locator("[data-color]").first();
      await sw.waitFor({ state: "visible" });
      const cell = stageRoot.locator('[role="grid"] [role="gridcell"], .ad-cell').first();
      await cell.waitFor({ state: "visible" });
      await cell.click();
      await stageRoot.getByRole("button", { name: "Undo" }).click();
      break;
    }
    case "secret": {
      const root = stageRoot.locator(".apz-root");
      await root.waitFor({ state: "visible" });
      await root.locator(".apz-constellation-grid").waitFor({ state: "visible" });
      await root.locator('.apz-star-btn[data-star-x="2"][data-star-y="2"]').click();
      await root.locator('button[data-act="local-hint"]').click();
      break;
    }
    case "bonus": {
      const root = stageRoot.locator(".apz-root");
      await root.waitFor({ state: "visible" });
      const adj = root.locator(".apz-sector-cell.is-adjacent").first();
      await adj.waitFor({ state: "visible" });
      await adj.click();
      break;
    }
    default:
      throw new Error(`Unhandled gameId: ${gameId}`);
  }
}

async function testHomeMediaBayAllCabinetsAndPersistence(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  attachErrorListeners(page, errors);

  try {
    await page.goto(new URL("home.html", base).href, { waitUntil: "domcontentloaded" });

    // Open Arcade via Home Media bay
    const mediaUnit = page.locator('[data-service-id="media"]');
    await mediaUnit.waitFor({ state: "visible" });
    const openArcadeBtn = mediaUnit.getByRole("button", { name: "Open Arcade" });
    await openArcadeBtn.click();

    const win = page.locator('#desktop .app-window[data-service-id="arcade"]');
    await win.waitFor({ state: "visible" });
    const frame = await waitForEmbeddedFrame(page, win, "Arcade");

    // Single-instance: button switches to Focus Arcade and clicking it must reuse the existing window
    const focusArcadeBtn = mediaUnit.getByRole("button", { name: "Focus Arcade" });
    await focusArcadeBtn.click();
    assert.equal(
      await page.locator('#desktop .app-window[data-service-id="arcade"]').count(),
      1,
      "Arcade window must enforce single-instance",
    );
    await win.waitFor({ state: "visible" });

    // Verify initial 7 visible cabinets
    await frame.locator("#arcade-cabinet-grid .arcade-cabinet").first().waitFor({ state: "visible" });
    assert.equal(
      await frame.locator("#arcade-cabinet-grid .arcade-cabinet").count(),
      7,
      "Lobby should initially show 7 cabinets",
    );

    // Unlock starlight (secret) and courier (bonus) via #arcade-secret-code + Enter
    const secretInput = frame.locator("#arcade-secret-code");
    await secretInput.fill("starlight");
    await secretInput.press("Enter");
    await frame.locator('.arcade-cabinet[data-game-id="secret"]').waitFor({ state: "visible" });

    await secretInput.fill("courier");
    await secretInput.press("Enter");
    await frame.locator('.arcade-cabinet[data-game-id="bonus"]').waitFor({ state: "visible" });

    assert.equal(
      await frame.locator("#arcade-cabinet-grid .arcade-cabinet").count(),
      9,
      "All 9 cabinets should be visible after unlocking starlight and courier",
    );

    // Launch all 9 cabinets, verify stage content, exercise actions, and return to lobby
    for (const gameId of ALL_GAME_IDS) {
      const card = frame.locator(`.arcade-cabinet[data-game-id="${gameId}"]`);
      await card.waitFor({ state: "visible" });
      await card.locator(".cabinet-launch-btn").click();

      await frame.locator("#arcade-stage-view").waitFor({ state: "visible" });
      assert.equal(await frame.locator("#arcade-lobby-view").isHidden(), true);

      await exerciseGameStage(frame, gameId);

      await frame.locator("#arcade-back-btn").click();
      await frame.locator("#arcade-lobby-view").waitFor({ state: "visible" });
    }

    // Save / Load / Return and reload persistence
    await frame.locator("#arcade-player-name").fill("AceTester");
    await frame.locator('.arcade-skin-btn[data-skin-choice="amber"]').click();
    assert.equal(await frame.locator("#arcade-app").getAttribute("data-skin"), "amber");

    // Launch math, trigger a hint, save, return to lobby
    await frame.locator('.arcade-cabinet[data-game-id="math"] .cabinet-launch-btn').click();
    await frame.locator("#arcade-stage-view").waitFor({ state: "visible" });
    await frame.locator('#arcade-game-root button[data-act="hint"]').click();
    await frame.locator("#arcade-save-btn").click();
    const saveStatus = await frame.locator("#arcade-status-save").textContent();
    assert.ok(saveStatus?.includes("Saved"), `Expected Saved status, got: ${saveStatus}`);

    // Return to lobby -> math cabinet should show Saved / Resume
    await frame.locator("#arcade-back-btn").click();
    const mathCard = frame.locator('.arcade-cabinet[data-game-id="math"]');
    assert.equal(await mathCard.locator(".cabinet-save-badge").textContent(), "Saved");
    assert.equal(await mathCard.locator(".cabinet-launch-btn").textContent(), "Resume");

    // Resume and test explicit Load button
    await mathCard.locator(".cabinet-launch-btn").click();
    await frame.locator("#arcade-stage-view").waitFor({ state: "visible" });
    await frame.locator("#arcade-load-btn").click();
    const loadStatus = await frame.locator("#arcade-status-save").textContent();
    assert.ok(loadStatus?.includes("Loaded"), `Expected Loaded status, got: ${loadStatus}`);
    const hudText = await frame.locator("#arcade-game-root .apz-hud").textContent();
    assert.ok(hudText?.includes("1/"), `Expected saved hint state (1/) after Load, got: ${hudText}`);

    // Reload page and re-open Arcade -> profile, skin, and saved cabinet must persist
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator('[data-service-id="media"]').getByRole("button", { name: "Open Arcade" }).click();
    const winReloaded = page.locator('#desktop .app-window[data-service-id="arcade"]');
    await winReloaded.waitFor({ state: "visible" });
    const frameReloaded = await waitForEmbeddedFrame(page, winReloaded, "Arcade");

    assert.equal(await frameReloaded.locator("#arcade-player-name").inputValue(), "AceTester");
    assert.equal(await frameReloaded.locator("#arcade-app").getAttribute("data-skin"), "amber");
    const mathReloaded = frameReloaded.locator('.arcade-cabinet[data-game-id="math"]');
    assert.equal(await mathReloaded.locator(".cabinet-save-badge").textContent(), "Saved");
    assert.equal(await mathReloaded.locator(".cabinet-launch-btn").textContent(), "Resume");

    assert.deepEqual(errors, [], `Unexpected errors in Home/Arcade test: ${errors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testReducedMotionAnd390pxTouch(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  attachErrorListeners(page, errors);

  async function assertNoHorizontalOverflow(label, target = page) {
    const dims = await target.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: document.documentElement.clientWidth,
    }));
    assert.ok(
      dims.scrollWidth <= dims.innerWidth,
      `390px overflow on ${label}: scrollWidth=${dims.scrollWidth} > clientWidth=${dims.innerWidth}`,
    );
  }

  try {
    // Standalone Arcade with reduced motion + 390px touch
    await page.goto(new URL("arcade.html", base).href, { waitUntil: "domcontentloaded" });
    const reducedMatches = await page.evaluate(
      () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    assert.equal(reducedMatches, true, "prefers-reduced-motion: reduce should be active");

    await page.locator("#arcade-cabinet-grid .arcade-cabinet").first().waitFor({ state: "visible" });
    await assertNoHorizontalOverflow("arcade.html (lobby)");

    // Touch unlock secret cabinet & launch
    const secretInput = page.locator("#arcade-secret-code");
    await secretInput.tap();
    await secretInput.fill("starlight");
    await secretInput.press("Enter");
    await page.locator('.arcade-cabinet[data-game-id="secret"] .cabinet-launch-btn').tap();
    await page.locator("#arcade-stage-view").waitFor({ state: "visible" });
    await assertNoHorizontalOverflow("arcade.html (secret stage)");
    await page.locator('.apz-star-btn[data-star-x="2"][data-star-y="2"]').tap();
    await page.locator("#arcade-back-btn").tap();

    // Touch launch simulation cabinet under reduced motion
    await page.locator('.arcade-cabinet[data-game-id="orbit"] .cabinet-launch-btn').tap();
    await page.locator('.sim-shell[data-sim="orbit"]').waitFor({ state: "visible" });
    await assertNoHorizontalOverflow("arcade.html (orbit stage)");
    await page.locator("#arcade-back-btn").tap();

    // Home -> Open Arcade at 390px touch
    await page.goto(new URL("home.html", base).href, { waitUntil: "domcontentloaded" });
    await assertNoHorizontalOverflow("home.html (before launch)");
    await page.locator('[data-service-id="media"]').getByRole("button", { name: "Open Arcade" }).tap();
    const win = page.locator('#desktop .app-window[data-service-id="arcade"]');
    await win.waitFor({ state: "visible" });
    const frame = await waitForEmbeddedFrame(page, win, "Arcade");
    await assertNoHorizontalOverflow("home.html (with Arcade window)");

    const innerOverflow = await frame.locator("html").evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    assert.ok(
      innerOverflow.scrollWidth <= innerOverflow.clientWidth,
      `390px embedded Arcade overflow: scrollWidth=${innerOverflow.scrollWidth} > clientWidth=${innerOverflow.clientWidth}`,
    );

    assert.deepEqual(
      errors,
      [],
      `Unexpected errors in reduced-motion / 390px touch test: ${errors.join("; ")}`,
    );
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch({ headless: true });
    try {
      await testHomeMediaBayAllCabinetsAndPersistence(browser, base);
      console.log(
        `Passed ${engine} Home Media bay -> Arcade single-instance, all 9 cabinets, save/load/reload`,
      );

      await testReducedMotionAnd390pxTouch(browser, base);
      console.log(`Passed ${engine} Arcade reduced-motion + 390px touch fit`);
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
