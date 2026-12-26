import { test } from "node:test";
import assert from "node:assert/strict";
import {
  preferList,
  prefersReducedMotion,
  bindUniverseLinks,
} from "../apps/universe/universe-navigation.js";

function makeCapableWin(overrides = {}) {
  return {
    navigator: {
      deviceMemory: 8,
      connection: { saveData: false },
      ...overrides.navigator,
    },
    CSS:
      "CSS" in overrides
        ? overrides.CSS
        : { supports: (prop) => prop === "transform" },
    matchMedia:
      overrides.matchMedia ??
      (() => ({
        matches: false,
      })),
    document: overrides.document ?? {
      documentElement: {
        dataset: { astraMotion: "normal" },
        style: { transform: "" },
      },
    },
  };
}

function makeLink({
  toolId = "plotter",
  href = "math/plotter.html",
  target = "",
  download = false,
  origin,
  insideRoot = true,
} = {}) {
  const link = {
    dataset: toolId === null ? {} : { universeTool: toolId },
    href,
    target,
    download,
    origin,
    _insideRoot: insideRoot,
    getAttribute(name) {
      if (name === "href") return href;
      if (name === "data-universe-tool") return toolId;
      if (name === "download") return download ? "" : null;
      return null;
    },
    hasAttribute(name) {
      if (name === "download") return Boolean(download);
      return false;
    },
    closest(selector) {
      if (selector === "a[data-universe-tool]" && toolId !== null) return link;
      return null;
    },
  };
  return link;
}

function makeRoot(origin = "https://christopia.test") {
  const listeners = new Map();
  return {
    ownerDocument: {
      defaultView: {
        location: {
          origin,
          href: `${origin}/home.html`,
        },
      },
    },
    contains(node) {
      return Boolean(node?._insideRoot);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchClick({
      target,
      button = 0,
      metaKey = false,
      ctrlKey = false,
      shiftKey = false,
      altKey = false,
      defaultPrevented = false,
    }) {
      const event = {
        target,
        button,
        metaKey,
        ctrlKey,
        shiftKey,
        altKey,
        defaultPrevented,
        preventDefault() {
          event.defaultPrevented = true;
        },
      };
      for (const fn of listeners.get("click") ?? []) {
        fn(event);
      }
      return event;
    },
  };
}

test("preferList returns false on capable desktop and avoids WebGL probes", () => {
  let probedCanvas = false;
  const win = makeCapableWin({
    document: {
      createElement() {
        probedCanvas = true;
        throw new Error("should not probe canvas/WebGL");
      },
      documentElement: { style: { transform: "" } },
    },
  });
  assert.equal(preferList(win), false);
  assert.equal(probedCanvas, false);
});

test("preferList returns true on saveData, low memory <=2 GB, missing CSS transform, or width <=600", () => {
  assert.equal(preferList(undefined), true);

  assert.equal(
    preferList(makeCapableWin({ navigator: { deviceMemory: 8, connection: { saveData: true } } })),
    true,
  );

  assert.equal(preferList(makeCapableWin({ navigator: { deviceMemory: 2 } })), true);
  assert.equal(preferList(makeCapableWin({ navigator: { deviceMemory: 0.5 } })), true);
  assert.equal(preferList(makeCapableWin({ navigator: { deviceMemory: 4 } })), false);

  assert.equal(
    preferList(makeCapableWin({ CSS: { supports: () => false } })),
    true,
  );
  assert.equal(
    preferList(
      makeCapableWin({
        CSS: undefined,
        document: { documentElement: { style: {} } },
      }),
    ),
    true,
  );

  assert.equal(
    preferList(
      makeCapableWin({
        matchMedia: (query) => ({ matches: query === "(max-width: 600px)" }),
      }),
    ),
    true,
  );
});

test("prefersReducedMotion checks both system media query and Christopia dataset", () => {
  assert.equal(prefersReducedMotion(makeCapableWin()), false);
  assert.equal(prefersReducedMotion(undefined), false);

  assert.equal(
    prefersReducedMotion(
      makeCapableWin({
        matchMedia: (q) => ({ matches: q === "(prefers-reduced-motion: reduce)" }),
      }),
    ),
    true,
  );

  assert.equal(
    prefersReducedMotion(
      makeCapableWin({
        document: { documentElement: { dataset: { astraMotion: "reduce" } } },
      }),
    ),
    true,
  );

  assert.equal(
    prefersReducedMotion(
      makeCapableWin({
        matchMedia: () => {
          throw new Error("matchMedia unavailable");
        },
        document: { documentElement: { dataset: { astraMotion: "reduce" } } },
      }),
    ),
    true,
  );
});

test("bindUniverseLinks launches canonical TOOLS window via shell.open and calls onLaunch after success", () => {
  const root = makeRoot();
  const openedCalls = [];
  const launchedCalls = [];
  const fakeWin = { id: "app-plotter-1" };
  const launcher = { id: "universe-trigger" };

  const dispose = bindUniverseLinks({
    root,
    launcher,
    shell: {
      enabled: () => true,
      open(id, opts) {
        openedCalls.push([id, opts]);
        return fakeWin;
      },
    },
    onLaunch(id, win) {
      launchedCalls.push([id, win]);
    },
  });

  const link = makeLink({ toolId: "plotter", href: "math/plotter.html" });
  const event = root.dispatchClick({ target: link });

  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(openedCalls, [["plotter", { launcher }]]);
  assert.deepEqual(launchedCalls, [["plotter", fakeWin]]);

  // Disposer removes listener cleanly and is idempotent.
  dispose();
  dispose();
  const afterDispose = root.dispatchClick({ target: link });
  assert.equal(afterDispose.defaultPrevented, false);
  assert.equal(openedCalls.length, 1);
});

test("bindUniverseLinks preserves standalone href, modified clicks, _blank, downloads, defaultPrevented, and external links", () => {
  const root = makeRoot();
  const opened = [];
  const launched = [];

  bindUniverseLinks({
    root,
    shell: {
      enabled: () => true,
      open(id) {
        opened.push(id);
        return { id };
      },
    },
    onLaunch(id) {
      launched.push(id);
    },
  });

  const normalLink = makeLink({ toolId: "matrix", href: "math/matrix.html" });

  assert.equal(root.dispatchClick({ target: normalLink, defaultPrevented: true }).defaultPrevented, true);
  assert.equal(root.dispatchClick({ target: normalLink, button: 1 }).defaultPrevented, false);
  assert.equal(root.dispatchClick({ target: normalLink, metaKey: true }).defaultPrevented, false);
  assert.equal(root.dispatchClick({ target: normalLink, ctrlKey: true }).defaultPrevented, false);
  assert.equal(root.dispatchClick({ target: normalLink, shiftKey: true }).defaultPrevented, false);
  assert.equal(root.dispatchClick({ target: normalLink, altKey: true }).defaultPrevented, false);

  assert.equal(
    root.dispatchClick({ target: makeLink({ target: "_blank" }) }).defaultPrevented,
    false,
  );
  assert.equal(
    root.dispatchClick({ target: makeLink({ download: true }) }).defaultPrevented,
    false,
  );
  assert.equal(
    root.dispatchClick({
      target: makeLink({ href: "https://external.example/tool.html", origin: "https://external.example" }),
    }).defaultPrevented,
    false,
  );
  assert.equal(
    root.dispatchClick({ target: makeLink({ toolId: "unknown-tool" }) }).defaultPrevented,
    false,
  );
  assert.equal(
    root.dispatchClick({ target: makeLink({ insideRoot: false }) }).defaultPrevented,
    false,
  );

  assert.deepEqual(opened, []);
  assert.deepEqual(launched, []);

  // Without shell, standalone href navigation is preserved.
  const standaloneRoot = makeRoot();
  bindUniverseLinks({ root: standaloneRoot });
  const standaloneEvent = standaloneRoot.dispatchClick({ target: normalLink });
  assert.equal(standaloneEvent.defaultPrevented, false);
});

test("bindUniverseLinks guards disabled tools with preventDefault + accessible notify and skips onLaunch if shell.open fails", () => {
  const root = makeRoot();
  const opened = [];
  const launched = [];
  const notices = [];

  bindUniverseLinks({
    root,
    shell: {
      enabled: (id) => id !== "plotter",
      open(id) {
        opened.push(id);
        return null;
      },
    },
    onLaunch(id, win) {
      launched.push([id, win]);
    },
    notify(message, opts) {
      notices.push([message, opts]);
    },
  });

  const disabledEvent = root.dispatchClick({ target: makeLink({ toolId: "plotter" }) });
  assert.equal(disabledEvent.defaultPrevented, true);
  assert.deepEqual(opened, []);
  assert.deepEqual(launched, []);
  assert.equal(notices.length, 1);
  assert.match(notices[0][0], /Function Plotter.*disabled/i);
  assert.deepEqual(notices[0][1], { kind: "warn" });

  // Enabled tool whose shell.open returns null must not invoke onLaunch.
  const failedEvent = root.dispatchClick({ target: makeLink({ toolId: "matrix" }) });
  assert.equal(failedEvent.defaultPrevented, false);
  assert.deepEqual(opened, ["matrix"]);
  assert.deepEqual(launched, []);
});
