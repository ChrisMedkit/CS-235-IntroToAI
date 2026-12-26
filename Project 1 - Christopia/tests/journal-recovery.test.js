// Focused synthetic regression tests for A7 lock failure, pageshow/bfcache auth, draft recovery, and damaged vault guards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveKey, encryptJSON, decryptJSON } from "../apps/social/social-lib.js";

const delay = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(predicate, label = "condition", timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(5);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function decodeHtmlText(html) {
  return String(html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"');
}

function makeMockDom({ readyState = "complete", href = "http://127.0.0.1/social/journal.html" } = {}) {
  const elements = new Map();
  const docListeners = new Map();
  const winListeners = new Map();

  const NodeConst = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
  globalThis.Node = NodeConst;

  const attachEventTarget = (map) => ({
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      const list = map.get(type) ?? [];
      list.push(fn);
      map.set(type, list);
      opts?.signal?.addEventListener?.("abort", () => {
        const cur = map.get(type) ?? [];
        map.set(
          type,
          cur.filter((item) => item !== fn),
        );
      });
    },
    dispatchEvent(ev) {
      const event = {
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...ev,
      };
      for (const fn of [...(map.get(event.type) ?? [])]) fn(event);
      return event;
    },
  });

  function matchesSelector(el, sel) {
    if (!el || el.nodeType !== NodeConst.ELEMENT_NODE) return false;
    if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
    if (sel === '[type="submit"]') return el.type === "submit";
    if (/^[a-z]+$/i.test(sel)) return el.tagName === sel.toUpperCase();
    return false;
  }

  function makeEl(tagName, props = {}) {
    const elListeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    let htmlValue = "";
    let textValue = "";
    const el = {
      tagName: tagName.toUpperCase(),
      nodeType: NodeConst.ELEMENT_NODE,
      id: "",
      dataset: {},
      style: {},
      hidden: false,
      disabled: false,
      open: false,
      checked: false,
      value: "",
      defaultValue: "",
      children: [],
      childNodes: [],
      parentElement: null,
      previousElementSibling: null,
      nextElementSibling: null,
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (n, force) => {
          const on = force === undefined ? !classes.has(n) : Boolean(force);
          if (on) classes.add(n);
          else classes.delete(n);
          return on;
        },
        contains: (n) => classes.has(n),
      },
      get className() {
        return [...classes].join(" ");
      },
      set className(val) {
        classes.clear();
        for (const c of String(val ?? "").split(/\s+/).filter(Boolean)) classes.add(c);
      },
      get textContent() {
        if (this.children.length) return this.children.map((c) => c.textContent ?? "").join("");
        return textValue;
      },
      set textContent(v) {
        textValue = String(v ?? "");
        this.children = [];
        this.childNodes = textValue ? [{ nodeType: NodeConst.TEXT_NODE, data: textValue }] : [];
        if (this.tagName === "TEMPLATE") {
          this.content = {
            childNodes: textValue ? [{ nodeType: NodeConst.TEXT_NODE, data: textValue }] : [],
          };
        }
      },
      get innerHTML() {
        return htmlValue;
      },
      set innerHTML(v) {
        htmlValue = String(v ?? "");
        textValue = decodeHtmlText(htmlValue);
        this.children = [];
        this.childNodes = textValue ? [{ nodeType: NodeConst.TEXT_NODE, data: textValue }] : [];
        if (this.tagName === "TEMPLATE") {
          this.content = {
            childNodes: textValue ? [{ nodeType: NodeConst.TEXT_NODE, data: textValue }] : [],
          };
        }
      },
      setAttribute(name, value) {
        attrs.set(name, String(value));
        if (name === "id") this.id = String(value);
      },
      getAttribute(name) {
        return attrs.get(name) ?? null;
      },
      append(...nodes) {
        for (const item of nodes) {
          if (typeof item === "string") {
            textValue += item;
            this.childNodes.push({ nodeType: NodeConst.TEXT_NODE, data: item });
          } else if (item) {
            item.parentElement = this;
            const prev = this.children.at(-1) ?? null;
            if (prev) prev.nextElementSibling = item;
            item.previousElementSibling = prev;
            item.nextElementSibling = null;
            this.children.push(item);
            this.childNodes.push(item);
          }
        }
      },
      replaceChildren(...nodes) {
        this.children = [];
        this.childNodes = [];
        textValue = "";
        this.append(...nodes);
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] ?? null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const child of node.children ?? []) {
            if (matchesSelector(child, sel)) out.push(child);
            walk(child);
          }
        };
        walk(this);
        return out;
      },
      closest(sel) {
        for (let cur = this; cur; cur = cur.parentElement) {
          if (matchesSelector(cur, sel)) return cur;
        }
        return null;
      },
      contains(other) {
        for (let cur = other; cur; cur = cur.parentElement) {
          if (cur === this) return true;
        }
        return false;
      },
      focus() {},
      select() {},
      scrollIntoView() {},
      reset() {
        for (const child of this.querySelectorAll("input, textarea, select")) {
          if ("value" in child) child.value = child.defaultValue ?? "";
        }
      },
      ...attachEventTarget(elListeners),
      ...props,
    };
    if (el.tagName === "TEMPLATE") el.content = { childNodes: [] };
    return el;
  }

  const win = {
    location: { href },
    ...attachEventTarget(winListeners),
  };
  const selection = {
    rangeCount: 0,
    isCollapsed: true,
    removeAllRanges() {},
    addRange() {},
  };
  const doc = {
    readyState,
    visibilityState: "visible",
    defaultView: win,
    body: makeEl("body"),
    getElementById: (id) => elements.get(id) ?? null,
    createElement: (tag) => makeEl(tag),
    querySelector: (sel) => {
      for (const el of elements.values()) {
        if (matchesSelector(el, sel)) return el;
        const found = el.querySelector(sel);
        if (found) return found;
      }
      return null;
    },
    getSelection: () => selection,
    ...attachEventTarget(docListeners),
  };

  const register = (id, tag = "div", props = {}) => {
    const el = makeEl(tag, { id, ...props });
    elements.set(id, el);
    return el;
  };

  return { doc, win, register, makeEl };
}

function setupJournalEnv() {
  const store = new Map();
  let full = false;
  const dom = makeMockDom();

  globalThis.localStorage = {
    get length() {
      return store.size;
    },
    key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      if (full) throw new Error("QuotaExceededError");
      store.set(k, String(v));
    },
  };
  globalThis.document = dom.doc;
  globalThis.window = dom.win;
  globalThis.location = dom.win.location;
  globalThis.getSelection = dom.doc.getSelection;
  globalThis.confirm = () => true;

  dom.register("journal-lock", "section", { hidden: false });
  const sf = dom.register("setup-form", "form", { hidden: true });
  sf.append(
    dom.register("setup-password", "input"),
    dom.register("setup-confirm", "input"),
    dom.makeEl("button", { type: "submit" }),
  );
  const uf = dom.register("unlock-form", "form", { hidden: true });
  uf.append(
    dom.register("unlock-password", "input"),
    dom.makeEl("button", { type: "submit" }),
  );
  dom.register("lock-error", "p");
  dom.register("journal-app", "div", { hidden: true });
  dom.register("lock-now", "button");
  dom.register("page-search", "input");
  dom.register("new-page", "button");
  const sidebar = dom.register("journal-sidebar", "aside");
  sidebar.append(
    dom.makeEl("h2"),
    dom.register("favorite-list", "ul"),
    dom.makeEl("h2"),
    dom.register("page-tree", "ul"),
  );
  dom.register("open-trash", "button");
  dom.register("journal-editor", "section");
  dom.register("breadcrumb", "ol");
  dom.register("save-status", "span");
  dom.register("favorite-toggle", "button");
  dom.register("delete-page", "button");
  dom.register("page-icon", "button");
  dom.register("page-title", "input");
  dom.register("page-meta", "p");
  dom.register("blocks", "div");
  dom.register("slash-menu", "ul", { hidden: true });

  return { store, dom, setFull: (v) => (full = v) };
}

let importCounter = 0;
const nextQuery = () => `?recovery=${++importCounter}-${Date.now()}`;

async function makeEncryptedVault(password, pages, iterations = 1000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt, iterations);
  return {
    salt: btoa(String.fromCharCode(...salt)),
    iterations,
    check: await encryptJSON(key, "christopia"),
    pages: await encryptJSON(key, pages),
  };
}

function makePage(id, title, bodyText) {
  const now = Date.now();
  return {
    id,
    parentId: null,
    order: 1,
    icon: "📓",
    title,
    favorite: false,
    trashed: false,
    createdAt: now,
    updatedAt: now,
    blocks: [{ id: crypto.randomUUID(), type: "text", text: bodyText }],
  };
}

test("pageshow never exposes unsaved drafts without authentication on quota failure and recovers after unlock", async () => {
  const password = "synthetic-password-101";
  const page1 = makePage("p1", "Synthetic Page", "Initial synthetic text");
  const initialVault = await makeEncryptedVault(password, [page1], 1000);

  const env = setupJournalEnv();
  env.store.set("christopia:journal-vault", JSON.stringify(initialVault));

  const journalMod = await import(`../apps/social/journal.js${nextQuery()}`);
  await waitUntil(() => env.dom.doc.getElementById("unlock-form").hidden === false, "unlock ready");

  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "app unlocked");

  // Edit a block while storage is full, then trigger pagehide + pageshow (bfcache restore).
  env.setFull(true);
  const blockEl = env.dom.doc.getElementById("blocks").children[0].querySelector(".block");
  blockEl.textContent = "Synthetic draft quota-991";
  blockEl.innerHTML = "Synthetic draft quota-991";
  env.dom.doc.getElementById("blocks").dispatchEvent({ type: "input", target: blockEl });

  env.dom.win.dispatchEvent({ type: "pagehide", persisted: true });
  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  assert.equal(env.dom.doc.getElementById("blocks").children.length, 0);

  env.dom.win.dispatchEvent({ type: "pageshow", persisted: true });
  await delay(30);

  // Cached navigation MUST remain locked and never expose plaintext without authentication.
  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  assert.equal(env.dom.doc.getElementById("journal-lock").hidden, false);
  assert.equal(env.dom.doc.getElementById("unlock-form").hidden, false);
  assert.equal(env.dom.doc.getElementById("blocks").children.length, 0);

  // Wrong password must fail and keep draft hidden.
  env.dom.doc.getElementById("unlock-password").value = "wrong-password";
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(
    () => env.dom.doc.getElementById("lock-error").textContent === "Wrong password.",
    "wrong password rejected",
  );
  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  assert.equal(env.dom.doc.getElementById("blocks").children.length, 0);

  // Right password recovers the unsaved draft locally even while storage is still full.
  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "re-unlocked");
  assert.equal(
    env.dom.doc.getElementById("blocks").children[0].querySelector(".block").textContent,
    "Synthetic draft quota-991",
  );
  assert.match(env.dom.doc.getElementById("save-status").textContent, /Recovered draft locally/i);

  // Once storage is freed, locking persists the recovered draft encrypted.
  env.setFull(false);
  assert.equal(await journalMod.christopiaSuspend(), true);
  const savedRaw = env.store.get("christopia:journal-vault");
  assert.ok(!savedRaw.includes("Synthetic draft quota-991"));
  const savedVault = JSON.parse(savedRaw);
  const saltBytes = Uint8Array.from(atob(savedVault.salt), (c) => c.charCodeAt(0));
  const savedKey = await deriveKey(password, saltBytes, savedVault.iterations);
  const savedPages = await decryptJSON(savedKey, savedVault.pages);
  assert.equal(savedPages[0].blocks[0].text, "Synthetic draft quota-991");

  env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
});

test("pageshow stays locked on conflict with damaged conflict store and merges draft after authentication", async () => {
  const password = "synthetic-password-202";
  const page1 = makePage("p1", "Shared Page", "Base synthetic text");
  const initialVault = await makeEncryptedVault(password, [page1], 1000);

  const env = setupJournalEnv();
  env.store.set("christopia:journal-vault", JSON.stringify(initialVault));

  await import(`../apps/social/journal.js${nextQuery()}`);
  await waitUntil(() => env.dom.doc.getElementById("unlock-form").hidden === false, "unlock ready");

  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "app unlocked");

  // Edit locally, while another tab updates the vault and the conflict store is damaged.
  const blockEl = env.dom.doc.getElementById("blocks").children[0].querySelector(".block");
  blockEl.textContent = "Synthetic conflict draft-772";
  blockEl.innerHTML = "Synthetic conflict draft-772";
  env.dom.doc.getElementById("blocks").dispatchEvent({ type: "input", target: blockEl });

  const otherTabPage = makePage("p2", "Other Tab Page", "Synthetic other tab text");
  const updatedVault = await makeEncryptedVault(password, [page1, otherTabPage], 1000);
  env.store.set("christopia:journal-vault", JSON.stringify(updatedVault));
  env.store.set("christopia:journal-conflict", "{damaged");

  env.dom.win.dispatchEvent({ type: "pagehide", persisted: true });
  env.dom.win.dispatchEvent({ type: "pageshow", persisted: true });
  await delay(30);

  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  assert.equal(env.dom.doc.getElementById("journal-lock").hidden, false);
  assert.equal(env.dom.doc.getElementById("blocks").children.length, 0);
  assert.equal(env.store.get("christopia:journal-conflict"), "{damaged");

  // Authenticate to recover both the other tab's page and the local unsaved draft.
  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "re-unlocked");

  assert.equal(env.store.get("christopia:journal-conflict"), "{damaged");
  const savedVault = JSON.parse(env.store.get("christopia:journal-vault"));
  const saltBytes = Uint8Array.from(atob(savedVault.salt), (c) => c.charCodeAt(0));
  const savedKey = await deriveKey(password, saltBytes, savedVault.iterations);
  const savedPages = await decryptJSON(savedKey, savedVault.pages);
  assert.ok(savedPages.some((p) => p.title === "Other Tab Page"));
  assert.ok(savedPages.some((p) => p.blocks?.some((b) => b.text === "Synthetic conflict draft-772")));

  env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
});

test("pageshow guards damaged vault without exposing drafts or offering setup", async () => {
  const password = "synthetic-password-303";
  const page1 = makePage("p1", "Guarded Page", "Initial text");
  const initialVault = await makeEncryptedVault(password, [page1], 1000);

  const env = setupJournalEnv();
  env.store.set("christopia:journal-vault", JSON.stringify(initialVault));

  await import(`../apps/social/journal.js${nextQuery()}`);
  await waitUntil(() => env.dom.doc.getElementById("unlock-form").hidden === false, "unlock ready");

  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "app unlocked");

  env.setFull(true);
  const blockEl = env.dom.doc.getElementById("blocks").children[0].querySelector(".block");
  blockEl.textContent = "Synthetic vault-damaged draft-553";
  blockEl.innerHTML = "Synthetic vault-damaged draft-553";
  env.dom.doc.getElementById("blocks").dispatchEvent({ type: "input", target: blockEl });

  env.dom.win.dispatchEvent({ type: "pagehide", persisted: true });
  env.setFull(false);
  env.store.set("christopia:journal-vault", "{corrupt-vault");

  env.dom.win.dispatchEvent({ type: "pageshow", persisted: true });
  await waitUntil(
    () => /damaged/i.test(env.dom.doc.getElementById("lock-error").textContent),
    "damaged vault error shown",
  );

  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  assert.equal(env.dom.doc.getElementById("journal-lock").hidden, false);
  assert.equal(env.dom.doc.getElementById("setup-form").hidden, true);
  assert.equal(env.dom.doc.getElementById("unlock-form").hidden, true);
  assert.equal(env.dom.doc.getElementById("blocks").children.length, 0);
  assert.equal(env.store.get("christopia:journal-vault"), "{corrupt-vault");

  env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
});
