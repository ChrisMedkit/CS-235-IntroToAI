import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiments } from "../apps/experiments/experiments.js";
import { createMockDom } from "./helpers/fake-dom.js";
import { withMockGlobals } from "./helpers/fake-storage.js";

function withMockEnv(fn) {
  const dom = createMockDom();
  return withMockGlobals({ document: dom.doc, window: dom.win }, () => fn(dom));
}

function makeSnapshot({ id = "exp-1", title = "Matrix Lab", revision = 1, text = "1 0\n0 1" } = {}) {
  return {
    id,
    title,
    role: "owner",
    owner: "alice",
    revision,
    record: {
      version: 1,
      type: "note",
      data: { text },
    },
    presence: ["alice"],
    grants: [],
  };
}

function findButtonByText(root, label) {
  return root.querySelectorAll("button").find((b) => b.textContent === label) ?? null;
}

function findNoteTextarea(root) {
  return root.querySelector(".exp-editor-host")?.querySelector("textarea") ?? null;
}

function editNoteText(textarea, nextText) {
  textarea.value = nextText;
  textarea.dispatchEvent({ type: "input" });
}

test("newer edits typed during an in-flight save are preserved with dirty flag and advance editBaseRevision", async () => {
  await withMockEnv(async ({ root }) => {
    const saveCalls = [];
    let releaseFirstSave;
    const notifications = [];

    const client = {
      async request(action, body) {
        if (action !== "experiments") return {};
        if (body.op === "list") return { items: [] };
        if (body.op === "get") return makeSnapshot({ revision: 1, text: "initial" });
        if (body.op === "save") {
          saveCalls.push({ expectedRevision: body.expectedRevision, text: body.record.data.text });
          if (saveCalls.length === 1) {
            await new Promise((resolve) => {
              releaseFirstSave = resolve;
            });
            return makeSnapshot({ revision: 2, text: body.record.data.text });
          }
          return makeSnapshot({ revision: 3, text: body.record.data.text });
        }
        return {};
      },
    };

    const exp = createExperiments({
      root,
      client,
      notify: (m) => notifications.push(m),
    });

    try {
      exp.render({ user: { username: "alice" }, friends: [] });
      await exp.open("exp-1");

      const textarea = findNoteTextarea(root);
      const saveBtn = root.querySelector("#exp-save");
      const statusEl = root.querySelector(".exp-status-text");

      // Edit A and start save (in-flight).
      editNoteText(textarea, "edit A");
      saveBtn.click();
      await Promise.resolve();

      // Type newer edit B while save A is still in-flight.
      editNoteText(textarea, "edit B");
      assert.equal(textarea.value, "edit B");

      // Complete save A -> rev 2.
      releaseFirstSave();
      await new Promise((r) => setTimeout(r, 10));

      // Edit B and dirty flag must be preserved!
      assert.equal(textarea.value, "edit B");
      assert.ok(statusEl.textContent.includes("Rev 2"));
      assert.ok(statusEl.textContent.includes("unsaved edits"));

      // Saving edit B must use expectedRevision = 2 (advanced from user's rev 2 save).
      saveBtn.click();
      await new Promise((r) => setTimeout(r, 10));

      assert.equal(saveCalls.length, 2);
      assert.equal(saveCalls[0].expectedRevision, 1);
      assert.equal(saveCalls[0].text, "edit A");
      assert.equal(saveCalls[1].expectedRevision, 2);
      assert.equal(saveCalls[1].text, "edit B");
      assert.ok(!statusEl.textContent.includes("unsaved edits"));
    } finally {
      exp.destroy();
    }
  });
});

test("queued offline save flush preserves newer edits typed offline and advances editBaseRevision", async () => {
  await withMockEnv(async ({ win, root }) => {
    let online = false;
    const saveCalls = [];

    const client = {
      async request(action, body) {
        if (action !== "experiments") return {};
        if (body.op === "list") return { items: [] };
        if (body.op === "get") return makeSnapshot({ revision: 1, text: "initial" });
        if (body.op === "save") {
          saveCalls.push({ expectedRevision: body.expectedRevision, text: body.record.data.text });
          if (!online) {
            const err = new Error("Network offline");
            err.code = "OFFLINE";
            throw err;
          }
          return makeSnapshot({
            revision: body.expectedRevision + 1,
            text: body.record.data.text,
          });
        }
        return {};
      },
    };

    const exp = createExperiments({ root, client, notify: () => {} });

    try {
      exp.render({ user: { username: "alice" }, friends: [] });
      await exp.open("exp-1");

      const textarea = findNoteTextarea(root);
      const saveBtn = root.querySelector("#exp-save");
      const statusEl = root.querySelector(".exp-status-text");

      // Edit A queued offline.
      editNoteText(textarea, "offline A");
      saveBtn.click();
      await new Promise((r) => setTimeout(r, 10));
      assert.ok(statusEl.textContent.includes("Status: offline"));
      assert.ok(statusEl.textContent.includes("pending sync"));

      // Type newer edit B while offline.
      editNoteText(textarea, "offline B");

      // Reconnect -> triggers flush of offline A (rev 2).
      online = true;
      win.dispatchEvent({ type: "online" });
      await new Promise((r) => setTimeout(r, 15));

      assert.equal(textarea.value, "offline B");
      assert.ok(statusEl.textContent.includes("Rev 2"));
      assert.ok(statusEl.textContent.includes("unsaved edits"));

      // Save offline B -> should use expectedRevision 2.
      saveBtn.click();
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(saveCalls.at(-1).expectedRevision, 2);
      assert.equal(saveCalls.at(-1).text, "offline B");
      assert.ok(!statusEl.textContent.includes("unsaved edits"));
    } finally {
      exp.destroy();
    }
  });
});

test("server validation rejection on queued/in-flight save preserves draft and dirty flag", async () => {
  await withMockEnv(async ({ win, root }) => {
    let mode = "offline";
    const notifications = [];

    const client = {
      async request(action, body) {
        if (action !== "experiments") return {};
        if (body.op === "list") return { items: [] };
        if (body.op === "get") return makeSnapshot({ revision: 1, text: "server text" });
        if (body.op === "save") {
          if (mode === "offline") {
            const err = new Error("Offline");
            err.code = "OFFLINE";
            throw err;
          }
          const err = new Error("Validation failed: note too long");
          err.status = 422;
          throw err;
        }
        return {};
      },
    };

    const exp = createExperiments({
      root,
      client,
      notify: (m) => notifications.push(m),
    });

    try {
      exp.render({ user: { username: "alice" }, friends: [] });
      await exp.open("exp-1");

      const textarea = findNoteTextarea(root);
      const saveBtn = root.querySelector("#exp-save");
      const statusEl = root.querySelector(".exp-status-text");

      // Queue save offline.
      editNoteText(textarea, "draft that fails validation");
      saveBtn.click();
      await new Promise((r) => setTimeout(r, 10));

      // Reconnect and server rejects with 422.
      mode = "reject";
      win.dispatchEvent({ type: "online" });
      await new Promise((r) => setTimeout(r, 15));

      // Draft and dirty flag must NOT be wiped!
      assert.equal(textarea.value, "draft that fails validation");
      assert.ok(statusEl.textContent.includes("unsaved edits"));
      assert.ok(!notifications.some((n) => n.startsWith("Synced revision")));
      assert.ok(notifications.some((n) => n.includes("Validation failed")));
    } finally {
      exp.destroy();
    }
  });
});

test("stale async save or history result is ignored after switching to a new draft", async () => {
  await withMockEnv(async ({ root }) => {
    let releaseSave;
    const notifications = [];

    const client = {
      async request(action, body) {
        if (action !== "experiments") return {};
        if (body.op === "list") return { items: [] };
        if (body.op === "get") return makeSnapshot({ revision: 1, text: "shared initial" });
        if (body.op === "save") {
          await new Promise((resolve) => {
            releaseSave = resolve;
          });
          return makeSnapshot({ revision: 2, text: body.record.data.text });
        }
        return {};
      },
    };

    const exp = createExperiments({
      root,
      client,
      notify: (m) => notifications.push(m),
    });

    try {
      exp.render({ user: { username: "alice" }, friends: [] });
      await exp.open("exp-1");

      const textarea = findNoteTextarea(root);
      const saveBtn = root.querySelector("#exp-save");
      const newNoteBtn = findButtonByText(root, "New Note");
      const statusEl = root.querySelector(".exp-status-text");

      // Start save on shared experiment.
      editNoteText(textarea, "stale save");
      saveBtn.click();
      await Promise.resolve();

      // Switch to a brand new local draft before save completes.
      newNoteBtn.click();
      const newTextarea = findNoteTextarea(root);
      editNoteText(newTextarea, "fresh local note");

      // Resolve the stale save from exp-1.
      releaseSave();
      await new Promise((r) => setTimeout(r, 15));

      // Local draft and its dirty state must remain untouched.
      assert.equal(newTextarea.value, "fresh local note");
      assert.equal(statusEl.textContent, "Local draft · unsaved edits");
      assert.ok(!notifications.some((n) => n.includes("Saved revision")));
    } finally {
      exp.destroy();
    }
  });
});
