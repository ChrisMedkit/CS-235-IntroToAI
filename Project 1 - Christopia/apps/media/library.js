// Local IndexedDB photo album / travel map / museum library with EXIF/GPS-stripping
// canvas re-encoding and explicit opt-in friend-only sharing via Online endpoints.
// Never auto-uploads local photos and never persists or caches remote shared images.

import { reencodePhotoViaCanvas, sanitizeImageSrc } from "../social/online-sharing.js";
import { isPlainObject } from "../../shared/utilities/guards.js";

export { sanitizeImageSrc };

export const MEDIA_DB_NAME = "christopia-media";
export const MEDIA_DB_VERSION = 1;
export const PHOTOS_STORE = "photos";
export const MAX_PHOTO_DATA_URL_CHARS = 200_000;

const JPEG_DATA_URL_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const ALLOWED_PATCH_KEYS = new Set(["title", "album", "place", "x", "y", "featured"]);
const LIMITS = {
  title: 200,
  album: 100,
  place: 200,
  mutationId: 128,
};

export class MediaError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {ErrorOptions} [options]
   */
  constructor(code, message, options) {
    super(message, options);
    this.name = "MediaError";
    this.code = code;
  }
}

let cachedDb = null;
let cachedIdbFactory = null;
let openPromise = null;
let openIdbFactory = null;

function resetCachedDb(target) {
  if (!target || cachedDb === target) {
    cachedDb = null;
    cachedIdbFactory = null;
  }
}

function isQuotaError(err) {
  if (!err) return false;
  return (
    err.name === "QuotaExceededError" ||
    err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    err.code === 22 ||
    err.code === 1014 ||
    /quota/i.test(String(err.message || ""))
  );
}

function toStoreError(defaultCode, defaultMessage, err) {
  if (err instanceof MediaError) return err;
  if (isQuotaError(err)) {
    return new MediaError(
      "STORAGE_QUOTA",
      err?.message || "Browser storage quota exceeded for media library.",
      { cause: err },
    );
  }
  return new MediaError(defaultCode, err?.message || defaultMessage, { cause: err });
}

function generateId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `photo-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function validateNonEmptyString(value, label, maxLen = 256) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new MediaError("INVALID_ARGUMENT", `${label} must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new MediaError("FIELD_TOO_LARGE", `${label} exceeds maximum length of ${maxLen}.`);
  }
  return trimmed;
}

function validateOptionalText(value, label, maxLen) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new MediaError("INVALID_FIELD", `${label} must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new MediaError("FIELD_TOO_LARGE", `${label} exceeds maximum length of ${maxLen}.`);
  }
  return trimmed;
}

function validateNormalizedCoord(value, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new MediaError(
      "INVALID_COORD",
      `${label} must be null or a finite number between 0 and 1.`,
    );
  }
  return value;
}

function validateFeatured(value) {
  if (value === undefined || value === null) return false;
  if (typeof value !== "boolean") {
    throw new MediaError("INVALID_FIELD", "featured must be a boolean.");
  }
  return value;
}

export function validateJpegDataUrl(src) {
  if (
    typeof src !== "string" ||
    src.length > MAX_PHOTO_DATA_URL_CHARS ||
    !JPEG_DATA_URL_RE.test(src)
  ) {
    throw new MediaError(
      "INVALID_IMAGE",
      `Photo src must be a JPEG data URL of at most ${MAX_PHOTO_DATA_URL_CHARS} characters.`,
    );
  }
  return src;
}

function clonePhotoItem(item) {
  return {
    id: item.id,
    title: item.title,
    album: item.album,
    place: item.place,
    x: item.x,
    y: item.y,
    featured: item.featured,
    src: item.src,
  };
}

function normalizeStoredPhoto(raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== "string" || raw.id.trim().length === 0) return null;
  try {
    return {
      id: raw.id,
      title: validateOptionalText(raw.title, "title", LIMITS.title),
      album: validateOptionalText(raw.album, "album", LIMITS.album),
      place: validateOptionalText(raw.place, "place", LIMITS.place),
      x: validateNormalizedCoord(raw.x, "x"),
      y: validateNormalizedCoord(raw.y, "y"),
      featured: validateFeatured(raw.featured),
      src: validateJpegDataUrl(raw.src),
    };
  } catch {
    return null;
  }
}

function hasStoreName(list, name) {
  if (!list) return false;
  if (typeof list.contains === "function") return list.contains(name);
  return Array.from(list).includes(name);
}

function openMediaDb() {
  const idb = globalThis.indexedDB;
  if (!idb || typeof idb.open !== "function") {
    return Promise.reject(new MediaError("IDB_UNAVAILABLE", "IndexedDB is unavailable."));
  }
  if (cachedDb && !cachedDb.closed && cachedIdbFactory === idb) {
    return Promise.resolve(cachedDb);
  }
  if (openPromise && openIdbFactory === idb) {
    return openPromise;
  }
  cachedDb = null;
  cachedIdbFactory = null;
  openIdbFactory = idb;

  const pending = new Promise((resolve, reject) => {
    let settled = false;
    let req;
    try {
      req = idb.open(MEDIA_DB_NAME, MEDIA_DB_VERSION);
    } catch (err) {
      settled = true;
      reject(toStoreError("IDB_OPEN_FAILED", "Failed to open media IndexedDB.", err));
      return;
    }

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!hasStoreName(db.objectStoreNames, PHOTOS_STORE)) {
        db.createObjectStore(PHOTOS_STORE, { keyPath: "id" });
      }
    };

    req.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new MediaError("IDB_BLOCKED", "Media IndexedDB upgrade was blocked."));
    };

    req.onerror = (event) => {
      event?.stopPropagation?.();
      if (settled) return;
      settled = true;
      reject(toStoreError("IDB_OPEN_FAILED", "Failed to open media IndexedDB.", req.error));
    };

    req.onsuccess = () => {
      const db = req.result;
      if (settled) {
        try {
          db.close();
        } catch {
          // Ignore close errors on orphaned connection.
        }
        return;
      }
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // Ignore close errors during versionchange.
        }
        resetCachedDb(db);
      };
      db.onclose = () => resetCachedDb(db);
      cachedDb = db;
      cachedIdbFactory = idb;
      settled = true;
      resolve(db);
    };
  });

  openPromise = pending;
  pending.then(
    () => {
      if (openPromise === pending) {
        openPromise = null;
        openIdbFactory = null;
      }
    },
    () => {
      if (openPromise === pending) {
        openPromise = null;
        openIdbFactory = null;
      }
    },
  );
  return pending;
}

async function runStoreTx(mode, fn) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const db = await openMediaDb();
    let tx;
    try {
      tx = db.transaction(PHOTOS_STORE, mode);
    } catch (err) {
      resetCachedDb(db);
      if (attempt === 0 && err?.name === "InvalidStateError") {
        continue;
      }
      throw toStoreError("IDB_TX_FAILED", "Failed to start IndexedDB transaction.", err);
    }

    return await new Promise((resolve, reject) => {
      let result;
      let settled = false;

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      tx.onabort = () => {
        if (settled) return;
        settled = true;
        reject(toStoreError("IDB_TX_ABORTED", "IndexedDB transaction aborted.", tx.error));
      };
      tx.onerror = () => {
        if (settled) return;
        settled = true;
        reject(toStoreError("IDB_TX_ERROR", "IndexedDB transaction failed.", tx.error));
      };

      try {
        const store = tx.objectStore(PHOTOS_STORE);
        fn(
          store,
          (val) => {
            result = val;
          },
          (err) => {
            if (!settled) {
              settled = true;
              try {
                tx.abort();
              } catch {
                // Ignore abort errors.
              }
              reject(err);
            }
          },
        );
      } catch (err) {
        if (!settled) {
          settled = true;
          try {
            tx.abort();
          } catch {
            // Ignore abort errors.
          }
          reject(toStoreError("IDB_TX_ERROR", "IndexedDB transaction failed.", err));
        }
      }
    });
  }
  throw new MediaError("IDB_TX_FAILED", "Failed to start IndexedDB transaction.");
}

/**
 * Re-encode a photo file via canvas (stripping EXIF/GPS metadata) and store it
 * locally in IndexedDB. Never uploads automatically.
 * @param {File} file
 * @param {{ title?: string, album?: string, place?: string, x?: number|null, y?: number|null, featured?: boolean }} [meta]
 */
export async function addPhoto(file, meta = {}) {
  if (meta !== undefined && meta !== null && !isPlainObject(meta)) {
    throw new MediaError("INVALID_ARGUMENT", "Photo metadata must be a plain object.");
  }
  const input = meta ?? {};
  const title = validateOptionalText(input.title, "title", LIMITS.title);
  const album = validateOptionalText(input.album, "album", LIMITS.album);
  const place = validateOptionalText(input.place, "place", LIMITS.place);
  const x = validateNormalizedCoord(input.x, "x");
  const y = validateNormalizedCoord(input.y, "y");
  const featured = validateFeatured(input.featured);

  const encoded = await reencodePhotoViaCanvas(file);
  const src = validateJpegDataUrl(encoded?.dataUrl);

  const item = {
    id: generateId(),
    title,
    album,
    place,
    x,
    y,
    featured,
    src,
  };

  await runStoreTx("readwrite", (store, setResult, fail) => {
    const req = store.add(item);
    req.onsuccess = () => setResult(item);
    req.onerror = (event) => {
      event?.stopPropagation?.();
      fail(toStoreError("IDB_WRITE_FAILED", "Failed to store photo.", req.error));
    };
  });

  return clonePhotoItem(item);
}

/**
 * List all valid locally stored photos from IndexedDB, skipping corrupted rows.
 */
export async function listPhotos() {
  const rows = await runStoreTx("readonly", (store, setResult, fail) => {
    const req = store.getAll();
    req.onsuccess = () => setResult(Array.isArray(req.result) ? req.result : []);
    req.onerror = (event) => {
      event?.stopPropagation?.();
      fail(toStoreError("IDB_READ_FAILED", "Failed to list photos.", req.error));
    };
  });
  const valid = [];
  for (const row of rows) {
    const normalized = normalizeStoredPhoto(row);
    if (normalized) valid.push(normalized);
  }
  return valid;
}

/**
 * Update metadata fields on a locally stored photo in IndexedDB.
 * @param {string} id
 * @param {{ title?: string, album?: string, place?: string, x?: number|null, y?: number|null, featured?: boolean }} patch
 */
export async function updatePhoto(id, patch) {
  const validId = validateNonEmptyString(id, "id");
  if (!isPlainObject(patch)) {
    throw new MediaError("INVALID_PATCH", "patch must be a plain object.");
  }
  for (const key of Object.keys(patch)) {
    if (!ALLOWED_PATCH_KEYS.has(key)) {
      throw new MediaError("INVALID_PATCH", `Unsupported patch field "${key}".`);
    }
  }

  const normalizedPatch = {};
  if (Object.hasOwn(patch, "title")) {
    normalizedPatch.title = validateOptionalText(patch.title, "title", LIMITS.title);
  }
  if (Object.hasOwn(patch, "album")) {
    normalizedPatch.album = validateOptionalText(patch.album, "album", LIMITS.album);
  }
  if (Object.hasOwn(patch, "place")) {
    normalizedPatch.place = validateOptionalText(patch.place, "place", LIMITS.place);
  }
  if (Object.hasOwn(patch, "x")) {
    normalizedPatch.x = validateNormalizedCoord(patch.x, "x");
  }
  if (Object.hasOwn(patch, "y")) {
    normalizedPatch.y = validateNormalizedCoord(patch.y, "y");
  }
  if (Object.hasOwn(patch, "featured")) {
    normalizedPatch.featured = validateFeatured(patch.featured);
  }

  const updated = await runStoreTx("readwrite", (store, setResult, fail) => {
    const getReq = store.get(validId);
    getReq.onerror = (event) => {
      event?.stopPropagation?.();
      fail(toStoreError("IDB_READ_FAILED", "Failed to read photo.", getReq.error));
    };
    getReq.onsuccess = () => {
      const existing = getReq.result;
      if (!existing) {
        fail(new MediaError("NOT_FOUND", `Photo "${validId}" not found.`));
        return;
      }
      const normalized = normalizeStoredPhoto(existing);
      if (!normalized) {
        fail(new MediaError("CORRUPT_RECORD", `Photo "${validId}" is corrupted and cannot be updated.`));
        return;
      }
      const next = {
        ...normalized,
        ...normalizedPatch,
      };
      const putReq = store.put(next);
      putReq.onsuccess = () => setResult(next);
      putReq.onerror = (event) => {
        event?.stopPropagation?.();
        fail(toStoreError("IDB_WRITE_FAILED", "Failed to update photo.", putReq.error));
      };
    };
  });

  return clonePhotoItem(updated);
}

/**
 * Remove a locally stored photo from IndexedDB.
 * @param {string} id
 */
export async function removePhoto(id) {
  const validId = validateNonEmptyString(id, "id");
  return runStoreTx("readwrite", (store, setResult, fail) => {
    const getReq = store.get(validId);
    getReq.onerror = (event) => {
      event?.stopPropagation?.();
      fail(toStoreError("IDB_READ_FAILED", "Failed to read photo.", getReq.error));
    };
    getReq.onsuccess = () => {
      const existed = Boolean(getReq.result);
      const delReq = store.delete(validId);
      delReq.onsuccess = () => setResult({ removed: existed, id: validId });
      delReq.onerror = (event) => {
        event?.stopPropagation?.();
        fail(toStoreError("IDB_WRITE_FAILED", "Failed to remove photo.", delReq.error));
      };
    };
  });
}

function assertSignedInClient(client, opLabel) {
  if (!client || typeof client.request !== "function") {
    throw new TypeError(`${opLabel} requires a valid online client.`);
  }
  if (typeof client.isSignedIn === "function" && !client.isSignedIn()) {
    throw new MediaError("UNAUTHENTICATED", "Sign in before accessing shared photos.");
  }
}

async function getLocalPhotoById(id) {
  return runStoreTx("readonly", (store, setResult, fail) => {
    const req = store.get(id);
    req.onsuccess = () => {
      if (!req.result) {
        setResult(null);
        return;
      }
      if (!isPlainObject(req.result)) {
        fail(new MediaError("CORRUPT_RECORD", `Local photo "${id}" is corrupted.`));
        return;
      }
      setResult(clonePhotoItem(req.result));
    };
    req.onerror = (event) => {
      event?.stopPropagation?.();
      fail(toStoreError("IDB_READ_FAILED", "Failed to read photo.", req.error));
    };
  });
}

/**
 * Explicitly share a locally stored photo with a friend via POST /online/social.
 * @param {{ request: Function, isSignedIn?: Function }} client
 * @param {string} id
 * @param {string} to
 * @param {string} [mutationId]
 */
export async function sharePhoto(client, id, to, mutationId) {
  assertSignedInClient(client, "sharePhoto");
  const localId = validateNonEmptyString(id, "id");
  const recipient = validateNonEmptyString(to, "to", 64);
  const effectiveMutationId =
    mutationId === undefined || mutationId === null
      ? generateId()
      : validateNonEmptyString(mutationId, "mutationId", LIMITS.mutationId);

  const localPhoto = await getLocalPhotoById(localId);
  if (!localPhoto) {
    throw new MediaError("NOT_FOUND", `Local photo "${localId}" not found.`);
  }
  const image = validateJpegDataUrl(localPhoto.src);

  const body = {
    op: "create",
    kind: "photo",
    to: recipient,
    mutationId: effectiveMutationId,
    image,
  };
  if (localPhoto.album) body.album = localPhoto.album.slice(0, LIMITS.album);
  if (localPhoto.title) body.title = localPhoto.title.slice(0, LIMITS.title);

  const res = await client.request("social", body);
  return res?.item ?? res;
}

/**
 * Revoke (remove) a previously shared remote photo via POST /online/social.
 * @param {{ request: Function, isSignedIn?: Function }} client
 * @param {string} remoteId
 */
export async function revokePhoto(client, remoteId) {
  assertSignedInClient(client, "revokePhoto");
  const validRemoteId = validateNonEmptyString(remoteId, "remoteId");
  return client.request("social", { op: "remove", id: validRemoteId });
}

/**
 * Fetch current user-authorized social photo items from POST /online/state.
 * Never persists or caches remote images locally.
 * @param {{ request: Function, isSignedIn?: Function }} client
 */
export async function listShares(client) {
  assertSignedInClient(client, "listShares");
  const state = await client.request("state", {});
  const me = typeof state?.user?.username === "string" ? state.user.username : "";
  const rawItems = Array.isArray(state?.content?.items) ? state.content.items : [];
  if (!me) return [];

  const authorized = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    if (item.kind !== "photo") continue;
    if (typeof item.id !== "string" || item.id.length === 0) continue;
    if (item.from !== me && item.to !== me) continue;
    const safeImage = sanitizeImageSrc(item.image);
    if (!safeImage) continue;

    const entry = {
      id: item.id,
      kind: "photo",
      from: item.from,
      to: item.to,
      createdAt: item.createdAt,
      image: safeImage,
    };
    if (typeof item.title === "string") entry.title = item.title;
    if (typeof item.album === "string") entry.album = item.album;
    if (typeof item.text === "string") entry.text = item.text;
    authorized.push(entry);
  }
  return authorized;
}
