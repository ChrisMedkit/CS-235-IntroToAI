import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { isPathInside, REPO_ROOT, resolveDataDir } from "./config.mjs";
import { acquireOnlineLock, ONLINE_FILENAME, ONLINE_LOCK_FILENAME, validateOnlineDb } from "./online.mjs";
import {
  acquireDataDirLock,
  assertJsonDepth,
  atomicWriteJson,
  atomicWriteRaw,
  canonicalize,
  hasForbiddenPrototypeKey,
  isPlainObject,
  LOCK_FILENAME,
  STATE_FILENAME,
  validateState,
} from "./store.mjs";

export const BACKUP_FORMAT_V1 = "christopia-backup-v1";
export const BACKUP_FORMAT = "christopia-backup-v2";
export const MAX_BACKUP_FILE_BYTES = 64 * 1024 * 1024; // 64 MiB

function hashCanonical(value) {
  const canonical = JSON.stringify(canonicalize(value));
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function sanitizeOnlineDb(db) {
  const validated = validateOnlineDb(db);
  const usedInviteCodes = {};
  for (const [codeHash, record] of Object.entries(validated.inviteCodes)) {
    if (isPlainObject(record) && typeof record.usedAt === "number" && Number.isFinite(record.usedAt)) {
      usedInviteCodes[codeHash] = record;
    }
  }
  return {
    ...validated,
    sessions: {},
    inviteCodes: usedInviteCodes,
  };
}

async function resolveRealishPath(targetPath) {
  let current = path.resolve(targetPath);
  const trailing = [];

  while (true) {
    try {
      const real = await fs.realpath(current);
      return trailing.length === 0 ? real : path.join(real, ...trailing.reverse());
    } catch (err) {
      if (!err || err.code !== "ENOENT") {
        throw err;
      }
      const parent = path.dirname(current);
      if (parent === current) {
        return path.resolve(targetPath);
      }
      trailing.push(path.basename(current));
      current = parent;
    }
  }
}

const PROTECTED_BACKUP_FILENAMES = new Set([
  STATE_FILENAME.toLowerCase(),
  ONLINE_FILENAME.toLowerCase(),
  LOCK_FILENAME.toLowerCase(),
  ONLINE_LOCK_FILENAME.toLowerCase(),
  ".online.lock",
]);

async function resolveSafeBackupOutFile(outFile, resolvedDataDir) {
  const resolvedOut = path.resolve(outFile);
  const [realOut, realDataDir, realRepoRoot] = await Promise.all([
    resolveRealishPath(resolvedOut),
    resolveRealishPath(resolvedDataDir),
    resolveRealishPath(REPO_ROOT),
  ]);

  if (isPathInside(resolvedOut, resolvedDataDir) || isPathInside(realOut, realDataDir)) {
    throw new Error(
      `Invalid backup output "${resolvedOut}": backup files must reside outside the private data directory ("${resolvedDataDir}").`
    );
  }
  if (isPathInside(resolvedOut, REPO_ROOT) || isPathInside(realOut, realRepoRoot)) {
    throw new Error(
      `Invalid backup output "${resolvedOut}": backup files must reside outside the repository ("${REPO_ROOT}").`
    );
  }

  const outBaseName = path.basename(resolvedOut);
  const realBaseName = path.basename(realOut);
  if (
    PROTECTED_BACKUP_FILENAMES.has(outBaseName.toLowerCase()) ||
    PROTECTED_BACKUP_FILENAMES.has(realBaseName.toLowerCase())
  ) {
    throw new Error(
      `Invalid backup output "${resolvedOut}": refusing to overwrite or target database/lock filename "${outBaseName}".`
    );
  }

  try {
    await fs.lstat(resolvedOut);
    throw new Error(
      `Invalid backup output "${resolvedOut}": destination already exists; refusing to overwrite existing file.`
    );
  } catch (err) {
    if (!err || err.code !== "ENOENT") {
      throw err;
    }
  }

  return resolvedOut;
}

/**
 * Atomically publish JSON data to a new `filePath` without overwriting any
 * existing entry (write 0600 unique temp -> fsync -> hard link -> unlink temp).
 * @param {string} filePath
 * @param {unknown} data
 */
async function atomicWriteExclusiveJson(filePath, data) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });

  const tmpPath = path.join(dir, `${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomUUID()}`);
  const payload = JSON.stringify(data) + "\n";

  let fh;
  try {
    fh = await fs.open(tmpPath, "wx", 0o600);
    await fh.writeFile(payload, "utf8");
    await fh.sync();
    await fh.close();
    fh = undefined;

    try {
      await fs.link(tmpPath, filePath);
    } catch (err) {
      if (err && err.code === "EEXIST") {
        throw new Error(
          `Invalid backup output "${filePath}": destination already exists; refusing to overwrite existing file.`
        );
      }
      throw err;
    }

    await fs.unlink(tmpPath);

    // Best-effort directory fsync for crash durability of the link/unlink.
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

async function readOptionalOnlineDb(onlinePath) {
  let raw;
  try {
    raw = await fs.readFile(onlinePath, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return null;
    }
    throw err;
  }
  if (!assertJsonDepth(raw, 48)) {
    throw new Error("Invalid online state: exceeds maximum JSON nesting depth.");
  }
  return sanitizeOnlineDb(JSON.parse(raw));
}

async function readSnapshotFile(filePath) {
  try {
    const buffer = await fs.readFile(filePath);
    return { exists: true, buffer };
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return { exists: false, buffer: null };
    }
    throw err;
  }
}

async function restoreSnapshotFile(filePath, snapshot) {
  try {
    if (snapshot.exists) {
      await atomicWriteRaw(filePath, snapshot.buffer);
    } else {
      await fs.rm(filePath, { force: true });
    }
  } catch {
    // Best-effort rollback; preserve the original failure.
  }
}

function parseAndVerifyBackupEnvelope(envelope) {
  if (!isPlainObject(envelope)) {
    throw new Error(`Invalid backup format: expected ${BACKUP_FORMAT} or ${BACKUP_FORMAT_V1}.`);
  }
  if (hasForbiddenPrototypeKey(envelope, 0, 64)) {
    throw new Error("Invalid backup: contains disallowed property keys or exceeds maximum nesting depth.");
  }
  if (envelope.format !== BACKUP_FORMAT && envelope.format !== BACKUP_FORMAT_V1) {
    throw new Error(`Invalid backup format: expected ${BACKUP_FORMAT} or ${BACKUP_FORMAT_V1}.`);
  }
  if (typeof envelope.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(envelope.sha256)) {
    throw new Error("Invalid backup: missing or malformed sha256 checksum.");
  }
  if (
    envelope.createdAt !== undefined &&
    (typeof envelope.createdAt !== "number" || !Number.isFinite(envelope.createdAt))
  ) {
    throw new Error("Invalid backup: createdAt must be a finite number.");
  }

  const normalizedSha256 = envelope.sha256.toLowerCase();
  const createdAt = envelope.createdAt ?? null;
  const state = validateState(envelope.state);

  if (envelope.format === BACKUP_FORMAT_V1) {
    if (envelope.online !== undefined) {
      throw new Error("Invalid v1 backup: unexpected online payload.");
    }
    const actualHash = hashCanonical(state);
    if (actualHash !== normalizedSha256) {
      throw new Error("Backup integrity check failed: sha256 mismatch.");
    }
    return { format: BACKUP_FORMAT_V1, createdAt, sha256: normalizedSha256, state, online: null };
  }

  if (!Object.hasOwn(envelope, "online")) {
    throw new Error("Invalid v2 backup: missing online payload (expected object or null).");
  }
  const rawOnline = envelope.online;
  if (rawOnline !== null) {
    validateOnlineDb(rawOnline);
  }
  const actualHash = hashCanonical({ state, online: rawOnline });
  if (actualHash !== normalizedSha256) {
    throw new Error("Backup integrity check failed: sha256 mismatch.");
  }

  return {
    format: BACKUP_FORMAT,
    createdAt,
    sha256: normalizedSha256,
    state,
    online: rawOnline !== null ? sanitizeOnlineDb(rawOnline) : null,
  };
}

async function readAndVerifyBackup(inFile, action = "backup verification") {
  if (!inFile || !inFile.trim()) {
    throw new Error(`inFile is required for ${action}.`);
  }

  const resolvedIn = path.resolve(inFile);
  const st = await fs.stat(resolvedIn);
  if (!st.isFile()) {
    throw new Error(`Invalid backup "${resolvedIn}": input path must be a regular file.`);
  }
  if (st.size > MAX_BACKUP_FILE_BYTES) {
    throw new Error(
      `Invalid backup "${resolvedIn}": file size (${st.size} bytes) exceeds maximum (${MAX_BACKUP_FILE_BYTES} bytes).`
    );
  }
  const raw = await fs.readFile(resolvedIn, "utf8");
  if (!assertJsonDepth(raw, 64)) {
    throw new Error("Invalid backup: exceeds maximum JSON nesting depth.");
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid backup: malformed JSON (${err.message}).`);
  }

  const verified = parseAndVerifyBackupEnvelope(parsed);
  return {
    inFile: resolvedIn,
    ...verified,
  };
}

/**
 * Read-only verification of a backup file's format, schema, and sha256 checksum.
 * Does not touch `dataDir` or acquire any locks.
 * @param {{ inFile: string }} options
 */
export async function verifyBackup({ inFile }) {
  const {
    inFile: resolvedIn,
    format,
    createdAt,
    sha256,
    state,
    online,
  } = await readAndVerifyBackup(inFile, "verify-backup");

  return {
    valid: true,
    format,
    inFile: resolvedIn,
    createdAt,
    sha256,
    lastBackupAt: state.lastBackupAt,
    files: Object.keys(state.files).length,
    jobs: state.jobs.length,
    hasOnline: online !== null,
    onlineUsers: online ? Object.keys(online.users).length : 0,
  };
}

/**
 * Create a checksummed local backup of `state.json` (and `online.json` if present,
 * excluding active sessions and unused invite codes) and update `lastBackupAt` after
 * snapshot output succeeds.
 * @param {{ dataDir?: string, outFile: string }} options
 */
export async function createBackup({ dataDir, outFile }) {
  if (!outFile || !outFile.trim()) {
    throw new Error("outFile is required for backup.");
  }

  const resolvedDataDir = resolveDataDir(dataDir);
  const resolvedOut = await resolveSafeBackupOutFile(outFile, resolvedDataDir);
  const statePath = path.join(resolvedDataDir, STATE_FILENAME);
  const onlinePath = path.join(resolvedDataDir, ONLINE_FILENAME);

  const releaseDataDirLock = await acquireDataDirLock(resolvedDataDir, "backup");
  try {
    const releaseOnlineLock = await acquireOnlineLock(resolvedDataDir);
    try {
      const rawState = await fs.readFile(statePath, "utf8");
      if (!assertJsonDepth(rawState, 48)) {
        throw new Error("Invalid state: exceeds maximum JSON nesting depth.");
      }
      const state = validateState(JSON.parse(rawState));
      const online = await readOptionalOnlineDb(onlinePath);

      const backupAt = Date.now();
      state.lastBackupAt = backupAt;

      const envelope = {
        format: BACKUP_FORMAT,
        createdAt: backupAt,
        sha256: hashCanonical({ state, online }),
        state,
        online,
      };

      await atomicWriteExclusiveJson(resolvedOut, envelope);

      // Persist updated lastBackupAt only after the backup snapshot has been written successfully.
      await atomicWriteJson(statePath, state);

      return {
        format: BACKUP_FORMAT,
        outFile: resolvedOut,
        createdAt: backupAt,
        sha256: envelope.sha256,
        files: Object.keys(state.files).length,
        jobs: state.jobs.length,
        hasOnline: online !== null,
        onlineUsers: online ? Object.keys(online.users).length : 0,
      };
    } finally {
      await releaseOnlineLock();
    }
  } finally {
    await releaseDataDirLock();
  }
}

/**
 * Verify and atomically restore a local backup (v1 or v2) into `dataDir`.
 * Excludes sessions and active invite codes on restore and rolls back partial writes on failure.
 * Legacy v1 backups are Home-only and leave any existing `online.json` untouched even with `--force`.
 * @param {{ inFile: string, dataDir?: string, force?: boolean }} options
 */
export async function restoreBackup({ inFile, dataDir, force = false }) {
  const { format, state, online } = await readAndVerifyBackup(inFile, "restore");
  const resolvedDataDir = resolveDataDir(dataDir);

  const targetStatePath = path.join(resolvedDataDir, STATE_FILENAME);
  const targetOnlinePath = path.join(resolvedDataDir, ONLINE_FILENAME);

  const releaseDataDirLock = await acquireDataDirLock(resolvedDataDir, "restore");
  try {
    const releaseOnlineLock = await acquireOnlineLock(resolvedDataDir);
    try {
      const [prevState, prevOnline] = await Promise.all([
        readSnapshotFile(targetStatePath),
        readSnapshotFile(targetOnlinePath),
      ]);

      if (!force && (prevState.exists || prevOnline.exists)) {
        const existing = [];
        if (prevState.exists) existing.push(STATE_FILENAME);
        if (prevOnline.exists) existing.push(ONLINE_FILENAME);
        throw new Error(
          `Target data already exists in "${resolvedDataDir}" (${existing.join(", ")}). Pass --force to overwrite.`
        );
      }

      let stateChanged = false;
      let onlineChanged = false;
      try {
        await atomicWriteJson(targetStatePath, state);
        stateChanged = true;

        if (format === BACKUP_FORMAT) {
          if (online !== null) {
            await atomicWriteJson(targetOnlinePath, online);
            onlineChanged = true;
          } else if (prevOnline.exists) {
            await fs.rm(targetOnlinePath);
            onlineChanged = true;
          }
        }
      } catch (err) {
        if (onlineChanged) {
          await restoreSnapshotFile(targetOnlinePath, prevOnline);
        }
        if (stateChanged) {
          await restoreSnapshotFile(targetStatePath, prevState);
        }
        throw err;
      }

      return {
        format,
        dataDir: resolvedDataDir,
        statePath: targetStatePath,
        onlinePath: online !== null ? targetOnlinePath : null,
        restoredAt: Date.now(),
        lastBackupAt: state.lastBackupAt,
        files: Object.keys(state.files).length,
        jobs: state.jobs.length,
        hasOnline: online !== null,
        onlineUsers: online ? Object.keys(online.users).length : 0,
      };
    } finally {
      await releaseOnlineLock();
    }
  } finally {
    await releaseDataDirLock();
  }
}
