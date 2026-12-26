// Load only the requested engine. Never construct a module URL from message data.
const engines = {
  math: {
    "surface3d": () => import("./math/surface3d.js"),
    "transform": () => import("./math/transform.js"),
    "calculus": () => import("./math/calculus.js"),
    "ode": () => import("./math/ode.js"),
    "fourier-audio": () => import("./math/fourier-audio.js"),
    "complex-map": () => import("./math/complex-map.js"),
    "fractals": () => import("./math/fractals.js"),
    "lsystem": () => import("./math/lsystem.js"),
    "proofs": () => import("./math/proofs.js"),
    "statistics": () => import("./math/statistics.js"),
    "chaos": () => import("./math/chaos.js"),
  },
  cs: {
    "finite-automata": () => import("./cs/finite-automata.js"),
    "pushdown-automata": () => import("./cs/pushdown-automata.js"),
    "turing-machine": () => import("./cs/turing-machine.js"),
    "compiler-stages": () => import("./cs/compiler-stages.js"),
    "cpu-simulator": () => import("./cs/cpu-simulator.js"),
    "os-scheduling": () => import("./cs/os-scheduling.js"),
    "sql-engine": () => import("./cs/sql-engine.js"),
    "git-dag": () => import("./cs/git-dag.js"),
    "neural-network": () => import("./cs/neural-network.js"),
    "algorithm-debugger": () => import("./cs/algorithm-debugger.js"),
    "data-structures": () => import("./cs/data-structures.js"),
  },
};

async function defaultLoadLabs(category, labId) {
  if (!Object.hasOwn(engines, category)) {
    throw new Error(`Unknown lab category: ${String(category)}`);
  }
  const group = engines[category];
  if (!Object.hasOwn(group, labId)) return [];
  const { run } = await group[labId]();
  return [{ id: labId, run }];
}

/**
 * Handle a single lab computation request and post either `{ requestId, frames }`
 * or `{ requestId, error }` via `postMessage`.
 */
export async function handleLabMessage(
  data,
  {
    postMessage = (message) => self.postMessage(message),
    loadLabs = defaultLoadLabs,
  } = {},
) {
  const requestId = data?.requestId;
  try {
    if (!data || typeof data !== "object") {
      throw new Error("Worker request must be an object.");
    }
    const { category, labId, input, seed } = data;
    const labs = await loadLabs(category, labId);
    const lab = labs.find((entry) => entry && entry.id === labId);
    if (!lab) {
      throw new Error(`Lab "${String(labId)}" not found in category "${String(category)}".`);
    }
    if (typeof lab.run !== "function") {
      throw new Error(`Lab "${String(labId)}" does not define a run(input, seed) function.`);
    }
    const frames = await lab.run(input, seed);
    if (!Array.isArray(frames)) {
      throw new Error(`Lab "${String(labId)}" must return an array of frames.`);
    }
    postMessage({ requestId, frames });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    postMessage({ requestId, error: message });
  }
}

if (typeof self !== "undefined" && typeof self.postMessage === "function") {
  self.onmessage = (event) => {
    void handleLabMessage(event.data);
  };
}
