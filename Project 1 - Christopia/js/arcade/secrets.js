/**
 * @fileoverview Pure deterministic hidden mini-game engines for Christopia Arcade (Release F):
 *   1. "secret" — Starlight Constellation (5x5 solvable lights-out star chart puzzle)
 *   2. "bonus"  — Orbit Courier (7x7 turn-based space courier dodging drifting debris to collect parcels)
 *
 * Zero DOM/Node-only dependencies; safe for browser, Web Worker, and Node.
 * All state is JSON-serializable, strictly bounded (<= 8x8 boards), and deterministically seeded.
 *
 * Exports:
 *   - create(id, seed = 1): returns a new deterministic game state for id "secret" | "bonus".
 *   - step(state, action): mutates `state` in place according to `action` and returns `state`.
 *   - validate(state): returns `true` if `state` is structurally and numerically valid, else `false`.
 *
 * ============================================================================
 * INPUTS (ACCESSIBLE DETERMINISTIC KEYBOARD ACTIONS)
 * ============================================================================
 * `step(state, action)` accepts string actions:
 *   - "up"       : Move cursor north ("secret") or move courier north ("bonus"), dy = -1.
 *   - "down"     : Move cursor south ("secret") or move courier south ("bonus"), dy = +1.
 *   - "left"     : Move cursor west  ("secret") or move courier west  ("bonus"), dx = -1.
 *   - "right"    : Move cursor east  ("secret") or move courier east  ("bonus"), dx = +1.
 *   - "interact" : Toggle star at cursor + orthogonal neighbors ("secret");
 *                  hold position / pulse thrusters for 1 turn while debris drifts ("bonus").
 *
 * Unrecognized actions or actions when `state.status !== "playing"` are safe no-ops
 * that return `state` unchanged.
 *
 * ============================================================================
 * RENDERING CONTRACT (FOR EXTERNAL PIXEL / CANVAS / DOM RENDERER)
 * ============================================================================
 * 1. Shared Top-Level Fields (render HUD from these):
 *   - `state.id`      : "secret" | "bonus" (selects title & palette)
 *   - `state.status`  : "playing" | "won" | "lost" (show overlay banner on "won" / "lost")
 *   - `state.score`   : non-negative integer score
 *   - `state.message` : latest status/event text (<= 240 chars) for accessible live region
 *   - `state.turn`    : non-negative integer turn counter
 *   - `state.board`   : `{ width, height }` with `1 <= width <= 8` and `1 <= height <= 8`
 *   - `state.cursor`  : `{ x, y }` highlighted cell (cursor in "secret", courier position in "bonus")
 *   - `state.log`     : bounded string[] (max 8 entries) of recent messages
 *
 * 2. "secret" (Starlight Constellation) — 5x5 Grid:
 *   - `state.grid[y][x]` : `0` (dim star, sprite `"star_dim"`) | `1` (lit star, sprite `"star_lit"`)
 *   - `state.cursor`     : `{ x, y }` selection reticle (`"reticle_cursor"`)
 *   - `state.litCount`   : integer `0..25` (goal is `25`)
 *   - `state.togglesUsed`: integer toggles spent so far
 *   - `state.maxToggles` : integer toggle budget; remaining = `maxToggles - togglesUsed`
 *   - Rendering order: background (`"sky_constellation"`) -> `grid[y][x]` star sprites -> `cursor` reticle.
 *
 * 3. "bonus" (Orbit Courier) — 7x7 Grid:
 *   - `state.courier`    : `{ x, y, hp, maxHp, facing, sprite: "courier_ship" }`
 *   - `state.parcels`    : Array of `{ id, x, y, collected, sprite: "parcel_crate" }`;
 *                          render only entries where `collected === false`.
 *   - `state.debris`     : Array of `{ id, x, y, dx, dy, sprite: "debris_rock" }`;
 *                          `(dx, dy)` indicates drift direction for optional motion trail / arrow.
 *   - `state.turnsLeft`  : integer fuel/turns remaining (`0..maxTurns`)
 *   - `state.maxTurns`   : integer starting turn budget
 *   - Rendering order: background (`"space_sector"`) -> uncollected `parcels` -> `debris` -> `courier`
 *     (oriented by `courier.facing`).
 */

const VALID_IDS = new Set(["secret", "bonus"]);
const VALID_ACTIONS = new Set(["up", "down", "left", "right", "interact"]);
const VALID_STATUSES = new Set(["playing", "won", "lost"]);
const VALID_FACINGS = new Set(["up", "down", "left", "right"]);

const MAX_BOARD_SIZE = 8;
const MAX_LOG = 8;
const MAX_MESSAGE_LEN = 240;

const SECRET_SIZE = 5;
const BONUS_SIZE = 7;
const BONUS_MAX_HP = 3;
const BONUS_MAX_TURNS = 40;
const BONUS_PARCEL_COUNT = 4;
const BONUS_DEBRIS_COUNT = 5;

const DIR_DELTAS = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

// ============================================================================
// DETERMINISTIC PRNG & HELPERS
// ============================================================================

function normalizeSeed(seed) {
  if (typeof seed !== "number" || !Number.isFinite(seed)) return 1;
  return (Math.trunc(seed) >>> 0) || 1;
}

function nextRandom(state) {
  let t = (state.rngState + 0x6d2b79f5) >>> 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randInt(state, min, max) {
  return min + Math.floor(nextRandom(state) * (max - min + 1));
}

function clampText(text) {
  const s = String(text ?? "");
  return s.length <= MAX_MESSAGE_LEN ? s : s.slice(0, MAX_MESSAGE_LEN - 3) + "...";
}

function setMessage(state, text) {
  const msg = clampText(text);
  state.message = msg;
  if (!Array.isArray(state.log)) state.log = [];
  if (msg.length > 0 && state.log[state.log.length - 1] !== msg) {
    state.log.push(msg);
    if (state.log.length > MAX_LOG) {
      state.log.splice(0, state.log.length - MAX_LOG);
    }
  }
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

// ============================================================================
// GAME 1: "secret" — STARLIGHT CONSTELLATION
// ============================================================================

function toggleCross(grid, cx, cy, width, height) {
  const offsets = [
    [0, 0],
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  for (const [dx, dy] of offsets) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
      grid[ny][nx] = grid[ny][nx] === 1 ? 0 : 1;
    }
  }
}

function countLitStars(grid) {
  let count = 0;
  for (const row of grid) {
    for (const cell of row) {
      if (cell === 1) count += 1;
    }
  }
  return count;
}

function createSecretState(seed) {
  const normSeed = normalizeSeed(seed);
  const state = {
    version: 1,
    id: "secret",
    seed: normSeed,
    rngState: normSeed,
    turn: 0,
    score: 0,
    status: "playing",
    message: "",
    board: { width: SECRET_SIZE, height: SECRET_SIZE },
    cursor: { x: Math.floor(SECRET_SIZE / 2), y: Math.floor(SECRET_SIZE / 2) },
    grid: Array.from({ length: SECRET_SIZE }, () => Array(SECRET_SIZE).fill(1)),
    litCount: SECRET_SIZE * SECRET_SIZE,
    togglesUsed: 0,
    maxToggles: 12,
    log: [],
  };

  // Scramble by applying k distinct cross-toggles from the solved state.
  // Because cross-toggle is self-inverse and commutative over GF(2),
  // the puzzle is guaranteed solvable in <= k toggles.
  const k = randInt(state, 4, 7);
  const totalCells = SECRET_SIZE * SECRET_SIZE;
  const indices = Array.from({ length: totalCells }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = randInt(state, 0, i);
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }

  for (let i = 0; i < k; i++) {
    const idx = indices[i];
    const x = idx % SECRET_SIZE;
    const y = Math.floor(idx / SECRET_SIZE);
    toggleCross(state.grid, x, y, SECRET_SIZE, SECRET_SIZE);
  }

  state.litCount = countLitStars(state.grid);
  if (state.litCount === totalCells) {
    toggleCross(state.grid, 0, 0, SECRET_SIZE, SECRET_SIZE);
    state.litCount = countLitStars(state.grid);
  }
  state.maxToggles = k + 6;
  setMessage(state, "Align the constellation: light all 25 stars.");
  return state;
}

function stepSecret(state, action) {
  const { width, height } = state.board;

  if (action !== "interact") {
    const { dx, dy } = DIR_DELTAS[action];
    const nx = state.cursor.x + dx;
    const ny = state.cursor.y + dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
      setMessage(state, "Edge of star chart.");
      return state;
    }
    state.cursor.x = nx;
    state.cursor.y = ny;
    return state;
  }

  // "interact" toggles the star at cursor and its orthogonal neighbors
  toggleCross(state.grid, state.cursor.x, state.cursor.y, width, height);
  state.turn += 1;
  state.togglesUsed += 1;
  state.litCount = countLitStars(state.grid);

  if (state.litCount === width * height) {
    state.status = "won";
    const bonus = Math.max(0, state.maxToggles - state.togglesUsed) * 15;
    state.score += 100 + bonus;
    setMessage(state, "Constellation aligned! All stars shine bright.");
    return state;
  }

  if (state.togglesUsed >= state.maxToggles) {
    state.status = "lost";
    setMessage(state, "Out of starlight charges! The constellation fades.");
    return state;
  }

  const remaining = state.maxToggles - state.togglesUsed;
  setMessage(
    state,
    `Toggled (${state.cursor.x},${state.cursor.y}). ${state.litCount}/${width * height} lit, ${remaining} charges left.`
  );
  return state;
}

// ============================================================================
// GAME 2: "bonus" — ORBIT COURIER
// ============================================================================

function createBonusState(seed) {
  const normSeed = normalizeSeed(seed);
  const startX = 0;
  const startY = Math.floor(BONUS_SIZE / 2);

  const state = {
    version: 1,
    id: "bonus",
    seed: normSeed,
    rngState: normSeed,
    turn: 0,
    score: 0,
    status: "playing",
    message: "",
    board: { width: BONUS_SIZE, height: BONUS_SIZE },
    cursor: { x: startX, y: startY },
    courier: {
      x: startX,
      y: startY,
      hp: BONUS_MAX_HP,
      maxHp: BONUS_MAX_HP,
      facing: "right",
      sprite: "courier_ship",
    },
    turnsLeft: BONUS_MAX_TURNS,
    maxTurns: BONUS_MAX_TURNS,
    parcels: [],
    debris: [],
    log: [],
  };

  // Build candidate cells excluding courier start position
  const occupied = new Set([`${startX},${startY}`]);
  const candidates = [];
  for (let y = 0; y < BONUS_SIZE; y++) {
    for (let x = 0; x < BONUS_SIZE; x++) {
      if (!occupied.has(`${x},${y}`)) {
        candidates.push({ x, y });
      }
    }
  }

  // Deterministic Fisher-Yates shuffle
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = randInt(state, 0, i);
    const tmp = candidates[i];
    candidates[i] = candidates[j];
    candidates[j] = tmp;
  }

  let cursorIdx = 0;
  for (let i = 0; i < BONUS_PARCEL_COUNT; i++) {
    const pos = candidates[cursorIdx++];
    state.parcels.push({
      id: `parcel_${i + 1}`,
      x: pos.x,
      y: pos.y,
      collected: false,
      sprite: "parcel_crate",
    });
  }

  const driftDirs = [
    { dx: 1, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: 0, dy: -1 },
  ];

  for (let i = 0; i < BONUS_DEBRIS_COUNT; i++) {
    const pos = candidates[cursorIdx++];
    const dir = driftDirs[randInt(state, 0, driftDirs.length - 1)];
    state.debris.push({
      id: `debris_${i + 1}`,
      x: pos.x,
      y: pos.y,
      dx: dir.dx,
      dy: dir.dy,
      sprite: "debris_rock",
    });
  }

  setMessage(state, `Collect all ${BONUS_PARCEL_COUNT} parcels while dodging drifting debris.`);
  return state;
}

function stepBonus(state, action) {
  const { width, height } = state.board;
  const c = state.courier;
  let steppedIntoDebris = false;

  if (action === "interact") {
    state.turn += 1;
    state.turnsLeft = Math.max(0, state.turnsLeft - 1);
  } else {
    c.facing = action;
    const { dx, dy } = DIR_DELTAS[action];
    const nx = c.x + dx;
    const ny = c.y + dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
      setMessage(state, "Sector boundary reached.");
      return state;
    }
    c.x = nx;
    c.y = ny;
    state.cursor.x = nx;
    state.cursor.y = ny;
    state.turn += 1;
    state.turnsLeft = Math.max(0, state.turnsLeft - 1);

    if (state.debris.some((d) => d.x === c.x && d.y === c.y)) {
      steppedIntoDebris = true;
    }
  }

  // Check parcel pickup
  let pickedUp = false;
  for (const parcel of state.parcels) {
    if (!parcel.collected && parcel.x === c.x && parcel.y === c.y) {
      parcel.collected = true;
      state.score += 50;
      pickedUp = true;
    }
  }

  const allCollected = state.parcels.every((p) => p.collected);
  if (allCollected && !steppedIntoDebris) {
    state.status = "won";
    state.score += 100 + state.turnsLeft * 5 + c.hp * 25;
    setMessage(state, "All parcels delivered! Sector cleared.");
    return state;
  }

  // Drift debris 1 cell with wrap-around
  let hitByDrift = false;
  for (const d of state.debris) {
    d.x = (d.x + d.dx + width) % width;
    d.y = (d.y + d.dy + height) % height;
    if (d.x === c.x && d.y === c.y) {
      hitByDrift = true;
    }
  }

  if (steppedIntoDebris || hitByDrift) {
    c.hp = Math.max(0, c.hp - 1);
    if (c.hp <= 0) {
      state.status = "lost";
      setMessage(state, "Hull breached by space debris!");
      return state;
    }
  }

  if (allCollected) {
    state.status = "won";
    state.score += 100 + state.turnsLeft * 5 + c.hp * 25;
    setMessage(state, "All parcels delivered! Sector cleared.");
    return state;
  }

  if (state.turnsLeft <= 0) {
    state.status = "lost";
    setMessage(state, "Out of thruster fuel!");
    return state;
  }

  const remainingParcels = state.parcels.filter((p) => !p.collected).length;
  if (steppedIntoDebris || hitByDrift) {
    setMessage(state, `Debris impact! Hull ${c.hp}/${c.maxHp}. ${remainingParcels} parcels left.`);
  } else if (pickedUp) {
    setMessage(state, `Parcel collected! ${remainingParcels} remaining.`);
  } else if (action === "interact") {
    setMessage(state, `Thrusters stabilized. ${state.turnsLeft} fuel left.`);
  } else {
    setMessage(state, `Cruising (${c.x},${c.y}). ${remainingParcels} parcels, ${state.turnsLeft} fuel left.`);
  }
  return state;
}

// ============================================================================
// PUBLIC API
// ============================================================================

export function create(id, seed = 1) {
  if (!VALID_IDS.has(id)) {
    throw new Error(`Invalid game id "${id}". Expected "secret" or "bonus".`);
  }
  return id === "secret" ? createSecretState(seed) : createBonusState(seed);
}

export function step(state, action) {
  if (!state || state.status !== "playing" || !VALID_ACTIONS.has(action)) {
    return state;
  }
  return state.id === "secret" ? stepSecret(state, action) : stepBonus(state, action);
}

export function validate(state) {
  if (!isPlainObject(state)) return false;
  if (state.version !== 1) return false;
  if (!VALID_IDS.has(state.id)) return false;
  if (!Number.isInteger(state.seed) || state.seed < 1) return false;
  if (!Number.isInteger(state.rngState) || state.rngState < 0) return false;
  if (!Number.isInteger(state.turn) || state.turn < 0) return false;
  if (!Number.isInteger(state.score) || state.score < 0) return false;
  if (!VALID_STATUSES.has(state.status)) return false;
  if (typeof state.message !== "string" || state.message.length > MAX_MESSAGE_LEN) return false;

  if (!isPlainObject(state.board)) return false;
  const { width, height } = state.board;
  if (!Number.isInteger(width) || width < 1 || width > MAX_BOARD_SIZE) return false;
  if (!Number.isInteger(height) || height < 1 || height > MAX_BOARD_SIZE) return false;

  if (!isPlainObject(state.cursor)) return false;
  if (!Number.isInteger(state.cursor.x) || state.cursor.x < 0 || state.cursor.x >= width) return false;
  if (!Number.isInteger(state.cursor.y) || state.cursor.y < 0 || state.cursor.y >= height) return false;

  if (!Array.isArray(state.log) || state.log.length > MAX_LOG) return false;
  for (const entry of state.log) {
    if (typeof entry !== "string") return false;
  }

  if (state.id === "secret") {
    if (!Array.isArray(state.grid) || state.grid.length !== height) return false;
    let counted = 0;
    for (const row of state.grid) {
      if (!Array.isArray(row) || row.length !== width) return false;
      for (const cell of row) {
        if (cell !== 0 && cell !== 1) return false;
        counted += cell;
      }
    }
    if (!Number.isInteger(state.litCount) || state.litCount !== counted) return false;
    if (!Number.isInteger(state.togglesUsed) || state.togglesUsed < 0) return false;
    if (!Number.isInteger(state.maxToggles) || state.maxToggles < 1) return false;
    if (state.togglesUsed > state.maxToggles) return false;
    return true;
  }

  // "bonus" validation
  if (!Number.isInteger(state.turnsLeft) || state.turnsLeft < 0) return false;
  if (!Number.isInteger(state.maxTurns) || state.maxTurns < 1) return false;
  if (state.turnsLeft > state.maxTurns) return false;

  const c = state.courier;
  if (!isPlainObject(c)) return false;
  if (!Number.isInteger(c.x) || c.x < 0 || c.x >= width) return false;
  if (!Number.isInteger(c.y) || c.y < 0 || c.y >= height) return false;
  if (!Number.isInteger(c.hp) || c.hp < 0) return false;
  if (!Number.isInteger(c.maxHp) || c.maxHp < 1 || c.hp > c.maxHp) return false;
  if (!VALID_FACINGS.has(c.facing)) return false;
  if (typeof c.sprite !== "string" || c.sprite.length === 0) return false;

  if (!Array.isArray(state.parcels) || state.parcels.length === 0 || state.parcels.length > 16) return false;
  for (const p of state.parcels) {
    if (!isPlainObject(p)) return false;
    if (typeof p.id !== "string" || p.id.length === 0) return false;
    if (!Number.isInteger(p.x) || p.x < 0 || p.x >= width) return false;
    if (!Number.isInteger(p.y) || p.y < 0 || p.y >= height) return false;
    if (typeof p.collected !== "boolean") return false;
    if (typeof p.sprite !== "string" || p.sprite.length === 0) return false;
  }

  if (!Array.isArray(state.debris) || state.debris.length > 16) return false;
  for (const d of state.debris) {
    if (!isPlainObject(d)) return false;
    if (typeof d.id !== "string" || d.id.length === 0) return false;
    if (!Number.isInteger(d.x) || d.x < 0 || d.x >= width) return false;
    if (!Number.isInteger(d.y) || d.y < 0 || d.y >= height) return false;
    if (!Number.isInteger(d.dx) || !Number.isInteger(d.dy)) return false;
    if (Math.abs(d.dx) + Math.abs(d.dy) !== 1) return false;
    if (typeof d.sprite !== "string" || d.sprite.length === 0) return false;
  }

  return true;
}
