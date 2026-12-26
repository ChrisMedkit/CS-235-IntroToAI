import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TUTOR_TOPICS,
  listTutorTopics,
  getProblemsForTopic,
  getCanonicalTutorSolution,
  createTutorSession,
  buildTutorExplanationPrompt,
  buildTutorDriveQuery,
} from "../apps/assistant/assistant-tutor.js";
import { askModel } from "../apps/assistant/assistant-core.js";

test("listTutorTopics returns all, algorithms, and math topics as defensive copies", () => {
  const topics = listTutorTopics();
  assert.equal(topics.length, TUTOR_TOPICS.length);
  const ids = topics.map((t) => t.id);
  assert.ok(ids.includes("all"));
  assert.ok(ids.includes("sorting"));
  assert.ok(ids.includes("graphs"));
  assert.ok(ids.includes("structures"));
  assert.ok(ids.includes("bigo"));
  assert.ok(ids.includes("matrices"));
  assert.ok(ids.includes("calculus"));

  topics[0].label = "Mutated";
  assert.notEqual(listTutorTopics()[0].label, "Mutated");
});

test("getProblemsForTopic filters by topic and rejects unknown topics", () => {
  const allProblems = getProblemsForTopic("all");
  const mathProblems = getProblemsForTopic("matrices");
  assert.ok(allProblems.length >= 18);
  assert.ok(mathProblems.length >= 3);
  assert.ok(mathProblems.every((p) => p.topic === "matrices" && p.category === "math"));
  assert.throws(() => getProblemsForTopic("unknown-topic"), /Unknown tutor topic/);
});

test("createTutorSession supports topic selection, progressive hints, feedback, and next problem locally", () => {
  const session = createTutorSession({ topic: "sorting" });
  const initial = session.getState();
  assert.equal(initial.topic, "sorting");
  assert.equal(initial.problemIndex, 0);
  assert.equal(initial.problem.id, "sorting-1");
  assert.equal(initial.hintsRevealed, 0);
  assert.equal(initial.hasMoreHints, true);

  // Empty submission should not count as an attempt.
  const emptyRes = session.submitAnswer("   ");
  assert.equal(emptyRes.valid, false);
  assert.equal(session.getState().attempts, 0);

  // Progressive hints.
  const h1 = session.nextHint();
  assert.equal(h1.hintsRevealed, 1);
  assert.equal(h1.hasMoreHints, true);
  assert.ok(h1.hint.length > 0);

  const h2 = session.nextHint();
  assert.equal(h2.hintsRevealed, 2);
  assert.equal(h2.hasMoreHints, false);
  assert.ok(h2.hint.length > 0);

  const h3 = session.nextHint();
  assert.equal(h3.hint, null);
  assert.equal(h3.hasMoreHints, false);

  // Incorrect attempt.
  const wrong = session.submitAnswer("O(n^2)");
  assert.equal(wrong.valid, true);
  assert.equal(wrong.correct, false);
  assert.equal(wrong.attempts, 1);
  assert.equal(wrong.streak, 0);
  assert.match(wrong.feedback, /Not quite yet/);

  // Correct attempt with equivalent notation.
  const right = session.submitAnswer("n log n");
  assert.equal(right.valid, true);
  assert.equal(right.correct, true);
  assert.equal(right.solved, true);
  assert.equal(right.streak, 1);
  assert.equal(right.solution, "O(n log n)");
  assert.match(right.explanation, /Merge Sort/);

  // Re-submitting on already-solved problem does not double-count streak/solvedCount.
  session.submitAnswer("O(n log n)");
  assert.equal(session.getState().solvedCount, 1);
  assert.equal(session.getState().streak, 1);

  // Next problem resets hints/attempts/feedback while preserving solvedCount & streak.
  const nextState = session.nextProblem();
  assert.equal(nextState.problemIndex, 1);
  assert.equal(nextState.problem.id, "sorting-2");
  assert.equal(nextState.hintsRevealed, 0);
  assert.equal(nextState.attempts, 0);
  assert.equal(nextState.solved, false);
  assert.equal(nextState.lastFeedback, "");
  assert.equal(nextState.solvedCount, 1);
  assert.equal(nextState.streak, 1);

  // Switching to math topic works cleanly.
  const mathState = session.setTopic("matrices");
  assert.equal(mathState.topic, "matrices");
  assert.equal(mathState.problem.id, "matrices-1");
  const detResult = session.submitAnswer("14");
  assert.equal(detResult.correct, true);
  assert.equal(session.getState().solvedCount, 2);
  assert.equal(session.getState().streak, 2);
});

test("buildTutorExplanationPrompt builds bounded explanation-only prompt and askModel keeps safeguards", async () => {
  const [problem] = getProblemsForTopic("calculus");
  const prompt = buildTutorExplanationPrompt(problem, {
    userAnswer: "6",
    hintsRevealed: 1,
    solved: false,
  });
  assert.match(prompt, /Explain the underlying concept/);
  assert.match(prompt, /Power Rule Derivative/);
  assert.match(prompt, /Student attempt: 6/);

  assert.throws(() => buildTutorExplanationPrompt(null), /valid tutor problem/);

  // Verify askModel still enforces loopback + citation safeguards on tutor explanations.
  await assert.rejects(
    () =>
      askModel({
        baseUrl: "https://example.com",
        token: "secret",
        question: prompt,
      }),
    /loopback/i,
  );

  const mockFetch = async () => ({
    ok: true,
    redirected: false,
    status: 200,
    json: async () => ({
      answer: "Differentiate 3x^2 - 4x + 7 to get 6x - 4, then evaluate at x = 2 (cite:doc-1).",
      citations: ["doc-1"],
    }),
  });

  const res = await askModel({
    baseUrl: "http://127.0.0.1:8787",
    token: "local-token",
    question: prompt,
    excerpts: [{ id: "doc-1", text: "Power rule: d/dx(x^n) = n*x^(n-1)." }],
    fetchImpl: mockFetch,
  });
  assert.deepEqual(res.citations, ["doc-1"]);
  assert.match(res.answer, /6x - 4/);
});

test("buildTutorExplanationPrompt includes canonical answer/explanation by problem id and forbids grading", () => {
  const [graphsProblem] = getProblemsForTopic("graphs");
  const sessionProblem = createTutorSession({ topic: "graphs" }).getState().problem;

  // Session problem omits answer/explanation, yet prompt still looks up canonical solution by id.
  assert.equal("answer" in sessionProblem, false);
  const prompt = buildTutorExplanationPrompt(sessionProblem, {
    userAnswer: "DFS",
    hintsRevealed: 0,
    solved: false,
  });

  assert.match(prompt, /Authoritative built-in answer: BFS/);
  assert.match(prompt, /Authoritative built-in explanation:.*FIFO queue/i);
  assert.match(prompt, /do not grade/i);
  assert.match(prompt, /Student attempt: DFS/);

  // Tampered answer/explanation on the passed object must not override canonical built-in solution.
  const tamperedPrompt = buildTutorExplanationPrompt({
    ...graphsProblem,
    answer: "DFS",
    explanation: "Wrong explanation.",
  });
  assert.match(tamperedPrompt, /Authoritative built-in answer: BFS/);
  assert.doesNotMatch(tamperedPrompt, /Wrong explanation/);

  const canonical = getCanonicalTutorSolution("graphs-1");
  assert.equal(canonical?.answer, "BFS");
  assert.match(canonical?.explanation || "", /Breadth-First Search/);
  assert.equal(getCanonicalTutorSolution("nonexistent-id"), null);
});

test("buildTutorDriveQuery returns a concise query free of generic framing and solutions", () => {
  const [graphsProblem] = getProblemsForTopic("graphs");
  const query = buildTutorDriveQuery(graphsProblem);

  assert.match(query, /Unweighted Shortest Path/);
  assert.match(query, /Which graph traversal guarantees the shortest path/);
  assert.doesNotMatch(query, /Explain the underlying concept/i);
  assert.doesNotMatch(query, /Authoritative built-in/i);
  assert.doesNotMatch(query, /Student attempt/i);
  assert.doesNotMatch(query, /do not grade/i);
  assert.throws(() => buildTutorDriveQuery(null), /valid tutor problem/);
});
