import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiments } from "../apps/experiments/experiments.js";
import { createExperimentRecovery } from "../apps/experiments/experiment-recovery.js";

function createMockDom() {
  const listenersByWindow = new Map();

  function createMockElement(tagName, doc) {
    const listeners = new Map();
    const attrs = new Map();
    const classSet = new Set();

    const el = {
      tagName: tagName.toUpperCase(),
      ownerDocument: doc,
      children: [],
      parentNode: null,
      dataset: {},
      style: {},
      hidden: false,
      disabled: false,
      checked: false,
      readOnly: false,
      type: "",
      value: "",
      maxLength: 0,
      min: "",
      max: "",
      step: "",
      placeholder: "",
      textContent: "",
      get id() {
        return attrs.get("id") ?? "";
      },
      set id(v) {
        attrs.set("id", String(v));
      },
      get className() {
        return Array.from(classSet).join(" ");
      },
      set className(v) {
        classSet.clear();
        for (const cls of String(v ?? "").split(/\s+/).filter(Boolean)) {
          classSet.add(cls);
        }
      },
      classList: {
        add(...tokens) {
          for (const t of tokens) classSet.add(t);
        },
        remove(...tokens) {
          for (const t of tokens) classSet.delete(t);
        },
        contains(t) {
          return classSet.has(t);
        },
        toggle(t, force) {
          const next = force === undefined ? !classSet.has(t) : Boolean(force);
          if (next) classSet.add(t);
          else classSet.delete(t);
          return next;
        },
      },
      setAttribute(name, value) {
        attrs.set(name, String(value));
      },
      getAttribute(name) {
        return attrs.has(name) ? attrs.get(name) : null;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === "string") {
            el.textContent += n;
          } else if (n) {
            n.parentNode = el;
            el.children.push(n);
          }
        }
      },
      appendChild(node) {
        el.append(node);
        return node;
      },
      replaceChildren(...nodes) {
        el.children.length = 0;
        el.textContent = "";
        el.append(...nodes);
      },
      remove() {
        if (!el.parentNode) return;
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      },
      focus() {},
      getBoundingClientRect() {
        return { width: 320, height: 240, top: 0, left: 0, right: 320, bottom: 240 };
      },
      getContext() {
        return {
          clearRect() {},
          fillRect() {},
          strokeRect() {},
          beginPath() {},
          closePath() {},
          moveTo() {},
          lineTo() {},
          stroke() {},
          fill() {},
          arc() {},
          fillText() {},
          measureText() {
            return { width: 10 };
          },
          setLineDash() {},
          save() {},
          restore() {},
          translate() {},
          scale() {},
          setTransform() {},
        };
      },
      addEventListener(type, fn, opts) {
        if (opts?.signal?.aborted) return;
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
        opts?.signal?.addEventListener?.("abort", () => {
          listeners.get(type)?.delete(fn);
        });
      },
      dispatchEvent(event) {
        event.target = event.target ?? el;
        event.preventDefault = event.preventDefault ?? (() => {});
        for (const fn of listeners.get(event.type) ?? []) {
          fn(event);
        }
      },
      click() {
        el.dispatchEvent({ type: "click" });
      },
      querySelector(selector) {
        return el.querySelectorAll(selector)[0] ?? null;
      },
      querySelectorAll(selector) {
        const results = [];
        function matches(node) {
          if (selector.startsWith("#")) return node.id === selector.slice(1);
          if (selector.startsWith(".")) {
            return node.className.split(/\s+/).includes(selector.slice(1));
          }
          return node.tagName === selector.toUpperCase();
        }
        function search(node) {
          for (const child of node.children) {
            if (matches(child)) results.push(child);
            search(child);
          }
        }
        search(el);
        return results;
      },
    };
    return el;
  }

  const doc = {
    body: null,
    createElement(tag) {
      return createMockElement(tag, doc);
    },
  };
  doc.body = createMockElement("body", doc);
  const root = createMockElement("div", doc);
  doc.body.append(root);

  const win = {
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      if (!listenersByWindow.has(type)) listenersByWindow.set(type, new Set());
      listenersByWindow.get(type).add(fn);
      opts?.signal?.addEventListener?.("abort", () => {
        listenersByWindow.get(type)?.delete(fn);
      });
    },
    dispatchEvent(event) {
      for (const fn of listenersByWindow.get(event.type) ?? []) {
        fn(event);
      }
    },
  };

  return { doc, win, root };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    _map: map,
    get length() {
      return map.size;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
    removeItem(key) {
      map.delete(String(key));
    },
  };
}

function withMockEnv(fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const dom = createMockDom();
  globalThis.document = dom.doc;
  globalThis.window = dom.win;
  return Promise.resolve()
    .then(() => fn(dom))
    .finally(() => {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
    });
}

function makeSnapshot({
  id = "exp-1",
  title = "Shared Note",
  role = "owner",
  owner = "alice",
  revision = 1,
  text = "server initial",
} = {}) {
  return {
    id,
    title,
    role,
    owner,
    revision,
    record: {
      version: 1,
      type: "note",
      data: { text },
    },
    presence: [owner],
    grants: [],
  };
}

function findNoteTextarea(root) {
  return root.querySelector(".exp-editor-host")?.querySelector("textarea") ?? null;
}

function editNoteText(textarea, nextText) {
  textarea.value = nextText;
  textarea.dispatchEvent({ type: "input" });
}

function toggleOptIn(root, enabled) {
  const checkbox = root.querySelector("#exp-recovery-enable");
  checkbox.checked = enabled;
  checkbox.dispatchEvent({ type: "change" });
}

function findButtonByText(root, label) {
  return root.querySelectorAll("button").find((b) => b.textContent === label) ?? null;
}

test("opt-in UI has visible label and shared browser privacy explanation; no caching without opt-in or on snapshot load", async () => {
  const storage = createMemoryStorage();
  await withMockEnv(async ({ root }) => {
    const client = {
      async request(action, body) {
        if (action !== "experiments") return {};
        if (body.op === "list") return { items: [] };
        if (body.op === "get") return makeSnapshot({ revision: 1, text: "server text" });
        return {};
      },
    };

    const exp = createExperiments({
      root,
      client,
      notify: () => {},
      getBaseUrl: () => "http://127.0.0.1:8787",
      recoveryStorage: storage,
    });

    try {
      const checkbox = root.querySelector("#exp-recovery-enable");
      const label = root.querySelectorAll("label").find((l) => l.getAttribute("for") === "exp-recovery-enable");
      const privacyEl = root.querySelector(".exp-recovery-privacy");

      assert.ok(checkbox);
      assert.equal(checkbox.disabled, true);
      assert.equal(checkbox.checked, false);
      assert.ok(label && label.textContent.trim().length > 0);
      assert.ok(privacyEl && /shared|public/i.test(privacyEl.textContent) && /localStorage/i.test(privacyEl.textContent));

      exp.render({ user: { username: "alice" }, friends: [] });
      assert.equal(checkbox.disabled, false);
      assert.equal(checkbox.checked, false);

      await exp.open("exp-1");
      // Opening a snapshot without opt-in or edits must not write anything to storage.
      assert.equal(storage.length, 0);

      // Edits without opt-in must not persist.
      editNoteText(findNoteTextarea(root), "unsaved without opt-in");
      assert.equal(storage.length, 0);

      // Reset to clean draft, opt in, then open another snapshot cleanly:
      // received snapshot must NOT be cached automatically.
      findButtonByText(root, "New Note").click();
      toggleOptIn(root, true);
      assert.equal(checkbox.checked, true);
      await exp.open("exp-1");
      const draftKeys = Array.from(storage._map.keys()).filter((k) => k.includes(":draft:"));
      assert.equal(draftKeys.length, 0);
    } finally {
      exp.destroy();
    }
  });
});

test("separates drafts and opt-in by server origin, username, experiment ID, and local drafts; never stores tokens", async () => {
  const storage = createMemoryStorage();

  await withMockEnv(async ({ root }) => {
    let originUrl = "http://127.0.0.1:8787";
    const client = {
      async request(action, body) {
        if (action !== "experiments") return {};
        if (body.op === "list") return { items: [] };
        if (body.op === "get") {
          return makeSnapshot({ id: body.id, revision: 1, text: `server-${body.id}` });
        }
        return {};
      },
    };

    const exp = createExperiments({
      root,
      client,
      notify: () => {},
      getBaseUrl: () => originUrl,
      recoveryStorage: storage,
    });

    try {
      // Alice on origin 1 opts in and edits local draft + exp-1.
      exp.render({ user: { username: "alice" }, friends: [] });
      toggleOptIn(root, true);
      findButtonByText(root, "New Note").click();
      editNoteText(findNoteTextarea(root), "alice local note");

      await exp.open("exp-1");
      editNoteText(findNoteTextarea(root), "alice exp-1 edit");

      // Bob on origin 1 must not see Alice's opt-in or drafts.
      exp.render({ user: { username: "bob" }, friends: [] });
      assert.equal(root.querySelector("#exp-recovery-enable").checked, false);
      assert.equal(root.querySelector("#exp-recovery-banner").hidden, true);
      await exp.open("exp-1");
      assert.equal(root.querySelector("#exp-recovery-banner").hidden, true);

      // Alice on origin 2 must not see origin 1's opt-in or drafts.
      originUrl = "http://localhost:9999";
      exp.render({ user: { username: "alice" }, friends: [] });
      assert.equal(root.querySelector("#exp-recovery-enable").checked, false);
      assert.equal(root.querySelector("#exp-recovery-banner").hidden, true);

      // Verify no tokens or session secrets are stored anywhere in storage.
      for (const [k, v] of storage._map.entries()) {
        assert.ok(!k.toLowerCase().includes("token"));
        assert.ok(!v.toLowerCase().includes("token"));
        assert.ok(!v.toLowerCase().includes("bearer"));
      }
    } finally {
      exp.destroy();
    }
  });
});

test("offers #exp-recovery-restore and #exp-recovery-discard only after login and explicit reopen with editor/owner access; preserves editBaseRevision and handles 409", async () => {
  const storage = createMemoryStorage();
  let serverRevision = 1;
  let serverText = "rev 1";
  const saveCalls = [];

  const client = {
    async request(action, body) {
      if (action !== "experiments") return {};
      if (body.op === "list") return { items: [] };
      if (body.op === "get") {
        return makeSnapshot({ id: body.id, revision: serverRevision, text: serverText, role: "editor" });
      }
      if (body.op === "save") {
        saveCalls.push({ expectedRevision: body.expectedRevision, text: body.record.data.text });
        if (body.expectedRevision !== serverRevision) {
          const err = new Error("Revision conflict");
          err.status = 409;
          err.snapshot = makeSnapshot({ id: body.id, revision: serverRevision, text: serverText, role: "editor" });
          throw err;
        }
        serverRevision += 1;
        serverText = body.record.data.text;
        return makeSnapshot({ id: body.id, revision: serverRevision, text: serverText, role: "editor" });
      }
      return {};
    },
  };

  // Session 1: Alice opens exp-1 at rev 1, opts in, makes offline edit, then closes/reloads.
  await withMockEnv(async ({ root }) => {
    const exp = createExperiments({
      root,
      client,
      notify: () => {},
      getBaseUrl: () => "http://127.0.0.1:8787",
      recoveryStorage: storage,
    });
    exp.render({ user: { username: "alice" }, friends: [] });
    toggleOptIn(root, true);
    await exp.open("exp-1");
    editNoteText(findNoteTextarea(root), "alice offline rev1 edit");
    exp.destroy(); // Page exit must NOT clear recovery draft.
  });

  // Meanwhile another collaborator advances server to rev 2.
  serverRevision = 2;
  serverText = "bob rev 2";

  // Session 2: Reloaded browser.
  await withMockEnv(async ({ root }) => {
    const exp = createExperiments({
      root,
      client,
      notify: () => {},
      getBaseUrl: () => "http://127.0.0.1:8787",
      recoveryStorage: storage,
    });

    try {
      const banner = root.querySelector("#exp-recovery-banner");
      const restoreBtn = root.querySelector("#exp-recovery-restore");
      const discardBtn = root.querySelector("#exp-recovery-discard");

      // Before login: nothing offered.
      assert.equal(banner.hidden, true);
      assert.equal(restoreBtn.disabled, true);
      assert.equal(discardBtn.disabled, true);

      // After login, before explicit open of exp-1: shared draft NOT offered yet.
      exp.render({ user: { username: "alice" }, friends: [] });
      assert.equal(banner.hidden, true);

      // Explicit reopen of exp-1 (server at rev 2, alice is editor).
      await exp.open("exp-1");
      assert.equal(banner.hidden, false);
      assert.equal(restoreBtn.disabled, false);
      assert.equal(discardBtn.disabled, false);
      // No silent writes: editor still shows server rev 2, saveCalls is still 0.
      assert.equal(findNoteTextarea(root).value, "bob rev 2");
      assert.equal(saveCalls.length, 0);

      // Click Restore -> loads offline edit and preserves editBaseRevision = 1.
      restoreBtn.click();
      assert.equal(banner.hidden, true);
      assert.equal(findNoteTextarea(root).value, "alice offline rev1 edit");

      // Save -> must send expectedRevision = 1 and trigger 409 conflict!
      root.querySelector("#exp-save").click();
      await new Promise((r) => setTimeout(r, 15));

      assert.equal(saveCalls.length, 1);
      assert.equal(saveCalls[0].expectedRevision, 1);
      assert.equal(root.querySelector(".exp-conflict-banner").hidden, false);

      // Resolve conflict using "Keep Mine (Overwrite)" -> confirmed save at rev 3, clears recovery draft.
      findButtonByText(root, "Keep Mine (Overwrite)").click();
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(serverRevision, 3);
      assert.equal(serverText, "alice offline rev1 edit");

      // Reopen exp-1 -> no stale recovery draft offered.
      await exp.open("exp-1");
      assert.equal(banner.hidden, true);
    } finally {
      exp.destroy();
    }
  });
});

test("does not offer recovery for viewer role; offers local draft after login and supports discard", async () => {
  const storage = createMemoryStorage();
  let role = "viewer";

  const client = {
    async request(action, body) {
      if (action !== "experiments") return {};
      if (body.op === "list") return { items: [] };
      if (body.op === "get") return makeSnapshot({ id: body.id, role, revision: 1, text: "server" });
      return {};
    },
  };

  // Pre-populate opted-in local draft and shared draft for alice.
  const store = createExperimentRecovery({ storage });
  store.setOptIn({ origin: "http://127.0.0.1:8787", username: "alice", enabled: true });
  store.saveDraft({
    origin: "http://127.0.0.1:8787",
    username: "alice",
    kind: "local",
    experimentId: "local",
    title: "Saved Local Title",
    record: { version: 1, type: "note", data: { text: "recovered local" } },
    editBaseRevision: null,
  });
  store.saveDraft({
    origin: "http://127.0.0.1:8787",
    username: "alice",
    kind: "shared",
    experimentId: "exp-1",
    title: "Shared",
    record: { version: 1, type: "note", data: { text: "recovered shared" } },
    editBaseRevision: 1,
  });

  await withMockEnv(async ({ root }) => {
    const exp = createExperiments({
      root,
      client,
      notify: () => {},
      getBaseUrl: () => "http://127.0.0.1:8787",
      recoveryStorage: storage,
    });

    try {
      const banner = root.querySelector("#exp-recovery-banner");
      assert.equal(banner.hidden, true);

      // Login -> local draft is offered.
      exp.render({ user: { username: "alice" }, friends: [] });
      assert.equal(banner.hidden, false);

      // Restore local draft -> updates title and editor without silent writes.
      root.querySelector("#exp-recovery-restore").click();
      assert.equal(banner.hidden, true);
      assert.equal(root.querySelector("#exp-title").value, "Saved Local Title");
      assert.equal(findNoteTextarea(root).value, "recovered local");

      // Open exp-1 as viewer -> must NOT offer shared recovery draft.
      await exp.open("exp-1");
      assert.equal(banner.hidden, true);

      // Reopen as editor -> now offers shared recovery draft, and Discard removes it.
      role = "editor";
      await exp.open("exp-1");
      assert.equal(banner.hidden, false);
      root.querySelector("#exp-recovery-discard").click();
      assert.equal(banner.hidden, true);
      assert.equal(
        store.loadDraft({
          origin: "http://127.0.0.1:8787",
          username: "alice",
          kind: "shared",
          experimentId: "exp-1",
        }),
        null,
      );
    } finally {
      exp.destroy();
    }
  });
});

test("clears stale drafts on confirmed save without losing newer edits, on opt-out, and on revoke; preserves on relogin", async () => {
  const storage = createMemoryStorage();
  let releaseSave;
  let shouldRevoke = false;

  const client = {
    async request(action, body) {
      if (action !== "experiments") return {};
      if (body.op === "list") return { items: [] };
      if (body.op === "get") {
        if (shouldRevoke) {
          const err = new Error("Forbidden");
          err.status = 403;
          throw err;
        }
        return makeSnapshot({ id: body.id, revision: 1, text: "initial" });
      }
      if (body.op === "save") {
        await new Promise((resolve) => {
          releaseSave = resolve;
        });
        return makeSnapshot({ id: body.id, revision: 2, text: body.record.data.text });
      }
      return {};
    },
  };

  await withMockEnv(async ({ root }) => {
    const exp = createExperiments({
      root,
      client,
      notify: () => {},
      getBaseUrl: () => "http://127.0.0.1:8787",
      recoveryStorage: storage,
    });

    try {
      exp.render({ user: { username: "alice" }, friends: [] });
      toggleOptIn(root, true);
      await exp.open("exp-1");

      // Type edit A, start save, then type newer edit B while save A is in-flight.
      editNoteText(findNoteTextarea(root), "edit A");
      root.querySelector("#exp-save").click();
      await Promise.resolve();
      editNoteText(findNoteTextarea(root), "edit B");

      // Confirm save A -> newer edit B must remain in recovery storage with editBaseRevision 2!
      releaseSave();
      await new Promise((r) => setTimeout(r, 15));

      const store = createExperimentRecovery({ storage });
      const preserved = store.loadDraft({
        origin: "http://127.0.0.1:8787",
        username: "alice",
        kind: "shared",
        experimentId: "exp-1",
      });
      assert.ok(preserved);
      assert.equal(preserved.record.data.text, "edit B");
      assert.equal(preserved.editBaseRevision, 2);

      // Logout / relogin (clear + render) must NOT clear recovery draft.
      exp.render({ user: null, friends: [] });
      exp.render({ user: { username: "alice" }, friends: [] });
      assert.ok(
        store.loadDraft({
          origin: "http://127.0.0.1:8787",
          username: "alice",
          kind: "shared",
          experimentId: "exp-1",
        }),
      );

      // Revoke (403 on reopen) must clear the draft for exp-1.
      shouldRevoke = true;
      await exp.open("exp-1");
      assert.ok(root.querySelector(".exp-status-text").textContent.includes("revoked"));
      assert.equal(
        store.loadDraft({
          origin: "http://127.0.0.1:8787",
          username: "alice",
          kind: "shared",
          experimentId: "exp-1",
        }),
        null,
      );

      // Opt-out must clear all remaining drafts for alice on that origin.
      shouldRevoke = false;
      await exp.open("exp-2");
      editNoteText(findNoteTextarea(root), "exp-2 unsent");
      toggleOptIn(root, false);
      const aliceDraftKeys = Array.from(storage._map.keys()).filter((k) =>
        k.includes(":draft:http%3A%2F%2F127.0.0.1%3A8787:alice:"),
      );
      assert.equal(aliceDraftKeys.length, 0);
    } finally {
      exp.destroy();
    }
  });
});

test("guards invalid stored data and storage errors gracefully", () => {
  const storage = createMemoryStorage();
  const recovery = createExperimentRecovery({ storage });
  recovery.setOptIn({ origin: "http://127.0.0.1:8787", username: "alice", enabled: true });

  // Corrupt JSON
  storage.setItem("christopia:exp-recovery:v1:draft:http%3A%2F%2F127.0.0.1%3A8787:alice:local:local", "{bad json");
  assert.equal(
    recovery.loadDraft({ origin: "http://127.0.0.1:8787", username: "alice", kind: "local", experimentId: "local" }),
    null,
  );

  // Invalid record payload (unsupported record type)
  storage.setItem(
    "christopia:exp-recovery:v1:draft:http%3A%2F%2F127.0.0.1%3A8787:alice:shared:exp-1",
    JSON.stringify({
      version: 1,
      origin: "http://127.0.0.1:8787",
      username: "alice",
      kind: "shared",
      experimentId: "exp-1",
      title: "Bad",
      editBaseRevision: 1,
      record: { version: 1, type: "unknown-type", data: {} },
    }),
  );
  assert.equal(
    recovery.loadDraft({ origin: "http://127.0.0.1:8787", username: "alice", kind: "shared", experimentId: "exp-1" }),
    null,
  );

  // Invalid record save attempt is rejected
  const saveInvalid = recovery.saveDraft({
    origin: "http://127.0.0.1:8787",
    username: "alice",
    kind: "local",
    experimentId: "local",
    title: "Test",
    record: { version: 1, type: "unknown-type", data: {} },
  });
  assert.equal(saveInvalid.ok, false);

  // Throwing storage (QuotaExceededError / SecurityError) never throws
  const brokenStorage = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  const brokenRecovery = createExperimentRecovery({ storage: brokenStorage });
  assert.equal(brokenRecovery.isOptedIn({ origin: "http://127.0.0.1:8787", username: "alice" }), false);
  assert.equal(brokenRecovery.setOptIn({ origin: "http://127.0.0.1:8787", username: "alice", enabled: true }), false);
  assert.equal(
    brokenRecovery.saveDraft({
      origin: "http://127.0.0.1:8787",
      username: "alice",
      kind: "local",
      experimentId: "local",
      record: { version: 1, type: "note", data: { text: "ok" } },
    }).ok,
    false,
  );
});
