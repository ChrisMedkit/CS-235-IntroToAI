import assert from "node:assert/strict";
import { loadConfig } from "../../../christopia-server/src/config.mjs";
import { createAppServer } from "../../../christopia-server/src/http.mjs";
import { Store } from "../../../christopia-server/src/store.mjs";

function parseTransportUserPayload(payload) {
  const userMessage = payload?.messages?.find((msg) => msg.role === "user");
  return userMessage ? JSON.parse(userMessage.content) : null;
}

/**
 * Start an isolated christopia-server app instance on 127.0.0.1:0 with a deterministic local
 * AI transport (recording all payloads in `capturedAiPayloads`).
 */
export async function startLocalAppServer({
  dataDir,
  token,
  allowedOrigins,
  aiModel = "llama3.2",
  aiTransport = null,
}) {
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
  const defaultTransport = async (payload) => {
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
  };

  const server = createAppServer(config, store, {
    aiModel,
    aiTransport: aiTransport ?? defaultTransport,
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

/**
 * Connect an open `social/online.html` Playwright page to `serverUrl` and sign in via the UI.
 */
export async function loginViaOnlineUi(
  page,
  serverUrl,
  creds,
  pageErrors = [],
  { timeoutMs = 8000 } = {},
) {
  await page.waitForFunction(() => typeof window.christopiaClose === "function", null, {
    timeout: timeoutMs,
  });
  await page.fill("#online-server-url", serverUrl, { timeout: timeoutMs });
  await page.click("#online-connect-btn", { timeout: timeoutMs });
  try {
    await page.waitForFunction(
      () => {
        const status = document.getElementById("online-status")?.textContent || "";
        return status.toLowerCase().includes("connected") || status.toLowerCase().includes("server");
      },
      null,
      { timeout: timeoutMs },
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

  await page.click("#tab-account", { timeout: timeoutMs });
  await page.fill("#online-login-username", creds.username, { timeout: timeoutMs });
  await page.fill("#online-login-password", creds.password, { timeout: timeoutMs });
  await page.click('#online-login-form button[type="submit"]', { timeout: timeoutMs });

  await page.waitForFunction(
    (username) => (document.getElementById("online-session-badge")?.textContent || "").includes(`@${username}`),
    creds.username,
    { timeout: timeoutMs },
  );
  assert.equal(await page.locator("#online-logout-btn").isVisible(), true);
}

/**
 * Normalize whitespace across lines in matrix text comparisons.
 */
export function normalizeMatrixText(text) {
  return String(text || "")
    .trim()
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .join("\n");
}
