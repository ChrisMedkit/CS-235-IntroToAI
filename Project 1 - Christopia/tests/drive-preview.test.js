import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createDrivePreview } from "../apps/drive/drive-preview.js";

function createMockDocument() {
  function makeNode(tagName, namespaceURI = null) {
    const attrs = new Map();
    const classSet = new Set();
    const node = {
      tagName: namespaceURI ? tagName : tagName.toUpperCase(),
      namespaceURI,
      children: [],
      parentNode: null,
      dataset: {},
      style: {},
      src: "",
      alt: "",
      href: "",
      rel: "",
      width: 0,
      height: 0,
      _text: "",
      get textContent() {
        if (this.children.length === 0) return this._text;
        return this._text + this.children.map((c) => c.textContent).join("");
      },
      set textContent(v) {
        this._text = String(v ?? "");
      },
      get className() {
        return [...classSet].join(" ");
      },
      set className(v) {
        classSet.clear();
        for (const cls of String(v ?? "").split(/\s+/).filter(Boolean)) {
          classSet.add(cls);
        }
      },
      setAttribute(name, value) {
        attrs.set(name, String(value));
      },
      getAttribute(name) {
        return attrs.has(name) ? attrs.get(name) : null;
      },
      append(...nodes) {
        for (const child of nodes) {
          if (typeof child === "string") {
            this._text += child;
          } else if (child) {
            child.parentNode = this;
            this.children.push(child);
          }
        }
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = (root) => {
          for (const child of root.children) {
            if (selector === 'link[rel="stylesheet"]' && child.tagName === "LINK" && child.rel === "stylesheet") {
              out.push(child);
            } else if (selector.startsWith(".") && child.className.split(" ").includes(selector.slice(1))) {
              out.push(child);
            } else if (child.tagName.toLowerCase() === selector.toLowerCase()) {
              out.push(child);
            }
            walk(child);
          }
        };
        walk(this);
        return out;
      },
    };
    return node;
  }

  const head = makeNode("head");
  return {
    head,
    createElement(tag) {
      return makeNode(tag, null);
    },
    createElementNS(ns, tag) {
      return makeNode(tag, ns);
    },
  };
}

function collectText(node) {
  return node ? node.textContent : "";
}

function findByTag(node, tag) {
  const target = tag.toLowerCase();
  const out = [];
  const walk = (cur) => {
    if (!cur) return;
    if (cur.tagName?.toLowerCase() === target) out.push(cur);
    for (const child of cur.children || []) walk(child);
  };
  walk(node);
  return out;
}

function findByClass(node, cls) {
  const out = [];
  const walk = (cur) => {
    if (!cur) return;
    if ((cur.className || "").split(/\s+/).includes(cls)) out.push(cur);
    for (const child of cur.children || []) walk(child);
  };
  walk(node);
  return out;
}

let prevDocument;

beforeEach(() => {
  prevDocument = globalThis.document;
  globalThis.document = createMockDocument();
});

afterEach(() => {
  globalThis.document = prevDocument;
});

test("returns null for nullish, trashed, invalid, and private/Journal items", () => {
  assert.equal(createDrivePreview(null, []), null);
  assert.equal(createDrivePreview(undefined, []), null);
  assert.equal(createDrivePreview("not-an-object", []), null);
  assert.equal(
    createDrivePreview({
      id: "t1",
      name: "Trashed Note",
      parentId: null,
      trashed: true,
      record: { version: 1, type: "note", data: { text: "hidden" } },
    }),
    null,
  );

  for (const forbidden of ["journal", "social", "forum", "events", "friends", "vault"]) {
    assert.equal(
      createDrivePreview({
        id: `bad-${forbidden}`,
        name: "Private",
        parentId: null,
        trashed: false,
        record: { version: 1, type: forbidden, data: { text: "secret-data" } },
      }),
      null,
    );
    assert.equal(
      createDrivePreview({
        id: `bad-exp-${forbidden}`,
        name: "Private Exp",
        parentId: null,
        trashed: false,
        record: { version: 1, type: "experiment", data: { appId: forbidden, state: { secret: "x" } } },
      }),
      null,
    );
  }

  // Invalid image URL (remote or SVG) must be rejected by records.js validation
  assert.equal(
    createDrivePreview({
      id: "img-remote",
      name: "Remote",
      parentId: null,
      trashed: false,
      record: { version: 1, type: "image", data: { src: "https://example.com/a.png" } },
    }),
    null,
  );
  assert.equal(
    createDrivePreview({
      id: "img-svg",
      name: "SVG",
      parentId: null,
      trashed: false,
      record: { version: 1, type: "image", data: { src: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" } },
    }),
    null,
  );
});

test("injects drive-preview.css stylesheet once into document.head", () => {
  const noteItem = {
    id: "n1",
    name: "Quick Note",
    parentId: null,
    trashed: false,
    record: { version: 1, type: "note", data: { text: "hello" } },
  };
  createDrivePreview(noteItem, []);
  createDrivePreview(noteItem, []);
  const links = globalThis.document.head.querySelectorAll('link[rel="stylesheet"]');
  assert.equal(links.length, 1);
  assert.match(links[0].href, /apps\/drive\/drive-preview\.css$/);
});

test("folder preview summarizes direct active valid entries and excludes trashed/nested/journal items", () => {
  const folder = { id: "f1", name: "Math Folder", parentId: null, trashed: false, record: null };
  const items = [
    folder,
    { id: "c1", name: "Subfolder", parentId: "f1", trashed: false, record: null },
    {
      id: "c2",
      name: "Identity Matrix",
      parentId: "f1",
      trashed: false,
      record: { version: 1, type: "matrix", data: { text: "1 0\n0 1", op: "rref" } },
    },
    {
      id: "c3",
      name: "Trashed Child",
      parentId: "f1",
      trashed: true,
      record: { version: 1, type: "note", data: { text: "deleted" } },
    },
    {
      id: "c4",
      name: "Nested Grandchild",
      parentId: "c1",
      trashed: false,
      record: { version: 1, type: "note", data: { text: "nested" } },
    },
    {
      id: "c5",
      name: "Private Journal Leak",
      parentId: "f1",
      trashed: false,
      record: { version: 1, type: "journal", data: { text: "secret" } },
    },
  ];

  const node = createDrivePreview(folder, items);
  assert.ok(node);
  assert.equal(node.dataset.previewKind, "folder");
  const text = collectText(node);
  assert.match(text, /2 items/);
  assert.match(text, /Subfolder/);
  assert.match(text, /Identity Matrix/);
  assert.doesNotMatch(text, /Trashed Child/);
  assert.doesNotMatch(text, /Nested Grandchild/);
  assert.doesNotMatch(text, /Private Journal Leak/);

  const emptyNode = createDrivePreview({ id: "empty", name: "Empty", parentId: null, trashed: false, record: null }, []);
  assert.match(collectText(emptyNode), /Empty folder/);
});

test("matrix preview renders cells, dimensions, op badge, and bounds large matrices", () => {
  const rows = Array.from({ length: 10 }, (_, r) => Array.from({ length: 8 }, (_, c) => r * 10 + c).join(" ")).join("\n");
  const item = {
    id: "m1",
    name: "Big Matrix",
    parentId: null,
    trashed: false,
    record: { version: 1, type: "matrix", data: { text: rows, op: "det" } },
  };
  const node = createDrivePreview(item);
  assert.ok(node);
  assert.equal(node.dataset.previewKind, "matrix");
  const text = collectText(node);
  assert.match(text, /10×8/);
  assert.match(text, /DET/);
  assert.match(text, /Showing 6×6 of 10×8 cells/);
  const trs = findByTag(node, "tr");
  assert.equal(trs.length, 7); // 6 data rows + 1 ellipsis row
});

test("table preview renders bounded spreadsheet table with headers", () => {
  const rows = Array.from({ length: 12 }, (_, r) => [r + 1, (r + 1) * 2, (r + 1) * 3]);
  const item = {
    id: "t1",
    name: "Samples",
    parentId: null,
    trashed: false,
    record: { version: 1, type: "table", data: { rows } },
  };
  const node = createDrivePreview(item);
  assert.ok(node);
  assert.equal(node.dataset.previewKind, "table");
  const text = collectText(node);
  assert.match(text, /12 rows/);
  assert.match(text, /3 cols/);
  assert.match(text, /Showing 8×3 of 12×3/);
  const trs = findByTag(node, "tr");
  assert.equal(trs.length, 9); // 1 header row + 8 bounded data rows
});

test("function preview renders SVG point plot and bounded formula list without eval", () => {
  const points = Array.from({ length: 400 }, (_, i) => [i * 0.02, Math.sin(i * 0.05)]);
  const item = {
    id: "fn1",
    name: "Wave",
    parentId: null,
    trashed: false,
    record: {
      version: 1,
      type: "function",
      data: {
        mode: "2d",
        expressions: ["sin(x)", "cos(x)"],
        ranges: [0, 8, -1.5, 1.5],
        points,
      },
    },
  };
  const node = createDrivePreview(item);
  assert.ok(node);
  assert.equal(node.dataset.previewKind, "function");
  const svgs = findByTag(node, "svg");
  assert.equal(svgs.length, 1);
  const circles = findByTag(svgs[0], "circle");
  assert.equal(circles.length, 180); // bounded to LIMITS.plotPoints
  const text = collectText(node);
  assert.match(text, /400 pts/);
  assert.match(text, /Sampled 180 of 400 points/);
  assert.match(text, /f1:.*sin\(x\)/);
  assert.match(text, /f2:.*cos\(x\)/);
});

test("note preview renders note paper and bounds long text", () => {
  const longText = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}: theorem proof step`).join("\n");
  const item = {
    id: "n1",
    name: "Proof Notes",
    parentId: null,
    trashed: false,
    record: { version: 1, type: "note", data: { text: longText } },
  };
  const node = createDrivePreview(item);
  assert.ok(node);
  assert.equal(node.dataset.previewKind, "note");
  const paper = findByClass(node, "drive-preview-note-paper");
  assert.equal(paper.length, 1);
  assert.match(collectText(node), /30 lines/);
  assert.match(collectText(node), /Preview clipped/);
});

test("experiment preview renders Math Lab and CS Lab metadata without lab execution", () => {
  const item = {
    id: "e1",
    name: "Automata Run",
    parentId: null,
    trashed: false,
    record: {
      version: 1,
      type: "experiment",
      data: {
        appId: "cs-lab",
        state: { labId: "finite-automata", seed: 42, input: "abba", alphabet: ["a", "b"] },
      },
    },
  };
  const node = createDrivePreview(item);
  assert.ok(node);
  assert.equal(node.dataset.previewKind, "experiment");
  const text = collectText(node);
  assert.match(text, /CS Lab/);
  assert.match(text, /finite-automata/);
  assert.match(text, /seed 42/);
  assert.match(text, /abba/);
  assert.match(text, /\[2 items\]/);
});

test("image preview renders single safe raster data URL image", () => {
  const src = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const item = {
    id: "i1",
    name: "Pixel",
    parentId: null,
    trashed: false,
    record: { version: 1, type: "image", data: { src } },
  };
  const node = createDrivePreview(item);
  assert.ok(node);
  assert.equal(node.dataset.previewKind, "image");
  const imgs = findByTag(node, "img");
  // 1 header icon + 1 preview image
  assert.equal(imgs.length, 2);
  const previewImg = imgs.find((img) => img.src === src);
  assert.ok(previewImg);
  assert.equal(previewImg.alt, "Pixel");
  assert.match(collectText(node), /PNG/);
});

test("drive-preview.js contains no eval, innerHTML, remote links, or drive-ui.js cycle", async () => {
  const source = await readFile(new URL("../apps/drive/drive-preview.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\beval\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+Function\b/);
  assert.doesNotMatch(source, /\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b/);
  const withoutSvgNs = source.replaceAll("http://www.w3.org/2000/svg", "");
  assert.doesNotMatch(withoutSvgNs, /https?:\/\//i);
  assert.doesNotMatch(source, /drive-ui\.js/);
});
