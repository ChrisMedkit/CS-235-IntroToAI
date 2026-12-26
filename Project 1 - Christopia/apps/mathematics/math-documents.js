// DOM adapters for reading and writing typed exchange records across the four Math tools
// (matrix, plotter, latex, scanner), given the tool's iframe contentDocument.
import {
  LIMITS,
  MATH_APP_IDS,
  RECORD_VERSION,
  convertRecord,
  validateRecord,
} from "../../shared/contracts/records.js";
import { MATH_LAB_IDS as KNOWN_MATH_LAB_IDS } from "../../shared/contracts/ids.js";

export const MATH_APPS = MATH_APP_IDS;

const MATH_LAB_IDS = new Set(KNOWN_MATH_LAB_IDS);
const LAB_STATE_KEYS = new Set(["category", "labId", "input", "seed", "index"]);
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const LAB_CONTROL_CHAR_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

function isPlainLabObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}

function validateMathLabState(raw) {
  if (!isPlainLabObject(raw)) {
    throw new TypeError("math-lab state must be a plain object.");
  }
  if (Object.getOwnPropertySymbols(raw).length > 0) {
    throw new TypeError("math-lab state must not contain symbol keys.");
  }
  for (const key of Object.getOwnPropertyNames(raw)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new TypeError(`math-lab state contains forbidden property "${key}".`);
    }
    const desc = Object.getOwnPropertyDescriptor(raw, key);
    if (desc && (desc.get || desc.set)) {
      throw new TypeError(`math-lab state property "${key}" must be a plain data property.`);
    }
    if (!LAB_STATE_KEYS.has(key)) {
      throw new TypeError(`math-lab state contains unexpected property "${key}".`);
    }
  }

  const category = raw.category;
  if (category !== "math") {
    throw new RangeError(`math-lab state category must be "math", got "${String(category)}".`);
  }

  const labId = raw.labId;
  if (typeof labId !== "string" || !MATH_LAB_IDS.has(labId)) {
    throw new RangeError(`Invalid math-lab labId: "${String(labId)}".`);
  }

  const input = raw.input;
  if (typeof input !== "string") {
    throw new TypeError("math-lab state input must be a string.");
  }
  if (LAB_CONTROL_CHAR_RE.test(input)) {
    throw new RangeError("math-lab state input contains disallowed control characters.");
  }
  if (input.length > LIMITS.maxExperimentBytes) {
    throw new RangeError(`math-lab state input exceeds ${LIMITS.maxExperimentBytes} characters.`);
  }

  const seed = raw.seed;
  if (typeof seed !== "number" || !Number.isInteger(seed) || !Number.isSafeInteger(seed)) {
    throw new RangeError("math-lab state seed must be a finite safe integer.");
  }

  const index = raw.index;
  if (
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    !Number.isSafeInteger(index) ||
    index < 0
  ) {
    throw new RangeError("math-lab state index must be a nonnegative safe integer.");
  }

  return {
    category,
    labId,
    input,
    seed: seed === 0 ? 0 : seed,
    index: index === 0 ? 0 : index,
  };
}

function requireMathLabBridge(doc, method) {
  const lab = doc.defaultView?.christopiaLab;
  if (!lab || typeof lab[method] !== "function") {
    throw new Error(`Cannot access window.christopiaLab.${method}() in math-lab document.`);
  }
  return lab;
}

const RASTER_DATA_URL_PREFIX_RE = /^data:(image\/(?:png|jpeg|jpg|webp|gif|bmp));base64,(.+)$/i;

function assertValidContext(appId, doc) {
  if (typeof appId !== "string" || !MATH_APPS.includes(appId)) {
    throw new Error(
      `Unsupported math app "${String(appId)}"; expected one of: ${MATH_APPS.join(", ")}.`,
    );
  }
  if (
    !doc ||
    typeof doc.getElementById !== "function" ||
    typeof doc.querySelector !== "function" ||
    typeof doc.querySelectorAll !== "function"
  ) {
    throw new Error(`Invalid document for "${appId}": expected an iframe contentDocument.`);
  }
}

function requireEl(doc, id, appId) {
  const el = doc.getElementById(id);
  if (!el) {
    throw new Error(`Cannot access #${id} in ${appId} document.`);
  }
  return el;
}

function makeEvent(doc, type, options = {}) {
  const EventCtor = doc.defaultView?.Event ?? globalThis.Event;
  if (typeof EventCtor === "function") return new EventCtor(type, options);
  return { type, ...options };
}

function makeCustomEvent(doc, type) {
  const CustomEventCtor = doc.defaultView?.CustomEvent ?? globalThis.CustomEvent;
  if (typeof CustomEventCtor === "function") return new CustomEventCtor(type);
  return makeEvent(doc, type);
}

function waitUntilReady(doc) {
  if (doc.readyState !== "loading" || typeof doc.addEventListener !== "function") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    doc.addEventListener("DOMContentLoaded", () => resolve(), { once: true });
  });
}

function readNumberInput(doc, id) {
  const el = requireEl(doc, id, "plotter");
  const raw = String(el.value ?? "").trim();
  if (!raw) throw new Error(`Plotter range input #${id} is empty.`);
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Plotter range input #${id} ("${raw}") must be a finite number.`);
  }
  return value;
}

function ensureDataset(el) {
  if (!el.dataset) el.dataset = {};
  return el.dataset;
}

function imageElementToDataUrl(doc, img) {
  const src = String(img.src ?? "");
  if (!src) return null;
  if (src.startsWith("data:")) return src;
  if (img.dataset?.recordSrc && img.dataset.recordForSrc === src) {
    return img.dataset.recordSrc;
  }
  if (src.startsWith("blob:") && img.complete && img.naturalWidth > 0) {
    const canvas = doc.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) {
      throw new Error("Cannot read scanner image: 2D canvas context is unavailable.");
    }
    ctx.drawImage(img, 0, 0);
    const png = canvas.toDataURL("image/png");
    if (png.length <= LIMITS.maxImageSrcLength) return png;
    return canvas.toDataURL("image/jpeg", 0.88);
  }
  throw new Error("Notes Scanner image must be a loaded image or safe raster data URL.");
}

function buildFileFromDataUrl(doc, src) {
  const match = src.match(RASTER_DATA_URL_PREFIX_RE);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

  const FileCtor = doc.defaultView?.File ?? globalThis.File;
  const BlobCtor = doc.defaultView?.Blob ?? globalThis.Blob;
  const DTCtor = doc.defaultView?.DataTransfer ?? globalThis.DataTransfer;
  if (typeof FileCtor !== "function" || typeof BlobCtor !== "function" || typeof DTCtor !== "function") {
    return null;
  }
  const ext = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
  const file = new FileCtor([new BlobCtor([bytes], { type: mime })], `notes.${ext}`, { type: mime });
  const dt = new DTCtor();
  dt.items.add(file);
  return dt.files;
}

function syncExpressionRows(doc, list, expressions) {
  const targetCount = Math.max(1, expressions.length);
  let rows = [...list.querySelectorAll(".expression-row")];
  if (rows.length === 0) {
    throw new Error("plotter #expression-list has no .expression-row template.");
  }

  while (rows.length < targetCount) {
    const template = rows[rows.length - 1];
    const cloned = template.cloneNode(true);
    list.append(cloned);
    rows = [...list.querySelectorAll(".expression-row")];
  }
  while (rows.length > targetCount) {
    rows[rows.length - 1].remove();
    rows = [...list.querySelectorAll(".expression-row")];
  }

  rows.forEach((row, i) => {
    const id = `expr-${i}`;
    const label = row.querySelector("label");
    const input = row.querySelector("input");
    const removeBtn = row.querySelector(".remove-expr");
    if (!input) {
      throw new Error(`plotter expression row ${i + 1} is missing an <input>.`);
    }
    input.id = id;
    input.value = expressions[i] ?? "";
    if (label) {
      label.htmlFor = id;
      if (typeof doc.createElement === "function" && typeof label.replaceChildren === "function") {
        const sub = doc.createElement("sub");
        sub.textContent = String(i + 1);
        label.replaceChildren("f", sub);
      } else {
        label.textContent = `f${i + 1}`;
      }
    }
    if (removeBtn) {
      removeBtn.setAttribute("aria-label", `Remove f${i + 1}`);
    }
  });
}

/**
 * Read the current state of a Math tool iframe document as a validated typed record.
 * @param {"matrix"|"plotter"|"latex"|"scanner"} appId
 * @param {Document} doc  the tool iframe's contentDocument
 * @returns {object} validated record
 */
export function readMath(appId, doc) {
  assertValidContext(appId, doc);

  if (appId === "matrix") {
    const textarea = requireEl(doc, "matrix-text", "matrix");
    const opInput = doc.querySelector('[name="op"]:checked');
    const op = opInput?.value ?? "rref";
    return validateRecord({
      version: RECORD_VERSION,
      type: "matrix",
      data: { text: String(textarea.value ?? ""), op },
    });
  }

  if (appId === "plotter") {
    const modeInput = doc.querySelector('[name="mode"]:checked');
    const mode = modeInput?.value ?? "2d";
    const inputs = [...doc.querySelectorAll(".expression-row input")];
    if (inputs.length === 0) {
      throw new Error("plotter document has no expression inputs.");
    }
    const expressions = inputs.map((input) => String(input.value ?? "").trim()).filter(Boolean);
    const ranges = ["x-min", "x-max", "y-min", "y-max"].map((id) => readNumberInput(doc, id));
    const plotEl = requireEl(doc, "plot", "plotter");
    const data = { expressions, mode, ranges };
    if (plotEl.dataset?.points) {
      try {
        data.points = JSON.parse(plotEl.dataset.points);
      } catch {
        throw new Error("plotter stored points data is corrupt.");
      }
    }
    return validateRecord({
      version: RECORD_VERSION,
      type: "function",
      data,
    });
  }

  if (appId === "latex") {
    const source = requireEl(doc, "latex-source", "latex");
    return validateRecord({
      version: RECORD_VERSION,
      type: "note",
      data: { text: String(source.value ?? "") },
    });
  }

  if (appId === "math-lab") {
    const lab = requireMathLabBridge(doc, "readState");
    const state = validateMathLabState(lab.readState());
    return validateRecord({
      version: RECORD_VERSION,
      type: "experiment",
      data: { appId: "math-lab", state },
    });
  }

  // scanner
  const scanText = requireEl(doc, "scan-text", "scanner");
  const text = String(scanText.value ?? "");
  if (text.trim().length > 0) {
    return validateRecord({
      version: RECORD_VERSION,
      type: "note",
      data: { text },
    });
  }
  const scanImage = requireEl(doc, "scan-image", "scanner");
  const scanPreview = doc.getElementById("scan-preview");
  if ((scanPreview && scanPreview.hidden) || !scanImage.src) {
    throw new Error("Notes Scanner has no recognized text or loaded image.");
  }
  const src = imageElementToDataUrl(doc, scanImage);
  if (!src) {
    throw new Error("Notes Scanner has no recognized text or loaded image.");
  }
  return validateRecord({
    version: RECORD_VERSION,
    type: "image",
    data: { src },
  });
}

/**
 * Validate/convert a record and write it into a Math tool iframe document, updating its UI.
 * @param {"matrix"|"plotter"|"latex"|"scanner"} appId
 * @param {Document} doc  the tool iframe's contentDocument
 * @param {unknown} record
 * @returns {Promise<object>} the converted, validated record that was applied
 */
export async function writeMath(appId, doc, record) {
  assertValidContext(appId, doc);
  const adapted = convertRecord(record, appId);
  if (appId === "math-lab") {
    validateMathLabState(adapted.data.state);
  }
  await waitUntilReady(doc);

  if (appId === "matrix") {
    const textarea = requireEl(doc, "matrix-text", "matrix");
    const radios = [...doc.querySelectorAll('[name="op"]')];
    let matched = null;
    for (const radio of radios) {
      radio.checked = radio.value === adapted.data.op;
      if (radio.checked) matched = radio;
    }
    if (!matched) {
      throw new Error(`Matrix operation "${adapted.data.op}" control not found in document.`);
    }
    textarea.value = adapted.data.text;
    const errorEl = doc.getElementById("matrix-error");
    if (errorEl) errorEl.textContent = "";
    textarea.dispatchEvent?.(makeEvent(doc, "input", { bubbles: true }));
    matched.dispatchEvent?.(makeEvent(doc, "change", { bubbles: true }));
    doc.getElementById("matrix-form")?.dispatchEvent?.(
      makeEvent(doc, "submit", { bubbles: true, cancelable: true }),
    );
    return adapted;
  }

  if (appId === "plotter") {
    const list = requireEl(doc, "expression-list", "plotter");
    const plotEl = requireEl(doc, "plot", "plotter");
    const rangeEls = ["x-min", "x-max", "y-min", "y-max"].map((id) =>
      requireEl(doc, id, "plotter"),
    );

    const modeRadios = [...doc.querySelectorAll('[name="mode"]')];
    let matchedMode = null;
    for (const radio of modeRadios) {
      radio.checked = radio.value === adapted.data.mode;
      if (radio.checked) matchedMode = radio;
    }
    if (!matchedMode) {
      throw new Error(`Plotter mode "${adapted.data.mode}" control not found in document.`);
    }

    syncExpressionRows(doc, list, adapted.data.expressions);
    rangeEls.forEach((el, i) => {
      el.value = String(adapted.data.ranges[i]);
    });

    const dataset = ensureDataset(plotEl);
    if (adapted.data.points?.length) {
      dataset.points = JSON.stringify(adapted.data.points);
    } else {
      delete dataset.points;
    }
    dataset.plotRevision = String((Number(dataset.plotRevision) || 0) + 1);

    const errorEl = doc.getElementById("plot-error");
    if (errorEl) errorEl.textContent = "";
    doc.dispatchEvent?.(makeCustomEvent(doc, "christopia:plot-update"));
    return adapted;
  }

  if (appId === "latex") {
    const source = requireEl(doc, "latex-source", "latex");
    source.value = adapted.data.text;
    const preview = doc.getElementById("latex-preview");
    if (preview) {
      preview.textContent = adapted.data.text;
      if (typeof doc.defaultView?.renderMathInElement === "function") {
        doc.defaultView.renderMathInElement(preview, {
          delimiters: [
            { left: "$$", right: "$$", display: true },
            { left: "\\[", right: "\\]", display: true },
            { left: "$", right: "$", display: false },
            { left: "\\(", right: "\\)", display: false },
          ],
          throwOnError: false,
        });
      }
    }
    source.dispatchEvent?.(makeEvent(doc, "input", { bubbles: true }));
    return adapted;
  }

  if (appId === "math-lab") {
    const state = validateMathLabState(adapted.data.state);
    const lab = requireMathLabBridge(doc, "writeState");
    await lab.writeState({ ...state });
    return validateRecord({
      version: RECORD_VERSION,
      type: "experiment",
      data: { appId: "math-lab", state },
    });
  }

  // scanner
  if (adapted.type === "note") {
    const scanText = requireEl(doc, "scan-text", "scanner");
    scanText.value = adapted.data.text;
    scanText.dispatchEvent?.(makeEvent(doc, "input", { bubbles: true }));
    return adapted;
  }

  // scanner <- image
  const scanImage = requireEl(doc, "scan-image", "scanner");
  const scanPreview = doc.getElementById("scan-preview");
  const fileInput = doc.getElementById("scan-file");
  const scanText = doc.getElementById("scan-text");
  if (scanText) scanText.value = "";

  const beforeSrc = scanImage.src;
  let updatedFromInput = false;
  const files = fileInput ? buildFileFromDataUrl(doc, adapted.data.src) : null;
  if (fileInput && files) {
    try {
      fileInput.files = files;
      fileInput.dispatchEvent?.(makeEvent(doc, "change", { bubbles: true }));
      updatedFromInput = Boolean(scanImage.src && scanImage.src !== beforeSrc);
    } catch {
      updatedFromInput = false;
    }
  }
  if (!updatedFromInput) {
    scanImage.src = adapted.data.src;
  }
  if (scanPreview) scanPreview.hidden = false;
  const dataset = ensureDataset(scanImage);
  dataset.recordSrc = adapted.data.src;
  dataset.recordForSrc = scanImage.src;

  if (typeof scanImage.decode === "function") {
    await Promise.race([
      scanImage.decode().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 500)),
    ]);
  }
  return adapted;
}
