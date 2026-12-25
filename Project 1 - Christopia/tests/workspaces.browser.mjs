// Browser verification for workspaces, move-to-workspace, quarter snapping,
// taskbar isolation, Matrix iframe state preservation, session restore, and 390 touch fit.
import assert from "node:assert/strict";
import {
  buildStorageState,
  getTaskbar,
  gotoAcceptingUnload,
  loadLegacyFixtures,
  loadPlaywright,
  press,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const QUARTER_SNAPS = ["top-left", "top-right", "bottom-left", "bottom-right"];

async function getUsableDesktopBox(page) {
  return await page.evaluate(() => {
    const desktop = document.getElementById("desktop");
    const dRect = desktop.getBoundingClientRect();
    const usableHeight = Math.max(280, window.innerHeight - (dRect.top + window.scrollY) - 48);
    return {
      x: dRect.left,
      y: dRect.top,
      width: dRect.width,
      height: usableHeight,
    };
  });
}

function assertQuarterRect(corner, box, desktopBox) {
  assert.ok(box, `Missing bounding box for ${corner} snapped window`);
  const tol = 4;
  const midX = desktopBox.x + desktopBox.width / 2;
  const midY = desktopBox.y + desktopBox.height / 2;

  assert.ok(
    box.width >= 260 && box.width <= desktopBox.width * 0.5 + tol,
    `${corner} width ${box.width} should be about half of desktop width ${desktopBox.width}`,
  );
  assert.ok(
    box.height >= 180 && box.height <= desktopBox.height * 0.5 + tol,
    `${corner} height ${box.height} should be about half of usable height ${desktopBox.height}`,
  );

  if (corner.endsWith("left")) {
    assert.ok(box.x >= desktopBox.x - tol, `${corner} left ${box.x} >= ${desktopBox.x}`);
    assert.ok(box.x + box.width <= midX + tol, `${corner} right ${box.x + box.width} <= ${midX}`);
  } else {
    assert.ok(box.x >= midX - tol, `${corner} left ${box.x} >= ${midX}`);
    assert.ok(
      box.x + box.width <= desktopBox.x + desktopBox.width + tol,
      `${corner} right ${box.x + box.width} <= ${desktopBox.x + desktopBox.width}`,
    );
  }

  if (corner.startsWith("top")) {
    assert.ok(box.y >= desktopBox.y - tol, `${corner} top ${box.y} >= ${desktopBox.y}`);
    assert.ok(box.y + box.height <= midY + tol, `${corner} bottom ${box.y + box.height} <= ${midY}`);
  } else {
    assert.ok(box.y >= midY - tol, `${corner} top ${box.y} >= ${midY}`);
    assert.ok(
      box.y + box.height <= desktopBox.y + desktopBox.height + tol,
      `${corner} bottom ${box.y + box.height} <= ${desktopBox.y + desktopBox.height}`,
    );
  }
}

async function launchApp(page, appId, title, touch) {
  const icon = page.locator(`.icon-grid a[data-app-id="${appId}"]`).first();
  await press(icon, touch);
  const candidate = page.locator(`.app-window[data-app-id="${appId}"]`).filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });
  await candidate.waitFor({ state: "attached" });
  const winId = await candidate.getAttribute("id");
  const win = winId ? page.locator(`.app-window[id="${winId}"]`) : candidate;
  const frame = await waitForEmbeddedFrame(page, win, title);
  return { win, frame };
}

async function switchWorkspace(page, ws, touch) {
  const btn = page.locator(`[data-workspace-switch="${ws}"]`);
  await btn.waitFor({ state: "visible" });
  await press(btn, touch);
  await page.waitForFunction(
    (target) =>
      document
        .querySelector(`[data-workspace-switch="${target}"]`)
        ?.getAttribute("aria-pressed") === "true",
    ws,
  );
}

async function verifyMatrixUnsavedState(win, frame, expectedInput, expectedResult, canaryValue) {
  assert.equal(await frame.locator("#matrix-text").inputValue(), expectedInput);
  assert.equal(await frame.locator("#matrix-result").innerText(), expectedResult);
  const actualCanary = await win.evaluate((el) => el.querySelector("iframe.app-frame")?.contentWindow?.__wsCanary);
  assert.equal(actualCanary, canaryValue, "Matrix iframe contentWindow identity must survive switches/moves");
}

async function runDesktopJourney(browser, base, records) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 800 },
    hasTouch: false,
    storageState: buildStorageState(base.origin, records),
  });
  page.setDefaultTimeout(15000);
  const url = (path) => new URL(path, base).href;
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto(url("tools.html"));

  for (let ws = 1; ws <= 4; ws++) {
    await page.locator(`[data-workspace-switch="${ws}"]`).waitFor({ state: "visible" });
  }
  assert.equal(
    await page.locator('[data-workspace-switch="1"]').getAttribute("aria-pressed"),
    "true",
    "Workspace 1 starts active",
  );
  await page.locator("#workspace-move").waitFor({ state: "visible" });

  // Launch Matrix Lab 1 in workspace 1 and create unsaved state + window identity canary.
  const matrix = await launchApp(page, "matrix", "Matrix Lab 1", false);
  await matrix.frame.locator("#matrix-text").fill("1 2\n3 4");
  await press(matrix.frame.locator('label[for="op-det"]'), false);
  await press(matrix.frame.getByRole("button", { name: "Compute" }), false);
  const canary = "matrix-1-unsaved-identity";
  await matrix.win.evaluate((el, val) => {
    el.querySelector("iframe.app-frame").contentWindow.__wsCanary = val;
  }, canary);
  await verifyMatrixUnsavedState(matrix.win, matrix.frame, "1 2\n3 4", "det(A) = -2", canary);

  const taskbar = getTaskbar(page);
  const matrixTaskBtn = taskbar.getByRole("button", { name: /Matrix Lab 1/i }).first();
  assert.equal(await matrixTaskBtn.isVisible(), true, "Matrix taskbar button visible in WS 1");

  // Switch to workspace 2 and launch Plotter 1 there.
  await switchWorkspace(page, 2, false);
  assert.equal(await matrix.win.isVisible(), false, "Matrix window hidden in WS 2");
  assert.equal(await matrixTaskBtn.isVisible(), false, "Matrix taskbar button hidden in WS 2");

  const plotter = await launchApp(page, "plotter", "Function Plotter 1", false);
  const plotterTaskBtn = taskbar.getByRole("button", { name: /Function Plotter 1/i }).first();
  assert.equal(await plotter.win.isVisible(), true, "Plotter window visible in WS 2");
  assert.equal(await plotterTaskBtn.isVisible(), true, "Plotter taskbar button visible in WS 2");
  assert.equal(await matrixTaskBtn.isVisible(), false, "Matrix taskbar button stays isolated from WS 2");

  // Move Plotter 1 to workspace 3 so WS 2 and WS 3 remain distinct.
  await page.locator("#workspace-move").selectOption("3");
  assert.equal(await plotter.win.isVisible(), false, "Plotter hidden in WS 2 after moving to WS 3");
  assert.equal(await plotterTaskBtn.isVisible(), false, "Plotter taskbar button hidden in WS 2");

  // Switch through workspaces 3, 4, and back to 1.
  await switchWorkspace(page, 3, false);
  assert.equal(await plotter.win.isVisible(), true, "Plotter visible in WS 3");
  assert.equal(await plotterTaskBtn.isVisible(), true, "Plotter taskbar button visible in WS 3");
  assert.equal(await matrix.win.isVisible(), false, "Matrix hidden in WS 3");
  assert.equal(await matrixTaskBtn.isVisible(), false, "Matrix taskbar button hidden in WS 3");

  await switchWorkspace(page, 4, false);
  assert.equal(await plotter.win.isVisible(), false, "Plotter hidden in WS 4");
  assert.equal(await matrix.win.isVisible(), false, "Matrix hidden in WS 4");
  assert.equal(await plotterTaskBtn.isVisible(), false, "Plotter taskbar button hidden in WS 4");
  assert.equal(await matrixTaskBtn.isVisible(), false, "Matrix taskbar button hidden in WS 4");

  await switchWorkspace(page, 1, false);
  assert.equal(await matrix.win.isVisible(), true, "Matrix visible again in WS 1");
  assert.equal(await matrixTaskBtn.isVisible(), true, "Matrix taskbar button visible again in WS 1");
  assert.equal(await plotterTaskBtn.isVisible(), false, "Plotter taskbar button hidden in WS 1");
  await verifyMatrixUnsavedState(matrix.win, matrix.frame, "1 2\n3 4", "det(A) = -2", canary);

  // Move active Matrix window through workspaces 2, 3, 4, and back to 1 via #workspace-move.
  for (const targetWs of [2, 3, 4, 1]) {
    await matrix.win.locator(".title-bar").click();
    await page.locator("#workspace-move").selectOption(String(targetWs));
    await switchWorkspace(page, targetWs, false);
    assert.equal(await matrix.win.isVisible(), true, `Matrix visible after move to WS ${targetWs}`);
    assert.equal(await matrixTaskBtn.isVisible(), true, `Matrix taskbar visible in WS ${targetWs}`);
    await verifyMatrixUnsavedState(matrix.win, matrix.frame, "1 2\n3 4", "det(A) = -2", canary);
  }

  // Save both desktops and move a live editor before applying the preset.
  await page.locator('[data-workspace-snap="top-right"]').click();
  await page.locator("#workspace-layouts").click();
  const library = page.locator(".named-layouts");
  await library.getByLabel("Layout name").fill("Lab day");
  await library.getByText("Save layout", {exact:true}).click();
  await library.getByText("Lab day", {exact:true}).waitFor();
  const saved = await page.evaluate(() => localStorage.getItem("christopia:layouts:v1"));
  assert.equal(JSON.parse(saved)[0].windows.length, 2);
  assert.ok(!saved.includes(canary) && !saved.includes("1 2"));
  await library.getByText("Close", {exact:true}).click();
  await page.locator("#workspace-move").selectOption("4");
  await page.locator("#workspace-layouts").click();
  await library.getByText("Apply", {exact:true}).click();
  await library.waitFor({state:"detached"});
  assert.equal(await matrix.win.getAttribute("data-workspace"), "1");
  assert.equal(await matrix.win.getAttribute("data-mode"), "top-right");
  await verifyMatrixUnsavedState(matrix.win, matrix.frame, "1 2\n3 4", "det(A) = -2", canary);

  // Test quarter snapping across all 4 corners in picker.
  const cornerBoxes = {};
  for (const corner of QUARTER_SNAPS) {
    await matrix.win.locator(".title-bar").click();
    const snapBtn = page.locator(`[data-workspace-snap="${corner}"]`);
    await snapBtn.waitFor({ state: "visible" });
    await snapBtn.click();
    assert.equal(await matrix.win.getAttribute("data-mode"), corner, `Window data-mode set to ${corner}`);
    const box = await matrix.win.boundingBox();
    // Focusing the toolbar may scroll the page between corners.
    assertQuarterRect(corner, box, await getUsableDesktopBox(page));
    cornerBoxes[corner] = box;
  }

  assert.ok(cornerBoxes["top-left"].x < cornerBoxes["top-right"].x, "top-left is left of top-right");
  assert.ok(cornerBoxes["bottom-left"].x < cornerBoxes["bottom-right"].x, "bottom-left is left of bottom-right");
  assert.ok(cornerBoxes["top-left"].y < cornerBoxes["bottom-left"].y, "top-left is above bottom-left");
  assert.ok(cornerBoxes["top-right"].y < cornerBoxes["bottom-right"].y, "top-right is above bottom-right");

  // Move Matrix to WS 2, switch to WS 2, snap to bottom-right, then reload to verify session restore.
  await matrix.win.locator(".title-bar").click();
  await page.locator("#workspace-move").selectOption("2");
  await switchWorkspace(page, 2, false);
  await matrix.win.locator(".title-bar").click();
  await page.locator('[data-workspace-snap="bottom-right"]').click();
  assert.equal(await matrix.win.getAttribute("data-mode"), "bottom-right");
  await page.waitForTimeout(350);

  await gotoAcceptingUnload(page, url("tools.html"));

  await page.waitForFunction(
    () => document.querySelector('[data-workspace-switch="2"]')?.getAttribute("aria-pressed") === "true",
  );
  const restoredMatrix = page.locator('.app-window[data-app-id="matrix"]').first();
  await restoredMatrix.waitFor({ state: "visible" });
  assert.equal(
    await restoredMatrix.getAttribute("data-mode"),
    "bottom-right",
    "Session restore preserves quarter snap mode",
  );
  const restoredDesktopBox = await getUsableDesktopBox(page);
  assertQuarterRect("bottom-right", await restoredMatrix.boundingBox(), restoredDesktopBox);

  const restoredPlotter = page.locator('.app-window[data-app-id="plotter"]').first();
  assert.equal(await restoredPlotter.isVisible(), false, "WS 3 Plotter stays hidden in restored WS 2");
  assert.equal(
    await taskbar.getByRole("button", { name: /Matrix Lab/i }).first().isVisible(),
    true,
    "Restored WS 2 taskbar shows Matrix",
  );
  assert.equal(
    await taskbar.getByRole("button", { name: /Function Plotter/i }).first().isVisible(),
    false,
    "Restored WS 2 taskbar isolates WS 3 Plotter",
  );

  await switchWorkspace(page, 3, false);
  assert.equal(await restoredPlotter.isVisible(), true, "Restored WS 3 shows Plotter");
  assert.equal(await restoredMatrix.isVisible(), false, "Restored WS 2 Matrix hides in WS 3");

  await restoredPlotter.locator(".app-close").click();
  await restoredPlotter.waitFor({state:"detached"});
  await page.locator("#workspace-layouts").click();
  await library.getByText("Apply", {exact:true}).click();
  await library.waitFor({state:"detached"});
  await restoredPlotter.waitFor({state:"attached"});
  assert.equal(await restoredPlotter.getAttribute("data-workspace"), "3");
  assert.equal(await restoredMatrix.getAttribute("data-workspace"), "1");
  await page.locator("#workspace-layouts").click();
  page.once("dialog", d => d.accept());
  await library.getByText("Delete", {exact:true}).click();
  assert.equal(await page.evaluate(() => localStorage.getItem("christopia:layouts:v1")), "[]");
  assert.equal(await page.locator(".app-window").count(), 2);
  assert.deepEqual(errors, [], `Unexpected page errors on desktop: ${errors.join("; ")}`);
  await page.close();
}

async function runTouchJourney(browser, base, engine, records) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: engine !== "firefox",
    storageState: buildStorageState(base.origin, records),
  });
  page.setDefaultTimeout(15000);
  const url = (path) => new URL(path, base).href;
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto(url("tools.html"));

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > 390);
  assert.equal(overflow, false, "Tools page must not overflow 390px viewport");

  for (let ws = 1; ws <= 4; ws++) {
    const btn = page.locator(`[data-workspace-switch="${ws}"]`);
    await btn.waitFor({ state: "visible" });
    const box = await btn.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, `WS ${ws} button fits 390px width`);
  }
  const moveSelect = page.locator("#workspace-move");
  await moveSelect.waitFor({ state: "visible" });
  const moveBox = await moveSelect.boundingBox();
  assert.ok(moveBox && moveBox.x >= 0 && moveBox.x + moveBox.width <= 390, "#workspace-move fits 390px width");

  await page.locator("#workspace-layouts").tap();
  assert.ok(await page.locator(".named-layouts").evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.locator(".named-layouts").getByText("Close", {exact:true}).tap();
  const matrix = await launchApp(page, "matrix", "Matrix Lab 1", true);
  await matrix.frame.locator("#matrix-text").fill("2 0\n1 5");
  const canary = "touch-matrix-identity";
  await matrix.win.evaluate((el, val) => {
    el.querySelector("iframe.app-frame").contentWindow.__wsCanary = val;
  }, canary);

  const matrixBox = await matrix.win.boundingBox();
  assert.ok(matrixBox && matrixBox.x >= 0 && matrixBox.x + matrixBox.width <= 390, "Matrix window fits 390px");

  const taskbar = getTaskbar(page);
  const matrixTaskBtn = taskbar.getByRole("button", { name: /Matrix Lab 1/i }).first();
  assert.equal(await matrixTaskBtn.isVisible(), true);

  await switchWorkspace(page, 2, true);
  assert.equal(await matrix.win.isVisible(), false, "Matrix hidden in WS 2 on touch");
  assert.equal(await matrixTaskBtn.isVisible(), false, "Matrix taskbar button isolated on touch");

  await switchWorkspace(page, 1, true);
  assert.equal(await matrix.win.isVisible(), true, "Matrix visible again in WS 1 on touch");
  assert.equal(await matrix.frame.locator("#matrix-text").inputValue(), "2 0\n1 5");
  assert.equal(
    await matrix.win.evaluate((el) => el.querySelector("iframe.app-frame")?.contentWindow?.__wsCanary),
    canary,
  );

  await moveSelect.selectOption("3");
  await switchWorkspace(page, 3, true);
  assert.equal(await matrix.win.isVisible(), true, "Matrix visible in WS 3 after touch move");
  const movedBox = await matrix.win.boundingBox();
  assert.ok(movedBox && movedBox.x >= 0 && movedBox.x + movedBox.width <= 390, "Moved window fits 390px");

  assert.deepEqual(errors, [], `Unexpected page errors on 390 touch: ${errors.join("; ")}`);
  await page.close();
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  const records = loadLegacyFixtures();

  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch();
    try {
      await runDesktopJourney(browser, base, records);
      console.log(`Passed ${engine} ${browser.version()} workspaces desktop`);
      await runTouchJourney(browser, base, engine, records);
      console.log(`Passed ${engine} ${browser.version()} workspaces 390 touch`);
    } finally {
      await browser.close();
    }
  });
}

await main();
