import { createSolarRenderer } from "./universe-renderer.js";

const DEFAULT_YAW = 0.2;
const DEFAULT_PITCH = 0.3;
const MIN_PITCH = -1.05;
const MAX_PITCH = 1.05;
const MIN_ZOOM = 0.65;
const MAX_ZOOM = 2.8;
const FOV_DISTANCE = 3.4;

const PLANET_LAYOUT = {
  math: { x: -0.56, y: -0.22, z: 0.16, r: 0.095 },
  cs: { x: 0.05, y: 0.15, z: -0.1, r: 0.11 },
  social: { x: 0.56, y: -0.15, z: 0.06, r: 0.09 },
};

const FALLBACK_POSITIONS = [
  { x: -0.54, y: -0.2, z: 0.14, r: 0.095 },
  { x: 0.05, y: 0.15, z: -0.1, r: 0.105 },
  { x: 0.55, y: -0.14, z: 0.06, r: 0.09 },
];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function rotatePoint3D(px, py, pz, yaw, pitch) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = px * cy + pz * sy;
  const z1 = -px * sy + pz * cy;

  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = py * cp - z1 * sp;
  const z2 = py * sp + z1 * cp;

  return { x: x1, y: y2, z: z2 };
}

function buildOrbitBasis(radius, inclination, nodeAngle) {
  const ci = Math.cos(inclination);
  const si = Math.sin(inclination);
  const cn = Math.cos(nodeAngle);
  const sn = Math.sin(nodeAngle);

  // Local circle in XZ plane: u = (R, 0, 0), v = (0, 0, R)
  // Rotate around X by inclination, then around Y by nodeAngle.
  const ux = radius * cn;
  const uy = 0;
  const uz = -radius * sn;

  const vx0 = 0;
  const vy0 = -radius * si;
  const vz0 = radius * ci;

  const vx = vx0 * cn + vz0 * sn;
  const vy = vy0;
  const vz = -vx0 * sn + vz0 * cn;

  return {
    u: { x: ux, y: uy, z: uz },
    v: { x: vx, y: vy, z: vz },
  };
}

/**
 * Project a 3D orbit circle centered at `centerScreen` with world basis vectors
 * `u` and `v` into a 2D ellipse `{ x, y, rx, ry, angle }` (angle clockwise in radians).
 */
export function projectOrbitEllipse(centerScreen, u, v, yaw, pitch, scaleFactor) {
  const uCam = rotatePoint3D(u.x, u.y, u.z, yaw, pitch);
  const vCam = rotatePoint3D(v.x, v.y, v.z, yaw, pitch);

  const u2x = uCam.x * scaleFactor;
  const u2y = uCam.y * scaleFactor;
  const v2x = vCam.x * scaleFactor;
  const v2y = vCam.y * scaleFactor;

  const A = u2x * u2x + v2x * v2x;
  const B = u2x * u2y + v2x * v2y;
  const C = u2y * u2y + v2y * v2y;

  const mid = 0.5 * (A + C);
  const diff = 0.5 * (A - C);
  const rad = Math.hypot(diff, B);

  return {
    x: centerScreen.x,
    y: centerScreen.y,
    rx: Math.sqrt(Math.max(0, mid + rad)),
    ry: Math.sqrt(Math.max(0, mid - rad)),
    angle: 0.5 * Math.atan2(2 * B, A - C),
  };
}

function getPlanetWorldBase(planet, index) {
  if (planet && Object.hasOwn(PLANET_LAYOUT, planet.id)) {
    return PLANET_LAYOUT[planet.id];
  }
  return FALLBACK_POSITIONS[index % FALLBACK_POSITIONS.length];
}

/**
 * Resolve 2D label/anchor positions in focus mode so satellite hit targets
 * stay inside the viewport and do not occlude each other or the central planet.
 */
export function resolveFocusAnchorPositions(
  satellites,
  centerPlanet,
  width,
  height,
  otherPlanets = [],
) {
  const narrow = width < 520;
  const padX = narrow ? 72 : 96;
  const padTop = narrow ? 28 : 30;
  const padBottom = narrow ? 32 : 74;
  const minX = Math.min(width * 0.5, padX);
  const maxX = Math.max(width * 0.5, width - padX);
  const minY = Math.min(height * 0.5, padTop);
  const maxY = Math.max(height * 0.5, height - padBottom);

  const boxW = narrow ? 138 : 162;
  const boxH = narrow ? 44 : 40;
  const minDistX = boxW + 6;
  const minDistY = boxH + 6;

  const planetR = centerPlanet ? centerPlanet.r : 48;
  const gap = narrow ? 10 : 14;
  const clearRx = planetR + boxW * 0.5 + gap;
  const clearRyTop = planetR + boxH * 0.5 + gap;
  const clearRyBottom = planetR + 28 + boxH * 0.5 + gap;

  const items = satellites.map((sat) => ({
    id: sat.id,
    x: clamp(sat.x, minX, maxX),
    y: clamp(sat.y, minY, maxY),
  }));

  for (let iter = 0; iter < 12; iter += 1) {
    // Repel overlapping satellite anchors
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = minDistX - Math.abs(dx);
        const overlapY = minDistY - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          if (overlapY <= overlapX) {
            const push = overlapY * 0.52 * (dy >= 0 ? 1 : -1);
            a.y = clamp(a.y - push, minY, maxY);
            b.y = clamp(b.y + push, minY, maxY);
          } else {
            const push = overlapX * 0.52 * (dx >= 0 ? 1 : -1);
            a.x = clamp(a.x - push, minX, maxX);
            b.x = clamp(b.x + push, minX, maxX);
          }
        }
      }
    }

    // Push away from central planet body and its anchored badge
    if (centerPlanet) {
      for (const item of items) {
        const dx = item.x - centerPlanet.x;
        const dy = item.y - centerPlanet.y;
        const ry = dy >= 0 ? clearRyBottom : clearRyTop;
        const nx = dx / clearRx;
        const ny = dy / ry;
        const norm = Math.hypot(nx, ny);
        if (norm < 1) {
          if (norm > 0.001) {
            item.x = clamp(centerPlanet.x + (nx / norm) * clearRx, minX, maxX);
            item.y = clamp(centerPlanet.y + (ny / norm) * ry, minY, maxY);
          } else {
            item.x = clamp(centerPlanet.x, minX, maxX);
            item.y = clamp(centerPlanet.y - clearRyTop, minY, maxY);
          }
        }
      }
    }

    // Keep satellite anchors from blocking visible background planet hit targets
    for (const other of otherPlanets) {
      if (!other || !Number.isFinite(other.x) || !Number.isFinite(other.y)) continue;
      const otherR = Math.max(22, other.r || 22);
      const oRx = otherR + boxW * 0.45;
      const oRyTop = otherR + boxH * 0.48;
      const oRyBottom = otherR + 22 + boxH * 0.48;
      for (const item of items) {
        const dx = item.x - other.x;
        const dy = item.y - other.y;
        const ry = dy >= 0 ? oRyBottom : oRyTop;
        const nx = dx / oRx;
        const ny = dy / ry;
        const norm = Math.hypot(nx, ny);
        if (norm < 1) {
          if (norm > 0.001) {
            item.x = clamp(other.x + (nx / norm) * oRx, minX, maxX);
            item.y = clamp(other.y + (ny / norm) * ry, minY, maxY);
          } else {
            item.x = clamp(other.x, minX, maxX);
            item.y = clamp(other.y - oRyTop, minY, maxY);
          }
        }
      }
    }
  }

  return new Map(items.map((item) => [item.id, { x: item.x, y: item.y }]));
}

/**
 * Compute projected 2D frame data for the solar renderer and DOM hit-targets.
 */
export function computeUniverseFrame({
  width,
  height,
  dpr,
  time,
  planets,
  selectedId,
  focusBlend,
  cameraTarget,
  yaw,
  pitch,
  zoom,
}) {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const minDim = Math.min(safeW, safeH);
  const narrow = safeW < 520;

  // Base scale adapts cleanly from 360px phone to desktop dialog
  const baseScale = minDim * (narrow ? 0.52 : 0.62) * zoom;
  const spreadX = safeW / Math.max(1, minDim * 1.15);
  const spreadY = safeH / Math.max(1, minDim * 1.05);

  const centerX = safeW * 0.5;
  const centerY = safeH * 0.47;

  const projectedPlanets = [];
  const projectedSatellites = [];
  const projectedOrbits = [];

  planets.forEach((planet, pIdx) => {
    const base = getPlanetWorldBase(planet, pIdx);
    const wx = base.x * spreadX - cameraTarget.x;
    const wy = base.y * spreadY - cameraTarget.y;
    const wz = base.z - cameraTarget.z;

    const camP = rotatePoint3D(wx, wy, wz, yaw, pitch);
    const perspP = FOV_DISTANCE / Math.max(0.75, FOV_DISTANCE - camP.z);
    const pScale = baseScale * perspP;

    const sx = centerX + camP.x * pScale;
    const sy = centerY + camP.y * pScale;
    const isSelected = planet.id === selectedId;
    const focusScale = isSelected
      ? lerp(1, narrow ? 1.38 : 1.72, focusBlend)
      : lerp(1, 0.82, focusBlend);
    const maxRadius = Math.max(narrow ? 92 : 148, minDim * (narrow ? 0.22 : 0.27));
    const sr = clamp(base.r * minDim * 0.88 * zoom * perspP * focusScale, 18, maxRadius);
    projectedPlanets.push({
      id: planet.id,
      x: sx,
      y: sy,
      r: sr,
      z: camP.z,
    });

    const sats = Array.isArray(planet.satellites) ? planet.satellites : [];
    const satCount = sats.length;
    if (satCount === 0) return;

    // Group satellites into 1 or 2 clean orbital rings
    const ringCount = satCount > 4 ? 2 : 1;
    const minFocusOrbit = (sr * (narrow ? 1.55 : 1.78)) / Math.max(1, pScale);
    const maxFocusFit = Math.max(
      minFocusOrbit,
      (Math.min(safeW - (narrow ? 96 : 168), safeH - (narrow ? 80 : 136)) * 0.47) / Math.max(1, pScale),
    );
    const focusOrbitFit = clamp(maxFocusFit, 0.28, 0.86);

    const ringRadii = [];
    for (let rIdx = 0; rIdx < ringCount; rIdx += 1) {
      const overviewR = base.r * (1.85 + rIdx * 0.65);
      const focusR =
        ringCount === 1
          ? focusOrbitFit
          : Math.max(minFocusOrbit * (1 + rIdx * 0.24), focusOrbitFit * (rIdx === 0 ? 0.8 : 1.08));
      const orbitR = isSelected ? lerp(overviewR, focusR, focusBlend) : overviewR;
      const inclination = isSelected
        ? lerp(0.32 + rIdx * 0.16, 0.4 + rIdx * 0.14, focusBlend)
        : 0.34 + pIdx * 0.14 + rIdx * 0.18;
      const nodeAngle = pIdx * 0.9 + rIdx * 1.1;
      const basis = buildOrbitBasis(orbitR, inclination, nodeAngle);
      ringRadii.push({ basis, inclination, nodeAngle, orbitR });

      if (!selectedId || isSelected) {
        projectedOrbits.push(
          projectOrbitEllipse({ x: sx, y: sy }, basis.u, basis.v, yaw, pitch, pScale),
        );
      }
    }

    sats.forEach((sat, sIdx) => {
      const ringIdx = sIdx % ringCount;
      const ring = ringRadii[ringIdx];
      const indexInRing = Math.floor(sIdx / ringCount);
      const countInRing = Math.ceil((satCount - ringIdx) / ringCount);

      const phaseOffset = (2 * Math.PI * indexInRing) / Math.max(1, countInRing) + ringIdx * 0.55;
      const angularSpeed = (0.34 - ringIdx * 0.08) * (pIdx % 2 === 0 ? 1 : -1);
      const theta = phaseOffset + time * angularSpeed;

      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const localX = ring.basis.u.x * cosT + ring.basis.v.x * sinT;
      const localY = ring.basis.u.y * cosT + ring.basis.v.y * sinT;
      const localZ = ring.basis.u.z * cosT + ring.basis.v.z * sinT;

      const camS = rotatePoint3D(wx + localX, wy + localY, wz + localZ, yaw, pitch);
      const perspS = FOV_DISTANCE / Math.max(0.75, FOV_DISTANCE - camS.z);
      const sScale = baseScale * perspS;

      const satX = centerX + camS.x * sScale;
      const satY = centerY + camS.y * sScale;
      const satR = isSelected
        ? lerp(7, narrow ? 10 : 13, focusBlend)
        : clamp(minDim * 0.013 * perspS, 4.5, 9.5);

      projectedSatellites.push({
        id: sat.id,
        category: planet.id,
        x: satX,
        y: satY,
        r: satR,
        z: camS.z,
      });
    });
  });

  // Secrets: comet & signal in outer deep-space orbits
  const cometAngle = 0.55 + time * 0.16;
  const cometWorld = {
    x: 0.72 * Math.cos(cometAngle) - cameraTarget.x * 0.35,
    y: -0.46 + 0.18 * Math.sin(cometAngle * 2) - cameraTarget.y * 0.35,
    z: 0.32 * Math.sin(cometAngle) - cameraTarget.z * 0.35,
  };
  const camComet = rotatePoint3D(cometWorld.x, cometWorld.y, cometWorld.z, yaw, pitch);
  const perspComet = FOV_DISTANCE / Math.max(0.75, FOV_DISTANCE - camComet.z);

  const signalAngle = 2.35 - time * 0.11;
  const signalWorld = {
    x: -0.74 * Math.cos(signalAngle * 0.7) - cameraTarget.x * 0.35,
    y: 0.42 + 0.12 * Math.sin(signalAngle) - cameraTarget.y * 0.35,
    z: -0.22 + 0.25 * Math.cos(signalAngle) - cameraTarget.z * 0.35,
  };
  const camSignal = rotatePoint3D(signalWorld.x, signalWorld.y, signalWorld.z, yaw, pitch);
  const perspSignal = FOV_DISTANCE / Math.max(0.75, FOV_DISTANCE - camSignal.z);

  const secretMargin = 36;
  const secretBottomMargin = narrow ? secretMargin : 76;
  const secrets = [
    {
      id: "comet",
      x: clamp(centerX + camComet.x * baseScale * perspComet, secretMargin, safeW - secretMargin),
      y: clamp(centerY + camComet.y * baseScale * perspComet, secretMargin, safeH - secretBottomMargin),
      r: clamp(minDim * 0.026, 11, 18),
      z: camComet.z,
    },
    {
      id: "signal",
      x: clamp(centerX + camSignal.x * baseScale * perspSignal, secretMargin, safeW - secretMargin),
      y: clamp(centerY + camSignal.y * baseScale * perspSignal, secretMargin, safeH - secretBottomMargin),
      r: clamp(minDim * 0.024, 10, 17),
      z: camSignal.z,
    },
  ];

  return {
    width: safeW,
    height: safeH,
    dpr,
    time,
    planets: projectedPlanets,
    satellites: projectedSatellites,
    orbits: projectedOrbits,
    secrets,
  };
}

function createControlButton({ id, text, label, pressed }) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "universe-ctrl-btn";
  if (id) btn.id = id;
  btn.textContent = text;
  btn.setAttribute("aria-label", label);
  btn.title = label;
  if (typeof pressed === "boolean") {
    btn.setAttribute("aria-pressed", String(pressed));
  }
  return btn;
}

export function createUniverseScene({
  root,
  planets = [],
  reducedMotion = false,
  onSelect,
  onSecret,
  onFailure,
} = {}) {
  if (!root || typeof root.appendChild !== "function") {
    throw new TypeError("createUniverseScene requires a valid root DOM element");
  }

  const planetList = Array.isArray(planets) ? planets : [];
  const doc = root.ownerDocument || document;
  const win = doc.defaultView || window;

  root.innerHTML = "";
  root.classList.add("universe-scene");

  const viewport = doc.createElement("div");
  viewport.className = "universe-viewport";
  root.appendChild(viewport);

  const canvas = doc.createElement("canvas");
  canvas.className = "universe-canvas";
  canvas.setAttribute("aria-hidden", "true");
  viewport.appendChild(canvas);

  let renderer;
  try {
    renderer = createSolarRenderer(canvas);
    if (!renderer || typeof renderer.render !== "function") {
      throw new Error("createSolarRenderer did not return a valid renderer");
    }
  } catch (err) {
    root.innerHTML = "";
    root.classList.remove("universe-scene");
    throw err;
  }

  const overlay = doc.createElement("div");
  overlay.className = "universe-overlay";
  viewport.appendChild(overlay);

  const controls = doc.createElement("div");
  controls.className = "universe-controls";
  controls.setAttribute("role", "toolbar");
  controls.setAttribute("aria-label", "Universe orbit controls");
  root.appendChild(controls);

  const zoomOutBtn = createControlButton({ text: "−", label: "Zoom out" });
  const zoomInBtn = createControlButton({ text: "+", label: "Zoom in" });
  const rotLeftBtn = createControlButton({ text: "◀", label: "Rotate left" });
  const rotRightBtn = createControlButton({ text: "▶", label: "Rotate right" });
  const pauseBtn = createControlButton({
    id: "universe-pause",
    text: "Pause",
    label: "Pause orbital motion",
    pressed: false,
  });
  const resetBtn = createControlButton({
    id: "universe-reset",
    text: "Overview",
    label: "Reset to universe overview",
  });

  const sep1 = doc.createElement("span");
  sep1.className = "universe-ctrl-sep";
  sep1.setAttribute("aria-hidden", "true");

  const sep2 = doc.createElement("span");
  sep2.className = "universe-ctrl-sep";
  sep2.setAttribute("aria-hidden", "true");

  controls.append(
    zoomOutBtn,
    zoomInBtn,
    sep1,
    rotLeftBtn,
    rotRightBtn,
    sep2,
    pauseBtn,
    resetBtn,
  );

  // Build accessible planet buttons, satellite anchors, and secret buttons
  const planetButtons = new Map();
  const toolAnchors = new Map();
  const secretButtons = new Map();

  for (const planet of planetList) {
    if (!planet || typeof planet.id !== "string") continue;
    const satCount = Array.isArray(planet.satellites) ? planet.satellites.length : 0;

    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "universe-planet-btn";
    btn.dataset.universePlanet = planet.id;
    btn.setAttribute("aria-label", `${planet.name || planet.id} (${satCount} tools)`);
    btn.setAttribute("aria-pressed", "false");

    const badge = doc.createElement("span");
    badge.className = "universe-planet-badge";
    const nameSpan = doc.createElement("span");
    nameSpan.textContent = planet.name || planet.id;
    const countSpan = doc.createElement("span");
    countSpan.className = "universe-planet-count";
    countSpan.textContent = String(satCount);
    badge.append(nameSpan, countSpan);
    btn.appendChild(badge);

    overlay.appendChild(btn);
    planetButtons.set(planet.id, btn);

    if (Array.isArray(planet.satellites)) {
      for (const tool of planet.satellites) {
        if (!tool || typeof tool.id !== "string") continue;
        const anchor = doc.createElement("a");
        anchor.className = "universe-tool-anchor";
        anchor.dataset.universeTool = tool.id;
        anchor.dataset.universeCategory = planet.id;
        anchor.href = tool.href || "#";
        anchor.hidden = true;

        if (tool.icon) {
          const icon = doc.createElement("img");
          icon.className = "universe-tool-icon";
          icon.src = tool.icon;
          icon.alt = "";
          icon.width = 18;
          icon.height = 18;
          anchor.appendChild(icon);
        }

        const label = doc.createElement("span");
        label.className = "universe-tool-name";
        label.textContent = tool.name || tool.id;
        anchor.appendChild(label);

        overlay.appendChild(anchor);
        toolAnchors.set(tool.id, anchor);
      }
    }
  }

  for (const secretSpec of [
    { id: "comet", label: "Spot mysterious comet" },
    { id: "signal", label: "Decode deep-space signal" },
  ]) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "universe-secret";
    btn.dataset.universeSecret = secretSpec.id;
    btn.setAttribute("aria-label", secretSpec.label);
    overlay.appendChild(btn);
    secretButtons.set(secretSpec.id, btn);
  }

  // Scene state
  let destroyed = false;
  let contextLost = false;
  let isReducedMotion = Boolean(reducedMotion);
  let userPaused = false;
  let selectedId = null;

  let simTime = 0;
  let lastTimestamp = null;
  let rafId = null;

  let userYaw = DEFAULT_YAW;
  let userPitch = DEFAULT_PITCH;
  let userZoom = 1;

  let focusBlend = 0;
  let targetFocusBlend = 0;
  const cameraTarget = { x: 0, y: 0, z: 0 };
  const desiredCameraTarget = { x: 0, y: 0, z: 0 };

  let viewportWidth = viewport.clientWidth || root.clientWidth || 640;
  let viewportHeight = Math.max(240, viewport.clientHeight || root.clientHeight || 480);

  const hoveredTargets = new Set();
  let focusedTarget = null;

  function isTargetPaused() {
    return hoveredTargets.size > 0 || focusedTarget !== null;
  }

  function updatePauseButtonUI() {
    pauseBtn.setAttribute("aria-pressed", String(userPaused));
    pauseBtn.textContent = userPaused ? "Play" : "Pause";
    pauseBtn.setAttribute("aria-label", userPaused ? "Resume orbital motion" : "Pause orbital motion");
    pauseBtn.title = userPaused ? "Resume orbital motion" : "Pause orbital motion";
  }

  function syncSelectionTarget() {
    if (!selectedId) {
      targetFocusBlend = 0;
      desiredCameraTarget.x = 0;
      desiredCameraTarget.y = 0;
      desiredCameraTarget.z = 0;
      return;
    }

    const idx = planetList.findIndex((p) => p && p.id === selectedId);
    if (idx === -1) {
      selectedId = null;
      targetFocusBlend = 0;
      desiredCameraTarget.x = 0;
      desiredCameraTarget.y = 0;
      desiredCameraTarget.z = 0;
      return;
    }

    const base = getPlanetWorldBase(planetList[idx], idx);
    const minDim = Math.min(Math.max(1, viewportWidth), Math.max(1, viewportHeight));
    const spreadX = viewportWidth / Math.max(1, minDim * 1.15);
    const spreadY = viewportHeight / Math.max(1, minDim * 1.05);

    targetFocusBlend = 1;
    desiredCameraTarget.x = base.x * spreadX;
    desiredCameraTarget.y = base.y * spreadY;
    desiredCameraTarget.z = base.z;
  }

  function snapTransition() {
    focusBlend = targetFocusBlend;
    cameraTarget.x = desiredCameraTarget.x;
    cameraTarget.y = desiredCameraTarget.y;
    cameraTarget.z = desiredCameraTarget.z;
  }

  function syncOverlayVisibility() {
    for (const [id, btn] of planetButtons) {
      const pressed = id === selectedId;
      btn.setAttribute("aria-pressed", String(pressed));
    }

    for (const [, anchor] of toolAnchors) {
      const show = Boolean(selectedId && anchor.dataset.universeCategory === selectedId);
      anchor.hidden = !show;
      if (!show) {
        hoveredTargets.delete(anchor);
        if (focusedTarget === anchor) focusedTarget = null;
      }
    }
  }

  function renderFrame() {
    if (destroyed || contextLost) return;
    if (viewportWidth <= 0 || viewportHeight <= 0) return;

    const dpr = clamp(win.devicePixelRatio || 1, 1, 2);
    const zoomFactor = lerp(userZoom, userZoom * 1.28, focusBlend);

    const frame = computeUniverseFrame({
      width: viewportWidth,
      height: viewportHeight,
      dpr,
      time: simTime,
      planets: planetList,
      selectedId,
      focusBlend,
      cameraTarget,
      yaw: userYaw,
      pitch: userPitch,
      zoom: zoomFactor,
    });

    renderer.render(frame);

    // Align planet buttons
    let selectedPlanetProj = null;
    for (const p of frame.planets) {
      const btn = planetButtons.get(p.id);
      if (!btn) continue;
      const hitSize = Math.max(44, Math.round(p.r * 2));
      const halfHit = hitSize * 0.5;
      const offscreen =
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        p.x + halfHit < 0 ||
        p.x - halfHit > frame.width ||
        p.y + halfHit < 0 ||
        p.y - halfHit > frame.height;

      btn.hidden = offscreen;
      if (offscreen) {
        hoveredTargets.delete(btn);
        if (focusedTarget === btn) focusedTarget = null;
        continue;
      }

      btn.style.left = `${p.x.toFixed(1)}px`;
      btn.style.top = `${p.y.toFixed(1)}px`;
      btn.style.width = `${hitSize}px`;
      btn.style.height = `${hitSize}px`;
      btn.style.zIndex = String(Math.round(10 + p.z * 10));
      btn.style.opacity = selectedId && p.id !== selectedId ? "0.72" : "1";
      if (p.id === selectedId) {
        selectedPlanetProj = p;
      }
    }

    // Align focused satellite anchors with de-occlusion
    if (selectedId) {
      const visibleSats = frame.satellites.filter((s) => s.category === selectedId);
      const otherPlanets = frame.planets.filter((p) => {
        if (p.id === selectedId) return false;
        const btn = planetButtons.get(p.id);
        return Boolean(btn && !btn.hidden);
      });
      const resolvedPositions = resolveFocusAnchorPositions(
        visibleSats,
        selectedPlanetProj,
        frame.width,
        frame.height,
        otherPlanets,
      );
      for (const s of visibleSats) {
        const anchor = toolAnchors.get(s.id);
        if (!anchor) continue;
        const pos = resolvedPositions.get(s.id) || { x: s.x, y: s.y };
        anchor.style.left = `${pos.x.toFixed(1)}px`;
        anchor.style.top = `${pos.y.toFixed(1)}px`;
        anchor.style.zIndex = String(Math.round(25 + s.z * 10));
      }
    }

    // Align secret buttons
    for (const sec of frame.secrets) {
      const btn = secretButtons.get(sec.id);
      if (!btn) continue;
      const size = Math.max(44, Math.round(sec.r * 2.4));
      btn.style.left = `${sec.x.toFixed(1)}px`;
      btn.style.top = `${sec.y.toFixed(1)}px`;
      btn.style.width = `${size}px`;
      btn.style.height = `${size}px`;
      btn.style.zIndex = String(Math.round(15 + sec.z * 10));
    }
  }

  function stopLoop() {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTimestamp = null;
  }

  function shouldAnimate() {
    if (destroyed || contextLost || isReducedMotion) return false;
    if (doc.hidden) return false;
    if (viewportWidth <= 0 || viewportHeight <= 0) return false;
    return true;
  }

  function tick(timestamp) {
    rafId = null;
    if (!shouldAnimate()) return;

    const dt = lastTimestamp === null ? 0 : clamp((timestamp - lastTimestamp) / 1000, 0, 0.1);
    lastTimestamp = timestamp;

    if (!userPaused && !isTargetPaused()) {
      simTime += dt;
    }

    // Smooth camera transition
    const ease = 1 - Math.exp(-dt * 8);
    focusBlend = lerp(focusBlend, targetFocusBlend, ease);
    cameraTarget.x = lerp(cameraTarget.x, desiredCameraTarget.x, ease);
    cameraTarget.y = lerp(cameraTarget.y, desiredCameraTarget.y, ease);
    cameraTarget.z = lerp(cameraTarget.z, desiredCameraTarget.z, ease);

    renderFrame();

    if (shouldAnimate()) {
      rafId = win.requestAnimationFrame(tick);
    }
  }

  function ensureLoop() {
    if (!shouldAnimate()) {
      stopLoop();
      return;
    }
    if (rafId === null) {
      rafId = win.requestAnimationFrame(tick);
    }
  }

  function updateSize() {
    const rect = viewport.getBoundingClientRect();
    viewportWidth = rect.width || viewport.clientWidth || 0;
    viewportHeight = rect.height || viewport.clientHeight || 0;
    syncSelectionTarget();
    if (isReducedMotion) {
      snapTransition();
    }
    renderFrame();
    ensureLoop();
  }

  // Event listeners
  function handleOverlayClick(e) {
    const planetBtn = e.target.closest("[data-universe-planet]");
    if (planetBtn && overlay.contains(planetBtn)) {
      const id = planetBtn.dataset.universePlanet;
      select(id);
      onSelect?.(selectedId);
      return;
    }

    const secretBtn = e.target.closest("[data-universe-secret]");
    if (secretBtn && overlay.contains(secretBtn)) {
      onSecret?.(secretBtn.dataset.universeSecret);
    }
  }

  const movingTargetSelector = "[data-universe-planet], [data-universe-tool], [data-universe-secret]";

  function handlePointerOver(e) {
    const target = e.target.closest(movingTargetSelector);
    if (target && overlay.contains(target)) {
      hoveredTargets.add(target);
    }
  }

  function handlePointerOut(e) {
    const target = e.target.closest(movingTargetSelector);
    if (target && overlay.contains(target)) {
      if (!e.relatedTarget || !target.contains(e.relatedTarget)) {
        hoveredTargets.delete(target);
      }
    }
  }

  function handleFocusIn(e) {
    const target = e.target.closest(movingTargetSelector);
    if (target && overlay.contains(target)) {
      focusedTarget = target;
    }
  }

  function handleFocusOut(e) {
    const next = e.relatedTarget?.closest?.(movingTargetSelector);
    focusedTarget = next && overlay.contains(next) ? next : null;
  }

  // Pointer/touch drag orbit on canvas
  let dragState = null;

  function handleCanvasPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
    dragState = {
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    canvas.classList.add("is-dragging");
    canvas.setPointerCapture?.(e.pointerId);
  }

  function handleCanvasPointerMove(e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.lastX;
    const dy = e.clientY - dragState.lastY;
    dragState.lastX = e.clientX;
    dragState.lastY = e.clientY;
    const yawPerPx = (Math.PI * 1.6) / Math.max(240, viewportWidth);
    const pitchPerPx = Math.PI / Math.max(240, viewportHeight);
    userYaw += dx * yawPerPx;
    userPitch = clamp(userPitch + dy * pitchPerPx, MIN_PITCH, MAX_PITCH);
    renderFrame();
  }

  function handleCanvasPointerEnd(e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    canvas.releasePointerCapture?.(e.pointerId);
    canvas.classList.remove("is-dragging");
    dragState = null;
  }

  function handleWheel(e) {
    e.preventDefault();
    userZoom = clamp(userZoom * Math.exp(-e.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
    renderFrame();
  }

  function handleKeyDown(e) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      userYaw -= 0.18;
      renderFrame();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      userYaw += 0.18;
      renderFrame();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      userPitch = clamp(userPitch - 0.14, MIN_PITCH, MAX_PITCH);
      renderFrame();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      userPitch = clamp(userPitch + 0.14, MIN_PITCH, MAX_PITCH);
      renderFrame();
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      userZoom = clamp(userZoom * 1.18, MIN_ZOOM, MAX_ZOOM);
      renderFrame();
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      userZoom = clamp(userZoom / 1.18, MIN_ZOOM, MAX_ZOOM);
      renderFrame();
    }
  }

  function handleZoomIn() {
    userZoom = clamp(userZoom * 1.2, MIN_ZOOM, MAX_ZOOM);
    renderFrame();
  }

  function handleZoomOut() {
    userZoom = clamp(userZoom / 1.2, MIN_ZOOM, MAX_ZOOM);
    renderFrame();
  }

  function handleRotateLeft() {
    userYaw -= 0.28;
    renderFrame();
  }

  function handleRotateRight() {
    userYaw += 0.28;
    renderFrame();
  }

  function handlePauseToggle() {
    userPaused = !userPaused;
    updatePauseButtonUI();
  }

  function handleReset() {
    userYaw = DEFAULT_YAW;
    userPitch = DEFAULT_PITCH;
    userZoom = 1;
    userPaused = false;
    updatePauseButtonUI();
    select(null);
    onSelect?.(null);
  }

  function handleVisibilityChange() {
    if (doc.hidden) {
      stopLoop();
    } else {
      ensureLoop();
    }
  }

  function handleContextLost(e) {
    e?.preventDefault?.();
    contextLost = true;
    stopLoop();
    onFailure?.(new Error("WebGL context lost"));
  }

  overlay.addEventListener("click", handleOverlayClick);
  overlay.addEventListener("pointerover", handlePointerOver);
  overlay.addEventListener("pointerout", handlePointerOut);
  overlay.addEventListener("focusin", handleFocusIn);
  overlay.addEventListener("focusout", handleFocusOut);

  canvas.addEventListener("pointerdown", handleCanvasPointerDown);
  canvas.addEventListener("pointermove", handleCanvasPointerMove);
  canvas.addEventListener("pointerup", handleCanvasPointerEnd);
  canvas.addEventListener("pointercancel", handleCanvasPointerEnd);
  viewport.addEventListener("wheel", handleWheel, { passive: false });
  root.addEventListener("keydown", handleKeyDown);

  zoomInBtn.addEventListener("click", handleZoomIn);
  zoomOutBtn.addEventListener("click", handleZoomOut);
  rotLeftBtn.addEventListener("click", handleRotateLeft);
  rotRightBtn.addEventListener("click", handleRotateRight);
  pauseBtn.addEventListener("click", handlePauseToggle);
  resetBtn.addEventListener("click", handleReset);

  doc.addEventListener("visibilitychange", handleVisibilityChange);
  canvas.addEventListener("webglcontextlost", handleContextLost);

  let resizeObserver = null;
  if (typeof win.ResizeObserver === "function") {
    resizeObserver = new win.ResizeObserver(() => updateSize());
    resizeObserver.observe(viewport);
    resizeObserver.observe(root);
  } else {
    win.addEventListener("resize", updateSize);
  }

  // Initial sync & render
  syncSelectionTarget();
  syncOverlayVisibility();
  updatePauseButtonUI();
  updateSize();

  function select(id) {
    if (destroyed) return;
    selectedId = typeof id === "string" && planetButtons.has(id) ? id : null;
    syncSelectionTarget();
    syncOverlayVisibility();
    if (isReducedMotion) {
      snapTransition();
    }
    renderFrame();
    ensureLoop();
  }

  function setReducedMotion(bool) {
    if (destroyed) return;
    isReducedMotion = Boolean(bool);
    if (isReducedMotion) {
      stopLoop();
      snapTransition();
    }
    renderFrame();
    ensureLoop();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopLoop();

    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    } else {
      win.removeEventListener("resize", updateSize);
    }

    doc.removeEventListener("visibilitychange", handleVisibilityChange);
    canvas.removeEventListener("webglcontextlost", handleContextLost);

    overlay.removeEventListener("click", handleOverlayClick);
    overlay.removeEventListener("pointerover", handlePointerOver);
    overlay.removeEventListener("pointerout", handlePointerOut);
    overlay.removeEventListener("focusin", handleFocusIn);
    overlay.removeEventListener("focusout", handleFocusOut);

    canvas.removeEventListener("pointerdown", handleCanvasPointerDown);
    canvas.removeEventListener("pointermove", handleCanvasPointerMove);
    canvas.removeEventListener("pointerup", handleCanvasPointerEnd);
    canvas.removeEventListener("pointercancel", handleCanvasPointerEnd);
    viewport.removeEventListener("wheel", handleWheel);
    root.removeEventListener("keydown", handleKeyDown);

    zoomInBtn.removeEventListener("click", handleZoomIn);
    zoomOutBtn.removeEventListener("click", handleZoomOut);
    rotLeftBtn.removeEventListener("click", handleRotateLeft);
    rotRightBtn.removeEventListener("click", handleRotateRight);
    pauseBtn.removeEventListener("click", handlePauseToggle);
    resetBtn.removeEventListener("click", handleReset);

    hoveredTargets.clear();
    focusedTarget = null;

    try {
      renderer.destroy?.();
    } finally {
      root.innerHTML = "";
      root.classList.remove("universe-scene");
    }
  }

  return {
    select,
    setReducedMotion,
    destroy,
  };
}
