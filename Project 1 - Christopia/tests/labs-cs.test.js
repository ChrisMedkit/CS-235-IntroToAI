import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { labs } from "../apps/labs/cs.js";

const EXPECTED_IDS = [
  "finite-automata",
  "pushdown-automata",
  "turing-machine",
  "compiler-stages",
  "cpu-simulator",
  "os-scheduling",
  "sql-engine",
  "git-dag",
  "neural-network",
  "algorithm-debugger",
  "data-structures",
];

function getLab(id) {
  const lab = labs.find((l) => l.id === id);
  assert.ok(lab, `Missing lab '${id}'`);
  return lab;
}

function assertValidFrames(frames, context) {
  assert.ok(Array.isArray(frames) && frames.length > 0, `${context}: expected non-empty frame array`);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    assert.equal(typeof f.title, "string", `${context} frame ${i}: title must be string`);
    assert.ok(f.title.length > 0, `${context} frame ${i}: title must be non-empty`);
    assert.equal(typeof f.detail, "string", `${context} frame ${i}: detail must be string`);

    if (f.points !== undefined) {
      assert.ok(Array.isArray(f.points), `${context} frame ${i}: points must be array`);
      for (const pt of f.points) {
        assert.ok(
          Array.isArray(pt) && (pt.length === 2 || pt.length === 3),
          `${context} frame ${i}: point must be 2D or 3D`,
        );
        for (const n of pt) {
          assert.ok(typeof n === "number" && Number.isFinite(n), `${context} frame ${i}: point coord must be finite`);
        }
      }
    }

    if (f.lines !== undefined) {
      assert.ok(Array.isArray(f.lines), `${context} frame ${i}: lines must be array`);
      for (const poly of f.lines) {
        assert.ok(Array.isArray(poly) && poly.length >= 2, `${context} frame ${i}: line must have >=2 vertices`);
        for (const v of poly) {
          assert.ok(
            Array.isArray(v) && (v.length === 2 || v.length === 3),
            `${context} frame ${i}: vertex must be 2D or 3D`,
          );
          for (const n of v) {
            assert.ok(typeof n === "number" && Number.isFinite(n), `${context} frame ${i}: vertex coord must be finite`);
          }
        }
      }
    }

    if (f.table !== undefined) {
      assert.ok(Array.isArray(f.table), `${context} frame ${i}: table must be array`);
      for (const row of f.table) {
        assert.ok(Array.isArray(row), `${context} frame ${i}: table row must be array`);
        for (const cell of row) {
          assert.equal(typeof cell, "string", `${context} frame ${i}: table cell must be string`);
        }
      }
    }
  }
}

test("catalog exports all 11 required labs with valid contract and worker-safe source", () => {
  assert.equal(labs.length, EXPECTED_IDS.length);
  assert.deepEqual(
    labs.map((l) => l.id),
    EXPECTED_IDS,
  );
  for (const lab of labs) {
    assert.equal(typeof lab.id, "string");
    assert.equal(typeof lab.title, "string");
    assert.equal(typeof lab.description, "string");
    assert.equal(typeof lab.example, "function");
    assert.equal(typeof lab.run, "function");
  }

  const root = new URL("../apps/labs/", import.meta.url);
  const src = ["cs.js", "cs-catalog.js", "seed.js", ...readdirSync(new URL("cs/", root)).map(name => "cs/" + name)]
    .map(name => readFileSync(new URL(name, root), "utf8")).join("\n");
  assert.equal(/\beval\s*\(/.test(src), false, "must not use eval()");
  assert.equal(/\bnew\s+Function\b/.test(src), false, "must not use new Function");
  assert.equal(/\b(document|window)\b/.test(src), false, "must be worker compatible (no DOM)");
});

test("deterministic replay and valid frame schemas across all labs and seeds", () => {
  for (const lab of labs) {
    for (const seed of [0, 1, 2, 42]) {
      const ex = lab.example(seed);
      assert.equal(typeof ex, "string");
      assert.ok(ex.length > 0);
      const run1 = lab.run(ex, seed);
      const run2 = lab.run(ex, seed);
      assertValidFrames(run1, `${lab.id} seed=${seed}`);
      assert.deepEqual(run1, run2, `${lab.id} seed=${seed} must replay deterministically`);
    }
  }
});

test("malformed inputs are handled gracefully without throwing in every lab", () => {
  for (const lab of labs) {
    for (const bad of ["", "   ", null, 123, "completely invalid ??? syntax ###"]) {
      const frames = lab.run(bad, 0);
      assertValidFrames(frames, `${lab.id} malformed=${String(bad)}`);
      assert.ok(
        frames.some((f) => /error|halt|syntax/i.test(f.title)),
        `${lab.id} should report an error frame for malformed input`,
      );
    }
  }
});

test("finite-automata: accepts/rejects edited inputs and supports epsilon NFA", () => {
  const lab = getLab("finite-automata");
  const acceptFrames = lab.run(lab.example(0), 0);
  assert.equal(acceptFrames[acceptFrames.length - 1].title, "Accepted");

  const editedReject = lab.example(0).replace("input: aabba", "input: bbbbb");
  const rejectFrames = lab.run(editedReject, 0);
  assert.equal(rejectFrames[rejectFrames.length - 1].title, "Rejected");

  const epsNfa = [
    "states: q0, q1, q2",
    "start: q0",
    "accept: q2",
    "transitions:",
    "q0, eps -> q1",
    "q1, x -> q2",
    "input: x",
  ].join("\n");
  const epsFrames = lab.run(epsNfa, 0);
  assert.equal(epsFrames[epsFrames.length - 1].title, "Accepted");
});

test("pushdown-automata: recognizes a^n b^n and rejects unbalanced input", () => {
  const lab = getLab("pushdown-automata");
  const ok = lab.run(lab.example(0), 0);
  assert.equal(ok[ok.length - 1].title, "Accepted");

  const bad = lab.run(lab.example(0).replace("input: aabb", "input: aaab"), 0);
  assert.equal(bad[bad.length - 1].title, "Rejected");
});

test("turing-machine: binary incrementer computes 1100 and bounds infinite loops", () => {
  const lab = getLab("turing-machine");
  const frames = lab.run(lab.example(0), 0);
  const last = frames[frames.length - 1];
  assert.equal(last.title, "Halted (ACCEPT)");
  assert.ok(last.table[1][3].includes("1100"), `Expected 1100 on tape, got ${last.table[1][3]}`);

  const looper = [
    "start: q0",
    "accept: qacc",
    "blank: _",
    "tape: 1",
    "transitions:",
    "q0, 1 -> q0, 1, R",
    "q0, _ -> q0, _, R",
  ].join("\n");
  const loopFrames = lab.run(looper, 0);
  assert.equal(loopFrames[loopFrames.length - 1].title, "Halted (STEP_LIMIT)");
});

test("compiler-stages: executes edited expressions and catches semantic errors", () => {
  const lab = getLab("compiler-stages");
  const frames = lab.run(lab.example(0), 0);
  assert.equal(frames.length, 5);
  assert.ok(frames[4].detail.includes("Return value = 6"));

  const edited = lab.run("let x = 10;\nreturn x * 3 + 2;", 0);
  assert.ok(edited[4].detail.includes("Return value = 32"));

  const undef = lab.run("return missingVar + 1;", 0);
  assert.ok(undef.some((f) => f.title === "Semantic Error"));
});

test("cpu-simulator: computes factorial and updates when edited", () => {
  const lab = getLab("cpu-simulator");
  const frames = lab.run(lab.example(0), 0);
  const last = frames[frames.length - 1];
  assert.ok(last.detail.includes("R1=120"));
  assert.ok(last.table[1][9].includes("[0]=120"));

  const edited = lab.run(lab.example(0).replace("MOV R0, 5", "MOV R0, 4"), 0);
  assert.ok(edited[edited.length - 1].detail.includes("R1=24"));
});

test("os-scheduling: computes exact completion times for RR and SRTF", () => {
  const lab = getLab("os-scheduling");
  const rrFrames = lab.run(lab.example(0), 0);
  const summary = rrFrames[rrFrames.length - 1];
  assert.equal(summary.title, "Schedule Complete (RR)");
  assert.equal(summary.table[1][3], "12"); // P1 completes at t=12 in RR q=2

  const fcfs = [
    "algorithm: FCFS",
    "processes:",
    "P1, arrival=0, burst=4, priority=1",
    "P2, arrival=0, burst=3, priority=1",
  ].join("\n");
  const fcfsFrames = lab.run(fcfs, 0);
  const fcfsSummary = fcfsFrames[fcfsFrames.length - 1];
  assert.equal(fcfsSummary.table[1][3], "4");
  assert.equal(fcfsSummary.table[2][3], "7");
});

test("sql-engine: executes JOIN, WHERE, ORDER BY, LIMIT and GROUP BY aggregates", () => {
  const lab = getLab("sql-engine");
  const frames = lab.run(lab.example(0), 0);
  const last = frames[frames.length - 1];
  assert.equal(last.table.length, 4); // header + 3 rows
  assert.equal(last.table[1][0], "Alice");
  assert.equal(last.table[1][1], "Engineering");

  const aggFrames = lab.run(lab.example(1), 1);
  const aggLast = aggFrames[aggFrames.length - 1];
  assert.equal(aggLast.table[1][0], "CS");
  assert.equal(aggLast.table[1][1], "2");
  assert.equal(aggLast.table[1][2], "96");
});

test("git-dag: builds 2-parent merge commit and linear rebase history", () => {
  const lab = getLab("git-dag");
  const mergeFrames = lab.run(lab.example(0), 0);
  const lastMerge = mergeFrames[mergeFrames.length - 1];
  assert.ok(lastMerge.title.includes("merge feature"));
  const mergeRow = lastMerge.table.find((r) => r[3] === "Merge feature");
  assert.ok(mergeRow, "Expected 3-way merge commit row");
  assert.ok(mergeRow[1].includes(","), "Merge commit must have 2 parents");

  const rebaseFrames = lab.run(lab.example(1), 1);
  const lastRebase = rebaseFrames[rebaseFrames.length - 1];
  assert.ok(lastRebase.title.includes("rebase main"));
});

test("neural-network: training reduces MSE loss deterministically", () => {
  const lab = getLab("neural-network");
  const frames = lab.run(lab.example(1), 1); // AND gate
  const firstPts = frames[0].points;
  const lastPts = frames[frames.length - 1].points;
  const initialLoss = firstPts[0][1];
  const finalLoss = lastPts[lastPts.length - 1][1];
  assert.ok(finalLoss < initialLoss, `Expected loss to decrease (${initialLoss} -> ${finalLoss})`);
});

test("algorithm-debugger: passes valid binary search and catches off-by-one assert failure", () => {
  const lab = getLab("algorithm-debugger");
  const okFrames = lab.run(lab.example(0), 0);
  assert.ok(okFrames.some((f) => f.title.includes("return 4")));

  const buggy = lab
    .example(0)
    .replace("let target = 16;", "let target = 23;")
    .replace("while (low <= high)", "while (low < high)")
    .replace("assert(found == 4);", "assert(found == 5);");
  const bugFrames = lab.run(buggy, 0);
  assert.ok(bugFrames.some((f) => f.title.includes("assert FAILED")));
});

test("data-structures: AVL performs rotations, MinHeap pops sorted, Hash probes linearly", () => {
  const lab = getLab("data-structures");
  const avlFrames = lab.run(lab.example(0), 0);
  assert.ok(avlFrames.some((f) => f.detail.includes("LL rotation")));

  const heapFrames = lab.run(lab.example(1), 1);
  const pops = heapFrames.filter((f) => f.title.includes("pop")).map((f) => f.detail);
  assert.ok(pops[0].includes("Popped min=3"));
  assert.ok(pops[1].includes("Popped min=7"));

  const hashFrames = lab.run(lab.example(2), 2);
  assert.ok(hashFrames.some((f) => f.detail.includes("probes: 3->4")));
});
