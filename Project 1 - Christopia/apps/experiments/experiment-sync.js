// Collaborative experiment synchronization client for Christopia.
// Pure in-memory state with 2s non-overlapping polling, stale-response protection,
// idempotent offline pending mutations, explicit conflict resolution, and strict
// validation of untrusted server payloads. No DOM, no credential storage.

import { FORBIDDEN_KEYS, isPlainObject, generateMutationId } from "../../shared/utilities/guards.js";

const POLL_INTERVAL_MS = 2000;
const VALID_ROLES = new Set(["owner", "editor", "viewer"]);
const GRANT_ROLES = new Set(["viewer", "editor"]);

function createCodedError(message, code, extra = {}) {
  const err = new Error(message);
  err.code = code;
  return Object.assign(err, extra);
}

function validateJsonValue(value, seen = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw createCodedError("Record contains a non-finite number.", "VALIDATION_ERROR");
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      throw createCodedError("Record contains a circular reference.", "VALIDATION_ERROR");
    }
    seen.add(value);
    const out = value.map((item) => {
      if (item === undefined) {
        throw createCodedError("Record array contains undefined.", "VALIDATION_ERROR");
      }
      return validateJsonValue(item, seen);
    });
    seen.delete(value);
    return out;
  }
  if (!isPlainObject(value)) {
    throw createCodedError("Record contains an unsupported non-JSON value.", "VALIDATION_ERROR");
  }
  if (seen.has(value)) {
    throw createCodedError("Record contains a circular reference.", "VALIDATION_ERROR");
  }
  seen.add(value);
  const out = {};
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw createCodedError(`Record contains forbidden key: ${key}`, "VALIDATION_ERROR");
    }
    const entry = value[key];
    if (entry === undefined) {
      throw createCodedError(`Record property "${key}" is undefined.`, "VALIDATION_ERROR");
    }
    out[key] = validateJsonValue(entry, seen);
  }
  seen.delete(value);
  return out;
}

function validateRecord(record) {
  if (!isPlainObject(record)) {
    throw createCodedError("Experiment record must be a plain object.", "VALIDATION_ERROR");
  }
  return validateJsonValue(record);
}

function validateNonEmptyString(value, label) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw createCodedError(`${label} must be a non-empty string.`, "VALIDATION_ERROR");
  }
  return value;
}

function validateRevision(value, label = "revision") {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw createCodedError(`${label} must be a non-negative integer.`, "VALIDATION_ERROR");
  }
  return value;
}

function validateGrants(grants) {
  if (grants === undefined) return [];
  if (!Array.isArray(grants)) {
    throw createCodedError("Snapshot grants must be an array.", "VALIDATION_ERROR");
  }
  return grants.map((grant) => {
    if (!isPlainObject(grant)) {
      throw createCodedError("Grant entry must be a plain object.", "VALIDATION_ERROR");
    }
    for (const key of Object.keys(grant)) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw createCodedError(`Grant entry contains forbidden key: ${key}`, "VALIDATION_ERROR");
      }
    }
    const username = validateNonEmptyString(grant.username, "grant.username");
    if (!GRANT_ROLES.has(grant.role)) {
      throw createCodedError("grant.role must be 'viewer' or 'editor'.", "VALIDATION_ERROR");
    }
    return { username, role: grant.role };
  });
}

function validatePresence(presence) {
  if (presence === undefined) return [];
  if (!Array.isArray(presence)) {
    throw createCodedError("Snapshot presence must be an array.", "VALIDATION_ERROR");
  }
  return presence.map((username) => validateNonEmptyString(username, "presence entry"));
}

function validateSnapshot(raw) {
  if (!isPlainObject(raw)) {
    throw createCodedError("Experiment snapshot must be a plain object.", "VALIDATION_ERROR");
  }
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw createCodedError(`Snapshot contains forbidden key: ${key}`, "VALIDATION_ERROR");
    }
  }
  const id = validateNonEmptyString(raw.id, "snapshot.id");
  if (typeof raw.title !== "string") {
    throw createCodedError("snapshot.title must be a string.", "VALIDATION_ERROR");
  }
  if (!VALID_ROLES.has(raw.role)) {
    throw createCodedError("snapshot.role must be 'owner', 'editor', or 'viewer'.", "VALIDATION_ERROR");
  }
  const owner = validateNonEmptyString(raw.owner, "snapshot.owner");
  const revision = validateRevision(raw.revision, "snapshot.revision");
  const record = validateRecord(raw.record);
  const presence = validatePresence(raw.presence);
  const grants = validateGrants(raw.grants);

  return {
    id,
    title: raw.title,
    role: raw.role,
    owner,
    revision,
    record,
    presence,
    grants,
  };
}

function validateListResponse(raw) {
  if (!isPlainObject(raw) || !Array.isArray(raw.items)) {
    throw createCodedError("List response must contain an items array.", "VALIDATION_ERROR");
  }
  return raw.items.map((item) => {
    if (!isPlainObject(item)) {
      throw createCodedError("List item must be a plain object.", "VALIDATION_ERROR");
    }
    for (const key of Object.keys(item)) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw createCodedError(`List item contains forbidden key: ${key}`, "VALIDATION_ERROR");
      }
    }
    const id = validateNonEmptyString(item.id, "item.id");
    if (typeof item.title !== "string") {
      throw createCodedError("item.title must be a string.", "VALIDATION_ERROR");
    }
    if (!VALID_ROLES.has(item.role)) {
      throw createCodedError("item.role must be 'owner', 'editor', or 'viewer'.", "VALIDATION_ERROR");
    }
    const owner = validateNonEmptyString(item.owner, "item.owner");
    const revision = validateRevision(item.revision, "item.revision");
    return { id, title: item.title, role: item.role, owner, revision };
  });
}

function validateHistoryResponse(raw) {
  if (!isPlainObject(raw) || !Array.isArray(raw.history)) {
    throw createCodedError("History response must contain a history array.", "VALIDATION_ERROR");
  }
  return raw.history.map((entry) => {
    if (!isPlainObject(entry)) {
      throw createCodedError("History entry must be a plain object.", "VALIDATION_ERROR");
    }
    for (const key of Object.keys(entry)) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw createCodedError(`History entry contains forbidden key: ${key}`, "VALIDATION_ERROR");
      }
    }
    const revision = validateRevision(entry.revision, "history.revision");
    const record = validateRecord(entry.record);
    const author = validateNonEmptyString(entry.author, "history.author");
    if (
      typeof entry.updatedAt !== "string" &&
      !(typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt))
    ) {
      throw createCodedError("history.updatedAt must be a string or finite number.", "VALIDATION_ERROR");
    }
    return { revision, record, author, updatedAt: entry.updatedAt };
  });
}

function cloneStateValue(value) {
  if (value === null || value === undefined) return null;
  return validateJsonValue(value);
}

function isAuthError(err) {
  const status = err?.status;
  const code = err?.code;
  return (
    status === 401 ||
    code === "HTTP_401" ||
    code === "UNAUTHORIZED" ||
    code === "unauthorized" ||
    code === "account_suspended"
  );
}

function isRevokedError(err) {
  const status = err?.status;
  const code = err?.code;
  return (
    status === 403 ||
    status === 404 ||
    code === "HTTP_403" ||
    code === "HTTP_404" ||
    code === "FORBIDDEN" ||
    code === "NOT_FOUND" ||
    code === "REVOKED"
  );
}

function isConflictError(err) {
  const status = err?.status;
  const code = err?.code;
  return (
    status === 409 ||
    code === "HTTP_409" ||
    code === "CONFLICT" ||
    code === "REVISION_CONFLICT"
  );
}

function isOfflineError(err) {
  if (err?.code === "OFFLINE" || err?.name === "TypeError") return true;
  const status = err?.status;
  if (status === undefined || status === null) {
    return err?.code !== "VALIDATION_ERROR" && err?.name !== "AbortError";
  }
  return status >= 500 || status === 408 || status === 429;
}

function extractConflictSnapshot(err) {
  const candidate = err?.data?.snapshot ?? err?.data;
  if (!isPlainObject(candidate)) return null;
  try {
    return validateSnapshot(candidate);
  } catch {
    return null;
  }
}

/**
 * Create a collaborative experiment sync controller.
 * @param {{ client: { request: (action: string, body: object) => Promise<any> }, onChange?: (state: object) => void }} options
 */
export function createExperimentSync({ client, onChange } = {}) {
  if (!client || typeof client.request !== "function") {
    throw new TypeError("createExperimentSync requires a client with a request() method.");
  }
  if (onChange !== undefined && typeof onChange !== "function") {
    throw new TypeError("onChange must be a function when provided.");
  }

  let snapshot = null;
  let pending = null;
  let pendingExpectedRevision = null;
  let pendingMutationId = null;
  let hasConflict = false;
  let status = "idle";
  let error = "";

  let destroyed = false;
  let suspended = false;
  let pollTimer = null;
  let inFlightCount = 0;
  let saveInFlight = false;
  let sessionGen = 0;
  let pollGen = 0;
  let writeGen = 0;

  function getState() {
    return {
      snapshot: snapshot ? validateSnapshot(snapshot) : null,
      pending: pending ? cloneStateValue(pending) : null,
      status,
      error,
    };
  }

  function emit() {
    if (destroyed || !onChange) return;
    onChange(getState());
  }

  function clearPollTimer() {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function schedulePoll() {
    clearPollTimer();
    if (destroyed || suspended || !snapshot || status === "revoked" || status === "auth_expired") {
      return;
    }
    const scheduledSessionGen = sessionGen;
    const scheduledPollGen = pollGen;
    pollTimer = setTimeout(() => {
      pollTimer = null;
      if (
        destroyed ||
        suspended ||
        scheduledSessionGen !== sessionGen ||
        scheduledPollGen !== pollGen
      ) {
        return;
      }
      void runPollTick();
    }, POLL_INTERVAL_MS);
  }

  function assertAlive() {
    if (destroyed) {
      throw createCodedError("Experiment sync has been destroyed.", "DESTROYED");
    }
  }

  function assertNoPendingSwitch() {
    if (pending !== null) {
      throw createCodedError(
        "Cannot switch experiments while local changes are pending.",
        "PENDING_CHANGES",
      );
    }
  }

  function applyAuthExpired(err) {
    sessionGen += 1;
    pollGen += 1;
    writeGen += 1;
    clearPollTimer();
    snapshot = null;
    pending = null;
    pendingExpectedRevision = null;
    pendingMutationId = null;
    hasConflict = false;
    status = "auth_expired";
    error = err?.message || "Session expired or account suspended. Sign in again to continue.";
    emit();
  }

  function applyRevoked(err) {
    sessionGen += 1;
    pollGen += 1;
    writeGen += 1;
    clearPollTimer();
    snapshot = null;
    pending = null;
    pendingExpectedRevision = null;
    pendingMutationId = null;
    hasConflict = false;
    status = "revoked";
    error = err?.message || "Access revoked or experiment not found.";
    emit();
  }

  function handleRequestError(err, { isSave = false } = {}) {
    if (isAuthError(err)) {
      applyAuthExpired(err);
      return;
    }
    if (isRevokedError(err)) {
      applyRevoked(err);
      return;
    }
    if (isSave && isConflictError(err)) {
      const remoteSnap = extractConflictSnapshot(err);
      if (remoteSnap) {
        snapshot = remoteSnap;
      }
      hasConflict = true;
      status = "conflict";
      error = err?.message || "Revision conflict.";
      emit();
      return;
    }
    if (isOfflineError(err)) {
      status = "offline";
      error = err?.message || "Offline or unable to reach server.";
      emit();
      return;
    }
    if (isSave) {
      // Non-retryable save failure (e.g., 400/422/VALIDATION_ERROR): drop pending so polls don't retry forever.
      pending = null;
      pendingExpectedRevision = null;
      pendingMutationId = null;
      hasConflict = false;
    }
    status = hasConflict ? "conflict" : snapshot ? "live" : "idle";
    error = err?.message || "Request failed.";
    emit();
  }

  async function executeSaveMutation(targetId, recordToSave, expectedRevision, mutationId) {
    const mySessionGen = sessionGen;
    inFlightCount += 1;
    try {
      const raw = await client.request("experiments", {
        op: "save",
        id: targetId,
        record: recordToSave,
        expectedRevision,
        mutationId,
      });
      if (destroyed || mySessionGen !== sessionGen) {
        throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
      }
      const validated = validateSnapshot(raw);
      snapshot = validated;
      if (mutationId === pendingMutationId) {
        pending = null;
        pendingExpectedRevision = null;
        pendingMutationId = null;
        hasConflict = false;
        status = "live";
        error = "";
      }
      emit();
      return validated;
    } catch (err) {
      if (destroyed || mySessionGen !== sessionGen || err?.code === "STALE_RESPONSE") {
        throw err;
      }
      handleRequestError(err, { isSave: true });
      throw err;
    } finally {
      inFlightCount -= 1;
    }
  }

  async function executeRefresh({ fromPoll = false } = {}) {
    if (!snapshot) return null;
    if (saveInFlight) {
      if (fromPoll) return null;
      throw createCodedError("A save operation is already in progress.", "SAVE_IN_PROGRESS");
    }
    const mySessionGen = sessionGen;
    const myPollGen = pollGen;
    const targetId = snapshot.id;

    if (pending !== null && !hasConflict && status !== "conflict") {
      const pinnedRevision =
        pendingExpectedRevision !== null ? pendingExpectedRevision : snapshot.revision;
      saveInFlight = true;
      try {
        return await executeSaveMutation(
          targetId,
          pending,
          pinnedRevision,
          pendingMutationId,
        );
      } catch (err) {
        if (fromPoll) return null;
        throw err;
      } finally {
        saveInFlight = false;
      }
    }

    const myWriteGen = writeGen;
    inFlightCount += 1;
    try {
      const raw = await client.request("experiments", {
        op: "get",
        id: targetId,
      });
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myWriteGen !== writeGen ||
        (fromPoll && (suspended || myPollGen !== pollGen))
      ) {
        if (fromPoll) return null;
        throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
      }
      const validated = validateSnapshot(raw);
      if (snapshot && validated.revision < snapshot.revision) {
        if (fromPoll) return null;
        throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
      }
      snapshot = validated;
      if (hasConflict) {
        status = "conflict";
        if (!error) error = "Revision conflict.";
      } else if (pending === null) {
        status = "live";
        error = "";
      }
      emit();
      return validated;
    } catch (err) {
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myWriteGen !== writeGen ||
        (fromPoll && (suspended || myPollGen !== pollGen)) ||
        err?.code === "STALE_RESPONSE"
      ) {
        if (fromPoll) return null;
        throw err;
      }
      handleRequestError(err, { isSave: false });
      if (fromPoll) return null;
      throw err;
    } finally {
      inFlightCount -= 1;
    }
  }

  async function runPollTick() {
    if (destroyed || suspended || !snapshot || status === "revoked" || status === "auth_expired") {
      return;
    }
    if (inFlightCount > 0) {
      schedulePoll();
      return;
    }
    await executeRefresh({ fromPoll: true });
    schedulePoll();
  }

  async function open(id) {
    assertAlive();
    assertNoPendingSwitch();
    const targetId = validateNonEmptyString(id, "id");

    sessionGen += 1;
    pollGen += 1;
    clearPollTimer();
    const mySessionGen = sessionGen;
    inFlightCount += 1;

    try {
      const raw = await client.request("experiments", { op: "get", id: targetId });
      if (destroyed || mySessionGen !== sessionGen) {
        throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
      }
      const validated = validateSnapshot(raw);
      snapshot = validated;
      pending = null;
      pendingExpectedRevision = null;
      pendingMutationId = null;
      hasConflict = false;
      writeGen += 1;
      status = "live";
      error = "";
      emit();
      schedulePoll();
      return validated;
    } catch (err) {
      if (destroyed || mySessionGen !== sessionGen || err?.code === "STALE_RESPONSE") {
        throw err;
      }
      if (isAuthError(err)) {
        applyAuthExpired(err);
      } else if (isRevokedError(err)) {
        applyRevoked(err);
      } else if (isOfflineError(err)) {
        snapshot = null;
        pending = null;
        pendingExpectedRevision = null;
        pendingMutationId = null;
        hasConflict = false;
        status = "offline";
        error = err?.message || "Offline or unable to reach server.";
        emit();
      } else {
        status = snapshot ? "live" : "idle";
        error = err?.message || "Failed to open experiment.";
        emit();
      }
      throw err;
    } finally {
      inFlightCount -= 1;
    }
  }

  async function create(title, record) {
    assertAlive();
    assertNoPendingSwitch();
    const validTitle = validateNonEmptyString(title, "title");
    const validRecord = validateRecord(record);
    const mutationId = generateMutationId();

    sessionGen += 1;
    pollGen += 1;
    clearPollTimer();
    const mySessionGen = sessionGen;
    inFlightCount += 1;

    try {
      const raw = await client.request("experiments", {
        op: "create",
        title: validTitle,
        record: validRecord,
        mutationId,
      });
      if (destroyed || mySessionGen !== sessionGen) {
        throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
      }
      const validated = validateSnapshot(raw);
      snapshot = validated;
      pending = null;
      pendingExpectedRevision = null;
      pendingMutationId = null;
      hasConflict = false;
      writeGen += 1;
      status = "live";
      error = "";
      emit();
      schedulePoll();
      return validated;
    } catch (err) {
      if (destroyed || mySessionGen !== sessionGen || err?.code === "STALE_RESPONSE") {
        throw err;
      }
      handleRequestError(err, { isSave: false });
      throw err;
    } finally {
      inFlightCount -= 1;
    }
  }

  async function list() {
    assertAlive();
    const mySessionGen = sessionGen;
    try {
      const raw = await client.request("experiments", { op: "list" });
      if (destroyed || mySessionGen !== sessionGen) {
        throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
      }
      return validateListResponse(raw);
    } catch (err) {
      if (!destroyed && mySessionGen === sessionGen) {
        if (isAuthError(err)) applyAuthExpired(err);
        else if (isRevokedError(err)) applyRevoked(err);
      }
      throw err;
    }
  }

  async function save(record, baseRevision = snapshot?.revision) {
    assertAlive();
    if (!snapshot) {
      throw createCodedError("No experiment is currently open.", "NO_EXPERIMENT");
    }
    if (hasConflict || status === "conflict") {
      throw createCodedError(
        "Resolve the current conflict before saving.",
        "CONFLICT_PENDING",
      );
    }
    if (status === "auth_expired") {
      throw createCodedError("Session expired. Sign in again before saving.", "UNAUTHORIZED");
    }
    if (status === "revoked") {
      throw createCodedError("Experiment access has been revoked.", "REVOKED");
    }
    if (saveInFlight) {
      throw createCodedError("A save operation is already in progress.", "SAVE_IN_PROGRESS");
    }
    const validRecord = validateRecord(record);
    const expectedRevision = validateRevision(baseRevision, "baseRevision");

    const reuseMutationId =
      pending !== null &&
      pendingMutationId !== null &&
      pendingExpectedRevision === expectedRevision &&
      JSON.stringify(validRecord) === JSON.stringify(pending);

    writeGen += 1;
    pending = validRecord;
    pendingExpectedRevision = expectedRevision;
    if (!reuseMutationId) {
      pendingMutationId = generateMutationId();
    }
    status = "saving";
    error = "";
    emit();

    saveInFlight = true;
    try {
      return await executeSaveMutation(
        snapshot.id,
        pending,
        pendingExpectedRevision,
        pendingMutationId,
      );
    } finally {
      saveInFlight = false;
    }
  }

  async function history() {
    assertAlive();
    if (!snapshot) {
      throw createCodedError("No experiment is currently open.", "NO_EXPERIMENT");
    }
    const mySessionGen = sessionGen;
    try {
      const raw = await client.request("experiments", {
        op: "history",
        id: snapshot.id,
      });
      if (destroyed || mySessionGen !== sessionGen) {
        throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
      }
      return validateHistoryResponse(raw);
    } catch (err) {
      if (!destroyed && mySessionGen === sessionGen) {
        if (isAuthError(err)) applyAuthExpired(err);
        else if (isRevokedError(err)) applyRevoked(err);
      }
      throw err;
    }
  }

  async function grant(to, role) {
    assertAlive();
    if (!snapshot) {
      throw createCodedError("No experiment is currently open.", "NO_EXPERIMENT");
    }
    const targetUser = validateNonEmptyString(to, "to");
    if (!GRANT_ROLES.has(role)) {
      throw createCodedError("role must be 'viewer' or 'editor'.", "VALIDATION_ERROR");
    }
    const mySessionGen = sessionGen;
    writeGen += 1;
    inFlightCount += 1;
    try {
      const raw = await client.request("experiments", {
        op: "grant",
        id: snapshot.id,
        to: targetUser,
        role,
      });
      if (destroyed || mySessionGen !== sessionGen) {
        throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
      }
      const validated = validateSnapshot(raw);
      snapshot = validated;
      if (!hasConflict && status !== "conflict" && pending === null) {
        status = "live";
        error = "";
      }
      emit();
      return validated;
    } catch (err) {
      if (destroyed || mySessionGen !== sessionGen || err?.code === "STALE_RESPONSE") {
        throw err;
      }
      handleRequestError(err, { isSave: false });
      throw err;
    } finally {
      inFlightCount -= 1;
    }
  }

  async function revoke(to) {
    assertAlive();
    if (!snapshot) {
      throw createCodedError("No experiment is currently open.", "NO_EXPERIMENT");
    }
    const targetUser = validateNonEmptyString(to, "to");
    const mySessionGen = sessionGen;
    writeGen += 1;
    inFlightCount += 1;
    try {
      const raw = await client.request("experiments", {
        op: "revoke",
        id: snapshot.id,
        to: targetUser,
      });
      if (destroyed || mySessionGen !== sessionGen) {
        throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
      }
      const validated = validateSnapshot(raw);
      snapshot = validated;
      if (!hasConflict && status !== "conflict" && pending === null) {
        status = "live";
        error = "";
      }
      emit();
      return validated;
    } catch (err) {
      if (destroyed || mySessionGen !== sessionGen || err?.code === "STALE_RESPONSE") {
        throw err;
      }
      handleRequestError(err, { isSave: false });
      throw err;
    } finally {
      inFlightCount -= 1;
    }
  }

  async function refresh() {
    assertAlive();
    if (!snapshot) {
      throw createCodedError("No experiment is currently open.", "NO_EXPERIMENT");
    }
    return executeRefresh({ fromPoll: false });
  }

  async function resolve(choice) {
    assertAlive();
    if (choice !== "local" && choice !== "remote") {
      throw createCodedError("resolve() choice must be 'local' or 'remote'.", "VALIDATION_ERROR");
    }
    if (!snapshot || (!hasConflict && status !== "conflict" && pending === null)) {
      throw createCodedError("No conflict or pending change to resolve.", "NO_CONFLICT");
    }
    if (saveInFlight) {
      throw createCodedError("A save operation is already in progress.", "SAVE_IN_PROGRESS");
    }

    const mySessionGen = sessionGen;
    const targetId = snapshot.id;
    writeGen += 1;
    saveInFlight = true;

    try {
      if (choice === "remote") {
        inFlightCount += 1;
        try {
          const raw = await client.request("experiments", {
            op: "get",
            id: targetId,
          });
          if (destroyed || mySessionGen !== sessionGen) {
            throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
          }
          const validated = validateSnapshot(raw);
          snapshot = validated;
          pending = null;
          pendingExpectedRevision = null;
          pendingMutationId = null;
          hasConflict = false;
          status = "live";
          error = "";
          emit();
          return validated;
        } catch (err) {
          if (destroyed || mySessionGen !== sessionGen || err?.code === "STALE_RESPONSE") {
            throw err;
          }
          handleRequestError(err, { isSave: false });
          throw err;
        } finally {
          inFlightCount -= 1;
        }
      }

      // choice === "local": fetch latest revision if needed, then save pending explicitly.
      inFlightCount += 1;
      let latestRevision = snapshot.revision;
      try {
        const rawLatest = await client.request("experiments", {
          op: "get",
          id: targetId,
        });
        if (destroyed || mySessionGen !== sessionGen) {
          throw createCodedError("Stale response ignored.", "STALE_RESPONSE");
        }
        const validatedLatest = validateSnapshot(rawLatest);
        snapshot = validatedLatest;
        latestRevision = validatedLatest.revision;
      } catch (err) {
        if (destroyed || mySessionGen !== sessionGen || err?.code === "STALE_RESPONSE") {
          throw err;
        }
        handleRequestError(err, { isSave: false });
        throw err;
      } finally {
        inFlightCount -= 1;
      }

      pendingExpectedRevision = latestRevision;
      hasConflict = false;
      pendingMutationId = generateMutationId();
      status = "saving";
      error = "";
      emit();

      return await executeSaveMutation(targetId, pending, latestRevision, pendingMutationId);
    } finally {
      saveInFlight = false;
    }
  }

  function suspend() {
    if (destroyed) return;
    suspended = true;
    pollGen += 1;
    clearPollTimer();
  }

  function resume() {
    if (destroyed || !suspended) return;
    suspended = false;
    if (snapshot && status !== "revoked" && status !== "auth_expired") {
      void runPollTick();
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    suspended = true;
    sessionGen += 1;
    pollGen += 1;
    writeGen += 1;
    clearPollTimer();
    snapshot = null;
    pending = null;
    pendingExpectedRevision = null;
    pendingMutationId = null;
    hasConflict = false;
    status = "idle";
    error = "";
  }

  return {
    open,
    create,
    list,
    save,
    history,
    grant,
    revoke,
    refresh,
    resolve,
    suspend,
    resume,
    destroy,
    getState,
  };
}
