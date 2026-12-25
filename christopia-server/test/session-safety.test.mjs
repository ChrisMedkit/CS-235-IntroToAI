import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createOnline, ONLINE_FILENAME } from "../src/online.mjs";
import { provisionInviteCode } from "../src/online-admin.mjs";

async function makeTempDataDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "christopia-session-safety-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function readOnlineJson(dataDir) {
  const raw = await fs.readFile(path.join(dataDir, ONLINE_FILENAME), "utf8");
  return { raw, parsed: JSON.parse(raw) };
}

test("bounded per-account concurrent sessions: cap of 10, oldest evicted, no token leakage, and persistence", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const env = { CHRISTOPIA_ONLINE_INVITES: "1" };

  const alphaInvite = await provisionInviteCode({ dataDir, role: "user", note: "synthetic-alpha" });
  const betaInvite = await provisionInviteCode({ dataDir, role: "user", note: "synthetic-beta" });

  const dispatch = createOnline({
    dataDir,
    env,
    now: () => nowMs,
    rateLimits: { authWindowMs: 60_000, authMax: 50, actionWindowMs: 60_000, actionMax: 200 },
  });

  const alphaReg = await dispatch({
    action: "register",
    body: { username: "synth_alpha", password: "synthetic-alpha-pass-1", code: alphaInvite.code },
  });
  assert.equal(alphaReg.status, 201);

  const betaReg = await dispatch({
    action: "register",
    body: { username: "synth_beta", password: "synthetic-beta-pass-1", code: betaInvite.code },
  });
  assert.equal(betaReg.status, 201);

  // Build up to 10 concurrent sessions for synth_alpha (1 from register + 9 logins)
  const alphaTokens = [alphaReg.body.token];
  for (let i = 2; i <= 10; i++) {
    nowMs += 1000;
    const loginRes = await dispatch({
      action: "login",
      body: { username: "synth_alpha", password: "synthetic-alpha-pass-1" },
    });
    assert.equal(loginRes.status, 200);
    alphaTokens.push(loginRes.body.token);
  }

  // All 10 sessions for synth_alpha and synth_beta's session are valid
  for (const tok of alphaTokens) {
    assert.equal((await dispatch({ action: "me", token: tok, body: {} })).status, 200);
  }
  assert.equal((await dispatch({ action: "me", token: betaReg.body.token, body: {} })).status, 200);

  // 11th login evicts the oldest session (alphaTokens[0])
  nowMs += 1000;
  const login11 = await dispatch({
    action: "login",
    body: { username: "synth_alpha", password: "synthetic-alpha-pass-1" },
  });
  assert.equal(login11.status, 200);
  alphaTokens.push(login11.body.token);

  assert.equal((await dispatch({ action: "me", token: alphaTokens[0], body: {} })).status, 401);
  for (let i = 1; i < alphaTokens.length; i++) {
    assert.equal((await dispatch({ action: "me", token: alphaTokens[i], body: {} })).status, 200);
  }

  // 12th login evicts alphaTokens[1]
  nowMs += 1000;
  const login12 = await dispatch({
    action: "login",
    body: { username: "synth_alpha", password: "synthetic-alpha-pass-1" },
  });
  assert.equal(login12.status, 200);
  alphaTokens.push(login12.body.token);

  assert.equal((await dispatch({ action: "me", token: alphaTokens[0], body: {} })).status, 401);
  assert.equal((await dispatch({ action: "me", token: alphaTokens[1], body: {} })).status, 401);
  for (let i = 2; i < alphaTokens.length; i++) {
    assert.equal((await dispatch({ action: "me", token: alphaTokens[i], body: {} })).status, 200);
  }

  // Account isolation: synth_beta's session was never affected
  assert.equal((await dispatch({ action: "me", token: betaReg.body.token, body: {} })).status, 200);

  // Verify persisted state: exactly 10 sessions for synth_alpha, 1 for synth_beta, and no raw token leakage
  const { raw, parsed } = await readOnlineJson(dataDir);
  const storedAlphaSessions = Object.values(parsed.sessions).filter((s) => s.username === "synth_alpha");
  const storedBetaSessions = Object.values(parsed.sessions).filter((s) => s.username === "synth_beta");
  assert.equal(storedAlphaSessions.length, 10);
  assert.equal(storedBetaSessions.length, 1);

  for (const tok of [...alphaTokens, betaReg.body.token]) {
    assert.equal(raw.includes(tok), false, "Raw session token must never be persisted in online.json");
  }
  const stateRes = await dispatch({ action: "state", token: alphaTokens[11], body: {} });
  assert.equal(stateRes.status, 200);
  assert.equal("sessions" in stateRes.body, false);
  const stateJson = JSON.stringify(stateRes.body);
  for (const tok of [...alphaTokens, betaReg.body.token]) {
    assert.equal(stateJson.includes(tok), false, "State payload must never leak session tokens");
  }

  // Persistence across server restart
  const restarted = createOnline({ dataDir, env, now: () => nowMs });
  assert.equal((await restarted({ action: "me", token: alphaTokens[0], body: {} })).status, 401);
  assert.equal((await restarted({ action: "me", token: alphaTokens[1], body: {} })).status, 401);
  assert.equal((await restarted({ action: "me", token: alphaTokens[2], body: {} })).status, 200);
  assert.equal((await restarted({ action: "me", token: alphaTokens[11], body: {} })).status, 200);
  assert.equal((await restarted({ action: "me", token: betaReg.body.token, body: {} })).status, 200);
});

test("logoutAll requires auth, invalidates all own sessions including current, preserves other accounts, and persists", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const env = { CHRISTOPIA_ONLINE_INVITES: "1" };

  const alphaInvite = await provisionInviteCode({ dataDir, role: "user" });
  const betaInvite = await provisionInviteCode({ dataDir, role: "user" });

  const dispatch = createOnline({
    dataDir,
    env,
    now: () => nowMs,
    rateLimits: { authWindowMs: 60_000, authMax: 50, actionWindowMs: 60_000, actionMax: 200 },
  });

  // Unauthenticated logoutAll must be rejected
  assert.equal((await dispatch({ action: "logoutAll", body: {} })).status, 401);
  assert.equal((await dispatch({ action: "logoutAll", token: "   ", body: {} })).status, 401);
  assert.equal((await dispatch({ action: "logoutAll", token: "synthetic-invalid-token", body: {} })).status, 401);

  const alphaReg = await dispatch({
    action: "register",
    body: { username: "synth_alpha", password: "synthetic-alpha-pass-1", code: alphaInvite.code },
  });
  const betaReg = await dispatch({
    action: "register",
    body: { username: "synth_beta", password: "synthetic-beta-pass-1", code: betaInvite.code },
  });

  const alphaTokens = [alphaReg.body.token];
  const betaTokens = [betaReg.body.token];

  for (let i = 0; i < 4; i++) {
    nowMs += 500;
    const aLogin = await dispatch({
      action: "login",
      body: { username: "synth_alpha", password: "synthetic-alpha-pass-1" },
    });
    assert.equal(aLogin.status, 200);
    alphaTokens.push(aLogin.body.token);
  }

  for (let i = 0; i < 2; i++) {
    nowMs += 500;
    const bLogin = await dispatch({
      action: "login",
      body: { username: "synth_beta", password: "synthetic-beta-pass-1" },
    });
    assert.equal(bLogin.status, 200);
    betaTokens.push(bLogin.body.token);
  }

  // synth_alpha calls logoutAll with one of its middle sessions
  const logoutAllRes = await dispatch({ action: "logoutAll", token: alphaTokens[2], body: {} });
  assert.equal(logoutAllRes.status, 200);
  assert.deepEqual(logoutAllRes.body, { ok: true });

  // All of synth_alpha's sessions (including current) are invalidated
  for (const tok of alphaTokens) {
    assert.equal((await dispatch({ action: "me", token: tok, body: {} })).status, 401);
  }
  assert.equal((await dispatch({ action: "logoutAll", token: alphaTokens[2], body: {} })).status, 401);

  // All of synth_beta's sessions remain valid
  for (const tok of betaTokens) {
    assert.equal((await dispatch({ action: "me", token: tok, body: {} })).status, 200);
  }

  // Verify persistence across restart
  const restarted = createOnline({ dataDir, env, now: () => nowMs });
  for (const tok of alphaTokens) {
    assert.equal((await restarted({ action: "me", token: tok, body: {} })).status, 401);
  }
  for (const tok of betaTokens) {
    assert.equal((await restarted({ action: "me", token: tok, body: {} })).status, 200);
  }

  const { parsed } = await readOnlineJson(dataDir);
  assert.equal(Object.values(parsed.sessions).filter((s) => s.username === "synth_alpha").length, 0);
  assert.equal(Object.values(parsed.sessions).filter((s) => s.username === "synth_beta").length, 3);
});

test("session expiry interacts cleanly with 10-session cap and logoutAll", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const env = { CHRISTOPIA_ONLINE_INVITES: "1" };

  const invite = await provisionInviteCode({ dataDir, role: "user" });
  const dispatch = createOnline({
    dataDir,
    env,
    now: () => nowMs,
    sessionTtlMs: 5000,
    rateLimits: { authWindowMs: 60_000, authMax: 50, actionWindowMs: 60_000, actionMax: 200 },
  });

  const reg = await dispatch({
    action: "register",
    body: { username: "synth_gamma", password: "synthetic-gamma-pass-1", code: invite.code },
  });
  assert.equal(reg.status, 201);

  // Create 2 early sessions at t=0..1000, then advance 4000ms and create 8 more (total 10)
  const earlyTokens = [reg.body.token];
  nowMs += 1000;
  earlyTokens.push(
    (await dispatch({ action: "login", body: { username: "synth_gamma", password: "synthetic-gamma-pass-1" } })).body
      .token
  );

  nowMs += 3500; // t = +4500ms; earlyTokens expire at +5000ms and +6000ms
  const laterTokens = [];
  for (let i = 0; i < 8; i++) {
    nowMs += 100;
    const res = await dispatch({
      action: "login",
      body: { username: "synth_gamma", password: "synthetic-gamma-pass-1" },
    });
    assert.equal(res.status, 200);
    laterTokens.push(res.body.token);
  }

  // Advance past earlyTokens[0] expiry (+5000ms) while laterTokens are still valid
  nowMs = 1_700_000_005_100;

  // Expired token cannot call logoutAll
  assert.equal((await dispatch({ action: "logoutAll", token: earlyTokens[0], body: {} })).status, 401);

  // New login prunes expired earlyTokens[0], so all 8 laterTokens + earlyTokens[1] remain valid
  const freshLogin = await dispatch({
    action: "login",
    body: { username: "synth_gamma", password: "synthetic-gamma-pass-1" },
  });
  assert.equal(freshLogin.status, 200);

  assert.equal((await dispatch({ action: "me", token: earlyTokens[0], body: {} })).status, 401);
  assert.equal((await dispatch({ action: "me", token: earlyTokens[1], body: {} })).status, 200);
  for (const tok of laterTokens) {
    assert.equal((await dispatch({ action: "me", token: tok, body: {} })).status, 200);
  }
  assert.equal((await dispatch({ action: "me", token: freshLogin.body.token, body: {} })).status, 200);
});
