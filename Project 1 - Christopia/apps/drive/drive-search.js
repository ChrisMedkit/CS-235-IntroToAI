// Bounded multiword search, scope/type filtering, and sorting for Christopia Drive.
// Pure JS (no DOM) so it runs in both browsers and Node tests.
import { TOOLS } from "../../shared/contracts/tools.js";

export const MAX_QUERY_LENGTH = 200;
export const MAX_QUERY_TOKENS = 12;
export const MAX_INDEXED_CHARS = 8000;
export const MAX_TABLE_ROWS = 100;
export const MAX_TABLE_COLS = 30;
export const MAX_CELL_CHARS = 200;
export const MAX_EXPERIMENT_DEPTH = 6;
export const MAX_EXPERIMENT_NODES = 200;

export const ALLOWED_SEARCH_TYPES = new Set([
  "matrix",
  "function",
  "table",
  "note",
  "image",
  "experiment",
]);

export const FORBIDDEN_SEARCH_TYPES = new Set([
  "social",
  "journal",
  "forum",
  "events",
  "friends",
  "vault",
]);

const SOCIAL_APP_IDS = new Set([
  ...TOOLS.filter((tool) => tool.category === "social").map((tool) => tool.id),
  "social",
  "journal",
]);

const CREDENTIAL_KEY_RE =
  /(?:pass(?:word|phrase)?|secret|token|auth(?:orization)?|credential|api[-_]?key|bearer|cookie|session|private[-_]?key|pin)/i;

const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.id, tool]));

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Return true if an item is safe and supported for search indexing.
 * Excludes forbidden types (social, journal, etc.) and unsupported record schemas.
 */
export function isIndexableDriveItem(item) {
  if (!item || typeof item !== "object") return false;
  if (item.record === null) return true;
  if (!isPlainObject(item.record)) return false;
  const { type, data } = item.record;
  if (typeof type !== "string" || FORBIDDEN_SEARCH_TYPES.has(type) || !ALLOWED_SEARCH_TYPES.has(type)) {
    return false;
  }
  if (!isPlainObject(data)) return false;
  if (type === "experiment") {
    const appId = data.appId;
    if (typeof appId !== "string" || !appId) return false;
    if (FORBIDDEN_SEARCH_TYPES.has(appId) || SOCIAL_APP_IDS.has(appId) || !TOOL_MAP.has(appId)) {
      return false;
    }
  }
  return true;
}

/** Tokenize a search query into bounded, lowercase words. */
export function tokenizeQuery(rawQuery) {
  if (typeof rawQuery !== "string") return [];
  const bounded = rawQuery.slice(0, MAX_QUERY_LENGTH).trim().toLowerCase();
  if (!bounded) return [];
  return bounded.split(/\s+/).filter(Boolean).slice(0, MAX_QUERY_TOKENS);
}

function appendBounded(parts, state, text) {
  if (state.chars >= MAX_INDEXED_CHARS) return;
  if (text === null || text === undefined) return;
  const str = String(text).trim();
  if (!str) return;
  const remaining = MAX_INDEXED_CHARS - state.chars;
  const slice = str.length > remaining ? str.slice(0, remaining) : str;
  parts.push(slice);
  state.chars += slice.length + 1;
}

function collectSafeExperimentText(value, parts, state, depth, counter) {
  if (state.chars >= MAX_INDEXED_CHARS) return;
  if (depth > MAX_EXPERIMENT_DEPTH || counter.nodes >= MAX_EXPERIMENT_NODES) return;
  counter.nodes += 1;

  if (value === null || value === undefined) return;
  if (typeof value === "string") {
    appendBounded(parts, state, value.slice(0, MAX_CELL_CHARS));
    return;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    if (typeof value === "number" && !Number.isFinite(value)) return;
    appendBounded(parts, state, value);
    return;
  }
  if (Array.isArray(value)) {
    const limit = Math.min(value.length, MAX_TABLE_ROWS);
    for (let i = 0; i < limit; i++) {
      if (state.chars >= MAX_INDEXED_CHARS || counter.nodes >= MAX_EXPERIMENT_NODES) break;
      collectSafeExperimentText(value[i], parts, state, depth + 1, counter);
    }
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, val] of Object.entries(value)) {
      if (state.chars >= MAX_INDEXED_CHARS || counter.nodes >= MAX_EXPERIMENT_NODES) break;
      if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
      if (CREDENTIAL_KEY_RE.test(key)) continue;
      appendBounded(parts, state, key);
      collectSafeExperimentText(val, parts, state, depth + 1, counter);
    }
  }
}

/**
 * Build a bounded, lowercase searchable string for a Drive item.
 * Includes name, type, pathLabel (if provided), and bounded content (including tables).
 * Never indexes credentials, Journal/social items, or base64 image payloads.
 */
export function buildItemSearchText(item, pathLabel = "") {
  if (!isIndexableDriveItem(item)) return "";

  const parts = [];
  const state = { chars: 0 };

  appendBounded(parts, state, item.name);
  if (pathLabel) appendBounded(parts, state, pathLabel);

  if (item.record === null) {
    appendBounded(parts, state, "folder");
    return parts.join(" ").toLowerCase();
  }

  const { type, data } = item.record;
  appendBounded(parts, state, type);

  if (type === "matrix" || type === "note") {
    if (typeof data.text === "string") appendBounded(parts, state, data.text);
    if (typeof data.op === "string") appendBounded(parts, state, data.op);
  } else if (type === "function") {
    if (typeof data.mode === "string") appendBounded(parts, state, data.mode);
    if (Array.isArray(data.expressions)) {
      for (const expr of data.expressions.slice(0, 32)) {
        if (typeof expr === "string") appendBounded(parts, state, expr);
      }
    }
  } else if (type === "table") {
    if (Array.isArray(data.columns)) {
      for (const col of data.columns.slice(0, MAX_TABLE_COLS)) {
        if (typeof col === "string" || typeof col === "number") {
          appendBounded(parts, state, String(col).slice(0, MAX_CELL_CHARS));
        }
      }
    }
    if (Array.isArray(data.rows)) {
      const rowLimit = Math.min(data.rows.length, MAX_TABLE_ROWS);
      for (let r = 0; r < rowLimit; r++) {
        if (state.chars >= MAX_INDEXED_CHARS) break;
        const row = data.rows[r];
        if (!Array.isArray(row)) continue;
        const colLimit = Math.min(row.length, MAX_TABLE_COLS);
        for (let c = 0; c < colLimit; c++) {
          if (state.chars >= MAX_INDEXED_CHARS) break;
          const cell = row[c];
          if (cell === null || cell === undefined) continue;
          if (typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean") {
            appendBounded(parts, state, String(cell).slice(0, MAX_CELL_CHARS));
          }
        }
      }
    }
  } else if (type === "image") {
    if (typeof data.src === "string") {
      const match = data.src.match(/^data:(image\/[a-z0-9+.-]+);base64,/i);
      if (match) appendBounded(parts, state, match[1]);
    }
  } else if (type === "experiment") {
    if (typeof data.appId === "string") {
      appendBounded(parts, state, data.appId);
      const tool = TOOL_MAP.get(data.appId);
      if (tool?.name) appendBounded(parts, state, tool.name);
    }
    if (data.state !== undefined) {
      collectSafeExperimentText(data.state, parts, state, 0, { nodes: 0 });
    }
  }

  return parts.join(" ").toLowerCase();
}

function defaultPathLabel(item, byId) {
  if (!item || item.parentId == null) return "My Drive";
  const chain = [];
  const seen = new Set();
  let cursor = item.parentId;
  while (cursor != null) {
    if (seen.has(cursor)) break;
    seen.add(cursor);
    const parent = byId.get(cursor);
    if (!parent || parent.trashed || parent.record !== null) break;
    chain.unshift(parent.name);
    cursor = parent.parentId ?? null;
  }
  return chain.length ? ["My Drive", ...chain].join(" / ") : "My Drive";
}

function isDescendantOf(item, ancestorId, byId) {
  if (!item || ancestorId == null) return true;
  const seen = new Set([item.id]);
  let cursor = item.parentId ?? null;
  while (cursor != null) {
    if (cursor === ancestorId) return true;
    if (seen.has(cursor)) return false;
    seen.add(cursor);
    const parent = byId.get(cursor);
    if (!parent || parent.trashed || parent.record !== null) return false;
    cursor = parent.parentId ?? null;
  }
  return false;
}

function itemTypeKey(item) {
  if (item.record === null) return "folder";
  return typeof item.record?.type === "string" ? item.record.type : "unknown";
}

function itemModifiedMs(item) {
  const raw = item.updatedAt ?? item.createdAt ?? 0;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Sort Drive items by name, modified timestamp, or type. */
export function sortDriveItems(items, { sortBy = "name", sortDir = "asc" } = {}) {
  const dir = sortDir === "desc" ? -1 : 1;
  return [...items].sort((a, b) => {
    if (sortBy === "modified") {
      const diff = itemModifiedMs(a) - itemModifiedMs(b);
      if (diff !== 0) return diff * dir;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    }
    if (sortBy === "type") {
      const aFolder = a.record === null ? 0 : 1;
      const bFolder = b.record === null ? 0 : 1;
      if (aFolder !== bFolder) return (aFolder - bFolder) * dir;
      const typeDiff = itemTypeKey(a).localeCompare(itemTypeKey(b), undefined, {
        sensitivity: "base",
      });
      if (typeDiff !== 0) return typeDiff * dir;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    }
    // Default: "name" (folders always grouped first, then name)
    const aFolder = a.record === null ? 0 : 1;
    const bFolder = b.record === null ? 0 : 1;
    if (aFolder !== bFolder) return aFolder - bFolder;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) * dir;
  });
}

/**
 * Filter, search, and sort Drive items while preserving Recycle Bin separation.
 */
export function filterAndSearchItems(
  items,
  {
    query = "",
    recycleBin = false,
    currentFolderId = null,
    scope = "all",
    typeFilter = "all",
    sortBy = "name",
    sortDir = "asc",
    getPathLabel = null,
  } = {},
) {
  const allItems = Array.isArray(items) ? items : [];
  const byId = new Map(allItems.map((item) => [item.id, item]));
  const activeFolderIds = new Set(
    allItems.filter((item) => !item.trashed && item.record === null).map((item) => item.id),
  );
  const tokens = tokenizeQuery(query);
  const hasQuery = tokens.length > 0;
  const hasTypeFilter = Boolean(typeFilter && typeFilter !== "all");

  let filtered = allItems.filter((item) => Boolean(item.trashed) === Boolean(recycleBin));

  if (hasTypeFilter) {
    filtered = filtered.filter((item) => itemTypeKey(item) === typeFilter);
  }

  if (hasQuery) {
    if (!recycleBin && scope === "subtree" && currentFolderId != null) {
      filtered = filtered.filter((item) => isDescendantOf(item, currentFolderId, byId));
    }
    filtered = filtered.filter((item) => {
      if (!isIndexableDriveItem(item)) return false;
      const pathLabel =
        typeof getPathLabel === "function" ? getPathLabel(item, byId) : defaultPathLabel(item, byId);
      const haystack = buildItemSearchText(item, pathLabel);
      return tokens.every((tok) => haystack.includes(tok));
    });
  } else if (!recycleBin) {
    if (hasTypeFilter) {
      if (scope === "subtree" && currentFolderId != null) {
        filtered = filtered.filter((item) => isDescendantOf(item, currentFolderId, byId));
      }
    } else {
      filtered = filtered.filter((item) => {
        if (currentFolderId === null) {
          return item.parentId == null || !activeFolderIds.has(item.parentId);
        }
        return item.parentId === currentFolderId;
      });
    }
  }

  return sortDriveItems(filtered, { sortBy, sortDir });
}
