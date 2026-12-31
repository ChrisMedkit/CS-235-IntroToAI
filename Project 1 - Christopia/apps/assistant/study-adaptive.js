// Adaptive problem recommendation, prerequisite routing, difficulty tiers, and hint-ladder helpers.
// Pure tier-1 module: zero DOM, zero storage, imports ONLY ./study-srs.js.

import { getDueQueue, isDateKey } from "./study-srs.js";

export const TOPIC_PREREQUISITES = Object.freeze({
  bigo: Object.freeze([]),
  sorting: Object.freeze(["bigo"]),
  structures: Object.freeze(["bigo"]),
  graphs: Object.freeze(["structures", "bigo"]),
  matrices: Object.freeze([]),
  calculus: Object.freeze([]),
});

export const PROBLEM_DIFFICULTY = Object.freeze({
  "sorting-1": 1,
  "sorting-2": 3,
  "sorting-3": 2,
  "graphs-1": 1,
  "graphs-2": 3,
  "graphs-3": 2,
  "structures-1": 1,
  "structures-2": 2,
  "structures-3": 3,
  "bigo-1": 3,
  "bigo-2": 2,
  "bigo-3": 1,
  "matrices-1": 1,
  "matrices-2": 2,
  "matrices-3": 3,
  "calculus-1": 1,
  "calculus-2": 3,
  "calculus-3": 2,
});

export const DIFFICULTY_LABELS = Object.freeze({
  1: "Foundational",
  2: "Standard",
  3: "Challenge",
});

const DEFAULT_TOPIC_LABELS = Object.freeze({
  sorting: "Algorithms: Sorting & Stability",
  graphs: "Algorithms: BFS, DFS, Dijkstra & A*",
  structures: "Algorithms: BST, Heap & Hashing",
  bigo: "Algorithms: Big-O & Complexity",
  matrices: "Math: Matrices, Determinants & RREF",
  calculus: "Math: Derivatives, Integrals & Limits",
});

export function getProblemDifficulty(problemId) {
  const tier = PROBLEM_DIFFICULTY[problemId];
  return tier === 1 || tier === 2 || tier === 3 ? tier : 2;
}

export function computeTopicStats(history, problemBank, windowSize = 8) {
  const bank = Array.isArray(problemBank) ? problemBank : [];
  const hist = Array.isArray(history) ? history : [];
  const limit =
    Number.isFinite(Number(windowSize)) && Number(windowSize) > 0
      ? Math.floor(Number(windowSize))
      : 8;

  const topicById = new Map();
  const eventsByTopic = new Map();

  for (const problem of bank) {
    if (!problem || typeof problem.id !== "string" || typeof problem.topic !== "string") continue;
    topicById.set(problem.id, problem.topic);
    if (!eventsByTopic.has(problem.topic)) {
      eventsByTopic.set(problem.topic, []);
    }
  }

  for (const ev of hist) {
    if (!ev || typeof ev.id !== "string") continue;
    if (ev.outcome !== "correct" && ev.outcome !== "mistake") continue;
    const topic = topicById.get(ev.id);
    if (!topic) continue;
    eventsByTopic.get(topic).push(ev.outcome);
  }

  const stats = {};
  for (const [topicId, outcomes] of eventsByTopic.entries()) {
    const recent = outcomes.slice(-limit);
    const attempts = recent.length;
    const correct = recent.filter((o) => o === "correct").length;
    const mistakes = attempts - correct;
    stats[topicId] = {
      attempts,
      correct,
      mistakes,
      rollingAccuracy: attempts > 0 ? correct / attempts : null,
    };
  }
  return stats;
}

function buildRecommendation(problem, reason, prerequisiteTopicId = null) {
  if (!problem) return null;
  const difficulty = getProblemDifficulty(problem.id);
  return {
    problem,
    reason,
    difficulty,
    difficultyLabel: DIFFICULTY_LABELS[difficulty],
    prerequisiteTopicId,
  };
}

function pickAvoidingCurrent(candidates, currentProblemId) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  if (!currentProblemId) return candidates[0];
  return candidates.find((p) => p.id !== currentProblemId) || candidates[0];
}

export function recommendNextAdaptiveProblem({
  topicStats = {},
  problemsById = {},
  reviewsById = {},
  problemBank = [],
  selectedTopics = [],
  todayKey,
  currentProblemId = null,
} = {}) {
  const bank = Array.isArray(problemBank) ? problemBank : [];
  if (bank.length === 0) return null;

  const problems = problemsById && typeof problemsById === "object" ? problemsById : {};
  const stats = topicStats && typeof topicStats === "object" ? topicStats : {};
  const selected =
    Array.isArray(selectedTopics) && selectedTopics.length > 0
      ? selectedTopics
      : Array.from(new Set(bank.map((p) => p.topic)));
  const selectedSet = new Set(selected);

  // 1. Prioritize spaced-repetition due reviews.
  if (isDateKey(todayKey)) {
    const dueQueue = getDueQueue(reviewsById, problems, bank, selected, todayKey);
    if (dueQueue.length > 0) {
      const chosen =
        (currentProblemId && dueQueue.find((d) => d.problem.id !== currentProblemId)) || dueQueue[0];
      return buildRecommendation(chosen.problem, "Due for spaced-repetition review", null);
    }
  }

  // 2. Route to an unmastered prerequisite when a selected topic has <50% accuracy with >=2 mistakes.
  for (const topicId of selected) {
    const st = stats[topicId];
    if (!st || st.rollingAccuracy === null || st.rollingAccuracy >= 0.5 || st.mistakes < 2) {
      continue;
    }
    const prereqs = TOPIC_PREREQUISITES[topicId] || [];
    for (const prereqId of prereqs) {
      const prereqProblems = bank.filter((p) => p.topic === prereqId);
      const unsolvedPrereqs = prereqProblems
        .filter((p) => !problems[p.id]?.solved)
        .sort((a, b) => getProblemDifficulty(a.id) - getProblemDifficulty(b.id));
      const prereqSt = stats[prereqId];
      const prereqUnmastered =
        unsolvedPrereqs.length > 0 ||
        (prereqSt && prereqSt.rollingAccuracy !== null && prereqSt.rollingAccuracy < 0.8);
      if (!prereqUnmastered || prereqProblems.length === 0) continue;

      const pool =
        unsolvedPrereqs.length > 0
          ? unsolvedPrereqs
          : prereqProblems.slice().sort((a, b) => getProblemDifficulty(a.id) - getProblemDifficulty(b.id));
      const chosen = pickAvoidingCurrent(pool, currentProblemId);
      if (chosen) {
        const label = DEFAULT_TOPIC_LABELS[prereqId] || prereqId;
        return buildRecommendation(chosen, `Recommended prerequisite: ${label}`, prereqId);
      }
    }
  }

  // 3. Step up difficulty when accuracy >= 80% and >= 2 foundational/standard problems are solved.
  for (const topicId of selected) {
    const st = stats[topicId];
    if (!st || st.rollingAccuracy === null || st.rollingAccuracy < 0.8) continue;
    const topicProblems = bank.filter((p) => p.topic === topicId);
    const solvedBase = topicProblems.filter(
      (p) => Boolean(problems[p.id]?.solved) && getProblemDifficulty(p.id) <= 2,
    );
    if (solvedBase.length < 2) continue;

    const maxSolvedBaseTier = Math.max(...solvedBase.map((p) => getProblemDifficulty(p.id)));
    const steppedUp = topicProblems
      .filter((p) => !problems[p.id]?.solved && getProblemDifficulty(p.id) > maxSolvedBaseTier)
      .sort((a, b) => getProblemDifficulty(a.id) - getProblemDifficulty(b.id));
    if (steppedUp.length > 0) {
      const chosen = pickAvoidingCurrent(steppedUp, currentProblemId);
      if (chosen) {
        return buildRecommendation(chosen, "Difficulty stepped up", null);
      }
    }
  }

  // 4. Next unsolved problem at appropriate tier (stepping down to tier 1 if recent mistakes >= 2).
  const unsolved = [];
  for (let bankIndex = 0; bankIndex < bank.length; bankIndex += 1) {
    const p = bank[bankIndex];
    if (!selectedSet.has(p.topic)) continue;
    if (problems[p.id]?.solved) continue;
    const st = stats[p.topic];
    const struggling = Boolean(st && st.mistakes >= 2);
    const diff = getProblemDifficulty(p.id);
    unsolved.push({
      problem: p,
      diff,
      struggling,
      bankIndex,
    });
  }

  if (unsolved.length > 0) {
    unsolved.sort((a, b) => {
      const aCur = a.problem.id === currentProblemId ? 1 : 0;
      const bCur = b.problem.id === currentProblemId ? 1 : 0;
      if (aCur !== bCur) return aCur - bCur;
      if (a.struggling !== b.struggling) return Number(b.struggling) - Number(a.struggling);
      if (a.diff !== b.diff) return a.diff - b.diff;
      return a.bankIndex - b.bankIndex;
    });
    const best = unsolved[0];
    const reason =
      best.struggling && best.diff === 1
        ? "Stepped down to Foundational after mistakes"
        : "Next unsolved adaptive problem";
    return buildRecommendation(best.problem, reason, null);
  }

  // Fallback when all selected problems are solved: pick reinforcement candidate.
  const fallbackPool = bank.filter((p) => selectedSet.has(p.topic));
  const fallback = pickAvoidingCurrent(fallbackPool, currentProblemId);
  return fallback ? buildRecommendation(fallback, "Reinforcement practice", null) : null;
}

export function getHintLadderInfo(problem, hintsRevealed = 0, attempts = 0) {
  const totalHints = Array.isArray(problem?.hints)
    ? problem.hints.length
    : Number.isInteger(problem?.totalHints) && problem.totalHints >= 0
      ? problem.totalHints
      : 0;
  const revealed = Number.isFinite(Number(hintsRevealed))
    ? Math.max(0, Math.min(totalHints, Math.floor(Number(hintsRevealed))))
    : 0;
  const cleanAttempts = Number.isFinite(Number(attempts))
    ? Math.max(0, Math.floor(Number(attempts)))
    : 0;
  const canRevealSolution = revealed >= totalHints || cleanAttempts >= 2;

  return {
    totalHints,
    hintsRevealed: revealed,
    canRevealSolution,
    remainingHints: Math.max(0, totalHints - revealed),
  };
}
