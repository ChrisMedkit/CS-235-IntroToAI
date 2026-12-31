import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { MEDIA_TABS, createMediaShell } from "../apps/media/shell.js";
import { getBundleCoverage } from "../scripts/build-bundles.mjs";

const site = new URL("../", import.meta.url);

function createMockElement(tagName, doc) {
  const listeners = new Map();
  const attrs = new Map();
  const classSet = new Set();

  const el = {
    tagName: tagName.toUpperCase(),
    children: [],
    parentNode: null,
    dataset: {},
    style: {},
    hidden: false,
    tabIndex: 0,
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
      for (const cls of String(v ?? "").split(/\s+/).filter(Boolean)) classSet.add(cls);
    },
    setAttribute(name, value) {
      attrs.set(name, String(value));
      if (name.startsWith("data-")) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        el.dataset[key] = String(value);
      }
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    hasChildNodes() {
      return el.children.length > 0;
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
    replaceChildren(...nodes) {
      el.children.length = 0;
      el.textContent = "";
      el.append(...nodes);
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
      event.preventDefault = event.preventDefault ?? (() => { event.defaultPrevented = true; });
      for (const fn of listeners.get(event.type) ?? []) {
        fn(event);
      }
    },
    focus() {
      doc.activeElement = el;
    },
    querySelector(selector) {
      function matches(node) {
        if (selector.startsWith("#")) return node.id === selector.slice(1);
        const attrMatch = /^\[([^=\]]+)="([^"]+)"\]$/.exec(selector);
        if (attrMatch) {
          return node.getAttribute(attrMatch[1]) === attrMatch[2];
        }
        return false;
      }
      function search(node) {
        for (const child of node.children) {
          if (matches(child)) return child;
          const found = search(child);
          if (found) return found;
        }
        return null;
      }
      return search(el);
    },
  };
  return el;
}

function createMockEnv({ reducedMotion = false } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const mqListeners = new Set();

  const doc = {
    hidden: false,
    activeElement: null,
    documentElement: null,
    createElement(tag) {
      return createMockElement(tag, doc);
    },
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
      opts?.signal?.addEventListener?.("abort", () => docListeners.get(type)?.delete(fn));
    },
    dispatchEvent(event) {
      for (const fn of docListeners.get(event.type) ?? []) fn(event);
    },
  };
  doc.documentElement = createMockElement("html", doc);

  const motionQuery = {
    matches: reducedMotion,
    addEventListener(type, fn, opts) {
      if (type === "change") {
        mqListeners.add(fn);
        opts?.signal?.addEventListener?.("abort", () => mqListeners.delete(fn));
      }
    },
  };

  const win = {
    matchMedia(query) {
      if (query === "(prefers-reduced-motion: reduce)") return motionQuery;
      return { matches: false, addEventListener() {} };
    },
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
      opts?.signal?.addEventListener?.("abort", () => winListeners.get(type)?.delete(fn));
    },
    dispatchEvent(event) {
      for (const fn of winListeners.get(event.type) ?? []) fn(event);
    },
    setReducedMotion(val) {
      motionQuery.matches = Boolean(val);
      for (const fn of mqListeners) fn({ matches: motionQuery.matches });
    },
  };

  const root = doc.createElement("section");
  root.id = "media-shell";

  const tablist = doc.createElement("div");
  tablist.setAttribute("role", "tablist");

  const tabs = {};
  const panels = {};
  for (const tab of MEDIA_TABS) {
    const btn = doc.createElement("button");
    btn.id = `media-tab-${tab.id}`;
    btn.setAttribute("role", "tab");
    btn.setAttribute("data-tab", tab.id);
    btn.setAttribute("aria-selected", tab.id === "music" ? "true" : "false");
    btn.tabIndex = tab.id === "music" ? 0 : -1;
    btn.textContent = tab.label;
    tablist.append(btn);
    tabs[tab.id] = btn;

    const panel = doc.createElement("div");
    panel.id = `media-panel-${tab.id}`;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("data-panel", tab.id);
    panel.hidden = tab.id !== "music";
    panels[tab.id] = panel;
  }

  const motionToggle = doc.createElement("button");
  motionToggle.id = "media-motion-toggle";
  const notifyEl = doc.createElement("div");
  notifyEl.id = "media-notify";
  notifyEl.hidden = true;
  const statusTab = doc.createElement("p");
  statusTab.id = "media-status-tab";
  const statusState = doc.createElement("p");
  statusState.id = "media-status-state";
  const statusMsg = doc.createElement("p");
  statusMsg.id = "media-status-message";

  root.append(
    tablist,
    motionToggle,
    notifyEl,
    panels.music,
    panels.tv,
    panels.gallery,
    statusTab,
    statusState,
    statusMsg,
  );

  return {
    doc,
    win,
    root,
    tablist,
    tabs,
    panels,
    motionToggle,
    notifyEl,
    statusTab,
    statusState,
    statusMsg,
  };
}

test("media.html follows assistant.html structure, loads tab CSS, and defines accessible tabs & panels", () => {
  const html = readFileSync(new URL("media.html", site), "utf8");
  const pageMeta = getBundleCoverage().pages["media.html"];
  assert.ok(pageMeta, "media.html missing from bundle coverage");
  assert.equal(pageMeta.embedded, true);
  assert.ok(pageMeta.styleSources.includes("shared/styles/embedded.css"));
  assert.ok(pageMeta.styleSources.includes("apps/media/media.css"));
  assert.ok(pageMeta.styleSources.includes("apps/media/media-music.css"));

  assert.ok(html.includes('<link rel="modulepreload" href="bundles/chunks/media-music.js" />'));
  assert.ok(
    html.includes('<link rel="stylesheet" href="bundles/styles/media.css" data-bundle-includes="media-music.css" />'),
  );
  assert.ok(html.includes('<script type="module" src="bundles/pages/media.js"></script>'));
  assert.ok(html.includes('role="tablist"'));
  for (const id of ["music", "tv", "gallery"]) {
    assert.ok(html.includes(`id="media-tab-${id}"`));
    assert.ok(html.includes(`id="media-panel-${id}"`));
  }

  const shellSrc = readFileSync(new URL("apps/media/shell.js", site), "utf8");
  for (const lazyCss of ["media-tv.css", "media-gallery.css"]) {
    assert.ok(shellSrc.includes(lazyCss), `apps/media/shell.js should lazy-load ${lazyCss}`);
    assert.ok(existsSync(new URL(`apps/media/${lazyCss}`, site)), `missing apps/media/${lazyCss}`);
  }
});

test("media shell lazily imports tabs on activation, switches dedicated panels, and supports keyboard nav", async () => {
  const env = createMockEnv();
  const calls = [];
  const makeMod = (id) => ({
    mount({ root, notify }) {
      calls.push(["mount", id, root.id]);
      notify(`${id} mounted`);
      return {
        suspend() {
          calls.push(["suspend", id]);
        },
        resume() {
          calls.push(["resume", id]);
        },
        destroy() {
          calls.push(["destroy", id]);
        },
      };
    },
  });

  const imported = [];
  const shell = createMediaShell({
    root: env.root,
    doc: env.doc,
    win: env.win,
    loaders: {
      music: async () => {
        imported.push("music");
        return makeMod("music");
      },
      tv: async () => {
        imported.push("tv");
        return makeMod("tv");
      },
      gallery: async () => {
        imported.push("gallery");
        return makeMod("gallery");
      },
    },
  });

  await shell.ready;
  assert.deepEqual(imported, ["music"], "only active tab is lazily imported initially");
  assert.deepEqual(calls, [["mount", "music", "media-panel-music"]]);
  assert.equal(env.notifyEl.textContent, "music mounted");
  assert.equal(env.panels.music.hidden, false);
  assert.equal(env.panels.tv.hidden, true);

  // Switch to Retro TV via keyboard ArrowRight
  env.tablist.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(shell.activeTab, "tv");
  assert.equal(env.doc.activeElement, env.tabs.tv);
  assert.deepEqual(imported, ["music", "tv"]);
  assert.equal(env.panels.music.hidden, true);
  assert.equal(env.panels.tv.hidden, false);
  assert.equal(env.tabs.music.getAttribute("aria-selected"), "false");
  assert.equal(env.tabs.tv.getAttribute("aria-selected"), "true");
  assert.ok(calls.some((c) => c[0] === "suspend" && c[1] === "music"));
  assert.ok(calls.some((c) => c[0] === "mount" && c[1] === "tv" && c[2] === "media-panel-tv"));

  // Switch back to Music -> resumes instead of re-importing
  await shell.selectTab("music");
  assert.deepEqual(imported, ["music", "tv"]);
  assert.ok(calls.some((c) => c[0] === "suspend" && c[1] === "tv"));
  assert.ok(calls.some((c) => c[0] === "resume" && c[1] === "music"));

  // End key jumps to Gallery
  env.tablist.dispatchEvent({ type: "keydown", key: "End" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(shell.activeTab, "gallery");
  assert.deepEqual(imported, ["music", "tv", "gallery"]);
});

test("media shell pauses on minimize/pagehide/visibilitychange and destroys all mounted tabs on close", async () => {
  const env = createMockEnv();
  const events = [];
  const makeMod = (id) => ({
    mount: async () => ({
      suspend: () => events.push(["suspend", id]),
      resume: () => events.push(["resume", id]),
      destroy: () => events.push(["destroy", id]),
    }),
  });

  const shell = createMediaShell({
    root: env.root,
    doc: env.doc,
    win: env.win,
    loaders: {
      music: async () => makeMod("music"),
      tv: async () => makeMod("tv"),
      gallery: async () => makeMod("gallery"),
    },
  });

  await shell.ready;
  await shell.selectTab("tv");

  // Minimize via service-windows hook
  await env.win.christopiaSuspend();
  assert.equal(shell.suspended, true);
  assert.equal(env.statusState.textContent, "Paused");

  // visibilitychange back to visible while still minimized must NOT resume
  env.doc.hidden = true;
  env.doc.dispatchEvent({ type: "visibilitychange" });
  env.doc.hidden = false;
  env.doc.dispatchEvent({ type: "visibilitychange" });
  assert.equal(shell.suspended, true);

  // Restore via service-windows hook
  await env.win.christopiaResume();
  assert.equal(shell.suspended, false);
  assert.ok(events.some((e) => e[0] === "resume" && e[1] === "tv"));

  // pagehide suspends
  env.win.dispatchEvent({ type: "pagehide" });
  assert.equal(shell.suspended, true);

  // christopiaClose destroys all mounted tabs and returns true
  const closed = await env.win.christopiaClose();
  assert.equal(closed, true);
  assert.equal(shell.destroyed, true);
  assert.ok(events.some((e) => e[0] === "destroy" && e[1] === "music"));
  assert.ok(events.some((e) => e[0] === "destroy" && e[1] === "tv"));
});

test("media shell cleans up stale async mounts on close and suspends backgrounded async mounts", async () => {
  const env = createMockEnv();
  let resolveMusicMount;
  let resolveTvImport;
  const staleEvents = [];

  const shell = createMediaShell({
    root: env.root,
    doc: env.doc,
    win: env.win,
    loaders: {
      music: async () => ({
        mount() {
          return new Promise((resolve) => {
            resolveMusicMount = () =>
              resolve({
                suspend: () => staleEvents.push("music-suspend"),
                resume: () => staleEvents.push("music-resume"),
                destroy: () => staleEvents.push("music-destroy"),
              });
          });
        },
      }),
      tv: () =>
        new Promise((resolve) => {
          resolveTvImport = () =>
            resolve({
              mount() {
                staleEvents.push("tv-should-not-mount");
                return {};
              },
            });
        }),
      gallery: async () => ({
        mount: () => ({
          suspend: () => staleEvents.push("gallery-suspend"),
          resume: () => staleEvents.push("gallery-resume"),
          destroy: () => staleEvents.push("gallery-destroy"),
        }),
      }),
    },
  });

  // Switch to gallery while music mount is still pending
  await shell.selectTab("gallery");
  resolveMusicMount();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(
    staleEvents.includes("music-suspend"),
    "music mount resolving after tab switch is immediately suspended",
  );

  // Start loading tv, then close window before tv import resolves
  const tvPromise = shell.selectTab("tv");
  await env.win.christopiaClose();
  resolveTvImport();
  await tvPromise;

  assert.ok(!staleEvents.includes("tv-should-not-mount"), "aborted import does not mount");
  assert.ok(staleEvents.includes("music-destroy"));
  assert.ok(staleEvents.includes("gallery-destroy"));
});

test("media shell cleans up async mount that resolves after destroy()", async () => {
  const env = createMockEnv();
  let resolveMount;
  let destroyedLate = false;

  const shell = createMediaShell({
    root: env.root,
    doc: env.doc,
    win: env.win,
    loaders: {
      music: async () => ({
        mount() {
          return new Promise((resolve) => {
            resolveMount = () =>
              resolve({
                destroy() {
                  destroyedLate = true;
                },
              });
          });
        },
      }),
      tv: async () => ({ mount: () => ({}) }),
      gallery: async () => ({ mount: () => ({}) }),
    },
  });

  await Promise.resolve();
  await shell.destroy();
  resolveMount();
  await shell.ready;
  assert.equal(destroyedLate, true, "stale async mount is destroyed immediately after close");
});

test("media shell tracks reduced motion preference and manual toggle", async () => {
  const env = createMockEnv({ reducedMotion: true });
  const shell = createMediaShell({
    root: env.root,
    doc: env.doc,
    win: env.win,
    loaders: {
      music: async () => ({ mount: () => ({}) }),
      tv: async () => ({ mount: () => ({}) }),
      gallery: async () => ({ mount: () => ({}) }),
    },
  });
  await shell.ready;

  assert.equal(shell.isReducedMotion(), true);
  assert.equal(env.root.dataset.reducedMotion, "true");
  assert.equal(env.motionToggle.getAttribute("aria-pressed"), "true");

  env.motionToggle.dispatchEvent({ type: "click" });
  assert.equal(shell.isReducedMotion(), false);
  assert.equal(env.root.dataset.reducedMotion, "false");
  assert.equal(env.motionToggle.getAttribute("aria-pressed"), "false");
});

test("media shell propagates initial motion state, toggle clicks, and preference changes to mounted tabs", async () => {
  const env = createMockEnv({ reducedMotion: false });
  const tvMountCalls = [];
  const tvMotionUpdates = [];

  const shell = createMediaShell({
    root: env.root,
    doc: env.doc,
    win: env.win,
    loaders: {
      music: async () => ({ mount: () => ({}) }),
      tv: async () => ({
        mount({ reducedMotion, getReducedMotion }) {
          tvMountCalls.push({ reducedMotion, hasGetter: typeof getReducedMotion === "function" });
          return {
            setReducedMotion(val) {
              tvMotionUpdates.push(val);
            },
          };
        },
      }),
      gallery: async () => ({ mount: () => ({}) }),
    },
  });
  await shell.ready;

  // Toggle reduced motion ON before mounting TV tab
  env.motionToggle.dispatchEvent({ type: "click" });
  assert.equal(shell.isReducedMotion(), true);

  await shell.selectTab("tv");
  assert.deepEqual(tvMountCalls, [{ reducedMotion: true, hasGetter: true }]);
  assert.deepEqual(tvMotionUpdates, [true]);

  // Toggle reduced motion OFF while TV is mounted
  env.motionToggle.dispatchEvent({ type: "click" });
  assert.equal(shell.isReducedMotion(), false);
  assert.deepEqual(tvMotionUpdates, [true, false]);

  // OS preference change while manual override is false keeps override (false)
  env.win.setReducedMotion(true);
  assert.equal(shell.isReducedMotion(), false);
  assert.deepEqual(tvMotionUpdates, [true, false, false]);

  // Toggle back ON -> notifies mounted TV tab
  env.motionToggle.dispatchEvent({ type: "click" });
  assert.equal(shell.isReducedMotion(), true);
  assert.deepEqual(tvMotionUpdates, [true, false, false, true]);

  await shell.destroy();
});
