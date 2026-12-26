// Focused synthetic regression tests for apps/social/forum.js, apps/social/events.js, apps/social/friends-page.js, and apps/social/journal.js.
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

function makeMockDom({ readyState = "complete", href = "http://127.0.0.1/social/index.html" } = {}) {
  const elements = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let focusedEl = null;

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
      focus() {
        focusedEl = this;
      },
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

  function matchesSelector(el, sel) {
    if (!el || el.nodeType !== NodeConst.ELEMENT_NODE) return false;
    if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
    if (sel === '[type="submit"]') return el.type === "submit";
    const mData = sel.match(/^button\[data-event-id="([^"]+)"\]\[data-rsvp="([^"]+)"\]$/);
    if (mData) {
      return el.tagName === "BUTTON" && el.dataset.eventId === mData[1] && el.dataset.rsvp === mData[2];
    }
    const mDataShort = sel.match(/^\[data-event-id="([^"]+)"\]\[data-rsvp="([^"]+)"\]$/);
    if (mDataShort) {
      return el.dataset.eventId === mDataShort[1] && el.dataset.rsvp === mDataShort[2];
    }
    if (/^[a-z]+$/i.test(sel)) return el.tagName === sel.toUpperCase();
    return false;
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

  const getFocused = () => focusedEl;
  return { doc, win, register, makeEl, getFocused };
}

function setupEnvironment({ readyState = "loading", href = "http://127.0.0.1/social/index.html" } = {}) {
  const store = new Map();
  let full = false;
  let blockedRead = false;
  let blockedWrite = false;
  const dom = makeMockDom({ readyState, href });

  globalThis.localStorage = {
    get length() {
      if (blockedRead) throw new Error("SecurityError");
      return store.size;
    },
    key: (i) => [...store.keys()][i] ?? null,
    getItem: (k) => {
      if (blockedRead) throw new Error("SecurityError");
      return store.has(k) ? store.get(k) : null;
    },
    setItem: (k, v) => {
      if (blockedRead || blockedWrite) throw new Error("SecurityError");
      if (full) throw new Error("QuotaExceededError");
      store.set(k, String(v));
    },
  };
  globalThis.document = dom.doc;
  globalThis.window = dom.win;
  globalThis.location = dom.win.location;
  globalThis.getSelection = dom.doc.getSelection;
  globalThis.confirm = () => true;

  return {
    store,
    dom,
    setFull: (v) => (full = v),
    setBlockedRead: (v) => (blockedRead = v),
    setBlockedWrite: (v) => (blockedWrite = v),
  };
}

function buildForumDom(dom) {
  dom.register("forum-filter", "select", { value: "all" });
  dom.register("forum-sort", "select", { value: "new" });
  dom.register("forum-search", "input", { value: "" });
  dom.register("thread-list", "ul");
  dom.register("new-thread", "details");
  const tf = dom.register("thread-form", "form");
  tf.append(
    dom.register("thread-title-input", "input"),
    dom.register("thread-category", "select", { value: "general" }),
    dom.register("thread-body-input", "textarea"),
    dom.register("thread-author", "input"),
  );
  dom.register("thread-error", "p");
  dom.register("thread-empty", "p");
  dom.register("thread-article", "article", { hidden: true });
  dom.register("thread-title", "h2");
  dom.register("thread-meta", "p");
  dom.register("thread-body", "div");
  dom.register("thread-score", "span");
  dom.register("vote-up", "button");
  dom.register("vote-down", "button");
  dom.register("reply-list", "ol");
  const rf = dom.register("reply-form", "form");
  rf.append(dom.register("reply-body", "textarea"), dom.register("reply-author", "input"));
  dom.register("reply-error", "p");
}

function buildEventsDom(dom) {
  const ef = dom.register("event-form", "form");
  ef.append(
    dom.register("event-title", "input"),
    dom.register("event-start", "input"),
    dom.register("event-end", "input"),
    dom.register("event-location", "input"),
    dom.register("event-capacity", "input"),
    dom.register("event-description", "textarea"),
  );
  dom.register("event-error", "p");
  const section = dom.register("event-list-section", "section");
  const details = dom.makeEl("details");
  const pastList = dom.register("past-event-list", "ul");
  details.append(pastList);
  section.append(
    dom.register("rsvp-name", "input"),
    dom.register("event-list", "ul"),
    dom.register("event-empty", "p"),
    details,
  );
}

function buildFriendsDom(dom) {
  dom.doc.body.dataset.root = "../";
  dom.register("friend-buttons", "ul");
  dom.register("friend-list", "ul");
  dom.register("friends-empty", "p");
  dom.register("neighbor-list", "ul");
  dom.register("button-code", "textarea");
  dom.register("copy-button-code", "button");
  dom.register("copy-status", "p");
  const gf = dom.register("gb-form", "form");
  gf.append(
    dom.register("gb-name", "input"),
    dom.register("gb-site", "input"),
    dom.register("gb-message", "textarea"),
  );
  dom.register("gb-error", "p");
  dom.register("gb-status", "p");
  dom.register("gb-entries", "ol");
}

function buildJournalDom(dom) {
  dom.register("journal-lock", "section");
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
  const favLabel = dom.makeEl("h2");
  const favList = dom.register("favorite-list", "ul");
  const treeLabel = dom.makeEl("h2");
  const treeList = dom.register("page-tree", "ul");
  sidebar.append(favLabel, favList, treeLabel, treeList);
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
}

let importCounter = 0;
const nextQuery = () => `?t=${++importCounter}-${Date.now()}`;

async function makeEncryptedVault(password, pages, iterations = 1000) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt, iterations);
  const b64Salt = btoa(String.fromCharCode(...salt));
  return {
    salt: b64Salt,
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

/* ---------------- Social pages: preserve damaged records ---------------- */

test("forum.js preserves damaged forum and vote records without overwriting", async () => {
  for (const damagedRaw of ["{corrupt", "null", JSON.stringify({ wrong: true }), JSON.stringify([{ bad: 1 }])]) {
    const env = setupEnvironment();
    buildForumDom(env.dom);
    env.store.set("christopia:forum", damagedRaw);

    await import(`../apps/social/forum.js${nextQuery()}`);
    env.dom.doc.dispatchEvent({ type: "DOMContentLoaded" });
    await waitUntil(() => env.dom.doc.getElementById("thread-error").textContent.length > 0, "forum error");

    env.dom.doc.getElementById("thread-title-input").value = "My New Post";
    env.dom.doc.getElementById("thread-body-input").value = "Important body draft";
    env.dom.doc.getElementById("thread-author").value = "Ana";
    env.dom.doc.getElementById("thread-form").dispatchEvent({ type: "submit" });
    await delay(20);

    assert.equal(env.store.get("christopia:forum"), damagedRaw, "damaged forum must not be overwritten");
    assert.equal(env.dom.doc.getElementById("thread-title-input").value, "My New Post");
    assert.equal(env.dom.doc.getElementById("thread-body-input").value, "Important body draft");
    assert.match(env.dom.doc.getElementById("thread-error").textContent, /damaged/i);
    env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
  }

  // Damaged forum-votes while forum is valid must block voting without overwriting votes or altering forum score.
  const env = setupEnvironment();
  buildForumDom(env.dom);
  const validForum = [
    {
      id: "t1",
      title: "Valid Thread",
      body: "Body",
      author: "Sam",
      category: "math",
      createdAt: 1700000000000,
      score: 3,
      replies: [],
    },
  ];
  env.store.set("christopia:forum", JSON.stringify(validForum));
  env.store.set("christopia:forum-votes", "{bad-votes");

  await import(`../apps/social/forum.js${nextQuery()}`);
  env.dom.doc.dispatchEvent({ type: "DOMContentLoaded" });
  await waitUntil(() => env.dom.doc.getElementById("thread-list").children.length > 0, "thread list");

  env.dom.doc.getElementById("thread-list").children[0].querySelector("button").dispatchEvent({ type: "click" });
  env.dom.doc.getElementById("vote-up").dispatchEvent({ type: "click" });
  await delay(20);

  assert.equal(env.store.get("christopia:forum-votes"), "{bad-votes");
  assert.equal(JSON.parse(env.store.get("christopia:forum"))[0].score, 3);
  assert.match(env.dom.doc.getElementById("reply-error").textContent, /damaged/i);
  env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
});

test("events.js preserves damaged events records without overwriting", async () => {
  for (const damagedRaw of ["{bad", "null", JSON.stringify({}), JSON.stringify([{ title: "No start" }])]) {
    const env = setupEnvironment();
    buildEventsDom(env.dom);
    env.store.set("christopia:events", damagedRaw);

    await import(`../apps/social/events.js${nextQuery()}`);
    env.dom.doc.dispatchEvent({ type: "DOMContentLoaded" });
    await waitUntil(() => env.dom.doc.getElementById("event-error").textContent.length > 0, "events error");

    env.dom.doc.getElementById("event-title").value = "Study Session";
    env.dom.doc.getElementById("event-start").value = "2028-05-01T14:00";
    env.dom.doc.getElementById("event-form").dispatchEvent({ type: "submit" });
    await delay(20);

    assert.equal(env.store.get("christopia:events"), damagedRaw, "damaged events must not be overwritten");
    assert.equal(env.dom.doc.getElementById("event-title").value, "Study Session");
    assert.match(env.dom.doc.getElementById("event-error").textContent, /damaged/i);
    env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
  }
});

test("friends-page.js preserves damaged guestbook records without overwriting", async () => {
  for (const damagedRaw of [
    "{bad",
    "null",
    JSON.stringify({}),
    JSON.stringify([{ name: "Ana", message: "hi", createdAt: "bad-date" }]),
  ]) {
    const env = setupEnvironment({ href: "http://127.0.0.1/social/friends.html" });
    buildFriendsDom(env.dom);
    env.store.set("christopia:guestbook", damagedRaw);

    await import(`../apps/social/friends-page.js${nextQuery()}`);
    env.dom.doc.dispatchEvent({ type: "DOMContentLoaded" });
    await waitUntil(() => env.dom.doc.getElementById("gb-error").textContent.length > 0, "guestbook error");

    env.dom.doc.getElementById("gb-name").value = "Visitor";
    env.dom.doc.getElementById("gb-message").value = "Keep my draft";
    env.dom.doc.getElementById("gb-form").dispatchEvent({ type: "submit" });
    await delay(20);

    assert.equal(env.store.get("christopia:guestbook"), damagedRaw, "damaged guestbook must not be overwritten");
    assert.equal(env.dom.doc.getElementById("gb-message").value, "Keep my draft");
    assert.match(env.dom.doc.getElementById("gb-error").textContent, /damaged/i);
    env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
  }
});

/* ---------------- Journal: damaged vault never offers setup ---------------- */

test("journal.js never offers setup over corrupt, null, invalid-shape, or blocked vault", async () => {
  const damagedCases = [
    "{corrupt-vault",
    "null",
    JSON.stringify([]),
    JSON.stringify({ salt: "bad!base64", check: { iv: "AA==", data: "AA==" }, pages: { iv: "AA==", data: "AA==" } }),
    JSON.stringify({ salt: "AA==", iterations: -1, check: { iv: "AA==", data: "AA==" }, pages: { iv: "AA==", data: "AA==" } }),
  ];

  for (const raw of damagedCases) {
    const env = setupEnvironment({ readyState: "complete", href: "http://127.0.0.1/social/journal.html" });
    buildJournalDom(env.dom);
    env.store.set("christopia:journal-vault", raw);

    await import(`../apps/social/journal.js${nextQuery()}`);
    await waitUntil(() => env.dom.doc.getElementById("lock-error").textContent.length > 0, "damaged lock error");

    assert.equal(env.dom.doc.getElementById("setup-form").hidden, true, `setup must be hidden for ${raw}`);
    assert.equal(env.dom.doc.getElementById("unlock-form").hidden, true);
    assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
    assert.match(env.dom.doc.getElementById("lock-error").textContent, /damaged/i);

    // Even a forced setup submit must never overwrite damaged vault.
    env.dom.doc.getElementById("setup-password").value = "newpassword123";
    env.dom.doc.getElementById("setup-confirm").value = "newpassword123";
    env.dom.doc.getElementById("setup-form").dispatchEvent({ type: "submit" });
    await delay(20);
    assert.equal(env.store.get("christopia:journal-vault"), raw);
    assert.equal(env.dom.doc.getElementById("setup-form").hidden, true);
    env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
  }

  // Blocked storage must also never offer setup.
  const blockedEnv = setupEnvironment({ readyState: "complete", href: "http://127.0.0.1/social/journal.html" });
  buildJournalDom(blockedEnv.dom);
  blockedEnv.setBlockedRead(true);
  await import(`../apps/social/journal.js${nextQuery()}`);
  await waitUntil(() => blockedEnv.dom.doc.getElementById("lock-error").textContent.length > 0, "blocked error");
  assert.equal(blockedEnv.dom.doc.getElementById("setup-form").hidden, true);
  assert.match(blockedEnv.dom.doc.getElementById("lock-error").textContent, /blocked/i);
  blockedEnv.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
});

/* ---------------- Journal: stale revision conflict recovery ---------------- */

test("journal.js saves conflicting draft as separately encrypted local copy, locks safely, preserves multiple conflicts, and recovers on unlock without plaintext", async () => {
  const password = "correct-horse-battery";
  const page1 = makePage("p1", "Shared Page", "Initial text");
  const initialVault = await makeEncryptedVault(password, [page1], 1000);

  const env = setupEnvironment({ readyState: "complete", href: "http://127.0.0.1/social/journal.html" });
  buildJournalDom(env.dom);
  env.store.set("christopia:journal-vault", JSON.stringify(initialVault));

  const journalMod = await import(`../apps/social/journal.js${nextQuery()}`);
  await waitUntil(() => env.dom.doc.getElementById("unlock-form").hidden === false, "unlock form visible");

  // Unlock Tab A.
  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "app opened");

  // Tab B updates journal-vault in storage, making Tab A's revision stale.
  const tabBShared = { ...page1, title: "Shared Page", blocks: [{ id: "b-tab-b", type: "text", text: "Tab B edit" }] };
  const tabBExtra = makePage("p-tab-b", "From Tab B", "Tab B separate page");
  const tabBVault = await makeEncryptedVault(password, [tabBShared, tabBExtra], 1000);
  env.store.set("christopia:journal-vault", JSON.stringify(tabBVault));
  env.store.set("christopia:__rev__:journal-vault", "1");

  // Tab A edits Shared Page AND creates a new local draft page with a privacy canary.
  const canaryTitle = "Tab A Secret Draft";
  const canaryBody = "SYNTHETIC_CONFLICT_CANARY_4201";
  const blockEl = env.dom.doc.getElementById("blocks").children[0].querySelector(".block");
  blockEl.textContent = "Tab A conflicting edit";
  blockEl.innerHTML = "Tab A conflicting edit";
  env.dom.doc.getElementById("blocks").dispatchEvent({ type: "input", target: blockEl });

  env.dom.doc.getElementById("new-page").dispatchEvent({ type: "click" });
  env.dom.doc.getElementById("page-title").value = canaryTitle;
  env.dom.doc.getElementById("page-title").dispatchEvent({ type: "input" });
  const newBlockEl = env.dom.doc.getElementById("blocks").children[0].querySelector(".block");
  newBlockEl.textContent = canaryBody;
  newBlockEl.innerHTML = canaryBody;
  env.dom.doc.getElementById("blocks").dispatchEvent({ type: "input", target: newBlockEl });

  // Lock via christopiaSuspend() — must succeed instead of failing permanently!
  const suspended = await journalMod.christopiaSuspend();
  assert.equal(suspended, true, "journal must lock cleanly after encrypting conflict copy");
  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  assert.equal(env.dom.doc.getElementById("journal-lock").hidden, false);
  assert.match(env.dom.doc.getElementById("lock-error").textContent, /conflicting draft/i);

  // Tab B's vault was NOT overwritten, and ZERO plaintext exists anywhere in localStorage.
  assert.equal(env.store.get("christopia:journal-vault"), JSON.stringify(tabBVault));
  const rawConflict = env.store.get("christopia:journal-conflict");
  assert.ok(rawConflict, "encrypted conflict copy must exist");
  for (const [k, v] of env.store.entries()) {
    assert.ok(!v.includes(canaryBody), `plaintext leaked in ${k}`);
    assert.ok(!v.includes(canaryTitle), `plaintext title leaked in ${k}`);
    assert.ok(!v.includes("Tab A conflicting edit"), `plaintext edit leaked in ${k}`);
  }

  // Simulate another tab (Tab C) ALSO appending an encrypted conflict entry before unlock.
  const tabCPage = makePage("p-tab-c", "Tab C Draft", "TAB_C_CANARY_9988");
  const tabCSalt = Uint8Array.from(atob(tabBVault.salt), (c) => c.charCodeAt(0));
  const tabCKey = await deriveKey(password, tabCSalt, 1000);
  const tabCPayload = await encryptJSON(tabCKey, {
    savedAt: Date.now(),
    pages: [tabCPage],
    changedIds: ["p-tab-c"],
  });
  const parsedConflict = JSON.parse(rawConflict);
  parsedConflict.push({
    id: "tab-c-conflict",
    salt: tabBVault.salt,
    iterations: 1000,
    payload: tabCPayload,
  });
  env.store.set("christopia:journal-conflict", JSON.stringify(parsedConflict));

  // Unlock with password: must recover Tab A's edits + Tab C's draft while preserving Tab B's pages.
  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "re-unlocked");

  assert.match(env.dom.doc.getElementById("save-status").textContent, /Recovered conflicting draft/i);
  assert.deepEqual(JSON.parse(env.store.get("christopia:journal-conflict")), []);

  // Re-lock and inspect decrypted vault directly to confirm every single version survived.
  assert.equal(await journalMod.christopiaSuspend(), true);
  const finalVault = JSON.parse(env.store.get("christopia:journal-vault"));
  const finalSalt = Uint8Array.from(atob(finalVault.salt), (c) => c.charCodeAt(0));
  const finalKey = await deriveKey(password, finalSalt, finalVault.iterations);
  const finalPages = await decryptJSON(finalKey, finalVault.pages);

  const titles = finalPages.map((p) => p.title);
  assert.ok(titles.includes("Shared Page"), "Tab B shared page preserved");
  assert.ok(titles.includes("From Tab B"), "Tab B new page preserved");
  assert.ok(titles.includes("Shared Page (Recovered draft)"), "Tab A conflicting edit recovered");
  assert.ok(titles.includes(canaryTitle), "Tab A new page recovered");
  assert.ok(titles.includes("Tab C Draft"), "Tab C concurrent conflict draft recovered");

  const allText = finalPages.flatMap((p) => p.blocks.map((b) => b.text));
  assert.ok(allText.includes("Tab B edit"));
  assert.ok(allText.includes("Tab A conflicting edit"));
  assert.ok(allText.includes(canaryBody));
  assert.ok(allText.includes("TAB_C_CANARY_9988"));

  env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
});

test("journal.js keeps conflict copy intact if vault save fails during unlock recovery, and refuses to overwrite damaged conflict store", async () => {
  const password = "correct-horse-battery";
  const page1 = makePage("p1", "Page One", "Original");
  const vault = await makeEncryptedVault(password, [page1], 1000);

  const env = setupEnvironment({ readyState: "complete", href: "http://127.0.0.1/social/journal.html" });
  buildJournalDom(env.dom);
  env.store.set("christopia:journal-vault", JSON.stringify(vault));

  const saltBytes = Uint8Array.from(atob(vault.salt), (c) => c.charCodeAt(0));
  const k = await deriveKey(password, saltBytes, 1000);
  const conflictCopy = [
    {
      id: "c1",
      salt: vault.salt,
      iterations: 1000,
      payload: await encryptJSON(k, {
        savedAt: Date.now(),
        pages: [makePage("p2", "Recovered Note", "Unsaved recovery body")],
        changedIds: ["p2"],
      }),
    },
  ];
  env.store.set("christopia:journal-conflict", JSON.stringify(conflictCopy));

  await import(`../apps/social/journal.js${nextQuery()}`);
  await waitUntil(() => env.dom.doc.getElementById("unlock-form").hidden === false, "unlock visible");

  // Make writes fail during unlock recovery: conflict copy must NOT be discarded!
  env.setFull(true);
  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "opened despite full");

  assert.equal(env.store.get("christopia:journal-conflict"), JSON.stringify(conflictCopy));
  assert.match(env.dom.doc.getElementById("save-status").textContent, /not saved/i);
  env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
});

/* ---------------- Journal: beforeunload, pagehide, pageshow bfcache ---------------- */

test("journal.js guards beforeunload on dirty or savingInFlight, clears DOM synchronously on pagehide without cancelling writes or dropping failed drafts, and locks on bfcache restore", async () => {
  const password = "correct-horse-battery";
  const page1 = makePage("p1", "Private Page", "Initial content");
  const initialVault = await makeEncryptedVault(password, [page1], 1000);

  const env = setupEnvironment({ readyState: "complete", href: "http://127.0.0.1/social/journal.html" });
  buildJournalDom(env.dom);
  env.store.set("christopia:journal-vault", JSON.stringify(initialVault));

  const journalMod = await import(`../apps/social/journal.js${nextQuery()}`);
  await waitUntil(() => env.dom.doc.getElementById("unlock-form").hidden === false, "unlock ready");

  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "app unlocked");

  // Clean state: beforeunload must NOT block.
  assert.equal(env.dom.win.dispatchEvent({ type: "beforeunload" }).defaultPrevented, false);

  // Edit a block: dirty === true -> beforeunload MUST guard.
  const blockEl = env.dom.doc.getElementById("blocks").children[0].querySelector(".block");
  blockEl.textContent = "Queued secret edit";
  blockEl.innerHTML = "Queued secret edit";
  env.dom.doc.getElementById("blocks").dispatchEvent({ type: "input", target: blockEl });
  assert.equal(env.dom.win.dispatchEvent({ type: "beforeunload" }).defaultPrevented, true);

  // Trigger visibilitychange=hidden -> flush() runs synchronously -> dirty becomes false while savingInFlight is true.
  // beforeunload MUST still guard synchronously right away before async crypto finishes!
  env.dom.doc.visibilityState = "hidden";
  env.dom.doc.dispatchEvent({ type: "visibilitychange" });
  assert.equal(
    env.dom.win.dispatchEvent({ type: "beforeunload" }).defaultPrevented,
    true,
    "beforeunload must guard when savingInFlight is true even right after flush()",
  );

  // Now simulate pagehide (persisted: true) while savingInFlight is active:
  // 1) Decrypted DOM MUST be cleared synchronously.
  // 2) Queued encrypted write MUST NOT be cancelled.
  env.dom.win.dispatchEvent({ type: "pagehide", persisted: true });
  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  assert.equal(env.dom.doc.getElementById("journal-lock").hidden, false);
  assert.equal(env.dom.doc.getElementById("setup-form").hidden, true);
  assert.equal(env.dom.doc.getElementById("blocks").children.length, 0);
  assert.equal(env.dom.doc.getElementById("page-tree").children.length, 0);
  assert.equal(env.dom.doc.getElementById("breadcrumb").children.length, 0);
  assert.equal(env.dom.doc.getElementById("page-title").value, "");

  // Wait for the queued encrypted write to complete and check storage.
  await waitUntil(
    () => env.store.get("christopia:journal-vault") !== JSON.stringify(initialVault),
    "queued write persisted after pagehide",
  );
  assert.ok(!env.store.get("christopia:journal-vault").includes("Queued secret edit"));

  // bfcache restoration (pageshow persisted: true) keeps journal locked.
  env.dom.win.dispatchEvent({ type: "pageshow", persisted: true });
  await delay(20);
  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  assert.equal(env.dom.doc.getElementById("journal-lock").hidden, false);

  // Re-unlock to confirm the queued write saved the edit cleanly.
  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "re-unlocked after bfcache");
  assert.equal(
    env.dom.doc.getElementById("blocks").children[0].querySelector(".block").textContent,
    "Queued secret edit",
  );

  // Now simulate pagehide when storage write FAILS (full = true): failed draft MUST NOT be dropped!
  env.setFull(true);
  const blockEl2 = env.dom.doc.getElementById("blocks").children[0].querySelector(".block");
  blockEl2.textContent = "Unsaved failed draft 8812";
  blockEl2.innerHTML = "Unsaved failed draft 8812";
  env.dom.doc.getElementById("blocks").dispatchEvent({ type: "input", target: blockEl2 });

  env.dom.win.dispatchEvent({ type: "pagehide", persisted: true });
  assert.equal(env.dom.doc.getElementById("blocks").children.length, 0, "DOM cleared synchronously even on failed save");
  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  await delay(25);

  // bfcache restore while storage is still full must stay locked and never expose plaintext without authentication.
  env.dom.win.dispatchEvent({ type: "pageshow", persisted: true });
  await delay(25);
  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);
  assert.equal(env.dom.doc.getElementById("journal-lock").hidden, false);
  assert.equal(env.dom.doc.getElementById("unlock-form").hidden, false);
  assert.equal(env.dom.doc.getElementById("blocks").children.length, 0);

  // Valid authenticated unlock recovers the unsaved draft locally even while storage is still full.
  env.dom.doc.getElementById("unlock-password").value = password;
  env.dom.doc.getElementById("unlock-form").dispatchEvent({ type: "submit" });
  await waitUntil(() => env.dom.doc.getElementById("journal-app").hidden === false, "failed draft restored");
  assert.equal(
    env.dom.doc.getElementById("blocks").children[0].querySelector(".block").textContent,
    "Unsaved failed draft 8812",
  );
  assert.match(env.dom.doc.getElementById("save-status").textContent, /Recovered draft locally/i);

  // Free storage and lock cleanly: the preserved draft now persists encrypted and locks.
  env.setFull(false);
  assert.equal(await journalMod.christopiaSuspend(), true);
  assert.equal(env.dom.doc.getElementById("journal-app").hidden, true);

  const savedVault = JSON.parse(env.store.get("christopia:journal-vault"));
  const saltBytes = Uint8Array.from(atob(savedVault.salt), (c) => c.charCodeAt(0));
  const savedKey = await deriveKey(password, saltBytes, savedVault.iterations);
  const savedPages = await decryptJSON(savedKey, savedVault.pages);
  assert.equal(savedPages[0].blocks[0].text, "Unsaved failed draft 8812");

  env.dom.win.dispatchEvent({ type: "pagehide", persisted: false });
});
