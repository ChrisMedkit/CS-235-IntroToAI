/**
 * @fileoverview Christopia Arcade Shell (standalone + embedded Win98 cabinet lobby).
 *
 * Responsibilities:
 * - Render the pixel-art cabinet lobby with bespoke lit CRT illustrations, diverse marquees,
 *   and diverse joystick/control decks.
 * - Support 320-534px mobile and desktop layouts with keyboard and touch interactions.
 * - Discover hidden games ("secret", "bonus") via hints, coin slot, Konami code, or secret code.
 * - Lazy-import game view modules per group and link group stylesheets on demand.
 * - Integrate ./saves.js for player name, skins, local high scores, achievements, and explicit
 *   Save / Load / New / Back while preserving older/corrupt saves and skipping null snapshots.
 * - Manage lifecycle suspend / resume / destroy on visibilitychange, pagehide, and christopiaClose.
 */

import {
  ArcadeSaveError,
  MAX_LABEL_LENGTH,
  MAX_PLAYER_LENGTH,
  VALID_SKINS,
  createArcadeStore,
  isConflictError,
} from "./saves.js";

const PLAYER_STORAGE_KEY = "christopia:arcade-player";
const KONAMI_SEQUENCE = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
];

export const ARCADE_GROUPS = Object.freeze({
  simulation: Object.freeze({
    module: "./simulation-view.js",
    css: "apps/arcade/arcade-simulation.css",
  }),
  adventure: Object.freeze({
    module: "./adventure-view.js",
    css: "apps/arcade/arcade-adventure.css",
  }),
  puzzle: Object.freeze({
    module: "./puzzle-view.js",
    css: "apps/arcade/arcade-puzzle.css",
  }),
  draw: Object.freeze({
    module: "./draw-view.js",
    css: "apps/arcade/arcade-draw.css",
  }),
});

export const ARCADE_GAMES = Object.freeze([
  Object.freeze({
    id: "orbit",
    title: "Orbit Sandbox",
    tag: "Physics Sim",
    group: "simulation",
    deck: "trackball",
    hidden: false,
  }),
  Object.freeze({
    id: "life",
    title: "Conway's Life",
    tag: "Cellular Sim",
    group: "simulation",
    deck: "keypad",
    hidden: false,
  }),
  Object.freeze({
    id: "rpg",
    title: "Sunmeadow Vale",
    tag: "Pixel RPG",
    group: "adventure",
    deck: "dpad",
    hidden: false,
  }),
  Object.freeze({
    id: "dungeon",
    title: "Basalt Depths",
    tag: "Dungeon",
    group: "adventure",
    deck: "battop",
    hidden: false,
  }),
  Object.freeze({
    id: "math",
    title: "Math Puzzles",
    tag: "Logic",
    group: "puzzle",
    deck: "keypad",
    hidden: false,
  }),
  Object.freeze({
    id: "code",
    title: "RoboScript",
    tag: "Coding",
    group: "puzzle",
    deck: "balltop",
    hidden: false,
  }),
  Object.freeze({
    id: "draw",
    title: "Pixel Studio",
    tag: "Art",
    group: "draw",
    deck: "stylus",
    hidden: false,
  }),
  Object.freeze({
    id: "secret",
    title: "Starlight Constellation",
    tag: "Secret",
    group: "puzzle",
    deck: "star",
    hidden: true,
  }),
  Object.freeze({
    id: "bonus",
    title: "Orbit Courier",
    tag: "Bonus",
    group: "puzzle",
    deck: "thruster",
    hidden: true,
  }),
]);

const GAME_BY_ID = new Map(ARCADE_GAMES.map((game) => [game.id, game]));

function randomSeed() {
  return ((Math.random() * 0xffffffff) >>> 0) || 1;
}

function sanitizePlayerName(raw) {
  const cleaned = String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, MAX_PLAYER_LENGTH);
  return cleaned || "Player 1";
}

function sanitizeLabel(raw, fallback) {
  const cleaned = String(raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, MAX_LABEL_LENGTH);
  return cleaned || fallback;
}

function formatStoreError(err, fallback) {
  if (err instanceof ArcadeSaveError) {
    return err.message || fallback;
  }
  if (isConflictError(err)) {
    return "Save conflict detected from another tab. Reload before saving.";
  }
  return err?.message || fallback;
}

/**
 * Draw a bespoke tiny pixel-art illustration onto a 96x64 cabinet CRT canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {string} gameId
 */
export function drawCabinetIllustration(canvas, gameId) {
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.imageSmoothingEnabled = false;

  const px = (x, y, cw, ch, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(cw), Math.round(ch));
  };

  if (gameId === "orbit") {
    px(0, 0, w, h, "#071024");
    const stars = [
      [10, 8], [22, 16], [78, 10], [86, 28], [14, 52], [68, 54], [40, 8], [82, 46],
    ];
    for (const [sx, sy] of stars) px(sx, sy, 2, 2, "#b8dcff");
    // Orbital rings
    ctx.strokeStyle = "#265f96";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(48, 32, 22, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(48, 32, 36, 22, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Sun
    px(43, 27, 10, 10, "#ffbe3b");
    px(45, 29, 6, 6, "#fff099");
    // Planets
    px(67, 25, 6, 6, "#4de2ff");
    px(14, 38, 7, 7, "#ff6b6b");
    px(54, 50, 5, 5, "#8effa4");
    return;
  }

  if (gameId === "life") {
    px(0, 0, w, h, "#061913");
    for (let x = 0; x < w; x += 8) px(x, 0, 1, h, "#0d2f24");
    for (let y = 0; y < h; y += 8) px(0, y, w, 1, "#0d2f24");
    const cells = [
      // Glider
      [3, 1], [4, 2], [2, 3], [3, 3], [4, 3],
      // Block
      [8, 2], [9, 2], [8, 3], [9, 3],
      // Blinker
      [2, 6], [3, 6], [4, 6],
      // Toad
      [7, 5], [8, 5], [9, 5], [6, 6], [7, 6], [8, 6],
    ];
    for (const [cx, cy] of cells) {
      px(cx * 8 + 1, cy * 8 + 1, 6, 6, "#47f58d");
      px(cx * 8 + 2, cy * 8 + 2, 2, 2, "#c8ffe0");
    }
    return;
  }

  if (gameId === "rpg") {
    // Sky, sun, hills, cottage, hero
    px(0, 0, w, 36, "#5bb8f5");
    px(74, 8, 10, 10, "#ffe85c");
    px(14, 10, 14, 5, "#ffffff");
    px(17, 7, 8, 4, "#ffffff");
    px(0, 36, w, 28, "#45a63e");
    px(0, 44, w, 20, "#348530");
    // Path
    px(42, 44, 12, 20, "#d8b376");
    // Cottage
    px(18, 26, 20, 16, "#f0dfc2");
    px(15, 20, 26, 7, "#c94438");
    px(25, 33, 6, 9, "#7d4a22");
    px(20, 30, 4, 4, "#ffe678");
    // Pine tree
    px(68, 24, 12, 6, "#1f6b32");
    px(70, 18, 8, 6, "#27853e");
    px(72, 30, 4, 10, "#663a1c");
    // Hero sprite
    px(45, 42, 6, 4, "#2457b8");
    px(46, 37, 4, 5, "#ffd4a8");
    px(45, 35, 6, 3, "#e0483e");
    return;
  }

  if (gameId === "dungeon") {
    px(0, 0, w, h, "#160f1a");
    // Stone bricks
    for (let y = 0; y < 44; y += 8) {
      for (let x = (y % 16 === 0 ? 0 : 6); x < w; x += 12) {
        px(x, y, 10, 6, "#2b2033");
      }
    }
    // Floor
    px(0, 44, w, 20, "#231929");
    // Archway
    px(34, 16, 28, 28, "#08050b");
    px(38, 12, 20, 6, "#08050b");
    // Torch
    px(18, 24, 3, 10, "#6e4320");
    px(17, 18, 5, 6, "#ff8b26");
    px(18, 16, 3, 4, "#ffe775");
    // Treasure chest
    px(66, 36, 14, 10, "#91531c");
    px(66, 39, 14, 2, "#ffd147");
    px(71, 38, 4, 4, "#ffe985");
    // Slime
    px(43, 35, 10, 8, "#47d17e");
    px(45, 38, 2, 2, "#071a10");
    px(49, 38, 2, 2, "#071a10");
    return;
  }

  if (gameId === "math") {
    px(0, 0, w, h, "#0d2e29");
    px(3, 3, w - 6, h - 6, "#123b34");
    // Chalkboard frame
    ctx.strokeStyle = "#8c5b2b";
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    // Triangle + grid curve
    ctx.strokeStyle = "#7ef2d4";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(14, 46);
    ctx.lineTo(36, 46);
    ctx.lineTo(36, 20);
    ctx.closePath();
    ctx.stroke();
    // Curve
    ctx.strokeStyle = "#ffd95c";
    ctx.beginPath();
    ctx.moveTo(48, 46);
    ctx.quadraticCurveTo(64, 12, 82, 24);
    ctx.stroke();
    // Chalk dots
    px(54, 16, 4, 4, "#ffffff");
    px(62, 16, 4, 4, "#ffffff");
    px(58, 22, 4, 4, "#ffffff");
    return;
  }

  if (gameId === "code") {
    px(0, 0, w, h, "#0f1636");
    // Grid tiles
    for (let x = 8; x < 88; x += 16) {
      for (let y = 10; y < 58; y += 12) {
        px(x, y, 14, 10, "#1d2a61");
      }
    }
    // Path arrows
    px(26, 36, 10, 4, "#4ee3ff");
    px(42, 36, 10, 4, "#4ee3ff");
    px(58, 24, 10, 4, "#4ee3ff");
    // Robot
    px(11, 30, 10, 10, "#4de2ff");
    px(15, 25, 2, 5, "#ffe066");
    px(13, 33, 2, 2, "#081426");
    px(17, 33, 2, 2, "#081426");
    // Goal flag
    px(76, 16, 2, 16, "#ffffff");
    px(78, 16, 8, 6, "#57f287");
    return;
  }

  if (gameId === "draw") {
    px(0, 0, w, h, "#1f1229");
    // Canvas easel
    px(18, 8, 60, 38, "#f7f9fc");
    px(22, 12, 52, 30, "#ffffff");
    // Pixel rainbow strokes
    px(26, 26, 10, 4, "#ff4d6d");
    px(36, 22, 10, 4, "#ffbe3b");
    px(46, 18, 10, 4, "#4be38a");
    px(56, 22, 10, 4, "#47b8ff");
    // Palette tray
    px(16, 50, 64, 8, "#382247");
    px(22, 52, 6, 4, "#ff4d6d");
    px(32, 52, 6, 4, "#ffbe3b");
    px(42, 52, 6, 4, "#4be38a");
    px(52, 52, 6, 4, "#47b8ff");
    px(62, 52, 6, 4, "#c77dff");
    return;
  }

  if (gameId === "secret") {
    px(0, 0, w, h, "#0d0929");
    const nodes = [
      [18, 44], [32, 22], [50, 30], [66, 16], [78, 40],
    ];
    ctx.strokeStyle = "#5f4bb6";
    ctx.lineWidth = 1;
    ctx.beginPath();
    nodes.forEach(([nx, ny], idx) => {
      if (idx === 0) ctx.moveTo(nx, ny);
      else ctx.lineTo(nx, ny);
    });
    ctx.stroke();
    for (const [nx, ny] of nodes) {
      px(nx - 2, ny - 2, 5, 5, "#ffe46b");
      px(nx - 1, ny - 1, 3, 3, "#ffffff");
    }
    px(12, 12, 2, 2, "#9bb5ff");
    px(82, 14, 2, 2, "#9bb5ff");
    px(46, 52, 2, 2, "#9bb5ff");
    return;
  }

  if (gameId === "bonus") {
    px(0, 0, w, h, "#071828");
    px(10, 10, 2, 2, "#a8dcff");
    px(74, 12, 2, 2, "#a8dcff");
    px(40, 52, 2, 2, "#a8dcff");
    // Debris rocks
    px(26, 16, 9, 8, "#7b8fa3");
    px(28, 18, 5, 4, "#54667a");
    px(58, 38, 10, 9, "#7b8fa3");
    // Parcel crate
    px(68, 18, 10, 10, "#e39b36");
    px(70, 20, 6, 6, "#ffd275");
    // Courier ship
    px(14, 34, 6, 4, "#ff6a2b");
    px(20, 32, 12, 8, "#4ee3ff");
    px(28, 34, 6, 4, "#ffffff");
  }
}

/**
 * Initialize the Christopia Arcade shell on the given root element.
 * @param {HTMLElement} [appRoot]
 * @param {{ storage?: Storage }} [options]
 */
export function initArcadeShell(appRoot = document.getElementById("arcade-app"), options = {}) {
  if (!appRoot) return null;

  const store = createArcadeStore(options);
  const loadedGroupModules = new Map();

  // DOM references
  const playerInput = appRoot.querySelector("#arcade-player-name");
  const skinButtons = [...appRoot.querySelectorAll("[data-skin-choice]")];
  const trophiesBtn = appRoot.querySelector("#arcade-trophies-btn");
  const trophiesPanel = appRoot.querySelector("#arcade-trophies-panel");
  const leaderboardList = appRoot.querySelector("#arcade-leaderboard-list");
  const achievementsList = appRoot.querySelector("#arcade-achievements-list");
  const coinBtn = appRoot.querySelector("#arcade-coin-btn");
  const notifyBar = appRoot.querySelector("#arcade-notify");

  const lobbyView = appRoot.querySelector("#arcade-lobby-view");
  const cabinetGrid = appRoot.querySelector("#arcade-cabinet-grid");
  const secretHint = appRoot.querySelector("#arcade-secret-hint");
  const secretForm = appRoot.querySelector("#arcade-secret-form");
  const secretCodeInput = appRoot.querySelector("#arcade-secret-code");

  const stageView = appRoot.querySelector("#arcade-stage-view");
  const backBtn = appRoot.querySelector("#arcade-back-btn");
  const activeTitleEl = appRoot.querySelector("#arcade-active-title");
  const activeSubtitleEl = appRoot.querySelector("#arcade-active-subtitle");
  const saveBtn = appRoot.querySelector("#arcade-save-btn");
  const loadBtn = appRoot.querySelector("#arcade-load-btn");
  const newBtn = appRoot.querySelector("#arcade-new-btn");
  const gameRoot = appRoot.querySelector("#arcade-game-root");

  const statusMode = appRoot.querySelector("#arcade-status-mode");
  const statusSave = appRoot.querySelector("#arcade-status-save");
  const statusSkin = appRoot.querySelector("#arcade-status-skin");

  // Shell state
  let destroyed = false;
  let currentSkin = "blue";
  let coins = 0;
  let konamiIndex = 0;
  const discoveredSecrets = new Set();

  let activeGame = null;
  let activeController = null;
  let activeRunToken = 0;
  let mountEpoch = 0;
  let finishedThisRun = false;

  function setNotify(message, tone = "info") {
    if (!notifyBar) return;
    notifyBar.textContent = String(message ?? "");
    notifyBar.dataset.tone = tone;
  }

  function setSaveStatus(text) {
    if (statusSave) statusSave.textContent = text;
  }

  function getPlayerName() {
    return sanitizePlayerName(playerInput?.value);
  }

  function loadStoredPlayerName() {
    try {
      const storage = options.storage ?? globalThis.localStorage;
      const saved = storage?.getItem?.(PLAYER_STORAGE_KEY);
      if (saved && playerInput) {
        playerInput.value = sanitizePlayerName(saved);
      }
    } catch {
      // Ignore storage read failures for optional player name.
    }
  }

  function persistPlayerName(name) {
    try {
      const storage = options.storage ?? globalThis.localStorage;
      storage?.setItem?.(PLAYER_STORAGE_KEY, sanitizePlayerName(name));
    } catch {
      // Ignore storage write failures.
    }
  }

  function applySkin(skin, { persist = false } = {}) {
    const validSkin = VALID_SKINS.includes(skin) ? skin : "blue";
    currentSkin = validSkin;
    appRoot.dataset.skin = validSkin;
    for (const btn of skinButtons) {
      btn.setAttribute("aria-pressed", String(btn.dataset.skinChoice === validSkin));
    }
    if (statusSkin) {
      statusSkin.textContent = `Skin: ${validSkin[0].toUpperCase()}${validSkin.slice(1)}`;
    }
    if (persist) {
      try {
        store.setSkin(validSkin);
        setNotify(`Cabinet skin switched to ${validSkin}.`);
      } catch (err) {
        setNotify(formatStoreError(err, "Could not save skin preference."), "warn");
      }
    }
  }

  function safeGetProfile() {
    try {
      return { profile: store.getProfile(), error: null };
    } catch (err) {
      return {
        profile: { achievements: [], leaderboards: {}, skin: currentSkin },
        error: err,
      };
    }
  }

  function inspectGameSave(id) {
    try {
      const data = store.load(id);
      return { state: data ? "saved" : "empty", data, error: null };
    } catch (err) {
      return { state: "warn", data: null, error: err };
    }
  }

  function renderTrophies() {
    if (!leaderboardList || !achievementsList) return;
    const { profile, error } = safeGetProfile();

    if (error) {
      leaderboardList.innerHTML = "";
      const errP = document.createElement("p");
      errP.className = "arcade-empty-note";
      errP.textContent = `Profile preserved safely (${formatStoreError(error, "unreadable profile")}).`;
      leaderboardList.append(errP);
    } else {
      leaderboardList.innerHTML = "";
      const boardEntries = Object.entries(profile.leaderboards || {}).filter(
        ([, rows]) => Array.isArray(rows) && rows.length > 0
      );
      if (boardEntries.length === 0) {
        const p = document.createElement("p");
        p.className = "arcade-empty-note";
        p.textContent = "No scores recorded yet. Finish a game to post your score!";
        leaderboardList.append(p);
      } else {
        for (const [gameId, rows] of boardEntries) {
          const groupDiv = document.createElement("div");
          groupDiv.className = "arcade-board-group";
          const titleDiv = document.createElement("div");
          titleDiv.className = "arcade-board-title";
          titleDiv.textContent = GAME_BY_ID.get(gameId)?.title || gameId;
          const ol = document.createElement("ol");
          ol.className = "arcade-board-rows";
          for (const row of rows) {
            const li = document.createElement("li");
            li.textContent = `${row.player} — ${row.score}`;
            ol.append(li);
          }
          groupDiv.append(titleDiv, ol);
          leaderboardList.append(groupDiv);
        }
      }
    }

    achievementsList.innerHTML = "";
    const achievements = profile.achievements || [];
    if (achievements.length === 0) {
      const li = document.createElement("li");
      li.className = "arcade-empty-note";
      li.textContent = "No achievements unlocked yet.";
      achievementsList.append(li);
    } else {
      for (const entry of achievements) {
        const li = document.createElement("li");
        li.className = "arcade-achievement-item";
        const gameTitle = GAME_BY_ID.get(entry.id)?.title || entry.id;
        li.textContent = `★ ${gameTitle}: ${entry.label}`;
        achievementsList.append(li);
      }
    }
  }

  function unlockSecretGame(id, reason) {
    if (!GAME_BY_ID.has(id) || discoveredSecrets.has(id)) return false;
    discoveredSecrets.add(id);
    const game = GAME_BY_ID.get(id);
    renderLobby();
    setNotify(`Mystery Wing unlocked: ${game.title} (${reason})!`, "win");
    if (secretHint) {
      secretHint.textContent =
        discoveredSecrets.size >= 2
          ? "Both hidden cabinets (Starlight Constellation & Orbit Courier) are now open on the floor!"
          : `Unlocked ${game.title}! One more hidden cabinet remains in the Mystery Wing.`;
    }
    return true;
  }

  let lobbyPaintRaf = null;

  function renderLobby() {
    if (!cabinetGrid) return;
    if (lobbyPaintRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(lobbyPaintRaf);
      lobbyPaintRaf = null;
    }
    cabinetGrid.innerHTML = "";
    let visibleCount = 0;
    const pendingCanvases = [];

    for (const game of ARCADE_GAMES) {
      if (game.hidden && !discoveredSecrets.has(game.id)) {
        continue;
      }
      visibleCount += 1;
      const saveInfo = inspectGameSave(game.id);

      const card = document.createElement("article");
      card.className = `arcade-cabinet${game.hidden ? " is-secret-cabinet" : ""}`;
      card.setAttribute("role", "listitem");
      card.dataset.gameId = game.id;

      // Marquee
      const marquee = document.createElement("div");
      marquee.className = "cabinet-marquee";
      marquee.dataset.marquee = game.id;
      const title = document.createElement("h2");
      title.className = "cabinet-marquee-title";
      title.textContent = game.title;
      const tag = document.createElement("span");
      tag.className = "cabinet-marquee-tag";
      tag.textContent = game.tag;
      marquee.append(title, tag);

      // Lit CRT Screen
      const screenWrap = document.createElement("div");
      screenWrap.className = "cabinet-screen-wrap";
      const canvas = document.createElement("canvas");
      canvas.className = "cabinet-screen";
      canvas.width = 96;
      canvas.height = 64;
      canvas.setAttribute("aria-label", `${game.title} cabinet preview`);
      pendingCanvases.push([canvas, game.id]);
      screenWrap.append(canvas);

      // Diverse Joystick & Buttons Deck
      const deck = document.createElement("div");
      deck.className = "cabinet-deck";
      deck.dataset.deck = game.deck;
      deck.setAttribute("aria-hidden", "true");
      const stick = document.createElement("div");
      stick.className = "cabinet-stick";
      const stickTop = document.createElement("div");
      stickTop.className = "cabinet-stick-top";
      stick.append(stickTop);
      const buttons = document.createElement("div");
      buttons.className = "cabinet-buttons";
      for (const cls of ["is-a", "is-b", "is-c"]) {
        const dot = document.createElement("span");
        dot.className = `cabinet-btn-dot ${cls}`;
        buttons.append(dot);
      }
      deck.append(stick, buttons);

      // Base: save badge + Play/Resume button
      const base = document.createElement("div");
      base.className = "cabinet-base";
      const badge = document.createElement("span");
      badge.className = "cabinet-save-badge";
      badge.dataset.state = saveInfo.state;
      badge.textContent =
        saveInfo.state === "saved" ? "Saved" : saveInfo.state === "warn" ? "Save Preserved" : "Ready";
      if (saveInfo.error) {
        badge.title = formatStoreError(saveInfo.error, "Unreadable save preserved");
      }

      const launchBtn = document.createElement("button");
      launchBtn.type = "button";
      launchBtn.className = "cabinet-launch-btn";
      launchBtn.textContent = saveInfo.state === "saved" ? "Resume" : "Play";
      launchBtn.setAttribute("aria-label", `${launchBtn.textContent} ${game.title}`);
      launchBtn.addEventListener("click", () => {
        const initial = saveInfo.state === "saved" ? saveInfo.data : null;
        void launchCabinet(game.id, { initial, seed: randomSeed() });
      });

      base.append(badge, launchBtn);
      card.append(marquee, screenWrap, deck, base);
      cabinetGrid.append(card);
    }

    if (pendingCanvases.length > 0) {
      const paintAll = () => {
        lobbyPaintRaf = null;
        if (destroyed) return;
        for (const [canvas, id] of pendingCanvases) {
          if (canvas.isConnected !== false) {
            drawCabinetIllustration(canvas, id);
          }
        }
      };
      if (typeof requestAnimationFrame === "function") {
        lobbyPaintRaf = requestAnimationFrame(paintAll);
      } else {
        paintAll();
      }
    }

    if (statusMode && !activeGame) {
      statusMode.textContent = `Lobby: ${visibleCount} visible cabinets`;
    }
  }

  function ensureGroupStyle(groupName) {
    const group = ARCADE_GROUPS[groupName];
    if (!group || typeof document === "undefined") return;
    if (document.querySelector(`link[data-arcade-group-style="${groupName}"]`)) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = group.css;
    link.dataset.arcadeGroupStyle = groupName;
    document.head?.append(link);
  }

  function loadGroupModule(groupName) {
    const group = ARCADE_GROUPS[groupName];
    if (!group) {
      return Promise.reject(new Error(`Unknown arcade group: ${groupName}`));
    }
    if (!loadedGroupModules.has(groupName)) {
      loadedGroupModules.set(
        groupName,
        import(group.module).catch((err) => {
          loadedGroupModules.delete(groupName);
          throw err;
        })
      );
    }
    return loadedGroupModules.get(groupName);
  }

  function destroyActiveController() {
    const ctrl = activeController;
    activeController = null;
    if (ctrl && typeof ctrl.destroy === "function") {
      try {
        ctrl.destroy();
      } catch {
        // Best-effort cleanup.
      }
    }
    if (gameRoot) {
      gameRoot.innerHTML = "";
    }
  }

  function handleFinish(game, score, label, runToken) {
    if (destroyed || runToken !== activeRunToken || finishedThisRun) return;
    finishedThisRun = true;

    const cleanScore = typeof score === "number" && Number.isFinite(score) ? Math.round(score) : 0;
    const cleanLabel = sanitizeLabel(label, `${game.title} Clear`);
    const player = getPlayerName();

    try {
      store.submitScore(game.id, player, cleanScore);
      store.award(game.id, cleanLabel);
      renderTrophies();
      setSaveStatus(`Recorded: ${cleanScore} pts`);
      setNotify(`${game.title} complete! ${player} scored ${cleanScore} (${cleanLabel}).`, "win");
    } catch (err) {
      setNotify(
        `${game.title} complete (${cleanScore}), but profile save failed: ${formatStoreError(err, "error")}`,
        "warn"
      );
    }
  }

  async function launchCabinet(id, { initial = null, seed = randomSeed() } = {}) {
    if (destroyed) return;
    const game = GAME_BY_ID.get(id);
    if (!game) {
      setNotify(`Unknown cabinet: ${id}`, "warn");
      return;
    }

    mountEpoch += 1;
    const myEpoch = mountEpoch;
    activeRunToken += 1;
    const myRunToken = activeRunToken;
    finishedThisRun = false;

    destroyActiveController();
    activeGame = game;

    if (lobbyView) lobbyView.hidden = true;
    if (stageView) stageView.hidden = false;
    if (activeTitleEl) activeTitleEl.textContent = game.title;
    if (activeSubtitleEl) activeSubtitleEl.textContent = `${game.tag} • Seed ${seed}`;
    if (statusMode) statusMode.textContent = `Playing: ${game.title}`;
    setNotify(`Loading ${game.title}...`);

    ensureGroupStyle(game.group);

    let mod;
    try {
      mod = await loadGroupModule(game.group);
    } catch (err) {
      if (destroyed || myEpoch !== mountEpoch) return;
      renderStageFallback(game, `Module "${ARCADE_GROUPS[game.group].module}" could not be loaded.`, err);
      return;
    }

    if (destroyed || myEpoch !== mountEpoch) return;
    if (!mod || typeof mod.mount !== "function") {
      renderStageFallback(game, `Module "${ARCADE_GROUPS[game.group].module}" does not export mount().`);
      return;
    }

    try {
      activeController = mod.mount({
        root: gameRoot,
        id: game.id,
        seed,
        initial,
        skin: currentSkin,
        notify: (msg) => {
          if (destroyed || myEpoch !== mountEpoch) return;
          setNotify(msg);
        },
        finish: (score, label) => handleFinish(game, score, label, myRunToken),
      });
      setNotify(
        initial ? `Resumed saved ${game.title}.` : `Started ${game.title}.`
      );
      setSaveStatus(initial ? "Local Save: Loaded" : "Local Save: Active");
      gameRoot?.focus?.();
    } catch (err) {
      renderStageFallback(game, `Failed to start ${game.title}.`, err);
    }
  }

  function renderStageFallback(game, headline, err) {
    if (!gameRoot) return;
    gameRoot.innerHTML = "";
    const box = document.createElement("div");
    box.className = "arcade-stage-fallback";
    const p = document.createElement("p");
    p.textContent = headline;
    const detail = document.createElement("p");
    detail.textContent = err?.message ? `Details: ${err.message}` : "Use Back to return to the lobby.";
    box.append(p, detail);
    gameRoot.append(box);
    setNotify(headline, "warn");
  }

  function returnToLobby() {
    mountEpoch += 1;
    destroyActiveController();
    activeGame = null;
    finishedThisRun = false;
    if (stageView) stageView.hidden = true;
    if (lobbyView) lobbyView.hidden = false;
    renderLobby();
    setNotify("Returned to the arcade lobby.");
    setSaveStatus("Local Saves: Ready");
  }

  function handleSaveClick() {
    if (!activeGame || !activeController) {
      setNotify("No active game to save.", "warn");
      return;
    }
    let snap = null;
    try {
      snap = typeof activeController.snapshot === "function" ? activeController.snapshot() : null;
    } catch (err) {
      setNotify(`Could not snapshot ${activeGame.title}: ${err?.message || "error"}`, "warn");
      return;
    }
    if (snap === null || snap === undefined) {
      setNotify("Nothing to save (multiplayer or ephemeral session).", "warn");
      setSaveStatus("Local Save: Skipped (null)");
      return;
    }
    try {
      store.save(activeGame.id, snap);
      setNotify(`Saved ${activeGame.title} locally.`);
      setSaveStatus("Local Save: Saved");
    } catch (err) {
      setNotify(formatStoreError(err, `Could not save ${activeGame.title}.`), "warn");
      setSaveStatus("Local Save: Preserved");
    }
  }

  function handleLoadClick() {
    if (!activeGame) return;
    try {
      const saved = store.load(activeGame.id);
      if (saved === null) {
        setNotify(`No local save found for ${activeGame.title}.`, "warn");
        return;
      }
      const seed =
        typeof saved?.seed === "number" && Number.isFinite(saved.seed) ? saved.seed : randomSeed();
      void launchCabinet(activeGame.id, { initial: saved, seed });
    } catch (err) {
      setNotify(
        `Preserved existing unreadable/future save for ${activeGame.title}: ${formatStoreError(err, "error")}`,
        "warn"
      );
      setSaveStatus("Local Save: Preserved");
    }
  }

  function handleNewClick() {
    if (!activeGame) return;
    void launchCabinet(activeGame.id, { initial: null, seed: randomSeed() });
  }

  // Event handlers
  const onPlayerInput = () => {
    persistPlayerName(playerInput.value);
  };

  const onTrophiesClick = () => {
    if (!trophiesPanel || !trophiesBtn) return;
    const willOpen = trophiesPanel.hidden;
    trophiesPanel.hidden = !willOpen;
    trophiesBtn.setAttribute("aria-expanded", String(willOpen));
    if (willOpen) {
      renderTrophies();
    }
  };

  const onCoinClick = () => {
    coins += 1;
    if (coinBtn) coinBtn.textContent = `Coin Slot (${coins})`;
    if (coins === 3) {
      unlockSecretGame("secret", "3 coins inserted");
    } else if (coins === 5) {
      unlockSecretGame("bonus", "5 coins inserted");
    } else if (coins < 3) {
      setNotify(`Clink! Inserted coin #${coins}. Something hums behind the wall...`);
    } else {
      setNotify(`Clink! Coin #${coins} dropped.`);
    }
  };

  const onSecretSubmit = (event) => {
    event.preventDefault();
    const raw = (secretCodeInput?.value || "").trim().toLowerCase();
    if (!raw) return;
    if (raw === "starlight" || raw === "secret" || raw === "constellation") {
      unlockSecretGame("secret", "secret code");
    } else if (raw === "courier" || raw === "bonus" || raw === "orbit courier") {
      unlockSecretGame("bonus", "secret code");
    } else if (raw === "konami" || raw === "christopia" || raw === "xyzzy" || raw === "all") {
      const a = unlockSecretGame("secret", "master code");
      const b = unlockSecretGame("bonus", "master code");
      if (!a && !b) setNotify("All Mystery Wing cabinets are already unlocked.");
    } else {
      setNotify(`Unknown code "${raw}". Hint: try "starlight" or "courier".`, "warn");
    }
    if (secretCodeInput) secretCodeInput.value = "";
  };

  const onKeyDown = (event) => {
    const tag = event.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (event.key === KONAMI_SEQUENCE[konamiIndex]) {
      konamiIndex += 1;
      if (konamiIndex === KONAMI_SEQUENCE.length) {
        konamiIndex = 0;
        unlockSecretGame("secret", "Konami code");
        unlockSecretGame("bonus", "Konami code");
      }
    } else {
      konamiIndex = event.key === KONAMI_SEQUENCE[0] ? 1 : 0;
    }
  };

  const onVisibilityChange = () => {
    if (!activeController) return;
    if (document.hidden) {
      activeController.suspend?.();
    } else if (stageView && !stageView.hidden) {
      activeController.resume?.();
    }
  };

  const onPageHide = () => {
    activeController?.suspend?.();
  };

  // Wire listeners
  playerInput?.addEventListener("input", onPlayerInput);
  for (const btn of skinButtons) {
    btn.addEventListener("click", () => applySkin(btn.dataset.skinChoice, { persist: true }));
  }
  trophiesBtn?.addEventListener("click", onTrophiesClick);
  coinBtn?.addEventListener("click", onCoinClick);
  secretForm?.addEventListener("submit", onSecretSubmit);
  backBtn?.addEventListener("click", returnToLobby);
  saveBtn?.addEventListener("click", handleSaveClick);
  loadBtn?.addEventListener("click", handleLoadClick);
  newBtn?.addEventListener("click", handleNewClick);

  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pagehide", onPageHide);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (lobbyPaintRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(lobbyPaintRaf);
      lobbyPaintRaf = null;
    }
    mountEpoch += 1;
    destroyActiveController();
    document.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pagehide", onPageHide);
  }

  window.christopiaClose = destroy;

  // Initial hydration
  loadStoredPlayerName();
  const { profile, error: profileErr } = safeGetProfile();
  applySkin(profile.skin || "blue", { persist: false });
  if (profileErr) {
    setNotify(
      `Existing arcade profile preserved (${formatStoreError(profileErr, "unreadable")}).`,
      "warn"
    );
    setSaveStatus("Local Profile: Preserved");
  }

  // Reveal hidden games automatically if they already have saved data or scores/achievements
  for (const hiddenId of ["secret", "bonus"]) {
    const info = inspectGameSave(hiddenId);
    const hasBoard = Array.isArray(profile.leaderboards?.[hiddenId]) && profile.leaderboards[hiddenId].length > 0;
    const hasAward = Array.isArray(profile.achievements) && profile.achievements.some((a) => a.id === hiddenId);
    if (info.state === "saved" || hasBoard || hasAward) {
      discoveredSecrets.add(hiddenId);
    }
  }

  renderLobby();

  return {
    destroy,
    launchCabinet,
    returnToLobby,
    unlockSecretGame,
  };
}

if (typeof document !== "undefined") {
  const autoRoot = document.getElementById("arcade-app");
  if (autoRoot) {
    initArcadeShell(autoRoot);
  }
}
