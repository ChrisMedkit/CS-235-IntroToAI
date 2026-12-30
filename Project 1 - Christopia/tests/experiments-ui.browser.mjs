// Real Chromium Playwright UI demo & test for collaborative Experiments in social/online.html
// against an isolated synthetic ephemeral christopia-server (createAppServer with deterministic aiTransport).
import assert from "node:assert/strict";
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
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

function parseTransportUserPayload(payload) {
  const userMessage = payload?.messages?.find((msg) => msg.role === "user");
  return userMessage ? JSON.parse(userMessage.content) : null;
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

  const capturedAiPayloads = [];
  const server = createAppServer(config, store, {
    aiModel: "llama3.2",
    aiTransport: async (payload) => {
      capturedAiPayloads.push(payload);
      const userPayload = parseTransportUserPayload(payload);
      const firstExcerpt = userPayload?.excerpts?.[0];
      const quotes = firstExcerpt
        ? firstExcerpt.text
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => /^(Title:|Matrix dimensions:|Determinant:|Trace:)/.test(line))
        : [];
      return {
        message: {
          role: "assistant",
          content: JSON.stringify({
            supported: quotes.length > 0,
            citations: firstExcerpt?.id && quotes.length > 0 ? [firstExcerpt.id] : [],
            quotes,
          }),
        },
      };
    },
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
    capturedAiPayloads,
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

async function readDriveItemsFromIndexedDb(page) {
  return page.evaluate(
    () =>
      new Promise((resolveIdb, rejectIdb) => {
        const req = indexedDB.open("christopia-drive");
        req.onerror = () => rejectIdb(req.error || new Error("Failed to open christopia-drive"));
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("items")) {
            db.close();
            resolveIdb([]);
            return;
          }
          const tx = db.transaction("items", "readonly");
          const getAllReq = tx.objectStore("items").getAll();
          getAllReq.onerror = () => {
            db.close();
            rejectIdb(getAllReq.error || new Error("Failed to read items store"));
          };
          getAllReq.onsuccess = () => {
            db.close();
            resolveIdb(getAllReq.result || []);
          };
        };
      }),
  );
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

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-experiments-ui-browser-"));
  const adminToken = "synthetic-experiments-ui-token-0123456789";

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

  try {
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "exp-ui-alice" });
    const inviteBob = await provisionInviteCode({ dataDir: tempDataDir, note: "exp-ui-bob" });

    const aliceCreds = { username: "alice_exp_ui", password: "synth-pass-alice-123", code: inviteAlice.code };
    const bobCreds = { username: "bob_exp_ui", password: "synth-pass-bob-123", code: inviteBob.code };

    // 1. Pre-provision Alice and Bob as friends via API in temporary contexts.
    const aliceApi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);
    const bobApi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);
    try {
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
      await aliceApi.context.close();
      await bobApi.context.close();
    }

    // 2. Open social/online.html in separate contexts and log in both Alice and Bob via UI.
    const aliceUi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);
    const bobUi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);
    const alicePage = aliceUi.page;
    const bobPage = bobUi.page;

    await loginViaOnlineUi(alicePage, appServer.url, aliceCreds);
    await loginViaOnlineUi(bobPage, appServer.url, bobCreds);

    // 3. Require Experiments tab (#tab-experiments) and open it on Alice -> starts 3D transform.
    await alicePage.locator("#tab-experiments").waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.click("#tab-experiments", { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.locator("#exp-input").waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.locator("#exp-preview").waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });

    // Fill 3x3 scaling matrix and verify #exp-preview canvas renders.
    const initialMatrix = "2 0 0\n0 3 0\n0 0 4";
    await alicePage.fill("#exp-input", initialMatrix, { timeout: BOUNDED_TIMEOUT_MS });
    const canvasCheck = await waitUntil(
      async () =>
        alicePage.evaluate(() => {
          const canvas = document.getElementById("exp-preview");
          if (!(canvas instanceof HTMLCanvasElement)) return null;
          const rect = canvas.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0 || canvas.width <= 0 || canvas.height <= 0) return null;
          const dataUrl = canvas.toDataURL("image/png");
          return dataUrl.startsWith("data:image/png") ? { width: canvas.width, height: canvas.height } : null;
        }),
      { label: "#exp-preview canvas render" },
    );
    assert.ok(canvasCheck.width > 0 && canvasCheck.height > 0, "Expected non-zero #exp-preview canvas");

    // 5. Title input + save to Drive -> verify IndexedDB.
    const expTitle = "3D Scaling Demo";
    await alicePage.fill("#exp-title", expTitle, { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.click("#exp-drive-save", { timeout: BOUNDED_TIMEOUT_MS });

    const savedDriveItem = await waitUntil(
      async () => {
        const items = await readDriveItemsFromIndexedDb(alicePage);
        return items.find(
          (item) =>
            !item.trashed &&
            (item.name === expTitle || JSON.stringify(item.record || {}).includes("2 0 0")),
        );
      },
      { label: "Drive IndexedDB experiment save" },
    );
    assert.ok(savedDriveItem, "Experiment must be persisted in IndexedDB christopia-drive/items");

    // 6. Publish experiment, select friend + editor role, share.
    await alicePage.click("#exp-create", { timeout: BOUNDED_TIMEOUT_MS });
    await waitUntil(
      async () => {
        const shareBtn = alicePage.locator("#exp-share");
        return (await shareBtn.isVisible()) && (await shareBtn.isEnabled());
      },
      { label: "#exp-create publish ready" },
    );

    await alicePage.selectOption("#exp-friend", bobCreds.username, { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.selectOption("#exp-role", "editor", { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.click("#exp-share", { timeout: BOUNDED_TIMEOUT_MS });

    // 7. Recipient (Bob) refreshes Online Messages and clicks .os-open-experiment.
    await bobPage.click("#tab-messages", { timeout: BOUNDED_TIMEOUT_MS });
    await waitUntil(
      async () => {
        if (await bobPage.locator("#online-refresh-btn").isEnabled()) {
          await bobPage.click("#online-refresh-btn", { timeout: BOUNDED_TIMEOUT_MS });
        }
        return (await bobPage.locator(".os-open-experiment").count()) > 0;
      },
      { label: "Bob receives .os-open-experiment in Messages" },
    );
    await bobPage.locator(".os-open-experiment").first().click({ timeout: BOUNDED_TIMEOUT_MS });
    await bobPage.locator("#exp-input").waitFor({ state: "visible", timeout: BOUNDED_TIMEOUT_MS });

    await waitUntil(
      async () => normalizeMatrixText(await bobPage.inputValue("#exp-input")) === normalizeMatrixText(initialMatrix),
      { label: "Bob loads initial shared experiment matrix" },
    );

    // 8. Both edit #exp-input then #exp-save and observe live sync.
    const aliceEdit = "3 0 0\n0 3 0\n0 0 3";
    await alicePage.fill("#exp-input", aliceEdit, { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.click("#exp-save", { timeout: BOUNDED_TIMEOUT_MS });

    await waitUntil(
      async () => normalizeMatrixText(await bobPage.inputValue("#exp-input")) === normalizeMatrixText(aliceEdit),
      { label: "Bob observes live sync from Alice" },
    );

    const bobEdit = "3 0 0\n0 5 0\n0 0 3";
    await bobPage.fill("#exp-input", bobEdit, { timeout: BOUNDED_TIMEOUT_MS });
    await bobPage.click("#exp-save", { timeout: BOUNDED_TIMEOUT_MS });

    await waitUntil(
      async () => normalizeMatrixText(await alicePage.inputValue("#exp-input")) === normalizeMatrixText(bobEdit),
      { label: "Alice observes live sync from Bob" },
    );

    // 9. Disconnect editor (Bob) via context offline, save, reconnect, verify both converge.
    await bobUi.context.setOffline(true);
    const offlineEdit = "4 0 0\n0 5 0\n0 0 6";
    await bobPage.fill("#exp-input", offlineEdit, { timeout: BOUNDED_TIMEOUT_MS });
    await bobPage.click("#exp-save", { timeout: BOUNDED_TIMEOUT_MS });

    await bobUi.context.setOffline(false);
    if (await bobPage.locator("#online-reconnect-btn").isVisible()) {
      await bobPage.click("#online-reconnect-btn", { timeout: BOUNDED_TIMEOUT_MS }).catch(() => {});
    }

    await waitUntil(
      async () => {
        const aVal = normalizeMatrixText(await alicePage.inputValue("#exp-input"));
        const bVal = normalizeMatrixText(await bobPage.inputValue("#exp-input"));
        return aVal === normalizeMatrixText(offlineEdit) && bVal === normalizeMatrixText(offlineEdit);
      },
      { timeoutMs: 12000, label: "Alice and Bob converge after offline edit + reconnect" },
    );

    // 10. AI explanation via #exp-ai-token, #exp-ai-ask, #exp-ai-answer.
    await alicePage.fill("#exp-ai-token", adminToken, { timeout: BOUNDED_TIMEOUT_MS });
    await alicePage.click("#exp-ai-ask", { timeout: BOUNDED_TIMEOUT_MS });
    const aiAnswerText = await waitUntil(
      async () => {
        const txt = (await alicePage.locator("#exp-ai-answer").textContent())?.trim() || "";
        return txt.length > 0 ? txt : null;
      },
      { label: "#exp-ai-answer populated" },
    );
    assert.match(aiAnswerText, /\[Source-backed\]/);
    assert.match(aiAnswerText, /Determinant:\s*120/);
    assert.match(aiAnswerText, /Trace:\s*15/);
    assert.match(aiAnswerText, /Revision:\s*4/);
    assert.ok(appServer.capturedAiPayloads.length >= 1, "Expected deterministic aiTransport to be called");

    // 11. Download #exp-export and assert valid LaTeX containing final matrix & AI answer.
    const [download] = await Promise.all([
      alicePage.waitForEvent("download", { timeout: BOUNDED_TIMEOUT_MS }),
      alicePage.click("#exp-export", { timeout: BOUNDED_TIMEOUT_MS }),
    ]);
    const downloadPath = await download.path();
    assert.ok(downloadPath, "Expected downloaded LaTeX export path");
    const tex = readFileSync(downloadPath, "utf8");
    assert.match(tex, /\\documentclass/);
    assert.match(tex, /\\begin\{document\}/);
    assert.match(
      tex,
      /\\begin\{bmatrix\}[\s\S]*4\s*&\s*0\s*&\s*0[\s\S]*0\s*&\s*5\s*&\s*0[\s\S]*0\s*&\s*0\s*&\s*6[\s\S]*\\end\{bmatrix\}/,
    );
    assert.match(tex, /\\det\(A\)\s*=\s*120/);
    assert.match(tex, /Revision\s*4/);
    assert.match(tex, /Determinant:\s*120/);
    assert.match(tex, /Trace:\s*15/);
    assert.match(tex, /\\end\{document\}/);

    // 12. Owner revokes access via #exp-revoke and verify Bob's access is removed.
    await alicePage.click("#exp-revoke", { timeout: BOUNDED_TIMEOUT_MS });
    await waitUntil(
      async () => {
        if (await bobPage.locator("#online-refresh-btn").isEnabled()) {
          await bobPage.click("#online-refresh-btn", { timeout: BOUNDED_TIMEOUT_MS }).catch(() => {});
        }
        return bobPage.evaluate((expectedMatrix) => {
          const input = document.getElementById("exp-input");
          const saveBtn = document.getElementById("exp-save");
          const err = document.getElementById("online-error");
          const inputCleared = !input || input.hidden || (input.value || "").trim() === "" || input.value !== expectedMatrix;
          const saveDisabled = !saveBtn || saveBtn.disabled || saveBtn.hidden;
          const errShown = Boolean(err && !err.hidden && (err.textContent || "").trim().length > 0);
          return inputCleared || saveDisabled || errShown;
        }, offlineEdit);
      },
      { label: "Bob access removed after #exp-revoke" },
    );

    // 13. Phone viewport fit check.
    await alicePage.setViewportSize({ width: 390, height: 844 });
    const phoneFit = await alicePage.evaluate(() => {
      const overflowPx = document.documentElement.scrollWidth - window.innerWidth;
      const preview = document.getElementById("exp-preview");
      const previewBox = preview ? preview.getBoundingClientRect() : null;
      return {
        overflowPx,
        previewWidth: previewBox ? previewBox.width : 0,
      };
    });
    assert.ok(phoneFit.overflowPx <= 2, `Expected phone viewport fit without horizontal overflow (got ${phoneFit.overflowPx}px)`);
    assert.ok(phoneFit.previewWidth <= 390, `Expected #exp-preview to fit 390px phone width (got ${phoneFit.previewWidth}px)`);

    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join("; ")}`);

    console.log(
      `PASS: Chromium experiments-ui (${staticServer.origin} <-> ${appServer.url}): login, 3D transform, IndexedDB save, publish/share, live sync, offline/reconnect convergence, deterministic AI, LaTeX export, revoke, phone fit & 0 pageerrors verified.`,
    );
  } finally {
    await browser.close();
    await appServer.close();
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
