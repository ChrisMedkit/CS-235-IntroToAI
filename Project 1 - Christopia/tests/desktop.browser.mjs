// Browser verification for the Tools desktop and shared browser test helpers.
// Serve locally on loopback (or let this harness start a temporary loopback server).
// BASE_URL can include a subdirectory. PLAYWRIGHT_BROWSER or BROWSER selects the engine.
import assert from "node:assert/strict";
import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import { extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TOOLS } from "../shared/contracts/tools.js";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const FIXTURE_PATH = new URL("fixtures/legacy-storage.json", import.meta.url);
const ENGINES = new Set(["chromium", "firefox", "webkit"]);
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const MIME = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export const CATALOG = TOOLS;

export function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function resolveEngine() {
  const explicit = process.env.PLAYWRIGHT_BROWSER;
  if (explicit) {
    if (!ENGINES.has(explicit)) throw new Error(`Unsupported PLAYWRIGHT_BROWSER: ${explicit}`);
    return explicit;
  }
  const envBrowser = process.env.BROWSER;
  return envBrowser && ENGINES.has(envBrowser) ? envBrowser : "chromium";
}

export function loadPlaywright() {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch (err) {
    throw new Error(
      "Playwright is not resolvable. Run `npm install --no-save --package-lock=false playwright` or set NODE_PATH.",
      { cause: err },
    );
  }
}

export function assertLoopbackUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Loopback HTTP(S) URL required, got: ${rawUrl}`);
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`Refusing non-loopback target host "${parsed.hostname}" in ${rawUrl}`);
  }
  return new URL(parsed.href.replace(/\/?$/, "/"));
}

async function isReachable(url) {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(800) });
    return res.ok;
  } catch {
    return false;
  }
}

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const target = resolve(SITE_ROOT, rel);
    if (target !== SITE_ROOT && !target.startsWith(`${SITE_ROOT}/`)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const finalPath = existsSync(target) && statSync(target).isDirectory()
      ? join(target, "index.html")
      : target;
    if (!existsSync(finalPath) || !statSync(finalPath).isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const type = MIME[extname(finalPath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "content-type": type, "cache-control": "no-cache" });
    if (req.method === "HEAD") res.end();
    else createReadStream(finalPath).pipe(res);
  });
  return server;
}

/** Run `fn(baseUrl)` against BASE_URL, an existing :8124 server, or a temporary loopback server. */
export async function withLoopbackBase(fn) {
  if (process.env.BASE_URL) {
    return await fn(assertLoopbackUrl(process.env.BASE_URL));
  }
  const defaultBase = assertLoopbackUrl("http://127.0.0.1:8124/");
  if (await isReachable(new URL("tools.html", defaultBase).href)) {
    return await fn(defaultBase);
  }
  const server = startStaticServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  try {
    return await fn(new URL(`http://127.0.0.1:${port}/`));
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
  }
}

export function loadLegacyFixtures() {
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf8"));
}

export function buildStorageState(origin, records) {
  const localStorage = Object.entries(records).map(([name, value]) => ({
    name,
    value: typeof value === "string" ? value : JSON.stringify(value),
  }));
  return { cookies: [], origins: [{ origin, localStorage }] };
}

export const press = (locator, touch) => (touch ? locator.tap() : locator.click());

export function getTaskbar(page) {
  return page.getByRole("region", { name: /taskbar/i }).or(page.locator(".taskbar")).first();
}

export function getStartButton(page) {
  return page.getByRole("button", { name: /^start$/i }).or(page.locator(".start-button")).first();
}

export async function openStartMenu(page, { touch = false, keyboard = false } = {}) {
  const start = getStartButton(page);
  const menu = page.locator("#start-menu");
  if ((await start.getAttribute("aria-expanded")) !== "true") {
    if (keyboard) await start.press("Enter");
    else await press(start, touch);
  }
  await menu.waitFor({ state: "visible" });
  return menu;
}

/** Expand the Start menu category containing `toolId` and activate its launcher item. */
export async function launchFromStart(page, tool, { touch = false, keyboard = false } = {}) {
  const beforeCount = await page.locator(`.app-window[data-app-id="${tool.id}"]`).count();
  const menu = await openStartMenu(page, { touch, keyboard });
  const item = menu
    .locator(`[data-app-id="${tool.id}"]`)
    .or(menu.getByRole("link", { name: new RegExp(`^${escapeRegex(tool.name)}$`, "i") }))
    .or(menu.getByRole("button", { name: new RegExp(`^${escapeRegex(tool.name)}$`, "i") }))
    .or(menu.getByRole("menuitem", { name: new RegExp(`^${escapeRegex(tool.name)}$`, "i") }))
    .first();

  if ((await item.count()) === 0) {
    return { status: "missing", reason: `Start menu item not found for "${tool.name}" (${tool.id})` };
  }

  const details = item.locator("xpath=ancestor::details[1]");
  if ((await details.count()) > 0 && (await details.evaluate((el) => !el.open))) {
    const summary = details.locator("summary").first();
    if (keyboard) await summary.press("Enter");
    else await press(summary, touch);
  }

  if (keyboard) await item.press("Enter");
  else await press(item, touch);

  const windows = page.locator(`.app-window[data-app-id="${tool.id}"]`);
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (!page.url().includes("tools.html")) {
      return { status: "navigated", url: page.url() };
    }
    const count = await windows.count();
    if (count > beforeCount) {
      const newWin = windows.last();
      const winId = await newWin.getAttribute("id");
      return { status: "window", win: winId ? page.locator(`.app-window[id="${winId}"]`) : newWin };
    }
    if (tool.instancePolicy === "single" && count === 1) {
      const firstWin = windows.first();
      const active = await firstWin.locator(".title-bar:not(.inactive)").count();
      const hidden = await firstWin.evaluate((el) => el.hidden);
      if (active === 1 && !hidden) {
        const winId = await firstWin.getAttribute("id");
        return {
          status: "window",
          win: winId ? page.locator(`.app-window[id="${winId}"]`) : firstWin,
          reused: true,
        };
      }
    }
    await page.waitForTimeout(50);
  }
  return {
    status: "missing",
    reason: `Launching "${tool.name}" (${tool.id}) from Start did not create .app-window[data-app-id="${tool.id}"]`,
  };
}

export async function waitForEmbeddedFrame(page, win, expectedTitle) {
  await win.locator(".title-bar").waitFor({ state: "visible" });
  await win.locator(".app-close").waitFor({ state: "visible" });
  if (expectedTitle) {
    await win.getByRole("heading", { name: expectedTitle, exact: true }).waitFor();
  }
  const frameEl = win.locator("iframe.app-frame");
  await frameEl.waitFor({ state: "attached" });
  const handle = await frameEl.elementHandle();
  await page.waitForFunction((el) => {
    const doc = el?.contentDocument;
    return doc?.readyState === "complete" && doc.documentElement.classList.contains("embedded");
  }, handle);
  const frame = win.frameLocator("iframe.app-frame");
  assert.equal(
    await frame.locator(".taskbar, .site-header:visible, .site-footer:visible").count(),
    0,
    "Embedded app must hide outer site chrome",
  );
  return frame;
}

export async function minimizeAndRestore(page, win, titlePattern, { touch = false } = {}) {
  const minBtn = win.locator(".title-bar").getByRole("button", { name: /minimize/i }).first();
  if ((await minBtn.count()) === 0) {
    throw new Error("Desktop contract missing minimize button in .title-bar");
  }
  await press(minBtn, touch);
  const hiddenAfterMin = await win.evaluate((el) => el.hidden);
  assert.equal(hiddenAfterMin, true, "Desktop contract requires win.hidden === true when minimized");
  assert.equal(await win.isHidden(), true, "Minimized window must be hidden");
  assert.equal(
    await win.locator("iframe.app-frame").count(),
    1,
    "Minimizing must keep iframe.app-frame in DOM",
  );

  const taskbar = getTaskbar(page);
  const taskBtn = taskbar.getByRole("button", { name: titlePattern }).first();
  if ((await taskBtn.count()) === 0) {
    throw new Error(`Taskbar missing restore button matching ${titlePattern}`);
  }
  await press(taskBtn, touch);
  const hiddenAfterRestore = await win.evaluate((el) => el.hidden);
  assert.equal(hiddenAfterRestore, false, "Restored window must set win.hidden = false");
  assert.equal(await win.isVisible(), true, "Restored window must be visible");
}

function findUnsavedPrompt(page, win) {
  const modal = page
    .getByRole("alertdialog")
    .or(page.getByRole("dialog"))
    .filter({ hasText: /unsaved|discard|save|changes|lost|close/i });
  const inline = win
    .locator('[role="alert"], [role="status"], .unsaved-warning, .confirm-close')
    .filter({ hasText: /unsaved|discard|save|changes|lost/i });
  return modal.or(inline).first();
}

export async function closeWindow(
  page,
  win,
  { touch = false, expectUnsavedWarning = false, cancelFirst = false } = {},
) {
  const closeBtn = win.locator(".app-close").first();
  let nativeDialogs = 0;
  let lastNativeMessage = "";
  let sawDomWarning = false;

  const onDialog = async (dialog) => {
    nativeDialogs++;
    lastNativeMessage = dialog.message();
    if (cancelFirst && nativeDialogs === 1) await dialog.dismiss();
    else await dialog.accept();
  };
  page.on("dialog", onDialog);
  try {
    await press(closeBtn, touch);
    if (cancelFirst && nativeDialogs === 1) {
      assert.match(lastNativeMessage, /unsaved|save|changes|discard|lost|close/i);
      assert.equal(await win.count(), 1, "Cancelling unsaved warning must keep window open");
      await press(closeBtn, touch);
    }
    if (nativeDialogs === 0) {
      const prompt = findUnsavedPrompt(page, win);
      const outcome = await Promise.race([
        win.waitFor({ state: "detached", timeout: 4000 }).then(() => "detached"),
        prompt.waitFor({ state: "visible", timeout: 4000 }).then(() => "prompt"),
      ]);
      if (outcome === "prompt") {
        sawDomWarning = true;
        if (cancelFirst) {
          const cancelBtn = prompt
            .getByRole("button", { name: /cancel|keep|stay|no|back/i })
            .first();
          if ((await cancelBtn.count()) > 0) {
            await press(cancelBtn, touch);
            assert.equal(await win.count(), 1, "Cancelling unsaved warning must keep window open");
            await press(closeBtn, touch);
            await prompt.waitFor({ state: "visible", timeout: 4000 });
          }
        }
        const confirmBtn = prompt
          .getByRole("button", {
            name: /discard|close anyway|close without|don't save|yes|confirm|ok|close/i,
          })
          .first();
        await press(confirmBtn, touch);
      }
    }
    await win.waitFor({ state: "detached", timeout: 5000 });
  } finally {
    page.off("dialog", onDialog);
  }

  const sawWarning = nativeDialogs > 0 || sawDomWarning;
  if (expectUnsavedWarning && !sawWarning) {
    throw new Error("Expected unsaved-work warning before closing modified window");
  }
  return { closed: true, sawWarning };
}

/** Navigate safely even if an open dirty window registers a beforeunload guard. */
export async function gotoAcceptingUnload(page, targetUrl) {
  const onUnload = (dialog) => dialog.accept().catch(() => {});
  page.on("dialog", onUnload);
  try {
    await page.goto(targetUrl);
  } finally {
    page.off("dialog", onUnload);
  }
}

async function journey(browser, base, engine, records, seed, touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: touch,
    isMobile: touch && engine !== "firefox",
    storageState: buildStorageState(base.origin, records),
  });
  page.setDefaultTimeout(15000);
  const url = (path) => new URL(path, base).href;
  const errors = [];
  const gaps = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const icon = (id) => page.locator(`.icon-grid a[data-app-id="${id}"]`);

  await page.goto(url("tools.html"));
  if (!touch) {
    for (const [id, position] of Object.entries(records["christopia:desktop"])) {
      const actual = await page
        .locator(`#${id}`)
        .evaluate((el) => ({ x: el.offsetLeft, y: el.offsetTop }));
      assert.deepEqual(actual, position, `Saved position of ${id}`);
    }
  }

  async function launch(id, title) {
    if (!touch && title === "Matrix Lab 1") await icon(id).press("Enter");
    else await press(icon(id), touch);
    const candidate = page.locator(`.app-window[data-app-id="${id}"]`).filter({
      has: page.getByRole("heading", { name: title, exact: true }),
    });
    await candidate.waitFor({ state: "attached" });
    const winId = await candidate.getAttribute("id");
    const win = winId ? page.locator(`.app-window[id="${winId}"]`) : candidate;
    const frame = await waitForEmbeddedFrame(page, win, title);
    return { win, frame };
  }

  async function checkMatrix(app, input, determinant) {
    assert.equal(await app.frame.locator("#matrix-text").inputValue(), input);
    assert.equal(await app.frame.locator("#matrix-result").innerText(), `det(A) = ${determinant}`);
  }

  async function matrix(number, input, determinant) {
    const app = await launch("matrix", `Matrix Lab ${number}`);
    await app.frame.locator("#matrix-text").fill(input);
    await press(app.frame.locator('label[for="op-det"]'), touch);
    await press(app.frame.getByRole("button", { name: "Compute" }), touch);
    await checkMatrix(app, input, determinant);
    return app;
  }

  const first = await matrix(1, "1 2\n3 4", -2);
  const second = await matrix(2, "2 0\n1 5", 10);
  const plot = await launch("plotter", "Function Plotter 1");
  const line = plot.frame.locator("#plot .scatterlayer path.js-line").first();
  const original = await line.getAttribute("d");
  const expression = plot.frame.locator("#expr-0");
  await expression.fill("cos(x)");
  const legend = plot.frame.locator("#plot .legendtext").filter({ hasText: "cos(x)" });
  await legend.waitFor({ state: "attached" });
  assert.notEqual(
    await line.getAttribute("d"),
    original,
    "Editing the expression redraws the curve",
  );
  assert.equal(await page.locator(".app-window").count(), 3);
  assert.equal(await page.evaluate(() => localStorage.getItem("christopia:hits")), "1");
  await checkMatrix(first, "1 2\n3 4", -2);
  await checkMatrix(second, "2 0\n1 5", 10);

  if (touch) {
    const boxes = await page
      .locator(".app-window")
      .evaluateAll((apps) => apps.map((app) => app.getBoundingClientRect().toJSON()));
    assert.ok(
      boxes.every((box) => box.left >= 0 && box.right <= 390),
      "Windows fit the phone",
    );
    assert.ok(boxes[0].bottom <= boxes[1].top && boxes[1].bottom <= boxes[2].top, "Windows stack");
  } else {
    await first.frame.locator("#matrix-text").click();
    assert.equal(await first.win.locator(".title-bar.inactive").count(), 0);
    assert.equal(await plot.win.locator(".title-bar.inactive").count(), 1);
    const title = first.win.locator(".title-bar-text");
    await title.scrollIntoViewIfNeeded();
    const { x, y } = await title.boundingBox();
    const before = await first.win.evaluate((el) => el.offsetTop);
    await page.mouse.move(x + 10, y + 5);
    await page.mouse.down();
    await page.mouse.move(x + 30, y + 35, { steps: 5 });
    await page.mouse.up();
    assert.ok((await first.win.evaluate((el) => el.offsetTop)) > before, "Title bar drags");
    const [standalone] = await Promise.all([
      page.waitForEvent("popup"),
      first.win.getByRole("link", { name: "Open in new tab" }).click(),
    ]);
    await standalone.locator(".site-header").waitFor();
    assert.equal(standalone.url(), url("math/matrix.html"));
    await standalone.close();
  }

  // Verify minimize / restore contract (win.hidden) preserves Matrix Lab 2 state.
  try {
    await minimizeAndRestore(page, second.win, /Matrix Lab 2/i, { touch });
    await checkMatrix(second, "2 0\n1 5", 10);
  } catch (err) {
    gaps.push(`Minimize/restore (${touch ? "phone" : "desktop"}): ${err.message}`);
  }

  // Closing modified Matrix Lab 1 must warn about unsaved work (cancel keeps it, confirm closes).
  try {
    const closeRes = await closeWindow(page, first.win, {
      touch,
      expectUnsavedWarning: true,
      cancelFirst: true,
    });
    assert.ok(closeRes.closed);
  } catch (err) {
    gaps.push(`Unsaved warning on close (${touch ? "phone" : "desktop"}): ${err.message}`);
  }

  assert.equal(await page.locator(".app-window").count(), 2);
  assert.equal(await icon("matrix").evaluate((el) => el === document.activeElement), true);
  await checkMatrix(second, "2 0\n1 5", 10);
  assert.equal(await expression.inputValue(), "cos(x)");
  assert.ok(await line.isVisible());
  assert.equal(await legend.count(), 1);

  // A new launch from Start must not reuse a surviving window's ID or reset its input.
  await press(page.locator(".start-button"), touch);
  await press(page.locator("#start-menu summary").filter({ hasText: "Math" }), touch);
  await press(page.locator('#start-menu a[data-app-id="matrix"]'), touch);
  await page.getByRole("heading", { name: "Matrix Lab 3", exact: true }).waitFor();
  assert.ok(await page.locator("#start-menu").isHidden());
  await checkMatrix(second, "2 0\n1 5", 10);

  // Adapted: #cs bookmark + Regex Builder now opens in an embedded desktop window.
  await gotoAcceptingUnload(page, url("tools.html#cs"));
  await page.locator("#cs .title-bar:not(.inactive)").waitFor();
  await press(icon("regex"), touch);
  const regexWin = page.locator('.app-window[data-app-id="regex"]');
  const navigatedRegex = await Promise.race([
    regexWin.waitFor({ state: "attached", timeout: 3000 }).then(() => false),
    page.waitForURL(url("cs/regex.html"), { timeout: 3000 }).then(() => true),
  ]).catch(() => null);

  if (navigatedRegex === false) {
    const regexFrame = await waitForEmbeddedFrame(page, regexWin.first());
    await page.waitForFunction(
      (sel) => document.querySelector(sel)?.contentDocument?.getElementById("regex-count")?.textContent === "2",
      '.app-window[data-app-id="regex"] iframe.app-frame',
    );
    assert.equal(await regexFrame.locator("#regex-highlight mark").count(), 2);
    if (!touch) {
      const [regexTab] = await Promise.all([
        page.waitForEvent("popup"),
        regexWin.first().getByRole("link", { name: "Open in new tab" }).click(),
      ]);
      await regexTab.locator(".site-header").waitFor();
      assert.equal(regexTab.url(), url("cs/regex.html"));
      await regexTab.close();
    }
    await closeWindow(page, regexWin.first(), { touch });
  } else {
    gaps.push(
      `Regex window launch (${touch ? "phone" : "desktop"}): clicked icon("regex") ${
        navigatedRegex ? "navigated to cs/regex.html" : "did not open .app-window[data-app-id=\"regex\"]"
      } (needs A6 launch: "window" integration)`,
    );
  }

  await gotoAcceptingUnload(page, url("social/forum.html"));
  await press(page.getByText(records["christopia:forum"][0].title, { exact: true }), touch);
  await page.getByText(records["christopia:forum"][0].replies[0].body).waitFor();
  await page.goto(url("social/events.html"));
  await page.getByText(records["christopia:events"][0].title).waitFor({ state: "attached" });
  await page.goto(url("social/journal.html"));
  await page.locator("#unlock-password").waitFor();
  assert.ok(await page.locator("#journal-app").isHidden(), "Legacy journal stays locked");
  for (const [name, value] of Object.entries(records)) {
    assert.equal(
      await page.evaluate((key) => localStorage.getItem(key), name),
      JSON.stringify(value),
      name,
    );
  }
  assert.deepEqual(errors, [], "Unexpected JavaScript errors");
  await page.close();
  return gaps;
}

async function checkStartup(browser, base) {
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(15000);
  const url = (path) => new URL(path, base).href;
  // Simulate a missing desktop module, then a slow editor module.
  await page.route("**/apps/desktop/desktop.js", (route) => route.abort(), { times: 1 });
  await page.goto(url("tools.html"));
  await page.locator('#math a[href="math/matrix.html"]').click();
  await page.waitForURL(url("math/matrix.html"));
  await page.locator(".site-header").waitFor();

  await page.goto(url("tools.html"));
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await page.route("**/apps/mathematics/matrix.js", async (route) => {
    await gate;
    await route.continue();
  });
  await page.locator('#math a[data-app-id="matrix"]').click();
  const frame = page.frameLocator(".app-frame");
  const compute = frame.locator('#matrix-form [type="submit"]');
  await frame.locator("#matrix-text").fill("2 3\n1 4");
  await frame.locator('label[for="op-det"]').click();
  assert.ok(await compute.isDisabled(), "A slow script must not cause a native form submit");
  release();
  await compute.click();
  assert.equal(await frame.locator("#matrix-result").innerText(), "det(A) = 5");
  await page.close();
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  const records = loadLegacyFixtures();
  const seed = Object.fromEntries(Object.entries(records));

  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch();
    const allGaps = [];
    try {
      for (const touch of [false, true]) {
        const gaps = await journey(browser, base, engine, records, seed, touch);
        if (gaps.length === 0) {
          console.log(`Passed ${engine} ${browser.version()} ${touch ? "touch phone" : "desktop"}`);
        } else {
          allGaps.push(...gaps);
        }
      }
      await checkStartup(browser, base);
      console.log(`Passed ${engine} desktop fallback and slow Matrix Lab startup`);
      if (allGaps.length > 0) {
        console.error("\nDesktop contract / integration gaps found:");
        for (const gap of allGaps) console.error(`  - ${gap}`);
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
