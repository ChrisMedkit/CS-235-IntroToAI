import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { DEFAULT_LIMITS } from "./config.mjs";

export const STATE_VERSION = 1;
export const STATE_FILENAME = "state.json";
export const LOCK_FILENAME = ".christopia.lock";

export const SAFE_ID_RE = /^[a-zA-Z0-9._-]+$/;
export const USERNAME_RE = /^[a-z0-9_.-]{3,32}$/;
export const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
export const FORBIDDEN_PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const RESERVED_USERNAMES = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "tostring",
  "valueof",
  "hasownproperty",
]);
const RESERVED_OBJECT_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "valueOf",
  "hasOwnProperty",
]);
const RECLAIM_LOCK_STALE_MS = 5000;

export class StoreError extends Error {
  /**
   * @param {string} code
   * @param {number} statusCode
   * @param {string} message
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, statusCode, message, details = {}) {
    super(message);
    this.name = "StoreError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function createEmptyState() {
  return {
    version: STATE_VERSION,
    files: {},
    idempotency: {},
    jobs: [],
    metrics: [],
    lastBackupAt: null,
  };
}

/**
 * Validate that a parsed object conforms to the persisted state schema.
 * @param {unknown} data
 */
export function validateState(data) {
  if (!isPlainObject(data)) {
    throw new Error("Invalid state: root must be an object.");
  }
  if (hasForbiddenPrototypeKey(data, 0, 48)) {
    throw new Error("Invalid state: contains disallowed property keys or exceeds maximum nesting depth.");
  }
  if (data.version !== STATE_VERSION) {
    throw new Error(`Unsupported state version: ${String(data.version)}.`);
  }
  if (!isPlainObject(data.files)) {
    throw new Error("Invalid state: files must be an object.");
  }
  if (!isPlainObject(data.idempotency)) {
    throw new Error("Invalid state: idempotency must be an object.");
  }
  if (!Array.isArray(data.jobs)) {
    throw new Error("Invalid state: jobs must be an array.");
  }
  if (!Array.isArray(data.metrics)) {
    throw new Error("Invalid state: metrics must be an array.");
  }
  if (data.lastBackupAt !== null && (typeof data.lastBackupAt !== "number" || !Number.isFinite(data.lastBackupAt))) {
    throw new Error("Invalid state: lastBackupAt must be a finite number or null.");
  }
  return data;
}

/**
 * Atomically write raw string or Buffer data to `filePath` using write -> fsync -> rename.
 * @param {string} filePath
 * @param {string | Buffer} payload
 */
export async function atomicWriteRaw(filePath, payload) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const tmpPath = path.join(dir, `${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomUUID()}`);

  let fh;
  try {
    fh = await fs.open(tmpPath, "w", 0o600);
    await fh.writeFile(payload, typeof payload === "string" ? "utf8" : undefined);
    await fh.sync();
    await fh.close();
    fh = undefined;

    await fs.rename(tmpPath, filePath);

    // Best-effort directory fsync for crash durability of the rename.
    try {
      const dirHandle = await fs.open(dir, "r");
      try {
        await dirHandle.sync();
      } finally {
        await dirHandle.close();
      }
    } catch {
      // Some filesystems / OSes do not support fsync on directories.
    }
  } catch (err) {
    if (fh) {
      try {
        await fh.close();
      } catch {
        // Ignore close error during cleanup.
      }
    }
    try {
      await fs.rm(tmpPath, { force: true });
    } catch {
      // Ignore cleanup error.
    }
    throw err;
  }
}

/**
 * Atomically write JSON data to `filePath` using write -> fsync -> rename.
 * @param {string} filePath
 * @param {unknown} data
 */
export async function atomicWriteJson(filePath, data) {
  const payload = JSON.stringify(data) + "\n";
  await atomicWriteRaw(filePath, payload);
}

export function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function assertJsonDepth(text, maxDepth = 32) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === 92 /* \ */) {
        escaped = true;
      } else if (ch === 34 /* " */) {
        inString = false;
      }
      continue;
    }
    if (ch === 34 /* " */) {
      inString = true;
    } else if (ch === 123 /* { */ || ch === 91 /* [ */) {
      depth += 1;
      if (depth > maxDepth) {
        return false;
      }
    } else if (ch === 125 /* } */ || ch === 93 /* ] */) {
      if (depth > 0) depth -= 1;
    }
  }
  return true;
}

export function hasForbiddenPrototypeKey(value, depth = 0, maxDepth = 32) {
  if (value === null || typeof value !== "object") return false;
  if (depth > maxDepth) return true;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (hasForbiddenPrototypeKey(value[i], depth + 1, maxDepth)) return true;
    }
    return false;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_PROTOTYPE_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenPrototypeKey(value[key], depth + 1, maxDepth)) return true;
  }
  return false;
}

/**
 * Recursively sort object keys for deterministic canonical JSON hashing.
 * Throws on excessive nesting depth or forbidden prototype keys, and uses null-prototype objects.
 * @param {unknown} value
 * @param {number} [depth]
 * @param {number} [maxDepth]
 * @returns {unknown}
 */
export function canonicalize(value, depth = 0, maxDepth = 64) {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (depth > maxDepth) {
    throw new Error(`Maximum canonicalization depth (${maxDepth}) exceeded.`);
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item, depth + 1, maxDepth));
  }
  if (isPlainObject(value)) {
    const out = Object.create(null);
    for (const key of Object.getOwnPropertyNames(value).sort()) {
      if (FORBIDDEN_PROTOTYPE_KEYS.has(key)) {
        throw new Error(`Forbidden prototype key "${key}" in canonicalized object.`);
      }
      Object.defineProperty(out, key, {
        value: canonicalize(value[key], depth + 1, maxDepth),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return out;
  }
  return value;
}

function hashMutationPayload(expectedRevision, item) {
  const canonical = JSON.stringify({
    expectedRevision,
    item: canonicalize(item),
  });
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function computeSummaryStats(values) {
  const count = values.length;
  let sum = 0;
  let min = values[0];
  let max = values[0];

  for (let i = 0; i < count; i++) {
    const v = values[i];
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(count / 2);
  const median = count % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  return {
    count,
    sum,
    mean: sum / count,
    min,
    max,
    median,
  };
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

async function createLockFile(lockPath, payload) {
  const fh = await fs.open(lockPath, "wx", 0o600);
  try {
    await fh.writeFile(payload, "utf8");
    await fh.sync();
  } catch (err) {
    await fh.close().catch(() => {});
    await fs.rm(lockPath, { force: true }).catch(() => {});
    throw err;
  }
  await fh.close();
}

async function tryAcquireReclaimLock(reclaimPath) {
  const payload = JSON.stringify({ pid: process.pid, at: Date.now() }) + "\n";
  try {
    await createLockFile(reclaimPath, payload);
    return true;
  } catch (err) {
    if (err?.code !== "EEXIST") {
      return false;
    }
    try {
      const st = await fs.stat(reclaimPath);
      const raw = await fs.readFile(reclaimPath, "utf8");
      const meta = raw ? JSON.parse(raw) : null;
      const deadOrStale =
        (st.size === 0 && Date.now() - st.mtimeMs >= RECLAIM_LOCK_STALE_MS) ||
        (meta && !isProcessAlive(meta.pid)) ||
        Date.now() - st.mtimeMs >= RECLAIM_LOCK_STALE_MS * 2;
      if (deadOrStale) {
        await fs.rm(reclaimPath, { force: true }).catch(() => {});
        await createLockFile(reclaimPath, payload);
        return true;
      }
    } catch {
      // Another process is actively reclaiming or just released it.
    }
    return false;
  }
}

async function acquireDataDirLockHandle(dataDir, owner) {
  const resolvedDir = path.resolve(dataDir);
  await fs.mkdir(resolvedDir, { recursive: true, mode: 0o700 });

  const lockPath = path.join(resolvedDir, LOCK_FILENAME);
  const reclaimPath = `${lockPath}.reclaim.lock`;
  const token = crypto.randomUUID();
  const payload =
    JSON.stringify(
      {
        pid: process.pid,
        owner,
        acquiredAt: Date.now(),
        token,
      },
      null,
      2
    ) + "\n";

  const tryAcquire = async (allowStaleReclaim) => {
    try {
      await createLockFile(lockPath, payload);
      return;
    } catch (err) {
      if (!err || err.code !== "EEXIST") {
        throw err;
      }
    }

    let st = null;
    let meta = null;
    try {
      st = await fs.stat(lockPath);
      const raw = await fs.readFile(lockPath, "utf8");
      const parsed = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        meta = parsed;
      }
    } catch {
      // Unreadable or malformed lock file; handled below.
    }

    if (meta && Number.isInteger(meta.pid) && meta.pid > 0) {
      if (isProcessAlive(meta.pid)) {
        const holder = typeof meta.owner === "string" && meta.owner ? meta.owner : "another process";
        const stopHint =
          holder === "server"
            ? "Stop the running christopia-server"
            : `Wait for or stop the running ${holder} process`;
        throw new Error(
          `Data directory "${resolvedDir}" is currently locked by ${holder} (PID ${meta.pid}, lock file "${lockPath}"). ` +
            `${stopHint} before starting ${owner}. ` +
            `If you are certain no process is using this data directory, remove "${lockPath}" and retry.`
        );
      }

      if (allowStaleReclaim && st) {
        if (await tryAcquireReclaimLock(reclaimPath)) {
          try {
            const st2 = await fs.stat(lockPath).catch(() => null);
            if (
              st2 &&
              st2.dev === st.dev &&
              st2.ino === st.ino &&
              st2.size === st.size &&
              st2.mtimeMs === st.mtimeMs
            ) {
              const raw2 = await fs.readFile(lockPath, "utf8").catch(() => "");
              const meta2 = raw2 ? JSON.parse(raw2) : null;
              if (meta2 && meta2.token === meta.token && !isProcessAlive(meta2.pid)) {
                await fs.rm(lockPath, { force: true });
              }
            }
          } catch {
            // Lock changed or unreadable; let next tryAcquire handle or reject.
          } finally {
            await fs.rm(reclaimPath, { force: true }).catch(() => {});
          }
        }
        return tryAcquire(false);
      }
    }

    throw new Error(
      `Data directory "${resolvedDir}" is locked by an active or unreadable lock file at "${lockPath}". ` +
        `Stop any running christopia-server or CLI operation using this directory, or remove "${lockPath}" if no process is running, then retry.`
    );
  };

  await tryAcquire(true);

  let released = false;
  return {
    async assertOwned() {
      if (released) {
        throw new StoreError("lock_lost", 503, "Store data directory lock has been released.");
      }
      let parsed;
      try {
        const raw = await fs.readFile(lockPath, "utf8");
        parsed = JSON.parse(raw);
      } catch {
        throw new StoreError("lock_lost", 503, "Store data directory lock file is missing or unreadable.");
      }
      if (!isPlainObject(parsed) || parsed.token !== token) {
        throw new StoreError("lock_lost", 503, "Store data directory lock ownership was lost.");
      }
    },
    async release() {
      if (released) {
        return;
      }
      released = true;
      try {
        const raw = await fs.readFile(lockPath, "utf8");
        const parsed = JSON.parse(raw);
        if (isPlainObject(parsed) && parsed.token !== token) {
          return;
        }
      } catch (err) {
        if (err && err.code === "ENOENT") {
          return;
        }
      }
      await fs.rm(lockPath, { force: true });
    },
  };
}

/**
 * Acquire exclusive ownership of `dataDir` via an atomic lock file.
 * Reclaims stale locks whose PID is no longer alive, and refuses live or unreadable locks
 * with actionable recovery instructions.
 * @param {string} dataDir
 * @param {string} owner
 * @returns {Promise<() => Promise<void>>}
 */
export async function acquireDataDirLock(dataDir, owner) {
  const handle = await acquireDataDirLockHandle(dataDir, owner);
  return handle.release;
}

export class Store {
  #dataDir;
  #statePath;
  #limits;
  #state;
  #queue;
  #lockHandle;

  /**
   * @param {string} dataDir
   * @param {typeof DEFAULT_LIMITS} [limits]
   */
  constructor(dataDir, limits = DEFAULT_LIMITS) {
    this.#dataDir = path.resolve(dataDir);
    this.#statePath = path.join(this.#dataDir, STATE_FILENAME);
    this.#limits = limits;
    this.#state = createEmptyState();
    this.#queue = Promise.resolve();
    this.#lockHandle = null;
  }

  get dataDir() {
    return this.#dataDir;
  }

  get statePath() {
    return this.#statePath;
  }

  #withLock(fn) {
    const next = this.#queue.then(fn, fn);
    this.#queue = next.catch(() => {});
    return next;
  }

  async #assertLockOwned() {
    if (!this.#lockHandle) {
      throw new StoreError("lock_lost", 503, "Store is not initialized or has already been closed.");
    }
    await this.#lockHandle.assertOwned();
  }

  async init() {
    return this.#withLock(async () => {
      if (!this.#lockHandle) {
        this.#lockHandle = await acquireDataDirLockHandle(this.#dataDir, "server");
      }
      try {
        await fs.mkdir(this.#dataDir, { recursive: true, mode: 0o700 });
        try {
          const raw = await fs.readFile(this.#statePath, "utf8");
          if (!assertJsonDepth(raw, 48)) {
            throw new Error("Invalid state: exceeds maximum JSON nesting depth.");
          }
          this.#state = validateState(JSON.parse(raw));
        } catch (err) {
          if (err && err.code === "ENOENT") {
            this.#state = createEmptyState();
            await atomicWriteJson(this.#statePath, this.#state);
          } else {
            throw err;
          }
        }
      } catch (err) {
        const handle = this.#lockHandle;
        this.#lockHandle = null;
        if (handle) {
          await handle.release().catch(() => {});
        }
        throw err;
      }
    });
  }

  async close() {
    return this.#withLock(async () => {
      const handle = this.#lockHandle;
      this.#lockHandle = null;
      if (handle) {
        await handle.release();
      }
    });
  }

  #recordMetric() {
    this.#state.metrics.push({
      at: Date.now(),
      files: Object.keys(this.#state.files).length,
      jobs: this.#state.jobs.length,
    });
    if (this.#state.metrics.length > this.#limits.maxMetricsHistory) {
      this.#state.metrics = this.#state.metrics.slice(-this.#limits.maxMetricsHistory);
    }
  }

  async listFiles() {
    return this.#withLock(async () => ({
      files: Object.values(this.#state.files).map((record) => structuredClone(record)),
    }));
  }

  async getStatus() {
    return this.#withLock(async () => ({
      metrics: structuredClone(this.#state.metrics),
      jobs: structuredClone(this.#state.jobs),
      lastBackupAt: this.#state.lastBackupAt,
    }));
  }

  /**
   * @param {{ id: string, expectedRevision: number, mutationId: string, item: Record<string, unknown> }} params
   */
  async putFile({ id, expectedRevision, mutationId, item }) {
    if (
      typeof id !== "string" ||
      id.length === 0 ||
      id.length > this.#limits.maxFileIdLength ||
      id === "." ||
      id === ".." ||
      !SAFE_ID_RE.test(id) ||
      RESERVED_OBJECT_KEYS.has(id)
    ) {
      throw new StoreError(
        "invalid_file_id",
        400,
        `File id must match ${SAFE_ID_RE} and be 1..${this.#limits.maxFileIdLength} characters.`
      );
    }
    if (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision) || expectedRevision < 0) {
      throw new StoreError("invalid_expected_revision", 400, "expectedRevision must be a non-negative integer.");
    }
    if (
      typeof mutationId !== "string" ||
      mutationId.trim().length === 0 ||
      mutationId.length > this.#limits.maxMutationIdLength ||
      CONTROL_CHAR_RE.test(mutationId)
    ) {
      throw new StoreError(
        "invalid_mutation_id",
        400,
        `mutationId must be a non-empty string without control characters of at most ${this.#limits.maxMutationIdLength} characters.`
      );
    }
    if (!isPlainObject(item) || hasForbiddenPrototypeKey(item)) {
      throw new StoreError("invalid_item", 400, "item must be a safe JSON object.");
    }
    const itemBytes = Buffer.byteLength(JSON.stringify(item), "utf8");
    if (itemBytes > this.#limits.maxItemBytes) {
      throw new StoreError(
        "item_too_large",
        413,
        `item serialized size (${itemBytes} bytes) exceeds limit (${this.#limits.maxItemBytes} bytes).`
      );
    }

    const idempotencyKey = `${id}\0${mutationId}`;
    const payloadHash = hashMutationPayload(expectedRevision, item);

    return this.#withLock(async () => {
      await this.#assertLockOwned();
      const existingIdem = Object.hasOwn(this.#state.idempotency, idempotencyKey)
        ? this.#state.idempotency[idempotencyKey]
        : null;
      if (existingIdem) {
        if (existingIdem.payloadHash === payloadHash) {
          return {
            record: structuredClone(existingIdem.response),
            replayed: true,
          };
        }
        throw new StoreError(
          "idempotency_conflict",
          409,
          "mutationId was already committed with a different payload."
        );
      }

      const existingFile = Object.hasOwn(this.#state.files, id) ? this.#state.files[id] : null;
      const currentRevision = existingFile ? existingFile.revision : 0;

      if (!existingFile && Object.keys(this.#state.files).length >= this.#limits.maxFiles) {
        throw new StoreError(
          "file_limit_exceeded",
          413,
          `Maximum file limit (${this.#limits.maxFiles}) reached.`
        );
      }

      if (expectedRevision !== currentRevision) {
        throw new StoreError("stale_revision", 409, "Revision conflict.", {
          currentRevision,
          expectedRevision,
        });
      }

      const record = {
        id,
        revision: currentRevision + 1,
        item: structuredClone(item),
      };

      this.#state.files[id] = record;
      this.#state.idempotency[idempotencyKey] = {
        fileId: id,
        mutationId,
        payloadHash,
        response: structuredClone(record),
        at: Date.now(),
      };

      const idemKeys = Object.keys(this.#state.idempotency);
      if (idemKeys.length > this.#limits.maxIdempotencyEntries) {
        const toRemove = idemKeys.length - this.#limits.maxIdempotencyEntries;
        for (let i = 0; i < toRemove; i++) {
          delete this.#state.idempotency[idemKeys[i]];
        }
      }

      this.#recordMetric();
      await atomicWriteJson(this.#statePath, this.#state);

      return {
        record: structuredClone(record),
        replayed: false,
      };
    });
  }

  /**
   * @param {unknown} values
   */
  async runSummaryJob(values) {
    if (!Array.isArray(values) || values.length === 0) {
      throw new StoreError("invalid_job_values", 400, "values must be a non-empty array of finite numbers.");
    }
    if (values.length > this.#limits.maxJobValues) {
      throw new StoreError(
        "job_values_limit_exceeded",
        413,
        `values length (${values.length}) exceeds limit (${this.#limits.maxJobValues}).`
      );
    }
    for (let i = 0; i < values.length; i++) {
      if (typeof values[i] !== "number" || !Number.isFinite(values[i])) {
        throw new StoreError("invalid_job_values", 400, `values[${i}] must be a finite number.`);
      }
    }

    const result = computeSummaryStats(values);
    const job = {
      id: crypto.randomUUID(),
      status: "completed",
      result,
    };

    return this.#withLock(async () => {
      await this.#assertLockOwned();
      this.#state.jobs.push(job);
      if (this.#state.jobs.length > this.#limits.maxJobsHistory) {
        this.#state.jobs = this.#state.jobs.slice(-this.#limits.maxJobsHistory);
      }
      this.#recordMetric();
      await atomicWriteJson(this.#statePath, this.#state);
      return structuredClone(job);
    });
  }
}
