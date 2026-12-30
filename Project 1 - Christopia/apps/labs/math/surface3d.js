import { normalizeSeed } from "../seed.js";
import { fmt, clampRange, clampInt, parseKeyValues, parseNumberList } from "./helpers.js";
import { compileRealExpr } from "./expressions.js";

export function run(input, seed = 0) {
  const kv = parseKeyValues(input);
  const expr = kv["f(x, y)"] || kv["f(x,y)"] || kv.f || kv.z || kv._bare;
  if (!expr) throw new Error("Provide a surface formula like f(x, y) = sin(x) * cos(y).");
  const fn = compileRealExpr(expr);

  const [xMin, xMax] = kv.xrange ? parseNumberList(kv.xrange, 2, "xRange") : [-3, 3];
  const [yMin, yMax] = kv.yrange ? parseNumberList(kv.yrange, 2, "yRange") : [-3, 3];
  clampRange(xMin, -100, 100, "xMin");
  clampRange(xMax, -100, 100, "xMax");
  clampRange(yMin, -100, 100, "yMin");
  clampRange(yMax, -100, 100, "yMax");
  if (!(xMin < xMax) || !(yMin < yMax)) {
    throw new RangeError("xRange and yRange must satisfy min < max.");
  }

  const grid = clampInt(kv.grid ? Number(kv.grid) : 14, 4, 32, "grid");
  const frameCount = clampInt(kv.frames ? Number(kv.frames) : 12, 1, 36, "frames");
  const phaseOffset = (normalizeSeed(seed) % 360) * (Math.PI / 180) * 0; // deterministic; rotation starts at 0

  const xs = Array.from({ length: grid }, (_, i) => xMin + ((xMax - xMin) * i) / (grid - 1));
  const ys = Array.from({ length: grid }, (_, j) => yMin + ((yMax - yMin) * j) / (grid - 1));

  let zMin = Infinity;
  let zMax = -Infinity;
  let zSum = 0;
  let validCount = 0;
  const baseGrid = ys.map((y) =>
    xs.map((x) => {
      const z = fn({ x, y });
      if (typeof z === "number" && Number.isFinite(z) && Math.abs(z) <= 1e6) {
        if (z < zMin) zMin = z;
        if (z > zMax) zMax = z;
        zSum += z;
        validCount++;
        return [x, y, z];
      }
      return null;
    }),
  );

  if (validCount === 0) {
    throw new Error("Surface function produced no finite values on the given domain.");
  }
  const zMean = zSum / validCount;

  const frames = [];
  for (let k = 0; k < frameCount; k++) {
    const angle = phaseOffset + (2 * Math.PI * k) / frameCount;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const rot = (pt) => [pt[0] * ca - pt[1] * sa, pt[0] * sa + pt[1] * ca, pt[2]];

    const points = [];
    const lines = [];
    const rotated = baseGrid.map((row) =>
      row.map((pt) => {
        if (!pt) return null;
        const r = rot(pt);
        points.push(r);
        return r;
      }),
    );

    for (let j = 0; j < grid; j++) {
      let seg = [];
      for (let i = 0; i < grid; i++) {
        if (rotated[j][i]) seg.push(rotated[j][i]);
        else {
          if (seg.length >= 2) lines.push(seg);
          seg = [];
        }
      }
      if (seg.length >= 2) lines.push(seg);
    }
    for (let i = 0; i < grid; i++) {
      let seg = [];
      for (let j = 0; j < grid; j++) {
        if (rotated[j][i]) seg.push(rotated[j][i]);
        else {
          if (seg.length >= 2) lines.push(seg);
          seg = [];
        }
      }
      if (seg.length >= 2) lines.push(seg);
    }

    frames.push({
      title: `Surface Frame ${k + 1}/${frameCount}`,
      detail: `z = ${expr} rotated ${fmt((angle * 180) / Math.PI, 1)}°`,
      points,
      lines,
      table: [
        ["Metric", "Value"],
        ["Grid", `${grid}x${grid}`],
        ["zMin", fmt(zMin)],
        ["zMax", fmt(zMax)],
        ["zMean", fmt(zMean)],
        ["Angle (deg)", fmt((angle * 180) / Math.PI, 1)],
      ],
    });
  }
  return frames;
}
