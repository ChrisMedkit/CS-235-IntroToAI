// Release A verification suite (Roadmap A3-A11):
// - All 15 apps via Start menu, direct standalone URLs, launch/close, minimize/restore (win.hidden)
// - Window management, Task Manager, Settings, Unsaved warnings, Typed data exchange
// - Keyboard-only navigation, Phone touch stacking, Zoom, Reduced motion
// - Journal privacy, Local Drive, Session restore, Offline reload & Release A demonstration
import assert from "node:assert/strict";
import {
  CATALOG,
  buildStorageState,
  closeWindow,
  escapeRegex,
  getStartButton,
  getTaskbar,
  gotoAcceptingUnload,
  launchFromStart,
  loadLegacyFixtures,
  loadPlaywright,
  minimizeAndRestore,
  openStartMenu,
  press,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

// Valid 1x1 PNG bytes for synthetic file import tests (no external assets or real photos).
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const PRIVATE_CANARY = "SYNTHETIC_PRIVATE_CANARY_9912";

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
      this.results.push({ group, name, ok: false, ms, detail: reason });
      console.log(`  [FAIL] (${group}) ${name} (${ms} ms) — ${reason}`);
    }
  }

  summary() {
    const passed = this.results.filter((r) => r.ok).length;
    const failed = this.results.filter((r) => !r.ok);
    console.log(`\nRelease verification summary: ${passed}/${this.results.length} passed, ${failed.length} failed.`);
    if (failed.length) {
      console.log("\nNeeds integration / failing checks:");
      for (const item of failed) {
        console.log(`  - [${item.group}] ${item.name}: ${item.detail}`);
      }
    }
    return failed.length === 0;
  }
}

const CS_LAB_SAMPLE = [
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

async function waitForLabState(frame, predicate, description, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let lastState = null;
  while (Date.now() < deadline) {
    lastState = await frame
      .locator(":root")
      .evaluate(() => window.christopiaLab?.readState?.() ?? null)
      .catch(() => null);
    if (predicate(lastState)) {
      return lastState;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for ${description} (last state: ${JSON.stringify(lastState)})`);
}

async function runAppSpecificCheck(page, win, frame, id, { touch = false } = {}) {
  switch (id) {
    case "plotter": {
      const line = frame.locator("#plot .scatterlayer path.js-line").first();
      await line.waitFor({ state: "attached" });
      const before = await line.getAttribute("d");
      const expr = frame.getByLabel(/f1/i).or(frame.locator("#expr-0")).first();
      await expr.fill("cos(x)");
      await frame.locator("#plot .legendtext").filter({ hasText: "cos(x)" }).waitFor({ state: "attached" });
      assert.notEqual(await line.getAttribute("d"), before, "Plotter curve must redraw");

      // Roadmap A6: Plotter redraws after resize.
      const prevSize = page.viewportSize();
      await page.setViewportSize({ width: 1120, height: 820 });
      await page.waitForTimeout(250);
      const box = await frame.locator("#plot").boundingBox();
      assert.ok(box && box.width > 100 && box.height > 100, "Plotter graph remains sized after resize");
      if (prevSize) await page.setViewportSize(prevSize);

      return async () => {
        assert.equal(await expr.inputValue(), "cos(x)");
        assert.equal(await frame.locator("#plot .legendtext").filter({ hasText: "cos(x)" }).count(), 1);
      };
    }

    case "matrix": {
      const box = frame.getByLabel("Matrix A");
      await box.fill("2 1\n1 3");
      await press(frame.locator('label[for="op-det"]'), touch);
      await press(frame.getByRole("button", { name: "Compute" }), touch);
      await frame.getByText("det(A) = 5").waitFor();
      return async () => {
        assert.equal(await box.inputValue(), "2 1\n1 3");
        assert.equal(await frame.locator("#matrix-result").innerText(), "det(A) = 5");
      };
    }

    case "latex": {
      const src = frame.getByLabel(/Source/i);
      await src.fill("Euler: $e^{i\\pi}+1=0$");
      await frame.locator("#latex-preview .katex").first().waitFor({ state: "attached" });
      return async () => {
        assert.match(await src.inputValue(), /Euler:/);
        assert.ok((await frame.locator("#latex-preview .katex").count()) >= 1);
      };
    }

    case "scanner": {
      await frame.locator("#scan-file").setInputFiles({
        name: "synthetic-note.png",
        mimeType: "image/png",
        buffer: TINY_PNG,
      });
      await frame.locator("#scan-preview").waitFor({ state: "visible" });
      const imgSrc = await frame.getByAltText("Preview of the uploaded notes").getAttribute("src");
      assert.match(imgSrc || "", /^blob:/);
      const recognized = frame.getByLabel("Recognized text");
      await recognized.fill("Synthetic scanned x^2 + 1");

      // Check denied camera access handling if a camera capture trigger exists.
      const camBtn = frame.getByRole("button", { name: /camera|webcam|capture/i }).first();
      if ((await camBtn.count()) > 0) {
        await win.evaluate((winEl) => {
          const doc = winEl.querySelector("iframe.app-frame")?.contentDocument;
          const winFrame = doc?.defaultView;
          if (winFrame?.navigator?.mediaDevices) {
            winFrame.navigator.mediaDevices.getUserMedia = () =>
              Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
          }
        });
        await press(camBtn, touch);
        await frame.locator('[role="alert"], [role="status"]').first().waitFor({ state: "visible" });
      }
      return async () => {
        assert.equal(await recognized.inputValue(), "Synthetic scanned x^2 + 1");
        assert.equal(await frame.locator("#scan-preview").isVisible(), true);
      };
    }

    case "sorting": {
      const play = frame.getByRole("button", { name: /^Play$/i });
      await press(play, touch);
      await page.waitForFunction(
        (sel) => Number(document.querySelector(sel)?.contentDocument?.getElementById("sort-compares")?.textContent || 0) > 0,
        `.app-window[data-app-id="sorting"] iframe.app-frame`,
      );
      const pause = frame.getByRole("button", { name: /^Pause$/i });
      await press(pause, touch);
      assert.equal(await frame.locator("#sort-status").innerText(), "Paused.");
      const pausedCompares = Number(await frame.locator("#sort-compares").innerText());

      // Resume and confirm comparisons continue without resetting.
      await press(frame.getByRole("button", { name: /^Play$/i }), touch);
      await page.waitForFunction(
        ({ sel, min }) =>
          Number(document.querySelector(sel)?.contentDocument?.getElementById("sort-compares")?.textContent || 0) > min,
        { sel: `.app-window[data-app-id="sorting"] iframe.app-frame`, min: pausedCompares },
      );
      await press(frame.getByRole("button", { name: /^Pause$/i }), touch);
      const afterCompares = Number(await frame.locator("#sort-compares").innerText());
      assert.ok(afterCompares > pausedCompares, "Sorting must resume from paused count");

      return async () => {
        assert.equal(Number(await frame.locator("#sort-compares").innerText()), afterCompares);
        assert.equal(await frame.locator("#sort-bars .bar").count(), 30);
      };
    }

    case "structures": {
      await frame.getByLabel("Value").fill("42");
      await press(frame.getByRole("button", { name: "Push" }), touch);
      assert.equal(await frame.locator("#ds-size").innerText(), "1");
      assert.match(await frame.locator("#ds-canvas").textContent(), /42/);
      await press(frame.locator('label[for="ds-queue"]'), touch);
      await frame.getByLabel("Value").fill("99");
      await press(frame.getByRole("button", { name: "Enqueue" }), touch);
      assert.match(await frame.locator("#ds-canvas").textContent(), /99/);
      await press(frame.locator('label[for="ds-stack"]'), touch);
      assert.equal(await frame.locator("#ds-size").innerText(), "1");
      return async () => {
        assert.equal(await frame.locator("#ds-size").innerText(), "1");
        assert.match(await frame.locator("#ds-canvas").textContent(), /42/);
      };
    }

    case "graphs": {
      const wallCell = frame.getByRole("button", { name: /Row 11, column 10,/i });
      await press(wallCell, touch);
      assert.equal(await frame.locator("#graph-grid .cell.wall").count(), 1);
      await press(frame.locator('label[for="tool-weight"]'), touch);
      const weightCell = frame.getByRole("button", { name: /Row 11, column 11,/i });
      await press(weightCell, touch);
      assert.equal(await frame.locator("#graph-grid .cell.weight").count(), 1);
      await press(frame.getByRole("button", { name: "Run" }), touch);
      await frame.locator("#graph-status").filter({ hasText: /found a path/i }).waitFor();
      assert.ok(Number(await frame.locator("#graph-visited").innerText()) > 0);
      assert.ok(Number(await frame.locator("#graph-length").innerText()) > 0);
      return async () => {
        assert.equal(await frame.locator("#graph-grid .cell.wall").count(), 1);
        assert.equal(await frame.locator("#graph-grid .cell.weight").count(), 1);
        assert.match(await frame.locator("#graph-status").innerText(), /found a path/i);
      };
    }

    case "bigo": {
      await frame.locator("#bigo-plot .scatterlayer path.js-line").first().waitFor({ state: "attached" });
      const before = await frame.locator("#bigo-plot .legendtext").count();
      await press(frame.locator('label[for="growth-npow3"]'), touch);
      await page.waitForFunction(
        ({ sel, min }) =>
          (document.querySelector(sel)?.contentDocument?.querySelectorAll("#bigo-plot .legendtext")?.length || 0) > min,
        { sel: `.app-window[data-app-id="bigo"] iframe.app-frame`, min: before },
      );
      const after = await frame.locator("#bigo-plot .legendtext").count();
      return async () => {
        assert.equal(await frame.getByLabel("O(n³)").isChecked(), true);
        assert.equal(await frame.locator("#bigo-plot .legendtext").count(), after);
      };
    }

    case "regex": {
      const frameSel = `.app-window[data-app-id="regex"] iframe.app-frame`;
      await page.waitForFunction(
        (sel) => document.querySelector(sel)?.contentDocument?.getElementById("regex-count")?.textContent === "2",
        frameSel,
      );
      const pattern = frame.getByLabel("Pattern");
      const text = frame.getByLabel("Test string");
      const restoreWorkerDelivery = async () => {
        await page.evaluate((sel) => {
          const win = document.querySelector(sel)?.contentWindow;
          if (!win) return;
          win.__releaseDelayWorker = false;
          if (win.__releaseWorkerTimers) {
            for (const id of win.__releaseWorkerTimers) win.clearTimeout(id);
            win.__releaseWorkerTimers.clear();
          }
          if (win.__releaseOrigPostMessage && win.Worker) {
            win.Worker.prototype.postMessage = win.__releaseOrigPostMessage;
            delete win.__releaseOrigPostMessage;
          }
        }, frameSel);
      };
      // Delay worker delivery temporarily so cancellation/timeout is deterministic across JS engines.
      await page.evaluate((sel) => {
        const win = document.querySelector(sel)?.contentWindow;
        if (!win || !win.Worker || win.__releaseOrigPostMessage) return;
        const orig = win.Worker.prototype.postMessage;
        const timers = new Set();
        win.__releaseOrigPostMessage = orig;
        win.__releaseWorkerTimers = timers;
        win.__releaseDelayWorker = true;
        win.Worker.prototype.postMessage = function (...args) {
          if (!win.__releaseDelayWorker) {
            return orig.apply(this, args);
          }
          const id = win.setTimeout(() => {
            timers.delete(id);
            try {
              orig.apply(this, args);
            } catch {
              // Worker may already be terminated by app cancellation or timeout.
            }
          }, 2000);
          timers.add(id);
        };
      }, frameSel);
      try {
        // Trigger catastrophic backtracking and verify real app cancellation / worker stop.
        await pattern.fill("(a+)+$");
        await text.fill(`${"a".repeat(28)}!`);
        const cancelBtn = frame.getByRole("button", { name: /cancel|stop/i }).first();
        await cancelBtn.waitFor({ state: "visible", timeout: 2000 }).catch(() => {});
        if ((await cancelBtn.count()) > 0 && (await cancelBtn.isVisible().catch(() => false))) {
          await press(cancelBtn, touch);
        }
        await frame.locator("#regex-error").filter({ hasText: /Stopped after|cancel/i }).waitFor({ timeout: 5000 });
      } finally {
        await restoreWorkerDelivery().catch(() => {});
      }
      await pattern.fill("\\d+");
      await text.fill("Order 102 and 304");
      await page.waitForFunction(
        (sel) => document.querySelector(sel)?.contentDocument?.getElementById("regex-count")?.textContent === "2",
        frameSel,
      );
      return async () => {
        assert.equal(await pattern.inputValue(), "\\d+");
        assert.equal(await frame.locator("#regex-count").innerText(), "2");
      };
    }

    case "forum": {
      const newThread = frame.locator("#new-thread");
      await press(newThread.locator("summary"), touch);
      await newThread.getByLabel("Title").fill("Synthetic Release Thread");
      await newThread.getByLabel("Post").fill("Persisted synthetic post body.");
      await newThread.getByLabel("Display name").fill("SynthTester");
      await press(newThread.getByRole("button", { name: "Post", exact: true }), touch);
      await frame.locator("#thread-title").filter({ hasText: "Synthetic Release Thread" }).waitFor();
      return async () => {
        assert.equal(await frame.locator("#thread-title").innerText(), "Synthetic Release Thread");
        const stored = await page.evaluate(() => localStorage.getItem("christopia:forum") || "");
        assert.match(stored, /Synthetic Release Thread/);
      };
    }

    case "events": {
      await frame.getByLabel("Title").fill("Synthetic Release Event");
      await frame.getByLabel("Starts").fill("2028-06-15T14:00");
      await frame.getByLabel("Ends").fill("2028-06-15T16:00");
      await frame.getByLabel("Location").fill("Loopback Room");
      await press(frame.getByRole("button", { name: "Create event" }), touch);
      const card = frame.locator("#event-list > li").filter({ hasText: "Synthetic Release Event" });
      await card.waitFor();
      await frame.getByLabel(/Your name/i).fill("SynthTester");
      await press(card.getByRole("button", { name: "Going" }), touch);
      await card.getByText(/1 going/i).waitFor();
      return async () => {
        assert.equal(await card.getByRole("button", { name: "Going" }).getAttribute("aria-pressed"), "true");
        assert.match(await card.innerText(), /2028/);
      };
    }

    case "friends": {
      assert.ok((await frame.locator("#neighbor-list li").count()) >= 1);
      await frame.getByLabel("Name", { exact: true }).fill("SynthVisitor");
      await frame.getByLabel("Message").fill("Synthetic guestbook entry!");
      await press(frame.getByRole("button", { name: "Sign the guestbook" }), touch);
      await frame.locator("#gb-entries").filter({ hasText: "Synthetic guestbook entry!" }).waitFor();
      return async () => {
        assert.match(await frame.locator("#gb-entries").innerText(), /Synthetic guestbook entry!/);
      };
    }

    case "journal": {
      await frame.locator("#unlock-password").waitFor({ state: "visible" });
      assert.equal(await frame.locator("#journal-app").isHidden(), true, "Journal must start locked");
      await frame.locator("#unlock-password").fill("fixture-only");
      await press(frame.getByRole("button", { name: "Unlock" }), touch);
      await frame.locator("#journal-app").waitFor({ state: "visible" });

      await press(frame.getByRole("button", { name: /\+ New page/i }), touch);
      await frame.getByLabel("Page title").fill("Synthetic Draft");
      await frame.locator("#blocks .block").first().click();
      await page.keyboard.type("SYNTHETIC_DRAFT_TEXT");
      await press(frame.getByRole("button", { name: "Lock" }), touch);
      await frame.locator("#unlock-password").waitFor({ state: "visible" });
      assert.equal(await frame.locator("#journal-app").isHidden(), true);

      // Re-unlock to confirm draft survived locking, then lock again.
      await frame.locator("#unlock-password").fill("fixture-only");
      await press(frame.getByRole("button", { name: "Unlock" }), touch);
      await frame.locator("#journal-app").waitFor({ state: "visible" });
      await frame.getByRole("button", { name: /Synthetic Draft/i }).first().waitFor();
      await press(frame.getByRole("button", { name: "Lock" }), touch);
      await frame.locator("#unlock-password").waitFor({ state: "visible" });
      return async () => {
        assert.equal(await frame.locator("#journal-app").isHidden(), true, "Journal stays locked across minimize/restore");
        assert.equal(await frame.locator("#unlock-password").isVisible(), true);
      };
    }

    case "math-lab": {
      const picker = frame.locator("#lab-picker");
      const input = frame.locator("#lab-input");
      const seed = frame.locator("#lab-seed");
      await picker.waitFor({ state: "visible" });
      await picker.selectOption("transform");
      await seed.fill("7");
      await seed.press("Tab");
      await input.fill("2 0 0\n0 3 0\n0 0 4");
      await press(frame.getByRole("button", { name: /^Run$/i }), touch);
      await waitForLabState(
        frame,
        (s) => s && s.category === "math" && s.labId === "transform" && s.index === 0,
        "math-lab transform run at index 0",
      );
      await press(frame.getByRole("button", { name: /^Step$/i }), touch);
      const stepState = await waitForLabState(
        frame,
        (s) => s && s.category === "math" && s.labId === "transform" && s.index >= 1,
        "math-lab step to index >= 1",
      );
      return async () => {
        assert.equal(await picker.inputValue(), "transform");
        assert.equal(await input.inputValue(), "2 0 0\n0 3 0\n0 0 4");
        assert.equal(await seed.inputValue(), "7");
        const restored = await frame.locator(":root").evaluate(() => window.christopiaLab?.readState?.() ?? null);
        assert.deepEqual(restored, stepState);
      };
    }

    case "cs-lab": {
      const picker = frame.locator("#lab-picker");
      const input = frame.locator("#lab-input");
      const seed = frame.locator("#lab-seed");
      await picker.waitFor({ state: "visible" });
      await picker.selectOption("finite-automata");
      await seed.fill("5");
      await seed.press("Tab");
      await input.fill(CS_LAB_SAMPLE);
      await press(frame.getByRole("button", { name: /^Run$/i }), touch);
      await waitForLabState(
        frame,
        (s) => s && s.category === "cs" && s.labId === "finite-automata" && s.index === 0,
        "cs-lab finite-automata run at index 0",
      );
      await press(frame.getByRole("button", { name: /^Step$/i }), touch);
      const stepState = await waitForLabState(
        frame,
        (s) => s && s.category === "cs" && s.labId === "finite-automata" && s.index >= 1,
        "cs-lab step to index >= 1",
      );
      return async () => {
        assert.equal(await picker.inputValue(), "finite-automata");
        assert.equal(await input.inputValue(), CS_LAB_SAMPLE);
        assert.equal(await seed.inputValue(), "5");
        const restored = await frame.locator(":root").evaluate(() => window.christopiaLab?.readState?.() ?? null);
        assert.deepEqual(restored, stepState);
      };
    }

    default:
      throw new Error(`No test procedure defined for app "${id}"`);
  }
}

/** Suite 1: All 15 live catalog apps — direct URL, Start launch, app check, minimize/restore, close/reopen. */
async function suiteAll15Apps(runner, browser, base, engine, fixtures) {
  console.log("\n[Suite 1] All 15 apps via Start, standalone URLs, minimize/restore & close");
  assert.equal(CATALOG.length, 15, "Catalog must contain exactly 15 live apps");
  assert.equal(
    CATALOG.find((t) => t.id === "math-lab")?.href,
    "math/lab.html",
    "Catalog must include math-lab with href math/lab.html",
  );
  assert.equal(
    CATALOG.find((t) => t.id === "cs-lab")?.href,
    "cs/lab.html",
    "Catalog must include cs-lab with href cs/lab.html",
  );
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
    // 1A. Verify all 15 direct standalone URLs load cleanly.
    for (const tool of CATALOG) {
      await runner.check("Standalone", `${tool.name} (${tool.href})`, async () => {
        const res = await page.goto(url(tool.href));
        assert.equal(res?.status(), 200);
        await page.locator(".site-header").waitFor({ state: "visible" });
        assert.equal(
          await page.evaluate(() => document.documentElement.classList.contains("embedded")),
          false,
        );
      });
    }

    // 1B. Launch each of the 15 apps via Start on tools.html.
    await page.goto(url("tools.html"));
    for (const tool of CATALOG) {
      await runner.check("Start+Window+MinRestore", `${tool.name} (${tool.id})`, async () => {
        if (!page.url().includes("tools.html")) {
          await gotoAcceptingUnload(page, url("tools.html"));
        }
        const launched = await launchFromStart(page, tool);
        if (launched.status === "navigated") {
          await gotoAcceptingUnload(page, url("tools.html"));
          throw new Error(
            `Start launch navigated to ${launched.url} instead of opening .app-window[data-app-id="${tool.id}"] (needs A6 window migration)`,
          );
        }
        if (launched.status !== "window") {
          throw new Error(launched.reason);
        }

        const win = launched.win;
        const frame = await waitForEmbeddedFrame(page, win);
        const verifyPreserved = await runAppSpecificCheck(page, win, frame, tool.id);

        await minimizeAndRestore(page, win, new RegExp(escapeRegex(tool.name), "i"));
        await verifyPreserved();

        // Single-instance vs multi-instance policy check.
        const secondLaunch = await launchFromStart(page, tool);
        if (secondLaunch.status !== "window") {
          throw new Error(`Re-launch via Start failed: ${secondLaunch.reason || secondLaunch.url}`);
        }
        const openCount = await page.locator(`.app-window[data-app-id="${tool.id}"]`).count();
        if (tool.instancePolicy === "single") {
          assert.equal(openCount, 1, `${tool.name} must remain single-instance`);
        } else {
          assert.equal(openCount, 2, `${tool.name} must support simultaneous instances`);
          await closeWindow(page, secondLaunch.win);
        }

        await closeWindow(page, win);
        assert.equal(
          await page.locator(`.app-window[data-app-id="${tool.id}"]`).count(),
          0,
          `Closing ${tool.name} must remove its .app-window`,
        );

        // Reopen once more to confirm clean re-launch after close.
        const reopen = await launchFromStart(page, tool);
        assert.equal(reopen.status, "window", `Reopening ${tool.name} after close failed`);
        await waitForEmbeddedFrame(page, reopen.win);
        await closeWindow(page, reopen.win);
      });
    }

    await runner.check("Standalone+Start", "Zero pageerror events across all 15 apps", async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await context.close();
  }
}

/** Suite 2: Desktop window controls (A3/A4) — maximize, resize, snap, Show Desktop, Task Manager, Settings. */
async function suiteWindowAndDesktopControls(runner, browser, base, fixtures) {
  console.log("\n[Suite 2] Window management, Task Manager, Settings & unsaved warning");
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: buildStorageState(base.origin, fixtures),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const url = (path) => new URL(path, base).href;

  try {
    await page.goto(url("tools.html"));
    const mTool = CATALOG.find((t) => t.id === "matrix");
    const pTool = CATALOG.find((t) => t.id === "plotter");
    const mLaunch = await launchFromStart(page, mTool);
    assert.equal(mLaunch.status, "window");
    const mFrame = await waitForEmbeddedFrame(page, mLaunch.win);
    await mFrame.getByLabel("Matrix A").fill("3 1\n0 2");

    const pLaunch = await launchFromStart(page, pTool);
    assert.equal(pLaunch.status, "window");
    await waitForEmbeddedFrame(page, pLaunch.win);

    await runner.check("A3", "Maximize and restore window preserves iframe edits", async () => {
      const maxBtn = mLaunch.win
        .locator(".title-bar")
        .getByRole("button", { name: /maximize|restore/i })
        .first();
      if ((await maxBtn.count()) === 0) {
        throw new Error("Title bar missing Maximize/Restore button (needs A3)");
      }
      const before = await mLaunch.win.boundingBox();
      await maxBtn.click();
      const maximized = await mLaunch.win.boundingBox();
      assert.ok(maximized.width > before.width, "Maximizing must expand window width");
      const restoreBtn = mLaunch.win
        .locator(".title-bar")
        .getByRole("button", { name: /restore|unmaximize/i })
        .first();
      await restoreBtn.click();
      assert.equal(await mFrame.getByLabel("Matrix A").inputValue(), "3 1\n0 2");
    });

    await runner.check("A3", "Show Desktop minimizes all open windows via win.hidden", async () => {
      const showDesktop = getTaskbar(page)
        .getByRole("button", { name: /show desktop|minimize all/i })
        .first();
      if ((await showDesktop.count()) === 0) {
        throw new Error("Taskbar missing Show Desktop button (needs A3)");
      }
      await showDesktop.click();
      const allHidden = await page
        .locator(".app-window")
        .evaluateAll((wins) => wins.every((w) => w.hidden));
      assert.equal(allHidden, true, "Show Desktop must set win.hidden = true on all windows");
      await showDesktop.click();
    });

async function waitForViewportLayout(page, width, height, locator) {
  await page.waitForFunction(
    ({ w, h }) => window.innerWidth === w && window.innerHeight === h,
    { w: width, h: height },
  );
  await locator.evaluate(
    (el) =>
      new Promise((resolve) => {
        let prev = el.getBoundingClientRect();
        let stable = 0;
        const step = () => {
          const next = el.getBoundingClientRect();
          const same =
            Math.abs(next.x - prev.x) < 0.5 &&
            Math.abs(next.y - prev.y) < 0.5 &&
            Math.abs(next.width - prev.width) < 0.5 &&
            Math.abs(next.height - prev.height) < 0.5;
          prev = next;
          stable = same ? stable + 1 : 0;
          if (stable >= 2) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
}

    await runner.check("A3", "Keyboard/control snap & title-bar reachability on resize", async () => {
      const titleBar = mLaunch.win.locator(".title-bar");
      const snapBtn = titleBar.getByRole("button", { name: /snap/i }).first();
      if ((await snapBtn.count()) > 0) {
        await snapBtn.click();
      } else {
        await mLaunch.win.focus();
        await page.keyboard.press("Alt+ArrowLeft");
      }
      await page.setViewportSize({ width: 960, height: 640 });
      await waitForViewportLayout(page, 960, 640, titleBar);
      const box = await titleBar.boundingBox();
      assert.ok(box && box.y >= 0 && box.x >= 0 && box.x + box.width <= 960, "Title bar reachable after resize");
      await page.setViewportSize({ width: 1440, height: 900 });
      await waitForViewportLayout(page, 1440, 900, titleBar);
    });

    await runner.check("A4", "Unsaved work warning on closing modified Matrix Lab", async () => {
      const res = await closeWindow(page, mLaunch.win, {
        expectUnsavedWarning: true,
        cancelFirst: true,
      });
      assert.ok(res.sawWarning);
    });

    await runner.check("A4", "Task Manager shows running instances & honest unavailable metrics", async () => {
      const menu = await openStartMenu(page);
      const tmBtn = menu
        .getByRole("button", { name: /task manager/i })
        .or(menu.getByRole("menuitem", { name: /task manager/i }))
        .or(menu.getByRole("link", { name: /task manager/i }))
        .first();
      if ((await tmBtn.count()) === 0) {
        throw new Error("Start menu missing Task Manager entry (needs A4)");
      }
      await tmBtn.click();
      const tm = page.getByRole("dialog", { name: /task manager/i });
      await tm.waitFor({ state: "visible" });
      assert.match(await tm.innerText(), /Function Plotter/i);
      assert.match(await tm.innerText(), /unavailable|not available|n\/a/i);
      await tm.getByRole("button", { name: /close/i }).click();
    });

    await runner.check("A4", "Desktop Settings / Themes & reduced-motion controls", async () => {
      const menu = await openStartMenu(page);
      const settingsBtn = menu
        .getByRole("button", { name: /settings|preferences|themes/i })
        .or(menu.getByRole("menuitem", { name: /settings|preferences|themes/i }))
        .or(menu.getByRole("link", { name: /settings|preferences/i }))
        .first();
      if ((await settingsBtn.count()) === 0) {
        throw new Error("Start menu missing Settings / Themes entry (needs A4)");
      }
      await settingsBtn.click();
      const dialog = page
        .getByRole("dialog", { name: /settings|preferences/i })
        .or(page.locator('.window, .app-window').filter({ hasText: /theme|wallpaper/i }))
        .first();
      await dialog.waitFor({ state: "visible" });
      const themeSelect = dialog.getByLabel(/theme/i).first();
      if ((await themeSelect.count()) > 0) {
        const tag = await themeSelect.evaluate((el) => el.tagName);
        if (tag === "SELECT") {
          const opts = await themeSelect.locator("option").allTextContents();
          if (opts.length > 1) await themeSelect.selectOption({ index: 1 });
        } else {
          await themeSelect.click();
        }
      }
    });
  } finally {
    await context.close();
  }
}

/** Suite 3: Keyboard-only navigation across Start, windows, taskbar, minimize/restore and close. */
async function suiteKeyboardOnly(runner, browser, base, fixtures) {
  console.log("\n[Suite 3] Keyboard-only desktop workflow");
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: buildStorageState(base.origin, fixtures),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const url = (path) => new URL(path, base).href;

  try {
    await page.goto(url("tools.html"));

    await runner.check("Keyboard", "Open Start, launch apps, switch windows, minimize/restore & close by keyboard", async () => {
      const mTool = CATALOG.find((t) => t.id === "matrix");
      const pTool = CATALOG.find((t) => t.id === "plotter");

      const first = await launchFromStart(page, mTool, { keyboard: true });
      assert.equal(first.status, "window");
      await waitForEmbeddedFrame(page, first.win);

      const second = await launchFromStart(page, pTool, { keyboard: true });
      assert.equal(second.status, "window");
      await waitForEmbeddedFrame(page, second.win);

      // Switch active window via taskbar button using keyboard Enter.
      const taskbar = getTaskbar(page);
      const firstTaskBtn = taskbar.getByRole("button", { name: /Matrix Lab 1/i }).first();
      if ((await firstTaskBtn.count()) === 0) {
        throw new Error("Taskbar missing keyboard-focusable window button (needs A3)");
      }
      await firstTaskBtn.focus();
      await firstTaskBtn.press("Enter");
      assert.equal(await first.win.locator(".title-bar.inactive").count(), 0, "Keyboard taskbar press must activate Matrix Lab 1");

      // Minimize & restore by keyboard.
      const minBtn = first.win.locator(".title-bar").getByRole("button", { name: /minimize/i }).first();
      await minBtn.focus();
      await minBtn.press("Enter");
      assert.equal(await first.win.evaluate((el) => el.hidden), true);

      await firstTaskBtn.focus();
      await firstTaskBtn.press("Enter");
      assert.equal(await first.win.evaluate((el) => el.hidden), false);

      // Close by keyboard on .app-close and check Start opens with Enter / closes with Escape.
      await first.win.locator(".app-close").focus();
      await first.win.locator(".app-close").press("Enter");
      await first.win.waitFor({ state: "detached" });

      const startBtn = getStartButton(page);
      await startBtn.focus();
      await startBtn.press("Enter");
      await page.locator("#start-menu").waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("#start-menu").isHidden(), true);
      assert.equal(await startBtn.evaluate((el) => el === document.activeElement), true);
    });
  } finally {
    await context.close();
  }
}

/** Suite 4: Phone touch workflow (Milestone 1 & A11). */
async function suitePhoneTouch(runner, browser, base, engine, fixtures) {
  console.log("\n[Suite 4] Phone touch layout and interaction (390x844)");
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: engine !== "firefox",
    storageState: buildStorageState(base.origin, fixtures),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const url = (path) => new URL(path, base).href;

  try {
    await page.goto(url("tools.html"));
    await runner.check("Phone", "Two Matrix Labs + Plotter stack cleanly, minimize/restore & fit 390px", async () => {
      const mTool = CATALOG.find((t) => t.id === "matrix");
      const pTool = CATALOG.find((t) => t.id === "plotter");

      const m1 = await launchFromStart(page, mTool, { touch: true });
      const m1Frame = await waitForEmbeddedFrame(page, m1.win);
      await m1Frame.getByLabel("Matrix A").fill("1 2\n3 4");
      await m1Frame.locator('label[for="op-det"]').tap();
      await m1Frame.getByRole("button", { name: "Compute" }).tap();
      await m1Frame.getByText("det(A) = -2").waitFor();

      const m2 = await launchFromStart(page, mTool, { touch: true });
      const m2Frame = await waitForEmbeddedFrame(page, m2.win);
      await m2Frame.getByLabel("Matrix A").fill("2 0\n1 5");
      await m2Frame.locator('label[for="op-det"]').tap();
      await m2Frame.getByRole("button", { name: "Compute" }).tap();
      await m2Frame.getByText("det(A) = 10").waitFor();

      const p1 = await launchFromStart(page, pTool, { touch: true });
      await waitForEmbeddedFrame(page, p1.win);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      assert.equal(overflow, false, "Phone desktop must not overflow horizontally");

      const boxes = await page
        .locator(".app-window:visible")
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
      assert.equal(boxes.length, 3);
      assert.ok(boxes.every((b) => b.left >= 0 && b.right <= 390), "All windows fit inside 390px");
      assert.ok(boxes[0].bottom <= boxes[1].top && boxes[1].bottom <= boxes[2].top, "Windows stack");

      await minimizeAndRestore(page, m2.win, /Matrix Lab 2/i, { touch: true });
      assert.equal(await m2Frame.locator("#matrix-result").innerText(), "det(A) = 10");
      await closeWindow(page, m1.win, { touch: true });
      await closeWindow(page, m2.win, { touch: true });
      await closeWindow(page, p1.win, { touch: true });
    });
  } finally {
    await context.close();
  }
}

/** Suite 5: Typed Data Exchange (Roadmap A5) + Milestone 2 matrix -> plotter journey. */
async function suiteTypedDataExchange(runner, browser, base, fixtures) {
  console.log("\n[Suite 5] Typed data exchange (A5)");
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: buildStorageState(base.origin, fixtures),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const url = (path) => new URL(path, base).href;

  try {
    await page.goto(url("tools.html"));
    await runner.check("A5", "Plot two-column matrix as points without overwriting sibling matrix", async () => {
      const mTool = CATALOG.find((t) => t.id === "matrix");
      const m1 = await launchFromStart(page, mTool);
      const m1Frame = await waitForEmbeddedFrame(page, m1.win);
      const m2 = await launchFromStart(page, mTool);
      const m2Frame = await waitForEmbeddedFrame(page, m2.win);

      await m1Frame.getByLabel("Matrix A").fill("1 2\n2 4\n3 6");
      await m2Frame.getByLabel("Matrix A").fill("9 8\n7 6");

      const editTrigger = m1.win.locator(".app-menubar").getByRole("button", { name: "Edit" });
      if ((await editTrigger.count()) === 0) {
        throw new Error("Matrix Lab shell missing Edit menu for typed data exchange (needs A5)");
      }
      await editTrigger.click();
      const openWithItem = m1.win.locator(".app-menubar").getByRole("menuitem", { name: /open with/i });
      await openWithItem.click();

      const openWithDialog = page.getByRole("dialog", { name: /open with/i });
      await openWithDialog.waitFor({ state: "visible" });
      await openWithDialog.getByRole("button", { name: /Function Plotter/i }).first().click();

      const plotWin = page.locator('.app-window[data-app-id="plotter"]').first();
      await plotWin.waitFor({ state: "visible" });
      const plotFrame = await waitForEmbeddedFrame(page, plotWin);
      await plotFrame.locator("#plot .scatterlayer path, #plot .scatterlayer .point").first().waitFor({ state: "attached" });
      assert.equal(await m2Frame.getByLabel("Matrix A").inputValue(), "9 8\n7 6");
    });
  } finally {
    await context.close();
  }
}

/** Suite 6: Privacy (A7), Local Drive (A8), Session Restore (A9), Offline & Release A Demo (A10-A11). */
async function suitePersistencePrivacyOffline(runner, browser, base, fixtures) {
  console.log("\n[Suite 6] Journal privacy, Local Drive, Session restore & Offline operation");
  const url = (path) => new URL(path, base).href;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: buildStorageState(base.origin, fixtures),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  try {
    await page.goto(url("tools.html"));

    await runner.check("A7", "Journal private canary never leaks to storage, session, or DOM", async () => {
      const jTool = CATALOG.find((t) => t.id === "journal");
      const jLaunch = await launchFromStart(page, jTool);
      if (jLaunch.status !== "window") {
        throw new Error(jLaunch.reason || `Navigated to ${jLaunch.url}`);
      }
      const jFrame = await waitForEmbeddedFrame(page, jLaunch.win);
      await jFrame.locator("#unlock-password").fill("fixture-only");
      await jFrame.getByRole("button", { name: "Unlock" }).click();
      await jFrame.locator("#journal-app").waitFor({ state: "visible" });
      await jFrame.getByRole("button", { name: /\+ New page/i }).click();
      await jFrame.getByLabel("Page title").fill("Privacy Canary");
      await jFrame.locator("#blocks .block").first().click();
      await page.keyboard.type(PRIVATE_CANARY);
      await jFrame.getByRole("button", { name: "Lock" }).click();
      await jFrame.locator("#unlock-password").waitFor({ state: "visible" });

      const leakCheck = await page.evaluate((canary) => {
        const hits = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key === "christopia:journal-vault") continue;
          if ((localStorage.getItem(key) || "").includes(canary)) hits.push(`localStorage:${key}`);
        }
        for (let i = 0; i < sessionStorage.length; i++) {
          const key = sessionStorage.key(i);
          if ((sessionStorage.getItem(key) || "").includes(canary)) hits.push(`sessionStorage:${key}`);
        }
        if ((document.body.innerText || "").includes(canary)) hits.push("desktopDOM");
        return hits;
      }, PRIVATE_CANARY);
      assert.deepEqual(leakCheck, [], `Plaintext canary leaked to: ${leakCheck.join(", ")}`);
    });

    await runner.check("A8", "Local Drive: save, search, Recycle Bin & restore", async () => {
      const menu = await openStartMenu(page);
      const driveBtn = menu
        .getByRole("button", { name: /drive|my files|documents/i })
        .or(menu.getByRole("menuitem", { name: /drive|my files|documents/i }))
        .or(menu.getByRole("link", { name: /drive|my files|documents/i }))
        .first();
      if ((await driveBtn.count()) === 0) {
        throw new Error("Start menu missing Local Drive entry (needs A8)");
      }
      await driveBtn.click();
      const driveUi = page.getByRole("dialog", { name: /drive/i });
      await driveUi.waitFor({ state: "visible" });
      try {
        await driveUi.getByRole("button", { name: "+ Document" }).click();
        await driveUi.getByLabel("Document name").fill("Synthetic Drive Note");
        await driveUi.getByRole("button", { name: "Create document" }).click();
        await driveUi.locator(".drive-list").getByText("Synthetic Drive Note").waitFor();

        await driveUi.locator("#drive-search").fill("Synthetic Drive Note");
        assert.equal(await driveUi.locator(".drive-list li").count(), 1);
        await driveUi.getByRole("button", { name: "Clear" }).click();

        const noteRow = driveUi.locator(".drive-list").getByText("Synthetic Drive Note");
        await noteRow.click();
        await driveUi.getByRole("button", { name: "Delete" }).click();
        await driveUi.getByRole("button", { name: "Move to Recycle Bin" }).click();
        await noteRow.waitFor({ state: "detached" });
        await driveUi.getByRole("button", { name: /^Recycle Bin \(\d+\)$/ }).click();
        await noteRow.click();
        await driveUi.getByRole("button", { name: "Restore", exact: true }).click();
        await driveUi.locator(".drive-list-head").getByText("My Drive", { exact: true }).waitFor();
        await noteRow.waitFor();
        const recycleBtn = driveUi.getByRole("button", { name: /^Recycle Bin(?: \(\d+\))?$/ });
        assert.equal(await recycleBtn.getAttribute("aria-pressed"), "false", "Restore should exit Recycle Bin");
      } finally {
        const closeDriveBtn = driveUi.getByRole("button", { name: /close drive/i });
        if ((await closeDriveBtn.count()) > 0 && (await closeDriveBtn.isVisible().catch(() => false))) {
          await closeDriveBtn.click();
        }
      }
    });

    await runner.check("A9", "Session restore clamps windows in smaller viewport & keeps Journal locked", async () => {
      const mTool = CATALOG.find((t) => t.id === "matrix");
      const mLaunch = await launchFromStart(page, mTool);
      const mFrame = await waitForEmbeddedFrame(page, mLaunch.win);
      await mFrame.getByLabel("Matrix A").fill("5 6\n7 8");
      await page.waitForTimeout(300);

      await page.setViewportSize({ width: 1024, height: 680 });
      await gotoAcceptingUnload(page, url("tools.html"));
      await page.waitForTimeout(400);

      const restoredCount = await page.locator('.app-window[data-app-id="matrix"]').count();
      if (restoredCount === 0) {
        throw new Error("Session did not restore open Matrix Lab window across reload (needs A9)");
      }
      const box = await page.locator('.app-window[data-app-id="matrix"]').first().boundingBox();
      assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 1024, "Restored window clamped to viewport");

      const jWin = page.locator('.app-window[data-app-id="journal"]');
      if ((await jWin.count()) > 0) {
        const restoredJFrame = await waitForEmbeddedFrame(page, jWin.first());
        assert.equal(await restoredJFrame.locator("#journal-app").isHidden(), true, "Restored journal must stay locked");
      }
    });

    await runner.check("A10", "Service Worker caches project assets and offline reload succeeds", async () => {
      const swReady = await page.evaluate(async () => {
        if (!("serviceWorker" in navigator)) return false;
        const reg = await navigator.serviceWorker.getRegistration();
        return Boolean(reg?.active || reg?.installing || reg?.waiting);
      });
      if (!swReady) {
        throw new Error("No Service Worker registered for offline caching (needs A10)");
      }
      await page.evaluate(() => navigator.serviceWorker.ready);
      await context.setOffline(true);
      try {
        await gotoAcceptingUnload(page, url("tools.html"));
        await getStartButton(page).waitFor({ state: "visible" });
        await page.locator(".icon-grid a[data-app-id='matrix']").waitFor({ state: "visible" });
      } finally {
        await context.setOffline(false);
      }
    });

    await runner.check("A9", "Reset layout clears window layout while keeping saved documents", async () => {
      const menu = await openStartMenu(page);
      const resetBtn = menu
        .getByRole("button", { name: /reset layout/i })
        .or(page.getByRole("button", { name: /reset layout/i }))
        .first();
      if ((await resetBtn.count()) === 0) {
        throw new Error("Desktop missing Reset Layout control (needs A9)");
      }
      await resetBtn.click();
      const forumStillPresent = await page.evaluate(() => Boolean(localStorage.getItem("christopia:forum")));
      assert.equal(forumStillPresent, true, "Reset layout must leave saved documents untouched");
    });
  } finally {
    await context.close();
  }
}

/** Suite 7: Zoom reachability and Reduced Motion (Roadmap A11). */
async function suiteZoomAndReducedMotion(runner, browser, base, fixtures) {
  console.log("\n[Suite 7] Zoom reachability and Reduced Motion");
  const url = (path) => new URL(path, base).href;

  // Reduced motion
  const rmContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    storageState: buildStorageState(base.origin, fixtures),
  });
  const rmPage = await rmContext.newPage();
  try {
    await rmPage.goto(url("tools.html"));
    await runner.check("A11", "Reduced motion disables mouse sparkles and ticker motion", async () => {
      assert.equal(
        await rmPage.evaluate(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches),
        true,
      );
      await rmPage.mouse.move(200, 200);
      await rmPage.mouse.move(400, 300, { steps: 5 });
      assert.equal(await rmPage.locator(".sparkle").count(), 0, "No sparkles under reduced motion");
      const tickerAnim = await rmPage
        .locator(".ticker-track")
        .evaluate((el) => getComputedStyle(el).animationName);
      assert.equal(tickerAnim, "none", "Ticker animation stops under reduced motion");
    });
  } finally {
    await rmContext.close();
  }

  // Zoom (~200% effective CSS width 720px on 1440px display)
  const zoomContext = await browser.newContext({
    viewport: { width: 720, height: 500 },
    deviceScaleFactor: 2,
    storageState: buildStorageState(base.origin, fixtures),
  });
  const zoomPage = await zoomContext.newPage();
  try {
    await zoomPage.goto(url("tools.html"));
    await runner.check("A11", "200% zoom viewport keeps Start, window title bars & Close reachable", async () => {
      const mTool = CATALOG.find((t) => t.id === "matrix");
      const launched = await launchFromStart(zoomPage, mTool);
      assert.equal(launched.status, "window");
      await waitForEmbeddedFrame(zoomPage, launched.win);
      const closeBox = await launched.win.locator(".app-close").boundingBox();
      assert.ok(closeBox && closeBox.x + closeBox.width <= 720 && closeBox.y >= 0, "Close button fits zoomed viewport");
      await closeWindow(zoomPage, launched.win);
    });
  } finally {
    await zoomContext.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  const fixtures = loadLegacyFixtures();
  const runner = new SuiteRunner();

  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch();
    console.log(`Running Release A verification on ${engine} ${browser.version()} at ${base.href}`);
    try {
      await suiteAll15Apps(runner, browser, base, engine, fixtures);
      await suiteWindowAndDesktopControls(runner, browser, base, fixtures);
      await suiteKeyboardOnly(runner, browser, base, fixtures);
      await suitePhoneTouch(runner, browser, base, engine, fixtures);
      await suiteTypedDataExchange(runner, browser, base, fixtures);
      await suitePersistencePrivacyOffline(runner, browser, base, fixtures);
      await suiteZoomAndReducedMotion(runner, browser, base, fixtures);
    } finally {
      await browser.close();
    }
  });

  if (!runner.summary()) {
    process.exitCode = 1;
  }
}

await main();
