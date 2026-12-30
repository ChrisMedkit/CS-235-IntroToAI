import { fmt, clampRange, clampInt, parseKeyValues } from "./helpers.js";
import { compileRealExpr } from "./expressions.js";

export function run(input, _seed = 0) {
  const kv = parseKeyValues(input);
  const expr = kv["f(x)"] || kv.f || kv._bare;
  if (!expr) throw new Error("Provide a function f(x) = ...");
  const fn = compileRealExpr(expr);

  const a = clampRange(kv.a !== undefined ? Number(kv.a) : 0, -100, 100, "a");
  const b = clampRange(kv.b !== undefined ? Number(kv.b) : 2, -100, 100, "b");
  if (!(a < b)) throw new RangeError("Integration bounds must satisfy a < b.");
  const x0 = clampRange(kv.x0 !== undefined ? Number(kv.x0) : (a + b) / 2, -100, 100, "x0");
  const n = clampInt(kv.n !== undefined ? Number(kv.n) : 12, 2, 64, "n");

  const h = 1e-5;
  const f0 = fn({ x: x0 });
  const df0 = (fn({ x: x0 + h }) - fn({ x: x0 - h })) / (2 * h);
  if (!Number.isFinite(f0) || !Number.isFinite(df0)) {
    throw new Error("Function or derivative is non-finite at x0.");
  }

  // Curve polyline
  const curveSamples = 48;
  const curve = [];
  for (let i = 0; i <= curveSamples; i++) {
    const x = a + ((b - a) * i) / curveSamples;
    const y = fn({ x });
    if (Number.isFinite(y)) curve.push([x, y]);
  }
  if (curve.length < 2) throw new Error("Function produced too few finite points on [a, b].");

  // Tangent segment
  const tanSpan = (b - a) * 0.25;
  const tangent = [
    [x0 - tanSpan, f0 - df0 * tanSpan],
    [x0 + tanSpan, f0 + df0 * tanSpan],
  ];

  // Simpson's rule with even M = max(2*n, 24)
  const simpsonN = n % 2 === 0 ? n : n + 1;
  const sH = (b - a) / simpsonN;
  let simpsonSum = fn({ x: a }) + fn({ x: b });
  for (let i = 1; i < simpsonN; i++) {
    const y = fn({ x: a + i * sH });
    simpsonSum += (i % 2 === 0 ? 2 : 4) * y;
  }
  const simpsonApprox = (simpsonSum * sH) / 3;

  // Animate progressive midpoint Riemann sum
  const dx = (b - a) / n;
  const frames = [];
  let runningSum = 0;
  const rects = [];
  for (let i = 0; i < n; i++) {
    const xL = a + i * dx;
    const xR = xL + dx;
    const xMid = (xL + xR) / 2;
    const yMid = fn({ x: xMid });
    if (!Number.isFinite(yMid)) throw new Error(`Non-finite value at x = ${fmt(xMid)}.`);
    runningSum += yMid * dx;
    rects.push([
      [xL, 0],
      [xL, yMid],
      [xR, yMid],
      [xR, 0],
      [xL, 0],
    ]);

    frames.push({
      title: `Riemann Step ${i + 1}/${n}`,
      detail: `Midpoint sum = ${fmt(runningSum, 5)}, Simpson = ${fmt(simpsonApprox, 5)}, f'(${fmt(x0)}) = ${fmt(df0, 5)}`,
      points: [[x0, f0], [xMid, yMid]],
      lines: [curve, tangent, ...rects],
      table: [
        ["Metric", "Value"],
        ["Subinterval", `${i + 1}/${n}`],
        ["xMid", fmt(xMid)],
        ["f(xMid)", fmt(yMid)],
        ["Riemann Sum", fmt(runningSum, 6)],
        ["Simpson Approx", fmt(simpsonApprox, 6)],
        ["f'(x0)", fmt(df0, 6)],
      ],
    });
  }
  return frames;
}
