import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createExpedition,
  getPlanetConfig,
  resolveExpeditionLandmarks,
} from "../apps/universe/universe-expedition.js";

function createMockCtx() {
  return {
    fillStyle: "",
    imageSmoothingEnabled: true,
    fillRect() {},
    drawImage() {},
  };
}

function createMockDom(width = 800, height = 500) {
  let rafSeq = 1;
  const activeRafs = new Set();
  const winListeners = new Map();
  let observerDisconnected = false;

  const doc = {
    defaultView: null,
    createElement(tag) {
      const listeners = new Map();
      const children = [];
      const classes = new Set();
      const style = {};
      const dataset = {};
      const attributes = new Map();
      const ctx = tag === "canvas" ? createMockCtx() : null;

      const el = {
        tagName: tag.toUpperCase(),
        children,
        style,
        dataset,
        hidden: false,
        width: 0,
        height: 0,
        clientWidth: width,
        clientHeight: height,
        textContent: "",
        className: "",
        classList: {
          add(...names) {
            names.forEach((n) => classes.add(n));
          },
          remove(...names) {
            names.forEach((n) => classes.delete(n));
          },
          toggle(name, force) {
            if (force === undefined) {
              if (classes.has(name)) classes.delete(name);
              else classes.add(name);
            } else if (force) {
              classes.add(name);
            } else {
              classes.delete(name);
            }
          },
          contains(name) {
            return classes.has(name);
          },
        },
        ownerDocument: doc,
        append(...nodes) {
          for (const n of nodes) {
            if (n) children.push(n);
          }
        },
        replaceChildren(...nodes) {
          children.length = 0;
          el.append(...nodes);
        },
        setAttribute(k, v) {
          attributes.set(k, String(v));
          if (k === "href") el.href = String(v);
        },
        getAttribute(k) {
          return attributes.get(k) ?? null;
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
          listeners.get(type)?.delete(fn);
        },
        dispatchEvent(event) {
          const ev = {
            defaultPrevented: false,
            preventDefault() {
              this.defaultPrevented = true;
            },
            currentTarget: el,
            target: el,
            ...event,
          };
          for (const fn of listeners.get(ev.type) ?? []) {
            fn(ev);
          }
          return !ev.defaultPrevented;
        },
        click() {
          el.dispatchEvent({ type: "click" });
        },
        focus() {},
        getBoundingClientRect() {
          return { left: 0, top: 0, width, height };
        },
        getContext(kind) {
          return kind === "2d" ? ctx : null;
        },
      };
      return el;
    },
  };

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
    }
    observe() {}
    disconnect() {
      observerDisconnected = true;
    }
  }

  const win = {
    requestAnimationFrame() {
      const id = rafSeq++;
      activeRafs.add(id);
      return id;
    },
    cancelAnimationFrame(id) {
      activeRafs.delete(id);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    ResizeObserver: MockResizeObserver,
  };

  doc.defaultView = win;
  const root = doc.createElement("div");
  root.id = "universe-expedition";

  function findAll(node, predicate, out = []) {
    if (predicate(node)) out.push(node);
    for (const child of node.children ?? []) {
      findAll(child, predicate, out);
    }
    return out;
  }

  return {
    root,
    doc,
    win,
    activeRafs,
    winListeners,
    isObserverDisconnected: () => observerDisconnected,
    findAll: (predicate) => findAll(root, predicate),
  };
}

const SAMPLE_TOOLS = {
  math: [
    { id: "plotter", name: "Function Plotter", href: "math/plotter.html", summary: "Plot" },
    { id: "matrix", name: "Matrix Lab", href: "math/matrix.html", summary: "Matrix" },
    { id: "latex", name: "LaTeX Scratchpad", href: "math/latex.html", summary: "LaTeX" },
  ],
  cs: [
    { id: "sorting", name: "Sorting Visualizer", href: "cs/sorting.html", summary: "Sort" },
    { id: "graphs", name: "Graphs & Pathfinding", href: "cs/graphs.html", summary: "Graphs" },
  ],
  social: [
    { id: "forum", name: "Forum", href: "social/forum.html", summary: "Forum" },
    { id: "journal", name: "Journal", href: "social/journal.html", summary: "Journal" },
  ],
};

test("createExpedition validates root and planet arguments synchronously", () => {
  const { root } = createMockDom();
  assert.throws(() => createExpedition({ root: null, planet: { id: "math" } }), TypeError);
  assert.throws(() => createExpedition({ root, planet: null }), TypeError);
  assert.throws(() => createExpedition({ root, planet: { id: "" } }), TypeError);
});

test("createExpedition mounts math, cs, and social environments with real tool anchors, canvas, exit, and secret", () => {
  for (const [id, expectedSecret] of [
    ["math", "comet"],
    ["cs", "signal"],
    ["social", "signal"],
  ]) {
    const dom = createMockDom();
    const tools = SAMPLE_TOOLS[id];
    const exp = createExpedition({
      root: dom.root,
      planet: { id, name: id.toUpperCase(), satellites: tools },
      reducedMotion: false,
    });

    const canvases = dom.findAll((n) => n.tagName === "CANVAS");
    assert.ok(canvases.length >= 1, `${id} renders canvas`);

    const anchors = dom.findAll(
      (n) => n.tagName === "A" && typeof n.dataset?.universeTool === "string",
    );
    assert.equal(anchors.length, tools.length);
    for (let i = 0; i < tools.length; i += 1) {
      assert.equal(anchors[i].dataset.universeTool, tools[i].id);
      assert.equal(anchors[i].href, tools[i].href);
    }

    const exitBtns = dom.findAll((n) => "expeditionExit" in (n.dataset ?? {}));
    assert.equal(exitBtns.length, 1);

    const secretBtns = dom.findAll((n) => n.dataset?.expeditionSecret === expectedSecret);
    assert.equal(secretBtns.length, 1);

    exp.destroy();
  }
});

test("exit button, secret interactive scene, movement, reducedMotion, and cleanup", () => {
  const dom = createMockDom();
  let exitCount = 0;
  const secrets = [];

  const exp = createExpedition({
    root: dom.root,
    planet: { id: "math", name: "Mathematics", satellites: SAMPLE_TOOLS.math },
    reducedMotion: false,
    onExit: () => {
      exitCount += 1;
    },
    onSecret: (secretId) => {
      secrets.push(secretId);
    },
  });

  assert.ok(dom.activeRafs.size > 0, "starts rAF loop when reducedMotion is false");

  // Reduced motion toggles loop
  exp.setReducedMotion(true);
  assert.equal(dom.activeRafs.size, 0, "stops rAF loop on setReducedMotion(true)");
  const sceneEl = dom.root.children[0];
  assert.equal(sceneEl.dataset.reducedMotion, "true");

  // Keyboard & pointer movement
  const canvas = dom.findAll((n) => n.tagName === "CANVAS")[0];
  canvas.dispatchEvent({ type: "pointerdown", button: 0, clientX: 200, clientY: 220 });
  sceneEl.dispatchEvent({ type: "keydown", code: "ArrowRight" });
  sceneEl.dispatchEvent({ type: "keyup", code: "ArrowRight" });

  // D-pad movement
  const dpadUp = dom.findAll((n) => n.dataset?.expeditionDir === "up")[0];
  dpadUp.click();

  // Secret discovery & interactive scene
  const secretBtn = dom.findAll((n) => n.dataset?.expeditionSecret === "comet")[0];
  const secretDialog = dom.findAll((n) => n.className === "expedition-secret-scene")[0];
  assert.equal(secretDialog.hidden, true);
  secretBtn.click();
  assert.equal(secretDialog.hidden, false);
  assert.deepEqual(secrets, ["comet"]);

  const secretAction = dom.findAll((n) => n.dataset?.expeditionSecretAction === "comet")[0];
  secretAction.click();
  assert.ok(secretAction.textContent.includes("Verified"));

  // Exit callback
  const exitBtn = dom.findAll((n) => "expeditionExit" in (n.dataset ?? {}))[0];
  exitBtn.click();
  assert.equal(exitCount, 1);

  // Cleanup
  exp.destroy();
  assert.equal(dom.root.children.length, 0);
  assert.equal(dom.activeRafs.size, 0);
  assert.equal(dom.isObserverDisconnected(), true);
  assert.equal(dom.winListeners.get("resize")?.size ?? 0, 0);

  // Idempotent destroy
  exp.destroy();
});

test("resolveExpeditionLandmarks keeps all landmarks within narrow phone viewports without overlap", () => {
  const config = getPlanetConfig("cs");
  const manyTools = Array.from({ length: 6 }, (_, i) => ({
    id: `tool-${i}`,
    name: `Tool ${i}`,
    href: `cs/tool-${i}.html`,
  }));

  for (const [w, h] of [
    [360, 480],
    [320, 320],
    [292, 280],
  ]) {
    const resolved = resolveExpeditionLandmarks(manyTools, config, w, h);
    assert.equal(resolved.length, 7);
    const spawnX = config.spawn.x * w;
    const spawnY = config.spawn.y * h;
    for (let i = 0; i < resolved.length; i += 1) {
      const item = resolved[i];
      assert.ok(item.x >= 28 && item.x <= w - 28, `x=${item.x} within ${w}px`);
      assert.ok(item.y >= 28 && item.y <= h - 28, `y=${item.y} within ${h}px`);
      const spawnClear = Math.abs(item.x - spawnX) >= 44 || Math.abs(item.y - spawnY) >= 44;
      assert.ok(spawnClear, `item ${item.id} must not overlap player spawn at ${w}x${h}`);
      for (let j = i + 1; j < resolved.length; j += 1) {
        const other = resolved[j];
        const separated = Math.abs(item.x - other.x) >= 44 || Math.abs(item.y - other.y) >= 44;
        assert.ok(separated, `items ${item.id} and ${other.id} must not overlap at ${w}x${h}`);
      }
    }
  }
});
