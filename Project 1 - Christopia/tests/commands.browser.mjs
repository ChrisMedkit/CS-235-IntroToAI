import assert from "node:assert/strict";
import { loadPlaywright, resolveEngine, withLoopbackBase } from "./desktop.browser.mjs";

await withLoopbackBase(async base => {
  const browser = await loadPlaywright()[resolveEngine()].launch();
  try {
    for (const width of [1280, 320]) {
      const page = await browser.newPage({ viewport:{width,height:800}, hasTouch:width===320, serviceWorkers:"block" });
      page.setDefaultTimeout(6500);
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      await page.goto(new URL("tools.html",base).href);
      const launcher = page.locator("#workspace-commands");
      const search = page.locator(".command-palette input");
      await launcher.waitFor();
      assert.equal(await page.evaluate(() => performance.getEntriesByType("resource").some(e => e.name.endsWith("/command-palette.js"))),false);
      if (width===320) await launcher.tap();
      else await page.keyboard.press("Alt+Shift+f");
      await search.waitFor();
      assert.ok(await page.locator(".command-palette").evaluate(e => e.scrollWidth <= e.clientWidth));
      await search.fill("nonexistent");
      await search.press("Enter");
      assert.equal(await page.locator("#command-results > div").count(),0);
      await search.fill("matrix");
      await search.press("Escape");
      await launcher.click();
      await search.press("ArrowDown");
      assert.equal(await search.getAttribute("aria-activedescendant"),"command-1");
      await search.fill("matrix open");
      if (width===320) await page.locator("#command-results > div").tap();
      else await search.press("Enter");
      const input = page.frameLocator(".app-window iframe").locator("#matrix-text");
      await input.fill("77 23");
      await input.press("Alt+Shift+f");
      await search.fill("desktop 2");
      await search.press("Enter");
      await page.locator('[data-workspace-switch="2"][aria-pressed="true"]').waitFor();
      await launcher.click();
      await search.fill("77 23");
      assert.equal(await page.locator("#command-results > div").count(),0);
      await search.fill("switch matrix");
      await search.press("Enter");
      await input.waitFor();
      assert.equal(await input.inputValue(),"77 23");
      await launcher.click();
      await search.fill("drive");
      await search.press("Enter");
      await page.locator(".drive-dialog").waitFor();
      assert.deepEqual(errors,[]);
      await page.close();
      console.log(resolveEngine(), width, "commands passed");
    }
  } finally { await browser.close(); }
});
