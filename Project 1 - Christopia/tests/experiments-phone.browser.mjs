// Real Chromium Playwright UI test for Home -> Online (390px touch embedded frame):
// - Ephemeral synthetic account via isolated christopia-server
// - 390px touch viewport fit on Home and embedded Online frame (no horizontal overflow)
// - #tab-experiments keyboard (ArrowLeft/ArrowRight) and tap navigation
// - #exp-input and #exp-preview rendering + stacked phone fit (no overflow)
// - Minimize / restore preserves embedded Experiments state
// - Logout scrubs experiment content and private state
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { provisionInviteCode } from "../../christopia-server/src/online-admin.mjs";
import { startServer } from "../../christopia-server/src/server.mjs";
import {
  loadPlaywright,
  resolveEngine,
  waitForEmbeddedFrame,
} from "./desktop.browser.mjs";
import {
  assertNoHorizontalOverflow,
  createTrackedPage,
  waitUntil as waitUntilBase,
} from "./helpers/playwright.mjs";
import { startStaticServer } from "./helpers/static-server.mjs";

const BOUNDED_TIMEOUT_MS = 10000;
const waitUntil = (fn, opts = {}) =>
  waitUntilBase(fn, { timeoutMs: BOUNDED_TIMEOUT_MS, ...opts });

async function registerSyntheticAccount(browser, staticOrigin, serverUrl, creds, errors) {
  const { context, page } = await createTrackedPage(browser, {
    url: `${staticOrigin}/social/online.html`,
    timeoutMs: BOUNDED_TIMEOUT_MS,
    errors,
    serviceWorkers: "block",
  });
  try {
    const reg = await page.evaluate(
      async ({ url, username, password, code }) => {
        const { createOnlineClient } = await import("/core/networking/online-client.js");
        const client = createOnlineClient();
        client.connect(url);
        const res = await client.request("register", { username, password, code });
        return { signedIn: client.isSignedIn(), username: res.user?.username };
      },
      { url: serverUrl, ...creds },
    );
    assert.equal(reg.signedIn, true);
    assert.equal(reg.username, creds.username);
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-experiments-phone-browser-"));
  const adminToken = "synthetic-experiments-phone-token-0123456789";

  const prevInvitesEnv = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";

  const staticServer = await startStaticServer();
  const onlineServer = await startServer({
    host: "127.0.0.1",
    port: 0,
    token: adminToken,
    allowedOrigins: [staticServer.origin],
    dataDir: tempDataDir,
  });

  assert.notEqual(
    staticServer.origin,
    onlineServer.url,
    "Static site origin and christopia-server URL must be cross-origin",
  );

  const browser = await playwright[engine].launch({ headless: true });
  const errors = [];

  try {
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "exp-phone-alice" });
    const aliceCreds = {
      username: "alice_phone",
      password: "synth-pass-alice-123",
      code: inviteAlice.code,
    };

    // 1. Pre-provision ephemeral synthetic account via API.
    await registerSyntheticAccount(browser, staticServer.origin, onlineServer.url, aliceCreds, errors);

    // 2. Open Home in a 390px touch context and launch Online embedded frame.
    const { context, page } = await createTrackedPage(browser, {
      timeoutMs: BOUNDED_TIMEOUT_MS,
      errors,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: "block",
    });

    try {
      await page.goto(`${staticServer.origin}/home.html`, { waitUntil: "load" });
      await page.waitForFunction(() => {
        const hrefs = Array.from(document.styleSheets, (sheet) => sheet.href || "");
        return (
          hrefs.some((href) => href.includes("bundles/styles/home.css")) ||
          (hrefs.some((href) => href.includes("shared/styles/style.css")) &&
            hrefs.some((href) => href.includes("apps/home/services.css")))
        );
      });

      const onlineUnit = page.locator('[data-service-id="online"]');
      await onlineUnit.waitFor({ state: "visible" });
      const openOnlineBtn = onlineUnit.getByRole("button", { name: "Open Online" });
      await openOnlineBtn.waitFor({ state: "visible" });

      await assertNoHorizontalOverflow(page, "home.html (before launch)");
      await openOnlineBtn.tap();

      const win = page.locator('#desktop .app-window[data-service-id="online"]');
      await win.waitFor({ state: "visible" });
      const frame = await waitForEmbeddedFrame(page, win, "Online");

      await assertNoHorizontalOverflow(page, "home.html (with Online window)");
      await assertNoHorizontalOverflow(frame, "Online embedded frame (initial)");

      // 3. Connect to synthetic server and log in inside the embedded Online frame.
      await frame.locator("#online-server-url").fill(onlineServer.url);
      await frame.locator("#online-connect-btn").tap();
      await waitUntil(
        async () =>
          frame.locator("#online-status").evaluate((el) => {
            const text = (el.textContent || "").toLowerCase();
            return text.includes("connected") || text.includes("server");
          }),
        { label: "embedded Online server connection" },
      );
      assert.equal(await frame.locator("#online-error").isHidden(), true);

      await frame.locator("#tab-account").tap();
      await frame.locator("#online-login-username").fill(aliceCreds.username);
      await frame.locator("#online-login-password").fill(aliceCreds.password);
      await frame.locator('#online-login-form button[type="submit"]').tap();

      await waitUntil(
        async () =>
          frame
            .locator("#online-session-badge")
            .evaluate((el, username) => (el.textContent || "").includes(`@${username}`), aliceCreds.username),
        { label: "embedded Online login session badge" },
      );
      assert.equal(await frame.locator("#online-logout-btn").isVisible(), true);

      // 4. Test #tab-experiments keyboard (ArrowLeft / ArrowRight) and tap navigation.
      await frame.locator("#tab-account").focus();
      await page.keyboard.press("ArrowLeft");
      await waitUntil(
        async () =>
          frame.locator("#tab-experiments").evaluate((tab) => {
            const panel = document.getElementById("panel-experiments");
            return (
              tab.getAttribute("aria-selected") === "true" &&
              tab.tabIndex === 0 &&
              document.activeElement === tab &&
              Boolean(panel && !panel.hidden)
            );
          }),
        { label: "#tab-experiments keyboard ArrowLeft activation" },
      );

      await page.keyboard.press("ArrowRight");
      await waitUntil(
        async () =>
          frame.locator("#tab-account").evaluate((tab) => tab.getAttribute("aria-selected") === "true"),
        { label: "#tab-account keyboard ArrowRight activation" },
      );

      await frame.locator("#tab-experiments").tap();
      await waitUntil(
        async () =>
          frame.locator("#tab-experiments").evaluate((tab) => {
            const panel = document.getElementById("panel-experiments");
            return tab.getAttribute("aria-selected") === "true" && Boolean(panel && !panel.hidden);
          }),
        { label: "#tab-experiments tap activation" },
      );

      // 5. Exercise #exp-input and #exp-preview, and verify stacked 390px phone fit with no overflow.
      await frame.locator("#exp-input").waitFor({ state: "visible" });
      await frame.locator("#exp-preview").waitFor({ state: "visible" });

      const sampleMatrix = "3 0 0\n0 4 0\n0 0 5";
      const sampleTitle = "Phone Scaling Test";
      await frame.locator("#exp-input").fill(sampleMatrix);
      if ((await frame.locator("#exp-title").count()) > 0) {
        await frame.locator("#exp-title").fill(sampleTitle);
      }

      const canvasCheck = await waitUntil(
        async () =>
          frame.locator("#exp-preview").evaluate((canvas) => {
            if (!(canvas instanceof HTMLCanvasElement)) return null;
            const rect = canvas.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0 || canvas.width <= 0 || canvas.height <= 0) return null;
            const dataUrl = canvas.toDataURL("image/png");
            return dataUrl.startsWith("data:image/png")
              ? { width: canvas.width, height: canvas.height }
              : null;
          }),
        { label: "#exp-preview canvas render" },
      );
      assert.ok(canvasCheck.width > 0 && canvasCheck.height > 0, "Expected non-zero #exp-preview canvas");

      await assertNoHorizontalOverflow(page, "home.html (Experiments tab active)");
      await assertNoHorizontalOverflow(frame, "Online embedded frame (Experiments tab active)");

      const stackedFit = await frame.locator("#online-experiments-root").evaluate((root) => {
        const input = document.getElementById("exp-input");
        const preview = document.getElementById("exp-preview");
        const inputRect = input ? input.getBoundingClientRect() : null;
        const previewRect = preview ? preview.getBoundingClientRect() : null;
        const frameClientWidth = document.documentElement.clientWidth;
        const rootRect = root.getBoundingClientRect();
        return {
          frameClientWidth,
          rootWidth: rootRect.width,
          inputWidth: inputRect ? inputRect.width : 0,
          previewWidth: previewRect ? previewRect.width : 0,
          inputTop: inputRect ? inputRect.top : 0,
          inputBottom: inputRect ? inputRect.bottom : 0,
          previewTop: previewRect ? previewRect.top : 0,
          previewBottom: previewRect ? previewRect.bottom : 0,
        };
      });
      assert.ok(
        stackedFit.inputWidth > 0 && stackedFit.inputWidth <= stackedFit.frameClientWidth,
        `Expected #exp-input width (${stackedFit.inputWidth}px) <= frame clientWidth (${stackedFit.frameClientWidth}px)`,
      );
      assert.ok(
        stackedFit.previewWidth > 0 && stackedFit.previewWidth <= stackedFit.frameClientWidth,
        `Expected #exp-preview width (${stackedFit.previewWidth}px) <= frame clientWidth (${stackedFit.frameClientWidth}px)`,
      );
      assert.ok(
        stackedFit.previewTop >= stackedFit.inputBottom - 2 ||
          stackedFit.inputTop >= stackedFit.previewBottom - 2,
        `Expected #exp-input and #exp-preview to stack vertically on 390px phone: ${JSON.stringify(stackedFit)}`,
      );

      // 6. Minimize and restore Online window via Home dock, verifying embedded Experiments state is preserved.
      await win.locator(".app-minimize").tap();
      assert.equal(await win.evaluate((el) => el.hidden), true, "Minimized Online window must be hidden");
      assert.equal(
        await win.locator("iframe.app-frame").count(),
        1,
        "Minimizing must keep iframe.app-frame in DOM",
      );

      const dockBtn = page.locator(".svc-dock-btn", { hasText: "Online" });
      await dockBtn.waitFor({ state: "visible" });
      await dockBtn.tap();
      await win.waitFor({ state: "visible" });
      assert.equal(await win.evaluate((el) => el.hidden), false, "Restored Online window must set win.hidden = false");
      assert.equal(await frame.locator("#tab-experiments").getAttribute("aria-selected"), "true");
      const restoredValue = await frame.locator("#exp-input").inputValue();
      assert.equal(restoredValue.trim(), sampleMatrix, "Minimize/restore must preserve #exp-input value");
      assert.equal(await frame.locator("#exp-preview").isVisible(), true);

      // 7. Logout and verify experiment content is scrubbed.
      await frame.locator("#online-logout-btn").tap();
      await waitUntil(
        async () =>
          frame
            .locator("#online-session-badge")
            .evaluate((el) => (el.textContent || "").trim() === "Signed out"),
        { label: "embedded Online logout session badge" },
      );

      const scrubbedState = await frame.locator("#online-experiments-root").evaluate((root) => {
        const input = document.getElementById("exp-input");
        const title = document.getElementById("exp-title");
        const logoutBtn = document.getElementById("online-logout-btn");
        return {
          logoutHidden: logoutBtn?.hidden === true,
          rootText: (root.textContent || "").trim(),
          inputValue: input && "value" in input ? String(input.value || "") : "",
          titleValue: title && "value" in title ? String(title.value || "") : "",
        };
      });
      assert.equal(scrubbedState.logoutHidden, true, "Logout button must be hidden after sign out");
      assert.equal(
        scrubbedState.inputValue.includes("3 0 0"),
        false,
        `Logout must scrub #exp-input experiment content (got ${JSON.stringify(scrubbedState.inputValue)})`,
      );
      assert.equal(
        scrubbedState.titleValue,
        "",
        `Logout must scrub #exp-title (got ${JSON.stringify(scrubbedState.titleValue)})`,
      );
      assert.equal(
        scrubbedState.rootText.includes(sampleTitle),
        false,
        "Logout must scrub experiment title from #online-experiments-root",
      );

      assert.deepEqual(errors, [], `Unexpected browser error(s): ${errors.join("; ")}`);

      console.log(
        `PASS: ${engine} 390px touch Home -> Online embedded experiments (${staticServer.origin} <-> ${onlineServer.url}): keyboard/tap #tab-experiments, #exp-input/#exp-preview stacked fit, minimize/restore, logout scrub & 0 errors verified.`,
      );
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
    await onlineServer.close();
    await staticServer.close();
    if (prevInvitesEnv === undefined) {
      delete process.env.CHRISTOPIA_ONLINE_INVITES;
    } else {
      process.env.CHRISTOPIA_ONLINE_INVITES = prevInvitesEnv;
    }
    rmSync(tempDataDir, { recursive: true, force: true });
  }
}

const isMain =
  process.argv[1] &&
  pathToFileURL(realpathSync(process.argv[1])).href ===
    pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href;
if (isMain) {
  await main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
