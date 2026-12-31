// Real Chromium Playwright journey for Christopia Drive AF features:
// 1. Version history diffs (Diff vs Current / Diff vs Previous / Snapshot Preview), Restore as copy, and monotonic Restore rev.
// 2. Verified v2 SHA-256 backup export, tamper detection blocking commit, and Skip / Auto-rename live dry-run import policies.
// 3. Storage Health & Recovery inspector: corrupt row detection & cleanup, backup status, confirmed Empty Recycle Bin, and 390px overflow check.
import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertLoopbackUrl, startStaticServer } from "./helpers/static-server.mjs";
import {
  assertNoHorizontalOverflow,
  createTrackedPage,
  loadPlaywright,
  resolveChromiumLaunchOptions,
  waitUntil,
} from "./helpers/playwright.mjs";

const BACKUP_META_KEY = "christopia:drive:backup-meta:v1";

async function readDownloadText(download) {
  const stream = await download.createReadStream();
  if (stream) {
    const chunks = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  const path = await download.path();
  return readFileSync(path, "utf8");
}

async function openDriveDialog(page) {
  const start = page.getByRole("button", { name: /^start$/i }).or(page.locator(".start-button")).first();
  await start.waitFor({ state: "visible", timeout: 10000 });
  const menu = page.locator("#start-menu");
  if ((await start.getAttribute("aria-expanded")) !== "true") {
    await start.click();
  }
  await menu.waitFor({ state: "visible", timeout: 5000 });
  const driveBtn = menu
    .getByRole("button", { name: /^drive/i })
    .or(menu.getByRole("menuitem", { name: /^drive/i }))
    .or(menu.getByRole("link", { name: /^drive/i }))
    .first();
  assert.ok((await driveBtn.count()) > 0, "Start menu must include Local Drive");
  await driveBtn.click();
  const driveUi = page.getByRole("dialog", { name: /drive/i });
  await driveUi.waitFor({ state: "visible", timeout: 5000 });
  return driveUi;
}

async function withBaseUrl(fn) {
  if (process.env.BASE_URL) {
    return fn(assertLoopbackUrl(process.env.BASE_URL));
  }
  const server = await startStaticServer({ cacheControl: "no-store", swCacheControl: "no-store" });
  try {
    return await fn(new URL(server.url));
  } finally {
    await server.close();
  }
}

async function main() {
  const { chromium } = loadPlaywright();
  await withBaseUrl(async (base) => {
    const browser = await chromium.launch(resolveChromiumLaunchOptions(chromium));
    try {
      const toolsUrl = new URL("tools.html", base).href;
      const { context, page, pageErrors } = await createTrackedPage(browser, {
        url: toolsUrl,
        acceptDownloads: true,
        viewport: { width: 1200, height: 800 },
        timeoutMs: 10000,
      });

      try {
        const driveUi = await openDriveDialog(page);

        // =========================================================================
        // 1. Version History Diff, Restore as copy, and monotonic Restore rev
        // =========================================================================
        await driveUi.getByRole("button", { name: "+ Document" }).click();
        await driveUi.locator("#drive-new-doc-name").fill("Study Note");
        await driveUi.locator("#drive-new-doc-type").selectOption("note");
        await driveUi.locator("#drive-doc-note-text").fill("Alpha line\nBeta line\nGamma line");
        await driveUi.getByRole("button", { name: "Create document" }).click();
        await driveUi.locator(".drive-list").getByText("Study Note").waitFor({ state: "visible" });

        // Edit twice to create revisions 2 and 3.
        await driveUi.getByRole("button", { name: "Edit", exact: true }).click();
        await driveUi.locator("#drive-doc-note-text").fill("Alpha line\nBeta line v2\nGamma line\nDelta line");
        await driveUi.getByRole("button", { name: "Save revision" }).click();
        await driveUi.locator(".drive-list .drive-row-meta", { hasText: "r2" }).waitFor({ state: "visible" });

        await driveUi.getByRole("button", { name: "Edit", exact: true }).click();
        await driveUi.locator("#drive-doc-note-text").fill("Alpha line\nBeta line v3\nGamma line\nDelta line\nEpsilon line");
        await driveUi.getByRole("button", { name: "Save revision" }).click();
        await driveUi.locator(".drive-list .drive-row-meta", { hasText: "r3" }).waitFor({ state: "visible" });

        // Open Revisions and inspect Rev 1.
        await driveUi.getByRole("button", { name: "Revisions", exact: true }).click();
        await waitUntil(
          async () => (await driveUi.locator(".drive-history-item").count()) === 3,
          { label: "3 revision rows" },
        );

        const rev1Row = driveUi.locator(".drive-history-item", { hasText: "Rev 1:" });
        await rev1Row.locator(".drive-rev-badges .drive-rev-badge").first().waitFor({ state: "visible" });
        await rev1Row.getByRole("button", { name: "Inspect" }).click();

        const diffCurrentTab = driveUi.getByRole("tab", { name: "Diff vs Current" });
        assert.equal(await diffCurrentTab.getAttribute("aria-selected"), "true");

        const diffBox = driveUi.locator(".drive-diff-box");
        await diffBox.waitFor({ state: "visible" });
        const removedLinesText = await diffBox.locator(".drive-diff-line--del").allInnerTexts();
        const addedLinesText = await diffBox.locator(".drive-diff-line--add").allInnerTexts();
        assert.ok(
          removedLinesText.some((line) => line.includes("- Beta line")),
          `Expected removed line in diff vs current, got: ${JSON.stringify(removedLinesText)}`,
        );
        assert.ok(
          addedLinesText.some((line) => line.includes("+ Beta line v3")) &&
            addedLinesText.some((line) => line.includes("+ Epsilon line")),
          `Expected added lines in diff vs current, got: ${JSON.stringify(addedLinesText)}`,
        );

        // Verify Snapshot Preview tab renders Rev 1 snapshot without Rev 3 additions.
        await driveUi.getByRole("tab", { name: "Snapshot Preview" }).click();
        const snapshotText = await driveUi.locator(".drive-inspector-panel").innerText();
        assert.match(snapshotText, /Beta line/);
        assert.doesNotMatch(snapshotText, /Epsilon line/);
        await diffCurrentTab.click();

        // Click "Restore as copy" on Rev 1: original stays rev 3, new rev-1 copy created.
        await rev1Row.getByRole("button", { name: "Restore as copy" }).click();
        await waitUntil(
          async () => (await driveUi.locator(".drive-list .drive-row-btn").count()) === 2,
          { label: "copy item created in list" },
        );

        const afterCopy = await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          return store.list();
        });
        assert.equal(afterCopy.length, 2);
        const origAfterCopy = afterCopy.find((i) => i.name === "Study Note");
        const copyItem = afterCopy.find((i) => i.id !== origAfterCopy?.id);
        assert.equal(origAfterCopy?.revision, 3, "Original must remain at rev 3 after Restore as copy");
        assert.equal(copyItem?.revision, 1, "Restored copy must start at rev 1");
        assert.equal(copyItem?.record?.data?.text, "Alpha line\nBeta line\nGamma line");

        // Click "Restore rev" on Rev 1: original advances monotonically to rev 4 with rev-1 content.
        await rev1Row.getByRole("button", { name: "Restore rev" }).click();
        await waitUntil(
          async () => (await driveUi.locator(".drive-history-item").count()) === 4,
          { label: "4 revision rows after Restore rev" },
        );

        const afterRestoreRev = await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          return store.list();
        });
        const origRestored = afterRestoreRev.find((i) => i.id === origAfterCopy.id);
        assert.equal(origRestored?.revision, 4, "Original must advance monotonically to rev 4");
        assert.equal(origRestored?.record?.data?.text, "Alpha line\nBeta line\nGamma line");

        // Verify DUPLICATE_NAME recovery box ("Restore content only (keep current name)"):
        // Create a temporary item colliding with a renamed note's rev-1 name, test collision recovery, then clean it up.
        const collisionSetup = await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          const temp = await store.create({
            name: "Temp Original",
            parentId: null,
            record: { version: 1, type: "note", data: { text: "v1 text" } },
          });
          const renamed = await store.update(temp.id, temp.revision, {
            name: "Temp Renamed",
            record: { version: 1, type: "note", data: { text: "v2 text" } },
          });
          const blocker = await store.create({
            name: "Temp Original",
            parentId: null,
            record: { version: 1, type: "note", data: { text: "blocker" } },
          });
          return { tempId: renamed.id, blockerId: blocker.id, blockerRev: blocker.revision };
        });

        await driveUi.getByRole("button", { name: "Refresh" }).click();
        await driveUi.locator(".drive-list").getByText("Temp Renamed").click();
        await driveUi.getByRole("button", { name: "Revisions", exact: true }).click();
        await waitUntil(
          async () => (await driveUi.locator(".drive-history-item").count()) === 2,
          { label: "2 revisions for Temp Renamed" },
        );
        await driveUi.locator(".drive-history-item", { hasText: "Rev 1:" }).getByRole("button", { name: "Restore rev" }).click();
        await driveUi.locator(".drive-history-conflict-box").waitFor({ state: "visible" });
        await driveUi.getByRole("button", { name: "Restore content only (keep current name)" }).click();
        await waitUntil(
          async () => (await driveUi.locator(".drive-history-item").count()) === 3,
          { label: "3 revisions after Restore content only" },
        );
        const afterKeepName = await page.evaluate(async (ids) => {
          const store = await import("/core/storage/drive-store.js");
          const item = await store.get(ids.tempId);
          await store.update(ids.tempId, item.revision, { trashed: true });
          await store.update(ids.blockerId, ids.blockerRev, { trashed: true });
          await store.purgeTrashed([ids.tempId, ids.blockerId]);
          return item;
        }, collisionSetup);
        assert.equal(afterKeepName?.name, "Temp Renamed");
        assert.equal(afterKeepName?.revision, 3);
        assert.equal(afterKeepName?.record?.data?.text, "v1 text");
        await driveUi.getByRole("button", { name: "Refresh" }).click();

        // =========================================================================
        // 2. Verified v2 Backup Export, Tamper Block, and Skip / Auto-rename Dry-Run
        // =========================================================================
        const [exportDownload] = await Promise.all([
          page.waitForEvent("download"),
          driveUi.getByRole("button", { name: /^Export Drive$/i }).click(),
        ]);
        const exportedJson = await readDownloadText(exportDownload);
        const exportedBundle = JSON.parse(exportedJson);
        assert.equal(exportedBundle.kind, "christopia-drive-bundle");
        assert.equal(exportedBundle.version, 2);
        assert.match(exportedBundle.integrity?.digest || "", /^[0-9a-f]{64}$/i);
        assert.equal(exportedBundle.items?.length, 2);

        const backupMetaRaw = await page.evaluate((key) => localStorage.getItem(key), BACKUP_META_KEY);
        assert.ok(backupMetaRaw, "Backup metadata must be recorded in localStorage");
        assert.doesNotMatch(backupMetaRaw, /Alpha line|Beta line/, "Backup metadata must never store file contents");
        const backupMeta = JSON.parse(backupMetaRaw);
        assert.equal(backupMeta.scope, "drive");
        assert.equal(backupMeta.itemCount, 2);
        assert.equal(backupMeta.digestPrefix, exportedBundle.integrity.digest.slice(0, 12).toLowerCase());

        // Tamper 1 byte in payload text so schema stays valid but SHA-256 mismatches.
        const tamperIdx = exportedJson.indexOf("Alpha line");
        assert.ok(tamperIdx !== -1, "Expected Alpha line in exported v2 JSON");
        const tamperedJson =
          exportedJson.slice(0, tamperIdx) + "Blpha" + exportedJson.slice(tamperIdx + 5);
        assert.equal(tamperedJson.length, exportedJson.length, "Tamper should alter 1 byte only");

        await driveUi.getByRole("button", { name: /^Import$/i }).click();
        const jsonBox = driveUi.locator("#drive-import-json");
        const policySelect = driveUi.locator("#drive-import-policy");
        const previewPanel = driveUi.locator(".drive-import-preview");

        await jsonBox.fill(tamperedJson);
        await previewPanel.getByText(/Checksum mismatch - blocked/i).waitFor({ state: "visible" });
        await driveUi.locator('form button[type="submit"]', { hasText: /^Import$/i }).click();

        const alertBanner = driveUi.locator('[role="alert"]');
        await alertBanner.waitFor({ state: "visible" });
        assert.match(await alertBanner.innerText(), /checksum|mismatch|integrity|blocked/i);

        // Paste untampered v2 bundle under Skip collisions -> verify dry-run counts & no-op commit.
        await policySelect.selectOption("skip");
        await jsonBox.fill(exportedJson);
        await previewPanel.getByText(/SHA-256 verified/i).waitFor({ state: "visible" });
        await previewPanel.getByText(/New: 0 · Renamed: 0 · Skipped: 2/i).waitFor({ state: "visible" });
        await driveUi.locator('form button[type="submit"]', { hasText: /^Import$/i }).click();
        await driveUi
          .locator(".drive-status-bar")
          .getByText(/All 2 item\(s\) already exist; nothing imported\./i)
          .waitFor({ state: "visible" });

        // Switch to Auto-rename collisions -> verify dry-run counts & atomic commit.
        await policySelect.selectOption("rename");
        await previewPanel.getByText(/SHA-256 verified/i).waitFor({ state: "visible" });
        await previewPanel.getByText(/New: 0 · Renamed: 2 · Skipped: 0/i).waitFor({ state: "visible" });
        await previewPanel.locator("details summary").click();
        assert.match(await previewPanel.innerText(), /->/);

        await driveUi.locator('form button[type="submit"]', { hasText: /^Import$/i }).click();
        await jsonBox.waitFor({ state: "hidden" });

        const afterRenameImport = await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          return store.list();
        });
        assert.equal(afterRenameImport.length, 4, "Auto-rename import must commit 2 renamed copies atomically");

        // =========================================================================
        // 3. Storage Health & Recovery Inspector + 390px Responsive Check
        // =========================================================================
        // Move 1 item to Recycle Bin via UI.
        const firstRow = driveUi.locator(".drive-list .drive-row-btn", { hasText: "Study Note" }).first();
        await firstRow.click();
        await driveUi.getByRole("button", { name: "Delete", exact: true }).click();
        await driveUi.getByRole("button", { name: "Move to Recycle Bin", exact: true }).click();
        await driveUi.getByRole("button", { name: /^Recycle Bin \(1\)$/ }).waitFor({ state: "visible" });

        // Inject 1 raw corrupt row directly into IndexedDB items store.
        await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          await new Promise((resolve, reject) => {
            const req = indexedDB.open(store.DRIVE_DB_NAME, store.DRIVE_DB_VERSION);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction(["items"], "readwrite");
              tx.objectStore("items").put({
                id: "corrupt-row-1",
                name: "",
                parentId: null,
                record: "corrupt",
                trashed: false,
                revision: -1,
                createdAt: "bad",
                updatedAt: "bad",
              });
              tx.oncomplete = () => {
                db.close();
                resolve();
              };
              tx.onerror = () => reject(tx.error);
              tx.onabort = () => reject(tx.error || new Error("Aborted"));
            };
          });
        });

        // Open Recovery inspector.
        await driveUi.locator('[data-drive-action="recovery"]').click();
        const healthSection = driveUi.locator(".drive-recovery-section", { hasText: "Storage Health" });
        const backupSection = driveUi.locator(".drive-recovery-section", { hasText: "Portable Backup Status" });
        const binSection = driveUi.locator(".drive-recovery-section", { hasText: "Recycle Bin Recovery" });

        await healthSection.getByText(/1 corrupt\/orphaned/i).waitFor({ state: "visible" });
        await backupSection.getByText(/Changes since last backup/i).waitFor({ state: "visible" });

        // Export fresh verified backup from Recovery inspector.
        const [recoveryExport] = await Promise.all([
          page.waitForEvent("download"),
          backupSection.getByRole("button", { name: "Export verified backup" }).click(),
        ]);
        const recoveryJson = await readDownloadText(recoveryExport);
        const recoveryBundle = JSON.parse(recoveryJson);
        assert.equal(recoveryBundle.version, 2);
        await backupSection.getByText(/Backup up to date · sha256:/i).waitFor({ state: "visible" });

        // Clean corrupt rows via inline confirmation.
        await healthSection.getByRole("button", { name: "Clean corrupt rows" }).click();
        await healthSection.getByRole("button", { name: "Confirm cleanup" }).click();
        await healthSection.locator(".drive-status-pill", { hasText: /Healthy \(0\)/i }).waitFor({ state: "visible" });

        // Test Restore all from Recovery inspector, then re-trash to test Empty Recycle Bin.
        await binSection.getByRole("button", { name: "Restore all" }).click();
        await binSection.getByText(/Recycle Bin is empty\./i).waitFor({ state: "visible" });
        await driveUi.locator(".drive-list .drive-row-btn", { hasText: "Study Note" }).first().click();
        await driveUi.getByRole("button", { name: "Delete", exact: true }).click();
        await driveUi.getByRole("button", { name: "Move to Recycle Bin", exact: true }).click();
        await driveUi.locator('[data-drive-action="recovery"]').click();
        await binSection.getByRole("button", { name: "Empty Recycle Bin..." }).waitFor({ state: "visible" });

        // Confirmed Empty Recycle Bin permanently deletes trashed items and their revisions.
        await binSection.getByRole("button", { name: "Empty Recycle Bin..." }).click();
        await binSection
          .getByText(/Permanently delete 1 trashed item\(s\) and their revisions\? This cannot be undone\./i)
          .waitFor({ state: "visible" });
        await binSection.getByRole("button", { name: "Empty Recycle Bin", exact: true }).click();
        await binSection.getByText(/Recycle Bin is empty\./i).waitFor({ state: "visible" });

        const dbAfterPurge = await page.evaluate(async () => {
          const store = await import("/core/storage/drive-store.js");
          return new Promise((resolve, reject) => {
            const req = indexedDB.open(store.DRIVE_DB_NAME, store.DRIVE_DB_VERSION);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction(["items", "revisions"], "readonly");
              let rawItems = [];
              let rawRevs = [];
              tx.objectStore("items").getAll().onsuccess = (e) => {
                rawItems = e.target.result || [];
              };
              tx.objectStore("revisions").getAll().onsuccess = (e) => {
                rawRevs = e.target.result || [];
              };
              tx.oncomplete = () => {
                db.close();
                resolve({ rawItems, rawRevs });
              };
              tx.onerror = () => reject(tx.error);
            };
          });
        });

        assert.equal(
          dbAfterPurge.rawItems.some((r) => r.id === "corrupt-row-1"),
          false,
          "Corrupt row must be permanently purged",
        );
        assert.equal(
          dbAfterPurge.rawItems.some((r) => r.trashed),
          false,
          "No trashed items may remain after Empty Recycle Bin",
        );
        assert.equal(dbAfterPurge.rawItems.length, 3);
        const itemIds = new Set(dbAfterPurge.rawItems.map((r) => r.id));
        assert.ok(
          dbAfterPurge.rawRevs.every((rev) => itemIds.has(rev.itemId)),
          "No revisions for purged trashed items may remain",
        );

        // Phone responsiveness check at 390px across Recovery, History Diff, and Import Preview.
        await page.setViewportSize({ width: 390, height: 844 });
        await page.reload({ waitUntil: "domcontentloaded" });
        const mobileDrive = await openDriveDialog(page);

        await mobileDrive.locator('[data-drive-action="recovery"]').click();
        await mobileDrive.locator(".drive-recovery-section", { hasText: "Storage Health" }).waitFor({ state: "visible" });
        await assertNoHorizontalOverflow(page, "Drive Recovery 390px", {
          maxWidth: 390,
          selectors: [".drive-dialog", ".drive-inspector-panel"],
        });

        await mobileDrive.locator(".drive-list .drive-row-btn").first().click();
        await mobileDrive.getByRole("button", { name: "Revisions", exact: true }).click();
        await mobileDrive.locator(".drive-history-item").first().waitFor({ state: "visible" });
        await assertNoHorizontalOverflow(page, "Drive Revisions 390px", {
          maxWidth: 390,
          selectors: [".drive-dialog", ".drive-inspector-panel"],
        });

        await mobileDrive.getByRole("button", { name: /^Import$/i }).click();
        await mobileDrive.locator(".drive-import-preview").waitFor({ state: "visible" });
        await assertNoHorizontalOverflow(page, "Drive Import 390px", {
          maxWidth: 390,
          selectors: [".drive-dialog", ".drive-inspector-panel"],
        });

        assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join("; ")}`);
        console.log("Drive recovery, diff, verified backup, and health inspector browser journey passed.");
      } finally {
        await context.close();
      }
    } finally {
      await browser.close();
    }
  });
}

const isMain =
  process.argv[1] &&
  pathToFileURL(realpathSync(process.argv[1])).href ===
    pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href;
if (isMain) {
  await main();
}
