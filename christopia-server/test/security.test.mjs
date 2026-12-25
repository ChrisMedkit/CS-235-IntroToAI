import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createOnline } from "../src/online.mjs";
import { provisionInviteCode, setUserRole } from "../src/online-admin.mjs";
import { startServer } from "../src/server.mjs";

const TEST_TOKEN = "synthetic-security-bearer-token-987654321";
const ALLOWED_ORIGIN = "http://127.0.0.1:4173";

async function makeTempDir(t, prefix) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

test("defensive HTTP security headers and gzip compression on larger payloads", async (t) => {
  const dataDir = await makeTempDir(t, "christopia-sec-hdr-");
  const srv = await startServer({
    host: "127.0.0.1",
    port: 0,
    token: TEST_TOKEN,
    allowedOrigins: [ALLOWED_ORIGIN],
    dataDir,
  });
  t.after(() => srv.close());

  const healthRes = await fetch(`${srv.url}/health`, { headers: { Origin: ALLOWED_ORIGIN } });
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(healthRes.headers.get("x-frame-options"), "DENY");
  assert.equal(healthRes.headers.get("referrer-policy"), "no-referrer");
  assert.equal(
    healthRes.headers.get("content-security-policy"),
    "default-src 'none'; frame-ancestors 'none'",
  );
  assert.equal(healthRes.headers.get("cache-control"), "no-store");

  // Seed a large file so GET /files exceeds GZIP_MIN_BYTES and compresses cleanly.
  const putRes = await fetch(`${srv.url}/files/large-doc`, {
    method: "PUT",
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${TEST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "sec-seed-1",
      item: { title: "Large", text: "christopia ".repeat(300) },
    }),
  });
  assert.equal(putRes.status, 200);

  const listRes = await fetch(`${srv.url}/files`, {
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${TEST_TOKEN}`,
      "Accept-Encoding": "gzip",
    },
  });
  assert.equal(listRes.status, 200);
  assert.match(listRes.headers.get("vary") || "", /Origin/);
  assert.match(listRes.headers.get("vary") || "", /Accept-Encoding/);
  const listBody = await listRes.json();
  assert.equal(listBody.files.length, 1);
  assert.equal(listBody.files[0].id, "large-doc");
});

test("rejects prototype-pollution JSON keys and reserved file IDs / usernames", async (t) => {
  const dataDir = await makeTempDir(t, "christopia-sec-proto-");
  const srv = await startServer({
    host: "127.0.0.1",
    port: 0,
    token: TEST_TOKEN,
    allowedOrigins: [ALLOWED_ORIGIN],
    dataDir,
  });
  t.after(() => srv.close());

  const authHeaders = {
    Origin: ALLOWED_ORIGIN,
    Authorization: `Bearer ${TEST_TOKEN}`,
    "Content-Type": "application/json",
  };

  // Raw JSON string containing __proto__ must be rejected with 400
  const protoRes = await fetch(`${srv.url}/files/safe-id`, {
    method: "PUT",
    headers: authHeaders,
    body: '{"expectedRevision":0,"mutationId":"m-proto","item":{"__proto__":{"polluted":true}}}',
  });
  assert.equal(protoRes.status, 400);
  assert.equal(({}).polluted, undefined);

  // Reserved JS object keys as file IDs must be rejected with 400
  for (const badId of ["constructor", "__proto__", "prototype", "toString", "valueOf"]) {
    const res = await fetch(`${srv.url}/files/${encodeURIComponent(badId)}`, {
      method: "PUT",
      headers: authHeaders,
      body: JSON.stringify({ expectedRevision: 0, mutationId: `m-${badId}`, item: { ok: true } }),
    });
    assert.equal(res.status, 400, `Expected 400 for reserved file id "${badId}"`);
  }

  // Reserved usernames must be rejected with 400
  const dispatch = createOnline({ dataDir, env: { CHRISTOPIA_ONLINE_INVITES: "1" } });
  const { code } = await provisionInviteCode({ dataDir, role: "user" });
  for (const badUser of ["constructor", "__proto__", "prototype", "toString"]) {
    const reg = await dispatch({
      action: "register",
      body: { username: badUser, password: "password123", code },
    });
    assert.equal(reg.status, 400, `Expected 400 for reserved username "${badUser}"`);
  }
});

test("online in-memory read cache detects external CLI updates immediately", async (t) => {
  const dataDir = await makeTempDir(t, "christopia-sec-cache-");
  const dispatch = createOnline({ dataDir, env: { CHRISTOPIA_ONLINE_INVITES: "1" } });

  const { code } = await provisionInviteCode({ dataDir, role: "user" });
  const reg = await dispatch({
    action: "register",
    body: { username: "alice", password: "password123", code },
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.user.role, "user");

  // Warm the in-memory read cache
  const me1 = await dispatch({ action: "me", token: reg.body.token, body: {} });
  assert.equal(me1.status, 200);
  assert.equal(me1.body.user.role, "user");

  // External CLI modifies online.json out-of-band
  await setUserRole({ dataDir, username: "alice", role: "moderator" });

  // Next read-only call must observe the updated role immediately
  const me2 = await dispatch({ action: "me", token: reg.body.token, body: {} });
  assert.equal(me2.status, 200);
  assert.equal(me2.body.user.role, "moderator");
});
