// Versioned, atomic local Drive storage backed by IndexedDB.
// No DOM, no external dependencies: works in browsers and in Node tests with an indexedDB global.

export const DRIVE_DB_NAME = "christopia-drive";
export const DRIVE_DB_VERSION = 1;

const ITEMS_STORE = "items";
const REVISIONS_STORE = "revisions";
const ALLOWED_PATCH_KEYS = new Set(["name", "parentId", "record", "trashed"]);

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

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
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
    if (item.parentId === null) continue;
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
      const items = (rows ?? [])
        .map(cloneItem)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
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
      setResult(row ? cloneItem(row) : null);
    });
  });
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

      if (cleanParentId !== null) {
        const parent = byId.get(cleanParentId);
        if (!parent) {
          throw new DriveError("NOT_FOUND", `Parent folder not found: ${cleanParentId}`);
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

      const now = Date.now();
      let id = generateId();
      while (byId.has(id)) id = generateId();

      const item = {
        id,
        name: cleanName,
        parentId: cleanParentId,
        record: cleanRecord,
        trashed: false,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      };

      assertNoActiveDuplicate(items, item, new Set());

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
          runReq(revisionsStore.put(toRevisionRecord(item, cascadeParentId)), onWriteDone);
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
      const entries = (rows ?? [])
        .filter((entry) => entry.itemId === id)
        .sort((a, b) => a.revision - b.revision)
        .map(toPublicRevision);
      setResult(entries);
    });
  });
}
