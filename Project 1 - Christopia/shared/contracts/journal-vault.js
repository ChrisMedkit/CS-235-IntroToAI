import { isPlainObject as isBasePlainObject } from "../utilities/guards.js";

export const MAX_PBKDF2_ITERATIONS = 5_000_000;
export const MIN_REMOTE_PBKDF2_ITERATIONS = 100_000;
export const MAX_VAULT_BYTES = 5 * 1024 * 1024;

export function isPlainObject(value) {
  return isBasePlainObject(value, { rejectForbiddenKeys: true });
}

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

function isValidBase64(text, { minBytes = 1, maxBytes = Infinity } = {}) {
  if (
    typeof text !== "string" ||
    text.length === 0 ||
    text.length % 4 !== 0 ||
    /\s/.test(text) ||
    !BASE64_RE.test(text)
  ) {
    return false;
  }
  try {
    const decoded = atob(text);
    return decoded.length >= minBytes && decoded.length <= maxBytes;
  } catch {
    return false;
  }
}

function isValidIterations(iterations, { minIterations = 1 } = {}) {
  if (iterations === undefined) return true;
  return (
    Number.isSafeInteger(iterations) &&
    iterations >= minIterations &&
    iterations <= MAX_PBKDF2_ITERATIONS
  );
}

function isEncryptedBlob(blob) {
  return (
    isPlainObject(blob) &&
    Object.keys(blob).every((key) => key === "iv" || key === "data") &&
    isValidBase64(blob.iv, { minBytes: 12, maxBytes: 12 }) &&
    isValidBase64(blob.data, { minBytes: 16 })
  );
}

/**
 * Validate encrypted local journal-vault shape matching apps/social/journal.js:
 * { salt: base64 (16..64 bytes), iterations?: safeInt in [minIterations, MAX_PBKDF2_ITERATIONS],
 *   check: { iv (12 bytes), data (>= 16 bytes) }, pages: { iv (12 bytes), data (>= 16 bytes) } }.
 * @param {unknown} v
 * @param {{ minIterations?: number }} [options]
 * @returns {boolean}
 */
export function isValidVault(v, { minIterations = 1 } = {}) {
  return (
    isPlainObject(v) &&
    Object.keys(v).every((key) => ["salt", "iterations", "check", "pages"].includes(key)) &&
    isValidBase64(v.salt, { minBytes: 16, maxBytes: 64 }) &&
    isValidIterations(v.iterations, { minIterations }) &&
    isEncryptedBlob(v.check) &&
    isEncryptedBlob(v.pages)
  );
}

export function isValidConflictEntry(entry, { minIterations = 1 } = {}) {
  return (
    isPlainObject(entry) &&
    Object.keys(entry).every((key) => ["id", "salt", "iterations", "payload"].includes(key)) &&
    typeof entry.id === "string" &&
    entry.id.length > 0 &&
    isValidBase64(entry.salt, { minBytes: 16, maxBytes: 64 }) &&
    isValidIterations(entry.iterations, { minIterations }) &&
    isEncryptedBlob(entry.payload)
  );
}

export function isValidConflictStore(entries, options = {}) {
  return Array.isArray(entries) && entries.every((entry) => isValidConflictEntry(entry, options));
}
