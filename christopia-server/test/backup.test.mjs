import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { BACKUP_FORMAT, BACKUP_FORMAT_V1, createBackup, restoreBackup, verifyBackup } from "../src/backup.mjs";
import { acquireOnlineLock, createOnline, ONLINE_FILENAME, ONLINE_LOCK_FILENAME } from "../src/online.mjs";
import { provisionInviteCode } from "../src/online-admin.mjs";
import { startServer } from "../src/server.mjs";
import { canonicalize, STATE_FILENAME } from "../src/store.mjs";

const execFileAsync = promisify(execFile);
const CLI_PATH = path.resolve(import.meta.dirname, "../src/cli.mjs");
const TEST_TOKEN = "synthetic-backup-test-token-0123456789";
const ALLOWED_ORIGIN = "http://127.0.0.1:4173";

function hashCanonical(value) {
  return crypto.createHash("sha256").update(JSON.stringify(canonicalize(value)), "utf8").digest("hex");
}

async function makeTempDir(t, prefix) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function startTestServer(dataDir, extra = {}) {
  return startServer({
    host: "127.0.0.1",
    port: 0,
    token: TEST_TOKEN,
    allowedOrigins: [ALLOWED_ORIGIN],
    dataDir,
    ...extra,
  });
}

test("CLI backup and restore recovers state.json and online.json (accounts, encrypted journals, experiments) in fresh dir while excluding sessions and active invites", async (t) => {
  const dataDir = await makeTempDir(t, "christopia-bkp-v2-src-");
  const backupDir = await makeTempDir(t, "christopia-bkp-v2-out-");
  const restoreDir = await makeTempDir(t, "christopia-bkp-v2-dst-");
  const backupFile = path.join(backupDir, "full-backup.json");

  const prevInvites = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";
  t.after(() => {
    if (prevInvites === undefined) {
      delete process.env.CHRISTOPIA_ONLINE_INVITES;
    } else {
      process.env.CHRISTOPIA_ONLINE_INVITES = prevInvites;
    }
  });

  const { code: aliceCode } = await provisionInviteCode({ dataDir, role: "user", note: "alice-used" });
  const { code: unusedCode } = await provisionInviteCode({ dataDir, role: "moderator", note: "active-unused" });

  let srv = await startTestServer(dataDir);
  t.after(async () => {
    if (srv) await srv.close();
  });

  // Create Drive file in state.json
  const filePut = await fetch(`${srv.url}/files/note-1`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${TEST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "m-note-1",
      item: { title: "Backup Note", trashed: false },
    }),
  });
  assert.equal(filePut.status, 200);

  // Register account (consumes aliceCode and creates an active session),
  // store encrypted journal, and create an experiment via online service.
  await srv.close();
  srv = null;

  const onlineBefore = createOnline({
    dataDir,
    env: { CHRISTOPIA_ONLINE_INVITES: "1" },
  });
  const regRes = await onlineBefore({
    action: "register",
    body: {
      username: "alice",
      password: "alice-password-123",
      code: aliceCode,
    },
  });
  assert.equal(regRes.status, 201);
  const oldSessionToken = regRes.body.token;
  assert.ok(oldSessionToken);

  const encryptedVault = {
    salt: Buffer.from("synthetic-salt-16").toString("base64"),
    iterations: 100000,
    check: {
      iv: Buffer.from("synthetic-iv-1").toString("base64"),
      data: Buffer.from("synthetic-check-data").toString("base64"),
    },
    pages: {
      iv: Buffer.from("synthetic-iv-2").toString("base64"),
      data: Buffer.from("synthetic-pages-data").toString("base64"),
    },
  };
  const journalPutRes = await onlineBefore({
    action: "social",
    token: oldSessionToken,
    body: {
      op: "journalPut",
      expectedRevision: 0,
      vault: encryptedVault,
    },
  });
  assert.equal(journalPutRes.status, 200);
  assert.equal(journalPutRes.body.revision, 1);

  const expCreateRes = await onlineBefore({
    action: "experiments",
    token: oldSessionToken,
    body: {
      op: "create",
      mutationId: "exp-create-1",
      title: "Backup Experiment",
      record: {
        version: 1,
        type: "note",
        data: { text: "Persisted experiment body" },
      },
    },
  });
  assert.equal(expCreateRes.status, 200);
  const expId = expCreateRes.body.id;

  const { stdout: backupStdout } = await execFileAsync(process.execPath, [
    CLI_PATH,
    "backup",
    "--data-dir",
    dataDir,
    "--out",
    backupFile,
  ]);
  const backupOut = JSON.parse(backupStdout);
  assert.equal(backupOut.ok, true);
  assert.equal(backupOut.format, BACKUP_FORMAT);
  assert.equal(backupOut.files, 1);
  assert.equal(backupOut.hasOnline, true);
  assert.equal(backupOut.onlineUsers, 1);

  // Privacy check on backup file: sessions and active (unused) invite codes must be excluded
  const envelope = JSON.parse(await fs.readFile(backupFile, "utf8"));
  assert.equal(envelope.format, BACKUP_FORMAT);
  assert.deepEqual(envelope.online.sessions, {});
  const backedUpCodes = Object.values(envelope.online.inviteCodes);
  assert.equal(backedUpCodes.length, 1);
  assert.equal(backedUpCodes[0].note, "alice-used");
  assert.equal(typeof backedUpCodes[0].usedAt, "number");

  // Restore into a fresh empty directory
  const { stdout: restoreStdout } = await execFileAsync(process.execPath, [
    CLI_PATH,
    "restore",
    "--in",
    backupFile,
    "--data-dir",
    restoreDir,
  ]);
  const restoreOut = JSON.parse(restoreStdout);
  assert.equal(restoreOut.ok, true);
  assert.equal(restoreOut.format, BACKUP_FORMAT);
  assert.equal(restoreOut.hasOnline, true);
  assert.equal(restoreOut.onlineUsers, 1);

  // Verify restored online.json file permissions are private (0600)
  const onlineStat = await fs.stat(path.join(restoreDir, ONLINE_FILENAME));
  assert.equal(onlineStat.mode & 0o777, 0o600);

  // Verify restored online data + security exclusions
  const onlineAfter = createOnline({
    dataDir: restoreDir,
    env: { CHRISTOPIA_ONLINE_INVITES: "1" },
  });

  // Old session token must NOT work after restore
  const staleSessionRes = await onlineAfter({
    action: "me",
    token: oldSessionToken,
  });
  assert.equal(staleSessionRes.status, 401);

  // Active invite code from before backup must NOT work after restore
  const unusedCodeRes = await onlineAfter({
    action: "register",
    body: {
      username: "intruder",
      password: "intruder-password-123",
      code: unusedCode,
    },
  });
  assert.equal(unusedCodeRes.status, 403);
  assert.equal(unusedCodeRes.body.error, "invalid_invite_code");

  // User can log in with original password
  const loginRes = await onlineAfter({
    action: "login",
    body: {
      username: "alice",
      password: "alice-password-123",
    },
  });
  assert.equal(loginRes.status, 200);
  const newSessionToken = loginRes.body.token;

  // Encrypted journal is intact
  const journalGetRes = await onlineAfter({
    action: "social",
    token: newSessionToken,
    body: {
      op: "journalGet",
    },
  });
  assert.equal(journalGetRes.status, 200);
  assert.equal(journalGetRes.body.revision, 1);
  assert.deepEqual(journalGetRes.body.vault, encryptedVault);

  // Experiment is intact
  const expGetRes = await onlineAfter({
    action: "experiments",
    token: newSessionToken,
    body: {
      op: "get",
      id: expId,
    },
  });
  assert.equal(expGetRes.status, 200);
  assert.equal(expGetRes.body.title, "Backup Experiment");
  assert.equal(expGetRes.body.record.data.text, "Persisted experiment body");

  // Start server on the restored directory and verify Drive file in state.json is intact
  srv = await startTestServer(restoreDir);
  const filesRes = await (
    await fetch(`${srv.url}/files`, { headers: { Authorization: `Bearer ${TEST_TOKEN}` } })
  ).json();
  assert.equal(filesRes.files.length, 1);
  assert.equal(filesRes.files[0].id, "note-1");
});

test("restore rejects tampered v2 online payloads, invalid schemas, and strips sessions/active invites even from valid-hash envelopes", async (t) => {
  const dataDir = await makeTempDir(t, "christopia-tamper-src-");
  const backupDir = await makeTempDir(t, "christopia-tamper-bkp-");
  const restoreDir = await makeTempDir(t, "christopia-tamper-dst-");
  const backupFile = path.join(backupDir, "snapshot.json");

  // Populate both state.json and online.json
  const srv = await startTestServer(dataDir);
  await srv.close();
  await provisionInviteCode({ dataDir, role: "user", note: "used-or-active" });

  await createBackup({ dataDir, outFile: backupFile });
  const baseEnvelope = JSON.parse(await fs.readFile(backupFile, "utf8"));

  // 1. Tamper with online payload without updating sha256
  const tamperedOnline = structuredClone(baseEnvelope);
  tamperedOnline.online.users.ghost = { username: "ghost", role: "moderator" };
  const tamperedFile = path.join(backupDir, "tampered-online.json");
  await fs.writeFile(tamperedFile, JSON.stringify(tamperedOnline), "utf8");

  await assert.rejects(
    restoreBackup({ inFile: tamperedFile, dataDir: restoreDir }),
    /sha256 mismatch/i
  );
  await assert.rejects(fs.access(path.join(restoreDir, STATE_FILENAME)), { code: "ENOENT" });

  // 2. Invalid online schema even with matching sha256 must be rejected before writing
  const badSchema = structuredClone(baseEnvelope);
  badSchema.online = { version: 999 };
  badSchema.sha256 = hashCanonical({ state: badSchema.state, online: badSchema.online });
  const badSchemaFile = path.join(backupDir, "bad-online-schema.json");
  await fs.writeFile(badSchemaFile, JSON.stringify(badSchema), "utf8");

  await assert.rejects(
    restoreBackup({ inFile: badSchemaFile, dataDir: restoreDir }),
    /unsupported online state version/i
  );
  await assert.rejects(fs.access(path.join(restoreDir, STATE_FILENAME)), { code: "ENOENT" });

  // 3. Handcrafted valid-hash v2 backup containing sessions and active invite codes strips them on restore
  const crafted = structuredClone(baseEnvelope);
  crafted.online.sessions["fake-session-hash"] = { username: "alice", expiresAt: Date.now() + 60_000 };
  crafted.online.inviteCodes["active-code-hash"] = {
    id: "inv-1",
    role: "moderator",
    note: "should-be-stripped",
    createdAt: Date.now(),
    usedAt: null,
    usedBy: null,
  };
  crafted.sha256 = hashCanonical({ state: crafted.state, online: crafted.online });
  const craftedFile = path.join(backupDir, "crafted-with-secrets.json");
  await fs.writeFile(craftedFile, JSON.stringify(crafted), "utf8");

  await restoreBackup({ inFile: craftedFile, dataDir: restoreDir });
  const restoredOnline = JSON.parse(await fs.readFile(path.join(restoreDir, ONLINE_FILENAME), "utf8"));
  assert.deepEqual(restoredOnline.sessions, {});
  assert.deepEqual(restoredOnline.inviteCodes, {});
});

test("supports existing v1 backups, refuses nonempty target without --force, and preserves existing online.json on --force v1 restore", async (t) => {
  const backupDir = await makeTempDir(t, "christopia-v1-bkp-");
  const targetDir = await makeTempDir(t, "christopia-v1-dst-");
  const v1File = path.join(backupDir, "legacy-v1.json");

  const v1State = {
    version: 1,
    files: { "legacy-1": { id: "legacy-1", revision: 2, item: { title: "Legacy" } } },
    idempotency: {},
    jobs: [],
    metrics: [],
    lastBackupAt: 1700000000000,
  };
  const v1Envelope = {
    format: BACKUP_FORMAT_V1,
    createdAt: 1700000000000,
    sha256: hashCanonical(v1State),
    state: v1State,
  };
  await fs.writeFile(v1File, JSON.stringify(v1Envelope), "utf8");

  // Conflict when only online.json exists in targetDir without --force
  await provisionInviteCode({ dataDir: targetDir, role: "user" });
  const prevOnlineRaw = await fs.readFile(path.join(targetDir, ONLINE_FILENAME), "utf8");
  await assert.rejects(
    restoreBackup({ inFile: v1File, dataDir: targetDir, force: false }),
    /online\.json.*--force/i
  );

  // With --force, restoring v1 (Home-only) restores state.json and preserves existing online.json
  const res = await restoreBackup({ inFile: v1File, dataDir: targetDir, force: true });
  assert.equal(res.format, BACKUP_FORMAT_V1);
  assert.equal(res.hasOnline, false);
  const restoredState = JSON.parse(await fs.readFile(path.join(targetDir, STATE_FILENAME), "utf8"));
  assert.equal(restoredState.files["legacy-1"].revision, 2);
  assert.equal(await fs.readFile(path.join(targetDir, ONLINE_FILENAME), "utf8"), prevOnlineRaw);
});

test("v2 restore with online: null keeps explicit full snapshot semantics and removes stale online.json on --force", async (t) => {
  const srcDir = await makeTempDir(t, "christopia-v2-noonline-src-");
  const backupDir = await makeTempDir(t, "christopia-v2-noonline-bkp-");
  const targetDir = await makeTempDir(t, "christopia-v2-noonline-dst-");
  const v2File = path.join(backupDir, "v2-home-only-snapshot.json");

  const srv = await startTestServer(srcDir);
  await fetch(`${srv.url}/files/home-doc`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${TEST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expectedRevision: 0, mutationId: "m-home", item: { title: "Home Only" } }),
  });
  await srv.close();

  const bkp = await createBackup({ dataDir: srcDir, outFile: v2File });
  assert.equal(bkp.format, BACKUP_FORMAT);
  assert.equal(bkp.hasOnline, false);

  await provisionInviteCode({ dataDir: targetDir, role: "user" });
  await assert.rejects(
    restoreBackup({ inFile: v2File, dataDir: targetDir, force: false }),
    /online\.json.*--force/i
  );

  const res = await restoreBackup({ inFile: v2File, dataDir: targetDir, force: true });
  assert.equal(res.format, BACKUP_FORMAT);
  assert.equal(res.hasOnline, false);
  const restoredState = JSON.parse(await fs.readFile(path.join(targetDir, STATE_FILENAME), "utf8"));
  assert.equal(restoredState.files["home-doc"].item.title, "Home Only");
  await assert.rejects(fs.access(path.join(targetDir, ONLINE_FILENAME)), { code: "ENOENT" });
});

test("preserves current state.json and online.json on partial-write failure during restore and on corrupt online.json during backup", async (t) => {
  const srcDir = await makeTempDir(t, "christopia-partial-src-");
  const dstDir = await makeTempDir(t, "christopia-partial-dst-");
  const backupDir = await makeTempDir(t, "christopia-partial-bkp-");
  const backupFile = path.join(backupDir, "new-snapshot.json");

  // Source snapshot with both state.json and online.json
  const srcSrv = await startTestServer(srcDir);
  await fetch(`${srcSrv.url}/files/new-doc`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${TEST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expectedRevision: 0, mutationId: "m-new", item: { title: "New" } }),
  });
  await srcSrv.close();
  await provisionInviteCode({ dataDir: srcDir, role: "user" });
  await createBackup({ dataDir: srcDir, outFile: backupFile });

  // Destination has existing state.json and online.json that must be preserved on failure
  const dstSrv = await startTestServer(dstDir);
  await fetch(`${dstSrv.url}/files/existing-doc`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${TEST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expectedRevision: 0, mutationId: "m-old", item: { title: "Existing" } }),
  });
  await dstSrv.close();
  await provisionInviteCode({ dataDir: dstDir, role: "moderator" });

  const prevStateRaw = await fs.readFile(path.join(dstDir, STATE_FILENAME), "utf8");
  const prevOnlineRaw = await fs.readFile(path.join(dstDir, ONLINE_FILENAME), "utf8");

  // Inject failure on the 2nd fs.rename (writing online.json after state.json succeeded)
  const originalRename = fs.rename.bind(fs);
  let renameCount = 0;
  t.mock.method(fs, "rename", async (from, to) => {
    renameCount += 1;
    if (renameCount === 2 && String(to).endsWith(ONLINE_FILENAME)) {
      const err = new Error("Simulated disk write failure");
      err.code = "EIO";
      throw err;
    }
    return originalRename(from, to);
  });

  await assert.rejects(
    restoreBackup({ inFile: backupFile, dataDir: dstDir, force: true }),
    /Simulated disk write failure/
  );

  // Both state.json and online.json must be rolled back to their exact previous contents
  assert.equal(await fs.readFile(path.join(dstDir, STATE_FILENAME), "utf8"), prevStateRaw);
  assert.equal(await fs.readFile(path.join(dstDir, ONLINE_FILENAME), "utf8"), prevOnlineRaw);

  // Corrupt online.json during backup must fail before writing backup or updating lastBackupAt
  const failedBackupFile = path.join(backupDir, "should-not-exist.json");
  await fs.writeFile(path.join(dstDir, ONLINE_FILENAME), "{corrupt-json", "utf8");
  await assert.rejects(createBackup({ dataDir: dstDir, outFile: failedBackupFile }));
  await assert.rejects(fs.access(failedBackupFile), { code: "ENOENT" });
  assert.equal(await fs.readFile(path.join(dstDir, STATE_FILENAME), "utf8"), prevStateRaw);
});

test("coordinates with active online lock and refuses active server during backup/restore", async (t) => {
  const dataDir = await makeTempDir(t, "christopia-coord-data-");
  const backupDir = await makeTempDir(t, "christopia-coord-bkp-");
  const backupFile = path.join(backupDir, "coord-backup.json");

  let srv = await startTestServer(dataDir);
  t.after(async () => {
    if (srv) await srv.close();
  });

  // Active server holds dataDir lock -> backup refused
  await assert.rejects(
    createBackup({ dataDir, outFile: backupFile }),
    /currently locked by server/i
  );

  await srv.close();
  srv = null;

  // Online lock held briefly by another online writer -> backup waits and succeeds after release
  const releaseOnline = await acquireOnlineLock(dataDir);
  setTimeout(() => {
    void releaseOnline();
  }, 100);

  const bkp = await createBackup({ dataDir, outFile: backupFile });
  assert.equal(bkp.format, BACKUP_FORMAT);

  // Also verify createOnline still loads cleanly after restore
  const restoreDir = await makeTempDir(t, "christopia-coord-dst-");
  await restoreBackup({ inFile: backupFile, dataDir: restoreDir });
  const online = createOnline({ dataDir: restoreDir });
  const healthCheck = await online({ action: "login", body: { username: "nobody", password: "wrongpassword1" } });
  assert.equal(healthCheck.status, 401);
});

test("CLI verify-backup is read-only and supports full recovery rehearsal with synthetic fixtures", async (t) => {
  const srcDir = await makeTempDir(t, "christopia-rehearsal-src-");
  const backupDir = await makeTempDir(t, "christopia-rehearsal-bkp-");
  const rehearsalDir = await makeTempDir(t, "christopia-rehearsal-dst-");
  const untouchedDataDir = path.join(backupDir, "should-not-be-created");
  const backupFile = path.join(backupDir, "rehearsal-snapshot.json");

  let srv = await startTestServer(srcDir);
  t.after(async () => {
    if (srv) await srv.close();
  });

  const putRes = await fetch(`${srv.url}/files/rehearsal-doc`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${TEST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "m-rehearsal-1",
      item: { title: "Rehearsal Note", body: "Synthetic recovery payload" },
    }),
  });
  assert.equal(putRes.status, 200);
  await srv.close();
  srv = null;

  const { code } = await provisionInviteCode({ dataDir: srcDir, role: "user", note: "rehearsal-user" });
  const onlineBefore = createOnline({ dataDir: srcDir, env: { CHRISTOPIA_ONLINE_INVITES: "1" } });
  const reg = await onlineBefore({
    action: "register",
    body: { username: "rehearsal", password: "rehearsal-password-123", code },
  });
  assert.equal(reg.status, 201);

  await createBackup({ dataDir: srcDir, outFile: backupFile });
  const backupBeforeBytes = await fs.readFile(backupFile, "utf8");

  // 1. Run read-only verify-backup CLI without touching dataDir or backupFile
  const { stdout: verifyStdout } = await execFileAsync(
    process.execPath,
    [CLI_PATH, "verify-backup", "--in", backupFile],
    { env: { ...process.env, CHRISTOPIA_DATA_DIR: untouchedDataDir } }
  );
  const verifyOut = JSON.parse(verifyStdout);
  assert.equal(verifyOut.ok, true);
  assert.equal(verifyOut.action, "verify-backup");
  assert.equal(verifyOut.valid, true);
  assert.equal(verifyOut.format, BACKUP_FORMAT);
  assert.equal(verifyOut.files, 1);
  assert.equal(verifyOut.hasOnline, true);
  assert.equal(verifyOut.onlineUsers, 1);
  assert.match(verifyOut.sha256, /^[a-f0-9]{64}$/);
  assert.equal(await fs.readFile(backupFile, "utf8"), backupBeforeBytes);
  await assert.rejects(fs.access(untouchedDataDir), { code: "ENOENT" });

  // 2. Also verify a synthetic v1 fixture via verifyBackup()
  const v1File = path.join(backupDir, "synthetic-v1.json");
  const v1State = {
    version: 1,
    files: { "v1-doc": { id: "v1-doc", revision: 1, item: { title: "Synthetic V1" } } },
    idempotency: {},
    jobs: [],
    metrics: [],
    lastBackupAt: 1700000000123,
  };
  await fs.writeFile(
    v1File,
    JSON.stringify({
      format: BACKUP_FORMAT_V1,
      createdAt: 1700000000123,
      sha256: hashCanonical(v1State),
      state: v1State,
    }),
    "utf8"
  );
  const v1Verify = await verifyBackup({ inFile: v1File });
  assert.equal(v1Verify.valid, true);
  assert.equal(v1Verify.format, BACKUP_FORMAT_V1);
  assert.equal(v1Verify.hasOnline, false);
  assert.equal(v1Verify.files, 1);

  // 3. Recovery rehearsal: wipe source dataDir, restore into fresh rehearsalDir, and confirm service recovery
  await fs.rm(srcDir, { recursive: true, force: true });
  const { stdout: restoreStdout } = await execFileAsync(process.execPath, [
    CLI_PATH,
    "restore",
    "--in",
    backupFile,
    "--data-dir",
    rehearsalDir,
  ]);
  const restoreOut = JSON.parse(restoreStdout);
  assert.equal(restoreOut.ok, true);
  assert.equal(restoreOut.action, "restore");
  assert.equal(restoreOut.files, 1);

  srv = await startTestServer(rehearsalDir);
  const filesRes = await (
    await fetch(`${srv.url}/files`, { headers: { Authorization: `Bearer ${TEST_TOKEN}` } })
  ).json();
  assert.equal(filesRes.files.length, 1);
  assert.equal(filesRes.files[0].item.title, "Rehearsal Note");

  const onlineAfter = createOnline({ dataDir: rehearsalDir, env: { CHRISTOPIA_ONLINE_INVITES: "1" } });
  const loginRes = await onlineAfter({
    action: "login",
    body: { username: "rehearsal", password: "rehearsal-password-123" },
  });
  assert.equal(loginRes.status, 200);
});

test("verify-backup and restore refuse malformed JSON, invalid envelopes, missing online key, and checksum mismatches", async (t) => {
  const srcDir = await makeTempDir(t, "christopia-malformed-src-");
  const backupDir = await makeTempDir(t, "christopia-malformed-bkp-");
  const restoreDir = await makeTempDir(t, "christopia-malformed-dst-");
  const validFile = path.join(backupDir, "valid.json");

  const srv = await startTestServer(srcDir);
  await srv.close();
  await createBackup({ dataDir: srcDir, outFile: validFile });
  const validEnvelope = JSON.parse(await fs.readFile(validFile, "utf8"));

  const malformedCases = [
    { name: "bad-json.json", raw: "{not-valid-json", pattern: /malformed JSON/i },
    { name: "non-object.json", raw: "[]", pattern: /Invalid backup format/i },
    {
      name: "bad-format.json",
      raw: JSON.stringify({ ...validEnvelope, format: "christopia-backup-v99" }),
      pattern: /Invalid backup format/i,
    },
    {
      name: "bad-sha-format.json",
      raw: JSON.stringify({ ...validEnvelope, sha256: "not-a-sha256" }),
      pattern: /malformed sha256/i,
    },
    {
      name: "bad-created-at.json",
      raw: JSON.stringify({ ...validEnvelope, createdAt: "2026-01-01" }),
      pattern: /createdAt must be a finite number/i,
    },
    {
      name: "missing-online-key.json",
      raw: (() => {
        const copy = structuredClone(validEnvelope);
        delete copy.online;
        return JSON.stringify(copy);
      })(),
      pattern: /missing online payload/i,
    },
    {
      name: "checksum-mismatch.json",
      raw: JSON.stringify({ ...validEnvelope, sha256: "0".repeat(64) }),
      pattern: /sha256 mismatch/i,
    },
    {
      name: "invalid-state-schema.json",
      raw: (() => {
        const copy = structuredClone(validEnvelope);
        copy.state = { ...copy.state, version: 999 };
        copy.sha256 = hashCanonical({ state: copy.state, online: copy.online });
        return JSON.stringify(copy);
      })(),
      pattern: /Unsupported state version/i,
    },
  ];

  for (const tc of malformedCases) {
    const filePath = path.join(backupDir, tc.name);
    await fs.writeFile(filePath, tc.raw, "utf8");

    await assert.rejects(verifyBackup({ inFile: filePath }), tc.pattern);
    await assert.rejects(restoreBackup({ inFile: filePath, dataDir: restoreDir }), tc.pattern);
    await assert.rejects(
      execFileAsync(process.execPath, [CLI_PATH, "verify-backup", "--in", filePath]),
      (err) => err.code === 1 && tc.pattern.test(err.stderr)
    );
  }

  await assert.rejects(fs.access(path.join(restoreDir, STATE_FILENAME)), { code: "ENOENT" });
  await assert.rejects(fs.access(path.join(restoreDir, ONLINE_FILENAME)), { code: "ENOENT" });
});

test("backup refuses unsafe output destinations including dataDir, repo root, database/lock filenames, and existing backups", async (t) => {
  const dataDir = await makeTempDir(t, "christopia-unsafe-src-");
  const backupDir = await makeTempDir(t, "christopia-unsafe-bkp-");

  const srv = await startTestServer(dataDir);
  await srv.close();

  // 1. Inside dataDir
  await assert.rejects(
    createBackup({ dataDir, outFile: path.join(dataDir, "nested-backup.json") }),
    /outside the private data directory/i
  );

  // 2. Inside repository root
  const repoOut = path.resolve(import.meta.dirname, "../unsafe-repo-backup.json");
  await assert.rejects(
    createBackup({ dataDir, outFile: repoOut }),
    /outside the repository/i
  );
  await assert.rejects(fs.access(repoOut), { code: "ENOENT" });

  // 3. Targeting database or lock filenames outside dataDir
  for (const protectedName of [
    STATE_FILENAME,
    ONLINE_FILENAME,
    ".christopia.lock",
    ONLINE_LOCK_FILENAME,
    ".online.lock",
  ]) {
    const protectedOut = path.join(backupDir, protectedName);
    await assert.rejects(
      createBackup({ dataDir, outFile: protectedOut }),
      /database\/lock filename/i
    );
    await assert.rejects(fs.access(protectedOut), { code: "ENOENT" });
  }

  // 4. Refusing to overwrite an existing backup file
  const existingBackup = path.join(backupDir, "existing-backup.json");
  await createBackup({ dataDir, outFile: existingBackup });
  const originalContent = await fs.readFile(existingBackup, "utf8");

  await assert.rejects(
    createBackup({ dataDir, outFile: existingBackup }),
    /destination already exists/i
  );
  await assert.rejects(
    execFileAsync(process.execPath, [
      CLI_PATH,
      "backup",
      "--data-dir",
      dataDir,
      "--out",
      existingBackup,
    ]),
    (err) => err.code === 1 && /destination already exists/i.test(err.stderr)
  );
  assert.equal(await fs.readFile(existingBackup, "utf8"), originalContent);
});

test("concurrent backups from distinct dataDirs to the same outFile publish exclusively without overwriting or leaving temp files", async (t) => {
  const dirA = await makeTempDir(t, "christopia-conc-a-");
  const dirB = await makeTempDir(t, "christopia-conc-b-");
  const backupDir = await makeTempDir(t, "christopia-conc-out-");
  const outFile = path.join(backupDir, "concurrent-backup.json");

  const srvA = await startTestServer(dirA);
  await fetch(`${srvA.url}/files/doc-a`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${TEST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expectedRevision: 0, mutationId: "m-a", item: { title: "From A" } }),
  });
  await srvA.close();

  const srvB = await startTestServer(dirB);
  await fetch(`${srvB.url}/files/doc-b`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${TEST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expectedRevision: 0, mutationId: "m-b", item: { title: "From B" } }),
  });
  await srvB.close();

  const results = await Promise.allSettled([
    createBackup({ dataDir: dirA, outFile }),
    createBackup({ dataDir: dirB, outFile }),
  ]);

  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].reason.message, /destination already exists/i);

  const outStat = await fs.stat(outFile);
  assert.equal(outStat.mode & 0o777, 0o600);
  assert.deepEqual(await fs.readdir(backupDir), ["concurrent-backup.json"]);

  const verified = await verifyBackup({ inFile: outFile });
  assert.equal(verified.valid, true);
  assert.equal(verified.files, 1);

  const envelope = JSON.parse(await fs.readFile(outFile, "utf8"));
  const stateA = JSON.parse(await fs.readFile(path.join(dirA, STATE_FILENAME), "utf8"));
  const stateB = JSON.parse(await fs.readFile(path.join(dirB, STATE_FILENAME), "utf8"));

  if (Object.hasOwn(envelope.state.files, "doc-a")) {
    assert.equal(Object.hasOwn(envelope.state.files, "doc-b"), false);
    assert.equal(typeof stateA.lastBackupAt, "number");
    assert.equal(stateB.lastBackupAt, null);
  } else {
    assert.equal(Object.hasOwn(envelope.state.files, "doc-b"), true);
    assert.equal(typeof stateB.lastBackupAt, "number");
    assert.equal(stateA.lastBackupAt, null);
  }
});
