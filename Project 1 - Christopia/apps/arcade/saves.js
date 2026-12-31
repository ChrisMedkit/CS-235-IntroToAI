/**
 * @fileoverview Local versioned JSON persistence for Christopia Arcade (Release F).
 *
 * Storage layout (compatible with core/storage/storage.js revision-conflict boundary):
 * - Game saves: `christopia:arcade-save:<id>` paired with `christopia:__rev__:arcade-save:<id>`
 * - Arcade profile: `christopia:arcade-profile` paired with `christopia:__rev__:arcade-profile`
 *
 * Schema versioning & migration:
 * - Current schema version: `ARCADE_SAVE_VERSION = 2`.
 * - Legacy v1 payloads (`version === 1` or unversioned legacy objects) are migrated in-memory on read
 *   without mutating storage, and written as v2 on the next mutation.
 * - Future-version payloads (`version > ARCADE_SAVE_VERSION`) and corrupt/invalid JSON payloads are
 *   preserved untouched in storage and surface typed `ArcadeSaveError` errors (`FUTURE_SAVE`, `CORRUPT_SAVE`).
 *
 * Bounds & safety:
 * - Valid game IDs: `orbit`, `life`, `rpg`, `dungeon`, `draw`, `math`, `code`, `secret`, `bonus`.
 * - Valid profile skins: `blue`, `amber`, `mint` (default `blue`).
 * - Bounded JSON payloads: max 64 KiB UTF-8 serialized JSON per record (512 KiB for `orbit`),
 *   max nesting depth 16, bounded label/player string lengths, and top-10 cap per game leaderboard.
 * - Credential guard: rejects objects or strings containing credential-like keys or token patterns.
 * - Concurrency & quota: tracks per-record revision tokens using the `storage.js` revision format and
 *   throws `StorageConflictError` on concurrent edits, or `ArcadeSaveError` (`QUOTA_EXCEEDED` / `STORAGE_BLOCKED`)
 *   when storage is full or inaccessible.
 */

import { StorageConflictError, isConflictError } from "../../core/storage/storage.js";
import { FORBIDDEN_KEYS, isPlainObject } from "../../shared/utilities/guards.js";

export { StorageConflictError, isConflictError };

export const ARCADE_SAVE_VERSION = 2;

export const VALID_ARCADE_IDS = Object.freeze([
  "orbit",
  "life",
  "rpg",
  "dungeon",
  "draw",
  "math",
  "code",
  "secret",
  "bonus",
]);

export const VALID_SKINS = Object.freeze(["blue", "amber", "mint"]);

export const MAX_SAVE_BYTES = 64 * 1024;
export const MAX_ORBIT_SAVE_BYTES = 512 * 1024;
export const MAX_JSON_DEPTH = 16;
export const MAX_LEADERBOARD_ENTRIES = 10;
export const MAX_PLAYER_LENGTH = 40;
export const MAX_LABEL_LENGTH = 120;

const VALID_ID_SET = new Set(VALID_ARCADE_IDS);
const VALID_SKIN_SET = new Set(VALID_SKINS);
const DEFAULT_SKIN = "blue";

const PREFIX = "christopia:";
const META_PREFIX = "christopia:__rev__:";
const PROFILE_COLLECTION = "arcade-profile";
const SAVE_COLLECTION_PREFIX = "arcade-save:";
const ORBIT_SAVE_COLLECTION = `${SAVE_COLLECTION_PREFIX}orbit`;
const UTF8_ENCODER = new TextEncoder();

const CREDENTIAL_KEY_RE =
  /^(?:password|passwd|passphrase|secret|api_?key|private_?key|auth_?token|access_?token|refresh_?token|id_?token|session_?token|bearer|credentials?|authorization|jwt)$/i;
const CREDENTIAL_VALUE_RE =
  /^(?:Bearer\s+\S+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,})$/;

/** Typed error for arcade save validation, corruption, future versions, and storage limits. */
export class ArcadeSaveError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ cause?: unknown, collection?: string }} [options]
   */
  constructor(code, message, options = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ArcadeSaveError";
    this.code = code;
    if (options.collection !== undefined) {
      this.collection = options.collection;
    }
  }
}

function hashString(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${text.length}:${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

function assertValidId(id) {
  if (typeof id !== "string" || !VALID_ID_SET.has(id)) {
    throw new ArcadeSaveError("INVALID_ID", `Invalid arcade id: ${String(id)}`);
  }
}

function assertValidSkin(skin) {
  if (typeof skin !== "string" || !VALID_SKIN_SET.has(skin)) {
    throw new ArcadeSaveError("INVALID_SKIN", `Invalid arcade skin: ${String(skin)}`);
  }
}

function assertBoundedText(value, field, maxLen) {
  if (typeof value !== "string") {
    throw new ArcadeSaveError("INVALID_DATA", `${field} must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new ArcadeSaveError("INVALID_DATA", `${field} must not be empty.`);
  }
  if (trimmed.length > maxLen) {
    throw new ArcadeSaveError("INVALID_DATA", `${field} exceeds max length of ${maxLen}.`);
  }
  if (CREDENTIAL_VALUE_RE.test(trimmed)) {
    throw new ArcadeSaveError("CREDENTIAL_REJECTED", `${field} appears to contain a credential.`);
  }
  return trimmed;
}

function validateJsonValue(value, depth, seen) {
  if (depth > MAX_JSON_DEPTH) {
    throw new ArcadeSaveError("INVALID_DATA", `JSON nesting depth exceeds ${MAX_JSON_DEPTH}.`);
  }
  if (value === null) return;
  const t = typeof value;
  if (t === "boolean") return;
  if (t === "number") {
    if (!Number.isFinite(value)) {
      throw new ArcadeSaveError("INVALID_DATA", "Numbers must be finite.");
    }
    return;
  }
  if (t === "string") {
    if (CREDENTIAL_VALUE_RE.test(value.trim())) {
      throw new ArcadeSaveError("CREDENTIAL_REJECTED", "Credential-like token values are not allowed.");
    }
    return;
  }
  if (t !== "object") {
    throw new ArcadeSaveError("INVALID_DATA", `Unsupported value type: ${t}.`);
  }
  if (seen.has(value)) {
    throw new ArcadeSaveError("INVALID_DATA", "Circular references are not allowed.");
  }
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (!(i in value) || value[i] === undefined) {
        throw new ArcadeSaveError("INVALID_DATA", "Sparse or undefined array elements are not allowed.");
      }
      validateJsonValue(value[i], depth + 1, seen);
    }
  } else if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new ArcadeSaveError("INVALID_DATA", `Forbidden key "${key}" is not allowed in arcade saves.`);
      }
      if (CREDENTIAL_KEY_RE.test(key)) {
        throw new ArcadeSaveError("CREDENTIAL_REJECTED", `Credential key "${key}" is not allowed in arcade saves.`);
      }
      if (value[key] === undefined) {
        throw new ArcadeSaveError("INVALID_DATA", `Property "${key}" must not be undefined.`);
      }
      validateJsonValue(value[key], depth + 1, seen);
    }
  } else {
    throw new ArcadeSaveError("INVALID_DATA", "Only plain objects, arrays, and JSON primitives are allowed.");
  }

  seen.delete(value);
}

function getMaxSaveBytes(collection) {
  return collection === ORBIT_SAVE_COLLECTION ? MAX_ORBIT_SAVE_BYTES : MAX_SAVE_BYTES;
}

function serializeBounded(record, collection) {
  validateJsonValue(record, 0, new Set());
  const serialized = JSON.stringify(record);
  const maxBytes = getMaxSaveBytes(collection);
  const byteLength = UTF8_ENCODER.encode(serialized).byteLength;
  if (byteLength > maxBytes) {
    throw new ArcadeSaveError(
      "PAYLOAD_TOO_LARGE",
      `Serialized payload for "${collection}" exceeds ${maxBytes} bytes.`,
      { collection },
    );
  }
  return serialized;
}

function getStorage(overrideStorage) {
  const storage = overrideStorage ?? globalThis.localStorage;
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") {
    throw new ArcadeSaveError("STORAGE_BLOCKED", "localStorage is unavailable.");
  }
  return storage;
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

function readSeq(storage, collection) {
  try {
    const raw = storage.getItem(META_PREFIX + collection);
    const n = raw === null ? 0 : Number(raw);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function readRawState(storage, collection) {
  let raw;
  try {
    raw = storage.getItem(PREFIX + collection);
  } catch (err) {
    throw new ArcadeSaveError("STORAGE_BLOCKED", `Storage read blocked for "${collection}".`, {
      cause: err,
      collection,
    });
  }
  const seq = readSeq(storage, collection);
  const revision = raw === null ? `${seq}:none` : `${seq}:${hashString(raw)}`;
  return { raw, seq, revision, exists: raw !== null };
}

function parseJsonPreserving(raw, collection) {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new ArcadeSaveError("CORRUPT_SAVE", `Corrupt empty data for "${collection}".`, { collection });
  }
  const maxBytes = getMaxSaveBytes(collection);
  if (UTF8_ENCODER.encode(raw).byteLength > maxBytes) {
    throw new ArcadeSaveError(
      "CORRUPT_SAVE",
      `Stored payload for "${collection}" exceeds ${maxBytes} bytes.`,
      { collection },
    );
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new ArcadeSaveError("CORRUPT_SAVE", `Corrupt JSON for "${collection}".`, {
      cause: err,
      collection,
    });
  }
}

function checkVersion(parsed, collection) {
  if (!isPlainObject(parsed, { rejectForbiddenKeys: true })) {
    throw new ArcadeSaveError("CORRUPT_SAVE", `Invalid record shape for "${collection}".`, { collection });
  }
  if (!Object.hasOwn(parsed, "version") || parsed.version === undefined) {
    return 1;
  }
  const v = parsed.version;
  if (typeof v !== "number" || !Number.isFinite(v) || !Number.isInteger(v) || v < 1) {
    throw new ArcadeSaveError("CORRUPT_SAVE", `Invalid schema version for "${collection}".`, { collection });
  }
  if (v > ARCADE_SAVE_VERSION) {
    throw new ArcadeSaveError(
      "FUTURE_SAVE",
      `Unsupported future schema version ${v} for "${collection}".`,
      { collection },
    );
  }
  return v;
}

function validateStoredState(state, collection) {
  try {
    validateJsonValue(state, 0, new Set());
  } catch (err) {
    throw new ArcadeSaveError(
      "CORRUPT_SAVE",
      err?.message || `Corrupt save state in "${collection}".`,
      { cause: err, collection },
    );
  }
  return structuredClone(state);
}

function normalizeGameSaveRecord(parsed, id, collection) {
  const version = checkVersion(parsed, collection);
  if (version === ARCADE_SAVE_VERSION) {
    if (!Object.hasOwn(parsed, "state") || parsed.state === null || parsed.state === undefined) {
      throw new ArcadeSaveError("CORRUPT_SAVE", `Missing state in v2 save for "${id}".`, { collection });
    }
    return validateStoredState(parsed.state, collection);
  }
  // Legacy v1 migration: supports { version: 1, state }, { version: 1, data }, or unversioned plain state.
  if (Object.hasOwn(parsed, "version")) {
    const legacyState = Object.hasOwn(parsed, "state")
      ? parsed.state
      : Object.hasOwn(parsed, "data")
        ? parsed.data
        : null;
    if (legacyState === null || legacyState === undefined) {
      throw new ArcadeSaveError("CORRUPT_SAVE", `Missing state in v1 save for "${id}".`, { collection });
    }
    return validateStoredState(legacyState, collection);
  }
  return validateStoredState(parsed, collection);
}

function emptyProfile() {
  return {
    achievements: [],
    leaderboards: {},
    skin: DEFAULT_SKIN,
  };
}

function normalizeAchievements(rawList, collection) {
  if (rawList === undefined) return [];
  if (!Array.isArray(rawList)) {
    throw new ArcadeSaveError("CORRUPT_SAVE", `Invalid achievements list in "${collection}".`, { collection });
  }
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    if (typeof item === "string" && VALID_ID_SET.has(item)) {
      if (!seen.has(item)) {
        seen.add(item);
        out.push({ id: item, label: item });
      }
      continue;
    }
    if (
      !isPlainObject(item, { rejectForbiddenKeys: true }) ||
      !VALID_ID_SET.has(item.id) ||
      typeof item.label !== "string"
    ) {
      throw new ArcadeSaveError("CORRUPT_SAVE", `Invalid achievement entry in "${collection}".`, { collection });
    }
    const label = item.label.trim();
    if (!label || label.length > MAX_LABEL_LENGTH || CREDENTIAL_VALUE_RE.test(label)) {
      throw new ArcadeSaveError("CORRUPT_SAVE", `Invalid achievement label in "${collection}".`, { collection });
    }
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push({ id: item.id, label });
    }
  }
  return out;
}

function normalizeLeaderboards(rawBoards, collection) {
  if (rawBoards === undefined) return {};
  if (!isPlainObject(rawBoards, { rejectForbiddenKeys: true })) {
    throw new ArcadeSaveError("CORRUPT_SAVE", `Invalid leaderboards map in "${collection}".`, { collection });
  }
  const out = {};
  for (const [gameId, entries] of Object.entries(rawBoards)) {
    if (!VALID_ID_SET.has(gameId) || !Array.isArray(entries)) {
      throw new ArcadeSaveError("CORRUPT_SAVE", `Invalid leaderboard for "${gameId}".`, { collection });
    }
    const normalized = [];
    for (const entry of entries) {
      if (
        !isPlainObject(entry, { rejectForbiddenKeys: true }) ||
        typeof entry.player !== "string" ||
        !entry.player.trim() ||
        entry.player.trim().length > MAX_PLAYER_LENGTH ||
        CREDENTIAL_VALUE_RE.test(entry.player.trim()) ||
        typeof entry.score !== "number" ||
        !Number.isFinite(entry.score)
      ) {
        throw new ArcadeSaveError("CORRUPT_SAVE", `Invalid leaderboard entry for "${gameId}".`, { collection });
      }
      normalized.push({ player: entry.player.trim(), score: entry.score });
    }
    normalized.sort((a, b) => b.score - a.score);
    out[gameId] = normalized.slice(0, MAX_LEADERBOARD_ENTRIES);
  }
  return out;
}

function normalizeProfileRecord(parsed, collection) {
  const version = checkVersion(parsed, collection);
  const skin = parsed.skin === undefined ? DEFAULT_SKIN : parsed.skin;
  if (typeof skin !== "string" || !VALID_SKIN_SET.has(skin)) {
    throw new ArcadeSaveError("CORRUPT_SAVE", `Invalid profile skin in "${collection}".`, { collection });
  }
  // Legacy v1 migration may store `scores` instead of `leaderboards`.
  const rawBoards =
    version === 1 && parsed.leaderboards === undefined && parsed.scores !== undefined
      ? parsed.scores
      : parsed.leaderboards;

  return {
    achievements: normalizeAchievements(parsed.achievements, collection),
    leaderboards: normalizeLeaderboards(rawBoards, collection),
    skin,
  };
}

/**
 * Create a synchronous, versioned localStorage-backed arcade store that enforces
 * `storage.js`-compatible revision conflict checks, bounded JSON payloads, and credential guards.
 *
 * @param {{ storage?: Storage }} [options]
 */
export function createArcadeStore(options = {}) {
  const knownRevisions = new Map();

  function trackRevision(collection, revision) {
    knownRevisions.set(collection, revision);
  }

  function readAndValidateGame(storage, id) {
    const collection = SAVE_COLLECTION_PREFIX + id;
    const state = readRawState(storage, collection);
    if (!state.exists) {
      trackRevision(collection, state.revision);
      return { data: null, revision: state.revision, exists: false };
    }
    const parsed = parseJsonPreserving(state.raw, collection);
    const gameData = normalizeGameSaveRecord(parsed, id, collection);
    trackRevision(collection, state.revision);
    return { data: gameData, revision: state.revision, exists: true };
  }

  function readAndValidateProfile(storage, { track = true } = {}) {
    const state = readRawState(storage, PROFILE_COLLECTION);
    if (!state.exists) {
      if (track) trackRevision(PROFILE_COLLECTION, state.revision);
      return { data: emptyProfile(), revision: state.revision, exists: false };
    }
    const parsed = parseJsonPreserving(state.raw, PROFILE_COLLECTION);
    const profile = normalizeProfileRecord(parsed, PROFILE_COLLECTION);
    if (track) trackRevision(PROFILE_COLLECTION, state.revision);
    return { data: profile, revision: state.revision, exists: true };
  }

  function assertRevisionAndWrite(storage, collection, serialized, expectedRevision) {
    const current = readRawState(storage, collection);
    if (expectedRevision !== undefined) {
      const conflict = expectedRevision === null ? current.exists : current.revision !== expectedRevision;
      if (conflict) {
        throw new StorageConflictError(collection, expectedRevision, current.revision);
      }
    }
    try {
      storage.setItem(PREFIX + collection, serialized);
    } catch (err) {
      if (isQuotaError(err)) {
        throw new ArcadeSaveError("QUOTA_EXCEEDED", `Storage quota exceeded saving "${collection}".`, {
          cause: err,
          collection,
        });
      }
      throw new ArcadeSaveError("STORAGE_BLOCKED", `Storage write blocked saving "${collection}".`, {
        cause: err,
        collection,
      });
    }
    try {
      storage.setItem(META_PREFIX + collection, String(current.seq + 1));
    } catch {
      // Main write succeeded; revision bump is best-effort under tight quota.
    }
    const nextRev = readRawState(storage, collection).revision;
    trackRevision(collection, nextRev);
    return nextRev;
  }

  function ensureWritableExistingRecord(storage, collection, validator) {
    const current = readRawState(storage, collection);
    if (current.exists) {
      const parsed = parseJsonPreserving(current.raw, collection);
      validator(parsed);
    }
    return current;
  }

  function seedKnownRevisions() {
    let storage;
    try {
      storage = getStorage(options.storage);
    } catch {
      return;
    }
    for (const id of VALID_ARCADE_IDS) {
      const collection = SAVE_COLLECTION_PREFIX + id;
      try {
        const state = readRawState(storage, collection);
        knownRevisions.set(collection, state.revision);
      } catch {
        // Defer storage errors until an explicit store operation.
      }
    }
    try {
      const profileState = readRawState(storage, PROFILE_COLLECTION);
      knownRevisions.set(PROFILE_COLLECTION, profileState.revision);
    } catch {
      // Defer storage errors until an explicit store operation.
    }
  }

  seedKnownRevisions();

  return {
    /**
     * Synchronously load a game's saved state, or `null` if none exists.
     * @param {string} id
     * @returns {unknown|null}
     */
    load(id) {
      assertValidId(id);
      const storage = getStorage(options.storage);
      return readAndValidateGame(storage, id).data;
    },

    /**
     * Synchronously save a game's state with revision-conflict, bounds, and credential checks.
     * Preserves corrupt or future saves without overwriting.
     * @param {string} id
     * @param {unknown} state
     */
    save(id, state) {
      assertValidId(id);
      if (state === null || state === undefined) {
        throw new ArcadeSaveError("INVALID_DATA", "Game state must not be null or undefined.");
      }
      const storage = getStorage(options.storage);
      const collection = SAVE_COLLECTION_PREFIX + id;
      ensureWritableExistingRecord(storage, collection, (parsed) => normalizeGameSaveRecord(parsed, id, collection));

      validateJsonValue(state, 0, new Set());
      const payload = {
        version: ARCADE_SAVE_VERSION,
        id,
        state: structuredClone(state),
        updatedAt: Date.now(),
      };
      const serialized = serializeBounded(payload, collection);
      const expectedRevision = knownRevisions.get(collection);
      assertRevisionAndWrite(storage, collection, serialized, expectedRevision);
    },

    /**
     * Synchronously clear a game's saved state.
     * Preserves corrupt or future-version saves unless `{ force: true }` is explicitly passed.
     * @param {string} id
     * @param {{ force?: boolean }} [opts]
     */
    clear(id, { force = false } = {}) {
      assertValidId(id);
      const storage = getStorage(options.storage);
      const collection = SAVE_COLLECTION_PREFIX + id;
      const current = force
        ? readRawState(storage, collection)
        : ensureWritableExistingRecord(storage, collection, (parsed) =>
            normalizeGameSaveRecord(parsed, id, collection),
          );
      const expectedRevision = knownRevisions.get(collection);
      if (expectedRevision !== undefined && current.revision !== expectedRevision) {
        throw new StorageConflictError(collection, expectedRevision, current.revision);
      }
      try {
        if (typeof storage.removeItem === "function") {
          storage.removeItem(PREFIX + collection);
        } else {
          storage.setItem(PREFIX + collection, "");
        }
      } catch (err) {
        throw new ArcadeSaveError("STORAGE_BLOCKED", `Storage clear blocked for "${collection}".`, {
          cause: err,
          collection,
        });
      }
      try {
        storage.setItem(META_PREFIX + collection, String(current.seq + 1));
      } catch {
        // Best-effort revision bump.
      }
      const nextRev = readRawState(storage, collection).revision;
      trackRevision(collection, nextRev);
    },

    /**
     * Synchronously read the arcade profile `{ achievements, leaderboards, skin }`.
     * @returns {{ achievements: Array<{ id: string, label: string }>, leaderboards: Record<string, Array<{ player: string, score: number }>>, skin: string }}
     */
    getProfile() {
      const storage = getStorage(options.storage);
      return readAndValidateProfile(storage).data;
    },

    /**
     * Synchronously award an achievement idempotently by `id`.
     * @param {string} id
     * @param {string} label
     */
    award(id, label) {
      assertValidId(id);
      const cleanLabel = assertBoundedText(label, "label", MAX_LABEL_LENGTH);
      const storage = getStorage(options.storage);
      const expectedBefore = knownRevisions.get(PROFILE_COLLECTION);
      const { data: profile, revision } = readAndValidateProfile(storage, { track: false });
      if (expectedBefore !== undefined && revision !== expectedBefore) {
        throw new StorageConflictError(PROFILE_COLLECTION, expectedBefore, revision);
      }
      if (profile.achievements.some((entry) => entry.id === id)) {
        trackRevision(PROFILE_COLLECTION, revision);
        return;
      }
      profile.achievements.push({ id, label: cleanLabel });
      const payload = { version: ARCADE_SAVE_VERSION, ...profile };
      const serialized = serializeBounded(payload, PROFILE_COLLECTION);
      assertRevisionAndWrite(storage, PROFILE_COLLECTION, serialized, revision);
    },

    /**
     * Synchronously submit a score to a game's local leaderboard (capped to top entries).
     * @param {string} id
     * @param {string} player
     * @param {number} score
     */
    submitScore(id, player, score) {
      assertValidId(id);
      const cleanPlayer = assertBoundedText(player, "player", MAX_PLAYER_LENGTH);
      if (typeof score !== "number" || !Number.isFinite(score)) {
        throw new ArcadeSaveError("INVALID_DATA", "Score must be a finite number.");
      }
      const storage = getStorage(options.storage);
      const expectedBefore = knownRevisions.get(PROFILE_COLLECTION);
      const { data: profile, revision } = readAndValidateProfile(storage, { track: false });
      if (expectedBefore !== undefined && revision !== expectedBefore) {
        throw new StorageConflictError(PROFILE_COLLECTION, expectedBefore, revision);
      }
      const board = Array.isArray(profile.leaderboards[id]) ? [...profile.leaderboards[id]] : [];
      board.push({ player: cleanPlayer, score });
      board.sort((a, b) => b.score - a.score);
      profile.leaderboards[id] = board.slice(0, MAX_LEADERBOARD_ENTRIES);

      const payload = { version: ARCADE_SAVE_VERSION, ...profile };
      const serialized = serializeBounded(payload, PROFILE_COLLECTION);
      assertRevisionAndWrite(storage, PROFILE_COLLECTION, serialized, revision);
    },

    /**
     * Synchronously set the arcade cabinet skin ('blue', 'amber', or 'mint').
     * @param {'blue'|'amber'|'mint'} skin
     */
    setSkin(skin) {
      assertValidSkin(skin);
      const storage = getStorage(options.storage);
      const expectedBefore = knownRevisions.get(PROFILE_COLLECTION);
      const { data: profile, revision } = readAndValidateProfile(storage, { track: false });
      if (expectedBefore !== undefined && revision !== expectedBefore) {
        throw new StorageConflictError(PROFILE_COLLECTION, expectedBefore, revision);
      }
      profile.skin = skin;
      const payload = { version: ARCADE_SAVE_VERSION, ...profile };
      const serialized = serializeBounded(payload, PROFILE_COLLECTION);
      assertRevisionAndWrite(storage, PROFILE_COLLECTION, serialized, revision);
    },
  };
}
