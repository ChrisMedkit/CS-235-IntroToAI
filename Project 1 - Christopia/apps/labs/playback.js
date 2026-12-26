/**
 * Deterministic, cancellable module-worker playback controller shared by Math & CS labs.
 */

const VALID_CATEGORIES = new Set(["math", "cs"]);
const DEFAULT_BASE_INTERVAL_MS = 500;

function defaultCreateWorker() {
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

function defaultClock() {
  return {
    setTimeout: (fn, delay) => globalThis.setTimeout(fn, delay),
    clearTimeout: (id) => globalThis.clearTimeout(id),
  };
}

/**
 * Create a playback controller that computes lab frames in a module Web Worker
 * and steps through them deterministically on a configurable clock.
 */
export function createPlayback({
  onFrame,
  onStatus,
  onError,
  createWorker = defaultCreateWorker,
  clock = defaultClock(),
  baseIntervalMs = DEFAULT_BASE_INTERVAL_MS,
} = {}) {
  if (
    typeof baseIntervalMs !== "number" ||
    !Number.isFinite(baseIntervalMs) ||
    baseIntervalMs <= 0
  ) {
    throw new RangeError("baseIntervalMs must be a finite positive number.");
  }

  let status = "stopped";
  let requestId = 0;
  let activeWorker = null;
  let timerId = null;
  let speed = 1;
  let destroyed = false;
  let current = null;

  function clearTimer() {
    if (timerId !== null) {
      clock.clearTimeout(timerId);
      timerId = null;
    }
  }

  function terminateWorker() {
    if (activeWorker) {
      activeWorker.terminate();
      activeWorker = null;
    }
  }

  function setStatus(nextStatus) {
    status = nextStatus;
    onStatus?.(nextStatus);
  }

  function emitFrame() {
    if (!current) return;
    onFrame?.(current.frames[current.index], current.index, current.frames.length);
  }

  function getStepDelayMs() {
    return Math.max(1, Math.round(baseIntervalMs / speed));
  }

  function onTick() {
    timerId = null;
    if (destroyed || status !== "playing" || !current) return;
    if (current.index >= current.frames.length - 1) {
      setStatus("ended");
      return;
    }
    current.index += 1;
    emitFrame();
    if (destroyed || status !== "playing" || !current) return;
    if (current.index >= current.frames.length - 1) {
      setStatus("ended");
    } else {
      scheduleNextTick();
    }
  }

  function scheduleNextTick() {
    clearTimer();
    timerId = clock.setTimeout(onTick, getStepDelayMs());
  }

  function run({ category, labId, input, seed, index = 0 } = {}) {
    if (destroyed) return;
    clearTimer();
    terminateWorker();
    requestId += 1;
    const myRequestId = requestId;
    current = null;

    if (!VALID_CATEGORIES.has(category)) {
      onError?.(`Unknown lab category: ${String(category)}`);
      setStatus("stopped");
      return;
    }
    if (typeof labId !== "string" || labId.length === 0) {
      onError?.("Lab id must be a non-empty string.");
      setStatus("stopped");
      return;
    }

    const requestedIndex = Number.isFinite(index) ? Math.max(0, Math.trunc(index)) : 0;
    setStatus("computing");
    if (destroyed || myRequestId !== requestId) return;

    let worker;
    try {
      worker = createWorker();
    } catch (error) {
      if (destroyed || myRequestId !== requestId) return;
      onError?.(error instanceof Error ? error.message : String(error));
      setStatus("stopped");
      return;
    }

    activeWorker = worker;

    worker.onmessage = (event) => {
      const data = event?.data ?? event;
      if (destroyed || myRequestId !== requestId) return;
      if (data?.requestId !== undefined && data.requestId !== myRequestId) return;

      terminateWorker();

      if (data?.error) {
        current = null;
        onError?.(String(data.error));
        setStatus("stopped");
        return;
      }

      const frames = data?.frames;
      if (!Array.isArray(frames) || frames.length === 0) {
        current = null;
        onError?.("Lab did not return any frames.");
        setStatus("stopped");
        return;
      }

      const clampedIndex = Math.max(0, Math.min(frames.length - 1, requestedIndex));
      current = {
        category,
        labId,
        input,
        seed,
        frames,
        index: clampedIndex,
      };
      emitFrame();
      if (destroyed || myRequestId !== requestId || !current) return;
      setStatus("paused");
    };

    worker.onerror = (event) => {
      if (destroyed || myRequestId !== requestId) return;
      terminateWorker();
      current = null;
      onError?.(event?.message || "Lab worker failed.");
      setStatus("stopped");
    };

    worker.postMessage({ requestId: myRequestId, category, labId, input, seed });
  }

  function play() {
    if (destroyed || !current || status === "computing" || status === "playing") return;

    if (current.index >= current.frames.length - 1) {
      if (status === "ended") {
        current.index = 0;
        emitFrame();
        if (destroyed || !current) return;
        if (current.frames.length <= 1) {
          setStatus("ended");
          return;
        }
      } else {
        setStatus("ended");
        return;
      }
    }

    setStatus("playing");
    if (destroyed || status !== "playing" || !current) return;
    scheduleNextTick();
  }

  function pause() {
    if (destroyed || !current || status !== "playing") return;
    clearTimer();
    setStatus("paused");
  }

  function step() {
    if (destroyed || !current || status === "computing") return;
    clearTimer();
    if (current.index >= current.frames.length - 1) {
      if (status !== "ended") setStatus("ended");
      return;
    }
    current.index += 1;
    emitFrame();
    if (destroyed || !current) return;
    setStatus(current.index >= current.frames.length - 1 ? "ended" : "paused");
  }

  function rewind() {
    if (destroyed || !current || status === "computing") return;
    clearTimer();
    current.index = 0;
    emitFrame();
    if (destroyed || !current) return;
    if (status !== "paused") {
      setStatus("paused");
    }
  }

  function setSpeed(multiplier) {
    if (destroyed) return;
    if (typeof multiplier !== "number" || !Number.isFinite(multiplier) || multiplier <= 0) {
      throw new RangeError("Speed multiplier must be a finite positive number.");
    }
    speed = multiplier;
    if (status === "playing" && current) {
      scheduleNextTick();
    }
  }

  function stop() {
    if (destroyed) return;
    requestId += 1;
    clearTimer();
    terminateWorker();
    current = null;
    if (status !== "stopped") {
      setStatus("stopped");
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    requestId += 1;
    clearTimer();
    terminateWorker();
    current = null;
    status = "stopped";
  }

  function getState() {
    if (destroyed || !current) return null;
    return {
      category: current.category,
      labId: current.labId,
      input: current.input,
      seed: current.seed,
      index: current.index,
    };
  }

  return {
    run,
    play,
    pause,
    step,
    rewind,
    setSpeed,
    stop,
    destroy,
    getState,
  };
}
