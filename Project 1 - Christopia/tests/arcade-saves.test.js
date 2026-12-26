import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const rawStore = new Map();
let quotaFull = false;
let blocked = false;

globalThis.localStorage = {
  getItem(key) {
    if (blocked) {
      const err = new Error("SecurityError");
      err.name = "SecurityError";
      throw err;
    }
    return rawStore.has(key) ? rawStore.get(key) : null;
  },
  setItem(key, value) {
    if (blocked) {
      const err = new Error("SecurityError");
      err.name = "SecurityError";
      throw err;
    }
    if (quotaFull) {
      const err = new Error("QuotaExceededError");
      err.name = "QuotaExceededError";
      throw err;
    }
    rawStore.set(key, String(value));
  },
  removeItem(key) {
    if (blocked) {
      const err = new Error("SecurityError");
      err.name = "SecurityError";
      throw err;
    }
    rawStore.delete(key);
  },
};

const {
  ARCADE_SAVE_VERSION,
  MAX_JSON_DEPTH,
  MAX_LEADERBOARD_ENTRIES,
  MAX_ORBIT_SAVE_BYTES,
  MAX_SAVE_BYTES,
  VALID_ARCADE_IDS,
  VALID_SKINS,
  ArcadeSaveError,
  StorageConflictError,
  isConflictError,
  createArcadeStore,
} = await import("../apps/arcade/saves.js");

const orbit = await import("../apps/arcade/orbit.js");
const life = await import("../apps/arcade/life.js");
const adventures = await import("../apps/arcade/adventures.js");
const { loadRecord, saveRecord } = await import("../core/storage/storage.js");

beforeEach(() => {
  rawStore.clear();
  quotaFull = false;
  blocked = false;
});

test("synchronous save, load, and clear round-trip across all valid arcade ids", () => {
  const store = createArcadeStore();
  assert.deepEqual(VALID_ARCADE_IDS, [
    "orbit",
    "life",
    "rpg",
    "dungeon",
    "draw",
    "math",
    "code",
    "secret",
    "bonus",
  ]);

  for (const id of VALID_ARCADE_IDS) {
    assert.equal(store.load(id), null);
    const state = { level: 3, seed: id, flags: [true, false] };
    store.save(id, state);
    assert.deepEqual(store.load(id), state);

    const envelope = JSON.parse(rawStore.get(`christopia:arcade-save:${id}`));
    assert.equal(envelope.version, ARCADE_SAVE_VERSION);
    assert.equal(envelope.id, id);

    store.clear(id);
    assert.equal(store.load(id), null);
    assert.equal(rawStore.has(`christopia:arcade-save:${id}`), false);
  }
});

test("invalid arcade ids and skins are rejected", () => {
  const store = createArcadeStore();

  for (const badId of ["", "unknown", "ORBIT", "__proto__", null, 42]) {
    assert.throws(() => store.load(badId), (err) => err instanceof ArcadeSaveError && err.code === "INVALID_ID");
    assert.throws(() => store.save(badId, { ok: 1 }), (err) => err instanceof ArcadeSaveError && err.code === "INVALID_ID");
    assert.throws(() => store.clear(badId), (err) => err instanceof ArcadeSaveError && err.code === "INVALID_ID");
    assert.throws(() => store.award(badId, "Win"), (err) => err instanceof ArcadeSaveError && err.code === "INVALID_ID");
    assert.throws(
      () => store.submitScore(badId, "Ana", 10),
      (err) => err instanceof ArcadeSaveError && err.code === "INVALID_ID",
    );
  }

  for (const badSkin of ["red", "dark", "", null, 123]) {
    assert.throws(() => store.setSkin(badSkin), (err) => err instanceof ArcadeSaveError && err.code === "INVALID_SKIN");
  }
});

test("profile defaults, skins, idempotent achievements, and capped sorted leaderboards", () => {
  const store = createArcadeStore();
  assert.deepEqual(store.getProfile(), {
    achievements: [],
    leaderboards: {},
    skin: "blue",
  });

  for (const skin of VALID_SKINS) {
    store.setSkin(skin);
    assert.equal(store.getProfile().skin, skin);
  }

  store.award("orbit", "First Orbit");
  store.award("orbit", "First Orbit");
  store.award("orbit", "Duplicate ID Different Label");
  store.award("rpg", "Slime Slayer");
  assert.deepEqual(store.getProfile().achievements, [
    { id: "orbit", label: "First Orbit" },
    { id: "rpg", label: "Slime Slayer" },
  ]);

  for (let i = 1; i <= MAX_LEADERBOARD_ENTRIES + 5; i++) {
    store.submitScore("math", `P${i}`, i * 10);
  }
  const board = store.getProfile().leaderboards.math;
  assert.equal(board.length, MAX_LEADERBOARD_ENTRIES);
  assert.equal(board[0].score, (MAX_LEADERBOARD_ENTRIES + 5) * 10);
  assert.equal(board[board.length - 1].score, 60);
});

test("bounded JSON validation rejects oversized, deep, non-finite, and circular payloads", () => {
  const store = createArcadeStore();

  assert.throws(
    () => store.save("draw", { blob: "x".repeat(MAX_SAVE_BYTES + 1) }),
    (err) => err instanceof ArcadeSaveError && err.code === "PAYLOAD_TOO_LARGE",
  );
  assert.equal(rawStore.has("christopia:arcade-save:draw"), false);

  let deep = { leaf: 1 };
  for (let i = 0; i < MAX_JSON_DEPTH + 2; i++) {
    deep = { next: deep };
  }
  assert.throws(
    () => store.save("code", deep),
    (err) => err instanceof ArcadeSaveError && err.code === "INVALID_DATA",
  );

  const circular = {};
  circular.self = circular;
  assert.throws(
    () => store.save("life", circular),
    (err) => err instanceof ArcadeSaveError && err.code === "INVALID_DATA",
  );

  assert.throws(() => store.save("life", { n: NaN }), (err) => err.code === "INVALID_DATA");
  assert.throws(() => store.save("life", { fn: () => {} }), (err) => err.code === "INVALID_DATA");
  assert.throws(() => store.save("life", null), (err) => err.code === "INVALID_DATA");
  assert.throws(() => store.submitScore("life", "   ", 100), (err) => err.code === "INVALID_DATA");
  assert.throws(() => store.submitScore("life", "Ana", Infinity), (err) => err.code === "INVALID_DATA");
});

test("credential guard rejects credential keys and token-like values", () => {
  const store = createArcadeStore();

  assert.throws(
    () => store.save("secret", { nested: { password: "hunter2" } }),
    (err) => err instanceof ArcadeSaveError && err.code === "CREDENTIAL_REJECTED",
  );
  assert.throws(
    () => store.save("secret", { apiKey: "abc" }),
    (err) => err instanceof ArcadeSaveError && err.code === "CREDENTIAL_REJECTED",
  );
  assert.throws(
    () => store.save("secret", { header: "Bearer abc.def.ghi" }),
    (err) => err instanceof ArcadeSaveError && err.code === "CREDENTIAL_REJECTED",
  );
  assert.throws(
    () => store.submitScore("secret", "sk-1234567890abcdefghij1234", 50),
    (err) => err instanceof ArcadeSaveError && err.code === "CREDENTIAL_REJECTED",
  );
  assert.equal(rawStore.has("christopia:arcade-save:secret"), false);
});

test("corrupt and future saves are preserved untouched while surfacing errors", () => {
  const store = createArcadeStore();

  const corruptRaw = "{not-valid-json";
  rawStore.set("christopia:arcade-save:dungeon", corruptRaw);
  assert.throws(
    () => store.load("dungeon"),
    (err) => err instanceof ArcadeSaveError && err.code === "CORRUPT_SAVE",
  );
  assert.throws(
    () => store.save("dungeon", { floor: 1 }),
    (err) => err instanceof ArcadeSaveError && err.code === "CORRUPT_SAVE",
  );
  assert.equal(rawStore.get("christopia:arcade-save:dungeon"), corruptRaw);

  const futureRaw = JSON.stringify({ version: ARCADE_SAVE_VERSION + 5, id: "bonus", state: { future: true } });
  rawStore.set("christopia:arcade-save:bonus", futureRaw);
  assert.throws(
    () => store.load("bonus"),
    (err) => err instanceof ArcadeSaveError && err.code === "FUTURE_SAVE",
  );
  assert.throws(
    () => store.save("bonus", { future: false }),
    (err) => err instanceof ArcadeSaveError && err.code === "FUTURE_SAVE",
  );
  assert.equal(rawStore.get("christopia:arcade-save:bonus"), futureRaw);

  const futureProfileRaw = JSON.stringify({ version: 99, achievements: [], leaderboards: {}, skin: "mint" });
  rawStore.set("christopia:arcade-profile", futureProfileRaw);
  assert.throws(
    () => store.getProfile(),
    (err) => err instanceof ArcadeSaveError && err.code === "FUTURE_SAVE",
  );
  assert.throws(
    () => store.setSkin("amber"),
    (err) => err instanceof ArcadeSaveError && err.code === "FUTURE_SAVE",
  );
  assert.equal(rawStore.get("christopia:arcade-profile"), futureProfileRaw);
});

test("legacy v1 saves and profiles migrate on read without mutating storage, and upgrade on write", () => {
  const v1GameRaw = JSON.stringify({ version: 1, state: { wave: 7, ships: 3 } });
  const v1UnversionedRaw = JSON.stringify({ grid: [[1, 0]], step: 12 });
  const v1ProfileRaw = JSON.stringify({
    version: 1,
    achievements: ["orbit"],
    scores: { orbit: [{ player: "Chris", score: 420 }] },
  });

  rawStore.set("christopia:arcade-save:orbit", v1GameRaw);
  rawStore.set("christopia:arcade-save:life", v1UnversionedRaw);
  rawStore.set("christopia:arcade-profile", v1ProfileRaw);

  const store = createArcadeStore();
  assert.deepEqual(store.load("orbit"), { wave: 7, ships: 3 });
  assert.deepEqual(store.load("life"), { grid: [[1, 0]], step: 12 });
  assert.deepEqual(store.getProfile(), {
    achievements: [{ id: "orbit", label: "orbit" }],
    leaderboards: { orbit: [{ player: "Chris", score: 420 }] },
    skin: "blue",
  });

  // Reading legacy data must not mutate storage.
  assert.equal(rawStore.get("christopia:arcade-save:orbit"), v1GameRaw);
  assert.equal(rawStore.get("christopia:arcade-profile"), v1ProfileRaw);

  // Subsequent writes upgrade to version 2.
  store.save("orbit", { wave: 8, ships: 2 });
  assert.equal(JSON.parse(rawStore.get("christopia:arcade-save:orbit")).version, ARCADE_SAVE_VERSION);

  store.setSkin("mint");
  const upgradedProfile = JSON.parse(rawStore.get("christopia:arcade-profile"));
  assert.equal(upgradedProfile.version, ARCADE_SAVE_VERSION);
  assert.equal(upgradedProfile.skin, "mint");
  assert.deepEqual(upgradedProfile.leaderboards.orbit, [{ player: "Chris", score: 420 }]);
});

test("quota exceeded and blocked storage surface typed errors without losing prior saves", () => {
  const store = createArcadeStore();
  store.save("rpg", { hp: 100 });

  quotaFull = true;
  assert.throws(
    () => store.save("rpg", { hp: 50 }),
    (err) => err instanceof ArcadeSaveError && err.code === "QUOTA_EXCEEDED",
  );
  quotaFull = false;
  assert.deepEqual(store.load("rpg"), { hp: 100 });

  blocked = true;
  assert.throws(
    () => store.load("rpg"),
    (err) => err instanceof ArcadeSaveError && err.code === "STORAGE_BLOCKED",
  );
});

test("concurrent store instances and storage.js boundary enforce revision conflicts", async () => {
  const storeA = createArcadeStore();
  const storeB = createArcadeStore();

  storeA.save("orbit", { stage: 1 });
  assert.deepEqual(storeB.load("orbit"), { stage: 1 });

  // B saves; A is now stale.
  storeB.save("orbit", { stage: 2 });
  assert.throws(
    () => storeA.save("orbit", { stage: 99 }),
    (err) => err instanceof StorageConflictError && isConflictError(err) && err.code === "CONFLICT",
  );
  assert.deepEqual(storeB.load("orbit"), { stage: 2 });

  // A refreshes via load() and can save again.
  assert.deepEqual(storeA.load("orbit"), { stage: 2 });
  storeA.save("orbit", { stage: 3 });
  assert.deepEqual(storeB.load("orbit"), { stage: 3 });

  // Profile conflict between A and B.
  storeA.getProfile();
  storeB.setSkin("amber");
  assert.throws(() => storeA.award("orbit", "Ace"), isConflictError);

  // Interoperability with async storage.js loadRecord/saveRecord on the exact same collection.
  const rec = await loadRecord("arcade-save:orbit", null);
  assert.equal(rec.status, "ok");
  assert.equal(rec.data.state.stage, 3);
  await saveRecord("arcade-save:orbit", { ...rec.data, state: { stage: 4 } }, rec.revision);
  assert.throws(() => storeA.save("orbit", { stage: 5 }), isConflictError);
});

test("UTF-8 byte measurement enforces limits on multi-byte payloads while allowing bounded orbit saves", () => {
  const store = createArcadeStore();

  // 30,000 '★' chars is 30,000 UTF-16 code units (< 64 KiB) but 90,000 UTF-8 bytes (> 64 KiB).
  const multiByte = "★".repeat(30000);
  assert.ok(multiByte.length < MAX_SAVE_BYTES);
  assert.throws(
    () => store.save("draw", { art: multiByte }),
    (err) => err instanceof ArcadeSaveError && err.code === "PAYLOAD_TOO_LARGE",
  );
  assert.equal(rawStore.has("christopia:arcade-save:draw"), false);

  // 4-byte UTF-8 emoji: 20,000 '🚀' chars is 40,000 UTF-16 code units (< 64 KiB) but 80,000 UTF-8 bytes.
  const emojiText = "🚀".repeat(20000);
  assert.ok(emojiText.length < MAX_SAVE_BYTES);
  assert.throws(
    () => store.save("life", { note: emojiText }),
    (err) => err instanceof ArcadeSaveError && err.code === "PAYLOAD_TOO_LARGE",
  );

  // Orbit allows payloads larger than MAX_SAVE_BYTES up to MAX_ORBIT_SAVE_BYTES (512 KiB).
  assert.equal(MAX_ORBIT_SAVE_BYTES, 512 * 1024);
  const mediumOrbit = { blob: "x".repeat(MAX_SAVE_BYTES + 16384) };
  store.save("orbit", mediumOrbit);
  assert.deepEqual(store.load("orbit"), mediumOrbit);

  // Orbit still rejects payloads exceeding MAX_ORBIT_SAVE_BYTES and preserves prior save.
  assert.throws(
    () => store.save("orbit", { blob: "x".repeat(MAX_ORBIT_SAVE_BYTES + 1) }),
    (err) => err instanceof ArcadeSaveError && err.code === "PAYLOAD_TOO_LARGE",
  );
  assert.deepEqual(store.load("orbit"), mediumOrbit);

  // Quota handling still works for >64 KiB orbit saves without losing prior state.
  quotaFull = true;
  assert.throws(
    () => store.save("orbit", { blob: "y".repeat(MAX_SAVE_BYTES + 20000) }),
    (err) => err instanceof ArcadeSaveError && err.code === "QUOTA_EXCEEDED",
  );
  quotaFull = false;
  assert.deepEqual(store.load("orbit"), mediumOrbit);

  // Corrupt orbit save is still preserved untouched.
  const corruptOrbit = "{corrupt-orbit-json";
  rawStore.set("christopia:arcade-save:orbit", corruptOrbit);
  assert.throws(
    () => store.save("orbit", mediumOrbit),
    (err) => err instanceof ArcadeSaveError && err.code === "CORRUPT_SAVE",
  );
  assert.equal(rawStore.get("christopia:arcade-save:orbit"), corruptOrbit);
});

test("orbit ring preset round-trip with full trails preserves state and continues deterministically", () => {
  const store = createArcadeStore();
  const sim = orbit.create(123);
  orbit.step(sim, { type: "preset", name: "ring", seed: 123 });
  for (let i = 0; i < 300; i++) {
    orbit.step(sim, { type: "tick", dt: 0.04 });
  }

  assert.equal(orbit.validate(sim), true);
  assert.ok(sim.bodies.length > 0);
  assert.ok(sim.bodies.every((b) => b.trail.length === sim.maxTrailLength));

  const stateBytes = new TextEncoder().encode(JSON.stringify(sim)).byteLength;
  assert.ok(stateBytes > MAX_SAVE_BYTES, `expected ring state (${stateBytes} bytes) > ${MAX_SAVE_BYTES}`);
  assert.ok(stateBytes <= MAX_ORBIT_SAVE_BYTES);

  store.save("orbit", sim);
  const loaded = store.load("orbit");
  assert.equal(orbit.validate(loaded), true);
  assert.deepEqual(loaded, sim);

  // Continue both simulations for 60 more ticks and verify deterministic match.
  for (let i = 0; i < 60; i++) {
    orbit.step(sim, { type: "tick", dt: 0.04 });
    orbit.step(loaded, { type: "tick", dt: 0.04 });
  }
  assert.deepEqual(loaded, sim);
});

test("credential guard does not spuriously block real arcade game states", () => {
  const store = createArcadeStore();

  const realStates = {
    orbit: orbit.create(123),
    life: life.create(123),
    rpg: adventures.create("rpg", 123),
    dungeon: adventures.create("dungeon", 123),
    secret: { secretFound: true, secretRoom: "vault", bearerName: "Orion", tokenCount: 5 },
  };

  for (const [id, state] of Object.entries(realStates)) {
    store.save(id, state);
    assert.deepEqual(store.load(id), state);
  }
});
