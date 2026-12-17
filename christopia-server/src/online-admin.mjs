import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { resolveDataDir } from "./config.mjs";
import {
  acquireOnlineLock,
  loadOnlineDb,
  normalizeUsername,
  saveOnlineDb,
} from "./online.mjs";

const ALLOWED_ROLES = new Set(["user", "moderator"]);

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Provision a one-use signup code locally in `online.json`.
 * @param {{ dataDir?: string, role?: "user" | "moderator", note?: string }} [options]
 */
export async function provisionInviteCode({ dataDir, role = "user", note = "" } = {}) {
  if (!ALLOWED_ROLES.has(role)) {
    throw new Error(`Invalid role "${role}": must be "user" or "moderator".`);
  }
  if (typeof note !== "string" || note.length > 200) {
    throw new Error("Note must be a string up to 200 characters.");
  }

  const resolvedDataDir = resolveDataDir(dataDir);
  const code = crypto.randomBytes(16).toString("base64url");
  const codeHash = sha256Hex(code);
  const createdAt = Date.now();

  const release = await acquireOnlineLock(resolvedDataDir);
  try {
    const db = await loadOnlineDb(resolvedDataDir);
    db.inviteCodes[codeHash] = {
      id: crypto.randomUUID(),
      role,
      note: note.trim(),
      createdAt,
      usedAt: null,
      usedBy: null,
    };
    await saveOnlineDb(resolvedDataDir, db);
  } finally {
    await release();
  }

  return {
    code,
    role,
    createdAt,
    dataDir: resolvedDataDir,
  };
}

/**
 * Assign a local role ("user" or "moderator") to an existing registered account.
 * @param {{ dataDir?: string, username: string, role: "user" | "moderator" }} options
 */
export async function setUserRole({ dataDir, username, role }) {
  if (!ALLOWED_ROLES.has(role)) {
    throw new Error(`Invalid role "${role}": must be "user" or "moderator".`);
  }
  const normalized = normalizeUsername(username);
  const resolvedDataDir = resolveDataDir(dataDir);

  const release = await acquireOnlineLock(resolvedDataDir);
  try {
    const db = await loadOnlineDb(resolvedDataDir);
    const user = db.users[normalized];
    if (!user) {
      throw new Error(`User "${normalized}" not found.`);
    }
    user.role = role;
    await saveOnlineDb(resolvedDataDir, db);
  } finally {
    await release();
  }

  return {
    username: normalized,
    role,
    dataDir: resolvedDataDir,
  };
}

/**
 * List invite code metadata (without exposing raw codes) from `online.json`.
 * @param {{ dataDir?: string }} [options]
 */
export async function listInviteCodes({ dataDir } = {}) {
  const resolvedDataDir = resolveDataDir(dataDir);
  const release = await acquireOnlineLock(resolvedDataDir);
  try {
    const db = await loadOnlineDb(resolvedDataDir);
    return Object.values(db.inviteCodes).map((entry) => ({
      id: entry.id,
      role: entry.role,
      note: entry.note,
      createdAt: entry.createdAt,
      usedAt: entry.usedAt,
      usedBy: entry.usedBy,
    }));
  } finally {
    await release();
  }
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const command = args[0];
  const flags = {
    dataDir: process.env.CHRISTOPIA_DATA_DIR,
    role: "user",
    note: "",
    username: undefined,
  };

  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--data-dir" && i + 1 < args.length) {
      flags.dataDir = args[++i];
    } else if (arg === "--role" && i + 1 < args.length) {
      flags.role = args[++i];
    } else if (arg === "--note" && i + 1 < args.length) {
      flags.note = args[++i];
    } else if (arg === "--username" && i + 1 < args.length) {
      flags.username = args[++i];
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return { command, flags };
}

function printUsage() {
  console.error(
    [
      "Usage:",
      "  node src/online-admin.mjs create-code [--role user|moderator] [--note <text>] [--data-dir <dir>]",
      "  node src/online-admin.mjs set-role --username <name> --role <user|moderator> [--data-dir <dir>]",
      "  node src/online-admin.mjs list-codes [--data-dir <dir>]",
    ].join("\n")
  );
}

async function main() {
  const { command, flags } = parseArgs(process.argv);

  if (command === "create-code") {
    const result = await provisionInviteCode({
      dataDir: flags.dataDir,
      role: flags.role,
      note: flags.note,
    });
    console.log(JSON.stringify({ ok: true, action: "create-code", ...result }));
    return;
  }

  if (command === "set-role") {
    if (!flags.username) {
      throw new Error("--username is required for set-role.");
    }
    const result = await setUserRole({
      dataDir: flags.dataDir,
      username: flags.username,
      role: flags.role,
    });
    console.log(JSON.stringify({ ok: true, action: "set-role", ...result }));
    return;
  }

  if (command === "list-codes") {
    const codes = await listInviteCodes({ dataDir: flags.dataDir });
    console.log(JSON.stringify({ ok: true, action: "list-codes", codes }));
    return;
  }

  printUsage();
  process.exit(2);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
