import { fmt, clampRange, clampInt, parseKeyValues } from "./helpers.js";

const MAX_LSYSTEM_LEN = 12000;
const MAX_LSYSTEM_SEGMENTS = 6000;

export function run(input, _seed = 0) {
  const kv = parseKeyValues(input);
  const axiom = kv.axiom;
  if (!axiom) throw new Error("Provide an axiom (e.g. axiom = F).");
  const angleDeg = clampRange(kv.angle !== undefined ? Number(kv.angle) : 90, -360, 360, "angle");
  const iterations = clampInt(kv.iterations !== undefined ? Number(kv.iterations) : 3, 0, 6, "iterations");

  const rules = {};
  if (kv.rules) {
    for (const part of kv.rules.split(";")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const arrow = trimmed.indexOf("->");
      if (arrow === -1) throw new Error(`Invalid rule "${trimmed}". Use A -> B.`);
      const lhs = trimmed.slice(0, arrow).trim();
      const rhs = trimmed.slice(arrow + 2).trim();
      if (lhs.length !== 1) throw new Error(`Rule LHS "${lhs}" must be a single character.`);
      rules[lhs] = rhs;
    }
  }

  const angleRad = (angleDeg * Math.PI) / 180;
  const frames = [];
  let current = axiom;

  for (let gen = 0; gen <= iterations; gen++) {
    let x = 0;
    let y = 0;
    let heading = Math.PI / 2;
    const stack = [];
    const lines = [];
    const points = [[0, 0]];
    let minX = 0;
    let maxX = 0;
    let minY = 0;
    let maxY = 0;

    for (const ch of current) {
      if (ch === "F" || ch === "G") {
        const nx = x + Math.cos(heading);
        const ny = y + Math.sin(heading);
        if (lines.length >= MAX_LSYSTEM_SEGMENTS) {
          throw new RangeError(`L-system segment count exceeds bound (${MAX_LSYSTEM_SEGMENTS}).`);
        }
        lines.push([
          [x, y],
          [nx, ny],
        ]);
        x = nx;
        y = ny;
        points.push([x, y]);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      } else if (ch === "f") {
        x += Math.cos(heading);
        y += Math.sin(heading);
      } else if (ch === "+") {
        heading += angleRad;
      } else if (ch === "-") {
        heading -= angleRad;
      } else if (ch === "[") {
        stack.push({ x, y, heading });
      } else if (ch === "]") {
        const top = stack.pop();
        if (top) {
          x = top.x;
          y = top.y;
          heading = top.heading;
        }
      }
    }

    frames.push({
      title: `L-System Gen ${gen}/${iterations}`,
      detail: `Length ${current.length}, ${lines.length} segments`,
      points,
      lines,
      table: [
        ["Metric", "Value"],
        ["Generation", String(gen)],
        ["String Length", String(current.length)],
        ["Segments", String(lines.length)],
        ["Width", fmt(maxX - minX)],
        ["Height", fmt(maxY - minY)],
      ],
    });

    if (gen < iterations) {
      let next = "";
      for (const ch of current) {
        next += Object.hasOwn(rules, ch) ? rules[ch] : ch;
        if (next.length > MAX_LSYSTEM_LEN) {
          throw new RangeError(`L-system string length exceeds bound (${MAX_LSYSTEM_LEN}) at generation ${gen + 1}.`);
        }
      }
      current = next;
    }
  }
  return frames;
}
