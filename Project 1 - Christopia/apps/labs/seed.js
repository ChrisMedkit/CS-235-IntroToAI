/**
 * Normalize an integer seed for deterministic PRNG.
 * @param {number} [seed=0]
 * @returns {number}
 */
export function normalizeSeed(seed = 0) {
  const n = Number(seed);
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n) >>> 0;
}

/**
 * Deterministic 32-bit PRNG (Mulberry32).
 * @param {number} [seed=0]
 * @returns {() => number}
 */
export function createRng(seed = 0) {
  let state = normalizeSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
