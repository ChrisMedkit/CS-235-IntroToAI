import { test } from "node:test";
import assert from "node:assert/strict";
import * as challenges from "../apps/arcade/challenges.js";
import { createArcadeStore } from "../apps/arcade/saves.js";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    },
    get length() {
      return map.size;
    },
  };
}

// ============================================================================
// CONTRACT & VALIDATION TESTS
// ============================================================================

test("challenges: create validates id and normalizes seed", () => {
  assert.throws(() => challenges.create("unknown", 1), RangeError);
  assert.throws(() => challenges.create("", 1), RangeError);
  assert.throws(() => challenges.create(null, 1), RangeError);

  const m = challenges.create("math", 42);
  assert.equal(challenges.validate(m), true);
  assert.equal(m.id, "math");
  assert.equal(m.seed, 42);
  assert.equal(m.status, "playing");
  assert.equal(m.score, 0);
  assert.equal(typeof m.message, "string");

  const c = challenges.create("code", 42);
  assert.equal(challenges.validate(c), true);
  assert.equal(c.id, "code");
  assert.equal(c.seed, 42);
  assert.equal(c.status, "playing");
  assert.equal(c.score, 0);
  assert.equal(typeof c.message, "string");

  const mDefault = challenges.create("math");
  assert.equal(mDefault.seed, 1);
  assert.equal(challenges.validate(mDefault), true);
});

test("challenges: step mutates and returns the same state reference", () => {
  const m = challenges.create("math", 7);
  const mRef = challenges.step(m, { type: "setInput", value: "123" });
  assert.equal(mRef, m);
  assert.equal(m.math.input, "123");

  const c = challenges.create("code", 7);
  const cRef = challenges.step(c, { type: "setProgram", code: "MOVE" });
  assert.equal(cRef, c);
  assert.equal(c.code.program, "MOVE");
});

test("challenges: validate rejects malformed states safely", () => {
  assert.equal(challenges.validate(null), false);
  assert.equal(challenges.validate(undefined), false);
  assert.equal(challenges.validate("bad"), false);
  assert.equal(challenges.validate(42), false);
  assert.equal(challenges.validate([]), false);

  const badMath = challenges.create("math", 1);
  badMath.score = -1;
  assert.equal(challenges.validate(badMath), false);

  const badMathAns = challenges.create("math", 1);
  badMathAns.math.puzzle.answer = Number.NaN;
  assert.equal(challenges.validate(badMathAns), false);

  const badCross = challenges.create("math", 1);
  badCross.code = {};
  assert.equal(challenges.validate(badCross), false);

  const badCodeMap = challenges.create("code", 1);
  badCodeMap.code.map.tiles[0] = "BAD";
  assert.equal(challenges.validate(badCodeMap), false);

  const badCodeRobot = challenges.create("code", 1);
  badCodeRobot.code.robot.x = 999;
  assert.equal(challenges.validate(badCodeRobot), false);

  // Calling step on malformed state or malformed action must not throw
  assert.equal(challenges.step(null, { type: "hint" }), null);
  const valid = challenges.create("math", 1);
  assert.equal(challenges.step(valid, null), valid);
  assert.equal(challenges.step(valid, { type: "nonexistent" }), valid);
  assert.equal(challenges.validate(valid), true);
});

// ============================================================================
// MATH ENGINE TESTS
// ============================================================================

test("math: full 5-level progression with known solutions, hints, retry, feedback, and win", () => {
  for (const seed of [1, 17, 99, 2026]) {
    const s = challenges.create("math", seed);
    let prevScore = 0;

    for (let lvl = 1; lvl <= s.maxLevel; lvl++) {
      assert.equal(s.level, lvl);
      assert.equal(s.status, "playing");
      assert.equal(s.levelCleared, false);

      // Malformed input does not crash and gives error feedback
      challenges.step(s, { type: "submit", answer: "not-a-number" });
      assert.equal(s.lastFeedback.kind, "error");
      assert.equal(s.levelCleared, false);

      // Wrong answer gives directional feedback
      const exact = s.math.puzzle.answer;
      challenges.step(s, { type: "submit", answer: exact - 1 });
      assert.equal(s.lastFeedback.kind, "error");
      assert.match(s.message, /too low/i);
      assert.equal(s.attempts, 1);

      // Request hint on level 1
      if (lvl === 1) {
        challenges.step(s, { type: "hint" });
        assert.equal(s.hintsUsed, 1);
        assert.equal(s.lastFeedback.kind, "hint");
      }

      // Retry clears input without losing level
      challenges.step(s, { type: "setInput", value: "999" });
      challenges.step(s, { type: "retry" });
      assert.equal(s.math.input, "");
      assert.equal(s.level, lvl);

      // Submit exact solution
      challenges.step(s, { type: "submit", answer: exact });
      assert.equal(s.levelCleared, true);
      assert.equal(s.lastFeedback.kind, "success");
      assert.ok(typeof s.lastFeedback.explanation === "string" && s.lastFeedback.explanation.length > 0);
      assert.ok(s.score > prevScore);
      prevScore = s.score;

      if (lvl < s.maxLevel) {
        challenges.step(s, { type: "next" });
      }
    }

    assert.equal(s.status, "won");
    assert.deepEqual(s.solvedLevels, [1, 2, 3, 4, 5]);
    assert.equal(challenges.validate(s), true);

    // Restart resets cleanly
    challenges.step(s, { type: "restart", seed: seed + 1 });
    assert.equal(s.status, "playing");
    assert.equal(s.level, 1);
    assert.equal(s.score, 0);
    assert.deepEqual(s.solvedLevels, []);
  }
});

test("math: different seeds produce varied puzzles", () => {
  const prompts = new Set();
  for (let seed = 1; seed <= 10; seed++) {
    const s = challenges.create("math", seed);
    prompts.add(s.math.puzzle.prompt);
  }
  assert.ok(prompts.size >= 4, `Expected varied seeded puzzles, got ${prompts.size}`);
});

// ============================================================================
// CODE (ROBOSCRIPT) ENGINE TESTS
// ============================================================================

function solveCodeLevelProgram(state) {
  const { level, code } = state;
  const { map, start } = code;
  if (level === 1) {
    // East until wall, LEFT, North to G
    let east = 0;
    while (map.tiles[start.y][start.x + east + 1] !== "#") east++;
    let north = 0;
    while (map.tiles[start.y - north - 1]?.[start.x + east] !== "#") north++;
    return [
      "# Level 1 solution",
      ...Array(east).fill("MOVE"),
      "LEFT",
      ...Array(north).fill("MOVE"),
    ].join("\n");
  }
  if (level === 2) {
    let dist = 0;
    while (map.tiles[start.y][start.x + dist] !== "G") dist++;
    return `REPEAT ${dist}:\n  MOVE\nEND`;
  }
  if (level === 3) {
    const steps = map.totalGems + 1;
    return `REPEAT ${steps}:\n  MOVE\n  LEFT\n  MOVE\n  RIGHT\nEND`;
  }
  if (level === 4) {
    let side = 0;
    while (map.tiles[start.y][start.x + side + 1] !== "#") side++;
    return `REPEAT 3:\n  REPEAT ${side}:\n    MOVE\n  END\n  RIGHT\nEND`;
  }
  // Level 5: IF_BLOCKED sensor loop
  return `REPEAT 20:\n  IF_BLOCKED:\n    RIGHT\n  END\n  MOVE\nEND`;
}

test("code: full 5-level RoboScript progression with known solutions across seeds", () => {
  for (const seed of [1, 5, 12, 77]) {
    const s = challenges.create("code", seed);
    let prevScore = 0;

    for (let lvl = 1; lvl <= s.maxLevel; lvl++) {
      assert.equal(s.level, lvl);
      assert.equal(s.status, "playing");

      const program = solveCodeLevelProgram(s);
      challenges.step(s, { type: "setProgram", code: program });
      assert.equal(s.code.compileError, null);

      challenges.step(s, { type: "run" });
      assert.equal(s.code.runtimeError, null);
      assert.equal(s.code.robot.gemsCollected, s.code.map.totalGems);
      assert.equal(s.levelCleared, true);
      assert.equal(s.lastFeedback.kind, "success");
      assert.ok(s.score > prevScore);
      assert.ok(s.code.trace.length >= 2);
      assert.equal(challenges.validate(s), true);
      prevScore = s.score;

      if (lvl < s.maxLevel) {
        challenges.step(s, { type: "next" });
      }
    }

    assert.equal(s.status, "won");
    assert.deepEqual(s.solvedLevels, [1, 2, 3, 4, 5]);
  }
});

test("code: rejects syntax errors, unsafe code, wall collisions, and step limits safely", () => {
  const s = challenges.create("code", 1);

  // JS injection / eval attempt is treated as unknown RoboScript command
  challenges.step(s, { type: "run", code: 'eval("process.exit(1)")' });
  assert.ok(s.code.compileError !== null);
  assert.equal(s.levelCleared, false);

  // Unclosed REPEAT
  challenges.step(s, { type: "run", code: "REPEAT 3:\nMOVE" });
  assert.match(s.code.compileError, /missing END/i);

  // Out-of-bounds REPEAT count
  challenges.step(s, { type: "run", code: "REPEAT 99:\nMOVE\nEND" });
  assert.match(s.code.compileError, /between 1 and 20/i);

  // Excessive nesting
  challenges.step(s, {
    type: "run",
    code: "REPEAT 1:\nREPEAT 1:\nREPEAT 1:\nREPEAT 1:\nREPEAT 1:\nMOVE\nEND\nEND\nEND\nEND\nEND",
  });
  assert.match(s.code.compileError, /nesting/i);

  // Wall collision
  challenges.step(s, { type: "run", code: "LEFT\nMOVE" });
  assert.equal(s.code.compileError, null);
  assert.match(s.code.runtimeError, /bumped into a wall/i);

  // Step limit exceeded (200 steps)
  challenges.step(s, { type: "run", code: "REPEAT 20:\nREPEAT 15:\nLEFT\nEND\nEND" });
  assert.match(s.code.runtimeError, /Step limit/i);

  // Retry resets robot & trace
  challenges.step(s, { type: "retry" });
  assert.equal(s.code.robot.x, s.code.start.x);
  assert.equal(s.code.robot.y, s.code.start.y);
  assert.equal(s.code.runtimeError, null);
  assert.equal(s.code.trace.length, 1);
  assert.equal(challenges.validate(s), true);
});

// ============================================================================
// DETERMINISTIC REPLAY & BOUNDED JSON SAVE TESTS
// ============================================================================

test("challenges: deterministic replay and JSON save/load round-trip", () => {
  // Replay test for math
  const m1 = challenges.create("math", 314);
  const m2 = challenges.create("math", 314);

  const a1 = m1.math.puzzle.answer;
  challenges.step(m1, { type: "hint" });
  challenges.step(m1, { type: "submit", answer: a1 });
  challenges.step(m1, { type: "next" });

  // Mid-game JSON round-trip on m2
  challenges.step(m2, { type: "hint" });
  challenges.step(m2, { type: "submit", answer: a1 });
  const m2Restored = JSON.parse(JSON.stringify(m2));
  assert.equal(challenges.validate(m2Restored), true);
  challenges.step(m2Restored, { type: "next" });

  assert.equal(JSON.stringify(m1), JSON.stringify(m2Restored));

  // Replay test for code + saves.js bounded storage integration
  const c1 = challenges.create("code", 314);
  const prog = solveCodeLevelProgram(c1);
  challenges.step(c1, { type: "run", code: prog });
  challenges.step(c1, { type: "next" });

  const storage = makeMemoryStorage();
  const store = createArcadeStore({ storage });
  store.save("code", c1);
  const loaded = store.load("code");
  assert.equal(challenges.validate(loaded), true);
  assert.equal(JSON.stringify(loaded), JSON.stringify(c1));

  // Verify bounded JSON size (well under 64 KiB)
  assert.ok(JSON.stringify(c1).length < 8192);
});
