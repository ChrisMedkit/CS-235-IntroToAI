// Reproducible comprehensive performance benchmark for Project 1 - Christopia.
// Measures all 24 pages and major launch workflows across:
//   - Cold Desktop (fresh browser context, empty cache, no SW)
//   - Warm Desktop (repeat visit after SW activation / cache prime)
//   - Cold Mobile (390x844 touch viewport + 4x CPU throttle via CDP)
//   - Offline (SW-controlled context with network offline)
//   - Slow Network (Fast 3G: 1.6 Mbps down / 750 Kbps up / 150ms RTT via CDP)
//
// Usage:
//   NODE_PATH=/tmp/christopia-release.GWCukG/node_modules node tests/perf-benchmark.browser.mjs
//   NODE_PATH=/tmp/christopia-release.GWCukG/node_modules node tests/perf-benchmark.browser.mjs --out /tmp/before.json
//   NODE_PATH=/tmp/christopia-release.GWCukG/node_modules node tests/perf-benchmark.browser.mjs --runs 3
import { createReadStream, existsSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import os from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));

const ALL_PAGES = [
  "index.html",
  "home.html",
  "tools.html",
  "me.html",
  "arcade.html",
  "media.html",
  "assistant.html",
  "math/plotter.html",
  "math/matrix.html",
  "math/latex.html",
  "math/scanner.html",
  "math/lab.html",
  "cs/sorting.html",
  "cs/data-structures.html",
  "cs/graphs.html",
  "cs/big-o.html",
  "cs/regex.html",
  "cs/lab.html",
  "social/index.html",
  "social/forum.html",
  "social/events.html",
  "social/journal.html",
  "social/friends.html",
  "social/online.html",
];

// All 24 pages tested across all five scenarios (Cold Desktop, Warm Desktop, Offline, Cold Mobile, Slow Network)
const SCENARIO_PAGES = ALL_PAGES;

// Page-specific "usable" selector ensuring real JS hydration/readiness, not just static HTML parse
const PAGE_READY_SELECTORS = {
  "index.html": ".start-button",
  "home.html": "#rack-units .rack-unit",
  "tools.html": ".start-button",
  "me.html": ".start-button",
  "arcade.html": "#arcade-cabinet-grid .arcade-cabinet",
  "media.html": "#media-panel-music > *",
  "assistant.html": "#tutor-topic-select option",
  "math/plotter.html": "#plot .plot-container, #plot canvas, #plot svg",
  "math/matrix.html": '#matrix-form button[type="submit"]:not([disabled])',
  "math/latex.html": "#latex-preview .katex",
  "math/scanner.html": '#scan-form button[type="submit"]:not([disabled])',
  "math/lab.html": "#lab-picker option",
  "cs/sorting.html": "#sort-bars > *",
  "cs/data-structures.html": "#ds-ops button, #ds-canvas > *",
  "cs/graphs.html": "#graph-grid > *",
  "cs/big-o.html": "#bigo-plot .plot-container, #bigo-plot canvas, #bigo-plot svg",
  "cs/regex.html": "#regex-explain > *",
  "cs/lab.html": "#lab-picker option",
  "social/index.html": "#tool-gallery .tool-card",
  "social/forum.html": "#thread-list > *",
  "social/events.html": "#event-list > *, #past-event-list > *, #event-empty:not([hidden])",
  "social/journal.html": "#setup-form:not([hidden]), #journal-app:not([hidden])",
  "social/friends.html": "#friend-list > *, #gb-entries > *",
  "social/online.html": "#online-status:not(:empty)",
};

const MIME = {
  ".css": "text/css; charset=utf-8",
  ".gz": "application/gzip",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function parseCli(argv) {
  let runs = 3;
  let slowRuns = 1;
  let outPath = null;
  let smoke = false;
  let compare = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--runs" && argv[i + 1]) runs = Math.max(1, Number(argv[++i]) || 3);
    else if (a === "--slow-runs" && argv[i + 1]) slowRuns = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--out" && argv[i + 1]) outPath = argv[++i];
    else if (a === "--compare" && argv[i + 1]) compare = resolve(argv[++i]);
    else if (a === "--smoke") smoke = true;
  }
  return { runs: smoke ? 1 : runs, slowRuns: smoke ? 1 : slowRuns, outPath, smoke, compare };
}

function loadPlaywright() {
  return createRequire(import.meta.url)("playwright");
}

function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Number((s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2).toFixed(2));
}

function startStaticServer(root = SITE_ROOT) {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const target = resolve(root, rel);
    if (target !== root && !target.startsWith(`${root}/`)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const finalPath =
      existsSync(target) && statSync(target).isDirectory() ? join(target, "index.html") : target;
    if (!existsSync(finalPath) || !statSync(finalPath).isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const type = MIME[extname(finalPath).toLowerCase()] || "application/octet-stream";
    const cacheHeader = rel === "sw.js" ? "no-store" : "no-cache";
    res.writeHead(200, { "content-type": type, "cache-control": cacheHeader });
    if (req.method === "HEAD") res.end();
    else createReadStream(finalPath).pipe(res);
  });
  return server;
}

async function measurePageOnce(browser, baseUrl, relPath, opts = {}) {
  const {
    context: sharedContext = null,
    viewport = { width: 1440, height: 900 },
    isMobile = false,
    hasTouch = false,
    cpuThrottle = 1,
    networkProfile = null,
    offline = false,
  } = opts;

  const ownContext = !sharedContext;
  const context =
    sharedContext ??
    (await browser.newContext({
      viewport,
      isMobile,
      hasTouch,
    }));

  const page = await context.newPage();
  page.setDefaultTimeout(60000);

  let cdp = null;
  if (cpuThrottle > 1 || networkProfile) {
    cdp = await context.newCDPSession(page);
    if (cpuThrottle > 1) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
    }
    if (networkProfile) {
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", networkProfile);
    }
  }

  let transferBytes = 0;
  let requestCount = 0;
  const onResponse = (res) => {
    const url = res.url();
    if (!url.startsWith(baseUrl)) return;
    requestCount++;
    const len = Number(res.headers()["content-length"] || 0);
    if (len > 0) transferBytes += len;
  };
  page.on("response", onResponse);

  const targetUrl = new URL(relPath, baseUrl).href;
  const t0 = performance.now();
  await page.goto(targetUrl, { waitUntil: "load" });
  const loadWallMs = performance.now() - t0;

  const readySelector = PAGE_READY_SELECTORS[relPath];
  if (!readySelector) {
    throw new Error(`Missing readiness selector for page: ${relPath}`);
  }
  try {
    await page.locator(readySelector).first().waitFor({
      state: "attached",
      timeout: networkProfile ? 30000 : 15000,
    });
  } catch (err) {
    throw new Error(
      `Page ${relPath} failed readiness check (${readySelector}): ${err?.message || err}`,
      { cause: err },
    );
  }
  const usableMs = performance.now() - t0;

  const metrics = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const paints = performance.getEntriesByType("paint");
    const fcp = paints.find((p) => p.name === "first-contentful-paint")?.startTime ?? 0;
    const resources = performance.getEntriesByType("resource");
    let resBytes = 0;
    let resCount = 0;
    for (const r of resources) {
      if (r.name.includes("sw.js")) continue;
      resCount++;
      resBytes += r.encodedBodySize || r.transferSize || 0;
    }
    return {
      dclMs: nav ? nav.domContentLoadedEventEnd : 0,
      loadMs: nav ? nav.loadEventEnd : 0,
      fcpMs: fcp,
      resBytes,
      resCount,
      swControlled: Boolean(navigator.serviceWorker?.controller),
    };
  });

  page.off("response", onResponse);
  if (cdp) await cdp.detach().catch(() => {});
  await page.close();
  if (ownContext) await context.close();

  return {
    dclMs: Number(metrics.dclMs.toFixed(2)),
    loadMs: Number((metrics.loadMs || loadWallMs).toFixed(2)),
    fcpMs: Number(metrics.fcpMs.toFixed(2)),
    usableMs: Number(usableMs.toFixed(2)),
    bytes: metrics.resBytes || transferBytes,
    requests: metrics.resCount || requestCount,
    swControlled: metrics.swControlled,
  };
}

function summarizePage(samples) {
  return {
    dclMs: median(samples.map((s) => s.dclMs)),
    loadMs: median(samples.map((s) => s.loadMs)),
    fcpMs: median(samples.map((s) => s.fcpMs)),
    usableMs: median(samples.map((s) => s.usableMs)),
    bytes: median(samples.map((s) => s.bytes)),
    requests: median(samples.map((s) => s.requests)),
    swControlled: samples[samples.length - 1].swControlled,
  };
}

async function measurePageSeries(browser, baseUrl, pages, runs, opts = {}) {
  const results = {};
  for (const relPath of pages) {
    const samples = [];
    for (let i = 0; i < runs; i++) {
      samples.push(await measurePageOnce(browser, baseUrl, relPath, opts));
    }
    results[relPath] = summarizePage(samples);
  }
  return results;
}

async function measureWorkflows(browser, baseUrl, runs, { warmContext = null, networkProfile = null } = {}) {
  const workflowDefs = [
    {
      name: "tools->launch-matrix",
      async run(page) {
        await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
        await page.locator('.icon-grid a[data-app-id="matrix"]').waitFor({ state: "visible" });
        const t0 = performance.now();
        await page.locator('.icon-grid a[data-app-id="matrix"]').click();
        const frame = page.frameLocator('.app-window[data-app-id="matrix"] iframe.app-frame').first();
        await frame.locator('#matrix-form button[type="submit"]:not([disabled])').waitFor({ state: "visible" });
        return performance.now() - t0;
      },
    },
    {
      name: "tools->launch-plotter",
      async run(page) {
        await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
        await page.locator('.icon-grid a[data-app-id="plotter"]').waitFor({ state: "visible" });
        const t0 = performance.now();
        await page.locator('.icon-grid a[data-app-id="plotter"]').click();
        const frame = page.frameLocator('.app-window[data-app-id="plotter"] iframe.app-frame').first();
        await frame.locator("#plot .plot-container, #plot canvas, #plot svg").first().waitFor({ state: "attached" });
        return performance.now() - t0;
      },
    },
    {
      name: "tools->launch-latex",
      async run(page) {
        await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
        await page.locator('.icon-grid a[data-app-id="latex"]').waitFor({ state: "visible" });
        const t0 = performance.now();
        await page.locator('.icon-grid a[data-app-id="latex"]').click();
        const frame = page.frameLocator('.app-window[data-app-id="latex"] iframe.app-frame').first();
        await frame.locator("#latex-preview .katex").first().waitFor({ state: "attached" });
        return performance.now() - t0;
      },
    },
    {
      name: "tools->launch-scanner",
      async run(page) {
        await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
        await page.locator('.icon-grid a[data-app-id="scanner"]').waitFor({ state: "visible" });
        const t0 = performance.now();
        await page.locator('.icon-grid a[data-app-id="scanner"]').click();
        const frame = page.frameLocator('.app-window[data-app-id="scanner"] iframe.app-frame').first();
        await frame.locator('#scan-form button[type="submit"]:not([disabled])').waitFor({ state: "visible" });
        return performance.now() - t0;
      },
    },
    {
      name: "tools->launch-bigo",
      async run(page) {
        await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
        await page.locator('.icon-grid a[data-app-id="bigo"]').waitFor({ state: "visible" });
        const t0 = performance.now();
        await page.locator('.icon-grid a[data-app-id="bigo"]').click();
        const frame = page.frameLocator('.app-window[data-app-id="bigo"] iframe.app-frame').first();
        await frame.locator("#bigo-plot .plot-container, #bigo-plot canvas, #bigo-plot svg").first().waitFor({ state: "attached" });
        return performance.now() - t0;
      },
    },
    {
      name: "tools->launch-math-lab",
      async run(page) {
        await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
        await page.locator('.icon-grid a[data-app-id="math-lab"]').waitFor({ state: "visible" });
        const t0 = performance.now();
        await page.locator('.icon-grid a[data-app-id="math-lab"]').click();
        const frame = page.frameLocator('.app-window[data-app-id="math-lab"] iframe.app-frame').first();
        await frame.locator("#lab-picker option").first().waitFor({ state: "attached" });
        return performance.now() - t0;
      },
    },
    {
      name: "tools->launch-cs-lab",
      async run(page) {
        await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
        await page.locator('.icon-grid a[data-app-id="cs-lab"]').waitFor({ state: "visible" });
        const t0 = performance.now();
        await page.locator('.icon-grid a[data-app-id="cs-lab"]').click();
        const frame = page.frameLocator('.app-window[data-app-id="cs-lab"] iframe.app-frame').first();
        await frame.locator("#lab-picker option").first().waitFor({ state: "attached" });
        return performance.now() - t0;
      },
    },
    {
      name: "tools->open-universe",
      async run(page) {
        await page.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
        await page.locator("#universe-open").waitFor({ state: "visible" });
        const t0 = performance.now();
        await page.locator("#universe-open").click();
        await page.locator("#universe-dialog[open]").waitFor({ state: "visible" });
        return performance.now() - t0;
      },
    },
    {
      name: "arcade->launch-orbit",
      async run(page) {
        await page.goto(new URL("arcade.html", baseUrl).href, { waitUntil: "load" });
        const orbitBtn = page.locator('.arcade-cabinet[data-game-id="orbit"] .cabinet-launch-btn').first();
        await orbitBtn.waitFor({ state: "visible" });
        const t0 = performance.now();
        await orbitBtn.click();
        await page.locator('.sim-shell[data-sim="orbit"]').waitFor({ state: "visible" });
        return performance.now() - t0;
      },
    },
    {
      name: "home->hydrate-services",
      async run(page) {
        const t0 = performance.now();
        await page.goto(new URL("home.html", baseUrl).href, { waitUntil: "load" });
        await page.locator("#rack-units .rack-unit button").first().waitFor({ state: "visible" });
        return performance.now() - t0;
      },
    },
    {
      name: "media->switch-tv-tab",
      async run(page) {
        await page.goto(new URL("media.html", baseUrl).href, { waitUntil: "load" });
        await page.locator("#media-panel-music > *").first().waitFor({ state: "attached" });
        const t0 = performance.now();
        await page.locator("#media-tab-tv").click();
        await page.locator("#media-panel-tv > *").first().waitFor({ state: "attached" });
        return performance.now() - t0;
      },
    },
  ];

  const out = {};
  for (const wf of workflowDefs) {
    const samples = [];
    for (let i = 0; i < runs; i++) {
      const ownContext = !warmContext;
      const context = warmContext ?? (await browser.newContext({ viewport: { width: 1440, height: 900 } }));
      const page = await context.newPage();
      page.setDefaultTimeout(60000);
      let cdp = null;
      if (networkProfile) {
        cdp = await context.newCDPSession(page);
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", networkProfile);
      }
      const ms = await wf.run(page);
      samples.push(ms);
      if (cdp) await cdp.detach().catch(() => {});
      await page.close();
      if (ownContext) await context.close();
    }
    out[wf.name] = { medianMs: median(samples), runs: samples.map((v) => Number(v.toFixed(2))) };
  }
  return out;
}

function summarizeScenario(pageMap) {
  const entries = Object.values(pageMap);
  const avg = (fn) => Number((entries.reduce((acc, e) => acc + fn(e), 0) / Math.max(1, entries.length)).toFixed(2));
  return {
    pageCount: entries.length,
    meanDclMs: avg((e) => e.dclMs),
    meanLoadMs: avg((e) => e.loadMs),
    meanFcpMs: avg((e) => e.fcpMs),
    meanUsableMs: avg((e) => e.usableMs),
    medianLoadMs: median(entries.map((e) => e.loadMs)),
    medianUsableMs: median(entries.map((e) => e.usableMs)),
    totalBytes: entries.reduce((acc, e) => acc + e.bytes, 0),
    meanRequests: avg((e) => e.requests),
  };
}

// Interleave the two builds to reduce drift from CPU throttling and background work.
// Each page starts in a fresh context. Reverse order every round and every page.
async function compareCold(browser, candidate, cli) {
  if (!existsSync(join(cli.compare, "tools.html"))) throw new Error("Expected a previous site directory.");
  const server = startStaticServer(cli.compare);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const urls = { baseline: `http://127.0.0.1:${server.address().port}/`, candidate };
    const report = { runs: cli.runs, browser: browser.version(), pages: {}, summary: {} };
    const profiles = {
      coldDesktop: {},
      coldMobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, cpuThrottle: 4 },
    };
    for (const [profile, options] of Object.entries(profiles)) {
      const pages = { baseline: {}, candidate: {} };
      for (const [index, path] of ALL_PAGES.entries()) {
        const samples = { baseline: [], candidate: [] };
        for (let i = 0; i < cli.runs; i++) {
          const order = (index + i) % 2 ? ["candidate", "baseline"] : ["baseline", "candidate"];
          for (const key of order) {
            samples[key].push(await measurePageOnce(browser, urls[key], path, options));
          }
        }
        for (const [key, values] of Object.entries(samples)) pages[key][path] = summarizePage(values);
      }
      report.pages[profile] = pages;
      report.summary[profile] = {
        baseline: summarizeScenario(pages.baseline),
        candidate: summarizeScenario(pages.candidate),
      };
      console.log(profile, report.summary[profile]);
    }
    if (cli.outPath) writeFileSync(cli.outPath, JSON.stringify(report, null, 2) + "\n");
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

async function main() {
  const cli = parseCli(process.argv.slice(2));
  const { chromium } = loadPlaywright();
  const server = startStaticServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/`;

  const browser = await chromium.launch({ headless: true });
  try {
    if (cli.compare) return await compareCold(browser, baseUrl, cli);
    const meta = {
      timestamp: new Date().toISOString(),
      node: process.version,
      platform: `${os.platform()} ${os.release()} ${os.arch()}`,
      cpu: os.cpus()[0]?.model || "unknown",
      browser: `chromium ${browser.version()}`,
      runs: cli.runs,
    };

    // 1. Cold Desktop (all 24 pages)
    process.stderr.write(`[bench] 1/6 Cold Desktop (${ALL_PAGES.length} pages x ${cli.runs})...\n`);
    const coldDesktop = await measurePageSeries(browser, baseUrl, ALL_PAGES, cli.runs, {
      viewport: { width: 1440, height: 900 },
    });

    // 2. Warm Desktop (SW active + primed cache)
    process.stderr.write(`[bench] 2/6 Priming SW + Warm Desktop (${ALL_PAGES.length} pages x ${cli.runs})...\n`);
    const warmCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const primePage = await warmCtx.newPage();
    await primePage.goto(new URL("tools.html", baseUrl).href, { waitUntil: "load" });
    await primePage.waitForFunction(
      () => Boolean(navigator.serviceWorker?.controller) && document.documentElement.dataset.swState === "active",
      { timeout: 30000 },
    );
    await primePage.close();

    const warmDesktop = await measurePageSeries(browser, baseUrl, ALL_PAGES, cli.runs, {
      context: warmCtx,
    });

    // 3. Offline (same SW-active context, network offline)
    process.stderr.write(`[bench] 3/6 Offline (${SCENARIO_PAGES.length} pages x ${cli.runs})...\n`);
    await warmCtx.setOffline(true);
    const offlineDesktop = await measurePageSeries(browser, baseUrl, SCENARIO_PAGES, cli.runs, {
      context: warmCtx,
      offline: true,
    });
    await warmCtx.setOffline(false);

    // 4. Cold Mobile (390x844 touch + 4x CPU throttle)
    const mobileRuns = Math.min(cli.runs, 2);
    process.stderr.write(`[bench] 4/6 Cold Mobile (${SCENARIO_PAGES.length} pages x ${mobileRuns}, 4x CPU)...\n`);
    const coldMobile = await measurePageSeries(browser, baseUrl, SCENARIO_PAGES, mobileRuns, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      cpuThrottle: 4,
    });

    // 5. Slow Network (Fast 3G: ~1.6 Mbps down, 750 Kbps up, 150ms latency)
    const FAST_3G = {
      offline: false,
      latency: 150,
      downloadThroughput: Math.floor((1.6 * 1024 * 1024) / 8),
      uploadThroughput: Math.floor((750 * 1024) / 8),
    };
    process.stderr.write(`[bench] 5/6 Slow Network Fast-3G (${SCENARIO_PAGES.length} pages x ${cli.slowRuns})...\n`);
    const slowNetwork = await measurePageSeries(browser, baseUrl, SCENARIO_PAGES, cli.slowRuns, {
      viewport: { width: 1440, height: 900 },
      networkProfile: FAST_3G,
    });

    // 6. Major Launch Workflows (Cold Desktop + Warm Desktop + Slow Network)
    process.stderr.write(`[bench] 6/6 Workflows (cold x ${cli.runs}, warm x ${cli.runs}, slow3g x ${cli.slowRuns})...\n`);
    const workflowsCold = await measureWorkflows(browser, baseUrl, cli.runs);
    const workflowsWarm = await measureWorkflows(browser, baseUrl, cli.runs, { warmContext: warmCtx });
    const workflowsSlow3g = await measureWorkflows(browser, baseUrl, cli.slowRuns, { networkProfile: FAST_3G });

    await warmCtx.close();

    const report = {
      meta,
      summary: {
        coldDesktop: summarizeScenario(coldDesktop),
        warmDesktop: summarizeScenario(warmDesktop),
        offlineDesktop: summarizeScenario(offlineDesktop),
        coldMobile: summarizeScenario(coldMobile),
        slowNetwork: summarizeScenario(slowNetwork),
      },
      pages: {
        coldDesktop,
        warmDesktop,
        offlineDesktop,
        coldMobile,
        slowNetwork,
      },
      workflows: {
        coldDesktop: workflowsCold,
        warmDesktop: workflowsWarm,
        slowNetwork: workflowsSlow3g,
      },
    };

    if (cli.outPath) {
      writeFileSync(cli.outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
    }

    console.log("=== Christopia Performance Benchmark Summary ===");
    for (const [name, s] of Object.entries(report.summary)) {
      console.log(
        `${name.padEnd(16)} pages=${String(s.pageCount).padEnd(3)} ` +
          `meanLoad=${String(s.meanLoadMs).padStart(7)}ms  meanUsable=${String(s.meanUsableMs).padStart(7)}ms  ` +
          `meanDCL=${String(s.meanDclMs).padStart(7)}ms  meanFCP=${String(s.meanFcpMs).padStart(6)}ms  ` +
          `totalKB=${(s.totalBytes / 1024).toFixed(0)}`,
      );
    }
    console.log("\n--- Slowest Cold Desktop Pages (loadMs / usableMs / KB) ---");
    for (const [p, m] of Object.entries(coldDesktop)
      .sort((a, b) => b[1].usableMs - a[1].usableMs)
      .slice(0, 10)) {
      console.log(
        `  ${p.padEnd(26)} load=${String(m.loadMs).padStart(7)}ms  usable=${String(m.usableMs).padStart(7)}ms  dcl=${String(m.dclMs).padStart(7)}ms  ${(m.bytes / 1024).toFixed(0)}KB (${m.requests} reqs)`,
      );
    }
    console.log("\n--- Slowest Fast-3G Pages (loadMs / usableMs / KB) ---");
    for (const [p, m] of Object.entries(slowNetwork)
      .sort((a, b) => b[1].usableMs - a[1].usableMs)
      .slice(0, 10)) {
      console.log(
        `  ${p.padEnd(26)} load=${String(m.loadMs).padStart(7)}ms  usable=${String(m.usableMs).padStart(7)}ms  dcl=${String(m.dclMs).padStart(7)}ms  ${(m.bytes / 1024).toFixed(0)}KB (${m.requests} reqs)`,
      );
    }
    console.log("\n--- Launch Workflows (Cold / Warm / Fast 3G median ms) ---");
    for (const wf of Object.keys(workflowsCold)) {
      console.log(
        `  ${wf.padEnd(26)} cold=${String(workflowsCold[wf].medianMs).padStart(7)}ms  warm=${String(workflowsWarm[wf].medianMs).padStart(7)}ms  slow3g=${String(workflowsSlow3g[wf].medianMs).padStart(7)}ms`,
      );
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
