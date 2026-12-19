import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { isPathInside, REPO_ROOT, resolveDataDir } from "./config.mjs";
import { acquireOnlineLock, ONLINE_FILENAME, validateOnlineDb } from "./online.mjs";
import {
  acquireDataDirLock,
  atomicWriteJson,
  atomicWriteRaw,
  canonicalize,
  isPlainObject,
  STATE_FILENAME,
  validateState,
} from "./store.mjs";

export const BACKUP_FORMAT_V1 = "christopia-backup-v1";
export const BACKUP_FORMAT = "christopia-backup-v2";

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

  return resolvedOut;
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
  if (envelope.format !== BACKUP_FORMAT && envelope.format !== BACKUP_FORMAT_V1) {
    throw new Error(`Invalid backup format: expected ${BACKUP_FORMAT} or ${BACKUP_FORMAT_V1}.`);
  }
  if (typeof envelope.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(envelope.sha256)) {
    throw new Error("Invalid backup: missing or malformed sha256 checksum.");
  }

  const state = validateState(envelope.state);

  if (envelope.format === BACKUP_FORMAT_V1) {
    if (envelope.online !== undefined) {
      throw new Error("Invalid v1 backup: unexpected online payload.");
    }
    const actualHash = hashCanonical(state);
    if (actualHash !== envelope.sha256.toLowerCase()) {
      throw new Error("Backup integrity check failed: sha256 mismatch.");
    }
    return { format: BACKUP_FORMAT_V1, state, online: null };
  }

  const rawOnline = envelope.online ?? null;
  if (rawOnline !== null) {
    validateOnlineDb(rawOnline);
  }
  const actualHash = hashCanonical({ state, online: rawOnline });
  if (actualHash !== envelope.sha256.toLowerCase()) {
    throw new Error("Backup integrity check failed: sha256 mismatch.");
  }

  return {
    format: BACKUP_FORMAT,
    state,
    online: rawOnline !== null ? sanitizeOnlineDb(rawOnline) : null,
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

      await atomicWriteJson(resolvedOut, envelope);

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
  if (!inFile || !inFile.trim()) {
    throw new Error("inFile is required for restore.");
  }

  const resolvedDataDir = resolveDataDir(dataDir);
  const resolvedIn = path.resolve(inFile);
  const raw = await fs.readFile(resolvedIn, "utf8");
  const { format, state, online } = parseAndVerifyBackupEnvelope(JSON.parse(raw));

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
