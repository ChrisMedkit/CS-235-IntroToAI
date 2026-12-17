/**
 * Module Web Worker that executes deterministic lab simulations off the main thread.
 * Dynamically imports the category's `labs` array (`./math.js` or `./cs.js`),
 * locates the lab by `labId`, and runs `lab.run(input, seed)` to produce frames.
 */

const CATEGORY_MODULES = {
  math: "./math.js",
  cs: "./cs.js",
};

async function defaultLoadLabs(category) {
  const modulePath = CATEGORY_MODULES[category];
  if (!modulePath) {
    throw new Error(`Unknown lab category: ${String(category)}`);
  }
  const mod = await import(modulePath);
  if (!Array.isArray(mod?.labs)) {
    throw new Error(`Lab module "${modulePath}" must export a labs array.`);
  }
  return mod.labs;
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
    const labs = await loadLabs(category);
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
