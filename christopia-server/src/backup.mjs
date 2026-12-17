import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { isPathInside, REPO_ROOT, resolveDataDir } from "./config.mjs";
import {
  acquireDataDirLock,
  atomicWriteJson,
  canonicalize,
  isPlainObject,
  STATE_FILENAME,
  validateState,
} from "./store.mjs";

export const BACKUP_FORMAT = "christopia-backup-v1";

function hashState(state) {
  const canonical = JSON.stringify(canonicalize(state));
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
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

/**
 * Create a checksummed local backup of `state.json` and update `lastBackupAt` after snapshot output succeeds.
 * @param {{ dataDir?: string, outFile: string }} options
 */
export async function createBackup({ dataDir, outFile }) {
  if (!outFile || !outFile.trim()) {
    throw new Error("outFile is required for backup.");
  }

  const resolvedDataDir = resolveDataDir(dataDir);
  const resolvedOut = await resolveSafeBackupOutFile(outFile, resolvedDataDir);
  const statePath = path.join(resolvedDataDir, STATE_FILENAME);

  const releaseLock = await acquireDataDirLock(resolvedDataDir, "backup");
  try {
    const raw = await fs.readFile(statePath, "utf8");
    const state = validateState(JSON.parse(raw));

    const backupAt = Date.now();
    state.lastBackupAt = backupAt;

    const envelope = {
      format: BACKUP_FORMAT,
      createdAt: backupAt,
      sha256: hashState(state),
      state,
    };

    await atomicWriteJson(resolvedOut, envelope);

    // Persist updated lastBackupAt only after the backup snapshot has been written successfully.
    await atomicWriteJson(statePath, state);

    return {
      outFile: resolvedOut,
      createdAt: backupAt,
      sha256: envelope.sha256,
      files: Object.keys(state.files).length,
      jobs: state.jobs.length,
    };
  } finally {
    await releaseLock();
  }
}

/**
 * Verify and atomically restore a local backup into `dataDir`.
 * @param {{ inFile: string, dataDir?: string, force?: boolean }} options
 */
export async function restoreBackup({ inFile, dataDir, force = false }) {
  if (!inFile || !inFile.trim()) {
    throw new Error("inFile is required for restore.");
  }

  const resolvedDataDir = resolveDataDir(dataDir);
  const resolvedIn = path.resolve(inFile);
  const raw = await fs.readFile(resolvedIn, "utf8");
  const envelope = JSON.parse(raw);

  if (!isPlainObject(envelope) || envelope.format !== BACKUP_FORMAT) {
    throw new Error(`Invalid backup format: expected ${BACKUP_FORMAT}.`);
  }
  if (typeof envelope.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(envelope.sha256)) {
    throw new Error("Invalid backup: missing or malformed sha256 checksum.");
  }

  const state = validateState(envelope.state);
  const actualHash = hashState(state);
  if (actualHash !== envelope.sha256.toLowerCase()) {
    throw new Error("Backup integrity check failed: sha256 mismatch.");
  }

  const targetStatePath = path.join(resolvedDataDir, STATE_FILENAME);
  const releaseLock = await acquireDataDirLock(resolvedDataDir, "restore");
  try {
    if (!force) {
      let exists = true;
      try {
        await fs.access(targetStatePath);
      } catch (err) {
        if (err && err.code === "ENOENT") {
          exists = false;
        } else {
          throw err;
        }
      }
      if (exists) {
        throw new Error(
          `Target state already exists at "${targetStatePath}". Pass --force to overwrite.`
        );
      }
    }

    await atomicWriteJson(targetStatePath, state);

    return {
      dataDir: resolvedDataDir,
      statePath: targetStatePath,
      restoredAt: Date.now(),
      lastBackupAt: state.lastBackupAt,
      files: Object.keys(state.files).length,
      jobs: state.jobs.length,
    };
  } finally {
    await releaseLock();
  }
}
