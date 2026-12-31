// Versioned, atomic local Drive storage backed by IndexedDB.
// No DOM, no external dependencies: works in browsers and in Node tests with an indexedDB global.

import { isPlainObject } from "../../shared/utilities/guards.js";

export const DRIVE_DB_NAME = "christopia-drive";
export const DRIVE_DB_VERSION = 2;
export const MAX_REVISIONS_PER_ITEM = 50;

const ITEMS_STORE = "items";
const REVISIONS_STORE = "revisions";
const SYNC_META_STORE = "sync_meta";
const ALLOWED_PATCH_KEYS = new Set(["name", "parentId", "record", "trashed"]);
const utf8Encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

/**
 * Error thrown by Drive store operations with a stable machine-readable `code`.
 */
export class DriveError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {ErrorOptions} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "DriveError";
    this.code = code;
  }
}

/**
 * @typedef {Object} DriveItem
 * @property {string} id
 * @property {string} name
 * @property {string|null} parentId
 * @property {Record<string, unknown>|null} record  null for folders, JSON object for files
 * @property {boolean} trashed
 * @property {number} revision
 * @property {number} createdAt
 * @property {number} updatedAt
 */

/**
 * @typedef {Object} DriveRevision
 * @property {string} itemId
 * @property {number} revision
 * @property {string} name
 * @property {string|null} parentId
 * @property {Record<string, unknown>|null} record
 * @property {boolean} trashed
 * @property {number} createdAt
 * @property {number} updatedAt
 */

let cachedConnection = null;

function resetConnection(target) {
  if (!target || cachedConnection === target) cachedConnection = null;
}

function hasName(list, name) {
  if (!list) return false;
  if (typeof list.contains === "function") return list.contains(name);
  if (typeof list.has === "function") return list.has(name);
  if (typeof list.includes === "function") return list.includes(name);
  return Array.from(list).includes(name);
}

function toStorageError(err, fallbackCode = "TRANSACTION_ABORTED", fallbackMessage = "Drive storage failed.") {
  if (err instanceof DriveError) return err;
  if (err && typeof err === "object" && err.name === "QuotaExceededError") {
    return new DriveError(
      "STORAGE_QUOTA",
      err.message || "Browser storage limit exceeded (QuotaExceededError).",
      { cause: err },
    );
  }
  const message =
    err && typeof err === "object" && typeof err.message === "string" && err.message
      ? err.message
      : fallbackMessage;
  return new DriveError(fallbackCode, message, err !== undefined ? { cause: err } : undefined);
}

function cloneJsonValue(value, seen) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new DriveError("VALIDATION_ERROR", "Record cannot contain non-finite numbers.");
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      throw new DriveError("VALIDATION_ERROR", "Record contains circular references.");
    }
    seen.add(value);
    const copy = value.map((entry) => {
      if (entry === undefined) {
        throw new DriveError("VALIDATION_ERROR", "Record arrays cannot contain undefined.");
      }
      return cloneJsonValue(entry, seen);
    });
    seen.delete(value);
    return copy;
  }
  if (!isPlainObject(value)) {
    throw new DriveError("VALIDATION_ERROR", "Record must be a plain JSON object.");
  }
  if (seen.has(value)) {
    throw new DriveError("VALIDATION_ERROR", "Record contains circular references.");
  }
  seen.add(value);
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    if (key === "__proto__") {
      throw new DriveError("VALIDATION_ERROR", "Record cannot contain __proto__ key.");
    }
    out[key] = cloneJsonValue(entry, seen);
  }
  seen.delete(value);
  return out;
}

function validateRecord(record) {
  if (record === null) return null;
  if (!isPlainObject(record)) {
    throw new DriveError("VALIDATION_ERROR", "Record must be null (folder) or a plain JSON object.");
  }
  return cloneJsonValue(record, new Set());
}

function validateName(name) {
  if (typeof name !== "string") {
    throw new DriveError("VALIDATION_ERROR", "Name must be a non-empty string.");
  }
  const trimmed = name.trim();
  if (!trimmed || trimmed.includes("\0")) {
    throw new DriveError("VALIDATION_ERROR", "Name must be a non-empty valid string.");
  }
  return trimmed;
}

function validateParentId(parentId) {
  if (parentId === null) return null;
  if (typeof parentId !== "string" || parentId.length === 0) {
    throw new DriveError("VALIDATION_ERROR", "parentId must be null or a non-empty string.");
  }
  return parentId;
}

function normalizeName(name) {
  return name.trim().toLowerCase();
}

function isValidStoredItemShape(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  if (typeof item.id !== "string" || item.id.length === 0) return false;
  if (typeof item.name !== "string" || item.name.trim().length === 0) return false;
  if (item.parentId !== null && (typeof item.parentId !== "string" || item.parentId.length === 0)) {
    return false;
  }
  if (item.record !== null && !isPlainObject(item.record)) return false;
  if (typeof item.revision !== "number" || !Number.isInteger(item.revision) || item.revision < 1) {
    return false;
  }
  if (typeof item.createdAt !== "number" || !Number.isFinite(item.createdAt)) return false;
  if (typeof item.updatedAt !== "number" || !Number.isFinite(item.updatedAt)) return false;
  return true;
}

function safeCloneItem(row) {
  if (!isValidStoredItemShape(row)) return null;
  try {
    return cloneItem(row);
  } catch {
    return null;
  }
}

function isValidStoredRevisionShape(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
  if (typeof entry.key !== "string" || entry.key.length === 0) return false;
  if (typeof entry.itemId !== "string" || entry.itemId.length === 0) return false;
  if (
    typeof entry.revision !== "number" ||
    !Number.isInteger(entry.revision) ||
    entry.revision < 1
  ) {
    return false;
  }
  if (entry.key !== `${entry.itemId}:${entry.revision}`) return false;
  if (typeof entry.name !== "string" || entry.name.trim().length === 0) return false;
  if (
    entry.parentId !== null &&
    (typeof entry.parentId !== "string" || entry.parentId.length === 0)
  ) {
    return false;
  }
  if (entry.record !== null && !isPlainObject(entry.record)) return false;
  if (typeof entry.createdAt !== "number" || !Number.isFinite(entry.createdAt)) return false;
  if (typeof entry.updatedAt !== "number" || !Number.isFinite(entry.updatedAt)) return false;
  return true;
}

function safeCloneRevision(row) {
  if (!isValidStoredRevisionShape(row)) return null;
  try {
    return toPublicRevision(row);
  } catch {
    return null;
  }
}

function estimateRowBytes(row) {
  try {
    const json = JSON.stringify(row);
    if (typeof json !== "string") return 0;
    return utf8Encoder ? utf8Encoder.encode(json).length : json.length;
  } catch {
    return 0;
  }
}

function pruneItemRevisions(revisionsStore, runReq, itemId, currentRevision, onDone = null) {
  const req = hasName(revisionsStore.indexNames, "itemId")
    ? revisionsStore.index("itemId").getAll(itemId)
    : revisionsStore.getAll();

  runReq(req, (rows) => {
    const matching = [];
    for (const entry of rows ?? []) {
      if (!entry || typeof entry !== "object" || entry.itemId !== itemId) continue;
      matching.push(entry);
    }
    if (matching.length <= MAX_REVISIONS_PER_ITEM) {
      onDone?.();
      return;
    }

    const keepKeys = new Set();
    const numericEntries = [];
    for (const entry of matching) {
      if (typeof entry.key !== "string" || entry.key.length === 0) continue;
      if (entry.revision === 1 || entry.revision === currentRevision) {
        keepKeys.add(entry.key);
      }
      if (typeof entry.revision === "number" && Number.isInteger(entry.revision) && entry.revision >= 1) {
        numericEntries.push(entry);
      }
    }

    numericEntries.sort((a, b) => b.revision - a.revision);
    for (const entry of numericEntries) {
      if (keepKeys.size >= MAX_REVISIONS_PER_ITEM) break;
      keepKeys.add(entry.key);
    }

    const keysToDelete = [];
    for (const entry of matching) {
      if (typeof entry.key === "string" && entry.key.length > 0 && !keepKeys.has(entry.key)) {
        keysToDelete.push(entry.key);
      }
    }

    if (keysToDelete.length === 0) {
      onDone?.();
      return;
    }

    let remaining = keysToDelete.length;
    const onDeleteDone = () => {
      remaining -= 1;
      if (remaining === 0) onDone?.();
    };
    for (const key of keysToDelete) {
      runReq(revisionsStore.delete(key), onDeleteDone);
    }
  });
}

function wouldCreateCycle(itemId, candidateParent, byId) {
  let cursor = candidateParent;
  const visited = new Set([itemId]);
  while (cursor) {
    if (visited.has(cursor.id)) return true;
    visited.add(cursor.id);
    cursor = cursor.parentId !== null ? byId.get(cursor.parentId) : null;
  }
  return false;
}

function generateRevisionCopyName(baseName, targetRevision, parentId, items) {
  const taken = new Set();
  for (const item of items) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || typeof item.name !== "string") {
      continue;
    }
    if (item.trashed) continue;
    if (item.parentId === parentId) taken.add(normalizeName(item.name));
  }
  const first = `${baseName} (rev ${targetRevision})`;
  if (!taken.has(normalizeName(first))) return first;
  for (let i = 2; i < 10000; i++) {
    const candidate = `${baseName} (rev ${targetRevision} ${i})`;
    if (!taken.has(normalizeName(candidate))) return candidate;
  }
  return `${baseName} (rev ${targetRevision} ${Date.now()})`;
}

function cloneItem(item) {
  return {
    id: item.id,
    name: item.name,
    parentId: item.parentId,
    record: item.record === null ? null : cloneJsonValue(item.record, new Set()),
    trashed: Boolean(item.trashed),
    revision: item.revision,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function toPublicRevision(entry) {
  return {
    itemId: entry.itemId,
    revision: entry.revision,
    name: entry.name,
    parentId: entry.parentId,
    record: entry.record === null ? null : cloneJsonValue(entry.record, new Set()),
    trashed: Boolean(entry.trashed),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

function toRevisionRecord(item, cascadeParentId = null) {
  return {
    key: `${item.id}:${item.revision}`,
    itemId: item.id,
    revision: item.revision,
    name: item.name,
    parentId: item.parentId,
    record: item.record === null ? null : cloneJsonValue(item.record, new Set()),
    trashed: Boolean(item.trashed),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    cascadeParentId,
  };
}

function generateId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function applyMigrations(db, _tx, oldVersion) {
  if (oldVersion < 1) {
    if (!hasName(db.objectStoreNames, ITEMS_STORE)) {
      const items = db.createObjectStore(ITEMS_STORE, { keyPath: "id" });
      items.createIndex("parentId", "parentId", { unique: false });
      items.createIndex("updatedAt", "updatedAt", { unique: false });
    }
    if (!hasName(db.objectStoreNames, REVISIONS_STORE)) {
      const revisions = db.createObjectStore(REVISIONS_STORE, { keyPath: "key" });
      revisions.createIndex("itemId", "itemId", { unique: false });
    }
  }
  if (oldVersion < 2) {
    if (!hasName(db.objectStoreNames, SYNC_META_STORE)) {
      db.createObjectStore(SYNC_META_STORE, { keyPath: "serverKey" });
    }
  }
}

function openDb() {
  const idb = globalThis.indexedDB;
  if (!idb || typeof idb.open !== "function") {
    return Promise.reject(
      new DriveError("STORAGE_UNAVAILABLE", "IndexedDB is unavailable in this environment."),
    );
  }
  if (cachedConnection && cachedConnection.idb !== idb) {
    try {
      cachedConnection.db?.close?.();
    } catch {
      /* ignore stale close errors */
    }
    cachedConnection = null;
  }
  if (cachedConnection) return cachedConnection.promise;

  const conn = {
    idb,
    db: null,
    writeQueue: Promise.resolve(),
    promise: null,
  };

  conn.promise = new Promise((resolve, reject) => {
    let req;
    try {
      req = idb.open(DRIVE_DB_NAME, DRIVE_DB_VERSION);
    } catch (err) {
      resetConnection(conn);
      reject(new DriveError("STORAGE_UNAVAILABLE", "Could not open IndexedDB.", { cause: err }));
      return;
    }

    let upgradeError = null;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      resetConnection(conn);
      reject(err);
    };

    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction;
      const oldVersion = event?.oldVersion ?? 0;
      if (tx) {
        tx.onabort = () => {
          upgradeError =
            upgradeError ||
            toStorageError(tx.error, "TRANSACTION_ABORTED", "Database upgrade aborted.");
        };
        tx.onerror = () => {
          upgradeError =
            upgradeError ||
            toStorageError(tx.error, "TRANSACTION_ABORTED", "Database upgrade failed.");
        };
      }
      try {
        applyMigrations(db, tx, oldVersion);
      } catch (err) {
        upgradeError = toStorageError(err, "TRANSACTION_ABORTED", "Database migration failed.");
        try {
          tx?.abort?.();
        } catch {
          /* ignore */
        }
      }
    };

    req.onblocked = () => {
      fail(
        new DriveError(
          "STORAGE_BLOCKED",
          "IndexedDB open is blocked by another open database connection.",
        ),
      );
    };

    req.onerror = () => {
      fail(
        upgradeError ||
          toStorageError(req.error, "STORAGE_UNAVAILABLE", "Failed to open IndexedDB."),
      );
    };

    req.onsuccess = () => {
      if (settled || upgradeError) {
        try {
          req.result?.close?.();
        } catch {
          /* ignore */
        }
        if (upgradeError) fail(upgradeError);
        return;
      }
      const db = req.result;
      conn.db = db;
      db.onversionchange = () => {
        try {
          db.close?.();
        } catch {
          /* ignore */
        }
        resetConnection(conn);
      };
      db.onclose = () => {
        resetConnection(conn);
      };
      settled = true;
      resolve(conn);
    };
  });

  cachedConnection = conn;
  return conn.promise;
}

/**
 * Execute an IndexedDB transaction using synchronous onsuccess chaining so transactions
 * never become inactive across non-IDB microtasks, and never resolve until `oncomplete`.
 */
async function runTransaction(storeNames, mode, executor) {
  const startAttempt = async (allowReopen) => {
    const conn = await openDb();
    const exec = () =>
      new Promise((resolve, reject) => {
        let tx;
        try {
          tx = conn.db.transaction(storeNames, mode);
        } catch (err) {
          resetConnection(conn);
          if (allowReopen && err && typeof err === "object" && err.name === "InvalidStateError") {
            reject({ retryOpen: true, err });
            return;
          }
          reject(
            toStorageError(err, "STORAGE_UNAVAILABLE", "Failed to start IndexedDB transaction."),
          );
          return;
        }

        let outcome;
        let hasOutcome = false;
        let failure = null;
        let settled = false;

        const abortWith = (err) => {
          if (!failure) failure = toStorageError(err);
          try {
            tx.abort();
          } catch {
            /* transaction may already be inactive/aborted */
          }
        };

        const finishReject = (err) => {
          if (settled) return;
          settled = true;
          reject(failure || toStorageError(err));
        };

        tx.onabort = () => {
          finishReject(
            tx.error || new DriveError("TRANSACTION_ABORTED", "Transaction aborted and rolled back."),
          );
        };

        tx.onerror = () => {
          if (!failure) failure = toStorageError(tx.error);
          queueMicrotask(() => {
            if (!settled) finishReject(failure);
          });
        };

        tx.oncomplete = () => {
          if (settled) return;
          settled = true;
          if (failure) reject(failure);
          else resolve(hasOutcome ? outcome : undefined);
        };

        const runReq = (req, onSuccess) => {
          req.onerror = (event) => {
            event?.stopPropagation?.();
            abortWith(
              req.error || new DriveError("TRANSACTION_ABORTED", "IndexedDB request failed."),
            );
          };
          req.onsuccess = () => {
            if (failure) return;
            try {
              onSuccess(req.result);
            } catch (err) {
              abortWith(err);
            }
          };
        };

        const setResult = (value) => {
          outcome = value;
          hasOutcome = true;
        };

        try {
          executor(tx, runReq, setResult, abortWith);
        } catch (err) {
          abortWith(err);
        }
      });

    if (mode === "readwrite") {
      const next = conn.writeQueue.then(exec, exec);
      conn.writeQueue = next.catch(() => {});
      return next;
    }
    return exec();
  };

  try {
    return await startAttempt(true);
  } catch (err) {
    if (err && typeof err === "object" && err.retryOpen) {
      return startAttempt(false);
    }
    throw err;
  }
}

function assertNoActiveDuplicate(items, candidate, excludedIds) {
  if (candidate.trashed) return;
  const targetName = normalizeName(candidate.name);
  for (const item of items) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || typeof item.name !== "string") {
      continue;
    }
    if (excludedIds.has(item.id) || item.trashed) continue;
    if (item.parentId === candidate.parentId && normalizeName(item.name) === targetName) {
      throw new DriveError(
        "DUPLICATE_NAME",
        `An active item named "${candidate.name}" already exists in this folder.`,
      );
    }
  }
}

function collectDescendants(items, rootId) {
  const childrenByParent = new Map();
  for (const item of items) {
    if (!item || typeof item !== "object" || typeof item.id !== "string") continue;
    if (item.parentId === null || typeof item.parentId !== "string") continue;
    let group = childrenByParent.get(item.parentId);
    if (!group) {
      group = [];
      childrenByParent.set(item.parentId, group);
    }
    group.push(item);
  }

  const result = [];
  const queue = [...(childrenByParent.get(rootId) ?? [])];
  const seen = new Set([rootId]);
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    result.push(node);
    const kids = childrenByParent.get(node.id);
    if (kids) queue.push(...kids);
  }
  return result;
}

/**
 * List all Drive items (files and folders, including trashed items).
 * @returns {Promise<DriveItem[]>}
 */
export async function list() {
  return runTransaction([ITEMS_STORE], "readonly", (tx, runReq, setResult) => {
    const store = tx.objectStore(ITEMS_STORE);
    runReq(store.getAll(), (rows) => {
      const items = [];
      for (const row of rows ?? []) {
        const cloned = safeCloneItem(row);
        if (cloned) items.push(cloned);
      }
      items.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
      setResult(items);
    });
  });
}

/**
 * Retrieve a single Drive item by ID, or null if not found.
 * @param {string} id
 * @returns {Promise<DriveItem|null>}
 */
export async function get(id) {
  if (typeof id !== "string" || id.length === 0) return null;
  return runTransaction([ITEMS_STORE], "readonly", (tx, runReq, setResult) => {
    const store = tx.objectStore(ITEMS_STORE);
    runReq(store.get(id), (row) => {
      setResult(row ? safeCloneItem(row) : null);
    });
  });
}

function prepareCreateItem(items, byId, { name, parentId, record }, now) {
  if (parentId !== null) {
    const parent = byId.get(parentId);
    if (!parent) {
      throw new DriveError("NOT_FOUND", `Parent folder not found: ${parentId}`);
    }
    if (parent.record !== null) {
      throw new DriveError("INVALID_PARENT", `Parent "${parent.name}" is not a folder.`);
    }
    if (parent.trashed) {
      throw new DriveError(
        "PARENT_TRASHED",
        `Cannot create items inside trashed folder "${parent.name}".`,
      );
    }
  }

  let id = generateId();
  while (byId.has(id)) id = generateId();

  const item = {
    id,
    name,
    parentId,
    record,
    trashed: false,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };

  assertNoActiveDuplicate(items, item, new Set());
  return item;
}

/**
 * Create a new folder (`record = null`) or file (`record = JSON object`).
 * @param {{name: string, parentId?: string|null, record?: Record<string, unknown>|null}} params
 * @returns {Promise<DriveItem>}
 */
export async function create(params) {
  if (!isPlainObject(params)) {
    throw new DriveError("VALIDATION_ERROR", "create() requires an options object.");
  }
  const { name, parentId = null, record = null } = params;
  const cleanName = validateName(name);
  const cleanParentId = validateParentId(parentId);
  const cleanRecord = validateRecord(record);

  return runTransaction([ITEMS_STORE, REVISIONS_STORE], "readwrite", (tx, runReq, setResult) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const revisionsStore = tx.objectStore(REVISIONS_STORE);

    runReq(itemsStore.getAll(), (rows) => {
      const items = rows ?? [];
      const byId = new Map(items.map((item) => [item.id, item]));
      const item = prepareCreateItem(
        items,
        byId,
        { name: cleanName, parentId: cleanParentId, record: cleanRecord },
        Date.now(),
      );

      const revEntry = toRevisionRecord(item, null);
      let pendingWrites = 2;
      const onWriteDone = () => {
        pendingWrites -= 1;
        if (pendingWrites === 0) setResult(cloneItem(item));
      };

      runReq(itemsStore.put(item), onWriteDone);
      runReq(revisionsStore.put(revEntry), onWriteDone);
    });
  });
}

/**
 * Atomically create a planned bundle of folders and files in a single IndexedDB transaction.
 * Reads existing items once, validates each entry using normal create rules, and records
 * initial revisions so any midway failure rolls back the entire bundle.
 * @param {Array<{sourceId?: string, id?: string, sourceParentId?: string|null, parentId?: string|null, name: string, record?: Record<string, unknown>|null}>} entries
 * @param {{targetFolderId?: string|null}} [options]
 * @returns {Promise<DriveItem[]>}
 */
export async function createBundle(entries, { targetFolderId = null } = {}) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new DriveError("VALIDATION_ERROR", "createBundle() requires a non-empty array of entries.");
  }
  const cleanTargetFolderId = validateParentId(targetFolderId);
  const seenSourceIds = new Set();
  const normalizedEntries = entries.map((entry, index) => {
    if (!isPlainObject(entry)) {
      throw new DriveError("VALIDATION_ERROR", `Bundle entry ${index + 1} must be an object.`);
    }
    const rawSourceId = entry.sourceId ?? entry.id;
    if (typeof rawSourceId !== "string" || rawSourceId.length === 0) {
      throw new DriveError(
        "VALIDATION_ERROR",
        `Bundle entry ${index + 1} requires a non-empty sourceId.`,
      );
    }
    if (seenSourceIds.has(rawSourceId)) {
      throw new DriveError("VALIDATION_ERROR", `Duplicate bundle sourceId: ${rawSourceId}`);
    }
    seenSourceIds.add(rawSourceId);

    const rawSourceParentId = entry.sourceParentId ?? entry.parentId ?? null;
    const cleanSourceParentId = validateParentId(rawSourceParentId);
    if (cleanSourceParentId === rawSourceId) {
      throw new DriveError("CYCLE_DETECTED", "Bundle entry cannot be its own parent.");
    }

    return {
      sourceId: rawSourceId,
      sourceParentId: cleanSourceParentId,
      name: validateName(entry.name),
      record: validateRecord(entry.record ?? null),
    };
  });

  return runTransaction([ITEMS_STORE, REVISIONS_STORE], "readwrite", (tx, runReq, setResult) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const revisionsStore = tx.objectStore(REVISIONS_STORE);

    runReq(itemsStore.getAll(), (rows) => {
      const workingItems = (rows ?? []).slice();
      const byId = new Map(workingItems.map((item) => [item.id, item]));
      const realIds = new Map();
      const now = Date.now();
      const plannedWrites = [];

      for (const entry of normalizedEntries) {
        let parentId = cleanTargetFolderId;
        if (entry.sourceParentId !== null) {
          if (!realIds.has(entry.sourceParentId)) {
            throw new DriveError(
              "NOT_FOUND",
              `Parent folder not found in bundle: ${entry.sourceParentId}`,
            );
          }
          parentId = realIds.get(entry.sourceParentId);
        }

        const item = prepareCreateItem(
          workingItems,
          byId,
          { name: entry.name, parentId, record: entry.record },
          now,
        );
        workingItems.push(item);
        byId.set(item.id, item);
        realIds.set(entry.sourceId, item.id);
        plannedWrites.push({ item, revEntry: toRevisionRecord(item, null) });
      }

      let pendingWrites = plannedWrites.length * 2;
      const onWriteDone = () => {
        pendingWrites -= 1;
        if (pendingWrites === 0) {
          setResult(plannedWrites.map(({ item }) => cloneItem(item)));
        }
      };

      for (const { item, revEntry } of plannedWrites) {
        runReq(itemsStore.put(item), onWriteDone);
        runReq(revisionsStore.put(revEntry), onWriteDone);
      }
    });
  });
}

function resolveNextParentId(existing, byId, nextTrashed, hasParentPatch, patchedParentId) {
  let nextParentId = hasParentPatch ? patchedParentId : existing.parentId;
  // When restoring an item whose original parent is still trashed (or missing),
  // restore it to the root unless the caller explicitly supplied a destination parentId.
  if (existing.trashed && !nextTrashed && !hasParentPatch && nextParentId !== null) {
    const originalParent = byId.get(nextParentId);
    if (!originalParent || originalParent.trashed) {
      nextParentId = null;
    }
  }
  if (nextParentId === null) return null;

  if (nextParentId === existing.id) {
    throw new DriveError("CYCLE_DETECTED", "A folder cannot be moved inside itself.");
  }
  const parent = byId.get(nextParentId);
  if (!parent) {
    throw new DriveError("NOT_FOUND", `Parent folder not found: ${nextParentId}`);
  }
  if (parent.record !== null) {
    throw new DriveError("INVALID_PARENT", `Parent "${parent.name}" is not a folder.`);
  }
  if (!nextTrashed && parent.trashed) {
    throw new DriveError(
      "PARENT_TRASHED",
      `Cannot place active item inside trashed folder "${parent.name}".`,
    );
  }
  let cursor = parent;
  const visited = new Set([existing.id]);
  while (cursor) {
    if (visited.has(cursor.id)) {
      throw new DriveError("CYCLE_DETECTED", "Moving folder here would create a cycle.");
    }
    visited.add(cursor.id);
    cursor = cursor.parentId !== null ? byId.get(cursor.parentId) : null;
  }
  return nextParentId;
}

function selectCascadeRestores(rootId, descendants, revByDescendantId) {
  const childrenByParent = new Map();
  for (const desc of descendants) {
    let group = childrenByParent.get(desc.parentId);
    if (!group) {
      group = [];
      childrenByParent.set(desc.parentId, group);
    }
    group.push(desc);
  }
  const toRestore = [];
  const queue = [...(childrenByParent.get(rootId) ?? [])];
  for (let i = 0; i < queue.length; i++) {
    const candidate = queue[i];
    const rev = revByDescendantId.get(candidate.id);
    if (!rev?.cascadeParentId) continue;
    toRestore.push(candidate);
    const kids = childrenByParent.get(candidate.id);
    if (kids) queue.push(...kids);
  }
  return toRestore;
}

/**
 * Update an item atomically with optimistic concurrency checking (`expectedRevision`).
 * `patch` may include any subset of `{ name, parentId, record, trashed }`.
 * @param {string} id
 * @param {number} expectedRevision
 * @param {{name?: string, parentId?: string|null, record?: Record<string, unknown>|null, trashed?: boolean}} patch
 * @returns {Promise<DriveItem>}
 */
export async function update(id, expectedRevision, patch) {
  if (typeof id !== "string" || id.length === 0) {
    throw new DriveError("VALIDATION_ERROR", "Item id must be a non-empty string.");
  }
  if (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision)) {
    throw new DriveError("VALIDATION_ERROR", "expectedRevision must be an integer.");
  }
  if (!isPlainObject(patch)) {
    throw new DriveError("VALIDATION_ERROR", "patch must be a plain object.");
  }
  for (const key of Object.keys(patch)) {
    if (!ALLOWED_PATCH_KEYS.has(key)) {
      throw new DriveError("VALIDATION_ERROR", `Unsupported patch field: ${key}`);
    }
  }

  const hasNamePatch = Object.hasOwn(patch, "name");
  const hasParentPatch = Object.hasOwn(patch, "parentId");
  const hasRecordPatch = Object.hasOwn(patch, "record");
  const hasTrashedPatch = Object.hasOwn(patch, "trashed");

  const patchedName = hasNamePatch ? validateName(patch.name) : undefined;
  const patchedParentId = hasParentPatch ? validateParentId(patch.parentId) : undefined;
  const patchedRecord = hasRecordPatch ? validateRecord(patch.record) : undefined;
  if (hasTrashedPatch && typeof patch.trashed !== "boolean") {
    throw new DriveError("VALIDATION_ERROR", "trashed must be a boolean.");
  }

  return runTransaction([ITEMS_STORE, REVISIONS_STORE], "readwrite", (tx, runReq, setResult) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const revisionsStore = tx.objectStore(REVISIONS_STORE);

    runReq(itemsStore.getAll(), (rows) => {
      const items = rows ?? [];
      const byId = new Map(items.map((item) => [item.id, item]));
      const existing = byId.get(id);

      if (!existing) {
        throw new DriveError("NOT_FOUND", `Item not found: ${id}`);
      }
      if (existing.revision !== expectedRevision) {
        throw new DriveError(
          "CONFLICT",
          `Revision conflict for "${existing.name}": expected ${expectedRevision}, got ${existing.revision}.`,
        );
      }

      if (hasRecordPatch) {
        if (existing.record === null && patchedRecord !== null) {
          throw new DriveError("VALIDATION_ERROR", "Folders cannot be given a file record.");
        }
        if (existing.record !== null && patchedRecord === null) {
          throw new DriveError("VALIDATION_ERROR", "Files cannot clear record to null.");
        }
      }

      const nextName = hasNamePatch ? patchedName : existing.name;
      const nextTrashed = hasTrashedPatch ? patch.trashed : existing.trashed;
      const nextRecord = hasRecordPatch
        ? patchedRecord
        : existing.record === null
          ? null
          : cloneJsonValue(existing.record, new Set());
      const nextParentId = resolveNextParentId(
        existing,
        byId,
        nextTrashed,
        hasParentPatch,
        patchedParentId,
      );

      const now = Math.max(Date.now(), existing.updatedAt);
      const updatedTarget = {
        id: existing.id,
        name: nextName,
        parentId: nextParentId,
        record: nextRecord,
        trashed: nextTrashed,
        revision: existing.revision + 1,
        createdAt: existing.createdAt,
        updatedAt: now,
      };

      const finishUpdates = (cascadeItems, cascadeParentForItem, targetCascadeParentId = null) => {
        const allUpdated = [
          { item: updatedTarget, cascadeParentId: targetCascadeParentId },
          ...cascadeItems.map((child) => ({
            item: {
              id: child.id,
              name: child.name,
              parentId: child.parentId,
              record: child.record === null ? null : cloneJsonValue(child.record, new Set()),
              trashed: nextTrashed,
              revision: child.revision + 1,
              createdAt: child.createdAt,
              updatedAt: Math.max(now, child.updatedAt),
            },
            cascadeParentId: cascadeParentForItem,
          })),
        ];

        const updatedById = new Map(allUpdated.map((entry) => [entry.item.id, entry.item]));
        const mergedItems = items.map((item) => updatedById.get(item.id) ?? item);

        for (const { item } of allUpdated) {
          assertNoActiveDuplicate(mergedItems, item, new Set([item.id]));
        }

        let pendingWrites = allUpdated.length * 2;
        const onWriteDone = () => {
          pendingWrites -= 1;
          if (pendingWrites === 0) setResult(cloneItem(updatedTarget));
        };

        for (const { item, cascadeParentId } of allUpdated) {
          runReq(itemsStore.put(item), onWriteDone);
          if (item.revision > MAX_REVISIONS_PER_ITEM) {
            runReq(revisionsStore.put(toRevisionRecord(item, cascadeParentId)), () => {
              pruneItemRevisions(revisionsStore, runReq, item.id, item.revision, onWriteDone);
            });
          } else {
            runReq(revisionsStore.put(toRevisionRecord(item, cascadeParentId)), onWriteDone);
          }
        }
      };

      // Folder trash cascades to currently active descendants.
      if (existing.record === null && !existing.trashed && nextTrashed) {
        const activeDescendants = collectDescendants(items, id).filter((d) => !d.trashed);
        finishUpdates(activeDescendants, id, null);
        return;
      }

      // Folder restore cascades only to descendants that were cascade-trashed (not individually trashed earlier).
      if (existing.record === null && existing.trashed && !nextTrashed) {
        const descendants = collectDescendants(items, id).filter((d) => d.trashed);
        if (descendants.length === 0) {
          finishUpdates([], null, null);
          return;
        }
        const revByDescendantId = new Map();
        let remaining = descendants.length;
        for (const desc of descendants) {
          runReq(revisionsStore.get(`${desc.id}:${desc.revision}`), (rev) => {
            revByDescendantId.set(desc.id, rev ?? null);
            remaining -= 1;
            if (remaining === 0) {
              finishUpdates(selectCascadeRestores(id, descendants, revByDescendantId), null, null);
            }
          });
        }
        return;
      }

      // Editing a trashed item while keeping it trashed preserves cascade origin unless moved.
      if (existing.trashed && nextTrashed && nextParentId === existing.parentId) {
        runReq(revisionsStore.get(`${existing.id}:${existing.revision}`), (prevRev) => {
          finishUpdates([], null, prevRev?.cascadeParentId ?? null);
        });
        return;
      }

      finishUpdates([], null, null);
    });
  });
}

/**
 * Retrieve the chronological revision history for an item (oldest revision first).
 * @param {string} id
 * @returns {Promise<DriveRevision[]>}
 */
export async function history(id) {
  if (typeof id !== "string" || id.length === 0) return [];
  return runTransaction([REVISIONS_STORE], "readonly", (tx, runReq, setResult) => {
    const store = tx.objectStore(REVISIONS_STORE);
    const req = hasName(store.indexNames, "itemId")
      ? store.index("itemId").getAll(id)
      : store.getAll();
    runReq(req, (rows) => {
      const entries = [];
      for (const entry of rows ?? []) {
        if (!entry || typeof entry !== "object" || entry.itemId !== id) continue;
        try {
          entries.push(toPublicRevision(entry));
        } catch {
          // Skip corrupted revision entry rather than aborting history read.
        }
      }
      entries.sort((a, b) => a.revision - b.revision);
      setResult(entries);
    });
  });
}

/**
 * Restore an item to a previous revision snapshot by writing a new monotonic revision.
 * @param {string} id
 * @param {number} expectedRevision
 * @param {number} targetRevision
 * @param {{restoreName?: boolean, restoreParent?: boolean}} [options]
 * @returns {Promise<DriveItem>}
 */
export async function restoreRevision(
  id,
  expectedRevision,
  targetRevision,
  options = {},
) {
  if (typeof id !== "string" || id.length === 0) {
    throw new DriveError("VALIDATION_ERROR", "Item id must be a non-empty string.");
  }
  if (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision)) {
    throw new DriveError("VALIDATION_ERROR", "expectedRevision must be an integer.");
  }
  if (
    typeof targetRevision !== "number" ||
    !Number.isInteger(targetRevision) ||
    targetRevision < 1
  ) {
    throw new DriveError("VALIDATION_ERROR", "targetRevision must be a positive integer.");
  }
  if (options !== undefined && !isPlainObject(options)) {
    throw new DriveError("VALIDATION_ERROR", "restoreRevision() options must be a plain object.");
  }
  const { restoreName = true, restoreParent = false } = options ?? {};
  if (typeof restoreName !== "boolean" || typeof restoreParent !== "boolean") {
    throw new DriveError("VALIDATION_ERROR", "restoreName and restoreParent must be booleans.");
  }

  return runTransaction([ITEMS_STORE, REVISIONS_STORE], "readwrite", (tx, runReq, setResult) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const revisionsStore = tx.objectStore(REVISIONS_STORE);

    let items = null;
    let targetRev = null;
    let readsRemaining = 2;

    const onReadsDone = () => {
      readsRemaining -= 1;
      if (readsRemaining !== 0) return;

      const byId = new Map();
      for (const row of items) {
        if (isValidStoredItemShape(row)) byId.set(row.id, row);
      }

      const existing = byId.get(id);
      if (!existing) {
        throw new DriveError("NOT_FOUND", `Item not found: ${id}`);
      }
      if (existing.revision !== expectedRevision) {
        throw new DriveError(
          "CONFLICT",
          `Revision conflict for "${existing.name}": expected ${expectedRevision}, got ${existing.revision}.`,
        );
      }
      if (existing.trashed) {
        throw new DriveError(
          "VALIDATION_ERROR",
          `Cannot restore a revision of trashed item "${existing.name}". Restore it from Trash first.`,
        );
      }

      if (
        !targetRev ||
        !isValidStoredRevisionShape(targetRev) ||
        targetRev.itemId !== id ||
        targetRev.revision !== targetRevision
      ) {
        throw new DriveError("NOT_FOUND", `Revision ${targetRevision} not found for item: ${id}`);
      }

      if ((existing.record === null) !== (targetRev.record === null)) {
        throw new DriveError(
          "VALIDATION_ERROR",
          "Target revision kind does not match the current item kind.",
        );
      }

      const nextRecord = validateRecord(targetRev.record);
      const nextName = restoreName ? validateName(targetRev.name) : existing.name;

      let nextParentId = existing.parentId;
      if (restoreParent) {
        if (targetRev.parentId === null) {
          nextParentId = null;
        } else {
          const candidateParent = byId.get(targetRev.parentId);
          const validParent =
            candidateParent &&
            candidateParent.record === null &&
            !candidateParent.trashed &&
            !wouldCreateCycle(existing.id, candidateParent, byId);
          nextParentId = validParent ? targetRev.parentId : null;
        }
      }

      const nextRevision = existing.revision + 1;
      const now = Math.max(Date.now(), existing.updatedAt);
      const updated = {
        id: existing.id,
        name: nextName,
        parentId: nextParentId,
        record: nextRecord,
        trashed: false,
        revision: nextRevision,
        createdAt: existing.createdAt,
        updatedAt: now,
      };

      assertNoActiveDuplicate(items, updated, new Set([existing.id]));

      let pendingWrites = 2;
      const onWriteDone = () => {
        pendingWrites -= 1;
        if (pendingWrites === 0) setResult(cloneItem(updated));
      };

      runReq(itemsStore.put(updated), onWriteDone);
      if (updated.revision > MAX_REVISIONS_PER_ITEM) {
        runReq(revisionsStore.put(toRevisionRecord(updated, null)), () => {
          pruneItemRevisions(revisionsStore, runReq, updated.id, updated.revision, onWriteDone);
        });
      } else {
        runReq(revisionsStore.put(toRevisionRecord(updated, null)), onWriteDone);
      }
    };

    runReq(itemsStore.getAll(), (rows) => {
      items = rows ?? [];
      onReadsDone();
    });
    runReq(revisionsStore.get(`${id}:${targetRevision}`), (row) => {
      targetRev = row ?? null;
      onReadsDone();
    });
  });
}

/**
 * Restore a file's revision snapshot as a brand-new item at revision 1.
 * @param {string} id
 * @param {number} targetRevision
 * @param {{name?: string, parentId?: string|null}} [options]
 * @returns {Promise<DriveItem>}
 */
export async function restoreRevisionAsCopy(id, targetRevision, options = {}) {
  if (typeof id !== "string" || id.length === 0) {
    throw new DriveError("VALIDATION_ERROR", "Item id must be a non-empty string.");
  }
  if (
    typeof targetRevision !== "number" ||
    !Number.isInteger(targetRevision) ||
    targetRevision < 1
  ) {
    throw new DriveError("VALIDATION_ERROR", "targetRevision must be a positive integer.");
  }
  if (options !== undefined && !isPlainObject(options)) {
    throw new DriveError(
      "VALIDATION_ERROR",
      "restoreRevisionAsCopy() options must be a plain object.",
    );
  }
  const hasExplicitName = options !== undefined && Object.hasOwn(options, "name") && options.name !== undefined;
  const hasExplicitParent =
    options !== undefined && Object.hasOwn(options, "parentId") && options.parentId !== undefined;
  const explicitName = hasExplicitName ? validateName(options.name) : undefined;
  const explicitParentId = hasExplicitParent ? validateParentId(options.parentId) : undefined;

  return runTransaction([ITEMS_STORE, REVISIONS_STORE], "readwrite", (tx, runReq, setResult) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const revisionsStore = tx.objectStore(REVISIONS_STORE);

    let items = null;
    let targetRev = null;
    let readsRemaining = 2;

    const onReadsDone = () => {
      readsRemaining -= 1;
      if (readsRemaining !== 0) return;

      if (
        !targetRev ||
        !isValidStoredRevisionShape(targetRev) ||
        targetRev.itemId !== id ||
        targetRev.revision !== targetRevision
      ) {
        throw new DriveError("NOT_FOUND", `Revision ${targetRevision} not found for item: ${id}`);
      }
      if (targetRev.record === null) {
        throw new DriveError(
          "VALIDATION_ERROR",
          "Folder snapshots cannot be restored as a file copy.",
        );
      }

      const cleanRecord = validateRecord(targetRev.record);
      const byId = new Map();
      for (const row of items) {
        if (isValidStoredItemShape(row)) byId.set(row.id, row);
      }

      let resolvedParentId = null;
      if (hasExplicitParent) {
        resolvedParentId = explicitParentId;
      } else {
        const current = byId.get(id);
        if (current && !current.trashed && current.parentId !== null) {
          const parent = byId.get(current.parentId);
          resolvedParentId = parent && parent.record === null && !parent.trashed ? current.parentId : null;
        }
      }

      const resolvedName = hasExplicitName
        ? explicitName
        : generateRevisionCopyName(
            validateName(targetRev.name),
            targetRevision,
            resolvedParentId,
            items,
          );

      const created = prepareCreateItem(
        items,
        byId,
        { name: resolvedName, parentId: resolvedParentId, record: cleanRecord },
        Date.now(),
      );

      let pendingWrites = 2;
      const onWriteDone = () => {
        pendingWrites -= 1;
        if (pendingWrites === 0) setResult(cloneItem(created));
      };

      runReq(itemsStore.put(created), onWriteDone);
      runReq(revisionsStore.put(toRevisionRecord(created, null)), onWriteDone);
    };

    runReq(itemsStore.getAll(), (rows) => {
      items = rows ?? [];
      onReadsDone();
    });
    runReq(revisionsStore.get(`${id}:${targetRevision}`), (row) => {
      targetRev = row ?? null;
      onReadsDone();
    });
  });
}

/**
 * Inspect Drive storage health across items and revisions without mutating storage.
 * @returns {Promise<{activeCount: number, trashedCount: number, folderCount: number, fileCount: number, revisionCount: number, corruptItemCount: number, corruptRevisionCount: number, orphanedRevisionCount: number, approxBytes: number, latestUpdatedAt: number|null}>}
 */
export async function inspectHealth() {
  return runTransaction([ITEMS_STORE, REVISIONS_STORE], "readonly", (tx, runReq, setResult) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const revisionsStore = tx.objectStore(REVISIONS_STORE);

    let itemRows = null;
    let revisionRows = null;
    let readsRemaining = 2;

    const onReadsDone = () => {
      readsRemaining -= 1;
      if (readsRemaining !== 0) return;

      let activeCount = 0;
      let trashedCount = 0;
      let folderCount = 0;
      let fileCount = 0;
      let corruptItemCount = 0;
      let approxBytes = 0;
      let latestUpdatedAt = null;
      const validItemIds = new Set();

      for (const row of itemRows) {
        approxBytes += estimateRowBytes(row);
        const cloned = safeCloneItem(row);
        if (!cloned) {
          corruptItemCount += 1;
          continue;
        }
        validItemIds.add(cloned.id);
        if (cloned.trashed) {
          trashedCount += 1;
        } else {
          activeCount += 1;
          if (cloned.record === null) folderCount += 1;
          else fileCount += 1;
        }
        if (latestUpdatedAt === null || cloned.updatedAt > latestUpdatedAt) {
          latestUpdatedAt = cloned.updatedAt;
        }
      }

      let revisionCount = 0;
      let corruptRevisionCount = 0;
      let orphanedRevisionCount = 0;

      for (const row of revisionRows) {
        approxBytes += estimateRowBytes(row);
        const cloned = safeCloneRevision(row);
        if (!cloned) {
          corruptRevisionCount += 1;
          continue;
        }
        revisionCount += 1;
        if (!validItemIds.has(cloned.itemId)) {
          orphanedRevisionCount += 1;
        }
      }

      setResult({
        activeCount,
        trashedCount,
        folderCount,
        fileCount,
        revisionCount,
        corruptItemCount,
        corruptRevisionCount,
        orphanedRevisionCount,
        approxBytes,
        latestUpdatedAt,
      });
    };

    runReq(itemsStore.getAll(), (rows) => {
      itemRows = rows ?? [];
      onReadsDone();
    });
    runReq(revisionsStore.getAll(), (rows) => {
      revisionRows = rows ?? [];
      onReadsDone();
    });
  });
}

/**
 * Permanently delete trashed items and all of their revisions in a single atomic transaction.
 * Fails closed with VALIDATION_ERROR if `ids` includes any active (non-trashed) item.
 * @param {string[]|null} [ids]
 * @returns {Promise<{purgedItemCount: number, purgedRevisionCount: number, purgedIds: string[]}>}
 */
export async function purgeTrashed(ids = null) {
  let targetIds = null;
  if (ids !== null) {
    if (!Array.isArray(ids)) {
      throw new DriveError("VALIDATION_ERROR", "purgeTrashed() ids must be null or an array of IDs.");
    }
    const seen = new Set();
    targetIds = [];
    for (const id of ids) {
      if (typeof id !== "string" || id.length === 0) {
        throw new DriveError("VALIDATION_ERROR", "purgeTrashed() ids must contain non-empty strings.");
      }
      if (!seen.has(id)) {
        seen.add(id);
        targetIds.push(id);
      }
    }
  }

  return runTransaction([ITEMS_STORE, REVISIONS_STORE], "readwrite", (tx, runReq, setResult) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const revisionsStore = tx.objectStore(REVISIONS_STORE);

    let itemRows = null;
    let revisionRows = null;
    let readsRemaining = 2;

    const onReadsDone = () => {
      readsRemaining -= 1;
      if (readsRemaining !== 0) return;

      const rawById = new Map();
      const validById = new Map();
      for (const row of itemRows) {
        if (row && typeof row === "object" && typeof row.id === "string" && row.id.length > 0) {
          rawById.set(row.id, row);
        }
        const cloned = safeCloneItem(row);
        if (cloned) validById.set(cloned.id, cloned);
      }

      const toPurge = [];
      if (targetIds === null) {
        for (const item of validById.values()) {
          if (item.trashed) toPurge.push(item);
        }
      } else {
        for (const id of targetIds) {
          const raw = rawById.get(id);
          if (raw && !raw.trashed) {
            throw new DriveError(
              "VALIDATION_ERROR",
              `Cannot permanently delete active item "${typeof raw.name === "string" ? raw.name : id}". Move it to Trash first.`,
            );
          }
          const valid = validById.get(id);
          if (valid && valid.trashed) {
            toPurge.push(valid);
          }
        }
      }

      const purgedIds = toPurge.map((item) => item.id);
      const purgedIdSet = new Set(purgedIds);
      const revKeysToDelete = [];
      for (const row of revisionRows) {
        if (
          row &&
          typeof row === "object" &&
          purgedIdSet.has(row.itemId) &&
          typeof row.key === "string" &&
          row.key.length > 0
        ) {
          revKeysToDelete.push(row.key);
        }
      }

      const totalDeletes = purgedIds.length + revKeysToDelete.length;
      const summary = {
        purgedItemCount: purgedIds.length,
        purgedRevisionCount: revKeysToDelete.length,
        purgedIds,
      };
      if (totalDeletes === 0) {
        setResult(summary);
        return;
      }

      let remaining = totalDeletes;
      const onDeleteDone = () => {
        remaining -= 1;
        if (remaining === 0) setResult(summary);
      };

      for (const id of purgedIds) {
        runReq(itemsStore.delete(id), onDeleteDone);
      }
      for (const key of revKeysToDelete) {
        runReq(revisionsStore.delete(key), onDeleteDone);
      }
    };

    runReq(itemsStore.getAll(), (rows) => {
      itemRows = rows ?? [];
      onReadsDone();
    });
    runReq(revisionsStore.getAll(), (rows) => {
      revisionRows = rows ?? [];
      onReadsDone();
    });
  });
}

/**
 * Atomically delete corrupt item rows, corrupt revision rows, and orphaned revisions
 * (revisions whose itemId does not belong to any valid stored item).
 * @returns {Promise<{removedCorruptItems: number, removedCorruptRevisions: number, removedOrphanedRevisions: number}>}
 */
export async function purgeCorruptRows() {
  return runTransaction([ITEMS_STORE, REVISIONS_STORE], "readwrite", (tx, runReq, setResult) => {
    const itemsStore = tx.objectStore(ITEMS_STORE);
    const revisionsStore = tx.objectStore(REVISIONS_STORE);

    let itemRows = null;
    let revisionRows = null;
    let readsRemaining = 2;

    const onReadsDone = () => {
      readsRemaining -= 1;
      if (readsRemaining !== 0) return;

      const validItemIds = new Set();
      const corruptItemKeys = [];
      for (const row of itemRows) {
        const cloned = safeCloneItem(row);
        if (cloned) {
          validItemIds.add(cloned.id);
        } else if (row && typeof row === "object" && row.id !== undefined && row.id !== null) {
          corruptItemKeys.push(row.id);
        }
      }

      const corruptRevisionKeys = [];
      const orphanedRevisionKeys = [];
      for (const row of revisionRows) {
        const cloned = safeCloneRevision(row);
        if (!cloned) {
          if (row && typeof row === "object" && row.key !== undefined && row.key !== null) {
            corruptRevisionKeys.push(row.key);
          }
        } else if (!validItemIds.has(cloned.itemId)) {
          orphanedRevisionKeys.push(row.key);
        }
      }

      const summary = {
        removedCorruptItems: corruptItemKeys.length,
        removedCorruptRevisions: corruptRevisionKeys.length,
        removedOrphanedRevisions: orphanedRevisionKeys.length,
      };
      const totalDeletes =
        corruptItemKeys.length + corruptRevisionKeys.length + orphanedRevisionKeys.length;
      if (totalDeletes === 0) {
        setResult(summary);
        return;
      }

      let remaining = totalDeletes;
      const onDeleteDone = () => {
        remaining -= 1;
        if (remaining === 0) setResult(summary);
      };

      for (const id of corruptItemKeys) {
        runReq(itemsStore.delete(id), onDeleteDone);
      }
      for (const key of corruptRevisionKeys) {
        runReq(revisionsStore.delete(key), onDeleteDone);
      }
      for (const key of orphanedRevisionKeys) {
        runReq(revisionsStore.delete(key), onDeleteDone);
      }
    };

    runReq(itemsStore.getAll(), (rows) => {
      itemRows = rows ?? [];
      onReadsDone();
    });
    runReq(revisionsStore.getAll(), (rows) => {
      revisionRows = rows ?? [];
      onReadsDone();
    });
  });
}

function defaultSyncMeta(serverKey) {
  return {
    serverKey,
    items: {},
    pendingMutations: {},
    updatedAt: 0,
  };
}

function cloneSyncMeta(meta, serverKey) {
  if (!meta || typeof meta !== "object") return defaultSyncMeta(serverKey);
  const items = {};
  if (meta.items && typeof meta.items === "object" && !Array.isArray(meta.items)) {
    for (const [id, entry] of Object.entries(meta.items)) {
      if (id === "__proto__" || id === "constructor" || id === "prototype") continue;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      items[id] = {
        lastSyncedServerRevision: Number(entry.lastSyncedServerRevision) || 0,
        lastSyncedLocalRevision: Number(entry.lastSyncedLocalRevision) || 0,
      };
    }
  }
  const pendingMutations = {};
  if (
    meta.pendingMutations &&
    typeof meta.pendingMutations === "object" &&
    !Array.isArray(meta.pendingMutations)
  ) {
    for (const [id, entry] of Object.entries(meta.pendingMutations)) {
      if (id === "__proto__" || id === "constructor" || id === "prototype") continue;
      if (!entry || typeof entry !== "object" || Array.isArray(entry) || !entry.item) continue;
      const clonedItem = safeCloneItem(entry.item);
      if (!clonedItem) continue;
      pendingMutations[id] = {
        itemId: String(entry.itemId ?? id),
        mutationId: String(entry.mutationId ?? ""),
        expectedRevision: Number(entry.expectedRevision) || 0,
        localRevision: Number(entry.localRevision) || 0,
        item: clonedItem,
      };
    }
  }
  return {
    serverKey: typeof meta.serverKey === "string" ? meta.serverKey : serverKey,
    items,
    pendingMutations,
    updatedAt: Number(meta.updatedAt) || 0,
  };
}

function generateConflictName(baseName, parentId, items, excludedIds) {
  const taken = new Set();
  for (const item of items) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || typeof item.name !== "string") {
      continue;
    }
    if (excludedIds.has(item.id) || item.trashed) continue;
    if (item.parentId === parentId) taken.add(normalizeName(item.name));
  }
  const dotIdx = baseName.lastIndexOf(".");
  const hasExt = dotIdx > 0 && dotIdx < baseName.length - 1;
  const stem = hasExt ? baseName.slice(0, dotIdx) : baseName;
  const ext = hasExt ? baseName.slice(dotIdx) : "";

  const first = `${stem} (conflict)${ext}`;
  if (!taken.has(normalizeName(first))) return first;
  for (let i = 2; i < 10000; i++) {
    const candidate = `${stem} (conflict ${i})${ext}`;
    if (!taken.has(normalizeName(candidate))) return candidate;
  }
  return `${stem} (conflict ${Date.now()})${ext}`;
}

function resolveRemoteParentId(rawParentId, itemId, trashed, byId) {
  if (rawParentId === null) return null;
  if (rawParentId === itemId) {
    throw new DriveError("CYCLE_DETECTED", "Item cannot be its own parent.");
  }
  const parent = byId.get(rawParentId);
  if (!parent || parent.record !== null) return null;
  if (!trashed && parent.trashed) return null;

  let cursor = parent;
  const visited = new Set([itemId]);
  while (cursor) {
    if (visited.has(cursor.id)) {
      throw new DriveError("CYCLE_DETECTED", "Remote folder hierarchy contains a cycle.");
    }
    visited.add(cursor.id);
    cursor = cursor.parentId !== null ? byId.get(cursor.parentId) : null;
  }
  return rawParentId;
}

/**
 * Read durable sync metadata for a specific normalized server key.
 * @param {string} serverKey
 * @returns {Promise<{serverKey: string, items: Record<string, {lastSyncedServerRevision: number, lastSyncedLocalRevision: number}>, pendingMutations: Record<string, object>, updatedAt: number}>}
 */
export async function getSyncMeta(serverKey) {
  if (typeof serverKey !== "string" || serverKey.length === 0) {
    throw new DriveError("VALIDATION_ERROR", "serverKey must be a non-empty string.");
  }
  return runTransaction([SYNC_META_STORE], "readonly", (tx, runReq, setResult) => {
    const store = tx.objectStore(SYNC_META_STORE);
    runReq(store.get(serverKey), (row) => {
      setResult(cloneSyncMeta(row, serverKey));
    });
  });
}

/**
 * Persist durable sync metadata for a specific normalized server key.
 * @param {string} serverKey
 * @param {object} meta
 * @returns {Promise<object>}
 */
export async function putSyncMeta(serverKey, meta) {
  if (typeof serverKey !== "string" || serverKey.length === 0) {
    throw new DriveError("VALIDATION_ERROR", "serverKey must be a non-empty string.");
  }
  const clean = cloneSyncMeta(meta, serverKey);
  clean.updatedAt = Date.now();
  return runTransaction([SYNC_META_STORE], "readwrite", (tx, runReq, setResult) => {
    const store = tx.objectStore(SYNC_META_STORE);
    runReq(store.put(clean), () => {
      setResult(cloneSyncMeta(clean, serverKey));
    });
  });
}

/**
 * Atomically apply a validated remote Drive item (and optional local conflict copy)
 * while updating per-server sync metadata in the same IndexedDB transaction.
 * @param {{serverKey: string, remoteItem: DriveItem, serverRevision: number, conflictCopy?: DriveItem|null}} params
 * @returns {Promise<{item: DriveItem, conflictItem: DriveItem|null, meta: object}>}
 */
export async function applySyncedUpdate({ serverKey, remoteItem, serverRevision, conflictCopy = null }) {
  if (typeof serverKey !== "string" || serverKey.length === 0) {
    throw new DriveError("VALIDATION_ERROR", "serverKey must be a non-empty string.");
  }
  const cleanName = validateName(remoteItem.name);
  const cleanParentId = validateParentId(remoteItem.parentId);
  const cleanRecord = validateRecord(remoteItem.record);
  const cleanTrashed = Boolean(remoteItem.trashed);

  return runTransaction(
    [ITEMS_STORE, REVISIONS_STORE, SYNC_META_STORE],
    "readwrite",
    (tx, runReq, setResult) => {
      const itemsStore = tx.objectStore(ITEMS_STORE);
      const revisionsStore = tx.objectStore(REVISIONS_STORE);
      const metaStore = tx.objectStore(SYNC_META_STORE);

      let items = null;
      let rawMeta = null;
      let readsRemaining = 2;

      const onReadsDone = () => {
        readsRemaining -= 1;
        if (readsRemaining !== 0) return;

        const validItems = items.filter((item) => isValidStoredItemShape(item));
        const byId = new Map(validItems.map((item) => [item.id, item]));
        const existing = byId.get(remoteItem.id) ?? null;

        if (existing) {
          if (existing.record === null && cleanRecord !== null) {
            throw new DriveError("VALIDATION_ERROR", "Folders cannot be given a file record.");
          }
          if (existing.record !== null && cleanRecord === null) {
            throw new DriveError("VALIDATION_ERROR", "Files cannot clear record to null.");
          }
        }

        const nextParentId = resolveRemoteParentId(cleanParentId, remoteItem.id, cleanTrashed, byId);
        const now = Math.max(Date.now(), existing?.updatedAt ?? 0, remoteItem.updatedAt || 0);

        const writes = [];
        let createdConflict = null;
        let workingItems = validItems.slice();

        if (conflictCopy) {
          let conflictId = generateId();
          while (byId.has(conflictId)) conflictId = generateId();
          const conflictTrashed = Boolean(conflictCopy.trashed);
          const conflictParentId = resolveRemoteParentId(
            conflictCopy.parentId,
            conflictId,
            conflictTrashed,
            byId,
          );
          const conflictName = conflictTrashed
            ? validateName(conflictCopy.name)
            : generateConflictName(
                validateName(conflictCopy.name),
                conflictParentId,
                workingItems,
                new Set([remoteItem.id]),
              );
          createdConflict = {
            id: conflictId,
            name: conflictName,
            parentId: conflictParentId,
            record: conflictCopy.record === null ? null : cloneJsonValue(conflictCopy.record, new Set()),
            trashed: conflictTrashed,
            revision: 1,
            createdAt: conflictCopy.createdAt || now,
            updatedAt: now,
          };
          workingItems.push(createdConflict);
          byId.set(conflictId, createdConflict);
          writes.push({ item: createdConflict, cascadeParentId: null });
        }

        // If an active remote item collides in name with a different active local item in the same folder,
        // rename the local colliding item to a conflict name so neither side is lost.
        let renamedCount = 0;
        if (!cleanTrashed) {
          const targetNorm = normalizeName(cleanName);
          for (let i = 0; i < workingItems.length; i++) {
            const other = workingItems[i];
            if (other.id === remoteItem.id || other.trashed) continue;
            if (other.parentId === nextParentId && normalizeName(other.name) === targetNorm) {
              const renamed = {
                ...other,
                name: generateConflictName(other.name, other.parentId, workingItems, new Set([other.id])),
                record: other.record === null ? null : cloneJsonValue(other.record, new Set()),
                revision: other.revision + 1,
                updatedAt: Math.max(now, other.updatedAt),
              };
              workingItems[i] = renamed;
              byId.set(renamed.id, renamed);
              writes.push({ item: renamed, cascadeParentId: null });
              renamedCount += 1;
            }
          }
        }

        const appliedTarget = existing
          ? {
              id: existing.id,
              name: cleanName,
              parentId: nextParentId,
              record: cleanRecord,
              trashed: cleanTrashed,
              revision: existing.revision + 1,
              createdAt: existing.createdAt,
              updatedAt: now,
            }
          : {
              id: remoteItem.id,
              name: cleanName,
              parentId: nextParentId,
              record: cleanRecord,
              trashed: cleanTrashed,
              revision: 1,
              createdAt: Number.isFinite(remoteItem.createdAt) ? remoteItem.createdAt : now,
              updatedAt: now,
            };

        writes.push({ item: appliedTarget, cascadeParentId: null });

        // Cascade trash when a folder transitions from active to trashed.
        if (existing && existing.record === null && !existing.trashed && cleanTrashed) {
          const activeDescendants = collectDescendants(workingItems, existing.id).filter(
            (d) => !d.trashed,
          );
          for (const desc of activeDescendants) {
            writes.push({
              item: {
                id: desc.id,
                name: desc.name,
                parentId: desc.parentId,
                record: desc.record === null ? null : cloneJsonValue(desc.record, new Set()),
                trashed: true,
                revision: desc.revision + 1,
                createdAt: desc.createdAt,
                updatedAt: Math.max(now, desc.updatedAt),
              },
              cascadeParentId: existing.id,
            });
          }
        }

        const nextMeta = cloneSyncMeta(rawMeta, serverKey);
        nextMeta.items[appliedTarget.id] = {
          lastSyncedServerRevision: serverRevision,
          lastSyncedLocalRevision: appliedTarget.revision,
        };
        delete nextMeta.pendingMutations[appliedTarget.id];
        nextMeta.updatedAt = now;

        let pendingWrites = writes.length * 2 + 1;
        const onWriteDone = () => {
          pendingWrites -= 1;
          if (pendingWrites === 0) {
            setResult({
              item: cloneItem(appliedTarget),
              conflictItem: createdConflict ? cloneItem(createdConflict) : null,
              renamedCount,
              affectedItems: writes.map(({ item }) => cloneItem(item)),
              meta: cloneSyncMeta(nextMeta, serverKey),
            });
          }
        };

        for (const { item, cascadeParentId } of writes) {
          runReq(itemsStore.put(item), onWriteDone);
          if (item.revision > MAX_REVISIONS_PER_ITEM) {
            runReq(revisionsStore.put(toRevisionRecord(item, cascadeParentId)), () => {
              pruneItemRevisions(revisionsStore, runReq, item.id, item.revision, onWriteDone);
            });
          } else {
            runReq(revisionsStore.put(toRevisionRecord(item, cascadeParentId)), onWriteDone);
          }
        }
        runReq(metaStore.put(nextMeta), onWriteDone);
      };

      runReq(itemsStore.getAll(), (rows) => {
        items = rows ?? [];
        onReadsDone();
      });
      runReq(metaStore.get(serverKey), (row) => {
        rawMeta = row ?? null;
        onReadsDone();
      });
    },
  );
}
