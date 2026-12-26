// Tests for apps/arcade/secrets.js. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { create, step, validate } from "../apps/arcade/secrets.js";

/**
 * Solves a 5x5 lights-out grid over GF(2) to find a list of (x, y) cells to toggle
 * so that every cell becomes 1.
 */
function solveConstellation(grid) {
  const h = grid.length;
  const w = grid[0].length;
  const n = w * h;

  // Build augmented matrix [A | b] where A[i][j] = 1 iff toggling cell j flips cell i
  const rows = [];
  for (let r = 0; r < n; r++) {
    const row = new Uint8Array(n + 1);
    const rx = r % w;
    const ry = Math.floor(r / w);
    for (let c = 0; c < n; c++) {
      const cx = c % w;
      const cy = Math.floor(c / w);
      if (Math.abs(rx - cx) + Math.abs(ry - cy) <= 1) {
        row[c] = 1;
      }
    }
    // We want cell r to become 1, so we need to flip it iff grid[ry][rx] === 0
    row[n] = grid[ry][rx] === 0 ? 1 : 0;
    rows.push(row);
  }

  // Gaussian elimination mod 2
  const pivotCol = [];
  let rIdx = 0;
  for (let col = 0; col < n && rIdx < n; col++) {
    let sel = -1;
    for (let r = rIdx; r < n; r++) {
      if (rows[r][col] === 1) {
        sel = r;
        break;
      }
    }
    if (sel === -1) continue;
    const tmp = rows[rIdx];
    rows[rIdx] = rows[sel];
    rows[sel] = tmp;

    for (let r = 0; r < n; r++) {
      if (r !== rIdx && rows[r][col] === 1) {
        for (let c = col; c <= n; c++) {
          rows[r][c] ^= rows[rIdx][c];
        }
      }
    }
    pivotCol.push({ r: rIdx, col });
    rIdx += 1;
  }

  const pivotSet = new Set(pivotCol.map((p) => p.col));
  const freeCols = [];
  for (let col = 0; col < n; col++) {
    if (!pivotSet.has(col)) freeCols.push(col);
  }

  // Enumerate all assignments to free variables (at most 2^2 = 4 for 5x5 Lights Out)
  // and pick the minimum-weight solution.
  let bestX = null;
  let bestWeight = Infinity;
  const numCombos = 1 << freeCols.length;
  for (let mask = 0; mask < numCombos; mask++) {
    const x = new Uint8Array(n);
    for (let f = 0; f < freeCols.length; f++) {
      x[freeCols[f]] = (mask >> f) & 1;
    }
    for (const { r, col } of pivotCol) {
      let val = rows[r][n];
      for (const fc of freeCols) {
        if (rows[r][fc] === 1 && x[fc] === 1) val ^= 1;
      }
      x[col] = val;
    }
    let weight = 0;
    for (let i = 0; i < n; i++) weight += x[i];
    if (weight < bestWeight) {
      bestWeight = weight;
      bestX = x;
    }
  }

  const targets = [];
  for (let i = 0; i < n; i++) {
    if (bestX[i] === 1) {
      targets.push({ x: i % w, y: Math.floor(i / w) });
    }
  }
  return targets;
}

function moveCursorActions(fromX, fromY, toX, toY) {
  const actions = [];
  while (fromX < toX) {
    actions.push("right");
    fromX += 1;
  }
  while (fromX > toX) {
    actions.push("left");
    fromX -= 1;
  }
  while (fromY < toY) {
    actions.push("down");
    fromY += 1;
  }
  while (fromY > toY) {
    actions.push("up");
    fromY -= 1;
  }
  return actions;
}

/**
 * Finds a safe action sequence in "bonus" to collect all parcels without taking debris hits,
 * using BFS over (x, y, tMod7, collectedMask).
 */
function planBonusRoute(initialState) {
  const { width, height } = initialState.board;
  const parcels = initialState.parcels;
  const debris = initialState.debris;
  const allMask = (1 << parcels.length) - 1;

  function debrisAt(x, y, t) {
    for (const d of debris) {
      const dx = (((d.x + d.dx * t) % width) + width) % width;
      const dy = (((d.y + d.dy * t) % height) + height) % height;
      if (dx === x && dy === y) return true;
    }
    return false;
  }

  const parcelAt = new Map();
  parcels.forEach((p, idx) => {
    parcelAt.set(`${p.x},${p.y}`, idx);
  });

  const startMask = 0;
  const queue = [{ x: initialState.courier.x, y: initialState.courier.y, t: 0, mask: startMask, actions: [] }];
  const visited = new Set([`${initialState.courier.x},${initialState.courier.y},0,${startMask}`]);

  const moves = [
    { action: "up", dx: 0, dy: -1 },
    { action: "down", dx: 0, dy: 1 },
    { action: "left", dx: -1, dy: 0 },
    { action: "right", dx: 1, dy: 0 },
    { action: "interact", dx: 0, dy: 0 },
  ];

  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.t >= initialState.maxTurns) continue;

    for (const m of moves) {
      const nx = cur.x + m.dx;
      const ny = cur.y + m.dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;

      const nt = cur.t + 1;
      // Avoid stepping onto debris at current t or being hit after drift at nt
      if (m.action !== "interact" && debrisAt(nx, ny, cur.t)) continue;
      if (debrisAt(nx, ny, nt)) continue;

      let nmask = cur.mask;
      const pIdx = parcelAt.get(`${nx},${ny}`);
      if (pIdx !== undefined) {
        nmask |= 1 << pIdx;
      }

      const nextActions = [...cur.actions, m.action];
      if (nmask === allMask) {
        return nextActions;
      }

      const key = `${nx},${ny},${nt % width},${nmask}`;
      if (!visited.has(key)) {
        visited.add(key);
        queue.push({ x: nx, y: ny, t: nt, mask: nmask, actions: nextActions });
      }
    }
  }
  return null;
}

test("create and validate: determinism, <= 8x8 board bounds, and invalid input handling", () => {
  const secA = create("secret", 42);
  const secB = create("secret", 42);
  const secC = create("secret", 99);
  assert.deepEqual(secA, secB);
  assert.notDeepEqual(secA.grid, secC.grid);
  assert.deepEqual(create("secret"), create("secret", 1));
  assert.equal(validate(secA), true);
  assert.equal(secA.status, "playing");
  assert.equal(secA.score, 0);
  assert.equal(typeof secA.message, "string");
  assert.ok(secA.board.width <= 8 && secA.board.height <= 8);

  const bonA = create("bonus", 42);
  const bonB = create("bonus", 42);
  const bonC = create("bonus", 99);
  assert.deepEqual(bonA, bonB);
  assert.notDeepEqual(bonA.parcels, bonC.parcels);
  assert.deepEqual(create("bonus"), create("bonus", 1));
  assert.equal(validate(bonA), true);
  assert.equal(bonA.status, "playing");
  assert.equal(bonA.score, 0);
  assert.equal(typeof bonA.message, "string");
  assert.ok(bonA.board.width <= 8 && bonA.board.height <= 8);

  assert.throws(() => create("unknown", 1), /Invalid game id/);

  assert.equal(validate(null), false);
  assert.equal(validate({}), false);
  assert.equal(validate({ ...secA, board: { width: 9, height: 5 } }), false);
  assert.equal(validate({ ...secA, litCount: 999 }), false);
  assert.equal(validate({ ...bonA, courier: { ...bonA.courier, x: 99 } }), false);
  assert.equal(validate({ ...bonA, debris: [{ ...bonA.debris[0], dx: 2, dy: 0 }] }), false);
});

test("step mutates in place, returns state, and ignores invalid actions", () => {
  const state = create("secret", 7);
  const snapshot = JSON.stringify(state);

  const resInvalid = step(state, "invalid_action");
  assert.equal(resInvalid, state);
  assert.equal(JSON.stringify(state), snapshot);

  const resMove = step(state, "left");
  assert.equal(resMove, state);
  assert.equal(state.cursor.x, 1);
  assert.equal(validate(state), true);
});

test("secret: solvable across multiple seeds and reaches won state", () => {
  for (const seed of [1, 7, 42, 99, 2026]) {
    const state = create("secret", seed);
    const solution = solveConstellation(state.grid);
    assert.ok(solution.length > 0, `Seed ${seed} should not start already solved`);

    for (const target of solution) {
      const moves = moveCursorActions(state.cursor.x, state.cursor.y, target.x, target.y);
      for (const act of moves) {
        step(state, act);
      }
      step(state, "interact");
    }

    assert.equal(state.status, "won", `Seed ${seed} should be won`);
    assert.equal(state.litCount, 25);
    assert.ok(state.score >= 100);
    assert.equal(validate(state), true);

    // Further actions after win are no-ops
    const wonSnapshot = JSON.stringify(state);
    step(state, "interact");
    assert.equal(JSON.stringify(state), wonSnapshot);
  }
});

test("secret: exhausts starlight charges and reaches lost state", () => {
  const state = create("secret", 12);
  // Repeatedly toggling the same cell flips it back and forth without solving
  while (state.status === "playing") {
    step(state, "interact");
  }
  assert.equal(state.status, "lost");
  assert.equal(state.togglesUsed, state.maxToggles);
  assert.equal(validate(state), true);
});

test("bonus: playable across multiple seeds and reaches won state", () => {
  for (const seed of [1, 7, 42, 99]) {
    const state = create("bonus", seed);
    const route = planBonusRoute(state);
    assert.ok(Array.isArray(route) && route.length > 0, `Seed ${seed} should have a valid route`);

    for (const act of route) {
      step(state, act);
    }

    assert.equal(state.status, "won", `Seed ${seed} should be won`);
    assert.ok(state.parcels.every((p) => p.collected));
    assert.ok(state.score >= 300);
    assert.equal(validate(state), true);
  }
});

test("bonus: reaches lost state on hull breach and on fuel exhaustion", () => {
  // 1. Hull breach loss: steer onto a debris cell repeatedly
  const hullState = create("bonus", 42);
  for (let i = 0; i < hullState.maxTurns && hullState.status === "playing"; i++) {
    const d = hullState.debris[0];
    const moves = moveCursorActions(hullState.courier.x, hullState.courier.y, d.x, d.y);
    if (moves.length > 0) {
      step(hullState, moves[0]);
    } else {
      step(hullState, "interact");
    }
  }
  assert.equal(hullState.status, "lost");
  assert.equal(hullState.courier.hp, 0);
  assert.equal(validate(hullState), true);

  // 2. Fuel exhaustion loss: give courier high hp in a valid state and exhaust turnsLeft
  const fuelState = create("bonus", 5);
  fuelState.courier.maxHp = 99;
  fuelState.courier.hp = 99;
  while (fuelState.status === "playing") {
    step(fuelState, "interact");
  }
  assert.equal(fuelState.status, "lost");
  assert.equal(fuelState.turnsLeft, 0);
  assert.equal(validate(fuelState), true);
});

test("JSON save/restore roundtrip preserves exact deterministic replay", () => {
  for (const [id, seed] of [
    ["secret", 33],
    ["bonus", 33],
  ]) {
    const live = create(id, seed);
    const warmup = ["right", "down", "interact", "left", "up"];
    for (const act of warmup) {
      step(live, act);
    }

    const savedJson = JSON.stringify(live);
    const restored = JSON.parse(savedJson);
    assert.equal(validate(restored), true);
    assert.deepEqual(restored, live);

    const followUp = ["down", "right", "interact", "up", "interact"];
    for (const act of followUp) {
      step(live, act);
      step(restored, act);
    }
    assert.deepEqual(restored, live);
  }
});
