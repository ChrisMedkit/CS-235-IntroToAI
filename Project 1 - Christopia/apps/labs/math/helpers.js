export function fmt(n, digits = 4) {
  if (!Number.isFinite(n)) return "NaN";
  const rounded = Math.abs(n) < 1e-12 ? 0 : Number(n.toFixed(digits));
  return String(rounded);
}

export function requireInputString(input) {
  if (typeof input !== "string" || !input.trim()) {
    throw new Error("Input must be a non-empty string.");
  }
}

export function clampRange(value, min, max, name) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a finite number between ${min} and ${max}.`);
  }
  return value;
}

export function clampInt(value, min, max, name) {
  if (!Number.isFinite(value) || Math.floor(value) !== value || value < min || value > max) {
    throw new RangeError(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

/**
 * Parse key=value (or key: value) configuration lines.
 * @param {string} input
 * @returns {Record<string, string>}
 */
export function parseKeyValues(input) {
  requireInputString(input);
  const out = {};
  const lines = input.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    const colIdx = line.indexOf(":");
    let sep = -1;
    if (eqIdx !== -1 && colIdx !== -1) sep = Math.min(eqIdx, colIdx);
    else sep = eqIdx !== -1 ? eqIdx : colIdx;
    if (sep === -1) {
      if (!out._bare) out._bare = line;
      continue;
    }
    const key = line.slice(0, sep).trim().toLowerCase();
    const val = line.slice(sep + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

export function parseNumberList(str, expectedLen, name) {
  const parts = str
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (expectedLen != null && parts.length !== expectedLen) {
    throw new Error(`${name} requires ${expectedLen} numbers, got ${parts.length}.`);
  }
  if (!parts.length) throw new Error(`${name} cannot be empty.`);
  return parts.map((p) => {
    const v = Number(p);
    if (!Number.isFinite(v)) throw new Error(`${name} has invalid number "${p}".`);
    return v;
  });
}
