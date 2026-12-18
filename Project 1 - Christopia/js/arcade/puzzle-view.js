import {
  create as createChallenge,
  step as stepChallenge,
  validate as validateChallenge,
} from "./challenges.js";
import {
  create as createSecret,
  step as stepSecret,
  validate as validateSecret,
} from "./secrets.js";

const ENGINES = {
  math: {
    create: createChallenge,
    step: stepChallenge,
    validate: validateChallenge,
    group: "challenge",
    title: "Math Relay",
  },
  code: {
    create: createChallenge,
    step: stepChallenge,
    validate: validateChallenge,
    group: "challenge",
    title: "RoboScript Lab",
  },
  secret: {
    create: createSecret,
    step: stepSecret,
    validate: validateSecret,
    group: "secret",
    title: "Starlight Constellation",
  },
  bonus: {
    create: createSecret,
    step: stepSecret,
    validate: validateSecret,
    group: "secret",
    title: "Orbit Courier",
  },
};

const SECRET_HINTS = [
  "Toggling a star flips that star and its 4 orthogonal neighbors (up, down, left, right).",
  "Order does not matter: toggling two stars in any order gives the same constellation.",
  "Never toggle the same star twice—two toggles on the same star cancel out.",
];

const BONUS_HINTS = [
  "Each asteroid drifts 1 tile in its arrow direction after every move or Hold.",
  "Asteroids wrap around sector edges! Check the edge opposite an arrow before stepping there.",
  "Use Hold (Space / center button) to let drifting debris pass safely without wasting hull.",
];

function cloneState(value) {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function completionLabel(state) {
  if (state.id === "math") return "Math Mastery";
  if (state.id === "code") return "RoboScript Master";
  if (state.id === "secret") {
    return state.status === "won" ? "Constellation Aligned" : "Constellation Faded";
  }
  return state.status === "won" ? "Sector Cleared" : "Mission Lost";
}

// ============================================================================
// INLINE SVG ARTWORK (PIXEL ROBOT, CONSTELLATION STARS, SPACE COURIER, MATH)
// ============================================================================

function titleIconSvg(id) {
  if (id === "math") {
    return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="1" y="1" width="14" height="14" rx="2" fill="#dff3ff" stroke="#083b5c"/><path d="M4 5h4M6 3v4M9 11h4M4 11l3-3m0 3l-3-3" stroke="#0b5f8f" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  }
  if (id === "code") {
    return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="3" y="4" width="10" height="9" fill="#b9e5ff" stroke="#083b5c"/><rect x="5" y="6" width="6" height="3" fill="#0d2238"/><rect x="6" y="7" width="1.5" height="1.5" fill="#5ce8ff"/><rect x="8.5" y="7" width="1.5" height="1.5" fill="#5ce8ff"/><path d="M8 2v2" stroke="#ffe066" stroke-width="1.5"/></svg>`;
  }
  if (id === "secret") {
    return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1l1.8 4.6L14.5 7l-4.7 1.8L8 14l-1.8-5.2L1.5 7l4.7-1.4z" fill="#ffe680" stroke="#fff6cc" stroke-width="0.8"/></svg>`;
  }
  return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1.5l4.5 11-4.5-2.3L3.5 12.5z" fill="#7fe7ff" stroke="#ffffff" stroke-width="1"/></svg>`;
}

function pixelRobotSvg(dir) {
  const deg = (dir % 4) * 90;
  return `<svg class="apz-robot-sprite" style="transform:rotate(${deg}deg)" viewBox="0 0 24 24" aria-label="Robot facing ${["North", "East", "South", "West"][dir % 4]}">
    <rect x="9" y="1" width="6" height="3" fill="#ffdf5d"/>
    <rect x="11" y="3" width="2" height="3" fill="#89c4e8"/>
    <rect x="5" y="6" width="14" height="13" fill="#46a5de" stroke="#0b2840" stroke-width="1.5"/>
    <rect x="7" y="8" width="10" height="5" fill="#0d2238"/>
    <rect x="9" y="9" width="2" height="2" fill="#63f2ff"/>
    <rect x="13" y="9" width="2" height="2" fill="#63f2ff"/>
    <rect x="3" y="10" width="2" height="6" fill="#2b6e9e"/>
    <rect x="19" y="10" width="2" height="6" fill="#2b6e9e"/>
    <rect x="8" y="15" width="8" height="2" fill="#bfe9ff"/>
    <rect x="7" y="19" width="4" height="3" fill="#1e496b"/>
    <rect x="13" y="19" width="4" height="3" fill="#1e496b"/>
  </svg>`;
}

function gemSvg() {
  return `<svg class="apz-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
    <polygon points="12,3 20,9 12,21 4,9" fill="#5ce1ff" stroke="#ffffff" stroke-width="1.5"/>
    <polygon points="12,3 16,9 12,21 8,9" fill="#a8f3ff" opacity="0.7"/>
  </svg>`;
}

function goalSvg() {
  return `<svg class="apz-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="8" fill="#1f9d60" stroke="#9effca" stroke-width="2"/>
    <circle cx="12" cy="12" r="3.5" fill="#e9fff3"/>
  </svg>`;
}

function starSvg(lit) {
  if (lit) {
    return `<svg class="apz-star-svg" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="#ffe57f" opacity="0.22"/>
      <path d="M12 2.5l2.3 6.2 6.2 2.3-6.2 2.3L12 19.5l-2.3-6.2L3.5 11l6.2-2.3z" fill="#ffe885" stroke="#fff9d6" stroke-width="1.2"/>
      <circle cx="12" cy="11" r="2.2" fill="#ffffff"/>
    </svg>`;
  }
  return `<svg class="apz-star-svg" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 6l1.4 3.6L17 11l-3.6 1.4L12 16l-1.4-3.6L7 11l3.6-1.4z" fill="#3a5c85" stroke="#6c94c4" stroke-width="1"/>
  </svg>`;
}

function courierShipSvg(facing) {
  const angles = { up: 0, right: 90, down: 180, left: 270 };
  const deg = angles[facing] ?? 90;
  return `<svg class="apz-sector-svg" style="transform:rotate(${deg}deg)" viewBox="0 0 24 24" aria-hidden="true">
    <polygon points="12,18 9,22 15,22" fill="#ff9e44"/>
    <polygon points="12,2 20,18 12,14.5 4,18" fill="#7fe7ff" stroke="#ffffff" stroke-width="1.2"/>
    <polygon points="12,5.5 14.8,12.5 12,11.5 9.2,12.5" fill="#0d3559"/>
  </svg>`;
}

function parcelSvg() {
  return `<svg class="apz-sector-svg" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4.5" y="5" width="15" height="14" rx="2" fill="#ffb84d" stroke="#fff0c2" stroke-width="1.4"/>
    <path d="M4.5 11h15M12 5v14" stroke="#7a4400" stroke-width="1.6"/>
    <circle cx="12" cy="11" r="2.2" fill="#5ce8ff"/>
  </svg>`;
}

function debrisSvg() {
  return `<svg class="apz-sector-svg" viewBox="0 0 24 24" aria-hidden="true">
    <polygon points="7,4 16,3 20,10 17,19 8,20 4,13" fill="#8b6b5c" stroke="#d8b8a8" stroke-width="1.4"/>
    <circle cx="10" cy="10" r="2" fill="#5c4338"/>
    <circle cx="15" cy="14" r="1.5" fill="#5c4338"/>
  </svg>`;
}

function dirArrow(dx, dy) {
  if (dx === 1) return "→";
  if (dx === -1) return "←";
  if (dy === 1) return "↓";
  if (dy === -1) return "↑";
  return "";
}

function renderMathVisual(puzzle) {
  const d = puzzle.data || {};
  if (puzzle.category === "sequence" && Array.isArray(d.terms)) {
    const items = d.terms
      .map((t) => `<span class="apz-seq-term">${esc(t)}</span>`)
      .join("");
    return `<div class="apz-seq-strip">${items}<span class="apz-seq-term is-unknown">?</span></div>`;
  }

  if (puzzle.category === "geometry") {
    if (d.shape === "right_triangle") {
      return `<svg class="apz-math-svg" viewBox="0 0 180 110" aria-label="Right triangle with legs ${esc(d.a)} and ${esc(d.b)}">
        <polygon points="35,90 35,22 145,90" fill="#d3ecfa" stroke="#0b5f8f" stroke-width="2.2"/>
        <polyline points="35,78 47,78 47,90" fill="none" stroke="#0b5f8f" stroke-width="1.6"/>
        <text x="18" y="60" font-size="12" font-weight="bold" fill="#0a1420">${esc(d.a)}</text>
        <text x="86" y="105" font-size="12" font-weight="bold" fill="#0a1420">${esc(d.b)}</text>
        <text x="95" y="50" font-size="13" font-weight="bold" fill="#a04b00">c = ?</text>
      </svg>`;
    }
    if (d.shape === "rectangle") {
      return `<svg class="apz-math-svg" viewBox="0 0 180 100" aria-label="Rectangle with perimeter ${esc(d.perimeter)}">
        <rect x="30" y="20" width="120" height="58" fill="#d3ecfa" stroke="#0b5f8f" stroke-width="2.2"/>
        <text x="90" y="53" text-anchor="middle" font-size="12" font-weight="bold" fill="#0b5f8f">Area = ?</text>
        <text x="90" y="14" text-anchor="middle" font-size="11" fill="#0a1420">w + ${esc(d.diff)}</text>
        <text x="15" y="53" text-anchor="middle" font-size="11" fill="#0a1420">w</text>
      </svg>`;
    }
    if (d.shape === "triangle_angles") {
      return `<svg class="apz-math-svg" viewBox="0 0 180 105" aria-label="Triangle with angles ${esc(d.a1)} and ${esc(d.a2)} degrees">
        <polygon points="90,15 24,90 156,90" fill="#d3ecfa" stroke="#0b5f8f" stroke-width="2.2"/>
        <text x="90" y="38" text-anchor="middle" font-size="11" font-weight="bold" fill="#a04b00">?°</text>
        <text x="46" y="83" font-size="11" font-weight="bold" fill="#0a1420">${esc(d.a1)}°</text>
        <text x="115" y="83" font-size="11" font-weight="bold" fill="#0a1420">${esc(d.a2)}°</text>
      </svg>`;
    }
  }

  if (puzzle.category === "logic" && d.variant === "function_table" && Array.isArray(d.pairs)) {
    const rows = d.pairs
      .map(([x, y]) => `<tr><td>${esc(x)}</td><td>${esc(y)}</td></tr>`)
      .join("");
    return `<table class="apz-math-table" aria-label="Function mapping table">
      <thead><tr><th>x</th><th>f(x)</th></tr></thead>
      <tbody>${rows}<tr><td><strong>${esc(d.queryX)}</strong></td><td><strong>?</strong></td></tr></tbody>
    </table>`;
  }

  if (puzzle.category === "logic" && d.variant === "balance") {
    return `<div class="apz-seq-strip">
      <span class="apz-seq-term">● + ● = ${esc(d.twoCircles)}</span>
      <span class="apz-seq-term">● + ■ = ${esc(d.sumBoth)}</span>
      <span class="apz-seq-term is-unknown">■ = ?</span>
    </div>`;
  }

  if (puzzle.category === "number" && d.variant === "linear") {
    return `<div class="apz-seq-strip">
      <span class="apz-seq-term is-unknown">?</span>
      <span class="apz-seq-term">× ${esc(d.m)} + ${esc(d.b)} = ${esc(d.target)}</span>
    </div>`;
  }

  if (puzzle.category === "number" && d.variant === "modular") {
    return `<div class="apz-seq-strip">
      <span class="apz-seq-term">x mod ${esc(d.m1)} = ${esc(d.r1)}</span>
      <span class="apz-seq-term">x mod ${esc(d.m2)} = ${esc(d.r2)}</span>
    </div>`;
  }

  if (puzzle.category === "challenge" && d.variant === "series") {
    return `<div class="apz-seq-strip">
      <span class="apz-seq-term">${esc(d.start)}</span>
      <span class="apz-seq-term">...</span>
      <span class="apz-seq-term">${esc(d.end)}</span>
      <span class="apz-seq-term is-unknown">Σ = ?</span>
    </div>`;
  }

  return `<div class="apz-seq-strip"><span class="apz-seq-term">${esc(puzzle.title)}</span></div>`;
}

// ============================================================================
// MAIN MOUNT ENTRYPOINT
// ============================================================================

export function mount({ root, id, seed = 1, initial = null, skin = "win98", notify, finish } = {}) {
  if (!root || typeof root.appendChild !== "function") {
    throw new TypeError("mount() requires a valid DOM element as `root`.");
  }
  const engine = ENGINES[id];
  if (!engine) {
    throw new RangeError(`Invalid puzzle id "${String(id)}". Expected "math", "code", "secret", or "bonus".`);
  }

  let state =
    initial && engine.validate(initial) && initial.id === id
      ? cloneState(initial)
      : engine.create(id, seed);

  let destroyed = false;
  let suspended = false;
  let hasFinished = state.status !== "playing";
  let traceIndex = id === "code" ? Math.max(0, state.code.trace.length - 1) : 0;
  let tracePlaying = false;
  let traceTimer = null;
  let wasPlayingBeforeSuspend = false;
  let localHintIndex = 0;
  let lastNotified = "";

  const container = document.createElement("div");
  container.className = "apz-root";
  container.tabIndex = 0;
  container.dataset.gameId = id;
  container.dataset.skin = skin ? String(skin) : "win98";
  container.setAttribute("role", "region");
  container.setAttribute("aria-label", engine.title);

  root.innerHTML = "";
  root.appendChild(container);

  function emitNotify(text) {
    if (destroyed || typeof notify !== "function" || !text) return;
    const msg = String(text);
    if (msg !== lastNotified) {
      lastNotified = msg;
      notify(msg);
    }
  }

  function checkCompletion() {
    if (!hasFinished && state.status !== "playing") {
      hasFinished = true;
      if (typeof finish === "function") {
        finish(state.score, completionLabel(state));
      }
    }
  }

  function stopTracePlayback() {
    if (traceTimer !== null) {
      clearInterval(traceTimer);
      traceTimer = null;
    }
    tracePlaying = false;
  }

  function startTracePlayback(fromStart = true) {
    if (destroyed || id !== "code") return;
    stopTracePlayback();
    const maxIdx = Math.max(0, state.code.trace.length - 1);
    if (isReducedMotion() || maxIdx === 0) {
      traceIndex = maxIdx;
      tracePlaying = false;
      render();
      return;
    }
    if (suspended) {
      wasPlayingBeforeSuspend = true;
      return;
    }
    traceIndex = fromStart ? 0 : Math.min(traceIndex, maxIdx);
    if (traceIndex >= maxIdx) {
      traceIndex = 0;
    }
    tracePlaying = true;
    render();
    traceTimer = setInterval(() => {
      if (destroyed || suspended) {
        stopTracePlayback();
        return;
      }
      const limit = Math.max(0, state.code.trace.length - 1);
      if (traceIndex < limit) {
        traceIndex += 1;
        render();
      } else {
        stopTracePlayback();
        render();
      }
    }, 220);
  }

  function dispatchChallenge(action) {
    if (destroyed || suspended) return;
    engine.step(state, action);
    if (action.type === "restart") {
      hasFinished = state.status !== "playing";
      stopTracePlayback();
      traceIndex = 0;
    } else if (action.type === "next" || action.type === "retry") {
      stopTracePlayback();
      traceIndex = 0;
    } else if (action.type === "run") {
      startTracePlayback(true);
    }
    render();
    emitNotify(state.lastFeedback?.text || state.message);
    checkCompletion();
  }

  function dispatchSecret(action) {
    if (destroyed || suspended || state.status !== "playing") return;
    engine.step(state, action);
    render();
    emitNotify(state.message);
    checkCompletion();
  }

  function resetSecret(nextSeed) {
    if (destroyed || suspended) return;
    state = engine.create(id, nextSeed);
    hasFinished = false;
    localHintIndex = 0;
    render();
    emitNotify(state.message);
  }

  function showSecretHint() {
    if (destroyed || suspended) return;
    const pool = id === "secret" ? SECRET_HINTS : BONUS_HINTS;
    const hint = pool[localHintIndex % pool.length];
    localHintIndex += 1;
    emitNotify(`Hint: ${hint}`);
    const fb = container.querySelector(".apz-local-hint");
    if (fb) {
      fb.textContent = `Hint: ${hint}`;
      fb.hidden = false;
    }
  }

  // ==========================================================================
  // RENDERERS
  // ==========================================================================

  function renderHeader() {
    const badges =
      engine.group === "challenge"
        ? `<span class="apz-pill">Lv ${state.level}/${state.maxLevel}</span><span class="apz-pill">Score ${state.score}</span>`
        : `<span class="apz-pill">Seed #${state.seed}</span><span class="apz-pill">Score ${state.score}</span>`;

    return `<div class="apz-titlebar">
      <div class="apz-title-left">
        <span class="apz-title-icon">${titleIconSvg(id)}</span>
        <span class="apz-title-text">${esc(engine.title)}</span>
      </div>
      <div class="apz-title-badges">${badges}</div>
    </div>`;
  }

  function renderMathBody() {
    const p = state.math.puzzle;
    const fb = state.lastFeedback || { kind: "info", text: state.message };
    const fbClass = `apz-feedback is-${esc(fb.kind || "info")}`;
    const canNext = state.levelCleared && state.status === "playing";
    const isWon = state.status === "won";

    return `
      <div class="apz-hud">
        <span class="apz-stat"><span class="apz-stat-label">Category</span> ${esc(p.category)}</span>
        <span class="apz-stat"><span class="apz-stat-label">Attempts</span> ${state.attempts}</span>
        <span class="apz-stat"><span class="apz-stat-label">Hints</span> ${state.hintsUsed}/${p.hints.length}</span>
      </div>
      ${isWon ? `<div class="apz-banner is-won"><span>All 5 Math Challenges Cleared! Final Score: ${state.score}</span><button type="button" class="apz-btn apz-btn-primary" data-act="restart">Play Again</button></div>` : ""}
      <div class="apz-body">
        <div class="apz-panel">
          <h3 class="apz-subtitle">${esc(p.title)}</h3>
          <p class="apz-prompt">${esc(p.prompt)}</p>
          <div class="apz-math-visual">${renderMathVisual(p)}</div>
          <form class="apz-math-form" data-act="math-form">
            <input
              type="text"
              inputmode="numeric"
              class="apz-math-input"
              aria-label="Numeric answer"
              placeholder="Enter integer..."
              value="${esc(state.math.input)}"
              ${state.levelCleared || isWon ? "disabled" : ""}
            />
            <button type="submit" class="apz-btn apz-btn-primary" ${state.levelCleared || isWon ? "disabled" : ""}>Submit</button>
          </form>
          <div class="apz-actions">
            <button type="button" class="apz-btn" data-act="hint" ${isWon || state.levelCleared ? "disabled" : ""}>Hint</button>
            <button type="button" class="apz-btn" data-act="retry" ${isWon || state.levelCleared ? "disabled" : ""}>Retry</button>
            ${canNext ? `<button type="button" class="apz-btn apz-btn-success" data-act="next">Next Level →</button>` : ""}
            <button type="button" class="apz-btn" data-act="restart">Restart</button>
          </div>
          <div class="${fbClass}" role="status" aria-live="polite">
            <div>${esc(fb.text)}</div>
            ${fb.explanation ? `<div class="apz-explanation">${esc(fb.explanation)}</div>` : ""}
          </div>
        </div>
      </div>
    `;
  }

  function renderCodeBody() {
    const c = state.code;
    const trace = c.trace;
    const safeIdx = Math.max(0, Math.min(traceIndex, trace.length - 1));
    const frame = trace[safeIdx] || { x: c.start.x, y: c.start.y, dir: c.start.dir, line: 0, cmd: "START" };
    const fb = state.lastFeedback || { kind: "info", text: state.message };
    const fbClass = `apz-feedback is-${esc(fb.kind || "info")}`;
    const canNext = state.levelCleared && state.status === "playing";
    const isWon = state.status === "won";

    // Determine which gems have been collected up to safeIdx
    const collectedByStep = new Set();
    const visitedCells = new Set();
    for (let i = 0; i <= safeIdx; i++) {
      const f = trace[i];
      visitedCells.add(`${f.x},${f.y}`);
      if (c.map.tiles[f.y]?.[f.x] === "*") {
        collectedByStep.add(`${f.x},${f.y}`);
      }
    }

    // Build SVG polyline for execution trace
    const w = c.map.width;
    const h = c.map.height;
    const pts = [];
    for (let i = 0; i <= safeIdx; i++) {
      const px = ((trace[i].x + 0.5) / w) * 100;
      const py = ((trace[i].y + 0.5) / h) * 100;
      pts.push(`${px.toFixed(2)},${py.toFixed(2)}`);
    }
    const traceDots = trace
      .slice(0, safeIdx + 1)
      .map((f, idx) => {
        const cx = ((f.x + 0.5) / w) * 100;
        const cy = ((f.y + 0.5) / h) * 100;
        const fill = idx === safeIdx ? "#ffe875" : "#63f2ff";
        const r = idx === safeIdx ? 2.1 : 1.3;
        return `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${r}" fill="${fill}"/>`;
      })
      .join("");

    let tilesHtml = "";
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = c.map.tiles[y][x];
        const isRobot = frame.x === x && frame.y === y;
        const isVisited = visitedCells.has(`${x},${y}`);
        const classes = ["apz-tile"];
        if (ch === "#") classes.push("is-wall");
        else if (ch === "S") classes.push("is-start");
        else if (ch === "G") classes.push("is-goal");
        if (isVisited && ch !== "#") classes.push("is-visited");

        let inner = "";
        if (isRobot) {
          inner = pixelRobotSvg(frame.dir);
        } else if (ch === "*" && !collectedByStep.has(`${x},${y}`)) {
          inner = gemSvg();
        } else if (ch === "G") {
          inner = goalSvg();
        }
        tilesHtml += `<div class="${classes.join(" ")}">${inner}</div>`;
      }
    }

    const lineCount = c.program
      ? c.program.split(/\r?\n/).filter((l) => l.replace(/(?:#|\/\/).*$/, "").trim().length > 0).length
      : 0;

    const traceChips = trace
      .slice(0, 60)
      .map(
        (f, idx) =>
          `<button type="button" class="apz-trace-chip ${idx === safeIdx ? "is-current" : ""}" data-trace-idx="${idx}" title="Step ${idx}: ${esc(f.cmd)} (Line ${f.line})">${idx}:${esc(f.cmd)}</button>`
      )
      .join("");

    return `
      <div class="apz-hud">
        <span class="apz-stat"><span class="apz-stat-label">Gems</span> ${collectedByStep.size}/${c.map.totalGems}</span>
        <span class="apz-stat"><span class="apz-stat-label">Par</span> ${c.instructionCount}/${c.parInstructions}</span>
        <span class="apz-stat"><span class="apz-stat-label">Steps</span> ${c.robot.stepCount}/${c.maxSteps}</span>
      </div>
      ${isWon ? `<div class="apz-banner is-won"><span>All 5 RoboScript Levels Solved! Final Score: ${state.score}</span><button type="button" class="apz-btn apz-btn-primary" data-act="restart">Play Again</button></div>` : ""}
      <div class="apz-body has-split">
        <div class="apz-panel apz-code-stage">
          <h3 class="apz-subtitle">${esc(c.title)}</h3>
          <p class="apz-prompt">${esc(c.prompt)}</p>
          <div class="apz-code-map-wrap">
            <div class="apz-code-grid" style="--map-w:${w};--map-h:${h};grid-template-columns:repeat(${w},minmax(0,1fr));grid-template-rows:repeat(${h},minmax(0,1fr));">
              ${tilesHtml}
              <svg class="apz-trace-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                ${pts.length > 1 ? `<polyline points="${pts.join(" ")}" fill="none" stroke="#63f2ff" stroke-width="1.6" stroke-dasharray="2.5 1.5" opacity="0.85"/>` : ""}
                ${traceDots}
              </svg>
            </div>
          </div>
          <div class="apz-trace-controls">
            <span class="apz-trace-status">Step ${safeIdx}/${Math.max(0, trace.length - 1)} · ${esc(frame.cmd)}${frame.line ? ` (L${frame.line})` : ""}</span>
            <div class="apz-actions">
              <button type="button" class="apz-btn" data-act="trace-prev" ${safeIdx <= 0 ? "disabled" : ""} aria-label="Previous trace step">◀</button>
              <button type="button" class="apz-btn" data-act="trace-toggle" ${trace.length <= 1 ? "disabled" : ""}>${tracePlaying ? "Pause" : "Play"}</button>
              <button type="button" class="apz-btn" data-act="trace-next" ${safeIdx >= trace.length - 1 ? "disabled" : ""} aria-label="Next trace step">▶</button>
            </div>
          </div>
          <div class="apz-trace-strip" aria-label="Execution trace timeline">${traceChips}</div>
        </div>
        <div class="apz-panel">
          <div class="apz-code-palette" aria-label="Quick insert commands">
            <button type="button" class="apz-code-chip" data-insert="MOVE">+ MOVE</button>
            <button type="button" class="apz-code-chip" data-insert="LEFT">+ LEFT</button>
            <button type="button" class="apz-code-chip" data-insert="RIGHT">+ RIGHT</button>
            <button type="button" class="apz-code-chip" data-insert="REPEAT 3:">+ REPEAT</button>
            <button type="button" class="apz-code-chip" data-insert="IF_BLOCKED:">+ IF_BLOCKED</button>
            <button type="button" class="apz-code-chip" data-insert="END">+ END</button>
          </div>
          <div class="apz-code-editor-wrap">
            <div class="apz-code-meta">
              <span>RoboScript Editor (Ctrl/Cmd+Enter to Run)</span>
              <span>Lines ${lineCount}/${c.maxLines}</span>
            </div>
            <textarea
              class="apz-code-input"
              spellcheck="false"
              aria-label="RoboScript program editor"
              placeholder="MOVE&#10;LEFT&#10;REPEAT 2:&#10;  MOVE&#10;END"
              ${isWon ? "disabled" : ""}
            >${esc(c.program)}</textarea>
          </div>
          <div class="apz-actions">
            <button type="button" class="apz-btn apz-btn-primary" data-act="run" ${state.levelCleared || isWon ? "disabled" : ""}>▶ Run</button>
            <button type="button" class="apz-btn" data-act="hint" ${state.levelCleared || isWon ? "disabled" : ""}>Hint</button>
            <button type="button" class="apz-btn" data-act="retry" ${state.levelCleared || isWon ? "disabled" : ""}>Reset Robot</button>
            <button type="button" class="apz-btn" data-act="clear-code" ${state.levelCleared || isWon ? "disabled" : ""}>Clear</button>
            ${canNext ? `<button type="button" class="apz-btn apz-btn-success" data-act="next">Next Level →</button>` : ""}
            <button type="button" class="apz-btn" data-act="restart">Restart</button>
          </div>
          <div class="${fbClass}" role="status" aria-live="polite">
            <div>${esc(fb.text)}</div>
            ${fb.explanation ? `<div class="apz-explanation">${esc(fb.explanation)}</div>` : ""}
          </div>
        </div>
      </div>
    `;
  }

  function renderSecretBody() {
    const w = state.board.width;
    const h = state.board.height;
    const remaining = state.maxToggles - state.togglesUsed;

    // Constellation filaments connecting adjacent lit stars
    let linesSvg = "";
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (state.grid[y][x] !== 1) continue;
        const x1 = ((x + 0.5) / w) * 100;
        const y1 = ((y + 0.5) / h) * 100;
        if (x + 1 < w && state.grid[y][x + 1] === 1) {
          const x2 = ((x + 1.5) / w) * 100;
          linesSvg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y1}" stroke="#8ce8ff" stroke-width="1.3" opacity="0.65"/>`;
        }
        if (y + 1 < h && state.grid[y + 1][x] === 1) {
          const y2 = ((y + 1.5) / h) * 100;
          linesSvg += `<line x1="${x1}" y1="${y1}" x2="${x1}" y2="${y2}" stroke="#8ce8ff" stroke-width="1.3" opacity="0.65"/>`;
        }
      }
    }

    let cellsHtml = "";
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const lit = state.grid[y][x] === 1;
        const isCursor = state.cursor.x === x && state.cursor.y === y;
        const isNeighbor =
          !isCursor && Math.abs(state.cursor.x - x) + Math.abs(state.cursor.y - y) === 1;
        const cls = ["apz-star-btn"];
        if (lit) cls.push("is-lit");
        if (isCursor) cls.push("is-cursor");
        if (isNeighbor) cls.push("is-neighbor");
        cellsHtml += `<button
          type="button"
          class="${cls.join(" ")}"
          data-star-x="${x}"
          data-star-y="${y}"
          aria-label="Star (${x}, ${y}), ${lit ? "lit" : "dim"}"
          ${state.status !== "playing" ? "disabled" : ""}
        >${starSvg(lit)}</button>`;
      }
    }

    const banner =
      state.status === "won"
        ? `<div class="apz-banner is-won"><span>Constellation Aligned! Score: ${state.score}</span><button type="button" class="apz-btn apz-btn-primary" data-act="new-seed">New Chart</button></div>`
        : state.status === "lost"
          ? `<div class="apz-banner is-lost"><span>Out of Starlight Charges!</span><button type="button" class="apz-btn apz-btn-primary" data-act="same-seed">Retry Chart</button></div>`
          : "";

    const logs = (state.log || [])
      .slice(-4)
      .reverse()
      .map((entry) => `<li>${esc(entry)}</li>`)
      .join("");

    return `
      <div class="apz-hud">
        <span class="apz-stat"><span class="apz-stat-label">Stars</span> ${state.litCount}/${w * h}</span>
        <span class="apz-stat"><span class="apz-stat-label">Charges</span> ${remaining}/${state.maxToggles}</span>
        <span class="apz-stat"><span class="apz-stat-label">Turn</span> ${state.turn}</span>
      </div>
      ${banner}
      <div class="apz-body has-split">
        <div class="apz-panel">
          <div class="apz-constellation-stage">
            <svg class="apz-constellation-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${linesSvg}</svg>
            <div class="apz-constellation-grid" role="grid" aria-label="Starlight constellation 5 by 5 grid">${cellsHtml}</div>
          </div>
        </div>
        <div class="apz-panel">
          <p class="apz-prompt">Tap any star (or use Arrows + Space) to toggle it and its 4 neighbors until all 25 stars shine.</p>
          <div class="apz-dpad-wrap">
            <div class="apz-dpad" aria-label="Direction pad">
              <button type="button" class="apz-btn apz-dpad-up" data-dir="up" aria-label="Cursor up">▲</button>
              <button type="button" class="apz-btn apz-dpad-left" data-dir="left" aria-label="Cursor left">◀</button>
              <button type="button" class="apz-btn apz-btn-primary apz-dpad-act" data-dir="interact">Toggle</button>
              <button type="button" class="apz-btn apz-dpad-right" data-dir="right" aria-label="Cursor right">▶</button>
              <button type="button" class="apz-btn apz-dpad-down" data-dir="down" aria-label="Cursor down">▼</button>
            </div>
            <span class="apz-kbd-hint">Keys: Arrows / WASD · Space / Enter to toggle</span>
          </div>
          <div class="apz-actions">
            <button type="button" class="apz-btn" data-act="local-hint">Hint</button>
            <button type="button" class="apz-btn" data-act="same-seed">Retry</button>
            <button type="button" class="apz-btn" data-act="new-seed">New Chart</button>
          </div>
          <div class="apz-feedback" role="status" aria-live="polite">${esc(state.message)}</div>
          <div class="apz-feedback is-hint apz-local-hint" hidden></div>
          <ul class="apz-log" aria-label="Recent events">${logs}</ul>
        </div>
      </div>
    `;
  }

  function renderBonusBody() {
    const w = state.board.width;
    const h = state.board.height;
    const c = state.courier;
    const collectedCount = state.parcels.filter((p) => p.collected).length;

    let pips = "";
    for (let i = 0; i < c.maxHp; i++) {
      pips += `<span class="apz-pip ${i < c.hp ? "" : "is-empty"}"></span>`;
    }

    const parcelMap = new Map();
    for (const p of state.parcels) {
      if (!p.collected) parcelMap.set(`${p.x},${p.y}`, p);
    }
    const debrisMap = new Map();
    for (const d of state.debris) {
      debrisMap.set(`${d.x},${d.y}`, d);
    }

    let cellsHtml = "";
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const key = `${x},${y}`;
        const isCourier = c.x === x && c.y === y;
        const isAdj = Math.abs(c.x - x) + Math.abs(c.y - y) === 1;
        const debris = debrisMap.get(key);
        const parcel = parcelMap.get(key);

        const cls = ["apz-sector-cell"];
        if (isCourier) cls.push("is-courier");
        if (isAdj) cls.push("is-adjacent");
        if (debris) cls.push("is-danger");

        let inner = "";
        if (isCourier) {
          inner = courierShipSvg(c.facing);
        } else if (debris) {
          inner = `${debrisSvg()}<span class="apz-debris-dir" aria-hidden="true">${dirArrow(debris.dx, debris.dy)}</span>`;
        } else if (parcel) {
          inner = parcelSvg();
        }

        const label = isCourier
          ? `Courier at (${x}, ${y})`
          : debris
            ? `Debris at (${x}, ${y}) drifting ${dirArrow(debris.dx, debris.dy)}`
            : parcel
              ? `Parcel at (${x}, ${y})`
              : `Sector (${x}, ${y})`;

        cellsHtml += `<button
          type="button"
          class="${cls.join(" ")}"
          data-sector-x="${x}"
          data-sector-y="${y}"
          aria-label="${esc(label)}"
          ${state.status !== "playing" ? "disabled" : ""}
        >${inner}</button>`;
      }
    }

    const banner =
      state.status === "won"
        ? `<div class="apz-banner is-won"><span>All Parcels Delivered! Score: ${state.score}</span><button type="button" class="apz-btn apz-btn-primary" data-act="new-seed">New Sector</button></div>`
        : state.status === "lost"
          ? `<div class="apz-banner is-lost"><span>${esc(state.message)}</span><button type="button" class="apz-btn apz-btn-primary" data-act="same-seed">Retry Sector</button></div>`
          : "";

    const logs = (state.log || [])
      .slice(-4)
      .reverse()
      .map((entry) => `<li>${esc(entry)}</li>`)
      .join("");

    return `
      <div class="apz-hud">
        <span class="apz-stat"><span class="apz-stat-label">Hull</span> <span class="apz-hull-pips" aria-label="${c.hp} of ${c.maxHp}">${pips}</span></span>
        <span class="apz-stat"><span class="apz-stat-label">Parcels</span> ${collectedCount}/${state.parcels.length}</span>
        <span class="apz-stat"><span class="apz-stat-label">Fuel</span> ${state.turnsLeft}/${state.maxTurns}</span>
      </div>
      ${banner}
      <div class="apz-body has-split">
        <div class="apz-panel">
          <div class="apz-sector-stage">
            <div class="apz-sector-grid" role="grid" aria-label="Orbit courier 7 by 7 sector">${cellsHtml}</div>
          </div>
        </div>
        <div class="apz-panel">
          <p class="apz-prompt">Collect all ${state.parcels.length} parcels before fuel runs out. Watch asteroid drift arrows!</p>
          <div class="apz-dpad-wrap">
            <div class="apz-dpad" aria-label="Thruster controls">
              <button type="button" class="apz-btn apz-dpad-up" data-dir="up" aria-label="Thrust north">▲</button>
              <button type="button" class="apz-btn apz-dpad-left" data-dir="left" aria-label="Thrust west">◀</button>
              <button type="button" class="apz-btn apz-btn-primary apz-dpad-act" data-dir="interact">Hold</button>
              <button type="button" class="apz-btn apz-dpad-right" data-dir="right" aria-label="Thrust east">▶</button>
              <button type="button" class="apz-btn apz-dpad-down" data-dir="down" aria-label="Thrust south">▼</button>
            </div>
            <span class="apz-kbd-hint">Keys: Arrows / WASD · Space / Enter to Hold</span>
          </div>
          <div class="apz-actions">
            <button type="button" class="apz-btn" data-act="local-hint">Hint</button>
            <button type="button" class="apz-btn" data-act="same-seed">Retry</button>
            <button type="button" class="apz-btn" data-act="new-seed">New Sector</button>
          </div>
          <div class="apz-feedback" role="status" aria-live="polite">${esc(state.message)}</div>
          <div class="apz-feedback is-hint apz-local-hint" hidden></div>
          <ul class="apz-log" aria-label="Flight log">${logs}</ul>
        </div>
      </div>
    `;
  }

  function render() {
    if (destroyed) return;
    // Preserve focus/selection in inputs if re-rendering during typing
    const active = document.activeElement;
    const wasMathInput = active && active.classList?.contains("apz-math-input");
    const wasCodeInput = active && active.classList?.contains("apz-code-input");
    const selStart = wasCodeInput || wasMathInput ? active.selectionStart : null;
    const selEnd = wasCodeInput || wasMathInput ? active.selectionEnd : null;

    let bodyHtml = "";
    if (id === "math") bodyHtml = renderMathBody();
    else if (id === "code") bodyHtml = renderCodeBody();
    else if (id === "secret") bodyHtml = renderSecretBody();
    else bodyHtml = renderBonusBody();

    container.innerHTML = `${renderHeader()}${bodyHtml}`;

    if (wasMathInput) {
      const inp = container.querySelector(".apz-math-input");
      if (inp && !inp.disabled) {
        inp.focus();
        if (selStart !== null) inp.setSelectionRange(selStart, selEnd);
      }
    } else if (wasCodeInput) {
      const ta = container.querySelector(".apz-code-input");
      if (ta && !ta.disabled) {
        ta.focus();
        if (selStart !== null) ta.setSelectionRange(selStart, selEnd);
      }
    }
  }

  // ==========================================================================
  // EVENT HANDLERS (DELEGATED ON CONTAINER FOR CLEANUP)
  // ==========================================================================

  function handleClick(e) {
    if (destroyed || suspended) return;
    const target = e.target.closest("button");
    if (!target || !container.contains(target)) return;

    const act = target.dataset.act;
    const dir = target.dataset.dir;
    const insert = target.dataset.insert;
    const traceAttr = target.dataset.traceIdx;
    const starX = target.dataset.starX;
    const starY = target.dataset.starY;
    const sectorX = target.dataset.sectorX;
    const sectorY = target.dataset.sectorY;

    if (engine.group === "challenge") {
      if (act === "hint") dispatchChallenge({ type: "hint" });
      else if (act === "next") dispatchChallenge({ type: "next" });
      else if (act === "retry") dispatchChallenge({ type: "retry" });
      else if (act === "clear-code") dispatchChallenge({ type: "retry", clearProgram: true });
      else if (act === "restart") dispatchChallenge({ type: "restart" });
      else if (act === "run") {
        const ta = container.querySelector(".apz-code-input");
        dispatchChallenge({ type: "run", code: ta ? ta.value : state.code.program });
      } else if (act === "trace-prev") {
        stopTracePlayback();
        traceIndex = Math.max(0, traceIndex - 1);
        render();
      } else if (act === "trace-next") {
        stopTracePlayback();
        traceIndex = Math.min(state.code.trace.length - 1, traceIndex + 1);
        render();
      } else if (act === "trace-toggle") {
        if (tracePlaying) {
          stopTracePlayback();
          render();
        } else {
          startTracePlayback(traceIndex >= state.code.trace.length - 1);
        }
      } else if (traceAttr !== undefined) {
        stopTracePlayback();
        traceIndex = Number(traceAttr) || 0;
        render();
      } else if (insert !== undefined) {
        const ta = container.querySelector(".apz-code-input");
        if (ta && !ta.disabled) {
          const val = ta.value;
          const prefix = val.length > 0 && !val.endsWith("\n") ? "\n" : "";
          const nextCode = val + prefix + insert + "\n";
          engine.step(state, { type: "setProgram", code: nextCode });
          render();
          const newTa = container.querySelector(".apz-code-input");
          if (newTa) {
            newTa.focus();
            newTa.setSelectionRange(newTa.value.length, newTa.value.length);
          }
        }
      }
      return;
    }

    // Secret / Bonus actions
    if (act === "local-hint") {
      showSecretHint();
      return;
    }
    if (act === "same-seed") {
      resetSecret(state.seed);
      return;
    }
    if (act === "new-seed") {
      resetSecret(((state.seed * 1664525 + 1013904223) >>> 0) || 1);
      return;
    }
    if (dir) {
      dispatchSecret(dir);
      return;
    }
    if (id === "secret" && starX !== undefined && starY !== undefined) {
      const tx = Number(starX);
      const ty = Number(starY);
      while (state.cursor.x < tx) engine.step(state, "right");
      while (state.cursor.x > tx) engine.step(state, "left");
      while (state.cursor.y < ty) engine.step(state, "down");
      while (state.cursor.y > ty) engine.step(state, "up");
      dispatchSecret("interact");
      return;
    }
    if (id === "bonus" && sectorX !== undefined && sectorY !== undefined) {
      const tx = Number(sectorX);
      const ty = Number(sectorY);
      const dx = tx - state.courier.x;
      const dy = ty - state.courier.y;
      if (dx === 0 && dy === 0) {
        dispatchSecret("interact");
      } else if (Math.abs(dx) >= Math.abs(dy)) {
        dispatchSecret(dx > 0 ? "right" : "left");
      } else {
        dispatchSecret(dy > 0 ? "down" : "up");
      }
    }
  }

  function handleInput(e) {
    if (destroyed || suspended) return;
    const t = e.target;
    if (id === "math" && t.classList?.contains("apz-math-input")) {
      engine.step(state, { type: "setInput", value: t.value });
    } else if (id === "code" && t.classList?.contains("apz-code-input")) {
      engine.step(state, { type: "setProgram", code: t.value });
      const meta = container.querySelector(".apz-code-meta span:last-child");
      if (meta) {
        const lines = t.value
          ? t.value.split(/\r?\n/).filter((l) => l.replace(/(?:#|\/\/).*$/, "").trim().length > 0).length
          : 0;
        meta.textContent = `Lines ${lines}/${state.code.maxLines}`;
      }
    }
  }

  function handleSubmit(e) {
    if (destroyed || suspended) return;
    if (id === "math" && e.target.dataset?.act === "math-form") {
      e.preventDefault();
      const inp = container.querySelector(".apz-math-input");
      dispatchChallenge({ type: "submit", answer: inp ? inp.value : state.math.input });
    }
  }

  function handleKeyDown(e) {
    if (destroyed || suspended) return;
    const target = e.target;

    if (id === "code" && target.classList?.contains("apz-code-input")) {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        dispatchChallenge({ type: "run", code: target.value });
      }
      return;
    }

    if (id === "math" && target.classList?.contains("apz-math-input")) {
      return;
    }

    if (engine.group === "secret" && state.status === "playing") {
      const keyMap = {
        ArrowUp: "up",
        w: "up",
        W: "up",
        ArrowDown: "down",
        s: "down",
        S: "down",
        ArrowLeft: "left",
        a: "left",
        A: "left",
        ArrowRight: "right",
        d: "right",
        D: "right",
        " ": "interact",
        Enter: "interact",
        ".": "interact",
      };
      const action = keyMap[e.key];
      if (action) {
        // Avoid double-triggering Space/Enter when a button already has focus
        if ((e.key === " " || e.key === "Enter") && target.tagName === "BUTTON") {
          return;
        }
        e.preventDefault();
        dispatchSecret(action);
      }
    }
  }

  container.addEventListener("click", handleClick);
  container.addEventListener("input", handleInput);
  container.addEventListener("submit", handleSubmit);
  container.addEventListener("keydown", handleKeyDown);

  render();

  return {
    snapshot() {
      return cloneState(state);
    },
    suspend() {
      if (destroyed || suspended) return;
      suspended = true;
      wasPlayingBeforeSuspend = tracePlaying;
      stopTracePlayback();
      container.classList.add("is-suspended");
      container.setAttribute("aria-disabled", "true");
    },
    resume() {
      if (destroyed || !suspended) return;
      suspended = false;
      container.classList.remove("is-suspended");
      container.removeAttribute("aria-disabled");
      if (wasPlayingBeforeSuspend && id === "code") {
        wasPlayingBeforeSuspend = false;
        startTracePlayback(false);
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopTracePlayback();
      container.removeEventListener("click", handleClick);
      container.removeEventListener("input", handleInput);
      container.removeEventListener("submit", handleSubmit);
      container.removeEventListener("keydown", handleKeyDown);
      root.innerHTML = "";
    },
  };
}
