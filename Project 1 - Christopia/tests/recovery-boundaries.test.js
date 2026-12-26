import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperimentRecovery, normalizeServerOrigin } from "../apps/experiments/experiment-recovery.js";
import { createExperiments } from "../apps/experiments/experiments.js";
import { DEFAULT_ONLINE_BASE_URL } from "../core/networking/online-client.js";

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
      readOnly: false,
      checked: false,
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

  return { doc, root, win };
}

function withMockGlobals(fn) {
  const { doc, root, win } = createMockDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  return Promise.resolve()
    .then(() => fn({ doc, root, win }))
    .finally(() => {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
    });
}

function createControllableStorage() {
  const map = new Map();
  return {
    failSetItem: false,
    failSetDraftOnly: false,
    failRemoveItem: false,
    get length() {
      return map.size;
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      if (this.failSetItem) {
        throw new Error("QuotaExceededError");
      }
      if (this.failSetDraftOnly && String(k).includes(":draft:")) {
        throw new Error("QuotaExceededError");
      }
      map.set(k, String(v));
    },
    removeItem(k) {
      if (this.failRemoveItem) {
        throw new Error("StorageBlockedError");
      }
      map.delete(k);
    },
  };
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
