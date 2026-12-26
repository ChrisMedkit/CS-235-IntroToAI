import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { HOME_SERVICES as CATALOG_SERVICES } from "../shared/contracts/service-catalog.js";
import { HOME_SERVICES as SERVICES_REEXPORT, createServicesController } from "../apps/home/services.js";
import { MATH_LAB_IDS, CS_LAB_IDS } from "../shared/contracts/ids.js";
import { labs as MATH_LABS } from "../apps/labs/math.js";
import { labs as CS_LABS } from "../apps/labs/cs.js";
import { validateCSState } from "../apps/computer-science/cs-documents.js";
import { validateSharedRecord } from "../apps/experiments/experiment-records.js";
import { writeMath } from "../apps/mathematics/math-documents.js";

const siteRoot = new URL("../", import.meta.url);
const siteRootPath = fileURLToPath(siteRoot);

function readModule(relPath) {
  return readFileSync(new URL(relPath, siteRoot), "utf8");
}

function runSubprocessModuleCheck(script) {
  const res = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: siteRootPath,
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(
    res.status,
    0,
    `Subprocess failed (status=${res.status}, signal=${res.signal}, error=${res.error?.message ?? "none"}):\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
  );
  return JSON.parse(res.stdout.trim().split("\n").pop());
}

test("service-catalog.js is pure and re-exported identically by services.js", () => {
  assert.strictEqual(SERVICES_REEXPORT, CATALOG_SERVICES);
  assert.equal(CATALOG_SERVICES.length, 6);

  const catalogSrc = readModule("shared/contracts/service-catalog.js");
  assert.doesNotMatch(catalogSrc, /^\s*import\s+/m);

  const controlsSrc = readModule("apps/desktop/controls.js");
  assert.match(controlsSrc, /from\s+["']\.\.\/\.\.\/shared\/contracts\/service-catalog\.js["']/);
  assert.doesNotMatch(controlsSrc, /from\s+["']\.\.\/\.\.\/apps\/home\/services\.js["']/);
});

test("shared/contracts/ids.js has exact parity with labs/math.js and labs/cs.js", () => {
  assert.deepEqual(
    [...MATH_LAB_IDS],
    MATH_LABS.map((lab) => lab.id),
  );
  assert.deepEqual(
    [...CS_LAB_IDS],
    CS_LABS.map((lab) => lab.id),
  );
  assert.ok(Object.isFrozen(MATH_LAB_IDS));
  assert.ok(Object.isFrozen(CS_LAB_IDS));

  const idsSrc = readModule("shared/contracts/ids.js");
  assert.doesNotMatch(idsSrc, /^\s*import\s+/m);
});

test("document and experiment validators use shared/contracts/ids.js instead of full lab engines", async () => {
  for (const rel of ["apps/mathematics/math-documents.js", "apps/computer-science/cs-documents.js", "apps/experiments/experiment-records.js"]) {
    const src = readModule(rel);
    assert.match(src, /from\s+["']\.\.\/\.\.\/shared\/contracts\/ids\.js["']/, `${rel} should import ./shared/contracts/ids.js`);
    assert.doesNotMatch(src, /["'][^"\x27]*\/labs\/math\.js["']/, `${rel} must not import labs/math.js`);
    assert.doesNotMatch(src, /["'][^"\x27]*\/labs\/cs\.js["']/, `${rel} must not import labs/cs.js`);
  }

  // Verify validation accepts every known ID and rejects unknown IDs.
  for (const id of CS_LAB_IDS) {
    const state = validateCSState("cs-lab", { category: "cs", labId: id, input: "", seed: 1, index: 0 });
    assert.equal(state.labId, id);
    const rec = validateSharedRecord({
      version: 1,
      type: "experiment",
      data: {
        appId: "cs-lab",
        state: { category: "cs", labId: id, input: "", seed: 1, index: 0 },
      },
    });
    assert.equal(rec.data.state.labId, id);
  }
  assert.throws(
    () => validateCSState("cs-lab", { category: "cs", labId: "nonexistent-cs-lab", input: "", seed: 1, index: 0 }),
    /Invalid cs-lab labId/i,
  );

  for (const id of MATH_LAB_IDS) {
    const rec = validateSharedRecord({
      version: 1,
      type: "experiment",
      data: {
        appId: "math-lab",
        state: { category: "math", labId: id, input: "", seed: 1, index: 0 },
      },
    });
    assert.equal(rec.data.state.labId, id);
  }
  assert.throws(
    () =>
      validateSharedRecord({
        version: 1,
        type: "experiment",
        data: {
          appId: "math-lab",
          state: { category: "math", labId: "nonexistent-math-lab", input: "", seed: 1, index: 0 },
        },
      }),
    /Unknown math labId/i,
  );

  const mockMathDoc = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    defaultView: { christopiaLab: { setState() {} } },
  };
  await assert.rejects(
    () =>
      writeMath("math-lab", mockMathDoc, {
        version: 1,
        type: "experiment",
        data: {
          appId: "math-lab",
          state: { category: "math", labId: "nonexistent-math-lab", input: "", seed: 1, index: 0 },
        },
      }),
    /Invalid math-lab labId/i,
  );
});

test("controls and document/record modules do not load services, drive-sync, or full lab engines", () => {
  const result = runSubprocessModuleCheck(`
    import { registerHooks } from "node:module";
    const loaded = [];
    registerHooks({
      load(url, context, nextLoad) {
        loaded.push(url);
        return nextLoad(url, context);
      },
    });
    await import("./apps/desktop/controls.js");
    await import("./apps/mathematics/math-documents.js");
    await import("./apps/computer-science/cs-documents.js");
    await import("./apps/experiments/experiment-records.js");
    console.log(JSON.stringify({ loaded }));
  `);

  const joined = result.loaded.join("\n");
  assert.doesNotMatch(joined, /\/apps\/home\/services\.js/);
  assert.doesNotMatch(joined, /\/core\/networking\/drive-sync\.js/);
  assert.doesNotMatch(joined, /\/apps\/labs\/math\.js/);
  assert.doesNotMatch(joined, /\/apps\/labs\/cs\.js/);
});

test("services.js lazy-loads drive-sync.js only on opt-in sync", async () => {
  const servicesSrc = readModule("apps/home/services.js");
  assert.doesNotMatch(servicesSrc, /^\s*import\s+.*drive-sync\.js/m);

  // Without opt-in, drive-sync.js is never loaded.
  const optedOutResult = runSubprocessModuleCheck(`
    import { registerHooks } from "node:module";
    const loaded = [];
    registerHooks({
      load(url, context, nextLoad) {
        loaded.push(url);
        return nextLoad(url, context);
      },
    });
    const { createServicesController } = await import("./apps/home/services.js");
    const controller = createServicesController();
    let threw = false;
    try {
      await controller.syncDriveNow();
    } catch {
      threw = true;
    }
    console.log(JSON.stringify({ threw, loadedDriveSync: loaded.some((u) => u.endsWith("/core/networking/drive-sync.js")) }));
  `);
  assert.equal(optedOutResult.threw, true);
  assert.equal(optedOutResult.loadedDriveSync, false);

  // With opt-in and connected server (no syncDriveImpl override), drive-sync.js is dynamically loaded.
  const controller = createServicesController({
    fetchImpl: async (url) => {
      if (url.endsWith("/health")) {
        return { ok: true, status: 200, redirected: false, async json() { return { ok: true }; } };
      }
      if (url.endsWith("/status")) {
        return { ok: true, status: 200, redirected: false, async json() { return { metrics: [], jobs: [], lastBackupAt: null }; } };
      }
      throw new Error("unexpected fetch");
    },
  });
  await controller.connect({ baseUrl: "https://example.test", token: "tok" });
  controller.setDriveOptIn(true);
  // In Node without IndexedDB, drive-sync.js loads and fails cleanly inside syncDrive(), proving lazy import ran.
  await assert.rejects(() => controller.syncDriveNow());
});

test("script.js dynamically imports services.js only when #services exists and preserves fallback", () => {
  const scriptSrc = readModule("core/shell/script.js");
  assert.doesNotMatch(scriptSrc, /^\s*import\s+.*services\.js/m);
  assert.match(scriptSrc, /import\(["']\.\.\/\.\.\/apps\/home\/services\.js["']\)/);

  const makeHarness = (hasServices) => `
    import { registerHooks } from "node:module";
    const loaded = [];
    registerHooks({
      load(url, context, nextLoad) {
        loaded.push(url);
        return nextLoad(url, context);
      },
    });
    const listeners = {};
    const makeEl = (tag) => ({
      tagName: String(tag || "div").toUpperCase(),
      className: "",
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      dataset: {},
      style: { setProperty() {} },
      children: [],
      setAttribute() {},
      getAttribute() { return null; },
      addEventListener() {},
      append(...nodes) { this.children.push(...nodes); },
      replaceChildren(...nodes) { this.children = nodes; },
      querySelector() { return makeEl("div"); },
      querySelectorAll() { return []; },
      closest() { return null; },
    });
    let resolveServicesHydrated;
    const servicesHydrated = new Promise((resolve) => {
      resolveServicesHydrated = resolve;
    });
    const rackUnitsEl = makeEl("div");
    const origReplaceChildren = rackUnitsEl.replaceChildren.bind(rackUnitsEl);
    rackUnitsEl.replaceChildren = (...nodes) => {
      origReplaceChildren(...nodes);
      resolveServicesHydrated();
    };
    const servicesEl = ${hasServices ? `{
      id: "services",
      children: [],
      querySelector(sel) {
        if (sel === "#rack-units") return rackUnitsEl;
        if (sel === "#rack-summary") return makeEl("div");
        return null;
      },
    }` : "null"};
    globalThis.setInterval = () => 0;
    globalThis.clearInterval = () => {};
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.location = { href: "https://example.test/home.html", pathname: "/home.html" };
    globalThis.window = {
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      addEventListener() {},
    };
    globalThis.localStorage = { getItem: () => null, setItem() {} };
    globalThis.document = {
      title: "Christopia: Home",
      documentElement: { classList: { contains: () => false }, dataset: {} },
      body: { dataset: { root: "" }, append() {}, classList: { contains: () => false } },
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
      getElementById(id) { return id === "services" ? servicesEl : null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement: makeEl,
    };
    await import("./core/shell/script.js");
    for (const fn of listeners.DOMContentLoaded || []) {
      await fn();
    }
    if (${Boolean(hasServices)}) {
      await servicesHydrated;
    } else {
      await new Promise((r) => setImmediate(r));
    }
    console.log(JSON.stringify({ loadedServices: loaded.some((u) => u.endsWith("/apps/home/services.js")) }));
  `;

  const withoutServices = runSubprocessModuleCheck(makeHarness(false));
  assert.equal(withoutServices.loadedServices, false);

  const withServices = runSubprocessModuleCheck(makeHarness(true));
  assert.equal(withServices.loadedServices, true);
});
