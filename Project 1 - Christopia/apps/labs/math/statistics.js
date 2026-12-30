import { createRng } from "../seed.js";
import { fmt, clampRange, clampInt, parseKeyValues } from "./helpers.js";

export function run(input, seed = 0) {
  const kv = parseKeyValues(input);
  const dist = (kv.dist || "normal").toLowerCase();
  if (!["normal", "uniform", "exponential"].includes(dist)) {
    throw new Error('Distribution must be "normal", "uniform", or "exponential".');
  }
  const samplesCount = clampInt(kv.samples !== undefined ? Number(kv.samples) : 120, 10, 1000, "samples");
  const bins = clampInt(kv.bins !== undefined ? Number(kv.bins) : 10, 3, 30, "bins");
  const mean = clampRange(kv.mean !== undefined ? Number(kv.mean) : 0, -1000, 1000, "mean");
  const std = clampRange(kv.std !== undefined ? Number(kv.std) : 1, 1e-4, 1000, "std");

  const rng = createRng(seed);
  const values = [];
  for (let i = 0; i < samplesCount; i++) {
    if (dist === "normal") {
      const u1 = Math.max(1e-12, rng());
      const u2 = rng();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      values.push(mean + std * z);
    } else if (dist === "uniform") {
      const half = std * Math.sqrt(3);
      values.push(mean + (2 * rng() - 1) * half);
    } else {
      const u = Math.max(1e-12, 1 - rng());
      values.push(-std * Math.log(u) + (mean - std));
    }
  }

  const frameCount = Math.min(8, samplesCount);
  const frames = [];
  for (let f = 1; f <= frameCount; f++) {
    const n = f === frameCount ? samplesCount : Math.max(2, Math.round((f * samplesCount) / frameCount));
    const slice = values.slice(0, n);
    let sum = 0;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const v of slice) {
      sum += v;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const sMean = sum / n;
    let varSum = 0;
    for (const v of slice) varSum += (v - sMean) ** 2;
    const sStd = Math.sqrt(varSum / (n - 1));

    const sorted = [...slice].sort((a, b) => a - b);
    const median =
      n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;

    const span = maxV > minV ? maxV - minV : 1;
    const binW = span / bins;
    const counts = new Array(bins).fill(0);
    for (const v of slice) {
      const b = Math.min(bins - 1, Math.floor((v - minV) / binW));
      counts[b]++;
    }

    const lines = counts.map((c, b) => {
      const x0 = minV + b * binW;
      const x1 = x0 + binW;
      const h = c / n;
      return [
        [x0, 0],
        [x0, h],
        [x1, h],
        [x1, 0],
        [x0, 0],
      ];
    });
    const points = counts.map((c, b) => [minV + (b + 0.5) * binW, c / n]);

    frames.push({
      title: `Statistics n = ${n}/${samplesCount}`,
      detail: `${dist}: mean = ${fmt(sMean)}, std = ${fmt(sStd)}`,
      points,
      lines,
      table: [
        ["Metric", "Value"],
        ["n", String(n)],
        ["Mean", fmt(sMean, 5)],
        ["StdDev", fmt(sStd, 5)],
        ["Median", fmt(median, 5)],
        ["Min", fmt(minV, 4)],
        ["Max", fmt(maxV, 4)],
      ],
    });
  }
  return frames;
}
