import { renderRecordFields } from "./record-fields.js";
import { TOOL_MAP, safeDestinations, isRecordValid, formatRecordPreview, normalizeHistoryEntry } from "./drive-records.js";
export { safeDestinations, isRecordValid, formatRecordPreview };
import { defaultFormValues, formValuesFromRecord, buildRecordFromValues } from "./drive-forms.js";
// Local Drive dialog UI for Christopia (Roadmap A8, AF).
// Injects apps/drive/drive.css dynamically and integrates with ../../core/storage/drive-store.js and ../../shared/contracts/records.js.
import {
  list,
  get,
  create,
  createBundle,
  update,
  history,
  restoreRevision,
  restoreRevisionAsCopy,
  inspectHealth,
  purgeTrashed,
  purgeCorruptRows,
} from "../../core/storage/drive-store.js";
import { filterAndSearchItems } from "./drive-search.js";
import { diffRevisions } from "./drive-diff.js";
import { el, download } from "../../shared/components/dom.js";
import {
  MAX_IMPORT_BYTES,
  MAX_BUNDLE_ITEMS,
  MAX_NAME_LENGTH,
  byteLength,
  isPlainObject,
  sanitizeName,
  normalizeTypedRecord,
  parseImportedPayload,
  planBundleImport,
  createVerifiedBundle,
  verifyBundleIntegrity,
  previewBundleImport,
} from "../../core/security/drive-import.js";

export { normalizeTypedRecord, parseImportedPayload, planBundleImport };

const PINNED_STORAGE_KEY = "christopia:drive:pinned-folders:v1";
const BACKUP_META_STORAGE_KEY = "christopia:drive:backup-meta:v1";
const MAX_PINNED_FOLDERS = 20;
const BACKUP_STALE_MS = 7 * 24 * 60 * 60 * 1000;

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

function readBackupMeta() {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(BACKUP_META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) return null;
    const exportedAt =
      typeof parsed.exportedAt === "string" && Number.isFinite(Date.parse(parsed.exportedAt))
        ? parsed.exportedAt
        : null;
    if (!exportedAt) return null;
    const scope = parsed.scope === "folder" ? "folder" : "drive";
    const scopeName =
      typeof parsed.scopeName === "string" && parsed.scopeName.trim()
        ? parsed.scopeName.trim().slice(0, MAX_NAME_LENGTH)
        : "My Drive";
    const itemCount =
      typeof parsed.itemCount === "number" &&
      Number.isInteger(parsed.itemCount) &&
      parsed.itemCount >= 0
        ? parsed.itemCount
        : 0;
    const digestPrefix =
      typeof parsed.digestPrefix === "string" && /^[0-9a-f]{1,64}$/i.test(parsed.digestPrefix)
        ? parsed.digestPrefix.slice(0, 12).toLowerCase()
        : "";
    return { exportedAt, scope, scopeName, itemCount, digestPrefix };
  } catch {
    return null;
  }
}

function writeBackupMeta(meta) {
  try {
    if (typeof localStorage === "undefined" || !isPlainObject(meta)) return;
    const safe = {
      exportedAt: String(meta.exportedAt || new Date().toISOString()),
      scope: meta.scope === "folder" ? "folder" : "drive",
      scopeName: String(meta.scopeName || "My Drive").slice(0, MAX_NAME_LENGTH),
      itemCount: Number.isInteger(meta.itemCount) && meta.itemCount >= 0 ? meta.itemCount : 0,
      digestPrefix: String(meta.digestPrefix || "")
        .replace(/[^0-9a-f]/gi, "")
        .slice(0, 12)
        .toLowerCase(),
    };
    localStorage.setItem(BACKUP_META_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    /* ignore storage write failures */
  }
}

function formatDiffScalar(val) {
  if (val === undefined) return "—";
  if (val === null) return "none";
  if (typeof val === "string") return val === "" ? "(empty)" : val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

const MAX_EXPORT_BYTES = 512 * 1024;

const INLINE_EDITABLE_TYPES = new Set(["matrix", "function", "note"]);

const TYPE_META = {
  folder: { label: "Folder", icon: "assets/images/icons/folder.svg", fallback: "[DIR]" },
  matrix: { label: "Matrix", icon: "assets/images/icons/matrix.svg", fallback: "[MAT]" },
  function: { label: "Function Plot", icon: "assets/images/icons/plotter.svg", fallback: "[PLT]" },
  table: { label: "Table", icon: "assets/images/icons/matrix.svg", fallback: "[TBL]" },
  note: { label: "Note", icon: "assets/images/icons/latex.svg", fallback: "[TXT]" },
  image: { label: "Image", icon: "assets/images/icons/scanner.svg", fallback: "[IMG]" },
  experiment: { label: "Experiment", icon: "assets/images/icons/math-lab.svg", fallback: "[EXP]" },
};

const assetUrl = (relPath) => new URL(`../../${relPath}`, import.meta.url).href;

/** Inject apps/drive/drive.css once into document.head. */
function ensureStylesheet() {
  if (typeof document === "undefined" || !document.head) return null;
  const href = assetUrl("apps/drive/drive.css");
  const existing = [...document.head.querySelectorAll('link[rel="stylesheet"]')].find(
    (link) =>
      link.dataset.driveCss === "true" ||
      link.href === href ||
      link.getAttribute("href")?.endsWith("/apps/drive/drive.css") ||
      link.getAttribute("href") === "apps/drive/drive.css",
  );
  if (existing) return existing;
  const link = el("link", { rel: "stylesheet", href });
  link.dataset.driveCss = "true";
  document.head.append(link);
  return link;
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
    mode: "inspect", // "inspect" | "new-folder" | "new-doc" | "import" | "recovery"
    subMode: "overview", // "overview" | "edit" | "save-as" | "rename" | "move" | "history" | "confirm-trash" | "restore-rename"
    draftName: "",
    draftFolderId: null,
    draftRecord: defaultFormValues("note"),
    importText: "",
    importName: "",
    importConflictPolicy: "fail", // "fail" | "rename" | "skip"
    historyEntries: null,
    historyLoading: false,
    selectedRevisionIndex: 0,
    historyViewTab: "diff-prev", // "diff-current" | "diff-prev" | "snapshot"
    historyRestoreConflict: null,
    healthReport: null,
    healthLoading: false,
    healthError: "",
    recoveryConfirmPurgeTrash: false,
    recoveryConfirmPurgeCorrupt: false,
    statusText: "Ready",
    errorText: "",
    busy: false,
  };

  let dialog = null;
  let previousFocus = null;
  let listOpId = 0;
  let historyOpId = 0;
  let previewGen = 0;
  let healthGen = 0;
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
      recoveryBtn,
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
    recoveryBtn.disabled = state.busy;
    recoveryBtn.setAttribute("aria-pressed", String(state.mode === "recovery"));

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
    const first = domRefs?.inspector?.querySelector?.(
      "input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])",
    );
    first?.focus?.();
    if (window.matchMedia?.("(max-width: 699px)")?.matches) {
      domRefs.inspector.scrollIntoView?.({ block: "nearest" });
    }
  }

  function restoreListOrSearchFocus() {
    const activeRow =
      domRefs?.listEl?.querySelector?.('.drive-row-btn[aria-current="true"]') ??
      domRefs?.listEl?.querySelector?.(".drive-row-btn");
    (activeRow ?? domRefs?.searchInput)?.focus?.();
  }

  function getFocusableInDialog(root) {
    if (!root?.querySelectorAll) return [];
    return [
      ...root.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((node) => !node.hidden && !node.closest?.("[hidden]"));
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

  async function handleExportFolder(rootId, labelName) {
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
      const scope = rootId === null ? "drive" : "folder";
      const scopeName = rootId === null ? "My Drive" : labelName || "Folder";
      const exportedAt = new Date().toISOString();
      const created = await createVerifiedBundle(exportedItems, {
        scope,
        scopeName,
        exportedAt,
      });
      const text =
        typeof created?.json === "string"
          ? created.json
          : JSON.stringify(created?.bundle ?? created, null, 2);
      const totalBytes = typeof created?.bytes === "number" ? created.bytes : byteLength(text);
      if (totalBytes > MAX_EXPORT_BYTES) {
        throw new Error("Export exceeds the 512 KB size limit.");
      }
      const digest = String(created?.digest ?? created?.bundle?.integrity?.digest ?? "");
      download(`${safeFilename(labelName)}-drive-bundle.json`, text, "application/json");
      writeBackupMeta({
        exportedAt: created?.bundle?.exportedAt ?? exportedAt,
        scope,
        scopeName,
        itemCount: exportedItems.length,
        digestPrefix: digest.slice(0, 12),
      });
      setStatus(`Exported ${exportedItems.length} item(s) (SHA-256 verified)`);
      if (dialog?.open && state.mode === "recovery") {
        renderInspector();
      }
    } catch (err) {
      notifyError(err, "Unable to export Drive bundle.");
    }
  }

  async function loadHealthSummary() {
    const token = ++healthGen;
    state.healthLoading = true;
    state.healthError = "";
    if (dialog?.open && state.mode === "recovery") renderInspector();
    try {
      const report = await inspectHealth();
      if (token !== healthGen || !dialog?.open || state.mode !== "recovery") return;
      state.healthReport = report;
    } catch (err) {
      if (token !== healthGen || !dialog?.open || state.mode !== "recovery") return;
      state.healthError = safeErrorText(err, "Could not inspect Drive storage health.");
      notifyError(err, "Could not inspect Drive storage health.");
    } finally {
      if (token === healthGen) {
        state.healthLoading = false;
        if (dialog?.open && state.mode === "recovery") renderInspector();
      }
    }
  }

  function buildFolderLabelMap(byId = itemMap()) {
    const labels = new Map();
    for (const node of state.items) {
      if (node.record === null) {
        labels.set(
          node.id,
          node.trashed ? `${node.name} (Recycle Bin)` : itemPathLabel({ parentId: node.id }, byId),
        );
      }
    }
    return labels;
  }

  async function loadItemHistory(item) {
    const token = ++historyOpId;
    state.historyLoading = true;
    state.historyEntries = null;
    state.selectedRevisionIndex = 0;
    state.historyRestoreConflict = null;
    state.historyViewTab = "diff-prev";
    renderInspector();
    try {
      const entries = await history(item.id);
      if (token !== historyOpId) return;
      const listEntries = Array.isArray(entries) ? entries : [];
      const normalized = listEntries.map((entry, idx) => {
        const norm = normalizeHistoryEntry(entry, idx, item);
        if (
          norm &&
          norm.trashed === undefined &&
          (entry?.trashed !== undefined || entry?.snapshot?.trashed !== undefined)
        ) {
          norm.trashed = Boolean(entry?.trashed ?? entry?.snapshot?.trashed);
        }
        return norm;
      });
      normalized.sort((a, b) => Number(b.revision) - Number(a.revision));
      state.historyEntries = normalized;
      if (normalized.length <= 1) {
        state.historyViewTab = "snapshot";
      } else {
        const topIsCurrent = Number(normalized[0]?.revision) === Number(item.revision);
        state.historyViewTab = topIsCurrent ? "diff-prev" : "diff-current";
      }
    } catch (err) {
      if (token !== historyOpId) return;
      state.historyEntries = [];
      notifyError(err, "Could not load revision history.");
    } finally {
      if (token === historyOpId) {
        const hadInspectorFocus = Boolean(
          domRefs?.inspector &&
            (!document.activeElement ||
              document.activeElement === document.body ||
              domRefs.inspector.contains(document.activeElement)),
        );
        state.historyLoading = false;
        renderInspector();
        if (hadInspectorFocus && state.subMode === "history") {
          domRefs?.inspector?.querySelector?.('[data-history-back="true"]')?.focus?.();
        }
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
      domRefs.newFolderBtn?.focus?.();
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
      domRefs.newDocBtn?.focus?.();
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

    const jsonInput = el("textarea", {
      id: "drive-import-json",
      rows: 6,
      spellcheck: false,
      value: state.importText,
      placeholder: '{"version": 1, "type": "note", "data": {"text": "..."}}',
    });

    const policySelect = el(
      "select",
      { id: "drive-import-policy" },
      el("option", {
        value: "fail",
        textContent: "Fail on duplicate",
        selected: state.importConflictPolicy === "fail",
      }),
      el("option", {
        value: "rename",
        textContent: "Auto-rename collisions",
        selected: state.importConflictPolicy === "rename",
      }),
      el("option", {
        value: "skip",
        textContent: "Skip collisions",
        selected: state.importConflictPolicy === "skip",
      }),
    );

    const previewBox = el("div", {
      className: "drive-import-preview",
      ariaLive: "polite",
    });

    async function updateImportPreview() {
      const gen = ++previewGen;
      const rawText = jsonInput.value;
      const fallbackName = nameInput.value;
      const policy = policySelect.value;
      const targetFolderId = state.currentFolderId;

      if (!rawText.trim()) {
        previewBox.replaceChildren(
          el("p", {
            className: "drive-hint",
            textContent:
              "Choose a .json file or paste typed JSON to verify checksum and preview import actions.",
          }),
        );
        return;
      }

      let parsed;
      try {
        parsed = parseImportedPayload(rawText, fallbackName);
      } catch (err) {
        previewBox.replaceChildren(
          el(
            "div",
            { className: "drive-import-preview-head" },
            el("span", {
              className: "drive-status-pill drive-status-pill--err",
              textContent: "Invalid payload",
            }),
          ),
          el("p", {
            className: "drive-hint",
            textContent: safeErrorText(err, "Invalid JSON payload."),
          }),
        );
        return;
      }

      if (parsed.kind === "single") {
        const hasConflict = hasSiblingConflict(parsed.name, targetFolderId);
        let newCount = 1;
        let renamedCount = 0;
        let skippedCount = 0;
        let conflictCount = 0;
        let actionLabel = `${parsed.name} (new)`;
        if (hasConflict) {
          if (policy === "rename") {
            newCount = 0;
            renamedCount = 1;
            actionLabel = `${parsed.name} -> ${suggestUniqueName(parsed.name, targetFolderId)}`;
          } else if (policy === "skip") {
            newCount = 0;
            skippedCount = 1;
            actionLabel = `${parsed.name} (skipped)`;
          } else {
            newCount = 0;
            conflictCount = 1;
            actionLabel = `${parsed.name} (conflict)`;
          }
        }
        const countParts = [
          `New: ${newCount}`,
          `Renamed: ${renamedCount}`,
          `Skipped: ${skippedCount}`,
        ];
        if (policy === "fail" || conflictCount > 0) {
          countParts.push(`Conflicts: ${conflictCount}`);
        }
        previewBox.replaceChildren(
          el(
            "div",
            { className: "drive-import-preview-head" },
            el("span", {
              className: "drive-status-pill drive-status-pill--ok",
              textContent: "Single typed record",
            }),
          ),
          el("p", { className: "drive-import-counts", textContent: countParts.join(" · ") }),
          el(
            "details",
            { className: "drive-preview-details" },
            el("summary", { textContent: "Preview actions (1)" }),
            el("ul", { className: "drive-import-preview-list" }, el("li", { textContent: actionLabel })),
          ),
        );
        return;
      }

      previewBox.replaceChildren(
        el("p", { className: "drive-hint", textContent: "Verifying bundle integrity..." }),
      );

      let integrity;
      try {
        integrity = await verifyBundleIntegrity(parsed);
      } catch (err) {
        if (gen !== previewGen || !dialog?.open || state.mode !== "import" || !previewBox.isConnected) {
          return;
        }
        previewBox.replaceChildren(
          el(
            "div",
            { className: "drive-import-preview-head" },
            el("span", {
              className: "drive-status-pill drive-status-pill--err",
              textContent: "Checksum mismatch - blocked",
            }),
          ),
          el("p", {
            className: "drive-hint",
            textContent: safeErrorText(err, "Could not verify bundle integrity."),
          }),
        );
        return;
      }

      if (gen !== previewGen || !dialog?.open || state.mode !== "import" || !previewBox.isConnected) {
        return;
      }

      let dryRun;
      try {
        dryRun = previewBundleImport(parsed, state.items, {
          targetFolderId,
          conflictPolicy: policy,
        });
      } catch (err) {
        previewBox.replaceChildren(
          el(
            "div",
            { className: "drive-import-preview-head" },
            el("span", {
              className: "drive-status-pill drive-status-pill--err",
              textContent: "Dry-run failed",
            }),
          ),
          el("p", {
            className: "drive-hint",
            textContent: safeErrorText(err, "Could not preview bundle import."),
          }),
        );
        return;
      }

      let badgeText = "Legacy v1 (no checksum)";
      let badgeClass = "drive-status-pill drive-status-pill--warn";
      if (integrity?.status === "verified") {
        badgeText = "SHA-256 verified";
        badgeClass = "drive-status-pill drive-status-pill--ok";
      } else if (integrity?.status === "mismatch") {
        badgeText = "Checksum mismatch - blocked";
        badgeClass = "drive-status-pill drive-status-pill--err";
      }

      const countParts = [
        `New: ${dryRun.newCount ?? 0}`,
        `Renamed: ${dryRun.renamedCount ?? 0}`,
        `Skipped: ${dryRun.skippedCount ?? 0}`,
      ];
      if (policy === "fail" || (dryRun.conflictCount ?? 0) > 0) {
        countParts.push(`Conflicts: ${dryRun.conflictCount ?? 0}`);
      }

      const rawEntries = Array.isArray(dryRun.entries) ? dryRun.entries : [];
      const maxShown = 50;
      const entryNodes = rawEntries.slice(0, maxShown).map((entry) => {
        const orig = entry.originalName ?? entry.sourceName ?? entry.name ?? "Item";
        const finalName =
          entry.finalName ?? entry.targetName ?? entry.resolvedName ?? entry.name ?? orig;
        const action =
          entry.action ??
          entry.status ??
          (entry.skipped ? "skip" : entry.conflict ? "conflict" : "create");
        let label;
        if (action === "rename" || action === "renamed" || (orig && finalName && orig !== finalName)) {
          label = `${orig} -> ${finalName}`;
        } else if (action === "skip" || action === "skipped" || entry.skipped) {
          label = `${orig} (skipped)`;
        } else if (action === "conflict" || entry.conflict) {
          label = `${orig} (conflict)`;
        } else {
          label = `${finalName} (new)`;
        }
        return el("li", { textContent: label });
      });
      if (rawEntries.length > maxShown) {
        entryNodes.push(el("li", { textContent: `+ ${rawEntries.length - maxShown} more item(s)` }));
      }

      const children = [
        el(
          "div",
          { className: "drive-import-preview-head" },
          el("span", { className: badgeClass, textContent: badgeText }),
        ),
        el("p", { className: "drive-import-counts", textContent: countParts.join(" · ") }),
      ];
      if (integrity?.status === "mismatch") {
        children.push(
          el("p", {
            className: "drive-hint",
            textContent: "Checksum verification failed. Committing this bundle is blocked.",
          }),
        );
      }
      if (entryNodes.length > 0) {
        children.push(
          el(
            "details",
            { className: "drive-preview-details" },
            el("summary", { textContent: `Preview actions (${rawEntries.length})` }),
            el("ul", { className: "drive-import-preview-list" }, ...entryNodes),
          ),
        );
      }
      previewBox.replaceChildren(...children);
    }

    nameInput.addEventListener("input", () => {
      state.importName = nameInput.value;
      updateImportPreview();
    });

    jsonInput.addEventListener("input", () => {
      state.importText = jsonInput.value;
      updateImportPreview();
    });

    policySelect.addEventListener("change", () => {
      state.importConflictPolicy = policySelect.value || "fail";
      updateImportPreview();
    });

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
        if (byteLength(text) > MAX_IMPORT_BYTES) {
          notifyError(`"${file.name}" exceeds the 512 KB import limit.`);
          fileInput.value = "";
          return;
        }
        state.importText = text;
        jsonInput.value = text;
        if (!state.importName.trim()) {
          const base = file.name.replace(/\.(matrix|function|note)?\.json$/i, "");
          state.importName = base;
          nameInput.value = base;
        }
        updateImportPreview();
      } catch (err) {
        notifyError(err, "Could not read selected file.");
      }
    });

    const cancel = el("button", { type: "button", textContent: "Cancel" });
    cancel.addEventListener("click", () => {
      clearError();
      state.mode = "inspect";
      render();
      domRefs.importBtn?.focus?.();
    });

    form.append(
      el("div", { className: "drive-section-head" }, el("h3", { textContent: "Import Typed JSON" })),
      el("p", {
        className: "drive-hint",
        textContent:
          "Bounded to 512 KB and 200 items. Supports matrix, function, note, or verified Drive bundles.",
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
        { className: "drive-field" },
        el("label", { htmlFor: "drive-import-policy", textContent: "Duplicate handling" }),
        policySelect,
      ),
      previewBox,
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

    let importSubmitting = false;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (state.busy || importSubmitting) return;
      importSubmitting = true;
      clearError();
      try {
        const policy = policySelect.value || "fail";
        state.importConflictPolicy = policy;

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
            if (policy === "rename") {
              finalName = suggestUniqueName(finalName, state.currentFolderId);
            } else if (policy === "skip") {
              setStatus("All 1 item(s) already exist; nothing imported.");
              return;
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

        // Bundle import: verify v2 SHA-256 checksum and compute dry-run plan before writing.
        let integrity;
        try {
          integrity = await verifyBundleIntegrity(payload);
        } catch (err) {
          notifyError(err, "Bundle integrity check failed.");
          return;
        }
        if (integrity?.status === "mismatch") {
          notifyError("Bundle integrity check failed: SHA-256 checksum mismatch. Import blocked.");
          return;
        }

        let dryRun;
        try {
          dryRun = previewBundleImport(payload, state.items, {
            targetFolderId: state.currentFolderId,
            conflictPolicy: policy,
          });
        } catch (err) {
          notifyError(err);
          return;
        }

        if (policy === "fail" && ((dryRun.conflictCount ?? 0) > 0 || dryRun.canImport === false)) {
          const firstConflict = dryRun.conflicts?.[0];
          const conflictName =
            typeof firstConflict === "string"
              ? firstConflict
              : firstConflict?.name ?? firstConflict?.originalName ?? "an item";
          notifyError(
            `An active item named "${conflictName}" already exists in the destination folder.`,
          );
          return;
        }

        const plan = Array.isArray(dryRun.plan) ? dryRun.plan : [];
        if (policy === "skip" && plan.length === 0) {
          const total = dryRun.totalCount ?? payload.items?.length ?? 0;
          setStatus(`All ${total} item(s) already exist; nothing imported.`);
          return;
        }
        if (!plan.length) {
          notifyError("Bundle contains no valid items to import.");
          return;
        }

        const skippedCount = dryRun.skippedCount ?? 0;
        const successStatus =
          skippedCount > 0
            ? `Imported ${plan.length} item(s) (${skippedCount} skipped)`
            : `Imported ${plan.length} item(s)`;

        await runMutation(async () => {
          const createdItems = await createBundle(plan, {
            targetFolderId: state.currentFolderId,
          });
          state.importText = "";
          state.importName = "";
          await refreshItems({ keepSelection: false, quiet: true });
          state.selectedId = createdItems.at(-1)?.id ?? null;
          state.mode = "inspect";
          state.subMode = "overview";
          return createdItems.length;
        }, successStatus);
      } finally {
        importSubmitting = false;
      }
    });

    domRefs.inspector.replaceChildren(form);
    updateImportPreview();
  }

  function renderSnapshotPreviewNodes(previewItem, fallbackText) {
    const previewNodes = [];
    let hasRichPreview = false;
    if (typeof loadedCreateDrivePreview === "function") {
      try {
        const richPreview = loadedCreateDrivePreview(previewItem, state.items);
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

  function renderDiffBox(diff, captionText) {
    const box = el("div", { className: "drive-diff-box" });
    if (captionText) {
      const caption = diff?.summary ? `${captionText} — ${diff.summary}` : captionText;
      box.append(el("div", { className: "drive-diff-caption", textContent: caption }));
    }

    const META_FIELD_LABELS = {
      name: "Name",
      location: "Location",
      trashed: "Trashed",
      type: "Type",
    };

    let renderedAny = false;
    const metaChanges = Array.isArray(diff?.metaChanges) ? diff.metaChanges : [];
    if (metaChanges.length > 0) {
      renderedAny = true;
      const metaBox = el("div", { className: "drive-diff-meta" });
      for (const ch of metaChanges) {
        const rawField = ch?.label ?? ch?.field ?? ch?.key ?? "Metadata";
        const label = META_FIELD_LABELS[rawField] ?? rawField;
        const rowText =
          typeof ch === "string"
            ? ch
            : `${label}: ${formatDiffScalar(ch.before ?? ch.from)} -> ${formatDiffScalar(
                ch.after ?? ch.to,
              )}`;
        metaBox.append(el("div", { className: "drive-diff-meta-row", textContent: rowText }));
      }
      box.append(metaBox);
    }

    const contentDiff = diff?.contentDiff;
    const fields = Array.isArray(contentDiff?.changes)
      ? contentDiff.changes
      : Array.isArray(contentDiff?.fields)
        ? contentDiff.fields
        : [];
    if (fields.length > 0) {
      renderedAny = true;
      const fieldBox = el("div", { className: "drive-diff-meta" });
      for (const field of fields) {
        const rowText = `${field.label ?? field.field ?? field.key ?? "Field"}: ${formatDiffScalar(
          field.before ?? field.from,
        )} -> ${formatDiffScalar(field.after ?? field.to)}`;
        fieldBox.append(el("div", { className: "drive-diff-meta-row", textContent: rowText }));
      }
      box.append(fieldBox);
    }

    const lines = Array.isArray(contentDiff?.hunks)
      ? contentDiff.hunks
      : Array.isArray(contentDiff?.lines?.hunks)
        ? contentDiff.lines.hunks
        : Array.isArray(contentDiff?.lines)
          ? contentDiff.lines
          : [];
    if (lines.length > 0) {
      renderedAny = true;
      const linesWrap = el("div", { className: "drive-diff-lines" });
      for (const entry of lines) {
        const rawType = entry?.type ?? entry?.kind ?? entry?.op ?? "same";
        let mod = "same";
        let prefix = " ";
        if (rawType === "add" || rawType === "added" || rawType === "+") {
          mod = "add";
          prefix = "+";
        } else if (
          rawType === "del" ||
          rawType === "delete" ||
          rawType === "removed" ||
          rawType === "remove" ||
          rawType === "-"
        ) {
          mod = "del";
          prefix = "-";
        }
        const text = entry?.text ?? entry?.line ?? entry?.value ?? "";
        linesWrap.append(
          el("div", {
            className: `drive-diff-line drive-diff-line--${mod}`,
            textContent: `${prefix} ${text}`,
          }),
        );
      }
      box.append(linesWrap);
    }

    if (contentDiff?.truncated || contentDiff?.lines?.truncated) {
      box.append(
        el("p", {
          className: "drive-hint",
          style: "margin:4px 0 0;",
          textContent: "Diff output truncated for preview.",
        }),
      );
    }

    if (!renderedAny) {
      box.append(
        el("p", {
          className: "drive-hint",
          style: "margin:4px 0 0;",
          textContent: diff?.summary || "No differences between these revisions.",
        }),
      );
    }

    return box;
  }

  async function handleRestoreRevision(item, entry, idx, { restoreName = true } = {}) {
    if (state.busy) return null;
    clearError();
    state.busy = true;
    renderToolbar();
    try {
      const updated = await restoreRevision(item.id, item.revision, entry.revision, {
        restoreName,
      });
      state.historyRestoreConflict = null;
      setStatus(`Restored revision ${entry.revision}`);
      await refreshItems({ keepSelection: true, quiet: true });
      await loadItemHistory(updated ?? item);
      return updated;
    } catch (err) {
      if (err?.code === "DUPLICATE_NAME" || /already exists/i.test(err?.message || "")) {
        state.selectedRevisionIndex = idx;
        state.historyRestoreConflict = {
          itemId: item.id,
          expectedRevision: item.revision,
          targetRevision: entry.revision,
          conflictingName: entry.name,
          entry,
        };
        notifyError(err);
      } else {
        notifyError(err, "Could not restore revision.");
        await refreshItems({ keepSelection: true, quiet: true });
      }
      return null;
    } finally {
      state.busy = false;
      render();
    }
  }

  async function handleRestoreRevisionAsCopy(item, entry) {
    return runMutation(async () => {
      const copy = await restoreRevisionAsCopy(item.id, entry.revision);
      state.historyRestoreConflict = null;
      await refreshItems({ keepSelection: true, quiet: true });
      setStatus(
        copy?.name
          ? `Restored revision ${entry.revision} as "${copy.name}"`
          : `Restored revision ${entry.revision} as copy`,
      );
      return copy;
    });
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
        focusInspectorInput();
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
        focusInspectorInput();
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
        focusInspectorInput();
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
        focusInspectorInput();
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
        focusInspectorInput();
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
        focusInspectorInput();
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
      closeHistory.dataset.historyBack = "true";
      closeHistory.addEventListener("click", () => {
        clearError();
        state.historyRestoreConflict = null;
        state.subMode = "overview";
        renderInspector();
        focusInspectorInput();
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

      const folderLabels = buildFolderLabelMap(byId);
      const nodes = [];
      const listNode = el(
        "ul",
        { className: "drive-history-list" },
        ...entries.map((entry, idx) => {
          const isCurrent = Number(entry.revision) === Number(item.revision);
          const prevEntry = entries[idx + 1] ?? null;
          let rowDiff = null;
          try {
            rowDiff = diffRevisions(prevEntry, entry, { folderLabels });
          } catch {
            rowDiff = null;
          }
          const badgeTexts =
            Array.isArray(rowDiff?.badges) && rowDiff.badges.length
              ? rowDiff.badges
              : rowDiff?.summary
                ? [rowDiff.summary]
                : [];

          const viewBtn = el("button", {
            type: "button",
            textContent: "Inspect",
          });
          viewBtn.dataset.historyInspect = String(idx);
          viewBtn.setAttribute("aria-pressed", String(idx === state.selectedRevisionIndex));
          viewBtn.addEventListener("click", () => {
            clearError();
            state.selectedRevisionIndex = idx;
            state.historyRestoreConflict = null;
            state.historyViewTab = isCurrent
              ? entries.length > idx + 1
                ? "diff-prev"
                : "snapshot"
              : "diff-current";
            renderInspector();
            domRefs.inspector.querySelector(`[data-history-inspect="${idx}"]`)?.focus?.();
          });

          const restoreBtn = el("button", {
            type: "button",
            className: "drive-btn-primary",
            textContent: isCurrent ? "Current" : "Restore rev",
            disabled: state.busy || isCurrent || item.trashed,
          });
          restoreBtn.addEventListener("click", () => {
            handleRestoreRevision(item, entry, idx, { restoreName: true });
          });

          const actions = [viewBtn, restoreBtn];
          if (item.record !== null) {
            const copyBtn = el("button", {
              type: "button",
              textContent: "Restore as copy",
              disabled: state.busy,
            });
            copyBtn.addEventListener("click", () => {
              handleRestoreRevisionAsCopy(item, entry);
            });
            actions.push(copyBtn);
          }

          if (entry.record && isRecordValid(entry.record)) {
            const exportRevBtn = el("button", { type: "button", textContent: "Export" });
            exportRevBtn.addEventListener("click", () =>
              handleExportItem({ ...item, name: `${item.name}-r${entry.revision}` }, entry.record),
            );
            actions.push(exportRevBtn);
          }

          const rowParts = [
            el(
              "div",
              { className: "drive-history-head" },
              el("strong", { textContent: `Rev ${entry.revision}: ${entry.name}` }),
              el("span", { className: "drive-hint", textContent: formatTimestamp(entry.updatedAt) }),
            ),
          ];
          if (badgeTexts.length > 0) {
            rowParts.push(
              el(
                "div",
                { className: "drive-rev-badges" },
                ...badgeTexts.map((badge) =>
                  el("span", { className: "drive-rev-badge", textContent: String(badge) }),
                ),
              ),
            );
          }
          rowParts.push(el("div", { className: "drive-history-actions" }, ...actions));

          return el("li", { className: "drive-history-item" }, ...rowParts);
        }),
      );
      nodes.push(header, listNode);

      if (state.historyRestoreConflict && state.historyRestoreConflict.itemId === item.id) {
        const conflict = state.historyRestoreConflict;
        const targetEntry =
          entries.find((e) => Number(e.revision) === Number(conflict.targetRevision)) ??
          conflict.entry;
        if (targetEntry) {
          const keepNameBtn = el("button", {
            type: "button",
            className: "drive-btn-primary",
            textContent: "Restore content only (keep current name)",
            disabled: state.busy,
          });
          keepNameBtn.addEventListener("click", () => {
            handleRestoreRevision(item, targetEntry, state.selectedRevisionIndex, {
              restoreName: false,
            });
          });
          const conflictActions = [keepNameBtn];
          if (item.record !== null) {
            const copyConflictBtn = el("button", {
              type: "button",
              textContent: "Restore as copy",
              disabled: state.busy,
            });
            copyConflictBtn.addEventListener("click", () => {
              handleRestoreRevisionAsCopy(item, targetEntry);
            });
            conflictActions.push(copyConflictBtn);
          }
          const dismissConflictBtn = el("button", {
            type: "button",
            textContent: "Cancel",
            disabled: state.busy,
          });
          dismissConflictBtn.addEventListener("click", () => {
            clearError();
            state.historyRestoreConflict = null;
            renderInspector();
            domRefs.inspector.querySelector('[data-history-back="true"]')?.focus?.();
          });
          conflictActions.push(dismissConflictBtn);

          nodes.push(
            el(
              "div",
              { className: "drive-confirm-box drive-history-conflict-box" },
              el("p", {
                style: "margin:0;",
                textContent: `Cannot restore name "${conflict.conflictingName}": an active item already uses that name.`,
              }),
              el("div", { className: "drive-form-actions" }, ...conflictActions),
            ),
          );
        }
      }

      const activeIdx = Math.min(Math.max(0, state.selectedRevisionIndex), entries.length - 1);
      const activeEntry = entries[activeIdx];
      const currentEntry =
        entries.find((e) => Number(e.revision) === Number(item.revision)) ?? {
          revision: item.revision,
          name: item.name,
          parentId: item.parentId,
          record: item.record,
          trashed: item.trashed,
          updatedAt: item.updatedAt,
        };
      const prevEntry = entries[activeIdx + 1] ?? null;

      const tabs = [
        { id: "diff-current", label: "Diff vs Current" },
        { id: "diff-prev", label: "Diff vs Previous" },
        { id: "snapshot", label: "Snapshot Preview" },
      ];
      const tabListEl = el(
        "div",
        { className: "drive-rev-tabs", role: "tablist", ariaLabel: "Revision inspection view" },
        ...tabs.map((tab) => {
          const selected = state.historyViewTab === tab.id;
          const btn = el("button", {
            type: "button",
            role: "tab",
            className: "drive-rev-tab",
            textContent: tab.label,
          });
          btn.dataset.historyTab = tab.id;
          btn.setAttribute("aria-selected", String(selected));
          btn.setAttribute("aria-pressed", String(selected));
          btn.addEventListener("click", () => {
            state.historyViewTab = tab.id;
            renderInspector();
            domRefs.inspector.querySelector(`[data-history-tab="${tab.id}"]`)?.focus?.();
          });
          return btn;
        }),
      );
      tabListEl.addEventListener("keydown", (e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        const tabBtns = [...tabListEl.querySelectorAll('[role="tab"]')];
        const idx = tabBtns.indexOf(document.activeElement);
        if (idx === -1 || !tabBtns.length) return;
        e.preventDefault();
        let nextIdx = idx;
        if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabBtns.length;
        else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabBtns.length) % tabBtns.length;
        else if (e.key === "Home") nextIdx = 0;
        else if (e.key === "End") nextIdx = tabBtns.length - 1;
        const nextTab = tabBtns[nextIdx];
        if (nextTab?.dataset?.historyTab) {
          state.historyViewTab = nextTab.dataset.historyTab;
          renderInspector();
          domRefs.inspector
            .querySelector(`[data-history-tab="${nextTab.dataset.historyTab}"]`)
            ?.focus?.();
        }
      });
      nodes.push(tabListEl);

      if (state.historyViewTab === "snapshot") {
        if (activeEntry?.record !== undefined) {
          const snapshotItem = {
            ...item,
            name: activeEntry.name,
            record: activeEntry.record,
            trashed: false,
          };
          nodes.push(
            ...renderSnapshotPreviewNodes(
              snapshotItem,
              formatRecordPreview(activeEntry.record),
            ),
          );
        } else {
          nodes.push(
            el("p", {
              className: "drive-hint",
              textContent: "No record snapshot available for this revision.",
            }),
          );
        }
      } else if (state.historyViewTab === "diff-current") {
        let diff = null;
        try {
          diff = diffRevisions(activeEntry, currentEntry, { folderLabels });
        } catch (err) {
          diff = { hasChanges: false, summary: safeErrorText(err, "Unable to diff revisions.") };
        }
        nodes.push(
          renderDiffBox(
            diff,
            `Rev ${activeEntry.revision} -> Current (Rev ${currentEntry.revision})`,
          ),
        );
      } else {
        let diff = null;
        try {
          diff = diffRevisions(prevEntry, activeEntry, { folderLabels });
        } catch (err) {
          diff = { hasChanges: false, summary: safeErrorText(err, "Unable to diff revisions.") };
        }
        const caption = prevEntry
          ? `Rev ${prevEntry.revision} -> Rev ${activeEntry.revision}`
          : `Initial Rev ${activeEntry.revision}`;
        nodes.push(renderDiffBox(diff, caption));
      }

      return nodes;
    }

    // Default overview sub-panel
    const fallbackText =
      item.record === null
        ? (() => {
            const childCount = state.items.filter(
              (other) => !other.trashed && other.parentId === item.id,
            ).length;
            return `Folder containing ${childCount} active item${childCount === 1 ? "" : "s"}.`;
          })()
        : formatRecordPreview(item.record);

    return renderSnapshotPreviewNodes(item, fallbackText);
  }

  function renderRecoveryInspector() {
    const backBtn = el("button", { type: "button", textContent: "Back to Drive" });
    backBtn.addEventListener("click", () => {
      clearError();
      state.mode = "inspect";
      state.subMode = "overview";
      render();
      domRefs.recoveryBtn?.focus?.();
    });

    const refreshHealthBtn = el("button", {
      type: "button",
      textContent: "Refresh health",
      disabled: state.busy || state.healthLoading,
    });
    refreshHealthBtn.addEventListener("click", () => {
      clearError();
      loadHealthSummary();
    });

    const nodes = [
      el(
        "div",
        { className: "drive-section-head" },
        el("h3", { textContent: "Storage Health & Recovery" }),
        el("div", { className: "drive-form-actions" }, refreshHealthBtn, backBtn),
      ),
    ];

    const health = state.healthReport;
    const corruptCount = health
      ? (health.corruptItemCount || 0) +
        (health.corruptRevisionCount || 0) +
        (health.orphanedRevisionCount || 0)
      : 0;

    // Section 1: Storage Health
    const healthSection = el("section", {
      className: "drive-recovery-section",
      ariaLabel: "Storage Health",
    });
    const healthStatusPill = state.healthLoading && !health
      ? el("span", { className: "drive-status-pill", textContent: "Inspecting..." })
      : state.healthError && !health
        ? el("span", { className: "drive-status-pill drive-status-pill--err", textContent: "Unavailable" })
        : corruptCount === 0
          ? el("span", { className: "drive-status-pill drive-status-pill--ok", textContent: "Healthy (0)" })
          : el("span", {
              className: "drive-status-pill drive-status-pill--warn",
              textContent: `${corruptCount} corrupt/orphaned`,
            });

    healthSection.append(
      el(
        "div",
        { className: "drive-section-head" },
        el("h4", { style: "margin:0;font-size:12px;", textContent: "Storage Health" }),
        healthStatusPill,
      ),
    );

    if (health) {
      const approxKiB = (Math.max(0, Number(health.approxBytes) || 0) / 1024).toFixed(1);
      const corruptSummaryText =
        corruptCount === 0
          ? "Healthy (0)"
          : `${corruptCount} (${health.corruptItemCount || 0} items, ${
              health.corruptRevisionCount || 0
            } revisions, ${health.orphanedRevisionCount || 0} orphaned)`;
      healthSection.append(
        el(
          "dl",
          { className: "drive-meta-grid" },
          el("dt", { textContent: "Active items" }),
          el("dd", {
            textContent: `${health.activeCount ?? 0} (${health.folderCount ?? 0} folders, ${
              health.fileCount ?? 0
            } files)`,
          }),
          el("dt", { textContent: "Recycle Bin" }),
          el("dd", {
            textContent: `${health.trashedCount ?? 0} item${
              health.trashedCount === 1 ? "" : "s"
            }`,
          }),
          el("dt", { textContent: "Revision snapshots" }),
          el("dd", { textContent: String(health.revisionCount ?? 0) }),
          el("dt", { textContent: "Approx. size" }),
          el("dd", { textContent: `${approxKiB} KiB` }),
          el("dt", { textContent: "Quarantined / corrupt rows" }),
          el("dd", { textContent: corruptSummaryText }),
        ),
      );

      if (corruptCount > 0) {
        if (!state.recoveryConfirmPurgeCorrupt) {
          const cleanBtn = el("button", {
            type: "button",
            className: "drive-btn-danger",
            textContent: "Clean corrupt rows",
            disabled: state.busy,
          });
          cleanBtn.addEventListener("click", () => {
            clearError();
            state.recoveryConfirmPurgeCorrupt = true;
            renderInspector();
            focusInspectorInput();
          });
          healthSection.append(
            el(
              "div",
              { className: "drive-confirm-box" },
              el("p", {
                style: "margin:0;",
                textContent: `Detected ${corruptCount} corrupt or orphaned storage row(s). Cleaning removes unreadable rows without touching valid items.`,
              }),
              el("div", { className: "drive-form-actions" }, cleanBtn),
            ),
          );
        } else {
          const confirmCleanBtn = el("button", {
            type: "button",
            className: "drive-btn-danger drive-btn-primary",
            textContent: "Confirm cleanup",
            disabled: state.busy,
          });
          confirmCleanBtn.addEventListener("click", async () => {
            await runMutation(async () => {
              const res = await purgeCorruptRows();
              state.recoveryConfirmPurgeCorrupt = false;
              await refreshItems({ keepSelection: false, quiet: true });
              await loadHealthSummary();
              const removed =
                (res?.removedCorruptItems || 0) +
                (res?.removedCorruptRevisions || 0) +
                (res?.removedOrphanedRevisions || 0);
              setStatus(`Cleaned ${removed} corrupt/orphaned row(s)`);
              return res;
            });
          });
          const cancelCleanBtn = el("button", {
            type: "button",
            textContent: "Cancel",
            disabled: state.busy,
          });
          cancelCleanBtn.addEventListener("click", () => {
            state.recoveryConfirmPurgeCorrupt = false;
            renderInspector();
            focusInspectorInput();
          });
          healthSection.append(
            el(
              "div",
              { className: "drive-confirm-box" },
              el("p", {
                style: "margin:0;",
                textContent: `Remove ${corruptCount} corrupt or orphaned row(s) from storage? Valid items and histories are preserved.`,
              }),
              el("div", { className: "drive-form-actions" }, confirmCleanBtn, cancelCleanBtn),
            ),
          );
        }
      }
    } else if (state.healthError) {
      healthSection.append(el("p", { className: "drive-hint", textContent: state.healthError }));
    } else {
      healthSection.append(
        el("p", { className: "drive-hint", textContent: "Inspecting Drive storage health..." }),
      );
    }
    nodes.push(healthSection);

    // Section 2: Portable Backup Status
    const backupMeta = readBackupMeta();
    const backupSection = el("section", {
      className: "drive-recovery-section",
      ariaLabel: "Portable Backup Status",
    });

    let backupStatusText = "No verified backup yet";
    let backupPillClass = "drive-status-pill drive-status-pill--warn";
    if (backupMeta) {
      const exportedMs = Date.parse(backupMeta.exportedAt);
      const latestUpdatedMs = Number(health?.latestUpdatedAt) || 0;
      const hasChanges = Number.isFinite(exportedMs) && latestUpdatedMs > exportedMs;
      const isStale = Number.isFinite(exportedMs) && Date.now() - exportedMs > BACKUP_STALE_MS;
      if (hasChanges) {
        backupStatusText = "Changes since last backup";
        backupPillClass = "drive-status-pill drive-status-pill--warn";
      } else if (isStale) {
        backupStatusText = "Backup older than 7 days";
        backupPillClass = "drive-status-pill drive-status-pill--warn";
      } else {
        backupStatusText = `Backup up to date · sha256:${backupMeta.digestPrefix || "—"}`;
        backupPillClass = "drive-status-pill drive-status-pill--ok";
      }
    }

    backupSection.append(
      el(
        "div",
        { className: "drive-section-head" },
        el("h4", { style: "margin:0;font-size:12px;", textContent: "Portable Backup Status" }),
        el("span", { className: backupPillClass, textContent: backupStatusText }),
      ),
    );

    if (backupMeta) {
      backupSection.append(
        el(
          "dl",
          { className: "drive-meta-grid" },
          el("dt", { textContent: "Last backup" }),
          el("dd", { textContent: formatTimestamp(backupMeta.exportedAt) }),
          el("dt", { textContent: "Scope" }),
          el("dd", {
            textContent: `${backupMeta.scopeName} (${backupMeta.itemCount} item${
              backupMeta.itemCount === 1 ? "" : "s"
            })`,
          }),
          el("dt", { textContent: "Digest" }),
          el("dd", {
            textContent: backupMeta.digestPrefix ? `sha256:${backupMeta.digestPrefix}` : "—",
          }),
        ),
      );
    } else {
      backupSection.append(
        el("p", {
          className: "drive-hint",
          textContent: "Export a SHA-256 verified v2 JSON bundle to create a portable backup.",
        }),
      );
    }

    const exportBackupBtn = el("button", {
      type: "button",
      className: "drive-btn-primary",
      textContent: "Export verified backup",
      disabled: state.busy,
    });
    exportBackupBtn.addEventListener("click", () => {
      handleExportFolder(null, "christopia-drive");
    });
    backupSection.append(el("div", { className: "drive-form-actions" }, exportBackupBtn));
    nodes.push(backupSection);

    // Section 3: Recycle Bin Recovery
    const trashedCount = health?.trashedCount ?? state.items.filter((i) => i.trashed).length;
    const binSection = el("section", {
      className: "drive-recovery-section",
      ariaLabel: "Recycle Bin Recovery",
    });

    const openBinBtn = el("button", {
      type: "button",
      textContent: "Open Recycle Bin",
      disabled: state.busy,
    });
    openBinBtn.addEventListener("click", () => {
      clearError();
      state.recycleBin = true;
      state.mode = "inspect";
      state.subMode = "overview";
      state.selectedId = null;
      render();
    });

    const restoreAllBtn = el("button", {
      type: "button",
      textContent: "Restore all",
      disabled: state.busy || trashedCount === 0,
    });
    restoreAllBtn.addEventListener("click", async () => {
      const trashed = state.items.filter((item) => item.trashed);
      if (!trashed.length) return;
      const trashedIds = new Set(trashed.map((item) => item.id));
      const topLevel = trashed
        .filter((item) => item.parentId == null || !trashedIds.has(item.parentId))
        .sort((a, b) => (a.record === null ? 0 : 1) - (b.record === null ? 0 : 1));

      await runMutation(async () => {
        const activeSet = activeFolderIds(state.items);
        let restoredCount = 0;
        const conflicts = [];
        const otherErrors = [];

        for (const entry of topLevel) {
          const targetParent =
            entry.parentId && activeSet.has(entry.parentId) ? entry.parentId : null;
          const patch =
            targetParent !== (entry.parentId ?? null)
              ? { trashed: false, parentId: targetParent }
              : { trashed: false };
          try {
            const updated = await update(entry.id, entry.revision, patch);
            restoredCount += 1;
            if (updated?.record === null && updated?.id) {
              activeSet.add(updated.id);
            }
          } catch (err) {
            if (err?.code === "DUPLICATE_NAME" || /already exists/i.test(err?.message || "")) {
              conflicts.push(entry.name);
            } else if (err?.code !== "NOT_FOUND") {
              otherErrors.push(safeErrorText(err));
            }
          }
        }

        await refreshItems({ keepSelection: false, quiet: true });
        await loadHealthSummary();

        if (conflicts.length || otherErrors.length) {
          const parts = [];
          if (conflicts.length) {
            parts.push(
              `${conflicts.length} skipped due to name conflict (${conflicts.join(", ")})`,
            );
          }
          if (otherErrors.length) parts.push(otherErrors[0]);
          notifyError(`Restored ${restoredCount} item(s); ${parts.join("; ")}.`);
          setStatus(`Restored ${restoredCount} item(s); ${conflicts.length} conflict(s)`);
        } else {
          setStatus(`Restored ${restoredCount} item(s) from Recycle Bin`);
        }
        return restoredCount;
      });
    });

    const emptyBinBtn = el("button", {
      type: "button",
      className: "drive-btn-danger",
      textContent: "Empty Recycle Bin...",
      disabled: state.busy || trashedCount === 0,
    });
    emptyBinBtn.addEventListener("click", () => {
      clearError();
      state.recoveryConfirmPurgeTrash = true;
      renderInspector();
      focusInspectorInput();
    });

    binSection.append(
      el(
        "div",
        { className: "drive-section-head" },
        el("h4", { style: "margin:0;font-size:12px;", textContent: "Recycle Bin Recovery" }),
        el("span", {
          className: "drive-badge",
          textContent: `${trashedCount} item${trashedCount === 1 ? "" : "s"}`,
        }),
      ),
      el("p", {
        className: "drive-hint",
        textContent:
          trashedCount === 0
            ? "Recycle Bin is empty."
            : `${trashedCount} trashed item${
                trashedCount === 1 ? "" : "s"
              } available to restore or permanently delete.`,
      }),
      el("div", { className: "drive-form-actions" }, openBinBtn, restoreAllBtn, emptyBinBtn),
    );

    if (state.recoveryConfirmPurgeTrash && trashedCount > 0) {
      const confirmPurgeBtn = el("button", {
        type: "button",
        className: "drive-btn-danger drive-btn-primary",
        textContent: "Empty Recycle Bin",
        disabled: state.busy,
      });
      confirmPurgeBtn.addEventListener("click", async () => {
        await runMutation(async () => {
          const res = await purgeTrashed();
          state.recoveryConfirmPurgeTrash = false;
          await refreshItems({ keepSelection: false, quiet: true });
          await loadHealthSummary();
          setStatus(
            `Permanently deleted ${res?.purgedItemCount ?? trashedCount} item(s) and ${
              res?.purgedRevisionCount ?? 0
            } revision(s)`,
          );
          return res;
        });
      });
      const cancelPurgeBtn = el("button", {
        type: "button",
        textContent: "Cancel",
        disabled: state.busy,
      });
      cancelPurgeBtn.addEventListener("click", () => {
        state.recoveryConfirmPurgeTrash = false;
        renderInspector();
        focusInspectorInput();
      });

      binSection.append(
        el(
          "div",
          { className: "drive-confirm-box" },
          el("p", {
            style: "margin:0;",
            textContent: `Permanently delete ${trashedCount} trashed item(s) and their revisions? This cannot be undone.`,
          }),
          el("div", { className: "drive-form-actions" }, confirmPurgeBtn, cancelPurgeBtn),
        ),
      );
    }

    nodes.push(binSection);
    domRefs.inspector.replaceChildren(...nodes);
  }

  function renderInspector() {
    if (state.mode === "new-folder") return renderNewFolderForm();
    if (state.mode === "new-doc") return renderNewDocumentForm();
    if (state.mode === "import") return renderImportForm();
    if (state.mode === "recovery") return renderRecoveryInspector();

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
    historyOpId += 1;
    previewGen += 1;
    healthGen += 1;
    if (typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
      delete dialog.dataset.fallbackModal;
    }
    if (
      restoreFocus &&
      previousFocus &&
      previousFocus.isConnected !== false &&
      typeof previousFocus.focus === "function"
    ) {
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
      el("img", { src: assetUrl("assets/images/icons/folder.svg"), alt: "", width: 16, height: 16 }),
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

    const recoveryBtn = el("button", { type: "button", textContent: "Recovery" });
    recoveryBtn.dataset.driveAction = "recovery";
    recoveryBtn.addEventListener("click", () => {
      clearError();
      if (state.mode === "recovery") {
        state.mode = "inspect";
        state.subMode = "overview";
        render();
        return;
      }
      state.recycleBin = false;
      state.mode = "recovery";
      state.subMode = "overview";
      state.recoveryConfirmPurgeTrash = false;
      state.recoveryConfirmPurgeCorrupt = false;
      render();
      loadHealthSummary();
      focusInspectorInput();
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
            recoveryBtn,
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
        restoreListOrSearchFocus();
        return;
      }
      closeDialog({ restoreFocus: true });
    });

    dialog.addEventListener("keydown", (e) => {
      if (dialog.dataset.fallbackModal !== "true") return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (state.mode !== "inspect" || state.subMode !== "overview") {
          clearError();
          state.mode = "inspect";
          state.subMode = "overview";
          render();
          restoreListOrSearchFocus();
        } else {
          closeDialog({ restoreFocus: true });
        }
        return;
      }
      if (e.key === "Tab") {
        const focusable = getFocusableInDialog(dialog);
        if (!focusable.length) {
          e.preventDefault();
          dialog.focus?.();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        const inside = Boolean(active && dialog.contains?.(active));
        if (e.shiftKey) {
          if (!inside || active === first || active === dialog) {
            e.preventDefault();
            last.focus?.();
          }
        } else if (!inside || active === last) {
          e.preventDefault();
          first.focus?.();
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
      recoveryBtn,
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

  /** Open the Drive dialog, refresh items from ../../core/storage/drive-store.js, and return the dialog element. */
  async function showDrive(options) {
    ensureStylesheet();
    const dlg = ensureDialog();

    if (typeof document !== "undefined" && document.activeElement && !dlg.contains(document.activeElement)) {
      previousFocus = document.activeElement;
    }

    if (options && !(typeof Event !== "undefined" && options instanceof Event) && typeof options === "object") {
      if ("folderId" in options) state.currentFolderId = options.folderId ?? null;
      if ("recycleBin" in options) state.recycleBin = Boolean(options.recycleBin);
      if (
        "mode" in options &&
        ["inspect", "new-folder", "new-doc", "import", "recovery"].includes(options.mode)
      ) {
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
    state.recoveryConfirmPurgeTrash = false;
    state.recoveryConfirmPurgeCorrupt = false;

    clearError();
    if (typeof dlg.showModal === "function") {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute("open", "");
      dlg.setAttribute("aria-modal", "true");
      dlg.dataset.fallbackModal = "true";
    }

    render();
    domRefs.searchInput.focus();
    loadDrivePreview().then((fn) => {
      if (
        fn &&
        dialog?.open &&
        state.mode === "inspect" &&
        (state.subMode === "overview" ||
          (state.subMode === "history" && state.historyViewTab === "snapshot"))
      ) {
        renderInspector();
      }
    });
    await refreshItems({ keepSelection: true });
    if (state.mode === "recovery" && dialog?.open) {
      await loadHealthSummary();
    }
    return dlg;
  }

  if (typeof shell?.addUtility === "function") {
    shell.addUtility("Drive", showDrive);
  }

  return showDrive;
}
