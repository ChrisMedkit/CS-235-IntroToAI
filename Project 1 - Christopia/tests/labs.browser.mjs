// Playwright browser journey for Math Lab and CS Lab (math/lab.html & cs/lab.html):
// - Matrix Lab 3x3 -> shell Edit -> Open With -> Math Lab
// - Step, Play/Pause, Rewind, Stop & compare actual 3x3 transform result
// - Save experiment to Drive, close, and reopen from Drive
// - CS Lab example playback controls
// - Phone touch layout and interaction (390x844)
import assert from "node:assert/strict";
import {
  CATALOG,
  buildStorageState,
  closeWindow,
  launchFromStart,
  loadLegacyFixtures,
  loadPlaywright,
  openStartMenu,
  press,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const MATRIX_3X3 = "2 0 0\n0 3 0\n0 0 4";

const CS_EXAMPLE_INPUT = [
  "states: q0, q1, q2",
  "start: q0",
  "accept: q2",
  "transitions:",
  "q0, a -> q1",
  "q0, b -> q0",
  "q1, b -> q2",
  "q1, a -> q1",
  "q2, a -> q2",
  "q2, b -> q2",
  "input: aabba",
].join("\n");

class SuiteRunner {
  constructor() {
    this.results = [];
  }

  async check(group, name, fn) {
    const start = performance.now();
    try {
      const detail = await fn();
      const ms = Math.round(performance.now() - start);
      this.results.push({ group, name, ok: true, ms, detail: detail || "OK" });
      console.log(`  [PASS] (${group}) ${name} (${ms} ms)${detail ? ` — ${detail}` : ""}`);
    } catch (err) {
      const ms = Math.round(performance.now() - start);
      const reason = err?.message ? err.message.split("\n")[0] : String(err);
      const loc = err?.stack?.split("\n").find((l) => l.includes("labs.browser.mjs"))?.trim() || "";
      this.results.push({ group, name, ok: false, ms, detail: loc ? `${reason} (${loc})` : reason });
      console.log(`  [FAIL] (${group}) ${name} (${ms} ms) — ${reason}${loc ? ` (${loc})` : ""}`);
    }
  }

  summary() {
    const passed = this.results.filter((r) => r.ok).length;
    const failed = this.results.filter((r) => !r.ok);
    console.log(`\nLabs browser summary: ${passed}/${this.results.length} passed, ${failed.length} failed.`);
    if (failed.length) {
      console.log("\nFailing checks:");
      for (const item of failed) {
        console.log(`  - [${item.group}] ${item.name}: ${item.detail}`);
      }
    }
    return failed.length === 0;
  }
}

function requireTool(id) {
  const tool = CATALOG.find((t) => t.id === id);
  assert.ok(tool, `Catalog missing tool "${id}"`);
  return tool;
}

async function readLabState(frame) {
  return await frame.locator(":root").evaluate(() => window.christopiaLab?.readState?.() ?? null);
}

async function waitForLabState(frame, predicate, description, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let lastState = null;
  while (Date.now() < deadline) {
    lastState = await readLabState(frame).catch(() => null);
    if (predicate(lastState)) {
      return lastState;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${description} (last state: ${JSON.stringify(lastState)})`);
}

async function assertStopped(frame, touch = false) {
  const stateAfterStop = await readLabState(frame);
  assert.ok(
    stateAfterStop === null || stateAfterStop.index === 0,
    `Expected stopped state to be null or index 0, got ${JSON.stringify(stateAfterStop)}`,
  );
  const stepBtn = frame.getByRole("button", { name: /^Step$/i });
  if (await stepBtn.isEnabled().catch(() => false)) {
    await press(stepBtn, touch);
    await new Promise((r) => setTimeout(r, 100));
    const afterStep = await readLabState(frame);
    assert.ok(
      afterStep === null || afterStep.index === 0,
      `Step while stopped must not advance index (got ${JSON.stringify(afterStep)})`,
    );
  }
}

/** Suite 1: Matrix Lab 3x3 -> Open With Math Lab, step/rewind/compare, Save to Drive & reopen, Stop. */
async function suiteMatrixToMathLabAndDrive(runner, browser, base, fixtures) {
  console.log("\n[Suite 1] Matrix Lab 3x3 -> Open With -> Math Lab -> Drive save/reopen -> Step/Rewind/Stop");
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: buildStorageState(base.origin, fixtures),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const url = (path) => new URL(path, base).href;

  try {
    await page.goto(url("tools.html"));
    const matrixTool = requireTool("matrix");
    const mathLabTool = requireTool("math-lab");
    assert.equal(mathLabTool.href, "math/lab.html");

    let matrixWin = null;
    let mathWin = null;
    let mathFrame = null;

    await runner.check("OpenWith", "Matrix Lab 3x3 opens in Math Lab via shell Edit -> Open With", async () => {
      const mLaunch = await launchFromStart(page, matrixTool);
      assert.equal(mLaunch.status, "window");
      matrixWin = mLaunch.win;
      const mFrame = await waitForEmbeddedFrame(page, matrixWin);
      await mFrame.getByLabel("Matrix A").fill(MATRIX_3X3);

      const editBtn = matrixWin.locator(".app-menubar").getByRole("button", { name: "Edit" });
      await editBtn.click();
      await matrixWin.locator(".app-menubar").getByRole("menuitem", { name: /open with/i }).click();

      const openWithDialog = page.getByRole("dialog", { name: /open with/i });
      await openWithDialog.waitFor({ state: "visible" });
      await openWithDialog.getByRole("button", { name: /Math Lab/i }).first().click();

      mathWin = page.locator('.app-window[data-app-id="math-lab"]').first();
      await mathWin.waitFor({ state: "visible" });
      mathFrame = await waitForEmbeddedFrame(page, mathWin);

      await mathFrame.locator("#lab-picker").waitFor({ state: "visible" });
      assert.equal(await mathFrame.locator("#lab-picker").inputValue(), "transform");
      assert.equal((await mathFrame.locator("#lab-input").inputValue()).trim(), MATRIX_3X3);

      await mathFrame.getByRole("button", { name: /^Run$/i }).click();
      const state0 = await waitForLabState(
        mathFrame,
        (s) => s && s.category === "math" && s.labId === "transform" && s.index === 0,
        "Math Lab transform run at index 0",
      );
      assert.equal(state0.index, 0);
    });

    await runner.check("Transform", "Step, Play/Pause, Rewind, and compare actual 3x3 transform result", async () => {
      assert.ok(mathFrame, "Math Lab frame must be open");
      const body = mathFrame.locator("body");
      const initialText = await body.innerText();
      assert.match(initialText, /det\s*=\s*1\b/i, "t=0 identity frame must show det = 1");
      assert.match(initialText, /trace\s*=\s*3\b/i, "t=0 identity frame must show trace = 3");

      const stepBtn = mathFrame.getByRole("button", { name: /^Step$/i });
      await stepBtn.click();
      await waitForLabState(mathFrame, (s) => s && s.index === 1, "step to index 1");
      const step1Text = await body.innerText();
      assert.notEqual(step1Text, initialText, "Step 1 output must differ from t=0");

      for (let expected = 2; expected <= 12; expected++) {
        await stepBtn.click();
        await waitForLabState(mathFrame, (s) => s && s.index === expected, `step to index ${expected}`);
      }

      const finalText = await body.innerText();
      assert.match(finalText, /det\s*=\s*24\b/i, "t=1 3x3 scaling transform must show det = 24");
      assert.match(finalText, /trace\s*=\s*9\b/i, "t=1 3x3 scaling transform must show trace = 9");

      await mathFrame.getByRole("button", { name: /^Rewind$/i }).click();
      await waitForLabState(mathFrame, (s) => s && s.index === 0, "rewind to index 0");
      const rewoundText = await body.innerText();
      assert.match(rewoundText, /det\s*=\s*1\b/i, "Rewound frame must restore det = 1");
      assert.match(rewoundText, /trace\s*=\s*3\b/i, "Rewound frame must restore trace = 3");

      await mathFrame.getByRole("button", { name: /^Play$/i }).click();
      await waitForLabState(mathFrame, (s) => s && s.index >= 1, "play advancing index");
      await mathFrame.getByRole("button", { name: /^Pause$/i }).click();
      const pausedState = await readLabState(mathFrame);
      assert.ok(pausedState && pausedState.index >= 1);
      await page.waitForTimeout(250);
      assert.equal((await readLabState(mathFrame))?.index, pausedState.index, "Pause must hold index");
    });

    await runner.check("Drive", "Save 3x3 experiment to Drive, close, reopen, and verify Stop", async () => {
      assert.ok(mathWin && mathFrame, "Math Lab window must be open");
      await mathWin.locator(".app-menubar").getByRole("button", { name: "File" }).click();
      await mathWin.locator(".app-menubar").getByRole("menuitem", { name: /Save As/i }).click();

      const saveDialog = page.getByRole("dialog", { name: /save/i });
      await saveDialog.waitFor({ state: "visible" });
      await saveDialog.getByLabel("File name").fill("Matrix 3x3 Experiment");
      await saveDialog.getByRole("button", { name: "Save", exact: true }).click();
      await saveDialog.waitFor({ state: "hidden" });

      await closeWindow(page, mathWin);
      if (matrixWin) await closeWindow(page, matrixWin);

      const menu = await openStartMenu(page);
      const driveBtn = menu
        .getByRole("button", { name: /drive|my files|documents/i })
        .or(menu.getByRole("menuitem", { name: /drive|my files|documents/i }))
        .or(menu.getByRole("link", { name: /drive|my files|documents/i }))
        .first();
      await driveBtn.click();

      const driveUi = page.getByRole("dialog", { name: /drive/i });
      await driveUi.waitFor({ state: "visible" });
      await driveUi.locator(".drive-list").getByText("Matrix 3x3 Experiment").click();
      await driveUi.locator(".drive-open-with").getByRole("button", { name: /Math Lab/i }).click();

      const reopenedWin = page.locator('.app-window[data-app-id="math-lab"]').first();
      await reopenedWin.waitFor({ state: "visible" });
      const reopenedFrame = await waitForEmbeddedFrame(page, reopenedWin);
      await reopenedFrame.locator("#lab-picker").waitFor({ state: "visible" });
      assert.equal(await reopenedFrame.locator("#lab-picker").inputValue(), "transform");
      // The iframe can be visible before the asynchronous Drive read completes.
      await page.waitForFunction(expected =>
        document.querySelector('.app-window[data-app-id="math-lab"] iframe')
          ?.contentDocument?.querySelector("#lab-input")?.value.trim() === expected,
        MATRIX_3X3, { timeout: 5000 });
      assert.equal((await reopenedFrame.locator("#lab-input").inputValue()).trim(), MATRIX_3X3);

      await reopenedFrame.getByRole("button", { name: /^Run$/i }).click();
      await waitForLabState(reopenedFrame, (s) => s && s.index === 0, "reopened run at index 0");
      const stepBtn = reopenedFrame.getByRole("button", { name: /^Step$/i });
      for (let expected = 1; expected <= 12; expected++) {
        await stepBtn.click();
        await waitForLabState(reopenedFrame, (s) => s && s.index === expected, `reopened step ${expected}`);
      }
      const reopenedText = await reopenedFrame.locator("body").innerText();
      assert.match(reopenedText, /det\s*=\s*24\b/i);
      assert.match(reopenedText, /trace\s*=\s*9\b/i);

      await reopenedFrame.getByRole("button", { name: /^Stop$/i }).click();
      await assertStopped(reopenedFrame);
      await closeWindow(page, reopenedWin);
    });

    await runner.check("PageErrors", "Zero pageerror events in Suite 1", async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await context.close();
  }
}

/** Suite 2: CS Lab example playback controls (Run, Play, Pause, Step, Rewind, Stop). */
async function suiteCsLabExample(runner, browser, base, fixtures) {
  console.log("\n[Suite 2] CS Lab example & playback controls");
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: buildStorageState(base.origin, fixtures),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const url = (path) => new URL(path, base).href;

  try {
    await page.goto(url("tools.html"));
    const csLabTool = requireTool("cs-lab");
    assert.equal(csLabTool.href, "cs/lab.html");

    await runner.check("CSLab", "Run finite-automata example, Play/Pause, Step, Rewind, Stop", async () => {
      const launch = await launchFromStart(page, csLabTool);
      assert.equal(launch.status, "window");
      const frame = await waitForEmbeddedFrame(page, launch.win);

      await frame.locator("#lab-picker").waitFor({ state: "visible" });
      await frame.locator("#lab-picker").selectOption("finite-automata");
      await frame.locator("#lab-seed").fill("0");
      await frame.locator("#lab-seed").press("Tab");
      await frame.locator("#lab-input").fill(CS_EXAMPLE_INPUT);

      await frame.getByRole("button", { name: /^Run$/i }).click();
      await waitForLabState(
        frame,
        (s) => s && s.category === "cs" && s.labId === "finite-automata" && s.index === 0,
        "CS Lab run at index 0",
      );

      await frame.getByRole("button", { name: /^Play$/i }).click();
      await waitForLabState(frame, (s) => s && s.index >= 1, "CS Lab play advancing");
      await frame.getByRole("button", { name: /^Pause$/i }).click();
      const paused = await readLabState(frame);
      assert.ok(paused && paused.index >= 1);
      await page.waitForTimeout(250);
      assert.equal((await readLabState(frame))?.index, paused.index, "Pause must hold CS Lab index");

      await frame.getByRole("button", { name: /^Step$/i }).click();
      await waitForLabState(frame, (s) => s && s.index === paused.index + 1, "CS Lab step +1");

      await frame.getByRole("button", { name: /^Rewind$/i }).click();
      await waitForLabState(frame, (s) => s && s.index === 0, "CS Lab rewind to 0");

      await frame.getByRole("button", { name: /^Stop$/i }).click();
      await assertStopped(frame);
      await closeWindow(page, launch.win);
    });

    await runner.check("PageErrors", "Zero pageerror events in Suite 2", async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await context.close();
  }
}

/** Suite 3: Phone touch layout and playback interaction (390x844). */
async function suiteLabsTouch(runner, browser, base, engine, fixtures) {
  console.log("\n[Suite 3] Phone touch layout and lab playback (390x844)");
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: engine !== "firefox",
    storageState: buildStorageState(base.origin, fixtures),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const url = (path) => new URL(path, base).href;

  try {
    await page.goto(url("tools.html"));
    const mathLabTool = requireTool("math-lab");

    await runner.check("Touch", "Math Lab fits 390px viewport and responds to touch Run/Step/Rewind/Stop", async () => {
      const launch = await launchFromStart(page, mathLabTool, { touch: true });
      assert.equal(launch.status, "window");
      const frame = await waitForEmbeddedFrame(page, launch.win);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      assert.equal(overflow, false, "Phone desktop must not overflow horizontally");

      const box = await launch.win.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390, "Math Lab window fits inside 390px");

      await frame.locator("#lab-picker").selectOption("transform");
      await frame.locator("#lab-seed").fill("3");
      await frame.locator("#lab-seed").press("Tab");
      await frame.locator("#lab-input").fill(MATRIX_3X3);

      await press(frame.getByRole("button", { name: /^Run$/i }), true);
      await waitForLabState(frame, (s) => s && s.index === 0, "touch Run at index 0");

      await press(frame.getByRole("button", { name: /^Step$/i }), true);
      await waitForLabState(frame, (s) => s && s.index === 1, "touch Step to index 1");

      await press(frame.getByRole("button", { name: /^Rewind$/i }), true);
      await waitForLabState(frame, (s) => s && s.index === 0, "touch Rewind to index 0");

      await press(frame.getByRole("button", { name: /^Stop$/i }), true);
      await assertStopped(frame, true);
      await closeWindow(page, launch.win, { touch: true });
    });

    await runner.check("PageErrors", "Zero pageerror events in Suite 3", async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  const fixtures = loadLegacyFixtures();
  const runner = new SuiteRunner();

  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch();
    console.log(`Running Labs browser verification on ${engine} ${browser.version()} at ${base.href}`);
    try {
      await suiteMatrixToMathLabAndDrive(runner, browser, base, fixtures);
      await suiteCsLabExample(runner, browser, base, fixtures);
      await suiteLabsTouch(runner, browser, base, engine, fixtures);
    } finally {
      await browser.close();
    }
  });

  if (!runner.summary()) {
    process.exitCode = 1;
  }
}

await main();
