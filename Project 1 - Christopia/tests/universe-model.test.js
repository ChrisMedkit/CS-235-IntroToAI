import { test } from "node:test";
import assert from "node:assert/strict";
import { buildUniverse, createDiscoveries } from "../apps/universe/universe-model.js";
import { PLANNED_SERVICES, TOOLS, toolsFor } from "../shared/contracts/tools.js";

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  const calls = [];
  return {
    calls,
    map,
    getItem(key) {
      calls.push({ op: "getItem", key });
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      calls.push({ op: "setItem", key, value });
      map.set(key, String(value));
    },
    removeItem(key) {
      calls.push({ op: "removeItem", key });
      map.delete(key);
    },
    key() {
      throw new Error("Unexpected storage.key() access");
    },
    clear() {
      throw new Error("Unexpected storage.clear() access");
    },
  };
}

test("buildUniverse aligns with TOOLS and toolsFor, preserving order and original Tool objects", () => {
  const universe = buildUniverse();

  assert.deepEqual(
    universe.map((dept) => ({ id: dept.id, name: dept.name })),
    [
      { id: "math", name: "Mathematics" },
      { id: "cs", name: "Computer Science" },
      { id: "social", name: "Social" },
    ],
  );

  for (const dept of universe) {
    const expected = toolsFor(dept.id);
    assert.equal(dept.satellites.length, expected.length);
    for (let i = 0; i < expected.length; i++) {
      assert.equal(dept.satellites[i], expected[i]);
    }
  }

  const totalSatellites = universe.reduce((sum, dept) => sum + dept.satellites.length, 0);
  assert.equal(totalSatellites, TOOLS.length);
});

test("buildUniverse filters to live tools, preserves order, and deduplicates IDs", () => {
  const firstMath = { id: "alpha", name: "Alpha", category: "math", status: "live" };
  const duplicateMath = { id: "alpha", name: "Alpha Dup", category: "math", status: "live" };
  const plannedTool = { ...PLANNED_SERVICES[0], category: "social" };
  const betaCs = { id: "beta", name: "Beta", category: "cs", status: "live" };
  const gammaMath = { id: "gamma", name: "Gamma", category: "math", status: "live" };
  const unknownCategory = { id: "other", name: "Other", category: "art", status: "live" };

  const universe = buildUniverse([
    betaCs,
    plannedTool,
    firstMath,
    duplicateMath,
    unknownCategory,
    gammaMath,
  ]);

  assert.equal(universe.length, 2);
  assert.equal(universe[0].id, "cs");
  assert.equal(universe[0].name, "Computer Science");
  assert.deepEqual(universe[0].satellites, [betaCs]);

  assert.equal(universe[1].id, "math");
  assert.equal(universe[1].name, "Mathematics");
  assert.equal(universe[1].satellites.length, 2);
  assert.equal(universe[1].satellites[0], firstMath);
  assert.equal(universe[1].satellites[1], gammaMath);

  assert.deepEqual(buildUniverse(null), []);
});

test("createDiscoveries is off by default and performs no writes until opt-in", () => {
  const storage = createMemoryStorage({ "christopia:unrelated": "keep-me" });
  const discoveries = createDiscoveries({ storage });

  assert.deepEqual(discoveries.getState(), {
    enabled: false,
    visited: [],
    secrets: [],
    awards: [],
  });

  discoveries.visit("plotter");
  discoveries.discover("comet");
  discoveries.reset();

  assert.deepEqual(discoveries.getState(), {
    enabled: false,
    visited: [],
    secrets: [],
    awards: [],
  });

  const writeCalls = storage.calls.filter((c) => c.op === "setItem" || c.op === "removeItem");
  assert.deepEqual(writeCalls, []);
  assert.equal(storage.map.get("christopia:unrelated"), "keep-me");
});

test("createDiscoveries tracks visits, secrets, awards, persistence, reset, and disable cleanup", () => {
  const storage = createMemoryStorage({ "christopia:notes": "private" });
  const discoveries = createDiscoveries({ storage });

  discoveries.setEnabled(true);
  assert.equal(discoveries.getState().enabled, true);

  // Ignores unknown or non-live IDs and unknown secrets.
  discoveries.visit("not-a-tool");
  discoveries.visit("home-server");
  discoveries.discover("meteor");
  assert.deepEqual(discoveries.getState().visited, []);
  assert.deepEqual(discoveries.getState().secrets, []);

  // Visit all math tools (plus duplicate visit to verify deduplication).
  const mathTools = toolsFor("math");
  for (const tool of mathTools) {
    discoveries.visit(tool.id);
  }
  discoveries.visit(mathTools[0].id);

  let state = discoveries.getState();
  assert.deepEqual(
    state.visited,
    mathTools.map((t) => t.id),
  );
  assert.ok(state.awards.includes("Mathematics Explorer"));
  assert.ok(!state.awards.includes("Universe Explorer"));

  // Defensive copy check.
  state.visited.push("tampered");
  state.awards.push("tampered");
  assert.ok(!discoveries.getState().visited.includes("tampered"));
  assert.ok(!discoveries.getState().awards.includes("tampered"));

  // Visit remaining CS and Social tools + discover both secrets.
  for (const tool of [...toolsFor("cs"), ...toolsFor("social")]) {
    discoveries.visit(tool.id);
  }
  discoveries.discover("comet");
  discoveries.discover("signal");
  discoveries.discover("comet");

  state = discoveries.getState();
  assert.equal(state.visited.length, TOOLS.length);
  assert.deepEqual(state.secrets, ["comet", "signal"]);
  assert.ok(state.awards.includes("Mathematics Explorer"));
  assert.ok(state.awards.includes("Computer Science Explorer"));
  assert.ok(state.awards.includes("Social Explorer"));
  assert.ok(state.awards.includes("Universe Explorer"));
  assert.ok(state.awards.includes("Comet Spotter"));
  assert.ok(state.awards.includes("Signal Decoder"));

  // Reload from storage in a new instance.
  const reloaded = createDiscoveries({ storage });
  assert.deepEqual(reloaded.getState(), state);

  // Reset clears progress while keeping opt-in enabled.
  const afterReset = reloaded.reset();
  assert.deepEqual(afterReset, {
    enabled: true,
    visited: [],
    secrets: [],
    awards: [],
  });

  // Disable removes saved progress and does not touch unrelated keys.
  const afterDisable = reloaded.setEnabled(false);
  assert.deepEqual(afterDisable, {
    enabled: false,
    visited: [],
    secrets: [],
    awards: [],
  });
  assert.equal(storage.map.get("christopia:notes"), "private");
  assert.equal(storage.map.size, 1);

  const afterReloadDisable = createDiscoveries({ storage });
  assert.equal(afterReloadDisable.getState().enabled, false);

  // Verify no unrelated storage keys were ever read or written.
  for (const call of storage.calls) {
    assert.equal(call.key, "christopia:universe-discoveries");
  }
});

test("createDiscoveries safely handles blocked and corrupt storage", () => {
  const blockedStorage = {
    getItem() {
      throw new Error("SecurityError: blocked");
    },
    setItem() {
      throw new Error("QuotaExceededError: blocked");
    },
    removeItem() {
      throw new Error("SecurityError: blocked");
    },
  };

  const blocked = createDiscoveries({ storage: blockedStorage });
  assert.equal(blocked.getState().enabled, false);
  blocked.setEnabled(true);
  blocked.visit("plotter");
  blocked.discover("comet");
  assert.deepEqual(blocked.getState(), {
    enabled: true,
    visited: ["plotter"],
    secrets: ["comet"],
    awards: ["Comet Spotter"],
  });
  blocked.setEnabled(false);
  assert.equal(blocked.getState().enabled, false);

  const corruptStorage = createMemoryStorage({
    "christopia:universe-discoveries": "{not-valid-json",
  });
  const corrupt = createDiscoveries({ storage: corruptStorage });
  assert.deepEqual(corrupt.getState(), {
    enabled: false,
    visited: [],
    secrets: [],
    awards: [],
  });

  const malformedStorage = createMemoryStorage({
    "christopia:universe-discoveries": JSON.stringify({
      enabled: true,
      visited: ["plotter", 42, "bogus", "plotter"],
      secrets: ["signal", "unknown", "signal"],
    }),
  });
  const sanitized = createDiscoveries({ storage: malformedStorage });
  assert.deepEqual(sanitized.getState(), {
    enabled: true,
    visited: ["plotter"],
    secrets: ["signal"],
    awards: ["Signal Decoder"],
  });
});
