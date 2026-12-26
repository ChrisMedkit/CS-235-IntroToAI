import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  GRID_SIZE,
  SOLO_TARGETS,
  computeMaxScore,
  computeScore,
  mount,
  validateSoloSave,
} from "../apps/arcade/draw-view.js";
import { createOnline } from "../../christopia-server/src/online.mjs";
import { provisionInviteCode } from "../../christopia-server/src/online-admin.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------- Minimal DOM & Storage Shim ----------------
function createMockDom() {
  const storageWrites = [];
  globalThis.localStorage = {
    getItem() {
      return null;
    },
    setItem(k, v) {
      storageWrites.push({ k, v });
    },
    removeItem(k) {
      storageWrites.push({ k, op: "remove", k });
    },
  };
  globalThis.sessionStorage = globalThis.localStorage;

  function makeClassList(el) {
    const set = new Set();
    return {
      add(...names) {
        for (const n of names) if (n) set.add(n);
      },
      remove(...names) {
        for (const n of names) set.delete(n);
      },
      toggle(name, force) {
        if (force === undefined) {
          if (set.has(name)) {
            set.delete(name);
            return false;
          }
          set.add(name);
          return true;
        }
        if (force) set.add(name);
        else set.delete(name);
        return Boolean(force);
      },
      contains(name) {
        return set.has(name);
      },
    };
  }

  function createElement(tagName) {
    const listeners = new Map();
    const attrs = new Map();
    const children = [];
    const el = {
      tagName: String(tagName).toUpperCase(),
      nodeType: 1,
      children,
      dataset: {},
      style: {},
      hidden: false,
      disabled: false,
      value: "",
      type: "",
      placeholder: "",
      autocomplete: "",
      tabIndex: -1,
      _text: "",
      get textContent() {
        if (children.length === 0) return this._text;
        return this._text + children.map((c) => c.textContent).join("");
      },
      set textContent(val) {
        this._text = val === undefined || val === null ? "" : String(val);
        children.length = 0;
      },
      classList: null,
      set className(val) {
        this._className = String(val || "");
        for (const cls of this._className.split(/\s+/).filter(Boolean)) {
          this.classList.add(cls);
        }
      },
      get className() {
        return this._className || "";
      },
      setAttribute(name, value) {
        attrs.set(name, String(value));
      },
      getAttribute(name) {
        return attrs.has(name) ? attrs.get(name) : null;
      },
      appendChild(child) {
        children.push(child);
        child.parentNode = el;
        return child;
      },
      replaceChildren(...nodes) {
        children.length = 0;
        for (const n of nodes) {
          children.push(n);
          n.parentNode = el;
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      async dispatchEvent(event) {
        const ev = {
          type: event.type,
          target: event.target ?? el,
          currentTarget: el,
          preventDefault() {},
          stopPropagation() {},
          ...event,
        };
        const set = listeners.get(ev.type);
        if (set) {
          for (const fn of Array.from(set)) {
            await fn(ev);
          }
        }
        if (!ev._stopped && el.parentNode && typeof el.parentNode.dispatchEvent === "function") {
          await el.parentNode.dispatchEvent({ ...ev, currentTarget: el.parentNode });
        }
      },
      click() {
        return this.dispatchEvent({ type: "click", target: this });
      },
    };
    el.classList = makeClassList(el);
    return el;
  }

  const windowListeners = new Map();
  globalThis.window = {
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      windowListeners.get(type)?.delete(fn);
    },
  };

  globalThis.document = {
    createElement,
    elementFromPoint: null,
  };

  function findAll(root, predicate, out = []) {
    if (predicate(root)) out.push(root);
    for (const child of root.children || []) {
      findAll(child, predicate, out);
    }
    return out;
  }

  function findButton(root, label) {
    return findAll(root, (n) => n.tagName === "BUTTON" && n.textContent === label)[0] || null;
  }

  return {
    root: createElement("div"),
    storageWrites,
    findAll,
    findButton,
  };
}

function makeOnlineFetchAdapter(dispatch, { onRequest } = {}) {
  return async function fetchImpl(url, init = {}) {
    const parsed = new URL(url);
    const match = /^\/online\/([a-zA-Z0-9_-]+)$/.exec(parsed.pathname);
    if (!match) {
      return { ok: false, status: 404, redirected: false, async json() { return { error: "not_found" }; } };
    }
    const action = match[1];
    const authHeader = init.headers?.Authorization || init.headers?.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : undefined;
    const body = init.body ? JSON.parse(init.body) : {};

    if (onRequest) {
      const override = await onRequest({ action, token, body, dispatch });
      if (override) return override;
    }

    const res = await dispatch({ action, token, body });
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      redirected: false,
      async json() {
        return res.body;
      },
    };
  };
}

async function setupServerUsers(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "christopia-draw-test-"));
  t.after(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
  });
  let nowMs = 1_700_000_000_000;
  const env = { CHRISTOPIA_ONLINE_INVITES: "1" };
  const [aliceCode, bobCode] = await Promise.all([
    provisionInviteCode({ dataDir, role: "user" }),
    provisionInviteCode({ dataDir, role: "user" }),
  ]);
  const dispatch = createOnline({ dataDir, env, now: () => nowMs });

  const aliceReg = await dispatch({
    action: "register",
    body: { username: "alice", password: "alice-password-1", code: aliceCode.code },
  });
  const bobReg = await dispatch({
    action: "register",
    body: { username: "bob", password: "bob-password-1", code: bobCode.code },
  });
  assert.equal(aliceReg.status, 201);
  assert.equal(bobReg.status, 201);

  await dispatch({ action: "invite", token: aliceReg.body.token, body: { username: "bob" } });
  await dispatch({ action: "accept", token: bobReg.body.token, body: { username: "alice" } });

  return {
    dispatch,
    aliceToken: aliceReg.body.token,
    bobToken: bobReg.body.token,
    advanceTime(ms) {
      nowMs += ms;
    },
  };
}

// ---------------- Solo Mode Tests ----------------

test("draw-view: rejects invalid root or id", () => {
  const dom = createMockDom();
  assert.throws(() => mount({ root: null, id: "draw" }), TypeError);
  assert.throws(() => mount({ root: dom.root, id: "orbit" }), /Unsupported arcade id/);
});

test("draw-view: offline solo painting, undo, reset, free draw, keyboard, and finish() once on victory", async () => {
  const dom = createMockDom();
  const notifications = [];
  const finishes = [];
  let networkCalled = false;

  const ctrl = mount({
    root: dom.root,
    id: "draw",
    seed: 0,
    skin: "blue",
    notify: (msg) => notifications.push(msg),
    finish: (score, label) => finishes.push({ score, label }),
    fetchImpl: async () => {
      networkCalled = true;
      throw new Error("Network should not be called in solo mode");
    },
  });

  const snap0 = ctrl.snapshot();
  assert.equal(validateSoloSave(snap0), true);
  assert.equal(snap0.mode, "target");
  assert.equal(snap0.won, false);
  assert.equal(networkCalled, false);
  assert.equal(dom.storageWrites.length, 0);

  const cells = dom.findAll(dom.root, (n) => n.classList.contains("ad-cell"));
  assert.equal(cells.length, GRID_SIZE);

  // Pointer drag painting on first two cells
  const grid = dom.findAll(dom.root, (n) => n.classList.contains("ad-grid"))[0];
  await grid.dispatchEvent({ type: "pointerdown", button: 0, target: cells[0] });
  await grid.dispatchEvent({ type: "pointermove", target: cells[1] });
  await grid.dispatchEvent({ type: "pointerup", target: cells[1] });
  assert.equal(ctrl.snapshot().cells[0], 1);
  assert.equal(ctrl.snapshot().cells[1], 1);

  // Undo reverts cell 1
  await dom.findButton(dom.root, "Undo").click();
  assert.equal(ctrl.snapshot().cells[1], 0);
  assert.equal(ctrl.snapshot().cells[0], 1);

  // Keyboard navigation + color key + Space paint + Backspace erase
  const container = dom.findAll(dom.root, (n) => n.classList.contains("arcade-draw"))[0];
  await container.dispatchEvent({ type: "keydown", key: "3", target: grid });
  assert.equal(ctrl.snapshot().activeColor, 3);
  await grid.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  await grid.dispatchEvent({ type: "keydown", key: " " });
  assert.equal(ctrl.snapshot().cells[2], 3);
  await grid.dispatchEvent({ type: "keydown", key: "Backspace" });
  assert.equal(ctrl.snapshot().cells[2], 0);

  // Reset & Undo reset
  await dom.findButton(dom.root, "Reset").click();
  assert.ok(ctrl.snapshot().cells.every((c) => c === 0));
  await dom.findButton(dom.root, "Undo").click();
  assert.equal(ctrl.snapshot().cells[0], 1);

  // Free Draw toggle
  await dom.findButton(dom.root, "Free Draw").click();
  assert.equal(ctrl.snapshot().mode, "free");
  await dom.findButton(dom.root, "Target Match").click();
  assert.equal(ctrl.snapshot().mode, "target");

  // Paint exact target to trigger victory once
  const target = SOLO_TARGETS[snap0.targetIndex];
  const expectedScore = computeMaxScore(target.cells);
  assert.equal(computeScore(target.cells, target.cells), expectedScore);

  await dom.findButton(dom.root, "Reset").click();
  for (let i = 0; i < GRID_SIZE; i++) {
    if (target.cells[i] !== 0) {
      await container.dispatchEvent({ type: "keydown", key: String(target.cells[i]), target: grid });
      await grid.dispatchEvent({ type: "pointerdown", button: 0, target: cells[i] });
      await grid.dispatchEvent({ type: "pointerup", target: cells[i] });
    }
  }

  assert.equal(ctrl.snapshot().won, true);
  assert.equal(finishes.length, 1);
  assert.equal(finishes[0].score, expectedScore);
  assert.equal(finishes[0].label, target.name);
  assert.ok(notifications.length > 0);

  // Re-mounting from won snapshot does NOT re-fire finish()
  const finishes2 = [];
  const ctrl2 = mount({
    root: dom.root,
    id: "draw",
    initial: ctrl.snapshot(),
    finish: (score, label) => finishes2.push({ score, label }),
  });
  assert.equal(ctrl2.snapshot().won, true);
  assert.equal(finishes2.length, 0);

  ctrl2.destroy();
  assert.equal(ctrl2.snapshot(), null);
});

// ---------------- Co-op Online Tests (Real arcade.mjs + online.mjs) ----------------

test("draw-view co-op: login, friend select, paint/reset, polling, retry lost ack same mutationId, 409 refresh, revoke & logout", async (t) => {
  const dom = createMockDom();
  const { dispatch, bobToken } = await setupServerUsers(t);
  const notifications = [];
  const finishes = [];

  let dropNextPaintAck = false;
  const seenMutationIds = [];

  const fetchImpl = makeOnlineFetchAdapter(dispatch, {
    async onRequest({ action, token, body }) {
      if (action === "arcade" && body.op === "paint") {
        seenMutationIds.push(body.mutationId);
        if (dropNextPaintAck) {
          dropNextPaintAck = false;
          // Apply on real server, then simulate lost ack (network failure)!
          await dispatch({ action, token, body });
          throw new Error("Simulated lost ack");
        }
      }
      return null;
    },
  });

  const ctrl = mount({
    root: dom.root,
    id: "draw",
    seed: 1,
    notify: (m) => notifications.push(m),
    finish: (s, l) => finishes.push({ s, l }),
    fetchImpl,
    pollIntervalMs: 120,
  });

  // Switch to Co-op Online -> snapshot() must return null
  await dom.findButton(dom.root, "Co-op Online").click();
  assert.equal(ctrl.snapshot(), null);

  // Sign in as alice
  const inputs = dom.findAll(dom.root, (n) => n.tagName === "INPUT");
  const userInput = inputs.find((i) => i.type === "text");
  const passInput = inputs.find((i) => i.type === "password");
  const loginForm = dom.findAll(dom.root, (n) => n.tagName === "FORM")[0];

  userInput.value = "alice";
  passInput.value = "alice-password-1";
  await loginForm.dispatchEvent({ type: "submit", target: loginForm });

  // Password input cleared, no auth storage written
  assert.equal(passInput.value, "");
  assert.equal(dom.storageWrites.length, 0);

  // Select reciprocal friend bob
  const playBtn = dom.findButton(dom.root, "Play");
  assert.ok(playBtn, "bob should appear in reciprocal friends list");
  await playBtn.click();

  const cells = dom.findAll(dom.root, (n) => n.classList.contains("ad-cell"));
  const grid = dom.findAll(dom.root, (n) => n.classList.contains("ad-grid"))[0];

  async function waitFor(predicate, label, { timeoutMs = 3000, intervalMs = 10 } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    if (!predicate()) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${label}`);
    }
  }

  // 1. Paint cell 0 normally
  await grid.dispatchEvent({ type: "pointerdown", button: 0, target: cells[0] });
  await grid.dispatchEvent({ type: "pointerup", target: cells[0] });
  await waitFor(() => cells[0].dataset.color === "1", "cell 0 to be painted color 1");
  assert.equal(cells[0].dataset.color, "1");

  // 2. Lost ack -> retry with EXACT SAME mutationId via Reconnect
  dropNextPaintAck = true;
  await grid.dispatchEvent({ type: "pointerdown", button: 0, target: cells[1] });
  await grid.dispatchEvent({ type: "pointerup", target: cells[1] });
  await waitFor(
    () => seenMutationIds.length >= 2 && Boolean(dom.findButton(dom.root, "Retry Move")),
    "lost ack paint to record mutationId and show Retry Move",
  );
  assert.equal(seenMutationIds.length, 2);
  const lostMutationId = seenMutationIds[1];

  const retryBtn = dom.findButton(dom.root, "Retry Move");
  assert.ok(retryBtn);
  await dom.findButton(dom.root, "Reconnect").click();
  await waitFor(
    () => seenMutationIds.length >= 3 && cells[1].dataset.color === "1",
    "reconnect to retry mutation and paint cell 1",
  );
  assert.equal(seenMutationIds.length, 3);
  assert.equal(seenMutationIds[2], lostMutationId, "Retry must reuse exact same mutationId");
  assert.equal(cells[1].dataset.color, "1");

  // 3. Stale revision refresh (409): bob paints cell 2 behind alice's back, then alice paints cell 3
  await dispatch({
    action: "arcade",
    token: bobToken,
    body: { op: "paint", to: "alice", index: 2, color: 4, mutationId: "bob-1", expectedRevision: 2 },
  });
  await grid.dispatchEvent({ type: "pointerdown", button: 0, target: cells[3] });
  await grid.dispatchEvent({ type: "pointerup", target: cells[3] });
  await waitFor(() => cells[2].dataset.color === "4", "409 refresh to pull bob's cell 2");
  // Alice's stale mutation triggers 409 -> automatic refresh pulls bob's cell 2
  assert.equal(cells[2].dataset.color, "4");

  // 4. Polling picks up bob's next paint
  await dispatch({
    action: "arcade",
    token: bobToken,
    body: { op: "paint", to: "alice", index: 4, color: 5, mutationId: "bob-2", expectedRevision: 3 },
  });
  await waitFor(() => cells[4].dataset.color === "5", "polling to pick up bob's cell 4 paint");
  assert.equal(cells[4].dataset.color, "5");

  // 5. Reset co-op board
  await dom.findButton(dom.root, "Reset").click();
  await waitFor(
    () => cells[0].dataset.color === "0" && cells[4].dataset.color === "0",
    "reset to clear co-op board",
  );
  assert.equal(cells[0].dataset.color, "0");
  assert.equal(cells[4].dataset.color, "0");

  // 6. Revoke clears selected friend & board
  await dom.findButton(dom.root, "Revoke Friend").click();
  await waitFor(
    () => dom.findAll(dom.root, (n) => n.textContent === "No friend selected").length > 0,
    "revoke to clear selected friend",
  );
  const revText = dom.findAll(dom.root, (n) => n.textContent === "No friend selected")[0];
  assert.ok(revText);

  // 7. Logout clears auth & co-op state
  await dom.findButton(dom.root, "Logout").click();
  await waitFor(
    () => dom.findAll(dom.root, (n) => n.textContent === "Signed out").length > 0,
    "logout to show Signed out badge",
  );
  const badge = dom.findAll(dom.root, (n) => n.textContent === "Signed out")[0];
  assert.ok(badge);
  assert.equal(dom.storageWrites.length, 0);

  ctrl.suspend();
  ctrl.resume();
  ctrl.destroy();
  assert.equal(ctrl.snapshot(), null);
});
