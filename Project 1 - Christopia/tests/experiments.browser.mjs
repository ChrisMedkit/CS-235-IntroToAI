// Real Chromium Playwright integration test for collaborative Experiments sync:
// math-lab transform saved to Drive (IndexedDB), 2 friends + excluded third,
// viewer (denied save) -> editor grant, real social message referencing experiment id,
// two-way presence, offline save (context.setOffline) + reconnect convergence,
// conflict + explicit resolution, revision history, and revoke clearing/blocking.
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

async function waitUntil(fn, { timeoutMs = 8000, intervalMs = 100, label = "condition" } = {}) {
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

function makeTransformRecord(input, index = 0, seed = 42) {
  return {
    version: 1,
    type: "experiment",
    data: {
      appId: "math-lab",
      state: {
        category: "math",
        labId: "transform",
        input,
        seed,
        index,
      },
    },
  };
}

function hasPendingWork(state) {
  if (!state || !state.pending) return false;
  if (Array.isArray(state.pending)) return state.pending.length > 0;
  if (typeof state.pending === "number") return state.pending > 0;
  if (typeof state.pending === "object") return Object.keys(state.pending).length > 0;
  return Boolean(state.pending);
}

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-experiments-browser-"));
  const adminToken = "synthetic-experiments-browser-token-0123456789";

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

  const browser = await chromium.launch({ headless: true });
  const pageErrors = [];

  try {
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "exp-alice" });
    const inviteBob = await provisionInviteCode({ dataDir: tempDataDir, note: "exp-bob" });
    const inviteCarol = await provisionInviteCode({ dataDir: tempDataDir, note: "exp-carol" });

    const alice = await createAccountPage(browser, staticServer.origin, pageErrors);
    const bob = await createAccountPage(browser, staticServer.origin, pageErrors);
    const carol = await createAccountPage(browser, staticServer.origin, pageErrors);

    const accounts = [
      { label: "alice", page: alice.page, username: "alice_synth", password: "synth-pass-alice-123", code: inviteAlice.code },
      { label: "bob", page: bob.page, username: "bob_synth", password: "synth-pass-bob-123", code: inviteBob.code },
      { label: "carol", page: carol.page, username: "carol_synth", password: "synth-pass-carol-123", code: inviteCarol.code },
    ];

    // 1. Register three accounts and establish friendship between Alice and Bob (Carol excluded).
    for (const acc of accounts) {
      const reg = await acc.page.evaluate(
        async ({ serverUrl, username, password, code }) => {
          const { createOnlineClient } = await import("/core/networking/online-client.js");
          const client = createOnlineClient();
          client.connect(serverUrl);
          const res = await client.request("register", { username, password, code });
          window.__onlineClient = client;
          return { signedIn: client.isSignedIn(), username: res.user?.username };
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
    }

    await alice.page.evaluate(async () => {
      await window.__onlineClient.request("invite", { username: "bob_synth" });
    });
    const bobAccepted = await bob.page.evaluate(async () => {
      const res = await window.__onlineClient.request("accept", { username: "alice_synth" });
      return res.ok;
    });
    assert.equal(bobAccepted, true);

    // 2. Save a valid math-lab transform experiment to Drive (IndexedDB) via saveDriveCopy/readDriveExperiment.
    const initialRecord = makeTransformRecord("[[1,0,0],[0,1,0],[0,0,1]]", 0, 42);
    const savedDriveItem = await alice.page.evaluate(async (rawRecord) => {
      const { saveDriveCopy, readDriveExperiment } = await import("/apps/experiments/experiment-records.js");
      const created = await saveDriveCopy("Transform Lab Baseline", rawRecord);
      const record = await readDriveExperiment(created.id);
      return {
        id: created.id,
        name: created.name,
        revision: created.revision,
        record,
      };
    }, initialRecord);

    assert.ok(savedDriveItem.id);
    assert.equal(savedDriveItem.revision, 1);
    assert.equal(savedDriveItem.record.type, "experiment");
    assert.equal(savedDriveItem.record.data.appId, "math-lab");
    assert.equal(savedDriveItem.record.data.state.labId, "transform");

    // 3. Initialize experiment-sync instances on all three pages (no UI dependency).
    for (const acc of accounts) {
      await acc.page.evaluate(async () => {
        const { createExperimentSync } = await import("/apps/experiments/experiment-sync.js");
        window.__expChanges = [];
        window.__expSync = createExperimentSync({
          client: window.__onlineClient,
          onChange(state) {
            window.__expChanges.push(state);
          },
        });
      });
    }

    // 4. Alice creates the experiment from the Drive record read via readDriveExperiment.
    const createdExp = await alice.page.evaluate(
      async ({ title, driveId }) => {
        const { readDriveExperiment } = await import("/apps/experiments/experiment-records.js");
        const record = await readDriveExperiment(driveId);
        await window.__expSync.create(title, record);
        const state = window.__expSync.getState();
        const listed = await window.__expSync.list();
        return { state, listed };
      },
      { title: savedDriveItem.name, driveId: savedDriveItem.id },
    );

    const expId = createdExp.state.snapshot?.id;
    assert.ok(expId, "Created experiment must have an id");
    assert.equal(createdExp.state.snapshot.title, "Transform Lab Baseline");
    assert.equal(createdExp.state.snapshot.owner, "alice_synth");
    assert.equal(createdExp.state.snapshot.role, "owner");
    assert.ok(createdExp.state.snapshot.revision >= 1);
    assert.deepEqual(createdExp.state.snapshot.record, savedDriveItem.record);
    assert.ok(
      Array.isArray(createdExp.listed) && createdExp.listed.some((item) => item.id === expId),
      "Alice's list() must include the newly created experiment",
    );

    // Excluded third (Carol) cannot open or save to Alice's experiment.
    const carolDenied = await carol.page.evaluate(
      async ({ id, record, expectedRevision }) => {
        let openDenied = false;
        try {
          await window.__expSync.open(id);
        } catch {
          openDenied = true;
        }
        let saveDenied = false;
        try {
          await window.__onlineClient.request("experiments", {
            op: "save",
            id,
            record,
            expectedRevision,
            mutationId: "m-carol-denied-save",
          });
        } catch {
          saveDenied = true;
        }
        const listed = await window.__expSync.list();
        return { openDenied, saveDenied, listedHasId: listed.some((it) => it.id === id) };
      },
      {
        id: expId,
        record: makeTransformRecord("[[9,0,0],[0,9,0],[0,0,9]]", 9, 42),
        expectedRevision: createdExp.state.snapshot.revision,
      },
    );
    assert.equal(carolDenied.openDenied, true);
    assert.equal(carolDenied.saveDenied, true);
    assert.equal(carolDenied.listedHasId, false);

    // 5. Alice grants Bob "viewer" -> Bob can open, but save is denied.
    const viewerGrantState = await alice.page.evaluate(async () => {
      await window.__expSync.grant("bob_synth", "viewer");
      return window.__expSync.getState();
    });
    assert.ok(
      viewerGrantState.snapshot.grants.some(
        (g) => g.username === "bob_synth" && g.role === "viewer",
      ),
    );

    const bobViewerCheck = await bob.page.evaluate(
      async ({ id, record }) => {
        await window.__expSync.open(id);
        const state = window.__expSync.getState();
        let syncSaveDenied = false;
        try {
          await window.__expSync.save(record);
        } catch {
          syncSaveDenied = true;
        }
        let rawSaveDenied = false;
        try {
          await window.__onlineClient.request("experiments", {
            op: "save",
            id,
            record,
            expectedRevision: state.snapshot.revision,
            mutationId: "m-bob-viewer-denied-save",
          });
        } catch {
          rawSaveDenied = true;
        }
        return {
          role: state.snapshot?.role,
          record: state.snapshot?.record,
          syncSaveDenied,
          rawSaveDenied,
        };
      },
      { id: expId, record: makeTransformRecord("[[2,0,0],[0,2,0],[0,0,2]]", 1, 42) },
    );
    assert.equal(bobViewerCheck.role, "viewer");
    assert.deepEqual(bobViewerCheck.record, savedDriveItem.record);
    assert.equal(bobViewerCheck.syncSaveDenied, true);
    assert.equal(bobViewerCheck.rawSaveDenied, true);

    // 6. Alice grants Bob "editor", sends a real social message using experimentMessage(id), and Bob parses & opens it.
    await alice.page.evaluate(async ({ id }) => {
      const { experimentMessage } = await import("/apps/experiments/experiment-records.js");
      await window.__expSync.grant("bob_synth", "editor");
      await window.__onlineClient.request("social", {
        op: "create",
        kind: "message",
        to: "bob_synth",
        text: experimentMessage(id),
        mutationId: `m-alice-share-exp-${id}`,
      });
    }, { id: expId });

    const bobOpenedFromMsg = await bob.page.evaluate(async () => {
      const { parseExperimentMessage } = await import("/apps/experiments/experiment-records.js");
      const socialState = await window.__onlineClient.request("state");
      let parsedId = null;
      const msg = (socialState.content?.items ?? []).find((it) => {
        if (it.from !== "alice_synth") return false;
        const candidate = parseExperimentMessage(it.text);
        if (!candidate) return false;
        parsedId = candidate;
        return true;
      });
      if (!msg || !parsedId) return { foundMessage: false };
      await window.__expSync.open(parsedId);
      await window.__expSync.refresh();
      const state = window.__expSync.getState();
      return {
        foundMessage: true,
        parsedId,
        role: state.snapshot?.role,
        id: state.snapshot?.id,
      };
    });

    assert.equal(bobOpenedFromMsg.foundMessage, true);
    assert.equal(bobOpenedFromMsg.parsedId, expId);
    assert.equal(bobOpenedFromMsg.id, expId);
    assert.equal(bobOpenedFromMsg.role, "editor");

    // 7. Two-way presence: both Alice and Bob see each other in snapshot.presence.
    const twoWayPresence = await waitUntil(
      async () => {
        const [aState, bState] = await Promise.all([
          alice.page.evaluate(async () => {
            await window.__expSync.refresh();
            return window.__expSync.getState();
          }),
          bob.page.evaluate(async () => {
            await window.__expSync.refresh();
            return window.__expSync.getState();
          }),
        ]);
        const aPres = aState.snapshot?.presence ?? [];
        const bPres = bState.snapshot?.presence ?? [];
        const aHasBoth = aPres.includes("alice_synth") && aPres.includes("bob_synth");
        const bHasBoth = bPres.includes("alice_synth") && bPres.includes("bob_synth");
        return aHasBoth && bHasBoth ? { aPres, bPres } : false;
      },
      { timeoutMs: 8000, intervalMs: 150, label: "two-way presence for alice_synth and bob_synth" },
    );
    assert.ok(twoWayPresence.aPres.includes("bob_synth"));
    assert.ok(twoWayPresence.bPres.includes("alice_synth"));

    // 8. Offline save (context.setOffline) then reconnect convergence.
    const offlineRecord = makeTransformRecord("[[0,-1,0],[1,0,0],[0,0,1]]", 2, 42);
    await bob.context.setOffline(true);

    const bobOfflineState = await bob.page.evaluate(async (record) => {
      try {
        await window.__expSync.save(record);
      } catch {
        // Offline queue implementations may resolve or reject while retaining pending state.
      }
      return window.__expSync.getState();
    }, offlineRecord);

    assert.equal(hasPendingWork(bobOfflineState), true, "Offline save must leave pending state");
    assert.deepEqual(bobOfflineState.pending, offlineRecord);

    await bob.context.setOffline(false);

    const converged = await waitUntil(
      async () => {
        const [bState, aState] = await Promise.all([
          bob.page.evaluate(async () => {
            try {
              await window.__expSync.resume();
            } catch {
              // ignore if already active
            }
            await window.__expSync.refresh();
            return window.__expSync.getState();
          }),
          alice.page.evaluate(async () => {
            await window.__expSync.refresh();
            return window.__expSync.getState();
          }),
        ]);
        if (hasPendingWork(bState)) return false;
        const aRec = JSON.stringify(aState.snapshot?.record);
        const bRec = JSON.stringify(bState.snapshot?.record);
        const target = JSON.stringify(offlineRecord);
        if (aRec === target && bRec === target && aState.snapshot.revision === bState.snapshot.revision) {
          return { aState, bState };
        }
        return false;
      },
      { timeoutMs: 8000, intervalMs: 150, label: "offline save reconnect convergence" },
    );
    assert.deepEqual(converged.aState.snapshot.record, offlineRecord);
    assert.deepEqual(converged.bState.snapshot.record, offlineRecord);

    // 9. Conflict and explicit resolution ("local").
    const bobConflictRecord = makeTransformRecord("[[2,0,0],[0,1,0],[0,0,1]]", 3, 42);
    const aliceConflictRecord = makeTransformRecord("[[1,0,0],[0,3,0],[0,0,1]]", 4, 42);

    await bob.context.setOffline(true);
    await bob.page.evaluate(async (record) => {
      try {
        await window.__expSync.save(record);
      } catch {
        // Queued offline at base revision.
      }
    }, bobConflictRecord);

    // Alice advances the server revision while Bob is offline.
    const aliceAdvanced = await alice.page.evaluate(async (record) => {
      await window.__expSync.save(record);
      return window.__expSync.getState();
    }, aliceConflictRecord);
    assert.deepEqual(aliceAdvanced.snapshot.record, aliceConflictRecord);

    // Bring Bob back online and wait for conflict detection.
    await bob.context.setOffline(false);
    const conflictDetected = await waitUntil(
      async () => {
        const bState = await bob.page.evaluate(async () => {
          try {
            await window.__expSync.resume();
          } catch {
            // ignore
          }
          try {
            await window.__expSync.refresh();
          } catch {
            // ignore
          }
          return window.__expSync.getState();
        });
        return bState.status === "conflict" ? bState : false;
      },
      { timeoutMs: 8000, intervalMs: 150, label: "Bob conflict detection" },
    );
    assert.equal(conflictDetected.status, "conflict");

    // Resolve explicitly in favor of local, then verify both converge.
    await bob.page.evaluate(async () => {
      await window.__expSync.resolve("local");
    });

    const resolvedConvergence = await waitUntil(
      async () => {
        const [bState, aState] = await Promise.all([
          bob.page.evaluate(async () => {
            await window.__expSync.refresh();
            return window.__expSync.getState();
          }),
          alice.page.evaluate(async () => {
            await window.__expSync.refresh();
            return window.__expSync.getState();
          }),
        ]);
        if (bState.status === "conflict" || hasPendingWork(bState)) return false;
        const target = JSON.stringify(bobConflictRecord);
        if (
          JSON.stringify(aState.snapshot?.record) === target &&
          JSON.stringify(bState.snapshot?.record) === target &&
          aState.snapshot.revision === bState.snapshot.revision
        ) {
          return { aState, bState };
        }
        return false;
      },
      { timeoutMs: 8000, intervalMs: 150, label: "post-resolution convergence" },
    );
    assert.deepEqual(resolvedConvergence.aState.snapshot.record, bobConflictRecord);
    assert.deepEqual(resolvedConvergence.bState.snapshot.record, bobConflictRecord);

    // 10. History shows the progression of revisions.
    const historyEntries = await alice.page.evaluate(async () => {
      return window.__expSync.history();
    });
    assert.ok(Array.isArray(historyEntries), "history() must return an array");
    assert.ok(historyEntries.length >= 4, `Expected at least 4 history entries, got ${historyEntries.length}`);

    // 11. Revoke clears Bob's access and blocks subsequent operations.
    await alice.page.evaluate(async () => {
      await window.__expSync.revoke("bob_synth");
    });

    const bobRevoked = await bob.page.evaluate(
      async ({ id, record, expectedRevision }) => {
        let refreshDenied = false;
        try {
          await window.__expSync.refresh();
        } catch {
          refreshDenied = true;
        }
        const stateAfterRefresh = window.__expSync.getState();

        let openDenied = false;
        try {
          await window.__expSync.open(id);
        } catch {
          openDenied = true;
        }

        const listed = await window.__expSync.list();

        let rawSaveDenied = false;
        try {
          await window.__onlineClient.request("experiments", {
            op: "save",
            id,
            record,
            expectedRevision,
            mutationId: "m-bob-after-revoke",
          });
        } catch {
          rawSaveDenied = true;
        }

        return {
          refreshDenied,
          snapshotCleared: stateAfterRefresh.snapshot === null,
          openDenied,
          listedHasId: Array.isArray(listed) && listed.some((it) => it.id === id),
          rawSaveDenied,
        };
      },
      {
        id: expId,
        record: makeTransformRecord("[[8,0,0],[0,8,0],[0,0,8]]", 5, 42),
        expectedRevision: resolvedConvergence.aState.snapshot.revision,
      },
    );

    assert.ok(
      bobRevoked.refreshDenied || bobRevoked.snapshotCleared,
      "Revoke must reject refresh or clear Bob's snapshot",
    );
    assert.equal(bobRevoked.openDenied, true);
    assert.equal(bobRevoked.listedHasId, false);
    assert.equal(bobRevoked.rawSaveDenied, true);

    // Clean up sync instances.
    for (const acc of accounts) {
      await acc.page.evaluate(() => {
        window.__expSync?.destroy();
      });
    }

    assert.deepEqual(pageErrors, [], "No uncaught page errors expected");

    await carol.context.close();
    await bob.context.close();
    await alice.context.close();

    console.log(
      `PASS: Chromium Experiments integration (${staticServer.origin} <-> ${onlineServer.url}): Drive math-lab transform, viewer/editor grants, social ref, two-way presence, offline convergence, conflict resolution, history, and revoke verified.`,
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
