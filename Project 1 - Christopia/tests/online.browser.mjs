// Real Chromium Playwright integration test for Online accounts, invitations,
// friend sharing, reconnect, revocation/block, encrypted journal vault sync,
// clean-device restore, and account isolation against an ephemeral loopback christopia-server.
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

async function createAccountPage(browser, staticOrigin, pageErrors) {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto(`${staticOrigin}/social/online.html`, { waitUntil: "domcontentloaded" });
  return { context, page };
}

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-online-browser-"));
  const adminToken = "synthetic-online-browser-token-0123456789";

  // Enable invitations in this isolated test process only.
  const prevInvitesEnv = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";

  const staticServer = await startStaticSiteServer();
  let onlineServer = await startServer({
    host: "127.0.0.1",
    port: 0,
    token: adminToken,
    allowedOrigins: [staticServer.origin],
    dataDir: tempDataDir,
  });

  const serverPort = Number(new URL(onlineServer.url).port);
  assert.notEqual(
    staticServer.origin,
    onlineServer.url,
    "Static site origin and christopia-server URL must be cross-origin",
  );

  const browser = await chromium.launch({ headless: true });
  const pageErrors = [];

  try {
    // Provision one-use invite codes via online-admin.
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "synthetic-alice" });
    const inviteBob = await provisionInviteCode({ dataDir: tempDataDir, note: "synthetic-bob" });
    const inviteCarol = await provisionInviteCode({ dataDir: tempDataDir, note: "synthetic-carol" });

    // Separate browser contexts for three synthetic accounts.
    const alice = await createAccountPage(browser, staticServer.origin, pageErrors);
    const bob = await createAccountPage(browser, staticServer.origin, pageErrors);
    const carol = await createAccountPage(browser, staticServer.origin, pageErrors);

    const accounts = [
      { label: "alice", page: alice.page, username: "alice_synth", password: "synth-pass-alice-123", code: inviteAlice.code },
      { label: "bob", page: bob.page, username: "bob_synth", password: "synth-pass-bob-123", code: inviteBob.code },
      { label: "carol", page: carol.page, username: "carol_synth", password: "synth-pass-carol-123", code: inviteCarol.code },
    ];

    // 1. Guest denial + register three accounts via /core/networking/online-client.js.
    const guestCheck = await alice.page.evaluate(async (serverUrl) => {
      const { createOnlineClient } = await import("/core/networking/online-client.js");
      const guest = createOnlineClient();
      guest.connect(serverUrl);
      try {
        await guest.request("state");
        return { denied: false };
      } catch (err) {
        return { denied: true, status: err.status, code: err.code };
      }
    }, onlineServer.url);
    assert.equal(guestCheck.denied, true);
    assert.equal(guestCheck.status, 401);
    assert.equal(guestCheck.code, "unauthorized");

    for (const acc of accounts) {
      const reg = await acc.page.evaluate(
        async ({ serverUrl, username, password, code }) => {
          const { createOnlineClient } = await import("/core/networking/online-client.js");
          const beforeKeys = Object.keys(localStorage);
          const client = createOnlineClient();
          client.connect(serverUrl);
          const res = await client.request("register", { username, password, code });
          window.__onlineClient = client;
          const afterKeys = Object.keys(localStorage);
          const tokenPersisted = afterKeys.some(
            (k) =>
              k.toLowerCase().includes("token") ||
              k.toLowerCase().includes("online") ||
              k.toLowerCase().includes("session") ||
              (res.token && String(localStorage.getItem(k)).includes(res.token)),
          );
          return {
            signedIn: client.isSignedIn(),
            username: res.user?.username,
            hasRecoveryCode: typeof res.recoveryCode === "string" && res.recoveryCode.length > 0,
            newKeys: afterKeys.filter((k) => !beforeKeys.includes(k)),
            tokenPersisted,
          };
        },
        {
          serverUrl: onlineServer.url,
          username: acc.username,
          password: acc.password,
          code: acc.code,
        },
      );
      assert.equal(reg.signedIn, true);
      assert.equal(reg.username, acc.username);
      assert.equal(reg.hasRecoveryCode, true);
      assert.deepEqual(reg.newKeys, [], "Registration must not add any localStorage keys");
      assert.equal(reg.tokenPersisted, false, "Auth tokens must never be persisted to localStorage");
    }

    // Reusing an already-consumed invite code must fail.
    const reusedCode = await carol.page.evaluate(
      async ({ serverUrl, code }) => {
        const { createOnlineClient } = await import("/core/networking/online-client.js");
        const c = createOnlineClient();
        c.connect(serverUrl);
        try {
          await c.request("register", { username: "extra_synth", password: "synth-pass-extra-123", code });
          return { rejected: false };
        } catch (err) {
          return { rejected: true, status: err.status, code: err.code };
        }
      },
      { serverUrl: onlineServer.url, code: inviteAlice.code },
    );
    assert.equal(reusedCode.rejected, true);
    assert.equal(reusedCode.status, 403);
    assert.equal(reusedCode.code, "invalid_invite_code");

    // 2. Two friends (Alice <-> Bob) + excluded third (Carol).
    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("invite", { username: "bob_synth" });
    });

    const bobAccepted = await bob.page.evaluate(async () => {
      const before = await window.__onlineClient.request("state");
      const acceptRes = await window.__onlineClient.request("accept", { username: "alice_synth" });
      const after = await window.__onlineClient.request("state");
      return {
        hadIncoming: Boolean(before.incoming?.alice_synth),
        acceptOk: acceptRes.ok,
        friends: after.friends.map((f) => f.username),
      };
    });
    assert.equal(bobAccepted.hadIncoming, true);
    assert.equal(bobAccepted.acceptOk, true);
    assert.deepEqual(bobAccepted.friends, ["alice_synth"]);

    // Share items between Alice and Bob.
    const aliceMsg = await alice.page.evaluate(async () => {
      const res = await window.__onlineClient.request("social", {
        op: "create",
        kind: "message",
        to: "bob_synth",
        text: "Synthetic hello Bob",
        mutationId: "m-alice-bob-1",
      });
      return res.item;
    });
    assert.equal(aliceMsg.from, "alice_synth");
    assert.equal(aliceMsg.to, "bob_synth");

    const bobPost = await bob.page.evaluate(async () => {
      const res = await window.__onlineClient.request("social", {
        op: "create",
        kind: "post",
        to: "alice_synth",
        title: "Synthetic Lab Note",
        text: "Shared with Alice only",
        mutationId: "m-bob-alice-1",
      });
      return res.item;
    });
    assert.equal(bobPost.from, "bob_synth");
    assert.equal(bobPost.to, "alice_synth");

    // Excluded third (Carol) cannot share with Alice or Bob and sees none of their content.
    const carolIsolation = await carol.page.evaluate(async () => {
      const state = await window.__onlineClient.request("state");
      const errors = [];
      for (const target of ["alice_synth", "bob_synth"]) {
        try {
          await window.__onlineClient.request("social", {
            op: "create",
            kind: "message",
            to: target,
            text: "Should be forbidden",
            mutationId: `m-carol-${target}`,
          });
        } catch (err) {
          errors.push({ target, status: err.status, code: err.code });
        }
      }
      return {
        friends: state.friends,
        items: state.content?.items ?? [],
        errors,
      };
    });
    assert.deepEqual(carolIsolation.friends, []);
    assert.deepEqual(carolIsolation.items, []);
    assert.equal(carolIsolation.errors.length, 2);
    for (const e of carolIsolation.errors) {
      assert.equal(e.status, 403);
      assert.equal(e.code, "share_forbidden");
    }

    const aliceShareToCarol = await alice.page.evaluate(async () => {
      try {
        await window.__onlineClient.request("social", {
          op: "create",
          kind: "message",
          to: "carol_synth",
          text: "Should fail",
          mutationId: "m-alice-carol-1",
        });
        return { forbidden: false };
      } catch (err) {
        return { forbidden: true, status: err.status, code: err.code };
      }
    });
    assert.deepEqual(aliceShareToCarol, { forbidden: true, status: 403, code: "share_forbidden" });

    // 3. Disconnect and reconnect server on same port & tempDataDir without duplicates.
    await onlineServer.close();
    onlineServer = null;

    const offlineCheck = await alice.page.evaluate(async () => {
      try {
        await window.__onlineClient.request("state");
        return { offline: false };
      } catch (err) {
        return { offline: true, code: err.code };
      }
    });
    assert.deepEqual(offlineCheck, { offline: true, code: "OFFLINE" });

    onlineServer = await startServer({
      host: "127.0.0.1",
      port: serverPort,
      token: adminToken,
      allowedOrigins: [staticServer.origin],
      dataDir: tempDataDir,
    });

    const reconnectAlice = await alice.page.evaluate(async () => {
      // Idempotent replay of existing mutationId after reconnect must not duplicate.
      const replay = await window.__onlineClient.request("social", {
        op: "create",
        kind: "message",
        to: "bob_synth",
        text: "Synthetic hello Bob",
        mutationId: "m-alice-bob-1",
      });
      const state = await window.__onlineClient.request("state");
      return {
        replayId: replay.item.id,
        friends: state.friends.map((f) => f.username),
        itemIds: state.content.items.map((it) => it.id),
      };
    });
    assert.equal(reconnectAlice.replayId, aliceMsg.id);
    assert.deepEqual(reconnectAlice.friends, ["bob_synth"]);
    assert.equal(reconnectAlice.itemIds.length, 2);
    assert.ok(reconnectAlice.itemIds.includes(aliceMsg.id));
    assert.ok(reconnectAlice.itemIds.includes(bobPost.id));

    // 4. Revocation and block.
    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("revoke", { username: "bob_synth" });
    });

    const afterRevokeBob = await bob.page.evaluate(async () => {
      const state = await window.__onlineClient.request("state");
      let shareCode = null;
      try {
        await window.__onlineClient.request("social", {
          op: "create",
          kind: "message",
          to: "alice_synth",
          text: "After revoke",
          mutationId: "m-bob-after-revoke",
        });
      } catch (err) {
        shareCode = err.code;
      }
      return {
        friends: state.friends,
        items: state.content.items,
        shareCode,
      };
    });
    assert.deepEqual(afterRevokeBob.friends, []);
    assert.deepEqual(afterRevokeBob.items, []);
    assert.equal(afterRevokeBob.shareCode, "share_forbidden");

    // Re-friend, then block.
    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("invite", { username: "bob_synth" });
    });
    await bob.page.evaluate(async () => {
      await window.__onlineClient.request("accept", { username: "alice_synth" });
    });
    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("block", { username: "bob_synth" });
    });

    const afterBlockBob = await bob.page.evaluate(async () => {
      const state = await window.__onlineClient.request("state");
      let inviteErr = null;
      try {
        await window.__onlineClient.request("invite", { username: "alice_synth" });
      } catch (err) {
        inviteErr = { status: err.status, code: err.code };
      }
      return {
        friends: state.friends,
        items: state.content.items,
        inviteErr,
      };
    });
    assert.deepEqual(afterBlockBob.friends, []);
    assert.deepEqual(afterBlockBob.items, []);
    assert.deepEqual(afterBlockBob.inviteErr, { status: 403, code: "blocked" });

    // 5. Real encrypted journal vault via existing crypto helpers, clean restore in second context, and isolation.
    const syntheticPages = [
      {
        id: "page-synth-1",
        parentId: null,
        order: 0,
        icon: "📓",
        title: "Synthetic Private Journal",
        blocks: [{ id: "b1", type: "text", text: "Encrypted synthetic entry for restore verification." }],
        favorite: false,
        trashed: false,
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      },
    ];
    const vaultPassphrase = "synthetic-vault-passphrase-9876";

    const aliceVaultUpload = await alice.page.evaluate(
      async ({ pages, passphrase }) => {
        const { deriveKey, encryptJSON, toBase64 } = await import("/apps/social/social-lib.js");
        const { saveRecord } = await import("/core/storage/storage.js");
        const { uploadVault, isValidVault } = await import("/core/networking/online-client.js");

        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iterations = 1000;
        const key = await deriveKey(passphrase, salt, iterations);
        const vault = {
          salt: toBase64(salt),
          iterations,
          check: await encryptJSON(key, "christopia"),
          pages: await encryptJSON(key, pages),
        };
        await saveRecord("journal-vault", vault, null);
        const uploaded = await uploadVault(window.__onlineClient, 0);
        return {
          revision: uploaded.revision,
          valid: isValidVault(uploaded.vault),
          pagesCiphertext: uploaded.vault.pages.data,
        };
      },
      { pages: syntheticPages, passphrase: vaultPassphrase },
    );
    assert.equal(aliceVaultUpload.revision, 1);
    assert.equal(aliceVaultUpload.valid, true);
    assert.equal(aliceVaultUpload.pagesCiphertext.includes("Encrypted synthetic entry"), false);

    // Bob and Carol cannot access Alice's encrypted vault.
    for (const other of [bob, carol]) {
      const otherVaultRes = await other.page.evaluate(async () => {
        const { downloadVault } = await import("/core/networking/online-client.js");
        try {
          await downloadVault(window.__onlineClient);
          return { isolated: false };
        } catch (err) {
          return { isolated: true, code: err.code };
        }
      });
      assert.deepEqual(otherVaultRes, { isolated: true, code: "REMOTE_VAULT_MISSING" });
    }

    // Clean restore of Alice's encrypted vault in a fresh second browser context.
    const aliceRestore = await createAccountPage(browser, staticServer.origin, pageErrors);
    const restoreResult = await aliceRestore.page.evaluate(
      async ({ serverUrl, username, password, passphrase }) => {
        const { createOnlineClient, downloadVault, isValidVault } = await import("/core/networking/online-client.js");
        const { loadRecord } = await import("/core/storage/storage.js");
        const { deriveKey, decryptJSON, fromBase64 } = await import("/apps/social/social-lib.js");

        const hadLocalBefore = localStorage.getItem("christopia:journal-vault") !== null;
        const client = createOnlineClient();
        client.connect(serverUrl);
        await client.request("login", { username, password });

        const first = await downloadVault(client);
        const second = await downloadVault(client);

        const loaded = await loadRecord("journal-vault", null, { validate: isValidVault });
        const key = await deriveKey(
          passphrase,
          fromBase64(loaded.data.salt),
          loaded.data.iterations,
        );
        const check = await decryptJSON(key, loaded.data.check);
        const pages = await decryptJSON(key, loaded.data.pages);

        return {
          hadLocalBefore,
          firstRestored: first.restored,
          firstRevision: first.revision,
          secondRestored: second.restored,
          secondAlreadyInSync: second.alreadyInSync,
          loadedStatus: loaded.status,
          check,
          pages,
        };
      },
      {
        serverUrl: onlineServer.url,
        username: "alice_synth",
        password: accounts[0].password,
        passphrase: vaultPassphrase,
      },
    );

    assert.equal(restoreResult.hadLocalBefore, false);
    assert.equal(restoreResult.firstRestored, true);
    assert.equal(restoreResult.firstRevision, 1);
    assert.equal(restoreResult.secondRestored, false);
    assert.equal(restoreResult.secondAlreadyInSync, true);
    assert.equal(restoreResult.loadedStatus, "ok");
    assert.equal(restoreResult.check, "christopia");
    assert.deepEqual(restoreResult.pages, syntheticPages);
    assert.deepEqual(pageErrors, [], "No uncaught page errors expected");

    await aliceRestore.context.close();
    await carol.context.close();
    await bob.context.close();
    await alice.context.close();

    console.log(
      `PASS: Chromium Online integration (${staticServer.origin} <-> ${onlineServer.url}): 3 accounts, invite codes, friend sharing, reconnect, revoke/block, encrypted vault & clean restore verified.`,
    );
  } finally {
    await browser.close().catch(() => {});
    if (onlineServer) {
      await onlineServer.close().catch(() => {});
    }
    await staticServer.close().catch(() => {});
    rmSync(tempDataDir, { recursive: true, force: true });
    if (prevInvitesEnv === undefined) {
      delete process.env.CHRISTOPIA_ONLINE_INVITES;
    } else {
      process.env.CHRISTOPIA_ONLINE_INVITES = prevInvitesEnv;
    }
  }
}

await main();
