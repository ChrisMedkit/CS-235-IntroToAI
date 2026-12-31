import { test } from "node:test";
import assert from "node:assert/strict";

import { TOOLS } from "../shared/contracts/tools.js";
import {
  TUTOR_TOPICS,
  getProblemsForTopic,
  getCanonicalTutorSolution,
  createTutorSession,
} from "../apps/assistant/assistant-tutor.js";
import {
  SRS_RATINGS,
  createDefaultCard,
  sanitizeSrsCard,
  sanitizeReviewsMap,
  scheduleReview,
  previewIntervals,
  getDueQueue,
  computeTopicMastery,
} from "../apps/assistant/study-srs.js";
import {
  TOPIC_PREREQUISITES,
  PROBLEM_DIFFICULTY,
  DIFFICULTY_LABELS,
  getProblemDifficulty,
  computeTopicStats,
  recommendNextAdaptiveProblem,
  getHintLadderInfo,
} from "../apps/assistant/study-adaptive.js";
import {
  getContextualToolsForTopic,
  getContextualToolForQuery,
} from "../apps/assistant/study-tools.js";
import {
  STUDY_EXPORT_SCHEMA,
  STUDY_EXPORT_VERSION,
  MAX_STUDY_EXPORT_BYTES,
  MAX_STUDY_IMPORT_DEPTH,
  exportStudyProgress,
  parseAndValidateStudyImport,
} from "../apps/assistant/study-portability.js";

const ALL_PROBLEMS = getProblemsForTopic("all");
const SELECTABLE_TOPICS = TUTOR_TOPICS.filter((t) => t.id !== "all");
const TOOLS_BY_ID = new Map(TOOLS.map((t) => [t.id, t]));

// --- SM-2 Spaced Repetition (study-srs.js) ---

test("study-srs: SM-2 intervals progress for good, easy, hard, and again with ease bounds [1.3, 3.0]", () => {
  assert.deepEqual([...SRS_RATINGS], ["again", "hard", "good", "easy"]);
  assert.ok(Object.isFrozen(SRS_RATINGS));

  const base = createDefaultCard();
  assert.deepEqual(base, {
    ease: 2.5,
    reps: 0,
    lapses: 0,
    intervalDays: 0,
    nextReviewDate: null,
    lastRating: null,
  });

  // Good progression: 1d -> 3d -> round(3 * 2.5) = 8d -> round(8 * 2.5) = 20d -> 50d -> capped 60d
  const g1 = scheduleReview(base, "good", "2026-12-01");
  assert.equal(g1.reps, 1);
  assert.equal(g1.intervalDays, 1);
  assert.equal(g1.nextReviewDate, "2026-12-02");
  assert.equal(g1.ease, 2.5);
  assert.equal(g1.lastRating, "good");

  const g2 = scheduleReview(g1, "good", "2026-12-02");
  assert.equal(g2.reps, 2);
  assert.equal(g2.intervalDays, 3);
  assert.equal(g2.nextReviewDate, "2026-12-05");

  const g3 = scheduleReview(g2, "good", "2026-12-05");
  assert.equal(g3.reps, 3);
  assert.equal(g3.intervalDays, 8);
  assert.equal(g3.nextReviewDate, "2026-12-13");

  const g4 = scheduleReview(g3, "good", "2026-12-13");
  assert.equal(g4.reps, 4);
  assert.equal(g4.intervalDays, 20);

  const g5 = scheduleReview(g4, "good", "2027-01-02");
  assert.equal(g5.intervalDays, 50);

  const g6 = scheduleReview(g5, "good", "2027-02-21");
  assert.equal(g6.intervalDays, 60);

  // Hard from rep >= 2 scales interval by 1.2 (capped at 45) and lowers ease by 0.15
  const hardFromG3 = scheduleReview(g3, "hard", "2026-12-13");
  assert.equal(hardFromG3.reps, 3);
  assert.equal(hardFromG3.ease, 2.35);
  assert.equal(hardFromG3.intervalDays, Math.round(8 * 1.2));
  assert.equal(hardFromG3.lastRating, "hard");

  // Hard from fresh card stays at 1 day and sets reps to 1
  const hardFresh = scheduleReview(base, "hard", "2026-12-01");
  assert.equal(hardFresh.reps, 1);
  assert.equal(hardFresh.intervalDays, 1);
  assert.equal(hardFresh.ease, 2.35);

  // Again resets reps to 0, increments lapses, drops ease by 0.2, schedules next day
  const lapsed = scheduleReview(g3, "again", "2026-12-13");
  assert.equal(lapsed.reps, 0);
  assert.equal(lapsed.lapses, 1);
  assert.equal(lapsed.ease, 2.3);
  assert.equal(lapsed.intervalDays, 1);
  assert.equal(lapsed.nextReviewDate, "2026-12-14");
  assert.equal(lapsed.lastRating, "again");

  // Repeated lapses clamp ease at floor 1.3
  let lowCard = base;
  for (let i = 0; i < 12; i += 1) {
    lowCard = scheduleReview(lowCard, "again", "2026-12-01");
  }
  assert.equal(lowCard.ease, 1.3);
  assert.equal(lowCard.lapses, 12);
  assert.equal(lowCard.reps, 0);

  // Repeated easy clamps ease at ceiling 3.0 and interval at 90d
  let highCard = base;
  for (let i = 0; i < 8; i += 1) {
    highCard = scheduleReview(highCard, "easy", "2026-12-01");
  }
  assert.equal(highCard.ease, 3.0);
  assert.equal(highCard.intervalDays, 90);
  assert.equal(highCard.lastRating, "easy");

  // Preview intervals match scheduleReview without mutating input
  const snapshot = structuredClone(g2);
  const preview = previewIntervals(g2, "2026-12-05");
  assert.deepEqual(preview, {
    again: scheduleReview(g2, "again", "2026-12-05").intervalDays,
    hard: scheduleReview(g2, "hard", "2026-12-05").intervalDays,
    good: scheduleReview(g2, "good", "2026-12-05").intervalDays,
    easy: scheduleReview(g2, "easy", "2026-12-05").intervalDays,
  });
  assert.deepEqual(g2, snapshot);

  // Rejects invalid ratings and invalid date keys
  assert.throws(() => scheduleReview(base, "bogus", "2026-12-01"), /Invalid SRS rating/);
  assert.throws(() => scheduleReview(base, "good", "2026-02-30"), /Invalid todayKey/);
});

test("study-srs: getDueQueue orders unsolved mistakes first, then most overdue, then bank order", () => {
  const bank = getProblemsForTopic("sorting");
  const today = "2026-12-25";
  const reviewsById = {
    "sorting-1": {
      ease: 2.5,
      reps: 2,
      lapses: 0,
      intervalDays: 3,
      nextReviewDate: "2026-12-23", // 2 days overdue
      lastRating: "good",
    },
    "sorting-2": {
      ease: 2.5,
      reps: 1,
      lapses: 0,
      intervalDays: 1,
      nextReviewDate: "2026-12-25", // due today (0 overdue)
      lastRating: "good",
    },
    "sorting-3": {
      ease: 2.5,
      reps: 3,
      lapses: 0,
      intervalDays: 8,
      nextReviewDate: "2026-12-30", // future, not due unless unsolved mistake
      lastRating: "good",
    },
  };
  const problemsById = {
    "sorting-1": { attempts: 1, mistakes: 0, hints: 0, solved: true, nextReviewDate: "2026-12-23" },
    "sorting-2": { attempts: 1, mistakes: 0, hints: 0, solved: true, nextReviewDate: "2026-12-25" },
    "sorting-3": { attempts: 2, mistakes: 2, hints: 0, solved: false, nextReviewDate: "2026-12-26" },
  };

  const queue = getDueQueue(reviewsById, problemsById, bank, ["sorting"], today);
  assert.deepEqual(
    queue.map((item) => item.problem.id),
    ["sorting-3", "sorting-1", "sorting-2"],
  );
  assert.equal(queue[1].overdueDays, 2);
  assert.equal(queue[2].overdueDays, 0);

  // Selected topic filter excludes non-selected topics
  const filtered = getDueQueue(reviewsById, problemsById, ALL_PROBLEMS, ["graphs"], today);
  assert.deepEqual(filtered, []);
});

test("study-srs: computeTopicMastery and sanitizeReviewsMap sanitize untrusted data cleanly", () => {
  const validIds = ALL_PROBLEMS.map((p) => p.id);
  const rawReviews = {
    "sorting-1": {
      ease: 99,
      reps: -5,
      lapses: 1200,
      intervalDays: 500,
      nextReviewDate: "2026-12-25",
      lastRating: "easy",
      injected: "evil",
    },
    "sorting-2": {
      ease: 0.2,
      reps: 2.9,
      lapses: 1,
      intervalDays: 4,
      nextReviewDate: "not-a-date",
      lastRating: "unknown",
    },
    "nonexistent-id": { ease: 2.5, reps: 1 },
  };

  const cleanMap = sanitizeReviewsMap(rawReviews, validIds);
  assert.deepEqual(Object.keys(cleanMap).sort(), ["sorting-1", "sorting-2"]);
  assert.deepEqual(cleanMap["sorting-1"], {
    ease: 3.0,
    reps: 0,
    lapses: 999,
    intervalDays: 365,
    nextReviewDate: "2026-12-25",
    lastRating: "easy",
  });
  assert.equal("injected" in cleanMap["sorting-1"], false);
  assert.deepEqual(cleanMap["sorting-2"], {
    ease: 1.3,
    reps: 2,
    lapses: 1,
    intervalDays: 4,
    nextReviewDate: null,
    lastRating: null,
  });
  assert.deepEqual(sanitizeSrsCard(null), createDefaultCard());

  const mastery = computeTopicMastery(
    { "sorting-1": { ...createDefaultCard(), nextReviewDate: "2026-12-24" } },
    {
      "sorting-1": { attempts: 2, mistakes: 1, hints: 0, solved: true, nextReviewDate: "2026-12-24" },
      "sorting-2": { attempts: 1, mistakes: 0, hints: 0, solved: true, nextReviewDate: "2026-12-30" },
    },
    ALL_PROBLEMS,
    ["sorting", "graphs"],
    [
      { id: "sorting-1", outcome: "mistake", date: "2026-12-24" },
      { id: "sorting-1", outcome: "hint", date: "2026-12-24" },
      { id: "sorting-1", outcome: "correct", date: "2026-12-24" },
      { id: "sorting-2", outcome: "correct", date: "2026-12-25" },
    ],
    "2026-12-25",
  );
  const sorting = mastery.find((m) => m.topicId === "sorting");
  const graphs = mastery.find((m) => m.topicId === "graphs");
  assert.equal(sorting.solved, 2);
  assert.equal(sorting.total, 3);
  assert.equal(sorting.dueCount, 1);
  assert.ok(Math.abs(sorting.rollingAccuracy - 2 / 3) < 1e-9);
  assert.equal(sorting.masteryPct, Math.round((0.7 * (2 / 3) + 0.3 * (2 / 3)) * 100));
  assert.equal(graphs.solved, 0);
  assert.equal(graphs.rollingAccuracy, null);
  assert.equal(graphs.masteryPct, 0);
});

// --- Adaptive Engine & Hint Ladder (study-adaptive.js) ---

test("study-adaptive: covers every tutor problem & topic prerequisite and computes rolling accuracy", () => {
  const topicIds = new Set(SELECTABLE_TOPICS.map((t) => t.id));
  for (const tid of topicIds) {
    assert.ok(Array.isArray(TOPIC_PREREQUISITES[tid]), `Missing prerequisites entry for ${tid}`);
    for (const prereq of TOPIC_PREREQUISITES[tid]) {
      assert.ok(topicIds.has(prereq), `Unknown prerequisite topic ${prereq} for ${tid}`);
    }
  }

  for (const problem of ALL_PROBLEMS) {
    const tier = PROBLEM_DIFFICULTY[problem.id];
    assert.ok(tier === 1 || tier === 2 || tier === 3, `Invalid difficulty tier for ${problem.id}`);
    assert.equal(getProblemDifficulty(problem.id), tier);
    assert.ok(typeof DIFFICULTY_LABELS[tier] === "string" && DIFFICULTY_LABELS[tier].length > 0);
  }
  assert.equal(getProblemDifficulty("unknown-problem"), 2);

  // Rolling accuracy ignores hints and uses last windowSize graded events
  const history = [
    { id: "graphs-1", outcome: "mistake", date: "2026-12-20" },
    { id: "graphs-1", outcome: "hint", date: "2026-12-20" },
    { id: "graphs-1", outcome: "correct", date: "2026-12-21" },
    { id: "graphs-2", outcome: "correct", date: "2026-12-22" },
    { id: "graphs-3", outcome: "mistake", date: "2026-12-23" },
  ];
  const stats = computeTopicStats(history, ALL_PROBLEMS, 3);
  assert.equal(stats.graphs.attempts, 3);
  assert.equal(stats.graphs.correct, 2);
  assert.equal(stats.graphs.mistakes, 1);
  assert.ok(Math.abs(stats.graphs.rollingAccuracy - 2 / 3) < 1e-9);
  assert.equal(stats.matrices.rollingAccuracy, null);
});

test("study-adaptive: recommends prerequisite when accuracy < 0.5 and steps up difficulty when >= 0.8", () => {
  const todayKey = "2026-12-25";

  // 1. Prerequisite fallback: struggling on graphs (< 0.5 accuracy, >= 2 mistakes) routes to structures/bigo
  const strugglingHistory = [
    { id: "graphs-1", outcome: "mistake", date: todayKey },
    { id: "graphs-2", outcome: "mistake", date: todayKey },
    { id: "graphs-3", outcome: "correct", date: todayKey },
    { id: "graphs-1", outcome: "mistake", date: todayKey },
  ];
  const strugglingStats = computeTopicStats(strugglingHistory, ALL_PROBLEMS);
  assert.ok(strugglingStats.graphs.rollingAccuracy < 0.5);

  const prereqRec = recommendNextAdaptiveProblem({
    topicStats: strugglingStats,
    problemsById: {},
    reviewsById: {},
    problemBank: ALL_PROBLEMS,
    selectedTopics: ["graphs"],
    todayKey,
  });
  assert.ok(prereqRec);
  assert.equal(prereqRec.prerequisiteTopicId, "structures");
  assert.equal(prereqRec.problem.topic, "structures");
  assert.equal(prereqRec.difficulty, 1);
  assert.match(prereqRec.reason, /prerequisite/i);

  // 2. Difficulty step-up: >= 0.8 accuracy and >= 2 solved tier <= 2 problems steps up to tier 3
  const strongHistory = [
    { id: "sorting-1", outcome: "correct", date: todayKey },
    { id: "sorting-3", outcome: "correct", date: todayKey },
    { id: "sorting-1", outcome: "correct", date: todayKey },
    { id: "sorting-3", outcome: "correct", date: todayKey },
  ];
  const strongStats = computeTopicStats(strongHistory, ALL_PROBLEMS);
  assert.ok(strongStats.sorting.rollingAccuracy >= 0.8);

  const stepUpRec = recommendNextAdaptiveProblem({
    topicStats: strongStats,
    problemsById: {
      "sorting-1": { attempts: 1, mistakes: 0, hints: 0, solved: true, nextReviewDate: "2026-12-30" },
      "sorting-3": { attempts: 1, mistakes: 0, hints: 0, solved: true, nextReviewDate: "2026-12-30" },
    },
    reviewsById: {},
    problemBank: ALL_PROBLEMS,
    selectedTopics: ["sorting"],
    todayKey,
  });
  assert.ok(stepUpRec);
  assert.equal(stepUpRec.problem.id, "sorting-2");
  assert.equal(stepUpRec.difficulty, 3);
  assert.equal(stepUpRec.difficultyLabel, "Challenge");
  assert.equal(stepUpRec.prerequisiteTopicId, null);
  assert.match(stepUpRec.reason, /stepped up/i);
});

test("study-adaptive: getHintLadderInfo unlocks Reveal Solution after all hints or >= 2 attempts", () => {
  const [problem] = getProblemsForTopic("graphs"); // 2 hints
  assert.deepEqual(getHintLadderInfo(problem, 0, 0), {
    totalHints: 2,
    hintsRevealed: 0,
    canRevealSolution: false,
    remainingHints: 2,
  });
  assert.equal(getHintLadderInfo(problem, 1, 1).canRevealSolution, false);
  assert.equal(getHintLadderInfo(problem, 2, 0).canRevealSolution, true);
  assert.equal(getHintLadderInfo(problem, 0, 2).canRevealSolution, true);

  // Also works with session.getState().problem shape ({ totalHints })
  const sessionProblem = createTutorSession({ topic: "graphs" }).getState().problem;
  assert.equal(getHintLadderInfo(sessionProblem, 1, 0).canRevealSolution, false);
  assert.equal(getHintLadderInfo(sessionProblem, 2, 0).canRevealSolution, true);
  assert.equal(getHintLadderInfo(sessionProblem, 0, 2).canRevealSolution, true);
});

// --- Contextual Tool Handoffs (study-tools.js) ---

test("study-tools: every tutor topic resolves to real TOOLS entries and queries match expected tools", () => {
  for (const topic of SELECTABLE_TOPICS) {
    const tools = getContextualToolsForTopic(topic.id);
    assert.ok(tools.length >= 1, `Expected at least 1 tool for topic ${topic.id}`);
    for (const entry of tools) {
      const catalog = TOOLS_BY_ID.get(entry.toolId);
      assert.ok(catalog, `Unknown toolId "${entry.toolId}" for topic ${topic.id}`);
      assert.equal(entry.name, catalog.name);
      assert.equal(entry.href, catalog.href);
      assert.match(entry.href, /^(?:math|cs)\/[a-z0-9-]+\.html$/);
      assert.ok(typeof entry.workedExample === "string" && entry.workedExample.length > 0);
      assert.ok(typeof entry.copyText === "string" && entry.copyText.length > 0);
    }
  }

  // Problem-specific worked example override
  const matrixTools = getContextualToolsForTopic("matrices", "matrices-1");
  assert.equal(matrixTools[0].toolId, "matrix");
  assert.match(matrixTools[0].copyText, /4 2/);

  // Query matching across key math & CS topics
  const queryCases = [
    ["How do I compute RREF of a 2x2 matrix?", "matrix"],
    ["Explain BFS vs Dijkstra shortest path on a graph", "graphs"],
    ["Compare merge sort and quicksort stability", "sorting"],
    ["Plot y = 3x^2 - 4x + 7 and find the derivative", "plotter"],
    ["Help me write a regex with a quantifier", "regex"],
    ["What is the Big-O complexity of binary search?", "bigo"],
    ["How do I typeset an integral in LaTeX?", "latex"],
    ["Explain min-heap and balanced BST lookup", "structures"],
  ];
  for (const [query, expectedToolId] of queryCases) {
    const match = getContextualToolForQuery(query);
    assert.ok(match, `Expected tool match for query "${query}"`);
    assert.equal(match.toolId, expectedToolId, `Wrong tool for query "${query}"`);
    assert.equal(match.href, TOOLS_BY_ID.get(expectedToolId).href);
    assert.ok(match.workedExample.length > 0);
  }
  assert.equal(getContextualToolForQuery(""), null);
  assert.equal(getContextualToolForQuery("Tell me a random joke about bananas"), null);
});

// --- Portable JSON Export / Import (study-portability.js) ---

test("study-portability: export strips remember/tokens/unknown keys and import round-trips safely", () => {
  const exported = exportStudyProgress(
    {
      remember: true,
      token: "secret-bearer-token",
      attemptText: "private student attempt",
      topics: ["sorting", "graphs"],
      dailyGoal: 5,
      problems: {
        "sorting-1": {
          attempts: 2,
          mistakes: 1,
          hints: 1,
          solved: true,
          lastPracticedDate: "2026-12-25",
          nextReviewDate: "2026-12-28",
          intervalDays: 3,
          userAnswer: "O(n log n)",
        },
      },
      reviews: {
        "sorting-1": {
          ease: 2.5,
          reps: 2,
          lapses: 0,
          intervalDays: 3,
          nextReviewDate: "2026-12-28",
          lastRating: "good",
          extraSecret: "strip-me",
        },
      },
      history: [{ id: "sorting-1", date: "2026-12-25", outcome: "correct", secret: "nope" }],
    },
    { todayKey: "2026-12-25" },
  );

  assert.equal(exported.schema, STUDY_EXPORT_SCHEMA);
  assert.equal(exported.version, STUDY_EXPORT_VERSION);
  assert.equal(exported.exportedAt, "2026-12-25");
  assert.equal("remember" in exported, false);
  assert.equal("token" in exported, false);
  assert.equal("attemptText" in exported, false);
  assert.equal("userAnswer" in exported.problems["sorting-1"], false);
  assert.equal("extraSecret" in exported.reviews["sorting-1"], false);
  assert.equal("secret" in exported.history[0], false);

  const json = JSON.stringify(exported);
  const { state, stats } = parseAndValidateStudyImport(json, {
    todayKey: "2026-12-25",
    sanitizeState: (raw) => raw,
  });
  assert.equal(state.remember, false);
  assert.deepEqual(state.topics, ["sorting", "graphs"]);
  assert.equal(state.dailyGoal, 5);
  assert.equal(stats.topicsCount, 2);
  assert.equal(stats.problemsCount, 1);
  assert.equal(stats.reviewsCount, 1);
  assert.equal(stats.historyCount, 1);
});

test("study-portability: rejects oversized, deep, prototype-polluting, wrong-schema, and malformed imports", () => {
  const opts = { todayKey: "2026-12-25", sanitizeState: (raw) => raw };

  // > 64 KiB
  const oversized = JSON.stringify({
    schema: STUDY_EXPORT_SCHEMA,
    version: STUDY_EXPORT_VERSION,
    pad: "a".repeat(MAX_STUDY_EXPORT_BYTES + 128),
  });
  assert.throws(() => parseAndValidateStudyImport(oversized, opts), /maximum size/i);

  // Nesting depth > MAX_STUDY_IMPORT_DEPTH (6)
  let deep = "leaf";
  for (let i = 0; i < MAX_STUDY_IMPORT_DEPTH + 2; i += 1) {
    deep = { nested: deep };
  }
  const deepJson = JSON.stringify({
    schema: STUDY_EXPORT_SCHEMA,
    version: STUDY_EXPORT_VERSION,
    deep,
  });
  assert.throws(() => parseAndValidateStudyImport(deepJson, opts), /nesting depth/i);

  // Forbidden prototype-pollution keys
  const protoPayload = `{"schema":"${STUDY_EXPORT_SCHEMA}","version":${STUDY_EXPORT_VERSION},"__proto__":{"polluted":true}}`;
  assert.throws(() => parseAndValidateStudyImport(protoPayload, opts), /plain object|forbidden/i);

  const ctorPayload = JSON.stringify({
    schema: STUDY_EXPORT_SCHEMA,
    version: STUDY_EXPORT_VERSION,
    problems: { "sorting-1": { constructor: { prototype: {} } } },
  });
  assert.throws(() => parseAndValidateStudyImport(ctorPayload, opts), /forbidden|unsupported/i);

  const prototypeKeyPayload = JSON.stringify({
    schema: STUDY_EXPORT_SCHEMA,
    version: STUDY_EXPORT_VERSION,
    reviews: { prototype: { ease: 2.5 } },
  });
  assert.throws(() => parseAndValidateStudyImport(prototypeKeyPayload, opts), /forbidden|unsupported/i);

  // Wrong schema / wrong version / malformed JSON / non-object root
  assert.throws(
    () => parseAndValidateStudyImport(JSON.stringify({ schema: "other", version: 1 }), opts),
    /Unsupported study progress schema/,
  );
  assert.throws(
    () =>
      parseAndValidateStudyImport(
        JSON.stringify({ schema: STUDY_EXPORT_SCHEMA, version: 99 }),
        opts,
      ),
    /Unsupported study progress version/,
  );
  assert.throws(() => parseAndValidateStudyImport("{bad json", opts), /not valid JSON/i);
  assert.throws(() => parseAndValidateStudyImport("[]", opts), /plain object/i);
  assert.throws(() => parseAndValidateStudyImport("   ", opts), /non-empty JSON/i);
});

// --- Assistant Tutor revealSolution() privacy invariant (assistant-tutor.js) ---

test("assistant-tutor: revealSolution returns canonical answer without exposing it on getState().problem or marking solved", () => {
  const session = createTutorSession({ topic: "graphs" });
  const before = session.getState();
  assert.equal("answer" in before.problem, false);
  assert.equal("explanation" in before.problem, false);
  assert.equal(before.solutionRevealed, false);
  assert.equal(session.isSolutionRevealed(), false);

  const revealed = session.revealSolution();
  const canonical = getCanonicalTutorSolution(before.problem.id);
  assert.deepEqual(revealed, {
    ok: true,
    id: before.problem.id,
    topic: "graphs",
    answer: canonical.answer,
    explanation: canonical.explanation,
  });

  const after = session.getState();
  assert.equal("answer" in after.problem, false);
  assert.equal("explanation" in after.problem, false);
  assert.equal(after.solutionRevealed, true);
  assert.equal(session.isSolutionRevealed(), true);
  assert.equal(after.solved, false);
  assert.equal(after.solvedCount, 0);
  assert.equal(after.streak, 0);

  // Resets on nextProblem() and setTopic()
  const next = session.nextProblem();
  assert.equal(next.solutionRevealed, false);
  assert.equal(session.isSolutionRevealed(), false);

  session.revealSolution();
  assert.equal(session.isSolutionRevealed(), true);
  const switched = session.setTopic("matrices");
  assert.equal(switched.solutionRevealed, false);
  assert.equal(session.isSolutionRevealed(), false);
});
