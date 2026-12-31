import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";

import * as sharedPrefs from "../shared/contracts/preferences.js";
import * as desktopPrefs from "../apps/desktop/preferences.js";
import { installControls } from "../apps/desktop/controls.js";
import { showPalette } from "../apps/desktop/command-palette.js";
import { createMemoryStorage } from "./helpers/fake-storage.js";
import { collectHtmlFiles, readSiteFile, SITE_ROOT } from "./helpers/site.js";

const siteRootPath = fileURLToPath(new URL("../", import.meta.url));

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
    this.classList = new MockClassList();
    this.id = "";
    this.hidden = false;
    this.disabled = false;
    this.open = false;
    this.textContent = "";
    this.value = "";
    this.checked = false;
    this.type = "";
    this.href = "";
    this.rel = "";
  }
  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur === this.ownerDocument.documentElement) return true;
      cur = cur.parentNode;
    }
    return false;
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
    ev.defaultPrevented = false;
    ev.preventDefault = ev.preventDefault ?? (() => {
      ev.defaultPrevented = true;
    });
    ev.stopPropagation = ev.stopPropagation ?? (() => {});
    for (const fn of [...(this.listeners.get(ev.type) ?? [])]) {
      fn.call(this, ev);
    }
    return !ev.defaultPrevented;
  }
  click() {
    this.onclick?.({ type: "click", target: this, preventDefault() {}, stopPropagation() {} });
    this.dispatchEvent({ type: "click" });
  }
  focus() {
    this.ownerDocument.activeElement = this;
  }
  showModal() {
    this.open = true;
    this.setAttribute("open", "");
  }
  close() {
    if (!this.open) return;
    this.open = false;
    this.removeAttribute("open");
    this.onclose?.({ type: "close", target: this });
  }
  scrollIntoView() {}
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
      ev.defaultPrevented = false;
      ev.preventDefault = ev.preventDefault ?? (() => {
        ev.defaultPrevented = true;
      });
      ev.stopPropagation = ev.stopPropagation ?? (() => {});
      for (const fn of [...(this.listeners.get(ev.type) ?? [])]) {
        fn.call(this, ev);
      }
      return !ev.defaultPrevented;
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

/* ---------- 1. Shared Preferences Contract ---------- */

test("shared/contracts/preferences.js defines TEXT_SIZES, defaults, sanitization, and v1 upgrade", () => {
  assert.deepEqual(Object.keys(sharedPrefs.TEXT_SIZES), ["normal", "large", "x-large"]);
  assert.equal(sharedPrefs.PREFS_VERSION, 1);

  // Desktop re-export stays identical to shared contract
  assert.strictEqual(desktopPrefs.PREFS_KEY, sharedPrefs.PREFS_KEY);
  assert.strictEqual(desktopPrefs.TEXT_SIZES, sharedPrefs.TEXT_SIZES);
  assert.strictEqual(desktopPrefs.defaultPreferences, sharedPrefs.defaultPreferences);
  assert.strictEqual(desktopPrefs.sanitizePreferences, sharedPrefs.sanitizePreferences);
  assert.strictEqual(desktopPrefs.applyPreferencesAttributes, sharedPrefs.applyPreferencesAttributes);

  const defaults = sharedPrefs.defaultPreferences();
  assert.equal(defaults.version, 1);
  assert.equal(defaults.textSize, "normal");
  assert.equal(defaults.enhancedFocus, false);
  assert.equal(defaults.colorVisionAssist, false);

  // Valid new fields survive sanitization
  const valid = sharedPrefs.sanitizePreferences({
    version: 1,
    textSize: "x-large",
    enhancedFocus: true,
    colorVisionAssist: true,
  });
  assert.equal(valid.textSize, "x-large");
  assert.equal(valid.enhancedFocus, true);
  assert.equal(valid.colorVisionAssist, true);

  // Invalid values fall back safely (including prototype keys)
  const invalid = sharedPrefs.sanitizePreferences({
    version: 1,
    theme: "toString",
    wallpaper: "constructor",
    textSize: "giant",
    enhancedFocus: "yes",
    colorVisionAssist: 1,
  });
  assert.equal(invalid.theme, "glass-blue");
  assert.equal(invalid.wallpaper, "sky-bubbles");
  assert.equal(invalid.textSize, "normal");
  assert.equal(invalid.enhancedFocus, false);
  assert.equal(invalid.colorVisionAssist, false);

  // Stored v1 payload lacking new accessibility fields upgrades cleanly
  const store = createMemoryStorage({
    [sharedPrefs.PREFS_KEY]: JSON.stringify({
      version: 1,
      theme: "midnight-glass",
      wallpaper: "starfield",
      highContrast: true,
      reducedMotion: false,
      startupSequence: true,
      shutdownSequence: false,
      notificationsEnabled: false,
      disabledApps: ["matrix"],
    }),
  });
  const upgraded = sharedPrefs.loadPreferences(store);
  assert.equal(upgraded.theme, "midnight-glass");
  assert.equal(upgraded.wallpaper, "starfield");
  assert.equal(upgraded.highContrast, true);
  assert.equal(upgraded.textSize, "normal");
  assert.equal(upgraded.enhancedFocus, false);
  assert.equal(upgraded.colorVisionAssist, false);
  assert.deepEqual(upgraded.disabledApps, ["matrix"]);
});

test("applyPreferencesAttributes sets and clears all 7 data-astra-* attributes safely", () => {
  const doc = { documentElement: { dataset: {} } };

  sharedPrefs.applyPreferencesAttributes(
    doc,
    {
      version: 1,
      theme: "forest-moss",
      wallpaper: "dusk-mountains",
      highContrast: true,
      reducedMotion: true,
      textSize: "large",
      enhancedFocus: true,
      colorVisionAssist: true,
    },
    false,
  );
  assert.deepEqual(doc.documentElement.dataset, {
    astraTheme: "forest-moss",
    astraWallpaper: "dusk-mountains",
    astraContrast: "high",
    astraMotion: "reduce",
    astraTextSize: "large",
    astraFocus: "strong",
    astraColorAssist: "patterns",
  });

  // System reduced motion sets astraMotion even when prefs.reducedMotion is false
  sharedPrefs.applyPreferencesAttributes(doc, sharedPrefs.defaultPreferences(), true);
  assert.deepEqual(doc.documentElement.dataset, {
    astraTheme: "glass-blue",
    astraWallpaper: "sky-bubbles",
    astraMotion: "reduce",
  });

  // Resetting to defaults without systemReduced clears all optional attributes
  sharedPrefs.applyPreferencesAttributes(doc, sharedPrefs.defaultPreferences(), false);
  assert.deepEqual(doc.documentElement.dataset, {
    astraTheme: "glass-blue",
    astraWallpaper: "sky-bubbles",
  });

  // Guards missing doc / documentElement / dataset without throwing
  assert.doesNotThrow(() => sharedPrefs.applyPreferencesAttributes(null, sharedPrefs.defaultPreferences()));
  assert.doesNotThrow(() => sharedPrefs.applyPreferencesAttributes({}, sharedPrefs.defaultPreferences()));
});

/* ---------- 2. Static HTML Audit across all 24 HTML pages ---------- */

test("static HTML audit: skip-link targets, heading hierarchy, labels, landmarks, and theme-safe SVG fills", () => {
  const htmlFiles = collectHtmlFiles(SITE_ROOT);
  assert.equal(htmlFiles.length, 24, `Expected 24 HTML files, found ${htmlFiles.length}`);

  for (const absPath of htmlFiles) {
    const rel = relative(SITE_ROOT, absPath).replaceAll("\\", "/");
    const raw = readFileSync(absPath, "utf8");
    const stripped = raw.replace(/<!--[\s\S]*?-->/g, "");

    // Skip link points to an existing <main id="..."> with tabindex="-1"
    const skipMatch = stripped.match(/<a\b[^>]*\bclass="[^"]*\bskip-link\b[^"]*"[^>]*>/i);
    assert.ok(skipMatch, `${rel}: missing .skip-link anchor`);
    const hrefMatch = skipMatch[0].match(/\bhref="#([^"]+)"/i);
    assert.ok(hrefMatch, `${rel}: .skip-link must point to an in-page #id`);
    const targetId = hrefMatch[1];

    const mainMatch = stripped.match(/<main\b[^>]*>/i);
    assert.ok(mainMatch, `${rel}: missing <main> landmark`);
    assert.match(
      mainMatch[0],
      new RegExp(`\\bid="${targetId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`),
      `${rel}: <main> must carry id="${targetId}" matching .skip-link`,
    );
    assert.match(mainMatch[0], /\btabindex="-1"/i, `${rel}: <main> must carry tabindex="-1"`);

    // Heading hierarchy: never skip from h1 to h3 without h2 (nor any >+1 jump)
    const headingLevels = [...stripped.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
    for (let i = 1; i < headingLevels.length; i += 1) {
      assert.ok(
        headingLevels[i] <= headingLevels[i - 1] + 1,
        `${rel}: heading level skip h${headingLevels[i - 1]} -> h${headingLevels[i]}`,
      );
    }
  }

  // Lab file inputs have accessible labels
  for (const labPage of ["cs/lab.html", "math/lab.html"]) {
    const html = readSiteFile(labPage);
    const inputMatch = html.match(/<input\b[^>]*\bid="lab-load-file"[^>]*>/i);
    assert.ok(inputMatch, `${labPage}: missing #lab-load-file`);
    assert.match(inputMatch[0], /\baria-label="[^"]+"/i, `${labPage}: #lab-load-file must have aria-label`);
  }

  // No hardcoded fill="#222" in social journal or forum SVGs
  for (const socialPage of ["social/journal.html", "social/forum.html"]) {
    const html = readSiteFile(socialPage);
    assert.doesNotMatch(
      html,
      /\bfill=["']#222(?:222)?["']/i,
      `${socialPage}: must not hardcode fill="#222" on inline SVGs`,
    );
  }

  // home.html #desktop has role="region"
  const homeHtml = readSiteFile("home.html");
  const homeDesktopMatch = homeHtml.match(/<div\b[^>]*\bid="desktop"[^>]*>/i);
  assert.ok(homeDesktopMatch, "home.html: missing #desktop");
  assert.match(
    homeDesktopMatch[0],
    /\brole="region"/i,
    'home.html: #desktop must declare role="region"',
  );
});

/* ---------- 3. Static CSS Audit ---------- */

test("static CSS audit: skip-link, wrapped checkboxes, accessibility data attributes, widgets motion, patterns, and start menu", () => {
  const styleCss = readSiteFile("shared/styles/style.css");
  const widgetsCss = readSiteFile("apps/desktop/widgets.css");
  const csToolsCss = readSiteFile("apps/computer-science/cs-tools.css");
  const controlsCss = readSiteFile("apps/desktop/controls.css");

  assert.match(styleCss, /\.skip-link\b/, "style.css must style .skip-link");
  assert.match(
    styleCss,
    /label\s*>\s*input\[type=["']?checkbox["']?\]/,
    'style.css must restore visibility for wrapped label > input[type="checkbox"]',
  );
  assert.match(styleCss, /data-astra-text-size/, "style.css must support data-astra-text-size");
  assert.match(
    styleCss,
    /data-astra-focus=["']strong["']/,
    'style.css must support data-astra-focus="strong"',
  );
  assert.match(
    styleCss,
    /data-astra-motion=["']reduce["']/,
    'style.css must support data-astra-motion="reduce"',
  );

  assert.match(
    widgetsCss,
    /data-astra-motion=["']reduce["']/,
    'widgets.css must match data-astra-motion="reduce"',
  );
  assert.doesNotMatch(
    widgetsCss,
    /data-astra-motion=["']reduced["']/,
    'widgets.css must not use stale data-astra-motion="reduced"',
  );

  assert.match(
    csToolsCss,
    /data-astra-color-assist=["']patterns["']/,
    'cs-tools.css must style data-astra-color-assist="patterns"',
  );

  assert.match(
    controlsCss,
    /html\[data-astra-theme="midnight-glass"\][^{]*\.start-menu\s+\.tree-view(?:\s|,|\{)/,
    'controls.css must style .start-menu .tree-view under midnight-glass',
  );
  assert.match(
    controlsCss,
    /html\[data-astra-contrast="high"\][^{]*\.start-menu\s+\.tree-view(?:\s|,|\{)/,
    'controls.css must style .start-menu .tree-view under high contrast',
  );
});

/* ---------- 4. Controls.js Settings Modal, Focus Trap, and Appearance Reset ---------- */

test("controls.js Settings modal adds accessibility controls, aria-modal, Tab/Shift+Tab trap, and preserves settings on appearance reset", () => {
  const prevDoc = globalThis.document;
  const doc = createMockDocument();
  globalThis.document = doc;

  const opener = doc.createElement("button");
  opener.id = "mock-opener";
  doc.body.append(opener);
  opener.focus();

  const storage = createMemoryStorage();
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
    const dialogEl = doc.getElementById("astra-dialog-preferences");
    assert.ok(dialogEl);
    assert.equal(dialogEl.getAttribute("role"), "dialog");
    assert.equal(dialogEl.getAttribute("aria-modal"), "true");

    const themeSelect = doc.getElementById("astra-pref-theme");
    const wallpaperSelect = doc.getElementById("astra-pref-wallpaper");
    const textSizeSelect = doc.getElementById("astra-pref-text-size");
    const contrastCheck = doc.getElementById("astra-pref-contrast");
    const motionCheck = doc.getElementById("astra-pref-motion");
    const focusCheck = doc.getElementById("astra-pref-enhanced-focus");
    const colorCheck = doc.getElementById("astra-pref-color-assist");
    const resetAppearanceBtn = doc.getElementById("astra-reset-appearance");

    assert.ok(textSizeSelect, "Expected #astra-pref-text-size");
    assert.ok(focusCheck, "Expected #astra-pref-enhanced-focus");
    assert.ok(colorCheck, "Expected #astra-pref-color-assist");

    // Toggle theme, wallpaper, and all accessibility controls
    themeSelect.value = "midnight-glass";
    themeSelect.dispatchEvent({ type: "change" });
    wallpaperSelect.value = "starfield";
    wallpaperSelect.dispatchEvent({ type: "change" });
    textSizeSelect.value = "large";
    textSizeSelect.dispatchEvent({ type: "change" });
    contrastCheck.checked = true;
    contrastCheck.dispatchEvent({ type: "change" });
    motionCheck.checked = true;
    motionCheck.dispatchEvent({ type: "change" });
    focusCheck.checked = true;
    focusCheck.dispatchEvent({ type: "change" });
    colorCheck.checked = true;
    colorCheck.dispatchEvent({ type: "change" });

    assert.equal(doc.documentElement.dataset.astraTheme, "midnight-glass");
    assert.equal(doc.documentElement.dataset.astraWallpaper, "starfield");
    assert.equal(doc.documentElement.dataset.astraTextSize, "large");
    assert.equal(doc.documentElement.dataset.astraContrast, "high");
    assert.equal(doc.documentElement.dataset.astraMotion, "reduce");
    assert.equal(doc.documentElement.dataset.astraFocus, "strong");
    assert.equal(doc.documentElement.dataset.astraColorAssist, "patterns");

    // Tab / Shift+Tab focus trap inside modal
    const closeBtn = dialogEl.querySelector(".astra-dialog-close");
    const allButtons = dialogEl.querySelectorAll("button");
    const lastBtn = allButtons.at(-1);
    assert.ok(closeBtn && lastBtn && closeBtn !== lastBtn);

    closeBtn.focus();
    const shiftTabEv = { type: "keydown", key: "Tab", shiftKey: true };
    dialogEl.dispatchEvent(shiftTabEv);
    assert.equal(shiftTabEv.defaultPrevented, true);
    assert.equal(doc.activeElement, lastBtn, "Shift+Tab from first control wraps to last");

    lastBtn.focus();
    const tabEv = { type: "keydown", key: "Tab", shiftKey: false };
    dialogEl.dispatchEvent(tabEv);
    assert.equal(tabEv.defaultPrevented, true);
    assert.equal(doc.activeElement, closeBtn, "Tab from last control wraps to first");

    // #astra-reset-appearance resets ONLY theme and wallpaper, preserving accessibility settings
    resetAppearanceBtn.click();
    assert.equal(doc.documentElement.dataset.astraTheme, "glass-blue");
    assert.equal(doc.documentElement.dataset.astraWallpaper, "sky-bubbles");
    assert.equal(doc.documentElement.dataset.astraTextSize, "large");
    assert.equal(doc.documentElement.dataset.astraContrast, "high");
    assert.equal(doc.documentElement.dataset.astraMotion, "reduce");
    assert.equal(doc.documentElement.dataset.astraFocus, "strong");
    assert.equal(doc.documentElement.dataset.astraColorAssist, "patterns");

    const saved = sharedPrefs.loadPreferences(storage);
    assert.equal(saved.theme, "glass-blue");
    assert.equal(saved.wallpaper, "sky-bubbles");
    assert.equal(saved.textSize, "large");
    assert.equal(saved.highContrast, true);
    assert.equal(saved.reducedMotion, true);
    assert.equal(saved.enhancedFocus, true);
    assert.equal(saved.colorVisionAssist, true);

    // Closing dialog restores focus to opener
    closeBtn.click();
    assert.equal(dialogEl.hidden, true);
    assert.equal(doc.activeElement, opener);
  } finally {
    controller.destroy();
    globalThis.document = prevDoc;
  }
});

/* ---------- 5. Command Palette Home/End & Focus Restoration ---------- */

test("command-palette.js supports Home/End navigation and restores focus on Escape but not execute", () => {
  const prevDoc = globalThis.document;
  const doc = createMockDocument();
  globalThis.document = doc;

  const opener = doc.createElement("button");
  opener.id = "palette-opener";
  const targetFocus = doc.createElement("button");
  targetFocus.id = "executed-target";
  doc.body.append(opener, targetFocus);
  opener.focus();

  let openedApp = null;
  const shell = {
    apps: () => [],
    enabled: () => true,
    open(id) {
      openedApp = id;
      targetFocus.focus();
    },
    focus() {},
    switchWorkspace() {},
    openDrive() {},
  };
  const controls = {
    openPreferences() {},
    openTaskManager() {},
    openCatalog() {},
    openShortcuts() {},
    openNotifications() {},
  };

  try {
    // 1) Home / End navigation and Escape focus restoration
    showPalette(shell, controls, { returnFocus: opener });
    const palette = doc.querySelector(".command-palette");
    assert.ok(palette);
    const search = palette.querySelector("input");
    const results = palette.querySelector("#command-results");
    assert.ok(search && results);
    assert.equal(doc.activeElement, search);
    assert.equal(search.getAttribute("aria-activedescendant"), "command-0");

    const lastIndex = results.children.length - 1;
    assert.ok(lastIndex > 1);

    search.onkeydown({
      key: "End",
      isComposing: false,
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(search.getAttribute("aria-activedescendant"), `command-${lastIndex}`);

    search.onkeydown({
      key: "Home",
      isComposing: false,
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(search.getAttribute("aria-activedescendant"), "command-0");

    search.onkeydown({
      key: "Escape",
      isComposing: false,
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(doc.querySelector(".command-palette"), null);
    assert.equal(doc.activeElement, opener, "Escape must restore focus to opener");

    // 2) Executing a command must NOT steal focus back to opener
    showPalette(shell, controls, { returnFocus: opener });
    const palette2 = doc.querySelector(".command-palette");
    const search2 = palette2.querySelector("input");
    search2.value = "matrix open";
    search2.oninput();
    search2.onkeydown({
      key: "Enter",
      isComposing: false,
      preventDefault() {},
      stopPropagation() {},
    });
    assert.equal(openedApp, "matrix");
    assert.equal(doc.activeElement, targetFocus, "Executing command must keep focus on command target");
  } finally {
    globalThis.document = prevDoc;
  }
});

/* ---------- 6. Standalone script.js Preferences Propagation (0 extra sheets on default) ---------- */

test("core/shell/script.js keeps 0 extra stylesheets on default prefs and lazily injects controls.css on non-default theme/contrast", () => {
  const runCase = (storedPrefs) => {
    const script = `
      const docListeners = {};
      const winListeners = {};
      const headLinks = [];
      const makeEl = (tag) => {
        const node = {
          tagName: String(tag || "div").toUpperCase(),
          className: "",
          classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
          dataset: {},
          style: { setProperty() {} },
          children: [],
          attributes: new Map(),
          setAttribute(k, v) { this.attributes.set(k, String(v)); },
          getAttribute(k) { return this.attributes.get(k) ?? null; },
          addEventListener() {},
          append(...nodes) { this.children.push(...nodes); },
          replaceChildren(...nodes) { this.children = nodes; },
          querySelector() { return makeEl("div"); },
          querySelectorAll() { return []; },
          closest() { return null; },
        };
        return node;
      };
      const head = {
        append(node) { headLinks.push({ rel: node.rel, href: node.href, sheet: node.dataset?.astraThemeSheet }); },
        querySelectorAll() { return []; },
      };
      let stored = ${JSON.stringify(storedPrefs)};
      globalThis.setInterval = () => 0;
      globalThis.clearInterval = () => {};
      globalThis.MutationObserver = class { observe() {} disconnect() {} };
      globalThis.location = { href: "https://example.test/cs/graphs.html", pathname: "/cs/graphs.html" };
      globalThis.window = {
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        addEventListener(type, fn) { (winListeners[type] ||= []).push(fn); },
      };
      globalThis.localStorage = {
        getItem(k) { return k === "christopia:controls:v1" ? stored : null; },
        setItem() {},
      };
      globalThis.document = {
        title: "Christopia: Graphs",
        documentElement: { classList: { contains: () => false }, dataset: {} },
        head,
        body: { dataset: { root: "../" }, append() {}, classList: { contains: () => false } },
        addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
        getElementById() { return null; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        createElement: makeEl,
      };
      await import("./core/shell/script.js");
      for (const fn of docListeners.DOMContentLoaded || []) await fn();
      const initial = { dataset: { ...document.documentElement.dataset }, headLinks: [...headLinks] };
      stored = JSON.stringify({ version: 1, theme: "midnight-glass", wallpaper: "sky-bubbles", textSize: "large", enhancedFocus: true, colorVisionAssist: true });
      for (const fn of winListeners.storage || []) fn({ key: "christopia:controls:v1" });
      const afterStorage = { dataset: { ...document.documentElement.dataset }, headLinks: [...headLinks] };
      console.log(JSON.stringify({ initial, afterStorage }));
    `;
    const res = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: siteRootPath,
      encoding: "utf8",
      timeout: 10_000,
    });
    assert.equal(res.status, 0, `Subprocess failed:\n${res.stderr}`);
    return JSON.parse(res.stdout.trim().split("\n").pop());
  };

  const defaultRun = runCase(null);
  assert.equal(defaultRun.initial.headLinks.length, 0, "Default preferences must inject 0 extra stylesheets");
  assert.equal(defaultRun.initial.dataset.astraTheme, "glass-blue");
  assert.equal(defaultRun.afterStorage.dataset.astraTheme, "midnight-glass");
  assert.equal(defaultRun.afterStorage.dataset.astraTextSize, "large");
  assert.equal(defaultRun.afterStorage.dataset.astraFocus, "strong");
  assert.equal(defaultRun.afterStorage.dataset.astraColorAssist, "patterns");
  assert.equal(defaultRun.afterStorage.headLinks.length, 1);
  assert.equal(defaultRun.afterStorage.headLinks[0].href, "../apps/desktop/controls.css");

  const contrastRun = runCase(JSON.stringify({ version: 1, highContrast: true }));
  assert.equal(contrastRun.initial.dataset.astraContrast, "high");
  assert.equal(contrastRun.initial.headLinks.length, 1);
  assert.equal(contrastRun.initial.headLinks[0].href, "../apps/desktop/controls.css");
});
