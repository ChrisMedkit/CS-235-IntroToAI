import { fmt, clampInt, parseKeyValues, parseNumberList } from "./helpers.js";
import { compileComplexExpr } from "./expressions.js";

export function run(input, _seed = 0) {
  const kv = parseKeyValues(input);
  const expr = kv.w || kv["f(z)"] || kv._bare;
  if (!expr) throw new Error("Provide a complex mapping like w = z^2.");
  const fn = compileComplexExpr(expr);

  const [xMin, xMax] = kv.xrange ? parseNumberList(kv.xrange, 2, "xRange") : [-1.5, 1.5];
  const [yMin, yMax] = kv.yrange ? parseNumberList(kv.yrange, 2, "yRange") : [-1.5, 1.5];
  if (!(xMin < xMax) || !(yMin < yMax)) throw new RangeError("xRange and yRange must satisfy min < max.");
  const grid = clampInt(kv.grid ? Number(kv.grid) : 9, 3, 20, "grid");
  const frameCount = clampInt(kv.frames ? Number(kv.frames) : 10, 2, 24, "frames");

  const zGrid = [];
  const wGrid = [];
  for (let j = 0; j < grid; j++) {
    const y = yMin + ((yMax - yMin) * j) / (grid - 1);
    const zRow = [];
    const wRow = [];
    for (let i = 0; i < grid; i++) {
      const x = xMin + ((xMax - xMin) * i) / (grid - 1);
      const z = { re: x, im: y };
      const w = fn(z);
      zRow.push(z);
      wRow.push(
        Number.isFinite(w.re) && Number.isFinite(w.im) && Math.hypot(w.re, w.im) <= 50 ? w : null,
      );
    }
    zGrid.push(zRow);
    wGrid.push(wRow);
  }

  const frames = [];
  for (let k = 0; k < frameCount; k++) {
    const t = k / (frameCount - 1);
    const points = [];
    const mapped = zGrid.map((row, j) =>
      row.map((z, i) => {
        const w = wGrid[j][i];
        if (!w) return null;
        const pt = [(1 - t) * z.re + t * w.re, (1 - t) * z.im + t * w.im];
        points.push(pt);
        return pt;
      }),
    );
    if (!points.length) throw new Error("Complex mapping produced no finite bounded points.");

    const lines = [];
    for (let j = 0; j < grid; j++) {
      let seg = [];
      for (let i = 0; i < grid; i++) {
        if (mapped[j][i]) seg.push(mapped[j][i]);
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
        if (mapped[j][i]) seg.push(mapped[j][i]);
        else {
          if (seg.length >= 2) lines.push(seg);
          seg = [];
        }
      }
      if (seg.length >= 2) lines.push(seg);
    }

    const center = fn({ re: (xMin + xMax) / 2, im: (yMin + yMax) / 2 });
    frames.push({
      title: `Complex Morph t = ${fmt(t, 2)}`,
      detail: `w = (1 - t)z + t(${expr})`,
      points,
      lines,
      table: [
        ["Metric", "Value"],
        ["t", fmt(t, 2)],
        ["Points", String(points.length)],
        ["Center f(z0)", `${fmt(center.re)} + ${fmt(center.im)}i`],
      ],
    });
  }
  return frames;
}
