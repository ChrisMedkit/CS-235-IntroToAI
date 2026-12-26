import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const embeddedSource = fs.readFileSync(
  path.resolve(import.meta.dirname, "../core/shell/embedded.js"),
  "utf8",
);

function makeNode({ tagName, id = "", classes = [], parent = null }) {
  return {
    tagName: tagName.toLowerCase(),
    id,
    classList: new Set(classes),
    parentElement: parent,
    matches(selectorList) {
      return selectorList
        .split(",")
        .map((s) => s.trim())
        .some((selector) => matchComplexSelector(this, selector));
    },
  };
}

function matchCompound(node, compound) {
  if (!node) return false;
  let rest = compound;
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (node.tagName !== tagMatch[0].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const tokens = rest.match(/[#.][a-zA-Z0-9_-]+/g) ?? [];
  if (tokens.join("") !== rest) return false;
  for (const token of tokens) {
    if (token.startsWith("#") && node.id !== token.slice(1)) return false;
    if (token.startsWith(".") && !node.classList.has(token.slice(1))) return false;
  }
  return true;
}

function matchComplexSelector(node, selector) {
  const tokens = selector.trim().split(/\s+/);
  let i = tokens.length - 1;
  let current = node;
  if (!matchCompound(current, tokens[i])) return false;
  i -= 1;

  while (i >= 0) {
    if (tokens[i] === ">") {
      i -= 1;
      current = current.parentElement;
      if (!matchCompound(current, tokens[i])) return false;
      i -= 1;
    } else {
      let ancestor = current.parentElement;
      while (ancestor && !matchCompound(ancestor, tokens[i])) {
        ancestor = ancestor.parentElement;
      }
      if (!ancestor) return false;
      current = ancestor;
      i -= 1;
    }
  }
  return true;
}

function runEmbeddedScript({ frameElement = null, frameElementThrows = false, href = "https://example.test/cs/graphs.html" }) {
  const url = new URL(href);
  const rootClasses = new Set();
  const listeners = new Map();
  const opened = [];

  const document = {
    documentElement: {
      classList: {
        add(name) {
          rootClasses.add(name);
        },
        contains(name) {
          return rootClasses.has(name);
        },
      },
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };

  const window = {
    open(targetUrl, target, features) {
      opened.push({ targetUrl, target, features });
    },
  };
  Object.defineProperty(window, "frameElement", {
    get() {
      if (frameElementThrows) {
        throw new Error("SecurityError: Blocked a frame with origin from accessing a cross-origin frame.");
      }
      return frameElement;
    },
  });

  const context = vm.createContext({
    window,
    document,
    location: {
      origin: url.origin,
      pathname: url.pathname,
      search: url.search,
      href: url.href,
    },
  });

  vm.runInContext(embeddedSource, context);

  return { rootClasses, listeners, opened };
}

test("adds html.embedded for desktop app-window iframe", () => {
  const desktop = makeNode({ tagName: "div", id: "desktop" });
  const appWindow = makeNode({ tagName: "div", classes: ["app-window"], parent: desktop });
  const iframe = makeNode({ tagName: "iframe", classes: ["app-frame"], parent: appWindow });

  const { rootClasses, listeners } = runEmbeddedScript({ frameElement: iframe });
  assert.equal(rootClasses.has("embedded"), true);
  assert.equal(listeners.get("click")?.length, 1);
});

test("adds html.embedded for assistant.html nested .aa-iframe-panel > iframe.aa-graph-frame inside #assistant-actions-root", () => {
  const actionsRoot = makeNode({ tagName: "div", id: "assistant-actions-root" });
  const panel = makeNode({ tagName: "section", classes: ["aa-panel"], parent: actionsRoot });
  const body = makeNode({ tagName: "div", classes: ["aa-body"], parent: panel });
  const iframePanel = makeNode({ tagName: "div", classes: ["aa-iframe-panel"], parent: body });
  const iframe = makeNode({ tagName: "iframe", classes: ["aa-graph-frame"], parent: iframePanel });

  const { rootClasses, listeners, opened } = runEmbeddedScript({
    frameElement: iframe,
    href: "https://example.test/cs/graphs.html?embedded=1",
  });
  assert.equal(rootClasses.has("embedded"), true);
  assert.equal(listeners.get("click")?.length, 1);

  // Verify embedded click guard prevents cross-page navigation and opens in a new tab.
  let prevented = false;
  const link = {
    origin: "https://example.test",
    pathname: "/home.html",
    href: "https://example.test/home.html",
    target: "_blank",
    hasAttribute: () => false,
    getAttribute: () => "../home.html",
  };
  listeners.get("click")[0]({
    defaultPrevented: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    target: { closest: () => link },
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.deepEqual(opened, [
    {
      targetUrl: "https://example.test/home.html",
      target: "_blank",
      features: "noopener,noreferrer",
    },
  ]);
});

test("does not trigger embedded mode on standalone pages even with ?embedded=1 in the URL", () => {
  const { rootClasses, listeners } = runEmbeddedScript({
    frameElement: null,
    href: "https://example.test/cs/graphs.html?embedded=1",
  });
  assert.equal(rootClasses.has("embedded"), false);
  assert.equal(listeners.has("click"), false);
});

test("does not trigger embedded mode when frameElement access throws (cross-origin)", () => {
  const { rootClasses, listeners } = runEmbeddedScript({
    frameElementThrows: true,
    href: "https://example.test/cs/graphs.html?embedded=1",
  });
  assert.equal(rootClasses.has("embedded"), false);
  assert.equal(listeners.has("click"), false);
});

test("does not trigger embedded mode for unrelated same-origin iframes", () => {
  const otherContainer = makeNode({ tagName: "div", id: "other-root" });
  const iframePanel = makeNode({ tagName: "div", classes: ["aa-iframe-panel"], parent: otherContainer });
  const wrongRootIframe = makeNode({ tagName: "iframe", classes: ["aa-graph-frame"], parent: iframePanel });

  const wrongRoot = runEmbeddedScript({ frameElement: wrongRootIframe });
  assert.equal(wrongRoot.rootClasses.has("embedded"), false);
  assert.equal(wrongRoot.listeners.has("click"), false);

  const actionsRoot = makeNode({ tagName: "div", id: "assistant-actions-root" });
  const directChildIframe = makeNode({ tagName: "iframe", classes: ["aa-graph-frame"], parent: actionsRoot });

  const missingPanel = runEmbeddedScript({ frameElement: directChildIframe });
  assert.equal(missingPanel.rootClasses.has("embedded"), false);
  assert.equal(missingPanel.listeners.has("click"), false);
});
