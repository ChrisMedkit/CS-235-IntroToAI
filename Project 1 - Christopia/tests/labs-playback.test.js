import { test } from "node:test";
import assert from "node:assert/strict";
import { createPlayback } from "../apps/labs/playback.js";
import { handleLabMessage } from "../apps/labs/worker.js";

function createStubClock() {
  let nextId = 1;
  const timers = new Map();
  let now = 0;

  return {
    get now() {
      return now;
    },
    get pendingCount() {
      return timers.size;
    },
    get delays() {
      return [...timers.values()].map((t) => t.delay);
    },
    setTimeout(fn, delay) {
      const id = nextId++;
      timers.set(id, { id, fn, delay, runAt: now + delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    tick(ms) {
      const target = now + ms;
      while (true) {
        let earliest = null;
        for (const entry of timers.values()) {
          if (entry.runAt <= target && (!earliest || entry.runAt < earliest.runAt)) {
            earliest = entry;
          }
        }
        if (!earliest) break;
        timers.delete(earliest.id);
        now = earliest.runAt;
        earliest.fn();
      }
      now = target;
    },
  };
}

function createStubWorkerFactory() {
  const workers = [];
  function createWorker() {
    const worker = {
      posted: [],
      terminated: false,
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        this.posted.push(msg);
      },
      terminate() {
        this.terminated = true;
      },
      emitMessage(data) {
        this.onmessage?.({ data });
      },
      emitError(message) {
        this.onerror?.({ message });
      },
    };
    workers.push(worker);
    return worker;
  }
  return { createWorker, workers };
}

test("run computes via worker, displays requested frame paused, and updates getState", () => {
  const clock = createStubClock();
  const { createWorker, workers } = createStubWorkerFactory();
  const frames = [];
  const statuses = [];
  const errors = [];

  const controller = createPlayback({
    onFrame: (frame, index, total) => frames.push({ frame, index, total }),
    onStatus: (status) => statuses.push(status),
    onError: (msg) => errors.push(msg),
    createWorker,
    clock,
  });

  assert.equal(controller.getState(), null);

  controller.run({
    category: "math",
    labId: "bisection",
    input: { a: 0, b: 2 },
    seed: 42,
    index: 1,
  });

  assert.deepEqual(statuses, ["computing"]);
  assert.equal(workers.length, 1);
  assert.equal(workers[0].posted.length, 1);
  assert.equal(workers[0].posted[0].category, "math");
  assert.equal(workers[0].posted[0].labId, "bisection");
  assert.deepEqual(workers[0].posted[0].input, { a: 0, b: 2 });
  assert.equal(workers[0].posted[0].seed, 42);

  workers[0].emitMessage({
    requestId: workers[0].posted[0].requestId,
    frames: ["f0", "f1", "f2"],
  });

  assert.equal(workers[0].terminated, true);
  assert.deepEqual(frames, [{ frame: "f1", index: 1, total: 3 }]);
  assert.deepEqual(statuses, ["computing", "paused"]);
  assert.deepEqual(errors, []);
  assert.deepEqual(controller.getState(), {
    category: "math",
    labId: "bisection",
    input: { a: 0, b: 2 },
    seed: 42,
    index: 1,
  });

  // Out-of-bounds index clamps to last frame
  controller.run({ category: "cs", labId: "sort", input: [3, 1], seed: 7, index: 99 });
  workers[1].emitMessage({
    requestId: workers[1].posted[0].requestId,
    frames: ["a", "b"],
  });
  assert.deepEqual(frames[1], { frame: "b", index: 1, total: 2 });
  assert.equal(controller.getState().index, 1);
});

test("play, pause, step, rewind, and setSpeed drive deterministic playback", () => {
  const clock = createStubClock();
  const { createWorker, workers } = createStubWorkerFactory();
  const frames = [];
  const statuses = [];

  const controller = createPlayback({
    onFrame: (frame, index, total) => frames.push({ frame, index, total }),
    onStatus: (status) => statuses.push(status),
    createWorker,
    clock,
    baseIntervalMs: 100,
  });

  controller.run({ category: "cs", labId: "bfs", input: null, seed: 1 });
  workers[0].emitMessage({
    requestId: workers[0].posted[0].requestId,
    frames: ["f0", "f1", "f2", "f3"],
  });

  controller.play();
  assert.equal(statuses.at(-1), "playing");
  assert.equal(clock.pendingCount, 1);
  assert.deepEqual(clock.delays, [100]);

  // Speed 2x -> 50ms interval, reschedules active timer
  controller.setSpeed(2);
  assert.equal(clock.pendingCount, 1);
  assert.deepEqual(clock.delays, [50]);

  clock.tick(50);
  assert.deepEqual(frames.at(-1), { frame: "f1", index: 1, total: 4 });
  assert.equal(statuses.at(-1), "playing");

  controller.pause();
  assert.equal(statuses.at(-1), "paused");
  assert.equal(clock.pendingCount, 0);

  clock.tick(500);
  assert.equal(controller.getState().index, 1);

  controller.step();
  assert.deepEqual(frames.at(-1), { frame: "f2", index: 2, total: 4 });
  assert.equal(statuses.at(-1), "paused");

  controller.step();
  assert.deepEqual(frames.at(-1), { frame: "f3", index: 3, total: 4 });
  assert.equal(statuses.at(-1), "ended");

  // play() from ended replays from index 0
  controller.play();
  assert.deepEqual(frames.at(-1), { frame: "f0", index: 0, total: 4 });
  assert.equal(statuses.at(-1), "playing");

  clock.tick(150); // 3 ticks at 50ms -> f1, f2, f3 -> ended
  assert.deepEqual(frames.at(-1), { frame: "f3", index: 3, total: 4 });
  assert.equal(statuses.at(-1), "ended");
  assert.equal(clock.pendingCount, 0);

  controller.rewind();
  assert.deepEqual(frames.at(-1), { frame: "f0", index: 0, total: 4 });
  assert.equal(statuses.at(-1), "paused");
  assert.equal(controller.getState().index, 0);

  assert.throws(() => controller.setSpeed(0), RangeError);
  assert.throws(() => controller.setSpeed(-2), RangeError);
  assert.throws(() => controller.setSpeed(Number.NaN), RangeError);
});

test("stop terminates active worker immediately, clears timers, and ignores stale results", () => {
  const clock = createStubClock();
  const { createWorker, workers } = createStubWorkerFactory();
  const frames = [];
  const statuses = [];
  const errors = [];

  const controller = createPlayback({
    onFrame: (frame, index, total) => frames.push({ frame, index, total }),
    onStatus: (status) => statuses.push(status),
    onError: (msg) => errors.push(msg),
    createWorker,
    clock,
    baseIntervalMs: 100,
  });

  // Stop while computing
  controller.run({ category: "math", labId: "newton", input: 5, seed: 9 });
  const w0 = workers[0];
  assert.equal(w0.terminated, false);

  controller.stop();
  assert.equal(w0.terminated, true);
  assert.deepEqual(statuses, ["computing", "stopped"]);
  assert.equal(controller.getState(), null);

  // Stale result and stale error from terminated worker are ignored
  w0.emitMessage({ requestId: w0.posted[0].requestId, frames: ["stale"] });
  w0.emitError("stale error");
  assert.deepEqual(frames, []);
  assert.deepEqual(errors, []);
  assert.deepEqual(statuses, ["computing", "stopped"]);

  // Stop while playing clears timers
  controller.run({ category: "math", labId: "newton", input: 5, seed: 10 });
  const w1 = workers[1];
  w1.emitMessage({ requestId: w1.posted[0].requestId, frames: ["a", "b", "c"] });
  controller.play();
  assert.equal(clock.pendingCount, 1);

  controller.stop();
  assert.equal(clock.pendingCount, 0);
  assert.equal(controller.getState(), null);
  assert.equal(statuses.at(-1), "stopped");

  clock.tick(1000);
  assert.equal(frames.length, 1);
});

test("overlapping run terminates previous worker and ignores stale results", () => {
  const clock = createStubClock();
  const { createWorker, workers } = createStubWorkerFactory();
  const frames = [];
  const statuses = [];

  const controller = createPlayback({
    onFrame: (frame, index, total) => frames.push({ frame, index, total }),
    onStatus: (status) => statuses.push(status),
    createWorker,
    clock,
  });

  controller.run({ category: "cs", labId: "a", input: 1, seed: 1 });
  const w0 = workers[0];

  controller.run({ category: "cs", labId: "b", input: 2, seed: 2 });
  const w1 = workers[1];

  assert.equal(w0.terminated, true);
  assert.equal(w1.terminated, false);

  // Stale completion from w0 must be ignored
  w0.emitMessage({ requestId: w0.posted[0].requestId, frames: ["old"] });
  assert.deepEqual(frames, []);
  assert.equal(controller.getState(), null);

  // Completion from w1 succeeds
  w1.emitMessage({ requestId: w1.posted[0].requestId, frames: ["new0", "new1"] });
  assert.deepEqual(frames, [{ frame: "new0", index: 0, total: 2 }]);
  assert.equal(controller.getState().labId, "b");
  assert.equal(statuses.at(-1), "paused");
});

test("worker error, empty frames, invalid args, and destroy are handled cleanly", () => {
  const clock = createStubClock();
  const { createWorker, workers } = createStubWorkerFactory();
  const frames = [];
  const statuses = [];
  const errors = [];

  const controller = createPlayback({
    onFrame: (frame, index, total) => frames.push({ frame, index, total }),
    onStatus: (status) => statuses.push(status),
    onError: (msg) => errors.push(msg),
    createWorker,
    clock,
  });

  controller.run({ category: "invalid", labId: "x" });
  assert.equal(errors.length, 1);
  assert.equal(statuses.at(-1), "stopped");
  assert.equal(workers.length, 0);

  controller.run({ category: "math", labId: "x" });
  workers[0].emitMessage({ requestId: workers[0].posted[0].requestId, error: "boom" });
  assert.equal(errors.at(-1), "boom");
  assert.equal(statuses.at(-1), "stopped");
  assert.equal(controller.getState(), null);

  controller.run({ category: "math", labId: "empty" });
  workers[1].emitMessage({ requestId: workers[1].posted[0].requestId, frames: [] });
  assert.match(errors.at(-1), /any frames/i);
  assert.equal(statuses.at(-1), "stopped");

  controller.run({ category: "cs", labId: "ok" });
  const w2 = workers[2];
  controller.destroy();
  assert.equal(w2.terminated, true);
  assert.equal(controller.getState(), null);

  const countBefore = frames.length + statuses.length + errors.length;
  w2.emitMessage({ requestId: w2.posted[0].requestId, frames: ["ignored"] });
  controller.run({ category: "cs", labId: "ok" });
  controller.play();
  controller.stop();
  assert.equal(frames.length + statuses.length + errors.length, countBefore);
});

test("worker handleLabMessage dispatches math/cs labs and reports errors", async () => {
  const posted = [];
  const loadLabs = async (category) => {
    if (category === "math") {
      return [{ id: "poly", run: (input, seed) => [`${input}:${seed}`] }];
    }
    if (category === "cs") {
      return [
        { id: "graph", run: async (input, seed) => [input, seed] },
        { id: "bad-return", run: () => "not-an-array" },
        {
          id: "throws",
          run: () => {
            throw new Error("lab exploded");
          },
        },
      ];
    }
    throw new Error(`Unknown lab category: ${category}`);
  };

  await handleLabMessage(
    { requestId: 1, category: "math", labId: "poly", input: "x^2", seed: 7 },
    { postMessage: (m) => posted.push(m), loadLabs },
  );
  assert.deepEqual(posted.at(-1), { requestId: 1, frames: ["x^2:7"] });

  await handleLabMessage(
    { requestId: 2, category: "cs", labId: "graph", input: "g", seed: 3 },
    { postMessage: (m) => posted.push(m), loadLabs },
  );
  assert.deepEqual(posted.at(-1), { requestId: 2, frames: ["g", 3] });

  await handleLabMessage(
    { requestId: 3, category: "cs", labId: "missing", input: null, seed: 0 },
    { postMessage: (m) => posted.push(m), loadLabs },
  );
  assert.equal(posted.at(-1).requestId, 3);
  assert.match(posted.at(-1).error, /not found/i);

  await handleLabMessage(
    { requestId: 4, category: "cs", labId: "bad-return", input: null, seed: 0 },
    { postMessage: (m) => posted.push(m), loadLabs },
  );
  assert.equal(posted.at(-1).requestId, 4);
  assert.match(posted.at(-1).error, /array/i);

  await handleLabMessage(
    { requestId: 5, category: "cs", labId: "throws", input: null, seed: 0 },
    { postMessage: (m) => posted.push(m), loadLabs },
  );
  assert.deepEqual(posted.at(-1), { requestId: 5, error: "lab exploded" });
});

test("all worker routes match the synchronous catalogs and reject unknown engines", async () => {
  for (const category of ["math", "cs"]) {
    const { labs } = await import(`../apps/labs/${category}.js`);
    const catalog = await import(`../apps/labs/${category}-catalog.js`);
    assert.deepEqual(catalog.labs.map(lab => lab.id), labs.map(lab => lab.id));
    for (const lab of labs) {
      const input = lab.example(42);
      let reply;
      await handleLabMessage({ category, labId: lab.id, input, seed: 42, requestId: lab.id },
        { postMessage: result => { reply = result; } });
      assert.equal(reply.error, undefined, lab.id);
      assert.deepEqual(reply.frames, lab.run(input, 42), lab.id);
    }
  }
  for (const [category, labId] of [["constructor", "math"], ["cs", "toString"], ["math", "../worker"]]) {
    let reply;
    await handleLabMessage({ category, labId }, { postMessage: result => { reply = result; } });
    assert.match(reply.error, /unknown lab category|not found/i);
  }
});
