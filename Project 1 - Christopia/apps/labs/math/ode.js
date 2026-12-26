import { fmt, clampRange, clampInt, parseKeyValues } from "./helpers.js";
import { compileRealExpr } from "./expressions.js";

export function run(input, _seed = 0) {
  const kv = parseKeyValues(input);
  const dxExpr = kv.dx || kv["dx/dt"];
  const dyExpr = kv.dy || kv["dy/dt"];
  if (!dxExpr || !dyExpr) throw new Error("Provide both dx = ... and dy = ... equations.");

  const fx = compileRealExpr(dxExpr);
  const fy = compileRealExpr(dyExpr);
  let x = clampRange(kv.x0 !== undefined ? Number(kv.x0) : 1, -100, 100, "x0");
  let y = clampRange(kv.y0 !== undefined ? Number(kv.y0) : 0, -100, 100, "y0");
  const dt = clampRange(kv.dt !== undefined ? Number(kv.dt) : 0.05, 1e-4, 1, "dt");
  const steps = clampInt(kv.steps !== undefined ? Number(kv.steps) : 60, 4, 400, "steps");

  const traj = [[x, y]];
  const states = [{ t: 0, x, y, vx: fx({ x, y }), vy: fy({ x, y }) }];

  for (let s = 1; s <= steps; s++) {
    const k1x = fx({ x, y });
    const k1y = fy({ x, y });
    const k2x = fx({ x: x + 0.5 * dt * k1x, y: y + 0.5 * dt * k1y });
    const k2y = fy({ x: x + 0.5 * dt * k1x, y: y + 0.5 * dt * k1y });
    const k3x = fx({ x: x + 0.5 * dt * k2x, y: y + 0.5 * dt * k2y });
    const k3y = fy({ x: x + 0.5 * dt * k2x, y: y + 0.5 * dt * k2y });
    const k4x = fx({ x: x + dt * k3x, y: y + dt * k3y });
    const k4y = fy({ x: x + dt * k3x, y: y + dt * k3y });

    x += (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
    y += (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);

    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) {
      throw new RangeError(`ODE trajectory diverged at step ${s}.`);
    }
    traj.push([x, y]);
    states.push({ t: s * dt, x, y, vx: fx({ x, y }), vy: fy({ x, y }) });
  }

  const numFrames = Math.min(16, steps + 1);
  const frames = [];
  for (let f = 0; f < numFrames; f++) {
    const idx = f === numFrames - 1 ? steps : Math.round((f * steps) / (numFrames - 1));
    const st = states[idx];
    const subTraj = traj.slice(0, Math.max(2, idx + 1));
    frames.push({
      title: `ODE Step ${idx}/${steps}`,
      detail: `t = ${fmt(st.t, 3)}, state = (${fmt(st.x)}, ${fmt(st.y)})`,
      points: [[st.x, st.y]],
      lines: [subTraj],
      table: [
        ["Metric", "Value"],
        ["t", fmt(st.t, 4)],
        ["x(t)", fmt(st.x, 5)],
        ["y(t)", fmt(st.y, 5)],
        ["dx/dt", fmt(st.vx, 5)],
        ["dy/dt", fmt(st.vy, 5)],
        ["||state||", fmt(Math.hypot(st.x, st.y), 5)],
      ],
    });
  }
  return frames;
}
