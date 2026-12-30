import { fmt, clampRange, clampInt, parseKeyValues } from "./helpers.js";

export function run(input, _seed = 0) {
  const kv = parseKeyValues(input);
  const theorem = (kv.theorem || "sum_integers").toLowerCase();
  const frames = [];

  if (theorem === "sum_integers") {
    const n = clampInt(kv.n !== undefined ? Number(kv.n) : 8, 1, 30, "n");
    let lhs = 0;
    const points = [];
    const rects = [];
    for (let k = 1; k <= n; k++) {
      lhs += k;
      const rhs = (k * (k + 1)) / 2;
      points.push([k, lhs]);
      rects.push([
        [k - 1, 0],
        [k - 1, k],
        [k, k],
        [k, 0],
        [k - 1, 0],
      ]);
      frames.push({
        title: `Induction Step k = ${k}/${n}`,
        detail: `1 + ... + ${k} = ${lhs} = ${k}(${k}+1)/2`,
        points: [...points],
        lines: [...rects],
        table: [
          ["k", "LHS", "RHS", "Verified"],
          [String(k), String(lhs), String(rhs), String(lhs === rhs)],
        ],
      });
    }
    return frames;
  }

  if (theorem === "sum_odds") {
    const n = clampInt(kv.n !== undefined ? Number(kv.n) : 7, 1, 30, "n");
    let lhs = 0;
    const points = [];
    const lines = [];
    for (let k = 1; k <= n; k++) {
      lhs += 2 * k - 1;
      const rhs = k * k;
      points.push([k, lhs]);
      lines.push([
        [0, 0],
        [k, 0],
        [k, k],
        [0, k],
        [0, 0],
      ]);
      frames.push({
        title: `Odd Sum Step k = ${k}/${n}`,
        detail: `Sum of first ${k} odds = ${lhs} = ${k}^2`,
        points: [...points],
        lines: [...lines],
        table: [
          ["k", "LHS", "RHS", "Verified"],
          [String(k), String(lhs), String(rhs), String(lhs === rhs)],
        ],
      });
    }
    return frames;
  }

  if (theorem === "geometric_half") {
    const n = clampInt(kv.n !== undefined ? Number(kv.n) : 6, 1, 20, "n");
    let lhs = 0;
    const points = [];
    const lines = [
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ],
    ];
    for (let k = 1; k <= n; k++) {
      lhs += Math.pow(2, -k);
      const rhs = 1 - Math.pow(2, -k);
      points.push([k, lhs]);
      lines.push([
        [0, 0],
        [lhs, 0],
        [lhs, 1],
        [0, 1],
        [0, 0],
      ]);
      frames.push({
        title: `Geometric Sum k = ${k}/${n}`,
        detail: `Sum(2^-i) = ${fmt(lhs, 6)} = 1 - 2^-${k}`,
        points: [...points],
        lines: [...lines],
        table: [
          ["k", "LHS", "RHS", "Verified"],
          [String(k), fmt(lhs, 6), fmt(rhs, 6), String(Math.abs(lhs - rhs) < 1e-12)],
        ],
      });
    }
    return frames;
  }

  if (theorem === "pythagorean") {
    const a = clampRange(kv.a !== undefined ? Number(kv.a) : 3, 0.1, 100, "a");
    const b = clampRange(kv.b !== undefined ? Number(kv.b) : 4, 0.1, 100, "b");
    const c = Math.hypot(a, b);
    const tri = [
      [0, 0],
      [a, 0],
      [0, b],
      [0, 0],
    ];
    const sqA = [
      [0, 0],
      [a, 0],
      [a, -a],
      [0, -a],
      [0, 0],
    ];
    const sqB = [
      [0, 0],
      [0, b],
      [-b, b],
      [-b, 0],
      [0, 0],
    ];
    const sqC = [
      [a, 0],
      [0, b],
      [b, a + b],
      [a + b, a],
      [a, 0],
    ];
    return [
      {
        title: "Pythagorean Triangle",
        detail: `Right triangle with legs a=${fmt(a)}, b=${fmt(b)}, c=${fmt(c)}`,
        points: tri.slice(0, 3),
        lines: [tri],
        table: [
          ["Side", "Length", "Area"],
          ["a", fmt(a), fmt(a * a)],
          ["b", fmt(b), fmt(b * b)],
        ],
      },
      {
        title: "Pythagorean Area Proof",
        detail: `a^2 + b^2 = ${fmt(a * a + b * b)} = c^2`,
        points: tri.slice(0, 3),
        lines: [tri, sqA, sqB, sqC],
        table: [
          ["Expression", "Value", "Verified"],
          ["a^2 + b^2", fmt(a * a + b * b), "true"],
          ["c^2", fmt(c * c), String(Math.abs(a * a + b * b - c * c) < 1e-10)],
        ],
      },
    ];
  }

  throw new Error(`Unknown theorem "${theorem}". Use sum_integers, sum_odds, geometric_half, or pythagorean.`);
}
