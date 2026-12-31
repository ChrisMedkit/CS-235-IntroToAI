import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperimentRecovery, normalizeServerOrigin } from "../apps/experiments/experiment-recovery.js";
import { createExperiments } from "../apps/experiments/experiments.js";
import { DEFAULT_ONLINE_BASE_URL } from "../core/networking/online-client.js";
import { createMockDom } from "./helpers/fake-dom.js";
import { createMemoryStorage, withMockGlobals as patchGlobals } from "./helpers/fake-storage.js";

function withMockGlobals(fn) {
  const { doc, root, win } = createMockDom();
  return patchGlobals({ document: doc, window: win }, () => fn({ doc, root, win }));
}

function createControllableStorage() {
  const storage = createMemoryStorage({}, {
    onSet(k) {
      if (storage.failSetDraftOnly && String(k).includes(":draft:")) {
        throw new Error("QuotaExceededError");
      }
    },
  });
  storage.failSetDraftOnly = false;
  return storage;
}

function createSignedInClient(username = "alice") {
  return {
    getSession() {
      return { username };
    },
    async request() {
      return { items: [], friends: [] };
    },
  };
}

test("normalizeServerOrigin preserves normalized base path and handles no-path and trailing slashes", () => {
  assert.equal(normalizeServerOrigin("http://127.0.0.1:8787"), "http://127.0.0.1:8787");
  assert.equal(normalizeServerOrigin("http://127.0.0.1:8787/"), "http://127.0.0.1:8787");
  assert.equal(normalizeServerOrigin("http://127.0.0.1:8787///"), "http://127.0.0.1:8787");

  assert.equal(normalizeServerOrigin("http://127.0.0.1:8787/lab-a"), "http://127.0.0.1:8787/lab-a");
  assert.equal(normalizeServerOrigin("http://127.0.0.1:8787/lab-a/"), "http://127.0.0.1:8787/lab-a");
  assert.equal(normalizeServerOrigin("http://127.0.0.1:8787/lab-a///"), "http://127.0.0.1:8787/lab-a");
  assert.equal(normalizeServerOrigin("http://127.0.0.1:8787/lab-b/v2/"), "http://127.0.0.1:8787/lab-b/v2");

  assert.equal(normalizeServerOrigin("HTTPS://LOCALHOST:8443/TeamOne/"), "https://localhost:8443/TeamOne");
  assert.equal(normalizeServerOrigin("http://127.0.0.1:8787/app/?q=1#frag"), "http://127.0.0.1:8787/app");

  assert.equal(normalizeServerOrigin(""), DEFAULT_ONLINE_BASE_URL);
  assert.equal(normalizeServerOrigin("not-a-url"), DEFAULT_ONLINE_BASE_URL);
  assert.equal(normalizeServerOrigin("data:text/plain,hi"), DEFAULT_ONLINE_BASE_URL);
});

test("createExperimentRecovery isolates drafts across same-origin servers with different base paths", () => {
  const storage = createControllableStorage();
  const recovery = createExperimentRecovery({ storage });

  assert.equal(
    recovery.setOptIn({ origin: "http://127.0.0.1:8787/server-a/", username: "alice", enabled: true }),
    true,
  );
  assert.equal(
    recovery.isOptedIn({ origin: "http://127.0.0.1:8787/server-a", username: "alice" }),
    true,
  );
  assert.equal(
    recovery.isOptedIn({ origin: "http://127.0.0.1:8787/server-b", username: "alice" }),
    false,
  );
  assert.equal(
    recovery.isOptedIn({ origin: "http://127.0.0.1:8787", username: "alice" }),
    false,
  );

  const savedA = recovery.saveDraft({
    origin: "http://127.0.0.1:8787/server-a/",
    username: "alice",
    kind: "local",
    title: "Draft A",
    record: { version: 1, type: "note", data: { text: "Server A only" } },
  });
  assert.deepEqual(savedA, { ok: true });

  const loadedA = recovery.loadDraft({
    origin: "http://127.0.0.1:8787/server-a",
    username: "alice",
    kind: "local",
  });
  assert.equal(loadedA?.title, "Draft A");
  assert.equal(
    recovery.loadDraft({
      origin: "http://127.0.0.1:8787/server-b",
      username: "alice",
      kind: "local",
    }),
    null,
  );
});

test("handleRecoveryToggle surfaces setOptIn failures without false assurance and preserves editor", async () => {
  await withMockGlobals(async ({ root }) => {
    const storage = createControllableStorage();
    const notifications = [];
    const exp = createExperiments({
      root,
      client: createSignedInClient("alice"),
      notify: (msg) => notifications.push(msg),
      recoveryStorage: storage,
    });
    exp.render({ user: { username: "alice" }, friends: [] });
    await new Promise((r) => setTimeout(r, 0));
    notifications.length = 0;

    const titleInput = root.querySelector("#exp-title");
    const checkbox = root.querySelector("#exp-recovery-enable");
    const errorEl = root.querySelector("#exp-recovery-error");
    const statusEl = root.querySelector(".exp-status-text");

    titleInput.value = "Unsaved Physics Notes";
    titleInput.dispatchEvent({ type: "input" });

    storage.failSetItem = true;
    checkbox.checked = true;
    checkbox.dispatchEvent({ type: "change" });

    assert.equal(checkbox.checked, false);
    assert.equal(errorEl.hidden, false);
    assert.match(errorEl.textContent, /could not enable/i);
    assert.match(statusEl.textContent, /recovery unavailable/i);
    assert.equal(notifications.length, 1);
    assert.equal(titleInput.value, "Unsaved Physics Notes");

    // Repeated toggle failure with same error does not spam notifications.
    checkbox.checked = true;
    checkbox.dispatchEvent({ type: "change" });
    assert.equal(checkbox.checked, false);
    assert.equal(notifications.length, 1);

    // Succeeding afterwards clears the error state.
    storage.failSetItem = false;
    checkbox.checked = true;
    checkbox.dispatchEvent({ type: "change" });
    assert.equal(checkbox.checked, true);
    assert.equal(errorEl.hidden, true);
    assert.equal(errorEl.textContent, "");
    assert.doesNotMatch(statusEl.textContent, /recovery unavailable/i);

    // Opt-out failure also surfaces clearly and does not falsely clear error.
    storage.failRemoveItem = true;
    checkbox.checked = false;
    checkbox.dispatchEvent({ type: "change" });
    assert.equal(checkbox.checked, true);
    assert.equal(errorEl.hidden, false);
    assert.match(errorEl.textContent, /could not disable/i);
    assert.equal(notifications.length, 2);

    exp.destroy();
  });
});

test("persistCurrentDraft surfaces saveDraft failures once per failure, preserves editor, and clears on recovery", async () => {
  await withMockGlobals(async ({ root }) => {
    const storage = createControllableStorage();
    const notifications = [];
    const exp = createExperiments({
      root,
      client: createSignedInClient("alice"),
      notify: (msg) => notifications.push(msg),
      recoveryStorage: storage,
    });
    exp.render({ user: { username: "alice" }, friends: [] });
    await new Promise((r) => setTimeout(r, 0));
    notifications.length = 0;

    const titleInput = root.querySelector("#exp-title");
    const checkbox = root.querySelector("#exp-recovery-enable");
    const errorEl = root.querySelector("#exp-recovery-error");
    const statusEl = root.querySelector(".exp-status-text");

    checkbox.checked = true;
    checkbox.dispatchEvent({ type: "change" });
    assert.equal(checkbox.checked, true);

    storage.failSetDraftOnly = true;
    titleInput.value = "Edit 1";
    titleInput.dispatchEvent({ type: "input" });

    assert.equal(errorEl.hidden, false);
    assert.match(errorEl.textContent, /recovery failed/i);
    assert.match(statusEl.textContent, /recovery unavailable/i);
    assert.equal(notifications.length, 1);
    assert.equal(titleInput.value, "Edit 1");

    // Subsequent edits while storage keeps failing preserve editor and do not repeat notifications.
    titleInput.value = "Edit 2";
    titleInput.dispatchEvent({ type: "input" });
    titleInput.value = "Edit 3";
    titleInput.dispatchEvent({ type: "input" });

    assert.equal(titleInput.value, "Edit 3");
    assert.equal(errorEl.hidden, false);
    assert.equal(notifications.length, 1);

    // Once storage works again, saving succeeds and clears the error banner.
    storage.failSetDraftOnly = false;
    titleInput.value = "Edit 4";
    titleInput.dispatchEvent({ type: "input" });

    assert.equal(errorEl.hidden, true);
    assert.equal(errorEl.textContent, "");
    assert.doesNotMatch(statusEl.textContent, /recovery unavailable/i);
    assert.equal(titleInput.value, "Edit 4");

    // A later distinct failure (invalid title with control char) notifies once again.
    titleInput.value = "Bad\u0000Title";
    titleInput.dispatchEvent({ type: "input" });
    assert.equal(errorEl.hidden, false);
    assert.match(errorEl.textContent, /title is invalid/i);
    assert.equal(notifications.length, 2);

    exp.destroy();
  });
});
