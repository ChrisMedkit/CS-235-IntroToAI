import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/fake-storage.js";

// Minimal DOM & localStorage mock for Node test environment.
const storage = createMemoryStorage();
const store = storage.map;
const accessedKeys = storage.calls;
globalThis.localStorage = storage;

function makeDom() {
  let innerHtmlWrites = 0;

  function makeEl(tagName) {
    const listeners = new Map();
    const attrs = new Map();
    const children = [];
    const classes = new Set();
    let textVal = "";
    let val = "";

    const el = {
      tagName: tagName.toUpperCase(),
      nodeType: 1,
      id: "",
      type: "",
      name: "",
      placeholder: "",
      disabled: false,
      checked: false,
      selected: false,
      rows: 2,
      maxLength: 0,
      width: 0,
      height: 0,
      src: "",
      alt: "",
      accept: "",
      loading: "",
      dataset: {},
      style: {},
      children,
      parentNode: null,
      get className() {
        return [...classes].join(" ");
      },
      set className(v) {
        classes.clear();
        for (const c of String(v || "").split(/\s+/).filter(Boolean)) classes.add(c);
      },
      get textContent() {
        if (children.length === 0) return textVal;
        return textVal + children.map((c) => c.textContent || "").join("");
      },
      set textContent(v) {
        textVal = String(v ?? "");
        children.length = 0;
      },
      get value() {
        return val;
      },
      set value(v) {
        val = String(v ?? "");
      },
      get innerHTML() {
        return "";
      },
      set innerHTML(_v) {
        innerHtmlWrites += 1;
        throw new Error("innerHTML must not be used in online-sharing.js");
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (n === null || n === undefined || n === false) continue;
          const node = typeof n === "string" ? { nodeType: 3, textContent: n } : n;
          node.parentNode = el;
          children.push(node);
          if (el.tagName === "SELECT" && node.tagName === "OPTION" && node.selected) {
            val = node.value;
          }
        }
      },
      replaceChildren(...nodes) {
        children.length = 0;
        textVal = "";
        el.append(...nodes);
      },
      contains(target) {
        if (target === el) return true;
        return children.some((c) => typeof c.contains === "function" && c.contains(target));
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = (node) => {
          for (const c of node.children || []) {
            if (matchesSelector(c, selector)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
      querySelector(selector) {
        return el.querySelectorAll(selector)[0] || null;
      },
      addEventListener(type, fn, opts) {
        if (opts?.signal?.aborted) return;
        const arr = listeners.get(type) || [];
        arr.push(fn);
        listeners.set(type, arr);
        opts?.signal?.addEventListener?.("abort", () => {
          const cur = listeners.get(type) || [];
          listeners.set(type, cur.filter((f) => f !== fn));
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
        for (const fn of [...(listeners.get(event.type) || [])]) {
          fn(event);
        }
        return !event.defaultPrevented;
      },
      click() {
        return el.dispatchEvent({ type: "click" });
      },
      focus() {
        globalThis.document.activeElement = el;
      },
      getContext(kind) {
        if (kind !== "2d") return null;
        return {
          fillStyle: "#000",
          strokeStyle: "#000",
          lineWidth: 1,
          lineCap: "butt",
          lineJoin: "miter",
          fillRect() {},
          drawImage() {},
          save() {},
          restore() {},
          beginPath() {},
          moveTo() {},
          lineTo() {},
          arc() {},
          fill() {},
          stroke() {},
          setLineDash() {},
        };
      },
      toDataURL(mime = "image/jpeg") {
        return `data:${mime};base64,AAAA`;
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 480, height: 280 };
      },
    };
    return el;
  }

  function matchesSelector(node, selector) {
    if (!node || node.nodeType !== 1) return false;
    if (selector.startsWith(".")) {
      return node.className.split(/\s+/).includes(selector.slice(1));
    }
    if (selector.startsWith("#")) {
      return node.id === selector.slice(1);
    }
    const attrMatch = /^\[data-draft-key="([^"]+)"\]$/.exec(selector);
    if (attrMatch) {
      return node.dataset?.draftKey === attrMatch[1];
    }
    return node.tagName === selector.toUpperCase();
  }

  globalThis.document = {
    activeElement: null,
    createElement: (tag) => makeEl(tag),
  };

  return {
    makeEl,
    getInnerHtmlWrites: () => innerHtmlWrites,
  };
}

const {
  createSharing,
  sanitizeImageSrc,
  sanitizeCssColor,
  clampStrokePoints,
  reencodePhotoViaCanvas,
} = await import("../apps/social/online-sharing.js");
const { save } = await import("../core/storage/storage.js");

function baseState(items = []) {
  return {
    user: { username: "alice", displayName: "Alice" },
    friends: [
      { username: "bob", displayName: "Bob" },
      { username: "carol", displayName: "Carol" },
    ],
    incoming: {},
    outgoing: {},
    blocked: {},
    reports: [],
    content: { items },
  };
}

beforeEach(() => {
  store.clear();
  accessedKeys.length = 0;
});

test("sanitize helpers reject unsafe URLs/colors and clamp stroke points", () => {
  assert.equal(sanitizeImageSrc("javascript:alert(1)"), "");
  assert.equal(sanitizeImageSrc("data:image/svg+xml;base64,PHN2Zz4="), "");
  assert.equal(sanitizeImageSrc("data:image/jpeg;base64,AAAA"), "data:image/jpeg;base64,AAAA");
  assert.equal(sanitizeImageSrc("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
  assert.equal(sanitizeImageSrc("https://example.com/a.png"), "");
  assert.equal(sanitizeImageSrc("http://example.com/a.png"), "");

  assert.equal(sanitizeCssColor("#1a2b3c"), "#1a2b3c");
  assert.equal(sanitizeCssColor("red"), "red");
  assert.equal(sanitizeCssColor("url(evil)", "#000"), "#000");

  const pts = clampStrokePoints([
    { x: 10.123, y: -20.456 },
    { x: 999999, y: -999999 },
    { x: Number.NaN, y: 5 },
    [5, 6],
  ]);
  assert.deepEqual(pts, [
    { x: 10.1, y: -20.5 },
    { x: 100000, y: -100000 },
    { x: 5, y: 6 },
  ]);
});

test("createSharing renders friend messages and sharing tabs without innerHTML", async () => {
  const dom = makeDom();
  const messages = dom.makeEl("div");
  const sharing = dom.makeEl("div");
  const calls = [];
  const notifications = [];
  let refreshes = 0;

  const ctrl = createSharing({
    client: {
      async request(action, body) {
        calls.push({ action, body });
        return { item: { id: "m-1", ...body, from: "alice", createdAt: 1000 } };
      },
    },
    messages,
    sharing,
    refresh: async () => {
      refreshes += 1;
    },
    notify: (msg) => notifications.push(msg),
  });

  ctrl.render(
    baseState([
      {
        id: "msg-1",
        kind: "message",
        from: "bob",
        to: "alice",
        text: "<script>alert(1)</script> hi!",
        createdAt: 500,
      },
    ]),
  );

  assert.equal(dom.getInnerHtmlWrites(), 0);
  assert.ok(messages.textContent.includes("<script>alert(1)</script> hi!"));

  const input = messages.querySelector("#os-message-input");
  input.value = "Hello Bob!";
  input.dispatchEvent({ type: "input" });

  const form = messages.querySelector("form");
  form.dispatchEvent({ type: "submit" });

  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "social");
  assert.equal(calls[0].body.op, "create");
  assert.equal(calls[0].body.kind, "message");
  assert.equal(calls[0].body.to, "bob");
  assert.equal(calls[0].body.text, "Hello Bob!");
  assert.ok(calls[0].body.mutationId.startsWith("mut-"));
  assert.equal(refreshes, 1);
  assert.ok(notifications.some((n) => n.includes("bob")));

  ctrl.destroy();
});

test("idempotent retry reuses mutationId on failure and generates new one after edit", async () => {
  const dom = makeDom();
  const messages = dom.makeEl("div");
  const sharing = dom.makeEl("div");
  const calls = [];
  let shouldFail = true;

  const ctrl = createSharing({
    client: {
      async request(action, body) {
        calls.push({ action, body });
        if (shouldFail) throw new Error("OFFLINE");
        return { item: { id: "g-1", ...body, from: "alice", createdAt: 2000 } };
      },
    },
    messages,
    sharing,
    refresh: async () => {},
    notify: () => {},
  });

  ctrl.render(baseState());
  sharing.querySelector("#os-tab-guestbook").click();

  const gbInput = sharing.querySelector("#os-guestbook-text");
  gbInput.value = "Nice site!";
  gbInput.dispatchEvent({ type: "input" });

  // First attempt fails
  sharing.querySelector("form").dispatchEvent({ type: "submit" });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 1);
  const firstMutationId = calls[0].body.mutationId;

  // Draft must still be preserved
  assert.equal(sharing.querySelector("#os-guestbook-text").value, "Nice site!");

  // Retry without editing -> exact same mutationId
  shouldFail = false;
  sharing.querySelector("form").dispatchEvent({ type: "submit" });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 2);
  assert.equal(calls[1].body.mutationId, firstMutationId);

  // New draft -> new mutationId
  const gbInput2 = sharing.querySelector("#os-guestbook-text");
  gbInput2.value = "Second note";
  gbInput2.dispatchEvent({ type: "input" });
  sharing.querySelector("form").dispatchEvent({ type: "submit" });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 3);
  assert.notEqual(calls[2].body.mutationId, firstMutationId);

  ctrl.destroy();
});

test("preserves unsent edits on render(state) refresh and scrubs on clear/destroy", () => {
  const dom = makeDom();
  const messages = dom.makeEl("div");
  const sharing = dom.makeEl("div");

  const ctrl = createSharing({
    client: { async request() { return {}; } },
    messages,
    sharing,
  });

  ctrl.render(baseState());
  const msgInput = messages.querySelector("#os-message-input");
  msgInput.value = "Unsent draft message";
  msgInput.dispatchEvent({ type: "input" });

  const postTitle = sharing.querySelector("#os-post-title");
  postTitle.value = "Unsent post title";
  postTitle.dispatchEvent({ type: "input" });

  // State refresh happens
  ctrl.render(
    baseState([
      { id: "m-9", kind: "message", from: "bob", to: "alice", text: "New incoming", createdAt: 999 },
    ]),
  );

  assert.equal(messages.querySelector("#os-message-input").value, "Unsent draft message");
  assert.equal(sharing.querySelector("#os-post-title").value, "Unsent post title");
  assert.ok(messages.textContent.includes("New incoming"));

  // clear() scrubs DOM and drafts
  ctrl.clear();
  assert.equal(messages.children.length, 0);
  assert.equal(sharing.children.length, 0);

  ctrl.render(baseState());
  assert.equal(messages.querySelector("#os-message-input").value, "");
  assert.equal(sharing.querySelector("#os-post-title").value, "");

  ctrl.destroy();
  ctrl.render(baseState());
  assert.equal(messages.children.length, 0);
});

test("reencodePhotoViaCanvas strips metadata into a JPEG data URL", async () => {
  makeDom();
  let closed = false;
  globalThis.createImageBitmap = async () => ({
    width: 2048,
    height: 1024,
    close() {
      closed = true;
    },
  });

  const result = await reencodePhotoViaCanvas({ name: "gps-photo.jpg" });
  assert.equal(closed, true);
  assert.equal(result.width, 1024);
  assert.equal(result.height, 512);
  assert.ok(result.dataUrl.startsWith("data:image/jpeg;base64,"));
});

test("localChoices migration never auto-sends, never touches journal, and requires individual preview + confirmation", async () => {
  const dom = makeDom();
  const messages = dom.makeEl("div");
  const sharing = dom.makeEl("div");
  const calls = [];

  await save("forum", [{ id: "f1", title: "Local Thread", body: "Hello local", createdAt: 1700000000000 }]);
  await save("journal-vault", {
    salt: btoa("s"),
    check: { iv: btoa("ci"), data: btoa("cd") },
    pages: { iv: btoa("pi"), data: btoa("pd") },
  });
  accessedKeys.length = 0;

  const ctrl = createSharing({
    client: {
      async request(action, body) {
        calls.push({ action, body });
        return { item: { id: "p-1", ...body, from: "alice", createdAt: 3000 } };
      },
    },
    messages,
    sharing,
    refresh: async () => {},
    notify: () => {},
  });

  ctrl.render(baseState());
  sharing.querySelector("#os-tab-migrate").click();

  // Nothing loaded or sent automatically
  assert.equal(calls.length, 0);

  // Load local choices
  const loadBtn = sharing.querySelectorAll("button").find((b) => b.textContent.includes("Load Local Choices"));
  loadBtn.click();
  await new Promise((r) => setTimeout(r, 15));

  // Verify journal-vault was never accessed
  assert.equal(
    accessedKeys.some((k) => k.key.includes("journal")),
    false,
  );
  assert.equal(calls.length, 0);

  // Select individual item to preview
  const previewBtn = sharing.querySelectorAll("button").find((b) => b.textContent.includes("Local Thread"));
  previewBtn.click();

  const confirmBtnBefore = sharing
    .querySelectorAll("button")
    .find((b) => b.textContent.includes("Confirm & Share Item"));
  assert.equal(confirmBtnBefore.disabled, true);

  // Check confirmation box
  const checkbox = sharing.querySelector("#os-migrate-confirm");
  checkbox.checked = true;
  checkbox.dispatchEvent({ type: "change" });

  const confirmBtnAfter = sharing
    .querySelectorAll("button")
    .find((b) => b.textContent.includes("Confirm & Share Item"));
  assert.equal(confirmBtnAfter.disabled, false);

  confirmBtnAfter.click();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.kind, "post");
  assert.equal(calls[0].body.title, "Local Thread");
  assert.equal(calls[0].body.text, "Hello local");
  assert.equal(calls[0].body.to, "bob");

  ctrl.destroy();
});

test("delete/revoke control sends op:remove for own items", async () => {
  const dom = makeDom();
  const messages = dom.makeEl("div");
  const sharing = dom.makeEl("div");
  const calls = [];

  const ctrl = createSharing({
    client: {
      async request(action, body) {
        calls.push({ action, body });
        return { removed: true, id: body.id };
      },
    },
    messages,
    sharing,
    refresh: async () => {},
    notify: () => {},
  });

  ctrl.render(
    baseState([
      { id: "msg-own", kind: "message", from: "alice", to: "bob", text: "Oops", createdAt: 100 },
      { id: "msg-peer", kind: "message", from: "bob", to: "alice", text: "Hi", createdAt: 200 },
    ]),
  );

  const revokeBtns = messages.querySelectorAll("button").filter((b) => b.textContent === "Revoke");
  assert.equal(revokeBtns.length, 1);
  revokeBtns[0].click();

  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, { op: "remove", id: "msg-own" });

  ctrl.destroy();
});

function currentMonthDay(day) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

test("shared monthly calendar supports prev/next/today, date pick, agenda modes, and zero innerHTML", () => {
  const dom = makeDom();
  const messages = dom.makeEl("div");
  const sharing = dom.makeEl("div");
  const day20 = currentMonthDay(20);
  const day25 = currentMonthDay(25);

  const ctrl = createSharing({
    client: { async request() { return {}; } },
    messages,
    sharing,
  });

  ctrl.render(
    baseState([
      {
        id: "ev-1",
        kind: "event",
        from: "bob",
        to: "alice",
        title: "Winter Meetup",
        date: `${day20}T12:00:00`,
        text: "Bring snacks",
      },
      {
        id: "ev-2",
        kind: "event",
        from: "alice",
        to: "carol",
        title: "Holiday Jam",
        date: `${day25}T12:00:00`,
      },
    ]),
  );

  sharing.querySelector("#os-tab-events").click();
  assert.equal(dom.getInnerHtmlWrites(), 0);

  const dayButtons = sharing.querySelectorAll(".os-cal-day");
  assert.equal(dayButtons.length, 42);

  const initialMonth = sharing.querySelector("#os-cal-month-label").textContent;
  sharing.querySelector("#os-cal-prev").click();
  const prevMonth = sharing.querySelector("#os-cal-month-label").textContent;
  assert.notEqual(prevMonth, initialMonth);

  sharing.querySelector("#os-cal-next").click();
  assert.equal(sharing.querySelector("#os-cal-month-label").textContent, initialMonth);

  // Pick day20 -> filters agenda to that day
  const dec20Btn = sharing.querySelector(`[data-draft-key="cal-day-${day20}"]`);
  assert.ok(dec20Btn);
  dec20Btn.click();

  const dayCards = sharing.querySelectorAll(".os-event-card");
  assert.equal(dayCards.length, 1);
  assert.ok(dayCards[0].textContent.includes("Winter Meetup"));

  // Switch back to All mode -> shows both events
  sharing.querySelector("#os-cal-mode-all").click();
  assert.equal(sharing.querySelectorAll(".os-event-card").length, 2);

  // Today button resets to today and day mode
  sharing.querySelector("#os-cal-today").click();
  assert.equal(sharing.querySelector("#os-cal-mode-day").getAttribute("aria-pressed"), "true");

  ctrl.destroy();
});

test("calendar grid supports accessible keyboard navigation", () => {
  const dom = makeDom();
  const messages = dom.makeEl("div");
  const sharing = dom.makeEl("div");
  const day20 = currentMonthDay(20);
  const day21 = currentMonthDay(21);
  const day28 = currentMonthDay(28);

  const ctrl = createSharing({
    client: { async request() { return {}; } },
    messages,
    sharing,
  });

  ctrl.render(baseState());
  sharing.querySelector("#os-tab-events").click();

  const btn20 = sharing.querySelector(`[data-draft-key="cal-day-${day20}"]`);
  btn20.focus();

  btn20.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(globalThis.document.activeElement.dataset.date, day21);

  globalThis.document.activeElement.dispatchEvent({ type: "keydown", key: "ArrowDown" });
  assert.equal(globalThis.document.activeElement.dataset.date, day28);

  globalThis.document.activeElement.dispatchEvent({ type: "keydown", key: "Enter" });
  const btn28 = sharing.querySelector(`[data-draft-key="cal-day-${day28}"]`);
  assert.equal(btn28.getAttribute("aria-pressed"), "true");

  ctrl.destroy();
});

test("friend RSVP UI sends op:rsvp and retains authorized removal", async () => {
  const dom = makeDom();
  const messages = dom.makeEl("div");
  const sharing = dom.makeEl("div");
  const calls = [];
  let refreshes = 0;
  const day20 = currentMonthDay(20);
  const day21 = currentMonthDay(21);

  const ctrl = createSharing({
    client: {
      async request(action, body) {
        calls.push({ action, body });
        return { ok: true };
      },
    },
    messages,
    sharing,
    refresh: async () => {
      refreshes += 1;
    },
    notify: () => {},
  });

  ctrl.render(
    baseState([
      {
        id: "ev-in",
        kind: "event",
        from: "bob",
        to: "alice",
        title: "Game Night",
        date: `${day20}T12:00:00`,
        rsvp: "maybe",
      },
      {
        id: "ev-out",
        kind: "event",
        from: "alice",
        to: "bob",
        title: "Study Jam",
        date: `${day21}T12:00:00`,
        rsvp: "going",
      },
    ]),
  );

  sharing.querySelector("#os-tab-events").click();

  const maybeBtn = sharing.querySelector('[data-draft-key="rsvp-ev-in-maybe"]');
  assert.equal(maybeBtn.getAttribute("aria-pressed"), "true");

  const goingBtn = sharing.querySelector('[data-draft-key="rsvp-ev-in-going"]');
  goingBtn.click();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, "social");
  assert.deepEqual(calls[0].body, { op: "rsvp", id: "ev-in", response: "going" });
  assert.equal(refreshes, 1);

  // Authorized removal only on own event
  const revokeBtns = sharing.querySelectorAll("button").filter((b) => b.textContent === "Revoke Invite");
  assert.equal(revokeBtns.length, 1);
  revokeBtns[0].click();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body, { op: "remove", id: "ev-out" });

  ctrl.destroy();
});

test("calendar preserves event draft, selected date, and focus on refresh and scrubs on clear", () => {
  const dom = makeDom();
  const messages = dom.makeEl("div");
  const sharing = dom.makeEl("div");
  const day22 = currentMonthDay(22);

  const ctrl = createSharing({
    client: { async request() { return {}; } },
    messages,
    sharing,
  });

  ctrl.render(baseState());
  sharing.querySelector("#os-tab-events").click();

  sharing.querySelector(`[data-draft-key="cal-day-${day22}"]`).click();
  const titleInput = sharing.querySelector("#os-event-title");
  titleInput.value = "Draft Picnic";
  titleInput.dispatchEvent({ type: "input" });
  titleInput.focus();

  // Refresh state
  ctrl.render(
    baseState([
      {
        id: "ev-new",
        kind: "event",
        from: "bob",
        to: "alice",
        title: "New Invite",
        date: `${day22}T12:00:00`,
      },
    ]),
  );

  assert.equal(sharing.querySelector("#os-event-title").value, "Draft Picnic");
  assert.equal(globalThis.document.activeElement, sharing.querySelector("#os-event-title"));
  assert.equal(
    sharing.querySelector(`[data-draft-key="cal-day-${day22}"]`).getAttribute("aria-pressed"),
    "true",
  );

  // Scrub on clear
  ctrl.clear();
  ctrl.render(baseState());
  sharing.querySelector("#os-tab-events").click();
  assert.equal(sharing.querySelector("#os-event-title").value, "");
  assert.equal(sharing.querySelector("#os-cal-mode-all").getAttribute("aria-pressed"), "true");

  ctrl.destroy();
});
