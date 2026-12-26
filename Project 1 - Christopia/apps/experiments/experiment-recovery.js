// Durable opt-in draft recovery for Collaborative Experiments (Release P).
// Stores ONLY explicitly opted-in unsent valid edits scoped by
// (server origin, username, experiment scope). Never stores auth tokens
// or unedited server snapshots, and guards against corrupt data and storage errors.

import { validateSharedRecord } from "./experiment-records.js";
import { DEFAULT_ONLINE_BASE_URL } from "../../core/networking/online-client.js";

const STORAGE_PREFIX = "christopia:exp-recovery:v1:";
const OPTIN_PREFIX = `${STORAGE_PREFIX}optin:`;
const DRAFT_PREFIX = `${STORAGE_PREFIX}draft:`;
const LOCAL_EXPERIMENT_ID = "local";
const MAX_TITLE_LENGTH = 200;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return false;
  }
  return true;
}

/**
 * Normalize a server base URL to its origin + normalized base path (no trailing slash).
 * Falls back to DEFAULT_ONLINE_BASE_URL when empty or invalid.
 * @param {unknown} rawUrl
 * @returns {string}
 */
export function normalizeServerOrigin(rawUrl) {
  if (typeof rawUrl === "string" && rawUrl.trim()) {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.origin && parsed.origin !== "null") {
        const cleanPath = parsed.pathname.replace(/\/+$/, "");
        return `${parsed.origin.toLowerCase()}${cleanPath}`;
      }
    } catch {
      // Fall back to default origin.
    }
  }
  return DEFAULT_ONLINE_BASE_URL;
}

function normalizeUsername(username) {
  return typeof username === "string" ? username.trim() : "";
}

function normalizeKind(kind) {
  return kind === "shared" ? "shared" : kind === "local" ? "local" : "";
}

function normalizeExperimentId(kind, experimentId) {
  if (kind === "local") return LOCAL_EXPERIMENT_ID;
  if (typeof experimentId !== "string") return "";
  const trimmed = experimentId.trim();
  if (!trimmed || trimmed.includes("\0") || trimmed.length > 128) return "";
  return trimmed;
}

function buildUserPrefix(origin, username) {
  return `${encodeURIComponent(origin)}:${encodeURIComponent(username)}`;
}

function buildOptInKey(origin, username) {
  return `${OPTIN_PREFIX}${buildUserPrefix(origin, username)}`;
}

function buildDraftUserPrefix(origin, username) {
  return `${DRAFT_PREFIX}${buildUserPrefix(origin, username)}:`;
}

function buildDraftKey(origin, username, kind, experimentId) {
  return `${buildDraftUserPrefix(origin, username)}${kind}:${encodeURIComponent(experimentId)}`;
}

function resolveStorage(explicitStorage) {
  if (explicitStorage !== undefined) return explicitStorage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function safeGetItem(storage, key) {
  if (!storage || typeof storage.getItem !== "function") {
    return { ok: false, value: null };
  }
  try {
    return { ok: true, value: storage.getItem(key) };
  } catch {
    return { ok: false, value: null };
  }
}

function safeSetItem(storage, key, value) {
  if (!storage || typeof storage.setItem !== "function") {
    return false;
  }
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemoveItem(storage, key) {
  if (!storage || typeof storage.removeItem !== "function") {
    return false;
  }
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function sanitizeTitle(title) {
  if (typeof title !== "string") return "";
  if (title.includes("\0")) return null;
  return title.slice(0, MAX_TITLE_LENGTH);
}

function parseValidatedDraft(raw, expected) {
  if (typeof raw !== "string" || !raw) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;
  if (parsed.version !== 1) return null;
  if (parsed.origin !== expected.origin) return null;
  if (parsed.username !== expected.username) return null;
  if (parsed.kind !== expected.kind) return null;
  if (parsed.experimentId !== expected.experimentId) return null;

  const title = sanitizeTitle(parsed.title);
  if (title === null) return null;

  let editBaseRevision = null;
  if (expected.kind === "shared") {
    if (
      typeof parsed.editBaseRevision !== "number" ||
      !Number.isSafeInteger(parsed.editBaseRevision) ||
      parsed.editBaseRevision < 1
    ) {
      return null;
    }
    editBaseRevision = parsed.editBaseRevision;
  } else if (parsed.editBaseRevision !== null && parsed.editBaseRevision !== undefined) {
    return null;
  }

  if (!isPlainObject(parsed.record)) return null;
  let validatedRecord;
  try {
    validatedRecord = validateSharedRecord(structuredClone(parsed.record));
  } catch {
    return null;
  }

  const savedAt =
    typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt) && parsed.savedAt >= 0
      ? parsed.savedAt
      : 0;

  return {
    version: 1,
    kind: expected.kind,
    experimentId: expected.experimentId,
    origin: expected.origin,
    username: expected.username,
    title,
    record: validatedRecord,
    editBaseRevision,
    savedAt,
  };
}

/**
 * Create a durable draft recovery store for Collaborative Experiments.
 * @param {{ storage?: Storage | null }} [options]
 */
export function createExperimentRecovery({ storage: explicitStorage } = {}) {
  const knownSharedKeysByUser = new Map();

  function getStorage() {
    return resolveStorage(explicitStorage);
  }

  function rememberKey(userKey, fullKey) {
    let set = knownSharedKeysByUser.get(userKey);
    if (!set) {
      set = new Set();
      knownSharedKeysByUser.set(userKey, set);
    }
    set.add(fullKey);
  }

  function isOptedIn({ origin, username } = {}) {
    const normOrigin = normalizeServerOrigin(origin);
    const normUser = normalizeUsername(username);
    if (!normUser) return false;
    const storage = getStorage();
    const res = safeGetItem(storage, buildOptInKey(normOrigin, normUser));
    if (!res.ok) return false;
    return res.value === "1";
  }

  function setOptIn({ origin, username, enabled } = {}) {
    const normOrigin = normalizeServerOrigin(origin);
    const normUser = normalizeUsername(username);
    if (!normUser) return false;
    const storage = getStorage();
    const key = buildOptInKey(normOrigin, normUser);
    if (enabled) {
      return safeSetItem(storage, key, "1");
    }
    const removed = safeRemoveItem(storage, key);
    clearUserDrafts({ origin: normOrigin, username: normUser });
    return removed;
  }

  function saveDraft({
    origin,
    username,
    kind,
    experimentId,
    title = "",
    record,
    editBaseRevision = null,
    now = Date.now(),
  } = {}) {
    const normOrigin = normalizeServerOrigin(origin);
    const normUser = normalizeUsername(username);
    const normKind = normalizeKind(kind);
    const normExpId = normalizeExperimentId(normKind, experimentId);
    if (!normUser || !normKind || !normExpId) {
      return { ok: false, reason: "INVALID_SCOPE" };
    }
    if (!isOptedIn({ origin: normOrigin, username: normUser })) {
      return { ok: false, reason: "NOT_OPTED_IN" };
    }

    const cleanTitle = sanitizeTitle(typeof title === "string" ? title : "");
    if (cleanTitle === null) {
      return { ok: false, reason: "INVALID_TITLE" };
    }

    let baseRev = null;
    if (normKind === "shared") {
      if (
        typeof editBaseRevision !== "number" ||
        !Number.isSafeInteger(editBaseRevision) ||
        editBaseRevision < 1
      ) {
        return { ok: false, reason: "INVALID_REVISION" };
      }
      baseRev = editBaseRevision;
    }

    if (!isPlainObject(record)) {
      return { ok: false, reason: "INVALID_RECORD" };
    }
    let validatedRecord;
    try {
      validatedRecord = validateSharedRecord(structuredClone(record));
    } catch {
      return { ok: false, reason: "INVALID_RECORD" };
    }

    const payload = {
      version: 1,
      kind: normKind,
      experimentId: normExpId,
      origin: normOrigin,
      username: normUser,
      title: cleanTitle,
      record: validatedRecord,
      editBaseRevision: baseRev,
      savedAt: typeof now === "number" && Number.isFinite(now) ? now : Date.now(),
    };

    let serialized;
    try {
      serialized = JSON.stringify(payload);
    } catch {
      return { ok: false, reason: "SERIALIZE_ERROR" };
    }

    const storage = getStorage();
    const key = buildDraftKey(normOrigin, normUser, normKind, normExpId);
    if (!safeSetItem(storage, key, serialized)) {
      return { ok: false, reason: "STORAGE_ERROR" };
    }
    rememberKey(buildUserPrefix(normOrigin, normUser), key);
    return { ok: true };
  }

  function loadDraft({ origin, username, kind, experimentId } = {}) {
    const normOrigin = normalizeServerOrigin(origin);
    const normUser = normalizeUsername(username);
    const normKind = normalizeKind(kind);
    const normExpId = normalizeExperimentId(normKind, experimentId);
    if (!normUser || !normKind || !normExpId) return null;
    if (!isOptedIn({ origin: normOrigin, username: normUser })) return null;

    const storage = getStorage();
    const key = buildDraftKey(normOrigin, normUser, normKind, normExpId);
    const res = safeGetItem(storage, key);
    if (!res.ok || res.value === null) return null;

    return parseValidatedDraft(res.value, {
      origin: normOrigin,
      username: normUser,
      kind: normKind,
      experimentId: normExpId,
    });
  }

  function clearDraft({ origin, username, kind, experimentId } = {}) {
    const normOrigin = normalizeServerOrigin(origin);
    const normUser = normalizeUsername(username);
    const normKind = normalizeKind(kind);
    const normExpId = normalizeExperimentId(normKind, experimentId);
    if (!normUser || !normKind || !normExpId) return false;

    const storage = getStorage();
    const key = buildDraftKey(normOrigin, normUser, normKind, normExpId);
    knownSharedKeysByUser.get(buildUserPrefix(normOrigin, normUser))?.delete(key);
    return safeRemoveItem(storage, key);
  }

  function clearUserDrafts({ origin, username } = {}) {
    const normOrigin = normalizeServerOrigin(origin);
    const normUser = normalizeUsername(username);
    if (!normUser) return;

    const storage = getStorage();
    const prefix = buildDraftUserPrefix(normOrigin, normUser);
    const keysToRemove = new Set([
      buildDraftKey(normOrigin, normUser, "local", LOCAL_EXPERIMENT_ID),
      ...(knownSharedKeysByUser.get(buildUserPrefix(normOrigin, normUser)) ?? []),
    ]);

    if (storage && typeof storage.length === "number" && typeof storage.key === "function") {
      try {
        for (let i = 0; i < storage.length; i += 1) {
          const k = storage.key(i);
          if (typeof k === "string" && k.startsWith(prefix)) {
            keysToRemove.add(k);
          }
        }
      } catch {
        // Ignore storage enumeration errors.
      }
    }

    for (const k of keysToRemove) {
      safeRemoveItem(storage, k);
    }
    knownSharedKeysByUser.delete(buildUserPrefix(normOrigin, normUser));
  }

  return {
    isOptedIn,
    setOptIn,
    saveDraft,
    loadDraft,
    clearDraft,
    clearUserDrafts,
  };
}
