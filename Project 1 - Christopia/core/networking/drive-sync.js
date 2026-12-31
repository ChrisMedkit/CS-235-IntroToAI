// Opt-in async Drive synchronization with durable per-server metadata,
// idempotent mutation retries, conflict-copy preservation, and untrusted record validation.
// No DOM, no external dependencies, no service worker caching.

import {
  DriveError,
  list,
  getSyncMeta,
  putSyncMeta,
  applySyncedUpdate,
} from "../storage/drive-store.js";
import {
  isPlainObject,
  isLoopbackHostname,
  validateToken as validateBaseToken,
  generateMutationId,
} from "../../shared/utilities/guards.js";

let syncQueue = Promise.resolve();

const MAX_RECORD_DEPTH = 32;
const MAX_RECORD_NODES = 10_000;
const FORBIDDEN_TYPES = new Set(["journal", "forum", "events", "friends", "guestbook", "online"]);

function createAbortError(message = "Drive sync aborted.") {
  if (typeof DOMException === "function") {
    return new DOMException(message, "AbortError");
  }
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function validateAndNormalizeBaseUrl(baseUrl) {
  if (typeof baseUrl !== "string" || baseUrl.trim().length === 0) {
    throw new DriveError("VALIDATION_ERROR", "Sync baseUrl must be a non-empty URL string.");
  }
  let parsed;
  try {
    parsed = new URL(baseUrl.trim());
  } catch (err) {
    throw new DriveError("VALIDATION_ERROR", "Sync baseUrl is not a valid URL.", { cause: err });
  }
  if (parsed.username || parsed.password) {
    throw new DriveError("VALIDATION_ERROR", "Sync baseUrl must not contain embedded credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new DriveError("VALIDATION_ERROR", "Sync baseUrl must not contain query parameters or fragments.");
  }
  if (parsed.protocol !== "https:") {
    if (parsed.protocol !== "http:" || !isLoopbackHostname(parsed.hostname)) {
      throw new DriveError(
        "VALIDATION_ERROR",
        "Sync baseUrl must use https:// or loopback http:// (localhost / 127.0.0.1 / [::1]).",
      );
    }
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

function validateToken(token) {
  return validateBaseToken(token, {
    message: "Sync token must be a non-empty string.",
    createError: (msg) => new DriveError("VALIDATION_ERROR", msg),
  });
}

/**
 * Build a durable sync metadata key scoped by normalized baseUrl and optional accountScope.
 * When `accountScope` is omitted or empty, returns the normalized `baseUrl` for backward compatibility.
 * @param {string} baseUrl
 * @param {string} [accountScope]
 * @returns {string}
 */
export function buildSyncServerKey(baseUrl, accountScope = "") {
  const normalizedBaseUrl = validateAndNormalizeBaseUrl(baseUrl);
  if (accountScope === undefined || accountScope === null || accountScope === "") {
    return normalizedBaseUrl;
  }
  if (
    typeof accountScope !== "string" ||
    /[\0\r\n]/.test(accountScope) ||
    accountScope.trim().length === 0 ||
    accountScope.trim().length > 128
  ) {
    throw new DriveError(
      "VALIDATION_ERROR",
      "Sync accountScope must be a safe non-empty string (<= 128 chars).",
    );
  }
  return `${normalizedBaseUrl}#scope:${encodeURIComponent(accountScope.trim())}`;
}

function validateUntrustedJson(value, seen, depth = 0, counter = { nodes: 0 }) {
  if (depth > MAX_RECORD_DEPTH) {
    throw new DriveError(
      "VALIDATION_ERROR",
      `Untrusted record exceeds maximum nesting depth (${MAX_RECORD_DEPTH}).`,
    );
  }
  counter.nodes += 1;
  if (counter.nodes > MAX_RECORD_NODES) {
    throw new DriveError(
      "VALIDATION_ERROR",
      `Untrusted record exceeds maximum node count (${MAX_RECORD_NODES}).`,
    );
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new DriveError("VALIDATION_ERROR", "Untrusted record contains non-finite number.");
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      throw new DriveError("VALIDATION_ERROR", "Untrusted record contains circular reference.");
    }
    seen.add(value);
    const copy = value.map((entry) => {
      if (entry === undefined) {
        throw new DriveError("VALIDATION_ERROR", "Untrusted record array contains undefined.");
      }
      return validateUntrustedJson(entry, seen, depth + 1, counter);
    });
    seen.delete(value);
    return copy;
  }
  if (!isPlainObject(value)) {
    throw new DriveError("VALIDATION_ERROR", "Untrusted record contains non-JSON value.");
  }
  if (seen.has(value)) {
    throw new DriveError("VALIDATION_ERROR", "Untrusted record contains circular reference.");
  }
  seen.add(value);
  const out = {};
  for (const key of Object.keys(value)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      throw new DriveError("VALIDATION_ERROR", `Untrusted record contains forbidden key: ${key}`);
    }
    const entry = value[key];
    if (entry === undefined) {
      throw new DriveError("VALIDATION_ERROR", "Untrusted record contains undefined property.");
    }
    out[key] = validateUntrustedJson(entry, seen, depth + 1, counter);
  }
  seen.delete(value);
  return out;
}

function validateServerEntry(entry) {
  if (!isPlainObject(entry)) {
    throw new DriveError("VALIDATION_ERROR", "Server file entry must be a plain object.");
  }
  if (typeof entry.id !== "string" || entry.id.length === 0 || entry.id.includes("\0")) {
    throw new DriveError("VALIDATION_ERROR", "Server file entry has invalid id.");
  }
  if (typeof entry.revision !== "number" || !Number.isInteger(entry.revision) || entry.revision < 1) {
    throw new DriveError("VALIDATION_ERROR", "Server file entry has invalid revision.");
  }
  const item = entry.item;
  if (!isPlainObject(item)) {
    throw new DriveError("VALIDATION_ERROR", "Server file entry item must be a plain object.");
  }
  if (item.id !== entry.id) {
    throw new DriveError("VALIDATION_ERROR", "Server item.id does not match entry.id.");
  }
  if (typeof item.name !== "string" || item.name.trim().length === 0 || item.name.includes("\0")) {
    throw new DriveError("VALIDATION_ERROR", "Server item has invalid name.");
  }
  if (
    item.parentId !== null &&
    (typeof item.parentId !== "string" || item.parentId.length === 0 || item.parentId.includes("\0"))
  ) {
    throw new DriveError("VALIDATION_ERROR", "Server item has invalid parentId.");
  }
  if (item.parentId === item.id) {
    throw new DriveError("CYCLE_DETECTED", "Server item cannot be its own parent.");
  }
  if (item.record !== null && !isPlainObject(item.record)) {
    throw new DriveError("VALIDATION_ERROR", "Server item.record must be null or a plain object.");
  }
  const cleanRecord =
    item.record === null ? null : validateUntrustedJson(item.record, new Set(), 0, { nodes: 0 });
  if (cleanRecord !== null) {
    if (typeof cleanRecord.type === "string" && FORBIDDEN_TYPES.has(cleanRecord.type.trim().toLowerCase())) {
      throw new DriveError(
        "VALIDATION_ERROR",
        `Server item.record type "${cleanRecord.type}" is not allowed in Drive sync.`,
      );
    }
    const recordAppId =
      typeof cleanRecord.appId === "string"
        ? cleanRecord.appId
        : cleanRecord.data && isPlainObject(cleanRecord.data) && typeof cleanRecord.data.appId === "string"
          ? cleanRecord.data.appId
          : "";
    if (recordAppId && FORBIDDEN_TYPES.has(recordAppId.trim().toLowerCase())) {
      throw new DriveError(
        "VALIDATION_ERROR",
        `Server item.record appId "${recordAppId}" is not allowed in Drive sync.`,
      );
    }
  }
  if (typeof item.trashed !== "boolean") {
    throw new DriveError("VALIDATION_ERROR", "Server item.trashed must be a boolean.");
  }
  if (typeof item.revision !== "number" || !Number.isInteger(item.revision) || item.revision < 1) {
    throw new DriveError("VALIDATION_ERROR", "Server item.revision must be a positive integer.");
  }
  if (typeof item.createdAt !== "number" || !Number.isFinite(item.createdAt)) {
    throw new DriveError("VALIDATION_ERROR", "Server item.createdAt must be a finite number.");
  }
  if (typeof item.updatedAt !== "number" || !Number.isFinite(item.updatedAt)) {
    throw new DriveError("VALIDATION_ERROR", "Server item.updatedAt must be a finite number.");
  }
  return {
    id: entry.id,
    revision: entry.revision,
    item: {
      id: item.id,
      name: item.name.trim(),
      parentId: item.parentId,
      record: cleanRecord,
      trashed: item.trashed,
      revision: item.revision,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    },
  };
}

function deepJsonEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepJsonEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.hasOwn(b, k)) return false;
    if (!deepJsonEqual(a[k], b[k])) return false;
  }
  return true;
}

function itemsContentEqual(a, b) {
  return (
    a.name === b.name &&
    a.parentId === b.parentId &&
    Boolean(a.trashed) === Boolean(b.trashed) &&
    deepJsonEqual(a.record, b.record)
  );
}

/**
 * Sort items so parents appear before children; throws CYCLE_DETECTED on cycles.
 * Items whose parentId is not in `items` are treated as roots for ordering.
 */
function topologicalSort(items, getItem = (x) => x) {
  const byId = new Map();
  for (const entry of items) {
    const it = getItem(entry);
    byId.set(it.id, entry);
  }
  const state = new Map(); // 0/undefined = unvisited, 1 = visiting, 2 = visited
  const ordered = [];

  const visit = (entry) => {
    const it = getItem(entry);
    const st = state.get(it.id);
    if (st === 2) return;
    if (st === 1) {
      throw new DriveError("CYCLE_DETECTED", `Folder hierarchy cycle detected at ${it.id}.`);
    }
    state.set(it.id, 1);
    if (it.parentId !== null && byId.has(it.parentId)) {
      visit(byId.get(it.parentId));
    }
    state.set(it.id, 2);
    ordered.push(entry);
  };

  for (const entry of items) {
    visit(entry);
  }
  return ordered;
}

async function requestJson(url, { method, token, body, signal }) {
  throwIfAborted(signal);
  const fetchFn = globalThis.fetch;
  if (typeof fetchFn !== "function") {
    throw new DriveError("SYNC_UNAVAILABLE", "fetch is unavailable in this environment.");
  }
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
  const init = {
    method,
    cache: "no-store",
    redirect: "error",
    credentials: "omit",
    headers,
  };
  if (signal) {
    init.signal = signal;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetchFn(url, init);
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") {
      throw err?.name === "AbortError" ? err : createAbortError();
    }
    throw new DriveError("SYNC_NETWORK_ERROR", "Drive sync network request failed.", { cause: err });
  }
  throwIfAborted(signal);

  if (res.redirected || (res.status >= 300 && res.status < 400)) {
    throw new DriveError("SYNC_HTTP_ERROR", "Drive sync redirects are not allowed.");
  }
  if (res.status === 401 || res.status === 403) {
    throw new DriveError("SYNC_AUTH_ERROR", `Drive sync unauthorized (${res.status}).`);
  }
  if (res.status === 409) {
    return { status: 409, data: null };
  }
  if (!res.ok) {
    throw new DriveError("SYNC_HTTP_ERROR", `Drive sync request failed with status ${res.status}.`);
  }

  let data;
  try {
    data = await res.json();
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") {
      throw err?.name === "AbortError" ? err : createAbortError();
    }
    throw new DriveError("VALIDATION_ERROR", "Drive sync server returned invalid JSON.", { cause: err });
  }
  throwIfAborted(signal);
  return { status: res.status, data };
}

async function fetchRemoteFiles(baseUrl, token, signal) {
  const { data } = await requestJson(`${baseUrl}/files`, { method: "GET", token, signal });
  if (!isPlainObject(data) || !Array.isArray(data.files)) {
    throw new DriveError("VALIDATION_ERROR", "GET /files must return { files: [...] }.");
  }
  const seenIds = new Set();
  const entries = [];
  for (const raw of data.files) {
    const validated = validateServerEntry(raw);
    if (seenIds.has(validated.id)) {
      throw new DriveError("VALIDATION_ERROR", `GET /files returned duplicate id: ${validated.id}`);
    }
    seenIds.add(validated.id);
    entries.push(validated);
  }
  return entries;
}

async function putRemoteFile(baseUrl, token, id, payload, signal) {
  const res = await requestJson(`${baseUrl}/files/${encodeURIComponent(id)}`, {
    method: "PUT",
    token,
    body: payload,
    signal,
  });
  if (res.status === 409) {
    return { conflict: true, entry: null };
  }
  const validated = validateServerEntry(res.data);
  if (validated.id !== id) {
    throw new DriveError("VALIDATION_ERROR", "PUT /files/:id response id mismatch.");
  }
  return { conflict: false, entry: validated };
}

async function uploadItemWithDurableMutation({
  baseUrl,
  token,
  serverKey,
  meta,
  item,
  expectedRevision,
  signal,
}) {
  throwIfAborted(signal);
  const mutationId = generateMutationId();
  meta.pendingMutations[item.id] = {
    itemId: item.id,
    mutationId,
    expectedRevision,
    localRevision: item.revision,
    item,
  };
  await putSyncMeta(serverKey, meta);
  throwIfAborted(signal);

  const result = await putRemoteFile(
    baseUrl,
    token,
    item.id,
    {
      expectedRevision,
      mutationId,
      item,
    },
    signal,
  );
  throwIfAborted(signal);

  if (result.conflict) {
    delete meta.pendingMutations[item.id];
    await putSyncMeta(serverKey, meta);
    return { conflict: true, entry: null };
  }

  meta.items[item.id] = {
    lastSyncedServerRevision: result.entry.revision,
    lastSyncedLocalRevision: item.revision,
  };
  delete meta.pendingMutations[item.id];
  await putSyncMeta(serverKey, meta);
  return { conflict: false, entry: result.entry };
}

function recordAppliedItems(localById, applied) {
  if (Array.isArray(applied.affectedItems)) {
    for (const mutated of applied.affectedItems) {
      localById.set(mutated.id, mutated);
    }
    return;
  }
  if (applied.item) localById.set(applied.item.id, applied.item);
  if (applied.conflictItem) localById.set(applied.conflictItem.id, applied.conflictItem);
}

async function runSyncOnce(baseUrl, token, { signal, accountScope = "" } = {}) {
  throwIfAborted(signal);
  const serverKey = buildSyncServerKey(baseUrl, accountScope);
  let uploaded = 0;
  let downloaded = 0;
  let conflicts = 0;

  let meta = await getSyncMeta(serverKey);
  throwIfAborted(signal);

  // 1. Replay any unacknowledged mutations from prior interrupted/lost-ack runs.
  const pendingList = topologicalSort(Object.values(meta.pendingMutations), (p) => p.item);
  for (const pending of pendingList) {
    throwIfAborted(signal);
    const res = await putRemoteFile(
      baseUrl,
      token,
      pending.itemId,
      {
        expectedRevision: pending.expectedRevision,
        mutationId: pending.mutationId,
        item: pending.item,
      },
      signal,
    );
    throwIfAborted(signal);
    if (res.conflict) {
      delete meta.pendingMutations[pending.itemId];
      await putSyncMeta(serverKey, meta);
    } else {
      meta.items[pending.itemId] = {
        lastSyncedServerRevision: res.entry.revision,
        lastSyncedLocalRevision: pending.localRevision,
      };
      delete meta.pendingMutations[pending.itemId];
      await putSyncMeta(serverKey, meta);
      uploaded += 1;
    }
  }

  // 2. Fetch and validate remote state, then reconcile downloads and divergent edits.
  throwIfAborted(signal);
  let remoteEntries = await fetchRemoteFiles(baseUrl, token, signal);
  const orderedRemote = topologicalSort(remoteEntries, (e) => e.item);
  throwIfAborted(signal);
  let localItems = await list();
  let localById = new Map(localItems.map((i) => [i.id, i]));

  let didApplyRemote = false;
  for (const remoteEntry of orderedRemote) {
    throwIfAborted(signal);
    const { id, revision: serverRev, item: remoteItem } = remoteEntry;
    const localItem = localById.get(id) ?? null;
    const synced = meta.items[id] ?? null;

    if (!localItem) {
      const applied = await applySyncedUpdate({
        serverKey,
        remoteItem,
        serverRevision: serverRev,
      });
      meta = applied.meta;
      recordAppliedItems(localById, applied);
      downloaded += 1;
      conflicts += applied.renamedCount;
      didApplyRemote = true;
      continue;
    }

    const localChanged = !synced || localItem.revision !== synced.lastSyncedLocalRevision;
    const remoteChanged = !synced || serverRev !== synced.lastSyncedServerRevision;

    if (!remoteChanged) continue;

    if (itemsContentEqual(localItem, remoteItem)) {
      meta.items[id] = {
        lastSyncedServerRevision: serverRev,
        lastSyncedLocalRevision: localItem.revision,
      };
      await putSyncMeta(serverKey, meta);
      continue;
    }

    if (!localChanged) {
      const applied = await applySyncedUpdate({
        serverKey,
        remoteItem,
        serverRevision: serverRev,
      });
      meta = applied.meta;
      recordAppliedItems(localById, applied);
      downloaded += 1;
      conflicts += applied.renamedCount;
      didApplyRemote = true;
      continue;
    }

    // Divergent edit: preserve local state as a conflict copy and apply remote state to original id.
    const applied = await applySyncedUpdate({
      serverKey,
      remoteItem,
      serverRevision: serverRev,
      conflictCopy: localItem,
    });
    meta = applied.meta;
    recordAppliedItems(localById, applied);
    conflicts += 1 + applied.renamedCount;
    downloaded += 1;
    didApplyRemote = true;
  }

  if (didApplyRemote) {
    throwIfAborted(signal);
    localItems = await list();
    localById = new Map(localItems.map((i) => [i.id, i]));
    throwIfAborted(signal);
    meta = await getSyncMeta(serverKey);
  }

  // 3. Upload local creates, edits, and any newly generated conflict copies in parent-first order.
  const orderedLocal = topologicalSort(localItems);
  for (const localItem of orderedLocal) {
    throwIfAborted(signal);
    const synced = meta.items[localItem.id] ?? null;
    const needsUpload = !synced || localItem.revision !== synced.lastSyncedLocalRevision;
    if (!needsUpload) continue;

    const expectedRevision = synced ? synced.lastSyncedServerRevision : 0;
    const uploadRes = await uploadItemWithDurableMutation({
      baseUrl,
      token,
      serverKey,
      meta,
      item: localItem,
      expectedRevision,
      signal,
    });

    if (!uploadRes.conflict) {
      uploaded += 1;
      continue;
    }

    // Handle 409 stale revision from concurrent edit between GET and PUT.
    throwIfAborted(signal);
    remoteEntries = await fetchRemoteFiles(baseUrl, token, signal);
    const latestRemote = remoteEntries.find((e) => e.id === localItem.id) ?? null;
    if (!latestRemote) {
      // Unexpected 409 without server record; retry as create if absent.
      const retryRes = await uploadItemWithDurableMutation({
        baseUrl,
        token,
        serverKey,
        meta,
        item: localItem,
        expectedRevision: 0,
        signal,
      });
      if (!retryRes.conflict) {
        uploaded += 1;
        continue;
      }
      throw new DriveError("CONFLICT", `Sync conflict could not be resolved for ${localItem.id}.`);
    }

    if (itemsContentEqual(localItem, latestRemote.item)) {
      meta.items[localItem.id] = {
        lastSyncedServerRevision: latestRemote.revision,
        lastSyncedLocalRevision: localItem.revision,
      };
      await putSyncMeta(serverKey, meta);
      continue;
    }

    throwIfAborted(signal);
    const applied = await applySyncedUpdate({
      serverKey,
      remoteItem: latestRemote.item,
      serverRevision: latestRemote.revision,
      conflictCopy: localItem,
    });
    meta = applied.meta;
    recordAppliedItems(localById, applied);
    conflicts += 1 + applied.renamedCount;
    downloaded += 1;

    if (applied.conflictItem) {
      const conflictUpload = await uploadItemWithDurableMutation({
        baseUrl,
        token,
        serverKey,
        meta,
        item: applied.conflictItem,
        expectedRevision: 0,
        signal,
      });
      if (!conflictUpload.conflict) {
        uploaded += 1;
      }
    }
  }

  return { uploaded, downloaded, conflicts };
}

/**
 * Opt-in async Drive synchronization.
 * @param {{baseUrl: string, token: string, signal?: AbortSignal, accountScope?: string}} options
 * @returns {Promise<{uploaded: number, downloaded: number, conflicts: number}>}
 */
export async function syncDrive(options) {
  if (!isPlainObject(options)) {
    throw new DriveError("VALIDATION_ERROR", "syncDrive() requires an options object.");
  }
  const baseUrl = validateAndNormalizeBaseUrl(options.baseUrl);
  const token = validateToken(options.token);
  const signal = options.signal;
  const accountScope = options.accountScope ?? "";
  buildSyncServerKey(baseUrl, accountScope);
  throwIfAborted(signal);

  const run = syncQueue.then(() => runSyncOnce(baseUrl, token, { signal, accountScope }));
  syncQueue = run.catch(() => {});
  return run;
}
