import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);
export const MIN_TOKEN_LENGTH = 16;

const SERVER_ROOT = path.resolve(import.meta.dirname, "..");
export const REPO_ROOT = path.resolve(SERVER_ROOT, "..");

export const DEFAULT_PORT = 8787;
export const DEFAULT_HOST = "127.0.0.1";

export const DEFAULT_LIMITS = Object.freeze({
  maxBodyBytes: 1024 * 1024, // 1 MiB
  maxFileIdLength: 128,
  maxMutationIdLength: 128,
  maxItemBytes: 256 * 1024, // 256 KiB
  maxFiles: 500,
  maxJobValues: 10_000,
  maxJobsHistory: 100,
  maxMetricsHistory: 200,
  maxIdempotencyEntries: 1000,
});

/**
 * Check whether `targetPath` is equal to or nested inside `parentPath`.
 * @param {string} targetPath
 * @param {string} parentPath
 * @returns {boolean}
 */
export function isPathInside(targetPath, parentPath) {
  const rel = path.relative(path.resolve(parentPath), path.resolve(targetPath));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Parse and validate an exact origin string (`http://host[:port]` or `https://host[:port]`).
 * @param {string} raw
 * @returns {string}
 */
export function parseExactOrigin(raw) {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "*" || trimmed.includes("*")) {
    throw new Error(`Invalid CORS origin "${raw}": wildcard origins are not allowed.`);
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid CORS origin "${raw}": must be a valid URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Invalid CORS origin "${raw}": protocol must be http: or https:.`);
  }
  if (parsed.origin !== trimmed) {
    throw new Error(
      `Invalid CORS origin "${raw}": must be an exact origin without path, query, hash, or trailing slash.`
    );
  }
  return parsed.origin;
}

function resolveRealishPathSync(targetPath) {
  let current = path.resolve(targetPath);
  const trailing = [];

  while (true) {
    try {
      const real = fs.realpathSync(current);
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

/**
 * Resolve and validate the private data directory (must be outside the repository, even via symlinks).
 * @param {string | undefined} rawDir
 * @returns {string}
 */
export function resolveDataDir(rawDir) {
  const candidate =
    rawDir && rawDir.trim()
      ? rawDir.trim()
      : path.join(os.homedir(), ".christopia-server", "data");
  const resolved = path.resolve(candidate);
  const realResolved = resolveRealishPathSync(resolved);
  const realRepoRoot = resolveRealishPathSync(REPO_ROOT);
  if (isPathInside(resolved, REPO_ROOT) || isPathInside(realResolved, realRepoRoot)) {
    throw new Error(
      `Invalid data directory "${resolved}": private data must reside outside the repository ("${REPO_ROOT}").`
    );
  }
  return resolved;
}

/**
 * Load and validate server configuration from environment variables and optional overrides.
 * @param {Record<string, string | undefined>} [env]
 * @param {Partial<{
 *   host: string,
 *   port: number,
 *   token: string,
 *   allowedOrigins: string[],
 *   dataDir: string,
 *   limits: Partial<typeof DEFAULT_LIMITS>
 * }>} [overrides]
 */
export function loadConfig(env = process.env, overrides = {}) {
  const host = (overrides.host ?? env.CHRISTOPIA_HOST ?? DEFAULT_HOST).trim().toLowerCase();
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `Invalid host "${host}": christopia-server only binds to loopback addresses (127.0.0.1, ::1, localhost).`
    );
  }

  const rawPort = overrides.port ?? (env.CHRISTOPIA_PORT ?? String(DEFAULT_PORT));
  const port = typeof rawPort === "number" ? rawPort : Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port "${rawPort}": must be an integer between 0 and 65535.`);
  }

  const token = (overrides.token ?? env.CHRISTOPIA_TOKEN ?? "").trim();
  if (!token) {
    throw new Error(
      "Missing bearer token: set CHRISTOPIA_TOKEN in the environment before starting christopia-server."
    );
  }
  if (token.length < MIN_TOKEN_LENGTH || /[\s\u0000-\u001f\u007f]/.test(token)) {
    throw new Error(
      `Invalid bearer token: CHRISTOPIA_TOKEN must be at least ${MIN_TOKEN_LENGTH} non-whitespace characters.`
    );
  }

  let allowedOrigins;
  if (overrides.allowedOrigins) {
    allowedOrigins = overrides.allowedOrigins.map(parseExactOrigin);
  } else {
    const rawOrigins = env.CHRISTOPIA_CORS_ORIGINS ?? env.CHRISTOPIA_CORS_ORIGIN ?? "";
    allowedOrigins = rawOrigins
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(parseExactOrigin);
  }

  const dataDir = resolveDataDir(overrides.dataDir ?? env.CHRISTOPIA_DATA_DIR);

  const limits = Object.freeze({
    ...DEFAULT_LIMITS,
    ...(overrides.limits ?? {}),
  });

  return Object.freeze({
    host,
    port,
    token,
    allowedOrigins: Object.freeze([...new Set(allowedOrigins)]),
    dataDir,
    limits,
  });
}
