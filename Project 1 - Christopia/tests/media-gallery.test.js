import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mount } from "../apps/media/gallery.js";

const TINY_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP///wD/wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/aAAgBAQABPxA=";

function makeDomEnv() {
  class FakeElement {
    constructor(tagName) {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.dataset = {};
      this.style = "";
      this.className = "";
      this.id = "";
      this.type = "";
      this.value = "";
      this.checked = false;
      this.disabled = false;
      this.selected = false;
      this.required = false;
      this.tabIndex = 0;
      this.src = "";
      this.alt = "";
      this.role = "";
      this.htmlFor = "";
      this._textContent = "";
      this.files = [];
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
    }

    set textContent(val) {
      this._textContent = String(val ?? "");
      this.children = [];
    }

    setAttribute(name, val) {
      const str = String(val);
      this.attributes.set(name, str);
      if (name === "id") this.id = str;
      else if (name === "class") this.className = str;
      else if (name === "role") this.role = str;
    }

    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }

    addEventListener(type, fn) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }

    async dispatch(type, event = {}) {
      const evt = {
        type,
        target: this,
        currentTarget: this,
        preventDefault() {},
        stopPropagation() {},
        ...event,
      };
      for (const fn of this.listeners.get(type) ?? []) {
        await fn(evt);
      }
    }

    append(...nodes) {
      for (const n of nodes) {
        if (n === null || n === undefined || n === false) continue;
        if (typeof n === "string") {
          this._textContent += n;
        } else {
          n.parentNode = this;
          this.children.push(n);
        }
      }
    }

    replaceChildren(...nodes) {
      this.children = [];
      this._textContent = "";
      this.append(...nodes);
    }

    getBoundingClientRect() {
      return { left: 0, top: 0, width: 200, height: 100 };
    }

    closest(selector) {
      if (selector.startsWith(".") && this.className.split(/\s+/).includes(selector.slice(1))) {
        return this;
      }
      return this.parentNode ? this.parentNode.closest?.(selector) ?? null : null;
    }

    focus() {}

    findAll(pred, out = []) {
      if (pred(this)) out.push(this);
      for (const c of this.children) {
        if (c instanceof FakeElement) c.findAll(pred, out);
      }
      return out;
    }

    find(pred) {
      return this.findAll(pred)[0] ?? null;
    }

    querySelector(selector) {
      if (selector.startsWith("#")) {
        const id = selector.slice(1);
        return this.find((n) => n.id === id);
      }
      if (selector.startsWith(".")) {
        const cls = selector.slice(1);
        return this.find((n) => n.className.split(/\s+/).includes(cls));
      }
      return null;
    }
  }

  return {
    root: new FakeElement("div"),
    document: {
      createElement: (tag) => new FakeElement(tag),
      createElementNS: (_ns, tag) => new FakeElement(tag),
    },
  };
}

function makeFakeIndexedDB(initialPhotos = []) {
  const storeData = new Map(initialPhotos.map((p) => [p.id, structuredClone(p)]));

  const db = {
    closed: false,
    objectStoreNames: { contains: (name) => name === "photos" },
    close() {
      this.closed = true;
    },
    transaction(_name, mode) {
      const tx = {
        mode,
        oncomplete: null,
        onabort: null,
        onerror: null,
        abort() {
          queueMicrotask(() => this.onabort?.());
        },
        objectStore() {
          return {
            getAll() {
              const req = { result: null, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                req.result = Array.from(storeData.values()).map((v) => structuredClone(v));
                req.onsuccess?.();
                queueMicrotask(() => tx.oncomplete?.());
              });
              return req;
            },
            get(id) {
              const req = { result: null, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                req.result = storeData.has(id) ? structuredClone(storeData.get(id)) : undefined;
                req.onsuccess?.();
                if (mode === "readonly") queueMicrotask(() => tx.oncomplete?.());
              });
              return req;
            },
            add(val) {
              const req = { result: val.id, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                storeData.set(val.id, structuredClone(val));
                req.onsuccess?.();
                queueMicrotask(() => tx.oncomplete?.());
              });
              return req;
            },
            put(val) {
              const req = { result: val.id, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                storeData.set(val.id, structuredClone(val));
                req.onsuccess?.();
                queueMicrotask(() => tx.oncomplete?.());
              });
              return req;
            },
            delete(id) {
              const req = { result: undefined, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                storeData.delete(id);
                req.onsuccess?.();
                queueMicrotask(() => tx.oncomplete?.());
              });
              return req;
            },
          };
        },
      };
      return tx;
    },
  };

  return {
    open() {
      const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
  };
}

function flushMicrotasks() {
  return new Promise((resolve) => setTimeout(resolve, 10));
}

let prevDocument;
let prevIndexedDB;

beforeEach(() => {
  prevDocument = globalThis.document;
  prevIndexedDB = globalThis.indexedDB;
});

afterEach(() => {
  globalThis.document = prevDocument;
  globalThis.indexedDB = prevIndexedDB;
});

test("mount renders tabs, loads local photos, filters albums, pins on map, and displays museum", async () => {
  const dom = makeDomEnv();
  globalThis.document = dom.document;
  globalThis.indexedDB = makeFakeIndexedDB([
    {
      id: "p1",
      title: "Kyoto Gate",
      album: "Japan",
      place: "Kyoto",
      x: 0.82,
      y: 0.36,
      featured: true,
      src: TINY_JPEG,
    },
    {
      id: "p2",
      title: "Lake Cabin",
      album: "Wisconsin",
      place: "Menomonie",
      x: null,
      y: null,
      featured: false,
      src: TINY_JPEG,
    },
  ]);

  const notifications = [];
  const handle = mount({
    root: dom.root,
    notify: (msg) => notifications.push(msg),
  });

  await flushMicrotasks();

  // Verify 4 tabs exist
  const tabs = dom.root.findAll((n) => n.role === "tab");
  assert.equal(tabs.length, 4);

  // Verify both local photos are rendered
  assert.equal(dom.root.findAll((n) => n.className.split(/\s+/).includes("mg-card")).length, 2);

  // Filter by album "Japan"
  const filterSelect = dom.root.querySelector("#mg-album-filter");
  filterSelect.value = "Japan";
  await filterSelect.dispatch("change");
  assert.equal(dom.root.findAll((n) => n.className.split(/\s+/).includes("mg-card")).length, 1);

  // Switch to Travel Map tab and verify manual pin button
  await dom.root.querySelector("#mg-tab-map").dispatch("click");
  const pins = dom.root.findAll((n) => n.className.includes("mg-pin"));
  assert.equal(pins.length, 1);
  assert.ok(pins[0].getAttribute("aria-label").includes("Kyoto Gate"));

  // Switch to Museum tab and verify only featured photo appears
  await dom.root.querySelector("#mg-tab-museum").dispatch("click");
  const exhibits = dom.root.findAll((n) => n.className.includes("mg-exhibit"));
  assert.equal(exhibits.length, 1);
  assert.ok(exhibits[0].textContent.includes("Kyoto Gate"));

  handle.destroy();
  assert.equal(dom.root.children.length, 0);
});

test("friend sharing requires preview/confirm before upload, revokes, clears on suspend/error, and cancels stale responses", async () => {
  const dom = makeDomEnv();
  globalThis.document = dom.document;
  globalThis.indexedDB = makeFakeIndexedDB([
    {
      id: "p1",
      title: "Observatory",
      album: "Campus",
      place: "Stout",
      x: null,
      y: null,
      featured: false,
      src: TINY_JPEG,
    },
  ]);

  const calls = [];
  let signedIn = false;
  let resolveDelayedState = null;
  let sharesList = [
    {
      id: "remote-in-1",
      kind: "photo",
      from: "bob",
      to: "alice",
      createdAt: 100,
      image: TINY_JPEG,
      title: "From Bob",
    },
    {
      id: "remote-out-1",
      kind: "photo",
      from: "alice",
      to: "bob",
      createdAt: 200,
      image: TINY_JPEG,
      title: "To Bob",
    },
  ];

  const fakeClient = {
    connect(url) {
      calls.push(["connect", url]);
      return url;
    },
    disconnect() {
      calls.push(["disconnect"]);
      signedIn = false;
    },
    isSignedIn() {
      return signedIn;
    },
    async request(action, body) {
      calls.push(["request", action, body]);
      if (action === "login") {
        signedIn = true;
        return { token: "mem-token" };
      }
      if (action === "logout") {
        signedIn = false;
        return { ok: true };
      }
      if (action === "state") {
        if (resolveDelayedState === "DEFER") {
          return new Promise((resolve) => {
            resolveDelayedState = () =>
              resolve({
                user: { username: "alice" },
                friends: [{ username: "bob", displayName: "Bob" }],
                content: { items: sharesList },
              });
          });
        }
        return {
          user: { username: "alice" },
          friends: [{ username: "bob", displayName: "Bob" }],
          content: { items: sharesList },
        };
      }
      if (action === "social" && body.op === "create") {
        const created = {
          id: "remote-out-2",
          kind: "photo",
          from: "alice",
          to: body.to,
          createdAt: 300,
          image: body.image,
          title: body.title,
        };
        sharesList = [...sharesList, created];
        return { item: created };
      }
      if (action === "social" && body.op === "remove") {
        sharesList = sharesList.filter((s) => s.id !== body.id);
        return { ok: true };
      }
      throw new Error(`Unexpected action: ${action}`);
    },
  };

  const handle = mount({
    root: dom.root,
    clientFactory: () => fakeClient,
  });
  await flushMicrotasks();

  // Go to Friend Share tab
  await dom.root.querySelector("#mg-tab-share").dispatch("click");

  // Sign in
  dom.root.querySelector("#mg-share-user").value = "alice";
  dom.root.querySelector("#mg-share-pass").value = "secret";
  await dom.root.find((n) => n.tagName === "FORM").dispatch("submit");
  await flushMicrotasks();

  const errNode = dom.root.querySelector(".mg-error");
  assert.equal(errNode, null, `Unexpected error: ${errNode?.textContent}`);
  assert.equal(dom.root.findAll((n) => n.className.split(/\s+/).includes("mg-share-item")).length, 2);

  // Pick photo and friend, click Preview Share -> NO social create call yet
  const photoSel = dom.root.querySelector("#mg-share-photo-select");
  photoSel.value = "p1";
  await photoSel.dispatch("change");
  const friendSel = dom.root.querySelector("#mg-share-friend-select");
  friendSel.value = "bob";
  await friendSel.dispatch("change");

  const previewBtn = dom.root.find((n) => n.tagName === "BUTTON" && n.textContent === "Preview Share");
  await previewBtn.dispatch("click");

  assert.equal(
    calls.filter(([t, a, b]) => t === "request" && a === "social" && b?.op === "create").length,
    0,
  );
  assert.ok(dom.root.querySelector(".mg-preview-box"));

  // Confirm & Send Share -> now social create is called
  const confirmBtn = dom.root.find((n) => n.tagName === "BUTTON" && n.textContent === "Confirm & Send Share");
  await confirmBtn.dispatch("click");
  await flushMicrotasks();

  assert.equal(
    calls.filter(([t, a, b]) => t === "request" && a === "social" && b?.op === "create").length,
    1,
  );
  assert.equal(dom.root.findAll((n) => n.className.includes("mg-share-item")).length, 3);

  // Revoke an outgoing share
  const revokeBtns = dom.root.findAll((n) => n.tagName === "BUTTON" && n.textContent === "Revoke");
  assert.equal(revokeBtns.length, 2);
  await revokeBtns[0].dispatch("click");
  await flushMicrotasks();
  assert.equal(dom.root.findAll((n) => n.className.split(/\s+/).includes("mg-share-item")).length, 2);

  // Trigger a deferred state refresh, then suspend before it resolves -> stale response must be ignored
  resolveDelayedState = "DEFER";
  const refreshBtn = dom.root.find((n) => n.tagName === "BUTTON" && n.textContent === "Refresh Shares");
  const refreshPromise = refreshBtn.dispatch("click");
  handle.suspend();
  assert.equal(dom.root.findAll((n) => n.className.includes("mg-share-item")).length, 0);

  resolveDelayedState();
  await refreshPromise;
  await flushMicrotasks();
  // Still 0 because suspended and stale response was cancelled
  assert.equal(dom.root.findAll((n) => n.className.includes("mg-share-item")).length, 0);

  // Resume revalidates
  resolveDelayedState = null;
  handle.resume();
  await flushMicrotasks();
  assert.equal(dom.root.findAll((n) => n.className.split(/\s+/).includes("mg-share-item")).length, 2);

  handle.destroy();
  assert.ok(calls.some(([t]) => t === "disconnect"));
});
