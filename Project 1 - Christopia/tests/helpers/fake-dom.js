/**
 * Decode basic HTML entities and tags into plain text (used by social & journal DOM mocks).
 */
export function decodeHtmlText(html) {
  return String(html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"');
}

function addAbortableListener(listenersMap, type, fn, opts) {
  if (opts?.signal?.aborted) return;
  if (!listenersMap.has(type)) listenersMap.set(type, new Set());
  listenersMap.get(type).add(fn);
  opts?.signal?.addEventListener?.("abort", () => {
    listenersMap.get(type)?.delete(fn);
  });
}

function createMockClassList(classSet) {
  return {
    add(...tokens) {
      for (const t of tokens) if (t) classSet.add(t);
    },
    remove(...tokens) {
      for (const t of tokens) classSet.delete(t);
    },
    contains(t) {
      return classSet.has(t);
    },
    toggle(t, force) {
      const next = force === undefined ? !classSet.has(t) : Boolean(force);
      if (next) classSet.add(t);
      else classSet.delete(t);
      return next;
    },
  };
}

/**
 * Simple CSS selector matcher for lightweight mock DOM elements (`#id`, `.class`, `[attr]`,
 * `[attr="val"]`, `input[type='checkbox']`, and tag names).
 */
export function matchesSelector(node, selector) {
  if (!node || !selector) return false;
  if (selector.startsWith("#")) return node.id === selector.slice(1);
  if (selector.startsWith(".")) {
    return (node.className || "").split(/\s+/).includes(selector.slice(1));
  }
  if (selector === "input[type='checkbox']" || selector === 'input[type="checkbox"]') {
    return node.tagName === "INPUT" && node.type === "checkbox";
  }
  const attrMatch = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
  if (attrMatch) {
    const [, attr, expected] = attrMatch;
    if (attr.startsWith("data-") && expected !== undefined && node.dataset) {
      const key = attr.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      if (node.dataset[key] === expected) return true;
    }
    const val = node.getAttribute?.(attr);
    return expected === undefined ? val !== null : val === expected;
  }
  return node.tagName?.toUpperCase() === selector.toUpperCase();
}

/**
 * Create a lightweight DOM element mock used by `widgets.test.js` and `workspace-bar.test.js`.
 */
export function createMockElement(tagName, ownerDoc, { bubbleEvents = false } = {}) {
  const attrs = new Map();
  const listeners = new Map();
  const classSet = new Set();

  const el = {
    tagName: tagName.toUpperCase(),
    ownerDocument: ownerDoc,
    id: "",
    type: "",
    value: "",
    title: "",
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
    classList: createMockClassList(classSet),
    get className() {
      return Array.from(classSet).join(" ");
    },
    set className(v) {
      classSet.clear();
      for (const cls of String(v ?? "").split(/\s+/).filter(Boolean)) classSet.add(cls);
    },
    get firstChild() {
      return this.children[0] ?? null;
    },
    setAttribute(name, value) {
      const str = String(value);
      attrs.set(name, str);
      if (name === "id") this.id = str;
      else if (name === "class") this.className = str;
      else if (name.startsWith("data-")) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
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
      addAbortableListener(listeners, type, fn, opts);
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
      if (bubbleEvents && this.parentNode && !event.cancelBubble) {
        this.parentNode.dispatchEvent(event);
      }
      return !event.defaultPrevented;
    },
    focus() {
      if (ownerDoc) ownerDoc.activeElement = this;
    },
    showModal() {
      this.open = true;
      this.setAttribute("open", "");
    },
    close() {
      this.open = false;
      this.removeAttribute("open");
    },
    querySelectorAll(selector) {
      const results = [];
      const walk = (node) => {
        for (const child of node.children ?? []) {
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

/**
 * Create a self-contained `{ doc, win, root, createdUrls, revokedUrls, clickedLinks }` mock DOM
 * for experiment UI, draft, recovery, and report tests.
 */
export function createMockDom() {
  const listenersByWindow = new Map();
  const createdUrls = [];
  const revokedUrls = [];
  const clickedLinks = [];
  let blobSeq = 0;

  class MockBlob {
    constructor(parts, options = {}) {
      this.parts = parts;
      this.type = options.type || "";
    }
    async text() {
      return this.parts.map((p) => String(p)).join("");
    }
  }

  const URLMock = {
    createObjectURL(blob) {
      const url = `blob:mock-${++blobSeq}`;
      createdUrls.push({ url, blob });
      return url;
    },
    revokeObjectURL(url) {
      revokedUrls.push(url);
    },
  };

  function makeExperimentElement(tagName, doc) {
    const listeners = new Map();
    const attrs = new Map();
    const classSet = new Set();

    const el = {
      tagName: tagName.toUpperCase(),
      ownerDocument: doc,
      children: [],
      parentNode: null,
      dataset: {},
      style: {},
      hidden: false,
      disabled: false,
      readOnly: false,
      checked: false,
      type: "",
      value: "",
      autocomplete: "",
      spellcheck: true,
      maxLength: 0,
      min: "",
      max: "",
      step: "",
      placeholder: "",
      href: "",
      download: "",
      htmlFor: "",
      textContent: "",
      get id() {
        return attrs.get("id") ?? "";
      },
      set id(v) {
        attrs.set("id", String(v));
      },
      get className() {
        return Array.from(classSet).join(" ");
      },
      set className(v) {
        classSet.clear();
        for (const cls of String(v ?? "").split(/\s+/).filter(Boolean)) {
          classSet.add(cls);
        }
      },
      classList: createMockClassList(classSet),
      setAttribute(name, value) {
        attrs.set(name, String(value));
      },
      getAttribute(name) {
        return attrs.has(name) ? attrs.get(name) : null;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === "string") {
            el.textContent += n;
          } else if (n) {
            n.parentNode = el;
            el.children.push(n);
          }
        }
      },
      appendChild(node) {
        el.append(node);
        return node;
      },
      replaceChildren(...nodes) {
        el.children.length = 0;
        el.textContent = "";
        el.append(...nodes);
      },
      remove() {
        if (!el.parentNode) return;
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      },
      focus() {},
      getBoundingClientRect() {
        return { width: 320, height: 240, top: 0, left: 0, right: 320, bottom: 240 };
      },
      getContext() {
        return {
          clearRect() {},
          fillRect() {},
          strokeRect() {},
          beginPath() {},
          closePath() {},
          moveTo() {},
          lineTo() {},
          stroke() {},
          fill() {},
          arc() {},
          fillText() {},
          measureText() {
            return { width: 10 };
          },
          setLineDash() {},
          save() {},
          restore() {},
          translate() {},
          scale() {},
          setTransform() {},
        };
      },
      addEventListener(type, fn, opts) {
        addAbortableListener(listeners, type, fn, opts);
      },
      dispatchEvent(event) {
        event.target = event.target ?? el;
        event.preventDefault =
          event.preventDefault ??
          (() => {
            event.defaultPrevented = true;
          });
        for (const fn of listeners.get(event.type) ?? []) {
          fn(event);
        }
      },
      click() {
        if (el.tagName === "A") {
          clickedLinks.push({ href: el.href, download: el.download });
        }
        el.dispatchEvent({ type: "click" });
      },
      querySelector(selector) {
        return el.querySelectorAll(selector)[0] ?? null;
      },
      querySelectorAll(selector) {
        const results = [];
        const search = (node) => {
          for (const child of node.children) {
            if (matchesSelector(child, selector)) results.push(child);
            search(child);
          }
        };
        search(el);
        return results;
      },
    };
    return el;
  }

  const win = {
    addEventListener(type, fn, opts) {
      addAbortableListener(listenersByWindow, type, fn, opts);
    },
    dispatchEvent(event) {
      for (const fn of listenersByWindow.get(event.type) ?? []) {
        fn(event);
      }
    },
  };

  const doc = {
    defaultView: { URL: URLMock, Blob: MockBlob },
    body: null,
    createElement(tag) {
      return makeExperimentElement(tag, doc);
    },
  };
  doc.body = makeExperimentElement("body", doc);
  const root = makeExperimentElement("div", doc);
  doc.body.append(root);

  return { doc, win, root, createdUrls, revokedUrls, clickedLinks };
}

/**
 * Create a mock DOM + Window environment tailored for social pages (`forum`, `events`,
 * `friends-page`, `journal`), including entity decoding, template contents, and RSVP selectors.
 */
export function createSocialMockDom({
  readyState = "complete",
  href = "http://127.0.0.1/social/index.html",
} = {}) {
  const elements = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  let focusedEl = null;

  const NodeConst = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
  globalThis.Node = NodeConst;

  const attachEventTarget = (map) => ({
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      const list = map.get(type) ?? [];
      list.push(fn);
      map.set(type, list);
      opts?.signal?.addEventListener?.("abort", () => {
        const cur = map.get(type) ?? [];
        map.set(
          type,
          cur.filter((item) => item !== fn),
        );
      });
    },
    dispatchEvent(ev) {
      const event = {
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        ...ev,
      };
      for (const fn of [...(map.get(event.type) ?? [])]) fn(event);
      return event;
    },
  });

  function matchSocialSelector(el, sel) {
    if (!el || el.nodeType !== NodeConst.ELEMENT_NODE) return false;
    if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
    if (sel === '[type="submit"]') return el.type === "submit";
    const mData = sel.match(/^button\[data-event-id="([^"]+)"\]\[data-rsvp="([^"]+)"\]$/);
    if (mData) {
      return el.tagName === "BUTTON" && el.dataset.eventId === mData[1] && el.dataset.rsvp === mData[2];
    }
    const mDataShort = sel.match(/^\[data-event-id="([^"]+)"\]\[data-rsvp="([^"]+)"\]$/);
    if (mDataShort) {
      return el.dataset.eventId === mDataShort[1] && el.dataset.rsvp === mDataShort[2];
    }
    if (/^[a-z]+$/i.test(sel)) return el.tagName === sel.toUpperCase();
    return false;
  }

  function makeEl(tagName, props = {}) {
    const elListeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    let htmlValue = "";
    let textValue = "";
    const el = {
      tagName: tagName.toUpperCase(),
      nodeType: NodeConst.ELEMENT_NODE,
      id: "",
      dataset: {},
      style: {},
      hidden: false,
      disabled: false,
      open: false,
      checked: false,
      value: "",
      defaultValue: "",
      children: [],
      childNodes: [],
      parentElement: null,
      previousElementSibling: null,
      nextElementSibling: null,
      classList: createMockClassList(classes),
      get className() {
        return [...classes].join(" ");
      },
      set className(val) {
        classes.clear();
        for (const c of String(val ?? "").split(/\s+/).filter(Boolean)) classes.add(c);
      },
      get textContent() {
        if (this.children.length) return this.children.map((c) => c.textContent ?? "").join("");
        return textValue;
      },
      set textContent(v) {
        textValue = String(v ?? "");
        this.children = [];
        this.childNodes = textValue ? [{ nodeType: NodeConst.TEXT_NODE, data: textValue }] : [];
        if (this.tagName === "TEMPLATE") {
          this.content = {
            childNodes: textValue ? [{ nodeType: NodeConst.TEXT_NODE, data: textValue }] : [],
          };
        }
      },
      get innerHTML() {
        return htmlValue;
      },
      set innerHTML(v) {
        htmlValue = String(v ?? "");
        textValue = decodeHtmlText(htmlValue);
        this.children = [];
        this.childNodes = textValue ? [{ nodeType: NodeConst.TEXT_NODE, data: textValue }] : [];
        if (this.tagName === "TEMPLATE") {
          this.content = {
            childNodes: textValue ? [{ nodeType: NodeConst.TEXT_NODE, data: textValue }] : [],
          };
        }
      },
      setAttribute(name, value) {
        attrs.set(name, String(value));
        if (name === "id") this.id = String(value);
      },
      getAttribute(name) {
        return attrs.get(name) ?? null;
      },
      append(...nodes) {
        for (const item of nodes) {
          if (typeof item === "string") {
            textValue += item;
            this.childNodes.push({ nodeType: NodeConst.TEXT_NODE, data: item });
          } else if (item) {
            item.parentElement = this;
            const prev = this.children.at(-1) ?? null;
            if (prev) prev.nextElementSibling = item;
            item.previousElementSibling = prev;
            item.nextElementSibling = null;
            this.children.push(item);
            this.childNodes.push(item);
          }
        }
      },
      replaceChildren(...nodes) {
        this.children = [];
        this.childNodes = [];
        textValue = "";
        this.append(...nodes);
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] ?? null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const child of node.children ?? []) {
            if (matchSocialSelector(child, sel)) out.push(child);
            walk(child);
          }
        };
        walk(this);
        return out;
      },
      closest(sel) {
        for (let cur = this; cur; cur = cur.parentElement) {
          if (matchSocialSelector(cur, sel)) return cur;
        }
        return null;
      },
      contains(other) {
        for (let cur = other; cur; cur = cur.parentElement) {
          if (cur === this) return true;
        }
        return false;
      },
      focus() {
        focusedEl = this;
      },
      select() {},
      scrollIntoView() {},
      reset() {
        for (const child of this.querySelectorAll("input, textarea, select")) {
          if ("value" in child) child.value = child.defaultValue ?? "";
        }
      },
      ...attachEventTarget(elListeners),
      ...props,
    };
    if (el.tagName === "TEMPLATE") el.content = { childNodes: [] };
    return el;
  }

  const win = {
    location: { href },
    ...attachEventTarget(winListeners),
  };
  const selection = {
    rangeCount: 0,
    isCollapsed: true,
    removeAllRanges() {},
    addRange() {},
  };
  const doc = {
    readyState,
    visibilityState: "visible",
    defaultView: win,
    body: makeEl("body"),
    getElementById: (id) => elements.get(id) ?? null,
    createElement: (tag) => makeEl(tag),
    querySelector: (sel) => {
      for (const el of elements.values()) {
        if (matchSocialSelector(el, sel)) return el;
        const found = el.querySelector(sel);
        if (found) return found;
      }
      return null;
    },
    getSelection: () => selection,
    ...attachEventTarget(docListeners),
  };

  const register = (id, tag = "div", props = {}) => {
    const el = makeEl(tag, { id, ...props });
    elements.set(id, el);
    return el;
  };

  const getFocused = () => focusedEl;
  return { doc, win, register, makeEl, getFocused };
}

/**
 * Create a lightweight fake Document mirroring the CS Graphs page (`cs/graphs.html`)
 * for `assistant-graphs` and `assistant-actions` unit tests.
 */
export function makeGraphsDoc() {
  const makeEl = (tagName, id = "") => {
    const classes = new Set();
    const el = {
      tagName: tagName.toUpperCase(),
      id,
      value: "",
      checked: false,
      textContent: "",
      dataset: {},
      style: { setProperty() {} },
      children: [],
      tabIndex: -1,
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        contains: (name) => classes.has(name),
      },
      get className() {
        return [...classes].join(" ");
      },
      set className(val) {
        classes.clear();
        for (const cls of String(val).split(/\s+/).filter(Boolean)) classes.add(cls);
      },
      setAttribute() {},
      replaceChildren(...nodes) {
        el.children = nodes;
      },
      querySelectorAll(sel) {
        if (sel === ".visited, .path") {
          return el.children.filter(
            (c) => c.classList.contains("visited") || c.classList.contains("path"),
          );
        }
        return [];
      },
    };
    return el;
  };

  const radios = ["wall", "weight", "start", "end", "erase"].map((value) => {
    const r = makeEl("input");
    r.name = "tool";
    r.value = value;
    r.checked = value === "wall";
    return r;
  });

  const ids = new Map([
    ["graph-algorithm", makeEl("select", "graph-algorithm")],
    ["graph-speed", makeEl("input", "graph-speed")],
    ["graph-grid", makeEl("div", "graph-grid")],
    ["graph-status", makeEl("p", "graph-status")],
  ]);
  ids.get("graph-algorithm").value = "bfs";
  ids.get("graph-speed").value = "60";

  return {
    readyState: "complete",
    defaultView: {},
    getElementById: (id) => ids.get(id) ?? null,
    querySelector: (sel) =>
      sel === '[name="tool"]:checked' ? (radios.find((r) => r.checked) ?? null) : null,
    querySelectorAll: (sel) => (sel === '[name="tool"]' ? radios : []),
    createElement: (tag) => makeEl(tag),
  };
}
