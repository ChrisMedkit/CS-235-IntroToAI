// Notes Scanner page. Lazily loads the bundled same-origin Tesseract 5.1.1 engine on demand (runs fully offline in the browser).
import { cleanOcrText, SCAN_STORAGE_KEY } from "../../shared/utilities/utils.js";
import { download } from "../../shared/components/dom.js";
import { loadScriptOnce } from "../../core/networking/vendor-loader.js";

const SCAN_HANDOFF_KEY = "christopia:openLastScan";
const $ = (id) => document.getElementById(id);
const isEmbedded = () => document.documentElement.classList.contains("embedded");

/** Resolve a bundled Tesseract asset URL against the same origin and subpath. */
export function resolveTesseractAsset(relFromVendor) {
  const base =
    typeof import.meta !== "undefined" && /^https?:/i.test(import.meta.url)
      ? import.meta.url
      : typeof window !== "undefined" && window.location?.href
        ? new URL("../apps/mathematics/scanner.js", window.location.href).href
        : import.meta.url;
  return new URL(`../../vendor/tesseract/${relFromVendor}`, base).href;
}

/** Build explicit same-origin Tesseract worker options with no CDN fallbacks. */
export function getTesseractOptions(logger) {
  return {
    workerPath: resolveTesseractAsset("worker.min.js"),
    corePath: resolveTesseractAsset("tesseract-core-lstm.js"),
    langPath: resolveTesseractAsset("lang"),
    workerBlobURL: false,
    ...(logger ? { logger } : {}),
  };
}

let previewUrl = null;
let selectedFile = null;
let cameraStream = null;
let activeWorker = null;
let scanning = false;
let initialized = false;
let disposed = false;
const ac = new AbortController();
const opts = { signal: ac.signal };

function clearPreview() {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  }
  selectedFile = null;
  const preview = $("scan-preview");
  const img = $("scan-image");
  if (preview) preview.hidden = true;
  if (img) img.removeAttribute("src");
}

/** Validate and show the chosen image in #scan-preview (URL.createObjectURL; revoke the old URL). */
function showPreview(file) {
  clearPreview();
  if (!file) return false;
  if (file.type && !file.type.startsWith("image/")) {
    $("scan-status").textContent =
      `Unsupported file type (${file.type}). Choose a PNG, JPEG, or other image file.`;
    return false;
  }
  if (file.size === 0) {
    $("scan-status").textContent = "That image file is empty. Choose another image.";
    return false;
  }
  selectedFile = file;
  previewUrl = URL.createObjectURL(file);
  $("scan-image").src = previewUrl;
  $("scan-preview").hidden = false;
  return true;
}

/** Stop any active camera stream and hide the live preview. */
function stopCamera() {
  if (cameraStream) {
    for (const track of cameraStream.getTracks()) track.stop();
    cameraStream = null;
  }
  const video = $("scan-camera");
  if (video) video.srcObject = null;
  const panel = $("scan-camera-panel");
  if (panel) panel.hidden = true;
  const startBtn = $("scan-camera-start");
  if (startBtn) startBtn.disabled = false;
}

function cameraErrorMessage(err) {
  const name = err?.name;
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return isEmbedded()
      ? "Camera permission was denied or blocked in this window. Choose an image file or use Open in new tab."
      : "Camera permission was denied. Allow camera access or choose an image file instead.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return "No camera was found. Choose an image file instead.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Camera is busy or couldn't be started. Choose an image file instead.";
  }
  return `Couldn't start the camera (${err?.message ?? err}). Choose an image file instead.`;
}

async function startCamera() {
  if (disposed) return;
  if (!navigator?.mediaDevices?.getUserMedia) {
    $("scan-status").textContent =
      "Camera access isn't available here. Choose an image file instead.";
    return;
  }
  stopCamera();
  const startBtn = $("scan-camera-start");
  startBtn.disabled = true;
  $("scan-status").textContent = "Requesting camera access…";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
    if (disposed) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    cameraStream = stream;
    $("scan-camera").srcObject = stream;
    $("scan-camera-panel").hidden = false;
    $("scan-status").textContent = "Camera ready. Position your notes and click Take photo.";
  } catch (err) {
    stopCamera();
    if (!disposed) $("scan-status").textContent = cameraErrorMessage(err);
  }
}

function capturePhoto() {
  const video = $("scan-camera");
  if (!video.videoWidth || !video.videoHeight) {
    $("scan-status").textContent = "Camera isn't ready yet. Try again in a moment.";
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    $("scan-status").textContent = "Couldn't capture a photo. Choose an image file instead.";
    return;
  }
  ctx.drawImage(video, 0, 0);
  canvas.toBlob((blob) => {
    if (disposed) return;
    if (!blob) {
      $("scan-status").textContent = "Couldn't capture a photo. Choose an image file instead.";
      return;
    }
    let file = blob;
    try {
      file = new File([blob], "camera-notes.png", { type: "image/png" });
    } catch {
      /* fallback to Blob if File constructor is unavailable */
    }
    $("scan-file").value = "";
    if (showPreview(file)) {
      stopCamera();
      $("scan-status").textContent = "Photo captured. Press Scan to extract text.";
    }
  }, "image/png");
}

/** Save the text for the LaTeX page; false if this browser won't store it. */
function saveScan(text) {
  try {
    localStorage.setItem(SCAN_STORAGE_KEY, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Run OCR on the image and fill #scan-text.
 * @param {File|Blob} file
 * @param {string} lang  Tesseract language code, e.g. "eng"
 */
async function scan(file, lang) {
  if (scanning || disposed) return;
  const targetLang = lang || "eng";
  if (targetLang !== "eng") {
    $("scan-status").textContent = "Only English (eng) OCR is bundled for offline use.";
    return;
  }
  if (typeof globalThis.Tesseract === "undefined") {
    try {
      await loadScriptOnce(resolveTesseractAsset("tesseract.min.js"));
    } catch {
      /* handled below */
    }
    if (disposed) return;
  }
  if (typeof globalThis.Tesseract === "undefined") {
    $("scan-status").textContent = "OCR engine didn't load. Reload the page to try again.";
    return;
  }
  scanning = true;
  const button = $("scan-form").querySelector('[type="submit"]');
  button.disabled = true;
  Object.assign($("scan-progress"), { hidden: false, value: 0 });
  $("scan-status").textContent = "Starting…";
  try {
    const logger = (m) => {
      if (!disposed) updateProgress(m);
    };
    const tesseractOptions = getTesseractOptions(logger);
    let data;
    if (typeof Tesseract.createWorker === "function") {
      const worker = await Tesseract.createWorker(
        targetLang,
        Tesseract.OEM?.LSTM_ONLY ?? 1,
        tesseractOptions,
      );
      if (disposed) {
        await Promise.resolve(worker.terminate?.()).catch(() => {});
        return;
      }
      activeWorker = worker;
      ({ data } = await worker.recognize(file));
    } else {
      ({ data } = await Tesseract.recognize(file, targetLang, tesseractOptions));
    }
    if (disposed) return;
    const text = cleanOcrText(data.text);
    $("scan-text").value = text;
    const saved = saveScan(text);
    $("scan-status").textContent = !text
      ? "No text found. Try a sharper, brighter photo taken straight on."
      : `Done (${Math.round(data.confidence)}% confidence). Check it over: OCR misreads messy handwriting and math symbols.` +
        (saved ? "" : " (This browser won't save it for the LaTeX page.)");
  } catch (err) {
    if (disposed) return;
    $("scan-status").textContent =
      `Scan failed: ${err?.message ?? err}. Check your image and try again.`;
  } finally {
    scanning = false;
    if (activeWorker) {
      const worker = activeWorker;
      activeWorker = null;
      await Promise.resolve(worker.terminate?.()).catch(() => {});
    }
    if (!disposed) {
      button.disabled = false;
      $("scan-progress").hidden = true;
    }
  }
}

/** Tesseract logger callback: m.status + m.progress (0..1) -> #scan-progress / #scan-status. */
function updateProgress(m) {
  $("scan-progress").value = m?.progress ?? 0;
  const raw = m?.status || "Working";
  const status = raw.charAt(0).toUpperCase() + raw.slice(1);
  $("scan-status").textContent = `${status}… ${Math.round((m?.progress ?? 0) * 100)}%`;
}

/** Copy #scan-text to the clipboard (navigator.clipboard.writeText), confirm in #scan-status. */
async function copyText() {
  try {
    await navigator.clipboard.writeText($("scan-text").value);
    $("scan-status").textContent = "Copied to the clipboard.";
  } catch {
    $("scan-text").select(); // clipboard blocked: select it so ⌘C / Ctrl+C works
    $("scan-status").textContent =
      "Couldn't copy automatically; it's selected, so press Ctrl+C (⌘C on a Mac).";
  }
}

/** Download #scan-text as notes.txt. */
const downloadText = () => download("notes.txt", $("scan-text").value, "text/plain");

/** Save the current text and open LaTeX Scratchpad without navigating an embedded frame. */
function sendToLatex() {
  if (!saveScan($("scan-text").value)) {
    $("scan-status").textContent =
      "This browser won't store the text; copy it and paste it into the LaTeX page instead.";
    return;
  }
  if (!isEmbedded()) {
    location.href = "latex.html?from=scanner";
    return;
  }
  try {
    sessionStorage.setItem(SCAN_HANDOFF_KEY, String(Date.now()));
  } catch {
    /* localStorage still holds the scan for "Load last scan" */
  }
  try {
    const launcher = window.parent?.document?.querySelector(
      '#desktop a[data-app-id="latex"], #start-menu a[data-app-id="latex"]',
    );
    if (launcher) {
      const click = new window.parent.MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
      });
      if (!launcher.dispatchEvent(click)) {
        $("scan-status").textContent = "Opened your scan in a LaTeX Scratchpad window.";
        return;
      }
    }
  } catch {
    /* cross-origin or unavailable parent: fall back below */
  }
  const win = window.open("latex.html?from=scanner", "_blank", "noopener,noreferrer");
  $("scan-status").textContent = win
    ? "Opened your scan in a new LaTeX Scratchpad tab."
    : 'Saved! Open LaTeX Scratchpad and click "Load last scan".';
}

function cleanup() {
  if (disposed) return;
  disposed = true;
  scanning = false;
  ac.abort();
  stopCamera();
  if (activeWorker) {
    const worker = activeWorker;
    activeWorker = null;
    Promise.resolve(worker.terminate?.()).catch(() => {});
  }
  clearPreview();
}

function init() {
  if (initialized || disposed) return;
  initialized = true;
  const fileInput = $("scan-file");
  if (!fileInput) return;

  fileInput.addEventListener(
    "change",
    () => {
      const file = fileInput.files[0];
      $("scan-status").textContent = "";
      if (!showPreview(file) && file) fileInput.value = "";
    },
    opts,
  );
  $("scan-image").addEventListener(
    "error",
    () => {
      if (!previewUrl) return;
      clearPreview();
      fileInput.value = "";
      $("scan-status").textContent =
        "Couldn't load that image. Choose a PNG, JPEG, or other readable image file.";
    },
    opts,
  );
  $("scan-camera-start").addEventListener("click", startCamera, opts);
  $("scan-camera-capture").addEventListener("click", capturePhoto, opts);
  $("scan-camera-stop").addEventListener(
    "click",
    () => {
      stopCamera();
      $("scan-status").textContent = "Camera stopped.";
    },
    opts,
  );
  $("scan-form").addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      const file = selectedFile ?? fileInput.files[0];
      if (!file) {
        $("scan-status").textContent = "Choose an image file or take a photo first.";
        return;
      }
      scan(file, $("scan-lang").value);
    },
    opts,
  );
  $("copy-text").addEventListener("click", copyText, opts);
  $("download-text").addEventListener("click", downloadText, opts);
  $("send-to-latex").addEventListener("click", sendToLatex, opts);
  $("scan-form").querySelector('[type="submit"]').disabled = false;
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { ...opts, once: true });
  } else {
    init();
  }
}

if (typeof window !== "undefined") {
  window.christopiaClose = cleanup;
  window.addEventListener(
    "pagehide",
    (e) => {
      if (!e?.persisted) {
        cleanup();
      } else {
        stopCamera();
        if (activeWorker) {
          const worker = activeWorker;
          activeWorker = null;
          Promise.resolve(worker.terminate?.()).catch(() => {});
        }
      }
    },
    opts,
  );
}
