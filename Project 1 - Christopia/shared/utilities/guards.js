// Shared pure guard helpers (zero imports, browser & Node safe).

export const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Return true if `value` is a plain object (null-prototype or Object.prototype).
 * Pass `{ rejectForbiddenKeys: true }` to also reject objects with own forbidden prototype keys.
 * Pass `{ crossRealm: true }` to accept plain objects from same-origin iframes.
 * @param {unknown} value
 * @param {{ rejectForbiddenKeys?: boolean, crossRealm?: boolean }} [options]
 * @returns {boolean}
 */
export function isPlainObject(value, { rejectForbiddenKeys = false, crossRealm = false } = {}) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  const validProto = crossRealm
    ? proto === null || Object.getPrototypeOf(proto) === null
    : proto === Object.prototype || proto === null;
  if (!validProto) return false;
  if (rejectForbiddenKeys) {
    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key)) return false;
    }
  }
  return true;
}

/**
 * Return true if `hostname` is an exact loopback host (localhost, 127.0.0.0/8, or [::1]).
 * @param {unknown} hostname
 * @returns {boolean}
 */
export function isLoopbackHostname(hostname) {
  if (typeof hostname !== "string") return false;
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || lower === "::1" || lower === "[::1]") return true;
  const ipv4 = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!ipv4) return false;
  return Number(ipv4[1]) <= 255 && Number(ipv4[2]) <= 255 && Number(ipv4[3]) <= 255;
}

/**
 * Validate and trim a non-empty bearer/sync token.
 * @param {unknown} rawToken
 * @param {{ message?: string, createError?: (message: string) => Error }} [options]
 * @returns {string}
 */
export function validateToken(
  rawToken,
  { message = "Bearer token is required.", createError } = {},
) {
  if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
    throw createError ? createError(message) : new Error(message);
  }
  if (/[\r\n]/.test(rawToken)) {
    const crlfMessage = "Token must not contain CR or LF characters.";
    throw createError ? createError(crlfMessage) : new Error(crlfMessage);
  }
  return rawToken.trim();
}

/**
 * Generate a unique idempotency / mutation ID using Web Crypto with safe fallback.
 * @param {string} [prefix]
 * @returns {string}
 */
export function generateMutationId(prefix = "") {
  let id;
  if (typeof globalThis.crypto?.randomUUID === "function") {
    id = globalThis.crypto.randomUUID();
  } else if (typeof globalThis.crypto?.getRandomValues === "function") {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  } else {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return prefix ? `${prefix}${id}` : id;
}
