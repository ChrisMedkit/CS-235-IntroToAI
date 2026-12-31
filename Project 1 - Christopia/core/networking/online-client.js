// Opt-in Online client for Christopia Release D.
// Loopback http/https only (default http://127.0.0.1:8787), memory-only bearer token,
// no redirects/cache/cookies, abort and ignore stale responses on disconnect/logout/logoutAll.
// Deliberate opt-in encrypted journal-vault sync and read-only local migration previews.

import { loadRecord, saveRecord } from "../storage/storage.js";

export const DEFAULT_ONLINE_BASE_URL = "http://127.0.0.1:8787";

const ACTION_NAME_RE = /^[a-zA-Z0-9_-]+$/;
import {
  isPlainObject,
  isValidVault,
  MIN_REMOTE_PBKDF2_ITERATIONS,
  MAX_VAULT_BYTES,
} from "../../shared/contracts/journal-vault.js";
import { isLoopbackHostname } from "../../shared/utilities/guards.js";
export { isValidVault, isLoopbackHostname };

const UTF8_ENCODER = new TextEncoder();

function vaultsEqual(a, b) {
  return (
    a.salt === b.salt &&
    (a.iterations ?? undefined) === (b.iterations ?? undefined) &&
    a.check.iv === b.check.iv &&
    a.check.data === b.check.data &&
    a.pages.iv === b.pages.iv &&
    a.pages.data === b.pages.data
  );
}

/**
 * Validate and normalize an Online server base URL.
 * Allows loopback http:// or https:// only (localhost, 127.x.y.z, [::1]).
 * Rejects non-loopback hosts, embedded credentials, query strings, and fragments.
 * @param {string} [rawUrl]
 * @returns {string}
 */
export function validateOnlineBaseUrl(rawUrl = DEFAULT_ONLINE_BASE_URL) {
  if (rawUrl === undefined || rawUrl === null) {
    return DEFAULT_ONLINE_BASE_URL;
  }
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new Error("Server URL must be a non-empty loopback URL.");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Server URL is not a valid URL.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Server URL must not contain embedded credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("Server URL must not contain query parameters or fragments.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Server URL must use loopback http:// or https://.");
  }
  if (!isLoopbackHostname(parsed.hostname)) {
    throw new Error(
      "Server URL must use a loopback host (localhost, 127.0.0.1, or [::1]).",
    );
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

function createAbortError(message = "Request aborted.") {
  if (typeof DOMException === "function") {
    return new DOMException(message, "AbortError");
  }
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

function createCodedError(message, code, extra = {}) {
  const err = new Error(message);
  err.code = code;
  return Object.assign(err, extra);
}

/**
 * Create a memory-only Online client for POST /online/<action>.
 * Never persists tokens or credentials; rejects redirects, caches, and cookies;
 * aborts and ignores stale responses on disconnect, logout, or logoutAll.
 * @param {{ fetchImpl?: typeof fetch, onAuthInvalidated?: (info: { status: number, code: string, action: string }) => void }} [options]
 */
export function createOnlineClient({ fetchImpl, onAuthInvalidated } = {}) {
  let connectionGen = 0;
  let baseUrl = DEFAULT_ONLINE_BASE_URL;
  let token = "";
  const activeControllers = new Set();

  function abortAllInFlight() {
    for (const controller of activeControllers) {
      try {
        controller.abort();
      } catch {
        // Ignore abort errors from already-settled controllers.
      }
    }
    activeControllers.clear();
  }

  function connect(nextBaseUrl = DEFAULT_ONLINE_BASE_URL) {
    const normalized = validateOnlineBaseUrl(nextBaseUrl);
    connectionGen += 1;
    abortAllInFlight();
    token = "";
    baseUrl = normalized;
    return normalized;
  }

  function disconnect() {
    connectionGen += 1;
    abortAllInFlight();
    token = "";
    baseUrl = DEFAULT_ONLINE_BASE_URL;
  }

  function getBaseUrl() {
    return baseUrl;
  }

  function isSignedIn() {
    return typeof token === "string" && token.length > 0;
  }

  async function request(action, body = {}) {
    if (typeof action !== "string" || !ACTION_NAME_RE.test(action)) {
      throw new Error("Action name must be a non-empty alphanumeric, dash, or underscore string.");
    }
    const fn = fetchImpl ?? globalThis.fetch;
    if (typeof fn !== "function") {
      throw new Error("Fetch API is unavailable.");
    }

    const payload = JSON.stringify(body === undefined ? {} : body);
    const authenticating = action === "login" || action === "register" || action === "recover";
    const isLogout = action === "logout" || action === "logoutAll";
    // Invalidate older account responses, even when a transport ignores abort.
    // Let any pending sign-out reach the server before its result is ignored.
    if (authenticating) {
      connectionGen += 1;
      token = "";
    }
    const activeToken = token;

    if (isLogout) {
      // Invalidate any prior in-flight requests and drop the memory bearer immediately.
      connectionGen += 1;
      abortAllInFlight();
      token = "";
    }

    const myGen = connectionGen;
    const controller = new AbortController();
    activeControllers.add(controller);

    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (activeToken) {
      headers.Authorization = `Bearer ${activeToken}`;
    }

    try {
      let res;
      try {
        res = await fn(`${baseUrl}/online/${action}`, {
          method: "POST",
          headers,
          body: payload,
          redirect: "error",
          cache: "no-store",
          credentials: "omit",
          signal: controller.signal,
        });
      } catch (err) {
        if (myGen !== connectionGen || err?.name === "AbortError") {
          throw err?.name === "AbortError" ? err : createAbortError();
        }
        throw createCodedError(
          `Offline or unable to reach server: ${err?.message || "network error"}`,
          "OFFLINE",
          { cause: err },
        );
      }

      if (myGen !== connectionGen) {
        throw createAbortError();
      }
      if (res.redirected || (res.status >= 300 && res.status < 400)) {
        throw new Error("Redirects are not allowed.");
      }

      let data = null;
      let jsonError = false;
      try {
        data = await res.json();
      } catch {
        jsonError = true;
      }

      if (myGen !== connectionGen) {
        throw createAbortError();
      }

      if (!res.ok) {
        const code = (data && typeof data === "object" && data.error) || `HTTP_${res.status}`;
        if (!authenticating && !isLogout && (res.status === 401 || code === "account_suspended")) {
          token = "";
          connectionGen += 1;
          activeControllers.delete(controller);
          abortAllInFlight();
          if (typeof onAuthInvalidated === "function") {
            try {
              onAuthInvalidated({ status: res.status, code, action });
            } catch {
              // Ignore observer errors so original HTTP error still propagates.
            }
          }
        }
        const msg =
          (data && typeof data === "object" && (data.message || data.error)) ||
          `Request failed (HTTP ${res.status}).`;
        throw createCodedError(String(msg), code, {
          status: res.status,
          data,
        });
      }

      if (jsonError || data === null || typeof data !== "object") {
        throw new Error("Invalid JSON response from server.");
      }

      if (action === "login" || action === "register") {
        if (typeof data.token !== "string" || !data.token.trim() || /[\r\n]/.test(data.token)) {
          throw new Error("Invalid session response from server.");
        }
        token = data.token;
      }

      return data;
    } finally {
      activeControllers.delete(controller);
    }
  }

  return {
    connect,
    request,
    disconnect,
    getBaseUrl,
    isSignedIn,
  };
}

function assertSignedInClient(client, opLabel) {
  if (!client || typeof client.request !== "function") {
    throw new TypeError(`${opLabel} requires a valid online client.`);
  }
  if (typeof client.isSignedIn === "function" && !client.isSignedIn()) {
    throw createCodedError(
      "Sign in before syncing your encrypted journal vault.",
      "UNAUTHENTICATED",
    );
  }
}

/**
 * Deliberate opt-in upload of the existing encrypted local journal-vault.
 * Reads only "journal-vault" via storage.js; never touches plaintext or conflict-store.
 * @param {ReturnType<typeof createOnlineClient>} client
 * @param {string|number|null} expectedRevision
 */
export async function uploadVault(client, expectedRevision) {
  assertSignedInClient(client, "uploadVault");
  if (expectedRevision === undefined) {
    throw new TypeError("uploadVault requires expectedRevision (pass null or 0 for initial upload).");
  }

  const local = await loadRecord("journal-vault", null, { validate: isValidVault });
  if (local.status === "blocked") {
    throw createCodedError(
      "Local storage is blocked; cannot read journal vault.",
      "STORAGE_BLOCKED",
    );
  }
  if (local.status === "missing") {
    throw createCodedError(
      "No local journal vault exists to upload.",
      "VAULT_MISSING",
    );
  }
  if (local.status === "corrupt" || local.status === "invalid") {
    throw createCodedError(
      "Local journal vault is damaged or invalid; refusing to upload.",
      "VAULT_DAMAGED",
    );
  }

  const res = await client.request("social", {
    op: "journalPut",
    vault: local.data,
    expectedRevision,
  });

  return {
    vault: res?.vault ?? local.data,
    revision: res?.revision ?? null,
  };
}

/**
 * Deliberate opt-in download/restore of the encrypted remote journal-vault.
 * Allows clean-device restore while locked, but protects any existing divergent
 * local vault from being overwritten.
 * @param {ReturnType<typeof createOnlineClient>} client
 */
export async function downloadVault(client) {
  assertSignedInClient(client, "downloadVault");

  const remote = await client.request("social", { op: "journalGet" });
  if (!remote || remote.vault === null || remote.vault === undefined) {
    throw createCodedError(
      "No remote journal vault found on the server.",
      "REMOTE_VAULT_MISSING",
    );
  }
  let serializedVault;
  try {
    serializedVault = JSON.stringify(remote.vault);
  } catch {
    serializedVault = "";
  }
  if (
    typeof serializedVault !== "string" ||
    serializedVault.length === 0 ||
    UTF8_ENCODER.encode(serializedVault).byteLength > MAX_VAULT_BYTES ||
    !isValidVault(remote.vault, { minIterations: MIN_REMOTE_PBKDF2_ITERATIONS })
  ) {
    throw createCodedError(
      "Remote journal vault is damaged or has an invalid format.",
      "INVALID_REMOTE_VAULT",
    );
  }

  const local = await loadRecord("journal-vault", null, { validate: isValidVault });
  if (local.status === "blocked") {
    throw createCodedError(
      "Local storage is blocked; cannot inspect or save journal vault.",
      "STORAGE_BLOCKED",
    );
  }
  if (local.status === "corrupt" || local.status === "invalid") {
    throw createCodedError(
      "Existing local journal vault is damaged; refusing to overwrite it.",
      "LOCAL_VAULT_DAMAGED",
    );
  }
  if (local.status === "ok") {
    if (vaultsEqual(local.data, remote.vault)) {
      return {
        vault: local.data,
        revision: remote.revision ?? null,
        localRevision: local.revision,
        restored: false,
        alreadyInSync: true,
      };
    }
    throw createCodedError(
      "Refusing to overwrite existing divergent local journal vault. Back up or clear the local vault before restoring.",
      "DIVERGENT_LOCAL_VAULT",
    );
  }

  const saved = await saveRecord("journal-vault", remote.vault, local.revision);
  return {
    vault: remote.vault,
    revision: remote.revision ?? null,
    localRevision: saved.revision,
    restored: true,
  };
}

function toIsoDate(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return undefined;
  try {
    return new Date(ms).toISOString();
  } catch {
    return undefined;
  }
}

/**
 * Read-only migration preview choices from existing local forum, guestbook, and events.
 * Never touches journal-vault or conflict-store, and never sends anything over the network.
 * @returns {Promise<Array<{id: string, label: string, kind: "forum"|"guestbook"|"events", text: string, title?: string, date?: string}>>}
 */
export async function localChoices() {
  const [forumRes, guestbookRes, eventsRes] = await Promise.all([
    loadRecord("forum", [], { validate: Array.isArray }),
    loadRecord("guestbook", [], { validate: Array.isArray }),
    loadRecord("events", [], { validate: Array.isArray }),
  ]);

  const choices = [];

  if (forumRes.status === "ok") {
    for (const thread of forumRes.data) {
      if (
        !isPlainObject(thread) ||
        typeof thread.id !== "string" ||
        typeof thread.title !== "string" ||
        typeof thread.body !== "string"
      ) {
        continue;
      }
      const item = {
        id: `forum:${thread.id}`,
        label: `Forum: ${thread.title}`,
        kind: "forum",
        text: thread.body,
        title: thread.title,
      };
      const date = toIsoDate(thread.createdAt);
      if (date !== undefined) item.date = date;
      choices.push(item);
    }
  }

  if (guestbookRes.status === "ok") {
    guestbookRes.data.forEach((entry, index) => {
      if (
        !isPlainObject(entry) ||
        typeof entry.name !== "string" ||
        typeof entry.message !== "string"
      ) {
        return;
      }
      const entryId = typeof entry.id === "string" && entry.id.length > 0 ? entry.id : String(index);
      const item = {
        id: `guestbook:${entryId}`,
        label: `Guestbook: ${entry.name}`,
        kind: "guestbook",
        text: entry.message,
      };
      const date = toIsoDate(entry.createdAt);
      if (date !== undefined) item.date = date;
      choices.push(item);
    });
  }

  if (eventsRes.status === "ok") {
    for (const ev of eventsRes.data) {
      if (
        !isPlainObject(ev) ||
        typeof ev.id !== "string" ||
        typeof ev.title !== "string"
      ) {
        continue;
      }
      const textParts = [];
      if (typeof ev.description === "string" && ev.description.length > 0) {
        textParts.push(ev.description);
      }
      if (typeof ev.location === "string" && ev.location.length > 0) {
        textParts.push(`Location: ${ev.location}`);
      }
      const item = {
        id: `events:${ev.id}`,
        label: `Event: ${ev.title}`,
        kind: "events",
        text: textParts.join("\n"),
        title: ev.title,
      };
      const date = toIsoDate(ev.start);
      if (date !== undefined) item.date = date;
      choices.push(item);
    }
  }

  return choices;
}
