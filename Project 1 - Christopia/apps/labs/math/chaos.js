import { fmt, clampRange, clampInt, parseKeyValues } from "./helpers.js";

export function run(input, _seed = 0) {
  const kv = parseKeyValues(input);
  const system = (kv.system || "lorenz").toLowerCase();

  if (system === "lorenz") {
    const sigma = clampRange(kv.sigma !== undefined ? Number(kv.sigma) : 10, 0.1, 100, "sigma");
    const rho = clampRange(kv.rho !== undefined ? Number(kv.rho) : 28, 0.1, 200, "rho");
    const beta = clampRange(kv.beta !== undefined ? Number(kv.beta) : 8 / 3, 0.1, 50, "beta");
    const steps = clampInt(kv.steps !== undefined ? Number(kv.steps) : 240, 10, 600, "steps");
    const dt = clampRange(kv.dt !== undefined ? Number(kv.dt) : 0.01, 1e-4, 0.05, "dt");

    let s1 = [1, 1, 1];
    let s2 = [1.0001, 1, 1];
    const t1 = [s1];
    const t2 = [s2];

    const deriv = ([x, y, z]) => [sigma * (y - x), x * (rho - z) - y, x * y - beta * z];
    const stepRk4 = (s) => {
      const k1 = deriv(s);
      const k2 = deriv([s[0] + 0.5 * dt * k1[0], s[1] + 0.5 * dt * k1[1], s[2] + 0.5 * dt * k1[2]]);
      const k3 = deriv([s[0] + 0.5 * dt * k2[0], s[1] + 0.5 * dt * k2[1], s[2] + 0.5 * dt * k2[2]]);
      const k4 = deriv([s[0] + dt * k3[0], s[1] + dt * k3[1], s[2] + dt * k3[2]]);
      return [
        s[0] + (dt / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
        s[1] + (dt / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]),
        s[2] + (dt / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]),
      ];
    };

    for (let i = 1; i <= steps; i++) {
      s1 = stepRk4(s1);
      s2 = stepRk4(s2);
      if (s1.some((v) => !Number.isFinite(v)) || s2.some((v) => !Number.isFinite(v))) {
        throw new RangeError(`Lorenz integration diverged at step ${i}.`);
      }
      t1.push(s1);
      t2.push(s2);
    }

    const frameCount = Math.min(16, steps);
    const frames = [];
    for (let f = 1; f <= frameCount; f++) {
      const idx = f === frameCount ? steps : Math.max(1, Math.round((f * steps) / frameCount));
      const p1 = t1[idx];
      const p2 = t2[idx];
      const sep = Math.hypot(p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]);
      frames.push({
        title: `Lorenz Step ${idx}/${steps}`,
        detail: `Separation ||dx|| = ${fmt(sep, 5)}`,
        points: [p1, p2],
        lines: [t1.slice(0, idx + 1), t2.slice(0, idx + 1)],
        table: [
          ["Metric", "Value"],
          ["Step", String(idx)],
          ["x1", fmt(p1[0])],
          ["y1", fmt(p1[1])],
          ["z1", fmt(p1[2])],
          ["Separation", fmt(sep, 6)],
        ],
      });
    }
    return frames;
  }

  if (system === "logistic") {
    const r = clampRange(kv.r !== undefined ? Number(kv.r) : 3.9, 0, 4, "r");
    let x1 = clampRange(kv.x0 !== undefined ? Number(kv.x0) : 0.2, 0, 1, "x0");
    let x2 = Math.min(1, x1 + 1e-4);
    const steps = clampInt(kv.steps !== undefined ? Number(kv.steps) : 80, 10, 400, "steps");

    const t1 = [[0, x1]];
    const t2 = [[0, x2]];
    for (let i = 1; i <= steps; i++) {
      x1 = r * x1 * (1 - x1);
      x2 = r * x2 * (1 - x2);
      t1.push([i, x1]);
      t2.push([i, x2]);
    }

    const frameCount = Math.min(12, steps);
    const frames = [];
    for (let f = 1; f <= frameCount; f++) {
      const idx = f === frameCount ? steps : Math.max(1, Math.round((f * steps) / frameCount));
      const sep = Math.abs(t1[idx][1] - t2[idx][1]);
      frames.push({
        title: `Logistic Step ${idx}/${steps}`,
        detail: `r = ${fmt(r)}, separation = ${fmt(sep, 5)}`,
        points: [t1[idx], t2[idx]],
        lines: [t1.slice(0, idx + 1), t2.slice(0, idx + 1)],
        table: [
          ["Metric", "Value"],
          ["Step", String(idx)],
          ["x1", fmt(t1[idx][1], 5)],
          ["x2", fmt(t2[idx][1], 5)],
          ["Separation", fmt(sep, 6)],
        ],
      });
    }
    return frames;
  }

  throw new Error(`Unknown chaos system "${system}". Use "lorenz" or "logistic".`);
}
