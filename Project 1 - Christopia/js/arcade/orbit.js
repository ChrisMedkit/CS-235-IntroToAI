/**
 * @fileoverview Pure deterministic N-body orbital sandbox simulation engine.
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
 *   seed: number,                 // integer seed used for preset generation
 *   rngState: number,             // uint32 PRNG state for deterministic replay
 *   time: number,                 // elapsed simulation time >= 0
 *   tickCount: number,            // integer number of tick actions applied >= 0
 *   nextBodyId: number,           // monotonically increasing integer for body IDs
 *   G: number,                    // gravitational constant > 0 (default 1)
 *   softening: number,            // Plummer softening length >= 0 (default 0.5)
 *   maxSubStep: number,           // max symplectic substep dt > 0 (default 0.02)
 *   maxTrailLength: number,       // max trail points stored per body >= 0 (default 120)
 *   boundaryMode: "bounce" | "wrap" | "remove" | "none", // default "bounce"
 *   restitution: number,          // boundary bounce restitution in [0, 1] (default 1)
 *   bounds: { minX: number, maxX: number, minY: number, maxY: number },
 *   paused: boolean,              // when true, `tick` is a no-op
 *   preset: string,               // name of last loaded preset
 *   stats: {
 *     merges: number,             // total collision merges occurred >= 0
 *     escaped: number,            // bodies removed by "remove" boundary >= 0
 *   },
 *   energy: {
 *     kinetic: number,
 *     potential: number,
 *     total: number,
 *   },
 *   bodies: Array<{
 *     id: number,                 // unique integer >= 1
 *     name: string,
 *     x: number,
 *     y: number,
 *     vx: number,
 *     vy: number,
 *     mass: number,               // > 0
 *     radius: number,             // > 0
 *     color: string,
 *     fixed: boolean,             // if true, body does not accelerate or move
 *     trail: Array<{ x: number, y: number }>,
 *   }>
 * }
 *
 * ============================================================================
 * SUPPORTED ACTIONS
 * ============================================================================
 * - { type: "tick", dt?: number }
 *     Advances simulation by `dt` (default 1/60, clamped to [0, 2]) using
 *     symplectic Velocity Verlet sub-stepping, collision merging, boundary
 *     handling, and trail recording.
 * - { type: "addBody", body: { x, y, vx?, vy?, mass?, radius?, color?, name?, fixed? } }
 *     Adds a body (clamped into bounds if needed) and updates energy.
 * - { type: "removeBody", id: number }
 *     Removes the body with matching `id` and updates energy.
 * - { type: "updateBody", id: number, patch: { x?, y?, vx?, vy?, mass?, radius?, color?, name?, fixed? } }
 *     Updates editable properties of body `id` and recomputes energy.
 * - { type: "launch", x, y, vx?, vy?, fromX?, fromY?, toX?, toY?, speedScale?, mass?, radius?, color?, name? }
 *     Spawns a new body at (x, y) with velocity (vx, vy), or computed from
 *     slingshot drag (fromX, fromY) -> (toX, toY) scaled by `speedScale` (default 0.05).
 * - { type: "preset", name: "solar"|"binary"|"figure8"|"ring"|"collision"|"empty", seed?: number }
 *     Resets state to a named deterministic preset.
 * - { type: "clear" }
 *     Removes all bodies and resets time, tickCount, stats, and energy.
 * - { type: "clearTrails" }
 *     Empties all body trails.
 * - { type: "setConfig", G?, softening?, maxSubStep?, maxTrailLength?, boundaryMode?, restitution?, paused?, bounds? }
 *     Updates simulation configuration parameters.
 */

const VALID_BOUNDARY_MODES = new Set(["bounce", "wrap", "remove", "none"]);
const DEFAULT_COLORS = ["#facc15", "#38bdf8", "#fb7185", "#4ade80", "#c084fc", "#fb923c", "#e2e8f0"];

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

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function makeBody(state, opts = {}) {
  const id = state.nextBodyId++;
  const color = typeof opts.color === "string" && opts.color.length > 0
    ? opts.color
    : DEFAULT_COLORS[(id - 1) % DEFAULT_COLORS.length];
  const mass = isFiniteNum(opts.mass) && opts.mass > 0 ? opts.mass : 1;
  const radius = isFiniteNum(opts.radius) && opts.radius > 0
    ? opts.radius
    : clamp(Math.cbrt(mass) * 2.2, 2, 28);
  const fixed = Boolean(opts.fixed);
  let x = isFiniteNum(opts.x) ? opts.x : 0;
  let y = isFiniteNum(opts.y) ? opts.y : 0;
  if (state.boundaryMode === "bounce") {
    x = clamp(x, state.bounds.minX + radius, state.bounds.maxX - radius);
    y = clamp(y, state.bounds.minY + radius, state.bounds.maxY - radius);
  }
  return {
    id,
    name: typeof opts.name === "string" && opts.name.length > 0 ? opts.name : `Body ${id}`,
    x,
    y,
    vx: fixed ? 0 : (isFiniteNum(opts.vx) ? opts.vx : 0),
    vy: fixed ? 0 : (isFiniteNum(opts.vy) ? opts.vy : 0),
    mass,
    radius,
    color,
    fixed,
    trail: Array.isArray(opts.trail) ? opts.trail.map((p) => ({ x: p.x, y: p.y })) : [],
  };
}

function computeEnergy(state) {
  const { bodies, G, softening } = state;
  const eps2 = softening * softening;
  let kinetic = 0;
  let potential = 0;
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    if (!a.fixed) {
      kinetic += 0.5 * a.mass * (a.vx * a.vx + a.vy * a.vy);
    }
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy + eps2);
      if (dist > 0) {
        potential -= (G * a.mass * b.mass) / dist;
      }
    }
  }
  state.energy = {
    kinetic,
    potential,
    total: kinetic + potential,
  };
}

function computeAccelerations(state, ax, ay) {
  const { bodies, G, softening } = state;
  const n = bodies.length;
  const eps2 = softening * softening;
  for (let i = 0; i < n; i++) {
    ax[i] = 0;
    ay[i] = 0;
  }
  for (let i = 0; i < n; i++) {
    const a = bodies[i];
    for (let j = i + 1; j < n; j++) {
      const b = bodies[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const r2 = dx * dx + dy * dy + eps2;
      if (r2 === 0) continue;
      const invDist3 = 1 / (r2 * Math.sqrt(r2));
      const f = G * invDist3;
      if (!a.fixed) {
        ax[i] += dx * f * b.mass;
        ay[i] += dy * f * b.mass;
      }
      if (!b.fixed) {
        ax[j] -= dx * f * a.mass;
        ay[j] -= dy * f * a.mass;
      }
    }
  }
}

function resolveBoundaries(state) {
  const { bodies, bounds, boundaryMode, restitution } = state;
  if (boundaryMode === "none") return;

  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;

  for (let i = bodies.length - 1; i >= 0; i--) {
    const b = bodies[i];
    if (b.fixed) continue;

    if (boundaryMode === "remove") {
      if (
        b.x < bounds.minX || b.x > bounds.maxX ||
        b.y < bounds.minY || b.y > bounds.maxY
      ) {
        bodies.splice(i, 1);
        state.stats.escaped += 1;
      }
      continue;
    }

    if (boundaryMode === "wrap") {
      if (b.x < bounds.minX) b.x = bounds.maxX - ((bounds.minX - b.x) % width);
      else if (b.x > bounds.maxX) b.x = bounds.minX + ((b.x - bounds.maxX) % width);
      if (b.y < bounds.minY) b.y = bounds.maxY - ((bounds.minY - b.y) % height);
      else if (b.y > bounds.maxY) b.y = bounds.minY + ((b.y - bounds.maxY) % height);
      continue;
    }

    // "bounce"
    const minX = bounds.minX + b.radius;
    const maxX = bounds.maxX - b.radius;
    const minY = bounds.minY + b.radius;
    const maxY = bounds.maxY - b.radius;

    if (b.x < minX) {
      b.x = minX + (minX - b.x);
      if (b.x > maxX) b.x = minX;
      b.vx = Math.abs(b.vx) * restitution;
    } else if (b.x > maxX) {
      b.x = maxX - (b.x - maxX);
      if (b.x < minX) b.x = maxX;
      b.vx = -Math.abs(b.vx) * restitution;
    }

    if (b.y < minY) {
      b.y = minY + (minY - b.y);
      if (b.y > maxY) b.y = minY;
      b.vy = Math.abs(b.vy) * restitution;
    } else if (b.y > maxY) {
      b.y = maxY - (b.y - maxY);
      if (b.y < minY) b.y = maxY;
      b.vy = -Math.abs(b.vy) * restitution;
    }
  }
}

function resolveCollisions(state) {
  const { bodies } = state;
  let mergedAny = true;
  while (mergedAny) {
    mergedAny = false;
    outer: for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        if (dx * dx + dy * dy <= minDist * minDist) {
          // Primary body is fixed if either is fixed, else the heavier one
          const aPrimary = a.fixed ? true : b.fixed ? false : a.mass >= b.mass;
          const primary = aPrimary ? a : b;
          const secondary = aPrimary ? b : a;
          const totalMass = primary.mass + secondary.mass;

          if (!primary.fixed) {
            primary.x = (primary.x * primary.mass + secondary.x * secondary.mass) / totalMass;
            primary.y = (primary.y * primary.mass + secondary.y * secondary.mass) / totalMass;
            primary.vx = (primary.vx * primary.mass + secondary.vx * secondary.mass) / totalMass;
            primary.vy = (primary.vy * primary.mass + secondary.vy * secondary.mass) / totalMass;
          }
          primary.mass = totalMass;
          primary.radius = Math.cbrt(primary.radius ** 3 + secondary.radius ** 3);
          primary.fixed = primary.fixed || secondary.fixed;

          const removeIdx = aPrimary ? j : i;
          bodies.splice(removeIdx, 1);
          state.stats.merges += 1;
          mergedAny = true;
          break outer;
        }
      }
    }
  }
}

function recordTrails(state) {
  const limit = state.maxTrailLength;
  if (limit <= 0) return;
  for (const b of state.bodies) {
    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > limit) {
      b.trail.splice(0, b.trail.length - limit);
    }
  }
}

function loadPreset(state, name, seedOverride) {
  if (seedOverride !== undefined) {
    state.seed = normalizeSeed(seedOverride);
  }
  state.rngState = state.seed;
  state.time = 0;
  state.tickCount = 0;
  state.nextBodyId = 1;
  state.stats = { merges: 0, escaped: 0 };
  state.bodies = [];
  state.preset = name;

  if (name === "empty") {
    computeEnergy(state);
    return;
  }

  if (name === "binary") {
    // Two equal-mass stars in circular orbit about origin + circumbinary planet
    const mStar = 500;
    const sep = 80; // half-separation = 40
    const rHalf = sep / 2;
    const vStar = Math.sqrt((state.G * mStar) / (4 * rHalf));
    state.bodies.push(
      makeBody(state, { name: "Star A", x: -rHalf, y: 0, vx: 0, vy: -vStar, mass: mStar, radius: 14, color: "#fde047" }),
      makeBody(state, { name: "Star B", x: rHalf, y: 0, vx: 0, vy: vStar, mass: mStar, radius: 14, color: "#fb923c" })
    );
    const rPlanet = 220;
    const vPlanet = Math.sqrt((state.G * 2 * mStar) / rPlanet);
    const theta = nextRandom(state) * Math.PI * 2;
    state.bodies.push(
      makeBody(state, {
        name: "Circumbinary",
        x: Math.cos(theta) * rPlanet,
        y: Math.sin(theta) * rPlanet,
        vx: -Math.sin(theta) * vPlanet,
        vy: Math.cos(theta) * vPlanet,
        mass: 0.5,
        radius: 5,
        color: "#38bdf8",
      })
    );
    computeEnergy(state);
    return;
  }

  if (name === "figure8") {
    // Chenciner-Montgomery 3-body figure-8 scaled to sandbox units
    const scalePos = 120;
    const m = 400;
    const scaleVel = Math.sqrt((state.G * m) / scalePos);
    const x1 = 0.97000436 * scalePos;
    const y1 = -0.24308753 * scalePos;
    const vx3 = -0.93240737 * scaleVel;
    const vy3 = -0.86473146 * scaleVel;
    state.bodies.push(
      makeBody(state, { name: "Alpha", x: x1, y: y1, vx: -vx3 / 2, vy: -vy3 / 2, mass: m, radius: 9, color: "#38bdf8" }),
      makeBody(state, { name: "Beta", x: -x1, y: -y1, vx: -vx3 / 2, vy: -vy3 / 2, mass: m, radius: 9, color: "#fb7185" }),
      makeBody(state, { name: "Gamma", x: 0, y: 0, vx: vx3, vy: vy3, mass: m, radius: 9, color: "#4ade80" })
    );
    computeEnergy(state);
    return;
  }

  if (name === "ring") {
    const mStar = 1500;
    state.bodies.push(
      makeBody(state, { name: "Core", x: 0, y: 0, vx: 0, vy: 0, mass: mStar, radius: 18, color: "#facc15" })
    );
    const count = 12;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + nextRandom(state) * 0.15;
      const r = 130 + (nextRandom(state) - 0.5) * 40;
      const v = Math.sqrt((state.G * mStar) / r);
      state.bodies.push(
        makeBody(state, {
          name: `Moonlet ${i + 1}`,
          x: Math.cos(angle) * r,
          y: Math.sin(angle) * r,
          vx: -Math.sin(angle) * v,
          vy: Math.cos(angle) * v,
          mass: 0.25,
          radius: 3.5,
        })
      );
    }
    computeEnergy(state);
    return;
  }

  if (name === "collision") {
    state.bodies.push(
      makeBody(state, { name: "Impactor A", x: -120, y: 0, vx: 1.5, vy: 0, mass: 120, radius: 12, color: "#fb7185" }),
      makeBody(state, { name: "Impactor B", x: 120, y: 4, vx: -1.5, vy: 0, mass: 120, radius: 12, color: "#38bdf8" })
    );
    computeEnergy(state);
    return;
  }

  // Default: "solar"
  state.preset = "solar";
  const starMass = 1800;
  state.bodies.push(
    makeBody(state, { name: "Sol", x: 0, y: 0, vx: 0, vy: 0, mass: starMass, radius: 18, color: "#facc15" })
  );
  const planetSpecs = [
    { name: "Inner", r: 90, mass: 0.8, radius: 5, color: "#fb923c" },
    { name: "Terra", r: 165, mass: 2.0, radius: 6.5, color: "#38bdf8" },
    { name: "Outer", r: 260, mass: 5.0, radius: 8.5, color: "#c084fc" },
  ];
  for (const spec of planetSpecs) {
    const angle = nextRandom(state) * Math.PI * 2;
    const v = Math.sqrt((state.G * starMass) / spec.r);
    state.bodies.push(
      makeBody(state, {
        name: spec.name,
        x: Math.cos(angle) * spec.r,
        y: Math.sin(angle) * spec.r,
        vx: -Math.sin(angle) * v,
        vy: Math.cos(angle) * v,
        mass: spec.mass,
        radius: spec.radius,
        color: spec.color,
      })
    );
  }
  computeEnergy(state);
}

/**
 * Create a new orbital sandbox simulation state.
 * @param {number} [seed=1]
 * @returns {object}
 */
export function create(seed = 1) {
  const s = normalizeSeed(seed);
  const state = {
    version: 1,
    seed: s,
    rngState: s,
    time: 0,
    tickCount: 0,
    nextBodyId: 1,
    G: 1,
    softening: 0.5,
    maxSubStep: 0.02,
    maxTrailLength: 120,
    boundaryMode: "bounce",
    restitution: 1,
    bounds: { minX: -500, maxX: 500, minY: -500, maxY: 500 },
    paused: false,
    preset: "solar",
    stats: { merges: 0, escaped: 0 },
    energy: { kinetic: 0, potential: 0, total: 0 },
    bodies: [],
  };
  loadPreset(state, "solar", s);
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
      const rawDt = action.dt === undefined ? 1 / 60 : action.dt;
      if (!isFiniteNum(rawDt) || rawDt <= 0) return state;
      const dt = Math.min(rawDt, 2);
      const subSteps = Math.max(1, Math.ceil(dt / state.maxSubStep));
      const h = dt / subSteps;

      const ax = [];
      const ay = [];
      const axNext = [];
      const ayNext = [];

      for (let s = 0; s < subSteps; s++) {
        const bodies = state.bodies;
        const n = bodies.length;
        computeAccelerations(state, ax, ay);

        for (let i = 0; i < n; i++) {
          const b = bodies[i];
          if (b.fixed) continue;
          b.x += b.vx * h + 0.5 * ax[i] * h * h;
          b.y += b.vy * h + 0.5 * ay[i] * h * h;
        }

        computeAccelerations(state, axNext, ayNext);

        for (let i = 0; i < n; i++) {
          const b = bodies[i];
          if (b.fixed) continue;
          b.vx += 0.5 * (ax[i] + axNext[i]) * h;
          b.vy += 0.5 * (ay[i] + ayNext[i]) * h;
        }

        resolveCollisions(state);
        resolveBoundaries(state);
      }

      state.time += dt;
      state.tickCount += 1;
      recordTrails(state);
      computeEnergy(state);
      return state;
    }

    case "addBody": {
      const spec = action.body && typeof action.body === "object" ? action.body : action;
      if (!isFiniteNum(spec.x) || !isFiniteNum(spec.y)) return state;
      state.bodies.push(makeBody(state, spec));
      computeEnergy(state);
      return state;
    }

    case "launch": {
      const x = isFiniteNum(action.x) ? action.x : (isFiniteNum(action.fromX) ? action.fromX : 0);
      const y = isFiniteNum(action.y) ? action.y : (isFiniteNum(action.fromY) ? action.fromY : 0);
      let vx = isFiniteNum(action.vx) ? action.vx : 0;
      let vy = isFiniteNum(action.vy) ? action.vy : 0;
      if (
        !isFiniteNum(action.vx) &&
        !isFiniteNum(action.vy) &&
        isFiniteNum(action.fromX) &&
        isFiniteNum(action.fromY) &&
        isFiniteNum(action.toX) &&
        isFiniteNum(action.toY)
      ) {
        const scale = isFiniteNum(action.speedScale) ? action.speedScale : 0.05;
        vx = (action.fromX - action.toX) * scale;
        vy = (action.fromY - action.toY) * scale;
      }
      state.bodies.push(
        makeBody(state, {
          x,
          y,
          vx,
          vy,
          mass: action.mass,
          radius: action.radius,
          color: action.color,
          name: action.name,
          fixed: action.fixed,
        })
      );
      computeEnergy(state);
      return state;
    }

    case "removeBody": {
      const idx = state.bodies.findIndex((b) => b.id === action.id);
      if (idx !== -1) {
        state.bodies.splice(idx, 1);
        computeEnergy(state);
      }
      return state;
    }

    case "updateBody": {
      const body = state.bodies.find((b) => b.id === action.id);
      const patch = action.patch && typeof action.patch === "object" ? action.patch : null;
      if (!body || !patch) return state;
      if (isFiniteNum(patch.x)) body.x = patch.x;
      if (isFiniteNum(patch.y)) body.y = patch.y;
      if (isFiniteNum(patch.vx) && !body.fixed) body.vx = patch.vx;
      if (isFiniteNum(patch.vy) && !body.fixed) body.vy = patch.vy;
      if (isFiniteNum(patch.mass) && patch.mass > 0) body.mass = patch.mass;
      if (isFiniteNum(patch.radius) && patch.radius > 0) body.radius = patch.radius;
      if (typeof patch.color === "string" && patch.color.length > 0) body.color = patch.color;
      if (typeof patch.name === "string" && patch.name.length > 0) body.name = patch.name;
      if (typeof patch.fixed === "boolean") {
        body.fixed = patch.fixed;
        if (body.fixed) {
          body.vx = 0;
          body.vy = 0;
        }
      }
      resolveBoundaries(state);
      computeEnergy(state);
      return state;
    }

    case "preset": {
      const name = typeof action.name === "string" ? action.name : "solar";
      loadPreset(state, name, action.seed);
      return state;
    }

    case "clear": {
      state.bodies = [];
      state.time = 0;
      state.tickCount = 0;
      state.stats = { merges: 0, escaped: 0 };
      state.preset = "empty";
      computeEnergy(state);
      return state;
    }

    case "clearTrails": {
      for (const b of state.bodies) {
        b.trail = [];
      }
      return state;
    }

    case "setConfig": {
      if (isFiniteNum(action.G) && action.G > 0) state.G = action.G;
      if (isFiniteNum(action.softening) && action.softening >= 0) state.softening = action.softening;
      if (isFiniteNum(action.maxSubStep) && action.maxSubStep > 0) state.maxSubStep = action.maxSubStep;
      if (Number.isInteger(action.maxTrailLength) && action.maxTrailLength >= 0) {
        state.maxTrailLength = action.maxTrailLength;
        for (const b of state.bodies) {
          if (b.trail.length > state.maxTrailLength) {
            b.trail.splice(0, b.trail.length - state.maxTrailLength);
          }
        }
      }
      if (VALID_BOUNDARY_MODES.has(action.boundaryMode)) {
        state.boundaryMode = action.boundaryMode;
      }
      if (isFiniteNum(action.restitution) && action.restitution >= 0 && action.restitution <= 1) {
        state.restitution = action.restitution;
      }
      if (typeof action.paused === "boolean") {
        state.paused = action.paused;
      }
      if (action.bounds && typeof action.bounds === "object") {
        const { minX, maxX, minY, maxY } = action.bounds;
        if (isFiniteNum(minX) && isFiniteNum(maxX) && isFiniteNum(minY) && isFiniteNum(maxY) && minX < maxX && minY < maxY) {
          state.bounds = { minX, maxX, minY, maxY };
        }
      }
      computeEnergy(state);
      return state;
    }

    default:
      return state;
  }
}

/**
 * Validate an orbital sandbox state object.
 * @param {unknown} state
 * @returns {boolean}
 */
export function validate(state) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return false;
  if (state.version !== 1) return false;
  if (!Number.isInteger(state.seed) || state.seed < 0) return false;
  if (!Number.isInteger(state.rngState) || state.rngState < 0) return false;
  if (!isFiniteNum(state.time) || state.time < 0) return false;
  if (!Number.isInteger(state.tickCount) || state.tickCount < 0) return false;
  if (!Number.isInteger(state.nextBodyId) || state.nextBodyId < 1) return false;
  if (!isFiniteNum(state.G) || state.G <= 0) return false;
  if (!isFiniteNum(state.softening) || state.softening < 0) return false;
  if (!isFiniteNum(state.maxSubStep) || state.maxSubStep <= 0) return false;
  if (!Number.isInteger(state.maxTrailLength) || state.maxTrailLength < 0) return false;
  if (!VALID_BOUNDARY_MODES.has(state.boundaryMode)) return false;
  if (!isFiniteNum(state.restitution) || state.restitution < 0 || state.restitution > 1) return false;
  if (typeof state.paused !== "boolean") return false;
  if (typeof state.preset !== "string") return false;

  const b = state.bounds;
  if (!b || typeof b !== "object") return false;
  if (!isFiniteNum(b.minX) || !isFiniteNum(b.maxX) || !isFiniteNum(b.minY) || !isFiniteNum(b.maxY)) return false;
  if (b.minX >= b.maxX || b.minY >= b.maxY) return false;

  if (!state.stats || typeof state.stats !== "object") return false;
  if (!Number.isInteger(state.stats.merges) || state.stats.merges < 0) return false;
  if (!Number.isInteger(state.stats.escaped) || state.stats.escaped < 0) return false;

  if (!state.energy || typeof state.energy !== "object") return false;
  if (!isFiniteNum(state.energy.kinetic) || !isFiniteNum(state.energy.potential) || !isFiniteNum(state.energy.total)) {
    return false;
  }

  if (!Array.isArray(state.bodies)) return false;
  const seenIds = new Set();
  for (const body of state.bodies) {
    if (!body || typeof body !== "object") return false;
    if (!Number.isInteger(body.id) || body.id < 1 || seenIds.has(body.id)) return false;
    seenIds.add(body.id);
    if (typeof body.name !== "string" || typeof body.color !== "string") return false;
    if (typeof body.fixed !== "boolean") return false;
    if (!isFiniteNum(body.x) || !isFiniteNum(body.y) || !isFiniteNum(body.vx) || !isFiniteNum(body.vy)) return false;
    if (!isFiniteNum(body.mass) || body.mass <= 0) return false;
    if (!isFiniteNum(body.radius) || body.radius <= 0) return false;
    if (!Array.isArray(body.trail) || body.trail.length > state.maxTrailLength) return false;
    for (const pt of body.trail) {
      if (!pt || typeof pt !== "object" || !isFiniteNum(pt.x) || !isFiniteNum(pt.y)) return false;
    }
  }

  return true;
}
