import assert from "node:assert/strict";
import { test } from "node:test";
import { getSameOriginDoc, waitForWindowDoc } from "../core/security/frame-access.js";

test("document exchange requires both the declared and loaded catalog route", async t => {
  const location = new URL("https://example.test/Project%201/tools.html");
  const old = globalThis.window;
  globalThis.window = { location };
  t.after(() => {
    if (old === undefined) delete globalThis.window;
    else globalThis.window = old;
  });
  let reads = 0;
  const doc = {};
  const frame = {
    src: "math/matrix.html?embedded=1",
    getAttribute(name) { return this[name]; },
    contentWindow: { location: new URL("math/matrix.html?embedded=1#result", location) },
    get contentDocument() { reads++; return doc; },
  };
  const win = { dataset: { appId: "matrix" }, ready: Promise.resolve(), querySelector: () => frame };
  assert.equal(await waitForWindowDoc(win), doc);
  for (const route of ["social/journal.html", "/other/math/matrix.html", "about:blank",
    "https://other.test/Project%201/math/matrix.html"]) {
    frame.contentWindow.location = new URL(route, location);
    assert.throws(() => getSameOriginDoc(win), /Blocked/);
  }
  frame.contentWindow.location = new URL("math/matrix.html", location);
  frame.src = "social/journal.html";
  assert.throws(() => getSameOriginDoc(win), /Blocked/);
  win.dataset.appId = "journal";
  assert.throws(() => getSameOriginDoc(win), /not eligible/);
  assert.equal(reads, 1);
});
