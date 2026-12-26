/**
 * @fileoverview Pure deterministic, replayable, bounded original puzzle engines for Christopia Arcade (Release F):
 *   1. "math" — Seeded arithmetic/logic sequences, geometry, number theory, function/balance logic, and series challenges.
 *   2. "code" — RoboScript: a safe, bounded, typed miniature programming language on a tiled robot grid (no eval).
 *
 * Zero DOM/Node-only dependencies; safe for browser, Web Worker, and Node.
 * All state is JSON-serializable, strictly bounded (well under 64 KiB / depth 16), and deterministically seeded.
 *
 * Exports:
 *   - CHALLENGE_IDS: readonly ["math", "code"]
 *   - create(id, seed = 1): returns a new deterministic game state for id "math" | "code".
 *   - step(state, action): mutates `state` in place according to `action` and returns `state`.
 *   - validate(state): returns `true` if `state` is structurally and numerically valid, else `false`.
 *
 * ============================================================================
 * COMMON STATE SHAPE (JSON-SERIALIZABLE, BOUNDED)
 * ============================================================================
 * {
 *   version: 1,
 *   id: "math" | "code",
 *   seed: number,                 // normalized uint32 seed
 *   rngState: number,             // current Mulberry32 uint32 PRNG state
 *   status: "playing" | "won",    // "won" once final level (level === maxLevel) is cleared
 *   score: number,                // integer >= 0
 *   level: number,                // 1-based current level (1 <= level <= maxLevel)
 *   maxLevel: number,             // 5 for both "math" and "code"
 *   levelCleared: boolean,        // true after current level is solved, until "next" is dispatched
 *   attempts: number,             // attempts on current level (>= 0)
 *   totalAttempts: number,        // total attempts across all levels (>= 0)
 *   hintsUsed: number,            // hints revealed on current level (0 <= hintsUsed <= hints.length)
 *   totalHintsUsed: number,       // total hints revealed across all levels (>= 0)
 *   solvedLevels: number[],       // unique solved level numbers in [1..maxLevel]
 *   message: string,              // latest status/feedback text (<= 240 chars)
 *   lastFeedback: {
 *     kind: "info" | "success" | "error" | "hint",
 *     text: string,               // <= 320 chars
 *     explanation?: string,     // present on level clear (<= 400 chars)
 *   },
 *   math?: MathState,             // present when id === "math"
 *   code?: CodeState,             // present when id === "code"
 * }
 *
 * ============================================================================
 * MATH STATE SHAPE (`state.math`, when `id === "math"`)
 * ============================================================================
 * {
 *   input: string,                // current draft input string (<= 32 chars)
 *   puzzle: {
 *     category: "sequence" | "geometry" | "number" | "logic" | "challenge",
 *     title: string,              // <= 80 chars
 *     prompt: string,             // <= 320 chars
 *     answer: number,             // exact unambiguous integer solution
 *     hints: string[],            // 2 hints, each <= 200 chars
 *     explanation: string,        // step-by-step solution explanation (<= 400 chars)
 *     data: object,               // structured puzzle metadata for renderer (e.g. terms, shape, pairs)
 *   }
 * }
 *
 * ============================================================================
 * CODE STATE SHAPE (`state.code`, when `id === "code"`)
 * ============================================================================
 * {
 *   title: string,                // <= 80 chars
 *   prompt: string,               // <= 320 chars
 *   program: string,              // current RoboScript source (<= 1024 chars)
 *   maxLines: number,             // max allowed non-empty/comment lines (<= 60)
 *   maxSteps: number,             // max runtime instruction steps (<= 500)
 *   parInstructions: number,      // target instruction count for par bonus
 *   instructionCount: number,     // parsed instruction count in last run/compile
 *   hints: string[],              // 2 hints, each <= 200 chars
 *   explanation: string,          // solution explanation (<= 400 chars)
 *   map: {
 *     width: number,              // 3..16
 *     height: number,             // 3..16
 *     tiles: string[],            // `height` rows of length `width`: '.' floor, '#' wall, 'S' start, 'G' goal, '*' gem
 *     totalGems: number,          // count of '*' tiles
 *   },
 *   start: { x: number, y: number, dir: 0 | 1 | 2 | 3 }, // dir: 0=N, 1=E, 2=S, 3=W
 *   robot: {
 *     x: number,
 *     y: number,
 *     dir: 0 | 1 | 2 | 3,         // 0=N, 1=E, 2=S, 3=W
 *     gemsCollected: number,
 *     collected: string[],        // "x,y" keys of collected '*' tiles
 *     stepCount: number,          // executed primitive steps in last run
 *   },
 *   compileError: string | null,  // syntax/bounds error from parser (<= 240 chars)
 *   runtimeError: string | null,  // collision/step-limit error from execution (<= 240 chars)
 *   trace: Array<{                // bounded execution frames (<= maxSteps + 1) for renderer animation
 *     x: number,
 *     y: number,
 *     dir: 0 | 1 | 2 | 3,
 *     line: number,               // 1-based source line (0 for initial frame)
 *     cmd: string,                // "START" | "MOVE" | "LEFT" | "RIGHT" | "WAIT"
 *   }>,
 * }
 *
 * ============================================================================
 * SUPPORTED ACTIONS (`step(state, action)`)
 * ============================================================================
 * Common actions (both "math" and "code"):
 *   - { type: "hint" }
 *       Reveals the next hint for the current level (no-op if already revealed or status === "won").
 *   - { type: "next" }
 *       Advances to `level + 1` if `levelCleared === true && status === "playing"`.
 *   - { type: "retry", clearProgram?: boolean }
 *       Resets current level draft/execution state (if not cleared). In "code", resets robot & trace
 *       and optionally clears `program` if `clearProgram === true`.
 *   - { type: "restart", seed?: number }
 *       Resets the entire game back to level 1 (score = 0, status = "playing") with `seed` or current `state.seed`.
 *
 * Math-specific actions (`id === "math"`):
 *   - { type: "setInput", value: string | number }
 *       Updates `state.math.input` (truncated to 32 chars).
 *   - { type: "submit", answer?: string | number }
 *       Submits `action.answer` (or `state.math.input` if omitted). Awards points and clears level on exact match.
 *
 * Code-specific actions (`id === "code"`):
 *   - { type: "setProgram", code: string }
 *       Updates `state.code.program` and validates syntax into `compileError` without executing.
 *   - { type: "run", code?: string }
 *       Compiles `action.code` (or `state.code.program`) and deterministically executes RoboScript on a fresh
 *       robot state, populating `robot`, `trace`, `runtimeError`, and checking the win condition (on 'G' with all gems).
 *
 * ============================================================================
 * ROBOSCRIPT MINIATURE LANGUAGE (`id === "code"`)
 * ============================================================================
 * Line-oriented, case-insensitive commands (comments start with `#` or `//`):
 *   - MOVE | FORWARD | FD | STEP   : Move 1 tile in `dir`. Errors if hitting '#' or map edge.
 *   - LEFT | TURN_LEFT | TL        : Turn 90 degrees counter-clockwise.
 *   - RIGHT | TURN_RIGHT | TR      : Turn 90 degrees clockwise.
 *   - WAIT | NOOP                  : Wait 1 step.
 *   - REPEAT <n>: ... END          : Repeat block `n` times (integer 1..20, max nesting depth 4).
 *   - IF_BLOCKED: ... END          : Execute block if tile ahead is '#' or out of bounds.
 *   - IF_CLEAR: ... END            : Execute block if tile ahead is walkable.
 *
 * Unrecognized or malformed actions are safe no-ops (or set a feedback message) and never throw.
 */

export const CHALLENGE_IDS = Object.freeze(["math", "code"]);

const VERSION = 1;
const MATH_MAX_LEVEL = 5;
const CODE_MAX_LEVEL = 5;

const MAX_MESSAGE_LEN = 240;
const MAX_FEEDBACK_LEN = 320;
const MAX_EXPLANATION_LEN = 400;
const MAX_HINT_LEN = 200;
const MAX_TITLE_LEN = 80;
const MAX_PROMPT_LEN = 320;
const MAX_INPUT_LEN = 32;
const MAX_PROGRAM_LEN = 1024;
const MAX_PROGRAM_LINES = 60;
const MAX_REPEAT_COUNT = 20;
const MAX_NESTING_DEPTH = 4;
const MAX_CODE_STEPS = 200;

const DIRS = Object.freeze([
  { dx: 0, dy: -1 }, // 0: N
  { dx: 1, dy: 0 },  // 1: E
  { dx: 0, dy: 1 },  // 2: S
  { dx: -1, dy: 0 }, // 3: W
]);

const VALID_CATEGORIES = new Set(["sequence", "geometry", "number", "logic", "challenge"]);
const VALID_FEEDBACK_KINDS = new Set(["info", "success", "error", "hint"]);
const VALID_TRACE_CMDS = new Set(["START", "MOVE", "LEFT", "RIGHT", "WAIT"]);

// ============================================================================
// DETERMINISTIC PRNG & HELPERS
// ============================================================================

function normalizeSeed(seed) {
  if (typeof seed !== "number" || !Number.isFinite(seed)) return 1;
  return (Math.trunc(seed) >>> 0) || 1;
}

function nextUint32(state) {
  let t = (state.rngState + 0x6d2b79f5) >>> 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

function randInt(state, min, max) {
  const span = max - min + 1;
  return min + (nextUint32(state) % span);
}

function clampText(text, maxLen) {
  const s = typeof text === "string" ? text : String(text ?? "");
  return s.length <= maxLen ? s : s.slice(0, maxLen);
}

function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isIntInRange(value, min, max) {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function setFeedback(state, kind, text, explanation) {
  const clampedText = clampText(text, MAX_FEEDBACK_LEN);
  state.message = clampText(clampedText, MAX_MESSAGE_LEN);
  state.lastFeedback = {
    kind,
    text: clampedText,
  };
  if (typeof explanation === "string" && explanation.length > 0) {
    state.lastFeedback.explanation = clampText(explanation, MAX_EXPLANATION_LEN);
  }
}

// ============================================================================
// MATH PUZZLE GENERATORS (5 LEVELS, DETERMINISTIC & UNAMBIGUOUS)
// ============================================================================

function generateMathPuzzle(state, level) {
  switch (level) {
    case 1: {
      // Sequence puzzle: arithmetic, second-order, or linear recurrence
      const variant = randInt(state, 0, 2);
      if (variant === 0) {
        const start = randInt(state, 2, 15);
        const stepVal = randInt(state, 3, 12);
        const terms = [0, 1, 2, 3].map((i) => start + i * stepVal);
        const answer = start + 4 * stepVal;
        return {
          category: "sequence",
          title: "Arithmetic Sequence",
          prompt: `Find the next number in the sequence: ${terms.join(", ")}, ?`,
          answer,
          hints: [
            "Check the difference between each pair of consecutive numbers.",
            `Each term increases by +${stepVal}.`,
          ],
          explanation: `Constant difference is +${stepVal}, so ${terms[3]} + ${stepVal} = ${answer}.`,
          data: { variant: "arithmetic", terms },
        };
      }
      if (variant === 1) {
        const a0 = randInt(state, 1, 9);
        const d0 = randInt(state, 2, 6);
        const dd = randInt(state, 2, 5);
        const terms = [a0];
        let diff = d0;
        for (let i = 1; i < 5; i++) {
          terms.push(terms[i - 1] + diff);
          diff += dd;
        }
        const answer = terms[4] + diff;
        return {
          category: "sequence",
          title: "Growing Difference Sequence",
          prompt: `Find the next number in the sequence: ${terms.join(", ")}, ?`,
          answer,
          hints: [
            "Compute the differences between consecutive terms.",
            `The differences start at +${d0} and grow by +${dd} each step.`,
          ],
          explanation: `Differences are ${d0}, ${d0 + dd}, ${d0 + 2 * dd}, ${d0 + 3 * dd}, so next difference is ${diff}: ${terms[4]} + ${diff} = ${answer}.`,
          data: { variant: "quadratic", terms },
        };
      }
      const t0 = randInt(state, 1, 5);
      const t1 = randInt(state, 2, 7);
      const k = randInt(state, 1, 4);
      const terms = [t0, t1];
      for (let i = 2; i < 5; i++) {
        terms.push(terms[i - 1] + terms[i - 2] + k);
      }
      const answer = terms[4] + terms[3] + k;
      return {
        category: "sequence",
        title: "Shifted Fibonacci Sequence",
        prompt: `Find the next number in the sequence: ${terms.join(", ")}, ?`,
        answer,
        hints: [
          "Compare each term to the sum of the two terms before it.",
          `Each term equals the sum of the previous two terms plus ${k}.`,
        ],
        explanation: `Rule: a(n) = a(n-1) + a(n-2) + ${k}. Thus ${terms[3]} + ${terms[4]} + ${k} = ${answer}.`,
        data: { variant: "recurrence", terms },
      };
    }

    case 2: {
      // Geometry puzzle: Pythagorean triple, rectangle area from perimeter, or triangle angles
      const variant = randInt(state, 0, 2);
      if (variant === 0) {
        const triples = [
          [3, 4, 5],
          [5, 12, 13],
          [8, 15, 17],
          [7, 24, 25],
        ];
        const base = triples[randInt(state, 0, triples.length - 1)];
        const scale = randInt(state, 1, 3);
        const a = base[0] * scale;
        const b = base[1] * scale;
        const c = base[2] * scale;
        return {
          category: "geometry",
          title: "Right Triangle Hypotenuse",
          prompt: `A right triangle has legs of length ${a} and ${b}. What is the length of its hypotenuse?`,
          answer: c,
          hints: [
            "Use the Pythagorean theorem: a^2 + b^2 = c^2.",
            `Compute ${a}^2 + ${b}^2 = ${a * a + b * b}, then take the square root.`,
          ],
          explanation: `c = sqrt(${a}^2 + ${b}^2) = sqrt(${a * a} + ${b * b}) = sqrt(${c * c}) = ${c}.`,
          data: { shape: "right_triangle", a, b, c: null },
        };
      }
      if (variant === 1) {
        const w = randInt(state, 4, 12);
        const diff = randInt(state, 2, 8);
        const h = w + diff;
        const perimeter = 2 * (w + h);
        const area = w * h;
        return {
          category: "geometry",
          title: "Rectangle Area",
          prompt: `A rectangle has perimeter ${perimeter} and its length is ${diff} more than its width. What is its area?`,
          answer: area,
          hints: [
            `Half the perimeter is width + length = ${perimeter / 2}.`,
            `With width w and length w + ${diff}, 2w + ${diff} = ${perimeter / 2}, so w = ${w}.`,
          ],
          explanation: `w + (w + ${diff}) = ${perimeter / 2} gives w = ${w} and length = ${h}, so area = ${w} * ${h} = ${area}.`,
          data: { shape: "rectangle", perimeter, diff },
        };
      }
      const a1 = randInt(state, 25, 75);
      const a2 = randInt(state, 25, 80);
      const a3 = 180 - a1 - a2;
      return {
        category: "geometry",
        title: "Triangle Interior Angle",
        prompt: `Two interior angles of a triangle measure ${a1} degrees and ${a2} degrees. What is the third angle in degrees?`,
        answer: a3,
        hints: [
          "The interior angles of any triangle sum to 180 degrees.",
          `Subtract ${a1} + ${a2} = ${a1 + a2} from 180.`,
        ],
        explanation: `180 - (${a1} + ${a2}) = 180 - ${a1 + a2} = ${a3} degrees.`,
        data: { shape: "triangle_angles", a1, a2 },
      };
    }

    case 3: {
      // Number puzzle: linear inverse or modular congruence
      const variant = randInt(state, 0, 1);
      if (variant === 0) {
        const x = randInt(state, 4, 25);
        const m = randInt(state, 3, 9);
        const b = randInt(state, 5, 25);
        const target = m * x + b;
        return {
          category: "number",
          title: "Reverse the Operation",
          prompt: `I multiply a mystery number by ${m}, then add ${b}, and get ${target}. What is the mystery number?`,
          answer: x,
          hints: [
            "Undo the steps in reverse order: subtract first, then divide.",
            `Compute (${target} - ${b}) / ${m}.`,
          ],
          explanation: `${target} - ${b} = ${target - b}, and ${target - b} / ${m} = ${x}.`,
          data: { variant: "linear", m, b, target },
        };
      }
      const pairs = [
        [3, 5],
        [4, 5],
        [3, 7],
      ];
      const [m1, m2] = pairs[randInt(state, 0, pairs.length - 1)];
      const x = randInt(state, 2, m1 * m2);
      const r1 = x % m1;
      const r2 = x % m2;
      return {
        category: "number",
        title: "Modular Remainder",
        prompt: `Find the smallest positive integer x such that x mod ${m1} = ${r1} and x mod ${m2} = ${r2}.`,
        answer: x,
        hints: [
          `List positive integers with remainder ${r2} when divided by ${m2}.`,
          `Test ${r2 === 0 ? m2 : r2}, ${(r2 === 0 ? m2 : r2) + m2}, ... until x mod ${m1} = ${r1}.`,
        ],
        explanation: `Checking numbers === ${r2} (mod ${m2}) up to ${m1 * m2}, ${x} is the smallest positive integer with ${x} mod ${m1} = ${r1}.`,
        data: { variant: "modular", m1, r1, m2, r2 },
      };
    }

    case 4: {
      // Logic puzzle: function table or symbol balance
      const variant = randInt(state, 0, 1);
      if (variant === 0) {
        const m = randInt(state, 2, 7);
        const c = randInt(state, 1, 12);
        const xs = [1, 2, 3, 5];
        const pairs = xs.slice(0, 3).map((x) => [x, m * x + c]);
        const queryX = xs[3];
        const answer = m * queryX + c;
        const pairStr = pairs.map(([x, y]) => `${x} -> ${y}`).join(", ");
        return {
          category: "logic",
          title: "Function Machine",
          prompt: `A linear rule maps: ${pairStr}. What output does it give for ${queryX}?`,
          answer,
          hints: [
            "Look at how much the output increases when the input increases by 1.",
            `The rule is f(x) = ${m}x + ${c}.`,
          ],
          explanation: `Each +1 in x adds ${m} to y, and f(0) = ${c}. So f(${queryX}) = ${m} * ${queryX} + ${c} = ${answer}.`,
          data: { variant: "function_table", pairs, queryX },
        };
      }
      const circle = randInt(state, 3, 14);
      const square = randInt(state, 4, 16);
      const twoCircles = 2 * circle;
      const sumBoth = circle + square;
      return {
        category: "logic",
        title: "Symbol Balance",
        prompt: `If Circle + Circle = ${twoCircles} and Circle + Square = ${sumBoth}, what is the value of Square?`,
        answer: square,
        hints: [
          `Find Circle first by dividing ${twoCircles} by 2.`,
          `Circle = ${circle}, so Square = ${sumBoth} - ${circle}.`,
        ],
        explanation: `Circle = ${twoCircles} / 2 = ${circle}. Substituting into Circle + Square = ${sumBoth} gives Square = ${square}.`,
        data: { variant: "balance", twoCircles, sumBoth },
      };
    }

    case 5:
    default: {
      // Challenge puzzle: arithmetic series or round-robin handshakes
      const variant = randInt(state, 0, 1);
      if (variant === 0) {
        const n = randInt(state, 6, 12);
        const answer = (n * (n - 1)) / 2;
        return {
          category: "challenge",
          title: "Tournament Pairings",
          prompt: `In a tournament with ${n} players, every player plays each other player exactly once. How many total games are played?`,
          answer,
          hints: [
            `Each of the ${n} players plays ${n - 1} opponents, but each game involves 2 players.`,
            `Use the formula n * (n - 1) / 2 with n = ${n}.`,
          ],
          explanation: `Total unique pairs = ${n} * ${n - 1} / 2 = ${answer} games.`,
          data: { variant: "handshakes", n },
        };
      }
      const start = randInt(state, 1, 5);
      const count = randInt(state, 6, 10);
      const end = start + count - 1;
      const answer = ((start + end) * count) / 2;
      return {
        category: "challenge",
        title: "Consecutive Sum",
        prompt: `What is the sum of all integers from ${start} to ${end} inclusive?`,
        answer,
        hints: [
          "Pair the first and last numbers: each pair has the same sum.",
          `There are ${count} numbers with average (${start} + ${end}) / 2.`,
        ],
        explanation: `Sum = (${start} + ${end}) * ${count} / 2 = ${start + end} * ${count} / 2 = ${answer}.`,
        data: { variant: "series", start, end, count },
      };
    }
  }
}

// ============================================================================
// CODE PUZZLE GENERATORS (5 LEVELS, ROBOSCRIPT)
// ============================================================================

function makeEmptyGrid(width, height, fill = "#") {
  const grid = [];
  for (let y = 0; y < height; y++) {
    grid.push(new Array(width).fill(fill));
  }
  return grid;
}

function gridToTiles(grid) {
  return grid.map((row) => row.join(""));
}

function countGems(tiles) {
  let count = 0;
  for (const row of tiles) {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === "*") count++;
    }
  }
  return count;
}

function generateCodeLevel(state, level) {
  switch (level) {
    case 1: {
      // L-shaped corridor: teaches MOVE and LEFT
      const d1 = randInt(state, 2, 3);
      const d2 = randInt(state, 1, 2);
      const width = 6;
      const height = 5;
      const grid = makeEmptyGrid(width, height, "#");
      const sx = 1;
      const sy = 3;
      for (let x = sx; x <= sx + d1; x++) grid[sy][x] = ".";
      for (let y = sy - d2; y <= sy; y++) grid[y][sx + d1] = ".";
      grid[sy][sx] = "S";
      grid[sy][sx + d1] = "*";
      grid[sy - d2][sx + d1] = "G";
      const tiles = gridToTiles(grid);
      return {
        title: "Level 1: First Steps",
        prompt: `Move the robot East ${d1} tiles to collect the gem (*), turn LEFT, and move ${d2} tile(s) to the goal (G).`,
        maxLines: 20,
        maxSteps: MAX_CODE_STEPS,
        parInstructions: d1 + 1 + d2,
        hints: [
          "Use MOVE to step forward and LEFT to turn 90 degrees counter-clockwise.",
          `Try ${d1} MOVE commands, then LEFT, then ${d2} MOVE command(s).`,
        ],
        explanation: `Moving forward ${d1} times reaches the corner gem, LEFT faces North, and ${d2} more MOVE(s) reach G.`,
        map: { width, height, tiles, totalGems: countGems(tiles) },
        start: { x: sx, y: sy, dir: 1 },
      };
    }

    case 2: {
      // Straight gem corridor: teaches REPEAT
      const len = randInt(state, 4, 5);
      const width = len + 3;
      const height = 5;
      const grid = makeEmptyGrid(width, height, "#");
      const sy = 2;
      grid[sy][1] = "S";
      for (let x = 2; x < 1 + len; x++) grid[sy][x] = "*";
      grid[sy][1 + len] = "G";
      const tiles = gridToTiles(grid);
      return {
        title: "Level 2: Repeat Loop",
        prompt: `Collect all ${len - 1} gems (*) and reach G using a REPEAT loop.`,
        maxLines: 15,
        maxSteps: MAX_CODE_STEPS,
        parInstructions: 2,
        hints: [
          "Instead of writing MOVE many times, wrap MOVE inside REPEAT N: ... END.",
          `The goal G is ${len} tiles East: REPEAT ${len}: MOVE END.`,
        ],
        explanation: `REPEAT ${len}: executes MOVE ${len} times, collecting every gem and stopping on G.`,
        map: { width, height, tiles, totalGems: countGems(tiles) },
        start: { x: 1, y: sy, dir: 1 },
      };
    }

    case 3: {
      // Staircase: multi-statement REPEAT loop
      const steps = randInt(state, 2, 3);
      const width = 6;
      const height = 6;
      const grid = makeEmptyGrid(width, height, "#");
      const sx = 1;
      const sy = 1 + steps;
      grid[sy][sx] = "S";
      let cx = sx;
      let cy = sy;
      for (let i = 0; i < steps; i++) {
        cx += 1;
        grid[cy][cx] = ".";
        cy -= 1;
        grid[cy][cx] = i === steps - 1 ? "G" : "*";
      }
      const tiles = gridToTiles(grid);
      return {
        title: "Level 3: Staircase Climb",
        prompt: `Climb the ${steps}-step staircase to G, collecting every gem (*) along the way.`,
        maxLines: 20,
        maxSteps: MAX_CODE_STEPS,
        parInstructions: 5,
        hints: [
          "Each stair step is: MOVE, LEFT, MOVE, RIGHT.",
          `Wrap those 4 commands in REPEAT ${steps}: ... END.`,
        ],
        explanation: `Repeating (MOVE, LEFT, MOVE, RIGHT) ${steps} times climbs each step and leaves the robot on G.`,
        map: { width, height, tiles, totalGems: countGems(tiles) },
        start: { x: sx, y: sy, dir: 1 },
      };
    }

    case 4: {
      // Perimeter U-loop: teaches nested REPEAT loops
      const side = randInt(state, 2, 3);
      const width = side + 3;
      const height = side + 3;
      const grid = makeEmptyGrid(width, height, "#");
      const x1 = 1;
      const y1 = 1;
      const x2 = 1 + side;
      const y2 = 1 + side;
      for (let x = x1; x <= x2; x++) grid[y1][x] = ".";
      for (let y = y1; y <= y2; y++) grid[y][x2] = ".";
      for (let x = x1; x <= x2; x++) grid[y2][x] = ".";
      grid[y1][x1] = "S";
      grid[y1][x2] = "*";
      grid[y2][x2] = "*";
      grid[y2][x1] = "G";
      const tiles = gridToTiles(grid);
      return {
        title: "Level 4: Courtyard Loop",
        prompt: `Walk 3 sides of length ${side} around the courtyard to collect both corner gems (*) and reach G.`,
        maxLines: 20,
        maxSteps: MAX_CODE_STEPS,
        parInstructions: 4,
        hints: [
          "You can nest a REPEAT loop inside another REPEAT loop.",
          `Outer loop: REPEAT 3:, inner loop: REPEAT ${side}: MOVE END, then RIGHT.`,
        ],
        explanation: `Nesting REPEAT ${side}: MOVE END inside REPEAT 3: with RIGHT traverses all 3 sides cleanly.`,
        map: { width, height, tiles, totalGems: countGems(tiles) },
        start: { x: x1, y: y1, dir: 1 },
      };
    }

    case 5:
    default: {
      // Sensor maze: teaches IF_BLOCKED inside REPEAT
      const width = 7;
      const height = 7;
      const grid = makeEmptyGrid(width, height, "#");
      const alt = randInt(state, 0, 1);
      // Top corridor -> right corridor -> bottom corridor
      for (let x = 1; x <= 5; x++) grid[1][x] = ".";
      for (let y = 1; y <= 5; y++) grid[y][5] = ".";
      const gx = alt === 0 ? 2 : 1;
      for (let x = gx; x <= 5; x++) grid[5][x] = ".";
      grid[1][1] = "S";
      grid[1][5] = "*";
      grid[5][5] = "*";
      grid[5][gx] = "G";
      const tiles = gridToTiles(grid);
      return {
        title: "Level 5: Sensor Maze",
        prompt: "Navigate the walled spiral to collect both corner gems (*) and reach G. Try IF_BLOCKED!",
        maxLines: 25,
        maxSteps: MAX_CODE_STEPS,
        parInstructions: 4,
        hints: [
          "Use IF_BLOCKED: RIGHT END before MOVE inside a REPEAT loop.",
          "REPEAT 15: IF_BLOCKED: RIGHT END MOVE END works for any corridor length!",
        ],
        explanation: "Checking IF_BLOCKED: RIGHT END before each MOVE turns the robot automatically at every corner wall until G.",
        map: { width, height, tiles, totalGems: countGems(tiles) },
        start: { x: 1, y: 1, dir: 1 },
      };
    }
  }
}

// ============================================================================
// ROBOSCRIPT PARSER & INTERPRETER (SAFE, BOUNDED, NO EVAL)
// ============================================================================

function parseRoboScript(source, maxLines) {
  if (typeof source !== "string") {
    return { ok: false, error: "Program must be a string.", ast: [], instructionCount: 0 };
  }
  if (source.length > MAX_PROGRAM_LEN) {
    return { ok: false, error: `Program exceeds ${MAX_PROGRAM_LEN} characters.`, ast: [], instructionCount: 0 };
  }

  const rawLines = source.split(/\r?\n/);
  const stack = [{ kind: "ROOT", body: [] }];
  let nonEmptyLines = 0;
  let instructionCount = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNum = i + 1;
    // Strip comments starting with # or //
    let line = rawLines[i].replace(/(?:#|\/\/).*$/, "").trim();
    if (!line) continue;

    nonEmptyLines++;
    if (nonEmptyLines > maxLines) {
      return { ok: false, error: `Program exceeds ${maxLines} lines.`, ast: [], instructionCount: 0 };
    }

    const upper = line.toUpperCase();
    const currentFrame = stack[stack.length - 1];

    if (upper === "END" || upper === "}") {
      if (stack.length <= 1) {
        return { ok: false, error: `Line ${lineNum}: Unexpected END without matching block.`, ast: [], instructionCount: 0 };
      }
      stack.pop();
      continue;
    }

    if (upper === "MOVE" || upper === "FORWARD" || upper === "FD" || upper === "STEP") {
      currentFrame.body.push({ type: "CMD", cmd: "MOVE", line: lineNum });
      instructionCount++;
      continue;
    }
    if (upper === "LEFT" || upper === "TURN_LEFT" || upper === "TL") {
      currentFrame.body.push({ type: "CMD", cmd: "LEFT", line: lineNum });
      instructionCount++;
      continue;
    }
    if (upper === "RIGHT" || upper === "TURN_RIGHT" || upper === "TR") {
      currentFrame.body.push({ type: "CMD", cmd: "RIGHT", line: lineNum });
      instructionCount++;
      continue;
    }
    if (upper === "WAIT" || upper === "NOOP") {
      currentFrame.body.push({ type: "CMD", cmd: "WAIT", line: lineNum });
      instructionCount++;
      continue;
    }

    const repeatMatch = /^REPEAT\s+(-?\d+)\s*(?::|\{)?$/i.exec(line);
    if (repeatMatch) {
      if (stack.length > MAX_NESTING_DEPTH) {
        return { ok: false, error: `Line ${lineNum}: Nesting exceeds max depth (${MAX_NESTING_DEPTH}).`, ast: [], instructionCount: 0 };
      }
      const count = Number(repeatMatch[1]);
      if (!Number.isInteger(count) || count < 1 || count > MAX_REPEAT_COUNT) {
        return {
          ok: false,
          error: `Line ${lineNum}: REPEAT count must be an integer between 1 and ${MAX_REPEAT_COUNT}.`,
          ast: [],
          instructionCount: 0,
        };
      }
      const node = { type: "REPEAT", count, body: [], line: lineNum };
      currentFrame.body.push(node);
      stack.push({ kind: "REPEAT", body: node.body });
      instructionCount++;
      continue;
    }

    if (/^IF_BLOCKED\s*(?::|\{)?$/i.test(line)) {
      if (stack.length > MAX_NESTING_DEPTH) {
        return { ok: false, error: `Line ${lineNum}: Nesting exceeds max depth (${MAX_NESTING_DEPTH}).`, ast: [], instructionCount: 0 };
      }
      const node = { type: "IF", cond: "BLOCKED", body: [], line: lineNum };
      currentFrame.body.push(node);
      stack.push({ kind: "IF", body: node.body });
      instructionCount++;
      continue;
    }

    if (/^IF_CLEAR\s*(?::|\{)?$/i.test(line)) {
      if (stack.length > MAX_NESTING_DEPTH) {
        return { ok: false, error: `Line ${lineNum}: Nesting exceeds max depth (${MAX_NESTING_DEPTH}).`, ast: [], instructionCount: 0 };
      }
      const node = { type: "IF", cond: "CLEAR", body: [], line: lineNum };
      currentFrame.body.push(node);
      stack.push({ kind: "IF", body: node.body });
      instructionCount++;
      continue;
    }

    return {
      ok: false,
      error: `Line ${lineNum}: Unknown command "${clampText(line, 40)}".`,
      ast: [],
      instructionCount: 0,
    };
  }

  if (stack.length > 1) {
    return { ok: false, error: "Unclosed block: missing END.", ast: [], instructionCount: 0 };
  }

  if (instructionCount === 0) {
    return { ok: false, error: "Program has no instructions.", ast: [], instructionCount: 0 };
  }

  return { ok: true, error: null, ast: stack[0].body, instructionCount };
}

function isAheadBlocked(map, x, y, dir) {
  const { dx, dy } = DIRS[dir];
  const nx = x + dx;
  const ny = y + dy;
  if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return true;
  return map.tiles[ny][nx] === "#";
}

function executeRoboScript(codeState, ast) {
  const { map, start, maxSteps } = codeState;
  const robot = {
    x: start.x,
    y: start.y,
    dir: start.dir,
    gemsCollected: 0,
    collected: [],
    stepCount: 0,
  };
  const collectedSet = new Set();
  const trace = [{ x: robot.x, y: robot.y, dir: robot.dir, line: 0, cmd: "START" }];

  let runtimeError = null;
  let reachedGoalWithAllGems = false;

  function runBlock(nodes) {
    for (let i = 0; i < nodes.length; i++) {
      if (runtimeError || reachedGoalWithAllGems) return;
      const node = nodes[i];

      if (node.type === "REPEAT") {
        for (let r = 0; r < node.count; r++) {
          runBlock(node.body);
          if (runtimeError || reachedGoalWithAllGems) return;
        }
      } else if (node.type === "IF") {
        const blocked = isAheadBlocked(map, robot.x, robot.y, robot.dir);
        const take = node.cond === "BLOCKED" ? blocked : !blocked;
        if (take) {
          runBlock(node.body);
        }
      } else if (node.type === "CMD") {
        if (robot.stepCount >= maxSteps) {
          runtimeError = `Step limit (${maxSteps}) exceeded.`;
          return;
        }
        robot.stepCount++;

        if (node.cmd === "LEFT") {
          robot.dir = (robot.dir + 3) % 4;
        } else if (node.cmd === "RIGHT") {
          robot.dir = (robot.dir + 1) % 4;
        } else if (node.cmd === "MOVE") {
          if (isAheadBlocked(map, robot.x, robot.y, robot.dir)) {
            runtimeError = `Line ${node.line}: Robot bumped into a wall!`;
            return;
          }
          robot.x += DIRS[robot.dir].dx;
          robot.y += DIRS[robot.dir].dy;
          const tile = map.tiles[robot.y][robot.x];
          if (tile === "*") {
            const key = `${robot.x},${robot.y}`;
            if (!collectedSet.has(key)) {
              collectedSet.add(key);
              robot.collected.push(key);
              robot.gemsCollected++;
            }
          } else if (tile === "G" && robot.gemsCollected === map.totalGems) {
            reachedGoalWithAllGems = true;
          }
        }
        trace.push({ x: robot.x, y: robot.y, dir: robot.dir, line: node.line, cmd: node.cmd });
      }
    }
  }

  runBlock(ast);

  codeState.robot = robot;
  codeState.trace = trace;
  codeState.runtimeError = runtimeError;

  const onGoal = map.tiles[robot.y][robot.x] === "G";
  const wonLevel = !runtimeError && onGoal && robot.gemsCollected === map.totalGems;
  return { wonLevel, onGoal, runtimeError };
}

function resetCodeRobot(codeState) {
  codeState.robot = {
    x: codeState.start.x,
    y: codeState.start.y,
    dir: codeState.start.dir,
    gemsCollected: 0,
    collected: [],
    stepCount: 0,
  };
  codeState.runtimeError = null;
  codeState.trace = [{ x: codeState.start.x, y: codeState.start.y, dir: codeState.start.dir, line: 0, cmd: "START" }];
}

// ============================================================================
// PUBLIC API: create, step, validate
// ============================================================================

function initLevelState(state, level) {
  state.level = level;
  state.levelCleared = false;
  state.attempts = 0;
  state.hintsUsed = 0;

  if (state.id === "math") {
    const puzzle = generateMathPuzzle(state, level);
    state.math = {
      input: "",
      puzzle,
    };
    setFeedback(state, "info", `Level ${level}/${state.maxLevel}: ${puzzle.title}`);
  } else {
    const lvl = generateCodeLevel(state, level);
    state.code = {
      title: lvl.title,
      prompt: lvl.prompt,
      program: "",
      maxLines: lvl.maxLines,
      maxSteps: lvl.maxSteps,
      parInstructions: lvl.parInstructions,
      instructionCount: 0,
      hints: lvl.hints,
      explanation: lvl.explanation,
      map: lvl.map,
      start: lvl.start,
      robot: {
        x: lvl.start.x,
        y: lvl.start.y,
        dir: lvl.start.dir,
        gemsCollected: 0,
        collected: [],
        stepCount: 0,
      },
      compileError: null,
      runtimeError: null,
      trace: [{ x: lvl.start.x, y: lvl.start.y, dir: lvl.start.dir, line: 0, cmd: "START" }],
    };
    setFeedback(state, "info", `${lvl.title}: Write RoboScript and run.`);
  }
}

export function create(id, seed = 1) {
  if (id !== "math" && id !== "code") {
    throw new RangeError(`Invalid challenge id: ${String(id)}. Expected "math" or "code".`);
  }
  const normalized = normalizeSeed(seed);
  const state = {
    version: VERSION,
    id,
    seed: normalized,
    rngState: normalized,
    status: "playing",
    score: 0,
    level: 1,
    maxLevel: id === "math" ? MATH_MAX_LEVEL : CODE_MAX_LEVEL,
    levelCleared: false,
    attempts: 0,
    totalAttempts: 0,
    hintsUsed: 0,
    totalHintsUsed: 0,
    solvedLevels: [],
    message: "",
    lastFeedback: { kind: "info", text: "" },
  };
  initLevelState(state, 1);
  return state;
}

function handleCommonAction(state, action) {
  if (action.type === "restart") {
    const nextSeed = action.seed !== undefined ? normalizeSeed(action.seed) : state.seed;
    state.seed = nextSeed;
    state.rngState = nextSeed;
    state.status = "playing";
    state.score = 0;
    state.totalAttempts = 0;
    state.totalHintsUsed = 0;
    state.solvedLevels = [];
    initLevelState(state, 1);
    return true;
  }

  if (state.status !== "playing") {
    return true;
  }

  if (action.type === "hint") {
    const hints = state.id === "math" ? state.math.puzzle.hints : state.code.hints;
    if (state.levelCleared) {
      setFeedback(state, "info", "Level already cleared! Dispatch 'next' to continue.");
      return true;
    }
    if (state.hintsUsed >= hints.length) {
      setFeedback(state, "hint", hints[hints.length - 1]);
      return true;
    }
    const hintText = hints[state.hintsUsed];
    state.hintsUsed++;
    state.totalHintsUsed++;
    setFeedback(state, "hint", `Hint ${state.hintsUsed}/${hints.length}: ${hintText}`);
    return true;
  }

  if (action.type === "next") {
    if (!state.levelCleared || state.level >= state.maxLevel) {
      return true;
    }
    initLevelState(state, state.level + 1);
    return true;
  }

  if (action.type === "retry") {
    if (state.levelCleared) {
      setFeedback(state, "info", "Level already cleared! Dispatch 'next' to continue.");
      return true;
    }
    if (state.id === "math") {
      state.math.input = "";
      setFeedback(state, "info", `Retry Level ${state.level}: ${state.math.puzzle.title}`);
    } else {
      if (action.clearProgram === true) {
        state.code.program = "";
        state.code.instructionCount = 0;
        state.code.compileError = null;
      }
      resetCodeRobot(state.code);
      setFeedback(state, "info", `Robot reset for ${state.code.title}.`);
    }
    return true;
  }

  return false;
}

function handleMathAction(state, action) {
  if (state.status !== "playing") return state;

  if (action.type === "setInput") {
    state.math.input = clampText(action.value ?? "", MAX_INPUT_LEN);
    return state;
  }

  if (action.type === "submit") {
    if (state.levelCleared) {
      setFeedback(state, "info", "Level already cleared! Dispatch 'next' to continue.");
      return state;
    }
    const raw = action.answer !== undefined ? String(action.answer) : state.math.input;
    const trimmed = raw.trim();
    state.math.input = clampText(trimmed, MAX_INPUT_LEN);

    if (!/^-?\d+$/.test(trimmed)) {
      setFeedback(state, "error", "Please enter a valid integer answer.");
      return state;
    }

    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed)) {
      setFeedback(state, "error", "Answer is out of integer range.");
      return state;
    }

    state.attempts++;
    state.totalAttempts++;
    const puzzle = state.math.puzzle;

    if (parsed === puzzle.answer) {
      state.levelCleared = true;
      if (!state.solvedLevels.includes(state.level)) {
        state.solvedLevels.push(state.level);
      }
      const gained = Math.max(25, 100 - (state.attempts - 1) * 15 - state.hintsUsed * 20);
      state.score += gained;
      if (state.level >= state.maxLevel) {
        state.status = "won";
        setFeedback(
          state,
          "success",
          `All ${state.maxLevel} math puzzles solved! Final score: ${state.score}.`,
          puzzle.explanation
        );
      } else {
        setFeedback(
          state,
          "success",
          `Correct (+${gained} pts)! Dispatch 'next' for Level ${state.level + 1}.`,
          puzzle.explanation
        );
      }
    } else {
      const relation = parsed < puzzle.answer ? "too low" : "too high";
      setFeedback(state, "error", `Not quite (${parsed} is ${relation}). Try again!`);
    }
    return state;
  }

  return state;
}

function handleCodeAction(state, action) {
  if (state.status !== "playing") return state;

  if (action.type === "setProgram") {
    const src = typeof action.code === "string" ? action.code : "";
    state.code.program = clampText(src, MAX_PROGRAM_LEN);
    if (src.length > MAX_PROGRAM_LEN) {
      state.code.compileError = `Program exceeds ${MAX_PROGRAM_LEN} characters.`;
      state.code.instructionCount = 0;
      setFeedback(state, "error", state.code.compileError);
      return state;
    }
    if (!src.trim()) {
      state.code.compileError = null;
      state.code.instructionCount = 0;
      return state;
    }
    const parsed = parseRoboScript(state.code.program, state.code.maxLines);
    state.code.compileError = parsed.error ? clampText(parsed.error, MAX_MESSAGE_LEN) : null;
    state.code.instructionCount = parsed.instructionCount;
    if (!parsed.ok) {
      setFeedback(state, "error", state.code.compileError);
    } else {
      setFeedback(state, "info", `Compiled ${parsed.instructionCount} instruction(s). Ready to run.`);
    }
    return state;
  }

  if (action.type === "run") {
    if (state.levelCleared) {
      setFeedback(state, "info", "Level already cleared! Dispatch 'next' to continue.");
      return state;
    }
    if (action.code !== undefined) {
      if (typeof action.code !== "string") {
        state.code.compileError = "Program must be a string.";
        setFeedback(state, "error", state.code.compileError);
        return state;
      }
      if (action.code.length > MAX_PROGRAM_LEN) {
        state.code.program = clampText(action.code, MAX_PROGRAM_LEN);
        state.code.compileError = `Program exceeds ${MAX_PROGRAM_LEN} characters.`;
        state.code.instructionCount = 0;
        setFeedback(state, "error", state.code.compileError);
        return state;
      }
      state.code.program = action.code;
    }

    state.attempts++;
    state.totalAttempts++;
    resetCodeRobot(state.code);

    const parsed = parseRoboScript(state.code.program, state.code.maxLines);
    state.code.compileError = parsed.error ? clampText(parsed.error, MAX_MESSAGE_LEN) : null;
    state.code.instructionCount = parsed.instructionCount;

    if (!parsed.ok) {
      setFeedback(state, "error", state.code.compileError);
      return state;
    }

    const result = executeRoboScript(state.code, parsed.ast);
    if (result.wonLevel) {
      state.levelCleared = true;
      if (!state.solvedLevels.includes(state.level)) {
        state.solvedLevels.push(state.level);
      }
      const parBonus = parsed.instructionCount <= state.code.parInstructions ? 25 : 0;
      const gained = Math.max(25, 100 + parBonus - (state.attempts - 1) * 10 - state.hintsUsed * 20);
      state.score += gained;
      if (state.level >= state.maxLevel) {
        state.status = "won";
        setFeedback(
          state,
          "success",
          `All ${state.maxLevel} RoboScript levels solved! Final score: ${state.score}.`,
          state.code.explanation
        );
      } else {
        setFeedback(
          state,
          "success",
          `Goal reached (+${gained} pts)! Dispatch 'next' for Level ${state.level + 1}.`,
          state.code.explanation
        );
      }
    } else if (result.runtimeError) {
      state.code.runtimeError = clampText(result.runtimeError, MAX_MESSAGE_LEN);
      setFeedback(state, "error", state.code.runtimeError);
    } else if (result.onGoal && state.code.robot.gemsCollected < state.code.map.totalGems) {
      setFeedback(
        state,
        "error",
        `Reached goal, but collected ${state.code.robot.gemsCollected}/${state.code.map.totalGems} gems!`
      );
    } else {
      setFeedback(
        state,
        "error",
        `Stopped at (${state.code.robot.x}, ${state.code.robot.y}) without reaching the goal G.`
      );
    }
    return state;
  }

  return state;
}

export function step(state, action) {
  if (!validate(state) || !isPlainObject(action) || typeof action.type !== "string") {
    return state;
  }
  if (handleCommonAction(state, action)) {
    return state;
  }
  if (state.id === "math") {
    return handleMathAction(state, action);
  }
  return handleCodeAction(state, action);
}

export function validate(state) {
  if (!isPlainObject(state)) return false;
  if (state.version !== VERSION) return false;
  if (state.id !== "math" && state.id !== "code") return false;
  if (!isIntInRange(state.seed, 0, 0xffffffff)) return false;
  if (!isIntInRange(state.rngState, 0, 0xffffffff)) return false;
  if (state.status !== "playing" && state.status !== "won") return false;

  const expectedMax = state.id === "math" ? MATH_MAX_LEVEL : CODE_MAX_LEVEL;
  if (state.maxLevel !== expectedMax) return false;
  if (!isIntInRange(state.level, 1, state.maxLevel)) return false;
  if (!isIntInRange(state.score, 0, 1_000_000)) return false;
  if (typeof state.levelCleared !== "boolean") return false;
  if (!isIntInRange(state.attempts, 0, 100_000)) return false;
  if (!isIntInRange(state.totalAttempts, 0, 1_000_000)) return false;
  if (!isIntInRange(state.hintsUsed, 0, 10)) return false;
  if (!isIntInRange(state.totalHintsUsed, 0, 100)) return false;

  if (!Array.isArray(state.solvedLevels) || state.solvedLevels.length > state.maxLevel) return false;
  const seenLevels = new Set();
  for (const lvl of state.solvedLevels) {
    if (!isIntInRange(lvl, 1, state.maxLevel) || seenLevels.has(lvl)) return false;
    seenLevels.add(lvl);
  }

  if (typeof state.message !== "string" || state.message.length > MAX_MESSAGE_LEN) return false;
  if (!isPlainObject(state.lastFeedback)) return false;
  if (!VALID_FEEDBACK_KINDS.has(state.lastFeedback.kind)) return false;
  if (typeof state.lastFeedback.text !== "string" || state.lastFeedback.text.length > MAX_FEEDBACK_LEN) return false;
  if (
    state.lastFeedback.explanation !== undefined &&
    (typeof state.lastFeedback.explanation !== "string" || state.lastFeedback.explanation.length > MAX_EXPLANATION_LEN)
  ) {
    return false;
  }

  if (state.id === "math") {
    if (state.code !== undefined) return false;
    const m = state.math;
    if (!isPlainObject(m)) return false;
    if (typeof m.input !== "string" || m.input.length > MAX_INPUT_LEN) return false;
    const p = m.puzzle;
    if (!isPlainObject(p)) return false;
    if (!VALID_CATEGORIES.has(p.category)) return false;
    if (typeof p.title !== "string" || p.title.length === 0 || p.title.length > MAX_TITLE_LEN) return false;
    if (typeof p.prompt !== "string" || p.prompt.length === 0 || p.prompt.length > MAX_PROMPT_LEN) return false;
    if (typeof p.answer !== "number" || !Number.isSafeInteger(p.answer)) return false;
    if (!Array.isArray(p.hints) || p.hints.length < 1 || p.hints.length > 4) return false;
    for (const h of p.hints) {
      if (typeof h !== "string" || h.length > MAX_HINT_LEN) return false;
    }
    if (typeof p.explanation !== "string" || p.explanation.length > MAX_EXPLANATION_LEN) return false;
    if (!isPlainObject(p.data)) return false;
    return true;
  }

  // id === "code"
  if (state.math !== undefined) return false;
  const c = state.code;
  if (!isPlainObject(c)) return false;
  if (typeof c.title !== "string" || c.title.length === 0 || c.title.length > MAX_TITLE_LEN) return false;
  if (typeof c.prompt !== "string" || c.prompt.length === 0 || c.prompt.length > MAX_PROMPT_LEN) return false;
  if (typeof c.program !== "string" || c.program.length > MAX_PROGRAM_LEN) return false;
  if (!isIntInRange(c.maxLines, 1, MAX_PROGRAM_LINES)) return false;
  if (!isIntInRange(c.maxSteps, 1, 500)) return false;
  if (!isIntInRange(c.parInstructions, 1, MAX_PROGRAM_LINES)) return false;
  if (!isIntInRange(c.instructionCount, 0, MAX_PROGRAM_LINES)) return false;
  if (!Array.isArray(c.hints) || c.hints.length < 1 || c.hints.length > 4) return false;
  for (const h of c.hints) {
    if (typeof h !== "string" || h.length > MAX_HINT_LEN) return false;
  }
  if (typeof c.explanation !== "string" || c.explanation.length > MAX_EXPLANATION_LEN) return false;

  const map = c.map;
  if (!isPlainObject(map)) return false;
  if (!isIntInRange(map.width, 3, 16) || !isIntInRange(map.height, 3, 16)) return false;
  if (!Array.isArray(map.tiles) || map.tiles.length !== map.height) return false;
  let gemCount = 0;
  for (const row of map.tiles) {
    if (typeof row !== "string" || row.length !== map.width) return false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch !== "." && ch !== "#" && ch !== "S" && ch !== "G" && ch !== "*") return false;
      if (ch === "*") gemCount++;
    }
  }
  if (map.totalGems !== gemCount) return false;

  const start = c.start;
  if (!isPlainObject(start)) return false;
  if (!isIntInRange(start.x, 0, map.width - 1) || !isIntInRange(start.y, 0, map.height - 1)) return false;
  if (!isIntInRange(start.dir, 0, 3)) return false;
  if (map.tiles[start.y][start.x] === "#") return false;

  const robot = c.robot;
  if (!isPlainObject(robot)) return false;
  if (!isIntInRange(robot.x, 0, map.width - 1) || !isIntInRange(robot.y, 0, map.height - 1)) return false;
  if (!isIntInRange(robot.dir, 0, 3)) return false;
  if (!isIntInRange(robot.gemsCollected, 0, map.totalGems)) return false;
  if (!Array.isArray(robot.collected) || robot.collected.length !== robot.gemsCollected) return false;
  for (const key of robot.collected) {
    if (typeof key !== "string" || key.length > 16) return false;
  }
  if (!isIntInRange(robot.stepCount, 0, c.maxSteps)) return false;

  if (c.compileError !== null && (typeof c.compileError !== "string" || c.compileError.length > MAX_MESSAGE_LEN)) {
    return false;
  }
  if (c.runtimeError !== null && (typeof c.runtimeError !== "string" || c.runtimeError.length > MAX_MESSAGE_LEN)) {
    return false;
  }

  if (!Array.isArray(c.trace) || c.trace.length === 0 || c.trace.length > c.maxSteps + 1) return false;
  for (const frame of c.trace) {
    if (!isPlainObject(frame)) return false;
    if (!isIntInRange(frame.x, 0, map.width - 1) || !isIntInRange(frame.y, 0, map.height - 1)) return false;
    if (!isIntInRange(frame.dir, 0, 3)) return false;
    if (!isIntInRange(frame.line, 0, MAX_PROGRAM_LINES * 10)) return false;
    if (typeof frame.cmd !== "string" || !VALID_TRACE_CMDS.has(frame.cmd)) return false;
  }

  return true;
}
