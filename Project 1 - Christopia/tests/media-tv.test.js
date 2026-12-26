// Unit tests for apps/media/tv.js. Run: node --test tests/media-tv.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, TV_CHANNELS } from "../apps/media/tv.js";

function createMockCanvasCtx() {
  const noop = () => {};
  const grad = () => ({ addColorStop: noop });
  return {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    calls: 0,
    createLinearGradient: grad,
    createRadialGradient: grad,
    fillRect() {
      this.calls += 1;
    },
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    fill: noop,
    stroke: noop,
  };
}

function createMockClassList() {
  const set = new Set();
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    toggle: (name, force) => {
      if (force === undefined) {
        if (set.has(name)) set.delete(name);
        else set.add(name);
      } else if (force) {
        set.add(name);
      } else {
        set.delete(name);
      }
      return set.has(name);
    },
    contains: (name) => set.has(name),
  };
}

function createMockEnv({ reducedMotion = false } = {}) {
  let nextRafId = 1;
  const rafQueue = new Map();
  const createdUrls = [];
  const revokedUrls = [];
  const motionListeners = new Set();

  const mediaQuery = {
    matches: reducedMotion,
    addEventListener(type, fn) {
      if (type === "change") motionListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === "change") motionListeners.delete(fn);
    },
    triggerChange(next) {
      this.matches = next;
      for (const fn of motionListeners) fn({ matches: next });
    },
  };

  const mockWin = {
    matchMedia: () => mediaQuery,
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    URL: {
      createObjectURL(file) {
        const url = `blob:mock-${createdUrls.length + 1}-${file.name}`;
        createdUrls.push(url);
        return url;
      },
      revokeObjectURL(url) {
        revokedUrls.push(url);
      },
    },
  };

  function makeElement(tagName) {
    const listeners = new Map();
    const attrs = new Map();
    const classSet = new Set();
    const classList = {
      add: (...names) => names.forEach((n) => classSet.add(n)),
      remove: (...names) => names.forEach((n) => classSet.delete(n)),
      toggle: (name, force) => {
        if (force === undefined) {
          if (classSet.has(name)) classSet.delete(name);
          else classSet.add(name);
        } else if (force) {
          classSet.add(name);
        } else {
          classSet.delete(name);
        }
        return classSet.has(name);
      },
      contains: (name) => classSet.has(name),
    };
    const el = {
      tagName: tagName.toUpperCase(),
      children: [],
      dataset: {},
      classList,
      get className() {
        return [...classSet].join(" ");
      },
      set className(val) {
        classSet.clear();
        for (const token of String(val).split(/\s+/).filter(Boolean)) {
          classSet.add(token);
        }
      },
      hidden: false,
      disabled: false,
      muted: false,
      autoplay: false,
      paused: true,
      playsInline: false,
      controls: false,
      src: "",
      value: "",
      volume: 1,
      currentTime: 0,
      duration: 120,
      files: [],
      textContent: "",
      ownerDocument: null,
      _ctx: null,
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      appendChild(node) {
        el.children.push(node);
        return node;
      },
      replaceChildren(...nodes) {
        el.children = [...nodes];
      },
      setAttribute(name, val) {
        attrs.set(name, String(val));
      },
      getAttribute(name) {
        return attrs.get(name) ?? null;
      },
      removeAttribute(name) {
        attrs.delete(name);
        if (name === "src") el.src = "";
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatchEvent(type, extra = {}) {
        const event = { type, target: el, preventDefault() {}, ...extra };
        for (const fn of listeners.get(type) ?? []) fn(event);
      },
      click() {
        if (!el.disabled) el.dispatchEvent("click");
      },
      getContext(kind) {
        if (kind === "2d") {
          el._ctx = el._ctx || createMockCanvasCtx();
          return el._ctx;
        }
        return null;
      },
      play() {
        el.paused = false;
        return Promise.resolve();
      },
      pause() {
        el.paused = true;
      },
      load() {},
      listenerCount(type) {
        return listeners.get(type)?.size ?? 0;
      },
    };
    return el;
  }

  const mockDoc = {
    defaultView: mockWin,
    createElement: (tag) => {
      const el = makeElement(tag);
      el.ownerDocument = mockDoc;
      return el;
    },
  };

  const root = mockDoc.createElement("div");

  function findAll(node, predicate, out = []) {
    if (predicate(node)) out.push(node);
    for (const child of node.children || []) findAll(child, predicate, out);
    return out;
  }

  return {
    root,
    mockWin,
    mediaQuery,
    rafQueue,
    createdUrls,
    revokedUrls,
    findAll: (pred) => findAll(root, pred),
  };
}

test("TV_CHANNELS defines 3 procedural channels and 1 local video channel", () => {
  assert.equal(TV_CHANNELS.length, 4);
  const procedural = TV_CHANNELS.filter((c) => c.kind === "procedural");
  const video = TV_CHANNELS.filter((c) => c.kind === "video");
  assert.equal(procedural.length, 3);
  assert.equal(video.length, 1);
  assert.deepEqual(
    procedural.map((c) => c.id),
    ["train", "ocean", "astro"],
  );
  assert.equal(video[0].id, "local");
});

test("mount validates root and returns { suspend, resume, destroy }", () => {
  assert.throws(() => mount({}), TypeError);
  const env = createMockEnv();
  const handle = mount({ root: env.root });
  assert.equal(typeof handle.suspend, "function");
  assert.equal(typeof handle.resume, "function");
  assert.equal(typeof handle.destroy, "function");
  assert.ok(env.root.children.length > 0);
  handle.destroy();
  assert.equal(env.root.children.length, 0);
});

test("channel switching, power toggle, and VHS FX toggle work cleanly", () => {
  const env = createMockEnv();
  const notifications = [];
  const handle = mount({
    root: env.root,
    notify: (msg, level) => notifications.push({ msg, level }),
  });

  const buttons = env.findAll((n) => n.tagName === "BUTTON");
  const powerBtn = buttons.find((b) => b.textContent === "Power");
  const vhsBtn = buttons.find((b) => b.textContent === "VHS FX");
  const oceanBtn = buttons.find((b) => b.dataset.channel === "ocean");
  const screenWell = env.findAll((n) => n.classList?.contains("tv-screen-well"))[0];

  assert.equal(powerBtn.getAttribute("aria-pressed"), "true");
  assert.equal(vhsBtn.getAttribute("aria-pressed"), "true");
  assert.ok(screenWell.classList.contains("is-vhs"));

  // Switch to Ocean channel
  oceanBtn.click();
  assert.equal(oceanBtn.getAttribute("aria-pressed"), "true");
  assert.ok(notifications.some((n) => n.msg.includes("Abyssal Probe")));

  // Toggle VHS FX off
  vhsBtn.click();
  assert.equal(vhsBtn.getAttribute("aria-pressed"), "false");
  assert.ok(!screenWell.classList.contains("is-vhs"));

  // Power off cancels rAF and disables channel buttons
  assert.ok(env.rafQueue.size > 0);
  powerBtn.click();
  assert.equal(powerBtn.getAttribute("aria-pressed"), "false");
  assert.equal(env.rafQueue.size, 0);
  assert.equal(oceanBtn.disabled, true);

  // Power back on
  powerBtn.click();
  assert.equal(powerBtn.getAttribute("aria-pressed"), "true");
  assert.equal(oceanBtn.disabled, false);

  handle.destroy();
});

test("reduced motion is static by default without scheduling rAF loop", () => {
  const env = createMockEnv({ reducedMotion: true });
  const handle = mount({ root: env.root });

  const canvas = env.findAll((n) => n.tagName === "CANVAS")[0];
  const playBtn = env
    .findAll((n) => n.tagName === "BUTTON")
    .find((b) => b.textContent === "Play" || b.textContent === "Pause");

  assert.equal(env.rafQueue.size, 0, "must not start rAF loop under reduced motion");
  assert.ok(canvas._ctx.calls > 0, "still renders static frame to canvas");
  assert.equal(playBtn.textContent, "Play");
  assert.equal(playBtn.getAttribute("aria-pressed"), "false");

  handle.destroy();
});

test("local video channel uses objectURL locally, never autoplays audio, and revokes URLs", () => {
  const env = createMockEnv();
  const notifications = [];
  const handle = mount({
    root: env.root,
    notify: (msg, level) => notifications.push({ msg, level }),
  });

  const fileInput = env.findAll((n) => n.tagName === "INPUT" && n.type === "file")[0];
  const video = env.findAll((n) => n.tagName === "VIDEO")[0];
  const ejectBtn = env.findAll((n) => n.tagName === "BUTTON").find((b) => b.textContent === "Eject");

  // Reject non-video file
  fileInput.files = [{ name: "notes.txt", type: "text/plain" }];
  fileInput.dispatchEvent("change");
  assert.equal(env.createdUrls.length, 0);
  assert.ok(notifications.some((n) => n.level === "error"));

  // Load first valid video
  fileInput.files = [{ name: "clip1.mp4", type: "video/mp4" }];
  fileInput.dispatchEvent("change");
  assert.equal(env.createdUrls.length, 1);
  assert.equal(video.src, env.createdUrls[0]);
  assert.equal(video.autoplay, false);
  assert.equal(video.muted, true);
  assert.equal(video.paused, true);

  // Load second video -> revokes first URL
  fileInput.files = [{ name: "clip2.webm", type: "video/webm" }];
  fileInput.dispatchEvent("change");
  assert.equal(env.createdUrls.length, 2);
  assert.deepEqual(env.revokedUrls, [env.createdUrls[0]]);

  // Eject -> revokes second URL and clears src
  ejectBtn.click();
  assert.deepEqual(env.revokedUrls, [env.createdUrls[0], env.createdUrls[1]]);
  assert.equal(video.src, "");

  handle.destroy();
});

test("suspend, resume, and destroy manage rAF, video, and objectURL cleanup idempotently", () => {
  const env = createMockEnv();
  const handle = mount({ root: env.root });

  assert.ok(env.rafQueue.size > 0);
  handle.suspend();
  assert.equal(env.rafQueue.size, 0);

  handle.resume();
  assert.ok(env.rafQueue.size > 0);

  // Load a local video and start playing it, then suspend
  const fileInput = env.findAll((n) => n.tagName === "INPUT" && n.type === "file")[0];
  const video = env.findAll((n) => n.tagName === "VIDEO")[0];
  const playBtn = env
    .findAll((n) => n.tagName === "BUTTON")
    .find((b) => b.textContent === "Play" || b.textContent === "Pause");

  fileInput.files = [{ name: "home-movie.mp4", type: "video/mp4" }];
  fileInput.dispatchEvent("change");
  playBtn.click();
  assert.equal(video.paused, false);

  handle.suspend();
  assert.equal(video.paused, true);

  handle.destroy();
  handle.destroy(); // idempotent
  assert.equal(env.rafQueue.size, 0);
  assert.equal(video.src, "");
  assert.deepEqual(env.revokedUrls, [env.createdUrls[0]]);
  assert.equal(env.root.children.length, 0);
});

test("setReducedMotion and reducedMotion option freeze procedural channels, allow explicit Play, honor preference changes, and preserve local tape playback", () => {
  // 1. Mount with reducedMotion: true override even when mediaQuery.matches is false
  const env = createMockEnv({ reducedMotion: false });
  const handle = mount({ root: env.root, reducedMotion: true });

  const getPlayBtn = () =>
    env
      .findAll((n) => n.tagName === "BUTTON")
      .find((b) => b.textContent === "Play" || b.textContent === "Pause");

  assert.equal(env.rafQueue.size, 0, "starts frozen when mounted with reducedMotion: true");
  assert.equal(getPlayBtn().textContent, "Play");
  assert.equal(getPlayBtn().getAttribute("aria-pressed"), "false");

  // Explicit Play still works in reduced mode
  getPlayBtn().click();
  assert.ok(env.rafQueue.size > 0, "explicit Play starts rAF loop in reduced mode");
  assert.equal(getPlayBtn().textContent, "Pause");
  assert.equal(getPlayBtn().getAttribute("aria-pressed"), "true");

  // Switching to Standard motion then back to Reduced motion freezes procedural channel immediately
  handle.setReducedMotion(false);
  assert.ok(env.rafQueue.size > 0);
  handle.setReducedMotion(true);
  assert.equal(env.rafQueue.size, 0, "setReducedMotion(true) freezes procedural channel immediately");
  assert.equal(getPlayBtn().textContent, "Play");
  assert.equal(getPlayBtn().getAttribute("aria-pressed"), "false");

  // Preference change to standard motion allows channel switch auto-play, and back to reduce freezes it
  env.mediaQuery.triggerChange(false);
  const oceanBtn = env.findAll((n) => n.tagName === "BUTTON").find((b) => b.dataset.channel === "ocean");
  oceanBtn.click();
  assert.ok(env.rafQueue.size > 0, "procedural channel plays under standard motion");

  env.mediaQuery.triggerChange(true);
  assert.equal(env.rafQueue.size, 0, "preference change to reduce freezes procedural channel");
  assert.equal(getPlayBtn().textContent, "Play");

  // Local tape playback rules are preserved across reduced motion toggles
  const fileInput = env.findAll((n) => n.tagName === "INPUT" && n.type === "file")[0];
  const video = env.findAll((n) => n.tagName === "VIDEO")[0];
  fileInput.files = [{ name: "tape.mp4", type: "video/mp4" }];
  fileInput.dispatchEvent("change");
  assert.equal(video.paused, true, "local tape never autoplays");

  getPlayBtn().click();
  assert.equal(video.paused, false, "explicit Play starts local tape");
  assert.equal(getPlayBtn().textContent, "Pause");

  handle.setReducedMotion(false);
  handle.setReducedMotion(true);
  assert.equal(video.paused, false, "toggling reduced motion does not pause local tape playback");
  assert.equal(getPlayBtn().textContent, "Pause");

  handle.destroy();
  // Calling setReducedMotion after destroy is a safe no-op
  handle.setReducedMotion(false);
});
