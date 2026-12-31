import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getBundleCoverage } from "../scripts/build-bundles.mjs";
import { PLANNED_SERVICES } from "../shared/contracts/tools.js";
import {
  HOME_SERVICES,
  MAX_JOB_VALUES,
  validateServiceBaseUrl,
  parseSummaryValues,
  createServicesController,
  initServicesRack,
} from "../apps/home/services.js";
import {
  validateWindowHref,
  clampWindowPosition,
  createServiceWindowManager,
} from "../core/shell/service-windows.js";

const site = new URL("../", import.meta.url);

function jsonResponse(body, { status = 200, redirected = false } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected,
    async json() {
      return body;
    },
  };
}

test("HOME_SERVICES defines 6 matching services and leaves PLANNED_SERVICES untouched", () => {
  assert.deepEqual(
    HOME_SERVICES.map((s) => s.id),
    ["home-server", "smart-home", "drive", "online", "ai", "media"],
  );
  assert.equal(HOME_SERVICES.find((s) => s.id === "smart-home")?.kind, "read-only");
  assert.equal(HOME_SERVICES.find((s) => s.id === "drive")?.kind, "local-first");
  assert.deepEqual(
    HOME_SERVICES.filter((s) => s.kind === "launcher").map((s) => ({
      id: s.id,
      href: s.href,
      windows: s.windows?.map((w) => ({ id: w.id, title: w.title, href: w.href })),
    })),
    [
      { id: "online", href: "social/online.html", windows: undefined },
      { id: "ai", href: "assistant.html", windows: undefined },
      {
        id: "media",
        href: undefined,
        windows: [
          { id: "arcade", title: "Arcade", href: "arcade.html" },
          { id: "media-center", title: "Media Center", href: "media.html" },
        ],
      },
    ],
  );
  assert.deepEqual(
    HOME_SERVICES.filter((s) => s.kind === "reserved").map((s) => s.id),
    [],
  );
  assert.equal(PLANNED_SERVICES.length, 2);
  assert.deepEqual(
    PLANNED_SERVICES.map((s) => s.id),
    ["home-server", "smart-home"],
  );
});

test("home.html loads bundled home styles (including apps/home/services.css), includes #desktop host, and preserves static fallback links", () => {
  const html = readFileSync(new URL("home.html", site), "utf8");
  const coverage = getBundleCoverage();
  assert.ok(html.includes('<link rel="stylesheet" href="bundles/styles/home.css" />'));
  assert.ok(coverage.styles.home.sources.includes("apps/home/services.css"));
  assert.ok(html.includes('id="desktop"'));
  assert.ok(html.includes('href="social/online.html"'));
  assert.ok(html.includes('href="assistant.html"'));
  assert.ok(html.includes('href="arcade.html"'));
  assert.ok(html.includes('href="media.html"'));
  assert.ok(html.includes("3 launchers"));
  for (const name of ["Home Server", "Smart Home", "Drive", "Online", "AI", "Media"]) {
    assert.ok(html.includes(name), `home.html fallback missing ${name}`);
  }
});

test("validateServiceBaseUrl allows exact loopback http or https only", () => {
  assert.equal(validateServiceBaseUrl("http://127.0.0.1:8787/"), "http://127.0.0.1:8787");
  assert.equal(validateServiceBaseUrl("http://localhost:8787"), "http://localhost:8787");
  assert.equal(validateServiceBaseUrl("http://[::1]:8787"), "http://[::1]:8787");
  assert.equal(validateServiceBaseUrl("https://home.example.com/api/"), "https://home.example.com/api");

  assert.throws(() => validateServiceBaseUrl(""), /non-empty/);
  assert.throws(() => validateServiceBaseUrl("http://example.com:8787"), /loopback/);
  assert.throws(() => validateServiceBaseUrl("http://192.168.1.10:8787"), /loopback/);
  assert.throws(() => validateServiceBaseUrl("http://0.0.0.0:8787"), /loopback/);
  assert.throws(() => validateServiceBaseUrl("ftp://localhost:8787"), /loopback/);
  assert.throws(() => validateServiceBaseUrl("https://user:pass@localhost:8787"), /credentials/);
  assert.throws(() => validateServiceBaseUrl("http://localhost:8787?token=abc"), /query/);
});

test("parseSummaryValues validates finite numbers up to 10,000", () => {
  assert.deepEqual(parseSummaryValues("10, 20 30\n-4.5"), [10, 20, 30, -4.5]);
  assert.throws(() => parseSummaryValues("   "), /at least one/);
  assert.throws(() => parseSummaryValues("10, NaN"), /Invalid number/);
  assert.throws(() => parseSummaryValues("10, Infinity"), /Invalid number/);
  assert.throws(() => parseSummaryValues("0x10"), /Invalid number/);

  const tooMany = Array.from({ length: MAX_JOB_VALUES + 1 }, () => "1").join(",");
  assert.throws(() => parseSummaryValues(tooMany), /10,000/);
});

test("connects, fetches health/metrics/jobs/backup, submits summary job, and enforces no-redirect + no-store", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url === "http://127.0.0.1:8787/health") {
      assert.equal(init.redirect, "error");
      assert.equal(init.cache, "no-store");
      assert.equal(init.headers?.Authorization, undefined);
      return jsonResponse({ ok: true });
    }
    if (url === "http://127.0.0.1:8787/status") {
      assert.equal(init.redirect, "error");
      assert.equal(init.cache, "no-store");
      assert.equal(init.headers.Authorization, "Bearer secret-token");
      return jsonResponse({
        metrics: [{ at: 1700000000000, files: 2, jobs: 1 }],
        jobs: [
          {
            id: "job-1",
            status: "completed",
            result: { count: 4, sum: 100, mean: 25, min: 10, max: 40, median: 25 },
          },
        ],
        lastBackupAt: 1700000005000,
      });
    }
    if (url === "http://127.0.0.1:8787/jobs") {
      assert.equal(init.method, "POST");
      assert.equal(init.redirect, "error");
      assert.equal(init.cache, "no-store");
      assert.equal(init.headers.Authorization, "Bearer secret-token");
      assert.deepEqual(JSON.parse(init.body), { values: [2, 4, 6] });
      return jsonResponse(
        {
          id: "job-2",
          status: "completed",
          result: { count: 3, sum: 12, mean: 4, min: 2, max: 6, median: 4 },
        },
        { status: 201 },
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  let syncCalled = false;
  const controller = createServicesController({
    fetchImpl,
    syncDriveImpl: async () => {
      syncCalled = true;
      return { uploaded: 0, downloaded: 0, conflicts: 0 };
    },
  });

  await controller.connect({ baseUrl: "http://127.0.0.1:8787/", token: "secret-token" });
  assert.equal(syncCalled, false, "connecting must never implicitly upload or sync Drive");

  const snap1 = controller.getSnapshot();
  assert.equal(snap1.connected, true);
  assert.equal(snap1.baseUrl, "http://127.0.0.1:8787");
  assert.equal("token" in snap1, false, "snapshot must never expose token");
  assert.equal(snap1.health.ok, true);
  assert.equal(snap1.metrics.length, 1);
  assert.equal(snap1.jobs.length, 1);
  assert.equal(snap1.lastBackupAt, 1700000005000);

  const jobOutcome = await controller.submitSummaryJob("2, 4, 6");
  assert.equal(jobOutcome.cancelled, false);
  assert.equal(jobOutcome.job.id, "job-2");
  assert.equal(controller.getSnapshot().lastJobResult.result.mean, 4);
  assert.ok(calls.some((c) => c.url.endsWith("/jobs")));
});

test("rejects redirected responses", async () => {
  const controller = createServicesController({
    fetchImpl: async () => jsonResponse({ ok: true }, { status: 200, redirected: true }),
  });
  await assert.rejects(
    () => controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "secret" }),
    /Redirects are not allowed/,
  );
  assert.equal(controller.getSnapshot().connected, false);
});

test("disconnect clears operational info and auth and cancels stale responses", async () => {
  let resolveStatus;
  let abortedSignal = null;

  const fetchImpl = async (url, init) => {
    if (url.endsWith("/health")) {
      return jsonResponse({ ok: true });
    }
    if (url.endsWith("/status")) {
      abortedSignal = init.signal;
      return new Promise((resolve) => {
        resolveStatus = () =>
          resolve(
            jsonResponse({
              metrics: [{ at: 1700000000000, files: 9, jobs: 9 }],
              jobs: [],
              lastBackupAt: 1700000005000,
            }),
          );
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const controller = createServicesController({ fetchImpl });
  const connectPromise = controller.connect({
    baseUrl: "http://127.0.0.1:8787",
    token: "secret-token",
  });

  // Wait a microtask so /health completes and /status is in flight.
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(abortedSignal, "/status should be in flight");
  assert.equal(abortedSignal.aborted, false);

  const afterDisconnect = controller.disconnect();
  assert.equal(abortedSignal.aborted, true, "disconnect must abort in-flight requests");
  assert.equal(afterDisconnect.connected, false);
  assert.equal(afterDisconnect.baseUrl, "");
  assert.equal(afterDisconnect.health, null);
  assert.deepEqual(afterDisconnect.metrics, []);
  assert.deepEqual(afterDisconnect.jobs, []);
  assert.equal(afterDisconnect.lastBackupAt, null);

  // Even if the stale /status promise resolves later, it must be ignored.
  resolveStatus();
  const outcome = await connectPromise;
  assert.equal(outcome.cancelled, true);

  const finalSnap = controller.getSnapshot();
  assert.equal(finalSnap.connected, false);
  assert.equal(finalSnap.health, null);
  assert.deepEqual(finalSnap.metrics, []);
  assert.equal(finalSnap.lastBackupAt, null);
});

test("Drive sync is opt-in, disconnect clears opt-in/retry flags, and explicit re-opt-in syncs cleanly", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith("/health")) return jsonResponse({ ok: true });
    if (url.endsWith("/status")) {
      return jsonResponse({ metrics: [], jobs: [], lastBackupAt: null });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  let syncCalls = 0;
  let shouldFailSync = true;
  const syncDriveImpl = async ({ baseUrl, token }) => {
    syncCalls += 1;
    assert.equal(baseUrl, "http://127.0.0.1:8787");
    assert.equal(token, "tok-1");
    if (shouldFailSync) {
      throw new Error("Network lost");
    }
    return { uploaded: 2, downloaded: 1, conflicts: 0 };
  };

  const controller = createServicesController({ fetchImpl, syncDriveImpl });

  // Opted out: syncDriveNow throws and never calls syncDriveImpl.
  await assert.rejects(() => controller.syncDriveNow(), /opt-in/i);
  assert.equal(syncCalls, 0);

  // Connect while opted out: still no implicit sync.
  await controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-1" });
  assert.equal(syncCalls, 0);

  // Opt in and sync: fails, setting drivePendingRetry = true.
  controller.setDriveOptIn(true);
  await assert.rejects(() => controller.syncDriveNow(), /Network lost/);
  assert.equal(syncCalls, 1);
  assert.equal(controller.getSnapshot().driveOptIn, true);
  assert.equal(controller.getSnapshot().drivePendingRetry, true);

  // Explicit disconnect() resets driveOptIn and drivePendingRetry so reconnect never implicitly uploads.
  const disconnected = controller.disconnect();
  assert.equal(disconnected.driveOptIn, false);
  assert.equal(disconnected.drivePendingRetry, false);
  shouldFailSync = false;
  await controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-1" });
  assert.equal(syncCalls, 1, "reconnect after disconnect must not implicitly upload Drive files");
  assert.equal(controller.getSnapshot().driveOptIn, false);
  assert.equal(controller.getSnapshot().drivePendingRetry, false);

  // Explicitly re-opting in after reconnect syncs cleanly.
  controller.setDriveOptIn(true);
  const syncOutcome = await controller.syncDriveNow();
  assert.equal(syncOutcome.cancelled, false);
  assert.equal(syncCalls, 2);
  assert.equal(controller.getSnapshot().drivePendingRetry, false);
  assert.deepEqual(controller.getSnapshot().driveSyncResult, {
    uploaded: 2,
    downloaded: 1,
    conflicts: 0,
  });

  // Pending retry while disconnected (without disconnect() clearing opt-in) retries on connect unless opted out.
  controller.disconnect();
  controller.setDriveOptIn(true);
  await assert.rejects(() => controller.syncDriveNow(), /Server disconnected/);
  assert.equal(controller.getSnapshot().drivePendingRetry, true);
  await controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-1" });
  assert.equal(syncCalls, 3);
  assert.equal(controller.getSnapshot().drivePendingRetry, false);

  // Opting out before connect suppresses pending retry.
  controller.disconnect();
  controller.setDriveOptIn(true);
  await assert.rejects(() => controller.syncDriveNow(), /Server disconnected/);
  controller.setDriveOptIn(false);
  await controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-1" });
  assert.equal(syncCalls, 3, "must not retry after reconnect when opted out");
});


function createMockDom() {
  const doc = {
    activeElement: null,
    body: null,
    createElement(tag) {
      return makeMockElement(tag, doc);
    },
    createElementNS(_ns, tag) {
      return makeMockElement(tag, doc);
    },
    getElementById(id) {
      return findById(doc.body, id);
    },
  };
  doc.body = makeMockElement("body", doc);
  doc.activeElement = doc.body;
  return doc;
}

function findById(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const found = findById(child, id);
    if (found) return found;
  }
  return null;
}

function makeMockElement(tagName, doc) {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  let _id = "";

  const node = {
    tagName: tagName.toUpperCase(),
    children: [],
    parentNode: null,
    dataset: {},
    style: {},
    hidden: false,
    tabIndex: 0,
    textContent: "",
    contentWindow: {},
    get id() {
      return _id;
    },
    set id(val) {
      _id = String(val);
      attrs.set("id", _id);
    },
    get className() {
      return [...classes].join(" ");
    },
    set className(val) {
      classes.clear();
      for (const c of String(val).split(/\s+/).filter(Boolean)) classes.add(c);
    },
    classList: {
      add(...items) {
        for (const c of items) classes.add(c);
      },
      remove(...items) {
        for (const c of items) classes.delete(c);
      },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) {
          classes.add(c);
        } else {
          classes.delete(c);
        }
      },
      contains(c) {
        return classes.has(c);
      },
    },
    get isConnected() {
      let cur = node;
      while (cur.parentNode) cur = cur.parentNode;
      return cur === doc.body;
    },
    setAttribute(name, val) {
      const s = String(val);
      attrs.set(name, s);
      if (name === "id") _id = s;
    },
    getAttribute(name) {
      return attrs.get(name) ?? null;
    },
    append(...items) {
      for (const item of items) {
        if (typeof item === "string") continue;
        if (item.parentNode) item.parentNode.children = item.parentNode.children.filter((c) => c !== item);
        item.parentNode = node;
        node.children.push(item);
      }
    },
    appendChild(item) {
      node.append(item);
      return item;
    },
    insertBefore(item, ref) {
      if (item.parentNode) item.parentNode.children = item.parentNode.children.filter((c) => c !== item);
      item.parentNode = node;
      const idx = node.children.indexOf(ref);
      if (idx === -1) node.children.push(item);
      else node.children.splice(idx, 0, item);
      return item;
    },
    replaceChildren(...items) {
      for (const c of node.children) c.parentNode = null;
      node.children = [];
      node.append(...items);
    },
    remove() {
      if (!node.parentNode) return;
      node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
      node.parentNode = null;
    },
    contains(target) {
      if (target === node) return true;
      return node.children.some((c) => c.contains(target));
    },
    closest(selector) {
      const parts = selector.split(",").map((s) => s.trim());
      let cur = node;
      while (cur) {
        for (const p of parts) {
          if (p.startsWith(".") && cur.classList.contains(p.slice(1))) return cur;
          if (cur.tagName.toLowerCase() === p) return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    addEventListener(type, fn, opts = {}) {
      if (opts.signal?.aborted) return;
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      opts.signal?.addEventListener?.("abort", () => listeners.get(type)?.delete(fn), { once: true });
    },
    dispatchEvent(event) {
      event.target ??= node;
      for (const fn of listeners.get(event.type) || []) fn(event);
    },
    focus() {
      doc.activeElement = node;
    },
    getBoundingClientRect() {
      return { width: 520, height: 440, top: 0, left: 0 };
    },
    scrollIntoView() {},
  };
  return node;
}

test("validateWindowHref allows clean same-origin paths and rejects tokens or cross-origin URLs", () => {
  assert.equal(validateWindowHref("social/online.html", "https://christopia.local/home.html"), "social/online.html");
  assert.equal(validateWindowHref("assistant.html", "https://christopia.local/home.html"), "assistant.html");
  assert.equal(validateWindowHref("arcade.html", "https://christopia.local/home.html"), "arcade.html");
  assert.equal(validateWindowHref("media.html", "https://christopia.local/home.html"), "media.html");

  assert.throws(() => validateWindowHref("", "https://christopia.local/home.html"), /non-empty/);
  assert.throws(
    () => validateWindowHref("social/online.html?token=secret", "https://christopia.local/home.html"),
    /query/,
  );
  assert.throws(
    () => validateWindowHref("assistant.html#token=secret", "https://christopia.local/home.html"),
    /query/,
  );
  assert.throws(
    () => validateWindowHref("https://evil.example/online.html", "https://christopia.local/home.html"),
    /same-origin/,
  );
});

test("clampWindowPosition keeps title bar and controls reachable within viewport", () => {
  assert.deepEqual(
    clampWindowPosition({ left: -40, top: -20, width: 520, height: 440, viewportWidth: 1000, viewportHeight: 700 }),
    { left: 0, top: 0 },
  );
  assert.deepEqual(
    clampWindowPosition({ left: 900, top: 900, width: 520, height: 440, viewportWidth: 1000, viewportHeight: 700 }),
    { left: 480, top: 664 },
  );
});

test("service window manager provides single-instance, embedded structure, minimize/restore/maximize, focus return, and christopiaClose cleanup", async () => {
  const doc = createMockDom();
  const host = doc.createElement("div");
  host.id = "desktop";
  host.getBoundingClientRect = () => ({ width: 1024, height: 700, top: 48, left: 0 });
  const launcherBtn = doc.createElement("button");
  doc.body.append(launcherBtn, host);
  launcherBtn.focus();

  const manager = createServiceWindowManager({
    container: host,
    doc,
    win: { innerWidth: 1024, innerHeight: 700, addEventListener() {} },
    isStacked: () => false,
  });

  // Open Online window
  const first = manager.openWindow({
    id: "online",
    title: "Online",
    href: "social/online.html",
    launcher: launcherBtn,
  });
  assert.equal(first.created, true);
  assert.equal(first.winEl.parentNode.id, "desktop");
  assert.ok(first.winEl.classList.contains("app-window"));
  const frame = first.winEl.children.find((c) => c.tagName === "IFRAME" && c.classList.contains("app-frame"));
  assert.ok(frame, "iframe.app-frame must be a direct child of #desktop .app-window for core/shell/embedded.js");
  assert.equal(frame.src, "social/online.html");
  assert.equal(doc.activeElement, first.winEl, "opening window focuses the window");

  // Open-in-new-tab link preserves clean href
  const titleBar = first.winEl.children.find((c) => c.classList.contains("title-bar"));
  const actions = titleBar.children.find((c) => c.classList.contains("app-actions"));
  const newTab = actions.children.find((c) => c.tagName === "A");
  assert.equal(newTab.href, "social/online.html");
  assert.equal(newTab.target, "_blank");

  // Single-instance: second open reuses existing window
  const second = manager.openWindow({
    id: "online",
    title: "Online",
    href: "social/online.html",
    launcher: launcherBtn,
  });
  assert.equal(second.created, false);
  assert.equal(second.winEl, first.winEl);

  // Minimize moves focus to dock button, restore focuses window
  assert.equal(manager.minimizeWindow("online"), true);
  assert.equal(first.winEl.hidden, true);
  assert.equal(manager.getState().online.minimized, true);
  assert.equal(doc.activeElement.classList.contains("svc-dock-btn"), true);

  manager.restoreWindow("online");
  assert.equal(first.winEl.hidden, false);
  assert.equal(doc.activeElement, first.winEl);

  // Maximize and restore
  manager.maximizeWindow("online");
  assert.equal(first.winEl.dataset.mode, "maximized");
  manager.restoreWindow("online");
  assert.equal(first.winEl.dataset.mode, "normal");

  // Dragging updates clamped position on desktop
  titleBar.dispatchEvent({
    type: "pointerdown",
    button: 0,
    pointerId: 1,
    clientX: 100,
    clientY: 50,
    target: titleBar,
  });
  titleBar.dispatchEvent({
    type: "pointermove",
    pointerId: 1,
    clientX: 180,
    clientY: 90,
  });
  titleBar.dispatchEvent({ type: "pointerup", pointerId: 1 });
  assert.ok(Number.parseFloat(first.winEl.style.left) >= 0);
  assert.ok(Number.parseFloat(first.winEl.style.top) >= 0);

  // christopiaClose returning false vetoes close
  let closeCalls = 0;
  frame.contentWindow.christopiaClose = async () => {
    closeCalls += 1;
    return false;
  };
  assert.equal(await manager.closeWindow("online"), false);
  assert.equal(closeCalls, 1);
  assert.ok(manager.getState().online);

  // christopiaClose returning true completes close and returns focus to launcher
  frame.contentWindow.christopiaClose = async () => {
    closeCalls += 1;
    return true;
  };
  assert.equal(await manager.closeWindow("online"), true);
  assert.equal(closeCalls, 2);
  assert.equal(manager.getState().online, undefined);
  assert.equal(doc.activeElement, launcherBtn, "closing window returns focus to launcher");
});

test("stacked phone mode clears inline coordinates and disables drag", () => {
  const doc = createMockDom();
  const host = doc.createElement("div");
  host.id = "desktop";
  doc.body.append(host);

  const manager = createServiceWindowManager({
    container: host,
    doc,
    win: { innerWidth: 390, innerHeight: 844, addEventListener() {} },
    isStacked: () => true,
  });

  const { winEl } = manager.openWindow({ id: "ai", title: "Assistant", href: "assistant.html" });
  assert.equal(winEl.style.left, "");
  assert.equal(winEl.style.top, "");

  const titleBar = winEl.children.find((c) => c.classList.contains("title-bar"));
  titleBar.dispatchEvent({
    type: "pointerdown",
    button: 0,
    pointerId: 1,
    clientX: 20,
    clientY: 20,
    target: titleBar,
  });
  titleBar.dispatchEvent({ type: "pointermove", pointerId: 1, clientX: 120, clientY: 120 });
  titleBar.dispatchEvent({ type: "pointerup", pointerId: 1 });
  assert.equal(winEl.style.left, "");
  assert.equal(winEl.style.top, "");
});

test("Media rack bay opens single-instance Arcade and Media Center windows and preserves new-tab links", () => {
  const doc = createMockDom();
  const section = doc.createElement("section");
  section.id = "services";
  const rackUnits = doc.createElement("ul");
  rackUnits.id = "rack-units";
  const summaryEl = doc.createElement("p");
  summaryEl.id = "rack-summary";
  const desktop = doc.createElement("div");
  desktop.id = "desktop";
  section.append(rackUnits, summaryEl);
  section.querySelector = (sel) => {
    if (sel === "#rack-units") return rackUnits;
    if (sel === "#rack-summary") return summaryEl;
    return null;
  };
  doc.body.append(section, desktop);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = doc;
  globalThis.window = { innerWidth: 1200, innerHeight: 800, addEventListener() {} };
  try {
    doc.getElementById = (id) => (id === "desktop" ? desktop : null);
    initServicesRack({
      container: section,
      fetchImpl: async () => jsonResponse({ ok: true }),
      syncDriveImpl: async () => ({ uploaded: 0, downloaded: 0, conflicts: 0 }),
    });

    assert.equal(rackUnits.children.length, 6, "retains 6 Home bays");
    assert.ok(summaryEl.textContent.includes("3 launchers"));

    const mediaBay = rackUnits.children[5];
    const buttons = [];
    const links = [];
    function walk(node) {
      if (node.tagName === "BUTTON") buttons.push(node);
      if (node.tagName === "A") links.push(node);
      for (const child of node.children ?? []) walk(child);
    }
    walk(mediaBay);

    const arcadeBtn = buttons.find((b) => b.textContent === "Open Arcade");
    const mediaBtn = buttons.find((b) => b.textContent === "Open Media Center");
    assert.ok(arcadeBtn, "Open Arcade button present");
    assert.ok(mediaBtn, "Open Media Center button present");

    assert.ok(
      links.some((a) => a.href === "arcade.html" && a.target === "_blank" && a.rel === "noopener noreferrer"),
      "Arcade new-tab link present",
    );
    assert.ok(
      links.some((a) => a.href === "media.html" && a.target === "_blank" && a.rel === "noopener noreferrer"),
      "Media Center new-tab link present",
    );

    arcadeBtn.dispatchEvent({ type: "click" });
    arcadeBtn.dispatchEvent({ type: "click" });
    mediaBtn.dispatchEvent({ type: "click" });

    const openWindows = desktop.children.filter((c) => c.classList.contains("app-window"));
    assert.equal(openWindows.length, 2, "two single-instance windows open");
    assert.equal(openWindows[0].dataset.serviceId, "arcade");
    assert.equal(openWindows[1].dataset.serviceId, "media-center");
    assert.equal(arcadeBtn.textContent, "Focus Arcade");
    assert.equal(mediaBtn.textContent, "Focus Media Center");
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});
