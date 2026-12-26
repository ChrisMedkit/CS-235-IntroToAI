// Untrusted Drive JSON/bundle import validation and pre-write planning.
// Pure JS (no DOM) so it runs in browsers and Node tests.
import { validateRecord } from "../../shared/contracts/records.js";
import { TOOLS } from "../../shared/contracts/tools.js";

export const MAX_IMPORT_BYTES = 512 * 1024;
export const MAX_BUNDLE_ITEMS = 200;
export const MAX_BUNDLE_DEPTH = 32;
export const MAX_NAME_LENGTH = 120;
export const MAX_ID_LENGTH = 128;
export const MAX_JSON_DEPTH = 48;
export const MAX_JSON_NODES = 150_000;

export const ALLOWED_TYPES = new Set(["matrix", "function", "table", "note", "image", "experiment"]);
export const FORBIDDEN_TYPES = new Set(["social", "journal", "forum", "events", "friends", "vault"]);
export const SOCIAL_APP_IDS = new Set([
  ...TOOLS.filter((tool) => tool.category === "social").map((tool) => tool.id),
  "social",
  "journal",
]);

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

const BUNDLE_ENVELOPE_KEYS = new Set(["kind", "version", "exportedAt", "items"]);
const BUNDLE_ENTRY_KEYS = new Set(["id", "parentId", "name", "record"]);
const NORMALIZED_ENTRY_KEYS = new Set(["sourceId", "sourceParentId", "name", "record"]);
const SINGLE_WRAPPER_KEYS = new Set(["version", "name", "record"]);
const RECORD_KEYS = new Set(["version", "type", "data"]);

export const byteLength = (text) =>
  typeof TextEncoder !== "undefined" ? new TextEncoder().encode(text).length : text.length;

export function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function assertSafeKeys(obj, label, allowedKeys = null) {
  if (Object.getOwnPropertySymbols(obj).length > 0) {
    throw new Error(`${label} must not contain symbol keys.`);
  }
  const keys = Object.getOwnPropertyNames(obj);
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new Error(`${label} contains forbidden property "${key}".`);
    }
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (desc && (desc.get || desc.set)) {
      throw new Error(`${label} property "${key}" must be a plain data property.`);
    }
    if (allowedKeys && !allowedKeys.has(key)) {
      throw new Error(`${label} contains unexpected property "${key}".`);
    }
  }
  return keys;
}

/**
 * Validate and clone an untrusted JSON value with strict depth, node-count,
 * prototype-pollution, and finite-number guards.
 */
export function cloneBoundedJson(
  value,
  { maxDepth = MAX_JSON_DEPTH, maxNodes = MAX_JSON_NODES } = {},
) {
  const ancestors = new Set();
  const counter = { nodes: 0 };

  function walk(node, depth) {
    if (depth > maxDepth) {
      throw new Error(`JSON nesting exceeds maximum depth of ${maxDepth}.`);
    }
    counter.nodes += 1;
    if (counter.nodes > maxNodes) {
      throw new Error(`JSON structure exceeds maximum node count of ${maxNodes}.`);
    }

    if (node === null || typeof node === "string" || typeof node === "boolean") {
      return node;
    }
    if (typeof node === "number") {
      if (!Number.isFinite(node)) {
        throw new Error("JSON must not contain NaN or Infinity.");
      }
      return node;
    }
    if (typeof node !== "object") {
      throw new Error(`Unsupported value of type "${typeof node}" in JSON.`);
    }
    if (ancestors.has(node)) {
      throw new Error("JSON must not contain circular references.");
    }

    ancestors.add(node);
    try {
      if (Array.isArray(node)) {
        if (Object.getPrototypeOf(node) !== Array.prototype) {
          throw new Error("JSON arrays must be plain Arrays.");
        }
        if (Object.getOwnPropertySymbols(node).length > 0) {
          throw new Error("JSON arrays must not contain symbol properties.");
        }
        for (const key of Object.getOwnPropertyNames(node)) {
          if (FORBIDDEN_KEYS.has(key)) {
            throw new Error(`JSON array contains forbidden property "${key}".`);
          }
          const desc = Object.getOwnPropertyDescriptor(node, key);
          if (desc && (desc.get || desc.set)) {
            throw new Error(`JSON array property "${key}" must not be an accessor.`);
          }
        }
        const out = new Array(node.length);
        for (let i = 0; i < node.length; i++) {
          if (!Object.hasOwn(node, i)) {
            throw new Error("JSON arrays must not contain sparse holes.");
          }
          out[i] = walk(node[i], depth + 1);
        }
        return out;
      }

      if (!isPlainObject(node)) {
        throw new Error("JSON objects must be plain objects.");
      }
      const keys = assertSafeKeys(node, "JSON object");
      const out = {};
      for (const key of keys) {
        const val = node[key];
        if (val === undefined) {
          throw new Error(`JSON property "${key}" must not be undefined.`);
        }
        out[key] = walk(val, depth + 1);
      }
      return out;
    } finally {
      ancestors.delete(node);
    }
  }

  return walk(value, 0);
}

export function sanitizeName(raw) {
  if (typeof raw !== "string") {
    throw new Error("Name must be a string.");
  }
  if (raw.includes("\0")) {
    throw new Error("Name must not contain null bytes.");
  }
  const cleaned = raw.replace(/[\x00-\x1f\x7f]/g, " ").trim();
  if (!cleaned) throw new Error("Enter a name.");
  if (cleaned === "." || cleaned === "..") throw new Error("Choose a different name.");
  if (cleaned.length > MAX_NAME_LENGTH) {
    throw new Error(`Name must be ${MAX_NAME_LENGTH} characters or fewer.`);
  }
  return cleaned;
}

function validateBundleId(rawId, label) {
  if (typeof rawId !== "string" || !rawId.trim()) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  if (CONTROL_CHAR_RE.test(rawId)) {
    throw new Error(`${label} must not contain control characters.`);
  }
  if (rawId.length > MAX_ID_LENGTH) {
    throw new Error(`${label} exceeds ${MAX_ID_LENGTH} characters.`);
  }
  if (FORBIDDEN_KEYS.has(rawId)) {
    throw new Error(`${label} uses a reserved identifier.`);
  }
  return rawId;
}

/** Validate and normalize a typed record using ./records.js, rejecting social/journal schemas. */
export function normalizeTypedRecord(raw) {
  if (!isPlainObject(raw)) throw new Error("Record must be a typed JSON object.");
  assertSafeKeys(raw, "Record", RECORD_KEYS);
  if (raw.version !== 1) throw new Error("Unsupported record version; expected version 1.");
  if (typeof raw.type !== "string" || !raw.type) throw new Error("Record type is required.");
  if (FORBIDDEN_TYPES.has(raw.type) || !ALLOWED_TYPES.has(raw.type)) {
    throw new Error(`Unsupported record type "${raw.type}".`);
  }
  if (!isPlainObject(raw.data)) throw new Error("Record data must be an object.");
  if (raw.type === "experiment") {
    if (FORBIDDEN_TYPES.has(raw.data.appId) || SOCIAL_APP_IDS.has(raw.data.appId)) {
      throw new Error(`Unsupported experiment app "${raw.data.appId}".`);
    }
    if (isPlainObject(raw.data.state)) {
      if (
        FORBIDDEN_TYPES.has(raw.data.state.appId) ||
        SOCIAL_APP_IDS.has(raw.data.state.appId) ||
        FORBIDDEN_TYPES.has(raw.data.state.category) ||
        SOCIAL_APP_IDS.has(raw.data.state.category)
      ) {
        throw new Error("Social or private app state is not allowed in Drive records.");
      }
    }
  }
  const candidate = {
    version: 1,
    type: raw.type,
    data: cloneBoundedJson(raw.data),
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

/**
 * Validate bundle entries' tree/graph invariants and return entries in
 * top-down (parent-before-child) topological order.
 */
function orderAndValidateBundleEntries(rawEntries) {
  if (!Array.isArray(rawEntries) || rawEntries.length === 0) {
    throw new Error("Bundle contains no items to import.");
  }
  if (rawEntries.length > MAX_BUNDLE_ITEMS) {
    throw new Error(`Bundle exceeds the ${MAX_BUNDLE_ITEMS}-item limit.`);
  }

  const entries = [];
  const bySourceId = new Map();

  for (let index = 0; index < rawEntries.length; index++) {
    const rawEntry = rawEntries[index];
    if (!isPlainObject(rawEntry)) {
      throw new Error(`Bundle item ${index + 1} must be an object.`);
    }
    // Support both raw bundle entries ({ id, parentId, ... }) and normalized entries ({ sourceId, sourceParentId, ... }).
    const isNormalized = "sourceId" in rawEntry || "sourceParentId" in rawEntry;
    assertSafeKeys(
      rawEntry,
      `Bundle item ${index + 1}`,
      isNormalized ? NORMALIZED_ENTRY_KEYS : BUNDLE_ENTRY_KEYS,
    );

    const rawId = isNormalized ? rawEntry.sourceId : rawEntry.id;
    const rawParentId = isNormalized ? rawEntry.sourceParentId : rawEntry.parentId;
    const sourceId = validateBundleId(rawId, `Bundle item ${index + 1} id`);
    if (bySourceId.has(sourceId)) {
      throw new Error(`Bundle contains duplicate item id "${sourceId}".`);
    }

    const sourceParentId =
      rawParentId === null || rawParentId === undefined
        ? null
        : validateBundleId(rawParentId, `Bundle item ${index + 1} parentId`);

    if (sourceParentId === sourceId) {
      throw new Error("Bundle contains a circular folder reference.");
    }

    const name = sanitizeName(rawEntry.name);
    const record = rawEntry.record === null ? null : normalizeTypedRecord(rawEntry.record);
    const entry = { sourceId, sourceParentId, name, record };
    entries.push(entry);
    bySourceId.set(sourceId, entry);
  }

  // Build adjacency list and validate all parent references.
  const childrenByParent = new Map();
  const roots = [];
  for (const entry of entries) {
    if (entry.sourceParentId === null) {
      roots.push(entry);
      continue;
    }
    const parent = bySourceId.get(entry.sourceParentId);
    if (!parent) {
      throw new Error(`Bundle item "${entry.name}" references a missing parentId.`);
    }
    if (parent.record !== null) {
      throw new Error("Bundle parentId must reference a folder.");
    }
    let list = childrenByParent.get(entry.sourceParentId);
    if (!list) {
      list = [];
      childrenByParent.set(entry.sourceParentId, list);
    }
    list.push(entry);
  }

  // BFS from roots enforces acyclicity (including disconnected cycles) and bounded folder depth.
  const ordered = [];
  const queue = roots.map((entry) => ({ entry, depth: 1 }));
  for (let i = 0; i < queue.length; i++) {
    const { entry, depth } = queue[i];
    if (depth > MAX_BUNDLE_DEPTH) {
      throw new Error(`Bundle folder depth exceeds the ${MAX_BUNDLE_DEPTH}-level limit.`);
    }
    ordered.push(entry);
    const children = childrenByParent.get(entry.sourceId);
    if (children) {
      for (const child of children) {
        queue.push({ entry: child, depth: depth + 1 });
      }
    }
  }

  if (ordered.length !== entries.length) {
    throw new Error("Bundle contains a circular folder reference.");
  }

  return ordered;
}

/** Parse bounded JSON input into either a single typed item or a Drive bundle. */
export function parseImportedPayload(jsonText, fallbackName) {
  if (typeof jsonText !== "string" || !jsonText.trim()) {
    throw new Error("Choose a JSON file or paste typed JSON first.");
  }
  if (byteLength(jsonText) > MAX_IMPORT_BYTES) {
    throw new Error("Import exceeds the 512 KB size limit.");
  }
  let rawParsed;
  try {
    rawParsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid JSON: check formatting and try again.");
  }
  const parsed = cloneBoundedJson(rawParsed);
  if (!isPlainObject(parsed)) {
    throw new Error("Imported JSON must be an object.");
  }

  if (parsed.kind !== undefined || parsed.items !== undefined) {
    assertSafeKeys(parsed, "Drive bundle", BUNDLE_ENVELOPE_KEYS);
    if (parsed.kind !== "christopia-drive-bundle") {
      throw new Error(`Unsupported bundle kind "${String(parsed.kind)}".`);
    }
    if (parsed.version !== 1) {
      throw new Error("Bundle must specify version 1.");
    }
    if (parsed.exportedAt !== undefined) {
      if (
        typeof parsed.exportedAt !== "string" ||
        !parsed.exportedAt.trim() ||
        parsed.exportedAt.length > 64 ||
        CONTROL_CHAR_RE.test(parsed.exportedAt) ||
        !Number.isFinite(Date.parse(parsed.exportedAt))
      ) {
        throw new Error("Bundle exportedAt must be a valid ISO timestamp.");
      }
    }
    const ordered = orderAndValidateBundleEntries(parsed.items);
    return { kind: "bundle", items: ordered };
  }

  if (parsed.record !== undefined) {
    assertSafeKeys(parsed, "Imported item", SINGLE_WRAPPER_KEYS);
    if (parsed.version !== undefined && parsed.version !== 1) {
      throw new Error("Unsupported item version; expected version 1.");
    }
    if (parsed.name !== undefined && typeof parsed.name !== "string") {
      throw new Error("Imported item name must be a string.");
    }
    const record = normalizeTypedRecord(parsed.record);
    const rawName = parsed.name || fallbackName || `Imported ${record.type}`;
    const name = sanitizeName(rawName);
    return { kind: "single", name, record };
  }

  const record = normalizeTypedRecord(parsed);
  const name = sanitizeName(fallbackName || `Imported ${record.type}`);
  return { kind: "single", name, record };
}

/**
 * Validate a parsed bundle against existing Drive items and resolve all
 * destination names before any storage writes occur.
 */
export function planBundleImport(
  payload,
  existingItems = [],
  { targetFolderId = null, autoRename = false } = {},
) {
  if (!isPlainObject(payload) || payload.kind !== "bundle") {
    throw new Error("Expected a parsed Drive bundle.");
  }
  const ordered = orderAndValidateBundleEntries(payload.items);

  const rootSiblings = new Set();
  for (const item of existingItems) {
    if (!item || item.trashed) continue;
    if ((item.parentId ?? null) === (targetFolderId ?? null) && typeof item.name === "string") {
      rootSiblings.add(item.name.trim().toLowerCase());
    }
  }

  const usedByParent = new Map([["__ROOT__", rootSiblings]]);
  const plan = [];

  for (const entry of ordered) {
    const parentKey = entry.sourceParentId ?? "__ROOT__";
    let used = usedByParent.get(parentKey);
    if (!used) {
      used = new Set();
      usedByParent.set(parentKey, used);
    }

    let finalName = entry.name;
    if (used.has(finalName.toLowerCase())) {
      if (!autoRename) {
        throw new Error(`Duplicate name "${finalName}" in destination folder.`);
      }
      let resolved = null;
      for (let n = 2; n < 1000; n++) {
        const suffix = ` (${n})`;
        const trimmedBase = finalName.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd();
        const candidate = `${trimmedBase}${suffix}`;
        if (!used.has(candidate.toLowerCase())) {
          resolved = candidate;
          break;
        }
      }
      if (!resolved) {
        throw new Error(`Could not resolve a unique name for "${finalName}".`);
      }
      finalName = resolved;
    }

    used.add(finalName.toLowerCase());
    plan.push({
      sourceId: entry.sourceId,
      sourceParentId: entry.sourceParentId,
      name: finalName,
      record: entry.record,
    });
  }

  return plan;
}
