// Real Chromium Playwright UI test for opt-in Experiment Recovery in social/online.html
// against an isolated synthetic ephemeral christopia-server using a persistent Chromium profile.
import assert from "node:assert/strict";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import os from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../../christopia-server/src/config.mjs";
import { createAppServer } from "../../christopia-server/src/http.mjs";
import { provisionInviteCode } from "../../christopia-server/src/online-admin.mjs";
import { Store } from "../../christopia-server/src/store.mjs";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const BOUNDED_TIMEOUT_MS = 8000;
const MIME = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

function loadPlaywright() {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch (err) {
    throw new Error(
      "Playwright is not resolvable. Set NODE_PATH (e.g. NODE_PATH=/tmp/christopia-release.GWCukG/node_modules).",
      { cause: err },
    );
  }
}

async function startStaticSiteServer() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const target = resolve(SITE_ROOT, rel);
    if (target !== SITE_ROOT && !target.startsWith(`${SITE_ROOT}/`)) {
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
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    createReadStream(finalPath).pipe(res);
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${port}`,
    async close() {
      await new Promise((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    },
  };
}

async function startLocalAppServer({ dataDir, token, allowedOrigins }) {
  const config = loadConfig(process.env, {
    host: "127.0.0.1",
    port: 0,
    token,
    allowedOrigins,
    dataDir,
  });
  const store = new Store(config.dataDir, config.limits);
  await store.init();

  const server = createAppServer(config, store, {
    aiModel: "llama3.2",
    aiTransport: async () => ({
      message: {
        role: "assistant",
        content: JSON.stringify({ supported: false, citations: [], quotes: [] }),
      },
    }),
  });

  try {
    await new Promise((resolveListen, rejectListen) => {
      const onError = (err) => {
        server.off("listening", onListening);
        rejectListen(err);
      };
      const onListening = () => {
        server.off("error", onError);
        resolveListen();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(config.port, config.host);
    });
  } catch (err) {
    await store.close().catch(() => {});
    throw err;
  }

  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : config.port;
  return {
    url: `http://${config.host}:${actualPort}`,
    async close() {
      try {
        await new Promise((resolveClose, rejectClose) => {
          server.close((err) => (err ? rejectClose(err) : resolveClose()));
        });
      } finally {
        await store.close();
      }
    },
  };
}

async function createPage(browser, url, pageErrors) {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: BOUNDED_TIMEOUT_MS });
  return { context, page };
}

async function openPersistentOnlinePage(chromium, profileDir, url, pageErrors) {
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    acceptDownloads: true,
  });
  const page = context.pages()[0] || (await context.newPage());
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: BOUNDED_TIMEOUT_MS });
  return { context, page };
}

async function waitUntil(fn, { timeoutMs = BOUNDED_TIMEOUT_MS, intervalMs = 100, label = "condition" } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      lastValue = await fn();
      if (lastValue) return lastValue;
      lastErr = null;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  const detail = lastErr ? `last error: ${lastErr.message}` : `last value: ${JSON.stringify(lastValue)}`;
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label} (${detail})`);
}

async function loginViaOnlineUi(page, serverUrl, creds, pageErrors = []) {
  await page.waitForFunction(() => typeof window.christopiaClose === "function", null, {
    timeout: BOUNDED_TIMEOUT_MS,
  });
  await page.fill("#online-server-url", serverUrl, { timeout: BOUNDED_TIMEOUT_MS });
  await page.click("#online-connect-btn", { timeout: BOUNDED_TIMEOUT_MS });
  try {
    await page.waitForFunction(
      () => {
        const status = document.getElementById("online-status")?.textContent || "";
        return status.toLowerCase().includes("connected") || status.toLowerCase().includes("server");
      },
      null,
      { timeout: BOUNDED_TIMEOUT_MS },
    );
  } catch (err) {
    const diag = await page.evaluate(() => ({
      url: location.href,
      status: document.getElementById("online-status")?.textContent || "",
      error: document.getElementById("online-error")?.textContent || "",
      errorHidden: document.getElementById("online-error")?.hidden,
    }));
    throw new Error(`Connect failed for ${creds.username}: ${JSON.stringify({ ...diag, pageErrors })}`, {
      cause: err,
    });
  }
  assert.equal(await page.locator("#online-error").isHidden(), true);

  await page.click("#tab-account", { timeout: BOUNDED_TIMEOUT_MS });
  await page.fill("#online-login-username", creds.username, { timeout: BOUNDED_TIMEOUT_MS });
  await page.fill("#online-login-password", creds.password, { timeout: BOUNDED_TIMEOUT_MS });
  await page.click('#online-login-form button[type="submit"]', { timeout: BOUNDED_TIMEOUT_MS });

  await page.waitForFunction(
    (username) => (document.getElementById("online-session-badge")?.textContent || "").includes(`@${username}`),
    creds.username,
    { timeout: BOUNDED_TIMEOUT_MS },
  );
  assert.equal(await page.locator("#online-logout-btn").isVisible(), true);
}

function normalizeMatrixText(text) {
  return String(text || "")
    .trim()
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .join("\n");
}

async function reopenSharedExperimentByTitle(page, title) {
  await page.click("#tab-experiments", { timeout: BOUNDED_TIMEOUT_MS });
  await page.locator("#exp-input").waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });
  await waitUntil(
    async () => {
      const openBtn = page
        .locator(".exp-list-item", { hasText: title })
        .locator("button", { hasText: "Open" });
      if ((await openBtn.count()) > 0 && (await openBtn.first().isVisible())) {
        await openBtn.first().click({ timeout: BOUNDED_TIMEOUT_MS });
        return true;
      }
      return false;
    },
    { label: `reopen shared experiment "${title}"` },
  );
}

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-exp-recovery-data-"));
  const bobProfileDir = mkdtempSync(join(os.tmpdir(), "christopia-exp-recovery-profile-"));
  const adminToken = "synthetic-exp-recovery-token-0123456789";

  const prevInvitesEnv = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";

  const staticServer = await startStaticSiteServer();
  const appServer = await startLocalAppServer({
    dataDir: tempDataDir,
    token: adminToken,
    allowedOrigins: [staticServer.origin],
  });

  assert.notEqual(
    staticServer.origin,
    appServer.url,
    "Static site origin and christopia-server URL must be cross-origin",
  );

  const browser = await chromium.launch({ headless: true });
  const pageErrors = [];
  let bobPersistent = null;

  try {
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "exp-rec-alice" });
    const inviteBob = await provisionInviteCode({ dataDir: tempDataDir, note: "exp-rec-bob" });
    const inviteCarol = await provisionInviteCode({ dataDir: tempDataDir, note: "exp-rec-carol" });

    const aliceCreds = { username: "alice_exp_rec", password: "synth-pass-alice-123", code: inviteAlice.code };
    const bobCreds = { username: "bob_exp_rec", password: "synth-pass-bob-123", code: inviteBob.code };
    const carolCreds = { username: "carol_exp_rec", password: "synth-pass-carol-123", code: inviteCarol.code };

    // 1. Pre-provision Alice, Bob, and Carol; make Alice and Bob friends.
    const apiContexts = await Promise.all([
      createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors),
      createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors),
      createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors),
    ]);
    try {
      const [aliceApi, bobApi, carolApi] = apiContexts;
      for (const [ctx, creds] of [
        [aliceApi, aliceCreds],
        [bobApi, bobCreds],
        [carolApi, carolCreds],
      ]) {
        const reg = await ctx.page.evaluate(
          async ({ serverUrl, username, password, code }) => {
            const { createOnlineClient } = await import("/core/networking/online-client.js");
            const client = createOnlineClient();
            client.connect(serverUrl);
            const res = await client.request("register", { username, password, code });
            window.__onlineClient = client;
            return { signedIn: client.isSignedIn(), username: res.user?.username };
          },
          { serverUrl: appServer.url, ...creds },
        );
        assert.equal(reg.signedIn, true);
        assert.equal(reg.username, creds.username);
      }

      await aliceApi.page.evaluate(async (target) => {
        await window.__onlineClient.request("invite", { username: target });
      }, bobCreds.username);

      const bobAccepted = await bobApi.page.evaluate(async (requester) => {
        const res = await window.__onlineClient.request("accept", { username: requester });
        const state = await window.__onlineClient.request("state");
        return { ok: res.ok, friends: state.friends.map((f) => f.username) };
      }, aliceCreds.username);
      assert.equal(bobAccepted.ok, true);
      assert.deepEqual(bobAccepted.friends, [aliceCreds.username]);
    } finally {
      await Promise.all(apiContexts.map((c) => c.context.close()));
    }

    // 2. Open Alice in a standard context and Bob in a persistent profile context.
    const aliceUi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);
    const alicePage = aliceUi.page;
    await loginViaOnlineUi(alicePage, appServer.url, aliceCreds, pageErrors);

    bobPersistent = await openPersistentOnlinePage(
      chromium,
      bobProfileDir,
      `${staticServer.origin}/social/online.html`,
      pageErrors,
    );
    await loginViaOnlineUi(bobPersistent.page, appServer.url, bobCreds, pageErrors);

    // 3. Alice creates, publishes, and shares an experiment with Bob as editor.
    const expTitle = "Recovery Matrix Demo";
    const initialMatrix = "2 0 0\n0 3 0\n0 0 4";
    await alicePage.click("#tab-experiments", { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.locator("#exp-input").waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.fill("#exp-title", expTitle, { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.fill("#exp-input", initialMatrix, { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.click("#exp-create", { timeout: BOUNDED_TIMEOUT_MS });
    await waitUntil(
      async () => (await alicePage.locator("#exp-share").isVisible()) && (await alicePage.locator("#exp-share").isEnabled()),
      { label: "#exp-create publish ready" },
    );
    await alicePage.selectOption("#exp-friend", bobCreds.username, { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.selectOption("#exp-role", "editor", { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.click("#exp-share", { timeout: BOUNDED_TIMEOUT_MS });

    // 4. Bob opens the shared experiment via Online Messages.
    await bobPersistent.page.click("#tab-messages", { timeout: BOUNDED_TIMEOUT_MS });
    await waitUntil(
      async () => {
        if (await bobPersistent.page.locator("#online-refresh-btn").isEnabled()) {
          await bobPersistent.page.click("#online-refresh-btn", { timeout: BOUNDED_TIMEOUT_MS });
        }
        return (await bobPersistent.page.locator(".os-open-experiment").count()) > 0;
      },
      { label: "Bob receives .os-open-experiment" },
    );
    await bobPersistent.page.locator(".os-open-experiment").first().click({ timeout: BOUNDED_TIMEOUT_MS });
    await bobPersistent.page.locator("#exp-input").waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });
    await waitUntil(
      async () =>
        normalizeMatrixText(await bobPersistent.page.inputValue("#exp-input")) === normalizeMatrixText(initialMatrix),
      { label: "Bob loads initial shared experiment matrix" },
    );

    // 5. Verify opt-in (#exp-recovery-enable checkbox + accessible label), initially unchecked, then enable it.
    const recoveryCheckbox = bobPersistent.page.locator("#exp-recovery-enable");
    await recoveryCheckbox.waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });
    const checkboxMeta = await bobPersistent.page.evaluate(() => {
      const input = document.getElementById("exp-recovery-enable");
      if (!(input instanceof HTMLInputElement)) return null;
      const explicitLabel = document.querySelector('label[for="exp-recovery-enable"]');
      const wrappingLabel = input.closest("label");
      const labelText = (explicitLabel?.textContent || wrappingLabel?.textContent || "").trim();
      return { type: input.type, checked: input.checked, labelText };
    });
    assert.ok(checkboxMeta, "Expected #exp-recovery-enable to be an <input> element");
    assert.equal(checkboxMeta.type, "checkbox", "Expected #exp-recovery-enable to be a checkbox");
    assert.equal(checkboxMeta.checked, false, "Expected #exp-recovery-enable to be opt-in (unchecked by default)");
    assert.ok(checkboxMeta.labelText.length > 0, "Expected #exp-recovery-enable to have a non-empty <label>");

    await recoveryCheckbox.check({ timeout: BOUNDED_TIMEOUT_MS });
    assert.equal(await recoveryCheckbox.isChecked(), true, "Expected #exp-recovery-enable to remain checked");

    // 6. Bob goes offline, edits + saves, then closes the browser before reconnecting.
    const bobOfflineDraft = "7 0 0\n0 8 0\n0 0 9";
    await bobPersistent.context.setOffline(true);
    await bobPersistent.page.fill("#exp-input", bobOfflineDraft, { timeout: BOUNDED_TIMEOUT_MS });
    await bobPersistent.page.click("#exp-save", { timeout: BOUNDED_TIMEOUT_MS });

    await bobPersistent.context.close();
    bobPersistent = null;

    // 7. While Bob is closed, Alice (owner) advances the revision on the server.
    const aliceAdvancedMatrix = "5 0 0\n0 5 0\n0 0 5";
    await alicePage.fill("#exp-input", aliceAdvancedMatrix, { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.click("#exp-save", { timeout: BOUNDED_TIMEOUT_MS });
    await waitUntil(
      async () =>
        normalizeMatrixText(await alicePage.inputValue("#exp-input")) === normalizeMatrixText(aliceAdvancedMatrix),
      { label: "Alice saves advanced revision" },
    );

    // 8. Reopen Bob's same persistent profile, log in, and reopen the authorized shared experiment.
    bobPersistent = await openPersistentOnlinePage(
      chromium,
      bobProfileDir,
      `${staticServer.origin}/social/online.html`,
      pageErrors,
    );
    await loginViaOnlineUi(bobPersistent.page, appServer.url, bobCreds, pageErrors);
    await reopenSharedExperimentByTitle(bobPersistent.page, expTitle);

    // Verify no silent publish occurred on reopen: Alice still has aliceAdvancedMatrix and Bob sees server matrix.
    await waitUntil(
      async () =>
        normalizeMatrixText(await bobPersistent.page.inputValue("#exp-input")) ===
        normalizeMatrixText(aliceAdvancedMatrix),
      { label: "Bob loads Alice's advanced server revision without silent publish" },
    );
    assert.equal(
      normalizeMatrixText(await alicePage.inputValue("#exp-input")),
      normalizeMatrixText(aliceAdvancedMatrix),
      "Alice's server state must not be silently overwritten on Bob's reopen",
    );

    // 9. Restore Bob's local recovery draft via #exp-recovery-restore and verify still no silent publish.
    const restoreBtn = bobPersistent.page.locator("#exp-recovery-restore");
    await restoreBtn.waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });
    assert.equal(await restoreBtn.isEnabled(), true, "Expected #exp-recovery-restore to be enabled");
    await restoreBtn.click({ timeout: BOUNDED_TIMEOUT_MS });

    await waitUntil(
      async () =>
        normalizeMatrixText(await bobPersistent.page.inputValue("#exp-input")) ===
        normalizeMatrixText(bobOfflineDraft),
      { label: "#exp-recovery-restore populates Bob's offline draft" },
    );
    assert.equal(
      normalizeMatrixText(await alicePage.inputValue("#exp-input")),
      normalizeMatrixText(aliceAdvancedMatrix),
      "Clicking #exp-recovery-restore must not silently publish to the server",
    );

    // 10. Bob explicitly saves -> triggers revision conflict because owner advanced revision -> resolve explicitly.
    await bobPersistent.page.click("#exp-save", { timeout: BOUNDED_TIMEOUT_MS });
    const conflictBanner = bobPersistent.page.locator(".exp-conflict-banner");
    await conflictBanner.waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });

    const keepMineBtn = conflictBanner.locator("button", { hasText: "Keep Mine" });
    await keepMineBtn.click({ timeout: BOUNDED_TIMEOUT_MS });

    await waitUntil(
      async () =>
        normalizeMatrixText(await alicePage.inputValue("#exp-input")) === normalizeMatrixText(bobOfflineDraft) &&
        normalizeMatrixText(await bobPersistent.page.inputValue("#exp-input")) ===
          normalizeMatrixText(bobOfflineDraft),
      { timeoutMs: 12000, label: "Alice and Bob converge after explicit conflict resolution" },
    );

    // 11. Create a second offline draft in Bob's profile to test account isolation & revoke isolation.
    const bobSecretOfflineDraft = "9 1 0\n0 9 0\n0 0 9";
    await bobPersistent.context.setOffline(true);
    await bobPersistent.page.fill("#exp-input", bobSecretOfflineDraft, { timeout: BOUNDED_TIMEOUT_MS });
    await bobPersistent.page.click("#exp-save", { timeout: BOUNDED_TIMEOUT_MS });

    await bobPersistent.context.close();
    bobPersistent = null;

    // 12. No leak across accounts: reopen same profile as Carol and verify Bob's draft is not exposed.
    bobPersistent = await openPersistentOnlinePage(
      chromium,
      bobProfileDir,
      `${staticServer.origin}/social/online.html`,
      pageErrors,
    );
    await loginViaOnlineUi(bobPersistent.page, appServer.url, carolCreds, pageErrors);
    await bobPersistent.page.click("#tab-experiments", { timeout: BOUNDED_TIMEOUT_MS });
    await bobPersistent.page.locator("#exp-input").waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });

    const carolLeakCheck = await bobPersistent.page.evaluate((secretDraft) => {
      const restore = document.getElementById("exp-recovery-restore");
      const restoreVisible = Boolean(restore && !restore.hidden && restore.offsetParent !== null);
      const inputVal = document.getElementById("exp-input")?.value || "";
      return { restoreVisible, hasSecretDraft: inputVal.includes(secretDraft) };
    }, bobSecretOfflineDraft);
    assert.equal(carolLeakCheck.restoreVisible, false, "Recovery restore must not leak across accounts");
    assert.equal(carolLeakCheck.hasSecretDraft, false, "Offline draft content must not leak across accounts");

    await bobPersistent.context.close();
    bobPersistent = null;

    // 13. No leak after revoke: Alice revokes Bob, Bob reopens same profile, logs in, cannot restore/access draft.
    await alicePage.click("#exp-revoke", { timeout: BOUNDED_TIMEOUT_MS });
    await waitUntil(
      async () => {
        const grantsText = (await alicePage.locator(".exp-pill-group").allTextContents()).join(" ");
        return !grantsText.includes(`@${bobCreds.username}`);
      },
      { label: "Alice revokes Bob's collaborator grant" },
    );

    bobPersistent = await openPersistentOnlinePage(
      chromium,
      bobProfileDir,
      `${staticServer.origin}/social/online.html`,
      pageErrors,
    );
    await loginViaOnlineUi(bobPersistent.page, appServer.url, bobCreds, pageErrors);
    await bobPersistent.page.click("#tab-experiments", { timeout: BOUNDED_TIMEOUT_MS });
    await bobPersistent.page.locator("#exp-input").waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });

    const revokedLeakCheck = await bobPersistent.page.evaluate(
      ({ title, secretDraft }) => {
        const restore = document.getElementById("exp-recovery-restore");
        const restoreAvailable = Boolean(
          restore && !restore.hidden && !restore.disabled && restore.offsetParent !== null,
        );
        const sharedItemsText = Array.from(document.querySelectorAll(".exp-list-item"))
          .map((el) => el.textContent || "")
          .join("\n");
        const inputVal = document.getElementById("exp-input")?.value || "";
        return {
          restoreAvailable,
          hasRevokedTitle: sharedItemsText.includes(title),
          hasSecretDraft: inputVal.includes(secretDraft),
        };
      },
      { title: expTitle, secretDraft: bobSecretOfflineDraft },
    );
    assert.equal(revokedLeakCheck.hasRevokedTitle, false, "Revoked experiment must not appear in Bob's shared list");
    assert.equal(revokedLeakCheck.restoreAvailable, false, "Recovery restore must not be offered after revoke");
    assert.equal(revokedLeakCheck.hasSecretDraft, false, "Offline draft must not leak after revoke");

    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join("; ")}`);

    console.log(
      `PASS: Chromium experiment-recovery (${staticServer.origin} <-> ${appServer.url}): opt-in, offline edit+save, persistent profile reopen, restore without silent publish, conflict + explicit resolution, account & revoke isolation verified.`,
    );
  } finally {
    if (bobPersistent) {
      await bobPersistent.context.close().catch(() => {});
    }
    await browser.close();
    await appServer.close();
    await staticServer.close();
    if (prevInvitesEnv === undefined) {
      delete process.env.CHRISTOPIA_ONLINE_INVITES;
    } else {
      process.env.CHRISTOPIA_ONLINE_INVITES = prevInvitesEnv;
    }
    rmSync(tempDataDir, { recursive: true, force: true });
    rmSync(bobProfileDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
