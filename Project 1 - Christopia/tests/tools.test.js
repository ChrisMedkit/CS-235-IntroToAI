import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { TOOLS, PLANNED_SERVICES, toolsFor, createInstance } from "../js/tools.js";

const site = new URL("../", import.meta.url);

function checkCatalog(entries) {
  const ids = new Set();
  for (const entry of entries) {
    assert.match(entry.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(!ids.has(entry.id), `Duplicate ID: ${entry.id}`);
    ids.add(entry.id);
    if (entry.status === "planned") {
      assert.ok(!entry.href && !entry.lifecycle);
      continue;
    }
    assert.match(entry.href, /^(math|cs|social)\/[\w-]+\.html$/);
    for (const key of ["href", "preview", "icon"]) {
      assert.ok(existsSync(new URL(entry[key], site)), `${entry.id}: missing ${key} ${entry[key]}`);
    }
  }
}

test("each catalog ID is unique and every launch URL, preview and icon exists", () => {
  checkCatalog([...TOOLS, ...PLANNED_SERVICES]);
  assert.equal(TOOLS.length, 13);
  assert.deepEqual(toolsFor(), [...toolsFor("math"), ...toolsFor("cs"), ...toolsFor("social")]);
  assert.deepEqual(toolsFor("home"), []);
  for (const service of PLANNED_SERVICES) {
    assert.throws(() => createInstance(service.id), /Unknown app/);
  }
});

test("the catalog checks catch collisions with services and missing assets", () => {
  const app = TOOLS[0];
  assert.throws(() => checkCatalog([app, { ...PLANNED_SERVICES[0], id: app.id }]), /Duplicate ID/);
  for (const key of ["href", "preview", "icon"]) {
    const path = key === "href" ? "math/missing.html" : "images/missing.svg";
    assert.throws(() => checkCatalog([{ ...app, [key]: path }]), new RegExp(`missing ${key}`));
  }
});

test("tools declare their file associations, size bounds, lifetime and instance policy", () => {
  for (const { id, size, fileTypes, lifecycle, instancePolicy } of TOOLS) {
    assert.ok(Array.isArray(fileTypes));
    assert.ok(0 < size.minWidth && size.minWidth <= size.width && size.width <= size.maxWidth);
    assert.ok(0 < size.minHeight && size.minHeight <= size.height && size.height <= size.maxHeight);
    assert.match(instancePolicy, /^(single|multiple)$/);
    const embedded = ["matrix", "plotter"].includes(id);
    assert.equal(lifecycle.launch, embedded ? "window" : "page");
    assert.equal(lifecycle.suspend, embedded ? "hide" : "browser");
    assert.equal(lifecycle.resume, embedded ? "show" : "browser");
    assert.equal(lifecycle.close, embedded ? "remove" : "browser");
    assert.match(lifecycle.save, /^(none|export|local|vault)$/);
  }
});

test("instance IDs distinguish independent documents and reserve one journal per desktop", () => {
  const first = createInstance("matrix");
  const second = createInstance("matrix");
  assert.notEqual(first.instanceId, second.instanceId);
  assert.notEqual(first.title, second.title);
  assert.equal(first.tool, second.tool);
  assert.notEqual(createInstance("plotter").instanceId, first.instanceId);
  assert.equal(createInstance("journal").instanceId, createInstance("journal").instanceId);
});

test("static galleries and desktop folders retain direct links without the shell", () => {
  for (const [page, tools] of [
    ["home.html", TOOLS],
    ["social/index.html", toolsFor("social")],
    ["tools.html", [...toolsFor("math"), ...toolsFor("cs")]],
  ]) {
    const url = new URL(page, site);
    const html = readFileSync(url, "utf8");
    const links = [...html.matchAll(/<a\s+href="([^"]+)"/g)].map((m) => new URL(m[1], url).href);
    for (const tool of tools) {
      assert.ok(links.includes(new URL(tool.href, site).href), `${page} needs ${tool.href}`);
    }
  }
});
