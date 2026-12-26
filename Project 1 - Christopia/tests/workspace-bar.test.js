import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  WORKSPACE_COUNT,
  SNAP_MODES,
  installWorkspaceBar,
} from "../apps/desktop/workspace-bar.js";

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
    value: "",
    title: "",
    textContent: "",
    hidden: false,
    disabled: false,
    isConnected: true,
    children: [],
    parentNode: null,
    dataset: {},
    style: {},
    get firstChild() {
      return this.children[0] ?? null;
    },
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
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        n.parentNode = this;
        this.children.push(n);
      }
    },
    insertBefore(node, ref) {
      if (!node) return node;
      node.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx === -1) this.children.push(node);
      else this.children.splice(idx, 0, node);
      return node;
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
      const event = {
        target: this,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...ev,
      };
      for (const fn of [...(listeners.get(event.type) ?? [])]) {
        fn(event);
      }
      if (this.parentNode && !event.cancelBubble) {
        this.parentNode.dispatchEvent(event);
      }
      return !event.defaultPrevented;
    },
    focus() {
      ownerDoc.activeElement = this;
    },
    querySelectorAll(selector) {
      const results = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (matchesSelector(child, selector)) results.push(child);
          walk(child);
        }
      };
      walk(this);
      return results;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    },
  };
  return el;
}

function matchesSelector(node, selector) {
  if (selector.startsWith("#")) return node.id === selector.slice(1);
  if (selector.startsWith(".")) {
    return node.className.split(/\s+/).includes(selector.slice(1));
  }
  const attrMatch = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
  if (attrMatch) {
    const val = node.getAttribute(attrMatch[1]);
    return attrMatch[2] === undefined ? val !== null : val === attrMatch[2];
  }
  return node.tagName === selector.toUpperCase();
}

function createMockEnv({ includeWorkspaceBar = true } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();

  const doc = {
    activeElement: null,
    createElement(tag) {
      return createMockElement(tag, doc);
    },
    createElementNS(_ns, tag) {
      return createMockElement(tag, doc);
    },
    getElementById(id) {
      if (id === "universe-bar") return universeBar;
      if (id === "workspace-bar") {
        return universeBar.querySelector("#workspace-bar");
      }
      return null;
    },
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
      opts?.signal?.addEventListener?.("abort", () => {
        const cur = docListeners.get(type) ?? [];
        docListeners.set(
          type,
          cur.filter((item) => item !== fn),
        );
      });
    },
    dispatchEvent(ev) {
      for (const fn of [...(docListeners.get(ev.type) ?? [])]) {
        fn(ev);
      }
      return true;
    },
  };

  const universeBar = createMockElement("div", doc);
  universeBar.id = "universe-bar";
  universeBar.hidden = true;
  if (includeWorkspaceBar) {
    const wsBar = createMockElement("div", doc);
    wsBar.id = "workspace-bar";
    wsBar.hidden = true;
    universeBar.append(wsBar);
  }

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
      return true;
    },
  };

  return { doc, win, universeBar, docListeners, winListeners };
}

test("tools.html links apps/desktop/workspaces.css and includes #workspace-bar inside #universe-bar", () => {
  const html = readFileSync(new URL("tools.html", siteRoot), "utf8");
  assert.match(html, /href="apps\/desktop\/workspaces\.css"/);
  assert.match(html, /id="universe-bar"[^>]*\bhidden\b/);
  assert.match(html, /id="workspace-bar"[^>]*\bhidden\b/);
  const universeIdx = html.indexOf('id="universe-bar"');
  const workspaceIdx = html.indexOf('id="workspace-bar"');
  const openBtnIdx = html.indexOf('id="universe-open"');
  assert.ok(universeIdx !== -1 && workspaceIdx > universeIdx && workspaceIdx < openBtnIdx);
});

test("apps/desktop/workspaces.css defines [data-workspace-inactive=\"true\"]{display:none!important} and responsive rules", () => {
  const css = readFileSync(new URL("apps/desktop/workspaces.css", siteRoot), "utf8");
  assert.match(css, /\[data-workspace-inactive="true"\][\s\S]*?display:\s*none\s*!important/);
  assert.match(css, /@media\s*\(max-width:\s*640px\)/);
  assert.match(css, /@media\s*\(max-width:\s*479px\)/);
});

test("installWorkspaceBar renders 4 workspace buttons, #workspace-move, and 6 snap buttons", () => {
  const { doc, win, universeBar } = createMockEnv();
  const win1 = { id: "app-1", dataset: { workspace: "1" } };
  const win2 = { id: "app-2", dataset: { workspace: "3" } };
  const win3 = { id: "app-3", dataset: { workspace: "3" } };

  let currentWs = 1;
  let activeWin = win1;
  let snapEnabled = true;
  const calls = [];

  const shell = {
    workspace: () => currentWs,
    switchWorkspace: (n) => {
      calls.push(["switch", n]);
      currentWs = n;
    },
    moveToWorkspace: (w, n) => {
      calls.push(["move", w.id, n]);
      w.dataset.workspace = String(n);
    },
    active: () => activeWin,
    apps: () => [win1, win2, win3],
    canSnap: () => snapEnabled,
    snap: (w, mode) => {
      calls.push(["snap", w.id, mode]);
    },
  };

  const handle = installWorkspaceBar(shell, { doc, win });
  assert.ok(handle);
  assert.equal(universeBar.hidden, false);

  const bar = doc.getElementById("workspace-bar");
  assert.equal(bar.hidden, false);

  for (let n = 1; n <= WORKSPACE_COUNT; n++) {
    const btn = bar.querySelector(`[data-workspace-switch="${n}"]`);
    assert.ok(btn, `Missing switch button ${n}`);
    assert.equal(btn.getAttribute("aria-pressed"), n === 1 ? "true" : "false");
    const countText = btn.querySelector(".workspace-count")?.textContent;
    const expectedCount = n === 1 ? "1" : n === 3 ? "2" : "0";
    assert.equal(countText, expectedCount);
  }

  bar.querySelector('[data-workspace-switch="2"]').dispatchEvent({ type: "click" });
  assert.deepEqual(calls[0], ["switch", 2]);
  assert.equal(
    bar.querySelector('[data-workspace-switch="2"]').getAttribute("aria-pressed"),
    "true",
  );

  const moveSelect = bar.querySelector("#workspace-move");
  assert.ok(moveSelect);
  assert.equal(moveSelect.disabled, false);
  assert.deepEqual(
    moveSelect.children.map((o) => o.value),
    ["1", "2", "3", "4"],
  );
  moveSelect.value = "4";
  moveSelect.dispatchEvent({ type: "change" });
  assert.deepEqual(calls[1], ["move", "app-1", 4]);

  for (const mode of SNAP_MODES) {
    const snapBtn = bar.querySelector(`[data-workspace-snap="${mode}"]`);
    assert.ok(snapBtn, `Missing snap button ${mode}`);
    assert.equal(snapBtn.disabled, false);
  }
  bar.querySelector('[data-workspace-snap="top-left"]').dispatchEvent({ type: "click" });
  assert.deepEqual(calls[2], ["snap", "app-1", "top-left"]);
});

test("installWorkspaceBar responds to astra:change and resize without stealing focus, and disables snap when !canSnap", () => {
  const { doc, win } = createMockEnv({ includeWorkspaceBar: false });
  const appWin = { id: "app-1", dataset: { workspace: "1" } };
  doc.activeElement = appWin;

  let currentWs = 1;
  let activeWin = appWin;
  let snapEnabled = true;

  const shell = {
    workspace: () => currentWs,
    switchWorkspace: (n) => {
      currentWs = n;
    },
    moveToWorkspace: () => {},
    active: () => activeWin,
    apps: () => (activeWin ? [activeWin] : []),
    canSnap: () => snapEnabled,
    snap: () => {},
  };

  const handle = installWorkspaceBar(shell, { doc, win });
  const bar = doc.getElementById("workspace-bar");
  assert.ok(bar);

  snapEnabled = false;
  win.dispatchEvent({ type: "resize" });
  for (const mode of SNAP_MODES) {
    assert.equal(bar.querySelector(`[data-workspace-snap="${mode}"]`).disabled, true);
  }
  assert.equal(doc.activeElement, appWin);

  activeWin = null;
  currentWs = 3;
  doc.dispatchEvent({ type: "astra:change" });
  assert.equal(bar.querySelector("#workspace-move").disabled, true);
  assert.equal(
    bar.querySelector('[data-workspace-switch="3"]').getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(doc.activeElement, appWin);

  handle.destroy();
  assert.equal(bar.children.length, 0);
});

test("installWorkspaceBar supports ArrowLeft/ArrowRight keyboard navigation within groups", () => {
  const { doc, win } = createMockEnv();
  const shell = {
    workspace: () => 1,
    switchWorkspace: () => {},
    moveToWorkspace: () => {},
    active: () => null,
    apps: () => [],
    canSnap: () => true,
    snap: () => {},
  };

  installWorkspaceBar(shell, { doc, win });
  const bar = doc.getElementById("workspace-bar");
  const ws1 = bar.querySelector('[data-workspace-switch="1"]');
  const ws2 = bar.querySelector('[data-workspace-switch="2"]');
  const ws4 = bar.querySelector('[data-workspace-switch="4"]');

  ws1.focus();
  ws1.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, ws2);

  ws1.focus();
  ws1.dispatchEvent({ type: "keydown", key: "ArrowLeft" });
  assert.equal(doc.activeElement, ws4);
});
