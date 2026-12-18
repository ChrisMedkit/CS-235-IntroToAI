/**
 * @fileoverview Pure deterministic Conway-style Artificial Life cellular automaton engine.
 * Zero DOM/Node-only dependencies; safe for browser, Web Worker, and Node.
 *
 * Exports:
 *   - create(seed = 1): returns a new deterministic simulation state.
 *   - step(state, action): mutates `state` in place according to `action` and returns `state`.
 *   - validate(state): returns `true` if `state` is structurally and numerically valid, else `false`.
 *
 * ============================================================================
 * STATE SHAPE (JSON-serializable, deterministic saves)
 * ============================================================================
 * {
 *   version: 1,
 *   seed: number,                 // integer seed used for seeded soup/presets
 *   rngState: number,             // uint32 PRNG state for deterministic replay
 *   width: number,                // grid columns >= 1
 *   height: number,               // grid rows >= 1
 *   cells: number[],              // flat row-major array (length === width * height), values 0 or 1
 *   generation: number,           // integer >= 0
 *   population: number,           // integer count of live cells in [0, width * height]
 *   wrap: boolean,                // true = toroidal wrap-around; false = dead border
 *   paused: boolean,              // when true, `tick` is a no-op
 *   stepInterval: number,         // >= 0; if 0, each `tick` advances 1 generation; if > 0, accumulates `dt`
 *   dtAccumulator: number,        // >= 0; accumulated seconds when stepInterval > 0
 *   preset: string,               // name of last loaded preset
 *   rule: {
 *     birth: number[],            // neighbor counts in [0..8] that birth a dead cell (default [3])
 *     survive: number[],          // neighbor counts in [0..8] that keep a live cell alive (default [2, 3])
 *   }
 * }
 *
 * ============================================================================
 * SUPPORTED ACTIONS
 * ============================================================================
 * - { type: "tick", dt?: number, steps?: number }
 *     Advances the automaton. If `steps` (integer >= 0) is provided, advances `steps`
 *     generations. Else if `stepInterval > 0` and finite `dt >= 0` is provided,
 *     accumulates `dt` and advances `Math.floor(dtAccumulator / stepInterval)`
 *     generations. Otherwise advances 1 generation.
 * - { type: "toggle", x: number, y: number }
 *     Toggles cell (x, y) between 0 and 1.
 * - { type: "setCell", x: number, y: number, alive: boolean | number }
 *     Sets cell (x, y) to 1 (truthy) or 0 (falsy).
 * - { type: "clear" }
 *     Sets all cells to 0 and resets generation, population, and dtAccumulator.
 * - { type: "placePattern", pattern: string | number[][] | string[], x: number, y: number, rotate?: number, flip?: "h"|"v"|boolean }
 *     Places a named built-in pattern ("block", "beehive", "blinker", "toad",
 *     "beacon", "pulsar", "glider", "lwss", "rPentomino", "acorn", "gosperGun")
 *     or a custom 2D matrix / ASCII string array at top-left (x, y).
 *     `rotate` is quarter-turns (0, 1, 2, 3) or degrees (0, 90, 180, 270).
 * - { type: "preset", name: "random"|"gliderGun"|"oscillators"|"spaceships"|"methuselah"|"empty", seed?: number, density?: number }
 *     Loads a seeded or classic example and resets generation and dtAccumulator.
 * - { type: "resize", width: number, height: number }
 *     Resizes grid (clamped to [1, 512]), preserving overlapping cells.
 * - { type: "setConfig", wrap?: boolean, stepInterval?: number, paused?: boolean, rule?: { birth: number[], survive: number[] } }
 *     Updates simulation configuration.
 */

const PATTERNS = {
  block: [
    "OO",
    "OO",
  ],
  beehive: [
    ".OO.",
    "O..O",
    ".OO.",
  ],
  blinker: [
    "OOO",
  ],
  toad: [
    ".OOO",
    "OOO.",
  ],
  beacon: [
    "OO..",
    "OO..",
    "..OO",
    "..OO",
  ],
  pulsar: [
    "..OOO...OOO..",
    ".............",
    "O....O.O....O",
    "O....O.O....O",
    "O....O.O....O",
    "..OOO...OOO..",
    ".............",
    "..OOO...OOO..",
    "O....O.O....O",
    "O....O.O....O",
    "O....O.O....O",
    ".............",
    "..OOO...OOO..",
  ],
  glider: [
    ".O.",
    "..O",
    "OOO",
  ],
  lwss: [
    ".O..O",
    "O....",
    "O...O",
    "OOOO.",
  ],
  rPentomino: [
    ".OO",
    "OO.",
    ".O.",
  ],
  acorn: [
    ".O.....",
    "...O...",
    "OO..OOO",
  ],
  gosperGun: [
    "........................O...........",
    "......................O.O...........",
    "............OO......OO............OO",
    "...........O...O....OO............OO",
    "OO........O.....O...OO..............",
    "OO........O...O.OO....O.O...........",
    "..........O.....O.......O...........",
    "...........O...O....................",
    "............OO......................",
  ],
};

function normalizeSeed(seed) {
  if (!Number.isFinite(seed)) return 1;
  return (Math.trunc(seed) >>> 0) || 1;
}

function nextRandom(state) {
  let t = (state.rngState + 0x6d2b79f5) >>> 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function isFiniteNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function countPopulation(cells) {
  let pop = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === 1) pop += 1;
  }
  return pop;
}

function resolveCoord(state, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (state.wrap) {
    const wx = ((x % state.width) + state.width) % state.width;
    const wy = ((y % state.height) + state.height) % state.height;
    return { x: wx, y: wy };
  }
  if (x < 0 || x >= state.width || y < 0 || y >= state.height) return null;
  return { x, y };
}

function parsePattern(pattern) {
  let raw = pattern;
  if (typeof raw === "string") {
    raw = PATTERNS[raw];
  }
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const matrix = [];
  for (const row of raw) {
    if (typeof row === "string") {
      const parsedRow = [];
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        parsedRow.push(ch === "O" || ch === "#" || ch === "1" || ch === "*" ? 1 : 0);
      }
      matrix.push(parsedRow);
    } else if (Array.isArray(row)) {
      matrix.push(row.map((v) => (v ? 1 : 0)));
    } else {
      return null;
    }
  }
  return matrix;
}

function transformMatrix(matrix, rotate, flip) {
  let m = matrix.map((r) => r.slice());
  if (flip === "h" || flip === true) {
    m = m.map((r) => r.slice().reverse());
  } else if (flip === "v") {
    m = m.slice().reverse();
  }

  let turns = 0;
  if (Number.isInteger(rotate)) {
    turns = rotate >= 90 || rotate <= -90 ? Math.round(rotate / 90) : rotate;
    turns = ((turns % 4) + 4) % 4;
  }
  for (let t = 0; t < turns; t++) {
    const rows = m.length;
    const cols = m[0]?.length || 0;
    const rotated = Array.from({ length: cols }, () => Array(rows).fill(0));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        rotated[c][rows - 1 - r] = m[r][c];
      }
    }
    m = rotated;
  }
  return m;
}

function placeMatrix(state, matrix, originX, originY) {
  for (let dy = 0; dy < matrix.length; dy++) {
    const row = matrix[dy];
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] !== 1) continue;
      const coord = resolveCoord(state, originX + dx, originY + dy);
      if (coord) {
        state.cells[coord.y * state.width + coord.x] = 1;
      }
    }
  }
  state.population = countPopulation(state.cells);
}

function advanceGeneration(state) {
  const { width, height, cells, wrap, rule } = state;
  const birthSet = new Set(rule.birth);
  const surviveSet = new Set(rule.survive);
  const next = new Array(width * height).fill(0);
  let pop = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let neighbors = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          let nx = x + ox;
          let ny = y + oy;
          if (wrap) {
            nx = (nx + width) % width;
            ny = (ny + height) % height;
          } else if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
            continue;
          }
          neighbors += cells[ny * width + nx];
        }
      }

      const idx = y * width + x;
      const alive = cells[idx] === 1;
      const nextAlive = alive ? surviveSet.has(neighbors) : birthSet.has(neighbors);
      if (nextAlive) {
        next[idx] = 1;
        pop += 1;
      }
    }
  }

  state.cells = next;
  state.generation += 1;
  state.population = pop;
}

function loadPreset(state, name, seedOverride, densityOverride) {
  if (seedOverride !== undefined) {
    state.seed = normalizeSeed(seedOverride);
  }
  state.rngState = state.seed;
  state.generation = 0;
  state.dtAccumulator = 0;
  state.cells.fill(0);
  state.preset = name;

  if (name === "empty") {
    state.population = 0;
    return;
  }

  if (name === "gliderGun") {
    placeMatrix(state, parsePattern("gosperGun"), 2, 2);
    return;
  }

  if (name === "oscillators") {
    placeMatrix(state, parsePattern("blinker"), 4, 4);
    placeMatrix(state, parsePattern("toad"), 12, 4);
    placeMatrix(state, parsePattern("beacon"), 22, 4);
    placeMatrix(state, parsePattern("pulsar"), 16, 12);
    return;
  }

  if (name === "spaceships") {
    placeMatrix(state, parsePattern("glider"), 3, 3);
    placeMatrix(state, parsePattern("lwss"), 10, 12);
    return;
  }

  if (name === "methuselah") {
    const cx = Math.floor(state.width / 2);
    const cy = Math.floor(state.height / 2);
    placeMatrix(state, parsePattern("rPentomino"), cx - 1, cy - 1);
    return;
  }

  // Default: "random" seeded soup
  state.preset = "random";
  const density = isFiniteNum(densityOverride) && densityOverride >= 0 && densityOverride <= 1
    ? densityOverride
    : 0.26;
  let pop = 0;
  for (let i = 0; i < state.cells.length; i++) {
    if (nextRandom(state) < density) {
      state.cells[i] = 1;
      pop += 1;
    }
  }
  state.population = pop;
}

/**
 * Create a new artificial life simulation state.
 * @param {number} [seed=1]
 * @returns {object}
 */
export function create(seed = 1) {
  const s = normalizeSeed(seed);
  const width = 48;
  const height = 32;
  const state = {
    version: 1,
    seed: s,
    rngState: s,
    width,
    height,
    cells: new Array(width * height).fill(0),
    generation: 0,
    population: 0,
    wrap: true,
    paused: false,
    stepInterval: 0,
    dtAccumulator: 0,
    preset: "random",
    rule: {
      birth: [3],
      survive: [2, 3],
    },
  };
  loadPreset(state, "random", s);
  return state;
}

/**
 * Mutate `state` according to `action` and return `state`.
 * @param {object} state
 * @param {object} action
 * @returns {object}
 */
export function step(state, action) {
  if (!state || typeof state !== "object" || !action || typeof action !== "object") {
    return state;
  }

  switch (action.type) {
    case "tick": {
      if (state.paused) return state;
      if (Number.isInteger(action.steps) && action.steps >= 0) {
        const count = Math.min(action.steps, 1000);
        for (let i = 0; i < count; i++) {
          advanceGeneration(state);
        }
        return state;
      }
      if (state.stepInterval > 0 && isFiniteNum(action.dt) && action.dt >= 0) {
        state.dtAccumulator += Math.min(action.dt, 10);
        const count = Math.min(Math.floor(state.dtAccumulator / state.stepInterval), 1000);
        state.dtAccumulator -= count * state.stepInterval;
        for (let i = 0; i < count; i++) {
          advanceGeneration(state);
        }
        return state;
      }
      advanceGeneration(state);
      return state;
    }

    case "toggle": {
      const coord = resolveCoord(state, action.x, action.y);
      if (!coord) return state;
      const idx = coord.y * state.width + coord.x;
      const nextVal = state.cells[idx] === 1 ? 0 : 1;
      state.cells[idx] = nextVal;
      state.population += nextVal === 1 ? 1 : -1;
      return state;
    }

    case "setCell": {
      const coord = resolveCoord(state, action.x, action.y);
      if (!coord) return state;
      const idx = coord.y * state.width + coord.x;
      const nextVal = action.alive ? 1 : 0;
      if (state.cells[idx] !== nextVal) {
        state.cells[idx] = nextVal;
        state.population += nextVal === 1 ? 1 : -1;
      }
      return state;
    }

    case "clear": {
      state.cells.fill(0);
      state.generation = 0;
      state.population = 0;
      state.dtAccumulator = 0;
      state.preset = "empty";
      return state;
    }

    case "placePattern": {
      const parsed = parsePattern(action.pattern);
      if (!parsed) return state;
      const x = Number.isInteger(action.x) ? action.x : 0;
      const y = Number.isInteger(action.y) ? action.y : 0;
      const transformed = transformMatrix(parsed, action.rotate, action.flip);
      placeMatrix(state, transformed, x, y);
      return state;
    }

    case "preset": {
      const name = typeof action.name === "string" ? action.name : "random";
      loadPreset(state, name, action.seed, action.density);
      return state;
    }

    case "resize": {
      if (!Number.isInteger(action.width) || !Number.isInteger(action.height)) return state;
      const newW = Math.max(1, Math.min(512, action.width));
      const newH = Math.max(1, Math.min(512, action.height));
      const nextCells = new Array(newW * newH).fill(0);
      const copyW = Math.min(state.width, newW);
      const copyH = Math.min(state.height, newH);
      for (let y = 0; y < copyH; y++) {
        for (let x = 0; x < copyW; x++) {
          nextCells[y * newW + x] = state.cells[y * state.width + x];
        }
      }
      state.width = newW;
      state.height = newH;
      state.cells = nextCells;
      state.population = countPopulation(nextCells);
      return state;
    }

    case "setConfig": {
      if (typeof action.wrap === "boolean") state.wrap = action.wrap;
      if (typeof action.paused === "boolean") state.paused = action.paused;
      if (isFiniteNum(action.stepInterval) && action.stepInterval >= 0) {
        state.stepInterval = action.stepInterval;
        if (state.stepInterval === 0) state.dtAccumulator = 0;
      }
      if (action.rule && typeof action.rule === "object") {
        const validCounts = (arr) =>
          Array.isArray(arr) && arr.every((n) => Number.isInteger(n) && n >= 0 && n <= 8);
        if (validCounts(action.rule.birth) && validCounts(action.rule.survive)) {
          state.rule = {
            birth: [...new Set(action.rule.birth)].sort((a, b) => a - b),
            survive: [...new Set(action.rule.survive)].sort((a, b) => a - b),
          };
        }
      }
      return state;
    }

    default:
      return state;
  }
}

/**
 * Validate an artificial life state object.
 * @param {unknown} state
 * @returns {boolean}
 */
export function validate(state) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return false;
  if (state.version !== 1) return false;
  if (!Number.isInteger(state.seed) || state.seed < 0) return false;
  if (!Number.isInteger(state.rngState) || state.rngState < 0) return false;
  if (!Number.isInteger(state.width) || state.width < 1 || state.width > 512) return false;
  if (!Number.isInteger(state.height) || state.height < 1 || state.height > 512) return false;
  if (!Number.isInteger(state.generation) || state.generation < 0) return false;
  if (!Number.isInteger(state.population) || state.population < 0) return false;
  if (typeof state.wrap !== "boolean" || typeof state.paused !== "boolean") return false;
  if (!isFiniteNum(state.stepInterval) || state.stepInterval < 0) return false;
  if (!isFiniteNum(state.dtAccumulator) || state.dtAccumulator < 0) return false;
  if (typeof state.preset !== "string") return false;

  if (!state.rule || typeof state.rule !== "object") return false;
  const validCounts = (arr) =>
    Array.isArray(arr) && arr.every((n) => Number.isInteger(n) && n >= 0 && n <= 8);
  if (!validCounts(state.rule.birth) || !validCounts(state.rule.survive)) return false;

  if (!Array.isArray(state.cells) || state.cells.length !== state.width * state.height) return false;
  let pop = 0;
  for (let i = 0; i < state.cells.length; i++) {
    const c = state.cells[i];
    if (c !== 0 && c !== 1) return false;
    if (c === 1) pop += 1;
  }
  if (pop !== state.population) return false;

  return true;
}
