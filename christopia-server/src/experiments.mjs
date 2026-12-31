import crypto from "node:crypto";
import { LIMITS, validateRecord } from "../../Project 1 - Christopia/shared/contracts/records.js";
import {
  MATH_LAB_IDS as MATH_LAB_ID_LIST,
  CS_LAB_IDS as CS_LAB_ID_LIST,
} from "../../Project 1 - Christopia/shared/contracts/ids.js";
import { CONTROL_CHAR_RE, isPlainObject, RESERVED_USERNAMES, USERNAME_RE } from "./store.mjs";

const LAB_INPUT_CONTROL_CHAR_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

export const MAX_TITLE_LEN = 120;
export const MAX_ID_LEN = 128;
export const MAX_MUTATION_ID_LEN = 128;
export const MAX_EXPERIMENTS = 500;
export const MAX_EXPERIMENTS_PER_OWNER = MAX_EXPERIMENTS;
export const MAX_GLOBAL_EXPERIMENTS = 2000;
export const MAX_HISTORY_PER_EXPERIMENT = 50;
export const MAX_IDEMPOTENCY_PER_EXPERIMENT = 64;
export const MAX_CREATE_IDEMPOTENCY = 256;
export const MAX_CREATE_IDEMPOTENCY_PER_USER = MAX_CREATE_IDEMPOTENCY;
export const MAX_GLOBAL_CREATE_IDEMPOTENCY = 4096;
export const PRESENCE_TTL_MS = 5 * 60 * 1000;

const ALLOWED_RECORD_TYPES = new Set(["matrix", "note", "experiment"]);
const ALLOWED_EXPERIMENT_APPS = new Set(["math-lab", "cs-lab"]);
const ALLOWED_GRANT_ROLES = new Set(["viewer", "editor"]);
const LAB_STATE_KEYS = new Set(["category", "labId", "input", "seed", "index"]);
const MATH_LAB_IDS = new Set(MATH_LAB_ID_LIST);
const CS_LAB_IDS = new Set(CS_LAB_ID_LIST);

export class ExperimentsError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   */
  constructor(status, code, message) {
    super(message);
    this.name = "ExperimentsError";
    this.status = status;
    this.statusCode = status;
    this.code = code;
  }
}

function normalizeUsername(value, label) {
  if (typeof value !== "string") {
    throw new ExperimentsError(400, "invalid_username", `${label} must be a valid username.`);
  }
  const normalized = value.trim().toLowerCase();
  if (!USERNAME_RE.test(normalized) || RESERVED_USERNAMES.has(normalized)) {
    throw new ExperimentsError(400, "invalid_username", `${label} must be a valid username.`);
  }
  return normalized;
}

function assertAllowedKeys(obj, allowedKeys, label) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) {
      throw new ExperimentsError(400, "unexpected_field", `Unexpected field "${key}" in ${label}.`);
    }
  }
}

function validateId(value) {
  if (typeof value !== "string" || CONTROL_CHAR_RE.test(value)) {
    throw new ExperimentsError(400, "invalid_id", "id must be a valid non-empty string.");
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_ID_LEN) {
    throw new ExperimentsError(400, "invalid_id", `id must be 1-${MAX_ID_LEN} characters.`);
  }
  return trimmed;
}

function validateTitle(value) {
  if (typeof value !== "string" || CONTROL_CHAR_RE.test(value)) {
    throw new ExperimentsError(400, "invalid_title", "title must be a valid non-empty string.");
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_TITLE_LEN) {
    throw new ExperimentsError(400, "invalid_title", `title must be 1-${MAX_TITLE_LEN} characters.`);
  }
  return trimmed;
}

function validateMutationId(value) {
  if (typeof value !== "string" || CONTROL_CHAR_RE.test(value)) {
    throw new ExperimentsError(400, "invalid_field", "mutationId must be a valid non-empty string.");
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || value.length > MAX_MUTATION_ID_LEN) {
    throw new ExperimentsError(400, "invalid_field", `mutationId must be 1-${MAX_MUTATION_ID_LEN} characters.`);
  }
  return value;
}

function validateExpectedRevision(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ExperimentsError(400, "invalid_revision", "expectedRevision must be a non-negative safe integer.");
  }
  return value;
}

function validateGrantRole(value) {
  if (typeof value !== "string" || !ALLOWED_GRANT_ROLES.has(value)) {
    throw new ExperimentsError(400, "invalid_role", 'role must be "viewer" or "editor".');
  }
  return value;
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function validateLabSettings(appId, state) {
  if (!isPlainObject(state)) {
    throw new ExperimentsError(400, "invalid_record", `${appId} state must be a plain object.`);
  }
  const keys = Object.keys(state);
  if (keys.length !== LAB_STATE_KEYS.size) {
    throw new ExperimentsError(
      400,
      "invalid_record",
      `${appId} state must contain exact keys: category, labId, input, seed, index.`
    );
  }
  for (const key of keys) {
    if (!LAB_STATE_KEYS.has(key)) {
      throw new ExperimentsError(400, "invalid_record", `${appId} state contains unexpected property "${key}".`);
    }
  }

  const expectedCategory = appId === "math-lab" ? "math" : "cs";
  const validLabIds = appId === "math-lab" ? MATH_LAB_IDS : CS_LAB_IDS;

  if (state.category !== expectedCategory) {
    throw new ExperimentsError(
      400,
      "invalid_record",
      `${appId} state category must be "${expectedCategory}".`
    );
  }
  if (typeof state.labId !== "string" || !validLabIds.has(state.labId)) {
    throw new ExperimentsError(
      400,
      "invalid_record",
      `Invalid ${appId} labId: "${String(state.labId)}".`
    );
  }
  if (typeof state.input !== "string") {
    throw new ExperimentsError(400, "invalid_record", `${appId} state input must be a string.`);
  }
  if (LAB_INPUT_CONTROL_CHAR_RE.test(state.input)) {
    throw new ExperimentsError(400, "invalid_record", `${appId} state input contains disallowed control characters.`);
  }
  if (state.input.length > LIMITS.maxExperimentBytes) {
    throw new ExperimentsError(
      400,
      "invalid_record",
      `${appId} state input exceeds ${LIMITS.maxExperimentBytes} characters.`
    );
  }
  if (typeof state.seed !== "number" || !Number.isSafeInteger(state.seed) || state.seed < 0) {
    throw new ExperimentsError(400, "invalid_record", `${appId} state seed must be a non-negative safe integer.`);
  }
  if (typeof state.index !== "number" || !Number.isSafeInteger(state.index) || state.index < 0) {
    throw new ExperimentsError(400, "invalid_record", `${appId} state index must be a non-negative safe integer.`);
  }
}

export function validateExperimentRecord(record) {
  let validated;
  try {
    validated = validateRecord(record);
  } catch (err) {
    throw new ExperimentsError(400, "invalid_record", err?.message || "Invalid record.");
  }

  if (!ALLOWED_RECORD_TYPES.has(validated.type)) {
    throw new ExperimentsError(
      400,
      "invalid_record",
      `Unsupported record type "${validated.type}"; expected matrix, note, or experiment.`
    );
  }

  if (validated.type === "experiment") {
    const { appId, state } = validated.data;
    if (!ALLOWED_EXPERIMENT_APPS.has(appId)) {
      throw new ExperimentsError(
        400,
        "invalid_record",
        `Experiment appId "${String(appId)}" is not allowed; expected math-lab or cs-lab.`
      );
    }
    validateLabSettings(appId, state);
  }

  return cloneJson(validated);
}

function validateContext(ctx) {
  if (!isPlainObject(ctx)) {
    throw new ExperimentsError(400, "invalid_context", "ctx must be a plain object.");
  }
  if (!isPlainObject(ctx.db)) {
    throw new ExperimentsError(400, "invalid_context", "ctx.db must be a plain object.");
  }
  if (ctx.db.experiments !== undefined && !isPlainObject(ctx.db.experiments)) {
    throw new ExperimentsError(400, "invalid_context", "ctx.db.experiments must be a plain object.");
  }
  const username = normalizeUsername(ctx.username, "ctx.username");
  if (typeof ctx.canShare !== "function") {
    throw new ExperimentsError(400, "invalid_context", "ctx.canShare must be a function.");
  }
  if (!Number.isSafeInteger(ctx.now) || ctx.now < 0) {
    throw new ExperimentsError(400, "invalid_context", "ctx.now must be a non-negative safe integer.");
  }
  return {
    db: ctx.db,
    username,
    canShare: ctx.canShare,
    now: ctx.now,
  };
}

function ensureExperimentsStore(db) {
  if (!isPlainObject(db.experiments)) {
    db.experiments = {};
  }
  if (!isPlainObject(db.experiments.items)) {
    db.experiments.items = {};
  }
  if (!isPlainObject(db.experiments.createIdempotency)) {
    db.experiments.createIdempotency = {};
  }
  return db.experiments;
}

function evictOldestIdempotencyEntry(map, maxEntries, keyFilter = null) {
  const keys = keyFilter ? Object.keys(map).filter(keyFilter) : Object.keys(map);
  while (keys.length >= maxEntries) {
    let oldestKey = keys[0];
    let oldestAt = Infinity;
    for (const k of keys) {
      const at = typeof map[k]?.at === "number" ? map[k].at : 0;
      if (at < oldestAt) {
        oldestAt = at;
        oldestKey = k;
      }
    }
    delete map[oldestKey];
    const idx = keys.indexOf(oldestKey);
    if (idx !== -1) keys.splice(idx, 1);
  }
}

function evictOldestCreateIdempotencyForUser(store, username) {
  const prefix = `${username}:`;
  evictOldestIdempotencyEntry(store.createIdempotency, MAX_CREATE_IDEMPOTENCY_PER_USER, (k) =>
    k.startsWith(prefix)
  );

  // Guard global size without letting one user wipe another user's isolated quota.
  while (Object.keys(store.createIdempotency).length >= MAX_GLOBAL_CREATE_IDEMPOTENCY) {
    const counts = new Map();
    for (const k of Object.keys(store.createIdempotency)) {
      const sep = k.indexOf(":");
      const owner = sep === -1 ? "" : k.slice(0, sep);
      counts.set(owner, (counts.get(owner) ?? 0) + 1);
    }
    let topOwner = username;
    let topCount = -1;
    for (const [owner, count] of counts) {
      if (count > topCount) {
        topCount = count;
        topOwner = owner;
      }
    }
    const targetPrefix = `${topOwner}:`;
    const candidates = Object.keys(store.createIdempotency).filter((k) => k.startsWith(targetPrefix));
    if (candidates.length === 0) break;
    let oldestKey = candidates[0];
    let oldestAt = Infinity;
    for (const k of candidates) {
      const at = typeof store.createIdempotency[k]?.at === "number" ? store.createIdempotency[k].at : 0;
      if (at < oldestAt) {
        oldestAt = at;
        oldestKey = k;
      }
    }
    delete store.createIdempotency[oldestKey];
  }
}

function findOldestExperimentKeyForOwner(store, owner) {
  let oldestKey = null;
  let oldestUpdatedAt = Infinity;
  for (const [k, exp] of Object.entries(store.items)) {
    if (!isPlainObject(exp) || exp.owner !== owner) continue;
    const updatedAt = typeof exp.updatedAt === "number" ? exp.updatedAt : 0;
    if (updatedAt < oldestUpdatedAt) {
      oldestUpdatedAt = updatedAt;
      oldestKey = k;
    }
  }
  return oldestKey;
}

function enforceExperimentQuotaForCreate(store, owner) {
  let ownerKeys = 0;
  let totalKeys = 0;
  for (const exp of Object.values(store.items)) {
    totalKeys += 1;
    if (isPlainObject(exp) && exp.owner === owner) {
      ownerKeys += 1;
    }
  }

  while (ownerKeys >= MAX_EXPERIMENTS_PER_OWNER) {
    const oldestOwnerKey = findOldestExperimentKeyForOwner(store, owner);
    if (oldestOwnerKey === null) break;
    delete store.items[oldestOwnerKey];
    ownerKeys -= 1;
    totalKeys -= 1;
  }

  while (totalKeys >= MAX_GLOBAL_EXPERIMENTS) {
    const oldestOwnerKey = findOldestExperimentKeyForOwner(store, owner);
    if (oldestOwnerKey === null) {
      throw new ExperimentsError(
        413,
        "experiment_limit_exceeded",
        "Global experiment storage limit reached."
      );
    }
    delete store.items[oldestOwnerKey];
    ownerKeys -= 1;
    totalKeys -= 1;
  }
}

function isUserBlockedWith(db, a, b) {
  if (!isPlainObject(db?.blocked)) return false;
  return Boolean(db.blocked[a]?.[b] || db.blocked[b]?.[a]);
}

function prunePresence(exp, now, ctx = null) {
  if (!isPlainObject(exp.presence)) {
    exp.presence = {};
    return [];
  }
  const hasUsersMap = isPlainObject(ctx?.db?.users);
  for (const [user, seenAt] of Object.entries(exp.presence)) {
    const hasAccess = user === exp.owner || (isPlainObject(exp.grants) && Object.hasOwn(exp.grants, user));
    const userRecord = hasUsersMap
      ? (Object.hasOwn(ctx.db.users, user) ? ctx.db.users[user] : null)
      : null;
    const isSuspended = hasUsersMap && (!userRecord || Boolean(userRecord.suspended));
    const isBlockedWithOwner = user !== exp.owner && isUserBlockedWith(ctx?.db, exp.owner, user);
    if (
      !hasAccess ||
      isSuspended ||
      isBlockedWithOwner ||
      typeof seenAt !== "number" ||
      !Number.isFinite(seenAt) ||
      seenAt > now ||
      now - seenAt >= PRESENCE_TTL_MS
    ) {
      delete exp.presence[user];
    }
  }
  const active = Object.keys(exp.presence).sort();
  if (!ctx?.username) {
    return active;
  }
  return active.filter((u) => u === ctx.username || !isUserBlockedWith(ctx.db, ctx.username, u));
}

function getCallerRole(ctx, exp) {
  if (!isPlainObject(exp)) {
    return null;
  }
  if (exp.owner === ctx.username) {
    return "owner";
  }
  if (!isPlainObject(exp.grants) || !Object.hasOwn(exp.grants, ctx.username)) {
    return null;
  }
  if (!ctx.canShare(exp.owner)) {
    return null;
  }
  const role = exp.grants[ctx.username];
  return role === "viewer" || role === "editor" ? role : null;
}

function formatGrants(exp) {
  if (!isPlainObject(exp.grants)) {
    return [];
  }
  return Object.keys(exp.grants)
    .sort()
    .map((username) => ({ username, role: exp.grants[username] }));
}

function formatSnapshot(exp, role, now, override = null, ctx = null) {
  const presence = prunePresence(exp, now, ctx);
  const snapshot = {
    id: exp.id,
    title: exp.title,
    role,
    owner: exp.owner,
    revision: override ? override.revision : exp.revision,
    record: cloneJson(override ? override.record : exp.record),
    presence,
  };
  if (role === "owner") {
    snapshot.grants = formatGrants(exp);
  }
  return snapshot;
}

function requireAccessibleExperiment(ctx, store, rawId) {
  const id = validateId(rawId);
  const exp = Object.hasOwn(store.items, id) ? store.items[id] : null;
  const role = getCallerRole(ctx, exp);
  if (!role) {
    throw new ExperimentsError(403, "forbidden", "You do not have access to this experiment.");
  }
  return { id, exp, role };
}

function requireOwnedExperiment(ctx, store, rawId) {
  const id = validateId(rawId);
  const exp = Object.hasOwn(store.items, id) ? store.items[id] : null;
  if (!isPlainObject(exp) || exp.owner !== ctx.username) {
    throw new ExperimentsError(403, "forbidden", "Only the experiment owner can perform this action.");
  }
  return { id, exp };
}

function handleCreate(ctx, store, body) {
  assertAllowedKeys(body, new Set(["op", "title", "record", "mutationId"]), "experiments create payload");
  const title = validateTitle(body.title);
  const mutationId = validateMutationId(body.mutationId);
  const record = validateExperimentRecord(body.record);

  const idemKey = `${ctx.username}:${mutationId}`;
  const fingerprint = JSON.stringify({ op: "create", title, record });

  if (Object.hasOwn(store.createIdempotency, idemKey)) {
    const existing = store.createIdempotency[idemKey];
    if (existing.fingerprint !== fingerprint) {
      throw new ExperimentsError(
        409,
        "idempotency_conflict",
        "mutationId was already used with a different payload."
      );
    }
    return cloneJson(existing.response);
  }

  enforceExperimentQuotaForCreate(store, ctx.username);
  const id = crypto.randomUUID();
  const exp = {
    id,
    title,
    owner: ctx.username,
    revision: 1,
    record: cloneJson(record),
    grants: {},
    presence: { [ctx.username]: ctx.now },
    history: [
      {
        revision: 1,
        record: cloneJson(record),
        author: ctx.username,
        updatedAt: ctx.now,
      },
    ],
    idempotency: {},
    updatedAt: ctx.now,
  };
  store.items[id] = exp;

  const response = formatSnapshot(exp, "owner", ctx.now, null, ctx);
  evictOldestCreateIdempotencyForUser(store, ctx.username);
  store.createIdempotency[idemKey] = {
    fingerprint,
    at: ctx.now,
    id,
    response: cloneJson(response),
  };
  return response;
}

function handleList(ctx, store, body) {
  assertAllowedKeys(body, new Set(["op"]), "experiments list payload");
  const items = [];
  for (const exp of Object.values(store.items)) {
    const role = getCallerRole(ctx, exp);
    if (!role) continue;
    items.push({
      id: exp.id,
      title: exp.title,
      role,
      owner: exp.owner,
      revision: exp.revision,
    });
  }
  items.sort((a, b) => a.id.localeCompare(b.id));
  return { items };
}

function handleGet(ctx, store, body) {
  assertAllowedKeys(body, new Set(["op", "id"]), "experiments get payload");
  const { exp, role } = requireAccessibleExperiment(ctx, store, body.id);
  if (!isPlainObject(exp.presence)) {
    exp.presence = {};
  }
  exp.presence[ctx.username] = ctx.now;
  return formatSnapshot(exp, role, ctx.now, null, ctx);
}

function handleSave(ctx, store, body) {
  assertAllowedKeys(
    body,
    new Set(["op", "id", "record", "expectedRevision", "mutationId"]),
    "experiments save payload"
  );

  // Check permission first before idempotency or revision checks.
  const { id, exp, role } = requireAccessibleExperiment(ctx, store, body.id);
  if (role !== "owner" && role !== "editor") {
    throw new ExperimentsError(403, "forbidden", "Viewers cannot save changes to this experiment.");
  }

  const mutationId = validateMutationId(body.mutationId);
  const expectedRevision = validateExpectedRevision(body.expectedRevision);
  const record = validateExperimentRecord(body.record);

  if (!isPlainObject(exp.idempotency)) {
    exp.idempotency = {};
  }

  const idemKey = `${ctx.username}:${mutationId}`;
  const fingerprint = JSON.stringify({ op: "save", id, expectedRevision, record });

  if (Object.hasOwn(exp.idempotency, idemKey)) {
    const existing = exp.idempotency[idemKey];
    if (existing.fingerprint !== fingerprint) {
      throw new ExperimentsError(
        409,
        "idempotency_conflict",
        "mutationId was already used with a different payload."
      );
    }
    return formatSnapshot(
      exp,
      role,
      ctx.now,
      {
        revision: existing.revision,
        record: existing.record,
      },
      ctx
    );
  }

  if (expectedRevision !== exp.revision) {
    throw new ExperimentsError(
      409,
      "revision_conflict",
      `Experiment revision conflict: expected ${expectedRevision}, current ${exp.revision}.`
    );
  }

  exp.revision += 1;
  exp.record = cloneJson(record);
  exp.updatedAt = ctx.now;
  if (!isPlainObject(exp.presence)) {
    exp.presence = {};
  }
  exp.presence[ctx.username] = ctx.now;

  if (!Array.isArray(exp.history)) {
    exp.history = [];
  }
  exp.history.push({
    revision: exp.revision,
    record: cloneJson(record),
    author: ctx.username,
    updatedAt: ctx.now,
  });
  while (exp.history.length > MAX_HISTORY_PER_EXPERIMENT) {
    exp.history.shift();
  }

  evictOldestIdempotencyEntry(exp.idempotency, MAX_IDEMPOTENCY_PER_EXPERIMENT);
  exp.idempotency[idemKey] = {
    fingerprint,
    at: ctx.now,
    revision: exp.revision,
    record: cloneJson(record),
  };

  return formatSnapshot(exp, role, ctx.now, null, ctx);
}

function handleGrant(ctx, store, body) {
  assertAllowedKeys(body, new Set(["op", "id", "to", "role"]), "experiments grant payload");
  const { exp } = requireOwnedExperiment(ctx, store, body.id);
  const to = normalizeUsername(body.to, "to");
  if (to === ctx.username) {
    throw new ExperimentsError(400, "self_grant_forbidden", "Cannot grant access to yourself.");
  }
  if (!ctx.canShare(to)) {
    throw new ExperimentsError(403, "share_forbidden", `Sharing experiment with "${to}" is not permitted.`);
  }
  const role = validateGrantRole(body.role);

  if (!isPlainObject(exp.grants)) {
    exp.grants = {};
  }
  exp.grants[to] = role;
  exp.updatedAt = ctx.now;
  return formatSnapshot(exp, "owner", ctx.now, null, ctx);
}

function handleRevoke(ctx, store, body) {
  assertAllowedKeys(body, new Set(["op", "id", "to"]), "experiments revoke payload");
  const { exp } = requireOwnedExperiment(ctx, store, body.id);
  const to = normalizeUsername(body.to, "to");
  if (to === ctx.username) {
    throw new ExperimentsError(400, "self_revoke_forbidden", "Cannot revoke your own ownership.");
  }

  if (isPlainObject(exp.grants)) {
    delete exp.grants[to];
  }
  if (isPlainObject(exp.presence)) {
    delete exp.presence[to];
  }
  exp.updatedAt = ctx.now;
  return formatSnapshot(exp, "owner", ctx.now, null, ctx);
}

function handleHistory(ctx, store, body) {
  assertAllowedKeys(body, new Set(["op", "id"]), "experiments history payload");
  const { exp } = requireAccessibleExperiment(ctx, store, body.id);
  const history = Array.isArray(exp.history)
    ? exp.history.map((entry) => ({
        revision: entry.revision,
        record: cloneJson(entry.record),
        author: entry.author,
        updatedAt: entry.updatedAt,
      }))
    : [];
  return { history };
}

/**
 * Purge all experiment grants and presence between `userA` and `userB`
 * (e.g. on friendship removal or block) so access never returns after re-friending.
 * @param {Record<string, any>} db
 * @param {string} userA
 * @param {string} userB
 */
export function clearExperimentsPair(db, userA, userB) {
  if (!isPlainObject(db) || !isPlainObject(db.experiments) || !isPlainObject(db.experiments.items)) {
    return;
  }
  if (typeof userA !== "string" || typeof userB !== "string") {
    return;
  }
  const a = userA.trim().toLowerCase();
  const b = userB.trim().toLowerCase();
  if (!a || !b) {
    return;
  }
  for (const exp of Object.values(db.experiments.items)) {
    if (!isPlainObject(exp)) continue;
    if (exp.owner === a) {
      if (isPlainObject(exp.grants)) delete exp.grants[b];
      if (isPlainObject(exp.presence)) delete exp.presence[b];
    } else if (exp.owner === b) {
      if (isPlainObject(exp.grants)) delete exp.grants[a];
      if (isPlainObject(exp.presence)) delete exp.presence[a];
    }
  }
}

/**
 * Apply an experiments operation (`create`, `list`, `get`, `save`, `grant`, `revoke`, `history`) to `ctx.db`.
 * @param {{ db: Record<string, any>, username: string, canShare: (other: string) => boolean, now: number }} ctx
 * @param {Record<string, any>} body
 */
export function applyExperiments(ctx, body) {
  const validCtx = validateContext(ctx);
  if (!isPlainObject(body)) {
    throw new ExperimentsError(400, "invalid_body", "body must be a plain object.");
  }
  const store = ensureExperimentsStore(validCtx.db);

  switch (body.op) {
    case "create":
      return handleCreate(validCtx, store, body);
    case "list":
      return handleList(validCtx, store, body);
    case "get":
      return handleGet(validCtx, store, body);
    case "save":
      return handleSave(validCtx, store, body);
    case "grant":
      return handleGrant(validCtx, store, body);
    case "revoke":
      return handleRevoke(validCtx, store, body);
    case "history":
      return handleHistory(validCtx, store, body);
    default:
      throw new ExperimentsError(400, "invalid_op", `Unsupported experiments op: ${String(body.op)}.`);
  }
}
