import { test } from "node:test";
import assert from "node:assert/strict";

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
import { createMemoryStorage, withMockGlobals } from "./helpers/fake-storage.js";
import { readSiteFile } from "./helpers/site.js";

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

function withMockDom(fn) {
  const doc = createMockDocument();
  return withMockGlobals({ document: doc }, () => fn(doc));
}

test("assistant.html places #study-plan and #study-progress adjacent to #tutor-panel and apps/assistant/study-plan.css is responsive", () => {
  const html = readSiteFile("assistant.html");
  const tutorIdx = html.indexOf('id="tutor-panel"');
  const planIdx = html.indexOf('id="study-plan"');
  const chatLogIdx = html.indexOf('id="chat-log"');
  assert.ok(tutorIdx > 0 && planIdx > tutorIdx && chatLogIdx > planIdx);
  assert.ok(html.includes('id="study-progress"'));

  const css = readSiteFile("apps/assistant/study-plan.css");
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

test("sanitizeStudyPlanState sanitizes reviews map while preserving exact 7-key problems records", () => {
  const clean = sanitizeStudyPlanState(
    {
      remember: true,
      topics: ["sorting", "graphs"],
      dailyGoal: 4,
      todayDate: "2026-12-25",
      problems: {
        "sorting-1": {
          attempts: 2,
          mistakes: 1,
          hints: 1,
          solved: true,
          lastPracticedDate: "2026-12-25",
          nextReviewDate: "2026-12-26",
          intervalDays: 1,
          extraField: "strip-me",
        },
      },
      reviews: {
        "sorting-1": {
          ease: 4.5,
          reps: 2,
          lapses: 1,
          intervalDays: 3,
          nextReviewDate: "2026-12-28",
          lastRating: "good",
          secret: "strip-me",
        },
        "unknown-problem": { ease: 2.5, reps: 1 },
      },
    },
    ["sorting", "graphs"],
    ["sorting-1", "graphs-1"],
    "2026-12-25",
  );

  assert.deepEqual(Object.keys(clean.problems["sorting-1"]).sort(), [
    "attempts",
    "hints",
    "intervalDays",
    "lastPracticedDate",
    "mistakes",
    "nextReviewDate",
    "solved",
  ]);
  assert.deepEqual(Object.keys(clean.reviews), ["sorting-1"]);
  assert.deepEqual(clean.reviews["sorting-1"], {
    ease: 3.0,
    reps: 2,
    lapses: 1,
    intervalDays: 3,
    nextReviewDate: "2026-12-28",
    lastRating: "good",
  });
  assert.equal("secret" in clean.reviews["sorting-1"], false);

  // Storage round-trip retains sanitized reviews alongside problems
  const storage = createMemoryStorage();
  assert.equal(saveStudyPlanState(clean, { storage, todayKey: "2026-12-25" }), true);
  const reloaded = loadStudyPlanState({ storage, todayKey: "2026-12-25" });
  assert.deepEqual(reloaded.reviews["sorting-1"], clean.reviews["sorting-1"]);
});

test("initStudyPlan rateProblemReview syncs reviews and problems dates, and exposes adaptive/tool/hint helpers", () =>
  withMockDom((doc) => {
    const root = doc.createElement("section");
    root.id = "study-plan";
    const progressEl = doc.createElement("span");
    progressEl.id = "study-progress";
    const storage = createMemoryStorage();
    const tutorSession = createTutorSession({ topic: "all" });

    const handle = initStudyPlan({
      root,
      progressEl,
      tutorSession,
      storage,
      now: () => new Date(2026, 11, 25, 10, 0, 0),
    });

    const srsBar = root.querySelector("#study-srs-bar");
    const goodBtn = root.querySelector("#study-srs-good");
    assert.ok(srsBar && goodBtn);
    assert.equal(srsBar.hidden, true);

    // Solving + prompting reveals #study-srs-bar with interval previews
    handle.recordAttempt("sorting-1", { valid: true, correct: true });
    assert.equal(handle.promptReviewRating("sorting-1"), true);
    assert.equal(srsBar.hidden, false);
    assert.match(goodBtn.textContent, /Good \(1d\)/);

    // Rating "good" updates BOTH reviews["sorting-1"] and problems["sorting-1"] dates/intervals
    const card1 = handle.rateProblemReview("sorting-1", "good");
    assert.equal(card1.reps, 1);
    assert.equal(card1.intervalDays, 1);
    assert.equal(card1.nextReviewDate, "2026-12-26");
    assert.equal(srsBar.hidden, true);

    const st1 = handle.getState();
    assert.deepEqual(st1.reviews["sorting-1"], card1);
    assert.equal(st1.problems["sorting-1"].intervalDays, 1);
    assert.equal(st1.problems["sorting-1"].nextReviewDate, "2026-12-26");

    // Second "good" review schedules 3d and keeps both maps synced
    const card2 = handle.rateProblemReview("sorting-1", "good");
    assert.equal(card2.reps, 2);
    assert.equal(card2.intervalDays, 3);
    assert.equal(card2.nextReviewDate, "2026-12-28");
    const st2 = handle.getState();
    assert.equal(st2.problems["sorting-1"].intervalDays, 3);
    assert.equal(st2.problems["sorting-1"].nextReviewDate, "2026-12-28");

    // Adaptive, contextual tools, hint ladder, and difficulty helpers
    const rec = handle.getAdaptiveRecommendation("sorting-1");
    assert.ok(rec && rec.problem && rec.problem.id !== "sorting-1");
    assert.ok(["Foundational", "Standard", "Challenge"].includes(rec.difficultyLabel));

    const tools = handle.getContextualTools("matrices", "matrices-1");
    assert.ok(tools.length >= 1 && tools[0].toolId === "matrix");
    assert.equal(handle.getContextualToolForQuery("Compute RREF of a matrix")?.toolId, "matrix");

    const ladder = handle.getHintLadderInfo({ totalHints: 2 }, 1, 2);
    assert.equal(ladder.canRevealSolution, true);
    assert.equal(handle.getDifficultyInfo("sorting-2").label, "Challenge");

    handle.destroy();
  }));

test("initStudyPlan exportProgress and importProgressText round-trip and honor opt-in remember", () =>
  withMockDom((doc) => {
    const root = doc.createElement("section");
    root.id = "study-plan";
    const progressEl = doc.createElement("span");
    const storage = createMemoryStorage();
    const tutorSession = createTutorSession({ topic: "all" });

    const handle = initStudyPlan({
      root,
      progressEl,
      tutorSession,
      storage,
      now: () => new Date(2026, 11, 25, 10, 0, 0),
    });

    handle.recordAttempt("graphs-1", { valid: true, correct: true });
    handle.rateProblemReview("graphs-1", "easy");

    const exported = handle.exportProgress();
    assert.equal(exported.schema, "christopia.studyProgress");
    assert.equal(exported.version, 1);
    assert.equal("remember" in exported, false);
    assert.equal(exported.reviews["graphs-1"].lastRating, "easy");
    assert.equal(exported.reviews["graphs-1"].intervalDays, 4);

    // Reset clears in-memory state; remember remains false
    handle.reset();
    assert.deepEqual(handle.getState().reviews, {});
    assert.equal(storage.getItem(STUDY_PLAN_STORAGE_KEY), null);

    // Invalid import fails cleanly without mutating state or touching storage
    const badRes = handle.importProgressText('{"schema":"christopia.studyProgress","version":1,"__proto__":{"x":1}}');
    assert.equal(badRes.ok, false);
    assert.ok(badRes.error);
    assert.deepEqual(handle.getState().reviews, {});
    assert.equal(storage.getItem(STUDY_PLAN_STORAGE_KEY), null);

    // Valid import restores problems/reviews/history in memory only (remember === false -> no storage write)
    const okRes = handle.importProgressText(JSON.stringify(exported));
    assert.equal(okRes.ok, true);
    assert.equal(okRes.stats.problemsCount, 1);
    assert.equal(okRes.stats.reviewsCount, 1);
    assert.equal(handle.getState().remember, false);
    assert.equal(handle.getState().reviews["graphs-1"].lastRating, "easy");
    assert.equal(handle.getState().problems["graphs-1"].solved, true);
    assert.equal(
      storage.getItem(STUDY_PLAN_STORAGE_KEY),
      null,
      "Import must NOT write to localStorage when remember === false",
    );

    // When remember === true, subsequent import persists to localStorage
    root.querySelector("#study-remember").click();
    assert.equal(handle.getState().remember, true);
    const okRemembered = handle.importProgressText(JSON.stringify(exported));
    assert.equal(okRemembered.ok, true);
    assert.equal(handle.getState().remember, true);
    const saved = JSON.parse(storage.getItem(STUDY_PLAN_STORAGE_KEY));
    assert.equal(saved.reviews["graphs-1"].lastRating, "easy");

    handle.destroy();
  }));
