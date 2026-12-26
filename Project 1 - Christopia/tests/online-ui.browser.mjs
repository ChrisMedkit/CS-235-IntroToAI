// Real Chromium Playwright UI test for social/online.html against an isolated
// synthetic ephemeral christopia-server.
import assert from "node:assert/strict";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import os from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { provisionInviteCode } from "../../christopia-server/src/online-admin.mjs";
import { startServer } from "../../christopia-server/src/server.mjs";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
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

async function createPage(browser, url, pageErrors) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return { context, page };
}

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-online-ui-browser-"));
  const adminToken = "synthetic-online-ui-token-0123456789";

  const prevInvitesEnv = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";

  const staticServer = await startStaticSiteServer();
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

  const browser = await chromium.launch({ headless: true });
  const pageErrors = [];

  try {
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "ui-alice" });
    const inviteBob = await provisionInviteCode({ dataDir: tempDataDir, note: "ui-bob" });

    const aliceCreds = { username: "alice_ui", password: "synth-pass-alice-123", code: inviteAlice.code };
    const bobCreds = { username: "bob_ui", password: "synth-pass-bob-123", code: inviteBob.code };

    // 1. Pre-provision Alice and Bob as friends via API.
    const aliceApi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);
    const bobApi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);

    for (const [ctx, creds] of [
      [aliceApi, aliceCreds],
      [bobApi, bobCreds],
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
        { serverUrl: onlineServer.url, ...creds },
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

    await aliceApi.context.close();

    // 2. Open actual social/online.html UI in a clean context for Alice.
    const aliceUi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);
    const page = aliceUi.page;

    // Connect to the synthetic ephemeral server.
    await page.fill("#online-server-url", onlineServer.url);
    await page.click("#online-connect-btn");
    await page.waitForFunction(() => {
      const status = document.getElementById("online-status")?.textContent || "";
      return status.toLowerCase().includes("connected") || status.toLowerCase().includes("server");
    });
    assert.equal(await page.locator("#online-error").isHidden(), true);

    // Log in as Alice via Account tab.
    await page.click("#tab-account");
    await page.fill("#online-login-username", aliceCreds.username);
    await page.fill("#online-login-password", aliceCreds.password);
    await page.click('#online-login-form button[type="submit"]');

    await page.waitForFunction(
      (username) => (document.getElementById("online-session-badge")?.textContent || "").includes(`@${username}`),
      aliceCreds.username,
    );
    assert.equal(await page.locator("#online-logout-btn").isVisible(), true);

    // 3. Switch to Messages tab and send message via #os-message-input and .os-composer.
    await page.click("#tab-messages");
    await page.locator("#os-message-input").waitFor({ state: "visible" });
    const messageComposer = page.locator("#online-messages-root .os-composer");
    await messageComposer.waitFor({ state: "visible" });

    const messageText = "Hello Bob from online.html UI test";
    await page.fill("#os-message-input", messageText);
    await messageComposer.locator('button[type="submit"]').click();

    const bubbleLocator = page.locator("#online-messages-root .os-bubble-text", { hasText: messageText });
    await bubbleLocator.waitFor({ state: "visible" });

    // 4. Verify Bob receives the message via API.
    const bobReceived = await bobApi.page.evaluate(async () => {
      const state = await window.__onlineClient.request("state");
      return state.content?.items ?? [];
    });
    const delivered = bobReceived.find(
      (it) => it.kind === "message" && it.from === aliceCreds.username && it.to === bobCreds.username && it.text === messageText,
    );
    assert.ok(delivered, "Bob must receive Alice's message via API");

    // 5. Click accessible 'Revoke message' button in Alice's UI.
    await page.getByRole("button", { name: "Revoke message" }).click();
    await bubbleLocator.waitFor({ state: "detached" });

    // 6. Verify Bob no longer sees the revoked message via API.
    const bobAfterRevoke = await bobApi.page.evaluate(async () => {
      const state = await window.__onlineClient.request("state");
      return state.content?.items ?? [];
    });
    assert.equal(
      bobAfterRevoke.some((it) => it.id === delivered.id || it.text === messageText),
      false,
      "Bob must no longer see the revoked message",
    );

    // 7. Log out and verify DOM clears.
    await page.click("#online-logout-btn");
    await page.waitForFunction(
      () => document.getElementById("online-session-badge")?.textContent?.trim() === "Signed out",
    );

    const clearedDom = await page.evaluate(() => ({
      logoutHidden: document.getElementById("online-logout-btn")?.hidden === true,
      friendsGuestVisible: document.getElementById("online-friends-guest")?.hidden === false,
      friendsContentHidden: document.getElementById("online-friends-content")?.hidden === true,
      authViewsVisible: document.getElementById("online-auth-views")?.hidden === false,
      accountViewHidden: document.getElementById("online-account-view")?.hidden === true,
      messagesChildCount: document.getElementById("online-messages-root")?.children.length ?? -1,
      sharingChildCount: document.getElementById("online-sharing-root")?.children.length ?? -1,
    }));
    assert.deepEqual(clearedDom, {
      logoutHidden: true,
      friendsGuestVisible: true,
      friendsContentHidden: true,
      authViewsVisible: true,
      accountViewHidden: true,
      messagesChildCount: 0,
      sharingChildCount: 0,
    });

    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join("; ")}`);

    console.log(
      `PASS: Chromium social/online.html UI (${staticServer.origin} <-> ${onlineServer.url}): connect, login, message send, API delivery, revoke, logout DOM clear & 0 pageerrors verified.`,
    );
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

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
