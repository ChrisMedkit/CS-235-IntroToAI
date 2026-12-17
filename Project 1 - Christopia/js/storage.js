// Storage for the Social pages. Today: this browser's localStorage. Later: swap these
// functions for fetch() calls to the home server, and no page script has to change (it's
// already async for that reason).

const PREFIX = "christopia:";
const META_PREFIX = "christopia:__rev__:";

/** Error thrown when saving over a record modified in another tab or instance. */
export class StorageConflictError extends Error {
  /**
   * @param {string} collection
   * @param {string|null} expectedRevision
   * @param {string|null} currentRevision
   */
  constructor(collection, expectedRevision, currentRevision) {
    super(`Conflict saving "${collection}": record was updated in another tab or window.`);
    this.name = "StorageConflictError";
    this.code = "CONFLICT";
    this.collection = collection;
    this.expectedRevision = expectedRevision;
    this.currentRevision = currentRevision;
  }
}

export { StorageConflictError as ConflictError };

export function isConflictError(err) {
  return err instanceof StorageConflictError || err?.code === "CONFLICT";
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

function readSeq(name) {
  try {
    const raw = localStorage.getItem(META_PREFIX + name);
    const n = raw === null ? 0 : Number(raw);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function readState(name) {
  const raw = localStorage.getItem(PREFIX + name);
  const seq = readSeq(name);
  const revision = raw === null ? `${seq}:none` : `${seq}:${hashString(raw)}`;
  return { raw, seq, revision, exists: raw !== null };
}

/**
 * Return the current revision token for a collection, or null when storage is blocked.
 * @param {string} name
 * @returns {Promise<string|null>}
 */
export async function getRevision(name) {
  try {
    return readState(name).revision;
  } catch {
    return null;
  }
}

/**
 * Load a collection along with its current revision token for conflict detection.
 * @template T
 * @param {string} name
 * @param {T} fallback  returned when nothing is saved, storage is blocked, or JSON is corrupt
 * @returns {Promise<{data: T, revision: string|null, exists: boolean}>}
 */
export async function loadRecord(name, fallback) {
  try {
    const { raw, revision, exists } = readState(name);
    if (raw === null) return { data: fallback, revision, exists: false };
    try {
      return { data: JSON.parse(raw), revision, exists: true };
    } catch {
      return { data: fallback, revision, exists: true };
    }
  } catch {
    return { data: fallback, revision: null, exists: false };
  }
}

/**
 * Load a collection (e.g. "forum", "events", "journal-vault").
 * @param {string} name
 * @param {unknown} fallback  returned when nothing is saved, storage is blocked, or JSON is corrupt
 * @returns {Promise<any>}
 */
export async function load(name, fallback) {
  const { data } = await loadRecord(name, fallback);
  return data;
}

/**
 * Save a collection. When options.expectedRevision is supplied, checks for concurrent edits
 * synchronously before writing and throws StorageConflictError instead of overwriting.
 * @param {string} name
 * @param {unknown} value  JSON-able
 * @param {{expectedRevision?: string|null}} [options]
 * @returns {Promise<void>}
 * @throws {StorageConflictError} when another tab/instance modified the collection
 * @throws when storage is full or blocked, so the page can say "Not saved" instead of losing work
 */
export async function save(name, value, options = {}) {
  const serialized = JSON.stringify(value);
  const hasExpected = options && Object.hasOwn(options, "expectedRevision") && options.expectedRevision !== undefined;
  let prevSeq = 0;

  if (hasExpected) {
    let current = null;
    try {
      current = readState(name);
    } catch {
      current = null; // storage blocked; let setItem below surface the storage error
    }
    if (current) {
      prevSeq = current.seq;
      const expected = options.expectedRevision;
      const conflict = expected === null ? current.exists : current.revision !== expected;
      if (conflict) throw new StorageConflictError(name, expected, current.revision);
    }
  } else {
    prevSeq = readSeq(name);
  }

  localStorage.setItem(PREFIX + name, serialized); // throws if full or blocked: callers say "Not saved"
  try {
    localStorage.setItem(META_PREFIX + name, String(prevSeq + 1));
  } catch {
    // Main data write succeeded; metadata revision bump is best-effort if quota is tight.
  }
}

/**
 * Save a collection only if its stored revision still matches expectedRevision.
 * @param {string} name
 * @param {unknown} value  JSON-able
 * @param {string|null} expectedRevision
 * @returns {Promise<{revision: string|null}>}
 */
export async function saveRecord(name, value, expectedRevision) {
  if (expectedRevision === undefined) {
    throw new TypeError(`saveRecord("${name}") requires an expectedRevision.`);
  }
  await save(name, value, { expectedRevision });
  return { revision: await getRevision(name) };
}
