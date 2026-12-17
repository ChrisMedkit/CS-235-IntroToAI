// Optional browser journey. Serve the site locally, then run node tests/desktop.browser.mjs
// with Playwright available. BASE_URL can include a subdirectory. BROWSER selects the engine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const playwright = createRequire(import.meta.url)("playwright");
const engine = process.env.BROWSER || "chromium";
const base = new URL((process.env.BASE_URL || "http://127.0.0.1:8124/").replace(/\/?$/, "/"));
const url = (path) => new URL(path, base).href;
const records = JSON.parse(readFileSync(new URL("fixtures/legacy-storage.json", import.meta.url)));
const seed = Object.entries(records).map(([name, value]) => ({
  name,
  value: JSON.stringify(value),
}));

async function journey(browser, touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: touch,
    isMobile: touch && engine !== "firefox",
    storageState: { cookies: [], origins: [{ origin: base.origin, localStorage: seed }] },
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const press = (locator) => (touch ? locator.tap() : locator.click());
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
    else await press(icon(id));
    const win = page.locator(`.app-window[data-app-id="${id}"]`).filter({
      has: page.getByRole("heading", { name: title, exact: true }),
    });
    const selector = `iframe.app-frame[title="${title}"]`;
    const frame = win.frameLocator(selector);
    // Wait for CDN scripts and the tool's DOMContentLoaded handlers, even on slow connections.
    await page.waitForFunction((selector) => {
      const doc = document.querySelector(selector)?.contentDocument;
      return doc?.readyState === "complete" && doc.documentElement.classList.contains("embedded");
    }, selector);
    assert.equal(
      await frame.locator(".taskbar, .site-header:visible, .site-footer:visible").count(),
      0,
    );
    return { win, frame };
  }

  async function checkMatrix(app, input, determinant) {
    assert.equal(await app.frame.locator("#matrix-text").inputValue(), input);
    assert.equal(await app.frame.locator("#matrix-result").innerText(), `det(A) = ${determinant}`);
  }

  async function matrix(number, input, determinant) {
    const app = await launch("matrix", `Matrix Lab ${number}`);
    await app.frame.locator("#matrix-text").fill(input);
    await press(app.frame.locator('label[for="op-det"]'));
    await press(app.frame.getByRole("button", { name: "Compute" }));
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

  await press(first.win.locator(".app-close"));
  assert.equal(await page.locator(".app-window").count(), 2);
  assert.equal(await icon("matrix").evaluate((el) => el === document.activeElement), true);
  await checkMatrix(second, "2 0\n1 5", 10);
  assert.equal(await expression.inputValue(), "cos(x)");
  assert.ok(await line.isVisible());
  assert.equal(await legend.count(), 1);

  // A new launch from Start must not reuse a surviving window's ID or reset its input.
  await press(page.locator(".start-button"));
  await press(page.locator("#start-menu summary").filter({ hasText: "Math" }));
  await press(page.locator('#start-menu a[data-app-id="matrix"]'));
  await page.getByRole("heading", { name: "Matrix Lab 3", exact: true }).waitFor();
  assert.ok(await page.locator("#start-menu").isHidden());
  await checkMatrix(second, "2 0\n1 5", 10);

  await page.goto(url("tools.html#cs"));
  await page.locator("#cs .title-bar:not(.inactive)").waitFor();
  await press(icon("regex"));
  await page.waitForURL(url("cs/regex.html"));

  await page.goto(url("social/forum.html"));
  await press(page.getByText(records["christopia:forum"][0].title, { exact: true }));
  await page.getByText(records["christopia:forum"][0].replies[0].body).waitFor();
  await page.goto(url("social/events.html"));
  await page.getByText(records["christopia:events"][0].title).waitFor({ state: "attached" });
  await page.goto(url("social/journal.html"));
  await page.locator("#unlock-password").waitFor();
  assert.ok(await page.locator("#journal-app").isHidden(), "Legacy journal stays locked");
  for (const { name, value } of seed) {
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), name), value, name);
  }
  assert.deepEqual(errors, [], "Unexpected JavaScript errors");
  await page.close();
  console.log(`Passed ${engine} ${browser.version()} ${touch ? "touch phone" : "desktop"}`);
}

async function checkStartup(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  // Simulate a missing desktop module, then a slow editor module.
  await page.route("**/js/desktop.js", (route) => route.abort(), { times: 1 });
  await page.goto(url("tools.html"));
  await page.locator('#math a[href="math/matrix.html"]').click();
  await page.waitForURL(url("math/matrix.html"));
  await page.locator(".site-header").waitFor();

  await page.goto(url("tools.html"));
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await page.route("**/js/matrix.js", async (route) => {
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
  console.log(`Passed ${engine} desktop fallback and slow Matrix Lab startup`);
}

const browser = await playwright[engine].launch();
try {
  await journey(browser, false);
  await journey(browser, true);
  await checkStartup(browser);
} finally {
  await browser.close();
}
