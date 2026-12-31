// Untrusted Drive JSON/bundle import validation and pre-write planning.
// Pure JS (no DOM) so it runs in browsers and Node tests.
import { validateRecord } from "../../shared/contracts/records.js";
import { TOOLS } from "../../shared/contracts/tools.js";
import { FORBIDDEN_KEYS, isPlainObject } from "../../shared/utilities/guards.js";

export { isPlainObject };

export const MAX_IMPORT_BYTES = 512 * 1024;
export const MAX_BUNDLE_ITEMS = 200;
export const MAX_BUNDLE_DEPTH = 32;
export const MAX_NAME_LENGTH = 120;
export const MAX_ID_LENGTH = 128;
export const MAX_JSON_DEPTH = 48;
export const MAX_JSON_NODES = 150_000;
export const BUNDLE_KIND = "christopia-drive-bundle";
export const BUNDLE_VERSION_LEGACY = 1;
export const BUNDLE_VERSION_VERIFIED = 2;
export const BUNDLE_HASH_ALGORITHM = "SHA-256";
export const BUNDLE_CANONICAL_FORMAT = "christopia-drive-canonical-v1";

export const ALLOWED_TYPES = new Set(["matrix", "function", "table", "note", "image", "experiment"]);
export const FORBIDDEN_TYPES = new Set(["social", "journal", "forum", "events", "friends", "vault"]);
export const SOCIAL_APP_IDS = new Set([
  ...TOOLS.filter((tool) => tool.category === "social").map((tool) => tool.id),
  "social",
  "journal",
]);

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const HEX_SHA256_RE = /^[0-9a-f]{64}$/;
const MAX_CANONICAL_DEPTH = 32;
const MAX_SCOPE_LENGTH = 40;

const BUNDLE_ENVELOPE_KEYS = new Set(["kind", "version", "exportedAt", "items"]);
const BUNDLE_V2_ENVELOPE_KEYS = new Set([
  "kind",
  "version",
  "exportedAt",
  "meta",
  "items",
  "integrity",
]);
const BUNDLE_META_KEYS = new Set(["scope", "scopeName", "itemCount", "folderCount", "fileCount"]);
const BUNDLE_INTEGRITY_KEYS = new Set(["algorithm", "canonical", "digest"]);
const BUNDLE_ENTRY_KEYS = new Set(["id", "parentId", "name", "record"]);
const NORMALIZED_ENTRY_KEYS = new Set(["sourceId", "sourceParentId", "name", "record"]);
const SINGLE_WRAPPER_KEYS = new Set(["version", "name", "record"]);
const RECORD_KEYS = new Set(["version", "type", "data"]);
const CONFLICT_POLICIES = new Set(["fail", "rename", "skip"]);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

function encodeUtf8Bytes(text) {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text);
  }
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function sha256FallbackHex(bytes) {
  const len = bytes.length;
  const paddedLen = (((len + 9) + 63) >> 6) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes, 0);
  buf[len] = 0x80;

  const bitLen = len * 8;
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, hi, false);
  view.setUint32(paddedLen - 4, lo, false);

  let [h0, h1, h2, h3, h4, h5, h6, h7] = SHA256_INIT;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

function codeUnitCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function validateIsoTimestamp(raw, label = "Bundle exportedAt") {
  if (
    typeof raw !== "string" ||
    !raw.trim() ||
    raw.length > 64 ||
    CONTROL_CHAR_RE.test(raw) ||
    !Number.isFinite(Date.parse(raw))
  ) {
    throw new Error(`${label} must be a valid ISO timestamp.`);
  }
  return raw;
}

function validateScope(rawScope) {
  if (typeof rawScope !== "string") {
    throw new Error("Bundle meta.scope must be a string.");
  }
  if (CONTROL_CHAR_RE.test(rawScope)) {
    throw new Error("Bundle meta.scope must not contain control characters.");
  }
  const trimmed = rawScope.trim();
  if (!trimmed || trimmed.length > MAX_SCOPE_LENGTH) {
    throw new Error(`Bundle meta.scope must be between 1 and ${MAX_SCOPE_LENGTH} characters.`);
  }
  return trimmed;
}

function validateBundleMeta(rawMeta, orderedItems) {
  if (!isPlainObject(rawMeta)) {
    throw new Error("Verified bundle meta must be an object.");
  }
  assertSafeKeys(rawMeta, "Bundle meta", BUNDLE_META_KEYS);
  for (const key of BUNDLE_META_KEYS) {
    if (!Object.hasOwn(rawMeta, key)) {
      throw new Error(`Bundle meta is missing required property "${key}".`);
    }
  }
  const scope = validateScope(rawMeta.scope);
  const scopeName = sanitizeName(rawMeta.scopeName);
  const { itemCount, folderCount, fileCount } = rawMeta;
  for (const [label, value] of [
    ["itemCount", itemCount],
    ["folderCount", folderCount],
    ["fileCount", fileCount],
  ]) {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      throw new Error(`Bundle meta.${label} must be a non-negative integer.`);
    }
  }
  const actualFolderCount = orderedItems.filter((entry) => entry.record === null).length;
  const actualFileCount = orderedItems.length - actualFolderCount;
  if (
    itemCount !== orderedItems.length ||
    folderCount !== actualFolderCount ||
    fileCount !== actualFileCount
  ) {
    throw new Error("Bundle meta counts do not match the bundle items.");
  }
  return { scope, scopeName, itemCount, folderCount, fileCount };
}

function validateBundleIntegrityBlock(rawIntegrity) {
  if (!isPlainObject(rawIntegrity)) {
    throw new Error("Verified bundle integrity block must be an object.");
  }
  assertSafeKeys(rawIntegrity, "Bundle integrity", BUNDLE_INTEGRITY_KEYS);
  for (const key of BUNDLE_INTEGRITY_KEYS) {
    if (!Object.hasOwn(rawIntegrity, key)) {
      throw new Error(`Bundle integrity is missing required property "${key}".`);
    }
  }
  if (rawIntegrity.algorithm !== BUNDLE_HASH_ALGORITHM) {
    throw new Error(
      `Unsupported bundle integrity algorithm "${String(rawIntegrity.algorithm)}"; expected "${BUNDLE_HASH_ALGORITHM}".`,
    );
  }
  if (rawIntegrity.canonical !== BUNDLE_CANONICAL_FORMAT) {
    throw new Error(
      `Unsupported bundle canonical format "${String(rawIntegrity.canonical)}"; expected "${BUNDLE_CANONICAL_FORMAT}".`,
    );
  }
  if (typeof rawIntegrity.digest !== "string" || !HEX_SHA256_RE.test(rawIntegrity.digest)) {
    throw new Error("Bundle integrity digest must be a 64-character lowercase hex SHA-256 string.");
  }
  return {
    algorithm: rawIntegrity.algorithm,
    canonical: rawIntegrity.canonical,
    digest: rawIntegrity.digest,
  };
}

export const byteLength = (text) =>
  typeof TextEncoder !== "undefined" ? new TextEncoder().encode(text).length : text.length;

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

/** Validate and normalize a typed record using ../../shared/contracts/records.js, rejecting social/journal schemas. */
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

/**
 * Deterministically serialize a JSON value with code-unit sorted object keys,
 * rejecting forbidden prototype keys, non-finite numbers, circularity, and depth > 32.
 */
export function canonicalizeJson(value) {
  const ancestors = new Set();

  function serialize(node, depth) {
    if (depth > MAX_CANONICAL_DEPTH) {
      throw new Error(`Canonical JSON nesting exceeds maximum depth of ${MAX_CANONICAL_DEPTH}.`);
    }
    if (node === null) return "null";
    if (typeof node === "boolean" || typeof node === "string") return JSON.stringify(node);
    if (typeof node === "number") {
      if (!Number.isFinite(node)) {
        throw new Error("Canonical JSON must not contain NaN or Infinity.");
      }
      return Object.is(node, -0) ? "0" : JSON.stringify(node);
    }
    if (typeof node !== "object") {
      throw new Error(`Unsupported value of type "${typeof node}" in canonical JSON.`);
    }
    if (ancestors.has(node)) {
      throw new Error("Canonical JSON must not contain circular references.");
    }

    ancestors.add(node);
    try {
      if (Array.isArray(node)) {
        if (Object.getPrototypeOf(node) !== Array.prototype) {
          throw new Error("Canonical JSON arrays must be plain Arrays.");
        }
        if (Object.getOwnPropertySymbols(node).length > 0) {
          throw new Error("Canonical JSON arrays must not contain symbol properties.");
        }
        for (const key of Object.getOwnPropertyNames(node)) {
          if (FORBIDDEN_KEYS.has(key)) {
            throw new Error(`Canonical JSON array contains forbidden property "${key}".`);
          }
          const desc = Object.getOwnPropertyDescriptor(node, key);
          if (desc && (desc.get || desc.set)) {
            throw new Error(`Canonical JSON array property "${key}" must not be an accessor.`);
          }
        }
        const parts = new Array(node.length);
        for (let i = 0; i < node.length; i++) {
          if (!Object.hasOwn(node, i)) {
            throw new Error("Canonical JSON arrays must not contain sparse holes.");
          }
          parts[i] = serialize(node[i], depth + 1);
        }
        return `[${parts.join(",")}]`;
      }

      if (!isPlainObject(node)) {
        throw new Error("Canonical JSON objects must be plain objects.");
      }
      const keys = assertSafeKeys(node, "Canonical JSON object").sort(codeUnitCompare);
      const parts = [];
      for (const key of keys) {
        const val = node[key];
        if (val === undefined) {
          throw new Error(`Canonical JSON property "${key}" must not be undefined.`);
        }
        parts.push(`${JSON.stringify(key)}:${serialize(val, depth + 1)}`);
      }
      return `{${parts.join(",")}}`;
    } finally {
      ancestors.delete(node);
    }
  }

  return serialize(value, 0);
}

/**
 * Produce the canonical JSON string hashed for verified v2 Drive bundles.
 * Accepts items in either raw ({ id, parentId, name, record }) or normalized
 * ({ sourceId, sourceParentId, name, record }) form, sorted by id (code-unit order).
 */
export function canonicalBundlePayload({ exportedAt, meta, items } = {}) {
  if (!Array.isArray(items)) {
    throw new Error("Canonical bundle payload requires an items array.");
  }
  const normalizedItems = items.map((item, index) => {
    if (!isPlainObject(item)) {
      throw new Error(`Bundle item ${index + 1} must be an object.`);
    }
    const id = item.id !== undefined ? item.id : item.sourceId;
    const rawParentId = item.parentId !== undefined ? item.parentId : item.sourceParentId;
    return {
      id: validateBundleId(id, `Bundle item ${index + 1} id`),
      parentId:
        rawParentId === null || rawParentId === undefined
          ? null
          : validateBundleId(rawParentId, `Bundle item ${index + 1} parentId`),
      name: item.name,
      record: item.record ?? null,
    };
  });
  normalizedItems.sort((a, b) => codeUnitCompare(a.id, b.id));

  const payload = {
    kind: BUNDLE_KIND,
    version: BUNDLE_VERSION_VERIFIED,
    ...(exportedAt !== undefined ? { exportedAt } : {}),
    ...(meta ? { meta } : {}),
    items: normalizedItems,
  };
  return canonicalizeJson(payload);
}

/**
 * Compute lowercase hexadecimal SHA-256 of UTF-8 text using Web Crypto SubtleCrypto
 * with a zero-dependency pure-JS SHA-256 fallback for non-secure/offline contexts.
 */
export async function computeSha256Hex(text) {
  if (typeof text !== "string") {
    throw new Error("SHA-256 input must be a string.");
  }
  const bytes = encodeUtf8Bytes(text);
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    try {
      const digestBuf = await globalThis.crypto.subtle.digest(BUNDLE_HASH_ALGORITHM, bytes);
      return bytesToHex(new Uint8Array(digestBuf));
    } catch {
      // Fall through to deterministic pure-JS SHA-256 fallback.
    }
  }
  return sha256FallbackHex(bytes);
}

/**
 * Build a verified v2 Drive backup bundle with canonical SHA-256 integrity metadata.
 */
export async function createVerifiedBundle(
  rawItems,
  { scope = "drive", scopeName = "My Drive", exportedAt = new Date().toISOString() } = {},
) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error("Bundle contains no items to export.");
  }
  if (rawItems.length > MAX_BUNDLE_ITEMS) {
    throw new Error(`Bundle exceeds the ${MAX_BUNDLE_ITEMS}-item limit.`);
  }

  const cleanExportedAt = validateIsoTimestamp(exportedAt, "Bundle exportedAt");
  const cleanScope = validateScope(scope);
  const cleanScopeName = sanitizeName(scopeName);

  const exportedIds = new Set();
  for (let index = 0; index < rawItems.length; index++) {
    const raw = rawItems[index];
    if (!isPlainObject(raw)) {
      throw new Error(`Bundle item ${index + 1} must be an object.`);
    }
    assertSafeKeys(raw, `Bundle item ${index + 1}`);
    const rawId = raw.id !== undefined ? raw.id : raw.sourceId;
    const id = validateBundleId(rawId, `Bundle item ${index + 1} id`);
    if (exportedIds.has(id)) {
      throw new Error(`Bundle contains duplicate item id "${id}".`);
    }
    exportedIds.add(id);
  }

  const preparedEntries = rawItems.map((raw, index) => {
    const id = validateBundleId(
      raw.id !== undefined ? raw.id : raw.sourceId,
      `Bundle item ${index + 1} id`,
    );
    const rawParent = raw.parentId !== undefined ? raw.parentId : (raw.sourceParentId ?? null);
    const cleanParent =
      rawParent === null || rawParent === undefined
        ? null
        : validateBundleId(rawParent, `Bundle item ${index + 1} parentId`);
    const parentId = cleanParent !== null && exportedIds.has(cleanParent) ? cleanParent : null;
    const name = sanitizeName(raw.name);
    const record = raw.record === null ? null : normalizeTypedRecord(raw.record);
    return { id, parentId, name, record };
  });

  const ordered = orderAndValidateBundleEntries(preparedEntries);
  const items = ordered.map((entry) => ({
    id: entry.sourceId,
    parentId: entry.sourceParentId,
    name: entry.name,
    record: entry.record,
  }));

  const folderCount = items.filter((item) => item.record === null).length;
  const fileCount = items.length - folderCount;
  const meta = {
    scope: cleanScope,
    scopeName: cleanScopeName,
    itemCount: items.length,
    folderCount,
    fileCount,
  };

  const digest = await computeSha256Hex(
    canonicalBundlePayload({ exportedAt: cleanExportedAt, meta, items }),
  );

  const bundle = {
    kind: BUNDLE_KIND,
    version: BUNDLE_VERSION_VERIFIED,
    exportedAt: cleanExportedAt,
    meta,
    items,
    integrity: {
      algorithm: BUNDLE_HASH_ALGORITHM,
      canonical: BUNDLE_CANONICAL_FORMAT,
      digest,
    },
  };

  let json = JSON.stringify(bundle, null, 2);
  let bytes = byteLength(json);
  if (bytes > MAX_IMPORT_BYTES) {
    json = JSON.stringify(bundle);
    bytes = byteLength(json);
  }
  if (bytes > MAX_IMPORT_BYTES) {
    throw new Error("Export exceeds the 512 KB size limit.");
  }

  return { bundle, json, bytes, digest };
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
    if (parsed.kind !== BUNDLE_KIND) {
      throw new Error(`Unsupported bundle kind "${String(parsed.kind)}".`);
    }
    if (parsed.version === BUNDLE_VERSION_LEGACY) {
      assertSafeKeys(parsed, "Drive bundle", BUNDLE_ENVELOPE_KEYS);
      const exportedAt =
        parsed.exportedAt !== undefined
          ? validateIsoTimestamp(parsed.exportedAt, "Bundle exportedAt")
          : null;
      const ordered = orderAndValidateBundleEntries(parsed.items);
      return {
        kind: "bundle",
        version: BUNDLE_VERSION_LEGACY,
        exportedAt,
        meta: null,
        integrity: null,
        items: ordered,
      };
    }
    if (parsed.version === BUNDLE_VERSION_VERIFIED) {
      assertSafeKeys(parsed, "Drive bundle", BUNDLE_V2_ENVELOPE_KEYS);
      const exportedAt = validateIsoTimestamp(parsed.exportedAt, "Bundle exportedAt");
      const ordered = orderAndValidateBundleEntries(parsed.items);
      const meta = validateBundleMeta(parsed.meta, ordered);
      const integrity = validateBundleIntegrityBlock(parsed.integrity);
      return {
        kind: "bundle",
        version: BUNDLE_VERSION_VERIFIED,
        exportedAt,
        meta,
        integrity,
        items: ordered,
      };
    }
    throw new Error("Bundle must specify version 1 or 2.");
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
 * Verify cryptographic SHA-256 integrity of a parsed Drive bundle.
 * Legacy v1 bundles report `legacy-unverified`; v2 bundles report `verified` or `mismatch`.
 */
export async function verifyBundleIntegrity(parsedBundle) {
  if (!isPlainObject(parsedBundle) || parsedBundle.kind !== "bundle") {
    throw new Error("Expected a parsed Drive bundle.");
  }
  if (parsedBundle.version === BUNDLE_VERSION_LEGACY) {
    return {
      status: "legacy-unverified",
      verified: false,
      legacy: true,
      algorithm: null,
      expectedDigest: null,
      actualDigest: null,
    };
  }
  if (parsedBundle.version === BUNDLE_VERSION_VERIFIED) {
    const integrity = validateBundleIntegrityBlock(parsedBundle.integrity);
    const expectedDigest = integrity.digest;
    const actualDigest = await computeSha256Hex(canonicalBundlePayload(parsedBundle));
    const verified = actualDigest === expectedDigest;
    return {
      status: verified ? "verified" : "mismatch",
      verified,
      legacy: false,
      algorithm: BUNDLE_HASH_ALGORITHM,
      expectedDigest,
      actualDigest,
    };
  }
  throw new Error(`Unsupported bundle version "${String(parsedBundle.version)}".`);
}

function resolveUniqueImportName(baseName, used) {
  for (let n = 2; n < 1000; n++) {
    const suffix = ` (${n})`;
    const trimmedBase = baseName.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd();
    const candidate = `${trimmedBase}${suffix}`;
    if (!used.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  throw new Error(`Could not resolve a unique name for "${baseName}".`);
}

/**
 * Dry-run preview of importing either a single item or a Drive bundle under a chosen
 * conflict policy ("fail" | "rename" | "skip") without performing any storage writes.
 */
export function previewBundleImport(
  payload,
  existingItems = [],
  { targetFolderId = null, conflictPolicy, autoRename = false } = {},
) {
  if (!isPlainObject(payload) || (payload.kind !== "single" && payload.kind !== "bundle")) {
    throw new Error("Expected a parsed Drive import payload.");
  }
  const policy = conflictPolicy ?? (autoRename ? "rename" : "fail");
  if (!CONFLICT_POLICIES.has(policy)) {
    throw new Error(`Unsupported conflict policy "${String(policy)}"; expected fail, rename, or skip.`);
  }

  let ordered;
  if (payload.kind === "single") {
    const name = sanitizeName(payload.name);
    const record = normalizeTypedRecord(payload.record);
    ordered = [{ sourceId: "single-item", sourceParentId: null, name, record }];
  } else {
    ordered = orderAndValidateBundleEntries(payload.items);
  }

  const destFolderId = targetFolderId ?? null;
  const rootSiblings = new Set();
  for (const item of existingItems ?? []) {
    if (!item || item.trashed) continue;
    if ((item.parentId ?? null) === destFolderId && typeof item.name === "string") {
      rootSiblings.add(item.name.trim().toLowerCase());
    }
  }

  const usedByParent = new Map([["__ROOT__", new Set(rootSiblings)]]);
  const skippedFolderIds = new Set();
  const typeCounts = {};
  const conflicts = [];
  const entries = [];
  const plan = [];

  let newCount = 0;
  let renamedCount = 0;
  let skippedCount = 0;
  let conflictCount = 0;
  let folderCount = 0;
  let fileCount = 0;

  for (const entry of ordered) {
    const isFolder = entry.record === null;
    const itemType = isFolder ? "folder" : entry.record.type;
    if (isFolder) folderCount += 1;
    else fileCount += 1;
    typeCounts[itemType] = (typeCounts[itemType] ?? 0) + 1;

    if (entry.sourceParentId !== null && skippedFolderIds.has(entry.sourceParentId)) {
      if (isFolder) skippedFolderIds.add(entry.sourceId);
      skippedCount += 1;
      entries.push({
        sourceId: entry.sourceId,
        sourceParentId: entry.sourceParentId,
        originalName: entry.name,
        finalName: entry.name,
        type: itemType,
        isFolder,
        action: "skip",
        reason: "parent-skipped",
        conflict: false,
      });
      continue;
    }

    const parentKey = entry.sourceParentId ?? "__ROOT__";
    let used = usedByParent.get(parentKey);
    if (!used) {
      used = new Set();
      usedByParent.set(parentKey, used);
    }

    const lower = entry.name.toLowerCase();
    if (!used.has(lower)) {
      used.add(lower);
      newCount += 1;
      entries.push({
        sourceId: entry.sourceId,
        sourceParentId: entry.sourceParentId,
        originalName: entry.name,
        finalName: entry.name,
        type: itemType,
        isFolder,
        action: "create",
        reason: null,
        conflict: false,
      });
      plan.push({
        sourceId: entry.sourceId,
        sourceParentId: entry.sourceParentId,
        name: entry.name,
        record: entry.record,
      });
      continue;
    }

    const conflictSource =
      parentKey === "__ROOT__" && rootSiblings.has(lower) ? "existing" : "bundle";

    if (policy === "fail") {
      conflictCount += 1;
      const message = `Duplicate name "${entry.name}" in destination folder.`;
      conflicts.push({
        sourceId: entry.sourceId,
        sourceParentId: entry.sourceParentId,
        name: entry.name,
        type: itemType,
        source: conflictSource,
        reason: "duplicate-name",
        message,
      });
      entries.push({
        sourceId: entry.sourceId,
        sourceParentId: entry.sourceParentId,
        originalName: entry.name,
        finalName: entry.name,
        type: itemType,
        isFolder,
        action: "conflict",
        reason: "duplicate-name",
        conflict: true,
      });
      continue;
    }

    if (policy === "skip") {
      if (isFolder) skippedFolderIds.add(entry.sourceId);
      skippedCount += 1;
      entries.push({
        sourceId: entry.sourceId,
        sourceParentId: entry.sourceParentId,
        originalName: entry.name,
        finalName: entry.name,
        type: itemType,
        isFolder,
        action: "skip",
        reason: "duplicate-name",
        conflict: true,
      });
      continue;
    }

    const finalName = resolveUniqueImportName(entry.name, used);
    used.add(finalName.toLowerCase());
    renamedCount += 1;
    entries.push({
      sourceId: entry.sourceId,
      sourceParentId: entry.sourceParentId,
      originalName: entry.name,
      finalName,
      type: itemType,
      isFolder,
      action: "rename",
      reason: "duplicate-name",
      conflict: true,
    });
    plan.push({
      sourceId: entry.sourceId,
      sourceParentId: entry.sourceParentId,
      name: finalName,
      record: entry.record,
    });
  }

  return {
    policy,
    totalCount: ordered.length,
    newCount,
    renamedCount,
    skippedCount,
    conflictCount,
    folderCount,
    fileCount,
    typeCounts,
    conflicts,
    entries,
    plan,
    canImport: conflictCount === 0 && plan.length > 0,
  };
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
  const preview = previewBundleImport(payload, existingItems, {
    targetFolderId,
    conflictPolicy: autoRename ? "rename" : "fail",
  });
  if (preview.conflictCount > 0) {
    throw new Error(preview.conflicts[0].message);
  }
  return preview.plan;
}
