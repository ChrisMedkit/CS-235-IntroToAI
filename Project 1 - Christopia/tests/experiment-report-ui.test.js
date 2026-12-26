import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperimentReport } from "../apps/experiments/experiment-report-ui.js";

function createMockDom() {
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

  function createMockElement(tagName, doc) {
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
      type: "",
      value: "",
      autocomplete: "",
      spellcheck: true,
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
      addEventListener(type, fn, opts) {
        if (opts?.signal?.aborted) return;
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
        opts?.signal?.addEventListener?.("abort", () => {
          listeners.get(type)?.delete(fn);
        });
      },
      dispatchEvent(event) {
        event.target = event.target ?? el;
        event.preventDefault = event.preventDefault ?? (() => {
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
        function matches(node) {
          if (selector.startsWith("#")) return node.id === selector.slice(1);
          if (selector.startsWith(".")) {
            return node.className.split(/\s+/).includes(selector.slice(1));
          }
          return false;
        }
        function search(node) {
          for (const child of node.children) {
            if (matches(child)) return child;
            const found = search(child);
            if (found) return found;
          }
          return null;
        }
        return search(el);
      },
    };
    return el;
  }

  const doc = {
    defaultView: { URL: URLMock, Blob: MockBlob },
    body: null,
    createElement(tag) {
      return createMockElement(tag, doc);
    },
  };
  doc.body = createMockElement("body", doc);
  const root = createMockElement("div", doc);
  doc.body.append(root);

  return { doc, root, createdUrls, revokedUrls, clickedLinks };
}

function makeSnapshot({ id = "exp-1", title = "Shear Matrix", revision = 1, input = "2 0\n0 3", notes = "Scale" } = {}) {
  return {
    id,
    title,
    revision,
    record: {
      version: 1,
      type: "experiment",
      data: {
        appId: "math-lab",
        state: {
          category: "math",
          labId: "transform",
          input,
          notes,
        },
      },
    },
  };
}

test("createExperimentReport validates root and mounts expanded visible controls", () => {
  assert.throws(() => createExperimentReport({}), TypeError);

  const { root } = createMockDom();
  const ui = createExperimentReport({ root });

  const token = root.querySelector("#exp-ai-token");
  const ask = root.querySelector("#exp-ai-ask");
  const answer = root.querySelector("#exp-ai-answer");
  const exp = root.querySelector("#exp-export");
  const summary = root.querySelector("#exp-summary");

  assert.ok(token);
  assert.equal(token.type, "password");
  assert.equal(token.autocomplete, "off");
  assert.ok(ask);
  assert.equal(ask.disabled, true);
  assert.ok(answer);
  assert.ok(exp);
  assert.equal(exp.disabled, true);
  assert.ok(summary);
  assert.equal(root.querySelector(".exp-report").hidden, false);

  ui.destroy();
});

test("setSnapshot renders offline summary and #exp-ai-ask queries current saved revision at getBaseUrl()", async () => {
  const { root } = createMockDom();
  const notifications = [];
  const fetchCalls = [];

  const ui = createExperimentReport({
    root,
    notify: (msg) => notifications.push(msg),
    getBaseUrl: () => "http://127.0.0.1:8787",
    fetchImpl: async (url, init) => {
      fetchCalls.push({ url, init, body: JSON.parse(init.body) });
      return {
        ok: true,
        status: 200,
        redirected: false,
        async json() {
          return {
            answer: "[Source-backed] Determinant is 6 and orientation is preserved.",
            citations: ["exp-1"],
          };
        },
      };
    },
  });

  ui.setSnapshot(makeSnapshot({ id: "exp-1", title: "Scale <script>alert(1)</script>", revision: 2 }));

  const summary = root.querySelector("#exp-summary");
  assert.match(summary.textContent, /Determinant: 6/);
  assert.match(root.querySelector("#exp-meta").textContent, /Scale <script>alert\(1\)<\/script> \(rev 2\)/);

  const token = root.querySelector("#exp-ai-token");
  const ask = root.querySelector("#exp-ai-ask");
  const answer = root.querySelector("#exp-ai-answer");

  token.value = "home-secret-123";
  assert.equal(ask.disabled, false);

  ask.click();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, "http://127.0.0.1:8787/ai");
  assert.equal(fetchCalls[0].init.headers.Authorization, "Bearer home-secret-123");
  assert.equal(fetchCalls[0].body.excerpts.length, 1);
  assert.match(fetchCalls[0].body.question, /revision 2/i);
  assert.equal(answer.textContent, "[Source-backed] Determinant is 6 and orientation is preserved.");
  assert.ok(notifications.some((n) => /updated/i.test(n)));

  ui.destroy();
});

test("aborts stale AI request on revision change and scrubs credentials/answer on clear and destroy", async () => {
  const { root } = createMockDom();
  const signals = [];

  const ui = createExperimentReport({
    root,
    getBaseUrl: () => "http://127.0.0.1:8787",
    fetchImpl: (url, init) => {
      signals.push(init.signal);
      return new Promise((resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    },
  });

  ui.setSnapshot(makeSnapshot({ id: "exp-1", revision: 1 }));
  const token = root.querySelector("#exp-ai-token");
  const ask = root.querySelector("#exp-ai-ask");
  const answer = root.querySelector("#exp-ai-answer");

  token.value = "mem-token";
  ask.click();
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, false);

  // Revision change aborts in-flight request
  ui.setSnapshot(makeSnapshot({ id: "exp-1", revision: 2, input: "1 0\n0 1" }));
  assert.equal(signals[0].aborted, true);
  assert.equal(answer.textContent, "");

  // Another request, then clear() aborts and scrubs token + summary + answer
  ask.click();
  assert.equal(signals.length, 2);
  assert.equal(signals[1].aborted, false);

  ui.clear();
  assert.equal(signals[1].aborted, true);
  assert.equal(token.value, "");
  assert.equal(answer.textContent, "");
  assert.equal(ask.disabled, true);
  assert.equal(root.querySelector("#exp-export").disabled, true);

  // Start request and destroy()
  ui.setSnapshot(makeSnapshot({ id: "exp-2", revision: 1 }));
  token.value = "mem-token-2";
  ask.click();
  assert.equal(signals.length, 3);
  assert.equal(signals[2].aborted, false);

  ui.destroy();
  assert.equal(signals[2].aborted, true);
  assert.equal(token.value, "");
  assert.equal(root.children.length, 0);
});

test("#exp-export generates .tex report and cleans up Blob URL", async () => {
  const { root, createdUrls, revokedUrls, clickedLinks } = createMockDom();
  const ui = createExperimentReport({
    root,
    getBaseUrl: () => "http://127.0.0.1:8787",
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      redirected: false,
      async json() {
        return { answer: "Explanation text", citations: ["exp-9"] };
      },
    }),
  });

  ui.setSnapshot(makeSnapshot({ id: "exp-9", title: "Export Test", revision: 4 }));
  root.querySelector("#exp-ai-token").value = "tok";
  root.querySelector("#exp-ai-ask").click();
  await new Promise((r) => setTimeout(r, 10));

  root.querySelector("#exp-export").click();

  assert.equal(createdUrls.length, 1);
  assert.equal(revokedUrls.length, 1);
  assert.equal(revokedUrls[0], createdUrls[0].url);
  assert.equal(clickedLinks.length, 1);
  assert.equal(clickedLinks[0].download, "exp-9-rev-4.tex");

  const tex = await createdUrls[0].blob.text();
  assert.match(tex, /\\documentclass\{article\}/);
  assert.match(tex, /Revision 4/);
  assert.match(tex, /Explanation text/);

  ui.destroy();
});
