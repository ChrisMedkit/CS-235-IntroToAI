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

let syncQueue = Promise.resolve();

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isLoopbackHostname(hostname) {
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || lower === "::1" || lower === "[::1]") return true;
  const ipv4 = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!ipv4) return false;
  return Number(ipv4[1]) <= 255 && Number(ipv4[2]) <= 255 && Number(ipv4[3]) <= 255;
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
  if (typeof token !== "string" || token.trim().length === 0) {
    throw new DriveError("VALIDATION_ERROR", "Sync token must be a non-empty string.");
  }
  return token.trim();
}

function generateMutationId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function validateUntrustedJson(value, seen) {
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
      return validateUntrustedJson(entry, seen);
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
    out[key] = validateUntrustedJson(entry, seen);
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
  const cleanRecord = item.record === null ? null : validateUntrustedJson(item.record, new Set());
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

async function requestJson(url, { method, token, body }) {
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
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetchFn(url, init);
  } catch (err) {
    throw new DriveError("SYNC_NETWORK_ERROR", "Drive sync network request failed.", { cause: err });
  }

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
    throw new DriveError("VALIDATION_ERROR", "Drive sync server returned invalid JSON.", { cause: err });
  }
  return { status: res.status, data };
}

async function fetchRemoteFiles(baseUrl, token) {
  const { data } = await requestJson(`${baseUrl}/files`, { method: "GET", token });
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

async function putRemoteFile(baseUrl, token, id, payload) {
  const res = await requestJson(`${baseUrl}/files/${encodeURIComponent(id)}`, {
    method: "PUT",
    token,
    body: payload,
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

async function uploadItemWithDurableMutation({ baseUrl, token, serverKey, meta, item, expectedRevision }) {
  const mutationId = generateMutationId();
  meta.pendingMutations[item.id] = {
    itemId: item.id,
    mutationId,
    expectedRevision,
    localRevision: item.revision,
    item,
  };
  await putSyncMeta(serverKey, meta);

  const result = await putRemoteFile(baseUrl, token, item.id, {
    expectedRevision,
    mutationId,
    item,
  });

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

async function runSyncOnce(baseUrl, token) {
  const serverKey = baseUrl;
  let uploaded = 0;
  let downloaded = 0;
  let conflicts = 0;

  let meta = await getSyncMeta(serverKey);

  // 1. Replay any unacknowledged mutations from prior interrupted/lost-ack runs.
  const pendingList = topologicalSort(Object.values(meta.pendingMutations), (p) => p.item);
  for (const pending of pendingList) {
    const res = await putRemoteFile(baseUrl, token, pending.itemId, {
      expectedRevision: pending.expectedRevision,
      mutationId: pending.mutationId,
      item: pending.item,
    });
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
  let remoteEntries = await fetchRemoteFiles(baseUrl, token);
  const orderedRemote = topologicalSort(remoteEntries, (e) => e.item);
  let localItems = await list();
  let localById = new Map(localItems.map((i) => [i.id, i]));

  let didApplyRemote = false;
  for (const remoteEntry of orderedRemote) {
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
    conflicts += 1 + applied.renamedCount;
    downloaded += 1;
    didApplyRemote = true;
  }

  if (didApplyRemote) {
    localItems = await list();
    localById = new Map(localItems.map((i) => [i.id, i]));
    meta = await getSyncMeta(serverKey);
  }

  // 3. Upload local creates, edits, and any newly generated conflict copies in parent-first order.
  const orderedLocal = topologicalSort(localItems);
  for (const localItem of orderedLocal) {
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
    });

    if (!uploadRes.conflict) {
      uploaded += 1;
      continue;
    }

    // Handle 409 stale revision from concurrent edit between GET and PUT.
    remoteEntries = await fetchRemoteFiles(baseUrl, token);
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

    const applied = await applySyncedUpdate({
      serverKey,
      remoteItem: latestRemote.item,
      serverRevision: latestRemote.revision,
      conflictCopy: localItem,
    });
    meta = applied.meta;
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
 * @param {{baseUrl: string, token: string}} options
 * @returns {Promise<{uploaded: number, downloaded: number, conflicts: number}>}
 */
export async function syncDrive(options) {
  if (!isPlainObject(options)) {
    throw new DriveError("VALIDATION_ERROR", "syncDrive() requires an options object.");
  }
  const baseUrl = validateAndNormalizeBaseUrl(options.baseUrl);
  const token = validateToken(options.token);

  const run = syncQueue.then(() => runSyncOnce(baseUrl, token));
  syncQueue = run.catch(() => {});
  return run;
}
