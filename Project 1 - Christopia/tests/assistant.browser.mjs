// Real Chromium Playwright test for the offline Assistant UI (Release E).
// Uses shared helpers from tests/desktop.browser.mjs.
import assert from "node:assert/strict";
import {
  loadPlaywright,
  resolveEngine,
  withLoopbackBase,
} from "./desktop.browser.mjs";

async function seedDriveItems(page) {
  return await page.evaluate(async () => {
    const { create, update, DRIVE_DB_NAME, DRIVE_DB_VERSION } = await import("/core/storage/drive-store.js");
    const { validateCSRecord } = await import("/apps/computer-science/cs-documents.js");

    // Clear any existing items from prior runs just in case.
    await new Promise((resolve, reject) => {
      const req = indexedDB.open(DRIVE_DB_NAME, DRIVE_DB_VERSION);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(["items", "revisions"], "readwrite");
        tx.objectStore("items").clear();
        tx.objectStore("revisions").clear();
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const note = await create({
      name: "Dijkstra Study Notes",
      parentId: null,
      record: {
        version: 1,
        type: "note",
        data: {
          text: "Dijkstra's algorithm finds shortest paths with non-negative edge weights using a priority queue. Key phrase: CHRISTOPIA-OFFLINE-42.",
        },
      },
    });

    const graphRecord = validateCSRecord("graphs", {
      version: 1,
      type: "experiment",
      data: {
        appId: "graphs",
        state: {
          algorithm: "dijkstra",
          heuristic: "manhattan",
          tool: "wall",
          speed: 60,
          rows: 5,
          cols: 7,
          grid: [
            [1, 1, 1, 0, 1, 1, 1],
            [1, 1, 5, 0, 1, 1, 1],
            [1, 1, 5, 1, 1, 5, 1],
            [1, 1, 1, 1, 5, 1, 1],
            [1, 1, 1, 1, 1, 1, 1],
          ],
          start: [1, 1],
          end: [1, 5],
          shown: 0,
        },
      },
    });

    const graph = await create({
      name: "Campus Maze Graph",
      parentId: null,
      record: graphRecord,
    });

    const trashedNote = await create({
      name: "Trashed Secret Note",
      parentId: null,
      record: {
        version: 1,
        type: "note",
        data: { text: "Trashed content TRASHED-TOKEN-99 should never appear." },
      },
    });
    await update(trashedNote.id, trashedNote.revision, { trashed: true });

    const revokedNote = await create({
      name: "Revoked Access Note",
      parentId: null,
      record: {
        version: 1,
        type: "note",
        data: { text: "Revoked content REVOKED-TOKEN-88 should never appear." },
      },
    });

    // Simulate revocation by deleting revokedNote from IndexedDB items store.
    await new Promise((resolve, reject) => {
      const req = indexedDB.open(DRIVE_DB_NAME, DRIVE_DB_VERSION);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("items", "readwrite");
        tx.objectStore("items").delete(revokedNote.id);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const journal = await create({
      name: "Private Journal",
      parentId: null,
      record: {
        version: 1,
        type: "journal",
        data: { text: "Private journal entry SECRET-JOURNAL-77" },
      },
    });

    const transientNote = await create({
      name: "Transient Graph Note",
      parentId: null,
      record: {
        version: 1,
        type: "note",
        data: { text: "Transient note about shortest path heuristics." },
      },
    });

    return {
      noteId: note.id,
      graphId: graph.id,
      trashedId: trashedNote.id,
      revokedId: revokedNote.id,
      journalId: journal.id,
      transientId: transientNote.id,
    };
  });
}

async function main() {
  const pw = loadPlaywright();
  const engineName = resolveEngine();
  const browserType = pw[engineName] || pw.chromium;

  await withLoopbackBase(async (baseUrl) => {
    const browser = await browserType.launch({ headless: true });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();

      const pageErrors = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));

      const assistantUrl = new URL("assistant.html", baseUrl).href;
      await page.goto(assistantUrl, { waitUntil: "domcontentloaded" });

      await page.locator("#assistant-actions-root .aa-panel").waitFor({ state: "visible" });
      await page.locator("#ai-mode-badge").waitFor({ state: "visible" });
      assert.equal(await page.locator("#ai-mode-badge").getAttribute("data-mode"), "offline");
      assert.equal((await page.locator("#ai-mode-badge").textContent()).trim(), "Offline Tutor");

      // 1. Seed Drive items and refresh sources.
      const ids = await seedDriveItems(page);
      await page.locator("#refresh-sources-btn").click();

      const sourcesList = page.locator("#sources-list");
      await sourcesList.getByText("Dijkstra Study Notes").waitFor({ state: "visible" });
      await sourcesList.getByText("Campus Maze Graph").waitFor({ state: "visible" });
      await sourcesList.getByText("Transient Graph Note").waitFor({ state: "visible" });

      // Revoked, trashed, and journal items must be excluded from Drive Sources.
      assert.equal(await sourcesList.getByText("Trashed Secret Note").count(), 0);
      assert.equal(await sourcesList.getByText("Revoked Access Note").count(), 0);
      assert.equal(await sourcesList.getByText("Private Journal").count(), 0);

      // 2. Drive graph selection & Dijkstra / A* comparison.
      const graphCheckbox = sourcesList.locator(`input[type="checkbox"][value="${ids.graphId}"]`);
      const graphLabel = sourcesList.locator("label", { hasText: "Campus Maze Graph" });
      await graphLabel.click();
      assert.equal(await graphCheckbox.isChecked(), true);
      assert.equal((await page.locator("#sources-summary").textContent()).trim(), "1 source selected");
      assert.equal((await page.locator("#status-sources").textContent()).trim(), "Sources: 1 selected");

      await page.locator('select[data-role="source-select"]').selectOption("drive");
      await page.locator('button[data-action="compare"]').click();

      const compareOutput = page.locator('[data-role="compare-output"]');
      await compareOutput.waitFor({ state: "visible" });
      const compareText = await compareOutput.textContent();
      assert.match(compareText, /Drive: Campus Maze Graph \(rev 1\)/);
      assert.match(compareText, /Dijkstra — visited \d+ cells/);
      assert.match(compareText, /A\* \(manhattan\) — visited \d+ cells/);

      // 3. Cancel then confirm changed heuristic copy without modifying original.
      await page.locator('select[data-role="heuristic-select"]').selectOption("euclidean");
      await page.locator('button[data-action="preview-graph"]').click();

      const previewBox = page.locator('[data-role="preview-box"]');
      await previewBox.waitFor({ state: "visible" });
      assert.match(await previewBox.textContent(), /Preview: Open Independent Graph Copy/);
      assert.match(await previewBox.textContent(), /euclidean/);
      assert.match(await previewBox.textContent(), /original preserved/i);

      await page.locator('button[data-action="cancel-preview"]').click();
      assert.equal(await previewBox.isVisible(), false);
      assert.equal(await page.locator('[data-role="iframe-panel"]').isVisible(), false);
      assert.equal((await page.locator(".aa-status").textContent()).trim(), "Action cancelled.");

      // Now preview again and confirm.
      await page.locator('button[data-action="preview-graph"]').click();
      await previewBox.waitFor({ state: "visible" });
      await page.locator('button[data-action="confirm-preview"]').click();

      const iframePanel = page.locator('[data-role="iframe-panel"]');
      await iframePanel.waitFor({ state: "visible" });
      assert.match(
        await iframePanel.locator(".aa-iframe-caption").textContent(),
        /Interactive Copy \(A\* · euclidean\) — Original preserved/,
      );
      const graphFrame = page.frameLocator("iframe.aa-graph-frame");
      await graphFrame.locator("#graph-algorithm").waitFor({ state: "visible" });
      await page.waitForFunction(() => {
        const el = document.querySelector(".aa-status");
        return el && el.textContent.includes("Opened interactive graph copy (A* · euclidean)");
      });
      assert.equal(await graphFrame.locator("#graph-algorithm").inputValue(), "astar");

      const iframeRecord = await page.evaluate(async () => {
        const { readCS } = await import("/apps/computer-science/cs-documents.js");
        const iframe = document.querySelector("iframe.aa-graph-frame");
        return await readCS("graphs", iframe.contentDocument);
      });
      assert.equal(iframeRecord.data.state.algorithm, "astar");
      assert.equal(iframeRecord.data.state.heuristic, "euclidean");

      // Verify original Drive graph record is unmodified.
      const originalGraph = await page.evaluate(async (graphId) => {
        const { get } = await import("/core/storage/drive-store.js");
        return await get(graphId);
      }, ids.graphId);
      assert.equal(originalGraph.revision, 1);
      assert.equal(originalGraph.record.data.state.algorithm, "dijkstra");
      assert.equal(originalGraph.record.data.state.heuristic, "manhattan");

      await page.locator('button[data-action="close-frame"]').click();
      assert.equal(await iframePanel.isVisible(), false);

      // 4. Selected source search in offline mode.
      await graphLabel.click();
      assert.equal(await graphCheckbox.isChecked(), false);
      const noteCheckbox = sourcesList.locator(`input[type="checkbox"][value="${ids.noteId}"]`);
      const noteLabel = sourcesList.locator("label", { hasText: "Dijkstra Study Notes" });
      await noteLabel.click();
      assert.equal(await noteCheckbox.isChecked(), true);

      await page.locator("#chat-input").fill("CHRISTOPIA-OFFLINE-42");
      await page.locator("#chat-send-btn").click();

      const lastAssistantMsg = page.locator("#chat-log .chat-msg-assistant").last();
      await lastAssistantMsg.getByText("Offline Drive Excerpts").waitFor({ state: "visible" });
      const assistantText = await lastAssistantMsg.textContent();
      assert.match(assistantText, /CHRISTOPIA-OFFLINE-42/);
      assert.ok(assistantText.includes(`cite:${ids.noteId}`));

      const citedExcerpts = page.locator("#cited-excerpts");
      await citedExcerpts.locator(".excerpt-card").waitFor({ state: "visible" });
      assert.equal((await page.locator("#excerpts-count").textContent()).trim(), "1 excerpt");
      assert.match(await citedExcerpts.textContent(), /Dijkstra Study Notes/);
      assert.match(await citedExcerpts.textContent(), /CHRISTOPIA-OFFLINE-42/);

      // 5. Explicit confirmation saving answer as new local Drive note.
      await page.locator('input[data-role="note-title"]').fill("Saved Assistant Summary");
      await page.locator('button[data-action="preview-note"]').click();
      await previewBox.waitFor({ state: "visible" });
      assert.match(await previewBox.textContent(), /Preview: Save Local Drive Note/);
      assert.match(await previewBox.textContent(), /Not saved yet\./);

      const beforeSaveNotes = await page.evaluate(async () => {
        const { list } = await import("/core/storage/drive-store.js");
        const items = await list();
        return items.filter((it) => it.name === "Saved Assistant Summary");
      });
      assert.equal(beforeSaveNotes.length, 0, "Note must not be saved before confirmation");

      await page.locator('button[data-action="confirm-preview"]').click();
      await page.waitForFunction(() => {
        const el = document.querySelector(".aa-status");
        return el && el.textContent.includes('Saved local Drive note "Saved Assistant Summary"');
      });
      assert.equal(await previewBox.isVisible(), false);

      const afterSaveNotes = await page.evaluate(async () => {
        const { list } = await import("/core/storage/drive-store.js");
        const items = await list();
        return items.filter((it) => it.name === "Saved Assistant Summary");
      });
      assert.equal(afterSaveNotes.length, 1);
      assert.equal(afterSaveNotes[0].record.type, "note");
      assert.match(afterSaveNotes[0].record.data.text, /CHRISTOPIA-OFFLINE-42/);

      // 6. Revoked/trashed exclusion when previously selected item becomes revoked or trashed.
      await noteLabel.click();
      assert.equal(await noteCheckbox.isChecked(), false);
      const transientCheckbox = sourcesList.locator(
        `input[type="checkbox"][value="${ids.transientId}"]`,
      );
      const transientLabel = sourcesList.locator("label", { hasText: "Transient Graph Note" });
      await transientLabel.click();
      assert.equal(await transientCheckbox.isChecked(), true);

      // Revoke Transient Graph Note behind the scenes (delete from IDB), then submit chat.
      await page.evaluate(async (transientId) => {
        const { DRIVE_DB_NAME, DRIVE_DB_VERSION } = await import("/core/storage/drive-store.js");
        await new Promise((resolve, reject) => {
          const req = indexedDB.open(DRIVE_DB_NAME, DRIVE_DB_VERSION);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction("items", "readwrite");
            tx.objectStore("items").delete(transientId);
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        });
      }, ids.transientId);

      await page.locator("#chat-input").fill("heuristics");
      await page.locator("#chat-send-btn").click();

      await page.waitForFunction(() => {
        const err = document.querySelector("#assistant-error");
        return err && err.textContent.toLowerCase().includes("revoked");
      });
      assert.equal(await sourcesList.getByText("Transient Graph Note").count(), 0);

      // Trash Campus Maze Graph behind the scenes, select it, and test Drive graph action.
      await graphLabel.click();
      assert.equal(await graphCheckbox.isChecked(), true);
      await page.evaluate(async (graphId) => {
        const { get, update } = await import("/core/storage/drive-store.js");
        const item = await get(graphId);
        await update(graphId, item.revision, { trashed: true });
      }, ids.graphId);

      await page.locator('select[data-role="source-select"]').selectOption("drive");
      await page.locator('button[data-action="compare"]').click();
      await page.waitForFunction(() => {
        const el = document.querySelector(".aa-status");
        return el && el.classList.contains("is-error") && el.textContent.includes("trashed");
      });

      assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
      console.log("assistant.browser.mjs: all offline Assistant UI checks passed.");
    } finally {
      await browser.close();
    }
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
