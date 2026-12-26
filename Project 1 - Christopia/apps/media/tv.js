// Christopia Retro TV (Release F) — Win98-era illustrated CRT with original procedural
// programming and local-only user-chosen video playback. No uploads, no autoplay audio,
// no flashing, reduced-motion static by default, and full lifecycle cleanup.

/**
 * Channel definitions for the Retro TV.
 * Channels 1-3 are 100% original procedural Canvas 2D broadcasts; Channel 4 plays local user files.
 */
export const TV_CHANNELS = Object.freeze([
  {
    id: "train",
    number: "01",
    label: "Alpine Express",
    shortLabel: "Train",
    kind: "procedural",
    description: "Mountain train parallax broadcast",
  },
  {
    id: "ocean",
    number: "02",
    label: "Abyssal Probe",
    shortLabel: "Ocean",
    kind: "procedural",
    description: "Deep ocean bioluminescent feed",
  },
  {
    id: "astro",
    number: "03",
    label: "Starlight Telemetry",
    shortLabel: "Astro",
    kind: "procedural",
    description: "Astronomical orbital broadcast",
  },
  {
    id: "local",
    number: "04",
    label: "Local Tape",
    shortLabel: "Tape",
    kind: "video",
    description: "User-chosen local video file",
  },
]);

const CANVAS_W = 320;
const CANVAS_H = 240;
const STATIC_SAMPLE_TIME = 14.5;
const VIDEO_EXT_RE = /\.(mp4|webm|ogv|ogg|mov|m4v|mkv)$/i;

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function isVideoFile(file) {
  if (!file || typeof file.name !== "string") return false;
  if (typeof file.type === "string" && file.type.startsWith("video/")) return true;
  return VIDEO_EXT_RE.test(file.name);
}

/* ---------- Procedural Channel Renderers (Canvas 2D, zero external assets) ---------- */

function drawTrainScene(ctx, time) {
  const t = time;
  // Sky gradient (twilight alpine dusk)
  const sky = ctx.createLinearGradient(0, 0, 0, 165);
  sky.addColorStop(0, "#14203b");
  sky.addColorStop(0.55, "#3a4d7a");
  sky.addColorStop(1, "#d98c6c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Soft setting sun
  ctx.fillStyle = "rgba(255, 214, 153, 0.85)";
  ctx.beginPath();
  ctx.arc(245, 78, 18, 0, Math.PI * 2);
  ctx.fill();

  // Drifting clouds (slow parallax)
  ctx.fillStyle = "rgba(255, 232, 214, 0.28)";
  for (let i = 0; i < 4; i += 1) {
    const cx = ((i * 95 - t * 6) % (CANVAS_W + 70) + (CANVAS_W + 70)) % (CANVAS_W + 70) - 35;
    const cy = 28 + (i % 2) * 18;
    ctx.fillRect(cx, cy, 42, 7);
    ctx.fillRect(cx + 8, cy - 4, 24, 5);
  }

  // Far mountain ridge
  ctx.fillStyle = "#2b3759";
  ctx.beginPath();
  ctx.moveTo(0, 155);
  const farOffset = (t * 8) % 80;
  for (let x = -80; x <= CANVAS_W + 80; x += 40) {
    const idx = Math.floor((x + farOffset) / 40);
    const peak = 82 + ((idx * 37) % 34);
    ctx.lineTo(x - farOffset, peak);
  }
  ctx.lineTo(CANVAS_W, 165);
  ctx.lineTo(0, 165);
  ctx.closePath();
  ctx.fill();

  // Midground mountain ridge with snow caps
  ctx.fillStyle = "#1d2740";
  ctx.beginPath();
  ctx.moveTo(0, 175);
  const midOffset = (t * 16) % 64;
  for (let x = -64; x <= CANVAS_W + 64; x += 32) {
    const idx = Math.floor((x + midOffset) / 32);
    const peak = 104 + ((idx * 29) % 28);
    ctx.lineTo(x - midOffset, peak);
  }
  ctx.lineTo(CANVAS_W, 175);
  ctx.lineTo(0, 175);
  ctx.closePath();
  ctx.fill();

  // Pine forest band
  ctx.fillStyle = "#121b2b";
  ctx.fillRect(0, 152, CANVAS_W, 24);
  const treeOffset = (t * 28) % 16;
  for (let x = -16; x < CANVAS_W + 16; x += 16) {
    const tx = x - treeOffset;
    ctx.beginPath();
    ctx.moveTo(tx, 154);
    ctx.lineTo(tx + 7, 138);
    ctx.lineTo(tx + 14, 154);
    ctx.closePath();
    ctx.fill();
  }

  // Trestle bridge & valley floor
  ctx.fillStyle = "#0b1019";
  ctx.fillRect(0, 174, CANVAS_W, 66);
  ctx.fillStyle = "#2f2a27";
  ctx.fillRect(0, 168, CANVAS_W, 7);
  const pillarOffset = (t * 44) % 40;
  ctx.fillStyle = "#241f1c";
  for (let x = -40; x < CANVAS_W + 40; x += 40) {
    ctx.fillRect(x - pillarOffset, 175, 8, 65);
  }

  // Animated steam train (gliding across screen)
  const trainX = ((t * 46) % (CANVAS_W + 220)) - 180;
  const trackY = 152;

  // Smoke puffs
  for (let p = 0; p < 5; p += 1) {
    const age = ((t * 1.4 + p * 0.35) % 1.8);
    const sx = trainX + 128 - age * 26;
    const sy = trackY - 8 - age * 18;
    const sr = 3 + age * 4;
    ctx.fillStyle = `rgba(235, 240, 248, ${Math.max(0, 0.55 - age * 0.28)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Passenger cars (2 cars)
  for (let c = 0; c < 2; c += 1) {
    const cx = trainX + c * 46;
    ctx.fillStyle = "#6c362c";
    ctx.fillRect(cx, trackY + 2, 42, 13);
    ctx.fillStyle = "#d9c29c";
    ctx.fillRect(cx, trackY, 42, 3);
    ctx.fillStyle = "#ffe394";
    for (let w = 0; w < 4; w += 1) {
      ctx.fillRect(cx + 4 + w * 9, trackY + 5, 6, 5);
    }
    ctx.fillStyle = "#1a1a1a";
    ctx.fillRect(cx + 5, trackY + 15, 5, 3);
    ctx.fillRect(cx + 31, trackY + 15, 5, 3);
  }

  // Locomotive
  const lx = trainX + 94;
  ctx.fillStyle = "#222933";
  ctx.fillRect(lx, trackY + 1, 38, 14);
  ctx.fillStyle = "#8a2c24";
  ctx.fillRect(lx, trackY - 3, 14, 18);
  ctx.fillStyle = "#d6b267";
  ctx.fillRect(lx + 3, trackY, 8, 5);
  // Smokestack
  ctx.fillStyle = "#151920";
  ctx.fillRect(lx + 30, trackY - 5, 5, 6);
  // Headlight beam
  ctx.fillStyle = "rgba(255, 240, 175, 0.22)";
  ctx.beginPath();
  ctx.moveTo(lx + 38, trackY + 6);
  ctx.lineTo(lx + 84, trackY - 2);
  ctx.lineTo(lx + 84, trackY + 16);
  ctx.closePath();
  ctx.fill();
  // Locomotive wheels
  ctx.fillStyle = "#101216";
  ctx.fillRect(lx + 4, trackY + 14, 6, 4);
  ctx.fillRect(lx + 16, trackY + 14, 6, 4);
  ctx.fillRect(lx + 28, trackY + 14, 5, 4);

  // Foreground telegraph poles (fast parallax)
  const poleOffset = (t * 85) % 90;
  ctx.fillStyle = "#080b10";
  for (let x = -90; x < CANVAS_W + 90; x += 90) {
    const px = x - poleOffset;
    ctx.fillRect(px, 128, 3, 112);
    ctx.fillRect(px - 6, 134, 15, 2);
  }
}

function drawOceanScene(ctx, time) {
  const t = time;
  const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
  grad.addColorStop(0, "#08304d");
  grad.addColorStop(0.5, "#051b33");
  grad.addColorStop(1, "#020914");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Gentle volumetric light shafts
  for (let i = 0; i < 3; i += 1) {
    const sway = Math.sin(t * 0.4 + i) * 10;
    const x = 55 + i * 95 + sway;
    ctx.fillStyle = "rgba(110, 210, 255, 0.06)";
    ctx.beginPath();
    ctx.moveTo(x - 16, 0);
    ctx.lineTo(x + 22, 0);
    ctx.lineTo(x + 56, CANVAS_H);
    ctx.lineTo(x - 24, CANVAS_H);
    ctx.closePath();
    ctx.fill();
  }

  // Seafloor silhouette
  ctx.fillStyle = "#040d18";
  ctx.beginPath();
  ctx.moveTo(0, CANVAS_H);
  ctx.lineTo(0, 208);
  ctx.quadraticCurveTo(85, 196, 165, 212);
  ctx.quadraticCurveTo(245, 224, CANVAS_W, 202);
  ctx.lineTo(CANVAS_W, CANVAS_H);
  ctx.closePath();
  ctx.fill();

  // Swaying kelp fronds
  ctx.strokeStyle = "#0f4c45";
  ctx.lineWidth = 3;
  for (let k = 0; k < 6; k += 1) {
    const baseX = 24 + k * 54;
    ctx.beginPath();
    ctx.moveTo(baseX, 226);
    for (let seg = 1; seg <= 4; seg += 1) {
      const sy = 226 - seg * 16;
      const sx = baseX + Math.sin(t * 1.1 + k + seg * 0.7) * 6;
      ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }

  // Bioluminescent jellyfish (2)
  const jellies = [
    { x: 108, y: 92, r: 16, color: "#6ef7d8", phase: 0 },
    { x: 224, y: 128, r: 12, color: "#7cc4ff", phase: 2.1 },
  ];
  for (const j of jellies) {
    const jy = j.y + Math.sin(t * 1.2 + j.phase) * 10;
    const jx = j.x + Math.cos(t * 0.5 + j.phase) * 8;
    ctx.fillStyle = j.color;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(jx, jy, j.r * 1.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(jx, jy, j.r, Math.PI, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = j.color;
    ctx.lineWidth = 1.5;
    for (let tent = -2; tent <= 2; tent += 1) {
      ctx.beginPath();
      ctx.moveTo(jx + tent * 4, jy);
      ctx.quadraticCurveTo(
        jx + tent * 4 + Math.sin(t * 2 + tent) * 5,
        jy + 14,
        jx + tent * 5,
        jy + 28,
      );
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Schooling fish silhouettes
  ctx.fillStyle = "#17466b";
  for (let f = 0; f < 5; f += 1) {
    const fx = ((t * 26 + f * 32) % (CANVAS_W + 40)) - 20;
    const fy = 58 + (f % 3) * 12 + Math.sin(t * 2 + f) * 3;
    ctx.beginPath();
    ctx.ellipse(fx, fy, 7, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Rising bubbles
  ctx.fillStyle = "rgba(180, 238, 255, 0.45)";
  for (let b = 0; b < 12; b += 1) {
    const bx = (b * 29 + 14) % CANVAS_W;
    const by = CANVAS_H - (((t * 18 + b * 23) % (CANVAS_H + 20)));
    ctx.beginPath();
    ctx.arc(bx, by, (b % 2) + 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawAstroScene(ctx, time) {
  const t = time;
  // Deep space background
  const bg = ctx.createRadialGradient(160, 120, 10, 160, 120, 210);
  bg.addColorStop(0, "#121530");
  bg.addColorStop(0.6, "#080b1c");
  bg.addColorStop(1, "#03040a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Soft nebula band
  ctx.fillStyle = "rgba(116, 78, 178, 0.14)";
  ctx.beginPath();
  ctx.ellipse(150, 118, 130, 42, -0.35, 0, Math.PI * 2);
  ctx.fill();

  // Parallax starfield
  for (let s = 0; s < 48; s += 1) {
    const depth = (s % 3) + 1;
    const sx = ((s * 67 - t * depth * 4) % CANVAS_W + CANVAS_W) % CANVAS_W;
    const sy = (s * 43 + 17) % CANVAS_H;
    ctx.fillStyle = s % 5 === 0 ? "#a5d8ff" : "#e8eef7";
    ctx.fillRect(sx, sy, depth === 3 ? 2 : 1, depth === 3 ? 2 : 1);
  }

  // Ringed gas giant
  const px = 166;
  const py = 122;
  // Back ring half
  ctx.strokeStyle = "rgba(218, 198, 152, 0.6)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(px, py, 64, 16, -0.22, Math.PI, Math.PI * 2);
  ctx.stroke();

  // Planet body
  const pGrad = ctx.createLinearGradient(px - 32, py - 32, px + 32, py + 32);
  pGrad.addColorStop(0, "#e5c896");
  pGrad.addColorStop(0.5, "#b88a58");
  pGrad.addColorStop(1, "#4e3629");
  ctx.fillStyle = pGrad;
  ctx.beginPath();
  ctx.arc(px, py, 32, 0, Math.PI * 2);
  ctx.fill();

  // Front ring half
  ctx.strokeStyle = "rgba(236, 218, 174, 0.85)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(px, py, 64, 16, -0.22, 0, Math.PI);
  ctx.stroke();

  // Orbiting moons
  const m1x = px + Math.cos(t * 0.7) * 86;
  const m1y = py + Math.sin(t * 0.7) * 24;
  ctx.fillStyle = "#c9d4e8";
  ctx.beginPath();
  ctx.arc(m1x, m1y, 4.5, 0, Math.PI * 2);
  ctx.fill();

  const m2x = px + Math.cos(t * 1.15 + 2.2) * 52;
  const m2y = py + Math.sin(t * 1.15 + 2.2) * 14;
  ctx.fillStyle = "#95b2d6";
  ctx.beginPath();
  ctx.arc(m2x, m2y, 3, 0, Math.PI * 2);
  ctx.fill();

  // Slow comet
  const cx = ((t * 22) % (CANVAS_W + 90)) - 45;
  const cy = 44 + cx * 0.14;
  ctx.strokeStyle = "rgba(148, 224, 255, 0.45)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx - 26, cy - 5);
  ctx.stroke();
  ctx.fillStyle = "#d9f4ff";
  ctx.beginPath();
  ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Phosphor telemetry reticle
  ctx.strokeStyle = "rgba(92, 242, 138, 0.45)";
  ctx.lineWidth = 1;
  ctx.strokeRect(14, 14, CANVAS_W - 28, CANVAS_H - 28);
  ctx.beginPath();
  ctx.arc(px, py, 44, 0, Math.PI * 2);
  ctx.stroke();
}

function renderProceduralFrame(ctx, channelId, time) {
  if (!ctx) return;
  if (channelId === "ocean") {
    drawOceanScene(ctx, time);
  } else if (channelId === "astro") {
    drawAstroScene(ctx, time);
  } else {
    drawTrainScene(ctx, time);
  }
}

/* ---------- Public Mount API ---------- */

/**
 * Mount the Retro TV player into a host container.
 * @param {{
 *   root: HTMLElement,
 *   notify?: (message: string, level?: string) => void,
 *   reducedMotion?: boolean,
 *   getReducedMotion?: () => boolean,
 * }} options
 * @returns {{ suspend: () => void, resume: () => void, destroy: () => void, setReducedMotion: (reduced: boolean) => void }}
 */
export function mount({ root, notify, reducedMotion, getReducedMotion } = {}) {
  if (!root || typeof root.appendChild !== "function") {
    throw new TypeError("TV mount({ root }) requires a valid DOM container element.");
  }

  const doc = root.ownerDocument || globalThis.document;
  const win = doc?.defaultView || globalThis.window;
  const urlApi = win?.URL || globalThis.URL;

  const emit = (message, level = "info") => {
    if (typeof notify === "function") {
      try {
        notify(message, level);
      } catch {
        // Ignore consumer notification errors
      }
    }
  };

  const mediaQuery =
    typeof win?.matchMedia === "function"
      ? win.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  const initialReducedMotion =
    typeof reducedMotion === "boolean"
      ? reducedMotion
      : typeof getReducedMotion === "function"
        ? Boolean(getReducedMotion())
        : Boolean(mediaQuery?.matches);

  const state = {
    powered: true,
    channelId: "train",
    vhsEnabled: true,
    reducedMotion: initialReducedMotion,
    playing: !initialReducedMotion, // static by default when reduced motion is active
    muted: true, // never autoplay audio
    volume: 0.7,
    simTime: STATIC_SAMPLE_TIME,
    lastFrameMs: 0,
    videoLoaded: false,
    videoFileName: "",
    videoDuration: 0,
    videoCurrentTime: 0,
    suspended: false,
    destroyed: false,
  };

  let rafId = 0;
  let objectUrl = "";
  const timers = new Set();
  const cleanups = [];

  function addListener(target, type, handler, options) {
    if (!target || typeof target.addEventListener !== "function") return;
    target.addEventListener(type, handler, options);
    cleanups.push(() => {
      target.removeEventListener?.(type, handler, options);
    });
  }

  function clearAllTimers() {
    for (const id of timers) {
      clearTimeout(id);
    }
    timers.clear();
  }

  function stopRaf() {
    if (rafId && typeof win?.cancelAnimationFrame === "function") {
      win.cancelAnimationFrame(rafId);
    } else if (rafId && typeof globalThis.cancelAnimationFrame === "function") {
      globalThis.cancelAnimationFrame(rafId);
    }
    rafId = 0;
    state.lastFrameMs = 0;
  }

  function revokeObjectUrl() {
    if (objectUrl && typeof urlApi?.revokeObjectURL === "function") {
      try {
        urlApi.revokeObjectURL(objectUrl);
      } catch {
        // Ignore revocation errors
      }
    }
    objectUrl = "";
  }

  /* ---------- Build Win98 Illustrated CRT DOM ---------- */

  const shell = doc.createElement("section");
  shell.className = "tv-shell";
  shell.setAttribute("role", "region");
  shell.setAttribute("aria-label", "Retro CRT Television");
  shell.tabIndex = -1;

  const cabinet = doc.createElement("div");
  cabinet.className = "tv-cabinet";

  // Header strip
  const headerStrip = doc.createElement("div");
  headerStrip.className = "tv-header-strip";
  const brand = doc.createElement("div");
  brand.className = "tv-brand";
  const badge = doc.createElement("span");
  badge.className = "tv-badge";
  badge.textContent = "CH-98";
  const brandName = doc.createElement("span");
  brandName.textContent = "CHRISTOPIA TRINITRON CRT";
  brand.append(badge, brandName);
  const vents = doc.createElement("div");
  vents.className = "tv-vents";
  vents.setAttribute("aria-hidden", "true");
  headerStrip.append(brand, vents);

  // Stage
  const stage = doc.createElement("div");
  stage.className = "tv-stage";

  // CRT Bezel & Screen
  const crtBezel = doc.createElement("div");
  crtBezel.className = "tv-crt-bezel";

  const screenWell = doc.createElement("div");
  screenWell.className = "tv-screen-well";

  const canvas = doc.createElement("canvas");
  canvas.className = "tv-canvas";
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  canvas.setAttribute("aria-label", "Procedural television broadcast screen");
  const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;

  const video = doc.createElement("video");
  video.className = "tv-video";
  video.hidden = true;
  video.muted = true;
  video.autoplay = false;
  video.playsInline = true;
  video.controls = false;
  video.preload = "metadata";
  video.setAttribute("aria-label", "Local video tape playback");

  // Empty tape prompt
  const tapeEmpty = doc.createElement("div");
  tapeEmpty.className = "tv-tape-empty";
  tapeEmpty.hidden = true;
  const tapeTitle = doc.createElement("div");
  tapeTitle.className = "tv-tape-empty-title";
  tapeTitle.textContent = "CH 04 // INSERT LOCAL TAPE";
  const tapeDesc = doc.createElement("div");
  tapeDesc.className = "tv-tape-empty-desc";
  tapeDesc.textContent =
    "Choose a video file from your device (or drop it here). Files stay 100% local and never upload.";
  const tapeLoadCta = doc.createElement("button");
  tapeLoadCta.type = "button";
  tapeLoadCta.className = "tv-btn";
  tapeLoadCta.textContent = "Choose Local Video...";
  tapeEmpty.append(tapeTitle, tapeDesc, tapeLoadCta);

  const glassSheen = doc.createElement("div");
  glassSheen.className = "tv-glass-sheen";
  glassSheen.setAttribute("aria-hidden", "true");

  const vhsOverlay = doc.createElement("div");
  vhsOverlay.className = "tv-vhs-overlay";
  vhsOverlay.setAttribute("aria-hidden", "true");

  const powerOffMask = doc.createElement("div");
  powerOffMask.className = "tv-power-off-mask";
  powerOffMask.hidden = true;
  const offDot = doc.createElement("span");
  offDot.className = "tv-power-off-dot";
  offDot.setAttribute("aria-hidden", "true");
  const offLabel = doc.createElement("span");
  offLabel.textContent = "STANDBY — PRESS POWER TO TURN ON";
  powerOffMask.append(offDot, offLabel);

  const osd = doc.createElement("div");
  osd.className = "tv-osd";
  const osdChannel = doc.createElement("span");
  osdChannel.className = "tv-osd-channel";
  const osdFlags = doc.createElement("span");
  osdFlags.className = "tv-osd-flags";
  osd.append(osdChannel, osdFlags);

  screenWell.append(
    canvas,
    video,
    tapeEmpty,
    glassSheen,
    vhsOverlay,
    powerOffMask,
    osd,
  );

  // Under-bezel chin
  const bezelChin = doc.createElement("div");
  bezelChin.className = "tv-bezel-chin";
  const ledGroup = doc.createElement("span");
  ledGroup.className = "tv-led-group";
  const powerLed = doc.createElement("span");
  powerLed.className = "tv-led is-on";
  powerLed.setAttribute("aria-hidden", "true");
  const ledLabel = doc.createElement("span");
  ledLabel.textContent = "PWR";
  ledGroup.append(powerLed, ledLabel);

  const speakerGrille = doc.createElement("div");
  speakerGrille.className = "tv-speaker-grille";
  speakerGrille.setAttribute("aria-hidden", "true");

  const motionBadge = doc.createElement("span");
  motionBadge.textContent = state.reducedMotion ? "STATIC" : "60HZ";

  bezelChin.append(ledGroup, speakerGrille, motionBadge);
  crtBezel.append(screenWell, bezelChin);

  // Control Console
  const consoleEl = doc.createElement("div");
  consoleEl.className = "tv-console";

  // Section 1: Power & FX
  const powerSection = doc.createElement("div");
  powerSection.className = "tv-panel-section";
  const powerHeading = doc.createElement("p");
  powerHeading.className = "tv-panel-label";
  powerHeading.textContent = "System & Display";
  const powerRow = doc.createElement("div");
  powerRow.className = "tv-btn-row";

  const powerBtn = doc.createElement("button");
  powerBtn.type = "button";
  powerBtn.className = "tv-btn tv-btn-power";
  powerBtn.textContent = "Power";

  const vhsBtn = doc.createElement("button");
  vhsBtn.type = "button";
  vhsBtn.className = "tv-btn";
  vhsBtn.textContent = "VHS FX";

  const chPrevBtn = doc.createElement("button");
  chPrevBtn.type = "button";
  chPrevBtn.className = "tv-btn";
  chPrevBtn.textContent = "CH -";
  chPrevBtn.setAttribute("aria-label", "Previous channel");

  const chNextBtn = doc.createElement("button");
  chNextBtn.type = "button";
  chNextBtn.className = "tv-btn";
  chNextBtn.textContent = "CH +";
  chNextBtn.setAttribute("aria-label", "Next channel");

  powerRow.append(powerBtn, vhsBtn, chPrevBtn, chNextBtn);
  powerSection.append(powerHeading, powerRow);

  // Section 2: Channels
  const channelSection = doc.createElement("div");
  channelSection.className = "tv-panel-section";
  const channelHeading = doc.createElement("p");
  channelHeading.className = "tv-panel-label";
  channelHeading.textContent = "Channels";
  const channelGrid = doc.createElement("div");
  channelGrid.className = "tv-channel-grid";

  const channelButtons = new Map();
  for (const ch of TV_CHANNELS) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "tv-btn tv-channel-btn";
    btn.dataset.channel = ch.id;
    const numSpan = doc.createElement("span");
    numSpan.className = "tv-channel-num";
    numSpan.textContent = ch.number;
    const nameSpan = doc.createElement("span");
    nameSpan.className = "tv-channel-name";
    nameSpan.textContent = ch.shortLabel;
    btn.append(numSpan, nameSpan);
    btn.title = `${ch.number} — ${ch.label}: ${ch.description}`;
    channelGrid.appendChild(btn);
    channelButtons.set(ch.id, btn);
  }
  channelSection.append(channelHeading, channelGrid);

  // Section 3: Playback & Audio
  const playbackSection = doc.createElement("div");
  playbackSection.className = "tv-panel-section";
  const playbackHeading = doc.createElement("p");
  playbackHeading.className = "tv-panel-label";
  playbackHeading.textContent = "Playback & Audio";

  const transportRow = doc.createElement("div");
  transportRow.className = "tv-transport-row";

  const playBtn = doc.createElement("button");
  playBtn.type = "button";
  playBtn.className = "tv-btn";
  playBtn.textContent = state.playing ? "Pause" : "Play";

  const restartBtn = doc.createElement("button");
  restartBtn.type = "button";
  restartBtn.className = "tv-btn";
  restartBtn.textContent = "Restart";

  const muteBtn = doc.createElement("button");
  muteBtn.type = "button";
  muteBtn.className = "tv-btn";
  muteBtn.textContent = "Muted";

  transportRow.append(playBtn, restartBtn, muteBtn);

  const seekRow = doc.createElement("div");
  seekRow.className = "tv-slider-row";
  const seekLabel = doc.createElement("label");
  seekLabel.className = "tv-slider-label";
  seekLabel.textContent = "Seek";
  const seekId = `tv-seek-${Math.random().toString(36).slice(2, 8)}`;
  seekLabel.htmlFor = seekId;
  const seekInput = doc.createElement("input");
  seekInput.id = seekId;
  seekInput.type = "range";
  seekInput.className = "tv-range";
  seekInput.min = "0";
  seekInput.max = "100";
  seekInput.step = "0.1";
  seekInput.value = "0";
  const timecode = doc.createElement("span");
  timecode.className = "tv-timecode";
  timecode.textContent = "00:00";
  seekRow.append(seekLabel, seekInput, timecode);

  const volRow = doc.createElement("div");
  volRow.className = "tv-slider-row";
  const volLabel = doc.createElement("label");
  volLabel.className = "tv-slider-label";
  volLabel.textContent = "Vol";
  const volId = `tv-vol-${Math.random().toString(36).slice(2, 8)}`;
  volLabel.htmlFor = volId;
  const volInput = doc.createElement("input");
  volInput.id = volId;
  volInput.type = "range";
  volInput.className = "tv-range";
  volInput.min = "0";
  volInput.max = "1";
  volInput.step = "0.05";
  volInput.value = String(state.volume);
  const volReadout = doc.createElement("span");
  volReadout.className = "tv-timecode";
  volReadout.textContent = "Muted";
  volRow.append(volLabel, volInput, volReadout);

  playbackSection.append(playbackHeading, transportRow, seekRow, volRow);

  // Section 4: Local Tape Loader
  const tapeSection = doc.createElement("div");
  tapeSection.className = "tv-panel-section";
  const tapeHeading = doc.createElement("p");
  tapeHeading.className = "tv-panel-label";
  tapeHeading.textContent = "Local Video Tape";

  const tapeRow = doc.createElement("div");
  tapeRow.className = "tv-btn-row";
  const fileInput = doc.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "video/*";
  fileInput.className = "tv-file-input";
  fileInput.setAttribute("aria-label", "Choose local video file");

  const loadFileBtn = doc.createElement("button");
  loadFileBtn.type = "button";
  loadFileBtn.className = "tv-btn";
  loadFileBtn.textContent = "Load Local Video";

  const ejectBtn = doc.createElement("button");
  ejectBtn.type = "button";
  ejectBtn.className = "tv-btn";
  ejectBtn.textContent = "Eject";

  tapeRow.append(fileInput, loadFileBtn, ejectBtn);
  const fileMeta = doc.createElement("div");
  fileMeta.className = "tv-file-meta";
  fileMeta.textContent = "No local tape loaded (device-only, zero uploads).";
  tapeSection.append(tapeHeading, tapeRow, fileMeta);

  consoleEl.append(powerSection, channelSection, playbackSection, tapeSection);
  stage.append(crtBezel, consoleEl);

  // Status bar (aria-live polite)
  const statusBar = doc.createElement("div");
  statusBar.className = "tv-statusbar";
  const statusMsg = doc.createElement("span");
  statusMsg.className = "tv-status-msg";
  statusMsg.setAttribute("aria-live", "polite");
  const statusHint = doc.createElement("span");
  statusHint.className = "tv-status-hint";
  statusHint.textContent = "Keys: 1-4 Channels, Space Play/Pause, P Power, V VHS";
  statusBar.append(statusMsg, statusHint);

  cabinet.append(headerStrip, stage, statusBar);
  shell.appendChild(cabinet);

  root.replaceChildren?.(shell) ?? ((root.innerHTML = ""), root.appendChild(shell));

  /* ---------- UI Sync & Animation Loop ---------- */

  function currentChannel() {
    return TV_CHANNELS.find((c) => c.id === state.channelId) || TV_CHANNELS[0];
  }

  function setStatus(text) {
    statusMsg.textContent = text;
  }

  function syncUi() {
    const ch = currentChannel();
    const isLocal = ch.kind === "video";
    const active = state.powered;

    powerBtn.setAttribute("aria-pressed", String(active));
    powerLed.classList.toggle("is-on", active);
    powerOffMask.hidden = active;
    osd.hidden = !active;

    vhsBtn.setAttribute("aria-pressed", String(state.vhsEnabled));
    vhsBtn.disabled = !active;
    screenWell.classList.toggle("is-vhs", active && state.vhsEnabled);

    for (const [id, btn] of channelButtons) {
      btn.setAttribute("aria-pressed", String(id === state.channelId));
      btn.disabled = !active;
    }
    chPrevBtn.disabled = !active;
    chNextBtn.disabled = !active;

    canvas.hidden = !active || isLocal;
    video.hidden = !active || !isLocal || !state.videoLoaded;
    tapeEmpty.hidden = !active || !isLocal || state.videoLoaded;

    osdChannel.textContent = `CH ${ch.number} ${ch.label.toUpperCase()}`;
    const flags = [];
    if (state.vhsEnabled) flags.push("VHS");
    if (state.reducedMotion && !state.playing && !isLocal) flags.push("STATIC");
    else flags.push(state.playing ? "PLAY" : "PAUSE");
    osdFlags.textContent = flags.join(" · ");

    motionBadge.textContent = state.reducedMotion ? "REDUCED" : "60HZ";

    playBtn.disabled = !active || (isLocal && !state.videoLoaded);
    playBtn.textContent = state.playing ? "Pause" : "Play";
    playBtn.setAttribute("aria-pressed", String(state.playing));

    restartBtn.disabled = !active || (isLocal && !state.videoLoaded);
    muteBtn.disabled = !active;
    muteBtn.textContent = state.muted ? "Muted" : "Audio On";
    muteBtn.setAttribute("aria-pressed", String(state.muted));

    volInput.disabled = !active;
    volInput.value = String(state.volume);
    volReadout.textContent = state.muted ? "Muted" : `${Math.round(state.volume * 100)}%`;

    seekInput.disabled = !active || !isLocal || !state.videoLoaded || !state.videoDuration;
    if (isLocal && state.videoLoaded) {
      const dur = state.videoDuration || 0;
      const cur = state.videoCurrentTime || 0;
      seekInput.max = String(dur > 0 ? dur : 100);
      seekInput.value = String(dur > 0 ? cur : 0);
      timecode.textContent = `${formatTime(cur)}/${formatTime(dur)}`;
    } else {
      seekInput.max = "100";
      seekInput.value = "0";
      timecode.textContent = formatTime(state.simTime);
    }

    ejectBtn.disabled = !state.videoLoaded;
  }

  function stepAnimation(nowMs) {
    if (state.destroyed || state.suspended) {
      stopRaf();
      return;
    }
    const ch = currentChannel();
    if (!state.powered || ch.kind !== "procedural") {
      stopRaf();
      return;
    }
    if (!state.lastFrameMs) {
      state.lastFrameMs = nowMs;
    }
    const dt = Math.min(0.05, Math.max(0, (nowMs - state.lastFrameMs) / 1000));
    state.lastFrameMs = nowMs;

    if (state.playing) {
      state.simTime += dt;
    }

    renderProceduralFrame(ctx, ch.id, state.simTime);
    timecode.textContent = formatTime(state.simTime);

    if (state.playing && typeof win?.requestAnimationFrame === "function") {
      rafId = win.requestAnimationFrame(stepAnimation);
    } else {
      stopRaf();
    }
  }

  function ensureFrameOrLoop() {
    stopRaf();
    const ch = currentChannel();
    if (state.destroyed || state.suspended || !state.powered || ch.kind !== "procedural") {
      return;
    }
    renderProceduralFrame(ctx, ch.id, state.simTime);
    if (state.playing && typeof win?.requestAnimationFrame === "function") {
      rafId = win.requestAnimationFrame(stepAnimation);
    }
  }

  /* ---------- Actions ---------- */

  function selectChannel(channelId) {
    if (state.destroyed || !state.powered) return;
    const target = TV_CHANNELS.find((c) => c.id === channelId);
    if (!target || target.id === state.channelId) return;

    // Pause video if leaving local channel
    if (state.channelId === "local" && typeof video.pause === "function") {
      try {
        video.pause();
      } catch {
        // Ignore
      }
    }

    state.channelId = target.id;
    if (target.kind === "video") {
      state.playing = false; // never autoplay local video
    } else {
      state.playing = !state.reducedMotion;
    }

    syncUi();
    ensureFrameOrLoop();
    const msg = `CH ${target.number}: ${target.label}`;
    setStatus(msg);
    emit(msg, "info");
  }

  function stepChannel(delta) {
    if (!state.powered) return;
    const idx = TV_CHANNELS.findIndex((c) => c.id === state.channelId);
    const nextIdx = (idx + delta + TV_CHANNELS.length) % TV_CHANNELS.length;
    selectChannel(TV_CHANNELS[nextIdx].id);
  }

  function togglePower() {
    if (state.destroyed) return;
    state.powered = !state.powered;
    if (!state.powered) {
      stopRaf();
      if (typeof video.pause === "function") {
        try {
          video.pause();
        } catch {
          // Ignore
        }
      }
      setStatus("TV powered off.");
      emit("Retro TV powered off.", "info");
    } else {
      const ch = currentChannel();
      state.playing = ch.kind === "procedural" ? !state.reducedMotion : false;
      setStatus(`TV powered on — CH ${ch.number} ${ch.label}.`);
      emit(`Retro TV powered on (${ch.label}).`, "info");
    }
    syncUi();
    ensureFrameOrLoop();
  }

  function toggleVhs() {
    if (state.destroyed || !state.powered) return;
    state.vhsEnabled = !state.vhsEnabled;
    syncUi();
    const msg = state.vhsEnabled ? "VHS scanline FX enabled." : "VHS scanline FX disabled.";
    setStatus(msg);
  }

  function togglePlayPause() {
    if (state.destroyed || !state.powered) return;
    const ch = currentChannel();
    if (ch.kind === "video") {
      if (!state.videoLoaded) return;
      if (state.playing) {
        video.pause?.();
        state.playing = false;
        setStatus(`Paused: ${state.videoFileName}`);
      } else {
        video.muted = state.muted;
        video.volume = state.volume;
        const p = video.play?.();
        if (p && typeof p.catch === "function") {
          p.catch(() => {
            state.playing = false;
            syncUi();
            setStatus("Playback blocked or unsupported video format.");
            emit("Could not play local video.", "error");
          });
        }
        state.playing = true;
        setStatus(`Playing: ${state.videoFileName}`);
      }
      syncUi();
      return;
    }

    state.playing = !state.playing;
    syncUi();
    ensureFrameOrLoop();
    setStatus(state.playing ? `Playing ${ch.label}.` : `Paused ${ch.label} (static frame).`);
  }

  function restartProgram() {
    if (state.destroyed || !state.powered) return;
    const ch = currentChannel();
    if (ch.kind === "video") {
      if (!state.videoLoaded) return;
      video.currentTime = 0;
      state.videoCurrentTime = 0;
      syncUi();
      setStatus(`Rewound ${state.videoFileName} to 00:00.`);
      return;
    }
    state.simTime = 0;
    syncUi();
    ensureFrameOrLoop();
    setStatus(`Restarted ${ch.label}.`);
  }

  function toggleMute() {
    if (state.destroyed || !state.powered) return;
    state.muted = !state.muted;
    video.muted = state.muted;
    syncUi();
    setStatus(state.muted ? "Audio muted." : "Audio unmuted.");
  }

  function ejectLocalVideo() {
    if (!state.videoLoaded) return;
    try {
      video.pause?.();
      video.removeAttribute?.("src");
      video.src = "";
      video.load?.();
    } catch {
      // Ignore
    }
    revokeObjectUrl();
    state.videoLoaded = false;
    state.videoFileName = "";
    state.videoDuration = 0;
    state.videoCurrentTime = 0;
    if (state.channelId === "local") {
      state.playing = false;
    }
    fileInput.value = "";
    fileMeta.textContent = "No local tape loaded (device-only, zero uploads).";
    syncUi();
    setStatus("Ejected local video tape.");
  }

  function loadLocalVideoFile(file) {
    if (state.destroyed || !file) return;
    if (!isVideoFile(file)) {
      const errMsg = "Unsupported file. Please choose a local video file.";
      setStatus(errMsg);
      emit(errMsg, "error");
      return;
    }
    if (typeof urlApi?.createObjectURL !== "function") {
      setStatus("Local video URL API unavailable in this environment.");
      return;
    }

    // Revoke previous URL before assigning new one
    revokeObjectUrl();
    objectUrl = urlApi.createObjectURL(file);

    state.videoLoaded = true;
    state.videoFileName = file.name;
    state.videoDuration = 0;
    state.videoCurrentTime = 0;
    state.playing = false; // never autoplay audio/video

    // Ensure muted & paused by default
    video.autoplay = false;
    video.muted = state.muted;
    video.volume = state.volume;
    video.src = objectUrl;
    video.load?.();

    fileMeta.textContent = `Loaded locally: ${file.name}`;
    if (state.channelId !== "local") {
      state.channelId = "local";
    }
    syncUi();
    ensureFrameOrLoop();
    setStatus(`Loaded local tape: ${file.name} (press Play).`);
    emit(`Loaded local video: ${file.name}`, "info");
  }

  /* ---------- Event Wiring ---------- */

  addListener(powerBtn, "click", togglePower);
  addListener(vhsBtn, "click", toggleVhs);
  addListener(chPrevBtn, "click", () => stepChannel(-1));
  addListener(chNextBtn, "click", () => stepChannel(1));
  addListener(playBtn, "click", togglePlayPause);
  addListener(restartBtn, "click", restartProgram);
  addListener(muteBtn, "click", toggleMute);
  addListener(ejectBtn, "click", ejectLocalVideo);

  for (const [id, btn] of channelButtons) {
    addListener(btn, "click", () => selectChannel(id));
  }

  addListener(loadFileBtn, "click", () => fileInput.click());
  addListener(tapeLoadCta, "click", () => fileInput.click());

  addListener(fileInput, "change", () => {
    const file = fileInput.files?.[0];
    if (file) loadLocalVideoFile(file);
  });

  addListener(seekInput, "input", () => {
    if (!state.videoLoaded) return;
    const nextTime = Number(seekInput.value);
    if (Number.isFinite(nextTime)) {
      video.currentTime = nextTime;
      state.videoCurrentTime = nextTime;
      timecode.textContent = `${formatTime(nextTime)}/${formatTime(state.videoDuration)}`;
    }
  });

  addListener(volInput, "input", () => {
    const nextVol = Math.min(1, Math.max(0, Number(volInput.value)));
    if (Number.isFinite(nextVol)) {
      state.volume = nextVol;
      video.volume = nextVol;
      if (nextVol > 0 && state.muted) {
        state.muted = false;
        video.muted = false;
      }
      syncUi();
    }
  });

  addListener(video, "loadedmetadata", () => {
    state.videoDuration = Number.isFinite(video.duration) ? video.duration : 0;
    syncUi();
  });

  addListener(video, "timeupdate", () => {
    state.videoCurrentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    if (currentChannel().kind === "video") {
      seekInput.value = String(state.videoCurrentTime);
      timecode.textContent = `${formatTime(state.videoCurrentTime)}/${formatTime(state.videoDuration)}`;
    }
  });

  addListener(video, "ended", () => {
    state.playing = false;
    syncUi();
    setStatus(`Finished playing ${state.videoFileName}.`);
  });

  addListener(video, "error", () => {
    if (!state.videoLoaded) return;
    state.playing = false;
    syncUi();
    setStatus("Unable to decode this local video file.");
    emit("Unable to decode local video file.", "error");
  });

  // Drag & drop local video onto screen well
  addListener(screenWell, "dragover", (event) => {
    event.preventDefault();
    screenWell.classList.add("is-dragover");
  });
  addListener(screenWell, "dragleave", () => {
    screenWell.classList.remove("is-dragover");
  });
  addListener(screenWell, "drop", (event) => {
    event.preventDefault();
    screenWell.classList.remove("is-dragover");
    const file = event.dataTransfer?.files?.[0];
    if (file) loadLocalVideoFile(file);
  });

  // Keyboard shortcuts when focus is inside the TV shell
  addListener(shell, "keydown", (event) => {
    if (event.target?.tagName === "INPUT" && event.target.type === "range") return;
    const key = event.key?.toLowerCase();
    if (key === "1") selectChannel("train");
    else if (key === "2") selectChannel("ocean");
    else if (key === "3") selectChannel("astro");
    else if (key === "4") selectChannel("local");
    else if (key === "p") togglePower();
    else if (key === "v") toggleVhs();
    else if (event.code === "Space" && event.target?.tagName !== "BUTTON") {
      event.preventDefault();
      togglePlayPause();
    }
  });

  function setReducedMotion(nextReduced) {
    if (state.destroyed) return;
    const reduced = Boolean(nextReduced);
    if (reduced === state.reducedMotion) return;
    state.reducedMotion = reduced;
    const ch = currentChannel();
    if (state.reducedMotion && ch.kind === "procedural") {
      state.playing = false;
    }
    syncUi();
    ensureFrameOrLoop();
    if (state.powered && ch.kind === "procedural") {
      setStatus(
        state.reducedMotion
          ? `${ch.label} frozen (reduced motion).`
          : `${ch.label} ready (standard motion).`,
      );
    }
  }

  // Reduced motion listener
  if (mediaQuery) {
    const onMotionChange = (event) => {
      const next =
        typeof getReducedMotion === "function"
          ? Boolean(getReducedMotion())
          : Boolean(event.matches);
      setReducedMotion(next);
    };
    addListener(mediaQuery, "change", onMotionChange);
  }

  /* ---------- Initial Render ---------- */

  syncUi();
  ensureFrameOrLoop();
  setStatus(
    state.reducedMotion
      ? "CH 01 Alpine Express (static mode for reduced motion)."
      : "CH 01 Alpine Express ready.",
  );

  /* ---------- Lifecycle Controller ---------- */

  function suspend() {
    if (state.destroyed || state.suspended) return;
    state.suspended = true;
    stopRaf();
    clearAllTimers();
    if (typeof video.pause === "function" && !video.paused) {
      try {
        video.pause();
      } catch {
        // Ignore
      }
      if (currentChannel().kind === "video") {
        state.playing = false;
      }
    }
    syncUi();
  }

  function resume() {
    if (state.destroyed || !state.suspended) return;
    state.suspended = false;
    syncUi();
    ensureFrameOrLoop();
  }

  function destroy() {
    if (state.destroyed) return;
    state.destroyed = true;
    state.suspended = true;
    stopRaf();
    clearAllTimers();

    for (const cleanup of cleanups.splice(0)) {
      try {
        cleanup();
      } catch {
        // Ignore cleanup errors
      }
    }

    try {
      video.pause?.();
      video.removeAttribute?.("src");
      video.src = "";
      video.load?.();
    } catch {
      // Ignore video cleanup errors
    }

    revokeObjectUrl();

    if (typeof root.replaceChildren === "function") {
      root.replaceChildren();
    } else {
      root.innerHTML = "";
    }
  }

  return { suspend, resume, destroy, setReducedMotion };
}
