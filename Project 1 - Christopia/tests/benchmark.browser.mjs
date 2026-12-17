// Reproducible Astra desktop benchmark (Roadmap A11):
// - Warm local launch time (Navigation Timing + usable desktop)
// - 50 window switches (p95 latency, target <= 100 ms)
// - 10-window animation frame intervals (requestAnimationFrame deltas)
// - 30 open/close cycles checking for leaked app Workers or timers
//
// Usage:
//   NODE_PATH=/tmp/christopia-release.GWCukG/node_modules node tests/benchmark.browser.mjs
//   NODE_PATH=/tmp/christopia-release.GWCukG/node_modules node tests/benchmark.browser.mjs --smoke
//   PLAYWRIGHT_BROWSER=webkit node tests/benchmark.browser.mjs --json
import assert from "node:assert/strict";
import os from "node:os";
import {
  CATALOG,
  closeWindow,
  getStartButton,
  getTaskbar,
  launchFromStart,
  loadPlaywright,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const args = new Set(process.argv.slice(2));
const SMOKE = args.has("--smoke") || process.env.BENCH_SMOKE === "1";
const JSON_OUT = args.has("--json");

const CONFIG = {
  warmRuns: SMOKE ? 1 : Number(process.env.BENCH_WARM_RUNS || 3),
  switches: SMOKE ? 5 : Number(process.env.BENCH_SWITCHES || 50),
  frameWindows: 10,
  frameSamples: SMOKE ? 15 : Number(process.env.BENCH_FRAMES || 60),
  cycles: SMOKE ? 3 : Number(process.env.BENCH_CYCLES || 30),
};

const VIEWPORT = { width: 1440, height: 900 };

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarize(values) {
  if (!values.length) {
    return { count: 0, min: 0, median: 0, mean: 0, p95: 0, max: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((acc, v) => acc + v, 0);
  return {
    count: values.length,
    min: Number(sorted[0].toFixed(2)),
    median: Number(percentile(sorted, 50).toFixed(2)),
    mean: Number((sum / values.length).toFixed(2)),
    p95: Number(percentile(sorted, 95).toFixed(2)),
    max: Number(sorted[sorted.length - 1].toFixed(2)),
  };
}

function toolById(id) {
  const tool = CATALOG.find((item) => item.id === id);
  if (!tool) throw new Error(`Catalog missing tool "${id}"`);
  return tool;
}

async function measureWarmLaunch(context, baseUrl) {
  const toolsUrl = new URL("tools.html", baseUrl).href;
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  // Cold prime in this context so browser cache is warm for subsequent loads.
  await page.goto(toolsUrl, { waitUntil: "load" });
  await getStartButton(page).waitFor({ state: "visible" });

  const dclRuns = [];
  const usableRuns = [];
  for (let i = 0; i < CONFIG.warmRuns; i++) {
    const start = performance.now();
    await page.goto(toolsUrl, { waitUntil: "load" });
    await getStartButton(page).waitFor({ state: "visible" });
    await getTaskbar(page).waitFor({ state: "visible" });
    const usableMs = performance.now() - start;
    const dclMs = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      return nav ? nav.domContentLoadedEventEnd : 0;
    });
    usableRuns.push(usableMs);
    dclRuns.push(dclMs);
  }

  await page.close();
  return {
    dcl: summarize(dclRuns),
    usable: summarize(usableRuns),
    dclRuns: dclRuns.map((v) => Number(v.toFixed(2))),
    usableRuns: usableRuns.map((v) => Number(v.toFixed(2))),
    targetMs: 2000,
    ok: percentile(usableRuns, 50) <= 2000,
  };
}

async function measureWindowSwitches(context, baseUrl) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
  await getStartButton(page).waitFor({ state: "visible" });

  const appIds = ["matrix", "latex", "sorting"];
  const windows = [];
  for (const id of appIds) {
    const launched = await launchFromStart(page, toolById(id));
    assert.equal(launched.status, "window", `Expected window for ${id}`);
    await waitForEmbeddedFrame(page, launched.win);
    const title = await launched.win.locator(".title-bar-text").innerText();
    windows.push({ win: launched.win, title: title.trim() });
  }

  const taskbar = getTaskbar(page);
  const latencies = [];
  for (let i = 0; i < CONFIG.switches; i++) {
    const target = windows[i % windows.length];
    const btn = taskbar.getByRole("button", { name: target.title }).first();
    const start = performance.now();
    await btn.click();
    await target.win.locator(".title-bar:not(.inactive)").waitFor({ state: "attached" });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
    latencies.push(performance.now() - start);
  }

  await page.close();
  const stats = summarize(latencies);
  return {
    ...stats,
    targetP95Ms: 100,
    ok: stats.p95 <= 100,
  };
}

async function measureTenWindowFrames(context, baseUrl) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
  await getStartButton(page).waitFor({ state: "visible" });

  const appIds = [
    "matrix",
    "matrix",
    "latex",
    "sorting",
    "structures",
    "graphs",
    "bigo",
    "regex",
    "plotter",
    "scanner",
  ].slice(0, CONFIG.frameWindows);

  const launchedWins = [];
  for (const id of appIds) {
    const launched = await launchFromStart(page, toolById(id));
    assert.equal(launched.status, "window", `Expected window for ${id}`);
    await waitForEmbeddedFrame(page, launched.win);
    launchedWins.push(launched.win);
  }
  assert.equal(await page.locator(".app-window").count(), CONFIG.frameWindows);

  const intervals = await page.evaluate(
    (sampleCount) =>
      new Promise((resolve) => {
        const deltas = [];
        let last = performance.now();
        let count = 0;
        function step(now) {
          if (count > 0) deltas.push(now - last);
          last = now;
          count++;
          if (count <= sampleCount) requestAnimationFrame(step);
          else resolve(deltas);
        }
        requestAnimationFrame(step);
      }),
    CONFIG.frameSamples,
  );

  await page.close();
  const stats = summarize(intervals);
  const over16ms = intervals.filter((d) => d > 16.7).length;
  const over50ms = intervals.filter((d) => d > 50).length;
  return {
    windows: CONFIG.frameWindows,
    ...stats,
    over16ms,
    over50ms,
  };
}

async function measureCleanupCycles(context, baseUrl) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  // Instrument Worker, setTimeout, and setInterval in child app iframes (window !== window.top).
  await page.addInitScript(() => {
    if (window === window.top) {
      window.__benchCleanup = {
        workersCreated: 0,
        workersTerminated: 0,
        intervalsCreated: 0,
        intervalsCleared: 0,
        timeoutsCreated: 0,
        timeoutsDoneOrCleared: 0,
        activeWorkers: new Set(),
        activeIntervals: new Set(),
        activeTimeouts: new Set(),
      };
      return;
    }

    let stats;
    try {
      stats = window.top.__benchCleanup;
    } catch {
      return;
    }
    if (!stats) return;

    const NativeWorker = window.Worker;
    if (typeof NativeWorker === "function") {
      window.Worker = function BenchWorker(scriptURL, options) {
        const instance = new NativeWorker(scriptURL, options);
        stats.workersCreated++;
        stats.activeWorkers.add(instance);
        const origTerminate = instance.terminate.bind(instance);
        instance.terminate = function () {
          if (stats.activeWorkers.delete(instance)) {
            stats.workersTerminated++;
          }
          return origTerminate();
        };
        return instance;
      };
      window.Worker.prototype = NativeWorker.prototype;
    }

    const origSetInterval = window.setInterval.bind(window);
    const origClearInterval = window.clearInterval.bind(window);
    window.setInterval = function (fn, delay, ...rest) {
      const id = origSetInterval(fn, delay, ...rest);
      const token = { id, win: window };
      stats.intervalsCreated++;
      stats.activeIntervals.add(token);
      if (!window.__benchIntervalMap) window.__benchIntervalMap = new Map();
      window.__benchIntervalMap.set(id, token);
      return id;
    };
    window.clearInterval = function (id) {
      const token = window.__benchIntervalMap?.get(id);
      if (token && stats.activeIntervals.delete(token)) {
        stats.intervalsCleared++;
        window.__benchIntervalMap.delete(id);
      }
      return origClearInterval(id);
    };

    const origSetTimeout = window.setTimeout.bind(window);
    const origClearTimeout = window.clearTimeout.bind(window);
    window.setTimeout = function (fn, delay, ...rest) {
      let token;
      const wrapped = function (...cbArgs) {
        if (token && stats.activeTimeouts.delete(token)) {
          stats.timeoutsDoneOrCleared++;
          window.__benchTimeoutMap?.delete(token.id);
        }
        return typeof fn === "function" ? fn.apply(this, cbArgs) : undefined;
      };
      const id = origSetTimeout(wrapped, delay, ...rest);
      token = { id, win: window };
      stats.timeoutsCreated++;
      stats.activeTimeouts.add(token);
      if (!window.__benchTimeoutMap) window.__benchTimeoutMap = new Map();
      window.__benchTimeoutMap.set(id, token);
      return id;
    };
    window.clearTimeout = function (id) {
      const token = window.__benchTimeoutMap?.get(id);
      if (token && stats.activeTimeouts.delete(token)) {
        stats.timeoutsDoneOrCleared++;
        window.__benchTimeoutMap.delete(id);
      }
      return origClearTimeout(id);
    };
  });

  await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
  await getStartButton(page).waitFor({ state: "visible" });

  // Alternate Regex Builder (Worker + debounce timer) and Sorting Visualizer (step timer).
  const cycleApps = [toolById("regex"), toolById("sorting")];
  for (let i = 0; i < CONFIG.cycles; i++) {
    const tool = cycleApps[i % cycleApps.length];
    const launched = await launchFromStart(page, tool);
    assert.equal(launched.status, "window", `Cycle ${i + 1}: expected window for ${tool.id}`);
    await waitForEmbeddedFrame(page, launched.win);
    await closeWindow(page, launched.win);
  }

  // Allow any synchronous/microtask cleanup to settle.
  await page.waitForTimeout(50);

  const report = await page.evaluate(() => {
    const s = window.__benchCleanup;
    return {
      workersCreated: s.workersCreated,
      workersTerminated: s.workersTerminated,
      remainingWorkers: s.activeWorkers.size,
      intervalsCreated: s.intervalsCreated,
      intervalsCleared: s.intervalsCleared,
      remainingIntervals: s.activeIntervals.size,
      timeoutsCreated: s.timeoutsCreated,
      timeoutsDoneOrCleared: s.timeoutsDoneOrCleared,
      remainingTimeouts: s.activeTimeouts.size,
    };
  });

  await page.close();
  const ok =
    report.remainingWorkers === 0 &&
    report.remainingIntervals === 0 &&
    report.remainingTimeouts === 0;
  return {
    cycles: CONFIG.cycles,
    ...report,
    ok,
  };
}

async function main() {
  const engine = resolveEngine();
  const pw = loadPlaywright();

  await withLoopbackBase(async (baseUrl) => {
    const browser = await pw[engine].launch({ headless: true });
    try {
      const meta = {
        timestamp: new Date().toISOString(),
        mode: SMOKE ? "smoke" : "full",
        node: process.version,
        platform: `${os.platform()} ${os.release()} ${os.arch()}`,
        cpu: os.cpus()[0]?.model || "unknown",
        cpuCores: os.cpus().length,
        engine,
        browserVersion: browser.version(),
        viewport: `${VIEWPORT.width}x${VIEWPORT.height}`,
      };

      const warmContext = await browser.newContext({ viewport: VIEWPORT });
      const warmLaunch = await measureWarmLaunch(warmContext, baseUrl);
      await warmContext.close();

      const switchContext = await browser.newContext({ viewport: VIEWPORT });
      const windowSwitches = await measureWindowSwitches(switchContext, baseUrl);
      await switchContext.close();

      const frameContext = await browser.newContext({ viewport: VIEWPORT });
      const tenWindowFrames = await measureTenWindowFrames(frameContext, baseUrl);
      await frameContext.close();

      const cleanupContext = await browser.newContext({ viewport: VIEWPORT });
      const cleanupCycles = await measureCleanupCycles(cleanupContext, baseUrl);
      await cleanupContext.close();

      const allPassed = warmLaunch.ok && windowSwitches.ok && cleanupCycles.ok;
      const result = { meta, config: CONFIG, warmLaunch, windowSwitches, tenWindowFrames, cleanupCycles, allPassed };

      if (JSON_OUT) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Astra Benchmark (${meta.mode}) — ${meta.engine} ${meta.browserVersion} on ${meta.platform}`);
        console.log(`CPU: ${meta.cpu} (${meta.cpuCores} cores), Viewport: ${meta.viewport}`);
        console.log(
          `1. Warm launch (${CONFIG.warmRuns} runs): usable median ${warmLaunch.usable.median} ms ` +
            `(DCL median ${warmLaunch.dcl.median} ms) [target <= 2000 ms] -> ${warmLaunch.ok ? "PASS" : "FAIL"}`,
        );
        console.log(
          `2. Window switches (${CONFIG.switches} switches): median ${windowSwitches.median} ms, ` +
            `p95 ${windowSwitches.p95} ms, max ${windowSwitches.max} ms [target p95 <= 100 ms] -> ${windowSwitches.ok ? "PASS" : "FAIL"}`,
        );
        console.log(
          `3. 10-window frame intervals (${tenWindowFrames.count} frames): median ${tenWindowFrames.median} ms, ` +
            `p95 ${tenWindowFrames.p95} ms, max ${tenWindowFrames.max} ms (>16.7ms: ${tenWindowFrames.over16ms}, >50ms: ${tenWindowFrames.over50ms})`,
        );
        console.log(
          `4. Cleanup over ${cleanupCycles.cycles} open/close cycles: ` +
            `workers ${cleanupCycles.workersTerminated}/${cleanupCycles.workersCreated} terminated (remaining ${cleanupCycles.remainingWorkers}), ` +
            `intervals remaining ${cleanupCycles.remainingIntervals}, timeouts remaining ${cleanupCycles.remainingTimeouts} -> ${cleanupCycles.ok ? "PASS" : "FAIL"}`,
        );
      }

      if (!allPassed) process.exitCode = 1;
    } finally {
      await browser.close();
    }
  });
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
