/**
 * @fileoverview Pure deterministic turn-based game engines for Christopia Arcade:
 *   1. "rpg"     — Sunmeadow Vale (cozy pixel RPG with quest dialogue, exploration, items, leveling, ending)
 *   2. "dungeon" — Basalt Depths (tactical dungeon crawler with procedural reachable floors, treasure, potions, enemy turns, combat, win/loss)
 *
 * Zero DOM/Node-only dependencies; safe for browser, Web Worker, and Node.
 * All state is JSON-serializable, strictly bounded, and deterministically seeded.
 *
 * Exports:
 *   - create(id, seed = 1): returns a new deterministic game state for id "rpg" | "dungeon".
 *   - step(state, action): mutates `state` in place according to `action` and returns `state`.
 *   - validate(state): returns `true` if `state` is structurally and numerically valid, else `false`.
 *
 * ============================================================================
 * INPUTS (ACTIONS)
 * ============================================================================
 * `step(state, action)` accepts string actions:
 *   - "up"       : Move north (dy = -1) or attack adjacent hostile entity / unlock door.
 *   - "down"     : Move south (dy = +1) or attack adjacent hostile entity / unlock door.
 *   - "left"     : Move west  (dx = -1) or attack adjacent hostile entity / unlock door.
 *   - "right"    : Move east  (dx = +1) or attack adjacent hostile entity / unlock door.
 *   - "interact" : Talk to adjacent/facing NPC, advance dialogue, open adjacent chest/door,
 *                  pick up adjacent item, descend stairs (">") in dungeon, or activate shrine.
 *   - "potion"   : Consume 1 potion from `player.potions` to heal +12 HP (capped at `maxHp`).
 *   - "wait"     : Skip movement/attack for 1 turn (rests +1 HP in RPG if no adjacent enemy;
 *                  lets enemies advance in Dungeon).
 *
 * Unrecognized actions or actions when `state.status !== "playing"` are safe no-ops
 * that return `state` unchanged.
 *
 * ============================================================================
 * STATE SHAPE (JSON-SERIALIZABLE, BOUNDED)
 * ============================================================================
 * {
 *   version: 1,
 *   id: "rpg" | "dungeon",
 *   seed: number,                 // normalized uint32 seed
 *   rngState: number,             // current Mulberry32 uint32 PRNG state
 *   turn: number,                 // integer turn counter >= 0
 *   score: number,                // integer score >= 0
 *   status: "playing" | "won" | "lost",
 *   message: string,              // latest status/event text (<= 240 chars)
 *   floor: number,                // current floor (1 for RPG; 1..maxFloor for Dungeon)
 *   maxFloor: number,             // 1 for RPG; 3 for Dungeon
 *   map: {
 *     width: number,              // 16 (RPG) or 15 (Dungeon)
 *     height: number,             // 12 (RPG) or 11 (Dungeon)
 *     tiles: string[],            // `height` strings, each of length `width`
 *   },
 *   player: {
 *     x: number,                  // 0 <= x < map.width
 *     y: number,                  // 0 <= y < map.height
 *     facing: "up" | "down" | "left" | "right",
 *     hp: number,                 // 0 <= hp <= maxHp
 *     maxHp: number,              // > 0
 *     atk: number,                // >= 1
 *     def: number,                // >= 0
 *     xp: number,                 // >= 0
 *     nextXp: number,             // > 0
 *     level: number,              // >= 1
 *     potions: number,            // >= 0
 *     keys: number,               // >= 0
 *     gold: number,               // >= 0
 *     inventory: string[],        // bounded list (max 16) of collected item IDs
 *     sprite: string,             // "hero_villager" | "hero_delver"
 *   },
 *   entities: Array<{
 *     id: string,                 // unique entity ID on current floor
 *     kind: "npc" | "enemy" | "item" | "chest" | "shrine" | "relic",
 *     name: string,
 *     x: number,
 *     y: number,
 *     hp: number,                 // > 0 while active for enemies; 0 otherwise
 *     maxHp: number,
 *     atk: number,
 *     def: number,
 *     xpValue: number,
 *     scoreValue: number,
 *     sprite: string,             // see SPRITE SEMANTICS below
 *     hostile: boolean,
 *     active: boolean,            // false once defeated/collected/opened
 *     itemId?: string,            // optional item identifier for pickups
 *     dialogueStep?: number,      // optional NPC dialogue progress
 *   }>,
 *   quests: Array<{
 *     id: string,
 *     title: string,
 *     progress: number,
 *     goal: number,
 *     done: boolean,
 *   }>,
 *   dialogue: {
 *     active: boolean,
 *     npcId: string | null,
 *     speaker: string,
 *     text: string,
 *     step: number,
 *   } | null,
 *   log: string[],                // bounded recent event log (max 8 entries)
 * }
 *
 * ============================================================================
 * MAP TILE SEMANTICS (for separate pixel renderer)
 * ============================================================================
 *   "." : Walkable grass (RPG) or stone floor (Dungeon)
 *   "," : Walkable cobblestone / dirt path
 *   "#" : Solid wall / cottage stone
 *   "T" : Solid pine tree / hedge
 *   "~" : Solid water / stream
 *   "+" : Locked wooden gate / iron door (solid; unlocked with key via bump or interact)
 *   "/" : Open door / unlocked gate (walkable)
 *   "B" : Walkable wooden bridge
 *   "F" : Walkable flower patch / hearth tile
 *   ">" : Walkable stairs down to next floor (Dungeon; press "interact" while standing on it)
 *
 * ============================================================================
 * SPRITE SEMANTICS (original pixel sprite IDs for renderer)
 * ============================================================================
 *   Player:
 *     - "hero_villager" : Cozy RPG protagonist
 *     - "hero_delver"   : Dungeon crawler delver
 *   RPG NPCs & Landmarks:
 *     - "npc_baker"     : Baker Bram (Quest 1: Sunberries)
 *     - "npc_botanist"  : Herbalist Mara (Quest 2: Forest calm & Starlight Shard)
 *     - "npc_stargazer" : Astronomer Sol (Quest 3: Lantern Shrine)
 *     - "shrine_lantern": Sunlit Lantern Pedestal (Win objective)
 *   Dungeon & Shared Entities:
 *     - "enemy_slime"   : Moss Slime (RPG)
 *     - "enemy_sprite"  : Bramble Wisp (RPG)
 *     - "enemy_rat"     : Tunnel Rat (Dungeon)
 *     - "enemy_goblin"  : Cinder Imp (Dungeon)
 *     - "enemy_golem"   : Basalt Warden (Dungeon)
 *     - "item_berry"    : Sunberry
 *     - "item_crystal"  : Starlight Shard
 *     - "item_potion"   : Healing Tea / Draught
 *     - "item_charm"    : Lantern Charm (+2 ATK)
 *     - "item_key"      : Iron Key
 *     - "chest_gold"    : Treasure Chest
 *     - "relic_crown"   : Sunstone Relic (Dungeon Floor 3 Win objective)
 */

const VALID_IDS = new Set(["rpg", "dungeon"]);
const VALID_ACTIONS = new Set(["up", "down", "left", "right", "interact", "potion", "wait"]);
const VALID_STATUSES = new Set(["playing", "won", "lost"]);
const VALID_FACINGS = new Set(["up", "down", "left", "right"]);
const WALKABLE_TILES = new Set([".", ",", "/", "B", "F", ">"]);

const MAX_LOG = 8;
const MAX_INVENTORY = 16;
const MAX_MESSAGE_LEN = 240;

const DIR_DELTAS = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

// ============================================================================
// DETERMINISTIC PRNG & HELPERS
// ============================================================================

function normalizeSeed(seed) {
  if (typeof seed !== "number" || !Number.isFinite(seed)) return 1;
  return (Math.trunc(seed) >>> 0) || 1;
}

function nextRandom(state) {
  let t = (state.rngState + 0x6d2b79f5) >>> 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randInt(state, min, max) {
  return min + Math.floor(nextRandom(state) * (max - min + 1));
}

function clampText(text) {
  const s = String(text ?? "");
  return s.length <= MAX_MESSAGE_LEN ? s : s.slice(0, MAX_MESSAGE_LEN - 3) + "...";
}

function setMessage(state, text) {
  const msg = clampText(text);
  state.message = msg;
  if (!Array.isArray(state.log)) state.log = [];
  if (msg.length > 0 && state.log[state.log.length - 1] !== msg) {
    state.log.push(msg);
    if (state.log.length > MAX_LOG) {
      state.log.splice(0, state.log.length - MAX_LOG);
    }
  }
}

function getTile(map, x, y) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return "#";
  return map.tiles[y][x];
}

function setTile(map, x, y, ch) {
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return;
  const row = map.tiles[y];
  map.tiles[y] = row.slice(0, x) + ch + row.slice(x + 1);
}

function isWalkable(map, x, y) {
  return WALKABLE_TILES.has(getTile(map, x, y));
}

function entityAt(state, x, y, onlyActive = true) {
  return state.entities.find(
    (e) => e.x === x && e.y === y && (!onlyActive || e.active)
  ) || null;
}

function addInventory(player, itemId) {
  if (!itemId) return;
  if (!player.inventory.includes(itemId) && player.inventory.length < MAX_INVENTORY) {
    player.inventory.push(itemId);
  }
}

function awardXp(state, amount) {
  if (amount <= 0) return false;
  const p = state.player;
  p.xp += amount;
  let leveled = false;
  while (p.xp >= p.nextXp) {
    p.xp -= p.nextXp;
    p.level += 1;
    p.maxHp += 5;
    p.hp = p.maxHp;
    p.atk += 2;
    p.def += 1;
    p.nextXp = Math.floor(p.nextXp * 1.6);
    state.score += 30;
    leveled = true;
  }
  return leveled;
}

function updateQuestProgress(state, questId, progress, done) {
  const q = state.quests.find((item) => item.id === questId);
  if (!q) return;
  q.progress = Math.min(q.goal, Math.max(q.progress, progress));
  if (done !== undefined) q.done = Boolean(done);
}

// ============================================================================
// RPG ENGINE ("rpg" — Sunmeadow Vale)
// ============================================================================

const RPG_BASE_MAP = [
  "TTTTTTTTTTTTTTTT",
  "T..F..,..T..+..T",
  "T.###.,..T.....T",
  "T.#.#.,..~..F..T",
  "T..,,,...B.....T",
  "T..,.....~..T..T",
  "T..,,,...~.....T",
  "T.....,..~..F..T",
  "T..F..,..T.....T",
  "T.###.,..T..T..T",
  "T.....,........T",
  "TTTTTTTTTTTTTTTT",
];

function createRpgState(seed) {
  const normSeed = normalizeSeed(seed);
  const state = {
    version: 1,
    id: "rpg",
    seed: normSeed,
    rngState: normSeed,
    turn: 0,
    score: 0,
    status: "playing",
    message: "Welcome to Sunmeadow Vale! Talk to Baker Bram to begin.",
    floor: 1,
    maxFloor: 1,
    map: {
      width: 16,
      height: 12,
      tiles: RPG_BASE_MAP.slice(),
    },
    player: {
      x: 3,
      y: 4,
      facing: "right",
      hp: 24,
      maxHp: 24,
      atk: 5,
      def: 1,
      xp: 0,
      nextXp: 20,
      level: 1,
      potions: 1,
      keys: 0,
      gold: 0,
      inventory: [],
      sprite: "hero_villager",
    },
    entities: [],
    quests: [
      { id: "bake_pie", title: "Gather 2 Sunberries for Bram", progress: 0, goal: 2, done: false },
      { id: "calm_woods", title: "Calm 2 wisps & find Starlight Shard", progress: 0, goal: 3, done: false },
      { id: "light_shrine", title: "Rekindle the Lantern Shrine", progress: 0, goal: 1, done: false },
    ],
    dialogue: null,
    log: [],
  };

  // Fixed NPCs & Shrine
  state.entities.push(
    {
      id: "npc_baker",
      kind: "npc",
      name: "Baker Bram",
      x: 5,
      y: 4,
      hp: 0,
      maxHp: 0,
      atk: 0,
      def: 0,
      xpValue: 0,
      scoreValue: 0,
      sprite: "npc_baker",
      hostile: false,
      active: true,
      dialogueStep: 0,
    },
    {
      id: "npc_botanist",
      kind: "npc",
      name: "Herbalist Mara",
      x: 5,
      y: 8,
      hp: 0,
      maxHp: 0,
      atk: 0,
      def: 0,
      xpValue: 0,
      scoreValue: 0,
      sprite: "npc_botanist",
      hostile: false,
      active: true,
      dialogueStep: 0,
    },
    {
      id: "npc_stargazer",
      kind: "npc",
      name: "Astronomer Sol",
      x: 11,
      y: 2,
      hp: 0,
      maxHp: 0,
      atk: 0,
      def: 0,
      xpValue: 0,
      scoreValue: 0,
      sprite: "npc_stargazer",
      hostile: false,
      active: true,
      dialogueStep: 0,
    },
    {
      id: "shrine_lantern",
      kind: "shrine",
      name: "Sunlit Lantern Shrine",
      x: 13,
      y: 2,
      hp: 0,
      maxHp: 0,
      atk: 0,
      def: 0,
      xpValue: 0,
      scoreValue: 200,
      sprite: "shrine_lantern",
      hostile: false,
      active: true,
    }
  );

  // Deterministic seeded placement of meadow/woods items and creatures
  const meadowSpots = [
    { x: 10, y: 4 },
    { x: 11, y: 4 },
    { x: 13, y: 4 },
    { x: 14, y: 4 },
    { x: 10, y: 6 },
    { x: 11, y: 7 },
    { x: 13, y: 6 },
    { x: 14, y: 7 },
    { x: 12, y: 8 },
    { x: 14, y: 9 },
    { x: 10, y: 10 },
    { x: 12, y: 10 },
  ];

  // Shuffle deterministically with Fisher-Yates
  for (let i = meadowSpots.length - 1; i > 0; i--) {
    const j = randInt(state, 0, i);
    const tmp = meadowSpots[i];
    meadowSpots[i] = meadowSpots[j];
    meadowSpots[j] = tmp;
  }

  const pickups = [
    { id: "berry_1", name: "Sunberry", sprite: "item_berry", itemId: "sunberry", scoreValue: 20 },
    { id: "berry_2", name: "Sunberry", sprite: "item_berry", itemId: "sunberry", scoreValue: 20 },
    { id: "berry_3", name: "Sunberry", sprite: "item_berry", itemId: "sunberry", scoreValue: 20 },
    { id: "crystal_1", name: "Starlight Shard", sprite: "item_crystal", itemId: "starlight_shard", scoreValue: 40 },
    { id: "charm_1", name: "Lantern Charm", sprite: "item_charm", itemId: "lantern_charm", scoreValue: 35 },
    { id: "rpg_potion_1", name: "Berry Tea", sprite: "item_potion", itemId: "potion", scoreValue: 15 },
  ];

  pickups.forEach((p, idx) => {
    const pos = meadowSpots[idx];
    state.entities.push({
      id: p.id,
      kind: "item",
      name: p.name,
      x: pos.x,
      y: pos.y,
      hp: 0,
      maxHp: 0,
      atk: 0,
      def: 0,
      xpValue: 0,
      scoreValue: p.scoreValue,
      sprite: p.sprite,
      hostile: false,
      active: true,
      itemId: p.itemId,
    });
  });

  const creatures = [
    { id: "slime_1", name: "Moss Slime", sprite: "enemy_slime", hp: 8, atk: 3, xpValue: 12, scoreValue: 25 },
    { id: "wisp_1", name: "Bramble Wisp", sprite: "enemy_sprite", hp: 10, atk: 4, xpValue: 15, scoreValue: 30 },
    { id: "wisp_2", name: "Bramble Wisp", sprite: "enemy_sprite", hp: 10, atk: 4, xpValue: 15, scoreValue: 30 },
  ];

  creatures.forEach((c, idx) => {
    const pos = meadowSpots[pickups.length + idx];
    state.entities.push({
      id: c.id,
      kind: "enemy",
      name: c.name,
      x: pos.x,
      y: pos.y,
      hp: c.hp,
      maxHp: c.hp,
      atk: c.atk,
      def: 0,
      xpValue: c.xpValue,
      scoreValue: c.scoreValue,
      sprite: c.sprite,
      hostile: true,
      active: true,
    });
  });

  setMessage(state, state.message);
  return state;
}

// ============================================================================
// DUNGEON ENGINE ("dungeon" — Basalt Depths)
// ============================================================================

function generateDungeonFloor(state, floor) {
  const width = 15;
  const height = 11;
  const grid = Array.from({ length: height }, () => Array(width).fill("#"));

  // Generate 3–4 rooms
  const rooms = [];
  const targetRooms = 4;
  for (let attempt = 0; attempt < 24 && rooms.length < targetRooms; attempt++) {
    const rw = randInt(state, 3, 5);
    const rh = randInt(state, 3, 4);
    const rx = randInt(state, 1, width - rw - 1);
    const ry = randInt(state, 1, height - rh - 1);
    const overlaps = rooms.some(
      (r) => rx <= r.x + r.w && rx + rw >= r.x && ry <= r.y + r.h && ry + rh >= r.y
    );
    if (!overlaps) {
      rooms.push({
        x: rx,
        y: ry,
        w: rw,
        h: rh,
        cx: Math.floor(rx + rw / 2),
        cy: Math.floor(ry + rh / 2),
      });
      for (let y = ry; y < ry + rh; y++) {
        for (let x = rx; x < rx + rw; x++) {
          grid[y][x] = ".";
        }
      }
    }
  }

  // Fallback guarantee: ensure at least 2 rooms if random placement was unlucky
  if (rooms.length < 2) {
    rooms.length = 0;
    const fallback = [
      { x: 1, y: 1, w: 4, h: 4, cx: 3, cy: 3 },
      { x: 9, y: 5, w: 4, h: 4, cx: 11, cy: 7 },
    ];
    for (const r of fallback) {
      rooms.push(r);
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          grid[y][x] = ".";
        }
      }
    }
  }

  // Connect rooms in sequence with L-shaped corridors so every room is reachable
  for (let i = 1; i < rooms.length; i++) {
    const a = rooms[i - 1];
    const b = rooms[i];
    let cx = a.cx;
    let cy = a.cy;
    while (cx !== b.cx) {
      grid[cy][cx] = ".";
      cx += cx < b.cx ? 1 : -1;
    }
    while (cy !== b.cy) {
      grid[cy][cx] = ".";
      cy += cy < b.cy ? 1 : -1;
    }
    grid[cy][cx] = ".";
  }

  const startRoom = rooms[0];
  const endRoom = rooms[rooms.length - 1];
  state.player.x = startRoom.cx;
  state.player.y = startRoom.cy;

  if (floor < state.maxFloor) {
    grid[endRoom.cy][endRoom.cx] = ">";
  }

  state.map = {
    width,
    height,
    tiles: grid.map((row) => row.join("")),
  };

  // Collect all reachable floor tiles (excluding player spawn and exit)
  const visited = new Set([`${state.player.x},${state.player.y}`]);
  const queue = [{ x: state.player.x, y: state.player.y }];
  const floorSpots = [];

  while (queue.length > 0) {
    const cur = queue.shift();
    if (!(cur.x === state.player.x && cur.y === state.player.y) &&
        !(cur.x === endRoom.cx && cur.y === endRoom.cy)) {
      floorSpots.push(cur);
    }
    for (const d of Object.values(DIR_DELTAS)) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      const key = `${nx},${ny}`;
      if (!visited.has(key) && isWalkable(state.map, nx, ny)) {
        visited.add(key);
        queue.push({ x: nx, y: ny });
      }
    }
  }

  // Shuffle reachable spots deterministically
  for (let i = floorSpots.length - 1; i > 0; i--) {
    const j = randInt(state, 0, i);
    const tmp = floorSpots[i];
    floorSpots[i] = floorSpots[j];
    floorSpots[j] = tmp;
  }

  state.entities = [];
  let spotIdx = 0;

  // On final floor, place Sunstone Relic in endRoom
  if (floor === state.maxFloor) {
    state.entities.push({
      id: `relic_f${floor}`,
      kind: "relic",
      name: "Sunstone Relic",
      x: endRoom.cx,
      y: endRoom.cy,
      hp: 0,
      maxHp: 0,
      atk: 0,
      def: 0,
      xpValue: 0,
      scoreValue: 300,
      sprite: "relic_crown",
      hostile: false,
      active: true,
    });
  }

  // Place 2 treasure chests per floor
  const chestCount = Math.min(2, floorSpots.length - spotIdx);
  for (let i = 0; i < chestCount; i++) {
    const pos = floorSpots[spotIdx++];
    state.entities.push({
      id: `chest_f${floor}_${i}`,
      kind: "chest",
      name: "Treasure Chest",
      x: pos.x,
      y: pos.y,
      hp: 0,
      maxHp: 0,
      atk: 0,
      def: 0,
      xpValue: 0,
      scoreValue: 60 + floor * 20,
      sprite: "chest_gold",
      hostile: false,
      active: true,
    });
  }

  // Place 1-2 potions per floor
  const potionCount = Math.min(floor === 1 ? 1 : 2, floorSpots.length - spotIdx);
  for (let i = 0; i < potionCount; i++) {
    const pos = floorSpots[spotIdx++];
    state.entities.push({
      id: `potion_f${floor}_${i}`,
      kind: "item",
      name: "Healing Draught",
      x: pos.x,
      y: pos.y,
      hp: 0,
      maxHp: 0,
      atk: 0,
      def: 0,
      xpValue: 0,
      scoreValue: 15,
      sprite: "item_potion",
      hostile: false,
      active: true,
      itemId: "potion",
    });
  }

  // Place enemies scaled by floor (prefer spots at Manhattan distance >= 3 from player)
  const farSpots = floorSpots
    .slice(spotIdx)
    .filter((p) => Math.abs(p.x - state.player.x) + Math.abs(p.y - state.player.y) >= 3);
  const enemyPool = farSpots.length >= 2 ? farSpots : floorSpots.slice(spotIdx);
  const enemyCount = Math.min(2 + floor, enemyPool.length);

  for (let i = 0; i < enemyCount; i++) {
    const pos = enemyPool[i];
    const roll = nextRandom(state);
    let template;
    if (floor === 1) {
      template = roll < 0.65
        ? { name: "Tunnel Rat", sprite: "enemy_rat", hp: 7, atk: 3, def: 0, xp: 10, score: 25 }
        : { name: "Cinder Imp", sprite: "enemy_goblin", hp: 10, atk: 4, def: 1, xp: 15, score: 35 };
    } else if (floor === 2) {
      template = roll < 0.55
        ? { name: "Cinder Imp", sprite: "enemy_goblin", hp: 11, atk: 4, def: 1, xp: 16, score: 40 }
        : { name: "Basalt Warden", sprite: "enemy_golem", hp: 15, atk: 5, def: 2, xp: 24, score: 55 };
    } else {
      template = roll < 0.4
        ? { name: "Cinder Imp", sprite: "enemy_goblin", hp: 12, atk: 5, def: 1, xp: 18, score: 45 }
        : { name: "Basalt Warden", sprite: "enemy_golem", hp: 17, atk: 6, def: 2, xp: 28, score: 65 };
    }

    state.entities.push({
      id: `enemy_f${floor}_${i}`,
      kind: "enemy",
      name: template.name,
      x: pos.x,
      y: pos.y,
      hp: template.hp,
      maxHp: template.hp,
      atk: template.atk,
      def: template.def,
      xpValue: template.xp,
      scoreValue: template.score,
      sprite: template.sprite,
      hostile: true,
      active: true,
    });
  }
}

function createDungeonState(seed) {
  const normSeed = normalizeSeed(seed);
  const state = {
    version: 1,
    id: "dungeon",
    seed: normSeed,
    rngState: normSeed,
    turn: 0,
    score: 0,
    status: "playing",
    message: "Entered Basalt Depths Floor 1. Find the stairs (>)!",
    floor: 1,
    maxFloor: 3,
    map: { width: 15, height: 11, tiles: [] },
    player: {
      x: 1,
      y: 1,
      facing: "right",
      hp: 26,
      maxHp: 26,
      atk: 6,
      def: 1,
      xp: 0,
      nextXp: 20,
      level: 1,
      potions: 1,
      keys: 0,
      gold: 0,
      inventory: [],
      sprite: "hero_delver",
    },
    entities: [],
    quests: [
      { id: "reach_depths", title: "Descend to Floor 3 & claim the Sunstone Relic", progress: 1, goal: 3, done: false },
    ],
    dialogue: null,
    log: [],
  };

  generateDungeonFloor(state, 1);
  setMessage(state, state.message);
  return state;
}

// ============================================================================
// SHARED TURN & INTERACTION LOGIC
// ============================================================================

function collectEntity(state, ent) {
  const p = state.player;
  ent.active = false;
  state.score += ent.scoreValue;

  if (ent.kind === "relic") {
    addInventory(p, "sunstone_relic");
    updateQuestProgress(state, "reach_depths", state.maxFloor, true);
    state.status = "won";
    setMessage(state, "You claimed the Sunstone Relic and conquered the Basalt Depths!");
    return;
  }

  if (ent.kind === "chest") {
    const bonusGold = 15 + state.floor * 10;
    p.gold += bonusGold;
    const gotPotion = nextRandom(state) < 0.5;
    if (gotPotion) {
      p.potions += 1;
      setMessage(state, `Opened ${ent.name}: +${bonusGold} gold and 1 Healing Draught!`);
    } else {
      setMessage(state, `Opened ${ent.name}: +${bonusGold} gold!`);
    }
    return;
  }

  if (ent.itemId === "potion") {
    p.potions += 1;
    setMessage(state, `Picked up ${ent.name}. Potions: ${p.potions}.`);
    return;
  }

  if (ent.itemId === "sunberry") {
    p.gold += 1; // track berry count via inventory + quest progress
    const q = state.quests.find((item) => item.id === "bake_pie");
    if (q && !q.done) {
      q.progress = Math.min(q.goal, q.progress + 1);
    }
    addInventory(p, "sunberry");
    setMessage(state, "Picked up a Sunberry! Bring 2 to Baker Bram.");
    return;
  }

  if (ent.itemId === "starlight_shard") {
    addInventory(p, "starlight_shard");
    const q = state.quests.find((item) => item.id === "calm_woods");
    if (q && !q.done) {
      q.progress = Math.min(q.goal, q.progress + 1);
    }
    setMessage(state, "Found the Starlight Shard! Herbalist Mara will want to see this.");
    return;
  }

  if (ent.itemId === "lantern_charm") {
    addInventory(p, "lantern_charm");
    p.atk += 2;
    setMessage(state, "Equipped Lantern Charm! (+2 ATK)");
    return;
  }

  setMessage(state, `Collected ${ent.name}.`);
}

function attackEnemy(state, enemy) {
  const p = state.player;
  const dmg = Math.max(1, p.atk - enemy.def);
  enemy.hp = Math.max(0, enemy.hp - dmg);

  if (enemy.hp === 0) {
    enemy.active = false;
    state.score += enemy.scoreValue;
    const leveled = awardXp(state, enemy.xpValue);

    if (state.id === "rpg") {
      const q = state.quests.find((item) => item.id === "calm_woods");
      if (q && !q.done) {
        const calmedCount = state.entities.filter(
          (e) => e.kind === "enemy" && !e.active
        ).length;
        const hasShard = p.inventory.includes("starlight_shard") ? 1 : 0;
        q.progress = Math.min(q.goal, Math.min(2, calmedCount) + hasShard);
      }
    }

    const lvlText = leveled ? ` Level up! Lv.${p.level}!` : "";
    setMessage(state, `Defeated ${enemy.name} (+${enemy.xpValue} XP).${lvlText}`);
  } else {
    setMessage(state, `Hit ${enemy.name} for ${dmg} dmg (${enemy.hp}/${enemy.maxHp} HP).`);
  }
}

function runRpgDialogue(state, npc) {
  const p = state.player;
  if (npc.id === "npc_baker") {
    const q = state.quests.find((item) => item.id === "bake_pie");
    if (q.done) {
      state.dialogue = {
        active: true,
        npcId: npc.id,
        speaker: npc.name,
        text: "The Sunberry pie smells wonderful! Safe travels, friend.",
        step: 1,
      };
    } else if (q.progress >= q.goal) {
      q.done = true;
      state.score += 50;
      p.potions += 1;
      p.atk += 1;
      const leveled = awardXp(state, 25);
      state.dialogue = {
        active: true,
        npcId: npc.id,
        speaker: npc.name,
        text: `Thank you for the Sunberries! Take this Berry Tea & +1 ATK.${leveled ? " Level Up!" : ""}`,
        step: 2,
      };
    } else {
      state.dialogue = {
        active: true,
        npcId: npc.id,
        speaker: npc.name,
        text: `Could you gather 2 Sunberries from across the bridge? (${q.progress}/2)`,
        step: 0,
      };
    }
    setMessage(state, `${npc.name}: ${state.dialogue.text}`);
    return;
  }

  if (npc.id === "npc_botanist") {
    const q = state.quests.find((item) => item.id === "calm_woods");
    if (q.done) {
      state.dialogue = {
        active: true,
        npcId: npc.id,
        speaker: npc.name,
        text: "The northern gate is yours to open with the Shrine Key.",
        step: 1,
      };
    } else if (q.progress >= q.goal) {
      q.done = true;
      state.score += 80;
      p.keys += 1;
      p.potions += 1;
      const leveled = awardXp(state, 40);
      state.dialogue = {
        active: true,
        npcId: npc.id,
        speaker: npc.name,
        text: `The woods are calm! Here is the Shrine Key and Berry Tea.${leveled ? " Level Up!" : ""}`,
        step: 2,
      };
    } else {
      state.dialogue = {
        active: true,
        npcId: npc.id,
        speaker: npc.name,
        text: `Calm 2 creatures in the east woods & bring a Starlight Shard (${q.progress}/3).`,
        step: 0,
      };
    }
    setMessage(state, `${npc.name}: ${state.dialogue.text}`);
    return;
  }

  if (npc.id === "npc_stargazer") {
    state.dialogue = {
      active: true,
      npcId: npc.id,
      speaker: npc.name,
      text: p.keys > 0
        ? "You have the Shrine Key! Unlock the gate (+) and rekindle the Lantern Shrine."
        : "Herbalist Mara holds the Shrine Key for those who calm the Whispering Woods.",
      step: 0,
    };
    setMessage(state, `${npc.name}: ${state.dialogue.text}`);
  }
}

function handleInteract(state) {
  if (state.dialogue && state.dialogue.active) {
    state.dialogue = null;
    setMessage(state, "Dialogue closed.");
    return true;
  }

  const p = state.player;
  const currentTile = getTile(state.map, p.x, p.y);

  // Dungeon stairs descent
  if (state.id === "dungeon" && currentTile === ">") {
    state.floor += 1;
    state.score += 100;
    p.hp = Math.min(p.maxHp, p.hp + 4);
    updateQuestProgress(state, "reach_depths", state.floor, false);
    generateDungeonFloor(state, state.floor);
    const goalText = state.floor === state.maxFloor
      ? "Find the Sunstone Relic!"
      : "Find the stairs (>).";
    setMessage(state, `Descended to Floor ${state.floor}! (+4 HP) ${goalText}`);
    return true;
  }

  // Check facing tile first, then any orthogonal neighbor
  const d = DIR_DELTAS[p.facing];
  const candidates = [
    { x: p.x + d.dx, y: p.y + d.dy },
    ...Object.values(DIR_DELTAS).map((dir) => ({ x: p.x + dir.dx, y: p.y + dir.dy })),
  ];

  for (const pos of candidates) {
    if (getTile(state.map, pos.x, pos.y) === "+" && p.keys > 0) {
      p.keys -= 1;
      setTile(state.map, pos.x, pos.y, "/");
      setMessage(state, "Unlocked the gate with your key!");
      return true;
    }

    const ent = entityAt(state, pos.x, pos.y, true);
    if (!ent) continue;

    if (ent.kind === "npc") {
      runRpgDialogue(state, ent);
      return true;
    }

    if (ent.kind === "shrine") {
      state.score += ent.scoreValue;
      updateQuestProgress(state, "light_shrine", 1, true);
      state.status = "won";
      setMessage(state, "You rekindled the Sunlit Lantern Shrine! Sunmeadow Vale shines bright!");
      return true;
    }

    if (ent.kind === "chest" || ent.kind === "item" || ent.kind === "relic") {
      collectEntity(state, ent);
      return true;
    }

    if (ent.kind === "enemy") {
      attackEnemy(state, ent);
      return true;
    }
  }

  setMessage(state, "Nothing nearby to interact with.");
  return true;
}

function runEnemyTurns(state) {
  if (state.status !== "playing") return;
  const p = state.player;

  for (const ent of state.entities) {
    if (!ent.active || !ent.hostile) continue;
    const dist = Math.abs(ent.x - p.x) + Math.abs(ent.y - p.y);
    if (dist > 6) continue;

    if (dist === 1) {
      const dmg = Math.max(1, ent.atk - p.def);
      p.hp = Math.max(0, p.hp - dmg);
      if (p.hp === 0) {
        state.status = "lost";
        setMessage(
          state,
          state.id === "rpg"
            ? `${ent.name} overwhelmed you in the woods...`
            : `${ent.name} defeated you on Floor ${state.floor}...`
        );
        return;
      }
      setMessage(state, `${state.message} ${ent.name} hits you for ${dmg} dmg!`);
      continue;
    }

    // Move 1 step closer if possible
    const stepX = ent.x < p.x ? 1 : ent.x > p.x ? -1 : 0;
    const stepY = ent.y < p.y ? 1 : ent.y > p.y ? -1 : 0;
    const tryMoves =
      Math.abs(ent.x - p.x) >= Math.abs(ent.y - p.y)
        ? [{ dx: stepX, dy: 0 }, { dx: 0, dy: stepY }]
        : [{ dx: 0, dy: stepY }, { dx: stepX, dy: 0 }];

    for (const m of tryMoves) {
      if (m.dx === 0 && m.dy === 0) continue;
      const nx = ent.x + m.dx;
      const ny = ent.y + m.dy;
      if (
        isWalkable(state.map, nx, ny) &&
        !(nx === p.x && ny === p.y) &&
        !entityAt(state, nx, ny, true)
      ) {
        ent.x = nx;
        ent.y = ny;
        break;
      }
    }
  }
}

// ============================================================================
// PUBLIC API
// ============================================================================

export function create(id, seed = 1) {
  if (!VALID_IDS.has(id)) {
    throw new Error(`Invalid game id "${id}". Expected "rpg" or "dungeon".`);
  }
  return id === "rpg" ? createRpgState(seed) : createDungeonState(seed);
}

export function step(state, action) {
  if (!state || state.status !== "playing" || !VALID_ACTIONS.has(action)) {
    return state;
  }

  const p = state.player;

  if (action === "potion") {
    if (p.potions <= 0) {
      setMessage(state, "No potions left!");
      return state;
    }
    p.potions -= 1;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + 12);
    state.turn += 1;
    setMessage(state, `Drank potion (+${p.hp - before} HP).`);
    runEnemyTurns(state);
    return state;
  }

  if (action === "wait") {
    if (state.dialogue && state.dialogue.active) {
      state.dialogue = null;
    }
    state.turn += 1;
    if (state.id === "rpg") {
      const hasAdjacentEnemy = state.entities.some(
        (e) => e.active && e.hostile && Math.abs(e.x - p.x) + Math.abs(e.y - p.y) === 1
      );
      if (!hasAdjacentEnemy && p.hp < p.maxHp) {
        p.hp = Math.min(p.maxHp, p.hp + 1);
        setMessage(state, "Rested for a moment (+1 HP).");
      } else {
        setMessage(state, "Waited a turn.");
      }
    } else {
      setMessage(state, "Held position for 1 turn.");
    }
    runEnemyTurns(state);
    return state;
  }

  if (action === "interact") {
    state.turn += 1;
    handleInteract(state);
    if (state.status === "playing" && !(state.dialogue && state.dialogue.active)) {
      runEnemyTurns(state);
    }
    return state;
  }

  // Movement actions: up, down, left, right
  if (state.dialogue && state.dialogue.active) {
    state.dialogue = null;
  }

  p.facing = action;
  const { dx, dy } = DIR_DELTAS[action];
  const nx = p.x + dx;
  const ny = p.y + dy;
  const targetTile = getTile(state.map, nx, ny);

  if (targetTile === "+") {
    if (p.keys > 0) {
      p.keys -= 1;
      setTile(state.map, nx, ny, "/");
      p.x = nx;
      p.y = ny;
      state.turn += 1;
      setMessage(state, "Unlocked and stepped through the gate!");
      runEnemyTurns(state);
    } else {
      setMessage(state, "The gate is locked. You need a key.");
    }
    return state;
  }

  const ent = entityAt(state, nx, ny, true);
  if (ent) {
    if (ent.kind === "enemy") {
      state.turn += 1;
      attackEnemy(state, ent);
      runEnemyTurns(state);
      return state;
    }
    if (ent.kind === "npc") {
      state.turn += 1;
      runRpgDialogue(state, ent);
      return state;
    }
    if (ent.kind === "shrine") {
      state.turn += 1;
      state.score += ent.scoreValue;
      updateQuestProgress(state, "light_shrine", 1, true);
      state.status = "won";
      setMessage(state, "You rekindled the Sunlit Lantern Shrine! Sunmeadow Vale shines bright!");
      return state;
    }
    if (ent.kind === "item" || ent.kind === "chest" || ent.kind === "relic") {
      p.x = nx;
      p.y = ny;
      state.turn += 1;
      collectEntity(state, ent);
      runEnemyTurns(state);
      return state;
    }
  }

  if (!isWalkable(state.map, nx, ny)) {
    setMessage(state, "Blocked.");
    return state;
  }

  p.x = nx;
  p.y = ny;
  state.turn += 1;
  if (state.id === "dungeon" && getTile(state.map, nx, ny) === ">") {
    setMessage(state, "Standing on stairs (>). Press interact to descend.");
  }
  runEnemyTurns(state);
  return state;
}

export function validate(state) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return false;
  if (state.version !== 1) return false;
  if (!VALID_IDS.has(state.id)) return false;
  if (!Number.isInteger(state.seed) || state.seed < 0) return false;
  if (!Number.isInteger(state.rngState) || state.rngState < 0) return false;
  if (!Number.isInteger(state.turn) || state.turn < 0) return false;
  if (typeof state.score !== "number" || !Number.isFinite(state.score) || state.score < 0) return false;
  if (!VALID_STATUSES.has(state.status)) return false;
  if (typeof state.message !== "string") return false;
  if (!Number.isInteger(state.floor) || !Number.isInteger(state.maxFloor)) return false;
  if (state.floor < 1 || state.maxFloor < 1 || state.floor > state.maxFloor) return false;

  // Map validation
  const m = state.map;
  if (!m || typeof m !== "object") return false;
  if (!Number.isInteger(m.width) || m.width <= 0) return false;
  if (!Number.isInteger(m.height) || m.height <= 0) return false;
  if (!Array.isArray(m.tiles) || m.tiles.length !== m.height) return false;
  for (const row of m.tiles) {
    if (typeof row !== "string" || row.length !== m.width) return false;
  }

  // Player validation
  const p = state.player;
  if (!p || typeof p !== "object") return false;
  if (!Number.isInteger(p.x) || p.x < 0 || p.x >= m.width) return false;
  if (!Number.isInteger(p.y) || p.y < 0 || p.y >= m.height) return false;
  if (!VALID_FACINGS.has(p.facing)) return false;
  if (typeof p.hp !== "number" || !Number.isFinite(p.hp) || p.hp < 0) return false;
  if (typeof p.maxHp !== "number" || !Number.isFinite(p.maxHp) || p.maxHp <= 0) return false;
  if (p.hp > p.maxHp) return false;
  if (typeof p.atk !== "number" || !Number.isFinite(p.atk) || p.atk < 1) return false;
  if (typeof p.def !== "number" || !Number.isFinite(p.def) || p.def < 0) return false;
  if (typeof p.xp !== "number" || !Number.isFinite(p.xp) || p.xp < 0) return false;
  if (typeof p.nextXp !== "number" || !Number.isFinite(p.nextXp) || p.nextXp <= 0) return false;
  if (!Number.isInteger(p.level) || p.level < 1) return false;
  if (!Number.isInteger(p.potions) || p.potions < 0) return false;
  if (!Number.isInteger(p.keys) || p.keys < 0) return false;
  if (typeof p.gold !== "number" || !Number.isFinite(p.gold) || p.gold < 0) return false;
  if (!Array.isArray(p.inventory) || p.inventory.length > MAX_INVENTORY) return false;
  if (typeof p.sprite !== "string" || p.sprite.length === 0) return false;

  // Entities validation
  if (!Array.isArray(state.entities) || state.entities.length > 64) return false;
  for (const e of state.entities) {
    if (!e || typeof e !== "object") return false;
    if (typeof e.id !== "string" || e.id.length === 0) return false;
    if (typeof e.kind !== "string" || typeof e.name !== "string") return false;
    if (!Number.isInteger(e.x) || e.x < 0 || e.x >= m.width) return false;
    if (!Number.isInteger(e.y) || e.y < 0 || e.y >= m.height) return false;
    if (typeof e.hp !== "number" || !Number.isFinite(e.hp) || e.hp < 0) return false;
    if (typeof e.maxHp !== "number" || !Number.isFinite(e.maxHp) || e.maxHp < 0) return false;
    if (typeof e.sprite !== "string" || e.sprite.length === 0) return false;
    if (typeof e.active !== "boolean" || typeof e.hostile !== "boolean") return false;
  }

  // Quests, dialogue, log
  if (!Array.isArray(state.quests) || state.quests.length > 16) return false;
  if (!Array.isArray(state.log) || state.log.length > MAX_LOG) return false;
  if (state.dialogue !== null) {
    if (typeof state.dialogue !== "object") return false;
    if (typeof state.dialogue.active !== "boolean") return false;
    if (typeof state.dialogue.speaker !== "string") return false;
    if (typeof state.dialogue.text !== "string") return false;
    if (!Number.isInteger(state.dialogue.step)) return false;
  }

  return true;
}
