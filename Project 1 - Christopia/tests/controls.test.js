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
} from "../js/controls.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const controlsCss = fs.readFileSync(path.join(__dirname, "..", "css", "controls.css"), "utf8");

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
