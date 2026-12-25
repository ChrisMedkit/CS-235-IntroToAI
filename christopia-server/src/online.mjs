import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { resolveDataDir } from "./config.mjs";
import { applyArcade, clearArcadePair } from "./arcade.mjs";
import { applyExperiments, clearExperimentsPair } from "./experiments.mjs";
import { applySocial, readSocial } from "./social.mjs";
import { atomicWriteJson, isPlainObject } from "./store.mjs";

const scryptAsync = promisify(crypto.scrypt);

export const ONLINE_STATE_VERSION = 1;
export const ONLINE_FILENAME = "online.json";
export const ONLINE_LOCK_FILENAME = ".christopia-online.lock";

const USERNAME_RE = /^[a-z0-9_.-]{3,32}$/;
const RESERVED_USERNAMES = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "tostring",
  "valueof",
  "hasownproperty",
]);
const INVITE_CODE_RE = /^[a-zA-Z0-9_-]{8,128}$/;
const LAST_ACTIVE_PERSIST_INTERVAL_MS = 60_000;
const MAX_RATE_BUCKETS = 4096;
const PRIVACY_VALUES = new Set(["public", "friends", "private"]);
const ROLE_VALUES = new Set(["user", "moderator"]);
const MAX_AWAY_MESSAGE_LENGTH = 160;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

const DEFAULT_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const ONLINE_PRESENCE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const LOCK_RETRY_TIMEOUT_MS = 5000;
const LOCK_RETRY_DELAY_MS = 25;
const MAX_REPORTS = 500;
const MAX_SESSIONS_PER_USER = 10;

const DEFAULT_RATE_LIMITS = Object.freeze({
  authWindowMs: 60_000,
  authMax: 15,
  actionWindowMs: 60_000,
  actionMax: 120,
});

class OnlineError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   */
  constructor(status, code, message) {
    super(message);
    this.name = "OnlineError";
    this.status = status;
    this.code = code;
  }
}

export function createEmptyOnlineDb() {
  return {
    version: ONLINE_STATE_VERSION,
    users: {},
    sessions: {},
    inviteCodes: {},
    friends: {},
    incoming: {},
    outgoing: {},
    blocked: {},
    reports: [],
    social: {},
    arcade: {},
    experiments: {},
  };
}

export function validateOnlineDb(data) {
  if (!isPlainObject(data)) {
    throw new Error("Invalid online state: root must be an object.");
  }
  if (data.version !== ONLINE_STATE_VERSION) {
    throw new Error(`Unsupported online state version: ${String(data.version)}.`);
  }
  for (const key of ["users", "sessions", "inviteCodes", "friends", "incoming", "outgoing", "blocked", "social"]) {
    if (!isPlainObject(data[key])) {
      throw new Error(`Invalid online state: ${key} must be an object.`);
    }
  }
  if (data.arcade !== undefined && !isPlainObject(data.arcade)) {
    throw new Error("Invalid online state: arcade must be an object.");
  }
  if (data.experiments !== undefined && !isPlainObject(data.experiments)) {
    throw new Error("Invalid online state: experiments must be an object.");
  }
  if (!Array.isArray(data.reports)) {
    throw new Error("Invalid online state: reports must be an array.");
  }
  return data;
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

async function hashSecret(secret) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptAsync(secret, salt, 64);
  return `scrypt$${salt}$${Buffer.from(derived).toString("hex")}`;
}

async function verifySecret(secret, stored) {
  if (typeof secret !== "string" || typeof stored !== "string") {
    return false;
  }
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) {
    return false;
  }
  const expected = Buffer.from(hexHash, "hex");
  const actual = Buffer.from(await scryptAsync(secret, salt, expected.length));
  if (actual.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(actual, expected);
}

function generateToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function generateRecoveryCode() {
  return crypto.randomBytes(18).toString("base64url");
}

export function normalizeUsername(raw) {
  if (typeof raw !== "string") {
    throw new OnlineError(400, "invalid_username", "Username must be a string.");
  }
  const normalized = raw.trim().toLowerCase();
  if (!USERNAME_RE.test(normalized) || RESERVED_USERNAMES.has(normalized)) {
    throw new OnlineError(
      400,
      "invalid_username",
      "Username must be 3-32 characters using lowercase letters, digits, '.', '_', or '-'."
    );
  }
  return normalized;
}

function validatePassword(raw) {
  if (typeof raw !== "string" || raw.length < 8 || raw.length > 128) {
    throw new OnlineError(400, "invalid_password", "Password must be a string between 8 and 128 characters.");
  }
  return raw;
}

function computeBadges(user, db) {
  const badges = [];
  if (user.role === "moderator") {
    badges.push("moderator");
  }
  const friendList = db.friends[user.username];
  if (Array.isArray(friendList) && friendList.length > 0) {
    badges.push("connected");
  }
  return badges;
}

function computePresence(user, nowMs) {
  if (user.suspended) {
    return "suspended";
  }
  if (user.away) {
    return "away";
  }
  if (typeof user.lastActiveAt === "number" && nowMs - user.lastActiveAt <= ONLINE_PRESENCE_WINDOW_MS) {
    return "online";
  }
  return "offline";
}

export function toPublicProfile(user, db, nowMs, viewerUsername) {
  const isSelf = viewerUsername === user.username;
  const hidePrivateFields = !isSelf && user.privacy === "private";
  const rawAwayMessage = typeof user.awayMessage === "string" ? user.awayMessage : "";
  const canViewAwayMessage =
    isSelf ||
    (Boolean(user.away) &&
      user.privacy !== "private" &&
      typeof viewerUsername === "string" &&
      viewerUsername.length > 0 &&
      !isBlockedBetween(db, user.username, viewerUsername) &&
      areReciprocalFriends(db, user.username, viewerUsername));
  return {
    username: user.username,
    role: user.role,
    displayName: user.displayName,
    bio: hidePrivateFields ? "" : user.bio,
    decoration: user.decoration,
    privacy: user.privacy,
    away: hidePrivateFields ? false : Boolean(user.away),
    awayMessage: canViewAwayMessage ? rawAwayMessage : "",
    presence: hidePrivateFields ? "hidden" : computePresence(user, nowMs),
    badges: computeBadges(user, db),
    suspended: Boolean(user.suspended),
  };
}

function toSelfUser(user, db, nowMs) {
  return {
    ...toPublicProfile(user, db, nowMs, user.username),
    createdAt: user.createdAt,
    lastActiveAt: user.lastActiveAt,
  };
}

function isBlockedBetween(db, a, b) {
  return Boolean(db.blocked[a]?.[b] || db.blocked[b]?.[a]);
}

function areReciprocalFriends(db, a, b) {
  const listA = db.friends[a];
  const listB = db.friends[b];
  return Array.isArray(listA) && listA.includes(b) && Array.isArray(listB) && listB.includes(a);
}

function removeFriendPair(db, a, b) {
  if (Array.isArray(db.friends[a])) {
    db.friends[a] = db.friends[a].filter((u) => u !== b);
  }
  if (Array.isArray(db.friends[b])) {
    db.friends[b] = db.friends[b].filter((u) => u !== a);
  }
  clearArcadePair(db, a, b);
  clearExperimentsPair(db, a, b);
}

function removeInvitesBetween(db, a, b) {
  if (db.incoming[a]) delete db.incoming[a][b];
  if (db.incoming[b]) delete db.incoming[b][a];
  if (db.outgoing[a]) delete db.outgoing[a][b];
  if (db.outgoing[b]) delete db.outgoing[b][a];
}

function revokeUserSessions(db, username) {
  for (const [tokenHash, session] of Object.entries(db.sessions)) {
    if (session?.username === username) {
      delete db.sessions[tokenHash];
    }
  }
}

function issueUserSession(db, username, nowMs, sessionTtlMs) {
  const userSessions = [];
  for (const [tokenHash, session] of Object.entries(db.sessions)) {
    if (session?.username === username) {
      const createdAt = typeof session.createdAt === "number" && Number.isFinite(session.createdAt) ? session.createdAt : 0;
      userSessions.push({ tokenHash, createdAt });
    }
  }
  if (userSessions.length >= MAX_SESSIONS_PER_USER) {
    userSessions.sort((a, b) => a.createdAt - b.createdAt);
    const excess = userSessions.length - MAX_SESSIONS_PER_USER + 1;
    for (let i = 0; i < excess; i++) {
      delete db.sessions[userSessions[i].tokenHash];
    }
  }
  const sessionToken = generateToken();
  db.sessions[sha256Hex(sessionToken)] = {
    username,
    createdAt: nowMs,
    expiresAt: nowMs + sessionTtlMs,
  };
  return sessionToken;
}

function pruneExpiredSessions(db, nowMs) {
  let pruned = false;
  for (const [tokenHash, session] of Object.entries(db.sessions)) {
    if (!session || typeof session.expiresAt !== "number" || session.expiresAt <= nowMs) {
      delete db.sessions[tokenHash];
      pruned = true;
    }
  }
  return pruned;
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Acquire a short-lived exclusive file lock for `online.json` operations.
 * Reclaims stale locks from dead PIDs and waits briefly for concurrent local CLI/server writes.
 * @param {string} dataDir
 * @returns {Promise<() => Promise<void>>}
 */
export async function acquireOnlineLock(dataDir) {
  const resolvedDir = path.resolve(dataDir);
  await fs.mkdir(resolvedDir, { recursive: true, mode: 0o700 });
  const lockPath = path.join(resolvedDir, ONLINE_LOCK_FILENAME);
  const lockToken = crypto.randomUUID();
  const payload = JSON.stringify({ pid: process.pid, token: lockToken, acquiredAt: Date.now() }) + "\n";

  const deadline = Date.now() + LOCK_RETRY_TIMEOUT_MS;

  while (true) {
    try {
      const fh = await fs.open(lockPath, "wx", 0o600);
      try {
        await fh.writeFile(payload, "utf8");
      } finally {
        await fh.close();
      }
      return async () => {
        try {
          const raw = await fs.readFile(lockPath, "utf8");
          const parsed = JSON.parse(raw);
          if (parsed?.token === lockToken) {
            await fs.rm(lockPath, { force: true });
          }
        } catch {
          // Ignore cleanup errors.
        }
      };
    } catch (err) {
      if (err?.code !== "EEXIST") {
        throw err;
      }
    }

    let reclaimed = false;
    try {
      const raw = await fs.readFile(lockPath, "utf8");
      const meta = JSON.parse(raw);
      if (meta && !isProcessAlive(meta.pid)) {
        await fs.rm(lockPath, { force: true });
        reclaimed = true;
      }
    } catch {
      // Lock may have just been released or is being written.
    }

    if (reclaimed) {
      continue;
    }
    if (Date.now() >= deadline) {
      throw new OnlineError(503, "storage_busy", "Online data directory is locked by another operation.");
    }
    await sleep(LOCK_RETRY_DELAY_MS);
  }
}

export async function loadOnlineDb(dataDir) {
  const filePath = path.join(dataDir, ONLINE_FILENAME);
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return validateOnlineDb(parsed);
  } catch (err) {
    if (err?.code === "ENOENT") {
      return createEmptyOnlineDb();
    }
    throw err;
  }
}

export async function saveOnlineDb(dataDir, db) {
  const filePath = path.join(dataDir, ONLINE_FILENAME);
  await atomicWriteJson(filePath, validateOnlineDb(db));
}

function createRateLimiter(limits) {
  const buckets = new Map();
  const maxWindowMs = Math.max(limits.authWindowMs || 60_000, limits.actionWindowMs || 60_000);

  function pruneBuckets(nowMs) {
    const cutoff = nowMs - maxWindowMs;
    for (const [k, entries] of buckets) {
      while (entries.length > 0 && entries[0] <= cutoff) {
        entries.shift();
      }
      if (entries.length === 0) buckets.delete(k);
    }
    while (buckets.size >= MAX_RATE_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  return function checkLimit(key, windowMs, maxCount, nowMs) {
    let entries = buckets.get(key);
    if (!entries) {
      if (buckets.size >= MAX_RATE_BUCKETS) {
        pruneBuckets(nowMs);
      }
      entries = [];
      buckets.set(key, entries);
    }
    const cutoff = nowMs - windowMs;
    while (entries.length > 0 && entries[0] <= cutoff) {
      entries.shift();
    }
    if (entries.length >= maxCount) {
      throw new OnlineError(429, "rate_limited", "Rate limit exceeded. Please try again later.");
    }
    entries.push(nowMs);
  };
}

function requireBodyObject(body) {
  if (body === undefined) {
    return {};
  }
  if (!isPlainObject(body)) {
    throw new OnlineError(400, "invalid_body", "Request body must be a JSON object.");
  }
  return body;
}

function invitesEnabled(env) {
  return env?.CHRISTOPIA_ONLINE_INVITES === "1";
}

function buildCanShare(db, username) {
  return (otherUsername) => {
    if (typeof otherUsername !== "string") {
      return false;
    }
    const other = otherUsername.trim().toLowerCase();
    if (!other || other === username) {
      return false;
    }
    const selfUser = db.users[username];
    const targetUser = db.users[other];
    if (!selfUser || !targetUser || selfUser.suspended || targetUser.suspended) {
      return false;
    }
    if (isBlockedBetween(db, username, other)) {
      return false;
    }
    return areReciprocalFriends(db, username, other);
  };
}

function requireAuth(db, token, nowMs) {
  if (typeof token !== "string" || !token.trim()) {
    throw new OnlineError(401, "unauthorized", "Authentication token is required.");
  }
  const tokenHash = sha256Hex(token.trim());
  const session = Object.hasOwn(db.sessions, tokenHash) ? db.sessions[tokenHash] : null;
  if (!session || typeof session.expiresAt !== "number" || session.expiresAt <= nowMs) {
    if (session) {
      delete db.sessions[tokenHash];
    }
    throw new OnlineError(401, "unauthorized", "Invalid or expired session token.");
  }
  const user = Object.hasOwn(db.users, session.username) ? db.users[session.username] : null;
  if (!user) {
    delete db.sessions[tokenHash];
    throw new OnlineError(401, "unauthorized", "Session user no longer exists.");
  }
  if (user.suspended) {
    revokeUserSessions(db, user.username);
    throw new OnlineError(403, "account_suspended", "Account is suspended.");
  }
  return { tokenHash, session, user };
}

function buildStatePayload(db, username, nowMs) {
  const user = db.users[username];
  const friendUsernames = Array.isArray(db.friends[username]) ? db.friends[username] : [];
  const friends = [];
  for (const friendName of friendUsernames) {
    const friendUser = db.users[friendName];
    if (friendUser && !isBlockedBetween(db, username, friendName)) {
      friends.push(toPublicProfile(friendUser, db, nowMs, username));
    }
  }

  const incoming = {};
  for (const [k, v] of Object.entries(db.incoming[username] || {})) {
    incoming[String(k)] = { ...v };
  }

  const outgoing = {};
  for (const [k, v] of Object.entries(db.outgoing[username] || {})) {
    outgoing[String(k)] = { ...v };
  }

  const blocked = {};
  for (const [k, v] of Object.entries(db.blocked[username] || {})) {
    blocked[String(k)] = { ...v };
  }

  const reports =
    user.role === "moderator"
      ? db.reports.map((r) => ({ ...r }))
      : db.reports.filter((r) => r.reporter === username).map((r) => ({ ...r }));

  const ctx = {
    db,
    username,
    canShare: buildCanShare(db, username),
    now: nowMs,
  };
  const content = readSocial(ctx);

  return {
    user: toSelfUser(user, db, nowMs),
    friends,
    incoming,
    outgoing,
    blocked,
    reports,
    content,
  };
}

/**
 * Create an isolated online service dispatcher backed by `online.json` in `dataDir`.
 * @param {{
 *   dataDir?: string,
 *   env?: Record<string, string | undefined>,
 *   now?: () => number,
 *   sessionTtlMs?: number,
 *   rateLimits?: Partial<typeof DEFAULT_RATE_LIMITS>,
 * }} [options]
 */
export function createOnline(options = {}) {
  const resolvedDataDir = resolveDataDir(options.dataDir);
  const env = options.env ?? process.env;
  const nowFn = options.now ?? (() => Date.now());
  const sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
  const limits = { ...DEFAULT_RATE_LIMITS, ...(options.rateLimits || {}) };
  const checkLimit = createRateLimiter(limits);

  const onlineFilePath = path.join(resolvedDataDir, ONLINE_FILENAME);
  let cachedDb = null;
  let cachedFileSig = null;
  const persistedLastActive = new Map();

  let queue = Promise.resolve();

  function enqueue(fn) {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  }

  async function statOnlineFileSig() {
    try {
      const st = await fs.stat(onlineFilePath);
      return `${st.ino}:${st.size}:${st.mtimeMs}`;
    } catch (err) {
      if (err?.code === "ENOENT") return "ENOENT";
      throw err;
    }
  }

  function recordPersistedPresence(db) {
    persistedLastActive.clear();
    for (const [uname, u] of Object.entries(db.users || {})) {
      if (u && typeof u.lastActiveAt === "number") {
        persistedLastActive.set(uname, u.lastActiveAt);
      }
    }
  }

  function isReadOnlyAction(act, payload) {
    if (act === "me" || act === "state") return true;
    if (act === "arcade" && payload?.op === "state") return true;
    if (act === "experiments" && (payload?.op === "list" || payload?.op === "history")) return true;
    if (act === "social" && payload?.op === "journalGet") return true;
    return false;
  }

  async function withOnlineDb(readOnly, fn) {
    if (readOnly) {
      const sig = await statOnlineFileSig();
      if (!cachedDb || sig !== cachedFileSig) {
        cachedDb = await loadOnlineDb(resolvedDataDir);
        cachedFileSig = sig;
        recordPersistedPresence(cachedDb);
      }
      const result = await fn(cachedDb);
      if (!result.dirty) {
        return result.response;
      }
      // Read action triggered a persistence-worthy state change (e.g. session prune or presence sync):
      // persist atomically under the file lock.
      const release = await acquireOnlineLock(resolvedDataDir);
      try {
        const latestSig = await statOnlineFileSig();
        if (latestSig !== cachedFileSig) {
          cachedDb = await loadOnlineDb(resolvedDataDir);
          cachedFileSig = latestSig;
          const retryResult = await fn(cachedDb);
          if (retryResult.dirty) {
            await saveOnlineDb(resolvedDataDir, cachedDb);
            cachedFileSig = await statOnlineFileSig();
            recordPersistedPresence(cachedDb);
          }
          return retryResult.response;
        }
        await saveOnlineDb(resolvedDataDir, cachedDb);
        cachedFileSig = await statOnlineFileSig();
        recordPersistedPresence(cachedDb);
        return result.response;
      } finally {
        await release();
      }
    }

    const release = await acquireOnlineLock(resolvedDataDir);
    try {
      const sig = await statOnlineFileSig();
      if (!cachedDb || sig !== cachedFileSig) {
        cachedDb = await loadOnlineDb(resolvedDataDir);
        cachedFileSig = sig;
        recordPersistedPresence(cachedDb);
      }
      const result = await fn(cachedDb);
      if (result.dirty) {
        await saveOnlineDb(resolvedDataDir, cachedDb);
        cachedFileSig = await statOnlineFileSig();
        recordPersistedPresence(cachedDb);
      }
      return result.response;
    } catch (err) {
      // Drop cache if a mutation threw mid-way so partial in-memory changes cannot linger.
      cachedDb = null;
      cachedFileSig = null;
      throw err;
    } finally {
      await release();
    }
  }

  /**
   * Dispatch an online action.
   * @param {{ action: string, body?: unknown, token?: string }} req
   * @returns {Promise<{ status: number, body: unknown }>}
   */
  async function dispatch({ action, body, token } = {}) {
    try {
      const actPreview = typeof action === "string" ? action.trim() : "";
      const readOnlyHint = isReadOnlyAction(actPreview, isPlainObject(body) ? body : {});
      return await enqueue(() =>
        withOnlineDb(readOnlyHint, async (db) => {
          const nowMs = nowFn();
          const prunedSessions = pruneExpiredSessions(db, nowMs);
          const payload = requireBodyObject(body);

          if (typeof action !== "string" || !action.trim()) {
            throw new OnlineError(400, "invalid_action", "Action is required.");
          }
          const act = action.trim();

          if (act === "register") {
            if (!invitesEnabled(env)) {
              throw new OnlineError(
                403,
                "invites_disabled",
                "Online invitations are disabled. Set CHRISTOPIA_ONLINE_INVITES=1 to enable."
              );
            }
            checkLimit("register:global", limits.authWindowMs, limits.authMax, nowMs);

            const username = normalizeUsername(payload.username);
            const password = validatePassword(payload.password);
            const rawCode = typeof payload.code === "string" ? payload.code.trim() : "";
            if (!INVITE_CODE_RE.test(rawCode)) {
              throw new OnlineError(403, "invalid_invite_code", "A valid one-use signup code is required.");
            }

            const codeHash = sha256Hex(rawCode);
            const inviteRecord = db.inviteCodes[codeHash];
            if (!inviteRecord || inviteRecord.usedAt !== null) {
              throw new OnlineError(403, "invalid_invite_code", "Signup code is invalid or already used.");
            }
            if (db.users[username]) {
              throw new OnlineError(409, "username_taken", `Username "${username}" is already registered.`);
            }

            const role = ROLE_VALUES.has(inviteRecord.role) ? inviteRecord.role : "user";
            const recoveryCode = generateRecoveryCode();
            const passwordHash = await hashSecret(password);
            const recoveryCodeHash = await hashSecret(recoveryCode);

            db.users[username] = {
              username,
              role,
              passwordHash,
              recoveryCodeHash,
              displayName: username,
              bio: "",
              decoration: "",
              privacy: "friends",
              away: false,
              awayMessage: "",
              suspended: false,
              createdAt: nowMs,
              lastActiveAt: nowMs,
            };
            db.friends[username] = [];
            db.incoming[username] = {};
            db.outgoing[username] = {};
            db.blocked[username] = {};

            inviteRecord.usedAt = nowMs;
            inviteRecord.usedBy = username;

            const sessionToken = issueUserSession(db, username, nowMs, sessionTtlMs);

            return {
              dirty: true,
              response: {
                status: 201,
                body: {
                  token: sessionToken,
                  user: toSelfUser(db.users[username], db, nowMs),
                  recoveryCode,
                },
              },
            };
          }

          if (act === "login") {
            const username = normalizeUsername(payload.username);
            checkLimit(`login:${username}`, limits.authWindowMs, limits.authMax, nowMs);

            const password = typeof payload.password === "string" ? payload.password : "";
            const user = db.users[username];
            if (!user || !(await verifySecret(password, user.passwordHash))) {
              throw new OnlineError(401, "invalid_credentials", "Invalid username or password.");
            }
            if (user.suspended) {
              throw new OnlineError(403, "account_suspended", "Account is suspended.");
            }

            user.lastActiveAt = nowMs;
            const sessionToken = issueUserSession(db, username, nowMs, sessionTtlMs);

            return {
              dirty: true,
              response: {
                status: 200,
                body: {
                  token: sessionToken,
                  user: toSelfUser(user, db, nowMs),
                },
              },
            };
          }

          if (act === "recover") {
            const username = normalizeUsername(payload.username);
            checkLimit(`recover:${username}`, limits.authWindowMs, limits.authMax, nowMs);

            const recoveryCode = typeof payload.recoveryCode === "string" ? payload.recoveryCode.trim() : "";
            const newPassword = validatePassword(payload.password);

            const user = db.users[username];
            if (!user || !user.recoveryCodeHash || !(await verifySecret(recoveryCode, user.recoveryCodeHash))) {
              throw new OnlineError(401, "invalid_recovery_code", "Invalid username or recovery code.");
            }

            const nextRecoveryCode = generateRecoveryCode();
            user.passwordHash = await hashSecret(newPassword);
            user.recoveryCodeHash = await hashSecret(nextRecoveryCode);
            revokeUserSessions(db, username);

            return {
              dirty: true,
              response: {
                status: 200,
                body: {
                  ok: true,
                  recoveryCode: nextRecoveryCode,
                },
              },
            };
          }

          // All remaining actions require a valid session token.
          const { tokenHash, user } = requireAuth(db, token, nowMs);
          checkLimit(`action:${user.username}`, limits.actionWindowMs, limits.actionMax, nowMs);
          user.lastActiveAt = nowMs;
          const prevPersistedAt = persistedLastActive.get(user.username) ?? 0;
          const readNeedsFlush = prunedSessions || nowMs - prevPersistedAt >= LAST_ACTIVE_PERSIST_INTERVAL_MS;

          if (act === "logout") {
            delete db.sessions[tokenHash];
            return {
              dirty: true,
              response: { status: 200, body: { ok: true } },
            };
          }

          if (act === "logoutAll") {
            revokeUserSessions(db, user.username);
            return {
              dirty: true,
              response: { status: 200, body: { ok: true } },
            };
          }

          if (act === "me") {
            return {
              dirty: readNeedsFlush,
              response: { status: 200, body: { user: toSelfUser(user, db, nowMs) } },
            };
          }

          if (act === "profile") {
            if ("displayName" in payload) {
              if (typeof payload.displayName !== "string") {
                throw new OnlineError(400, "invalid_profile", "displayName must be a string.");
              }
              const trimmed = payload.displayName.trim();
              if (!trimmed || trimmed.length > 48) {
                throw new OnlineError(400, "invalid_profile", "displayName must be 1-48 characters.");
              }
              user.displayName = trimmed;
            }
            if ("bio" in payload) {
              if (typeof payload.bio !== "string" || payload.bio.length > 280) {
                throw new OnlineError(400, "invalid_profile", "bio must be a string up to 280 characters.");
              }
              user.bio = payload.bio;
            }
            if ("decoration" in payload) {
              if (typeof payload.decoration === "string") {
                if (payload.decoration.length > 64) {
                  throw new OnlineError(400, "invalid_profile", "decoration string must be <= 64 characters.");
                }
                user.decoration = payload.decoration;
              } else if (isPlainObject(payload.decoration)) {
                if (Buffer.byteLength(JSON.stringify(payload.decoration), "utf8") > 512) {
                  throw new OnlineError(400, "invalid_profile", "decoration object exceeds 512 bytes.");
                }
                user.decoration = payload.decoration;
              } else {
                throw new OnlineError(400, "invalid_profile", "decoration must be a string or plain object.");
              }
            }
            if ("privacy" in payload) {
              if (typeof payload.privacy !== "string" || !PRIVACY_VALUES.has(payload.privacy)) {
                throw new OnlineError(400, "invalid_profile", "privacy must be 'public', 'friends', or 'private'.");
              }
              user.privacy = payload.privacy;
            }
            if ("away" in payload) {
              if (typeof payload.away !== "boolean") {
                throw new OnlineError(400, "invalid_profile", "away must be a boolean.");
              }
              user.away = payload.away;
            }
            if ("awayMessage" in payload) {
              if (typeof payload.awayMessage !== "string") {
                throw new OnlineError(400, "invalid_profile", "awayMessage must be a string.");
              }
              if (CONTROL_CHAR_RE.test(payload.awayMessage)) {
                throw new OnlineError(
                  400,
                  "invalid_profile",
                  "awayMessage must be a plain string without control characters."
                );
              }
              if (payload.awayMessage.length > MAX_AWAY_MESSAGE_LENGTH) {
                throw new OnlineError(
                  400,
                  "invalid_profile",
                  `awayMessage must be a string up to ${MAX_AWAY_MESSAGE_LENGTH} characters.`
                );
              }
              user.awayMessage = payload.awayMessage.trim();
            }

            return {
              dirty: true,
              response: { status: 200, body: { user: toSelfUser(user, db, nowMs) } },
            };
          }

          if (act === "invite") {
            if (!invitesEnabled(env)) {
              throw new OnlineError(
                403,
                "invites_disabled",
                "Online invitations are disabled. Set CHRISTOPIA_ONLINE_INVITES=1 to enable."
              );
            }
            const targetName = normalizeUsername(payload.username);
            if (targetName === user.username) {
              throw new OnlineError(400, "invalid_target", "Cannot invite yourself.");
            }
            const target = db.users[targetName];
            if (!target) {
              throw new OnlineError(404, "user_not_found", `User "${targetName}" not found.`);
            }
            if (isBlockedBetween(db, user.username, targetName)) {
              throw new OnlineError(403, "blocked", "Cannot invite a blocked user.");
            }
            if (areReciprocalFriends(db, user.username, targetName)) {
              throw new OnlineError(409, "already_friends", "Already friends with this user.");
            }
            if (db.outgoing[user.username]?.[targetName]) {
              throw new OnlineError(409, "already_invited", "Invitation already sent.");
            }
            if (db.incoming[user.username]?.[targetName]) {
              throw new OnlineError(409, "incoming_invite_exists", "User has already invited you; accept instead.");
            }

            db.outgoing[user.username] ??= {};
            db.incoming[targetName] ??= {};
            db.outgoing[user.username][targetName] = { username: targetName, createdAt: nowMs };
            db.incoming[targetName][user.username] = { username: user.username, createdAt: nowMs };

            return {
              dirty: true,
              response: { status: 200, body: { ok: true, target: targetName } },
            };
          }

          if (act === "accept") {
            const targetName = normalizeUsername(payload.username);
            if (!db.incoming[user.username]?.[targetName]) {
              throw new OnlineError(404, "invite_not_found", `No incoming invitation from "${targetName}".`);
            }
            if (isBlockedBetween(db, user.username, targetName)) {
              throw new OnlineError(403, "blocked", "Cannot accept invitation from a blocked user.");
            }

            removeInvitesBetween(db, user.username, targetName);
            db.friends[user.username] ??= [];
            db.friends[targetName] ??= [];
            if (!db.friends[user.username].includes(targetName)) {
              db.friends[user.username].push(targetName);
            }
            if (!db.friends[targetName].includes(user.username)) {
              db.friends[targetName].push(user.username);
            }

            return {
              dirty: true,
              response: { status: 200, body: { ok: true, friend: targetName } },
            };
          }

          if (act === "revoke") {
            const targetName = normalizeUsername(payload.username);
            const hadOutgoing = Boolean(db.outgoing[user.username]?.[targetName]);
            const hadIncoming = Boolean(db.incoming[user.username]?.[targetName]);
            const hadFriend = areReciprocalFriends(db, user.username, targetName);

            if (!hadOutgoing && !hadIncoming && !hadFriend) {
              throw new OnlineError(404, "not_found", `No invitation or friendship with "${targetName}".`);
            }

            removeInvitesBetween(db, user.username, targetName);
            removeFriendPair(db, user.username, targetName);

            return {
              dirty: true,
              response: { status: 200, body: { ok: true, target: targetName } },
            };
          }

          if (act === "block") {
            const targetName = normalizeUsername(payload.username);
            if (targetName === user.username) {
              throw new OnlineError(400, "invalid_target", "Cannot block yourself.");
            }
            if (!db.users[targetName]) {
              throw new OnlineError(404, "user_not_found", `User "${targetName}" not found.`);
            }

            db.blocked[user.username] ??= {};
            db.blocked[user.username][targetName] = { username: targetName, createdAt: nowMs };
            removeFriendPair(db, user.username, targetName);
            removeInvitesBetween(db, user.username, targetName);

            return {
              dirty: true,
              response: { status: 200, body: { ok: true, blocked: targetName } },
            };
          }

          if (act === "unblock") {
            const targetName = normalizeUsername(payload.username);
            if (!db.blocked[user.username]?.[targetName]) {
              throw new OnlineError(404, "not_blocked", `User "${targetName}" is not blocked.`);
            }
            delete db.blocked[user.username][targetName];

            return {
              dirty: true,
              response: { status: 200, body: { ok: true, unblocked: targetName } },
            };
          }

          if (act === "report") {
            const targetName = normalizeUsername(payload.username);
            if (targetName === user.username) {
              throw new OnlineError(400, "invalid_target", "Cannot report yourself.");
            }
            if (!db.users[targetName]) {
              throw new OnlineError(404, "user_not_found", `User "${targetName}" not found.`);
            }
            let reason = "";
            if (payload.reason !== undefined) {
              if (typeof payload.reason !== "string" || payload.reason.length > 500) {
                throw new OnlineError(400, "invalid_reason", "reason must be a string up to 500 characters.");
              }
              reason = payload.reason.trim();
            }

            const reportRecord = {
              id: crypto.randomUUID(),
              reporter: user.username,
              target: targetName,
              reason,
              createdAt: nowMs,
            };
            db.reports.push(reportRecord);
            if (db.reports.length > MAX_REPORTS) {
              db.reports.splice(0, db.reports.length - MAX_REPORTS);
            }

            return {
              dirty: true,
              response: { status: 201, body: { ok: true, report: reportRecord } },
            };
          }

          if (act === "moderate") {
            if (user.role !== "moderator") {
              throw new OnlineError(403, "forbidden", "Moderator role is required.");
            }
            const targetName = normalizeUsername(payload.username);
            if (targetName === user.username) {
              throw new OnlineError(400, "invalid_target", "Cannot moderate your own account.");
            }
            const target = db.users[targetName];
            if (!target) {
              throw new OnlineError(404, "user_not_found", `User "${targetName}" not found.`);
            }
            if (typeof payload.suspended !== "boolean") {
              throw new OnlineError(400, "invalid_body", "suspended must be a boolean.");
            }

            target.suspended = payload.suspended;
            if (target.suspended) {
              revokeUserSessions(db, targetName);
            }

            return {
              dirty: true,
              response: {
                status: 200,
                body: { ok: true, user: toPublicProfile(target, db, nowMs, user.username) },
              },
            };
          }

          if (act === "state") {
            return {
              dirty: readNeedsFlush,
              response: {
                status: 200,
                body: buildStatePayload(db, user.username, nowMs),
              },
            };
          }

          if (act === "social") {
            const ctx = {
              db,
              username: user.username,
              canShare: buildCanShare(db, user.username),
              now: nowMs,
            };
            try {
              const result = await applySocial(ctx, payload);
              return {
                dirty: payload?.op === "journalGet" ? readNeedsFlush : true,
                response: {
                  status: 200,
                  body: result,
                },
              };
            } catch (err) {
              if (err && typeof err.status === "number") {
                throw new OnlineError(err.status, err.code || "social_error", err.message || "Social action failed.");
              }
              throw err;
            }
          }

          if (act === "arcade") {
            const ctx = {
              db,
              username: user.username,
              canShare: buildCanShare(db, user.username),
              now: nowMs,
            };
            try {
              const result = applyArcade(ctx, payload);
              return {
                dirty: payload?.op === "state" ? readNeedsFlush : true,
                response: {
                  status: 200,
                  body: result,
                },
              };
            } catch (err) {
              if (err && typeof err.status === "number") {
                throw new OnlineError(err.status, err.code || "arcade_error", err.message || "Arcade action failed.");
              }
              throw err;
            }
          }

          if (act === "experiments") {
            const ctx = {
              db,
              username: user.username,
              canShare: buildCanShare(db, user.username),
              now: nowMs,
            };
            try {
              const result = applyExperiments(ctx, payload);
              const isExpRead = payload?.op === "list" || payload?.op === "history";
              return {
                dirty: isExpRead ? readNeedsFlush : true,
                response: {
                  status: 200,
                  body: result,
                },
              };
            } catch (err) {
              if (err && typeof err.status === "number") {
                throw new OnlineError(
                  err.status,
                  err.code || "experiments_error",
                  err.message || "Experiments action failed."
                );
              }
              throw err;
            }
          }

          throw new OnlineError(404, "unknown_action", `Unknown online action: ${act}`);
        })
      );
    } catch (err) {
      if (err instanceof OnlineError) {
        return {
          status: err.status,
          body: {
            error: err.code,
            message: err.message,
          },
        };
      }
      return {
        status: 500,
        body: {
          error: "internal_error",
          message: "Internal server error.",
        },
      };
    }
  }

  dispatch.close = async () => {};
  return dispatch;
}
