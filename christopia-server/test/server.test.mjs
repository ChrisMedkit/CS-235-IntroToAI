import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { createBackup, restoreBackup } from "../src/backup.mjs";
import { loadConfig } from "../src/config.mjs";
import { startServer } from "../src/server.mjs";
import { LOCK_FILENAME, STATE_FILENAME } from "../src/store.mjs";

const execFileAsync = promisify(execFile);
const CLI_PATH = path.resolve(import.meta.dirname, "../src/cli.mjs");
const TEST_TOKEN = "synthetic-test-bearer-token-0123456789";
const ALLOWED_ORIGIN = "http://127.0.0.1:4173";

async function makeTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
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

test("config rejects non-loopback host, repo-internal dataDir, wildcard CORS, and missing token", () => {
  assert.throws(
    () => loadConfig({ CHRISTOPIA_HOST: "0.0.0.0", CHRISTOPIA_TOKEN: TEST_TOKEN, CHRISTOPIA_DATA_DIR: os.tmpdir() }),
    /loopback/i
  );

  assert.throws(
    () =>
      loadConfig({
        CHRISTOPIA_TOKEN: TEST_TOKEN,
        CHRISTOPIA_DATA_DIR: path.resolve(import.meta.dirname, "../data"),
      }),
    /outside the repository/i
  );

  assert.throws(
    () =>
      loadConfig({
        CHRISTOPIA_TOKEN: TEST_TOKEN,
        CHRISTOPIA_CORS_ORIGIN: "*",
        CHRISTOPIA_DATA_DIR: os.tmpdir(),
      }),
    /wildcard/i
  );

  assert.throws(() => loadConfig({ CHRISTOPIA_DATA_DIR: os.tmpdir() }), /Missing bearer token/i);
});

test("guest isolation: only GET /health is public and no public admin exists", async (t) => {
  const dataDir = await makeTempDir("christopia-guest-");
  const srv = await startTestServer(dataDir);
  t.after(async () => {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const healthRes = await fetch(`${srv.url}/health`);
  assert.equal(healthRes.status, 200);
  assert.deepEqual(await healthRes.json(), { ok: true });

  const guestChecks = [
    ["GET", "/status"],
    ["GET", "/files"],
    ["PUT", "/files/doc-1", { expectedRevision: 0, mutationId: "m1", item: { name: "x" } }],
    ["POST", "/jobs", { values: [1, 2, 3] }],
    ["GET", "/admin"],
  ];

  for (const [method, route, body] of guestChecks) {
    const res = await fetch(`${srv.url}${route}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, 401, `${method} ${route} should reject guest with 401`);
  }

  // Wrong token is also rejected
  const wrongRes = await fetch(`${srv.url}/status`, {
    headers: { Authorization: "Bearer wrong-token" },
  });
  assert.equal(wrongRes.status, 401);

  // Even authenticated /admin does not exist (no admin endpoint)
  const adminRes = await fetch(`${srv.url}/admin`, {
    headers: { Authorization: `Bearer ${TEST_TOKEN}` },
  });
  assert.equal(adminRes.status, 404);
});

test("exact-origin CORS allows configured origin and rejects others", async (t) => {
  const dataDir = await makeTempDir("christopia-cors-");
  const srv = await startTestServer(dataDir);
  t.after(async () => {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const preflightOk = await fetch(`${srv.url}/files`, {
    method: "OPTIONS",
    headers: { Origin: ALLOWED_ORIGIN },
  });
  assert.equal(preflightOk.status, 204);
  assert.equal(preflightOk.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
  assert.equal(preflightOk.headers.get("vary"), "Origin");

  const disallowedOrigins = [
    "http://localhost:4173",
    "http://127.0.0.1:9999",
    "https://127.0.0.1:4173",
    "https://evil.example",
  ];
  for (const origin of disallowedOrigins) {
    const res = await fetch(`${srv.url}/health`, {
      headers: { Origin: origin },
    });
    assert.equal(res.status, 403, `Origin ${origin} should be rejected`);
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  }
});

test("files: revision 0 create, 409 stale, opaque Drive item with trash, and durable idempotency across restart", async (t) => {
  const dataDir = await makeTempDir("christopia-files-");
  let srv = await startTestServer(dataDir);
  t.after(async () => {
    if (srv) await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const authHeaders = {
    Authorization: `Bearer ${TEST_TOKEN}`,
    "Content-Type": "application/json",
  };

  // Creating a new file with expectedRevision !== 0 must fail with 409
  const badCreate = await fetch(`${srv.url}/files/note-1`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      expectedRevision: 1,
      mutationId: "mut-bad-create",
      item: { title: "Synthetic Note" },
    }),
  });
  assert.equal(badCreate.status, 409);

  // Create with expectedRevision: 0
  const createPayload = {
    expectedRevision: 0,
    mutationId: "mut-create-1",
    item: {
      title: "Synthetic Note",
      mimeType: "text/plain",
      trashed: false,
      nested: { tags: ["demo", "synthetic"] },
    },
  };
  const createRes = await fetch(`${srv.url}/files/note-1`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify(createPayload),
  });
  assert.equal(createRes.status, 200);
  const created = await createRes.json();
  assert.deepEqual(created, {
    id: "note-1",
    revision: 1,
    item: createPayload.item,
  });

  // Stale update with expectedRevision: 0 and a new mutationId must return 409
  const staleRes = await fetch(`${srv.url}/files/note-1`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "mut-stale-1",
      item: { title: "Stale Overwrite" },
    }),
  });
  assert.equal(staleRes.status, 409);

  // Update with expectedRevision: 1 including opaque trash field
  const updatePayload = {
    expectedRevision: 1,
    mutationId: "mut-trash-1",
    item: {
      title: "Synthetic Note",
      trashed: true,
      trashedAt: 1700000000000,
    },
  };
  const updateRes = await fetch(`${srv.url}/files/note-1`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify(updatePayload),
  });
  assert.equal(updateRes.status, 200);
  const updated = await updateRes.json();
  assert.deepEqual(updated, {
    id: "note-1",
    revision: 2,
    item: updatePayload.item,
  });

  // Reusing a mutationId with a different payload returns 409
  const conflictIdemRes = await fetch(`${srv.url}/files/note-1`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      expectedRevision: 1,
      mutationId: "mut-trash-1",
      item: { title: "Different Payload" },
    }),
  });
  assert.equal(conflictIdemRes.status, 409);

  // Restart server to verify durable idempotency & persistence
  await srv.close();
  srv = await startTestServer(dataDir);

  // Retry original create mutationId after restart -> must return original rev 1 idempotently!
  const replayCreate = await fetch(`${srv.url}/files/note-1`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify(createPayload),
  });
  assert.equal(replayCreate.status, 200);
  assert.deepEqual(await replayCreate.json(), created);

  // GET /files still has revision 2 with trashed: true intact
  const listRes = await fetch(`${srv.url}/files`, {
    headers: { Authorization: `Bearer ${TEST_TOKEN}` },
  });
  assert.equal(listRes.status, 200);
  assert.deepEqual(await listRes.json(), {
    files: [updated],
  });
});

test("jobs, strict limits, operational history, and clean CLI backup/restore", async (t) => {
  const dataDir = await makeTempDir("christopia-live-");
  const backupDir = await makeTempDir("christopia-bkp-");
  const cleanRestoreDir = await makeTempDir("christopia-clean-");
  const backupFile = path.join(backupDir, "christopia-backup.json");

  let srv = await startTestServer(dataDir, {
    limits: {
      maxBodyBytes: 1024 * 1024,
      maxFileIdLength: 128,
      maxMutationIdLength: 128,
      maxItemBytes: 1024,
      maxFiles: 2,
      maxJobValues: 10,
      maxJobsHistory: 50,
      maxMetricsHistory: 50,
      maxIdempotencyEntries: 100,
    },
  });

  t.after(async () => {
    if (srv) await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(backupDir, { recursive: true, force: true });
    await fs.rm(cleanRestoreDir, { recursive: true, force: true });
  });

  const authHeaders = {
    Authorization: `Bearer ${TEST_TOKEN}`,
    "Content-Type": "application/json",
  };

  // Initial status has null lastBackupAt
  const status0 = await (await fetch(`${srv.url}/status`, { headers: authHeaders })).json();
  assert.equal(status0.lastBackupAt, null);
  assert.deepEqual(status0.metrics, []);
  assert.deepEqual(status0.jobs, []);

  // Create a file
  const filePut = await fetch(`${srv.url}/files/synthetic-1`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "m-sync-1",
      item: { name: "budget.json", trashed: false, value: 42 },
    }),
  });
  assert.equal(filePut.status, 200);

  // Enforce strict item size limit
  const tooLargeItem = await fetch(`${srv.url}/files/synthetic-2`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "m-large",
      item: { blob: "x".repeat(2000) },
    }),
  });
  assert.equal(tooLargeItem.status, 413);

  // Run bounded summary stats job
  const jobRes = await fetch(`${srv.url}/jobs`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ values: [10, 20, 30, 40] }),
  });
  assert.equal(jobRes.status, 201);
  const job = await jobRes.json();
  assert.equal(job.status, "completed");
  assert.deepEqual(job.result, {
    count: 4,
    sum: 100,
    mean: 25,
    min: 10,
    max: 40,
    median: 25,
  });

  // Enforce job values bounds (empty and > maxJobValues)
  const emptyJob = await fetch(`${srv.url}/jobs`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ values: [] }),
  });
  assert.equal(emptyJob.status, 400);

  const oversizedJob = await fetch(`${srv.url}/jobs`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ values: Array.from({ length: 11 }, (_, i) => i) }),
  });
  assert.equal(oversizedJob.status, 413);

  // Close server before running CLI backup/restore
  await srv.close();
  srv = null;

  // Run local CLI backup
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
  assert.equal(backupOut.files, 1);
  assert.equal(backupOut.jobs, 1);

  // Clean restore into a brand-new empty directory
  const { stdout: restoreStdout } = await execFileAsync(process.execPath, [
    CLI_PATH,
    "restore",
    "--in",
    backupFile,
    "--data-dir",
    cleanRestoreDir,
  ]);
  const restoreOut = JSON.parse(restoreStdout);
  assert.equal(restoreOut.ok, true);
  assert.equal(restoreOut.files, 1);
  assert.equal(restoreOut.jobs, 1);
  assert.equal(typeof restoreOut.lastBackupAt, "number");

  // Restoring again into non-empty dir without --force must fail
  await assert.rejects(
    execFileAsync(process.execPath, [
      CLI_PATH,
      "restore",
      "--in",
      backupFile,
      "--data-dir",
      cleanRestoreDir,
    ])
  );

  // Tampered backup must fail checksum verification
  const tamperedFile = path.join(backupDir, "tampered.json");
  const envelope = JSON.parse(await fs.readFile(backupFile, "utf8"));
  envelope.state.lastBackupAt = 999999;
  await fs.writeFile(tamperedFile, JSON.stringify(envelope), "utf8");
  const anotherCleanDir = await makeTempDir("christopia-tamper-");
  t.after(async () => fs.rm(anotherCleanDir, { recursive: true, force: true }));
  await assert.rejects(
    execFileAsync(process.execPath, [
      CLI_PATH,
      "restore",
      "--in",
      tamperedFile,
      "--data-dir",
      anotherCleanDir,
    ])
  );

  // Start server on the cleanly restored dataDir and verify all state & idempotency
  srv = await startTestServer(cleanRestoreDir);

  const restoredFiles = await (await fetch(`${srv.url}/files`, { headers: authHeaders })).json();
  assert.deepEqual(restoredFiles, {
    files: [
      {
        id: "synthetic-1",
        revision: 1,
        item: { name: "budget.json", trashed: false, value: 42 },
      },
    ],
  });

  const restoredStatus = await (await fetch(`${srv.url}/status`, { headers: authHeaders })).json();
  assert.equal(restoredStatus.lastBackupAt, backupOut.createdAt);
  assert.equal(restoredStatus.jobs.length, 1);
  assert.deepEqual(restoredStatus.jobs[0], job);
  assert.equal(restoredStatus.metrics.length, 2);
  assert.deepEqual(
    restoredStatus.metrics.map((m) => ({ files: m.files, jobs: m.jobs })),
    [
      { files: 1, jobs: 0 },
      { files: 1, jobs: 1 },
    ]
  );

  // Retrying pre-backup mutationId on restored server is still idempotent
  const retryAfterRestore = await fetch(`${srv.url}/files/synthetic-1`, {
    method: "PUT",
    headers: authHeaders,
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "m-sync-1",
      item: { name: "budget.json", trashed: false, value: 42 },
    }),
  });
  assert.equal(retryAfterRestore.status, 200);
  assert.deepEqual(await retryAfterRestore.json(), {
    id: "synthetic-1",
    revision: 1,
    item: { name: "budget.json", trashed: false, value: 42 },
  });
});

test("backup refuses dataDir/repo outputs and preserves lastBackupAt on failed output", async (t) => {
  const dataDir = await makeTempDir("christopia-bkp-guard-");
  const outDir = await makeTempDir("christopia-bkp-out-");
  const statePath = path.join(dataDir, STATE_FILENAME);

  const srv = await startTestServer(dataDir);
  t.after(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(outDir, { recursive: true, force: true });
  });

  const putRes = await fetch(`${srv.url}/files/doc-1`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${TEST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "m-guard-1",
      item: { title: "Protected" },
    }),
  });
  assert.equal(putRes.status, 200);
  await srv.close();

  // Refuses writing backup over state.json or anywhere inside private dataDir
  await assert.rejects(
    createBackup({ dataDir, outFile: statePath }),
    /outside the private data directory/i
  );
  await assert.rejects(
    createBackup({ dataDir, outFile: path.join(dataDir, "nested", "backup.json") }),
    /outside the private data directory/i
  );

  // Refuses writing backup inside the repository
  const repoOut = path.resolve(import.meta.dirname, "../should-not-exist-backup.json");
  await assert.rejects(
    createBackup({ dataDir, outFile: repoOut }),
    /outside the repository/i
  );
  await assert.rejects(
    execFileAsync(process.execPath, [
      CLI_PATH,
      "backup",
      "--data-dir",
      dataDir,
      "--out",
      repoOut,
    ])
  );

  // Failed output (e.g., outFile points to an existing directory) must NOT update lastBackupAt
  await assert.rejects(createBackup({ dataDir, outFile: outDir }));

  const stateAfterFailures = JSON.parse(await fs.readFile(statePath, "utf8"));
  assert.equal(stateAfterFailures.version, 1);
  assert.equal(stateAfterFailures.lastBackupAt, null);
  assert.equal(stateAfterFailures.files["doc-1"].revision, 1);
});

test("exclusive dataDir ownership refuses live backup, restore, and concurrent server with recovery instructions", async (t) => {
  const dataDir = await makeTempDir("christopia-lock-data-");
  const backupDir = await makeTempDir("christopia-lock-bkp-");
  const restoreTargetDir = await makeTempDir("christopia-lock-restore-");
  const backupFile = path.join(backupDir, "snapshot.json");
  const lockPath = path.join(dataDir, LOCK_FILENAME);

  let srv = await startTestServer(dataDir);
  t.after(async () => {
    if (srv) await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(backupDir, { recursive: true, force: true });
    await fs.rm(restoreTargetDir, { recursive: true, force: true });
  });

  // Live server holds exclusive lock
  await assert.rejects(
    createBackup({ dataDir, outFile: backupFile }),
    (err) => {
      assert.match(err.message, /currently locked by server/i);
      assert.match(err.message, /Stop the running christopia-server/i);
      assert.ok(err.message.includes(LOCK_FILENAME));
      return true;
    }
  );

  // CLI backup is also refused while server is live
  await assert.rejects(
    execFileAsync(process.execPath, [
      CLI_PATH,
      "backup",
      "--data-dir",
      dataDir,
      "--out",
      backupFile,
    ]),
    (err) => {
      assert.match(err.stderr, /currently locked by server/i);
      assert.match(err.stderr, /Stop the running christopia-server/i);
      return true;
    }
  );
  await assert.rejects(fs.access(backupFile), { code: "ENOENT" });

  // Concurrent server on the same dataDir is refused
  await assert.rejects(
    startTestServer(dataDir),
    (err) => {
      assert.match(err.message, /currently locked by server/i);
      assert.match(err.message, /Stop the running christopia-server/i);
      return true;
    }
  );

  // Close server -> backup succeeds and persists lastBackupAt
  await srv.close();
  srv = null;

  const backupResult = await createBackup({ dataDir, outFile: backupFile });
  assert.equal(typeof backupResult.createdAt, "number");
  const persistedState = JSON.parse(await fs.readFile(path.join(dataDir, STATE_FILENAME), "utf8"));
  assert.equal(persistedState.lastBackupAt, backupResult.createdAt);

  // Start server on restoreTargetDir and verify live restore is refused
  srv = await startTestServer(restoreTargetDir);
  await assert.rejects(
    restoreBackup({ inFile: backupFile, dataDir: restoreTargetDir, force: true }),
    (err) => {
      assert.match(err.message, /currently locked by server/i);
      assert.match(err.message, /Stop the running christopia-server/i);
      return true;
    }
  );
  await assert.rejects(
    execFileAsync(process.execPath, [
      CLI_PATH,
      "restore",
      "--in",
      backupFile,
      "--data-dir",
      restoreTargetDir,
      "--force",
    ]),
    (err) => {
      assert.match(err.stderr, /currently locked by server/i);
      return true;
    }
  );
  await srv.close();
  srv = null;

  // Restore succeeds once server is stopped
  const restored = await restoreBackup({ inFile: backupFile, dataDir: restoreTargetDir, force: true });
  assert.equal(restored.lastBackupAt, backupResult.createdAt);

  // Stale lock (dead PID) is reclaimed cleanly; malformed lock is refused with recovery instructions
  await fs.writeFile(
    lockPath,
    JSON.stringify({ pid: 99999999, owner: "server", acquiredAt: Date.now(), token: "stale" }),
    "utf8"
  );
  srv = await startTestServer(dataDir);
  await srv.close();
  srv = null;

  await fs.writeFile(lockPath, "corrupt-lock-content", "utf8");
  await assert.rejects(
    startTestServer(dataDir),
    (err) => {
      assert.match(err.message, /unreadable lock file/i);
      assert.ok(err.message.includes(LOCK_FILENAME));
      return true;
    }
  );
});
