// Real Chromium Playwright test for atomic Drive bundle import:
// 1. Late duplicate in IndexedDB rolls back the entire planned bundle (zero partial items/revisions).
// 2. Successful nested bundle import creates parent/child/grandchild hierarchy with revision history.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  gotoAcceptingUnload,
  loadPlaywright,
  openStartMenu,
  withLoopbackBase,
} from "./desktop.browser.mjs";

async function openDriveDialog(page) {
  const menu = await openStartMenu(page);
  const driveBtn = menu
    .getByRole("button", { name: /drive|my files|documents/i })
    .or(menu.getByRole("menuitem", { name: /drive|my files|documents/i }))
    .or(menu.getByRole("link", { name: /drive|my files|documents/i }))
    .first();
  assert.ok((await driveBtn.count()) > 0, "Start menu must include Local Drive");
  await driveBtn.click();
  const driveUi = page.getByRole("dialog", { name: /drive/i });
  await driveUi.waitFor({ state: "visible" });
  return driveUi;
}

async function main() {
  const { chromium } = loadPlaywright();
  const profileDir = mkdtempSync(join(tmpdir(), "christopia-drive-atomic-"));
  const pageErrors = [];

  try {
    await withLoopbackBase(async (base) => {
      const toolsUrl = new URL("tools.html", base).href;
      const context = await chromium.launchPersistentContext(profileDir, { headless: true });

      try {
        const page = context.pages()[0] || (await context.newPage());
        page.on("pageerror", (err) => pageErrors.push(err.message));

        await gotoAcceptingUnload(page, toolsUrl);
        const driveUi = await openDriveDialog(page);

        // Open the Import form while Drive UI has an empty state.items snapshot.
        await driveUi.getByRole("button", { name: /^Import$/i }).click();
        await driveUi.locator("#drive-import-json").waitFor({ state: "visible" });

        // Simulate a concurrent/late write directly in IndexedDB after UI loaded state.items.
        const preExisting = await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          return store.create({
            name: "Late Collision Note",
            parentId: null,
            record: { version: 1, type: "note", data: { text: "pre-existing" } },
          });
        });
        assert.equal(preExisting.name, "Late Collision Note");

        // Attempt to import a 3-item bundle where the 3rd item collides with the late DB item.
        const rollbackBundle = {
          kind: "christopia-drive-bundle",
          version: 1,
          items: [
            { id: "f-rollback", parentId: null, name: "Rollback Folder", record: null },
            {
              id: "n-child",
              parentId: "f-rollback",
              name: "Rollback Child Note",
              record: { version: 1, type: "note", data: { text: "should not persist" } },
            },
            {
              id: "n-late-dup",
              parentId: null,
              name: "Late Collision Note",
              record: { version: 1, type: "note", data: { text: "duplicate" } },
            },
          ],
        };

        await driveUi.locator("#drive-import-json").fill(JSON.stringify(rollbackBundle));
        await driveUi.locator('form button[type="submit"]', { hasText: /^Import$/i }).click();

        const alertBanner = driveUi.locator('[role="alert"]');
        await alertBanner.waitFor({ state: "visible", timeout: 5000 });
        const alertText = await alertBanner.innerText();
        assert.match(alertText, /already exists/i);

        // Verify zero partial items or revisions were left behind by the aborted bundle.
        const afterRollback = await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          const items = await store.list();
          const revisions = await new Promise((resolve, reject) => {
            const req = indexedDB.open(store.DRIVE_DB_NAME, store.DRIVE_DB_VERSION);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction(["revisions"], "readonly");
              const getAll = tx.objectStore("revisions").getAll();
              getAll.onerror = () => reject(getAll.error);
              getAll.onsuccess = () => resolve(getAll.result || []);
              tx.oncomplete = () => db.close();
            };
          });
          return { items, revisions };
        });

        assert.equal(afterRollback.items.length, 1, "Only the pre-existing item should remain");
        assert.equal(afterRollback.items[0].id, preExisting.id);
        assert.equal(
          afterRollback.revisions.length,
          1,
          "No orphaned revisions should remain after bundle rollback",
        );
        assert.equal(afterRollback.revisions[0].itemId, preExisting.id);

        // Also verify rollback when a runtime error occurs midway through IndexedDB writes.
        await page.evaluate(() => {
          const origPut = IDBObjectStore.prototype.put;
          let putCalls = 0;
          window.__restoreIdbPut = () => {
            IDBObjectStore.prototype.put = origPut;
            delete window.__restoreIdbPut;
          };
          IDBObjectStore.prototype.put = function (...args) {
            putCalls += 1;
            if (putCalls === 3) {
              throw new Error("Simulated midway write failure");
            }
            return origPut.apply(this, args);
          };
        });

        try {
          const midwayBundle = {
            kind: "christopia-drive-bundle",
            version: 1,
            items: [
              { id: "m-dir", parentId: null, name: "Midway Folder", record: null },
              {
                id: "m-note",
                parentId: "m-dir",
                name: "Midway Note",
                record: { version: 1, type: "note", data: { text: "must roll back" } },
              },
            ],
          };
          await driveUi.locator("#drive-import-json").fill(JSON.stringify(midwayBundle));
          await driveUi.locator('form button[type="submit"]', { hasText: /^Import$/i }).click();
          await alertBanner.waitFor({ state: "visible", timeout: 5000 });
          const midwayAlertText = await alertBanner.innerText();
          assert.match(midwayAlertText, /Simulated midway write failure/);
        } finally {
          await page.evaluate(() => window.__restoreIdbPut?.());
        }

        const afterMidway = await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          return store.list();
        });
        assert.equal(afterMidway.length, 1, "Midway write error must leave zero partial items");
        assert.equal(afterMidway[0].id, preExisting.id);

        // Now import a valid nested bundle (root folder -> subfolder -> grandchild matrix + sibling plot).
        const nestedBundle = {
          kind: "christopia-drive-bundle",
          version: 1,
          items: [
            { id: "root-dir", parentId: null, name: "Atomic Bundle Root", record: null },
            { id: "sub-dir", parentId: "root-dir", name: "Subfolder Alpha", record: null },
            {
              id: "grandchild-mat",
              parentId: "sub-dir",
              name: "Identity Matrix",
              record: { version: 1, type: "matrix", data: { text: "1 0\n0 1", op: "rref" } },
            },
            {
              id: "child-plot",
              parentId: "root-dir",
              name: "Wave Plot",
              record: {
                version: 1,
                type: "function",
                data: { expressions: ["sin(x)"], mode: "2d", ranges: [-10, 10, -10, 10] },
              },
            },
          ],
        };

        await driveUi.locator("#drive-import-json").fill(JSON.stringify(nestedBundle));
        await driveUi.locator('form button[type="submit"]', { hasText: /^Import$/i }).click();

        // Wait for the import form to close and the root folder item to appear in the UI.
        await driveUi.locator("#drive-import-json").waitFor({ state: "hidden", timeout: 5000 });
        await driveUi.getByText("Atomic Bundle Root").first().waitFor({ state: "visible", timeout: 5000 });

        const afterSuccess = await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          const items = await store.list();
          const histories = {};
          for (const item of items) {
            histories[item.id] = await store.history(item.id);
          }
          return { items, histories };
        });

        assert.equal(afterSuccess.items.length, 5, "Pre-existing item + 4 nested bundle items");
        const byName = new Map(afterSuccess.items.map((item) => [item.name, item]));
        const rootDir = byName.get("Atomic Bundle Root");
        const subDir = byName.get("Subfolder Alpha");
        const grandchildMat = byName.get("Identity Matrix");
        const childPlot = byName.get("Wave Plot");

        assert.ok(rootDir && subDir && grandchildMat && childPlot, "All 4 bundle items must exist");
        assert.equal(rootDir.parentId, null);
        assert.equal(rootDir.record, null);
        assert.equal(subDir.parentId, rootDir.id);
        assert.equal(subDir.record, null);
        assert.equal(grandchildMat.parentId, subDir.id);
        assert.equal(grandchildMat.record?.type, "matrix");
        assert.equal(childPlot.parentId, rootDir.id);
        assert.equal(childPlot.record?.type, "function");

        for (const item of [rootDir, subDir, grandchildMat, childPlot]) {
          assert.equal(item.revision, 1);
          assert.equal(afterSuccess.histories[item.id].length, 1);
          assert.equal(afterSuccess.histories[item.id][0].revision, 1);
        }

        // Navigate into the nested folder hierarchy in the real UI.
        await driveUi.getByText("Atomic Bundle Root").first().dblclick();
        await driveUi.getByText("Subfolder Alpha").first().waitFor({ state: "visible", timeout: 5000 });
        await driveUi.getByText("Subfolder Alpha").first().dblclick();
        await driveUi.getByText("Identity Matrix").first().waitFor({ state: "visible", timeout: 5000 });

        assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
        console.log("Drive atomic bundle import browser test passed.");
      } finally {
        await context.close();
      }
    });
  } finally {
    rmSync(profileDir, { recursive: true, force: true });
  }
}

await main();
