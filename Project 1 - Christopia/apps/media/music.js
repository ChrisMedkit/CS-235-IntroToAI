import { tracks, stations, synthesize } from "./soundtrack.js";

export const SKINS = Object.freeze([
  Object.freeze({
    id: "win98-classic",
    label: "Win98 Classic",
    vfdFg: "#6eff9f",
    vfdDim: "#2b7a4b",
    vfdAmber: "#ffcf5c",
    vfdPeak: "#ff5e5e",
  }),
  Object.freeze({
    id: "christopia-glass",
    label: "Christopia Glass",
    vfdFg: "#64f0ff",
    vfdDim: "#1e738a",
    vfdAmber: "#ffe26a",
    vfdPeak: "#ff6b9d",
  }),
  Object.freeze({
    id: "hifi-graphite",
    label: "Hi-Fi Graphite",
    vfdFg: "#ffb84d",
    vfdDim: "#7d561c",
    vfdAmber: "#ffe08a",
    vfdPeak: "#ff5252",
  }),
  Object.freeze({
    id: "cyber-mint",
    label: "Cyber Mint",
    vfdFg: "#7efce0",
    vfdDim: "#267565",
    vfdAmber: "#f9ff78",
    vfdPeak: "#ff77aa",
  }),
]);

const SKIN_MAP = new Map(SKINS.map((s) => [s.id, s]));

/**
 * Format seconds as MM:SS.
 * @param {number} seconds
 * @returns {string}
 */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Group soundtrack tracks into virtual CDs by album.
 * @returns {Array<{id: string, name: string, artKey: string, trackIds: string[]}>}
 */
export function getVirtualCds() {
  const byAlbum = new Map();
  for (const track of tracks) {
    if (!byAlbum.has(track.album)) {
      byAlbum.set(track.album, []);
    }
    byAlbum.get(track.album).push(track.id);
  }
  const cds = [];
  let idx = 0;
  for (const [album, trackIds] of byAlbum.entries()) {
    cds.push({
      id: `cd-${idx + 1}`,
      name: album,
      artKey: idx === 0 ? "disc-neon" : "disc-astral",
      trackIds,
    });
    idx += 1;
  }
  return cds;
}

const ART_THEMES = {
  "disc-neon": { bg1: "#12092e", bg2: "#ff4fa3", accent: "#58f6ff", ring: "#ffd166" },
  "disc-astral": { bg1: "#070b24", bg2: "#24478f", accent: "#9be7ff", ring: "#d4a5ff" },
  "neon-campus-fm": { bg1: "#0c1d3d", bg2: "#00b4d8", accent: "#ffe66d", ring: "#ff6b6b" },
  "astral-observatory-fm": { bg1: "#150e2e", bg2: "#5a32a3", accent: "#7efce0", ring: "#f8b4ff" },
  "deep-focus-radio": { bg1: "#0e241f", bg2: "#1b6b59", accent: "#a8ffcb", ring: "#70d6ff" },
  "christopia-all-stars": { bg1: "#291408", bg2: "#c95b12", accent: "#ffe169", ring: "#ff8fa3" },
  local: { bg1: "#2b2f36", bg2: "#6b7380", accent: "#d9e2ec", ring: "#9fb3c8" },
};

function renderDiscArtSvg(artKey) {
  const theme = ART_THEMES[artKey] || ART_THEMES["disc-neon"];
  const isRadio = artKey in ART_THEMES && artKey.includes("-");
  const isLocal = artKey === "local";

  return `
    <svg class="music-deck__art-svg" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="cd-${artKey}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${theme.bg1}" />
          <stop offset="100%" stop-color="${theme.bg2}" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="#101216" />
      <g class="music-deck__disc-spin">
        <circle cx="32" cy="32" r="28" fill="url(#cd-${artKey})" stroke="${theme.accent}" stroke-width="1.5" />
        <circle cx="32" cy="32" r="22" fill="none" stroke="${theme.ring}" stroke-width="0.9" stroke-dasharray="6 4" opacity="0.8" />
        ${
          isLocal
            ? `<line x1="14" y1="22" x2="50" y2="22" stroke="#ffffff" stroke-width="1.5" opacity="0.6" />
               <line x1="16" y1="42" x2="48" y2="42" stroke="#ffffff" stroke-width="1.5" opacity="0.45" />`
            : isRadio && !artKey.startsWith("disc-")
              ? `<path d="M18 38 Q32 22 46 38" fill="none" stroke="${theme.accent}" stroke-width="2" />
                 <path d="M23 42 Q32 30 41 42" fill="none" stroke="${theme.ring}" stroke-width="1.8" />
                 <circle cx="32" cy="18" r="3" fill="${theme.accent}" />`
              : `<polygon points="32,10 38,26 54,32 38,38 32,54 26,38 10,32 26,26" fill="none" stroke="${theme.accent}" stroke-width="1.3" opacity="0.85" />`
        }
        <circle cx="32" cy="32" r="9" fill="#d4d0c8" stroke="#111111" stroke-width="1" />
        <circle cx="32" cy="32" r="4" fill="#101216" />
      </g>
    </svg>
  `.trim();
}

function getTrackById(id) {
  return tracks.find((t) => t.id === id) || null;
}

/**
 * Mount the Win98 Hi-Fi Music Deck inside Media Center's Music tab.
 * @param {{ root: HTMLElement, notify?: (msg: string) => void }} options
 * @returns {{ suspend: () => void, resume: () => void, destroy: () => void }}
 */
export function mount({ root, notify } = {}) {
  if (!root) {
    throw new Error("music.mount requires a root element.");
  }

  const sendNotice = (msg) => {
    if (typeof notify === "function" && msg) {
      notify(String(msg));
    }
  };

  const virtualCds = getVirtualCds();
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  // State
  let destroyed = false;
  let isSuspended = false;
  let playbackState = "stopped"; // "stopped" | "loading" | "playing" | "paused"
  let currentSkinId = "win98-classic";
  let activeLibraryTab = "cds"; // "cds" | "stations" | "queue"
  let activeSourceType = "cd"; // "cd" | "station" | "local"
  let activeSourceId = virtualCds[0]?.id || "";
  let queue = (virtualCds[0]?.trackIds || [])
    .map((id) => trackMap.get(id))
    .filter(Boolean)
    .map((t) => ({ ...t, isLocal: false, artKey: virtualCds[0]?.artKey || "disc-neon" }));
  let currentIndex = queue.length > 0 ? 0 : -1;
  let volume = 0.8;
  let isMuted = false;
  let isSeeking = false;
  let loadGeneration = 0;
  let synthAbortController = null;
  let rafId = null;

  // Resource registries for guaranteed cleanup on destroy()
  const objectUrls = new Set();
  const synthUrlCache = new Map();
  const uiAbortController = new AbortController();
  const { signal: uiSignal } = uiAbortController;

  // Audio elements & Web Audio graph (AudioContext created only on user gesture)
  const AudioElemCtor = globalThis.Audio || (() => root.ownerDocument.createElement("audio"));
  const audioEl = new AudioElemCtor();
  audioEl.preload = "metadata";

  let audioCtx = null;
  let sourceNode = null;
  let analyserNode = null;
  let gainNode = null;
  let freqData = null;
  const peakCaps = new Float32Array(16);

  const doc = root.ownerDocument || globalThis.document;
  const reducedMotionQuery =
    typeof globalThis.matchMedia === "function"
      ? globalThis.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  function prefersReducedMotion() {
    const docSetting = doc?.documentElement?.dataset?.reducedMotion;
    if (docSetting === "true") return true;
    if (docSetting === "false") return false;
    return Boolean(reducedMotionQuery?.matches);
  }

  // Build DOM
  root.innerHTML = "";
  const deck = root.ownerDocument.createElement("section");
  deck.className = "music-deck";
  deck.dataset.skin = currentSkinId;
  deck.dataset.state = playbackState;
  deck.setAttribute("aria-label", "Christopia Hi-Fi Music Deck");
  deck.tabIndex = -1;

  deck.innerHTML = `
    <div class="music-deck__hardware">
      <div class="music-deck__badge-row">
        <span class="music-deck__brand">
          <span class="music-deck__led" aria-hidden="true"></span>
          <span>CHRISTOPIA HI-FI DECK 98</span>
        </span>
        <div class="music-deck__top-tools">
          <label class="music-deck__skin-label" for="music-skin-select">Skin:</label>
          <select id="music-skin-select" class="music-deck__select" data-role="skin" aria-label="Player skin">
            ${SKINS.map((s) => `<option value="${s.id}">${s.label}</option>`).join("")}
          </select>
          <button type="button" class="music-deck__btn" data-action="open-local" aria-label="Open local audio files">
            Open Audio...
          </button>
          <input type="file" class="music-deck__file-input" data-role="file-input" accept="audio/*" multiple aria-label="Choose local audio files" />
        </div>
      </div>

      <div class="music-deck__display-bay">
        <div class="music-deck__art-frame" data-role="art"></div>
        <div class="music-deck__vfd" aria-live="polite">
          <div class="music-deck__vfd-top">
            <span class="music-deck__time" data-role="time">00:00 / 00:00</span>
            <span class="music-deck__status-pill" data-role="status">STOPPED</span>
          </div>
          <div class="music-deck__track-title" data-role="title">No track selected</div>
          <div class="music-deck__track-meta" data-role="meta">Select a Virtual CD, Radio Station, or Local Audio</div>
          <div class="music-deck__spectrum-wrap">
            <canvas class="music-deck__spectrum" data-role="spectrum" width="240" height="36" aria-label="Audio frequency spectrum"></canvas>
          </div>
        </div>
      </div>

      <div class="music-deck__seek-row">
        <input
          type="range"
          class="music-deck__range"
          data-role="seek"
          min="0"
          max="100"
          step="0.1"
          value="0"
          aria-label="Seek track position"
        />
      </div>

      <div class="music-deck__controls">
        <div class="music-deck__transport" role="group" aria-label="Playback controls">
          <button type="button" class="music-deck__btn" data-action="prev" aria-label="Previous track" title="Previous (P)">|&lt;&lt;</button>
          <button type="button" class="music-deck__btn music-deck__btn--primary" data-action="play-pause" aria-label="Play" title="Play / Pause (Space)">&#9654; Play</button>
          <button type="button" class="music-deck__btn" data-action="stop" aria-label="Stop" title="Stop (S)">&#9632;</button>
          <button type="button" class="music-deck__btn" data-action="next" aria-label="Next track" title="Next (N)">&gt;&gt;|</button>
        </div>

        <div class="music-deck__volume-group">
          <button type="button" class="music-deck__btn" data-action="mute" aria-pressed="false" aria-label="Mute audio" title="Mute (M)">Mute</button>
          <input
            type="range"
            class="music-deck__range"
            data-role="volume"
            min="0"
            max="100"
            step="1"
            value="80"
            aria-label="Volume"
          />
          <span class="music-deck__volume-pct" data-role="volume-pct">80%</span>
        </div>
      </div>
    </div>

    <div class="music-deck__library">
      <div class="music-deck__tabs" role="tablist" aria-label="Music sources">
        <button type="button" role="tab" class="music-deck__tab" data-tab="cds" aria-selected="true">Virtual CDs</button>
        <button type="button" role="tab" class="music-deck__tab" data-tab="stations" aria-selected="false">Radio Stations (4)</button>
        <button type="button" role="tab" class="music-deck__tab" data-tab="queue" aria-selected="false">Queue (<span data-role="queue-count">0</span>)</button>
      </div>
      <div class="music-deck__panel" data-role="panel" tabindex="0" aria-label="Source and queue list"></div>
    </div>
  `;

  root.appendChild(deck);

  // Element refs
  const skinSelect = deck.querySelector('[data-role="skin"]');
  const fileInput = deck.querySelector('[data-role="file-input"]');
  const artFrame = deck.querySelector('[data-role="art"]');
  const timeEl = deck.querySelector('[data-role="time"]');
  const statusEl = deck.querySelector('[data-role="status"]');
  const titleEl = deck.querySelector('[data-role="title"]');
  const metaEl = deck.querySelector('[data-role="meta"]');
  const spectrumCanvas = deck.querySelector('[data-role="spectrum"]');
  const seekInput = deck.querySelector('[data-role="seek"]');
  const playPauseBtn = deck.querySelector('[data-action="play-pause"]');
  const stopBtn = deck.querySelector('[data-action="stop"]');
  const prevBtn = deck.querySelector('[data-action="prev"]');
  const nextBtn = deck.querySelector('[data-action="next"]');
  const muteBtn = deck.querySelector('[data-action="mute"]');
  const volumeInput = deck.querySelector('[data-role="volume"]');
  const volumePctEl = deck.querySelector('[data-role="volume-pct"]');
  const queueCountEl = deck.querySelector('[data-role="queue-count"]');
  const panelEl = deck.querySelector('[data-role="panel"]');
  const tabBtns = Array.from(deck.querySelectorAll("[data-tab]"));

  function currentTrack() {
    if (currentIndex < 0 || currentIndex >= queue.length) return null;
    return queue[currentIndex];
  }

  function abortActiveSynthesis() {
    if (synthAbortController) {
      synthAbortController.abort();
      synthAbortController = null;
    }
  }

  function cancelSpectrumLoop() {
    if (rafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
      globalThis.cancelAnimationFrame(rafId);
    }
    rafId = null;
  }

  function applyAudioGain() {
    const effectiveVol = isMuted ? 0 : volume;
    if (gainNode) {
      gainNode.gain.value = effectiveVol;
    } else {
      audioEl.volume = effectiveVol;
    }
    audioEl.muted = isMuted;
  }

  async function ensureAudioGraphOnGesture() {
    if (destroyed || isSuspended) return false;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) {
      applyAudioGain();
      return true;
    }

    if (!audioCtx) {
      audioCtx = new AudioCtx();
      if (typeof audioCtx.createMediaElementSource === "function") {
        sourceNode = audioCtx.createMediaElementSource(audioEl);
        analyserNode = audioCtx.createAnalyser();
        analyserNode.fftSize = 64;
        analyserNode.smoothingTimeConstant = 0.78;
        gainNode = audioCtx.createGain();
        sourceNode.connect(analyserNode);
        analyserNode.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        freqData = new Uint8Array(analyserNode.frequencyBinCount);
      }
    }

    applyAudioGain();
    if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
      await audioCtx.resume();
    }
    return true;
  }

  function drawSpectrumFrame(forceClear = false) {
    const ctx = spectrumCanvas?.getContext?.("2d");
    if (!ctx) return;

    const w = spectrumCanvas.width || 240;
    const h = spectrumCanvas.height || 36;
    const skin = SKIN_MAP.get(currentSkinId) || SKINS[0];
    ctx.clearRect(0, 0, w, h);

    const bars = 16;
    const gap = 3;
    const barW = Math.max(4, Math.floor((w - gap * (bars - 1)) / bars));
    const offsetX = Math.floor((w - (barW * bars + gap * (bars - 1))) / 2);

    if (!forceClear && analyserNode && freqData && playbackState === "playing") {
      analyserNode.getByteFrequencyData(freqData);
    }

    for (let i = 0; i < bars; i++) {
      let level = 0;
      if (!forceClear && playbackState === "playing" && freqData && freqData.length > 0) {
        const binIndex = Math.min(freqData.length - 1, Math.floor((i * freqData.length) / bars));
        level = freqData[binIndex] / 255;
      }

      if (level >= peakCaps[i]) {
        peakCaps[i] = level;
      } else {
        peakCaps[i] = Math.max(0, peakCaps[i] - 0.035);
      }

      const barH = Math.max(2, Math.round(level * (h - 6)));
      const x = offsetX + i * (barW + gap);
      const y = h - barH;

      ctx.fillStyle = level > 0.72 ? skin.vfdAmber : skin.vfdFg;
      ctx.fillRect(x, y, barW, barH);

      if (peakCaps[i] > 0.05 && !forceClear) {
        const peakY = Math.max(1, h - Math.round(peakCaps[i] * (h - 6)) - 2);
        ctx.fillStyle = skin.vfdPeak;
        ctx.fillRect(x, peakY, barW, 2);
      }
    }
  }

  function startSpectrumLoop() {
    cancelSpectrumLoop();
    if (destroyed || isSuspended || playbackState !== "playing" || prefersReducedMotion()) {
      if (prefersReducedMotion()) {
        peakCaps.fill(0);
      }
      drawSpectrumFrame(playbackState !== "playing" || prefersReducedMotion());
      return;
    }

    const tick = () => {
      if (destroyed || isSuspended || playbackState !== "playing" || prefersReducedMotion()) {
        rafId = null;
        if (!destroyed && prefersReducedMotion()) {
          peakCaps.fill(0);
          drawSpectrumFrame(true);
        }
        return;
      }
      drawSpectrumFrame(false);
      if (typeof globalThis.requestAnimationFrame === "function") {
        rafId = globalThis.requestAnimationFrame(tick);
      }
    };

    if (typeof globalThis.requestAnimationFrame === "function") {
      rafId = globalThis.requestAnimationFrame(tick);
    } else {
      drawSpectrumFrame(false);
    }
  }

  function syncReducedMotion() {
    if (destroyed) return;
    if (prefersReducedMotion()) {
      cancelSpectrumLoop();
      peakCaps.fill(0);
      drawSpectrumFrame(true);
    } else if (!isSuspended && playbackState === "playing" && rafId === null) {
      startSpectrumLoop();
    }
  }

  function updateTimeDisplay() {
    const track = currentTrack();
    const cur = Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0;
    const dur =
      Number.isFinite(audioEl.duration) && audioEl.duration > 0
        ? audioEl.duration
        : track?.duration || 0;

    timeEl.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
    if (!isSeeking) {
      seekInput.max = dur > 0 ? String(dur) : "100";
      seekInput.value = dur > 0 ? String(Math.min(cur, dur)) : "0";
      seekInput.disabled = !track || dur <= 0 || playbackState === "loading";
    }
  }

  function updateTransportUi() {
    const track = currentTrack();
    deck.dataset.state = playbackState;

    const labels = {
      stopped: "STOPPED",
      loading: "SYNTHESIZING",
      playing: "PLAYING",
      paused: "PAUSED",
    };
    statusEl.textContent = labels[playbackState] || "STOPPED";

    if (playbackState === "playing") {
      playPauseBtn.innerHTML = "&#10074;&#10074; Pause";
      playPauseBtn.setAttribute("aria-label", "Pause");
    } else {
      playPauseBtn.innerHTML = "&#9654; Play";
      playPauseBtn.setAttribute("aria-label", "Play");
    }

    const hasQueue = queue.length > 0;
    playPauseBtn.disabled = !hasQueue;
    stopBtn.disabled = !hasQueue || (playbackState === "stopped" && audioEl.currentTime === 0);
    prevBtn.disabled = queue.length <= 1;
    nextBtn.disabled = queue.length <= 1;

    if (track) {
      titleEl.textContent = track.title;
      metaEl.textContent = `${track.artist} — ${track.album} (${track.genre})`;
      artFrame.innerHTML = renderDiscArtSvg(track.artKey || "disc-neon");
    } else {
      titleEl.textContent = "No track selected";
      metaEl.textContent = "Select a Virtual CD, Radio Station, or Local Audio";
      artFrame.innerHTML = renderDiscArtSvg("disc-neon");
    }

    muteBtn.setAttribute("aria-pressed", String(isMuted));
    muteBtn.textContent = isMuted ? "Unmute" : "Mute";
    const pct = Math.round(volume * 100);
    volumeInput.value = String(pct);
    volumePctEl.textContent = `${isMuted ? 0 : pct}%`;
    queueCountEl.textContent = String(queue.length);

    updateTimeDisplay();
  }

  function escapeHtml(text) {
    return String(text ?? "").replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        case "'":
          return "&#39;";
        default:
          return ch;
      }
    });
  }

  function renderPanel() {
    for (const btn of tabBtns) {
      const selected = btn.dataset.tab === activeLibraryTab;
      btn.setAttribute("aria-selected", String(selected));
    }

    if (activeLibraryTab === "cds") {
      panelEl.innerHTML = `
        <div class="music-deck__source-grid">
          ${virtualCds
            .map((cd) => {
              const isCurrent = activeSourceType === "cd" && activeSourceId === cd.id;
              return `
                <button type="button" class="music-deck__source-card" data-select-cd="${escapeHtml(cd.id)}" aria-current="${isCurrent}">
                  <span class="music-deck__source-thumb">${renderDiscArtSvg(cd.artKey)}</span>
                  <span class="music-deck__source-info">
                    <span class="music-deck__source-name">${escapeHtml(cd.name)}</span>
                    <span class="music-deck__source-sub">${cd.trackIds.length} tracks • Virtual CD</span>
                  </span>
                </button>
              `;
            })
            .join("")}
        </div>
      `;
      return;
    }

    if (activeLibraryTab === "stations") {
      panelEl.innerHTML = `
        <div class="music-deck__source-grid">
          ${stations
            .map((st) => {
              const isCurrent = activeSourceType === "station" && activeSourceId === st.id;
              return `
                <button type="button" class="music-deck__source-card" data-select-station="${escapeHtml(st.id)}" aria-current="${isCurrent}">
                  <span class="music-deck__source-thumb">${renderDiscArtSvg(st.id)}</span>
                  <span class="music-deck__source-info">
                    <span class="music-deck__source-name">${escapeHtml(st.name)}</span>
                    <span class="music-deck__source-sub">${st.trackIds.length} tracks • Offline Radio</span>
                  </span>
                </button>
              `;
            })
            .join("")}
        </div>
      `;
      return;
    }

    // Queue tab
    if (queue.length === 0) {
      panelEl.innerHTML = `<div class="music-deck__empty">Queue is empty. Pick a Virtual CD, Radio Station, or Open Audio.</div>`;
      return;
    }

    panelEl.innerHTML = `
      <ol class="music-deck__queue-list">
        ${queue
          .map(
            (item, idx) => `
          <li class="music-deck__queue-item" data-active="${idx === currentIndex}">
            <button type="button" class="music-deck__queue-btn" data-queue-index="${idx}">
              <span class="music-deck__queue-name">${idx + 1}. ${escapeHtml(item.title)}</span>
              <span class="music-deck__queue-dur">${item.duration > 0 ? formatTime(item.duration) : "LOCAL"}</span>
            </button>
            ${
              item.isLocal
                ? `<button type="button" class="music-deck__queue-remove" data-remove-index="${idx}" aria-label="Remove ${escapeHtml(item.title)}">&times;</button>`
                : ""
            }
          </li>
        `,
          )
          .join("")}
      </ol>
    `;
  }

  async function loadAndPlayIndex(index, { autoplay = true } = {}) {
    if (destroyed || index < 0 || index >= queue.length) return;

    currentIndex = index;
    const track = queue[index];
    loadGeneration += 1;
    const gen = loadGeneration;
    abortActiveSynthesis();
    cancelSpectrumLoop();
    audioEl.pause();

    if (autoplay) {
      await ensureAudioGraphOnGesture();
      if (destroyed || isSuspended || gen !== loadGeneration) return;
    }

    if (track.isLocal && track.srcUrl) {
      audioEl.src = track.srcUrl;
      audioEl.currentTime = 0;
      if (autoplay) {
        try {
          await audioEl.play();
          if (destroyed || isSuspended || gen !== loadGeneration) {
            audioEl.pause();
            return;
          }
          playbackState = "playing";
          startSpectrumLoop();
        } catch {
          playbackState = "paused";
          sendNotice("Press Play to start local audio.");
        }
      } else {
        playbackState = "stopped";
      }
      updateTransportUi();
      renderPanel();
      return;
    }

    // Procedural soundtrack synthesis via ./soundtrack.js
    let url = synthUrlCache.get(track.id);
    if (!url) {
      playbackState = "loading";
      updateTransportUi();
      renderPanel();

      const controller = new AbortController();
      synthAbortController = controller;
      try {
        const blob = await synthesize(track.id, controller.signal);
        if (destroyed || isSuspended || gen !== loadGeneration || controller.signal.aborted) {
          return;
        }
        url = URL.createObjectURL(blob);
        objectUrls.add(url);
        synthUrlCache.set(track.id, url);
      } catch (err) {
        if (err?.name === "AbortError" || destroyed || gen !== loadGeneration) {
          return;
        }
        playbackState = "stopped";
        updateTransportUi();
        sendNotice(`Could not synthesize "${track.title}".`);
        return;
      } finally {
        if (synthAbortController === controller) {
          synthAbortController = null;
        }
      }
    }

    if (destroyed || isSuspended || gen !== loadGeneration) return;

    audioEl.src = url;
    audioEl.currentTime = 0;

    if (autoplay) {
      try {
        await audioEl.play();
        if (destroyed || isSuspended || gen !== loadGeneration) {
          audioEl.pause();
          return;
        }
        playbackState = "playing";
        startSpectrumLoop();
      } catch {
        playbackState = "paused";
        sendNotice("Audio playback requires a user gesture.");
      }
    } else {
      playbackState = "stopped";
    }

    updateTransportUi();
    renderPanel();
  }

  async function togglePlayPause() {
    if (destroyed || isSuspended || queue.length === 0) return;
    await ensureAudioGraphOnGesture();

    if (playbackState === "playing") {
      audioEl.pause();
      playbackState = "paused";
      cancelSpectrumLoop();
      drawSpectrumFrame(true);
      updateTransportUi();
      return;
    }

    if (playbackState === "paused" && audioEl.src) {
      try {
        await audioEl.play();
        if (!destroyed && !isSuspended) {
          playbackState = "playing";
          startSpectrumLoop();
          updateTransportUi();
        }
      } catch {
        sendNotice("Audio playback was blocked by the browser.");
      }
      return;
    }

    const idx = currentIndex >= 0 ? currentIndex : 0;
    await loadAndPlayIndex(idx, { autoplay: true });
  }

  function stopPlayback() {
    if (destroyed) return;
    loadGeneration += 1;
    abortActiveSynthesis();
    cancelSpectrumLoop();
    audioEl.pause();
    if (audioEl.src) {
      audioEl.currentTime = 0;
    }
    playbackState = "stopped";
    drawSpectrumFrame(true);
    updateTransportUi();
  }

  async function nextTrack(autoplay = true) {
    if (destroyed || queue.length === 0) return;
    const nextIdx = (currentIndex + 1) % queue.length;
    await loadAndPlayIndex(nextIdx, { autoplay });
  }

  async function prevTrack(autoplay = true) {
    if (destroyed || queue.length === 0) return;
    if (audioEl.currentTime > 3) {
      audioEl.currentTime = 0;
      updateTimeDisplay();
      return;
    }
    const prevIdx = (currentIndex - 1 + queue.length) % queue.length;
    await loadAndPlayIndex(prevIdx, { autoplay });
  }

  function selectVirtualCd(cdId, autoplay = true) {
    const cd = virtualCds.find((c) => c.id === cdId);
    if (!cd) return;
    activeSourceType = "cd";
    activeSourceId = cd.id;
    queue = cd.trackIds
      .map((id) => getTrackById(id))
      .filter(Boolean)
      .map((t) => ({ ...t, isLocal: false, artKey: cd.artKey }));
    currentIndex = queue.length > 0 ? 0 : -1;
    sendNotice(`Loaded ${cd.name}`);
    loadAndPlayIndex(0, { autoplay });
  }

  function selectStation(stationId, autoplay = true) {
    const st = stations.find((s) => s.id === stationId);
    if (!st) return;
    activeSourceType = "station";
    activeSourceId = st.id;
    queue = st.trackIds
      .map((id) => getTrackById(id))
      .filter(Boolean)
      .map((t) => ({ ...t, isLocal: false, artKey: st.id }));
    currentIndex = queue.length > 0 ? 0 : -1;
    sendNotice(`Tuned to ${st.name}`);
    loadAndPlayIndex(0, { autoplay });
  }

  function addLocalFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && f.size >= 0);
    if (files.length === 0) return;

    const added = files.map((file, i) => {
      const url = URL.createObjectURL(file);
      objectUrls.add(url);
      const cleanName = String(file.name || `Local Track ${i + 1}`).replace(/\.[^.]+$/, "");
      return {
        id: `local-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
        title: cleanName,
        artist: "Local Audio",
        album: "User Disc",
        genre: file.type || "Audio",
        duration: 0,
        srcUrl: url,
        isLocal: true,
        artKey: "local",
      };
    });

    const firstNewIdx = queue.length;
    queue = [...queue, ...added];
    activeSourceType = "local";
    activeLibraryTab = "queue";
    if (currentIndex < 0) currentIndex = firstNewIdx;
    sendNotice(`Added ${added.length} local audio file${added.length > 1 ? "s" : ""} to queue.`);
    renderPanel();
    loadAndPlayIndex(firstNewIdx, { autoplay: true });
  }

  // Event Listeners (all bound with uiSignal for clean destroy())
  skinSelect.addEventListener(
    "change",
    () => {
      currentSkinId = skinSelect.value;
      deck.dataset.skin = currentSkinId;
      drawSpectrumFrame(playbackState !== "playing");
    },
    { signal: uiSignal },
  );

  deck.addEventListener(
    "click",
    (e) => {
      const actionBtn = e.target.closest("[data-action]");
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        if (action === "play-pause") togglePlayPause();
        else if (action === "stop") stopPlayback();
        else if (action === "next") nextTrack(true);
        else if (action === "prev") prevTrack(true);
        else if (action === "mute") {
          isMuted = !isMuted;
          applyAudioGain();
          updateTransportUi();
        } else if (action === "open-local") {
          fileInput.click();
        }
        return;
      }

      const tabBtn = e.target.closest("[data-tab]");
      if (tabBtn) {
        activeLibraryTab = tabBtn.dataset.tab;
        renderPanel();
        return;
      }

      const cdBtn = e.target.closest("[data-select-cd]");
      if (cdBtn) {
        selectVirtualCd(cdBtn.dataset.selectCd, true);
        return;
      }

      const stBtn = e.target.closest("[data-select-station]");
      if (stBtn) {
        selectStation(stBtn.dataset.selectStation, true);
        return;
      }

      const qBtn = e.target.closest("[data-queue-index]");
      if (qBtn) {
        const idx = Number(qBtn.dataset.queueIndex);
        if (Number.isInteger(idx)) loadAndPlayIndex(idx, { autoplay: true });
        return;
      }

      const remBtn = e.target.closest("[data-remove-index]");
      if (remBtn) {
        const idx = Number(remBtn.dataset.removeIndex);
        const removed = queue[idx];
        if (!removed || !removed.isLocal) return;
        if (idx === currentIndex) stopPlayback();
        if (removed.srcUrl && objectUrls.has(removed.srcUrl)) {
          URL.revokeObjectURL(removed.srcUrl);
          objectUrls.delete(removed.srcUrl);
        }
        queue.splice(idx, 1);
        if (currentIndex > idx) currentIndex -= 1;
        if (currentIndex >= queue.length) currentIndex = queue.length - 1;
        updateTransportUi();
        renderPanel();
      }
    },
    { signal: uiSignal },
  );

  fileInput.addEventListener(
    "change",
    () => {
      addLocalFiles(fileInput.files);
      fileInput.value = "";
    },
    { signal: uiSignal },
  );

  volumeInput.addEventListener(
    "input",
    () => {
      volume = Math.max(0, Math.min(1, Number(volumeInput.value) / 100));
      if (volume > 0 && isMuted) isMuted = false;
      applyAudioGain();
      updateTransportUi();
    },
    { signal: uiSignal },
  );

  seekInput.addEventListener(
    "pointerdown",
    () => {
      isSeeking = true;
    },
    { signal: uiSignal },
  );

  seekInput.addEventListener(
    "input",
    () => {
      isSeeking = true;
      const target = Number(seekInput.value);
      if (Number.isFinite(target)) {
        const track = currentTrack();
        const dur = Number.isFinite(audioEl.duration) ? audioEl.duration : track?.duration || 0;
        timeEl.textContent = `${formatTime(target)} / ${formatTime(dur)}`;
      }
    },
    { signal: uiSignal },
  );

  seekInput.addEventListener(
    "change",
    () => {
      isSeeking = false;
      const target = Number(seekInput.value);
      if (Number.isFinite(target) && audioEl.src) {
        audioEl.currentTime = target;
      }
      updateTimeDisplay();
    },
    { signal: uiSignal },
  );

  deck.addEventListener(
    "keydown",
    (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key === " " || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        stopPlayback();
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        nextTrack(true);
      } else if (e.key.toLowerCase() === "p") {
        e.preventDefault();
        prevTrack(true);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        isMuted = !isMuted;
        applyAudioGain();
        updateTransportUi();
      }
    },
    { signal: uiSignal },
  );

  audioEl.addEventListener(
    "timeupdate",
    () => {
      if (!destroyed) updateTimeDisplay();
    },
    { signal: uiSignal },
  );

  audioEl.addEventListener(
    "loadedmetadata",
    () => {
      if (destroyed) return;
      const track = currentTrack();
      if (track && track.isLocal && Number.isFinite(audioEl.duration)) {
        track.duration = audioEl.duration;
        renderPanel();
      }
      updateTimeDisplay();
    },
    { signal: uiSignal },
  );

  audioEl.addEventListener(
    "ended",
    () => {
      if (destroyed || isSuspended) return;
      nextTrack(true);
    },
    { signal: uiSignal },
  );

  let motionObserver = null;
  if (typeof globalThis.MutationObserver === "function" && doc?.documentElement) {
    motionObserver = new globalThis.MutationObserver(() => {
      syncReducedMotion();
    });
    try {
      motionObserver.observe(doc.documentElement, {
        attributes: true,
        attributeFilter: ["data-reduced-motion"],
      });
    } catch {
      motionObserver.disconnect();
      motionObserver = null;
    }
  }

  const onMediaQueryChange = () => {
    syncReducedMotion();
  };
  if (typeof reducedMotionQuery?.addEventListener === "function") {
    reducedMotionQuery.addEventListener("change", onMediaQueryChange, { signal: uiSignal });
  } else if (typeof reducedMotionQuery?.addListener === "function") {
    reducedMotionQuery.addListener(onMediaQueryChange);
  }

  // Initial render (no autoplay, no AudioContext created yet)
  updateTransportUi();
  renderPanel();
  drawSpectrumFrame(true);

  return {
    suspend() {
      if (destroyed || isSuspended) return;
      isSuspended = true;
      loadGeneration += 1;
      abortActiveSynthesis();
      cancelSpectrumLoop();
      if (!audioEl.paused) {
        audioEl.pause();
      }
      if (playbackState === "playing" || playbackState === "loading") {
        playbackState = "paused";
      }
      if (audioCtx && audioCtx.state === "running" && typeof audioCtx.suspend === "function") {
        audioCtx.suspend().catch(() => {});
      }
      drawSpectrumFrame(true);
      updateTransportUi();
    },

    resume() {
      if (destroyed) return;
      isSuspended = false;
      // Intentionally do NOT auto-restart playback or AudioContext on resume.
      updateTransportUi();
      renderPanel();
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      isSuspended = true;
      loadGeneration += 1;
      abortActiveSynthesis();
      cancelSpectrumLoop();
      uiAbortController.abort();
      if (motionObserver) {
        motionObserver.disconnect();
        motionObserver = null;
      }
      if (typeof reducedMotionQuery?.removeEventListener === "function") {
        reducedMotionQuery.removeEventListener("change", onMediaQueryChange);
      } else if (typeof reducedMotionQuery?.removeListener === "function") {
        reducedMotionQuery.removeListener(onMediaQueryChange);
      }

      audioEl.pause();
      audioEl.removeAttribute?.("src");
      if (typeof audioEl.load === "function") {
        audioEl.load();
      }

      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
      objectUrls.clear();
      synthUrlCache.clear();

      try {
        sourceNode?.disconnect();
        analyserNode?.disconnect();
        gainNode?.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
      if (audioCtx && typeof audioCtx.close === "function") {
        audioCtx.close().catch(() => {});
      }
      audioCtx = null;
      sourceNode = null;
      analyserNode = null;
      gainNode = null;
      freqData = null;

      root.innerHTML = "";
    },
  };
}
