import { createPlayback } from "./playback.js";
import { createLabRenderer } from "./render.js";

const AUDIO_SAMPLE_RATE = 8000;

const LABS_BY_CATEGORY = {
  math: null,
  cs: null,
};

async function loadCategoryLabs(category) {
  const cat = category === "cs" ? "cs" : "math";
  if (LABS_BY_CATEGORY[cat]) return LABS_BY_CATEGORY[cat];
  const mod = cat === "cs" ? await import("./cs-catalog.js") : await import("./math-catalog.js");
  LABS_BY_CATEGORY[cat] = mod.labs;
  return mod.labs;
}

function getDefaultLabId(category) {
  const list = LABS_BY_CATEGORY[category] || [];
  if (category === "math") {
    return list.find((lab) => lab.id === "transform")?.id ?? list[0]?.id ?? "";
  }
  return list[0]?.id ?? "";
}

function normalizeSeed(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.trunc(n));
}

function normalizeIndex(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.trunc(n));
}

function findLab(category, labId) {
  const list = LABS_BY_CATEGORY[category] || [];
  return list.find((lab) => lab.id === labId) ?? list[0] ?? null;
}

function initLabUI(initialCategory = null) {
  const picker = document.getElementById("lab-picker");
  const seedEl = document.getElementById("lab-seed");
  const inputEl = document.getElementById("lab-input");
  const descEl = document.getElementById("lab-description");
  const exampleBtn = document.getElementById("lab-example-btn");
  const formEl = document.getElementById("lab-form");

  const runBtn = document.getElementById("lab-run");
  const playBtn = document.getElementById("lab-play");
  const pauseBtn = document.getElementById("lab-pause");
  const stepBtn = document.getElementById("lab-step");
  const rewindBtn = document.getElementById("lab-rewind");
  const stopBtn = document.getElementById("lab-stop");
  const speedEl = document.getElementById("lab-speed");
  const progressEl = document.getElementById("lab-progress");
  const progressTextEl = document.getElementById("lab-progress-text");
  const statusEl = document.getElementById("lab-status");
  const errorEl = document.getElementById("lab-error");

  const audioBar = document.getElementById("lab-audio-bar");
  const audioBtn = document.getElementById("lab-audio-btn");
  const audioStatusEl = document.getElementById("lab-audio-status");

  const saveJsonBtn = document.getElementById("lab-save-json");
  const loadJsonBtn = document.getElementById("lab-load-json");
  const loadFileEl = document.getElementById("lab-load-file");

  const canvas = document.getElementById("lab-canvas");
  const tableWrap = document.getElementById("lab-table-wrap");
  const frameTitleEl = document.getElementById("lab-frame-title");
  const frameDetailEl = document.getElementById("lab-frame-detail");
  const viewModeEl = document.getElementById("lab-view-mode");
  const resetViewBtn = document.getElementById("lab-reset-view");
  const zoomInBtn = document.getElementById("lab-zoom-in");
  const zoomOutBtn = document.getElementById("lab-zoom-out");

  if (!picker || !seedEl || !inputEl || !formEl) return;

  const ac = new AbortController();
  const { signal } = ac;

  let activeCategory =
    initialCategory === "cs" || initialCategory === "math"
      ? initialCategory
      : document.body?.dataset?.labCategory === "cs"
        ? "cs"
        : "math";
  let currentIndex = 0;
  let currentTotal = 0;
  let currentFrame = null;
  let currentStatus = "stopped";
  let closed = false;
  let suspended = false;
  let lastExampleSeed = 0;
  let lastExampleText = "";
  let initialRunRaf = null;
  let initialRunCancelled = false;

  function cancelInitialRun() {
    initialRunCancelled = true;
    if (initialRunRaf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(initialRunRaf);
      initialRunRaf = null;
    }
  }

  let audioCtx = null;
  let activeAudioSource = null;

  const renderer = createLabRenderer({
    canvas,
    tableWrap,
    frameTitleEl,
    frameDetailEl,
    viewModeEl,
    resetViewBtn,
    zoomInBtn,
    zoomOutBtn,
  });

  function stopAudio() {
    if (activeAudioSource) {
      try {
        activeAudioSource.onended = null;
        activeAudioSource.stop();
        activeAudioSource.disconnect();
      } catch {
        // Ignore already-stopped source errors.
      }
      activeAudioSource = null;
    }
    if (audioStatusEl && currentFrame?.audio?.length) {
      audioStatusEl.textContent = `Audio ready (${currentFrame.audio.length} samples @ ${AUDIO_SAMPLE_RATE} Hz)`;
    }
  }

  function closeAudioContext() {
    stopAudio();
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  }

  function updateAudioBar(frame) {
    if (!audioBar || !audioBtn || !audioStatusEl) return;
    const samples = frame?.audio;
    const hasAudio =
      (Array.isArray(samples) || ArrayBuffer.isView(samples)) && samples.length > 0;
    audioBar.hidden = !hasAudio;
    if (hasAudio) {
      audioBtn.disabled = false;
      audioStatusEl.textContent = `Audio ready (${samples.length} samples @ ${AUDIO_SAMPLE_RATE} Hz)`;
    }
  }

  function playCurrentAudio() {
    if (closed || suspended) return;
    const samples = currentFrame?.audio;
    if (!samples || samples.length === 0) return;

    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) {
      if (audioStatusEl) audioStatusEl.textContent = "Web Audio API unavailable.";
      return;
    }

    stopAudio();
    if (!audioCtx || audioCtx.state === "closed") {
      audioCtx = new AudioCtx({ sampleRate: AUDIO_SAMPLE_RATE });
    }
    if (audioCtx.state === "suspended") {
      void audioCtx.resume().catch(() => {});
    }

    const buffer = audioCtx.createBuffer(1, samples.length, AUDIO_SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const v = Number(samples[i]);
      channel[i] = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
    }

    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    activeAudioSource = source;
    if (audioStatusEl) {
      audioStatusEl.textContent = `Playing ${samples.length} samples @ ${AUDIO_SAMPLE_RATE} Hz...`;
    }
    source.onended = () => {
      if (activeAudioSource === source) {
        activeAudioSource = null;
        if (audioStatusEl && currentFrame?.audio?.length) {
          audioStatusEl.textContent = `Audio ready (${currentFrame.audio.length} samples @ ${AUDIO_SAMPLE_RATE} Hz)`;
        }
      }
    };
    source.start();
  }

  function updateProgress(index, total) {
    currentIndex = total > 0 ? Math.max(0, Math.min(total - 1, index)) : 0;
    currentTotal = total;
    if (progressEl) {
      progressEl.max = Math.max(1, total);
      progressEl.value = total > 0 ? currentIndex + 1 : 0;
    }
    if (progressTextEl) {
      progressTextEl.textContent = total > 0 ? `${currentIndex + 1} / ${total}` : "0 / 0";
    }
  }

  function updateTransportButtons(status) {
    const hasFrames = currentTotal > 0;
    const isComputing = status === "computing";
    const isPlaying = status === "playing";
    if (runBtn) runBtn.disabled = isComputing;
    if (playBtn) playBtn.disabled = isComputing || isPlaying || !hasFrames;
    if (pauseBtn) pauseBtn.disabled = isComputing || !isPlaying;
    if (stepBtn) stepBtn.disabled = isComputing || !hasFrames || currentIndex >= currentTotal - 1;
    if (rewindBtn) rewindBtn.disabled = isComputing || !hasFrames;
    if (stopBtn) stopBtn.disabled = status === "stopped";
  }

  function populatePicker(category, selectedId) {
    const list = LABS_BY_CATEGORY[category] || [];
    picker.replaceChildren();
    for (const lab of list) {
      const opt = document.createElement("option");
      opt.value = lab.id;
      opt.textContent = lab.title;
      picker.appendChild(opt);
    }
    const resolved = findLab(category, selectedId);
    if (resolved) {
      picker.value = resolved.id;
      if (descEl) descEl.textContent = resolved.description || "";
    }
    return resolved;
  }

  const playback = createPlayback({
    onFrame(frame, index, total) {
      if (closed) return;
      stopAudio();
      currentFrame = frame;
      if (errorEl) errorEl.textContent = "";
      updateProgress(index, total);
      updateAudioBar(frame);
      renderer.renderFrame(frame);
      updateTransportButtons(currentStatus);
    },
    onStatus(nextStatus) {
      if (closed) return;
      currentStatus = nextStatus;
      if (statusEl) statusEl.textContent = `Status: ${nextStatus}`;
      if (nextStatus === "stopped") {
        stopAudio();
        currentFrame = null;
        updateProgress(0, 0);
        updateAudioBar(null);
        renderer.renderFrame(null);
      }
      updateTransportButtons(nextStatus);
    },
    onError(message) {
      if (closed) return;
      stopAudio();
      currentFrame = null;
      updateProgress(0, 0);
      updateAudioBar(null);
      renderer.renderFrame(null);
      if (errorEl) errorEl.textContent = String(message || "Simulation failed.");
      updateTransportButtons("stopped");
    },
  });

  function runCurrent(index = 0) {
    if (closed) return;
    cancelInitialRun();
    if (errorEl) errorEl.textContent = "";
    const lab = findLab(activeCategory, picker.value);
    if (!lab) return;
    const seed = normalizeSeed(seedEl.value);
    playback.run({
      category: activeCategory,
      labId: lab.id,
      input: inputEl.value,
      seed,
      index: normalizeIndex(index),
    });
  }

  function applyExample(seed, { run = false } = {}) {
    const lab = findLab(activeCategory, picker.value);
    if (!lab) return;
    const normalizedSeed = normalizeSeed(seed);
    const ex = typeof lab.example === "function" ? lab.example(normalizedSeed) : "";
    seedEl.value = String(normalizedSeed);
    inputEl.value = ex;
    lastExampleSeed = normalizedSeed;
    lastExampleText = ex;
    if (descEl) descEl.textContent = lab.description || "";
    if (run) runCurrent(0);
  }

  function readState() {
    const pbState = playback.getState();
    return {
      category: pbState?.category ?? activeCategory,
      labId: pbState?.labId ?? picker.value,
      input: inputEl.value,
      seed: normalizeSeed(seedEl.value),
      index: pbState?.index ?? currentIndex,
    };
  }

  function writeState(state) {
    if (closed || !state || typeof state !== "object") return readState();
    cancelInitialRun();

    const nextCategory =
      state.category === "math" || state.category === "cs" ? state.category : activeCategory;
    activeCategory = nextCategory;

    if (!LABS_BY_CATEGORY[nextCategory]) {
      return loadCategoryLabs(nextCategory).then(() => writeState(state));
    }

    const requestedLabId =
      typeof state.labId === "string" && state.labId.length > 0
        ? state.labId
        : getDefaultLabId(nextCategory);
    const lab = populatePicker(nextCategory, requestedLabId);
    const resolvedLabId = lab?.id ?? getDefaultLabId(nextCategory);

    const nextSeed = normalizeSeed(state.seed ?? 0);
    const nextInput =
      typeof state.input === "string"
        ? state.input
        : typeof lab?.example === "function"
          ? lab.example(nextSeed)
          : "";
    const nextIndex = normalizeIndex(state.index ?? 0);

    // Assign values directly without dispatching input/change events so desktop.js does not mark dirty.
    seedEl.value = String(nextSeed);
    inputEl.value = nextInput;
    lastExampleSeed = nextSeed;
    lastExampleText =
      typeof lab?.example === "function" ? lab.example(nextSeed) : nextInput;

    if (errorEl) errorEl.textContent = "";
    playback.run({
      category: nextCategory,
      labId: resolvedLabId,
      input: nextInput,
      seed: nextSeed,
      index: nextIndex,
    });

    return readState();
  }

  // Wire UI events
  picker.addEventListener(
    "change",
    () => {
      applyExample(seedEl.value, { run: true });
    },
    { signal },
  );

  seedEl.addEventListener(
    "change",
    () => {
      const nextSeed = normalizeSeed(seedEl.value);
      seedEl.value = String(nextSeed);
      if (inputEl.value === lastExampleText || inputEl.value.trim() === "") {
        applyExample(nextSeed, { run: false });
      } else {
        lastExampleSeed = nextSeed;
      }
    },
    { signal },
  );

  exampleBtn?.addEventListener(
    "click",
    () => {
      applyExample(seedEl.value, { run: true });
    },
    { signal },
  );

  formEl.addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      runCurrent(0);
    },
    { signal },
  );

  playBtn?.addEventListener("click", () => playback.play(), { signal });
  pauseBtn?.addEventListener("click", () => playback.pause(), { signal });
  stepBtn?.addEventListener("click", () => playback.step(), { signal });
  rewindBtn?.addEventListener("click", () => playback.rewind(), { signal });
  stopBtn?.addEventListener("click", () => playback.stop(), { signal });

  speedEl?.addEventListener(
    "change",
    () => {
      const mult = Number(speedEl.value);
      if (Number.isFinite(mult) && mult > 0) {
        playback.setSpeed(mult);
      }
    },
    { signal },
  );

  audioBtn?.addEventListener("click", playCurrentAudio, { signal });

  saveJsonBtn?.addEventListener(
    "click",
    () => {
      const payload = { version: 1, ...readState() };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `christopia-${payload.category}-${payload.labId || "lab"}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },
    { signal },
  );

  loadJsonBtn?.addEventListener(
    "click",
    () => {
      if (loadFileEl) {
        loadFileEl.value = "";
        loadFileEl.click();
      }
    },
    { signal },
  );

  loadFileEl?.addEventListener(
    "change",
    async () => {
      const file = loadFileEl.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== "object") {
          throw new Error("Invalid lab JSON file.");
        }
        writeState(parsed);
      } catch (error) {
        if (errorEl) {
          errorEl.textContent = error instanceof Error ? error.message : String(error);
        }
      }
    },
    { signal },
  );

  function suspend() {
    if (closed || suspended) return;
    suspended = true;
    playback.pause();
    stopAudio();
    renderer.setSuspended(true);
  }

  function resume() {
    if (closed) return;
    suspended = false;
    renderer.setSuspended(false);
  }

  function close() {
    if (closed) return;
    closed = true;
    cancelInitialRun();
    suspended = false;
    playback.destroy();
    closeAudioContext();
    renderer.destroy();
    ac.abort();
  }

  window.addEventListener(
    "pagehide",
    (e) => {
      if (e.persisted) suspend();
      else close();
    },
    { signal },
  );

  window.christopiaLab = {
    readState,
    writeState,
  };
  window.christopiaSuspend = suspend;
  window.christopiaResume = resume;
  window.christopiaClose = close;

  // Initialize default picker immediately and defer initial worker run until after first paint.
  const hydrateDefaultExample = () => {
    if (closed || initialRunCancelled) return;
    const defaultLabId = getDefaultLabId(activeCategory);
    populatePicker(activeCategory, defaultLabId);
    applyExample(0, { run: false });
    const startInitialRun = () => {
      initialRunRaf = null;
      if (closed || initialRunCancelled) return;
      runCurrent(0);
    };
    if (typeof requestAnimationFrame === "function") {
      initialRunRaf = requestAnimationFrame(startInitialRun);
    } else {
      startInitialRun();
    }
  };

  if (LABS_BY_CATEGORY[activeCategory]) {
    hydrateDefaultExample();
  } else {
    void loadCategoryLabs(activeCategory).then(hydrateDefaultExample);
  }
}

let labUiInitialized = false;
let manualInitScheduled = false;

/**
 * Initialize a Math or CS Lab page with a preloaded category catalog
 * (avoids a startup dynamic import round-trip while keeping ui.js category-agnostic).
 * @param {Array<object>} [catalog]
 * @param {"math"|"cs"} [category]
 */
export function initLabPage(catalog = null, category = null) {
  manualInitScheduled = true;
  const cat =
    category === "cs" || category === "math"
      ? category
      : typeof document !== "undefined" && document.body?.dataset?.labCategory === "cs"
        ? "cs"
        : "math";
  if (Array.isArray(catalog)) {
    LABS_BY_CATEGORY[cat] = catalog;
  }
  if (typeof document === "undefined") return;
  const start = () => {
    if (labUiInitialized) return;
    labUiInitialized = true;
    initLabUI(cat);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
}

if (typeof document !== "undefined") {
  const startFallback = () => {
    if (manualInitScheduled || labUiInitialized) return;
    labUiInitialized = true;
    initLabUI();
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startFallback, { once: true });
  } else {
    queueMicrotask(startFallback);
  }
}
