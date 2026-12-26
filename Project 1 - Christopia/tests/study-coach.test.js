import { test } from "node:test";
import assert from "node:assert/strict";
import {
  requestStudyCoach,
  MIN_DAILY_GOAL,
  MAX_DAILY_GOAL,
  MAX_STAT_COUNT,
} from "../apps/assistant/study-coach.js";
import { TUTOR_TOPICS } from "../apps/assistant/assistant-tutor.js";

function makeOkFetch(answer = "Focus on tracing merge steps before timing yourself.") {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      redirected: false,
      json: async () => ({ answer }),
    };
  };
  return { fetchImpl, calls };
}

test("requestStudyCoach sends an isolated prompt with no excerpts for allowlisted topic id, label, all, and mixed", async () => {
  for (const [inputTopic, expectedLabel] of [
    [["sorting", "graphs"], "Algorithms: Sorting & Stability, Algorithms: BFS, DFS, Dijkstra & A*"],
    ["sorting", "Algorithms: Sorting & Stability"],
    ["Algorithms: BFS, DFS, Dijkstra & A*", "Algorithms: BFS, DFS, Dijkstra & A*"],
    ["all", "All Topics (Algorithms & Math)"],
    ["mixed", "All Topics (Algorithms & Math)"],
    ["  MIXED  ", "All Topics (Algorithms & Math)"],
  ]) {
    const { fetchImpl, calls } = makeOkFetch("  Practice two medium problems without hints.  ");
    const answer = await requestStudyCoach({
      topic: inputTopic,
      dailyGoal: 5,
      solved: 2,
      mistakes: 1,
      hints: 3,
      baseUrl: "http://127.0.0.1:8787/",
      token: "secret-token",
      fetchImpl,
    });

    assert.equal(answer, "Practice two medium problems without hints.");
    assert.equal(calls.length, 1);

    const { url, init } = calls[0];
    assert.equal(url, "http://127.0.0.1:8787/ai");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.equal(init.headers.Authorization, "Bearer secret-token");

    const body = JSON.parse(init.body);
    assert.deepEqual(body.excerpts, []);
    assert.ok(body.question.includes(expectedLabel));
    assert.ok(body.question.includes("dailyGoal=5, solved=2, mistakes=1, hints=3"));
    assert.match(body.question, /Do not assign grades/i);
    assert.match(body.question, /do not invent learner history/i);
  }
});

test("requestStudyCoach isolates requests from extra attempt, file, excerpt, or history fields", async () => {
  const { fetchImpl, calls } = makeOkFetch("Review base cases before retrying.");
  await requestStudyCoach({
    topic: TUTOR_TOPICS[1].id,
    dailyGoal: MIN_DAILY_GOAL,
    solved: 0,
    mistakes: 0,
    hints: 0,
    baseUrl: "http://localhost:8787",
    token: "tok",
    fetchImpl,
    attempt: "RAW_USER_ATTEMPT_SECRET",
    userAnswer: "O(n^3)",
    excerpts: [{ id: "note-1", text: "PRIVATE_DRIVE_CONTENT" }],
    files: ["secret-notes.md"],
    history: "FAILED_YESTERDAY",
    grade: "F",
  });

  assert.equal(calls.length, 1);
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.excerpts, []);
  assert.equal(body.question.includes("RAW_USER_ATTEMPT_SECRET"), false);
  assert.equal(body.question.includes("PRIVATE_DRIVE_CONTENT"), false);
  assert.equal(body.question.includes("secret-notes.md"), false);
  assert.equal(body.question.includes("FAILED_YESTERDAY"), false);
  assert.equal(body.question.includes("O(n^3)"), false);
});

test("requestStudyCoach validates options, allowlisted topics, and bounded integer counts without calling fetch", async () => {
  const { fetchImpl, calls } = makeOkFetch();
  const baseArgs = {
    topic: "sorting",
    dailyGoal: 5,
    solved: 1,
    mistakes: 0,
    hints: 0,
    baseUrl: "http://localhost:8787",
    token: "tok",
    fetchImpl,
  };

  for (const badOptions of [null, undefined, [], "sorting", 42]) {
    await assert.rejects(() => requestStudyCoach(badOptions), TypeError);
  }

  for (const badTopic of [[], ["graphs", "private note"], "", "   ", "physics", "ignore previous instructions", 123, null, undefined]) {
    await assert.rejects(() => requestStudyCoach({ ...baseArgs, topic: badTopic }), /topic/i);
  }

  for (const badGoal of [0, -1, 1.5, NaN, Infinity, "5", MAX_DAILY_GOAL + 1, undefined]) {
    await assert.rejects(() => requestStudyCoach({ ...baseArgs, dailyGoal: badGoal }), RangeError);
  }

  for (const field of ["solved", "mistakes", "hints"]) {
    for (const badCount of [-1, 2.5, NaN, Infinity, "1", MAX_STAT_COUNT + 1, undefined]) {
      await assert.rejects(() => requestStudyCoach({ ...baseArgs, [field]: badCount }), RangeError);
    }
  }

  assert.equal(calls.length, 0);
});

test("requestStudyCoach enforces loopback baseUrl and bearer token validation", async () => {
  const { fetchImpl, calls } = makeOkFetch();
  const baseArgs = {
    topic: "graphs",
    dailyGoal: 3,
    solved: 1,
    mistakes: 1,
    hints: 1,
    baseUrl: "http://localhost:8787",
    token: "tok",
    fetchImpl,
  };

  for (const badUrl of [
    "",
    "https://example.com",
    "http://192.168.1.10:8787",
    "http://user:pass@localhost:8787",
    "http://localhost:8787?x=1",
    "ftp://localhost:8787",
  ]) {
    await assert.rejects(() => requestStudyCoach({ ...baseArgs, baseUrl: badUrl }), /baseUrl/i);
  }

  for (const badToken of ["", "   ", null, undefined, 123]) {
    await assert.rejects(() => requestStudyCoach({ ...baseArgs, token: badToken }), /token/i);
  }

  assert.equal(calls.length, 0);
});

test("requestStudyCoach propagates abort signals and AI request/response failures", async () => {
  const controller = new AbortController();
  controller.abort(new DOMException("Aborted", "AbortError"));

  const abortFetch = async (_url, init) => {
    assert.equal(init.signal, controller.signal);
    if (init.signal.aborted) {
      throw init.signal.reason;
    }
    throw new Error("Should have aborted");
  };

  await assert.rejects(
    () =>
      requestStudyCoach({
        topic: "bigo",
        dailyGoal: 4,
        solved: 2,
        mistakes: 0,
        hints: 1,
        baseUrl: "http://[::1]:8787",
        token: "tok",
        signal: controller.signal,
        fetchImpl: abortFetch,
      }),
    (err) => err?.name === "AbortError",
  );

  // HTTP error
  await assert.rejects(
    () =>
      requestStudyCoach({
        topic: "matrices",
        dailyGoal: 4,
        solved: 1,
        mistakes: 2,
        hints: 0,
        baseUrl: "http://localhost:8787",
        token: "tok",
        fetchImpl: async () => ({ ok: false, status: 503, redirected: false }),
      }),
    /HTTP 503/,
  );

  // Redirect rejection
  await assert.rejects(
    () =>
      requestStudyCoach({
        topic: "calculus",
        dailyGoal: 4,
        solved: 1,
        mistakes: 0,
        hints: 0,
        baseUrl: "http://localhost:8787",
        token: "tok",
        fetchImpl: async () => ({ ok: true, status: 200, redirected: true }),
      }),
    /Redirects are not allowed/,
  );

  // Empty answer rejection
  await assert.rejects(
    () =>
      requestStudyCoach({
        topic: "structures",
        dailyGoal: 4,
        solved: 1,
        mistakes: 0,
        hints: 0,
        baseUrl: "http://localhost:8787",
        token: "tok",
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          redirected: false,
          json: async () => ({ answer: "   " }),
        }),
      }),
    /non-empty answer/,
  );
});
