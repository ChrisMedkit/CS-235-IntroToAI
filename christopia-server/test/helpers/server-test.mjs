import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../../src/config.mjs";
import { createAppServer } from "../../src/http.mjs";
import { createOnline } from "../../src/online.mjs";
import { provisionInviteCode } from "../../src/online-admin.mjs";
import { startServer } from "../../src/server.mjs";
import { Store } from "../../src/store.mjs";

export const TEST_TOKEN = "synthetic-test-bearer-token-0123456789";
export const ALLOWED_ORIGIN = "http://127.0.0.1:4173";

/**
 * Create an isolated temporary directory under os.tmpdir().
 * If a node:test TestContext is passed as the first argument, registers automatic cleanup on t.after().
 */
export async function makeTempDir(tOrPrefix, maybePrefix) {
  const hasTestContext =
    tOrPrefix && typeof tOrPrefix === "object" && typeof tOrPrefix.after === "function";
  const prefix = hasTestContext ? maybePrefix : tOrPrefix;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  if (hasTestContext) {
    tOrPrefix.after(async () => {
      await fs.rm(dir, { recursive: true, force: true });
    });
  }
  return dir;
}

/**
 * Start a loopback test server bound to 127.0.0.1:0 with TEST_TOKEN and ALLOWED_ORIGIN defaults.
 * When `httpOptions` is omitted, delegates to startServer(); otherwise wires createAppServer directly
 * so callers (such as ai.test.mjs) can inject custom transports or loaders.
 */
export async function startTestServer(dataDir, extra = {}, httpOptions = null) {
  const overrides = {
    host: "127.0.0.1",
    port: 0,
    token: TEST_TOKEN,
    allowedOrigins: [ALLOWED_ORIGIN],
    dataDir,
    ...extra,
  };

  if (!httpOptions) {
    return startServer(overrides);
  }

  const config = loadConfig(process.env, overrides);
  const store = new Store(config.dataDir, config.limits);
  await store.init();
  const server = createAppServer(config, store, httpOptions);

  try {
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve();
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
  const port = typeof address === "object" && address ? address.port : config.port;

  return {
    config,
    store,
    server,
    url: `http://${config.host}:${port}`,
    async close() {
      try {
        await new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      } finally {
        await store.close();
      }
    },
  };
}

/**
 * Provision invites and register three synthetic accounts (alice, bob, carol) on an isolated dataDir.
 */
export async function setupThreeUsers(dataDir, nowFn) {
  const env = { CHRISTOPIA_ONLINE_INVITES: "1" };
  const [aliceCode, bobCode, carolCode] = await Promise.all([
    provisionInviteCode({ dataDir, role: "user" }),
    provisionInviteCode({ dataDir, role: "user" }),
    provisionInviteCode({ dataDir, role: "user" }),
  ]);

  const dispatch = createOnline({ dataDir, env, now: nowFn });

  const aliceReg = await dispatch({
    action: "register",
    body: { username: "alice", password: "alice-password-1", code: aliceCode.code },
  });
  const bobReg = await dispatch({
    action: "register",
    body: { username: "bob", password: "bob-password-1", code: bobCode.code },
  });
  const carolReg = await dispatch({
    action: "register",
    body: { username: "carol", password: "carol-password-1", code: carolCode.code },
  });

  assert.equal(aliceReg.status, 201);
  assert.equal(bobReg.status, 201);
  assert.equal(carolReg.status, 201);

  return {
    dispatch,
    env,
    alice: { token: aliceReg.body.token, recoveryCode: aliceReg.body.recoveryCode },
    bob: { token: bobReg.body.token, recoveryCode: bobReg.body.recoveryCode },
    carol: { token: carolReg.body.token, recoveryCode: carolReg.body.recoveryCode },
  };
}

/**
 * Connect two registered synthetic accounts as friends via invite + accept.
 */
export async function makeFriends(dispatch, inviterToken, inviterName, inviteeToken, inviteeName) {
  const inv = await dispatch({ action: "invite", token: inviterToken, body: { username: inviteeName } });
  assert.equal(inv.status, 200);
  const acc = await dispatch({ action: "accept", token: inviteeToken, body: { username: inviterName } });
  assert.equal(acc.status, 200);
}
