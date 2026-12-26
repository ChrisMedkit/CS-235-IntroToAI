import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  PREFS_KEY,
  THEMES,
  WALLPAPERS,
  defaultPreferences,
  sanitizePreferences,
  loadPreferences,
  savePreferences,
  installControls,
} from "../apps/desktop/controls.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const controlsCss = fs.readFileSync(path.join(__dirname, "..", "apps", "desktop", "controls.css"), "utf8");

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

class MockClassList {
  constructor(el) {
    this.el = el;
    this.set = new Set();
  }
  add(...names) {
    for (const n of names) if (n) this.set.add(n);
  }
  remove(...names) {
    for (const n of names) this.set.delete(n);
  }
  contains(name) {
    return this.set.has(name);
  }
  toggle(name, force) {
    if (force === undefined) {
      if (this.set.has(name)) {
        this.set.delete(name);
        return false;
      }
      this.set.add(name);
      return true;
    }
    if (force) this.set.add(name);
    else this.set.delete(name);
    return Boolean(force);
  }
}

class MockElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.style = {};
    this.listeners = new Map();
    this.classList = new MockClassList(this);
    this.id = "";
    this.hidden = false;
    this.textContent = "";
    this.value = "";
    this.checked = false;
    this.type = "";
    this.href = "";
    this.rel = "";
  }
  set className(val) {
    this._className = String(val ?? "");
    this.classList.set = new Set(this._className.split(/\s+/).filter(Boolean));
  }
  get className() {
    return [...this.classList.set].join(" ");
  }
  get firstElementChild() {
    return this.children[0] ?? null;
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  append(...nodes) {
    for (const n of nodes) {
      if (n == null) continue;
      if (typeof n === "string") {
        this.textContent += n;
        continue;
      }
      n.parentNode = this;
      this.children.push(n);
    }
  }
  prepend(...nodes) {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const n = nodes[i];
      if (!n || typeof n === "string") continue;
      n.parentNode = this;
      this.children.unshift(n);
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.textContent = "";
    this.append(...nodes);
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === "id") this.id = String(value);
  }
  getAttribute(name) {
    if (name === "id" && this.id) return this.id;
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }
  dispatchEvent(event) {
    const ev = event && typeof event === "object" ? event : { type: String(event) };
    ev.target = ev.target ?? this;
    ev.preventDefault = ev.preventDefault ?? (() => {});
    ev.stopPropagation = ev.stopPropagation ?? (() => {});
    for (const fn of this.listeners.get(ev.type) ?? []) {
      fn.call(this, ev);
    }
    return true;
  }
  click() {
    this.dispatchEvent({ type: "click" });
  }
  focus() {
    this.ownerDocument.activeElement = this;
  }
  contains(node) {
    if (node === this) return true;
    return this.children.some((c) => c.contains?.(node));
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 320, bottom: 240, width: 320, height: 240 };
  }
  closest() {
    return null;
  }
  _matchesSelector(sel) {
    if (sel.startsWith("#")) return this.id === sel.slice(1);
    if (sel.startsWith(".")) return this.classList.contains(sel.slice(1));
    if (sel === "[data-theme-choice]") return "themeChoice" in this.dataset;
    if (sel === "[data-wallpaper-choice]") return "wallpaperChoice" in this.dataset;
    const attrEq = /^\[([^=\]]+)="([^"]*)"\]$/.exec(sel);
    if (attrEq) {
      const [, attr, expected] = attrEq;
      if (attr.startsWith("data-")) {
        const camel = attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        return this.dataset[camel] === expected;
      }
      return this.getAttribute(attr) === expected;
    }
    if (sel === 'link[rel="stylesheet"]') {
      return this.tagName === "LINK" && this.rel === "stylesheet";
    }
    return this.tagName === sel.toUpperCase();
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child._matchesSelector(sel)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}

function createMockDocument() {
  const doc = {
    activeElement: null,
    listeners: new Map(),
    createElement(tag) {
      return new MockElement(tag, doc);
    },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(event) {
      const ev = event && typeof event === "object" ? event : { type: String(event) };
      ev.target = ev.target ?? this;
      ev.preventDefault = ev.preventDefault ?? (() => {});
      ev.stopPropagation = ev.stopPropagation ?? (() => {});
      for (const fn of [...(this.listeners.get(ev.type) ?? [])]) {
        fn.call(this, ev);
      }
      return true;
    },
    getElementById(id) {
      return doc.body.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
  };
  doc.documentElement = new MockElement("html", doc);
  doc.head = new MockElement("head", doc);
  doc.body = new MockElement("body", doc);
  doc.documentElement.append(doc.head, doc.body);
  return doc;
}

test("THEMES and WALLPAPERS preserve defaults and include new palettes and CSS wallpapers", () => {
  const defaults = defaultPreferences();
  assert.equal(defaults.theme, "glass-blue");
  assert.equal(defaults.wallpaper, "sky-bubbles");

  assert.ok("glass-blue" in THEMES);
  assert.ok("lavender-dusk" in THEMES);
  assert.ok("forest-moss" in THEMES);
  assert.equal(Object.keys(THEMES).length, 7);

  assert.ok("sky-bubbles" in WALLPAPERS);
  assert.ok("dusk-mountains" in WALLPAPERS);
  assert.ok("midnight-observatory" in WALLPAPERS);
  assert.ok("mint-archipelago" in WALLPAPERS);
  assert.equal(Object.keys(WALLPAPERS).length, 9);
});

test("sanitizePreferences, loadPreferences, and savePreferences handle new themes and wallpapers", () => {
  const store = createMemoryStorage();
  const saved = savePreferences(
    {
      theme: "lavender-dusk",
      wallpaper: "midnight-observatory",
      highContrast: true,
      reducedMotion: true,
      startupSequence: true,
      notificationsEnabled: false,
    },
    store,
  );
  assert.equal(saved.ok, true);

  const loaded = loadPreferences(store);
  assert.equal(loaded.theme, "lavender-dusk");
  assert.equal(loaded.wallpaper, "midnight-observatory");
  assert.equal(loaded.highContrast, true);
  assert.equal(loaded.reducedMotion, true);
  assert.equal(loaded.startupSequence, true);
  assert.equal(loaded.notificationsEnabled, false);

  const sanitized = sanitizePreferences({ theme: "nonexistent", wallpaper: "bad-wall" });
  assert.equal(sanitized.theme, "glass-blue");
  assert.equal(sanitized.wallpaper, "sky-bubbles");
});

test("controls.css defines rules for all themes, wallpapers, high contrast, and responsive phones", () => {
  for (const themeId of Object.keys(THEMES)) {
    if (themeId !== "glass-blue") {
      assert.match(controlsCss, new RegExp(`html\\[data-astra-theme="${themeId}"\\]`));
    }
    assert.match(controlsCss, new RegExp(`\\[data-theme-choice="${themeId}"\\]`));
  }
  for (const wallId of Object.keys(WALLPAPERS)) {
    if (wallId !== "sky-bubbles") {
      assert.match(controlsCss, new RegExp(`html\\[data-astra-wallpaper="${wallId}"\\]`));
    }
    assert.match(controlsCss, new RegExp(`\\[data-wallpaper-choice="${wallId}"\\]`));
  }
  assert.match(controlsCss, /html\[data-astra-contrast="high"\]/);
  assert.match(controlsCss, /@media \(max-width: 767px\)/);

  const wallNameRule = controlsCss.match(/\.astra-wallpaper-name\s*\{[^}]*\}/);
  assert.ok(wallNameRule, "Expected .astra-wallpaper-name rule in controls.css");
  assert.match(wallNameRule[0], /white-space:\s*normal/);
  assert.doesNotMatch(wallNameRule[0], /white-space:\s*nowrap/);
  assert.doesNotMatch(wallNameRule[0], /text-overflow:\s*ellipsis/);
});

test("Astra Settings synchronizes selects, theme swatches, wallpaper thumbnails, and #astra-reset-appearance", () => {
  const prevDoc = globalThis.document;
  const doc = createMockDocument();
  globalThis.document = doc;

  const storage = createMemoryStorage({
    [PREFS_KEY]: JSON.stringify({
      version: 1,
      theme: "aqua-mint",
      wallpaper: "teal-98",
      highContrast: true,
      reducedMotion: true,
      startupSequence: true,
      shutdownSequence: true,
      notificationsEnabled: false,
      disabledApps: ["matrix"],
    }),
  });

  const controller = installControls(
    { apps: () => [], active: () => null },
    {
      document: doc,
      window: {
        innerWidth: 1280,
        innerHeight: 800,
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      },
      storage,
    },
  );

  try {
    controller.openPreferences();

    const themeSelect = doc.getElementById("astra-pref-theme");
    const wallpaperSelect = doc.getElementById("astra-pref-wallpaper");
    const contrastCheck = doc.getElementById("astra-pref-contrast");
    const motionCheck = doc.getElementById("astra-pref-motion");
    const resetAppearanceBtn = doc.getElementById("astra-reset-appearance");

    assert.ok(themeSelect);
    assert.ok(wallpaperSelect);
    assert.ok(contrastCheck);
    assert.ok(motionCheck);
    assert.ok(resetAppearanceBtn);

    const themeChoices = doc.querySelectorAll("[data-theme-choice]");
    const wallpaperChoices = doc.querySelectorAll("[data-wallpaper-choice]");
    assert.equal(themeChoices.length, Object.keys(THEMES).length);
    assert.equal(wallpaperChoices.length, Object.keys(WALLPAPERS).length);

    // Click a new theme swatch
    const forestBtn = doc.querySelector('[data-theme-choice="forest-moss"]');
    assert.ok(forestBtn);
    forestBtn.click();
    assert.equal(doc.documentElement.dataset.astraTheme, "forest-moss");
    assert.equal(themeSelect.value, "forest-moss");
    assert.equal(forestBtn.getAttribute("aria-pressed"), "true");

    // Change via existing select control
    themeSelect.value = "lavender-dusk";
    themeSelect.dispatchEvent({ type: "change" });
    assert.equal(doc.documentElement.dataset.astraTheme, "lavender-dusk");
    assert.equal(doc.querySelector('[data-theme-choice="lavender-dusk"]').getAttribute("aria-pressed"), "true");
    assert.equal(forestBtn.getAttribute("aria-pressed"), "false");

    // Click a new wallpaper thumbnail
    const duskBtn = doc.querySelector('[data-wallpaper-choice="dusk-mountains"]');
    assert.ok(duskBtn);
    duskBtn.click();
    assert.equal(doc.documentElement.dataset.astraWallpaper, "dusk-mountains");
    assert.equal(wallpaperSelect.value, "dusk-mountains");
    assert.equal(duskBtn.getAttribute("aria-pressed"), "true");

    // Change via existing wallpaper select
    wallpaperSelect.value = "mint-archipelago";
    wallpaperSelect.dispatchEvent({ type: "change" });
    assert.equal(doc.documentElement.dataset.astraWallpaper, "mint-archipelago");
    assert.equal(doc.querySelector('[data-wallpaper-choice="mint-archipelago"]').getAttribute("aria-pressed"), "true");
    assert.equal(duskBtn.getAttribute("aria-pressed"), "false");

    // Reset appearance: resets theme and wallpaper while preserving active high contrast, reduced motion, and unrelated settings
    resetAppearanceBtn.click();
    assert.equal(doc.documentElement.dataset.astraTheme, "glass-blue");
    assert.equal(doc.documentElement.dataset.astraWallpaper, "sky-bubbles");
    assert.equal(doc.documentElement.dataset.astraContrast, "high");
    assert.equal(doc.documentElement.dataset.astraMotion, "reduce");
    assert.equal(themeSelect.value, "glass-blue");
    assert.equal(wallpaperSelect.value, "sky-bubbles");
    assert.equal(contrastCheck.checked, true);
    assert.equal(motionCheck.checked, true);

    const persisted = loadPreferences(storage);
    assert.equal(persisted.theme, "glass-blue");
    assert.equal(persisted.wallpaper, "sky-bubbles");
    assert.equal(persisted.highContrast, true);
    assert.equal(persisted.reducedMotion, true);
    assert.equal(persisted.startupSequence, true);
    assert.equal(persisted.shutdownSequence, true);
    assert.equal(persisted.notificationsEnabled, false);
    assert.deepEqual(persisted.disabledApps, ["matrix"]);
  } finally {
    controller.destroy();
    globalThis.document = prevDoc;
  }
});

function getText(node) {
  if (!node) return "";
  let text = node.textContent ?? "";
  for (const child of node.children ?? []) {
    text += getText(child);
  }
  return text;
}

function createMockAppWindow(doc, { id, appId, title, workspace, dirty = false }) {
  const win = doc.createElement("div");
  win.id = id;
  win.dataset.appId = appId;
  if (workspace !== undefined) win.dataset.workspace = String(workspace);
  if (dirty) win.dataset.dirty = "true";
  const titleEl = doc.createElement("span");
  titleEl.className = "title-bar-text";
  titleEl.textContent = title;
  win.append(titleEl);
  return win;
}

test("cycleWindow and focus-window-n shortcuts are restricted to current workspace", () => {
  const prevDoc = globalThis.document;
  const doc = createMockDocument();
  globalThis.document = doc;

  let currentWorkspace = 1;
  let activeWin = null;
  const focused = [];

  const win1 = createMockAppWindow(doc, { id: "win-1", appId: "calculator", title: "Calculator" }); // default workspace 1
  const win2 = createMockAppWindow(doc, { id: "win-2", appId: "terminal", title: "Terminal", workspace: "1" });
  const win3 = createMockAppWindow(doc, { id: "win-3", appId: "archive", title: "Archive", workspace: "2" });
  const win4 = createMockAppWindow(doc, { id: "win-4", appId: "matrix", title: "Matrix", workspace: "2" });
  const allWins = [win1, win2, win3, win4];
  activeWin = win1;

  const shell = {
    apps: () => allWins,
    active: () => activeWin,
    workspace: () => currentWorkspace,
    focus(win) {
      focused.push(win);
      activeWin = win;
    },
  };

  const controller = installControls(shell, {
    document: doc,
    window: {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    },
    storage: createMemoryStorage(),
  });

  try {
    // Workspace 1: cycles only between win1 and win2
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "BracketRight", key: "]" });
    assert.equal(focused.at(-1), win2);

    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "BracketRight", key: "]" });
    assert.equal(focused.at(-1), win1);

    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "BracketLeft", key: "[" });
    assert.equal(focused.at(-1), win2);

    // focus-window-n on workspace 1
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "Digit1", key: "1" });
    assert.equal(focused.at(-1), win1);

    const countBeforeOutOfBounds = focused.length;
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "Digit3", key: "3" });
    assert.equal(focused.length, countBeforeOutOfBounds);

    // Switch to workspace 2: cycles only between win3 and win4
    currentWorkspace = 2;
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "BracketRight", key: "]" });
    assert.equal(focused.at(-1), win3);

    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "Digit2", key: "2" });
    assert.equal(focused.at(-1), win4);

    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "BracketLeft", key: "[" });
    assert.equal(focused.at(-1), win3);

    // Empty workspace 3: does not focus windows on other workspaces
    currentWorkspace = 3;
    const countBeforeEmpty = focused.length;
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "BracketRight", key: "]" });
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "Digit1", key: "1" });
    assert.equal(focused.length, countBeforeEmpty);
  } finally {
    controller.destroy();
    globalThis.document = prevDoc;
  }
});

test("Task Manager stays global, labels Desktop N without exposing private data, and focuses any workspace", () => {
  const prevDoc = globalThis.document;
  const doc = createMockDocument();
  globalThis.document = doc;

  const focused = [];
  const win1 = createMockAppWindow(doc, { id: "win-calc", appId: "calculator", title: "Calculator" });
  const win2 = createMockAppWindow(doc, {
    id: "win-journal",
    appId: "journal",
    title: "My Secret Journal",
    workspace: "2",
    dirty: true,
  });
  const win3 = createMockAppWindow(doc, {
    id: "win-term",
    appId: "terminal",
    title: "Terminal",
    workspace: "4",
  });

  const shell = {
    apps: () => [win1, win2, win3],
    active: () => win1,
    workspace: () => 1,
    focus(win) {
      focused.push(win);
    },
  };

  const controller = installControls(shell, {
    document: doc,
    window: {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    },
    storage: createMemoryStorage(),
  });

  try {
    controller.openTaskManager();
    const rows = doc.querySelectorAll(".astra-tm-table")[0]?.querySelectorAll("tr").slice(1) ?? [];
    assert.equal(rows.length, 3);

    const row1Text = getText(rows[0]);
    const row2Text = getText(rows[1]);
    const row3Text = getText(rows[2]);

    assert.match(row1Text, /Desktop 1/);
    assert.match(row2Text, /Desktop 2/);
    assert.match(row3Text, /Desktop 4/);

    // Journal privacy preserved
    assert.match(row2Text, /Private \(not inspected\)/);
    assert.doesNotMatch(row2Text, /Unsaved edits/);

    // Switch to button on workspace 4 window still calls shell.focus(win3)
    const switchBtn = rows[2].querySelectorAll("button").find((b) => b.textContent === "Switch to");
    assert.ok(switchBtn);
    switchBtn.click();
    assert.equal(focused.at(-1), win3);
  } finally {
    controller.destroy();
    globalThis.document = prevDoc;
  }
});

test("shell.open wrapper forwards workspace option for restore and blocks disabled apps", () => {
  const prevDoc = globalThis.document;
  const doc = createMockDocument();
  globalThis.document = doc;

  const calls = [];
  const shell = {
    apps: () => [],
    active: () => null,
    workspace: () => 1,
    open(appId, opts) {
      calls.push({ appId, opts });
      return { id: `win-${appId}` };
    },
  };

  const storage = createMemoryStorage({
    [PREFS_KEY]: JSON.stringify({
      version: 1,
      disabledApps: ["matrix"],
    }),
  });

  const controller = installControls(shell, {
    document: doc,
    window: {
      innerWidth: 1280,
      innerHeight: 800,
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    },
    storage,
  });

  try {
    const opened = shell.open("plotter", { workspace: 3, restore: true });
    assert.deepEqual(opened, { id: "win-plotter" });
    assert.deepEqual(calls, [{ appId: "plotter", opts: { workspace: 3, restore: true } }]);

    const blocked = shell.open("matrix", { workspace: 2 });
    assert.equal(blocked, null);
    assert.equal(calls.length, 1);
  } finally {
    controller.destroy();
    globalThis.document = prevDoc;
  }
});

test("window menu follows the toolbar's snap modes and workspace count", async () => {
  const { windowMenuItems } = await import("../apps/desktop/window-chrome.js");
  const { SNAP_MODES, WORKSPACE_COUNT } = await import("../apps/desktop/workspace-bar.js");
  const win = { dataset: { mode: "normal" } };
  const calls = [];
  const shell = {
    snap: (target, zone) => calls.push([target, zone]),
    moveToWorkspace: (target, workspace) => calls.push([target, workspace]),
  };
  const menu = wide => windowMenuItems(win, { shell, wide, workspace: 2 });
  const snaps = menu(true).filter(item => item.label?.startsWith("Snap "));
  for (const entry of snaps) entry.action();
  assert.deepEqual(calls, SNAP_MODES.map(zone => [win, zone]));
  assert.equal(menu(false).filter(item => item.label?.startsWith("Snap ") && item.disabled).length, SNAP_MODES.length);
  const moves = menu(true).filter(item => item.label?.startsWith("Move to Desktop "));
  assert.equal(moves.length, WORKSPACE_COUNT);
  assert.equal(moves[1].disabled, true);
  moves[0].action();
  assert.deepEqual(calls.at(-1), [win, 1]);
});
