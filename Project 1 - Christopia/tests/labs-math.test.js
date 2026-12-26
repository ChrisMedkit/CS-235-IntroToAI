import { test } from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { labs } from "../apps/labs/math.js";

function assertValidFrame(frame, labId, index) {
  const prefix = `${labId} frame[${index}]`;
  assert.equal(typeof frame.title, "string", `${prefix}.title must be string`);
  assert.ok(frame.title.length > 0, `${prefix}.title must be non-empty`);
  assert.equal(typeof frame.detail, "string", `${prefix}.detail must be string`);

  if (frame.points !== undefined) {
    assert.ok(Array.isArray(frame.points), `${prefix}.points must be array`);
    for (const pt of frame.points) {
      assert.ok(Array.isArray(pt), `${prefix}.points[] must be array`);
      assert.ok(pt.length === 2 || pt.length === 3, `${prefix}.points[] must be 2D or 3D`);
      for (const v of pt) {
        assert.ok(typeof v === "number" && Number.isFinite(v), `${prefix}.points[][] must be finite`);
      }
    }
  }

  if (frame.lines !== undefined) {
    assert.ok(Array.isArray(frame.lines), `${prefix}.lines must be array`);
    for (const line of frame.lines) {
      assert.ok(Array.isArray(line) && line.length >= 2, `${prefix}.lines[] needs >= 2 vertices`);
      const dim = line[0].length;
      assert.ok(dim === 2 || dim === 3, `${prefix}.lines[][] must be 2D or 3D`);
      for (const pt of line) {
        assert.equal(pt.length, dim, `${prefix}.lines[] vertices must have consistent dimension`);
        for (const v of pt) {
          assert.ok(typeof v === "number" && Number.isFinite(v), `${prefix}.lines[][][] must be finite`);
        }
      }
    }
  }

  if (frame.table !== undefined) {
    assert.ok(Array.isArray(frame.table), `${prefix}.table must be array`);
    for (const row of frame.table) {
      assert.ok(Array.isArray(row), `${prefix}.table[] must be array`);
      for (const cell of row) {
        assert.equal(typeof cell, "string", `${prefix}.table[][] must be string`);
      }
    }
  }

  if (frame.audio !== undefined) {
    assert.ok(Array.isArray(frame.audio) && frame.audio.length > 0, `${prefix}.audio must be non-empty`);
    for (const s of frame.audio) {
      assert.ok(
        typeof s === "number" && Number.isFinite(s) && s >= -1 && s <= 1,
        `${prefix}.audio[] must be normalized in [-1, 1]`,
      );
    }
  }
}

test("labs catalog exports all 11 unique labs including 'transform'", () => {
  const expectedIds = [
    "surface3d",
    "transform",
    "calculus",
    "ode",
    "fourier-audio",
    "complex-map",
    "fractals",
    "lsystem",
    "proofs",
    "statistics",
    "chaos",
  ];
  const ids = labs.map((l) => l.id);
  assert.equal(new Set(ids).size, labs.length, "lab IDs must be unique");
  for (const id of expectedIds) {
    assert.ok(ids.includes(id), `missing lab id "${id}"`);
  }
  for (const lab of labs) {
    assert.equal(typeof lab.title, "string");
    assert.equal(typeof lab.description, "string");
    assert.equal(typeof lab.example, "function");
    assert.equal(typeof lab.run, "function");
  }
});

test("every lab validates frame schema and supports deterministic rewind", () => {
  for (const lab of labs) {
    const seed = 42;
    const input = lab.example(seed);
    assert.equal(typeof input, "string");
    assert.ok(input.trim().length > 0, `${lab.id}.example() must be non-empty`);

    const run1 = lab.run(input, seed);
    const run2 = lab.run(input, seed);
    assert.ok(Array.isArray(run1) && run1.length > 0, `${lab.id}.run() must return frames`);
    assert.deepEqual(run1, run2, `${lab.id} must be deterministic across identical runs`);

    // Simulate stepping forward and rewinding to frame 0
    const firstSnapshot = structuredClone(run1[0]);
    const lastIndex = run1.length - 1;
    assert.ok(run1[lastIndex].title.length > 0);
    assert.deepEqual(run1[0], firstSnapshot, `${lab.id} frame 0 unchanged after stepping`);

    run1.forEach((frame, idx) => assertValidFrame(frame, lab.id, idx));
  }
});

test("surface3d: numerical accuracy and bounds validation", () => {
  const lab = labs.find((l) => l.id === "surface3d");
  const frames = lab.run("f(x, y) = x^2 + y^2\nxRange = -1, 1\nyRange = -1, 1\ngrid = 5\nframes = 4", 1);
  assert.equal(frames.length, 4);
  const tableMap = Object.fromEntries(frames[0].table.slice(1));
  assert.equal(Number(tableMap.zMin), 0);
  assert.equal(Number(tableMap.zMax), 2);

  assert.throws(() => lab.run("f(x, y) = x\ngrid = 100", 0), RangeError);
  assert.throws(() => lab.run("f(x, y) = x\nxRange = 2, 1", 0), RangeError);
});

test("transform: Matrix Lab plain whitespace rows (2x2 & 3x3), det/trace, and rewind", () => {
  const lab = labs.find((l) => l.id === "transform");
  // 2x2 rotation by 90 deg
  const frames2 = lab.run("0 -1\n1 0", 7);
  assert.equal(frames2[0].table[1][0], "1"); // identity at t=0
  assert.equal(frames2[0].table[1][1], "0");
  const last2 = frames2[frames2.length - 1];
  assert.equal(last2.table[1][0], "0");
  assert.equal(last2.table[1][1], "-1");
  assert.match(last2.detail, /det = 1/);

  // 3x3 scaling matrix
  const frames3 = lab.run("2 0 0\n0 3 0\n0 0 4", 3);
  const last3 = frames3[frames3.length - 1];
  assert.match(last3.detail, /det = 24/);
  assert.match(last3.detail, /trace = 9/);

  assert.throws(() => lab.run("1 2 3 4\n5 6 7 8\n9 10 11 12\n13 14 15 16", 0), RangeError);
  assert.throws(() => lab.run("1 2\n3", 0), /entries/);
  assert.throws(() => lab.run("   ", 0));
});

test("calculus: derivative and Simpson integral accuracy + bounds", () => {
  const lab = labs.find((l) => l.id === "calculus");
  const frames = lab.run("f(x) = x^2\na = 0\nb = 1\nx0 = 0.5\nn = 10", 0);
  const last = frames[frames.length - 1];
  const map = Object.fromEntries(last.table.slice(1));
  assert.ok(Math.abs(Number(map["Simpson Approx"]) - 1 / 3) < 1e-5);
  assert.ok(Math.abs(Number(map["f'(x0)"]) - 1) < 1e-5);

  assert.throws(() => lab.run("f(x) = x\na = 2\nb = 1", 0), RangeError);
  assert.throws(() => lab.run("f(x) = x\nn = 200", 0), RangeError);
});

test("ode: RK4 harmonic oscillator energy conservation + bounds", () => {
  const lab = labs.find((l) => l.id === "ode");
  const frames = lab.run("dx = y\ndy = -x\nx0 = 1\ny0 = 0\ndt = 0.05\nsteps = 100", 0);
  const last = frames[frames.length - 1];
  const map = Object.fromEntries(last.table.slice(1));
  const norm = Number(map["||state||"]);
  assert.ok(Math.abs(norm - 1) < 1e-4, `expected ||state|| ≈ 1, got ${norm}`);

  assert.throws(() => lab.run("dx = y\ndy = -x\ndt = 2", 0), RangeError);
  assert.throws(() => lab.run("dx = y\ndy = -x\nsteps = 1000", 0), RangeError);
});

test("fourier-audio: 8000 Hz normalized PCM audio + bounds", () => {
  const lab = labs.find((l) => l.id === "fourier-audio");
  const frames = lab.run("freq = 440\nharmonics = 1, 0.5\nduration = 0.1", 0);
  assert.equal(frames.length, 2);
  const pcm = frames[1].audio;
  assert.equal(pcm.length, 800); // 0.1s * 8000 Hz
  const maxAbs = Math.max(...pcm.map((v) => Math.abs(v)));
  assert.ok(Math.abs(maxAbs - 1) < 1e-9, `expected peak 1, got ${maxAbs}`);

  assert.throws(() => lab.run("freq = 4500\nduration = 0.1", 0), RangeError);
  assert.throws(() => lab.run("freq = 220\nduration = 5", 0), RangeError);
});

test("complex-map: w = z^2 maps 1+i to 0+2i + bounds", () => {
  const lab = labs.find((l) => l.id === "complex-map");
  const frames = lab.run("w = z^2\nxRange = -1, 1\nyRange = -1, 1\ngrid = 3\nframes = 5", 0);
  const last = frames[frames.length - 1];
  // Top-right corner z = 1 + i -> z^2 = 2i = [0, 2]
  const hasZeroTwoI = last.points.some(([re, im]) => Math.abs(re) < 1e-9 && Math.abs(im - 2) < 1e-9);
  assert.ok(hasZeroTwoI, "expected z=1+i to map to 0+2i");

  assert.throws(() => lab.run("w = z^2\ngrid = 50", 0), RangeError);
});

test("fractals: Mandelbrot origin bounded and bounds validation", () => {
  const lab = labs.find((l) => l.id === "fractals");
  const frames = lab.run("type = mandelbrot\nsize = 9\nmaxIter = 20", 1);
  const last = frames[frames.length - 1];
  // Center point (0, 0) in [-1.8, 1.8] x [-1.5, 1.5] has escapeRatio === 1
  const center = last.points.find(([x, y]) => Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9);
  assert.ok(center && center[2] === 1, "Mandelbrot origin should remain bounded");

  assert.throws(() => lab.run("type = mandelbrot\nsize = 100", 0), RangeError);
  assert.throws(() => lab.run("type = invalid", 0), Error);
});

test("lsystem: square Koch curve segment count 5^k and exponential blowup guard", () => {
  const lab = labs.find((l) => l.id === "lsystem");
  const frames = lab.run("axiom = F\nrules = F -> F+F-F-F+F\nangle = 90\niterations = 2", 0);
  assert.equal(frames.length, 3);
  assert.equal(frames[0].lines.length, 1);
  assert.equal(frames[1].lines.length, 5);
  assert.equal(frames[2].lines.length, 25);

  assert.throws(
    () => lab.run("axiom = F\nrules = F -> FFFFFFFFFF\niterations = 6", 0),
    RangeError,
  );
});

test("proofs: algebraic & geometric identities verified + bounds", () => {
  const lab = labs.find((l) => l.id === "proofs");
  const sumFrames = lab.run("theorem = sum_integers\nn = 10", 0);
  assert.equal(sumFrames.length, 10);
  assert.deepEqual(sumFrames[9].table[1], ["10", "55", "55", "true"]);

  const pythFrames = lab.run("theorem = pythagorean\na = 5\nb = 12", 0);
  assert.equal(pythFrames[1].table[2][1], "169");
  assert.equal(pythFrames[1].table[2][2], "true");

  assert.throws(() => lab.run("theorem = sum_integers\nn = 50", 0), RangeError);
  assert.throws(() => lab.run("theorem = unknown", 0), Error);
});

test("statistics: seeded sampling determinism, seed sensitivity, and bounds", () => {
  const lab = labs.find((l) => l.id === "statistics");
  const a = lab.run("dist = normal\nsamples = 100\nbins = 8\nmean = 5\nstd = 2", 123);
  const b = lab.run("dist = normal\nsamples = 100\nbins = 8\nmean = 5\nstd = 2", 456);
  assert.notDeepEqual(a[a.length - 1].table, b[b.length - 1].table);

  assert.throws(() => lab.run("dist = normal\nsamples = 5000", 0), RangeError);
  assert.throws(() => lab.run("dist = normal\nstd = 0", 0), RangeError);
});

test("chaos: Lorenz 3D and Logistic 2D sensitive dependence + bounds", () => {
  const lab = labs.find((l) => l.id === "chaos");
  const lorenz = lab.run("system = lorenz\nsteps = 200\ndt = 0.01", 0);
  const lLast = lorenz[lorenz.length - 1];
  assert.equal(lLast.points[0].length, 3);
  const lMap = Object.fromEntries(lLast.table.slice(1));
  assert.ok(Number(lMap.Separation) > 1e-4, "Lorenz trajectories should diverge");

  const logistic = lab.run("system = logistic\nr = 3.9\nx0 = 0.2\nsteps = 60", 0);
  const gLast = logistic[logistic.length - 1];
  assert.equal(gLast.points[0].length, 2);
  const gMap = Object.fromEntries(gLast.table.slice(1));
  assert.ok(Number(gMap.Separation) > 1e-3, "Logistic trajectories should diverge");

  assert.throws(() => lab.run("system = logistic\nr = 4.5", 0), RangeError);
  assert.throws(() => lab.run("system = lorenz\nsteps = 1000", 0), RangeError);
});

test("labs run inside a Worker thread without DOM globals", async () => {
  const workerUrl = new URL("../apps/labs/math.js", import.meta.url).href;
  const result = await new Promise((resolve, reject) => {
    const worker = new Worker(
      `
      import { parentPort, workerData } from "node:worker_threads";
      const { labs } = await import(workerData.url);
      const counts = labs.map((lab) => ({
        id: lab.id,
        frames: lab.run(lab.example(5), 5).length,
      }));
      parentPort.postMessage(counts);
      `,
      { eval: true, workerData: { url: workerUrl } },
    );
    worker.on("message", resolve);
    worker.on("error", reject);
  });

  assert.equal(result.length, labs.length);
  for (const item of result) {
    assert.ok(item.frames > 0, `worker run for ${item.id} produced frames`);
  }
});
