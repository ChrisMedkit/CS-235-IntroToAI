// Tests for apps/arcade/adventures.js. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { create, step, validate } from "../apps/arcade/adventures.js";

const WALKABLE = new Set([".", ",", "/", "B", "F", ">"]);

function bfsPath(state, targetX, targetY, { avoidEnemies = false } = {}) {
  const { width, height, tiles } = state.map;
  const startKey = `${state.player.x},${state.player.y}`;
  const targetKey = `${targetX},${targetY}`;
  if (startKey === targetKey) return [];

  const solidEntities = new Set(
    state.entities
      .filter((e) => e.active && (e.kind === "npc" || e.kind === "shrine" || (avoidEnemies && e.hostile)))
      .map((e) => `${e.x},${e.y}`)
  );

  const dirs = [
    { action: "up", dx: 0, dy: -1 },
    { action: "down", dx: 0, dy: 1 },
    { action: "left", dx: -1, dy: 0 },
    { action: "right", dx: 1, dy: 0 },
  ];

  const queue = [{ x: state.player.x, y: state.player.y, path: [] }];
  const visited = new Set([startKey]);

  while (queue.length > 0) {
    const cur = queue.shift();
    for (const d of dirs) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;
      const ch = tiles[ny][nx];
      const isTarget = key === targetKey;
      if (!WALKABLE.has(ch) && !(isTarget && ch === "+")) continue;
      if (solidEntities.has(key) && !isTarget) continue;

      const nextPath = [...cur.path, d.action];
      if (isTarget) return nextPath;
      visited.add(key);
      queue.push({ x: nx, y: ny, path: nextPath });
    }
  }
  return null;
}

function reachableSet(state) {
  const { width, height, tiles } = state.map;
  const visited = new Set([`${state.player.x},${state.player.y}`]);
  const queue = [{ x: state.player.x, y: state.player.y }];
  const dirs = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  while (queue.length > 0) {
    const { x, y } = queue.shift();
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;
      if (WALKABLE.has(tiles[ny][nx])) {
        visited.add(key);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return visited;
}

function findTile(state, ch) {
  for (let y = 0; y < state.map.height; y++) {
    const x = state.map.tiles[y].indexOf(ch);
    if (x !== -1) return { x, y };
  }
  return null;
}

test("create and validate: known seeds, determinism, and invalid input handling", () => {
  const rpgA = create("rpg", 42);
  const rpgB = create("rpg", 42);
  const rpgC = create("rpg", 99);
  assert.deepEqual(rpgA, rpgB);
  assert.notDeepEqual(rpgA.entities, rpgC.entities);
  assert.equal(validate(rpgA), true);
  assert.equal(rpgA.status, "playing");
  assert.equal(rpgA.score, 0);
  assert.equal(typeof rpgA.message, "string");

  const dngA = create("dungeon", 42);
  const dngB = create("dungeon", 42);
  const dngC = create("dungeon", 99);
  assert.deepEqual(dngA, dngB);
  assert.notDeepEqual(dngA.map.tiles, dngC.map.tiles);
  assert.equal(validate(dngA), true);

  assert.throws(() => create("unknown", 1), /Invalid game id/);

  assert.equal(validate(null), false);
  assert.equal(validate({ ...rpgA, version: 2 }), false);
  assert.equal(validate({ ...rpgA, score: -1 }), false);
  assert.equal(validate({ ...rpgA, status: "paused" }), false);
  assert.equal(validate({ ...rpgA, player: { ...rpgA.player, hp: 999 } }), false);
  assert.equal(validate({ ...rpgA, player: { ...rpgA.player, x: -1 } }), false);
});

test("step mutates and returns state, ignores invalid actions", () => {
  const state = create("rpg", 1);
  const turnBefore = state.turn;
  const ret = step(state, "not_an_action");
  assert.equal(ret, state);
  assert.equal(state.turn, turnBefore);

  const ret2 = step(state, "wait");
  assert.equal(ret2, state);
  assert.equal(state.turn, turnBefore + 1);
  assert.equal(validate(state), true);
});

test("RPG: quest dialogue, exploration, items, leveling, and winning ending", () => {
  const state = create("rpg", 7);

  // Move right to stand next to Baker Bram (5,4) from (3,4) -> (4,4)
  step(state, "right");
  assert.equal(state.player.x, 4);
  assert.equal(state.player.y, 4);

  // Talk to Baker Bram
  step(state, "interact");
  assert.equal(state.dialogue?.active, true);
  assert.equal(state.dialogue?.speaker, "Baker Bram");

  // Close dialogue
  step(state, "interact");
  assert.equal(state.dialogue, null);

  // Collect 2 Sunberries (re-pathing step-by-step around moving forest wisps)
  const berries = state.entities.filter((e) => e.itemId === "sunberry");
  assert.equal(berries.length, 3);
  for (let i = 0; i < 2; i++) {
    const b = berries[i];
    let guard = 0;
    while (b.active && guard++ < 80) {
      if (state.player.hp <= 10 && state.player.potions > 0) {
        step(state, "potion");
        continue;
      }
      const path = bfsPath(state, b.x, b.y);
      assert.ok(path && path.length > 0, `Sunberry ${i} should be reachable`);
      step(state, path[0]);
    }
    assert.equal(b.active, false);
  }

  // Return to Baker Bram and turn in Quest 1
  const toBaker = bfsPath(state, 4, 4);
  assert.ok(toBaker);
  for (const act of toBaker) step(state, act);
  step(state, "right"); // bump or face Bram
  if (state.dialogue?.active) step(state, "interact");
  assert.equal(state.quests[0].done, true);
  assert.ok(state.score >= 90);
  assert.ok(state.player.level >= 2, "Quest 1 XP should level up the player");

  // Collect Starlight Shard and calm 2 forest creatures
  const shard = state.entities.find((e) => e.itemId === "starlight_shard");
  let shardGuard = 0;
  while (shard.active && shardGuard++ < 80) {
    if (state.player.hp <= 10 && state.player.potions > 0) {
      step(state, "potion");
      continue;
    }
    const toShard = bfsPath(state, shard.x, shard.y);
    assert.ok(toShard && toShard.length > 0);
    step(state, toShard[0]);
  }
  assert.equal(shard.active, false);

  const enemies = state.entities.filter((e) => e.kind === "enemy");
  let calmed = 0;
  for (const enemy of enemies) {
    if (calmed >= 2) break;
    while (enemy.active && state.status === "playing") {
      if (state.player.hp <= 10 && state.player.potions > 0) {
        step(state, "potion");
        continue;
      }
      const path = bfsPath(state, enemy.x, enemy.y);
      assert.ok(path && path.length > 0);
      step(state, path[0]);
    }
    if (!enemy.active) calmed += 1;
  }
  assert.equal(calmed, 2);

  // Talk to Herbalist Mara (5,8) -> stand at (5,7) and interact
  const toMara = bfsPath(state, 5, 7);
  assert.ok(toMara);
  for (const act of toMara) step(state, act);
  step(state, "down"); // bump Mara to trigger dialogue
  assert.equal(state.quests[1].done, true);
  assert.equal(state.player.keys, 1);

  // Unlock gate (+) and rekindle Lantern Shrine
  const gate = findTile(state, "+");
  assert.ok(gate);
  const toGate = bfsPath(state, gate.x, gate.y);
  assert.ok(toGate);
  for (const act of toGate) step(state, act);
  assert.equal(findTile(state, "+"), null, "Gate should be unlocked");

  const shrine = state.entities.find((e) => e.kind === "shrine");
  const toShrine = bfsPath(state, shrine.x, shrine.y);
  assert.ok(toShrine);
  for (const act of toShrine) step(state, act);

  assert.equal(state.status, "won");
  assert.equal(state.quests[2].done, true);
  assert.match(state.message, /Lantern Shrine/i);
  assert.ok(state.score >= 300);
  assert.equal(validate(state), true);

  // Post-win steps are no-ops
  const turnAtWin = state.turn;
  step(state, "left");
  assert.equal(state.turn, turnAtWin);
});

test("Dungeon: procedural floors are 100% reachable across known seeds", () => {
  for (const seed of [1, 7, 42, 99, 2026]) {
    const state = create("dungeon", seed);
    assert.equal(validate(state), true);

    const reach = reachableSet(state);
    const stairs = findTile(state, ">");
    assert.ok(stairs, `Seed ${seed} floor 1 has stairs`);
    assert.ok(reach.has(`${stairs.x},${stairs.y}`), `Seed ${seed} stairs reachable`);

    for (const ent of state.entities) {
      assert.ok(
        reach.has(`${ent.x},${ent.y}`),
        `Seed ${seed} entity ${ent.id} at (${ent.x},${ent.y}) should be reachable`
      );
    }
  }
});

test("Dungeon: combat, potions, enemy turns, and full 3-floor victory", () => {
  const state = create("dungeon", 15);

  while (state.status === "playing") {
    if (state.player.hp <= 12 && state.player.potions > 0) {
      step(state, "potion");
      continue;
    }

    // Grab nearby chest or potion if safe, else head to stairs or relic
    const target =
      state.floor < state.maxFloor
        ? findTile(state, ">")
        : state.entities.find((e) => e.kind === "relic");
    assert.ok(target, "Floor objective must exist");

    if (
      state.floor < state.maxFloor &&
      state.player.x === target.x &&
      state.player.y === target.y
    ) {
      step(state, "interact");
      continue;
    }

    const path = bfsPath(state, target.x, target.y);
    assert.ok(path && path.length > 0, "Objective must be reachable");
    step(state, path[0]);
    assert.ok(state.turn < 400, "Should finish within bounded turns");
  }

  assert.equal(state.status, "won");
  assert.equal(state.floor, 3);
  assert.ok(state.score >= 500);
  assert.equal(validate(state), true);
});

test("Dungeon: loss condition when player falls in combat", () => {
  const state = create("dungeon", 42);
  const enemy = state.entities.find((e) => e.kind === "enemy");
  assert.ok(enemy);

  for (let i = 0; i < 60 && state.status === "playing"; i++) {
    const dist = Math.abs(enemy.x - state.player.x) + Math.abs(enemy.y - state.player.y);
    if (dist === 1) {
      step(state, "wait");
    } else {
      const path = bfsPath(state, enemy.x, enemy.y);
      assert.ok(path && path.length > 0);
      step(state, path[0]);
    }
  }

  assert.equal(state.status, "lost");
  assert.equal(state.player.hp, 0);
  assert.equal(validate(state), true);
});

test("Save and restore: JSON roundtrip preserves exact deterministic progression", () => {
  const original = create("dungeon", 123);
  step(original, "wait");
  step(original, "right");
  step(original, "down");

  const savedJson = JSON.stringify(original);
  const restored = JSON.parse(savedJson);
  assert.equal(validate(restored), true);
  assert.deepEqual(restored, original);

  const actions = ["wait", "left", "up", "potion", "wait"];
  for (const act of actions) {
    step(original, act);
    step(restored, act);
  }
  assert.deepEqual(restored, original);
  assert.ok(original.log.length <= 8);
});
