import { test } from "node:test";
import assert from "node:assert/strict";
import * as orbit from "../apps/arcade/orbit.js";
import * as life from "../apps/arcade/life.js";

// ============================================================================
// ORBIT ENGINE TESTS
// ============================================================================

test("orbit: create, mutate-in-place step, and validate contract", () => {
  const s = orbit.create(42);
  assert.equal(orbit.validate(s), true);
  assert.equal(s.seed, 42);
  assert.ok(s.bodies.length >= 2);

  const ref = orbit.step(s, { type: "tick", dt: 0.1 });
  assert.equal(ref, s, "step must mutate and return the same state reference");
  assert.equal(orbit.validate(s), true);
  assert.equal(s.tickCount, 1);
  assert.ok(Math.abs(s.time - 0.1) < 1e-12);
});

test("orbit: validate rejects malformed states safely", () => {
  assert.equal(orbit.validate(null), false);
  assert.equal(orbit.validate(undefined), false);
  assert.equal(orbit.validate("bad"), false);
  assert.equal(orbit.validate([]), false);

  const badMass = orbit.create(1);
  badMass.bodies[0].mass = -5;
  assert.equal(orbit.validate(badMass), false);

  const badNan = orbit.create(1);
  badNan.bodies[0].x = Number.NaN;
  assert.equal(orbit.validate(badNan), false);

  const dupId = orbit.create(1);
  dupId.bodies[1].id = dupId.bodies[0].id;
  assert.equal(orbit.validate(dupId), false);

  const badBounds = orbit.create(1);
  badBounds.bounds.minX = 500;
  badBounds.bounds.maxX = 100;
  assert.equal(orbit.validate(badBounds), false);
});

test("orbit: circular orbit stability and bounded energy over multiple periods", () => {
  const s = orbit.create(1);
  orbit.step(s, { type: "clear" });
  orbit.step(s, { type: "setConfig", softening: 0, maxSubStep: 0.01, maxTrailLength: 50 });

  const M = 1000;
  const r0 = 100;
  const v0 = Math.sqrt((s.G * M) / r0); // sqrt(10)
  const period = (2 * Math.PI * r0) / v0; // ~198.69

  orbit.step(s, { type: "addBody", body: { name: "Star", x: 0, y: 0, vx: 0, vy: 0, mass: M, radius: 10, fixed: true } });
  orbit.step(s, { type: "addBody", body: { name: "Planet", x: r0, y: 0, vx: 0, vy: v0, mass: 1, radius: 3 } });

  const e0 = s.energy.total;
  let minE = e0;
  let maxE = e0;

  // Step for 3 full orbital periods
  const dt = 0.5;
  const steps = Math.round((3 * period) / dt);
  for (let i = 0; i < steps; i++) {
    orbit.step(s, { type: "tick", dt });
    minE = Math.min(minE, s.energy.total);
    maxE = Math.max(maxE, s.energy.total);
  }

  const planet = s.bodies[1];
  const rFinal = Math.hypot(planet.x, planet.y);
  const relRadiusErr = Math.abs(rFinal - r0) / r0;
  const relEnergySpread = (maxE - minE) / Math.abs(e0);

  assert.ok(relRadiusErr < 1e-3, `Expected circular radius drift < 0.1%, got ${relRadiusErr}`);
  assert.ok(relEnergySpread < 1e-4, `Expected bounded energy spread < 0.01%, got ${relEnergySpread}`);
  assert.equal(planet.trail.length, 50);
});

test("orbit: binary and figure-8 presets maintain bounded energy", () => {
  for (const presetName of ["binary", "figure8"]) {
    const s = orbit.create(7);
    orbit.step(s, { type: "preset", name: presetName });
    orbit.step(s, { type: "setConfig", maxSubStep: 0.005 });

    const e0 = s.energy.total;
    assert.ok(e0 < 0, `${presetName} should be gravitationally bound (E < 0)`);

    for (let i = 0; i < 200; i++) {
      orbit.step(s, { type: "tick", dt: 0.1 });
    }
    const relErr = Math.abs(s.energy.total - e0) / Math.abs(e0);
    assert.ok(relErr < 1e-3, `${presetName} energy drift too high: ${relErr}`);
  }
});

test("orbit: collision merging conserves mass and momentum", () => {
  const s = orbit.create(1);
  orbit.step(s, { type: "preset", name: "collision" });
  assert.equal(s.bodies.length, 2);

  const totalMassBefore = s.bodies.reduce((acc, b) => acc + b.mass, 0);
  const pxBefore = s.bodies.reduce((acc, b) => acc + b.mass * b.vx, 0);
  const pyBefore = s.bodies.reduce((acc, b) => acc + b.mass * b.vy, 0);

  for (let i = 0; i < 200 && s.bodies.length > 1; i++) {
    orbit.step(s, { type: "tick", dt: 0.5 });
  }

  assert.equal(s.bodies.length, 1);
  assert.equal(s.stats.merges, 1);
  assert.ok(Math.abs(s.bodies[0].mass - totalMassBefore) < 1e-9);
  assert.ok(Math.abs(s.bodies[0].mass * s.bodies[0].vx - pxBefore) < 1e-9);
  assert.ok(Math.abs(s.bodies[0].mass * s.bodies[0].vy - pyBefore) < 1e-9);
});

test("orbit: editable add, remove, update, launch, clearTrails, and boundary modes", () => {
  const s = orbit.create(1);
  orbit.step(s, { type: "clear" });
  assert.equal(s.bodies.length, 0);

  orbit.step(s, { type: "addBody", body: { x: 495, y: 0, vx: 20, vy: 0, mass: 2, radius: 5 } });
  assert.equal(s.bodies.length, 1);
  const id = s.bodies[0].id;

  // Bounce boundary keeps body inside bounds and reverses vx
  orbit.step(s, { type: "tick", dt: 1 });
  assert.ok(s.bodies[0].x <= s.bounds.maxX - s.bodies[0].radius + 1e-9);
  assert.ok(s.bodies[0].vx < 0);

  // Update body & clear trails
  orbit.step(s, { type: "updateBody", id, patch: { vx: 0, vy: 5, name: "Edited" } });
  assert.equal(s.bodies[0].name, "Edited");
  orbit.step(s, { type: "clearTrails" });
  assert.equal(s.bodies[0].trail.length, 0);

  // Slingshot launch
  orbit.step(s, { type: "launch", fromX: 0, fromY: 0, toX: -40, toY: 20, speedScale: 0.1, mass: 3 });
  assert.equal(s.bodies.length, 2);
  assert.ok(Math.abs(s.bodies[1].vx - 4) < 1e-9);
  assert.ok(Math.abs(s.bodies[1].vy - (-2)) < 1e-9);

  // Remove body
  orbit.step(s, { type: "removeBody", id });
  assert.equal(s.bodies.length, 1);

  // Remove boundary mode
  orbit.step(s, { type: "setConfig", boundaryMode: "remove" });
  orbit.step(s, { type: "updateBody", id: s.bodies[0].id, patch: { x: 499, vx: 100 } });
  orbit.step(s, { type: "tick", dt: 0.5 });
  assert.equal(s.bodies.length, 0);
  assert.equal(s.stats.escaped, 1);
});

test("orbit: deterministic JSON save/load and replay", () => {
  const actions = [
    { type: "tick", dt: 0.25 },
    { type: "launch", x: -50, y: 80, vx: 1.2, vy: -0.4, mass: 1.5 },
    { type: "tick", dt: 0.5 },
    { type: "tick", dt: 0.5 },
  ];

  const a = orbit.create(99);
  const b = orbit.create(99);
  assert.deepEqual(a, b);

  orbit.step(a, actions[0]);
  orbit.step(a, actions[1]);
  const saved = JSON.parse(JSON.stringify(a));
  assert.equal(orbit.validate(saved), true);

  orbit.step(a, actions[2]);
  orbit.step(a, actions[3]);

  orbit.step(saved, actions[2]);
  orbit.step(saved, actions[3]);

  assert.deepEqual(saved, a);
});

// ============================================================================
// ARTIFICIAL LIFE ENGINE TESTS
// ============================================================================

test("life: create, mutate-in-place step, and validate contract", () => {
  const s = life.create(123);
  assert.equal(life.validate(s), true);
  assert.equal(s.seed, 123);
  assert.ok(s.population > 0);

  const ref = life.step(s, { type: "tick", dt: 1 });
  assert.equal(ref, s, "step must mutate and return the same state reference");
  assert.equal(life.validate(s), true);
  assert.equal(s.generation, 1);
});

test("life: validate rejects malformed states safely", () => {
  assert.equal(life.validate(null), false);
  assert.equal(life.validate({}), false);

  const badPop = life.create(1);
  badPop.population += 1;
  assert.equal(life.validate(badPop), false);

  const badCell = life.create(1);
  badCell.cells[0] = 2;
  assert.equal(life.validate(badCell), false);

  const badLen = life.create(1);
  badLen.cells.pop();
  assert.equal(life.validate(badLen), false);
});

test("life: known cellular patterns (block, blinker, beacon, glider, gosperGun)", () => {
  // 1. Block (still life)
  const s = life.create(1);
  life.step(s, { type: "clear" });
  life.step(s, { type: "placePattern", pattern: "block", x: 5, y: 5 });
  const blockCells = s.cells.slice();
  life.step(s, { type: "tick", steps: 5 });
  assert.deepEqual(s.cells, blockCells);
  assert.equal(s.population, 4);

  // 2. Blinker (period-2 oscillator)
  life.step(s, { type: "clear" });
  life.step(s, { type: "placePattern", pattern: "blinker", x: 10, y: 10 });
  const blinker0 = s.cells.slice();
  life.step(s, { type: "tick" });
  assert.notDeepEqual(s.cells, blinker0);
  assert.equal(s.cells[9 * s.width + 11], 1);
  assert.equal(s.cells[10 * s.width + 11], 1);
  assert.equal(s.cells[11 * s.width + 11], 1);
  life.step(s, { type: "tick" });
  assert.deepEqual(s.cells, blinker0);

  // 3. Beacon (period-2 oscillator)
  life.step(s, { type: "clear" });
  life.step(s, { type: "placePattern", pattern: "beacon", x: 10, y: 10 });
  const beacon0 = s.cells.slice();
  life.step(s, { type: "tick" });
  assert.notDeepEqual(s.cells, beacon0);
  life.step(s, { type: "tick" });
  assert.deepEqual(s.cells, beacon0);

  // 4. Glider (moves +1,+1 every 4 generations)
  life.step(s, { type: "clear" });
  life.step(s, { type: "placePattern", pattern: "glider", x: 4, y: 4 });
  assert.equal(s.population, 5);
  life.step(s, { type: "tick", steps: 4 });
  assert.equal(s.population, 5);
  const expectedMoved = life.create(1);
  life.step(expectedMoved, { type: "clear" });
  life.step(expectedMoved, { type: "placePattern", pattern: "glider", x: 5, y: 5 });
  assert.deepEqual(s.cells, expectedMoved.cells);

  // 5. Gosper glider gun emits gliders and grows population
  life.step(s, { type: "preset", name: "gliderGun" });
  const initialPop = s.population;
  life.step(s, { type: "tick", steps: 60 });
  assert.ok(s.population > initialPop, `Expected gun to emit gliders: ${s.population} > ${initialPop}`);
});

test("life: toggle, setCell, clear, resize, dt accumulation, and deterministic JSON replay", () => {
  const s = life.create(77);
  life.step(s, { type: "clear" });
  assert.equal(s.population, 0);
  assert.equal(s.generation, 0);

  life.step(s, { type: "toggle", x: 2, y: 3 });
  assert.equal(s.cells[3 * s.width + 2], 1);
  assert.equal(s.population, 1);

  life.step(s, { type: "toggle", x: 2, y: 3 });
  assert.equal(s.cells[3 * s.width + 2], 0);
  assert.equal(s.population, 0);

  life.step(s, { type: "setCell", x: 1, y: 1, alive: true });
  assert.equal(s.population, 1);

  // Time-accumulated ticking when stepInterval > 0
  life.step(s, { type: "setConfig", stepInterval: 0.2 });
  life.step(s, { type: "tick", dt: 0.1 });
  assert.equal(s.generation, 0);
  life.step(s, { type: "tick", dt: 0.15 });
  assert.equal(s.generation, 1);

  // Resize preserves overlapping cells
  life.step(s, { type: "clear" });
  life.step(s, { type: "setCell", x: 3, y: 4, alive: 1 });
  life.step(s, { type: "resize", width: 16, height: 12 });
  assert.equal(s.width, 16);
  assert.equal(s.height, 12);
  assert.equal(s.cells[4 * 16 + 3], 1);
  assert.equal(life.validate(s), true);

  // Deterministic JSON save/load & replay
  const a = life.create(555);
  const b = life.create(555);
  assert.deepEqual(a, b);

  life.step(a, { type: "tick", steps: 3 });
  const saved = JSON.parse(JSON.stringify(a));
  assert.equal(life.validate(saved), true);

  life.step(a, { type: "placePattern", pattern: "glider", x: 8, y: 8, rotate: 90 });
  life.step(a, { type: "tick", steps: 4 });

  life.step(saved, { type: "placePattern", pattern: "glider", x: 8, y: 8, rotate: 90 });
  life.step(saved, { type: "tick", steps: 4 });

  assert.deepEqual(saved, a);
});
