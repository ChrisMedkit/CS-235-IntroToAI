/**
 * @fileoverview Original hand-designed 16x16 pixel-art sprite & tile renderer
 * for Christopia Arcade Adventures ("rpg" and "dungeon").
 *
 * Zero copyrighted assets, zero placeholder shapes.
 * Every sprite and tile is drawn from explicit pixel matrices with shading,
 * outlines, highlights, and 2-frame idle animation support.
 */

export const TILE_SIZE = 16;

// ============================================================================
// SKIN PALETTES (player tunic/cloak & accent colors)
// ============================================================================

const SKIN_PALETTES = {
  blue: {
    main: "#2a7de1",
    light: "#6bb8ff",
    dark: "#16468a",
    trim: "#f5d76e",
  },
  amber: {
    main: "#e08a1e",
    light: "#ffc25c",
    dark: "#8c480a",
    trim: "#fff2b2",
  },
  mint: {
    main: "#22a878",
    light: "#6fe3b4",
    dark: "#0f5e43",
    trim: "#e8fff4",
  },
};

// ============================================================================
// SHARED PIXEL MATRIX RASTERIZER + CACHE
// ============================================================================

const SHARED_PALETTE = {
  ".": null, // transparent
  "k": "#181425", // deep ink outline
  "w": "#ffffff", // pure highlight
  "s": "#ffd4a3", // warm skin
  "S": "#e0a370", // shaded skin
  "r": "#d94141", // ruby red
  "R": "#8f1d2c", // dark red
  "g": "#3cb35a", // leaf green
  "G": "#1f6e38", // dark green
  "l": "#8be870", // bright lime
  "y": "#ffd94a", // gold / yellow
  "Y": "#c98e1a", // deep gold
  "o": "#f28c28", // orange / ember
  "O": "#a84b14", // burnt orange
  "b": "#3b7dd8", // cobalt blue
  "B": "#1e427d", // navy blue
  "c": "#6de8ff", // cyan / starlight
  "C": "#2994b8", // deep cyan
  "p": "#9b5de5", // violet
  "P": "#5a2a96", // deep violet
  "n": "#8c5a3c", // wood brown
  "N": "#54321d", // dark wood
  "t": "#c48a5a", // tan / light wood
  "a": "#9aa6b8", // steel / stone light
  "A": "#586375", // steel / stone mid
  "d": "#333947", // dark basalt / iron
  "D": "#222533", // shadow charcoal
  "h": "#f4f6fc", // cloth white
  "H": "#c5cde0", // cloth shadow
  "e": "#ff5c8a", // berry / rose
  "E": "#b82854", // dark rose
  "m": "#5ce68a", // slime mint
  "M": "#289e56", // slime mid
};

const spriteCache = new Map();

function createOffscreenCanvas(w, h) {
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}

function rasterizeMatrix(matrix, palette) {
  const h = matrix.length;
  const w = matrix[0].length;
  const canvas = createOffscreenCanvas(w, h);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  for (let y = 0; y < h; y++) {
    const row = matrix[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      const color = palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

function getCachedSprite(key, matrix, extraPalette = null) {
  if (spriteCache.has(key)) return spriteCache.get(key);
  const pal = extraPalette ? { ...SHARED_PALETTE, ...extraPalette } : SHARED_PALETTE;
  const img = rasterizeMatrix(matrix, pal);
  spriteCache.set(key, img);
  return img;
}

// ============================================================================
// 16x16 HAND-DESIGNED PIXEL MATRICES — CHARACTERS & NPCS
// ============================================================================

// Player: Villager ("hero_villager") — uses 1=main, 2=light, 3=dark, 4=trim
const HERO_VILLAGER_FRAMES = [
  [
    ".....kkkkkk.....",
    "....knnnnnnk....",
    "...knnttttnnk...",
    "...knssssssnk...",
    "...kskskksksk...",
    "...kssssssssk...",
    "....kSSSSSSk....",
    "...kk224422kk...",
    "..k2211441122k..",
    "..k1111111111k..",
    "..ks11333311sk..",
    "...k33333333k...",
    "....k33kk33k....",
    "....knnkknnk....",
    "...kNNNk.kNNNk..",
    "...kkkk...kkkk..",
  ],
  [
    "................",
    ".....kkkkkk.....",
    "....knnnnnnk....",
    "...knnttttnnk...",
    "...knssssssnk...",
    "...kskskksksk...",
    "...kssssssssk...",
    "....kSSSSSSk....",
    "...kk224422kk...",
    "..k2211441122k..",
    "..ks11111111sk..",
    "...k11333311k...",
    "....k33kk33k....",
    "....knnkknnk....",
    "....kNNkkNNk....",
    "....kkkkkkk.....",
  ],
];

// Player: Dungeon Delver ("hero_delver") — hooded cloak + lantern pack
const HERO_DELVER_FRAMES = [
  [
    ".....kkkkkk.....",
    "....k222222k....",
    "...k21111112k...",
    "...k11kkkk11k...",
    "...k1kykkyk1k...",
    "...k1kSSSSk1k...",
    "....k334433k....",
    "...ka211112ak...",
    "..kA11144111Ak..",
    "..k3111111113k..",
    "..ks33333333yk..",
    "...k33333333k...",
    "....kddkkddk....",
    "....kAAkkAAk....",
    "...kdddk.kdddk..",
    "...kkkk...kkkk..",
  ],
  [
    "................",
    ".....kkkkkk.....",
    "....k222222k....",
    "...k21111112k...",
    "...k11kkkk11k...",
    "...k1kykkyk1k...",
    "...k1kSSSSk1k...",
    "....k334433k....",
    "...ka211112ak...",
    "..kA11144111Ak..",
    "..ks31111113yk..",
    "...k33333333k...",
    "....kddkkddk....",
    "....kAAkkAAk....",
    "....kddkkddk....",
    "....kkkkkkk.....",
  ],
];

// Baker Bram ("npc_baker") — tall chef toque, rosy cheeks, golden pie
const NPC_BAKER_FRAMES = [
  [
    "....kkhhhhkk....",
    "...khhhhhhhhk...",
    "...khHhhhhHhk...",
    "....kHHHHHHk....",
    "...knssssssnk...",
    "...kskskksksk...",
    "...ksessssesk...",
    "....kSSSSSSk....",
    "...krrhhhhrrk...",
    "..krrhHHHHhrrk..",
    "..ksrhhyyyhnsk..",
    "...khhYyyyYhk...",
    "....khHkkHhk....",
    "....knnkknnk....",
    "...kNNNk.kNNNk..",
    "...kkkk...kkkk..",
  ],
  [
    "................",
    "....kkhhhhkk....",
    "...khhhhhhhhk...",
    "...khHhhhhHhk...",
    "....kHHHHHHk....",
    "...knssssssnk...",
    "...kskskksksk...",
    "...ksessssesk...",
    "....kSSSSSSk....",
    "...krrhhhhrrk...",
    "..krrhHHHHhrrk..",
    "..ksrhhyyyhnsk..",
    "...khhYyyyYhk...",
    "....khHkkHhk....",
    "....knnkkNNk....",
    "....kkkkkkk.....",
  ],
];

// Herbalist Mara ("npc_botanist") — wide leaf-trimmed sunhat, herb satchel
const NPC_BOTANIST_FRAMES = [
  [
    ".....kkkkkk.....",
    "...kggggggggk...",
    "..kglgggggelgk..",
    ".kGGGGGGGGGGGGk.",
    "...knssssssnk...",
    "...kskskksksk...",
    "...kssssssssk...",
    "....kSSSSSSk....",
    "...kggttttggk...",
    "..kggGttttGggk..",
    "..ksGGnnnnGGsk..",
    "...kGGnccnGGk...",
    "....kGGkkGGk....",
    "....knnkknnk....",
    "...kNNNk.kNNNk..",
    "...kkkk...kkkk..",
  ],
  [
    "................",
    ".....kkkkkk.....",
    "...kggggggggk...",
    "..kglgggggelgk..",
    ".kGGGGGGGGGGGGk.",
    "...knssssssnk...",
    "...kskskksksk...",
    "...kssssssssk...",
    "....kSSSSSSk....",
    "...kggttttggk...",
    "..kggGttttGggk..",
    "..ksGGnnnnGGsk..",
    "...kGGnccnGGk...",
    "....kGGkkGGk....",
    "....knnkkNNk....",
    "....kkkkkkk.....",
  ],
];

// Astronomer Sol ("npc_stargazer") — starry wizard hat, spectacles, lantern
const NPC_STARGAZER_FRAMES = [
  [
    ".......kk.......",
    "......kBBk......",
    ".....kBbbBk.....",
    "....kBbybbBk....",
    "...kBBbbbbBBk...",
    "..kyyyyyyyyyyk..",
    "...kssssssssk...",
    "...kckksskkck...",
    "...kssssssssk...",
    "....kHhhhhHk....",
    "..kpBBBBBBBBpk..",
    "..ksBByccyBBsk..",
    "...kBBBBBBBBk...",
    "....kBBkkBBk....",
    "...kdddk.kdddk..",
    "...kkkk...kkkk..",
  ],
  [
    "................",
    ".......kk.......",
    "......kBBk......",
    ".....kBbbBk.....",
    "....kBbybbBk....",
    "...kBBbbbbBBk...",
    "..kyyyyyyyyyyk..",
    "...kssssssssk...",
    "...kckksskkck...",
    "...kssssssssk...",
    "....kHhhhhHk....",
    "..kpBBBBBBBBpk..",
    "..ksBBywwyBBsk..",
    "...kBBBBBBBBk...",
    "....kBBkkBBk....",
    "....kddkkddk....",
  ],
];

// ============================================================================
// 16x16 HAND-DESIGNED PIXEL MATRICES — MONSTERS
// ============================================================================

// Moss Slime ("enemy_slime")
const ENEMY_SLIME_FRAMES = [
  [
    ".......kg.......",
    "......klgk......",
    ".......kGk......",
    ".....kkkkkk.....",
    "...kkmmmmmmkk...",
    "..kmwwmmmmmmmk..",
    "..kmwmmmmmmmmk..",
    ".kmmmkkmmkkmmmk.",
    ".kmmmkkmmkkmmmk.",
    ".kmmmmmmmmmmmmk.",
    ".kMMmmmmmmmmMMk.",
    "..kMMMMMMMMMMk..",
    "..kGGGGGGGGGGk..",
    "...kkkkkkkkkk...",
    "................",
    "................",
  ],
  [
    "................",
    ".......kg.......",
    "......klgk......",
    ".......kGk......",
    "....kkkkkkkk....",
    "..kkmmmmmmmmkk..",
    ".kmwwmmmmmmmmmk.",
    ".kmwmmmmmmmmmmk.",
    ".kmmmkkmmkkmmmk.",
    ".kmmmkkmmkkmmmk.",
    ".kMMmmmmmmmmMMk.",
    ".kMMMMMMMMMMMMk.",
    "..kGGGGGGGGGGk..",
    "...kkkkkkkkkk...",
    "................",
    "................",
  ],
];

// Bramble Wisp ("enemy_sprite")
const ENEMY_SPRITE_FRAMES = [
  [
    "....kc....ck....",
    ".....k....k.....",
    ".....kkkkkk.....",
    "...kkppppppkk...",
    "..kppccccccppk..",
    "..kpccppppccpk..",
    ".kpppyyppyypppk.",
    ".kpppyyppyypppk.",
    ".kppppppppppppk.",
    "..kpPPPPPPPPpk..",
    "...kPPgPPgPPk...",
    "....kPggggPk....",
    ".....kPPPPk.....",
    "......k..k......",
    "................",
    "................",
  ],
  [
    "................",
    "....kc....ck....",
    ".....kkkkkk.....",
    "...kkppppppkk...",
    "..kppccccccppk..",
    "..kpccppppccpk..",
    ".kpppyyppyypppk.",
    ".kpppyyppyypppk.",
    ".kppppppppppppk.",
    "..kpPPPPPPPPpk..",
    "...kPPgPPgPPk...",
    "....kPggggPk....",
    ".....kPPPPk.....",
    ".....k....k.....",
    "................",
    "................",
  ],
];

// Tunnel Rat ("enemy_rat")
const ENEMY_RAT_FRAMES = [
  [
    "................",
    "...kk......kk...",
    "..keek....keek..",
    "..kenkkkkkknek..",
    "...knnnnnnnnk...",
    "..knnnrkknrnk...",
    "..knnnnnnnnnk...",
    ".kttnnnnnnnttk..",
    "..kknnnnnnnkk...",
    "...knnnnnnnnk...",
    "..kNNNNNNNNNNk..",
    "..kNNnnnnnnNNk..",
    "...kNNk..kNNk...",
    "..kttk....kttke.",
    "...kk......kkek.",
    ".............kk.",
  ],
  [
    "................",
    "...kk......kk...",
    "..keek....keek..",
    "..kenkkkkkknek..",
    "...knnnnnnnnk...",
    "..knnnrkknrnk...",
    "..knnnnnnnnnk...",
    ".kttnnnnnnnttk..",
    "..kknnnnnnnkk...",
    "...knnnnnnnnk...",
    "..kNNNNNNNNNNk..",
    "..kNNnnnnnnNNk..",
    "...kNNk..kNNk...",
    "..kttk....kttkk.",
    "...kk......keee.",
    "................",
  ],
];

// Cinder Imp ("enemy_goblin")
const ENEMY_GOBLIN_FRAMES = [
  [
    "..kk........kk..",
    ".kddk.kkkk.kddk.",
    "..kddkrrrrkddk..",
    "...krrrrrrrrk...",
    "..krrrkrrkrrrk..",
    "..krrykrrykrkk..",
    "...krrrrrrrrk...",
    "....krwwwwrk....",
    "...kkRRRRRRkk...",
    "..koorrrrrrook..",
    "..koRrrrrrrRok..",
    "...kRRRRRRRRk...",
    "....kddkkddk....",
    "...kddk..kddk...",
    "..kddk....kddk..",
    "..kkk......kkk..",
  ],
  [
    "................",
    "..kk........kk..",
    ".kddk.kkkk.kddk.",
    "..kddkrrrrkddk..",
    "...krrrrrrrrk...",
    "..krrrkrrkrrrk..",
    "..krrykrrykrkk..",
    "...krrrrrrrrk...",
    "....krwwwwrk....",
    "...kkRRRRRRkk...",
    "..koorrrrrrook..",
    "..koRrrrrrrRok..",
    "...kRRRRRRRRk...",
    "....kddkkddk....",
    "...kddk..kddk...",
    "...kkk....kkk...",
  ],
];

// Basalt Warden ("enemy_golem")
const ENEMY_GOLEM_FRAMES = [
  [
    "....kkkkkkkk....",
    "...kaaaaaaaaak..",
    "..kaAAddddAAaak.",
    "..kAddoooddAAak.",
    "..kAddywwyddAAk.",
    "..kAdddddddddAk.",
    ".kkAAddddddAAkk.",
    "kaaaAAdoooAAaaak",
    "kaAAdAoyyoAdAAak",
    "kAdddAooooAdddak",
    "kAdddAAAAAAdddak",
    ".kddkAAAAAAkddk.",
    ".kkk.kAddAk.kkk.",
    ".....kAddAk.....",
    "....kddkkddk....",
    "....kkk..kkk....",
  ],
  [
    "................",
    "....kkkkkkkk....",
    "...kaaaaaaaaak..",
    "..kaAAddddAAaak.",
    "..kAddoooddAAak.",
    "..kAddywwyddAAk.",
    "..kAdddddddddAk.",
    ".kkAAddddddAAkk.",
    "kaaaAAdyyoAAaaak",
    "kaAAdAowwoAdAAak",
    "kAdddAooooAdddak",
    "kAdddAAAAAAdddak",
    ".kddkAAAAAAkddk.",
    ".kkk.kAddAk.kkk.",
    "....kddkkddk....",
    "....kkk..kkk....",
  ],
];

// ============================================================================
// 16x16 HAND-DESIGNED PIXEL MATRICES — ITEMS, CHESTS, LANDMARKS
// ============================================================================

const ITEM_BERRY_MATRIX = [
  "................",
  ".......kk.......",
  ".....kglgk......",
  "....kgGGGgk.....",
  ".....kkkkk......",
  "....kkooook.....",
  "...koywwyyok....",
  "...koywyyyok....",
  "...koyyyyyOk....",
  "...kOyyyyOOk....",
  "....kOOOOOk.....",
  ".....kkkkk......",
  "................",
  "................",
  "................",
  "................",
];

const ITEM_CRYSTAL_MATRIX = [
  ".......kk.......",
  "......kcck......",
  ".....kcwwck.....",
  "....kcwccwck....",
  "....kcccccck....",
  "...kcccppccck...",
  "...kccppppcck...",
  "..kccppwwppcck..",
  "..kCcppppppcCk..",
  "...kCCppppCCk...",
  "...kCCCppCCCk...",
  "....kCCCCCCk....",
  ".....kCCCCk.....",
  "......kCCk......",
  ".......kk.......",
  "................",
];

const ITEM_POTION_MATRIX = [
  "......kkkk......",
  ".....kttttk.....",
  ".....kNNNNk.....",
  "......khhk......",
  "......khhk......",
  ".....khhhhk.....",
  "...kkhrrrrhkk...",
  "..khrrrrrrrrhk..",
  "..khrwwrrrrrhk..",
  "..khrwrrrrrrhk..",
  "..khrrrrrrrrhk..",
  "..kHRRRRRRRRHk..",
  "...kHHHHHHHHk...",
  "....kkkkkkkk....",
  "................",
  "................",
];

const ITEM_CHARM_MATRIX = [
  "......kkkk......",
  ".....kr..rk.....",
  "....kr....rk....",
  ".....kr..rk.....",
  "......kkkk......",
  ".....kyyyyk.....",
  "....kywwwwyk....",
  "....kywyywyk....",
  "....kyyyyyyk....",
  "....kyYyyYyk....",
  ".....kyyyyk.....",
  "......kYYk......",
  ".......kk.......",
  "................",
  "................",
  "................",
];

const ITEM_KEY_MATRIX = [
  "................",
  ".....kkkkkk.....",
  "....kyyyyyyk....",
  "...kyykkkkyyk...",
  "...kyyk..kyyk...",
  "...kyykkkkyyk...",
  "....kyyyyyyk....",
  ".....kkYYkk.....",
  "......kYYk......",
  "......kYYkkk....",
  "......kYYyyk....",
  "......kYYkkk....",
  "......kYYyyk....",
  "......kYYkkk....",
  ".......kk.......",
  "................",
];

const CHEST_GOLD_MATRIX = [
  "................",
  "...kkkkkkkkkk...",
  "..kyyyyyyyyyyk..",
  ".kynnnnnnnnnnyk.",
  ".kynnttttttnnyk.",
  ".kyyyyyyyyyyyyk.",
  ".kddddkyykddddk.",
  ".knnnnkYYknnnnk.",
  ".knNNnkkkkNNnnk.",
  ".kyNNnnnnnnNNyk.",
  ".kynnnnnnnnnnyk.",
  ".kyNNNNNNNNNNyk.",
  "..kkkkkkkkkkkk..",
  "................",
  "................",
  "................",
];

const SHRINE_LANTERN_LIT_MATRIX = [
  "......kkkk......",
  ".....kyyyyk.....",
  "....kYYYYYYk....",
  "...kdywwwwydk...",
  "...kdywccwydk...",
  "...kdywwwwydk...",
  "...kdyyyyyydk...",
  "....kddddddk....",
  "....kaaaaaak....",
  "...kAAaaaaAAk...",
  "...kAAaaaaAAk...",
  "..kAAAddddAAAk..",
  "..kAAAAAAAAAAk..",
  ".kddddddddddddk.",
  ".kkkkkkkkkkkkkk.",
  "................",
];

const SHRINE_LANTERN_DIM_MATRIX = [
  "......kkkk......",
  ".....kYYYYk.....",
  "....kddddddk....",
  "...kdaoooadk....",
  "...kdaoYYoadk...",
  "...kdaoooadk....",
  "...kddddddddk...",
  "....kddddddk....",
  "....kaaaaaak....",
  "...kAAaaaaAAk...",
  "...kAAaaaaAAk...",
  "..kAAAddddAAAk..",
  "..kAAAAAAAAAAk..",
  ".kddddddddddddk.",
  ".kkkkkkkkkkkkkk.",
  "................",
];

const RELIC_CROWN_MATRIX = [
  ".......kk.......",
  "......kyyk......",
  "..kk..kyyk..kk..",
  ".kyyk.kwwk.kyyk.",
  ".kyyykywwykyyyk.",
  ".kyyccyyyyccyyk.",
  ".kyyyyyrrryyyyk.",
  ".kYyyyyrrryyyYk.",
  "..kYYYYyyyyYYk..",
  "..kyyyyyyyyyyk..",
  "..kYYYYYYYYYYk..",
  "...kkkkkkkkkk...",
  "..krrrrrrrrrrk..",
  ".kRRRRRRRRRRRRk.",
  "..kkkkkkkkkkkk..",
  "................",
];

// ============================================================================
// PUBLIC SPRITE & TILE DRAWING API
// ============================================================================

const MATRIX_BY_SPRITE = {
  npc_baker: NPC_BAKER_FRAMES,
  npc_botanist: NPC_BOTANIST_FRAMES,
  npc_stargazer: NPC_STARGAZER_FRAMES,
  enemy_slime: ENEMY_SLIME_FRAMES,
  enemy_sprite: ENEMY_SPRITE_FRAMES,
  enemy_rat: ENEMY_RAT_FRAMES,
  enemy_goblin: ENEMY_GOBLIN_FRAMES,
  enemy_golem: ENEMY_GOLEM_FRAMES,
  item_berry: [ITEM_BERRY_MATRIX],
  item_crystal: [ITEM_CRYSTAL_MATRIX],
  item_potion: [ITEM_POTION_MATRIX],
  item_charm: [ITEM_CHARM_MATRIX],
  item_key: [ITEM_KEY_MATRIX],
  chest_gold: [CHEST_GOLD_MATRIX],
  relic_crown: [RELIC_CROWN_MATRIX],
};

function getPlayerPalette(skin) {
  const p = SKIN_PALETTES[skin] || SKIN_PALETTES.blue;
  return {
    "1": p.main,
    "2": p.light,
    "3": p.dark,
    "4": p.trim,
  };
}

/**
 * Draw a 16x16 pixel-art tile at pixel coordinates (px, py) on `ctx`.
 */
export function drawTile(ctx, ch, x, y, px, py, size, { mode, frame }) {
  const s = size;
  const u = s / 16;
  const hash = ((x * 73856093) ^ (y * 19349663)) >>> 0;
  const isRpg = mode === "rpg";

  // Base fill
  if (ch === "." || ch === "T" || ch === "F") {
    if (isRpg) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#58b84e" : "#51ad48";
      ctx.fillRect(px, py, s, s);
      // Hand-placed grass blades
      ctx.fillStyle = "#76d161";
      if (hash % 3 === 0) {
        ctx.fillRect(px + 3 * u, py + 4 * u, u, 2 * u);
        ctx.fillRect(px + 4 * u, py + 5 * u, u, u);
      }
      if (hash % 5 === 1) {
        ctx.fillRect(px + 11 * u, py + 10 * u, u, 2 * u);
        ctx.fillRect(px + 12 * u, py + 11 * u, u, u);
      }
      ctx.fillStyle = "#3f9339";
      if (hash % 4 === 2) {
        ctx.fillRect(px + 8 * u, py + 12 * u, 2 * u, u);
      }
    } else {
      // Dungeon basalt floor
      ctx.fillStyle = (x + y) % 2 === 0 ? "#2d3242" : "#282d3c";
      ctx.fillRect(px, py, s, s);
      ctx.fillStyle = "#383f52";
      ctx.fillRect(px + u, py + u, 6 * u, 6 * u);
      ctx.fillRect(px + 9 * u, py + 9 * u, 6 * u, 6 * u);
      ctx.fillStyle = "#1f2330";
      ctx.fillRect(px, py + 7 * u, s, u);
      ctx.fillRect(px + 7 * u, py, u, s);
      if (hash % 7 === 0) {
        ctx.fillStyle = "#485069";
        ctx.fillRect(px + 3 * u, py + 11 * u, 2 * u, u);
      }
    }
  }

  if (ch === ",") {
    if (isRpg) {
      ctx.fillStyle = "#c9a46c";
      ctx.fillRect(px, py, s, s);
      ctx.fillStyle = "#ddb982";
      ctx.fillRect(px + 2 * u, py + 2 * u, 5 * u, 4 * u);
      ctx.fillRect(px + 9 * u, py + 8 * u, 5 * u, 5 * u);
      ctx.fillStyle = "#a37d4a";
      ctx.fillRect(px + 2 * u, py + 10 * u, 4 * u, 3 * u);
      ctx.fillRect(px + 9 * u, py + 2 * u, 4 * u, 4 * u);
    } else {
      ctx.fillStyle = "#394054";
      ctx.fillRect(px, py, s, s);
      ctx.fillStyle = "#4c556e";
      ctx.fillRect(px + 2 * u, py + 2 * u, 12 * u, 12 * u);
    }
    return;
  }

  if (ch === "#") {
    if (isRpg) {
      // Sunlit cottage stone wall with top bevel & mortar
      ctx.fillStyle = "#7a8599";
      ctx.fillRect(px, py, s, s);
      ctx.fillStyle = "#a8b3c7"; // top highlight cap
      ctx.fillRect(px, py, s, 3 * u);
      ctx.fillStyle = "#4d5566"; // bottom shadow
      ctx.fillRect(px, py + 13 * u, s, 3 * u);
      ctx.fillStyle = "#5c6578";
      ctx.fillRect(px, py + 7 * u, s, u);
      ctx.fillRect(px + 7 * u, py + 3 * u, u, 4 * u);
      ctx.fillRect(px + 12 * u, py + 8 * u, u, 5 * u);
    } else {
      // Shaded basalt dungeon wall with chiseled cap & occasional wall lantern
      ctx.fillStyle = "#191c26";
      ctx.fillRect(px, py, s, s);
      ctx.fillStyle = "#434b63";
      ctx.fillRect(px + u, py + u, 14 * u, 4 * u);
      ctx.fillStyle = "#2b3042";
      ctx.fillRect(px + u, py + 6 * u, 6 * u, 4 * u);
      ctx.fillRect(px + 8 * u, py + 6 * u, 7 * u, 4 * u);
      ctx.fillRect(px + u, py + 11 * u, 10 * u, 3 * u);
      ctx.fillStyle = "#10121a";
      ctx.fillRect(px, py + 14 * u, s, 2 * u);

      // Wall lantern sconce on deterministic wall tiles
      if (hash % 11 === 0) {
        const flicker = frame % 2 === 0;
        ctx.fillStyle = "#6e4726";
        ctx.fillRect(px + 7 * u, py + 8 * u, 2 * u, 3 * u);
        ctx.fillStyle = flicker ? "#ffb838" : "#ff9224";
        ctx.fillRect(px + 6 * u, py + 5 * u, 4 * u, 3 * u);
        ctx.fillStyle = "#fff3a1";
        ctx.fillRect(px + 7 * u, py + 6 * u, 2 * u, 2 * u);
      }
    }
    return;
  }

  if (ch === "T") {
    // Layered pine/oak tree with ground shadow and sunlit canopy
    ctx.fillStyle = "#2a5e29";
    ctx.fillRect(px + 3 * u, py + 12 * u, 10 * u, 3 * u);
    ctx.fillStyle = "#54321d";
    ctx.fillRect(px + 6 * u, py + 11 * u, 4 * u, 4 * u);
    ctx.fillStyle = "#1c542e";
    ctx.fillRect(px + 2 * u, py + 6 * u, 12 * u, 6 * u);
    ctx.fillStyle = "#2a783d";
    ctx.fillRect(px + 3 * u, py + 3 * u, 10 * u, 6 * u);
    ctx.fillStyle = "#48a653";
    ctx.fillRect(px + 5 * u, py + u, 6 * u, 4 * u);
    ctx.fillStyle = "#76d161";
    ctx.fillRect(px + 6 * u, py + 2 * u, 3 * u, 2 * u);
    return;
  }

  if (ch === "~") {
    ctx.fillStyle = "#257ec7";
    ctx.fillRect(px, py, s, s);
    ctx.fillStyle = "#3ba1eb";
    const shift = frame % 2 === 0 ? 0 : 2;
    ctx.fillRect(px + ((2 + shift) % 12) * u, py + 4 * u, 4 * u, u);
    ctx.fillRect(px + ((8 - shift + 12) % 12) * u, py + 10 * u, 4 * u, u);
    ctx.fillStyle = "#9be0ff";
    ctx.fillRect(px + ((3 + shift) % 12) * u, py + 4 * u, 2 * u, u);
    return;
  }

  if (ch === "B") {
    // Water under bridge
    ctx.fillStyle = "#257ec7";
    ctx.fillRect(px, py, s, s);
    // Wooden planks
    ctx.fillStyle = "#8c5a3c";
    ctx.fillRect(px, py + 2 * u, s, 12 * u);
    ctx.fillStyle = "#b87a4e";
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(px + (i * 4 + 0.5) * u, py + 3 * u, 3 * u, 10 * u);
    }
    // Rails
    ctx.fillStyle = "#54321d";
    ctx.fillRect(px, py + 2 * u, s, 2 * u);
    ctx.fillRect(px, py + 12 * u, s, 2 * u);
    return;
  }

  if (ch === "F") {
    if (isRpg) {
      // Colorful wildflower patch
      const flowers = [
        { ox: 3, oy: 4, c: "#ff7eb6" },
        { ox: 10, oy: 3, c: "#ffe054" },
        { ox: 6, oy: 10, c: "#7ce0ff" },
        { ox: 11, oy: 11, c: "#ff9e5e" },
      ];
      for (const fl of flowers) {
        ctx.fillStyle = fl.c;
        ctx.fillRect(px + fl.ox * u, py + fl.oy * u, 2 * u, 2 * u);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(px + fl.ox * u, py + fl.oy * u, u, u);
      }
    } else {
      // Dungeon warm brazier/hearth tile
      ctx.fillStyle = "#ff9224";
      ctx.fillRect(px + 5 * u, py + 5 * u, 6 * u, 6 * u);
      ctx.fillStyle = "#fff3a1";
      ctx.fillRect(px + 6 * u, py + 6 * u, 4 * u, 4 * u);
    }
    return;
  }

  if (ch === "+") {
    // Locked iron-bound wooden gate
    ctx.fillStyle = "#54321d";
    ctx.fillRect(px, py, s, s);
    ctx.fillStyle = "#8c5a3c";
    ctx.fillRect(px + 2 * u, py + u, 12 * u, 14 * u);
    ctx.fillStyle = "#333947";
    ctx.fillRect(px + u, py + 4 * u, 14 * u, 2 * u);
    ctx.fillRect(px + u, py + 10 * u, 14 * u, 2 * u);
    ctx.fillStyle = "#ffd94a";
    ctx.fillRect(px + 10 * u, py + 7 * u, 2 * u, 3 * u);
    return;
  }

  if (ch === "/") {
    // Unlocked / open gate
    ctx.fillStyle = isRpg ? "#c9a46c" : "#394054";
    ctx.fillRect(px, py, s, s);
    ctx.fillStyle = "#6e4726";
    ctx.fillRect(px, py, 3 * u, s);
    ctx.fillRect(px + 13 * u, py, 3 * u, s);
    return;
  }

  if (ch === ">") {
    // Descending dungeon stairs
    ctx.fillStyle = "#222533";
    ctx.fillRect(px, py, s, s);
    const steps = ["#586375", "#434b63", "#31374a", "#1c202e"];
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = steps[i];
      ctx.fillRect(px + (2 + i) * u, py + (2 + i * 3) * u, (12 - i * 2) * u, 3 * u);
    }
    ctx.fillStyle = "#ffd94a";
    ctx.fillRect(px + 2 * u, py + 2 * u, 2 * u, 2 * u);
  }
}

/**
 * Draw a 16x16 pixel-art sprite for player, NPC, enemy, item, chest, shrine, or relic.
 */
export function drawSprite(ctx, spriteId, px, py, size, { skin = "blue", frame = 0, facing = "right", lit = false } = {}) {
  let matrix = null;
  let extraPal = null;
  let cacheKey = spriteId;

  if (spriteId === "hero_villager" || spriteId === "hero_delver") {
    const frames = spriteId === "hero_villager" ? HERO_VILLAGER_FRAMES : HERO_DELVER_FRAMES;
    const fIdx = frame % frames.length;
    matrix = frames[fIdx];
    extraPal = getPlayerPalette(skin);
    cacheKey = `${spriteId}:${skin}:${fIdx}`;
  } else if (spriteId === "shrine_lantern") {
    matrix = lit ? SHRINE_LANTERN_LIT_MATRIX : SHRINE_LANTERN_DIM_MATRIX;
    cacheKey = `${spriteId}:${lit ? "lit" : "dim"}`;
  } else {
    const frames = MATRIX_BY_SPRITE[spriteId];
    if (frames) {
      const fIdx = frame % frames.length;
      matrix = frames[fIdx];
      cacheKey = `${spriteId}:${fIdx}`;
    }
  }

  if (!matrix) return;

  const img = getCachedSprite(cacheKey, matrix, extraPal);
  if (!img) return;

  ctx.save();
  if (facing === "left") {
    ctx.translate(px + size, py);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0, size, size);
  } else {
    ctx.drawImage(img, px, py, size, size);
  }
  ctx.restore();
}
