import { isPlainObject as isBasePlainObject } from "../utilities/guards.js";

export function isPlainObject(value) {
  return isBasePlainObject(value, { rejectForbiddenKeys: true });
}

function isValidBase64(text) {
  if (typeof text !== "string" || !text.length) return false;
  try {
    atob(text);
    return true;
  } catch {
    return false;
  }
}

function isEncryptedBlob(blob) {
  return isPlainObject(blob) &&
    Object.keys(blob).every(key => key === "iv" || key === "data") &&
    isValidBase64(blob.iv) && isValidBase64(blob.data);
}

/**
 * Validate encrypted local journal-vault shape matching apps/social/journal.js:
 * { salt: base64, iterations?: safeInt >= 1, check: { iv, data }, pages: { iv, data } }.
 * @param {unknown} v
 * @returns {boolean}
 */
export function isValidVault(v) {
  return (
    isPlainObject(v) &&
    Object.keys(v).every(key => ["salt", "iterations", "check", "pages"].includes(key)) &&
    isValidBase64(v.salt) &&
    (v.iterations === undefined || (Number.isSafeInteger(v.iterations) && v.iterations >= 1)) &&
    isEncryptedBlob(v.check) &&
    isEncryptedBlob(v.pages)
  );
}

function isValidConflictEntry(entry) {
  return (
    isPlainObject(entry) &&
    typeof entry.id === "string" &&
    entry.id.length > 0 &&
    isValidBase64(entry.salt) &&
    (entry.iterations === undefined ||
      (Number.isSafeInteger(entry.iterations) && entry.iterations >= 1)) &&
    isEncryptedBlob(entry.payload)
  );
}

export function isValidConflictStore(entries) {
  return Array.isArray(entries) && entries.every(isValidConflictEntry);
}
