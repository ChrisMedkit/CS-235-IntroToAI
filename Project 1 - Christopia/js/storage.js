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

function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasDefaultValidShape(parsed, fallback) {
  if (parsed === null) return false;
  if (Array.isArray(fallback)) return Array.isArray(parsed);
  if (isPlainObject(fallback)) return isPlainObject(parsed);
  if (typeof fallback === "string") return typeof parsed === "string";
  if (typeof fallback === "number") return typeof parsed === "number" && Number.isFinite(parsed);
  if (typeof fallback === "boolean") return typeof parsed === "boolean";
  return true;
}

/**
 * Load a collection along with its current revision token and storage health status.
 * Status is "ok", "missing", "corrupt" (bad JSON), "invalid" (null or wrong shape), or "blocked".
 * Corrupt/invalid records return revision: null with exists: true so callers cannot silently overwrite them.
 * @template T
 * @param {string} name
 * @param {T} fallback  returned when nothing is saved, storage is blocked, or data is damaged
 * @param {{validate?: (value: unknown) => boolean}} [options]
 * @returns {Promise<{data: T, revision: string|null, exists: boolean, status: "ok"|"missing"|"corrupt"|"invalid"|"blocked"}>}
 */
export async function loadRecord(name, fallback, options = {}) {
  let state;
  try {
    state = readState(name);
  } catch {
    return { data: fallback, revision: null, exists: false, status: "blocked" };
  }
  const { raw, revision } = state;
  if (raw === null) {
    return { data: fallback, revision, exists: false, status: "missing" };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { data: fallback, revision: null, exists: true, status: "corrupt" };
  }
  let valid = parsed !== null;
  if (valid && typeof options?.validate === "function") {
    try {
      valid = Boolean(options.validate(parsed));
    } catch {
      valid = false;
    }
  } else if (valid) {
    valid = hasDefaultValidShape(parsed, fallback);
  }
  if (!valid) {
    return { data: fallback, revision: null, exists: true, status: "invalid" };
  }
  return { data: parsed, revision, exists: true, status: "ok" };
}

/**
 * Load a collection (e.g. "forum", "events", "journal-vault").
 * @param {string} name
 * @param {unknown} fallback  returned when nothing is saved, storage is blocked, or data is damaged
 * @param {{validate?: (value: unknown) => boolean}} [options]
 * @returns {Promise<any>}
 */
export async function load(name, fallback, options = {}) {
  const { data } = await loadRecord(name, fallback, options);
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
