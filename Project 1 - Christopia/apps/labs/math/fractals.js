import { createRng } from "../seed.js";
import { clampRange, clampInt, parseKeyValues } from "./helpers.js";

export function run(input, seed = 0) {
  const kv = parseKeyValues(input);
  const type = (kv.type || "julia").toLowerCase();
  if (type !== "mandelbrot" && type !== "julia") {
    throw new Error('Fractal type must be "mandelbrot" or "julia".');
  }
  const cRe = clampRange(kv.cre !== undefined ? Number(kv.cre) : -0.7, -4, 4, "cRe");
  const cIm = clampRange(kv.cim !== undefined ? Number(kv.cim) : 0.27015, -4, 4, "cIm");
  const size = clampInt(kv.size !== undefined ? Number(kv.size) : 20, 8, 48, "size");
  const maxIter = clampInt(kv.maxiter !== undefined ? Number(kv.maxiter) : 32, 4, 128, "maxIter");

  const rng = createRng(seed);
  const probeRe = -0.5 + rng() * 0.6;
  const probeIm = -0.3 + rng() * 0.6;

  const escapeGrid = [];
  for (let j = 0; j < size; j++) {
    const y = -1.5 + (3 * j) / (size - 1);
    for (let i = 0; i < size; i++) {
      const x = -1.8 + (3.6 * i) / (size - 1);
      let zr = type === "mandelbrot" ? 0 : x;
      let zi = type === "mandelbrot" ? 0 : y;
      const kr = type === "mandelbrot" ? x : cRe;
      const ki = type === "mandelbrot" ? y : cIm;
      let iter = 0;
      while (zr * zr + zi * zi <= 4 && iter < maxIter) {
        const nr = zr * zr - zi * zi + kr;
        zi = 2 * zr * zi + ki;
        zr = nr;
        iter++;
      }
      escapeGrid.push({ x, y, iter });
    }
  }

  // Probe orbit
  const orbit = [];
  let ozr = type === "mandelbrot" ? 0 : probeRe;
  let ozi = type === "mandelbrot" ? 0 : probeIm;
  const okr = type === "mandelbrot" ? probeRe : cRe;
  const oki = type === "mandelbrot" ? probeIm : cIm;
  orbit.push([ozr, ozi, 0]);
  for (let k = 1; k <= Math.min(20, maxIter); k++) {
    const nr = ozr * ozr - ozi * ozi + okr;
    ozi = 2 * ozr * ozi + oki;
    ozr = nr;
    if (!Number.isFinite(ozr) || !Number.isFinite(ozi) || ozr * ozr + ozi * ozi > 16) break;
    orbit.push([ozr, ozi, k / maxIter]);
  }

  const frameCount = Math.min(8, maxIter);
  const frames = [];
  for (let f = 1; f <= frameCount; f++) {
    const limit = Math.max(1, Math.round((f * maxIter) / frameCount));
    let escaped = 0;
    const points = escapeGrid.map((cell) => {
      const eff = Math.min(cell.iter, limit);
      if (cell.iter < limit) escaped++;
      return [cell.x, cell.y, eff / limit];
    });
    const bounded = escapeGrid.length - escaped;
    frames.push({
      title: `${type === "mandelbrot" ? "Mandelbrot" : "Julia"} Depth ${limit}/${maxIter}`,
      detail: `${bounded}/${escapeGrid.length} bounded points`,
      points,
      lines: orbit.length >= 2 ? [orbit] : [],
      table: [
        ["Metric", "Value"],
        ["Type", type],
        ["Iter Limit", String(limit)],
        ["Bounded", String(bounded)],
        ["Escaped", String(escaped)],
      ],
    });
  }
  return frames;
}
