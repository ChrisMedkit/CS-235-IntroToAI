import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STORAGE_KEY,
  WIDGET_IDS,
  createDefaultPrefs,
  sanitizePrefs,
  loadPrefs,
  savePrefs,
  moveOrder,
  getClockAngles,
  formatDigitalTime,
  shiftCalendarMonth,
  buildCalendarMonth,
  formatCountdown,
  installWidgets,
} from "../apps/desktop/widgets.js";
import {
  hasEnabledSavedWidget,
  installWidgetsLauncher,
} from "../apps/desktop/widgets-launcher.js";

const siteRoot = new URL("../", import.meta.url);

function createMockElement(tagName, ownerDoc) {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    tagName: tagName.toUpperCase(),
    ownerDocument: ownerDoc,
    id: "",
    className: "",
    type: "",
    textContent: "",
    hidden: false,
    disabled: false,
    checked: false,
    open: false,
    isConnected: true,
    children: [],
    parentNode: null,
    dataset: {},
    style: {},
    setAttribute(name, value) {
      const str = String(value);
      attrs.set(name, str);
      if (name === "id") this.id = str;
      else if (name === "class") this.className = str;
      else if (name.startsWith("data-")) {
        const key = name
          .slice(5)
          .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[key] = str;
      }
    },
    getAttribute(name) {
      if (name === "id" && this.id) return this.id;
      if (name === "class" && this.className) return this.className;
      return attrs.has(name) ? attrs.get(name) : null;
    },
    removeAttribute(name) {
      attrs.delete(name);
    },
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        n.parentNode = this;
        this.children.push(n);
      }
    },
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    },
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
      opts?.signal?.addEventListener?.("abort", () => {
        const cur = listeners.get(type) ?? [];
        listeners.set(
          type,
          cur.filter((item) => item !== fn),
        );
      });
    },
    dispatchEvent(ev) {
      const event = { target: this, preventDefault() {}, ...ev };
      for (const fn of [...(listeners.get(event.type) ?? [])]) {
        fn(event);
      }
      return true;
    },
    focus() {
      ownerDoc.activeElement = this;
    },
    showModal() {
      this.open = true;
      this.setAttribute("open", "");
    },
    close() {
      this.open = false;
      this.removeAttribute("open");
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    },
    querySelectorAll(selector) {
      const results = [];
      const visit = (node) => {
        for (const child of node.children ?? []) {
          if (matchesSelector(child, selector)) results.push(child);
          visit(child);
        }
      };
      visit(this);
      return results;
    },
  };
  return el;
}

function matchesSelector(node, selector) {
  if (selector.startsWith(".")) {
    const cls = selector.slice(1);
    return (node.className || "").split(/\s+/).includes(cls);
  }
  const attrMatch = selector.match(/^\[([^=\]]+)="([^"]+)"\]$/);
  if (attrMatch) {
    const [, attr, val] = attrMatch;
    if (attr.startsWith("data-")) {
      const key = attr.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      return node.dataset?.[key] === val;
    }
    return node.getAttribute?.(attr) === val;
  }
  if (selector === "input[type='checkbox']") {
    return node.tagName === "INPUT" && node.type === "checkbox";
  }
  return node.tagName?.toLowerCase() === selector.toLowerCase();
}

function createMockEnv(initialTimeMs = new Date(2026, 11, 24, 14, 5, 30).getTime()) {
  let currentNow = initialTimeMs;
  let nextIntervalId = 1;
  const intervals = new Map();
  const winListeners = new Map();

  const doc = {
    readyState: "complete",
    activeElement: null,
    body: null,
    createElement(tag) {
      return createMockElement(tag, doc);
    },
    createElementNS(_ns, tag) {
      return createMockElement(tag, doc);
    },
    getElementById(id) {
      const search = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const child of node.children ?? []) {
          const hit = search(child);
          if (hit) return hit;
        }
        return null;
      };
      return search(doc.body);
    },
  };

  doc.body = createMockElement("body", doc);
  const bar = createMockElement("div", doc);
  bar.id = "universe-bar";
  bar.hidden = true;

  const universeBtn = createMockElement("button", doc);
  universeBtn.id = "universe-open";
  universeBtn.hidden = true;

  const widgetsBtn = createMockElement("button", doc);
  widgetsBtn.id = "astra-widgets-open";
  widgetsBtn.hidden = true;

  bar.append(universeBtn, widgetsBtn);

  const row = createMockElement("section", doc);
  row.id = "astra-widgets-row";
  row.hidden = true;

  doc.body.append(bar, row);

  const win = {
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
      opts?.signal?.addEventListener?.("abort", () => {
        const cur = winListeners.get(type) ?? [];
        winListeners.set(
          type,
          cur.filter((item) => item !== fn),
        );
      });
    },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) ?? [])]) {
        fn(ev);
      }
    },
    listenerCount(type) {
      return (winListeners.get(type) ?? []).length;
    },
    setInterval(fn, ms) {
      const id = nextIntervalId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
  };

  return {
    doc,
    win,
    bar,
    universeBtn,
    widgetsBtn,
    row,
    intervals,
    now: () => currentNow,
    advanceTime(ms) {
      currentNow += ms;
    },
    setNow(ms) {
      currentNow = ms;
    },
  };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => map,
  };
}

test("tools.html links apps/desktop/widgets.css, apps/desktop/widgets-launcher.js, #astra-widgets-open, #astra-widgets-row, and preserves non-JS fallback", () => {
  const html = readFileSync(new URL("tools.html", siteRoot), "utf8");
  assert.match(html, /<link\s+rel="stylesheet"\s+href="apps\/desktop\/widgets\.css"\s*\/?>/);
  assert.match(html, /<script\s+type="module"\s+src="apps\/desktop\/widgets-launcher\.js"><\/script>/);
  assert.doesNotMatch(html, /<script[^>]+src="apps\/desktop\/widgets\.js"/);
  assert.match(html, /id="universe-bar"[^>]*\bhidden\b/);
  assert.match(html, /id="astra-widgets-open"[\s\S]*?\bhidden\b/);
  assert.match(html, /id="astra-widgets-row"[\s\S]*?\bhidden\b/);

  const barIdx = html.indexOf('id="universe-bar"');
  const openIdx = html.indexOf('id="astra-widgets-open"');
  const rowIdx = html.indexOf('id="astra-widgets-row"');
  const desktopIdx = html.indexOf('id="desktop"');
  assert.ok(barIdx !== -1 && openIdx > barIdx && rowIdx > openIdx && desktopIdx > rowIdx);
});

test("widgets.js is self-contained with no network or account calls", () => {
  const src = readFileSync(new URL("apps/desktop/widgets.js", siteRoot), "utf8");
  assert.doesNotMatch(src, /\bfetch\s*\(/);
  assert.doesNotMatch(src, /XMLHttpRequest/);
  assert.doesNotMatch(src, /WebSocket/);
  assert.doesNotMatch(src, /sendBeacon/);
  assert.doesNotMatch(src, /\bnew\s+Audio\b|AudioContext|Notification\s*\(/);
});

test("sanitizePrefs, createDefaultPrefs, and moveOrder handle defaults and invalid input", () => {
  const defaults = createDefaultPrefs();
  assert.deepEqual(defaults.order, [...WIDGET_IDS]);
  assert.deepEqual(defaults.enabled, { clock: false, calendar: false, timer: false });
  assert.equal(defaults.timerMinutes, 25);

  const sanitized = sanitizePrefs({
    order: ["timer", "bogus", "timer", "clock"],
    enabled: { clock: true, calendar: "yes", timer: 1 },
    timerMinutes: 999,
  });
  assert.deepEqual(sanitized.order, ["timer", "clock", "calendar"]);
  assert.deepEqual(sanitized.enabled, { clock: true, calendar: false, timer: false });
  assert.equal(sanitized.timerMinutes, 120);

  assert.deepEqual(moveOrder(["clock", "calendar", "timer"], "clock", -1), [
    "clock",
    "calendar",
    "timer",
  ]);
  assert.deepEqual(moveOrder(["clock", "calendar", "timer"], "timer", -1), [
    "clock",
    "timer",
    "calendar",
  ]);
  assert.deepEqual(moveOrder(["clock", "calendar", "timer"], "clock", 1), [
    "calendar",
    "clock",
    "timer",
  ]);
});

test("clock, calendar, and countdown helpers compute accurate values", () => {
  const d = new Date(2026, 11, 24, 15, 30, 0); // 3:30:00 PM
  const angles = getClockAngles(d);
  assert.equal(angles.hourDeg, 105);
  assert.equal(angles.minuteDeg, 180);
  assert.equal(angles.secondDeg, 0);

  const formatted = formatDigitalTime(d);
  assert.equal(formatted.timeText, "03:30:00 PM");
  assert.equal(formatted.dateText, "Thu, Dec 24");

  assert.deepEqual(shiftCalendarMonth(2026, 0, -1), { year: 2025, month: 11 });
  assert.deepEqual(shiftCalendarMonth(2026, 11, 1), { year: 2027, month: 0 });

  const cal = buildCalendarMonth(2026, 11, d);
  assert.equal(cal.label, "December 2026");
  assert.equal(cal.daysInMonth, 31);
  const todayCell = cal.cells.find((c) => c.day === 24);
  assert.equal(todayCell?.isToday, true);

  assert.equal(formatCountdown(0), "00:00");
  assert.equal(formatCountdown(1500), "00:02");
  assert.equal(formatCountdown(25 * 60_000), "25:00");
});

test("loadPrefs and savePrefs handle blocked and corrupt storage safely", () => {
  const blocked = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };
  const res = loadPrefs(blocked);
  assert.equal(res.storageBlocked, true);
  assert.deepEqual(res.prefs, createDefaultPrefs());
  assert.equal(savePrefs(blocked, res.prefs), false);

  const corrupt = createMemoryStorage();
  corrupt.setItem(STORAGE_KEY, "{not-valid-json");
  const corruptRes = loadPrefs(corrupt);
  assert.equal(corruptRes.storageBlocked, true);
  assert.deepEqual(corruptRes.prefs, createDefaultPrefs());
});

test("installWidgets works without Universe, defaults off, and supports picker toggle & reorder", () => {
  const env = createMockEnv();
  const storage = createMemoryStorage();

  const ctrl = installWidgets({
    doc: env.doc,
    win: env.win,
    storage,
    now: env.now,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
  });

  assert.equal(env.bar.hidden, false);
  assert.equal(env.widgetsBtn.hidden, false);
  assert.equal(env.universeBtn.hidden, true);
  assert.equal(env.row.hidden, true);
  assert.equal(env.intervals.size, 0);

  // Open picker via button click
  env.widgetsBtn.dispatchEvent({ type: "click" });
  assert.equal(ctrl.getState().pickerOpen, true);
  assert.equal(env.widgetsBtn.getAttribute("aria-expanded"), "true");

  // Toggle timer and clock on, move timer before clock
  ctrl.toggleWidget("clock", true);
  ctrl.toggleWidget("timer", true);
  ctrl.moveWidget("timer", -1);
  ctrl.moveWidget("timer", -1);

  assert.equal(env.row.hidden, false);
  assert.deepEqual(
    env.row.children.map((n) => n.dataset.widgetId),
    ["timer", "clock"],
  );
  assert.equal(env.intervals.size, 1); // clock interval running

  // Persisted to storage
  const reloaded = loadPrefs(storage);
  assert.deepEqual(reloaded.prefs.order, ["timer", "clock", "calendar"]);
  assert.deepEqual(reloaded.prefs.enabled, { clock: true, calendar: false, timer: true });

  // Escape closes picker and restores focus
  const picker = env.doc.getElementById("astra-widgets-picker");
  picker.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(ctrl.getState().pickerOpen, false);
  assert.equal(env.doc.activeElement, env.widgetsBtn);

  ctrl.destroy();
  assert.equal(env.intervals.size, 0);
});

test("calendar navigation and silent focus timer pause/reset/finish + pagehide/bfcache resume", () => {
  const env = createMockEnv();
  const storage = createMemoryStorage();

  const ctrl = installWidgets({
    doc: env.doc,
    win: env.win,
    storage,
    now: env.now,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
  });

  ctrl.toggleWidget("clock", true);
  ctrl.toggleWidget("calendar", true);
  ctrl.toggleWidget("timer", true);

  // Calendar navigation
  const calWidget = env.row.querySelector('[data-widget-id="calendar"]');
  const nextBtn = calWidget.querySelector('[aria-label="Next month"]');
  const todayBtn = calWidget.querySelector(".astra-cal-today-btn");
  assert.equal(todayBtn.textContent, "December 2026");
  nextBtn.dispatchEvent({ type: "click" });
  assert.equal(todayBtn.textContent, "January 2027");
  todayBtn.dispatchEvent({ type: "click" });
  assert.equal(todayBtn.textContent, "December 2026");

  // Timer adjust, start, pause, resume, pagehide, pageshow bfcache, finish, reset
  ctrl.setTimerMinutes(15);
  assert.equal(ctrl.getState().timer.remainingMs, 15 * 60_000);

  ctrl.startTimer();
  assert.equal(ctrl.getState().timer.status, "running");
  assert.equal(env.intervals.size, 2); // clock + timer

  env.advanceTime(5000);
  ctrl.pauseTimer();
  assert.equal(ctrl.getState().timer.status, "paused");
  assert.equal(ctrl.getState().timer.remainingMs, 15 * 60_000 - 5000);
  assert.equal(env.intervals.size, 1); // only clock

  ctrl.startTimer();
  assert.equal(env.intervals.size, 2);

  // pagehide suspends all intervals
  env.win.dispatchEvent({ type: "pagehide", persisted: true });
  assert.equal(ctrl.getState().suspended, true);
  assert.equal(env.intervals.size, 0);

  // Advance 10s while in bfcache, then resume on pageshow
  env.advanceTime(10_000);
  env.win.dispatchEvent({ type: "pageshow", persisted: true });
  assert.equal(ctrl.getState().suspended, false);
  assert.equal(env.intervals.size, 2);
  assert.equal(ctrl.getState().timer.remainingMs, 15 * 60_000 - 15_000);

  // Finish transitions to finished at 00:00
  ctrl.finishTimer();
  assert.equal(ctrl.getState().timer.status, "finished");
  assert.equal(ctrl.getState().timer.remainingMs, 0);
  assert.equal(env.intervals.size, 1); // clock still active, timer stopped

  // Reset restores configured minutes
  ctrl.resetTimer();
  assert.equal(ctrl.getState().timer.status, "idle");
  assert.equal(ctrl.getState().timer.remainingMs, 15 * 60_000);

  ctrl.destroy();
  assert.equal(env.win.listenerCount("pagehide"), 0);
  assert.equal(env.win.listenerCount("pageshow"), 0);
});

test("widgets.js has no auto-install and installWidgets guards against duplicate installation", () => {
  const src = readFileSync(new URL("apps/desktop/widgets.js", siteRoot), "utf8");
  assert.doesNotMatch(src, /DOMContentLoaded/);

  const env = createMockEnv();
  const storage = createMemoryStorage();
  const first = installWidgets({
    doc: env.doc,
    win: env.win,
    storage,
    now: env.now,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
  });
  const second = installWidgets({
    doc: env.doc,
    win: env.win,
    storage,
    now: env.now,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
  });

  assert.equal(second, first);
  assert.equal(env.win.listenerCount("pagehide"), 1);
  assert.equal(env.win.listenerCount("pageshow"), 1);

  env.widgetsBtn.dispatchEvent({ type: "click" });
  assert.equal(first.getState().pickerOpen, true);
  env.widgetsBtn.dispatchEvent({ type: "click" });
  assert.equal(first.getState().pickerOpen, false);

  first.destroy();
});

test("widgets-launcher defers load for default-off profiles, deduplicates rapid clicks, and opens on first click", async () => {
  const env = createMockEnv();
  const storage = createMemoryStorage();
  let loadCalls = 0;
  let resolveLoad;

  const launcher = installWidgetsLauncher({
    doc: env.doc,
    win: env.win,
    storage,
    now: env.now,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
    loadWidgets: () => {
      loadCalls += 1;
      return new Promise((resolve) => {
        resolveLoad = () => resolve({ installWidgets });
      });
    },
  });

  assert.equal(env.bar.hidden, false);
  assert.equal(env.widgetsBtn.hidden, false);
  assert.equal(loadCalls, 0);
  assert.equal(launcher.getController(), null);

  // Rapid clicks while import is in flight should only load once and open once
  env.widgetsBtn.dispatchEvent({ type: "click" });
  env.widgetsBtn.dispatchEvent({ type: "click" });
  env.widgetsBtn.dispatchEvent({ type: "click" });
  assert.equal(loadCalls, 1);

  resolveLoad();
  const ctrl = await launcher.ensureLoaded();
  await Promise.resolve();

  assert.ok(ctrl);
  assert.equal(ctrl.getState().pickerOpen, true);

  // Subsequent click toggles closed via widgets.js listener (no duplicate launcher listener)
  env.widgetsBtn.dispatchEvent({ type: "click" });
  assert.equal(ctrl.getState().pickerOpen, false);

  launcher.destroy();
});

test("widgets-launcher loads eagerly when a saved widget is enabled and opens picker after restore", async () => {
  const env = createMockEnv();
  const storage = createMemoryStorage();
  storage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      order: ["clock", "calendar", "timer"],
      enabled: { clock: true, calendar: false, timer: false },
      timerMinutes: 25,
    }),
  );

  assert.equal(hasEnabledSavedWidget(storage), true);

  let loadCalls = 0;
  const launcher = installWidgetsLauncher({
    doc: env.doc,
    win: env.win,
    storage,
    now: env.now,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
    loadWidgets: async () => {
      loadCalls += 1;
      return { installWidgets };
    },
  });

  assert.equal(loadCalls, 1);
  const ctrl = await launcher.ensureLoaded();
  assert.ok(ctrl);
  assert.equal(env.row.hidden, false);
  assert.equal(env.row.children.length, 1);
  assert.equal(ctrl.getState().pickerOpen, false);

  // Clicking Widgets button after restore opens picker
  env.widgetsBtn.dispatchEvent({ type: "click" });
  assert.equal(ctrl.getState().pickerOpen, true);

  launcher.destroy();
});

test("widgets-launcher handles blocked storage and recovers from failed imports", async () => {
  const env = createMockEnv();
  const blocked = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };

  assert.equal(hasEnabledSavedWidget(blocked), false);

  let attempt = 0;
  const launcher = installWidgetsLauncher({
    doc: env.doc,
    win: env.win,
    storage: blocked,
    now: env.now,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
    loadWidgets: async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error("Network failure");
      }
      return { installWidgets };
    },
  });

  assert.equal(attempt, 0);

  // First click fails import cleanly
  env.widgetsBtn.dispatchEvent({ type: "click" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(attempt, 1);
  assert.equal(launcher.getController(), null);

  // Second click retries import, succeeds, and opens picker
  env.widgetsBtn.dispatchEvent({ type: "click" });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(attempt, 2);
  const ctrl = launcher.getController();
  assert.ok(ctrl);
  assert.equal(ctrl.getState().storageBlocked, true);
  assert.equal(ctrl.getState().pickerOpen, true);

  launcher.destroy();
});
