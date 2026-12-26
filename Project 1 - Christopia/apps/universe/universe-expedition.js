/**
 * Interactive procedural pixel-art planet expeditions for the Tools Universe.
 * Zero external assets; renders layered pixel-art landscapes, paths, player
 * sprite, real tool landmark anchors, and discoverable secret scenes.
 */

const PIXEL_W = 320;
const PIXEL_H = 200;

const PLANET_CONFIGS = {
  math: {
    id: "math",
    biome: "Geometric Island Observatory",
    spawn: { x: 0.5, y: 0.64 },
    secret: {
      id: "comet",
      label: "Comet Ice Cave",
      x: 0.84,
      y: 0.34,
      award: "Comet Spotter",
      actionLabel: "Resonate Prism",
      description:
        "Halley-98's glacial cavern hums with pure eigenvectors. Resonate the ice prism to chart its tail.",
      decodedText: "Resonance locked (λ = 98.4): Halley-98 eigenvector tail charted!",
    },
    slots: [
      { x: 0.2, y: 0.48 },
      { x: 0.35, y: 0.34 },
      { x: 0.64, y: 0.35 },
      { x: 0.24, y: 0.74 },
      { x: 0.76, y: 0.68 },
      { x: 0.5, y: 0.44 },
      { x: 0.14, y: 0.62 },
      { x: 0.84, y: 0.54 },
    ],
    palette: {
      skyTop: "#041a24",
      skyMid: "#0a3b4a",
      skyBot: "#156a78",
      star: "#d8fffb",
      accent: "#5ce0d8",
      accentBright: "#a8fff8",
      gold: "#f2c14e",
      groundDark: "#1b595b",
      groundMid: "#2f8582",
      groundLight: "#5ec4b8",
      pathEdge: "#18474a",
      pathFill: "#b9ebe3",
      suitTrim: "#2ad4cc",
    },
  },
  cs: {
    id: "cs",
    biome: "Amber Circuit City",
    spawn: { x: 0.5, y: 0.66 },
    secret: {
      id: "signal",
      label: "Signal Beacon",
      x: 0.85,
      y: 0.35,
      award: "Signal Decoder",
      actionLabel: "Decode Sector 0x2A",
      description:
        "An ancient relay spire pulses on the eastern copper bus-line. Tune the carrier wave to decode its transmission.",
      decodedText: "Sector 0x2A decoded: 'HELLO WORLD FROM CHRISTOPIA-98.'",
    },
    slots: [
      { x: 0.18, y: 0.48 },
      { x: 0.36, y: 0.35 },
      { x: 0.63, y: 0.36 },
      { x: 0.22, y: 0.75 },
      { x: 0.77, y: 0.7 },
      { x: 0.5, y: 0.45 },
      { x: 0.14, y: 0.64 },
      { x: 0.85, y: 0.56 },
    ],
    palette: {
      skyTop: "#0b0d17",
      skyMid: "#1a1729",
      skyBot: "#342115",
      star: "#ffe2a6",
      accent: "#ff9e1b",
      accentBright: "#ffd166",
      gold: "#38f2c7",
      groundDark: "#121722",
      groundMid: "#1e2536",
      groundLight: "#2e3952",
      pathEdge: "#8f4e0e",
      pathFill: "#e8962c",
      suitTrim: "#ffaa2b",
    },
  },
  social: {
    id: "social",
    biome: "Violet Lunar Garden",
    spawn: { x: 0.5, y: 0.65 },
    secret: {
      id: "signal",
      label: "Lunar Whisper Beacon",
      x: 0.84,
      y: 0.35,
      award: "Signal Decoder",
      actionLabel: "Tune Moonbell",
      description:
        "Among the bioluminescent moonflowers sits a crystalline whisper beacon. Tune its chime to hear the broadcast.",
      decodedText: "Lunar chime decoded: 'HELLO WORLD FROM CHRISTOPIA-98.'",
    },
    slots: [
      { x: 0.21, y: 0.49 },
      { x: 0.36, y: 0.34 },
      { x: 0.64, y: 0.36 },
      { x: 0.24, y: 0.74 },
      { x: 0.76, y: 0.69 },
      { x: 0.5, y: 0.45 },
      { x: 0.15, y: 0.63 },
      { x: 0.84, y: 0.55 },
    ],
    palette: {
      skyTop: "#100820",
      skyMid: "#251342",
      skyBot: "#43236b",
      star: "#f3dcff",
      accent: "#b983ff",
      accentBright: "#e3c4ff",
      gold: "#6ef3d6",
      groundDark: "#241938",
      groundMid: "#392a57",
      groundLight: "#5a4685",
      pathEdge: "#44306b",
      pathFill: "#cbb3f2",
      suitTrim: "#b983ff",
    },
  },
};

export function getPlanetConfig(planetId) {
  if (typeof planetId === "string" && Object.hasOwn(PLANET_CONFIGS, planetId)) {
    return PLANET_CONFIGS[planetId];
  }
  return PLANET_CONFIGS.math;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function seededRand(seed) {
  let s = seed | 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) % 10000) / 10000;
  };
}

/**
 * Compute pixel-space positions for tool landmarks and the hidden secret,
 * clamping to viewport bounds and resolving overlaps on narrow phone screens.
 */
export function resolveExpeditionLandmarks(satellites, config, width, height) {
  const safeW = Math.max(240, width || 360);
  const safeH = Math.max(220, height || 320);
  const narrow = safeW < 520;

  const padX = narrow ? 28 : 92;
  const padTop = narrow ? 28 : 34;
  const padBot = narrow ? 28 : 30;
  const boxW = narrow ? 52 : 154;
  const boxH = narrow ? 52 : 40;
  const spawnX = clamp((config.spawn?.x ?? 0.5) * safeW, padX, safeW - padX);
  const spawnY = clamp((config.spawn?.y ?? 0.65) * safeH, padTop, safeH - padBot);
  const spawnBoxW = narrow ? 54 : 88;
  const spawnBoxH = narrow ? 54 : 46;

  const items = [];
  const list = Array.isArray(satellites) ? satellites : [];
  list.forEach((tool, idx) => {
    if (!tool || typeof tool.id !== "string") return;
    const slot = config.slots[idx % config.slots.length];
    const ring = Math.floor(idx / config.slots.length);
    const offsetX = ring === 0 ? 0 : (idx % 2 === 0 ? -0.05 : 0.05) * ring;
    const offsetY = ring === 0 ? 0 : 0.06 * ring;
    items.push({
      kind: "tool",
      id: tool.id,
      x: clamp((slot.x + offsetX) * safeW, padX, safeW - padX),
      y: clamp((slot.y + offsetY) * safeH, padTop, safeH - padBot),
    });
  });

  items.push({
    kind: "secret",
    id: config.secret.id,
    x: clamp(config.secret.x * safeW, padX, safeW - padX),
    y: clamp(config.secret.y * safeH, padTop, safeH - padBot),
  });

  for (let pass = 0; pass < 24; pass += 1) {
    for (let i = 0; i < items.length; i += 1) {
      const a = items[i];
      const sdx = a.x - spawnX;
      const sdy = a.y - spawnY;
      const sox = spawnBoxW - Math.abs(sdx);
      const soy = spawnBoxH - Math.abs(sdy);
      if (sox > 0 && soy > 0) {
        if (sox < soy) {
          const push = sox * 0.6 * (sdx >= 0 ? 1 : -1);
          a.x = clamp(a.x + push, padX, safeW - padX);
        } else {
          const push = soy * 0.6 * (sdy >= 0 ? 1 : -1);
          a.y = clamp(a.y + push, padTop, safeH - padBot);
        }
      }

      for (let j = i + 1; j < items.length; j += 1) {
        const b = items[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = boxW - Math.abs(dx);
        const oy = boxH - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          if (ox < oy) {
            const push = ox * 0.52 * (dx >= 0 ? 1 : -1);
            a.x = clamp(a.x - push, padX, safeW - padX);
            b.x = clamp(b.x + push, padX, safeW - padX);
          } else {
            const push = oy * 0.52 * (dy >= 0 ? 1 : -1);
            a.y = clamp(a.y - push, padTop, safeH - padBot);
            b.y = clamp(b.y + push, padTop, safeH - padBot);
          }
        }
      }
    }
  }

  return items;
}

function px(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawDitheredSky(ctx, pal) {
  px(ctx, 0, 0, PIXEL_W, 54, pal.skyTop);
  px(ctx, 0, 54, PIXEL_W, 46, pal.skyMid);
  px(ctx, 0, 100, PIXEL_W, 44, pal.skyBot);

  for (let y = 46; y < 62; y += 2) {
    for (let x = (y % 4 === 0 ? 0 : 2); x < PIXEL_W; x += 4) {
      px(ctx, x, y, 2, 2, y < 54 ? pal.skyMid : pal.skyTop);
    }
  }
  for (let y = 92; y < 108; y += 2) {
    for (let x = (y % 4 === 0 ? 0 : 2); x < PIXEL_W; x += 4) {
      px(ctx, x, y, 2, 2, y < 100 ? pal.skyBot : pal.skyMid);
    }
  }
}

function drawPixelLine(ctx, x0, y0, x1, y1, thickness, color) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    px(ctx, x - Math.floor(thickness / 2), y - Math.floor(thickness / 2), thickness, thickness, color);
  }
}

function drawMathBackdrop(ctx, pal) {
  drawDitheredSky(ctx, pal);
  const rand = seededRand(101);

  // Stars & geometric constellations
  for (let i = 0; i < 42; i += 1) {
    const sx = Math.floor(rand() * PIXEL_W);
    const sy = Math.floor(rand() * 78);
    px(ctx, sx, sy, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1, pal.star);
  }
  drawPixelLine(ctx, 32, 22, 68, 16, 1, "#2a7c8a");
  drawPixelLine(ctx, 68, 16, 54, 40, 1, "#2a7c8a");
  drawPixelLine(ctx, 54, 40, 32, 22, 1, "#2a7c8a");

  // Crescent math-moon
  px(ctx, 252, 16, 18, 18, pal.gold);
  px(ctx, 257, 14, 16, 16, pal.skyTop);

  // Turquoise sea
  px(ctx, 0, 108, PIXEL_W, 92, "#0b4f5e");
  px(ctx, 0, 108, PIXEL_W, 6, "#147585");

  // Distant archipelago silhouettes
  px(ctx, 14, 96, 48, 12, "#0e4352");
  px(ctx, 26, 88, 22, 8, "#0e4352");
  px(ctx, 236, 94, 62, 14, "#0e4352");
  px(ctx, 252, 84, 28, 10, "#0e4352");

  // Main stepped geometric island
  px(ctx, 24, 118, 272, 68, pal.groundDark);
  px(ctx, 32, 92, 256, 84, pal.groundMid);
  px(ctx, 46, 76, 228, 90, pal.groundLight);
  // Geometric terrace bevels
  px(ctx, 46, 76, 228, 3, pal.accentBright);
  px(ctx, 32, 92, 14, 3, pal.accent);
  px(ctx, 274, 92, 14, 3, pal.accent);

  // Central Observatory Tower & Brass Dome
  px(ctx, 144, 48, 32, 34, "#b9ebe3");
  px(ctx, 146, 50, 28, 30, "#8ad6ce");
  px(ctx, 142, 44, 36, 6, pal.gold);
  px(ctx, 148, 36, 24, 8, "#f7d472");
  px(ctx, 154, 31, 12, 5, "#ffeaa3");
  // Telescope barrel
  drawPixelLine(ctx, 166, 38, 182, 26, 3, "#e6a82e");
  px(ctx, 156, 64, 8, 16, "#0d4a52");

  // Comet Ice Cave (North-East)
  px(ctx, 252, 56, 40, 26, "#145361");
  px(ctx, 258, 60, 28, 22, "#072530");
  px(ctx, 260, 58, 4, 7, "#b5ffff");
  px(ctx, 270, 58, 3, 9, "#7ff5ff");
  px(ctx, 279, 59, 4, 6, "#b5ffff");
}

function drawCsBackdrop(ctx, pal) {
  drawDitheredSky(ctx, pal);
  const rand = seededRand(202);

  for (let i = 0; i < 36; i += 1) {
    const sx = Math.floor(rand() * PIXEL_W);
    const sy = Math.floor(rand() * 68);
    px(ctx, sx, sy, 1, 2, i % 4 === 0 ? pal.gold : pal.star);
  }

  // Far server-tower skyline
  const towers = [
    [10, 52, 26, 60],
    [40, 38, 22, 74],
    [68, 58, 30, 54],
    [118, 44, 24, 68],
    [152, 34, 28, 78],
    [194, 50, 26, 62],
    [226, 40, 24, 72],
    [272, 48, 34, 64],
  ];
  for (const [tx, ty, tw, th] of towers) {
    px(ctx, tx, ty, tw, th, "#121524");
    px(ctx, tx + 2, ty + 2, tw - 4, 2, "#363b59");
    for (let wy = ty + 8; wy < ty + th - 12; wy += 6) {
      px(ctx, tx + 5, wy, 3, 2, wy % 12 === 0 ? pal.accent : pal.gold);
      if (tw > 24) px(ctx, tx + tw - 8, wy, 3, 2, pal.accentBright);
    }
  }

  // Elevated PCB copper bus-line viaduct
  px(ctx, 0, 86, PIXEL_W, 5, "#422713");
  px(ctx, 0, 87, PIXEL_W, 2, "#c9741c");

  // Silicon PCB ground plateau
  px(ctx, 16, 98, 288, 92, pal.groundDark);
  px(ctx, 24, 82, 272, 96, pal.groundMid);
  px(ctx, 36, 72, 248, 96, pal.groundLight);
  px(ctx, 36, 72, 248, 2, pal.accent);

  // Logic gate plaza center
  px(ctx, 146, 118, 28, 18, "#182030");
  px(ctx, 148, 120, 24, 14, "#24314a");
  px(ctx, 156, 124, 8, 6, pal.gold);

  // Signal Beacon spire (North-East)
  px(ctx, 260, 42, 18, 36, "#2a3142");
  px(ctx, 266, 26, 6, 16, "#7b89a6");
  px(ctx, 263, 22, 12, 5, pal.accent);
  px(ctx, 267, 18, 4, 4, pal.gold);
}

function drawSocialBackdrop(ctx, pal) {
  drawDitheredSky(ctx, pal);
  const rand = seededRand(303);

  // Nebula clouds
  px(ctx, 40, 22, 74, 18, "#331a59");
  px(ctx, 56, 16, 48, 24, "#4b277d");
  px(ctx, 180, 26, 84, 16, "#331a59");

  for (let i = 0; i < 44; i += 1) {
    const sx = Math.floor(rand() * PIXEL_W);
    const sy = Math.floor(rand() * 76);
    px(ctx, sx, sy, i % 8 === 0 ? 2 : 1, i % 8 === 0 ? 2 : 1, pal.star);
  }

  // Rising crescent Christopia-Prime
  px(ctx, 42, 24, 22, 22, "#a5fff0");
  px(ctx, 49, 21, 19, 19, pal.skyTop);

  // Distant lunar crater rim & conservatory domes
  px(ctx, 0, 92, PIXEL_W, 24, "#201438");
  px(ctx, 88, 76, 36, 18, "#4c3975");
  px(ctx, 94, 70, 24, 8, "#7e68b3");

  // Terraced violet lunar garden
  px(ctx, 20, 106, 280, 82, pal.groundDark);
  px(ctx, 30, 88, 260, 90, pal.groundMid);
  px(ctx, 44, 74, 232, 92, pal.groundLight);
  px(ctx, 44, 74, 232, 2, pal.accentBright);

  // Star-pond in garden
  px(ctx, 128, 126, 64, 24, "#223b66");
  px(ctx, 134, 130, 52, 16, "#326494");

  // Bioluminescent moonflowers
  const flowers = [
    [68, 96],
    [102, 146],
    [214, 142],
    [234, 92],
    [158, 86],
  ];
  for (const [fx, fy] of flowers) {
    px(ctx, fx, fy, 2, 6, "#35a88d");
    px(ctx, fx - 2, fy - 3, 6, 4, pal.gold);
    px(ctx, fx, fy - 4, 2, 2, "#ffffff");
  }

  // Lunar Whisper Beacon (North-East)
  px(ctx, 258, 48, 22, 28, "#3e2b63");
  px(ctx, 264, 34, 10, 14, "#8f6ed4");
  px(ctx, 267, 26, 4, 8, pal.gold);
}

function drawPathsToTargets(ctx, pal, spawn, targets) {
  const sx = spawn.x * PIXEL_W;
  const sy = spawn.y * PIXEL_H;
  for (const target of targets) {
    const tx = target.nx * PIXEL_W;
    const ty = target.ny * PIXEL_H;
    const midX = (sx + tx) * 0.5;
    drawPixelLine(ctx, sx, sy, midX, sy, 5, pal.pathEdge);
    drawPixelLine(ctx, midX, sy, midX, ty, 5, pal.pathEdge);
    drawPixelLine(ctx, midX, ty, tx, ty, 5, pal.pathEdge);
    drawPixelLine(ctx, sx, sy, midX, sy, 3, pal.pathFill);
    drawPixelLine(ctx, midX, sy, midX, ty, 3, pal.pathFill);
    drawPixelLine(ctx, midX, ty, tx, ty, 3, pal.pathFill);
    // Pedestal pad
    px(ctx, tx - 6, ty - 4, 12, 8, pal.pathEdge);
    px(ctx, tx - 4, ty - 3, 8, 6, pal.accentBright);
  }
}

function drawPlayerSprite(ctx, x, y, facing, stepPhase, suitTrim) {
  const gx = Math.round(x * PIXEL_W);
  const gy = Math.round(y * PIXEL_H);
  const bob = stepPhase > 0.5 ? -1 : 0;

  // Ground shadow
  px(ctx, gx - 5, gy + 1, 10, 3, "rgba(0, 0, 0, 0.42)");

  // Antenna
  px(ctx, gx, gy - 16 + bob, 1, 3, "#ffffff");
  px(ctx, gx, gy - 17 + bob, 2, 1, suitTrim);

  // Helmet
  px(ctx, gx - 4, gy - 13 + bob, 8, 6, "#eef8ff");
  const visorX = facing === "left" ? gx - 4 : facing === "right" ? gx : gx - 2;
  px(ctx, visorX, gy - 11 + bob, 4, 3, "#0c3554");
  px(ctx, visorX + 1, gy - 11 + bob, 1, 1, "#7ff5ff");

  // Torso & pack
  px(ctx, gx - 4, gy - 7 + bob, 8, 5, "#dcecf7");
  px(ctx, gx - 2, gy - 6 + bob, 4, 2, suitTrim);

  // Legs (2-frame walk cycle)
  const stride = stepPhase > 0.5 ? 1 : 0;
  px(ctx, gx - 3, gy - 2 - stride, 2, 3, "#3c5473");
  px(ctx, gx + 1, gy - 2 - (1 - stride), 2, 3, "#3c5473");
}

function drawSecretMiniCanvas(canvas, config, resonating, reducedMotion, time) {
  if (!canvas || typeof canvas.getContext !== "function") return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const w = 160;
  const h = 64;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;

  const pal = config.palette;
  px(ctx, 0, 0, w, h, pal.skyTop);
  px(ctx, 0, 44, w, 20, pal.groundDark);

  const pulse = reducedMotion ? 1 : 0.65 + 0.35 * Math.sin(time * 4);
  if (config.secret.id === "comet") {
    // Ice cave & streaking comet
    for (let i = 0; i < 18; i += 1) {
      px(ctx, (i * 19 + 7) % w, (i * 11 + 5) % 38, 1, 1, pal.star);
    }
    const cx = resonating ? 104 : 74;
    drawPixelLine(ctx, cx - 36, 26, cx, 16, 2, pal.accent);
    drawPixelLine(ctx, cx - 22, 22, cx, 16, 3, pal.accentBright);
    px(ctx, cx - 2, 13, 6, 6, "#ffffff");
    // Cave crystals
    px(ctx, 22, 30, 8, 16, resonating ? pal.accentBright : pal.accent);
    px(ctx, 34, 24, 10, 22, resonating ? "#ffffff" : pal.accentBright);
    px(ctx, 126, 28, 10, 18, resonating ? pal.gold : pal.accent);
  } else {
    // Signal Beacon dish & oscilloscope wave
    px(ctx, 24, 22, 8, 24, "#546582");
    px(ctx, 18, 16, 20, 8, pal.accent);
    px(ctx, 26, 10, 4, 6, resonating ? pal.gold : "#ffffff");
    const amp = resonating ? 12 * pulse : 5;
    for (let x = 52; x < 148; x += 2) {
      const phase = reducedMotion ? 0 : time * 6;
      const y = Math.round(28 + Math.sin(x * 0.16 - phase) * amp);
      px(ctx, x, y, 2, 2, resonating ? pal.gold : pal.accentBright);
    }
  }
}

function el(doc, tag, props = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key === "dataset") {
      Object.assign(node.dataset, value);
    } else if (key in node) {
      node[key] = value;
    } else {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    if (child !== undefined && child !== null) node.append(child);
  }
  return node;
}

/**
 * Mount an interactive pixel-art planet expedition inside `root`.
 *
 * @param {{
 *   root: HTMLElement,
 *   planet: { id: string, name?: string, satellites?: Array<any> },
 *   reducedMotion?: boolean,
 *   onExit?: () => void,
 *   onSecret?: (secretId: "comet" | "signal") => void,
 * }} options
 * @returns {{ destroy: () => void, setReducedMotion: (reduced: boolean) => void }}
 */
export function createExpedition({
  root,
  planet,
  reducedMotion = false,
  onExit,
  onSecret,
} = {}) {
  if (!root || typeof root.append !== "function" || typeof root.replaceChildren !== "function") {
    throw new TypeError("createExpedition requires a valid root DOM element");
  }
  if (!planet || typeof planet.id !== "string" || !planet.id) {
    throw new TypeError("createExpedition requires a valid planet object");
  }

  const doc = root.ownerDocument || globalThis.document;
  const win = doc?.defaultView || globalThis.window;
  const config = getPlanetConfig(planet.id);
  const planetName = typeof planet.name === "string" && planet.name ? planet.name : config.id;
  const satellites = Array.isArray(planet.satellites)
    ? planet.satellites.filter((t) => t && typeof t.id === "string" && typeof t.href === "string")
    : [];

  let isReducedMotion = Boolean(reducedMotion);
  let destroyed = false;
  let rafId = null;
  let resizeObserver = null;
  let lastFrameMs = 0;
  let elapsed = 0;
  let arrivalProgress = isReducedMotion ? 1 : 0;

  let playerX = config.spawn.x;
  let playerY = config.spawn.y;
  let facing = "down";
  let walkStep = 0;
  let walkTarget = null;
  const pressedKeys = new Set();

  let secretDiscovered = false;
  let secretActivated = false;
  let secretOpen = false;
  let nearbyTarget = null;

  let viewW = 640;
  let viewH = 400;
  let resolvedItems = [];

  // Build DOM
  const sceneEl = el(doc, "section", {
    className: "expedition-scene",
    ariaLabel: `${planetName} Expedition`,
    dataset: {
      planet: config.id,
      reducedMotion: isReducedMotion ? "true" : "false",
    },
  });

  const statusPill = el(doc, "span", {
    className: "expedition-status-pill",
    ariaLive: "polite",
    textContent: "Exploring surface",
  });

  const exitBtn = el(doc, "button", {
    type: "button",
    className: "expedition-exit-btn",
    textContent: "← Back to Orbit",
    ariaLabel: "Return to solar system orbit",
    dataset: { expeditionExit: "" },
  });

  const headerEl = el(
    doc,
    "header",
    { className: "expedition-header" },
    el(
      doc,
      "div",
      { className: "expedition-title-group" },
      el(doc, "span", { className: "expedition-planet-badge", textContent: planetName }),
      el(doc, "span", { className: "expedition-biome-name", textContent: config.biome }),
    ),
    el(doc, "div", { className: "expedition-header-actions" }, statusPill, exitBtn),
  );

  const canvas = el(doc, "canvas", {
    className: "expedition-canvas",
    tabIndex: 0,
    ariaLabel: `${planetName} terrain map. Use arrow keys or WASD to move, or tap to walk.`,
  });

  const landmarkEls = satellites.map((tool, idx) => {
    const fullName = tool.name || tool.id;
    const anchor = el(
      doc,
      "a",
      {
        className: "expedition-landmark",
        href: tool.href,
        ariaLabel: fullName,
        title: tool.summary ? `${fullName} — ${tool.summary}` : fullName,
        dataset: { universeTool: tool.id },
      },
      el(doc, "span", {
        className: "expedition-landmark-glyph",
        ariaHidden: "true",
        textContent: String(idx + 1),
      }),
      el(doc, "span", { className: "expedition-landmark-label", textContent: fullName }),
    );
    return { tool, el: anchor };
  });

  const secretBtn = el(
    doc,
    "button",
    {
      type: "button",
      className: "expedition-secret-btn",
      ariaLabel: `Investigate hidden destination: ${config.secret.label}`,
      title: config.secret.label,
      dataset: { expeditionSecret: config.secret.id },
    },
    el(doc, "span", { className: "expedition-secret-glyph", ariaHidden: "true", textContent: "✦" }),
    el(doc, "span", { className: "expedition-secret-label", textContent: config.secret.label }),
  );

  const overlayEl = el(
    doc,
    "div",
    { className: "expedition-overlay" },
    ...landmarkEls.map((item) => item.el),
    secretBtn,
  );

  // Interactive Secret Scene modal inside viewport
  const secretCanvas = el(doc, "canvas", {
    className: "expedition-secret-canvas",
    ariaHidden: "true",
  });
  const secretDesc = el(doc, "p", {
    className: "expedition-secret-desc",
    textContent: config.secret.description,
  });
  const secretRewardEl = el(doc, "div", {
    className: "expedition-secret-reward",
    textContent: `Reward Unlocked: ${config.secret.award}`,
  });
  const secretActionBtn = el(doc, "button", {
    type: "button",
    className: "expedition-secret-action-btn",
    textContent: config.secret.actionLabel,
    dataset: { expeditionSecretAction: config.secret.id },
  });
  const secretCloseBtn = el(doc, "button", {
    type: "button",
    className: "expedition-secret-close-btn",
    textContent: "×",
    ariaLabel: `Close ${config.secret.label}`,
  });

  const secretSceneEl = el(
    doc,
    "div",
    {
      className: "expedition-secret-scene",
      role: "dialog",
      ariaLabel: config.secret.label,
      hidden: true,
    },
    el(
      doc,
      "div",
      { className: "expedition-secret-titlebar" },
      el(doc, "span", { textContent: `✦ ${config.secret.label}` }),
      secretCloseBtn,
    ),
    el(
      doc,
      "div",
      { className: "expedition-secret-body" },
      secretCanvas,
      secretDesc,
      secretRewardEl,
      el(doc, "div", { className: "expedition-secret-controls" }, secretActionBtn),
    ),
  );

  const viewportEl = el(
    doc,
    "div",
    { className: "expedition-viewport" },
    canvas,
    overlayEl,
    secretSceneEl,
  );

  const dirButtons = [
    { dir: "up", label: "↑", title: "Move up" },
    { dir: "left", label: "←", title: "Move left" },
    { dir: "down", label: "↓", title: "Move down" },
    { dir: "right", label: "→", title: "Move right" },
  ].map(({ dir, label, title }) =>
    el(doc, "button", {
      type: "button",
      className: "expedition-ctrl-btn",
      textContent: label,
      ariaLabel: title,
      title,
      dataset: { expeditionDir: dir },
    }),
  );

  const controlsEl = el(
    doc,
    "footer",
    { className: "expedition-controls" },
    el(doc, "div", { className: "expedition-dpad", role: "group", ariaLabel: "Movement controls" }, ...dirButtons),
    el(doc, "p", {
      className: "expedition-hint",
      textContent: "Use Arrows / WASD or tap terrain to walk. Click any landmark to launch.",
    }),
  );

  sceneEl.append(headerEl, viewportEl, controlsEl);
  root.replaceChildren(sceneEl);

  // Offscreen static backdrop cache
  let backdropCanvas = null;
  let backdropKey = "";

  function ensureBackdrop() {
    const key = `${config.id}:${resolvedItems.length}:${Math.round(viewW)}x${Math.round(viewH)}`;
    if (backdropCanvas && backdropKey === key) return backdropCanvas;
    if (typeof doc.createElement !== "function") return null;

    const off = doc.createElement("canvas");
    off.width = PIXEL_W;
    off.height = PIXEL_H;
    const octx = off.getContext?.("2d");
    if (!octx) return null;

    if (config.id === "cs") {
      drawCsBackdrop(octx, config.palette);
    } else if (config.id === "social") {
      drawSocialBackdrop(octx, config.palette);
    } else {
      drawMathBackdrop(octx, config.palette);
    }

    const targets = resolvedItems.map((item) => ({
      nx: item.x / Math.max(1, viewW),
      ny: item.y / Math.max(1, viewH),
    }));
    drawPathsToTargets(octx, config.palette, config.spawn, targets);

    backdropCanvas = off;
    backdropKey = key;
    return off;
  }

  function layoutLandmarks() {
    const rect = viewportEl.getBoundingClientRect?.();
    const w = rect && rect.width > 0 ? rect.width : root.clientWidth || 640;
    const h = rect && rect.height > 0 ? rect.height : root.clientHeight || 400;
    viewW = w;
    viewH = h;
    sceneEl.dataset.compact = w < 520 ? "true" : "false";

    if (canvas.width !== PIXEL_W) canvas.width = PIXEL_W;
    if (canvas.height !== PIXEL_H) canvas.height = PIXEL_H;

    resolvedItems = resolveExpeditionLandmarks(satellites, config, w, h);
    const byKey = new Map(resolvedItems.map((it) => [`${it.kind}:${it.id}`, it]));

    for (const item of landmarkEls) {
      const pos = byKey.get(`tool:${item.tool.id}`);
      if (!pos) continue;
      item.el.style.left = `${Math.round(pos.x)}px`;
      item.el.style.top = `${Math.round(pos.y)}px`;
    }

    const secretPos = byKey.get(`secret:${config.secret.id}`);
    if (secretPos) {
      secretBtn.style.left = `${Math.round(secretPos.x)}px`;
      secretBtn.style.top = `${Math.round(secretPos.y)}px`;
    }
  }

  function updateProximity() {
    const pxX = playerX * viewW;
    const pxY = playerY * viewH;
    let closest = null;
    let bestDist = 56;

    for (const item of resolvedItems) {
      const dist = Math.hypot(item.x - pxX, item.y - pxY);
      if (dist < bestDist) {
        bestDist = dist;
        closest = item;
      }
    }

    nearbyTarget = closest;
    for (const item of landmarkEls) {
      const isNear = closest?.kind === "tool" && closest.id === item.tool.id;
      item.el.classList?.toggle?.("is-nearby", isNear);
    }
    const nearSecret = closest?.kind === "secret";
    secretBtn.classList?.toggle?.("is-nearby", nearSecret);

    if (closest) {
      if (closest.kind === "secret") {
        statusPill.textContent = `Near: ${config.secret.label}`;
      } else {
        const tool = satellites.find((t) => t.id === closest.id);
        statusPill.textContent = `Near: ${tool?.name || closest.id}`;
      }
    } else {
      statusPill.textContent = secretDiscovered ? `${config.secret.award} ★` : "Exploring surface";
    }
  }

  function render() {
    if (destroyed) return;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;

    if ("imageSmoothingEnabled" in ctx) {
      ctx.imageSmoothingEnabled = false;
    }

    const backdrop = ensureBackdrop();
    if (backdrop) {
      ctx.drawImage?.(backdrop, 0, 0, PIXEL_W, PIXEL_H);
    } else {
      px(ctx, 0, 0, PIXEL_W, PIXEL_H, config.palette.skyTop);
    }

    // Animated ambient layer (static phase when reducedMotion)
    const t = isReducedMotion ? 0 : elapsed;
    const pal = config.palette;

    if (config.id === "math") {
      // Shimmering water & observatory beacon
      for (let i = 0; i < 10; i += 1) {
        const wx = (i * 31 + Math.floor(t * 14)) % PIXEL_W;
        const wy = 112 + (i % 4) * 18;
        px(ctx, wx, wy, 6, 1, pal.accentBright);
      }
    } else if (config.id === "cs") {
      // Data packets gliding along elevated copper bus-line
      for (let i = 0; i < 5; i += 1) {
        const dx = (i * 64 + Math.floor(t * 48)) % PIXEL_W;
        px(ctx, dx, 87, 6, 2, pal.gold);
      }
    } else {
      // Floating lunar spores & pond shimmer
      for (let i = 0; i < 8; i += 1) {
        const sx = (i * 39 + Math.floor(t * 9)) % PIXEL_W;
        const sy = 56 + ((i * 17 + Math.floor(Math.sin(t + i) * 4)) % 68);
        px(ctx, sx, sy, 2, 2, pal.gold);
      }
    }

    // Secret sparkle beacon
    const secretItem = resolvedItems.find((it) => it.kind === "secret");
    if (secretItem) {
      const sx = (secretItem.x / Math.max(1, viewW)) * PIXEL_W;
      const sy = (secretItem.y / Math.max(1, viewH)) * PIXEL_H;
      const twinkle = isReducedMotion || Math.sin(t * 5) > 0;
      if (twinkle) {
        px(ctx, sx - 1, sy - 9, 2, 2, "#ffffff");
        px(ctx, sx - 3, sy - 7, 6, 1, pal.gold);
      }
    }

    // Walk target reticle
    if (walkTarget) {
      const tx = walkTarget.x * PIXEL_W;
      const ty = walkTarget.y * PIXEL_H;
      px(ctx, tx - 3, ty - 1, 6, 2, pal.accentBright);
      px(ctx, tx - 1, ty - 3, 2, 6, pal.accentBright);
    }

    // Player sprite
    drawPlayerSprite(ctx, playerX, playerY, facing, walkStep, pal.suitTrim);

    // Arrival travel transition (pixel warp curtain)
    if (arrivalProgress < 1 && !isReducedMotion) {
      const openH = Math.round(PIXEL_H * arrivalProgress * 0.5);
      px(ctx, 0, 0, PIXEL_W, Math.max(0, PIXEL_H * 0.5 - openH), "#02060c");
      px(ctx, 0, PIXEL_H * 0.5 + openH, PIXEL_W, Math.max(0, PIXEL_H * 0.5 - openH), "#02060c");
    }

    if (secretOpen) {
      drawSecretMiniCanvas(secretCanvas, config, secretActivated, isReducedMotion, t);
    }
  }

  function stepSimulation(dt) {
    if (arrivalProgress < 1) {
      arrivalProgress = isReducedMotion ? 1 : Math.min(1, arrivalProgress + dt * 1.9);
    }

    let vx = 0;
    let vy = 0;
    if (pressedKeys.has("ArrowLeft") || pressedKeys.has("KeyA")) vx -= 1;
    if (pressedKeys.has("ArrowRight") || pressedKeys.has("KeyD")) vx += 1;
    if (pressedKeys.has("ArrowUp") || pressedKeys.has("KeyW")) vy -= 1;
    if (pressedKeys.has("ArrowDown") || pressedKeys.has("KeyS")) vy += 1;

    if (vx !== 0 || vy !== 0) {
      walkTarget = null;
      const len = Math.hypot(vx, vy);
      const speed = 0.28;
      playerX = clamp(playerX + (vx / len) * speed * dt, 0.06, 0.94);
      playerY = clamp(playerY + (vy / len) * speed * dt, 0.28, 0.88);
      facing = Math.abs(vx) >= Math.abs(vy) ? (vx < 0 ? "left" : "right") : vy < 0 ? "up" : "down";
      walkStep = (walkStep + dt * 6) % 1;
      updateProximity();
    } else if (walkTarget) {
      const dx = walkTarget.x - playerX;
      const dy = walkTarget.y - playerY;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.015 || isReducedMotion) {
        playerX = walkTarget.x;
        playerY = walkTarget.y;
        walkTarget = null;
        walkStep = 0;
      } else {
        const step = Math.min(dist, 0.34 * dt);
        playerX = clamp(playerX + (dx / dist) * step, 0.06, 0.94);
        playerY = clamp(playerY + (dy / dist) * step, 0.28, 0.88);
        facing = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down";
        walkStep = (walkStep + dt * 6) % 1;
      }
      updateProximity();
    }
  }

  function tick(now) {
    if (destroyed || isReducedMotion) {
      rafId = null;
      return;
    }
    const dt = lastFrameMs ? Math.min(0.05, (now - lastFrameMs) / 1000) : 0.016;
    lastFrameMs = now;
    elapsed += dt;
    stepSimulation(dt);
    render();
    rafId = win?.requestAnimationFrame?.(tick) ?? null;
  }

  function startLoop() {
    if (destroyed || isReducedMotion || rafId !== null) return;
    if (typeof win?.requestAnimationFrame === "function") {
      lastFrameMs = 0;
      rafId = win.requestAnimationFrame(tick);
    }
  }

  function stopLoop() {
    if (rafId !== null && typeof win?.cancelAnimationFrame === "function") {
      win.cancelAnimationFrame(rafId);
    }
    rafId = null;
  }

  function openSecretScene() {
    secretOpen = true;
    secretSceneEl.hidden = false;
    if (!secretDiscovered) {
      secretDiscovered = true;
      secretBtn.classList?.add?.("is-discovered");
      onSecret?.(config.secret.id);
    }
    updateProximity();
    render();
  }

  function closeSecretScene() {
    secretOpen = false;
    secretSceneEl.hidden = true;
    render();
  }

  function nudgePlayer(dir) {
    const delta = 0.06;
    if (dir === "left") {
      playerX = clamp(playerX - delta, 0.06, 0.94);
      facing = "left";
    } else if (dir === "right") {
      playerX = clamp(playerX + delta, 0.06, 0.94);
      facing = "right";
    } else if (dir === "up") {
      playerY = clamp(playerY - delta, 0.28, 0.88);
      facing = "up";
    } else if (dir === "down") {
      playerY = clamp(playerY + delta, 0.28, 0.88);
      facing = "down";
    }
    walkStep = (walkStep + 0.5) % 1;
    updateProximity();
    render();
  }

  // Event handlers
  const handleExitClick = () => {
    onExit?.();
  };

  const handleSecretClick = () => {
    openSecretScene();
  };

  const handleSecretAction = () => {
    secretActivated = true;
    secretDesc.textContent = config.secret.decodedText;
    secretActionBtn.textContent = "✓ Signal Verified";
    render();
  };

  const handleSecretClose = () => {
    closeSecretScene();
    secretBtn.focus?.();
  };

  const handleCanvasPointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    const rect = canvas.getBoundingClientRect?.();
    const w = rect && rect.width > 0 ? rect.width : viewW;
    const h = rect && rect.height > 0 ? rect.height : viewH;
    const offsetX = rect ? event.clientX - rect.left : event.offsetX ?? w * 0.5;
    const offsetY = rect ? event.clientY - rect.top : event.offsetY ?? h * 0.5;
    const nx = clamp(offsetX / Math.max(1, w), 0.06, 0.94);
    const ny = clamp(offsetY / Math.max(1, h), 0.28, 0.88);

    if (isReducedMotion) {
      playerX = nx;
      playerY = ny;
      walkTarget = null;
      updateProximity();
      render();
    } else {
      walkTarget = { x: nx, y: ny };
    }
  };

  const handleKeyDown = (event) => {
    if (destroyed) return;
    const code = event.code || event.key;
    if (code === "Escape" && secretOpen) {
      event.preventDefault();
      closeSecretScene();
      secretBtn.focus?.();
      return;
    }

    const moveMap = {
      ArrowUp: "up",
      KeyW: "up",
      w: "up",
      ArrowDown: "down",
      KeyS: "down",
      s: "down",
      ArrowLeft: "left",
      KeyA: "left",
      a: "left",
      ArrowRight: "right",
      KeyD: "right",
      d: "right",
    };

    if (Object.hasOwn(moveMap, code)) {
      event.preventDefault();
      pressedKeys.add(code);
      if (isReducedMotion) {
        nudgePlayer(moveMap[code]);
      }
      return;
    }

    if ((code === "Enter" || code === "Space" || code === " ") && event.target === canvas) {
      if (nearbyTarget?.kind === "secret") {
        event.preventDefault();
        openSecretScene();
      } else if (nearbyTarget?.kind === "tool") {
        const match = landmarkEls.find((it) => it.tool.id === nearbyTarget.id);
        match?.el.click?.();
      }
    }
  };

  const handleKeyUp = (event) => {
    pressedKeys.delete(event.code || event.key);
  };

  const handleDpadClick = (event) => {
    const dir = event.currentTarget?.dataset?.expeditionDir;
    if (dir) nudgePlayer(dir);
  };

  const handleResize = () => {
    if (destroyed) return;
    layoutLandmarks();
    updateProximity();
    render();
  };

  exitBtn.addEventListener("click", handleExitClick);
  secretBtn.addEventListener("click", handleSecretClick);
  secretActionBtn.addEventListener("click", handleSecretAction);
  secretCloseBtn.addEventListener("click", handleSecretClose);
  canvas.addEventListener("pointerdown", handleCanvasPointerDown);
  sceneEl.addEventListener("keydown", handleKeyDown);
  sceneEl.addEventListener("keyup", handleKeyUp);
  for (const btn of dirButtons) {
    btn.addEventListener("click", handleDpadClick);
  }
  win?.addEventListener?.("resize", handleResize);

  if (typeof win?.ResizeObserver === "function") {
    resizeObserver = new win.ResizeObserver(handleResize);
    resizeObserver.observe(viewportEl);
  }

  layoutLandmarks();
  updateProximity();
  render();
  startLoop();

  return {
    setReducedMotion(nextReduced) {
      if (destroyed) return;
      isReducedMotion = Boolean(nextReduced);
      sceneEl.dataset.reducedMotion = isReducedMotion ? "true" : "false";
      if (isReducedMotion) {
        arrivalProgress = 1;
        stopLoop();
      } else {
        startLoop();
      }
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      resizeObserver?.disconnect?.();
      resizeObserver = null;
      exitBtn.removeEventListener("click", handleExitClick);
      secretBtn.removeEventListener("click", handleSecretClick);
      secretActionBtn.removeEventListener("click", handleSecretAction);
      secretCloseBtn.removeEventListener("click", handleSecretClose);
      canvas.removeEventListener("pointerdown", handleCanvasPointerDown);
      sceneEl.removeEventListener("keydown", handleKeyDown);
      sceneEl.removeEventListener("keyup", handleKeyUp);
      for (const btn of dirButtons) {
        btn.removeEventListener("click", handleDpadClick);
      }
      win?.removeEventListener?.("resize", handleResize);
      pressedKeys.clear();
      root.replaceChildren();
    },
  };
}
