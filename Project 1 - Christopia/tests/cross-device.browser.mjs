// Cross-engine Playwright integration test:
// - Alice on Chromium desktop (1440x900)
// - Bob on WebKit mobile emulation (390x844, touch)
// - Excluded Carol on Chromium desktop
// - Ephemeral static site + christopia-server, real /core/networking/online-client.js & API
// Covers: guest denial, invite registration, shared event creation & RSVP
// (client.request('social', { op: 'rsvp', id, response: 'going' }) -> event.rsvp),
// private journal encrypted transfer & clean restore across engines (Chromium -> WebKit),
// excluded third isolation, reconnect without duplicates, and revoke.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { provisionInviteCode } from "../../christopia-server/src/online-admin.mjs";
import { startServer } from "../../christopia-server/src/server.mjs";
import {
  createTrackedPage,
  loadPlaywright,
  resolveChromiumLaunchOptions,
} from "./helpers/playwright.mjs";
import { startStaticServer } from "./helpers/static-server.mjs";

async function main() {
  const { chromium, webkit } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-cross-device-"));
  const adminToken = "synthetic-cross-device-token-0123456789";

  const prevInvitesEnv = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";

  const staticServer = await startStaticServer();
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

  const chromiumBrowser = await chromium.launch(resolveChromiumLaunchOptions(chromium));
  const webkitBrowser = await webkit.launch({ headless: true });
  const pageErrors = [];

  try {
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "cross-alice" });
    const inviteBob = await provisionInviteCode({ dataDir: tempDataDir, note: "cross-bob" });
    const inviteCarol = await provisionInviteCode({ dataDir: tempDataDir, note: "cross-carol" });

    // Alice: Chromium desktop; Bob: WebKit 390px mobile emulation; Carol: excluded third (Chromium).
    const alice = await createTrackedPage(chromiumBrowser, {
      url: `${staticServer.origin}/social/online.html`,
      pageErrors,
      viewport: { width: 1440, height: 900 },
      hasTouch: false,
    });
    const bob = await createTrackedPage(webkitBrowser, {
      url: `${staticServer.origin}/social/online.html`,
      pageErrors,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const carol = await createTrackedPage(chromiumBrowser, {
      url: `${staticServer.origin}/social/online.html`,
      pageErrors,
      viewport: { width: 1440, height: 900 },
      hasTouch: false,
    });

    const bobViewport = await bob.page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
      hasTouch: "ontouchstart" in window,
      coarsePointer: window.matchMedia("(pointer: coarse)").matches,
    }));
    assert.equal(bobViewport.width, 390);
    assert.equal(bobViewport.height, 844);
    assert.equal(bobViewport.hasTouch, true, "Bob WebKit mobile context should emulate touch");
    assert.equal(bobViewport.coarsePointer, true, "Bob WebKit mobile context should have coarse pointer");

    const accounts = [
      { label: "alice", page: alice.page, username: "alice_xdev", password: "synth-pass-alice-123", code: inviteAlice.code },
      { label: "bob", page: bob.page, username: "bob_xdev", password: "synth-pass-bob-123", code: inviteBob.code },
      { label: "carol", page: carol.page, username: "carol_xdev", password: "synth-pass-carol-123", code: inviteCarol.code },
    ];

    // 1. Guest denial on both engines.
    for (const [label, page] of [
      ["alice-chromium", alice.page],
      ["bob-webkit-390", bob.page],
    ]) {
      const guestCheck = await page.evaluate(async (serverUrl) => {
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
      assert.deepEqual(guestCheck, { denied: true, status: 401, code: "unauthorized" }, `Guest denial failed on ${label}`);
    }

    // 2. Register Alice (Chromium), Bob (WebKit 390px), and Carol (Chromium) via online-client.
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

    // 3. Friend Alice <-> Bob; keep Carol excluded.
    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("invite", { username: "bob_xdev" });
    });

    const bobAccepted = await bob.page.evaluate(async () => {
      const before = await window.__onlineClient.request("state");
      const acceptRes = await window.__onlineClient.request("accept", { username: "alice_xdev" });
      const after = await window.__onlineClient.request("state");
      return {
        hadIncoming: Boolean(before.incoming?.alice_xdev),
        acceptOk: acceptRes.ok,
        friends: after.friends.map((f) => f.username),
      };
    });
    assert.equal(bobAccepted.hadIncoming, true);
    assert.equal(bobAccepted.acceptOk, true);
    assert.deepEqual(bobAccepted.friends, ["alice_xdev"]);

    // 4. Shared event creation (Alice Chromium) + RSVP (Bob WebKit 390px) -> event.rsvp.
    const createdEvent = await alice.page.evaluate(async () => {
      const res = await window.__onlineClient.request("social", {
        op: "create",
        kind: "event",
        to: "bob_xdev",
        title: "Cross-Device Stargazing",
        date: "2026-12-20T20:00",
        text: "Meet on the observatory deck.",
        mutationId: "m-xdev-event-1",
      });
      return res.item;
    });
    assert.equal(createdEvent.kind, "event");
    assert.equal(createdEvent.from, "alice_xdev");
    assert.equal(createdEvent.to, "bob_xdev");
    assert.equal(createdEvent.title, "Cross-Device Stargazing");

    const bobRsvpResult = await bob.page.evaluate(async (eventId) => {
      const beforeState = await window.__onlineClient.request("state");
      const visibleBefore = beforeState.content.items.find((it) => it.id === eventId) || null;
      const rsvpRes = await window.__onlineClient.request("social", {
        op: "rsvp",
        id: eventId,
        response: "going",
      });
      // Idempotent repeat RSVP with same response.
      const repeatRes = await window.__onlineClient.request("social", {
        op: "rsvp",
        id: eventId,
        response: "going",
      });
      const afterState = await window.__onlineClient.request("state");
      const visibleAfter = afterState.content.items.find((it) => it.id === eventId) || null;
      return {
        visibleBeforeRsvp: visibleBefore?.rsvp,
        rsvpItemRsvp: rsvpRes.item?.rsvp,
        repeatItemRsvp: repeatRes.item?.rsvp,
        visibleAfterRsvp: visibleAfter?.rsvp,
      };
    }, createdEvent.id);
    assert.equal(bobRsvpResult.visibleBeforeRsvp, undefined);
    assert.equal(bobRsvpResult.rsvpItemRsvp, "going");
    assert.equal(bobRsvpResult.repeatItemRsvp, "going");
    assert.equal(bobRsvpResult.visibleAfterRsvp, "going");

    const aliceEventAfterRsvp = await alice.page.evaluate(async (eventId) => {
      const state = await window.__onlineClient.request("state");
      return state.content.items.find((it) => it.id === eventId) || null;
    }, createdEvent.id);
    assert.equal(aliceEventAfterRsvp?.rsvp, "going");

    // 5. Excluded third (Carol) sees nothing, cannot share, and cannot RSVP.
    const carolIsolation = await carol.page.evaluate(async (eventId) => {
      const state = await window.__onlineClient.request("state");
      const shareErrors = [];
      for (const target of ["alice_xdev", "bob_xdev"]) {
        try {
          await window.__onlineClient.request("social", {
            op: "create",
            kind: "event",
            to: target,
            title: "Uninvited Event",
            date: "2026-12-21T18:00",
            mutationId: `m-carol-ev-${target}`,
          });
        } catch (err) {
          shareErrors.push({ target, status: err.status, code: err.code });
        }
      }
      let rsvpErr = null;
      try {
        await window.__onlineClient.request("social", {
          op: "rsvp",
          id: eventId,
          response: "going",
        });
      } catch (err) {
        rsvpErr = { status: err.status, code: err.code };
      }
      return {
        friends: state.friends,
        items: state.content?.items ?? [],
        shareErrors,
        rsvpErr,
      };
    }, createdEvent.id);
    assert.deepEqual(carolIsolation.friends, []);
    assert.deepEqual(carolIsolation.items, []);
    assert.equal(carolIsolation.shareErrors.length, 2);
    for (const e of carolIsolation.shareErrors) {
      assert.equal(e.status, 403);
      assert.equal(e.code, "share_forbidden");
    }
    assert.deepEqual(carolIsolation.rsvpErr, { status: 403, code: "rsvp_forbidden" });

    // 6. Private journal encrypted transfer (Alice Chromium) & clean restore across engines (Alice WebKit 390px).
    const syntheticPages = [
      {
        id: "page-xdev-1",
        parentId: null,
        order: 0,
        icon: "📓",
        title: "Cross-Engine Private Journal",
        blocks: [{ id: "b1", type: "text", text: "Encrypted on Chromium desktop, restored cleanly on WebKit mobile." }],
        favorite: false,
        trashed: false,
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      },
    ];
    const vaultPassphrase = "cross-device-vault-passphrase-4321";

    const aliceVaultUpload = await alice.page.evaluate(
      async ({ pages, passphrase }) => {
        const { deriveKey, encryptJSON, toBase64 } = await import("/apps/social/social-lib.js");
        const { saveRecord } = await import("/core/storage/storage.js");
        const { uploadVault, isValidVault } = await import("/core/networking/online-client.js");

        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iterations = 100_000;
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
    assert.equal(aliceVaultUpload.pagesCiphertext.includes("Encrypted on Chromium desktop"), false);

    // Bob (WebKit) and Carol (Chromium) cannot access Alice's encrypted vault.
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

    // Clean restore of Alice's encrypted vault in a fresh WebKit 390px mobile context.
    const aliceWebkitRestore = await createTrackedPage(webkitBrowser, {
      url: `${staticServer.origin}/social/online.html`,
      pageErrors,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const restoreResult = await aliceWebkitRestore.page.evaluate(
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
        username: "alice_xdev",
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
    await aliceWebkitRestore.context.close();

    // 7. Reconnect across server restart on same port & tempDataDir without duplicates.
    await onlineServer.close();
    onlineServer = null;

    for (const [label, page] of [
      ["alice-chromium", alice.page],
      ["bob-webkit-390", bob.page],
    ]) {
      const offlineCheck = await page.evaluate(async () => {
        try {
          await window.__onlineClient.request("state");
          return { offline: false };
        } catch (err) {
          return { offline: true, code: err.code };
        }
      });
      assert.deepEqual(offlineCheck, { offline: true, code: "OFFLINE" }, `Expected OFFLINE on ${label}`);
    }

    onlineServer = await startServer({
      host: "127.0.0.1",
      port: serverPort,
      token: adminToken,
      allowedOrigins: [staticServer.origin],
      dataDir: tempDataDir,
    });

    const reconnectAlice = await alice.page.evaluate(async () => {
      const replay = await window.__onlineClient.request("social", {
        op: "create",
        kind: "event",
        to: "bob_xdev",
        title: "Cross-Device Stargazing",
        date: "2026-12-20T20:00",
        text: "Meet on the observatory deck.",
        mutationId: "m-xdev-event-1",
      });
      const state = await window.__onlineClient.request("state");
      return {
        replayId: replay.item.id,
        friends: state.friends.map((f) => f.username),
        items: state.content.items,
      };
    });
    assert.equal(reconnectAlice.replayId, createdEvent.id);
    assert.deepEqual(reconnectAlice.friends, ["bob_xdev"]);
    assert.equal(reconnectAlice.items.length, 1);
    assert.equal(reconnectAlice.items[0].rsvp, "going");

    const reconnectBob = await bob.page.evaluate(async (eventId) => {
      const state = await window.__onlineClient.request("state");
      const ev = state.content.items.find((it) => it.id === eventId) || null;
      return {
        friends: state.friends.map((f) => f.username),
        eventCount: state.content.items.length,
        eventRsvp: ev?.rsvp,
      };
    }, createdEvent.id);
    assert.deepEqual(reconnectBob.friends, ["alice_xdev"]);
    assert.equal(reconnectBob.eventCount, 1);
    assert.equal(reconnectBob.eventRsvp, "going");

    // 8. Revoke Bob from Alice (Chromium) and verify Bob (WebKit 390px) loses access.
    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("revoke", { username: "bob_xdev" });
    });

    const afterRevokeBob = await bob.page.evaluate(async (eventId) => {
      const state = await window.__onlineClient.request("state");
      let shareCode = null;
      try {
        await window.__onlineClient.request("social", {
          op: "create",
          kind: "message",
          to: "alice_xdev",
          text: "After revoke",
          mutationId: "m-bob-after-revoke",
        });
      } catch (err) {
        shareCode = err.code;
      }
      let rsvpCode = null;
      try {
        await window.__onlineClient.request("social", {
          op: "rsvp",
          id: eventId,
          response: "declined",
        });
      } catch (err) {
        rsvpCode = err.code;
      }
      return {
        friends: state.friends,
        items: state.content.items,
        shareCode,
        rsvpCode,
      };
    }, createdEvent.id);
    assert.deepEqual(afterRevokeBob.friends, []);
    assert.deepEqual(afterRevokeBob.items, []);
    assert.equal(afterRevokeBob.shareCode, "share_forbidden");
    assert.equal(afterRevokeBob.rsvpCode, "rsvp_forbidden");

    assert.deepEqual(pageErrors, [], "No uncaught page errors expected");

    await carol.context.close();
    await bob.context.close();
    await alice.context.close();

    console.log(
      `PASS: Cross-device integration (Alice Chromium 1440x900 <-> Bob WebKit 390x844 mobile, excluded Carol, ${staticServer.origin} <-> ${onlineServer.url}): guest denial, event create + RSVP, encrypted journal Chromium->WebKit clean restore, reconnect, and revoke verified.`,
    );
  } finally {
    await webkitBrowser.close().catch(() => {});
    await chromiumBrowser.close().catch(() => {});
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
