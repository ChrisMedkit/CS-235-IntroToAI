// Tests for core/shell/session.js (Phase I A7-A9):
// legacy migration, damaged/corrupt recovery, future-version protection,
// journal lock & privacy sanitization, layout reset, and file reference handling.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import {
  SESSION_KEY,
  SESSION_VERSION,
  clampWindowBounds,
  getViewportBounds,
  installSession,
  isSocialApp,
  parseSessionSnapshot,
  serializeSessionSnapshot,
} from "../core/shell/session.js";

const TRANSIENT_LOAD_FAIL_SYM = Symbol.for("christopia.transientLoadFailure");
const SYNTHETIC_SECRET = "SYNTHETIC_PRIVATE_CANARY_9912";

function createStorageMock() {
  const map = new Map();
  return {
    map,
    blockedRead: false,
    blockedWrite: false,
    getItem(key) {
      if (this.blockedRead) throw new Error("SecurityError");
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (this.blockedWrite || this.blockedRead) {
        throw new Error(this.blockedRead ? "SecurityError" : "QuotaExceededError");
      }
      map.set(key, String(value));
    },
    removeItem(key) {
      if (this.blockedWrite || this.blockedRead) throw new Error("SecurityError");
      map.delete(key);
    },
  };
}

function createEventTargetMock() {
  const listeners = new Map();
  return {
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      const set = listeners.get(type);
      set.add(fn);
      if (opts?.signal) {
        opts.signal.addEventListener("abort", () => set.delete(fn), { once: true });
      }
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const set = listeners.get(event.type);
      if (!set) return true;
      for (const fn of [...set]) fn(event);
      return true;
    },
  };
}

function createStyleMock(initial = {}) {
  const props = new Map();
  return {
    left: initial.left ?? "",
    top: initial.top ?? "",
    width: initial.width ?? "",
    height: initial.height ?? "",
    zIndex: initial.zIndex ?? "",
    setProperty(name, value) {
      props.set(name, String(value));
    },
    getPropertyValue(name) {
      return props.get(name) ?? "";
    },
  };
}

function createWindowMock(appId, overrides = {}) {
  return {
    dataset: { appId, mode: "normal", ...(overrides.dataset || {}) },
    style: createStyleMock(overrides.style),
    hidden: Boolean(overrides.hidden),
    offsetLeft: overrides.offsetLeft ?? 0,
    offsetTop: overrides.offsetTop ?? 0,
    offsetWidth: overrides.offsetWidth ?? 600,
    offsetHeight: overrides.offsetHeight ?? 480,
    ready: overrides.ready ?? Promise.resolve(),
    querySelector: overrides.querySelector ?? (() => null),
    ...overrides,
    dataset: { appId, mode: "normal", ...(overrides.dataset || {}) },
    style: overrides.style ?? createStyleMock(),
  };
}

function setupGlobals({ width = 1280, height = 800, wide = true } = {}) {
  const storage = createStorageMock();
  const docTarget = createEventTargetMock();
  const winTarget = createEventTargetMock();
  const mediaTarget = createEventTargetMock();

  const desktopEl = {
    clientWidth: width,
    classList: { contains: (cls) => cls === "is-draggable" && wide },
    getBoundingClientRect: () => ({ top: 0 }),
  };

  const doc = {
    ...docTarget,
    getElementById: (id) => (id === "desktop" ? desktopEl : null),
    querySelector: () => null,
  };

  const win = {
    ...winTarget,
    innerWidth: width,
    innerHeight: height,
    scrollY: 0,
    matchMedia: () => ({
      matches: wide,
      addEventListener: mediaTarget.addEventListener,
      removeEventListener: mediaTarget.removeEventListener,
      dispatchEvent: mediaTarget.dispatchEvent,
    }),
  };

  globalThis.localStorage = storage;
  globalThis.document = doc;
  globalThis.window = win;

  return { storage, doc, win, mediaTarget, desktopEl };
}

function createShellMock({
  enabled = () => true,
  openImpl,
  loadFileImpl,
  resetLayoutImpl,
  initialWorkspace = 1,
} = {}) {
  const openWindows = [];
  let activeWin = null;
  let currentWorkspace = initialWorkspace;
  const notifications = [];
  const utilities = new Map();
  let zCounter = 10;

  const applyWorkspaceVisibility = () => {
    for (const w of openWindows) {
      const ws = Number(w.dataset?.workspace || 1);
      if (ws === currentWorkspace) {
        delete w.dataset.workspaceInactive;
      } else {
        w.dataset.workspaceInactive = "true";
      }
    }
  };

  const shell = {
    apps: () => [...openWindows],
    active: () => activeWin,
    workspace: () => currentWorkspace,
    switchWorkspace: (n) => {
      if (Number.isInteger(n) && n >= 1 && n <= 4) {
        currentWorkspace = n;
        applyWorkspaceVisibility();
        if (activeWin && Number(activeWin.dataset?.workspace || 1) !== currentWorkspace) {
          activeWin =
            openWindows.findLast(
              (item) => !item.hidden && Number(item.dataset?.workspace || 1) === currentWorkspace,
            ) ?? null;
        }
      }
    },
    enabled,
    notify: (msg) => notifications.push(msg),
    addUtility: (label, fn) => utilities.set(label, fn),
    open: async (appId, opts = {}) => {
      const targetWs =
        Number.isInteger(opts?.workspace) && opts.workspace >= 1 && opts.workspace <= 4
          ? opts.workspace
          : currentWorkspace;
      if (openImpl) {
        const custom = await openImpl(appId, openWindows, opts);
        if (!custom) return null;
        if (!openWindows.includes(custom)) openWindows.push(custom);
        custom.dataset.workspace = String(targetWs);
        applyWorkspaceVisibility();
        custom.style.zIndex = String(++zCounter);
        activeWin = custom;
        return custom;
      }
      const w = createWindowMock(appId, { dataset: { workspace: String(targetWs) } });
      w.style.zIndex = String(++zCounter);
      openWindows.push(w);
      applyWorkspaceVisibility();
      activeWin = w;
      return w;
    },
    focus: (w) => {
      if (openWindows.includes(w)) {
        w.hidden = false;
        w.style.zIndex = String(++zCounter);
        activeWin = w;
      }
    },
    minimize: (w) => {
      w.hidden = true;
      if (activeWin === w) {
        activeWin = openWindows.findLast((item) => !item.hidden) ?? null;
      }
    },
    maximize: (w) => {
      w.dataset.mode = "maximized";
    },
    snap: (w, side) => {
      w.dataset.mode = side;
    },
    resetLayout: async () => {
      if (resetLayoutImpl) await resetLayoutImpl(openWindows);
      for (const w of openWindows) {
        delete w.dataset.moved;
        w.dataset.mode = "normal";
        w.style.left = "";
        w.style.top = "";
        w.style.width = "";
        w.style.height = "";
      }
    },
    loadFile: loadFileImpl,
    _notifications: notifications,
    _utilities: utilities,
    _openWindows: openWindows,
  };
  return shell;
}

const origStorage = globalThis.localStorage;
const origDoc = globalThis.document;
const origWin = globalThis.window;

beforeEach(() => {
  setupGlobals();
});

afterEach(() => {
  globalThis.localStorage = origStorage;
  globalThis.document = origDoc;
  globalThis.window = origWin;
});

test("parseSessionSnapshot migrates legacy array, apps object, and v0 snapshots", () => {
  // Legacy unversioned array with old field aliases
  const legacyArray = JSON.stringify([
    { app: "matrix", left: 40, top: 60, w: 500, h: 400, docId: "doc-m1", active: true },
    { toolId: "plotter", snap: "right", hidden: true, documentId: "doc-p1" },
  ]);
  const res1 = parseSessionSnapshot(legacyArray);
  assert.equal(res1.status, "ok");
  assert.equal(res1.migrated, true);
  assert.equal(res1.version, 0);
  assert.equal(res1.snapshot.version, SESSION_VERSION);
  assert.equal(res1.snapshot.activeIndex, 0);
  assert.deepEqual(res1.snapshot.windows[0], {
    appId: "matrix",
    mode: "normal",
    minimized: false,
    moved: true,
    x: 40,
    y: 60,
    width: 500,
    height: 400,
    fileId: "doc-m1",
  });
  assert.deepEqual(res1.snapshot.windows[1], {
    appId: "plotter",
    mode: "right",
    minimized: true,
    moved: false,
    fileId: "doc-p1",
  });

  // Legacy { version: "0.9", apps: [...], activeId }
  const legacyObj = JSON.stringify({
    version: "0.9",
    activeId: "win-2",
    apps: [
      { id: "latex", state: "maximized" },
      { id: "scanner", instanceId: "win-2", maximized: true },
    ],
  });
  const res2 = parseSessionSnapshot(legacyObj);
  assert.equal(res2.status, "ok");
  assert.equal(res2.migrated, true);
  assert.equal(res2.version, 0.9);
  assert.equal(res2.snapshot.activeIndex, 1);
  assert.equal(res2.snapshot.windows[0].mode, "maximized");
  assert.equal(res2.snapshot.windows[1].mode, "maximized");
});

test("parseSessionSnapshot handles empty, corrupt, and partially damaged snapshots", () => {
  assert.equal(parseSessionSnapshot(null).status, "empty");
  assert.equal(parseSessionSnapshot(undefined).status, "empty");

  for (const bad of ["", "   ", "{not json", "123", "true", JSON.stringify({ version: 1 })]) {
    const res = parseSessionSnapshot(bad);
    assert.equal(res.status, "corrupt");
    assert.equal(res.snapshot, null);
    assert.ok(res.warnings.length > 0);
  }

  // Partially damaged: invalid entry, unknown app, bad mode, bad dims, bad activeIndex, oversized fileId
  const damaged = JSON.stringify({
    version: 1,
    activeIndex: 99,
    windows: [
      "not-an-object",
      { appId: "nonexistent-app" },
      {
        appId: "plotter",
        mode: "tilted",
        x: "bad",
        y: 25,
        width: -100,
        height: 300,
        fileId: "x".repeat(300),
      },
      { appId: "latex", minimized: true },
    ],
  });
  const repaired = parseSessionSnapshot(damaged);
  assert.equal(repaired.status, "repaired");
  assert.ok(repaired.warnings.length > 0);
  assert.equal(repaired.snapshot.windows.length, 2);
  assert.equal(repaired.snapshot.windows[0].appId, "plotter");
  assert.equal(repaired.snapshot.windows[0].mode, "normal");
  assert.equal(repaired.snapshot.windows[0].x, undefined);
  assert.equal(repaired.snapshot.windows[0].y, 25);
  assert.equal(repaired.snapshot.windows[0].width, undefined);
  assert.equal(repaired.snapshot.windows[0].height, 300);
  assert.equal(repaired.snapshot.windows[0].fileId, undefined);
  // Falls back to last non-minimized window (index 0: plotter)
  assert.equal(repaired.snapshot.activeIndex, 0);
});

test("future-version snapshots are preserved untouched on parse, restore, save, reset, and pagehide", async () => {
  const { storage, doc, win } = setupGlobals();
  for (const futureVer of [2, 99, "2.0", "v3.1", "1.1", "1.0.1", "v1.0.1", "1.0.0.1"]) {
    const parsed = parseSessionSnapshot(JSON.stringify({ version: futureVer, windows: [] }));
    assert.equal(parsed.status, "future");
    assert.equal(parsed.snapshot, null);
  }
  assert.equal(parseSessionSnapshot(JSON.stringify({ version: "1.0.0", windows: [] })).status, "ok");

  const futurePatchRaw = JSON.stringify({
    version: "1.0.1",
    windows: [{ appId: "plotter", futureField: "keep-patch" }],
  });
  storage.setItem(SESSION_KEY, futurePatchRaw);
  const patchShell = createShellMock();
  const patchHandle = await installSession(patchShell);
  assert.equal(patchHandle.save(), false);
  assert.equal(storage.getItem(SESSION_KEY), futurePatchRaw);
  patchHandle.uninstall();

  const futureRaw = JSON.stringify({
    version: 99,
    activeIndex: 0,
    windows: [{ appId: "plotter", futureField: "keep-me" }],
  });
  storage.setItem(SESSION_KEY, futureRaw);

  const shell = createShellMock();
  const handle = await installSession(shell);

  assert.equal(shell.apps().length, 0);
  assert.ok(shell._notifications.some((m) => /newer version/i.test(m)));
  assert.equal(storage.getItem(SESSION_KEY), futureRaw);

  // User opens a window, triggers change, save(), resetLayout(), pagehide -> still preserved!
  await shell.open("matrix");
  doc.dispatchEvent(new CustomEvent("astra:change"));
  assert.equal(handle.save(), false);
  await handle.resetLayout();
  win.dispatchEvent(new Event("pagehide"));
  assert.equal(storage.getItem(SESSION_KEY), futureRaw);

  handle.uninstall();
});

test("privacy: strips synthetic private text, enforces single-instance journal, and locks journal on restore", async () => {
  const { storage } = setupGlobals();

  const rawWithSecrets = JSON.stringify({
    version: 1,
    windows: [
      {
        appId: "journal",
        fileId: "secret-doc-1",
        unlocked: true,
        plaintext: SYNTHETIC_SECRET,
        decrypted: SYNTHETIC_SECRET,
        passphrase: "synthetic-passphrase",
        clipboard: SYNTHETIC_SECRET,
        preview: SYNTHETIC_SECRET,
      },
      { appId: "journal", mode: "maximized" }, // duplicate single-instance social app
      { appId: "forum", fileId: "forum-file-1", content: SYNTHETIC_SECRET },
      { appId: "matrix", fileId: "matrix-1", secret: SYNTHETIC_SECRET },
    ],
  });

  const parsed = parseSessionSnapshot(rawWithSecrets);
  assert.equal(parsed.status, "repaired");
  assert.equal(parsed.snapshot.windows.length, 3);
  assert.equal(isSocialApp("journal"), true);
  assert.equal(isSocialApp("forum"), true);
  assert.equal(parsed.snapshot.windows[0].fileId, undefined);
  assert.equal(parsed.snapshot.windows[1].fileId, undefined);
  assert.equal(parsed.snapshot.windows[2].fileId, "matrix-1");
  assert.equal(JSON.stringify(parsed.snapshot).includes(SYNTHETIC_SECRET), false);

  // Install session and verify journal is locked via dataset, christopiaSuspend, lock(), and #lock-now
  storage.setItem(
    SESSION_KEY,
    JSON.stringify({
      version: 1,
      activeIndex: 0,
      windows: [{ appId: "journal", mode: "normal" }],
    }),
  );

  let suspendCalls = 0;
  let frameSuspendCalls = 0;
  let lockCalls = 0;
  let lockButtonClicks = 0;
  let loadFileCalls = 0;

  const shell = createShellMock({
    openImpl: async (appId) => {
      const appEl = { hidden: false };
      const lockBtn = { click: () => lockButtonClicks++ };
      return createWindowMock(appId, {
        dataset: { unlocked: "true", fileId: "should-be-cleared" },
        christopiaSuspend: async () => {
          suspendCalls++;
        },
        lock: async () => {
          lockCalls++;
        },
        querySelector: () => ({
          contentWindow: {
            christopiaSuspend: async () => {
              frameSuspendCalls++;
            },
          },
          contentDocument: {
            getElementById: (id) => {
              if (id === "journal-app") return appEl;
              if (id === "lock-now") return lockBtn;
              return null;
            },
          },
        }),
      });
    },
    loadFileImpl: async () => {
      loadFileCalls++;
      return true;
    },
  });

  const handle = await installSession(shell);
  const journalWin = shell.apps()[0];
  assert.equal(journalWin.dataset.unlocked, undefined);
  assert.equal(journalWin.dataset.fileId, undefined);
  assert.equal(suspendCalls, 1);
  assert.equal(frameSuspendCalls, 1);
  assert.equal(lockCalls, 1);
  assert.equal(lockButtonClicks, 1);
  assert.equal(loadFileCalls, 0);
  assert.equal(storage.getItem(SESSION_KEY).includes(SYNTHETIC_SECRET), false);

  handle.uninstall();
});

test("viewport clamping keeps restored windows inside desktop and narrow phone bounds", () => {
  const desktopBounds = getViewportBounds(
    {
      getElementById: () => ({ clientWidth: 1024, getBoundingClientRect: () => ({ top: 20 }) }),
      querySelector: () => ({ offsetHeight: 40 }),
    },
    { innerWidth: 1024, innerHeight: 768, scrollY: 0, matchMedia: () => ({ matches: true }) },
  );
  assert.equal(desktopBounds.width, 1024);
  assert.equal(desktopBounds.height, 708);

  const clamped = clampWindowBounds(
    { x: -150, y: 5000, width: 3000, height: 2000 },
    { size: { minWidth: 320, minHeight: 280, width: 600, height: 480, maxWidth: 900, maxHeight: 700 } },
    desktopBounds,
  );
  assert.equal(clamped.width, 900);
  assert.equal(clamped.height, 700);
  assert.equal(clamped.x, 0);
  assert.equal(clamped.y, 8); // 708 - 700

  // Narrow phone viewport smaller than tool.size.minWidth
  const phoneClamped = clampWindowBounds(
    { x: 100, y: 100, width: 600, height: 480 },
    { size: { minWidth: 420, minHeight: 320, width: 600, height: 480, maxWidth: 900, maxHeight: 700 } },
    { width: 375, height: 667, wide: false },
  );
  assert.equal(phoneClamped.width, 375);
  assert.equal(phoneClamped.height, 480);
  assert.equal(phoneClamped.x, 0);
});

test("resetLayout clears window positions while preserving file references and unrelated storage", async () => {
  const { storage } = setupGlobals();
  storage.setItem("christopia:desktop", JSON.stringify({ math: { x: 24, y: 36 } }));
  storage.setItem("christopia:journal-vault", JSON.stringify({ v: 1, cipher: "synthetic" }));
  storage.setItem("christopia:forum", JSON.stringify([{ id: "p1", title: "Synthetic" }]));

  storage.setItem(
    SESSION_KEY,
    JSON.stringify({
      version: 1,
      activeIndex: 0,
      windows: [
        {
          appId: "matrix",
          mode: "maximized",
          moved: true,
          x: 120,
          y: 80,
          width: 720,
          height: 520,
          fileId: "matrix-doc-7",
        },
      ],
    }),
  );

  const shell = createShellMock({
    loadFileImpl: async (win, fileId) => {
      win.dataset.fileId = fileId;
      return true;
    },
  });

  const handle = await installSession(shell);
  assert.equal(shell.apps().length, 1);
  assert.equal(shell.apps()[0].dataset.mode, "maximized");
  assert.equal(shell.apps()[0].dataset.fileId, "matrix-doc-7");

  await handle.resetLayout();

  const saved = JSON.parse(storage.getItem(SESSION_KEY));
  assert.equal(saved.windows.length, 1);
  assert.equal(saved.windows[0].mode, "normal");
  assert.equal(saved.windows[0].moved, false);
  assert.equal(saved.windows[0].x, undefined);
  assert.equal(saved.windows[0].y, undefined);
  assert.equal(saved.windows[0].width, undefined);
  assert.equal(saved.windows[0].height, undefined);
  assert.equal(saved.windows[0].fileId, "matrix-doc-7");

  // Unrelated storage keys remain intact
  assert.ok(storage.getItem("christopia:desktop"));
  assert.ok(storage.getItem("christopia:journal-vault"));
  assert.ok(storage.getItem("christopia:forum"));
  assert.ok(shell._notifications.some((m) => /Layout reset\. Saved documents/i.test(m)));

  handle.uninstall();
});

test("file references: transient load failure retains fileId; permanent failure drops fileId", async () => {
  const { storage, doc } = setupGlobals();

  storage.setItem(
    SESSION_KEY,
    JSON.stringify({
      version: 1,
      activeIndex: 0,
      windows: [
        { appId: "matrix", fileId: "transient-doc" },
        { appId: "plotter", fileId: "missing-doc" },
      ],
    }),
  );

  const shell = createShellMock({
    loadFileImpl: async (win, fileId) => {
      if (fileId === "transient-doc") {
        win[TRANSIENT_LOAD_FAIL_SYM] = true;
        return false;
      }
      if (fileId === "missing-doc") {
        return false;
      }
      return true;
    },
  });

  const handle = await installSession(shell);
  const [matrixWin, plotterWin] = shell.apps();

  assert.equal(matrixWin.dataset.fileId, undefined);
  assert.equal(plotterWin.dataset.fileId, undefined);

  const afterRestore = JSON.parse(storage.getItem(SESSION_KEY));
  const matrixAfterRestore = afterRestore.windows.find((w) => w.appId === "matrix");
  const plotterAfterRestore = afterRestore.windows.find((w) => w.appId === "plotter");
  assert.equal(matrixAfterRestore.fileId, "transient-doc");
  assert.equal(plotterAfterRestore.fileId, undefined);
  assert.ok(shell._notifications.some((m) => /keeping saved file reference/i.test(m)));

  // Clearing the file on the window removes the retained reference
  doc.dispatchEvent(
    new CustomEvent("astra:change", {
      detail: { win: matrixWin, clearedFile: true },
    }),
  );
  const afterClear = JSON.parse(storage.getItem(SESSION_KEY));
  const matrixAfterClear = afterClear.windows.find((w) => w.appId === "matrix");
  assert.equal(matrixAfterClear.fileId, undefined);

  handle.uninstall();
});

test("concurrent tab storage updates and storage errors do not overwrite newer layouts", async () => {
  const { storage, doc, win } = setupGlobals();
  const shell = createShellMock();
  const handle = await installSession(shell);

  await shell.open("matrix");
  doc.dispatchEvent(new CustomEvent("astra:change"));
  assert.ok(storage.getItem(SESSION_KEY));

  // Simulate another tab updating SESSION_KEY
  const otherTabRaw = JSON.stringify({
    version: 1,
    activeIndex: 0,
    windows: [{ appId: "latex", mode: "normal", minimized: false, moved: false }],
  });
  storage.setItem(SESSION_KEY, otherTabRaw);
  win.dispatchEvent(
    Object.assign(new Event("storage"), {
      key: SESSION_KEY,
      newValue: otherTabRaw,
    }),
  );

  assert.equal(handle.save(), false);
  assert.equal(storage.getItem(SESSION_KEY), otherTabRaw);

  handle.uninstall();

  // Blocked storage surfaces error notification without throwing
  const blockedSetup = setupGlobals();
  blockedSetup.storage.blockedWrite = true;
  const blockedShell = createShellMock();
  const blockedHandle = await installSession(blockedShell);
  await blockedShell.open("plotter");
  assert.equal(blockedHandle.save(), false);
  assert.ok(
    blockedShell._notifications.some((m) => /storage unavailable or full/i.test(m)),
  );
  blockedHandle.uninstall();
});

test("serializeSessionSnapshot orders windows by zIndex and preserves activeIndex", () => {
  const w1 = createWindowMock("matrix", {
    dataset: { moved: "true", fileId: "m-1" },
    style: createStyleMock({ left: "10px", top: "20px", width: "500px", height: "400px", zIndex: "20" }),
  });
  const w2 = createWindowMock("plotter", {
    dataset: { mode: "left" },
    style: createStyleMock({ zIndex: "10" }),
  });

  const snapshot = serializeSessionSnapshot({
    apps: () => [w1, w2],
    active: () => w1,
  });

  assert.equal(snapshot.version, SESSION_VERSION);
  assert.equal(snapshot.windows[0].appId, "plotter");
  assert.equal(snapshot.windows[1].appId, "matrix");
  assert.equal(snapshot.activeIndex, 1);
  assert.equal(snapshot.windows[1].fileId, "m-1");
});

test("parseSessionSnapshot validates workspace fields and quarter-snap modes", () => {
  const valid = parseSessionSnapshot(
    JSON.stringify({
      version: 1,
      workspace: 3,
      activeIndex: 1,
      windows: [
        { appId: "matrix", workspace: 1, mode: "top-left" },
        { appId: "plotter", workspace: 3, snap: "bottom-right" },
        { appId: "latex", workspace: 4, state: "top-right" },
        { appId: "scanner", workspace: 2, mode: "bottom-left" },
      ],
    }),
  );
  assert.equal(valid.status, "ok");
  assert.equal(valid.snapshot.workspace, 3);
  assert.deepEqual(
    valid.snapshot.windows.map((w) => [w.workspace, w.mode]),
    [
      [1, "top-left"],
      [3, "bottom-right"],
      [4, "top-right"],
      [2, "bottom-left"],
    ],
  );

  // Invalid workspace values are repaired; activeIndex falls back to target workspace window
  const damaged = parseSessionSnapshot(
    JSON.stringify({
      version: 1,
      workspace: 2,
      activeIndex: 99,
      windows: [
        { appId: "matrix", workspace: 0 },
        { appId: "plotter", workspace: 2 },
        { appId: "latex", workspace: "2" },
      ],
    }),
  );
  assert.equal(damaged.status, "repaired");
  assert.equal(damaged.snapshot.workspace, 2);
  assert.equal(damaged.snapshot.windows[0].workspace, undefined);
  assert.equal(damaged.snapshot.windows[1].workspace, 2);
  assert.equal(damaged.snapshot.windows[2].workspace, undefined);
  assert.equal(damaged.snapshot.activeIndex, 1);

  const badRootWs = parseSessionSnapshot(
    JSON.stringify({
      version: 1,
      workspace: 9,
      windows: [{ appId: "matrix" }],
    }),
  );
  assert.equal(badRootWs.status, "repaired");
  assert.equal(badRootWs.snapshot.workspace, undefined);
});

test("serializeSessionSnapshot persists workspace, inactive-workspace state, and quarter-snap modes", () => {
  const activeWin = createWindowMock("matrix", {
    dataset: { workspace: "2", mode: "top-right", moved: "true" },
    style: createStyleMock({ zIndex: "20" }),
  });
  const inactiveWin = createWindowMock("plotter", {
    dataset: { workspace: "1", workspaceInactive: "true", mode: "normal", moved: "true" },
    hidden: false,
    offsetWidth: 0,
    offsetHeight: 0,
    style: createStyleMock({ left: "30px", top: "40px", width: "480px", height: "360px", zIndex: "10" }),
  });
  const minimizedInactiveWin = createWindowMock("latex", {
    dataset: { workspace: "3", workspaceInactive: "true", mode: "bottom-left" },
    hidden: true,
    style: createStyleMock({ zIndex: "5" }),
  });

  const snapshot = serializeSessionSnapshot({
    apps: () => [activeWin, inactiveWin, minimizedInactiveWin],
    active: () => activeWin,
    workspace: () => 2,
  });

  assert.equal(snapshot.workspace, 2);
  assert.equal(snapshot.activeIndex, 2);
  assert.equal(snapshot.windows[0].workspace, 3);
  assert.equal(snapshot.windows[0].minimized, true);
  assert.equal(snapshot.windows[0].mode, "bottom-left");
  assert.equal(snapshot.windows[1].workspace, 1);
  assert.equal(snapshot.windows[1].minimized, false);
  assert.equal(snapshot.windows[1].mode, "normal");
  assert.equal(snapshot.windows[1].x, 30);
  assert.equal(snapshot.windows[1].width, 480);
  assert.equal(snapshot.windows[2].workspace, 2);
  assert.equal(snapshot.windows[2].mode, "top-right");
});

test("installSession restores virtual desktop selection on empty desktop and persists on pagehide", async () => {
  const { storage, win } = setupGlobals();
  storage.setItem(
    SESSION_KEY,
    JSON.stringify({
      version: 1,
      workspace: 4,
      activeIndex: null,
      windows: [],
    }),
  );

  const shell = createShellMock({ initialWorkspace: 1 });
  const handle = await installSession(shell);

  assert.equal(shell.workspace(), 4);
  assert.equal(shell.apps().length, 0);

  shell.switchWorkspace(3);
  win.dispatchEvent(new Event("pagehide"));
  const saved = JSON.parse(storage.getItem(SESSION_KEY));
  assert.equal(saved.workspace, 3);
  assert.deepEqual(saved.windows, []);

  handle.uninstall();
});

test("installSession restores workspaces, quarter-snap modes, inactive flags, and avoids focusing wrong workspace", async () => {
  const { storage } = setupGlobals();
  storage.setItem(
    SESSION_KEY,
    JSON.stringify({
      version: 1,
      workspace: 2,
      activeIndex: 0, // points to workspace 1 window — must NOT focus workspace 1
      windows: [
        { appId: "matrix", workspace: 1, mode: "top-left", fileId: "m-doc" },
        { appId: "plotter", workspace: 2, mode: "bottom-right", minimized: false },
        { appId: "latex", workspace: 3, mode: "normal", minimized: true },
      ],
    }),
  );

  const openCalls = [];
  const snapCalls = [];
  const focusCalls = [];

  const shell = createShellMock({
    initialWorkspace: 1,
    openImpl: async (appId, _openWindows, opts) => {
      openCalls.push({ appId, opts });
      return createWindowMock(appId);
    },
    loadFileImpl: async (w, fileId) => {
      w.dataset.fileId = fileId;
      // Simulate user/app moving window to workspace 4 while file loads
      w.dataset.workspace = "4";
      return true;
    },
  });

  const origSnap = shell.snap;
  shell.snap = (w, mode) => {
    snapCalls.push({ appId: w.dataset.appId, mode });
    return origSnap(w, mode);
  };
  const origFocus = shell.focus;
  shell.focus = (w) => {
    focusCalls.push({ appId: w.dataset.appId, workspace: w.dataset.workspace });
    return origFocus(w);
  };

  const handle = await installSession(shell);

  assert.equal(shell.workspace(), 2);
  assert.deepEqual(
    openCalls.map((c) => [c.appId, c.opts.workspace]),
    [
      ["matrix", 1],
      ["plotter", 2],
      ["latex", 3],
    ],
  );
  assert.deepEqual(snapCalls, [
    { appId: "matrix", mode: "top-left" },
    { appId: "plotter", mode: "bottom-right" },
  ]);

  const [matrixWin, plotterWin, latexWin] = shell.apps();
  // Workspace was NOT overwritten after loadFile changed it to "4"
  assert.equal(matrixWin.dataset.workspace, "4");
  assert.equal(matrixWin.dataset.fileId, "m-doc");
  assert.equal(matrixWin.hidden, false);

  assert.equal(plotterWin.dataset.workspace, "2");
  assert.equal(plotterWin.dataset.workspaceInactive, undefined);
  assert.equal(plotterWin.hidden, false);

  assert.equal(latexWin.dataset.workspace, "3");
  assert.equal(latexWin.dataset.workspaceInactive, "true");
  assert.equal(latexWin.hidden, true);

  // Only workspace 2 window was focused, never workspace 1
  assert.equal(shell.active(), plotterWin);
  assert.ok(focusCalls.every((c) => c.workspace === "2"));

  handle.uninstall();
});
