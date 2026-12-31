import { test } from "node:test";
import assert from "node:assert/strict";

import {
  GAP,
  computeCascadeRects,
  computeTileRects,
  toolSize,
} from "../core/shell/app-layout.js";
import * as sharedPrefs from "../shared/contracts/preferences.js";
import * as desktopPrefs from "../apps/desktop/preferences.js";
import {
  PREFS_KEY,
  CLOCK_FORMATS,
  MAX_QUICK_LAUNCH,
  defaultPreferences,
  sanitizePreferences,
  applyPreferencesAttributes,
  loadPreferences,
  installControls,
} from "../apps/desktop/controls.js";
import { SHORTCUTS, matchShortcut } from "../apps/desktop/shortcuts.js";
import { installWorkspaceBar } from "../apps/desktop/workspace-bar.js";
import { commandsFor, searchCommands } from "../apps/desktop/command-palette.js";
import {
  MAX_LAYOUT_IMPORT_BYTES,
  cleanLayout,
  exportLayoutsPayload,
  parseImportedLayouts,
} from "../apps/desktop/named-layouts.js";
import { TOOLS } from "../shared/contracts/tools.js";
import { createMemoryStorage } from "./helpers/fake-storage.js";
import { createMockElement } from "./helpers/fake-dom.js";

/* ---------- Mock DOM helper for controls.js tests ---------- */

class MockClassList {
  constructor() {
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

class ControlsMockElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.style = {};
    this.listeners = new Map();
    this.classList = new MockClassList();
    this.id = "";
    this.hidden = false;
    this.disabled = false;
    this.textContent = "";
    this.value = "";
    this.checked = false;
    this.type = "";
    this.href = "";
    this.rel = "";
  }
  set className(val) {
    this.classList.set = new Set(String(val ?? "").split(/\s+/).filter(Boolean));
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
    for (const fn of [...(this.listeners.get(ev.type) ?? [])]) {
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
    if (sel === "[data-quick-launch-choice]") return "quickLaunchChoice" in this.dataset;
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

function createControlsMockDocument() {
  const doc = {
    activeElement: null,
    listeners: new Map(),
    createElement(tag) {
      return new ControlsMockElement(tag, doc);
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
  doc.documentElement = new ControlsMockElement("html", doc);
  doc.head = new ControlsMockElement("head", doc);
  doc.body = new ControlsMockElement("body", doc);
  doc.documentElement.append(doc.head, doc.body);
  return doc;
}

function rectsOverlap(a, b) {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}

/* ---------- 1. Cascade & Tile Layout Geometry ---------- */

test("computeCascadeRects handles 0, 1, 3, and 6 windows with diagonal offset, wrapping, and clamping", () => {
  assert.deepEqual(computeCascadeRects([], 1280, 720), []);

  const matrix = { size: toolSize("matrix") };
  const plotter = { size: toolSize("plotter") };
  const latex = { size: toolSize("latex") };

  const single = computeCascadeRects([matrix], 1280, 720, 40);
  assert.equal(single.length, 1);
  assert.equal(single[0].left, 0);
  assert.equal(single[0].top, 40);
  assert.ok(single[0].width > 0 && single[0].left + single[0].width <= 1280);

  const three = computeCascadeRects([matrix, plotter, latex], 1280, 760, 0);
  assert.equal(three.length, 3);
  assert.ok(three[1].left > three[0].left && three[1].top > three[0].top);
  assert.ok(three[2].left > three[1].left && three[2].top > three[1].top);
  for (const r of three) {
    assert.ok(r.left >= 0 && r.top >= 0);
    assert.ok(r.left + r.width <= 1280);
  }

  // Wrapping under constrained height/width keeps all 6 windows inside horizontal desktop bounds
  const six = computeCascadeRects([matrix, plotter, latex, matrix, plotter, latex], 900, 500, 0);
  assert.equal(six.length, 6);
  for (const r of six) {
    assert.ok(r.left >= 0 && r.top >= 0);
    assert.ok(r.width > 0 && r.height > 0);
    assert.ok(r.left + r.width <= 900, `Expected left+width <= 900, got ${r.left + r.width}`);
  }
});

test("computeTileRects supports grid, horizontal, and vertical modes for 0/1/2/4/6 windows within bounds", () => {
  assert.deepEqual(computeTileRects([], 1280, 720, "grid"), []);

  const items = (n) => Array.from({ length: n }, () => ({ size: toolSize("matrix") }));

  // 1 window fills usable area
  const one = computeTileRects(items(1), 1200, 700, "grid", 20);
  assert.equal(one.length, 1);
  assert.deepEqual(one[0], { left: 0, top: 20, width: 1200, height: 680 });

  // 2 windows horizontal: side-by-side in one row
  const twoH = computeTileRects(items(2), 1200, 700, "horizontal");
  assert.equal(twoH.length, 2);
  assert.equal(twoH[0].top, twoH[1].top);
  assert.ok(twoH[1].left >= twoH[0].left + twoH[0].width + GAP);
  assert.equal(rectsOverlap(twoH[0], twoH[1]), false);

  // 2 windows vertical: stacked in one column
  const twoV = computeTileRects(items(2), 1200, 700, "vertical");
  assert.equal(twoV.length, 2);
  assert.equal(twoV[0].left, twoV[1].left);
  assert.ok(twoV[1].top >= twoV[0].top + twoV[0].height + GAP);
  assert.equal(rectsOverlap(twoV[0], twoV[1]), false);

  // 4 windows grid: 2x2 non-overlapping cells inside bounds
  const fourG = computeTileRects(items(4), 1280, 720, "grid");
  assert.equal(fourG.length, 4);
  for (let i = 0; i < fourG.length; i++) {
    const r = fourG[i];
    assert.ok(r.left >= 0 && r.top >= 0 && r.width > 0 && r.height > 0);
    assert.ok(r.left + r.width <= 1280);
    assert.ok(r.top + r.height <= 720);
    for (let j = i + 1; j < fourG.length; j++) {
      assert.equal(rectsOverlap(r, fourG[j]), false, `Grid cells ${i} and ${j} must not overlap`);
    }
  }

  // 6 windows across all modes: non-overlapping and clamped
  for (const mode of ["grid", "horizontal", "vertical", "unknown-fallback"]) {
    const six = computeTileRects(items(6), 1280, 720, mode);
    assert.equal(six.length, 6);
    for (let i = 0; i < six.length; i++) {
      const r = six[i];
      assert.ok(r.left >= 0 && r.top >= 0 && r.width > 0 && r.height > 0);
      assert.ok(r.left + r.width <= 1280);
      assert.ok(r.top + r.height <= 720);
      for (let j = i + 1; j < six.length; j++) {
        assert.equal(rectsOverlap(r, six[j]), false, `${mode} cells ${i} and ${j} must not overlap`);
      }
    }
  }

  // Narrow wrapping for horizontal mode when width cannot hold 6 side-by-side columns
  const narrowH = computeTileRects(items(6), 600, 640, "horizontal");
  assert.equal(narrowH.length, 6);
  assert.ok(narrowH.some((r) => r.top > 0), "Narrow horizontal tiling wraps to additional rows");
  for (const r of narrowH) {
    assert.ok(r.left + r.width <= 600);
    assert.ok(r.top + r.height <= 640);
  }
});

/* ---------- 2. Preferences Contract (Quick Launch, Clock, Compact Taskbar) ---------- */

test("CLOCK_FORMATS, MAX_QUICK_LAUNCH, sanitization, v1 upgrade, and applyPreferencesAttributes", () => {
  assert.deepEqual(Object.keys(CLOCK_FORMATS), ["auto", "12h", "24h"]);
  assert.equal(MAX_QUICK_LAUNCH, 8);
  assert.strictEqual(desktopPrefs.CLOCK_FORMATS, sharedPrefs.CLOCK_FORMATS);
  assert.strictEqual(desktopPrefs.MAX_QUICK_LAUNCH, sharedPrefs.MAX_QUICK_LAUNCH);
  assert.strictEqual(CLOCK_FORMATS, sharedPrefs.CLOCK_FORMATS);
  assert.strictEqual(MAX_QUICK_LAUNCH, sharedPrefs.MAX_QUICK_LAUNCH);

  const defaults = defaultPreferences();
  assert.equal(defaults.version, 1);
  assert.deepEqual(defaults.quickLaunchApps, []);
  assert.equal(defaults.clockFormat, "auto");
  assert.equal(defaults.clockShowSeconds, false);
  assert.equal(defaults.taskbarCompact, false);

  // Dedupe, invalid ID filtering, and MAX_QUICK_LAUNCH cap
  const allIds = TOOLS.map((t) => t.id);
  const sanitized = sanitizePreferences({
    version: 1,
    quickLaunchApps: [
      "matrix",
      "bogus-tool",
      "__proto__",
      "matrix",
      42,
      ...allIds,
    ],
    clockFormat: "24h",
    clockShowSeconds: true,
    taskbarCompact: true,
  });
  assert.equal(sanitized.quickLaunchApps.length, MAX_QUICK_LAUNCH);
  assert.equal(new Set(sanitized.quickLaunchApps).size, MAX_QUICK_LAUNCH);
  assert.equal(sanitized.quickLaunchApps[0], "matrix");
  assert.ok(!sanitized.quickLaunchApps.includes("bogus-tool"));
  assert.equal(sanitized.clockFormat, "24h");
  assert.equal(sanitized.clockShowSeconds, true);
  assert.equal(sanitized.taskbarCompact, true);

  // Prototype pollution and wrong-type fallbacks
  const bad = sanitizePreferences({
    version: 1,
    quickLaunchApps: "matrix",
    clockFormat: "constructor",
    clockShowSeconds: "yes",
    taskbarCompact: 1,
  });
  assert.deepEqual(bad.quickLaunchApps, []);
  assert.equal(bad.clockFormat, "auto");
  assert.equal(bad.clockShowSeconds, false);
  assert.equal(bad.taskbarCompact, false);

  // Backward compatibility: older v1 payload without new fields upgrades cleanly
  const legacyV1 = sanitizePreferences({
    version: 1,
    theme: "aqua-mint",
    wallpaper: "teal-98",
    highContrast: true,
    disabledApps: ["latex"],
  });
  assert.equal(legacyV1.theme, "aqua-mint");
  assert.equal(legacyV1.highContrast, true);
  assert.deepEqual(legacyV1.disabledApps, ["latex"]);
  assert.deepEqual(legacyV1.quickLaunchApps, []);
  assert.equal(legacyV1.clockFormat, "auto");
  assert.equal(legacyV1.clockShowSeconds, false);
  assert.equal(legacyV1.taskbarCompact, false);

  // applyPreferencesAttributes omits data-astra-taskbar on default, sets "compact" when enabled
  const fakeDoc = { documentElement: { dataset: {} } };
  applyPreferencesAttributes(fakeDoc, defaults, false);
  assert.equal("astraTaskbar" in fakeDoc.documentElement.dataset, false);

  applyPreferencesAttributes(fakeDoc, { ...defaults, taskbarCompact: true }, false);
  assert.equal(fakeDoc.documentElement.dataset.astraTaskbar, "compact");

  applyPreferencesAttributes(fakeDoc, { ...defaults, taskbarCompact: false }, false);
  assert.equal("astraTaskbar" in fakeDoc.documentElement.dataset, false);
});

/* ---------- 3. Shortcuts & Controls Settings Dialog ---------- */

test("shortcuts.js adds Alt+Shift+T/G/D/R with zero conflicts against existing shortcuts", () => {
  const ids = SHORTCUTS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "All shortcut IDs must be unique");

  const expectedNew = [
    ["KeyT", "t", "pin-window"],
    ["KeyG", "g", "tile-windows"],
    ["KeyD", "d", "cascade-windows"],
    ["KeyR", "r", "restore-minimized"],
  ];
  for (const [code, key, action] of expectedNew) {
    assert.ok(ids.includes(action), `SHORTCUTS missing ${action}`);
    assert.equal(matchShortcut({ altKey: true, shiftKey: true, code, key: key.toUpperCase() })?.action, action);
    assert.equal(
      matchShortcut({ altKey: true, shiftKey: true, code, key: key.toUpperCase() }, { inFrame: true })?.action,
      action,
    );
    assert.equal(matchShortcut({ altKey: true, shiftKey: true, code: "", key })?.action, action);
  }

  // Verify existing shortcuts remain intact
  const existing = [
    ["KeyW", "w", "close-window"],
    ["KeyS", "s", "start-menu"],
    ["KeyF", "f", "commands"],
    ["KeyP", "p", "preferences"],
    ["KeyM", "m", "task-manager"],
    ["KeyC", "c", "catalog"],
    ["KeyK", "k", "notifications"],
    ["BracketRight", "]", "next-window"],
    ["BracketLeft", "[", "prev-window"],
    ["Slash", "/", "shortcuts"],
  ];
  for (const [code, key, action] of existing) {
    assert.equal(matchShortcut({ altKey: true, shiftKey: true, code, key })?.action, action);
  }
});

test("controls.js wires Taskbar & Clock, Quick Launch cap, #astra-reset-appearance preservation, and power shortcuts", () => {
  const prevDoc = globalThis.document;
  const doc = createControlsMockDocument();
  globalThis.document = doc;

  const prefEvents = [];
  const winGlobal = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent(ev) {
      prefEvents.push(ev);
      return true;
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };

  const storage = createMemoryStorage({
    [PREFS_KEY]: JSON.stringify({
      version: 1,
      theme: "lavender-dusk",
      wallpaper: "dusk-mountains",
      clockFormat: "12h",
      clockShowSeconds: false,
      taskbarCompact: false,
      quickLaunchApps: ["matrix"],
    }),
  });

  const calls = [];
  const fakeActive = { id: "app-matrix-1", dataset: { appId: "matrix", workspace: "1" } };
  const shell = {
    apps: () => [fakeActive],
    active: () => fakeActive,
    workspace: () => 1,
    pin: (w) => {
      calls.push(["pin", w.id]);
      return true;
    },
    tileWindows: (ws, mode) => {
      calls.push(["tile", ws, mode]);
      return 1;
    },
    cascadeWindows: (ws) => {
      calls.push(["cascade", ws]);
      return 1;
    },
    restoreAllMinimized: (ws) => {
      calls.push(["restore", ws]);
      return 1;
    },
  };

  const controller = installControls(shell, { document: doc, window: winGlobal, storage });

  try {
    // Shell Quick Launch API
    assert.equal(shell.isQuickLaunchPinned("matrix"), true);
    assert.equal(shell.isQuickLaunchPinned("plotter"), false);
    assert.equal(shell.toggleQuickLaunch("plotter"), true);
    assert.equal(shell.isQuickLaunchPinned("plotter"), true);
    assert.ok(prefEvents.some((ev) => ev.type === "astra:preferences"));

    controller.openPreferences();

    const clockFormatSelect = doc.getElementById("astra-pref-clock-format");
    const clockSecondsCheck = doc.getElementById("astra-pref-clock-seconds");
    const taskbarCompactCheck = doc.getElementById("astra-pref-taskbar-compact");
    const qlCount = doc.getElementById("astra-pref-quick-launch-count");
    const qlBoxes = doc.querySelectorAll("[data-quick-launch-choice]");
    const resetAppearanceBtn = doc.getElementById("astra-reset-appearance");

    assert.ok(clockFormatSelect);
    assert.ok(clockSecondsCheck);
    assert.ok(taskbarCompactCheck);
    assert.ok(qlCount);
    assert.equal(
      qlBoxes.length,
      TOOLS.filter((t) => t.lifecycle?.launch === "window").length,
    );
    assert.equal(qlCount.textContent, `2 / ${MAX_QUICK_LAUNCH} pinned`);

    // Change clock format, seconds, and compact taskbar
    clockFormatSelect.value = "24h";
    clockFormatSelect.dispatchEvent({ type: "change" });
    clockSecondsCheck.checked = true;
    clockSecondsCheck.dispatchEvent({ type: "change" });
    taskbarCompactCheck.checked = true;
    taskbarCompactCheck.dispatchEvent({ type: "change" });

    assert.equal(doc.documentElement.dataset.astraTaskbar, "compact");

    // Fill Quick Launch up to MAX_QUICK_LAUNCH via checkboxes
    const unchecked = qlBoxes.filter((b) => !b.checked);
    for (let i = 0; i < MAX_QUICK_LAUNCH - 2; i++) {
      unchecked[i].checked = true;
      unchecked[i].dispatchEvent({ type: "change" });
    }
    assert.equal(qlCount.textContent, `${MAX_QUICK_LAUNCH} / ${MAX_QUICK_LAUNCH} pinned`);
    const remainingUnchecked = qlBoxes.filter((b) => !b.checked);
    assert.ok(remainingUnchecked.length > 0);
    for (const box of remainingUnchecked) {
      assert.equal(box.disabled, true, "Unchecked Quick Launch boxes disable at cap");
    }
    // 9th pin via shell helper returns false
    assert.equal(shell.toggleQuickLaunch(remainingUnchecked[0].dataset.quickLaunchChoice), false);

    // Unchecking works anytime and re-enables other boxes
    const pinnedBox = qlBoxes.find((b) => b.dataset.quickLaunchChoice === "plotter");
    assert.equal(pinnedBox.disabled, false);
    pinnedBox.checked = false;
    pinnedBox.dispatchEvent({ type: "change" });
    assert.equal(qlCount.textContent, `${MAX_QUICK_LAUNCH - 1} / ${MAX_QUICK_LAUNCH} pinned`);
    assert.equal(remainingUnchecked[0].disabled, false);

    // #astra-reset-appearance resets ONLY theme & wallpaper, preserving Taskbar/Clock & Quick Launch
    resetAppearanceBtn.click();
    const persisted = loadPreferences(storage);
    assert.equal(persisted.theme, "glass-blue");
    assert.equal(persisted.wallpaper, "sky-bubbles");
    assert.equal(persisted.clockFormat, "24h");
    assert.equal(persisted.clockShowSeconds, true);
    assert.equal(persisted.taskbarCompact, true);
    assert.equal(persisted.quickLaunchApps.length, MAX_QUICK_LAUNCH - 1);
    assert.equal(doc.documentElement.dataset.astraTaskbar, "compact");

    // Power shortcuts trigger shell methods
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "KeyT", key: "T" });
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "KeyG", key: "G" });
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "KeyD", key: "D" });
    doc.dispatchEvent({ type: "keydown", altKey: true, shiftKey: true, code: "KeyR", key: "R" });

    assert.deepEqual(calls, [
      ["pin", "app-matrix-1"],
      ["tile", 1, "grid"],
      ["cascade", 1],
      ["restore", 1],
    ]);
  } finally {
    controller.destroy();
    globalThis.document = prevDoc;
  }
});

/* ---------- 4. Workspace Bar Arrange Group ---------- */

test("workspace-bar renders Cascade/Tile/Restore arrange group with enablement guards and keyboard nav", () => {
  const docListeners = new Map();
  const doc = {
    activeElement: null,
    createElement(tag) {
      return createMockElement(tag, doc, { bubbleEvents: true });
    },
    createElementNS(_ns, tag) {
      return createMockElement(tag, doc, { bubbleEvents: true });
    },
    getElementById(id) {
      if (id === "universe-bar") return universeBar;
      if (id === "workspace-bar") return universeBar.querySelector("#workspace-bar");
      return null;
    },
    addEventListener(type, fn) {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
    dispatchEvent(ev) {
      for (const fn of [...(docListeners.get(ev.type) ?? [])]) fn(ev);
      return true;
    },
  };
  const universeBar = doc.createElement("div");
  universeBar.id = "universe-bar";
  const wsBar = doc.createElement("div");
  wsBar.id = "workspace-bar";
  universeBar.append(wsBar);

  const w1 = { id: "app-1", dataset: { workspace: "1" }, hidden: false };
  const w2 = { id: "app-2", dataset: { workspace: "1" }, hidden: true };
  let canSnap = true;
  let allApps = [w1, w2];
  const calls = [];
  const shell = {
    workspace: () => 1,
    switchWorkspace: () => {},
    moveToWorkspace: () => {},
    active: () => w1,
    apps: () => allApps,
    canSnap: () => canSnap,
    snap: () => {},
    cascadeWindows: (ws) => calls.push(["cascade", ws]),
    tileWindows: (ws, mode) => calls.push(["tile", ws, mode]),
    restoreAllMinimized: (ws) => calls.push(["restore", ws]),
  };

  const handle = installWorkspaceBar(shell, { doc, win: { addEventListener() {} } });
  const cascadeBtn = wsBar.querySelector('[data-workspace-arrange="cascade"]');
  const tileBtn = wsBar.querySelector('[data-workspace-arrange="tile"]');
  const restoreBtn = wsBar.querySelector('[data-workspace-arrange="restore"]');
  assert.ok(cascadeBtn && tileBtn && restoreBtn);
  assert.equal(cascadeBtn.disabled, false);
  assert.equal(tileBtn.disabled, false);
  assert.equal(restoreBtn.disabled, false);

  cascadeBtn.dispatchEvent({ type: "click" });
  tileBtn.dispatchEvent({ type: "click" });
  restoreBtn.dispatchEvent({ type: "click" });
  assert.deepEqual(calls, [
    ["cascade", 1],
    ["tile", 1, "grid"],
    ["restore", 1],
  ]);

  // Keyboard nav within arrange group
  cascadeBtn.focus();
  cascadeBtn.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, tileBtn);
  tileBtn.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, restoreBtn);

  // Narrow viewport disables cascade & tile, but restore stays enabled while a minimized window exists
  canSnap = false;
  doc.dispatchEvent({ type: "astra:change" });
  assert.equal(cascadeBtn.disabled, true);
  assert.equal(tileBtn.disabled, true);
  assert.equal(restoreBtn.disabled, false);

  // No minimized windows disables restore
  allApps = [w1];
  doc.dispatchEvent({ type: "astra:change" });
  assert.equal(restoreBtn.disabled, true);

  handle.destroy();
});

/* ---------- 5. Command Palette Window Actions ---------- */

test("command-palette exposes Window commands for cascade, tile modes, restore, and pin", () => {
  const calls = [];
  const activeWin = { id: "app-matrix-1", dataset: { appId: "matrix", workspace: "1" }, hidden: false };
  const shell = {
    apps: () => [activeWin],
    active: () => activeWin,
    enabled: () => true,
    focus: () => {},
    open: () => {},
    switchWorkspace: () => {},
    openDrive: () => {},
    cascadeWindows: () => calls.push(["cascade"]),
    tileWindows: (ws, mode) => calls.push(["tile", ws, mode]),
    restoreAllMinimized: () => calls.push(["restore"]),
    pin: (w) => calls.push(["pin", w.id]),
  };

  const commands = commandsFor(shell, {}, {});
  const cases = [
    ["cascade windows", ["cascade"]],
    ["tile windows grid", ["tile", undefined, "grid"]],
    ["tile side-by-side", ["tile", undefined, "horizontal"]],
    ["tile stacked", ["tile", undefined, "vertical"]],
    ["restore minimized", ["restore"]],
    ["always on top", ["pin", "app-matrix-1"]],
  ];
  for (const [query, expectedCall] of cases) {
    const matches = searchCommands(commands, query);
    assert.equal(matches.length, 1, `Expected 1 match for "${query}"`);
    assert.equal(matches[0].group, "Window");
    matches[0].run();
    assert.deepEqual(calls.at(-1), expectedCall);
  }
});

/* ---------- 6. Named Layouts Export & Import Validation ---------- */

test("named-layouts exportLayoutsPayload & parseImportedLayouts roundtrip pinned state, merge, and enforce security limits", () => {
  const layoutA = {
    name: "Study Set",
    workspace: 1,
    active: 0,
    windows: [
      { appId: "matrix", workspace: 1, mode: "normal", minimized: false, pinned: true },
      { appId: "plotter", workspace: 1, mode: "right", minimized: false },
    ],
  };
  const layoutB = {
    name: "Graphs",
    workspace: 2,
    active: 0,
    windows: [{ appId: "graphs", workspace: 2, mode: "maximized", minimized: false }],
  };

  const cleanedA = cleanLayout(layoutA);
  assert.equal(cleanedA.windows[0].pinned, true);
  assert.equal("pinned" in cleanedA.windows[1], false);

  const exported = exportLayoutsPayload([layoutA]);
  assert.equal(exported.version, 1);
  assert.equal(exported.layouts.length, 1);
  assert.equal(exported.layouts[0].windows[0].pinned, true);

  // Wrapper format roundtrip + merge replacing case-insensitive match
  const updatedA = { ...layoutA, name: "study set", workspace: 2, active: -1 };
  const mergedWrapper = parseImportedLayouts(
    JSON.stringify({ version: 1, layouts: [updatedA, layoutB] }),
    [cleanedA],
  );
  assert.equal(mergedWrapper.importedCount, 2);
  assert.equal(mergedWrapper.replacedCount, 1);
  assert.equal(mergedWrapper.merged.length, 2);
  assert.equal(mergedWrapper.merged[0].name, "study set");
  assert.equal(mergedWrapper.merged[0].windows[0].pinned, true);

  // Plain array format accepted too
  const mergedArray = parseImportedLayouts(JSON.stringify([layoutB]), []);
  assert.equal(mergedArray.importedCount, 1);
  assert.equal(mergedArray.replacedCount, 0);
  assert.equal(mergedArray.merged.length, 1);

  // Size limit (>128 KiB)
  const huge = " ".repeat(MAX_LAYOUT_IMPORT_BYTES + 10);
  assert.throws(() => parseImportedLayouts(huge, []), /KiB/);

  // >12 layouts in file
  const thirteen = Array.from({ length: 13 }, (_, i) => ({ ...layoutB, name: `L${i}` }));
  assert.throws(() => parseImportedLayouts(JSON.stringify({ version: 1, layouts: thirteen }), []), /12/);

  // Merged total > 12
  const tenExisting = Array.from({ length: 10 }, (_, i) => ({ ...layoutB, name: `Exist${i}` }));
  const threeNew = Array.from({ length: 3 }, (_, i) => ({ ...layoutB, name: `New${i}` }));
  assert.throws(
    () => parseImportedLayouts(JSON.stringify({ version: 1, layouts: threeNew }), tenExisting),
    /12/,
  );

  // Invalid version, non-array layouts, empty array, bad JSON
  assert.throws(() => parseImportedLayouts(JSON.stringify({ version: 2, layouts: [layoutA] }), []), /version|format/i);
  assert.throws(() => parseImportedLayouts(JSON.stringify({ version: 1, layouts: {} }), []), /version|format/i);
  assert.throws(() => parseImportedLayouts(JSON.stringify({ version: 1, layouts: [] }), []), /between 1 and 12/i);
  assert.throws(() => parseImportedLayouts("{not-json", []), /Invalid JSON/i);

  // Forbidden prototype keys
  assert.throws(
    () => parseImportedLayouts('{"version":1,"layouts":[{"name":"Bad","workspace":1,"windows":[{"appId":"matrix","workspace":1,"mode":"normal"}],"__proto__":{"polluted":true}}]}', []),
    /forbidden key/i,
  );
  assert.throws(
    () => parseImportedLayouts('{"version":1,"constructor":{},"layouts":[]}', []),
    /forbidden key/i,
  );
  assert.throws(
    () => parseImportedLayouts('{"version":1,"layouts":[{"name":"Bad","prototype":{},"workspace":1,"windows":[{"appId":"matrix","workspace":1,"mode":"normal"}]}]}', []),
    /forbidden key/i,
  );

  // Invalid tool ID, workspace, mode
  assert.throws(
    () =>
      parseImportedLayouts(
        JSON.stringify([{ name: "BadTool", workspace: 1, windows: [{ appId: "nope", workspace: 1, mode: "normal" }] }]),
        [],
      ),
    /Invalid window/,
  );
  assert.throws(
    () =>
      parseImportedLayouts(
        JSON.stringify([{ name: "BadWS", workspace: 5, windows: [{ appId: "matrix", workspace: 1, mode: "normal" }] }]),
        [],
      ),
    /Choose a name|Invalid/,
  );
  assert.throws(
    () =>
      parseImportedLayouts(
        JSON.stringify([{ name: "BadMode", workspace: 1, windows: [{ appId: "matrix", workspace: 1, mode: "floating" }] }]),
        [],
      ),
    /Invalid window/,
  );
});
