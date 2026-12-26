// Unit tests for apps/media/music.js. Run: node --test tests/media-music.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, formatTime, getVirtualCds, SKINS } from "../apps/media/music.js";
import { stations } from "../apps/media/soundtrack.js";

function createMockElement(tagName, doc) {
  const target = new EventTarget();
  const attrs = new Map();
  const dataset = {};
  let _innerHTML = "";
  let _textContent = "";
  let _value = "";
  let _disabled = false;
  const children = [];

  const el = {
    tagName: tagName.toUpperCase(),
    ownerDocument: doc,
    dataset,
    className: "",
    tabIndex: 0,
    width: 240,
    height: 36,
    children,
    files: [],
    style: {},
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k.startsWith("data-")) {
        const key = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        dataset[key] = String(v);
      }
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    appendChild(child) {
      children.push(child);
      child.parentElement = el;
      return child;
    },
    addEventListener(type, fn, opts) {
      target.addEventListener(type, fn, opts);
    },
    removeEventListener(type, fn, opts) {
      target.removeEventListener(type, fn, opts);
    },
    dispatchEvent(evt) {
      if (!evt.target) Object.defineProperty(evt, "target", { value: el, configurable: true });
      return target.dispatchEvent(evt);
    },
    closest(selector) {
      const m = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (m) {
        const [, attr] = m;
        if (attrs.has(attr)) return el;
      }
      return el.parentElement?.closest?.(selector) || null;
    },
    getContext() {
      return {
        fillStyle: "",
        clearRect() {},
        fillRect() {},
      };
    },
    click() {
      const evt = new Event("click", { bubbles: true, cancelable: true });
      Object.defineProperty(evt, "target", { value: el, configurable: true });
      // Bubble up to deck/root
      let cur = el;
      while (cur) {
        cur.dispatchEvent(evt);
        cur = cur.parentElement;
      }
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(html) {
      _innerHTML = String(html);
      if (_innerHTML === "") {
        children.length = 0;
      }
    },
    get textContent() {
      return _textContent;
    },
    set textContent(v) {
      _textContent = String(v);
    },
    get value() {
      return _value;
    },
    set value(v) {
      _value = String(v);
    },
    get disabled() {
      return _disabled;
    },
    set disabled(v) {
      _disabled = Boolean(v);
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      // Parse lightweight selectors used by music.js & tests
      const found = [];
      const attrMatch = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (!attrMatch) return found;
      const [, attr, val] = attrMatch;
      // Scan rendered HTML for matching elements and synthesize interactive proxy nodes
      const tagRe = new RegExp(`<([a-z0-9]+)([^>]*\\b${attr}(?:="([^"]*)")?[^>]*)>`, "gi");
      if (!el._proxyCache) el._proxyCache = new Map();
      let m;
      while ((m = tagRe.exec(_innerHTML)) !== null) {
        const attrVal = m[3] ?? "";
        if (val !== undefined && attrVal !== val) continue;
        const cacheKey = `${sel}::${attrVal}::${found.length}`;
        let proxy = el._proxyCache.get(cacheKey);
        if (!proxy) {
          proxy = createMockElement(m[1], doc);
          proxy.parentElement = el;
          // Extract data-* attributes
          const dataRe = /([a-z0-9-]+)="([^"]*)"/gi;
          let dm;
          while ((dm = dataRe.exec(m[2])) !== null) {
            proxy.setAttribute(dm[1], dm[2]);
          }
          el._proxyCache.set(cacheKey, proxy);
        }
        found.push(proxy);
      }
      // Also check child elements appended directly (like <section class="music-deck">)
      for (const child of children) {
        found.push(...child.querySelectorAll(sel));
      }
      return found;
    },
  };
  return el;
}

function setupTestEnv({ reducedMotion = false, docReducedMotion } = {}) {
  const docElement = {
    dataset: docReducedMotion !== undefined ? { reducedMotion: docReducedMotion } : {},
  };
  const doc = {
    documentElement: docElement,
    createElement(tag) {
      return createMockElement(tag, doc);
    },
  };
  const root = createMockElement("div", doc);

  const createdAudioInstances = [];
  class MockAudio extends EventTarget {
    constructor() {
      super();
      this.src = "";
      this.currentTime = 0;
      this.duration = 48;
      this.volume = 1;
      this.muted = false;
      this.paused = true;
      this.playCalls = 0;
      this.pauseCalls = 0;
      this.loadCalls = 0;
      createdAudioInstances.push(this);
    }
    async play() {
      this.playCalls += 1;
      this.paused = false;
    }
    pause() {
      this.pauseCalls += 1;
      this.paused = true;
    }
    load() {
      this.loadCalls += 1;
    }
    removeAttribute(name) {
      if (name === "src") this.src = "";
    }
  }

  const audioCtxInstances = [];
  class MockAudioContext {
    constructor() {
      this.state = "suspended";
      this.destination = { kind: "destination" };
      this.closed = false;
      this.resumedCount = 0;
      this.suspendedCount = 0;
      this.disconnectedCount = 0;
      audioCtxInstances.push(this);
    }
    createMediaElementSource() {
      return {
        connect() {},
        disconnect: () => {
          this.disconnectedCount += 1;
        },
      };
    }
    createAnalyser() {
      return {
        fftSize: 64,
        smoothingTimeConstant: 0.78,
        frequencyBinCount: 32,
        connect() {},
        disconnect: () => {
          this.disconnectedCount += 1;
        },
        getByteFrequencyData(arr) {
          arr.fill(128);
        },
      };
    }
    createGain() {
      return {
        gain: { value: 1 },
        connect() {},
        disconnect: () => {
          this.disconnectedCount += 1;
        },
      };
    }
    async resume() {
      this.resumedCount += 1;
      this.state = "running";
    }
    async suspend() {
      this.suspendedCount += 1;
      this.state = "suspended";
    }
    async close() {
      this.closed = true;
      this.state = "closed";
    }
  }

  const createdUrls = new Set();
  const revokedUrls = new Set();
  let urlCounter = 0;

  const prevAudio = globalThis.Audio;
  const prevAudioCtx = globalThis.AudioContext;
  const prevCreateObjectURL = URL.createObjectURL;
  const prevRevokeObjectURL = URL.revokeObjectURL;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  const prevMatchMedia = globalThis.matchMedia;
  const prevMutationObserver = globalThis.MutationObserver;

  const activeRafs = new Set();
  let rafCounter = 0;

  const motionQuery = new EventTarget();
  motionQuery.matches = Boolean(reducedMotion);
  let motionListenerCount = 0;
  const origAddEventListener = motionQuery.addEventListener.bind(motionQuery);
  const origRemoveEventListener = motionQuery.removeEventListener.bind(motionQuery);
  motionQuery.addEventListener = (type, fn, opts) => {
    if (type === "change") motionListenerCount += 1;
    return origAddEventListener(type, fn, opts);
  };
  motionQuery.removeEventListener = (type, fn, opts) => {
    if (type === "change" && motionListenerCount > 0) motionListenerCount -= 1;
    return origRemoveEventListener(type, fn, opts);
  };

  const observers = [];
  class MockMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.observed = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(target, options) {
      this.observed.push({ target, options });
    }
    disconnect() {
      this.disconnected = true;
    }
    trigger() {
      if (!this.disconnected) {
        this.callback([], this);
      }
    }
  }

  globalThis.Audio = MockAudio;
  globalThis.AudioContext = MockAudioContext;
  globalThis.matchMedia = () => motionQuery;
  globalThis.MutationObserver = MockMutationObserver;
  URL.createObjectURL = () => {
    urlCounter += 1;
    const u = `blob:christopia-test-${urlCounter}`;
    createdUrls.add(u);
    return u;
  };
  URL.revokeObjectURL = (u) => {
    revokedUrls.add(u);
  };
  globalThis.requestAnimationFrame = () => {
    rafCounter += 1;
    activeRafs.add(rafCounter);
    return rafCounter;
  };
  globalThis.cancelAnimationFrame = (id) => {
    activeRafs.delete(id);
  };

  function setDocumentReducedMotion(val) {
    if (val === undefined) {
      delete docElement.dataset.reducedMotion;
    } else {
      docElement.dataset.reducedMotion = val;
    }
    for (const obs of observers) {
      obs.trigger();
    }
  }

  function setMatchMediaReducedMotion(val) {
    motionQuery.matches = Boolean(val);
    const evt = new Event("change");
    evt.matches = motionQuery.matches;
    motionQuery.dispatchEvent(evt);
  }

  function cleanup() {
    globalThis.Audio = prevAudio;
    globalThis.AudioContext = prevAudioCtx;
    URL.createObjectURL = prevCreateObjectURL;
    URL.revokeObjectURL = prevRevokeObjectURL;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
    globalThis.matchMedia = prevMatchMedia;
    globalThis.MutationObserver = prevMutationObserver;
  }

  return {
    root,
    doc,
    createdAudioInstances,
    audioCtxInstances,
    createdUrls,
    revokedUrls,
    activeRafs,
    observers,
    getMotionListenerCount: () => motionListenerCount,
    setDocumentReducedMotion,
    setMatchMediaReducedMotion,
    cleanup,
  };
}

async function waitFor(predicate, { timeoutMs = 10000, intervalMs = 10, description = "condition" } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  if (predicate()) return;
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${description}`);
}

test("formatTime and getVirtualCds produce valid deck metadata", () => {
  assert.equal(formatTime(0), "00:00");
  assert.equal(formatTime(65.9), "01:05");
  assert.equal(formatTime(-5), "00:00");
  assert.equal(formatTime(NaN), "00:00");

  const cds = getVirtualCds();
  assert.equal(cds.length, 2);
  assert.ok(cds[0].trackIds.length >= 3);
  assert.ok(cds[1].trackIds.length >= 3);
  assert.ok(SKINS.length >= 3);
  assert.equal(stations.length, 4);
});

test("mount renders deck without autoplay or premature AudioContext", () => {
  const env = setupTestEnv();
  let handle;
  try {
    const notices = [];
    handle = mount({
      root: env.root,
      notify: (msg) => notices.push(msg),
    });

    assert.equal(typeof handle.suspend, "function");
    assert.equal(typeof handle.resume, "function");
    assert.equal(typeof handle.destroy, "function");

    // No autoplay on mount, no AudioContext created before user gesture
    assert.equal(env.createdAudioInstances.length, 1);
    assert.equal(env.createdAudioInstances[0].playCalls, 0);
    assert.equal(env.audioCtxInstances.length, 0);

    const deck = env.root.children[0];
    assert.equal(deck.dataset.state, "stopped");
    assert.equal(deck.dataset.skin, "win98-classic");
    assert.ok(deck.innerHTML.includes("CHRISTOPIA HI-FI DECK 98"));
    assert.ok(deck.innerHTML.includes("Virtual CDs"));
    assert.ok(deck.innerHTML.includes("Radio Stations (4)"));

    handle.destroy();
  } finally {
    handle?.destroy();
    env.cleanup();
  }
});

test("user gesture play synthesizes track, activates AudioContext, and suspend/resume/destroy work cleanly", async () => {
  const env = setupTestEnv();
  let handle;
  try {
    const notices = [];
    handle = mount({
      root: env.root,
      notify: (msg) => notices.push(msg),
    });

    const deck = env.root.children[0];
    const playBtn = deck.querySelector('[data-action="play-pause"]');
    playBtn.click();

    // Wait for async synthesis of the first track to complete and start playback
    await waitFor(() => deck.dataset.state === "playing", {
      description: "first track synthesis and playback start",
    });

    const audio = env.createdAudioInstances[0];
    assert.equal(env.audioCtxInstances.length, 1);
    assert.equal(env.audioCtxInstances[0].resumedCount, 1);
    assert.ok(audio.src.startsWith("blob:christopia-test-"));
    assert.equal(audio.playCalls, 1);
    assert.equal(deck.dataset.state, "playing");
    assert.ok(env.activeRafs.size > 0);

    // Suspend pauses playback and cancels spectrum animation frames
    const pauseBeforeSuspend = audio.pauseCalls;
    handle.suspend();
    assert.equal(audio.pauseCalls, pauseBeforeSuspend + 1);
    assert.equal(audio.paused, true);
    assert.equal(deck.dataset.state, "paused");
    assert.equal(env.activeRafs.size, 0);

    // Resume must NOT auto-restart playback
    handle.resume();
    assert.equal(audio.playCalls, 1);
    assert.equal(audio.paused, true);
    assert.equal(deck.dataset.state, "paused");

    // Destroy revokes URLs, closes AudioContext, disconnects nodes, clears root
    handle.destroy();
    assert.equal(env.audioCtxInstances[0].closed, true);
    assert.equal(env.audioCtxInstances[0].disconnectedCount, 3);
    for (const url of env.createdUrls) {
      assert.ok(env.revokedUrls.has(url), `expected URL ${url} to be revoked`);
    }
    assert.equal(env.root.innerHTML, "");
  } finally {
    handle?.destroy();
    env.cleanup();
  }
});

test("skin switching, mute/volume, and station selection work", () => {
  const env = setupTestEnv();
  let handle;
  try {
    const notices = [];
    handle = mount({
      root: env.root,
      notify: (msg) => notices.push(msg),
    });

    const deck = env.root.children[0];
    const skinSelect = deck.querySelector('[data-role="skin"]');
    skinSelect.value = "hifi-graphite";
    skinSelect.dispatchEvent(new Event("change"));
    assert.equal(deck.dataset.skin, "hifi-graphite");

    const muteBtn = deck.querySelector('[data-action="mute"]');
    muteBtn.click();
    assert.equal(env.createdAudioInstances[0].muted, true);

    const volInput = deck.querySelector('[data-role="volume"]');
    volInput.value = "45";
    volInput.dispatchEvent(new Event("input"));
    assert.equal(env.createdAudioInstances[0].muted, false);
    assert.ok(Math.abs(env.createdAudioInstances[0].volume - 0.45) < 0.01);

    // Switch to Radio Stations tab and verify all 4 stations render
    const stationsTab = deck.querySelector('[data-tab="stations"]');
    stationsTab.click();
    const panel = deck.querySelector('[data-role="panel"]');
    for (const st of stations) {
      assert.ok(panel.innerHTML.includes(st.name), `missing station ${st.name}`);
    }

    handle.destroy();
  } finally {
    handle?.destroy();
    env.cleanup();
  }
});

test("stale synthesis is cancelled when switching tracks mid-flight", async () => {
  const env = setupTestEnv();
  let handle;
  try {
    handle = mount({ root: env.root });
    const deck = env.root.children[0];

    const playBtn = deck.querySelector('[data-action="play-pause"]');
    const nextBtn = deck.querySelector('[data-action="next"]');

    // Start synthesizing track 0, wait until synthesis is in-flight, then switch to track 1
    playBtn.click();
    await waitFor(() => deck.dataset.state === "loading", {
      timeoutMs: 5000,
      description: "track 0 synthesis to enter loading state",
    });
    nextBtn.click();

    await waitFor(() => deck.dataset.state === "playing", {
      description: "track 1 synthesis and playback start",
    });

    const audio = env.createdAudioInstances[0];
    // Only the second track should have started playback; stale first synthesis was aborted
    assert.equal(audio.playCalls, 1);
    assert.equal(deck.dataset.state, "playing");

    handle.destroy();
  } finally {
    handle?.destroy();
    env.cleanup();
  }
});

test("local audio picker adds track to queue and revokes ObjectURL on destroy", async () => {
  const env = setupTestEnv();
  let handle;
  try {
    const notices = [];
    handle = mount({
      root: env.root,
      notify: (msg) => notices.push(msg),
    });

    const deck = env.root.children[0];
    const fileInput = deck.querySelector('[data-role="file-input"]');
    fileInput.files = [{ name: "my-demo-song.mp3", type: "audio/mpeg", size: 1024 }];
    fileInput.dispatchEvent(new Event("change"));

    await waitFor(() => deck.dataset.state === "playing", {
      timeoutMs: 5000,
      description: "local audio playback start",
    });

    assert.equal(env.createdUrls.size, 1);
    assert.equal(env.createdAudioInstances[0].playCalls, 1);
    assert.ok(notices.some((n) => n.includes("local audio file")));

    handle.destroy();
    for (const url of env.createdUrls) {
      assert.ok(env.revokedUrls.has(url));
    }
  } finally {
    handle?.destroy();
    env.cleanup();
  }
});

test("respects documentElement.dataset.reducedMotion and live changes without stopping audio", async () => {
  const env = setupTestEnv({ reducedMotion: false, docReducedMotion: "true" });
  let handle;
  try {
    handle = mount({ root: env.root });
    const deck = env.root.children[0];
    const fileInput = deck.querySelector('[data-role="file-input"]');
    fileInput.files = [{ name: "reduced-motion-demo.mp3", type: "audio/mpeg", size: 1024 }];
    fileInput.dispatchEvent(new Event("change"));

    await waitFor(() => deck.dataset.state === "playing", {
      timeoutMs: 5000,
      description: "reduced-motion local audio playback start",
    });

    const audio = env.createdAudioInstances[0];
    assert.equal(audio.playCalls, 1);
    assert.equal(audio.paused, false);
    assert.equal(deck.dataset.state, "playing");
    // Reduced mode stops spectrum animation without stopping audio
    assert.equal(env.activeRafs.size, 0);

    // Live toggle to standard motion starts spectrum animation
    env.setDocumentReducedMotion("false");
    assert.ok(env.activeRafs.size > 0);
    assert.equal(audio.paused, false);

    // Live toggle back to reduced motion cancels spectrum animation while audio keeps playing
    env.setDocumentReducedMotion("true");
    assert.equal(env.activeRafs.size, 0);
    assert.equal(audio.paused, false);
    assert.equal(deck.dataset.state, "playing");

    handle.destroy();
    assert.equal(env.observers.length, 1);
    assert.equal(env.observers[0].disconnected, true);
  } finally {
    handle?.destroy();
    env.cleanup();
  }
});

test("documentElement.dataset.reducedMotion='false' overrides system matchMedia", async () => {
  const env = setupTestEnv({ reducedMotion: true, docReducedMotion: "false" });
  let handle;
  try {
    handle = mount({ root: env.root });
    const deck = env.root.children[0];
    const fileInput = deck.querySelector('[data-role="file-input"]');
    fileInput.files = [{ name: "override-demo.mp3", type: "audio/mpeg", size: 1024 }];
    fileInput.dispatchEvent(new Event("change"));

    await waitFor(() => deck.dataset.state === "playing", {
      timeoutMs: 5000,
      description: "override local audio playback start",
    });

    assert.equal(deck.dataset.state, "playing");
    assert.ok(env.activeRafs.size > 0);

    handle.destroy();
  } finally {
    handle?.destroy();
    env.cleanup();
  }
});

test("falls back to system matchMedia in standalone mock and cleans up listeners on destroy", async () => {
  const env = setupTestEnv({ reducedMotion: true });
  let handle;
  try {
    handle = mount({ root: env.root });
    const deck = env.root.children[0];
    const fileInput = deck.querySelector('[data-role="file-input"]');
    fileInput.files = [{ name: "fallback-demo.mp3", type: "audio/mpeg", size: 1024 }];
    fileInput.dispatchEvent(new Event("change"));

    await waitFor(() => deck.dataset.state === "playing", {
      timeoutMs: 5000,
      description: "fallback local audio playback start",
    });

    const audio = env.createdAudioInstances[0];
    assert.equal(audio.paused, false);
    assert.equal(deck.dataset.state, "playing");
    assert.equal(env.activeRafs.size, 0);

    env.setMatchMediaReducedMotion(false);
    assert.ok(env.activeRafs.size > 0);

    env.setMatchMediaReducedMotion(true);
    assert.equal(env.activeRafs.size, 0);
    assert.equal(audio.paused, false);

    handle.destroy();
    assert.equal(env.observers[0].disconnected, true);
    assert.equal(env.getMotionListenerCount(), 0);
    env.setMatchMediaReducedMotion(false);
    assert.equal(env.activeRafs.size, 0);
  } finally {
    handle?.destroy();
    env.cleanup();
  }
});
