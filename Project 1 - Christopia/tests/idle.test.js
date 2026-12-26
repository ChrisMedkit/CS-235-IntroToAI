import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { installWidgets, STORAGE_KEY } from "../apps/desktop/widgets.js";

const siteRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../");

function runScriptHarness(bodyCode) {
  const runner = `
    const loaded = [];
    const intervals = new Map();
    let nextIntervalId = 1;
    const timeouts = [];
    let nextTimeoutId = 1;
    const docListeners = new Map();
    const winListeners = new Map();
    const motionListeners = [];
    let audioSuspendCalls = 0;
    let audioResumeCalls = 0;
    let audioState = "running";
    let audioCreated = 0;
    let sparkles = [];
    let closestCalls = 0;

    function createListenerBag(map) {
      return {
        add(type, fn) {
          if (!map.has(type)) map.set(type, new Set());
          map.get(type).add(fn);
        },
        remove(type, fn) {
          map.get(type)?.delete(fn);
        },
        dispatch(type, event = {}) {
          for (const fn of [...(map.get(type) || [])]) {
            fn(event);
          }
        },
        count(type) {
          return map.get(type)?.size ?? 0;
        },
      };
    }

    const docBag = createListenerBag(docListeners);
    const winBag = createListenerBag(winListeners);

    function makeNode(tag = "div") {
      const attrs = new Map();
      const classes = new Set();
      const node = {
        tagName: String(tag).toUpperCase(),
        id: "",
        className: "",
        hidden: false,
        textContent: "",
        dateTime: "",
        dataset: {},
        children: [],
        style: {
          setProperty(k, v) { this[k] = v; },
        },
        classList: {
          add(c) { classes.add(c); },
          remove(c) { classes.delete(c); },
          toggle(c, force) {
            if (force === undefined) {
              if (classes.has(c)) { classes.delete(c); return false; }
              classes.add(c); return true;
            }
            if (force) classes.add(c);
            else classes.delete(c);
            return Boolean(force);
          },
          contains(c) { return classes.has(c); },
        },
        setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === "class") this.className = String(v);
      },
        getAttribute(k) { return attrs.get(k) ?? null; },
        addEventListener(type, fn) {
          node._listeners ??= new Map();
          if (!node._listeners.has(type)) node._listeners.set(type, new Set());
          node._listeners.get(type).add(fn);
        },
        dispatchEvent(evt) {
          for (const fn of [...(node._listeners?.get(evt.type) || [])]) fn(evt);
        },
        remove() {
          sparkles = sparkles.filter((s) => s !== node);
        },
        append(...items) {
          for (const item of items) {
            if (item && typeof item === "object") {
              node.children.push(item);
              if (item.className === "sparkle") sparkles.push(item);
            }
          }
        },
        replaceChildren(...items) {
          node.children = items;
        },
        contains(other) {
          return other === node || node.children.includes(other);
        },
        closest() {
          closestCalls += 1;
          return null;
        },
        querySelector(sel) {
          if (sel === ".random-page" || sel === ".sound-toggle") return makeNode("button");
          return null;
        },
        querySelectorAll(sel) {
          if (sel === ".sparkle") return [...sparkles];
          return [];
        },
        focus() {},
      };
      return node;
    }

    const docEl = makeNode("html");
    const bodyEl = makeNode("body");
    bodyEl.dataset.root = "";

    let motionMatches = false;
    const motionQuery = {
      get matches() { return motionMatches; },
      addEventListener(type, fn) { if (type === "change") motionListeners.push(fn); },
    };

    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.setInterval = (fn, ms) => {
      const id = nextIntervalId++;
      intervals.set(id, { fn, ms });
      return id;
    };
    globalThis.clearInterval = (id) => {
      intervals.delete(id);
    };
    globalThis.setTimeout = (fn, ms) => {
      const id = nextTimeoutId++;
      timeouts.push({ id, fn, ms });
      return id;
    };
    globalThis.clearTimeout = () => {};
    globalThis.AudioContext = class {
      constructor() { audioCreated += 1; }
      get state() { return audioState; }
      get currentTime() { return 0; }
      get destination() { return {}; }
      createOscillator() {
        return {
          type: "sine",
          frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect(x) { return x; },
          start() {},
          stop() {},
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect(x) { return x; },
        };
      }
      suspend() { audioSuspendCalls += 1; audioState = "suspended"; return Promise.resolve(); }
      resume() { audioResumeCalls += 1; audioState = "running"; return Promise.resolve(); }
    };
    globalThis.location = { href: "https://example.test/tools.html", pathname: "/tools.html" };
    globalThis.localStorage = { getItem: () => null, setItem() {} };
    globalThis.window = {
      matchMedia: () => motionQuery,
      addEventListener: winBag.add,
      removeEventListener: winBag.remove,
    };
    globalThis.document = {
      title: "Christopia: Tools",
      readyState: "complete",
      hidden: false,
      visibilityState: "visible",
      documentElement: docEl,
      body: bodyEl,
      addEventListener: docBag.add,
      removeEventListener: docBag.remove,
      getElementById(id) {
        for (const child of bodyEl.children) {
          if (child.id === id) return child;
        }
        return null;
      },
      querySelector(sel) {
        if (sel === ".sound-toggle") return makeNode("button");
        return null;
      },
      querySelectorAll(sel) {
        if (sel === ".sparkle") return [...sparkles];
        return [];
      },
      createElement: makeNode,
    };

    ${bodyCode}
  `;

  const out = execFileSync(process.execPath, ["--input-type=module", "-e", runner], {
    cwd: siteRoot,
    encoding: "utf8",
  });
  return JSON.parse(out.trim());
}

test("script.js defers non-vital startup, pauses on hidden/bfcache, and resumes without duplicate listeners", () => {
  const result = runScriptHarness(`
    document.hidden = true;
    document.visibilityState = "hidden";
    await import("./core/shell/script.js");

    docBag.dispatch("DOMContentLoaded");
    const afterDomReady = {
      hasStartMenu: Boolean(document.getElementById("start-menu")),
      isIdle: docEl.classList.contains("is-idle"),
      intervalCount: intervals.size,
      deferredTimeouts: timeouts.length,
    };

    // Run deferred non-vital startup tasks (initStickers, renderServices, initSparkles)
    for (const t of timeouts.splice(0)) {
      await t.fn();
    }

    // Dispatching DOMContentLoaded again must not duplicate listeners or intervals
    docBag.dispatch("DOMContentLoaded");

    // Becoming visible starts exactly 1 clock interval and clears is-idle
    document.hidden = false;
    document.visibilityState = "visible";
    docBag.dispatch("visibilitychange");
    const afterShow = {
      isIdle: docEl.classList.contains("is-idle"),
      intervalCount: intervals.size,
    };

    // Click/pointerover when sound is off must not touch closest() or AudioContext
    docBag.dispatch("click", { target: makeNode("div") });
    docBag.dispatch("pointerover", { target: makeNode("div"), relatedTarget: null });
    const afterMutedEvents = { closestCalls, audioCreated };

    // Mouse movement spawns a sparkle when visible & motion allowed
    docBag.dispatch("pointermove", { pointerType: "mouse", timeStamp: 100, clientX: 10, clientY: 20 });
    const sparklesWhenVisible = sparkles.length;

    // pagehide pauses clock, clears sparkles, and sets is-idle
    winBag.dispatch("pagehide", { persisted: true });
    const afterPagehide = {
      isIdle: docEl.classList.contains("is-idle"),
      intervalCount: intervals.size,
      sparklesLeft: sparkles.length,
    };

    // pageshow (bfcache restore) resumes cleanly with 1 interval and 1 listener each
    winBag.dispatch("pageshow", { persisted: true });
    winBag.dispatch("pageshow", { persisted: true });
    const afterPageshow = {
      isIdle: docEl.classList.contains("is-idle"),
      intervalCount: intervals.size,
      visListeners: docBag.count("visibilitychange"),
      pagehideListeners: winBag.count("pagehide"),
      pageshowListeners: winBag.count("pageshow"),
      pointermoveListeners: docBag.count("pointermove"),
    };

    // Reduced motion change removes pointermove listener and prevents sparkles
    motionMatches = true;
    for (const fn of motionListeners) fn({ matches: true });
    docBag.dispatch("pointermove", { pointerType: "mouse", timeStamp: 200, clientX: 30, clientY: 40 });
    const afterReducedMotion = {
      sparklesCount: sparkles.length,
      pointermoveListeners: docBag.count("pointermove"),
    };

    console.log(JSON.stringify({
      afterDomReady,
      afterShow,
      afterMutedEvents,
      sparklesWhenVisible,
      afterPagehide,
      afterPageshow,
      afterReducedMotion,
    }));
  `);

  assert.equal(result.afterDomReady.hasStartMenu, true);
  assert.equal(result.afterDomReady.isIdle, true);
  assert.equal(result.afterDomReady.intervalCount, 0);
  assert.ok(result.afterDomReady.deferredTimeouts >= 1);

  assert.equal(result.afterShow.isIdle, false);
  assert.equal(result.afterShow.intervalCount, 1);

  assert.equal(result.afterMutedEvents.closestCalls, 0);
  assert.equal(result.afterMutedEvents.audioCreated, 0);

  assert.equal(result.sparklesWhenVisible, 1);

  assert.equal(result.afterPagehide.isIdle, true);
  assert.equal(result.afterPagehide.intervalCount, 0);
  assert.equal(result.afterPagehide.sparklesLeft, 0);

  assert.equal(result.afterPageshow.isIdle, false);
  assert.equal(result.afterPageshow.intervalCount, 1);
  assert.equal(result.afterPageshow.visListeners, 1);
  assert.equal(result.afterPageshow.pagehideListeners, 1);
  assert.equal(result.afterPageshow.pageshowListeners, 1);
  assert.equal(result.afterPageshow.pointermoveListeners, 1);

  assert.equal(result.afterReducedMotion.sparklesCount, 0);
  assert.equal(result.afterReducedMotion.pointermoveListeners, 0);
});

function createWidgetLifecycleEnv() {
  const intervals = new Map();
  let nextId = 1;
  let nowMs = Date.UTC(2026, 11, 24, 10, 0, 0);
  const docListeners = new Map();
  const winListeners = new Map();

  function addListener(map, type, fn, opts) {
    if (opts?.signal?.aborted) return;
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(fn);
    opts?.signal?.addEventListener?.("abort", () => map.get(type)?.delete(fn), { once: true });
  }

  function makeNode(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      id: "",
      className: "",
      hidden: false,
      disabled: false,
      open: false,
      checked: false,
      textContent: "",
      dataset: {},
      children: [],
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === "class") this.className = String(v);
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(type, fn, opts) { addListener(listeners, type, fn, opts); },
      dispatchEvent(evt) { for (const fn of [...(listeners.get(evt.type) || [])]) fn(evt); },
      append(...items) { this.children.push(...items.filter((x) => x && typeof x === "object")); },
      replaceChildren(...items) { this.children = items.filter((x) => x && typeof x === "object"); },
      querySelector(sel) {
        if (sel.startsWith(".")) {
          const cls = sel.slice(1);
          for (const child of this.children) {
            if (String(child.className || "").split(/\s+/).includes(cls)) return child;
            const nested = child.querySelector?.(sel);
            if (nested) return nested;
          }
        }
        return null;
      },
      showModal() { this.open = true; },
      close() { this.open = false; },
      focus() {},
    };
    return node;
  }

  const openBtn = makeNode("button");
  openBtn.id = "astra-widgets-open";
  const rowEl = makeNode("div");
  rowEl.id = "astra-widgets-row";
  const barEl = makeNode("div");
  barEl.id = "universe-bar";
  const bodyEl = makeNode("body");

  const doc = {
    hidden: false,
    visibilityState: "visible",
    body: bodyEl,
    createElement: makeNode,
    createElementNS: (_ns, tag) => makeNode(tag),
    getElementById(id) {
      if (id === "astra-widgets-open") return openBtn;
      if (id === "astra-widgets-row") return rowEl;
      if (id === "universe-bar") return barEl;
      return bodyEl.children.find((c) => c.id === id) ?? null;
    },
    addEventListener(type, fn, opts) { addListener(docListeners, type, fn, opts); },
    dispatchEvent(evt) { for (const fn of [...(docListeners.get(evt.type) || [])]) fn(evt); },
    listenerCount(type) { return docListeners.get(type)?.size ?? 0; },
  };

  const win = {
    setInterval(fn, ms) { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
    clearInterval(id) { intervals.delete(id); },
    addEventListener(type, fn, opts) { addListener(winListeners, type, fn, opts); },
    dispatchEvent(evt) { for (const fn of [...(winListeners.get(evt.type) || [])]) fn(evt); },
    listenerCount(type) { return winListeners.get(type)?.size ?? 0; },
  };

  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };

  return {
    doc,
    win,
    storage,
    intervals,
    now: () => nowMs,
    advanceTime: (ms) => { nowMs += ms; },
  };
}

test("widgets.js suspends on hidden tabs, ignores pageshow while hidden, and cleans up listeners", () => {
  const env = createWidgetLifecycleEnv();
  env.storage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      order: ["clock", "calendar", "timer"],
      enabled: { clock: true, calendar: true, timer: true },
      timerMinutes: 10,
    }),
  );

  // Start hidden: 0 intervals should be created
  env.doc.hidden = true;
  env.doc.visibilityState = "hidden";
  const ctrl = installWidgets({
    doc: env.doc,
    win: env.win,
    storage: env.storage,
    now: env.now,
    setInterval: env.win.setInterval,
    clearInterval: env.win.clearInterval,
  });

  assert.equal(ctrl.getState().suspended, true);
  assert.equal(env.intervals.size, 0);

  // pageshow while still hidden must stay suspended
  env.win.dispatchEvent({ type: "pageshow", persisted: true });
  assert.equal(ctrl.getState().suspended, true);
  assert.equal(env.intervals.size, 0);

  // Becoming visible resumes clock
  env.doc.hidden = false;
  env.doc.visibilityState = "visible";
  env.doc.dispatchEvent({ type: "visibilitychange" });
  assert.equal(ctrl.getState().suspended, false);
  assert.equal(env.intervals.size, 1);

  // Start timer -> 2 intervals; hide tab -> 0 intervals
  ctrl.startTimer();
  assert.equal(env.intervals.size, 2);
  env.doc.hidden = true;
  env.doc.visibilityState = "hidden";
  env.doc.dispatchEvent({ type: "visibilitychange" });
  assert.equal(ctrl.getState().suspended, true);
  assert.equal(env.intervals.size, 0);

  // Advance 5s while hidden, then return -> timer catches up and 2 intervals resume
  env.advanceTime(5000);
  env.doc.hidden = false;
  env.doc.visibilityState = "visible";
  env.doc.dispatchEvent({ type: "visibilitychange" });
  assert.equal(ctrl.getState().suspended, false);
  assert.equal(env.intervals.size, 2);
  assert.equal(ctrl.getState().timer.remainingMs, 10 * 60_000 - 5000);

  // Re-opening picker / reordering does not duplicate lifecycle listeners
  ctrl.openPicker();
  ctrl.moveWidget("timer", -1);
  ctrl.moveWidget("clock", 1);
  assert.equal(env.doc.listenerCount("visibilitychange"), 1);
  assert.equal(env.win.listenerCount("pagehide"), 1);
  assert.equal(env.win.listenerCount("pageshow"), 1);

  ctrl.destroy();
  assert.equal(env.intervals.size, 0);
  assert.equal(env.doc.listenerCount("visibilitychange"), 0);
  assert.equal(env.win.listenerCount("pagehide"), 0);
  assert.equal(env.win.listenerCount("pageshow"), 0);
});

test("style.css pauses infinite animations when idle, respects reduced motion, and sets containment", () => {
  const css = readFileSync(resolve(siteRoot, "shared/styles/style.css"), "utf8");
  assert.match(css, /\.is-idle\s+\.splash[\s\S]*animation-play-state:\s*paused\s*!important/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.tool-card[\s\S]*transition:\s*none/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.sparkle[\s\S]*animation:\s*none/);
  assert.match(css, /\.tool-card\s*\{[\s\S]*contain:\s*layout style/);
  assert.match(css, /\.sticker-layer\s*\{[\s\S]*contain:\s*layout style paint/);
});
