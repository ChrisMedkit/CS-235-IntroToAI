import { TOOLS } from "../../shared/contracts/tools.js";

const DEPARTMENT_NAMES = {
  math: "Mathematics",
  cs: "Computer Science",
  social: "Social",
};

const SECRET_AWARDS = {
  comet: "Comet Spotter",
  signal: "Signal Decoder",
};

const STORAGE_KEY = "christopia:universe-discoveries";

/**
 * Group live tools into department constellations while preserving order and
 * deduplicating tool IDs. Each satellite keeps the original Tool reference.
 *
 * @param {import("../../shared/contracts/tools.js").Tool[]} [tools=TOOLS]
 * @returns {Array<{id: "math"|"cs"|"social", name: "Mathematics"|"Computer Science"|"Social", satellites: import("../../shared/contracts/tools.js").Tool[]}>}
 */
export function buildUniverse(tools = TOOLS) {
  if (!Array.isArray(tools)) return [];

  const seenIds = new Set();
  const byCategory = new Map();

  for (const tool of tools) {
    if (!tool || typeof tool.id !== "string" || !tool.id) continue;
    if (tool.status !== "live") continue;
    if (!Object.hasOwn(DEPARTMENT_NAMES, tool.category)) continue;
    if (seenIds.has(tool.id)) continue;

    seenIds.add(tool.id);

    let department = byCategory.get(tool.category);
    if (!department) {
      department = {
        id: tool.category,
        name: DEPARTMENT_NAMES[tool.category],
        satellites: [],
      };
      byCategory.set(tool.category, department);
    }
    department.satellites.push(tool);
  }

  return Array.from(byCategory.values());
}

function resolveDefaultStorage() {
  try {
    const desc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    if (typeof window !== "undefined" || (desc && "value" in desc)) {
      return globalThis.localStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function uniqueValidStrings(list, allowSet) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (typeof item !== "string" || !allowSet.has(item) || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}

/**
 * Create an opt-in discovery tracker for universe navigation.
 * Off by default; never writes to storage until enabled, never accesses
 * unrelated keys, and safely degrades when storage is blocked or corrupt.
 *
 * @param {{storage?: Pick<Storage, "getItem"|"setItem"|"removeItem">|null, tools?: import("../../shared/contracts/tools.js").Tool[]}} [options]
 */
export function createDiscoveries(options = {}) {
  const hasExplicitStorage = isPlainObject(options) && "storage" in options;
  const storage = hasExplicitStorage ? options.storage : resolveDefaultStorage();
  const tools = isPlainObject(options) && "tools" in options ? options.tools : TOOLS;

  const universe = buildUniverse(tools);
  const validToolIds = new Set(
    universe.flatMap((department) => department.satellites.map((satellite) => satellite.id)),
  );
  const validSecretIds = new Set(Object.keys(SECRET_AWARDS));

  let state = loadInitialState();

  function loadInitialState() {
    const empty = { enabled: false, visited: [], secrets: [] };
    if (!storage || typeof storage.getItem !== "function") return empty;

    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch {
      return empty;
    }
    if (typeof raw !== "string" || !raw) return empty;

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return empty;
    }

    if (!isPlainObject(parsed) || parsed.enabled !== true) {
      return empty;
    }

    return {
      enabled: true,
      visited: uniqueValidStrings(parsed.visited, validToolIds),
      secrets: uniqueValidStrings(parsed.secrets, validSecretIds),
    };
  }

  function persist() {
    if (!storage || typeof storage.setItem !== "function") return;
    try {
      storage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          enabled: state.enabled,
          visited: state.visited,
          secrets: state.secrets,
        }),
      );
    } catch {
      // Blocked or full storage must not break in-memory state.
    }
  }

  function clearPersisted() {
    if (!storage || typeof storage.removeItem !== "function") return;
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Blocked storage must not throw on disable.
    }
  }

  function deriveAwards() {
    if (!state.enabled) return [];

    const visitedSet = new Set(state.visited);
    const secretSet = new Set(state.secrets);
    const awards = [];

    for (const department of universe) {
      if (
        department.satellites.length > 0 &&
        department.satellites.every((satellite) => visitedSet.has(satellite.id))
      ) {
        awards.push(`${department.name} Explorer`);
      }
    }

    if (
      validToolIds.size > 0 &&
      Array.from(validToolIds).every((id) => visitedSet.has(id))
    ) {
      awards.push("Universe Explorer");
    }

    for (const [secretId, label] of Object.entries(SECRET_AWARDS)) {
      if (secretSet.has(secretId)) {
        awards.push(label);
      }
    }

    return awards;
  }

  function getState() {
    return {
      enabled: state.enabled,
      visited: [...state.visited],
      secrets: [...state.secrets],
      awards: deriveAwards(),
    };
  }

  function setEnabled(enabled) {
    if (Boolean(enabled)) {
      state.enabled = true;
      persist();
    } else {
      state = { enabled: false, visited: [], secrets: [] };
      clearPersisted();
    }
    return getState();
  }

  function visit(appId) {
    if (!state.enabled) return getState();
    if (typeof appId !== "string" || !validToolIds.has(appId)) return getState();
    if (!state.visited.includes(appId)) {
      state.visited.push(appId);
      persist();
    }
    return getState();
  }

  function discover(secretId) {
    if (!state.enabled) return getState();
    if (typeof secretId !== "string" || !validSecretIds.has(secretId)) return getState();
    if (!state.secrets.includes(secretId)) {
      state.secrets.push(secretId);
      persist();
    }
    return getState();
  }

  function reset() {
    state.visited = [];
    state.secrets = [];
    if (state.enabled) {
      persist();
    }
    return getState();
  }

  return {
    getState,
    setEnabled,
    visit,
    discover,
    reset,
  };
}
