import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createTutorSession } from "../apps/assistant/assistant-tutor.js";
import {
  STUDY_PLAN_STORAGE_KEY,
  sanitizeStudyPlanState,
  loadStudyPlanState,
  saveStudyPlanState,
  clearStudyPlanState,
  buildSevenDayPlan,
  initStudyPlan,
} from "../apps/assistant/study-plan.js";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));

// --- Minimal DOM mock for Node unit tests ---
function createMockDocument() {
  class MockElement {
    constructor(tagName) {
      this.tagName = tagName.toUpperCase();
      this.id = "";
      this.className = "";
      this.children = [];
      this.parentElement = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.checked = false;
      this.value = "";
      this.type = "";
      this.min = "";
      this.max = "";
      this.step = "";
      this._textContent = "";
      this.isConnected = true;
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join("");
    }

    set textContent(val) {
      this._textContent = String(val ?? "");
      this.children = [];
    }

    setAttribute(name, val) {
      const str = String(val);
      this.attributes.set(name, str);
      if (name === "id") this.id = str;
    }

    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }

    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === "object") {
          n.parentElement = this;
          this.children.push(n);
        }
      }
    }

    replaceChildren(...nodes) {
      this.children = [];
      this._textContent = "";
      this.append(...nodes);
    }

    addEventListener(type, fn, opts) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
      if (opts?.signal) {
        opts.signal.addEventListener("abort", () => {
          const arr = this.listeners.get(type) || [];
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        });
      }
    }

    dispatchEvent(type, eventObj = {}) {
      const arr = [...(this.listeners.get(type) || [])];
      for (const fn of arr) fn({ target: this, preventDefault() {}, ...eventObj });
    }

    click() {
      if (this.disabled) return;
      if (this.type === "checkbox") this.checked = !this.checked;
      this.dispatchEvent(this.type === "checkbox" ? "change" : "click");
    }

    querySelector(selector) {
      if (!selector.startsWith("#")) return null;
      const targetId = selector.slice(1);
      const walk = (node) => {
        if (node.id === targetId) return node;
        for (const child of node.children) {
          const found = walk(child);
          if (found) return found;
        }
        return null;
      };
      return walk(this);
    }
  }

  return {
    createElement(tag) {
      return new MockElement(tag);
    },
  };
}

async function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const doc = createMockDocument();
  globalThis.document = doc;
  try {
    return await fn(doc);
  } finally {
    globalThis.document = prevDoc;
  }
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

test("assistant.html places #study-plan and #study-progress adjacent to #tutor-panel and apps/assistant/study-plan.css is responsive", () => {
  const html = readFileSync(resolve(SITE_ROOT, "assistant.html"), "utf8");
  const tutorIdx = html.indexOf('id="tutor-panel"');
  const planIdx = html.indexOf('id="study-plan"');
  const chatLogIdx = html.indexOf('id="chat-log"');
  assert.ok(tutorIdx > 0 && planIdx > tutorIdx && chatLogIdx > planIdx);
  assert.ok(html.includes('id="study-progress"'));

  const css = readFileSync(resolve(SITE_ROOT, "apps/assistant/study-plan.css"), "utf8");
  assert.match(css, /@media \(max-width:\s*767px\)/);
  assert.match(css, /pointer:\s*coarse/);
});

test("sanitizeStudyPlanState strips untrusted fields, attempt text, and tokens", () => {
  const clean = sanitizeStudyPlanState(
    {
      remember: true,
      topics: ["sorting", "unknown-topic", "sorting"],
      dailyGoal: 99,
      todayDate: "2026-12-25",
      solvedTodayIds: ["sorting-1", "bogus-id", "sorting-1"],
      token: "secret-bearer-token",
      attemptText: "my wrong answer",
      problems: {
        "sorting-1": {
          attempts: 3,
          mistakes: 1,
          hints: 2,
          solved: true,
          lastPracticedDate: "2026-12-25",
          nextReviewDate: "2026-12-26",
          intervalDays: 1,
          userAnswer: "O(n)",
        },
        "evil-id": { attempts: 10 },
      },
    },
    ["sorting", "graphs"],
    ["sorting-1", "graphs-1"],
    "2026-12-25",
  );

  assert.equal(clean.remember, true);
  assert.deepEqual(clean.topics, ["sorting"]);
  assert.equal(clean.dailyGoal, 20);
  assert.deepEqual(clean.solvedTodayIds, ["sorting-1"]);
  assert.equal("token" in clean, false);
  assert.equal("attemptText" in clean, false);
  assert.equal("evil-id" in clean.problems, false);
  assert.equal("userAnswer" in clean.problems["sorting-1"], false);
  assert.deepEqual(clean.problems["sorting-1"], {
    attempts: 3,
    mistakes: 1,
    hints: 2,
    solved: true,
    lastPracticedDate: "2026-12-25",
    nextReviewDate: "2026-12-26",
    intervalDays: 1,
  });
});

test("storage helpers are opt-in, handle day rollover, and tolerate unavailable storage", () => {
  const storage = createMemoryStorage();
  const state = loadStudyPlanState({ storage, todayKey: "2026-12-25" });
  assert.equal(state.remember, false);
  assert.equal(storage._map.size, 0);

  // Does not save when remember is false.
  assert.equal(saveStudyPlanState(state, { storage }), false);
  assert.equal(storage._map.size, 0);

  // Saves when remember is true and rolls over solvedTodayIds on a new date.
  const optIn = {
    ...state,
    remember: true,
    solvedTodayIds: ["sorting-1"],
    problems: {
      "sorting-1": {
        attempts: 2,
        mistakes: 1,
        hints: 0,
        solved: true,
        lastPracticedDate: "2026-12-25",
        nextReviewDate: "2026-12-26",
        intervalDays: 1,
      },
    },
  };
  assert.equal(saveStudyPlanState(optIn, { storage, todayKey: "2026-12-25" }), true);
  assert.ok(storage._map.has(STUDY_PLAN_STORAGE_KEY));

  const sameDay = loadStudyPlanState({ storage, todayKey: "2026-12-25" });
  assert.deepEqual(sameDay.solvedTodayIds, ["sorting-1"]);

  const nextDay = loadStudyPlanState({ storage, todayKey: "2026-12-26" });
  assert.deepEqual(nextDay.solvedTodayIds, []);
  assert.equal(nextDay.problems["sorting-1"].mistakes, 1);

  // Throwing storage never crashes.
  const brokenStorage = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  assert.equal(loadStudyPlanState({ storage: brokenStorage }).remember, false);
  assert.equal(saveStudyPlanState(optIn, { storage: brokenStorage }), false);
  assert.equal(clearStudyPlanState({ storage: brokenStorage }), false);
});

test("buildSevenDayPlan prioritizes mistakes and hinted solves via spaced review", () => {
  const plan = buildSevenDayPlan({
    topics: ["sorting"],
    dailyGoal: 2,
    todayKey: "2026-12-25",
    problemsById: {
      "sorting-1": {
        attempts: 1,
        mistakes: 0,
        hints: 0,
        solved: true,
        lastPracticedDate: "2026-12-25",
        nextReviewDate: "2026-12-28",
        intervalDays: 3,
      },
      "sorting-2": {
        attempts: 2,
        mistakes: 2,
        hints: 1,
        solved: false,
        lastPracticedDate: "2026-12-25",
        nextReviewDate: "2026-12-26",
        intervalDays: 1,
      },
    },
  });

  assert.equal(plan.length, 7);
  assert.equal(plan[0].items[0].problemId, "sorting-2");
  assert.equal(plan[0].items[0].priority, "review-mistake");
});

test("initStudyPlan integrates with tutorSession, tracks attempts/hints without double-counting, and handles opt-in & reset", () =>
  withMockDom((doc) => {
    const root = doc.createElement("section");
    root.id = "study-plan";
    const progressEl = doc.createElement("span");
    progressEl.id = "study-progress";
    const storage = createMemoryStorage();
    const tutorSession = createTutorSession({ topic: "all" });

    let navigatedState = null;
    const handle = initStudyPlan({
      root,
      progressEl,
      tutorSession,
      storage,
      now: () => new Date(2026, 11, 25, 10, 0, 0),
      onNavigateToProblem: (s) => {
        navigatedState = s;
      },
    });

    const goalInput = root.querySelector("#study-goal");
    const startBtn = root.querySelector("#study-start");
    const rememberCb = root.querySelector("#study-remember");
    const resetBtn = root.querySelector("#study-reset");
    assert.ok(goalInput && startBtn && rememberCb && resetBtn);

    // Goal change updates progress text.
    goalInput.value = "2";
    goalInput.dispatchEvent("change");
    assert.match(progressEl.textContent, /Today: 0\/2 · 0%/);

    // Record hint + mistake + solve + duplicate solve on same day.
    handle.recordHint("sorting-1");
    handle.recordAttempt("sorting-1", { valid: false, correct: false }); // invalid ignored
    handle.recordAttempt("sorting-1", { valid: true, correct: false }); // mistake
    handle.recordAttempt("sorting-1", { valid: true, correct: true }); // solve
    handle.recordAttempt("sorting-1", { valid: true, correct: true }); // repeat solve same day

    const st = handle.getState();
    assert.deepEqual(st.solvedTodayIds, ["sorting-1"]);
    assert.equal(st.problems["sorting-1"].mistakes, 1);
    assert.equal(st.problems["sorting-1"].hints, 1);
    assert.match(progressEl.textContent, /Today: 1\/2 · 50%/);

    // Start recommended problem navigates tutorSession via setTopic + nextProblem until id.
    startBtn.click();
    assert.ok(navigatedState);
    assert.notEqual(navigatedState.problem.id, "sorting-1");

    // Opt-in remember writes sanitized JSON to storage.
    rememberCb.click();
    assert.equal(rememberCb.checked, true);
    const savedRaw = storage.getItem(STUDY_PLAN_STORAGE_KEY);
    assert.ok(savedRaw);
    const parsed = JSON.parse(savedRaw);
    assert.equal(parsed.remember, true);
    assert.deepEqual(parsed.solvedTodayIds, ["sorting-1"]);

    // Reset clears storage and in-memory state.
    resetBtn.click();
    assert.equal(rememberCb.checked, false);
    assert.equal(storage.getItem(STUDY_PLAN_STORAGE_KEY), null);
    assert.deepEqual(handle.getState().solvedTodayIds, []);
    handle.destroy();
  }));

test("initStudyPlan #study-plan-ai requires Home AI opt-in, previews counts, cancels on disconnect/reset/close, and ignores stale results", async () =>
  withMockDom(async (doc) => {
    const root = doc.createElement("section");
    root.id = "study-plan";
    const progressEl = doc.createElement("span");
    const tutorSession = createTutorSession({ topic: "all" });

    let homeConfig = { connected: false, optedIn: false, baseUrl: "", token: "" };
    const coachCalls = [];
    let pendingResolve = null;

    const handle = initStudyPlan({
      root,
      progressEl,
      tutorSession,
      storage: createMemoryStorage(),
      getHomeAIConfig: () => homeConfig,
      fetchImpl: async () => ({ ok: true }),
      loadStudyCoach: async () => ({
        requestStudyCoach: (args) => {
          coachCalls.push(args);
          return new Promise((resolve, reject) => {
            pendingResolve = resolve;
            args.signal?.addEventListener("abort", () => {
              const err = new Error("Aborted");
              err.name = "AbortError";
              reject(err);
            });
          });
        },
      }),
    });

    const aiBtn = root.querySelector("#study-plan-ai");
    const previewEl = root.querySelector("#study-coach-preview");
    const errorEl = root.querySelector("#study-coach-error");
    const outputEl = root.querySelector("#study-coach-output");

    handle.recordHint("sorting-1");
    handle.recordAttempt("sorting-1", { valid: true, correct: false });
    handle.recordAttempt("sorting-1", { valid: true, correct: true });

    // Preview shows exact aggregate counts before clicking.
    assert.match(previewEl.textContent, /Solved: 1 · Mistakes: 1 · Hints: 1/);

    // Refuses when Home AI is not connected/opted-in.
    aiBtn.click();
    assert.equal(coachCalls.length, 0);
    assert.match(errorEl.textContent, /Connect Local Home AI/);

    // Connect Home AI with explicit opt-in and trigger coaching.
    homeConfig = {
      connected: true,
      optedIn: true,
      baseUrl: "http://127.0.0.1:8787",
      token: "mem-token-123",
    };
    aiBtn.click();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(coachCalls.length, 1);
    assert.equal(coachCalls[0].topic, "All Topics (Algorithms & Math)");
    assert.equal(coachCalls[0].dailyGoal, 3);
    assert.equal(coachCalls[0].solved, 1);
    assert.equal(coachCalls[0].mistakes, 1);
    assert.equal(coachCalls[0].hints, 1);
    assert.equal(coachCalls[0].baseUrl, "http://127.0.0.1:8787");
    assert.equal(coachCalls[0].token, "mem-token-123");
    assert.equal(coachCalls[0].signal.aborted, false);

    // Disconnect aborts in-flight request and ignores stale resolution.
    const firstSignal = coachCalls[0].signal;
    const firstResolve = pendingResolve;
    handle.onHomeAIDisconnect();
    assert.equal(firstSignal.aborted, true);
    firstResolve("Stale coaching result");
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(outputEl.textContent, "");
    assert.equal(outputEl.hidden, true);

    // New request succeeds and renders safely as textContent.
    aiBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    pendingResolve("Focus on Quick Sort worst-case <script>alert(1)</script>");
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(outputEl.hidden, false);
    assert.equal(
      outputEl.textContent,
      "Focus on Quick Sort worst-case <script>alert(1)</script>",
    );

    // Reset clears coaching output.
    root.querySelector("#study-reset").click();
    assert.equal(outputEl.hidden, true);
    assert.equal(outputEl.textContent, "");

    handle.destroy();
  }));
