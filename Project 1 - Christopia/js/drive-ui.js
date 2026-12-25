// Local Drive dialog UI for Christopia (Roadmap A8).
// Injects css/drive.css dynamically and integrates with ./drive-store.js and ./records.js.
import { list, get, create, update, history } from "./drive-store.js";
import { validateRecord, destinations } from "./records.js";
import { filterAndSearchItems } from "./drive-search.js";
import { el, download } from "./dom.js";
import { TOOLS } from "./tools.js";

const PINNED_STORAGE_KEY = "christopia:drive:pinned-folders:v1";
const MAX_PINNED_FOLDERS = 20;

let previewModulePromise = null;
let loadedCreateDrivePreview = null;

function loadDrivePreview() {
  if (!previewModulePromise) {
    previewModulePromise = import("./drive-preview.js")
      .then((mod) => {
        if (typeof mod?.createDrivePreview === "function") {
          loadedCreateDrivePreview = mod.createDrivePreview;
        }
        return loadedCreateDrivePreview;
      })
      .catch(() => null);
  }
  return previewModulePromise;
}

function readPinnedFolderIds() {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id) => typeof id === "string" && id))].slice(
      0,
      MAX_PINNED_FOLDERS,
    );
  } catch {
    return [];
  }
}

function writePinnedFolderIds(ids) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      PINNED_STORAGE_KEY,
      JSON.stringify(ids.slice(0, MAX_PINNED_FOLDERS)),
    );
  } catch {
    /* ignore storage write failures */
  }
}

const MAX_IMPORT_BYTES = 512 * 1024;
const MAX_EXPORT_BYTES = 512 * 1024;
const MAX_BUNDLE_ITEMS = 200;
const MAX_NAME_LENGTH = 120;

const ALLOWED_TYPES = new Set(["matrix", "function", "table", "note", "image", "experiment"]);
const INLINE_EDITABLE_TYPES = new Set(["matrix", "function", "note"]);
const FORBIDDEN_TYPES = new Set(["social", "journal", "forum", "events", "friends", "vault"]);
const SOCIAL_APP_IDS = new Set([
  ...TOOLS.filter((tool) => tool.category === "social").map((tool) => tool.id),
  "social",
  "journal",
]);

const MATRIX_OPS = [
  { value: "rref", label: "RREF (with steps)" },
  { value: "det", label: "Determinant" },
  { value: "inv", label: "Inverse" },
  { value: "eigs", label: "Eigenvalues" },
  { value: "transpose", label: "Transpose" },
];

const TYPE_META = {
  folder: { label: "Folder", icon: "images/icons/folder.svg", fallback: "[DIR]" },
  matrix: { label: "Matrix", icon: "images/icons/matrix.svg", fallback: "[MAT]" },
  function: { label: "Function Plot", icon: "images/icons/plotter.svg", fallback: "[PLT]" },
  table: { label: "Table", icon: "images/icons/matrix.svg", fallback: "[TBL]" },
  note: { label: "Note", icon: "images/icons/latex.svg", fallback: "[TXT]" },
  image: { label: "Image", icon: "images/icons/scanner.svg", fallback: "[IMG]" },
  experiment: { label: "Experiment", icon: "images/icons/math-lab.svg", fallback: "[EXP]" },
};

const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.id, tool]));

const assetUrl = (relPath) => new URL(`../${relPath}`, import.meta.url).href;

/** Inject css/drive.css once into document.head. */
function ensureStylesheet() {
  if (typeof document === "undefined" || !document.head) return null;
  const href = assetUrl("css/drive.css");
  const existing = [...document.head.querySelectorAll('link[rel="stylesheet"]')].find(
    (link) =>
      link.dataset.driveCss === "true" ||
      link.href === href ||
      link.getAttribute("href")?.endsWith("/css/drive.css") ||
      link.getAttribute("href") === "css/drive.css",
  );
  if (existing) return existing;
  const link = el("link", { rel: "stylesheet", href });
  link.dataset.driveCss = "true";
  document.head.append(link);
  return link;
}

const byteLength = (text) =>
  typeof TextEncoder !== "undefined" ? new TextEncoder().encode(text).length : text.length;

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function cloneSafeJson(value) {
  if (Array.isArray(value)) return value.map((entry) => cloneSafeJson(entry));
  if (!isPlainObject(value)) return value;
  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    out[key] = cloneSafeJson(val);
  }
  return out;
}

function sanitizeName(raw) {
  const cleaned = String(raw ?? "")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .trim();
  if (!cleaned) throw new Error("Enter a name.");
  if (cleaned === "." || cleaned === "..") throw new Error("Choose a different name.");
  if (cleaned.length > MAX_NAME_LENGTH) {
    throw new Error(`Name must be ${MAX_NAME_LENGTH} characters or fewer.`);
  }
  return cleaned;
}

function safeFilename(name) {
  const cleaned = String(name || "drive-item")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "drive-item";
}

/** Produce a concise, plain-text, stack-free error string safe for shell.notify and UI alerts. */
function safeErrorText(err, fallback = "Operation failed.") {
  const raw = typeof err === "string" ? err : err?.message;
  const name = err?.name || "";
  if (name === "QuotaExceededError" || /quota|storage.*(full|limit|exceeded)/i.test(raw || "")) {
    return "Storage limit reached. Delete unused items or export a backup.";
  }
  if (/revision|conflict|stale|out of date/i.test(raw || "")) {
    return "This item changed elsewhere. Refreshed to the latest revision.";
  }
  if (!raw || typeof raw !== "string") return fallback;
  const firstLine = raw
    .split(/\r?\n/)[0]
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .trim();
  const stripped = firstLine.replace(/\s+at\s+\S+\s*\(.*\)$/, "").trim();
  if (!stripped) return fallback;
  return stripped.length > 200 ? `${stripped.slice(0, 197)}...` : stripped;
}

function formatTimestamp(value) {
  if (value == null || value === "") return "—";
  const ms = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Validate and normalize a typed record using ./records.js, rejecting social/journal schemas. */
export function normalizeTypedRecord(raw) {
  if (!isPlainObject(raw)) throw new Error("Record must be a typed JSON object.");
  if (raw.version !== 1) throw new Error("Unsupported record version; expected version 1.");
  if (typeof raw.type !== "string" || !raw.type) throw new Error("Record type is required.");
  if (FORBIDDEN_TYPES.has(raw.type) || !ALLOWED_TYPES.has(raw.type)) {
    throw new Error(`Unsupported record type "${raw.type}".`);
  }
  if (!isPlainObject(raw.data)) throw new Error("Record data must be an object.");
  if (
    raw.type === "experiment" &&
    (FORBIDDEN_TYPES.has(raw.data.appId) || SOCIAL_APP_IDS.has(raw.data.appId))
  ) {
    throw new Error(`Unsupported experiment app "${raw.data.appId}".`);
  }
  const candidate = {
    version: 1,
    type: raw.type,
    data: cloneSafeJson(raw.data),
  };
  const validated = validateRecord(candidate) ?? candidate;
  if (
    !isPlainObject(validated) ||
    FORBIDDEN_TYPES.has(validated.type) ||
    !ALLOWED_TYPES.has(validated.type)
  ) {
    throw new Error("Record failed validation.");
  }
  return validated;
}

/** Safe wrapper around ./records.js destinations(record), blocking social/journal apps. */
export function safeDestinations(record) {
  if (!record || FORBIDDEN_TYPES.has(record.type) || !ALLOWED_TYPES.has(record.type)) return [];
  try {
    const ids = destinations(record);
    if (!Array.isArray(ids)) return [];
    return [
      ...new Set(ids.filter((id) => typeof id === "string" && id && !SOCIAL_APP_IDS.has(id))),
    ];
  } catch {
    return [];
  }
}

export function isRecordValid(record) {
  if (!record) return false;
  try {
    normalizeTypedRecord(record);
    return true;
  } catch {
    return false;
  }
}

/** Parse bounded JSON input into either a single typed item or a Drive bundle. */
export function parseImportedPayload(jsonText, fallbackName) {
  if (typeof jsonText !== "string" || !jsonText.trim()) {
    throw new Error("Choose a JSON file or paste typed JSON first.");
  }
  if (byteLength(jsonText) > MAX_IMPORT_BYTES) {
    throw new Error("Import exceeds the 512 KB size limit.");
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid JSON: check formatting and try again.");
  }
  if (!isPlainObject(parsed)) {
    throw new Error("Imported JSON must be an object.");
  }
  if (parsed.kind === "christopia-drive-bundle" || Array.isArray(parsed.items)) {
    if (parsed.version !== 1) throw new Error("Bundle must specify version 1.");
    if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
      throw new Error("Bundle contains no items to import.");
    }
    if (parsed.items.length > MAX_BUNDLE_ITEMS) {
      throw new Error(`Bundle exceeds the ${MAX_BUNDLE_ITEMS}-item limit.`);
    }
    const entries = parsed.items.map((rawEntry, index) => {
      if (!isPlainObject(rawEntry)) {
        throw new Error(`Bundle item ${index + 1} must be an object.`);
      }
      const name = sanitizeName(rawEntry.name);
      const record = rawEntry.record === null ? null : normalizeTypedRecord(rawEntry.record);
      const sourceId = typeof rawEntry.id === "string" && rawEntry.id ? rawEntry.id : `b-${index}`;
      const sourceParentId =
        typeof rawEntry.parentId === "string" && rawEntry.parentId ? rawEntry.parentId : null;
      return { sourceId, sourceParentId, name, record };
    });
    const bySourceId = new Map(entries.map((entry) => [entry.sourceId, entry]));
    for (const entry of entries) {
      const seen = new Set([entry.sourceId]);
      let pid = entry.sourceParentId;
      while (pid !== null) {
        if (seen.has(pid)) throw new Error("Bundle contains a circular folder reference.");
        seen.add(pid);
        const parent = bySourceId.get(pid);
        if (!parent) break;
        if (parent.record !== null) throw new Error("Bundle parentId must reference a folder.");
        pid = parent.sourceParentId;
      }
    }
    return { kind: "bundle", items: entries };
  }

  if (parsed.record !== undefined) {
    if (parsed.version !== undefined && parsed.version !== 1) {
      throw new Error("Unsupported item version; expected version 1.");
    }
    const record = normalizeTypedRecord(parsed.record);
    const name = sanitizeName(parsed.name || fallbackName || `Imported ${record.type}`);
    return { kind: "single", name, record };
  }

  const record = normalizeTypedRecord(parsed);
  const name = sanitizeName(fallbackName || `Imported ${record.type}`);
  return { kind: "single", name, record };
}

function defaultFormValues(type) {
  if (type === "matrix") {
    return { type, text: "1 0\n0 1", op: "rref" };
  }
  if (type === "function") {
    return {
      type,
      expressionsText: "sin(x)",
      mode: "2d",
      xMin: "-10",
      xMax: "10",
      yMin: "-10",
      yMax: "10",
      pointsText: "",
    };
  }
  return { type: "note", text: "" };
}

function formValuesFromRecord(record) {
  if (record.type === "matrix") {
    return {
      type: "matrix",
      text: String(record.data?.text ?? ""),
      op: String(record.data?.op ?? "rref"),
    };
  }
  if (record.type === "function") {
    const ranges = Array.isArray(record.data?.ranges) ? record.data.ranges : [-10, 10, -10, 10];
    return {
      type: "function",
      expressionsText: Array.isArray(record.data?.expressions)
        ? record.data.expressions.join("\n")
        : "",
      mode: record.data?.mode === "3d" ? "3d" : "2d",
      xMin: String(ranges[0] ?? -10),
      xMax: String(ranges[1] ?? 10),
      yMin: String(ranges[2] ?? -10),
      yMax: String(ranges[3] ?? 10),
      pointsText: Array.isArray(record.data?.points) ? JSON.stringify(record.data.points) : "",
    };
  }
  return { type: "note", text: String(record.data?.text ?? "") };
}

function buildRecordFromValues(values) {
  if (values.type === "matrix") {
    return normalizeTypedRecord({
      version: 1,
      type: "matrix",
      data: { text: String(values.text ?? ""), op: String(values.op || "rref") },
    });
  }
  if (values.type === "function") {
    const expressions = String(values.expressionsText ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const ranges = [values.xMin, values.xMax, values.yMin, values.yMax].map((n) => Number(n));
    if (ranges.some((n) => !Number.isFinite(n))) {
      throw new Error("All four plot range bounds must be valid numbers.");
    }
    const data = {
      expressions,
      mode: values.mode === "3d" ? "3d" : "2d",
      ranges,
    };
    const rawPoints = String(values.pointsText ?? "").trim();
    if (rawPoints) {
      let parsedPoints;
      try {
        parsedPoints = JSON.parse(rawPoints);
      } catch {
        throw new Error("Points must be valid JSON like [[0, 1], [2, 3]].");
      }
      data.points = parsedPoints;
    }
    return normalizeTypedRecord({ version: 1, type: "function", data });
  }
  return normalizeTypedRecord({
    version: 1,
    type: "note",
    data: { text: String(values.text ?? "") },
  });
}

export function formatRecordPreview(record) {
  if (!record) return "Folder container";
  if (FORBIDDEN_TYPES.has(record.type) || !ALLOWED_TYPES.has(record.type)) {
    return "Unsupported record type.";
  }
  if (!isRecordValid(record)) {
    return "Record failed validation.";
  }
  const data = record.data || {};
  if (record.type === "matrix") {
    return `Operation: ${data.op ?? "—"}\n\n${data.text ?? ""}`;
  }
  if (record.type === "function") {
    const exprs = Array.isArray(data.expressions)
      ? data.expressions.map((e, i) => `f${i + 1}: ${e}`).join("\n")
      : "";
    const ranges = Array.isArray(data.ranges)
      ? `x: [${data.ranges[0]}, ${data.ranges[1]}], y: [${data.ranges[2]}, ${data.ranges[3]}]`
      : "—";
    const pts = Array.isArray(data.points) ? `\nPoints: ${data.points.length} coordinate pairs` : "";
    return `Mode: ${String(data.mode || "2d").toUpperCase()}\nWindow: ${ranges}${pts}\n\n${exprs}`;
  }
  if (record.type === "table") {
    const cols = Array.isArray(data.columns) ? data.columns.join(" | ") : "";
    const rowCount = Array.isArray(data.rows) ? data.rows.length : 0;
    const sample = Array.isArray(data.rows)
      ? data.rows
          .slice(0, 5)
          .map((row) => (Array.isArray(row) ? row.join(" | ") : ""))
          .join("\n")
      : "";
    return `Rows: ${rowCount}${cols ? `\nColumns: ${cols}` : ""}${sample ? `\n\n${sample}` : ""}`;
  }
  if (record.type === "image") {
    const mimeMatch =
      typeof data.src === "string" ? data.src.match(/^data:(image\/[a-z0-9+.-]+);base64,/i) : null;
    const mime = mimeMatch ? mimeMatch[1].toLowerCase() : "image";
    return `Image (${mime})`;
  }
  if (record.type === "experiment") {
    const appName = TOOL_MAP.get(data.appId)?.name ?? data.appId ?? "Unknown app";
    const labLine = typeof data.state?.labId === "string" ? `\nLab: ${data.state.labId}` : "";
    const stateJson = JSON.stringify(data.state ?? {}, null, 2);
    const previewState = stateJson.length > 1500 ? `${stateJson.slice(0, 1497)}...` : stateJson;
    return `App: ${appName}${labLine}\n\n${previewState}`;
  }
  if (record.type === "note") {
    return String(data.text ?? "");
  }
  return JSON.stringify(record, null, 2);
}

function normalizeHistoryEntry(entry, index, fallbackItem) {
  const snapshot = entry?.snapshot ?? entry?.item ?? entry;
  const revision = entry?.revision ?? entry?.rev ?? snapshot?.revision ?? index + 1;
  const name = entry?.name ?? snapshot?.name ?? fallbackItem.name;
  const record =
    entry?.record !== undefined
      ? entry.record
      : snapshot?.record !== undefined
        ? snapshot.record
        : undefined;
  const parentId =
    entry?.parentId !== undefined
      ? entry.parentId
      : snapshot?.parentId !== undefined
        ? snapshot.parentId
        : undefined;
  const updatedAt =
    entry?.updatedAt ?? entry?.savedAt ?? entry?.timestamp ?? entry?.createdAt ?? entry?.at ?? null;
  return { revision, name, record, parentId, updatedAt };
}

/**
 * Install the local Drive utility onto the Christopia shell.
 * Registers `shell.addUtility("Drive", showDrive)` and returns `showDrive`.
 */
export function installDrive(shell, openFile) {
  ensureStylesheet();

  const state = {
    items: [],
    currentFolderId: null,
    selectedId: null,
    recycleBin: false,
    search: "",
    searchScope: "all", // "all" | "subtree"
    typeFilter: "all", // "all" | "folder" | "matrix" | "function" | "table" | "note" | "image" | "experiment"
    sortBy: "name", // "name" | "modified" | "type"
    sortDir: "asc", // "asc" | "desc"
    pinnedIds: readPinnedFolderIds(),
    mode: "inspect", // "inspect" | "new-folder" | "new-doc" | "import"
    subMode: "overview", // "overview" | "edit" | "save-as" | "rename" | "move" | "history" | "confirm-trash" | "restore-rename"
    draftName: "",
    draftFolderId: null,
    draftRecord: defaultFormValues("note"),
    importText: "",
    importName: "",
    importAutoRename: false,
    historyEntries: null,
    historyLoading: false,
    selectedRevisionIndex: 0,
    statusText: "Ready",
    errorText: "",
    busy: false,
  };

  let dialog = null;
  let previousFocus = null;
  let listOpId = 0;
  let historyOpId = 0;
  let domRefs = null;

  function notifyError(err, fallback) {
    const text = safeErrorText(err, fallback);
    state.errorText = text;
    try {
      shell?.notify?.(text);
    } catch {
      /* ignore notification hook failures */
    }
    renderAlert();
    return text;
  }

  function clearError() {
    if (!state.errorText) return;
    state.errorText = "";
    renderAlert();
  }

  function itemMap(items = state.items) {
    return new Map(items.map((item) => [item.id, item]));
  }

  function activeFolders(items = state.items) {
    return items.filter((item) => !item.trashed && item.record === null);
  }

  function activeFolderIds(items = state.items) {
    return new Set(activeFolders(items).map((folder) => folder.id));
  }

  function folderAncestors(folderId, byId) {
    const trail = [];
    const seen = new Set();
    let cursor = folderId;
    while (cursor !== null && cursor !== undefined) {
      if (seen.has(cursor)) break;
      seen.add(cursor);
      const node = byId.get(cursor);
      if (!node || node.trashed || node.record !== null) break;
      trail.unshift(node);
      cursor = node.parentId ?? null;
    }
    return trail;
  }

  function itemPathLabel(item, byId) {
    if (item.parentId == null) return "My Drive";
    const parent = byId.get(item.parentId);
    if (!parent) return "My Drive (parent missing)";
    if (parent.trashed) return `My Drive / ${parent.name} (in Recycle Bin)`;
    const chain = folderAncestors(item.parentId, byId);
    if (!chain.length) return "My Drive (parent unavailable)";
    return ["My Drive", ...chain.map((f) => f.name)].join(" / ");
  }

  function descendantIds(rootId, items = state.items) {
    const blocked = new Set([rootId]);
    let added = true;
    while (added) {
      added = false;
      for (const item of items) {
        if (!blocked.has(item.id) && item.parentId != null && blocked.has(item.parentId)) {
          blocked.add(item.id);
          added = true;
        }
      }
    }
    return blocked;
  }

  function hasSiblingConflict(name, parentId, excludeId = null) {
    const needle = name.trim().toLowerCase();
    return state.items.some(
      (item) =>
        !item.trashed &&
        item.id !== excludeId &&
        (item.parentId ?? null) === (parentId ?? null) &&
        item.name.trim().toLowerCase() === needle,
    );
  }

  function suggestUniqueName(baseName, parentId, excludeId = null) {
    const base = sanitizeName(baseName);
    if (!hasSiblingConflict(base, parentId, excludeId)) return base;
    for (let n = 2; n < 1000; n++) {
      const suffix = ` (${n})`;
      const trimmedBase = base.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd();
      const candidate = `${trimmedBase}${suffix}`;
      if (!hasSiblingConflict(candidate, parentId, excludeId)) return candidate;
    }
    return `${base.slice(0, MAX_NAME_LENGTH - 8)}-${Date.now().toString(36).slice(-6)}`;
  }

  function visibleListItems() {
    return filterAndSearchItems(state.items, {
      query: state.search,
      recycleBin: state.recycleBin,
      currentFolderId: state.currentFolderId,
      scope: state.searchScope,
      typeFilter: state.typeFilter,
      sortBy: state.sortBy,
      sortDir: state.sortDir,
      getPathLabel: itemPathLabel,
    });
  }

  function togglePinFolder(folderId) {
    if (!folderId) return;
    const exists = state.pinnedIds.includes(folderId);
    if (exists) {
      state.pinnedIds = state.pinnedIds.filter((id) => id !== folderId);
      setStatus("Unpinned folder from Quick Access");
    } else {
      state.pinnedIds = [folderId, ...state.pinnedIds.filter((id) => id !== folderId)].slice(
        0,
        MAX_PINNED_FOLDERS,
      );
      setStatus("Pinned folder to Quick Access");
    }
    writePinnedFolderIds(state.pinnedIds);
    render();
  }

  function revealItemInFolder(item) {
    if (!item || item.trashed) return;
    clearError();
    const activeSet = activeFolderIds();
    const targetParent = item.parentId && activeSet.has(item.parentId) ? item.parentId : null;
    state.recycleBin = false;
    state.currentFolderId = targetParent;
    state.search = "";
    state.typeFilter = "all";
    state.selectedId = item.id;
    state.mode = "inspect";
    state.subMode = "overview";
    state.historyEntries = null;
    setStatus(`Revealed in ${itemPathLabel({ parentId: targetParent }, itemMap())}`);
    render();
    domRefs?.listEl?.querySelector('.drive-row-btn[aria-current="true"]')?.scrollIntoView?.({
      block: "nearest",
    });
  }

  function selectedItem() {
    return state.items.find((item) => item.id === state.selectedId) ?? null;
  }

  async function refreshItems({ keepSelection = true, quiet = false } = {}) {
    const token = ++listOpId;
    try {
      const loaded = await list();
      if (token !== listOpId) return;
      state.items = Array.isArray(loaded) ? loaded : [];
      const byId = itemMap();
      if (state.currentFolderId !== null) {
        const currentFolder = byId.get(state.currentFolderId);
        if (!currentFolder || currentFolder.trashed || currentFolder.record !== null) {
          state.currentFolderId = null;
        }
      }
      if (!keepSelection || !byId.has(state.selectedId)) {
        state.selectedId = null;
        state.subMode = "overview";
      } else {
        const current = byId.get(state.selectedId);
        if (Boolean(current.trashed) !== state.recycleBin) {
          state.selectedId = null;
          state.subMode = "overview";
        }
      }
      render();
    } catch (err) {
      if (token !== listOpId) return;
      if (!quiet) notifyError(err, "Unable to load Drive items.");
    }
  }

  function setStatus(text) {
    state.statusText = text;
    if (domRefs) domRefs.statusAction.textContent = text;
  }

  function renderAlert() {
    if (!domRefs) return;
    domRefs.alertText.textContent = state.errorText;
    domRefs.alertBox.hidden = !state.errorText;
  }

  function renderQuickAccess() {
    const { quickAccessBar, quickAccessList } = domRefs;
    const byId = itemMap();
    const pinnedFolders = state.pinnedIds
      .map((id) => byId.get(id))
      .filter((folder) => folder && !folder.trashed && folder.record === null);

    if (!pinnedFolders.length) {
      quickAccessBar.hidden = true;
      quickAccessList.replaceChildren();
      return;
    }

    quickAccessBar.hidden = false;
    const buttons = pinnedFolders.map((folder) => {
      const isCurrent = !state.recycleBin && state.currentFolderId === folder.id;
      const btn = el(
        "button",
        {
          type: "button",
          className: "drive-quick-btn",
          disabled: state.busy,
        },
        el("img", {
          src: assetUrl(TYPE_META.folder.icon),
          alt: "",
          width: 14,
          height: 14,
        }),
        el("span", { className: "drive-quick-btn-label", textContent: folder.name }),
      );
      btn.dataset.folderId = folder.id;
      if (isCurrent) btn.setAttribute("aria-current", "location");
      btn.addEventListener("click", () => enterFolder(folder.id));
      return btn;
    });
    quickAccessList.replaceChildren(...buttons);
  }

  function renderToolbar() {
    const {
      upBtn,
      breadcrumbs,
      newFolderBtn,
      newDocBtn,
      importBtn,
      exportBtn,
      recycleBtn,
      searchInput,
      clearSearchBtn,
      scopeSelect,
      typeFilterSelect,
      sortBySelect,
      sortDirBtn,
    } = domRefs;

    const byId = itemMap();
    const trail = state.currentFolderId ? folderAncestors(state.currentFolderId, byId) : [];

    upBtn.disabled = state.busy || state.recycleBin || state.currentFolderId === null;
    newFolderBtn.disabled = state.busy || state.recycleBin;
    newDocBtn.disabled = state.busy || state.recycleBin;
    importBtn.disabled = state.busy || state.recycleBin;
    exportBtn.disabled = state.busy || state.recycleBin;

    exportBtn.textContent = state.currentFolderId === null ? "Export Drive" : "Export folder";
    newFolderBtn.setAttribute("aria-expanded", String(state.mode === "new-folder"));
    newDocBtn.setAttribute("aria-expanded", String(state.mode === "new-doc"));
    importBtn.setAttribute("aria-expanded", String(state.mode === "import"));
    recycleBtn.setAttribute("aria-pressed", String(state.recycleBin));

    const trashedCount = state.items.filter((item) => item.trashed).length;
    recycleBtn.textContent = trashedCount ? `Recycle Bin (${trashedCount})` : "Recycle Bin";

    if (searchInput.value !== state.search) searchInput.value = state.search;
    clearSearchBtn.disabled = !state.search && state.typeFilter === "all";

    if (scopeSelect.value !== state.searchScope) scopeSelect.value = state.searchScope;
    scopeSelect.disabled = state.busy || state.recycleBin;

    if (typeFilterSelect.value !== state.typeFilter) typeFilterSelect.value = state.typeFilter;
    typeFilterSelect.disabled = state.busy;

    if (sortBySelect.value !== state.sortBy) sortBySelect.value = state.sortBy;
    sortBySelect.disabled = state.busy;

    sortDirBtn.disabled = state.busy;
    sortDirBtn.textContent = state.sortDir === "desc" ? "↓ Desc" : "↑ Asc";
    sortDirBtn.setAttribute(
      "aria-label",
      `Sort direction: ${state.sortDir === "desc" ? "Descending" : "Ascending"}`,
    );
    sortDirBtn.setAttribute("aria-pressed", String(state.sortDir === "desc"));

    const crumbs = [{ id: null, name: "My Drive" }, ...trail.map((f) => ({ id: f.id, name: f.name }))];
    const items = crumbs.map((crumb, idx) => {
      const isLast = !state.recycleBin && idx === crumbs.length - 1;
      const btn = el("button", {
        type: "button",
        className: "drive-crumb-btn",
        textContent: crumb.name,
      });
      if (isLast) btn.setAttribute("aria-current", "page");
      btn.addEventListener("click", () => {
        clearError();
        state.recycleBin = false;
        state.currentFolderId = crumb.id;
        state.mode = "inspect";
        state.subMode = "overview";
        render();
      });
      return el("li", {}, btn);
    });
    if (state.recycleBin) {
      const binCrumb = el("button", {
        type: "button",
        className: "drive-crumb-btn",
        textContent: "Recycle Bin",
      });
      binCrumb.setAttribute("aria-current", "page");
      items.push(el("li", {}, binCrumb));
    }
    breadcrumbs.replaceChildren(...items);
    renderQuickAccess();
  }

  function renderIcon(item) {
    const kind = item.record === null ? "folder" : item.record?.type;
    if (kind === "experiment") {
      const appIcon = TOOL_MAP.get(item.record?.data?.appId)?.icon;
      if (appIcon) {
        return el("img", {
          className: "drive-row-icon",
          src: assetUrl(appIcon),
          alt: "",
          width: 18,
          height: 18,
        });
      }
    }
    const meta = TYPE_META[kind];
    if (meta) {
      return el("img", {
        className: "drive-row-icon",
        src: assetUrl(meta.icon),
        alt: "",
        width: 18,
        height: 18,
      });
    }
    return el("span", { className: "drive-row-icon", ariaHidden: "true", textContent: "?" });
  }

  function itemKindBadge(item) {
    if (item.record === null) return "Folder";
    if (!isRecordValid(item.record)) return "Invalid";
    if (item.record.type === "experiment") {
      return TOOL_MAP.get(item.record.data?.appId)?.name ?? "Experiment";
    }
    return TYPE_META[item.record.type]?.label ?? item.record.type;
  }

  function renderList() {
    const { listHeadTitle, listHeadCount, listEl } = domRefs;
    const byId = itemMap();
    const visible = visibleListItems();
    const focusedId = document.activeElement?.closest?.(".drive-row-btn")?.dataset?.itemId;

    const hasQuery = Boolean(state.search.trim());
    const hasFilter = state.typeFilter !== "all";
    listHeadTitle.textContent = state.recycleBin
      ? "Recycle Bin"
      : hasQuery
        ? "Search Results"
        : hasFilter
          ? "Filtered Results"
          : state.currentFolderId
            ? byId.get(state.currentFolderId)?.name ?? "Folder"
            : "My Drive";
    listHeadCount.textContent = `${visible.length} item${visible.length === 1 ? "" : "s"}`;

    if (!visible.length) {
      const msg = hasQuery || hasFilter
        ? "No matching files or folders."
        : state.recycleBin
          ? "Recycle Bin is empty."
          : "This folder is empty. Create a folder, document, or import JSON.";
      listEl.replaceChildren(el("li", {}, el("p", { className: "drive-empty", textContent: msg })));
      return;
    }

    const activeSet = activeFolderIds();
    const rows = visible.map((item) => {
      const isSelected = item.id === state.selectedId && state.mode === "inspect";
      const showPath =
        state.recycleBin ||
        hasQuery ||
        hasFilter ||
        (state.currentFolderId === null && item.parentId != null && !activeSet.has(item.parentId));
      const metaText =
        item.record === null
          ? "Folder"
          : `${itemKindBadge(item)} · r${item.revision ?? 1}`;

      const btn = el(
        "button",
        {
          type: "button",
          className: "drive-row-btn",
        },
        renderIcon(item),
        el(
          "span",
          { className: "drive-row-main" },
          el("span", { className: "drive-row-name", textContent: item.name }),
          ...(showPath
            ? [el("span", { className: "drive-row-path", textContent: itemPathLabel(item, byId) })]
            : []),
        ),
        el("span", { className: "drive-row-meta", textContent: metaText }),
      );
      btn.dataset.itemId = item.id;
      btn.setAttribute("aria-current", String(isSelected));
      btn.addEventListener("click", () => {
        clearError();
        if (state.selectedId === item.id && state.mode === "inspect" && state.subMode === "overview") {
          renderAlert();
          renderStatusBar();
          return;
        }
        state.selectedId = item.id;
        state.mode = "inspect";
        state.subMode = "overview";
        state.historyEntries = null;
        for (const rowBtn of listEl.querySelectorAll(".drive-row-btn")) {
          rowBtn.setAttribute("aria-current", String(rowBtn.dataset.itemId === item.id));
        }
        renderToolbar();
        renderAlert();
        renderInspector();
        renderStatusBar();
      });
      btn.addEventListener("dblclick", () => {
        if (item.trashed) return;
        if (item.record === null) {
          enterFolder(item.id);
        } else if (!isRecordValid(item.record)) {
          notifyError("Document record failed schema validation.");
        } else {
          const dests = safeDestinations(item.record);
          if (dests.length) handleOpenWith(item, dests[0]);
          else notifyError("No compatible app is available for this document.");
        }
      });
      return el("li", {}, btn);
    });

    listEl.replaceChildren(...rows);

    if (focusedId) {
      const target = [...listEl.querySelectorAll(".drive-row-btn")].find(
        (button) => button.dataset.itemId === focusedId,
      );
      target?.focus();
    }
  }

  function enterFolder(folderId) {
    clearError();
    state.recycleBin = false;
    state.currentFolderId = folderId;
    state.selectedId = null;
    state.search = "";
    state.mode = "inspect";
    state.subMode = "overview";
    render();
  }

  function focusInspectorInput() {
    const first = domRefs.inspector.querySelector("input, select, textarea, button");
    first?.focus?.();
    if (window.matchMedia?.("(max-width: 699px)")?.matches) {
      domRefs.inspector.scrollIntoView?.({ block: "nearest" });
    }
  }

  function renderRecordFields(values, onChange) {
    const fields = [];
    if (values.type === "matrix") {
      const textInput = el("textarea", {
        id: "drive-doc-matrix-text",
        rows: 5,
        spellcheck: false,
        value: values.text ?? "",
      });
      textInput.addEventListener("input", () => {
        values.text = textInput.value;
        onChange?.();
      });
      const opSelect = el(
        "select",
        { id: "drive-doc-matrix-op" },
        ...MATRIX_OPS.map((op) =>
          el("option", { value: op.value, textContent: op.label, selected: values.op === op.value }),
        ),
      );
      opSelect.addEventListener("change", () => {
        values.op = opSelect.value;
        onChange?.();
      });
      fields.push(
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-doc-matrix-text", textContent: "Matrix rows" }),
          textInput,
        ),
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-doc-matrix-op", textContent: "Operation" }),
          opSelect,
        ),
      );
    } else if (values.type === "function") {
      const exprInput = el("textarea", {
        id: "drive-doc-fn-exprs",
        rows: 3,
        spellcheck: false,
        value: values.expressionsText ?? "",
        placeholder: "One expression per line, e.g. sin(x)",
      });
      exprInput.addEventListener("input", () => {
        values.expressionsText = exprInput.value;
        onChange?.();
      });
      const modeSelect = el(
        "select",
        { id: "drive-doc-fn-mode" },
        el("option", { value: "2d", textContent: "2D: y = f(x)", selected: values.mode !== "3d" }),
        el("option", { value: "3d", textContent: "3D: z = f(x, y)", selected: values.mode === "3d" }),
      );
      modeSelect.addEventListener("change", () => {
        values.mode = modeSelect.value;
        onChange?.();
      });
      const rangeInput = (id, label, key) => {
        const input = el("input", {
          id,
          type: "number",
          step: "any",
          value: values[key] ?? "",
        });
        input.addEventListener("input", () => {
          values[key] = input.value;
          onChange?.();
        });
        return el("div", { className: "drive-field" }, el("label", { htmlFor: id, textContent: label }), input);
      };
      const pointsInput = el("textarea", {
        id: "drive-doc-fn-points",
        rows: 2,
        spellcheck: false,
        value: values.pointsText ?? "",
        placeholder: "Optional JSON points, e.g. [[0,1],[2,4]]",
      });
      pointsInput.addEventListener("input", () => {
        values.pointsText = pointsInput.value;
        onChange?.();
      });
      fields.push(
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-doc-fn-exprs", textContent: "Expressions (one per line)" }),
          exprInput,
        ),
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-doc-fn-mode", textContent: "Mode" }),
          modeSelect,
        ),
        el(
          "div",
          { className: "drive-ranges" },
          rangeInput("drive-doc-xmin", "x min", "xMin"),
          rangeInput("drive-doc-xmax", "x max", "xMax"),
          rangeInput("drive-doc-ymin", "y min", "yMin"),
          rangeInput("drive-doc-ymax", "y max", "yMax"),
        ),
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-doc-fn-points", textContent: "Points (optional JSON)" }),
          pointsInput,
        ),
      );
    } else {
      const noteInput = el("textarea", {
        id: "drive-doc-note-text",
        rows: 6,
        value: values.text ?? "",
      });
      noteInput.addEventListener("input", () => {
        values.text = noteInput.value;
        onChange?.();
      });
      fields.push(
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-doc-note-text", textContent: "Note text" }),
          noteInput,
        ),
      );
    }
    return fields;
  }

  function folderOptions(excludeIds = new Set()) {
    const byId = itemMap();
    const listFolders = activeFolders()
      .filter((folder) => !excludeIds.has(folder.id))
      .map((folder) => ({
        id: folder.id,
        label: itemPathLabel({ parentId: folder.id }, byId),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
    return [{ id: "", label: "My Drive (Root)" }, ...listFolders];
  }

  async function runMutation(work, successStatus) {
    if (state.busy) return null;
    clearError();
    state.busy = true;
    renderToolbar();
    try {
      const result = await work();
      if (successStatus) setStatus(successStatus);
      return result;
    } catch (err) {
      notifyError(err, "Could not complete Drive operation.");
      await refreshItems({ keepSelection: true, quiet: true });
      return null;
    } finally {
      state.busy = false;
      render();
    }
  }

  async function handleOpenWith(item, appId) {
    if (typeof openFile !== "function") {
      notifyError("Open handler is unavailable.");
      return;
    }
    if (state.busy) return;
    clearError();
    state.busy = true;
    renderToolbar();
    try {
      const fresh = await get(item.id);
      if (!fresh || fresh.trashed) {
        await refreshItems({ keepSelection: false, quiet: true });
        throw new Error(
          fresh?.trashed
            ? "Restore this item from Recycle Bin before opening."
            : "This item no longer exists in Drive.",
        );
      }
      const valid = normalizeTypedRecord(fresh.record);
      const allowed = safeDestinations(valid);
      if (!allowed.includes(appId)) {
        throw new Error("Selected app cannot open this document type.");
      }
      setStatus(`Opening ${fresh.name}...`);
      await openFile(fresh, appId);
      closeDialog({ restoreFocus: false });
    } catch (err) {
      notifyError(err, "Failed to open document.");
      state.busy = false;
      render();
      return;
    }
    state.busy = false;
  }

  async function handleExportItem(item, overrideRecord = null) {
    try {
      clearError();
      if (overrideRecord === null && item.record === null) {
        return handleExportFolder(item.id, item.name);
      }
      const valid = normalizeTypedRecord(overrideRecord ?? item.record);
      const text = JSON.stringify(valid, null, 2);
      if (byteLength(text) > MAX_EXPORT_BYTES) {
        throw new Error("Export exceeds the 512 KB size limit.");
      }
      download(`${safeFilename(item.name)}.${valid.type}.json`, text, "application/json");
      setStatus(`Exported ${item.name}`);
    } catch (err) {
      notifyError(err, "Unable to export JSON.");
    }
  }

  function handleExportFolder(rootId, labelName) {
    try {
      clearError();
      const active = state.items.filter((item) => !item.trashed);
      let scoped;
      if (rootId === null) {
        scoped = active;
      } else {
        const ids = descendantIds(rootId, active);
        ids.delete(rootId);
        scoped = active.filter((item) => ids.has(item.id));
      }
      if (!scoped.length) {
        throw new Error("There are no active items in this folder to export.");
      }
      if (scoped.length > MAX_BUNDLE_ITEMS) {
        throw new Error(`Export exceeds the ${MAX_BUNDLE_ITEMS}-item limit.`);
      }
      const exportedItems = scoped.map((item) => {
        const record = item.record === null ? null : normalizeTypedRecord(item.record);
        const parentId = item.parentId === rootId ? null : item.parentId ?? null;
        return { id: item.id, parentId, name: item.name, record };
      });
      const bundle = {
        kind: "christopia-drive-bundle",
        version: 1,
        exportedAt: new Date().toISOString(),
        items: exportedItems,
      };
      const text = JSON.stringify(bundle, null, 2);
      if (byteLength(text) > MAX_EXPORT_BYTES) {
        throw new Error("Export exceeds the 512 KB size limit.");
      }
      download(`${safeFilename(labelName)}-drive-bundle.json`, text, "application/json");
      setStatus(`Exported ${exportedItems.length} item${exportedItems.length === 1 ? "" : "s"}`);
    } catch (err) {
      notifyError(err, "Unable to export Drive bundle.");
    }
  }

  async function loadItemHistory(item) {
    const token = ++historyOpId;
    state.historyLoading = true;
    state.historyEntries = null;
    state.selectedRevisionIndex = 0;
    renderInspector();
    try {
      const entries = await history(item.id);
      if (token !== historyOpId) return;
      const listEntries = Array.isArray(entries) ? entries : [];
      const normalized = listEntries.map((entry, idx) => normalizeHistoryEntry(entry, idx, item));
      normalized.sort((a, b) => Number(b.revision) - Number(a.revision));
      state.historyEntries = normalized;
    } catch (err) {
      if (token !== historyOpId) return;
      state.historyEntries = [];
      notifyError(err, "Could not load revision history.");
    } finally {
      if (token === historyOpId) {
        state.historyLoading = false;
        renderInspector();
      }
    }
  }

  function renderNewFolderForm() {
    const byId = itemMap();
    const form = el("form", { className: "drive-form" });
    const nameInput = el("input", {
      id: "drive-new-folder-name",
      type: "text",
      maxLength: MAX_NAME_LENGTH,
      required: true,
      value: state.draftName,
      placeholder: "e.g. Linear Algebra",
    });
    nameInput.addEventListener("input", () => (state.draftName = nameInput.value));

    const cancel = el("button", { type: "button", textContent: "Cancel" });
    cancel.addEventListener("click", () => {
      clearError();
      state.mode = "inspect";
      render();
    });

    form.append(
      el("div", { className: "drive-section-head" }, el("h3", { textContent: "New Folder" })),
      el("p", {
        className: "drive-hint",
        textContent: `Location: ${itemPathLabel({ parentId: state.currentFolderId }, byId)}`,
      }),
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-new-folder-name", textContent: "Folder name" }),
        nameInput,
      ),
      el(
        "div",
        { className: "drive-form-actions" },
        el("button", {
          type: "submit",
          className: "drive-btn-primary",
          textContent: "Create folder",
          disabled: state.busy,
        }),
        cancel,
      ),
    );

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      let cleanName;
      try {
        cleanName = sanitizeName(nameInput.value);
        if (hasSiblingConflict(cleanName, state.currentFolderId)) {
          throw new Error(`An active item named "${cleanName}" already exists here.`);
        }
      } catch (err) {
        notifyError(err);
        return;
      }
      const created = await runMutation(async () => {
        const item = await create({
          name: cleanName,
          parentId: state.currentFolderId,
          record: null,
        });
        await refreshItems({ keepSelection: false, quiet: true });
        state.selectedId = item?.id ?? null;
        state.mode = "inspect";
        state.subMode = "overview";
        return item;
      }, `Created folder "${cleanName}"`);
      if (!created) nameInput.focus();
    });

    domRefs.inspector.replaceChildren(form);
  }

  function renderNewDocumentForm() {
    const byId = itemMap();
    const form = el("form", { className: "drive-form" });
    const nameInput = el("input", {
      id: "drive-new-doc-name",
      type: "text",
      maxLength: MAX_NAME_LENGTH,
      required: true,
      value: state.draftName,
      placeholder: "e.g. Homework Matrix",
    });
    nameInput.addEventListener("input", () => (state.draftName = nameInput.value));

    const typeSelect = el(
      "select",
      { id: "drive-new-doc-type" },
      el("option", { value: "matrix", textContent: "Matrix", selected: state.draftRecord.type === "matrix" }),
      el("option", { value: "function", textContent: "Function Plot", selected: state.draftRecord.type === "function" }),
      el("option", { value: "note", textContent: "Note", selected: state.draftRecord.type === "note" }),
    );
    typeSelect.addEventListener("change", () => {
      state.draftRecord = defaultFormValues(typeSelect.value);
      renderInspector();
      domRefs.inspector.querySelector("#drive-new-doc-type")?.focus();
    });

    const cancel = el("button", { type: "button", textContent: "Cancel" });
    cancel.addEventListener("click", () => {
      clearError();
      state.mode = "inspect";
      render();
    });

    form.append(
      el("div", { className: "drive-section-head" }, el("h3", { textContent: "New Document" })),
      el("p", {
        className: "drive-hint",
        textContent: `Location: ${itemPathLabel({ parentId: state.currentFolderId }, byId)}`,
      }),
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-new-doc-name", textContent: "Document name" }),
        nameInput,
      ),
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-new-doc-type", textContent: "Type" }),
        typeSelect,
      ),
      ...renderRecordFields(state.draftRecord),
      el(
        "div",
        { className: "drive-form-actions" },
        el("button", {
          type: "submit",
          className: "drive-btn-primary",
          textContent: "Create document",
          disabled: state.busy,
        }),
        cancel,
      ),
    );

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      let cleanName;
      let record;
      try {
        cleanName = sanitizeName(nameInput.value);
        if (hasSiblingConflict(cleanName, state.currentFolderId)) {
          throw new Error(`An active item named "${cleanName}" already exists here.`);
        }
        record = buildRecordFromValues(state.draftRecord);
      } catch (err) {
        notifyError(err);
        return;
      }
      await runMutation(async () => {
        const item = await create({
          name: cleanName,
          parentId: state.currentFolderId,
          record,
        });
        await refreshItems({ keepSelection: false, quiet: true });
        state.selectedId = item?.id ?? null;
        state.mode = "inspect";
        state.subMode = "overview";
        return item;
      }, `Created "${cleanName}"`);
    });

    domRefs.inspector.replaceChildren(form);
  }

  function renderImportForm() {
    const form = el("form", { className: "drive-form" });
    const fileInput = el("input", {
      id: "drive-import-file",
      type: "file",
      accept: ".json,application/json",
    });
    const nameInput = el("input", {
      id: "drive-import-name",
      type: "text",
      maxLength: MAX_NAME_LENGTH,
      value: state.importName,
      placeholder: "Document name (used for single typed records)",
    });
    nameInput.addEventListener("input", () => (state.importName = nameInput.value));

    const jsonInput = el("textarea", {
      id: "drive-import-json",
      rows: 6,
      spellcheck: false,
      value: state.importText,
      placeholder: '{"version": 1, "type": "note", "data": {"text": "..."}}',
    });
    jsonInput.addEventListener("input", () => (state.importText = jsonInput.value));

    fileInput.addEventListener("change", async () => {
      clearError();
      const file = fileInput.files?.[0];
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) {
        notifyError(`"${file.name}" exceeds the 512 KB import limit.`);
        fileInput.value = "";
        return;
      }
      try {
        const text = await file.text();
        state.importText = text;
        jsonInput.value = text;
        if (!state.importName.trim()) {
          const base = file.name.replace(/\.(matrix|function|note)?\.json$/i, "");
          state.importName = base;
          nameInput.value = base;
        }
      } catch (err) {
        notifyError(err, "Could not read selected file.");
      }
    });

    const autoRenameBox = el("input", {
      id: "drive-import-autorename",
      type: "checkbox",
      checked: state.importAutoRename,
    });
    autoRenameBox.addEventListener("change", () => {
      state.importAutoRename = autoRenameBox.checked;
    });

    const cancel = el("button", { type: "button", textContent: "Cancel" });
    cancel.addEventListener("click", () => {
      clearError();
      state.mode = "inspect";
      render();
    });

    form.append(
      el("div", { className: "drive-section-head" }, el("h3", { textContent: "Import Typed JSON" })),
      el("p", {
        className: "drive-hint",
        textContent: "Bounded to 512 KB and 200 items. Supports matrix, function, note, or Drive bundles.",
      }),
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-import-file", textContent: "JSON file" }),
        fileInput,
      ),
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-import-name", textContent: "Document name (optional)" }),
        nameInput,
      ),
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-import-json", textContent: "Or paste JSON" }),
        jsonInput,
      ),
      el(
        "div",
        { className: "field-row" },
        autoRenameBox,
        el("label", { htmlFor: "drive-import-autorename", textContent: "Rename automatically if name exists" }),
      ),
      el(
        "div",
        { className: "drive-form-actions" },
        el("button", {
          type: "submit",
          className: "drive-btn-primary",
          textContent: "Import",
          disabled: state.busy,
        }),
        cancel,
      ),
    );

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      let payload;
      try {
        payload = parseImportedPayload(jsonInput.value, nameInput.value);
      } catch (err) {
        notifyError(err);
        return;
      }

      if (payload.kind === "single") {
        let finalName = payload.name;
        if (hasSiblingConflict(finalName, state.currentFolderId)) {
          if (state.importAutoRename) {
            finalName = suggestUniqueName(finalName, state.currentFolderId);
          } else {
            notifyError(`An active item named "${finalName}" already exists here.`);
            return;
          }
        }
        await runMutation(async () => {
          const item = await create({
            name: finalName,
            parentId: state.currentFolderId,
            record: payload.record,
          });
          state.importText = "";
          state.importName = "";
          await refreshItems({ keepSelection: false, quiet: true });
          state.selectedId = item?.id ?? null;
          state.mode = "inspect";
          state.subMode = "overview";
          return item;
        }, `Imported "${finalName}"`);
        return;
      }

      // Bundle import: create folders top-down, then documents, mapping source IDs safely.
      await runMutation(async () => {
        const remaining = [...payload.items];
        const sourceIdSet = new Set(remaining.map((entry) => entry.sourceId));
        const createdIds = new Map();
        const ordered = [];
        while (remaining.length) {
          let progressed = false;
          for (let i = 0; i < remaining.length; ) {
            const entry = remaining[i];
            const parentInBundle = entry.sourceParentId && sourceIdSet.has(entry.sourceParentId);
            if (!parentInBundle || createdIds.has(entry.sourceParentId)) {
              ordered.push(entry);
              createdIds.set(entry.sourceId, true);
              remaining.splice(i, 1);
              progressed = true;
            } else {
              i++;
            }
          }
          if (!progressed) throw new Error("Bundle folder hierarchy could not be resolved.");
        }

        const realIds = new Map();
        let count = 0;
        let lastCreated = null;
        try {
          for (const entry of ordered) {
            const targetParent =
              entry.sourceParentId && realIds.has(entry.sourceParentId)
                ? realIds.get(entry.sourceParentId)
                : state.currentFolderId;
            let entryName = entry.name;
            if (hasSiblingConflict(entryName, targetParent)) {
              if (state.importAutoRename) {
                entryName = suggestUniqueName(entryName, targetParent);
              } else {
                throw new Error(`Duplicate name "${entryName}" in destination folder.`);
              }
            }
            const created = await create({
              name: entryName,
              parentId: targetParent,
              record: entry.record,
            });
            realIds.set(entry.sourceId, created.id);
            state.items.push(created);
            lastCreated = created;
            count++;
          }
        } catch (err) {
          await refreshItems({ keepSelection: false, quiet: true });
          const prefix = count > 0 ? `Imported ${count} item(s) before stopping: ` : "";
          throw new Error(`${prefix}${safeErrorText(err)}`);
        }

        state.importText = "";
        state.importName = "";
        await refreshItems({ keepSelection: false, quiet: true });
        state.selectedId = lastCreated?.id ?? null;
        state.mode = "inspect";
        state.subMode = "overview";
        return count;
      }, `Imported ${payload.items.length} item(s)`);
    });

    domRefs.inspector.replaceChildren(form);
  }

  function renderSubPanel(item) {
    const byId = itemMap();

    if (state.subMode === "edit" && item.record !== null) {
      const form = el("form", { className: "drive-form" });
      const saveAsBtn = el("button", { type: "button", textContent: "Save As..." });
      saveAsBtn.addEventListener("click", () => {
        clearError();
        state.draftName = suggestUniqueName(`${item.name} (copy)`, item.parentId ?? null);
        state.draftFolderId = item.parentId ?? null;
        state.subMode = "save-as";
        renderInspector();
        focusInspectorInput();
      });
      const cancel = el("button", { type: "button", textContent: "Cancel" });
      cancel.addEventListener("click", () => {
        clearError();
        state.subMode = "overview";
        renderInspector();
      });
      form.append(
        el("h4", { textContent: "Edit document", style: "margin:0;font-size:12px;" }),
        ...renderRecordFields(state.draftRecord),
        el(
          "div",
          { className: "drive-form-actions" },
          el("button", {
            type: "submit",
            className: "drive-btn-primary",
            textContent: "Save revision",
            disabled: state.busy,
          }),
          saveAsBtn,
          cancel,
        ),
      );
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        let record;
        try {
          record = buildRecordFromValues(state.draftRecord);
        } catch (err) {
          notifyError(err);
          return;
        }
        await runMutation(async () => {
          const updated = await update(item.id, item.revision, { record });
          await refreshItems({ keepSelection: true, quiet: true });
          state.subMode = "overview";
          return updated;
        }, `Saved revision for "${item.name}"`);
      });
      return [form];
    }

    if (state.subMode === "save-as" && item.record !== null) {
      const form = el("form", { className: "drive-form" });
      const nameInput = el("input", {
        id: "drive-saveas-name",
        type: "text",
        maxLength: MAX_NAME_LENGTH,
        required: true,
        value: state.draftName,
      });
      nameInput.addEventListener("input", () => (state.draftName = nameInput.value));

      const folderSelect = el(
        "select",
        { id: "drive-saveas-folder" },
        ...folderOptions().map((opt) =>
          el("option", {
            value: opt.id,
            textContent: opt.label,
            selected: (state.draftFolderId ?? "") === opt.id,
          }),
        ),
      );
      folderSelect.addEventListener("change", () => {
        state.draftFolderId = folderSelect.value || null;
      });

      const cancel = el("button", { type: "button", textContent: "Cancel" });
      cancel.addEventListener("click", () => {
        clearError();
        state.subMode = "overview";
        renderInspector();
      });

      form.append(
        el("h4", { textContent: "Save As", style: "margin:0;font-size:12px;" }),
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-saveas-name", textContent: "New document name" }),
          nameInput,
        ),
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-saveas-folder", textContent: "Destination folder" }),
          folderSelect,
        ),
        el(
          "div",
          { className: "drive-form-actions" },
          el("button", {
            type: "submit",
            className: "drive-btn-primary",
            textContent: "Save copy",
            disabled: state.busy,
          }),
          cancel,
        ),
      );

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        let cleanName;
        let record;
        const targetFolderId = folderSelect.value || null;
        try {
          cleanName = sanitizeName(nameInput.value);
          if (hasSiblingConflict(cleanName, targetFolderId)) {
            throw new Error(`An active item named "${cleanName}" already exists there.`);
          }
          record =
            state.draftRecord && state.draftRecord.type === item.record.type
              ? buildRecordFromValues(state.draftRecord)
              : normalizeTypedRecord(item.record);
        } catch (err) {
          notifyError(err);
          return;
        }
        await runMutation(async () => {
          const created = await create({
            name: cleanName,
            parentId: targetFolderId,
            record,
          });
          state.currentFolderId = targetFolderId;
          await refreshItems({ keepSelection: false, quiet: true });
          state.selectedId = created?.id ?? null;
          state.subMode = "overview";
          return created;
        }, `Saved copy "${cleanName}"`);
      });
      return [form];
    }

    if (state.subMode === "rename") {
      const form = el("form", { className: "drive-form" });
      const nameInput = el("input", {
        id: "drive-rename-input",
        type: "text",
        maxLength: MAX_NAME_LENGTH,
        required: true,
        value: state.draftName,
      });
      nameInput.addEventListener("input", () => (state.draftName = nameInput.value));
      const cancel = el("button", { type: "button", textContent: "Cancel" });
      cancel.addEventListener("click", () => {
        clearError();
        state.subMode = "overview";
        renderInspector();
      });

      form.append(
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-rename-input", textContent: "New name" }),
          nameInput,
        ),
        el(
          "div",
          { className: "drive-form-actions" },
          el("button", {
            type: "submit",
            className: "drive-btn-primary",
            textContent: "Save name",
            disabled: state.busy,
          }),
          cancel,
        ),
      );
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        let cleanName;
        try {
          cleanName = sanitizeName(nameInput.value);
          if (hasSiblingConflict(cleanName, item.parentId ?? null, item.id)) {
            throw new Error(`An active item named "${cleanName}" already exists here.`);
          }
        } catch (err) {
          notifyError(err);
          return;
        }
        await runMutation(async () => {
          const updated = await update(item.id, item.revision, { name: cleanName });
          await refreshItems({ keepSelection: true, quiet: true });
          state.subMode = "overview";
          return updated;
        }, `Renamed to "${cleanName}"`);
      });
      return [form];
    }

    if (state.subMode === "move") {
      const form = el("form", { className: "drive-form" });
      const excluded = item.record === null ? descendantIds(item.id) : new Set([item.id]);
      const folderSelect = el(
        "select",
        { id: "drive-move-target" },
        ...folderOptions(excluded).map((opt) =>
          el("option", {
            value: opt.id,
            textContent: opt.label,
            selected: (state.draftFolderId ?? "") === opt.id,
          }),
        ),
      );
      folderSelect.addEventListener("change", () => {
        state.draftFolderId = folderSelect.value || null;
      });
      const cancel = el("button", { type: "button", textContent: "Cancel" });
      cancel.addEventListener("click", () => {
        clearError();
        state.subMode = "overview";
        renderInspector();
      });

      form.append(
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-move-target", textContent: "Move to folder" }),
          folderSelect,
        ),
        el(
          "div",
          { className: "drive-form-actions" },
          el("button", {
            type: "submit",
            className: "drive-btn-primary",
            textContent: "Move",
            disabled: state.busy,
          }),
          cancel,
        ),
      );
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const targetId = folderSelect.value || null;
        if (targetId === (item.parentId ?? null)) {
          state.subMode = "overview";
          renderInspector();
          return;
        }
        try {
          if (hasSiblingConflict(item.name, targetId, item.id)) {
            throw new Error(`An active item named "${item.name}" already exists in that folder.`);
          }
        } catch (err) {
          notifyError(err);
          return;
        }
        await runMutation(async () => {
          const updated = await update(item.id, item.revision, { parentId: targetId });
          await refreshItems({ keepSelection: true, quiet: true });
          state.subMode = "overview";
          return updated;
        }, `Moved "${item.name}"`);
      });
      return [form];
    }

    if (state.subMode === "confirm-trash") {
      const childCount =
        item.record === null
          ? state.items.filter((other) => !other.trashed && other.parentId === item.id).length
          : 0;
      const confirmBtn = el("button", {
        type: "button",
        className: "drive-btn-danger drive-btn-primary",
        textContent: "Move to Recycle Bin",
        disabled: state.busy,
      });
      confirmBtn.addEventListener("click", async () => {
        await runMutation(async () => {
          const updated = await update(item.id, item.revision, { trashed: true });
          if (state.currentFolderId === item.id) {
            state.currentFolderId = item.parentId ?? null;
          }
          await refreshItems({ keepSelection: false, quiet: true });
          state.selectedId = null;
          state.subMode = "overview";
          return updated;
        }, `Moved "${item.name}" to Recycle Bin`);
      });
      const cancelBtn = el("button", { type: "button", textContent: "Cancel" });
      cancelBtn.addEventListener("click", () => {
        clearError();
        state.subMode = "overview";
        renderInspector();
      });
      const msg =
        childCount > 0
          ? `Move folder "${item.name}" (${childCount} child item${childCount === 1 ? "" : "s"}) to the Recycle Bin?`
          : `Move "${item.name}" to the Recycle Bin?`;
      return [
        el(
          "div",
          { className: "drive-confirm-box" },
          el("p", { style: "margin:0;", textContent: msg }),
          el("div", { className: "drive-form-actions" }, confirmBtn, cancelBtn),
        ),
      ];
    }

    if (state.subMode === "restore-rename") {
      const form = el("form", { className: "drive-form" });
      const targetParent =
        item.parentId && activeFolderIds().has(item.parentId) ? item.parentId : null;
      const nameInput = el("input", {
        id: "drive-restore-name",
        type: "text",
        maxLength: MAX_NAME_LENGTH,
        required: true,
        value: state.draftName,
      });
      nameInput.addEventListener("input", () => (state.draftName = nameInput.value));
      const cancel = el("button", { type: "button", textContent: "Cancel" });
      cancel.addEventListener("click", () => {
        clearError();
        state.subMode = "overview";
        renderInspector();
      });
      form.append(
        el("p", {
          className: "drive-hint",
          textContent: `Choose a unique name to restore into ${itemPathLabel({ parentId: targetParent }, byId)}:`,
        }),
        el(
          "div",
          { className: "drive-field" },
          el("label", { htmlFor: "drive-restore-name", textContent: "Restore as" }),
          nameInput,
        ),
        el(
          "div",
          { className: "drive-form-actions" },
          el("button", {
            type: "submit",
            className: "drive-btn-primary",
            textContent: "Restore item",
            disabled: state.busy,
          }),
          cancel,
        ),
      );
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        let cleanName;
        try {
          cleanName = sanitizeName(nameInput.value);
          if (hasSiblingConflict(cleanName, targetParent, item.id)) {
            throw new Error(`An active item named "${cleanName}" already exists there.`);
          }
        } catch (err) {
          notifyError(err);
          return;
        }
        await runMutation(async () => {
          const patch = { trashed: false, name: cleanName };
          if (targetParent !== (item.parentId ?? null)) patch.parentId = targetParent;
          const updated = await update(item.id, item.revision, patch);
          await refreshItems({ keepSelection: false, quiet: true });
          state.recycleBin = false;
          state.currentFolderId = targetParent;
          state.selectedId = updated?.id ?? item.id;
          state.subMode = "overview";
          return updated;
        }, `Restored "${cleanName}"`);
      });
      return [form];
    }

    if (state.subMode === "history") {
      const closeHistory = el("button", { type: "button", textContent: "Back to preview" });
      closeHistory.addEventListener("click", () => {
        clearError();
        state.subMode = "overview";
        renderInspector();
      });
      const header = el(
        "div",
        { className: "drive-section-head" },
        el("h4", { style: "margin:0;font-size:12px;", textContent: "Revision History" }),
        closeHistory,
      );
      if (state.historyLoading) {
        return [header, el("p", { className: "drive-hint", textContent: "Loading revisions..." })];
      }
      const entries = state.historyEntries ?? [];
      if (!entries.length) {
        return [header, el("p", { className: "drive-hint", textContent: "No revision history recorded." })];
      }

      const nodes = [];
      const listNode = el(
        "ul",
        { className: "drive-history-list" },
        ...entries.map((entry, idx) => {
          const isCurrent = Number(entry.revision) === Number(item.revision);
          const viewBtn = el("button", {
            type: "button",
            textContent: "Inspect",
            ariaPressed: String(idx === state.selectedRevisionIndex),
          });
          viewBtn.setAttribute("aria-pressed", String(idx === state.selectedRevisionIndex));
          viewBtn.addEventListener("click", () => {
            state.selectedRevisionIndex = idx;
            renderInspector();
          });

          const restoreBtn = el("button", {
            type: "button",
            className: "drive-btn-primary",
            textContent: isCurrent ? "Current" : "Restore rev",
            disabled: state.busy || isCurrent || item.trashed,
          });
          restoreBtn.addEventListener("click", async () => {
            const patch = {};
            if (entry.name && entry.name !== item.name) {
              if (hasSiblingConflict(entry.name, item.parentId ?? null, item.id)) {
                notifyError(`Cannot restore name "${entry.name}": another item already uses it.`);
                return;
              }
              patch.name = entry.name;
            }
            if (entry.record !== undefined) {
              try {
                patch.record =
                  entry.record === null ? null : normalizeTypedRecord(entry.record);
              } catch (err) {
                notifyError(err, "Cannot restore an invalid revision.");
                return;
              }
            }
            if (!Object.keys(patch).length) {
              notifyError("This revision has no restorable changes.");
              return;
            }
            await runMutation(async () => {
              const updated = await update(item.id, item.revision, patch);
              await refreshItems({ keepSelection: true, quiet: true });
              await loadItemHistory(updated ?? item);
              return updated;
            }, `Restored revision ${entry.revision}`);
          });

          const actions = [viewBtn, restoreBtn];
          if (entry.record && isRecordValid(entry.record)) {
            const exportRevBtn = el("button", { type: "button", textContent: "Export" });
            exportRevBtn.addEventListener("click", () =>
              handleExportItem({ ...item, name: `${item.name}-r${entry.revision}` }, entry.record),
            );
            actions.push(exportRevBtn);
          }

          return el(
            "li",
            { className: "drive-history-item" },
            el(
              "div",
              { className: "drive-history-head" },
              el("strong", { textContent: `Rev ${entry.revision}: ${entry.name}` }),
              el("span", { className: "drive-hint", textContent: formatTimestamp(entry.updatedAt) }),
            ),
            el("div", { className: "drive-history-actions" }, ...actions),
          );
        }),
      );
      nodes.push(header, listNode);
      const activeEntry = entries[state.selectedRevisionIndex] ?? entries[0];
      if (activeEntry?.record !== undefined) {
        nodes.push(
          el("div", {
            className: "drive-preview-box",
            textContent: formatRecordPreview(activeEntry.record),
          }),
        );
      }
      return nodes;
    }

    // Default overview sub-panel
    const previewNodes = [];
    let hasRichPreview = false;
    if (typeof loadedCreateDrivePreview === "function") {
      try {
        const richPreview = loadedCreateDrivePreview(item, state.items);
        if (richPreview && typeof richPreview === "object" && "nodeType" in richPreview) {
          if (richPreview.classList && !richPreview.classList.contains("drive-rich-preview")) {
            richPreview.classList.add("drive-rich-preview");
          }
          previewNodes.push(richPreview);
          hasRichPreview = true;
        }
      } catch {
        /* ignore rich preview failures so safe preview still renders */
      }
    }

    const fallbackText =
      item.record === null
        ? (() => {
            const childCount = state.items.filter(
              (other) => !other.trashed && other.parentId === item.id,
            ).length;
            return `Folder containing ${childCount} active item${childCount === 1 ? "" : "s"}.`;
          })()
        : formatRecordPreview(item.record);

    const fallbackBox = el("div", {
      className: "drive-preview-box",
      textContent: fallbackText,
    });

    if (hasRichPreview) {
      previewNodes.push(
        el(
          "details",
          { className: "drive-preview-details" },
          el("summary", { textContent: "Text summary" }),
          fallbackBox,
        ),
      );
    } else {
      previewNodes.push(fallbackBox);
    }
    return previewNodes;
  }

  function renderInspector() {
    if (state.mode === "new-folder") return renderNewFolderForm();
    if (state.mode === "new-doc") return renderNewDocumentForm();
    if (state.mode === "import") return renderImportForm();

    const item = selectedItem();
    if (!item) {
      domRefs.inspector.replaceChildren(
        el(
          "div",
          { className: "drive-section-head" },
          el("h3", { textContent: state.recycleBin ? "Recycle Bin" : "Details" }),
        ),
        el("p", {
          className: "drive-hint",
          textContent: state.recycleBin
            ? "Select a deleted item to inspect or restore it."
            : "Select a folder or document to open, edit, rename, move, inspect revisions, or export.",
        }),
      );
      return;
    }

    const byId = itemMap();
    const nodes = [
      el(
        "div",
        { className: "drive-section-head" },
        el("h3", { textContent: item.name }),
        el("span", { className: "drive-badge", textContent: itemKindBadge(item) }),
      ),
      el(
        "dl",
        { className: "drive-meta-grid" },
        el("dt", { textContent: "Location" }),
        el("dd", { textContent: itemPathLabel(item, byId) }),
        el("dt", { textContent: "Revision" }),
        el("dd", { textContent: String(item.revision ?? 1) }),
        el("dt", { textContent: "Updated" }),
        el("dd", { textContent: formatTimestamp(item.updatedAt) }),
        el("dt", { textContent: "Created" }),
        el("dd", { textContent: formatTimestamp(item.createdAt) }),
      ),
    ];

    if (item.trashed) {
      const restoreBtn = el("button", {
        type: "button",
        className: "drive-btn-primary",
        textContent: "Restore",
        disabled: state.busy,
      });
      restoreBtn.addEventListener("click", async () => {
        const targetParent =
          item.parentId && activeFolderIds().has(item.parentId) ? item.parentId : null;
        if (hasSiblingConflict(item.name, targetParent, item.id)) {
          state.draftName = suggestUniqueName(item.name, targetParent, item.id);
          state.subMode = "restore-rename";
          notifyError(
            `An active item named "${item.name}" already exists at the restore location.`,
          );
          renderInspector();
          focusInspectorInput();
          return;
        }
        await runMutation(async () => {
          const patch = { trashed: false };
          if (targetParent !== (item.parentId ?? null)) patch.parentId = targetParent;
          const updated = await update(item.id, item.revision, patch);
          await refreshItems({ keepSelection: false, quiet: true });
          state.recycleBin = false;
          state.currentFolderId = targetParent;
          state.selectedId = updated?.id ?? item.id;
          state.subMode = "overview";
          return updated;
        }, targetParent === (item.parentId ?? null) ? `Restored "${item.name}"` : `Restored "${item.name}" to My Drive`);
      });

      const actionRow = [restoreBtn];
      const historyBtn = el("button", {
        type: "button",
        textContent: "Revisions",
        disabled: state.busy,
      });
      historyBtn.addEventListener("click", () => {
        clearError();
        state.subMode = "history";
        loadItemHistory(item);
      });
      actionRow.push(historyBtn);

      if (item.record !== null && isRecordValid(item.record)) {
        const exportBtn = el("button", { type: "button", textContent: "Export JSON" });
        exportBtn.addEventListener("click", () => handleExportItem(item));
        actionRow.push(exportBtn);
      }

      nodes.push(el("div", { className: "drive-action-grid" }, ...actionRow));
      nodes.push(...renderSubPanel(item));
      domRefs.inspector.replaceChildren(...nodes);
      return;
    }

    // Active folder or document actions
    const actionButtons = [];
    if (item.record === null) {
      const openFolderBtn = el("button", {
        type: "button",
        className: "drive-btn-primary",
        textContent: "Open folder",
        disabled: state.busy,
      });
      openFolderBtn.addEventListener("click", () => enterFolder(item.id));
      actionButtons.push(openFolderBtn);

      const isPinned = state.pinnedIds.includes(item.id);
      const pinBtn = el("button", {
        type: "button",
        className: "drive-pin-btn",
        textContent: isPinned ? "Unpin folder" : "Pin folder",
        disabled: state.busy,
      });
      pinBtn.setAttribute("aria-pressed", String(isPinned));
      pinBtn.addEventListener("click", () => togglePinFolder(item.id));
      actionButtons.push(pinBtn);
    } else {
      const valid = isRecordValid(item.record);
      const dests = valid ? safeDestinations(item.record) : [];
      if (dests.length) {
        const primaryTool = TOOL_MAP.get(dests[0]);
        const primaryBtn = el("button", {
          type: "button",
          className: "drive-btn-primary",
          textContent: `Open${primaryTool ? ` in ${primaryTool.name}` : ""}`,
          disabled: state.busy,
        });
        primaryBtn.addEventListener("click", () => handleOpenWith(item, dests[0]));
        actionButtons.push(primaryBtn);

        const openWithBtns = dests.map((appId) => {
          const tool = TOOL_MAP.get(appId);
          const children = [];
          if (tool?.icon) {
            children.push(
              el("img", { src: assetUrl(tool.icon), alt: "", width: 14, height: 14 }),
            );
          }
          children.push(tool?.name ?? appId);
          const appBtn = el(
            "button",
            {
              type: "button",
              className: "drive-app-btn",
              disabled: state.busy,
            },
            ...children,
          );
          appBtn.addEventListener("click", () => handleOpenWith(item, appId));
          return appBtn;
        });
        nodes.push(
          el(
            "div",
            { className: "drive-open-with" },
            el("span", { className: "drive-open-with-label", textContent: "Open with:" }),
            ...openWithBtns,
          ),
        );
      } else {
        nodes.push(
          el("p", {
            className: "drive-hint",
            textContent: valid
              ? "No compatible apps registered for this document."
              : "Document record failed schema validation; inspect revisions or export/delete.",
          }),
        );
      }

      if (valid) {
        if (INLINE_EDITABLE_TYPES.has(item.record.type)) {
          const editBtn = el("button", { type: "button", textContent: "Edit", disabled: state.busy });
          editBtn.addEventListener("click", () => {
            clearError();
            state.draftRecord = formValuesFromRecord(item.record);
            state.subMode = "edit";
            renderInspector();
            focusInspectorInput();
          });
          actionButtons.push(editBtn);
        }

        const saveAsBtn = el("button", {
          type: "button",
          textContent: "Save As",
          disabled: state.busy,
        });
        saveAsBtn.addEventListener("click", () => {
          clearError();
          state.draftName = suggestUniqueName(`${item.name} (copy)`, item.parentId ?? null);
          state.draftFolderId = item.parentId ?? null;
          state.draftRecord = INLINE_EDITABLE_TYPES.has(item.record.type)
            ? formValuesFromRecord(item.record)
            : null;
          state.subMode = "save-as";
          renderInspector();
          focusInspectorInput();
        });
        actionButtons.push(saveAsBtn);
      }
    }

    if (state.search.trim() || state.typeFilter !== "all") {
      const revealBtn = el("button", {
        type: "button",
        className: "drive-reveal-btn",
        textContent: "Reveal in folder",
        disabled: state.busy,
      });
      revealBtn.addEventListener("click", () => revealItemInFolder(item));
      actionButtons.push(revealBtn);
    }

    const renameBtn = el("button", { type: "button", textContent: "Rename", disabled: state.busy });
    renameBtn.addEventListener("click", () => {
      clearError();
      state.draftName = item.name;
      state.subMode = "rename";
      renderInspector();
      focusInspectorInput();
    });

    const moveBtn = el("button", { type: "button", textContent: "Move", disabled: state.busy });
    moveBtn.addEventListener("click", () => {
      clearError();
      state.draftFolderId = item.parentId ?? null;
      state.subMode = "move";
      renderInspector();
      focusInspectorInput();
    });

    const historyBtn = el("button", {
      type: "button",
      textContent: "Revisions",
      disabled: state.busy,
    });
    historyBtn.addEventListener("click", () => {
      clearError();
      state.subMode = "history";
      loadItemHistory(item);
    });

    const exportBtn = el("button", {
      type: "button",
      textContent: item.record === null ? "Export folder" : "Export JSON",
      disabled: state.busy,
    });
    exportBtn.addEventListener("click", () => handleExportItem(item));

    const trashBtn = el("button", {
      type: "button",
      className: "drive-btn-danger",
      textContent: "Delete",
      disabled: state.busy,
    });
    trashBtn.addEventListener("click", () => {
      clearError();
      state.subMode = "confirm-trash";
      renderInspector();
      focusInspectorInput();
    });

    actionButtons.push(renameBtn, moveBtn, historyBtn, exportBtn, trashBtn);
    nodes.push(el("div", { className: "drive-action-grid" }, ...actionButtons));
    nodes.push(...renderSubPanel(item));

    domRefs.inspector.replaceChildren(...nodes);
  }

  function renderStatusBar() {
    const activeCount = state.items.filter((i) => !i.trashed).length;
    const trashedCount = state.items.filter((i) => i.trashed).length;
    domRefs.statusSummary.textContent = `${activeCount} active · ${trashedCount} in Recycle Bin`;
    domRefs.statusAction.textContent = state.statusText;
  }

  function render() {
    if (!domRefs) return;
    renderToolbar();
    renderAlert();
    renderList();
    renderInspector();
    renderStatusBar();
  }

  function closeDialog({ restoreFocus = true } = {}) {
    if (!dialog) return;
    if (typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
      delete dialog.dataset.fallbackModal;
    }
    if (restoreFocus && previousFocus && typeof previousFocus.focus === "function") {
      previousFocus.focus();
    }
    previousFocus = null;
  }

  function ensureDialog() {
    if (dialog && dialog.isConnected) return dialog;

    const closeBtn = el("button", {
      type: "button",
      className: "drive-close",
      textContent: "×",
      ariaLabel: "Close Drive",
    });
    closeBtn.addEventListener("click", () => closeDialog({ restoreFocus: true }));

    const title = el(
      "h2",
      { id: "drive-dialog-title", className: "title-bar-text" },
      el("img", { src: assetUrl("images/icons/folder.svg"), alt: "", width: 16, height: 16 }),
      "Christopia Drive",
    );

    const upBtn = el("button", {
      type: "button",
      textContent: "Up",
      ariaLabel: "Up one folder",
    });
    upBtn.addEventListener("click", () => {
      if (state.currentFolderId === null) return;
      const currentFolder = itemMap().get(state.currentFolderId);
      enterFolder(currentFolder?.parentId ?? null);
    });

    const breadcrumbsOl = el("ol");
    const breadcrumbsNav = el("nav", {
      className: "drive-breadcrumbs",
      ariaLabel: "Folder path",
    }, breadcrumbsOl);

    const newFolderBtn = el("button", { type: "button", textContent: "+ Folder" });
    newFolderBtn.addEventListener("click", () => {
      clearError();
      state.recycleBin = false;
      state.mode = "new-folder";
      state.draftName = "";
      render();
      focusInspectorInput();
    });

    const newDocBtn = el("button", { type: "button", textContent: "+ Document" });
    newDocBtn.addEventListener("click", () => {
      clearError();
      state.recycleBin = false;
      state.mode = "new-doc";
      state.draftName = "";
      state.draftRecord = defaultFormValues("matrix");
      render();
      focusInspectorInput();
    });

    const importBtn = el("button", { type: "button", textContent: "Import" });
    importBtn.addEventListener("click", () => {
      clearError();
      state.recycleBin = false;
      state.mode = "import";
      render();
      focusInspectorInput();
    });

    const exportBtn = el("button", { type: "button", textContent: "Export" });
    exportBtn.addEventListener("click", () => {
      const folder = state.currentFolderId ? itemMap().get(state.currentFolderId) : null;
      handleExportFolder(state.currentFolderId, folder?.name ?? "christopia-drive");
    });

    const recycleBtn = el("button", { type: "button", textContent: "Recycle Bin" });
    recycleBtn.addEventListener("click", () => {
      clearError();
      state.recycleBin = !state.recycleBin;
      state.mode = "inspect";
      state.subMode = "overview";
      state.selectedId = null;
      render();
    });

    const searchInput = el("input", {
      id: "drive-search",
      type: "search",
      placeholder: "Search files and folders...",
    });
    searchInput.addEventListener("input", () => {
      state.search = searchInput.value;
      render();
    });

    const clearSearchBtn = el("button", { type: "button", textContent: "Clear" });
    clearSearchBtn.addEventListener("click", () => {
      state.search = "";
      state.typeFilter = "all";
      searchInput.value = "";
      render();
      searchInput.focus();
    });

    const scopeSelect = el(
      "select",
      { id: "drive-scope-filter" },
      el("option", { value: "all", textContent: "All Drive" }),
      el("option", { value: "subtree", textContent: "Current folder" }),
    );
    scopeSelect.addEventListener("change", () => {
      state.searchScope = scopeSelect.value === "subtree" ? "subtree" : "all";
      render();
    });

    const typeFilterSelect = el(
      "select",
      { id: "drive-type-filter" },
      el("option", { value: "all", textContent: "All types" }),
      el("option", { value: "folder", textContent: "Folders" }),
      el("option", { value: "matrix", textContent: "Matrix" }),
      el("option", { value: "function", textContent: "Function Plot" }),
      el("option", { value: "table", textContent: "Table" }),
      el("option", { value: "note", textContent: "Note" }),
      el("option", { value: "image", textContent: "Image" }),
      el("option", { value: "experiment", textContent: "Experiment" }),
    );
    typeFilterSelect.addEventListener("change", () => {
      state.typeFilter = typeFilterSelect.value || "all";
      render();
    });

    const sortBySelect = el(
      "select",
      { id: "drive-sort-by" },
      el("option", { value: "name", textContent: "Name" }),
      el("option", { value: "modified", textContent: "Modified" }),
      el("option", { value: "type", textContent: "Type" }),
    );
    sortBySelect.addEventListener("change", () => {
      state.sortBy = sortBySelect.value || "name";
      state.sortDir = state.sortBy === "modified" ? "desc" : "asc";
      render();
    });

    const sortDirBtn = el("button", {
      type: "button",
      id: "drive-sort-dir",
      className: "drive-sort-dir-btn",
      textContent: "↑ Asc",
      ariaLabel: "Sort direction: Ascending",
    });
    sortDirBtn.addEventListener("click", () => {
      state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
      render();
    });

    const quickAccessList = el("div", {
      className: "drive-quick-access-list",
      role: "group",
      ariaLabel: "Pinned folders",
    });
    const quickAccessBar = el(
      "div",
      { className: "drive-quick-access", hidden: true },
      el("span", { className: "drive-quick-access-label", textContent: "Quick Access:" }),
      quickAccessList,
    );

    const refreshBtn = el("button", { type: "button", textContent: "Refresh" });
    refreshBtn.addEventListener("click", async () => {
      clearError();
      await refreshItems({ keepSelection: true });
      setStatus("Refreshed");
    });

    const alertText = el("p", { className: "drive-alert-text" });
    const alertDismiss = el("button", {
      type: "button",
      className: "drive-alert-dismiss",
      textContent: "Dismiss",
      ariaLabel: "Dismiss error",
    });
    alertDismiss.addEventListener("click", clearError);
    const alertBox = el(
      "div",
      { className: "drive-alert", role: "alert", hidden: true },
      alertText,
      alertDismiss,
    );

    const listHeadTitle = el("span", { textContent: "My Drive" });
    const listHeadCount = el("span", { textContent: "0 items" });
    const listEl = el("ul", { className: "drive-list", ariaLabel: "Drive items" });
    listEl.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && state.currentFolderId !== null && !state.recycleBin) {
        e.preventDefault();
        upBtn.click();
        return;
      }
      const buttons = [...listEl.querySelectorAll(".drive-row-btn")];
      if (!buttons.length) return;
      const idx = buttons.indexOf(document.activeElement);
      if (idx === -1) return;
      let next = -1;
      if (e.key === "ArrowDown") next = Math.min(buttons.length - 1, idx + 1);
      else if (e.key === "ArrowUp") next = Math.max(0, idx - 1);
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = buttons.length - 1;
      if (next !== -1) {
        e.preventDefault();
        buttons[next].focus();
      }
    });

    const inspector = el("section", {
      className: "drive-inspector-panel",
      ariaLabel: "Item details and actions",
    });

    const statusSummary = el("p", { className: "status-bar-field", textContent: "0 active" });
    const statusAction = el("p", { className: "status-bar-field", textContent: "Ready" });
    const statusBar = el(
      "div",
      { className: "status-bar drive-status-bar", role: "status", ariaLive: "polite" },
      statusSummary,
      statusAction,
    );

    dialog = el(
      "dialog",
      { className: "drive-dialog window" },
      el("div", { className: "title-bar drive-title-bar" }, title, closeBtn),
      el(
        "div",
        { className: "drive-shell" },
        el(
          "div",
          { className: "drive-toolbar" },
          el("div", { className: "drive-nav-row" }, upBtn, breadcrumbsNav),
          el(
            "div",
            { className: "drive-actions-row" },
            newFolderBtn,
            newDocBtn,
            importBtn,
            exportBtn,
            recycleBtn,
          ),
          el(
            "div",
            { className: "drive-search-row" },
            el("label", { htmlFor: "drive-search", className: "drive-sr-only", textContent: "Search Drive" }),
            searchInput,
            clearSearchBtn,
            refreshBtn,
          ),
          el(
            "div",
            { className: "drive-filter-row" },
            el(
              "div",
              { className: "drive-filter-group" },
              el("label", { htmlFor: "drive-scope-filter", textContent: "Scope" }),
              scopeSelect,
            ),
            el(
              "div",
              { className: "drive-filter-group" },
              el("label", { htmlFor: "drive-type-filter", textContent: "Type" }),
              typeFilterSelect,
            ),
            el(
              "div",
              { className: "drive-filter-group" },
              el("label", { htmlFor: "drive-sort-by", textContent: "Sort" }),
              sortBySelect,
              sortDirBtn,
            ),
          ),
          quickAccessBar,
        ),
        alertBox,
        el(
          "div",
          { className: "drive-body" },
          el(
            "section",
            { className: "drive-list-panel", ariaLabel: "Files and folders" },
            el("div", { className: "drive-list-head" }, listHeadTitle, listHeadCount),
            listEl,
          ),
          inspector,
        ),
        statusBar,
      ),
    );
    dialog.setAttribute("aria-labelledby", "drive-dialog-title");

    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      if (state.mode !== "inspect" || state.subMode !== "overview") {
        clearError();
        state.mode = "inspect";
        state.subMode = "overview";
        render();
        return;
      }
      closeDialog({ restoreFocus: true });
    });

    dialog.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && dialog.dataset.fallbackModal === "true") {
        e.preventDefault();
        if (state.mode !== "inspect" || state.subMode !== "overview") {
          clearError();
          state.mode = "inspect";
          state.subMode = "overview";
          render();
        } else {
          closeDialog({ restoreFocus: true });
        }
      }
    });

    domRefs = {
      closeBtn,
      upBtn,
      breadcrumbs: breadcrumbsOl,
      newFolderBtn,
      newDocBtn,
      importBtn,
      exportBtn,
      recycleBtn,
      searchInput,
      clearSearchBtn,
      scopeSelect,
      typeFilterSelect,
      sortBySelect,
      sortDirBtn,
      quickAccessBar,
      quickAccessList,
      alertBox,
      alertText,
      listHeadTitle,
      listHeadCount,
      listEl,
      inspector,
      statusSummary,
      statusAction,
    };

    document.body.append(dialog);
    return dialog;
  }

  /** Open the Drive dialog, refresh items from ./drive-store.js, and return the dialog element. */
  async function showDrive(options) {
    ensureStylesheet();
    const dlg = ensureDialog();

    if (typeof document !== "undefined" && document.activeElement && !dlg.contains(document.activeElement)) {
      previousFocus = document.activeElement;
    }

    if (options && !(typeof Event !== "undefined" && options instanceof Event) && typeof options === "object") {
      if ("folderId" in options) state.currentFolderId = options.folderId ?? null;
      if ("recycleBin" in options) state.recycleBin = Boolean(options.recycleBin);
      if ("mode" in options && ["inspect", "new-folder", "new-doc", "import"].includes(options.mode)) {
        state.mode = options.mode;
      } else {
        state.mode = "inspect";
      }
      state.subMode = "overview";
      if ("search" in options) state.search = String(options.search ?? "");
    } else {
      state.mode = "inspect";
      state.subMode = "overview";
    }

    clearError();
    if (typeof dlg.showModal === "function") {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute("open", "");
      dlg.dataset.fallbackModal = "true";
    }

    render();
    domRefs.searchInput.focus();
    loadDrivePreview().then((fn) => {
      if (fn && dialog?.open && state.mode === "inspect" && state.subMode === "overview") {
        renderInspector();
      }
    });
    await refreshItems({ keepSelection: true });
    return dlg;
  }

  if (typeof shell?.addUtility === "function") {
    shell.addUtility("Drive", showDrive);
  }

  return showDrive;
}
