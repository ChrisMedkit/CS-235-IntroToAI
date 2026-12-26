/**
 * @fileoverview Interactive Win98 pixel-art view for Christopia Arcade Adventures
 * ("rpg" — Sunmeadow Vale and "dungeon" — Basalt Depths).
 *
 * Exports:
 *   mount({ root, id, seed, initial, skin, notify, finish })
 *     -> { snapshot(), suspend(), resume(), destroy() }
 */

import { create, step, validate } from "./adventures.js";
import { drawSprite, drawTile } from "./sprites.js";

const VALID_IDS = new Set(["rpg", "dungeon"]);
const VALID_SKINS = new Set(["blue", "amber", "mint"]);
const SCALE = 2; // 16px logical sprite -> 32px crisp pixel-art cell
const CELL_PX = 16 * SCALE;

const GAME_META = {
  rpg: {
    title: "Sunmeadow Vale",
    subtitle: "Cozy Pixel RPG",
  },
  dungeon: {
    title: "Basalt Depths",
    subtitle: "Tactical Dungeon",
  },
};

function cloneState(state) {
  if (typeof structuredClone === "function") {
    return structuredClone(state);
  }
  return JSON.parse(JSON.stringify(state));
}

function normalizeSkin(skin) {
  return typeof skin === "string" && VALID_SKINS.has(skin) ? skin : "blue";
}

function el(tag, className, attrs = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === "textContent") node.textContent = v;
    else node.setAttribute(k, String(v));
  }
  return node;
}

function completionLabel(state) {
  const title = GAME_META[state.id]?.title || state.id;
  if (state.status === "won") {
    return state.id === "rpg"
      ? `${title} — Shrine Rekindled`
      : `${title} — Sunstone Relic Claimed`;
  }
  return state.id === "rpg"
    ? `${title} — Fallen`
    : `${title} — Fallen on Floor ${state.floor}`;
}

export function mount({
  root,
  id,
  seed = 1,
  initial = null,
  skin = "blue",
  notify = null,
  finish = null,
} = {}) {
  if (!root || typeof root.appendChild !== "function") {
    throw new TypeError("adventure-view mount() requires a valid DOM root element.");
  }
  if (!VALID_IDS.has(id)) {
    throw new Error(`Invalid adventure id: ${String(id)}`);
  }

  const activeSkin = normalizeSkin(skin);
  const meta = GAME_META[id];

  // Validate saved state if provided, otherwise create a fresh deterministic state
  let state =
    initial && validate(initial) && initial.id === id
      ? cloneState(initial)
      : create(id, seed);

  let destroyed = false;
  let suspended = false;
  let finished = state.status === "won" || state.status === "lost";
  let lastNotifiedMsg = state.message || "";
  let rafId = 0;
  let animTick = 0;
  let lastFrameTime = 0;
  let holdDelayTimer = 0;
  let holdRepeatTimer = 0;

  // Reduced-motion detection
  const motionQuery =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
  let reducedMotion = Boolean(motionQuery?.matches);

  // ==========================================================================
  // BUILD COMPACT WIN98 UI
  // ==========================================================================

  root.textContent = "";

  const shell = el("section", "adv-shell", {
    "data-skin": activeSkin,
    "data-mode": id,
    tabindex: "0",
    role: "application",
    "aria-label": `${meta.title} (${meta.subtitle})`,
  });

  // Top Header / Stats Bar
  const header = el("header", "adv-header");
  const titleRow = el("div", "adv-title-row");
  const titleEl = el("h2", "adv-title", { textContent: meta.title });
  const badgesEl = el("div", "adv-badges");
  const floorBadge = el("span", "adv-badge adv-badge--floor");
  const turnBadge = el("span", "adv-badge adv-badge--turn");
  const scoreBadge = el("span", "adv-badge adv-badge--score");
  badgesEl.append(floorBadge, turnBadge, scoreBadge);
  titleRow.append(titleEl, badgesEl);

  const statsRow = el("div", "adv-stats");
  const hpWrap = el("div", "adv-hp-wrap");
  const hpTrack = el("div", "adv-hp-track", { role: "progressbar", "aria-label": "Hit Points" });
  const hpFill = el("div", "adv-hp-fill");
  hpTrack.appendChild(hpFill);
  const hpText = el("span", "adv-hp-text");
  hpWrap.append(hpTrack, hpText);

  const statPills = el("div", "adv-stat-pills");
  const lvlPill = el("span", "adv-pill");
  const atkPill = el("span", "adv-pill");
  const defPill = el("span", "adv-pill");
  const keyPill = el("span", "adv-pill");
  const goldPill = el("span", "adv-pill");
  statPills.append(lvlPill, atkPill, defPill, keyPill, goldPill);
  statsRow.append(hpWrap, statPills);
  header.append(titleRow, statsRow);

  // Main body: Canvas stage + Side info/controls
  const main = el("div", "adv-main");

  const stageWrap = el("div", "adv-stage-wrap");
  const canvas = el("canvas", "adv-canvas", {
    width: state.map.width * CELL_PX,
    height: state.map.height * CELL_PX,
    "aria-label": `${meta.title} map`,
  });
  const ctx = canvas.getContext("2d");

  // Dialogue Overlay (Win98 sunken dialog box)
  const dialogueBox = el("div", "adv-dialogue", {
    hidden: "hidden",
    role: "dialog",
    "aria-live": "polite",
    "aria-label": "Character Dialogue",
  });
  const dialogueSpeaker = el("div", "adv-dialogue-speaker");
  const dialogueText = el("p", "adv-dialogue-text");
  const dialogueBtn = el("button", "adv-btn adv-btn--primary adv-dialogue-btn", {
    type: "button",
    textContent: "Continue (Enter)",
  });
  dialogueBox.append(dialogueSpeaker, dialogueText, dialogueBtn);

  // Completion Banner Overlay
  const endBanner = el("div", "adv-end-banner", {
    hidden: "hidden",
    role: "status",
    "aria-live": "polite",
  });
  const endTitle = el("div", "adv-end-title");
  const endMeta = el("div", "adv-end-meta");
  const restartBtn = el("button", "adv-btn adv-btn--primary", {
    type: "button",
    textContent: "New Adventure",
  });
  endBanner.append(endTitle, endMeta, restartBtn);

  stageWrap.append(canvas, dialogueBox, endBanner);

  // Right / Bottom Sidebar: Quests, Message Log, Controls
  const sidebar = el("div", "adv-sidebar");

  // Live Status Message
  const statusBox = el("div", "adv-status", {
    role: "status",
    "aria-live": "polite",
  });

  // Quests Panel
  const questPanel = el("div", "adv-panel adv-quests");
  const questHeading = el("div", "adv-panel-title", { textContent: "Quests & Progress" });
  const questList = el("ul", "adv-quest-list");
  questPanel.append(questHeading, questList);

  // Controls Deck (Accessible Touch D-Pad + Action Buttons)
  const controlsDeck = el("div", "adv-controls", {
    role: "group",
    "aria-label": "Adventure Controls",
  });

  const dpad = el("div", "adv-dpad", { role: "group", "aria-label": "Directional Pad" });
  const btnUp = el("button", "adv-btn adv-dpad-btn adv-dpad-up", {
    type: "button",
    textContent: "▲",
    "aria-label": "Move Up",
  });
  const btnLeft = el("button", "adv-btn adv-dpad-btn adv-dpad-left", {
    type: "button",
    textContent: "◀",
    "aria-label": "Move Left",
  });
  const btnCenter = el("button", "adv-btn adv-dpad-btn adv-dpad-center", {
    type: "button",
    textContent: "●",
    "aria-label": "Interact",
    title: "Interact (Enter / Space)",
  });
  const btnRight = el("button", "adv-btn adv-dpad-btn adv-dpad-right", {
    type: "button",
    textContent: "▶",
    "aria-label": "Move Right",
  });
  const btnDown = el("button", "adv-btn adv-dpad-btn adv-dpad-down", {
    type: "button",
    textContent: "▼",
    "aria-label": "Move Down",
  });
  dpad.append(btnUp, btnLeft, btnCenter, btnRight, btnDown);

  const actionCol = el("div", "adv-actions");
  const btnInteract = el("button", "adv-btn adv-btn--primary", {
    type: "button",
    textContent: "Interact",
    "aria-label": "Interact, Talk, or Use Stairs (Enter)",
  });
  const btnPotion = el("button", "adv-btn", {
    type: "button",
    textContent: "Potion (1)",
    "aria-label": "Drink Healing Potion (P)",
  });
  const btnWait = el("button", "adv-btn", {
    type: "button",
    textContent: "Wait",
    "aria-label": "Wait 1 Turn (W)",
  });
  const btnNewRun = el("button", "adv-btn adv-btn--subtle", {
    type: "button",
    textContent: "Reset",
    "aria-label": "Start New Run",
  });
  actionCol.append(btnInteract, btnPotion, btnWait, btnNewRun);

  const keyHint = el("div", "adv-key-hint", {
    textContent: "Keys: Arrows move • Enter/E interact • P potion • W wait",
  });

  controlsDeck.append(dpad, actionCol);
  sidebar.append(statusBox, questPanel, controlsDeck, keyHint);

  main.append(stageWrap, sidebar);
  shell.append(header, main);
  root.appendChild(shell);

  // ==========================================================================
  // CANVAS RENDERING
  // ==========================================================================

  function drawLanternGlow(px, py, radius, innerAlpha, outerColor) {
    if (!ctx) return;
    ctx.save();
    const grad = ctx.createRadialGradient(px, py, 2, px, py, radius);
    grad.addColorStop(0, `rgba(255, 226, 130, ${innerAlpha})`);
    grad.addColorStop(0.55, outerColor);
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function renderCanvas() {
    if (destroyed || !ctx) return;

    const { width, height, tiles } = state.map;
    const targetW = width * CELL_PX;
    const targetH = height * CELL_PX;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, targetW, targetH);

    const frame = reducedMotion ? 0 : animTick;
    const mode = state.id;

    // 1. Draw Terrain & Shaded Walls
    for (let y = 0; y < height; y++) {
      const row = tiles[y];
      for (let x = 0; x < width; x++) {
        const ch = row[x];
        drawTile(ctx, ch, x, y, x * CELL_PX, y * CELL_PX, CELL_PX, { mode, frame });
      }
    }

    // 2. Draw Active Entities (items/chests/shrines/relics first, then NPCs & enemies)
    const sortedEntities = state.entities
      .filter((e) => e.active)
      .slice()
      .sort((a, b) => a.y - b.y || (a.kind === "enemy" ? 1 : 0) - (b.kind === "enemy" ? 1 : 0));

    for (const ent of sortedEntities) {
      const ex = ent.x * CELL_PX;
      const ey = ent.y * CELL_PX;

      // Ground shadow under characters and shrines
      if (ent.kind === "npc" || ent.kind === "enemy" || ent.kind === "shrine") {
        ctx.fillStyle = "rgba(10, 12, 20, 0.28)";
        ctx.fillRect(ex + 6, ey + CELL_PX - 5, CELL_PX - 12, 3);
      }

      const lit = ent.kind === "shrine" && state.status === "won";
      drawSprite(ctx, ent.sprite, ex, ey, CELL_PX, {
        skin: activeSkin,
        frame,
        facing: ent.x > state.player.x ? "left" : "right",
        lit,
      });

      // Enemy HP bar if damaged
      if (ent.kind === "enemy" && ent.maxHp > 0 && ent.hp < ent.maxHp) {
        const barW = CELL_PX - 6;
        const ratio = Math.max(0, Math.min(1, ent.hp / ent.maxHp));
        ctx.fillStyle = "#181425";
        ctx.fillRect(ex + 3, ey - 3, barW, 4);
        ctx.fillStyle = "#e04848";
        ctx.fillRect(ex + 4, ey - 2, Math.max(1, Math.round((barW - 2) * ratio)), 2);
      }
    }

    // 3. Draw Player
    const px = state.player.x * CELL_PX;
    const py = state.player.y * CELL_PX;
    ctx.fillStyle = "rgba(10, 12, 20, 0.34)";
    ctx.fillRect(px + 6, py + CELL_PX - 5, CELL_PX - 12, 3);

    drawSprite(ctx, state.player.sprite, px, py, CELL_PX, {
      skin: activeSkin,
      frame,
      facing: state.player.facing,
    });

    // 4. Warm Lantern Lighting Pass
    if (mode === "dungeon") {
      const flicker = reducedMotion ? 0 : (frame % 2 === 0 ? 2 : -2);
      drawLanternGlow(
        px + CELL_PX / 2,
        py + CELL_PX / 2,
        CELL_PX * 2.5 + flicker,
        0.22,
        "rgba(255, 175, 65, 0.08)"
      );
      const relic = state.entities.find((e) => e.active && e.kind === "relic");
      if (relic) {
        drawLanternGlow(
          relic.x * CELL_PX + CELL_PX / 2,
          relic.y * CELL_PX + CELL_PX / 2,
          CELL_PX * 1.8,
          0.26,
          "rgba(255, 215, 80, 0.1)"
        );
      }
    } else {
      const shrine = state.entities.find((e) => e.kind === "shrine");
      if (shrine) {
        const radius = state.status === "won" ? CELL_PX * 2.6 : CELL_PX * 1.4;
        const alpha = state.status === "won" ? 0.35 : 0.16;
        drawLanternGlow(
          shrine.x * CELL_PX + CELL_PX / 2,
          shrine.y * CELL_PX + CELL_PX / 2,
          radius,
          alpha,
          "rgba(255, 210, 90, 0.1)"
        );
      }
    }
  }

  // ==========================================================================
  // HUD & DOM SYNC
  // ==========================================================================

  function renderHud() {
    if (destroyed) return;
    const p = state.player;

    floorBadge.textContent =
      state.maxFloor > 1 ? `Floor ${state.floor}/${state.maxFloor}` : "Vale";
    turnBadge.textContent = `Turn ${state.turn}`;
    scoreBadge.textContent = `Score ${state.score}`;

    const hpPct = p.maxHp > 0 ? Math.round((p.hp / p.maxHp) * 100) : 0;
    hpFill.style.width = `${Math.max(0, Math.min(100, hpPct))}%`;
    hpTrack.setAttribute("aria-valuenow", String(p.hp));
    hpTrack.setAttribute("aria-valuemax", String(p.maxHp));
    hpText.textContent = `HP ${p.hp}/${p.maxHp}`;

    lvlPill.textContent = `Lv.${p.level} (${p.xp}/${p.nextXp} XP)`;
    atkPill.textContent = `ATK ${p.atk}`;
    defPill.textContent = `DEF ${p.def}`;
    keyPill.textContent = `Keys ${p.keys}`;
    goldPill.textContent = `Gold ${p.gold}`;

    btnPotion.textContent = `Potion (${p.potions})`;
    btnPotion.disabled = p.potions <= 0 || state.status !== "playing";
    btnInteract.disabled = state.status !== "playing";
    btnWait.disabled = state.status !== "playing";

    statusBox.textContent = state.message || "";

    // Quests
    questList.textContent = "";
    for (const q of state.quests) {
      const li = el("li", `adv-quest-item${q.done ? " is-done" : ""}`);
      const qTitle = el("span", "adv-quest-name", { textContent: q.title });
      const qProg = el("span", "adv-quest-prog", {
        textContent: q.done ? "Done" : `${q.progress}/${q.goal}`,
      });
      li.append(qTitle, qProg);
      questList.appendChild(li);
    }

    // Dialogue overlay
    if (state.dialogue && state.dialogue.active) {
      dialogueBox.removeAttribute("hidden");
      dialogueSpeaker.textContent = state.dialogue.speaker;
      dialogueText.textContent = state.dialogue.text;
    } else {
      dialogueBox.setAttribute("hidden", "hidden");
    }

    // Completion banner
    if (state.status === "won" || state.status === "lost") {
      endBanner.removeAttribute("hidden");
      endBanner.classList.toggle("is-won", state.status === "won");
      endBanner.classList.toggle("is-lost", state.status === "lost");
      endTitle.textContent = state.status === "won" ? "Victory!" : "Defeated";
      endMeta.textContent = `${completionLabel(state)} • Final Score: ${state.score}`;
    } else {
      endBanner.setAttribute("hidden", "hidden");
    }
  }

  function renderAll() {
    renderHud();
    renderCanvas();
  }

  // ==========================================================================
  // GAME ACTIONS & COMPLETION HOOKS
  // ==========================================================================

  function dispatchAction(action) {
    if (destroyed || suspended) return;
    if (state.status !== "playing") return;

    const prevStatus = state.status;
    step(state, action);
    renderAll();

    if (
      typeof notify === "function" &&
      state.message &&
      state.message !== lastNotifiedMsg &&
      state.message !== "Blocked."
    ) {
      lastNotifiedMsg = state.message;
      notify(state.message);
    }

    if (!finished && prevStatus === "playing" && (state.status === "won" || state.status === "lost")) {
      finished = true;
      if (typeof finish === "function") {
        finish(state.score, completionLabel(state));
      }
    }
  }

  function resetRun() {
    if (destroyed) return;
    stopHoldRepeat();
    const nextSeed = (state.seed + 1) >>> 0 || 1;
    state = create(id, nextSeed);
    finished = false;
    lastNotifiedMsg = state.message || "";
    renderAll();
    if (typeof notify === "function" && state.message) {
      notify(state.message);
    }
    shell.focus({ preventScroll: true });
  }

  // ==========================================================================
  // ANIMATION LOOP (RESPECTS SUSPEND & REDUCED MOTION)
  // ==========================================================================

  function tickLoop(ts) {
    if (destroyed || suspended || reducedMotion) {
      rafId = 0;
      return;
    }
    if (ts - lastFrameTime >= 420) {
      lastFrameTime = ts;
      animTick = (animTick + 1) % 2;
      renderCanvas();
    }
    rafId = requestAnimationFrame(tickLoop);
  }

  function startLoop() {
    if (destroyed || suspended || reducedMotion || rafId) return;
    if (typeof requestAnimationFrame === "function") {
      lastFrameTime = typeof performance !== "undefined" ? performance.now() : 0;
      rafId = requestAnimationFrame(tickLoop);
    }
  }

  function stopLoop() {
    if (rafId && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
    }
    rafId = 0;
  }

  // ==========================================================================
  // INPUT HANDLERS (KEYBOARD + ACCESSIBLE TOUCH D-PAD)
  // ==========================================================================

  function stopHoldRepeat() {
    if (holdDelayTimer) {
      clearTimeout(holdDelayTimer);
      holdDelayTimer = 0;
    }
    if (holdRepeatTimer) {
      clearInterval(holdRepeatTimer);
      holdRepeatTimer = 0;
    }
  }

  function bindDpadButton(button, action) {
    const onPointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      stopHoldRepeat();
      dispatchAction(action);
      holdDelayTimer = setTimeout(() => {
        holdRepeatTimer = setInterval(() => {
          dispatchAction(action);
        }, 160);
      }, 260);
    };
    const onPointerEnd = () => {
      stopHoldRepeat();
    };
    button.addEventListener("pointerdown", onPointerDown);
    button.addEventListener("pointerup", onPointerEnd);
    button.addEventListener("pointercancel", onPointerEnd);
    button.addEventListener("pointerleave", onPointerEnd);

    // Keyboard activation on focused D-pad button
    const onClick = (e) => {
      if (e.detail === 0) {
        dispatchAction(action);
      }
    };
    button.addEventListener("click", onClick);

    return () => {
      button.removeEventListener("pointerdown", onPointerDown);
      button.removeEventListener("pointerup", onPointerEnd);
      button.removeEventListener("pointercancel", onPointerEnd);
      button.removeEventListener("pointerleave", onPointerEnd);
      button.removeEventListener("click", onClick);
    };
  }

  function onKeyDown(e) {
    if (destroyed || suspended) return;

    const target = e.target;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }

    let action = null;
    switch (e.key) {
      case "ArrowUp":
        action = "up";
        break;
      case "ArrowDown":
        action = "down";
        break;
      case "ArrowLeft":
        action = "left";
        break;
      case "ArrowRight":
        action = "right";
        break;
      case "Enter":
      case " ":
      case "e":
      case "E":
        action = "interact";
        break;
      case "p":
      case "P":
      case "h":
      case "H":
        action = "potion";
        break;
      case "w":
      case "W":
      case ".":
        action = "wait";
        break;
      default:
        break;
    }

    if (!action) return;
    e.preventDefault();
    dispatchAction(action);
  }

  function onMotionChange(e) {
    reducedMotion = Boolean(e.matches);
    if (reducedMotion) {
      stopLoop();
      animTick = 0;
      renderCanvas();
    } else {
      startLoop();
    }
  }

  const onInteractClick = () => dispatchAction("interact");
  const onPotionClick = () => dispatchAction("potion");
  const onWaitClick = () => dispatchAction("wait");
  const onStageClick = () => shell.focus({ preventScroll: true });

  const cleanups = [
    bindDpadButton(btnUp, "up"),
    bindDpadButton(btnDown, "down"),
    bindDpadButton(btnLeft, "left"),
    bindDpadButton(btnRight, "right"),
  ];

  btnCenter.addEventListener("click", onInteractClick);
  btnInteract.addEventListener("click", onInteractClick);
  dialogueBtn.addEventListener("click", onInteractClick);
  btnPotion.addEventListener("click", onPotionClick);
  btnWait.addEventListener("click", onWaitClick);
  btnNewRun.addEventListener("click", resetRun);
  restartBtn.addEventListener("click", resetRun);
  canvas.addEventListener("click", onStageClick);
  shell.addEventListener("keydown", onKeyDown);
  if (motionQuery && typeof motionQuery.addEventListener === "function") {
    motionQuery.addEventListener("change", onMotionChange);
  }

  // Initial render & loop start
  renderAll();
  startLoop();

  return {
    snapshot() {
      return cloneState(state);
    },
    suspend() {
      if (destroyed || suspended) return;
      suspended = true;
      stopHoldRepeat();
      stopLoop();
    },
    resume() {
      if (destroyed || !suspended) return;
      suspended = false;
      renderAll();
      startLoop();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      suspended = true;
      stopHoldRepeat();
      stopLoop();

      for (const fn of cleanups) fn();
      btnCenter.removeEventListener("click", onInteractClick);
      btnInteract.removeEventListener("click", onInteractClick);
      dialogueBtn.removeEventListener("click", onInteractClick);
      btnPotion.removeEventListener("click", onPotionClick);
      btnWait.removeEventListener("click", onWaitClick);
      btnNewRun.removeEventListener("click", resetRun);
      restartBtn.removeEventListener("click", resetRun);
      canvas.removeEventListener("click", onStageClick);
      shell.removeEventListener("keydown", onKeyDown);
      if (motionQuery && typeof motionQuery.removeEventListener === "function") {
        motionQuery.removeEventListener("change", onMotionChange);
      }

      root.textContent = "";
    },
  };
}
