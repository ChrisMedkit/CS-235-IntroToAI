import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import module from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const SRC_DIR = path.resolve(import.meta.dirname, "../src");
const SOCIAL_PATH = path.join(SRC_DIR, "social.mjs");
const HAS_REAL_SOCIAL = fsSync.existsSync(SOCIAL_PATH);

if (!HAS_REAL_SOCIAL) {
  const virtualUrl = "virtual:christopia-social-mock";
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "./social.mjs" && context.parentURL?.endsWith("/src/online.mjs")) {
        return { url: virtualUrl, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === virtualUrl) {
        const source = `
          export function readSocial(ctx) {
            const notes = ctx.db.social.notes || [];
            return {
              notes: notes.filter((n) => n.author === ctx.username || ctx.canShare(n.author)),
            };
          }
          export function applySocial(ctx, body) {
            if (body && body.failWithStatus) {
              const err = new Error(body.message || "Social error");
              err.status = body.failWithStatus;
              err.code = "mock_social_error";
              throw err;
            }
            ctx.db.social.notes = ctx.db.social.notes || [];
            if (body && body.op === "post") {
              const entry = {
                author: ctx.username,
                text: String(body.text || ""),
                at: ctx.now,
                canShareWithTarget: body.target ? ctx.canShare(body.target) : null,
              };
              ctx.db.social.notes.push(entry);
              return { ok: true, entry };
            }
            return { ok: true, canShareSelf: ctx.canShare(ctx.username) };
          }
        `;
        return { format: "module", source, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}

const { createOnline, ONLINE_FILENAME } = await import("../src/online.mjs");
const { provisionInviteCode, listInviteCodes } = await import("../src/online-admin.mjs");

async function makeTempDataDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "christopia-online-test-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

test("online rejects repo-internal dataDir and disables invitations by default", async (t) => {
  assert.throws(
    () => createOnline({ dataDir: path.resolve(import.meta.dirname, "../data") }),
    /outside the repository/i
  );

  const dataDir = await makeTempDataDir(t);
  const { code } = await provisionInviteCode({ dataDir, role: "user" });

  // Default env without CHRISTOPIA_ONLINE_INVITES=1
  const dispatch = createOnline({ dataDir, env: {} });
  const regRes = await dispatch({
    action: "register",
    body: { username: "alice", password: "password123", code },
  });
  assert.equal(regRes.status, 403);
  assert.equal(regRes.body.error, "invites_disabled");

  // Enabled env still blocks open signup without a valid code
  const enabledDispatch = createOnline({ dataDir, env: { CHRISTOPIA_ONLINE_INVITES: "1" } });
  const noCodeRes = await enabledDispatch({
    action: "register",
    body: { username: "alice", password: "password123" },
  });
  assert.equal(noCodeRes.status, 403);
  assert.equal(noCodeRes.body.error, "invalid_invite_code");
});

test("3-account lifecycle: CLI codes, friends, blocking, reports, moderation, recovery, sessions, and social", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const env = { CHRISTOPIA_ONLINE_INVITES: "1" };

  // Provision moderator code via local CLI (online-admin.mjs)
  const cliPath = path.join(SRC_DIR, "online-admin.mjs");
  const { stdout: modOut } = await execFileAsync(process.execPath, [
    cliPath,
    "create-code",
    "--role",
    "moderator",
    "--note",
    "mod-alice",
    "--data-dir",
    dataDir,
  ]);
  const modProvision = JSON.parse(modOut);
  assert.equal(modProvision.ok, true);
  assert.equal(modProvision.role, "moderator");

  const bobProvision = await provisionInviteCode({ dataDir, role: "user" });
  const carolProvision = await provisionInviteCode({ dataDir, role: "user" });

  const dispatch = createOnline({ dataDir, env, now: () => nowMs });

  // Register 3 synthetic accounts (bob tries to self-assign moderator role; must be ignored)
  const aliceReg = await dispatch({
    action: "register",
    body: { username: "Alice", password: "alice-password-1", code: modProvision.code },
  });
  assert.equal(aliceReg.status, 201);
  assert.equal(aliceReg.body.user.username, "alice");
  assert.equal(aliceReg.body.user.role, "moderator");
  assert.ok(aliceReg.body.token);
  assert.ok(aliceReg.body.recoveryCode);
  assert.equal("passwordHash" in aliceReg.body.user, false);

  // One-use code cannot be reused
  const reuseRes = await dispatch({
    action: "register",
    body: { username: "intruder", password: "password123", code: modProvision.code },
  });
  assert.equal(reuseRes.status, 403);

  const bobReg = await dispatch({
    action: "register",
    body: {
      username: "bob",
      password: "bob-password-1",
      code: bobProvision.code,
      role: "moderator",
    },
  });
  assert.equal(bobReg.status, 201);
  assert.equal(bobReg.body.user.role, "user");

  const carolReg = await dispatch({
    action: "register",
    body: { username: "carol", password: "carol-password-1", code: carolProvision.code },
  });
  assert.equal(carolReg.status, 201);
  assert.equal(carolReg.body.user.role, "user");

  // Invite codes list shows used metadata without exposing secrets
  const codesList = await listInviteCodes({ dataDir });
  assert.equal(codesList.length, 3);
  assert.ok(codesList.every((c) => c.usedBy !== null && !("code" in c)));

  // Profile updates, privacy, and presence
  const profRes = await dispatch({
    action: "profile",
    token: bobReg.body.token,
    body: {
      displayName: "Bob Builder",
      bio: "Testing privacy",
      decoration: "gold-frame",
      privacy: "private",
      away: true,
    },
  });
  assert.equal(profRes.status, 200);
  assert.equal(profRes.body.user.displayName, "Bob Builder");
  assert.equal(profRes.body.user.presence, "away");

  // Friendships: alice invites bob & carol; both accept
  assert.equal((await dispatch({ action: "invite", token: aliceReg.body.token, body: { username: "bob" } })).status, 200);
  assert.equal((await dispatch({ action: "invite", token: aliceReg.body.token, body: { username: "carol" } })).status, 200);

  const bobStateBefore = await dispatch({ action: "state", token: bobReg.body.token, body: {} });
  assert.equal(bobStateBefore.status, 200);
  assert.equal(typeof bobStateBefore.body.incoming.alice?.username, "string");

  assert.equal((await dispatch({ action: "accept", token: bobReg.body.token, body: { username: "alice" } })).status, 200);
  assert.equal((await dispatch({ action: "accept", token: carolReg.body.token, body: { username: "alice" } })).status, 200);

  // Alice sees Bob & Carol in friends; Bob's private bio/presence are hidden from Alice
  const aliceState = await dispatch({ action: "state", token: aliceReg.body.token, body: {} });
  assert.equal(aliceState.status, 200);
  assert.equal(aliceState.body.friends.length, 2);
  const bobPublic = aliceState.body.friends.find((f) => f.username === "bob");
  assert.equal(bobPublic.displayName, "Bob Builder");
  assert.equal(bobPublic.bio, "");
  assert.equal(bobPublic.presence, "hidden");
  assert.ok(aliceState.body.user.badges.includes("moderator"));
  assert.ok(aliceState.body.user.badges.includes("connected"));

  // Social integration (against real social.mjs or fallback mock)
  if (HAS_REAL_SOCIAL) {
    const postRes = await dispatch({
      action: "social",
      token: aliceReg.body.token,
      body: {
        op: "create",
        kind: "message",
        to: "bob",
        mutationId: "msg-1",
        text: "Hello Bob!",
      },
    });
    assert.equal(postRes.status, 200);
    assert.equal(postRes.body.item.from, "alice");
    assert.equal(postRes.body.item.to, "bob");

    const bobSocialState = await dispatch({ action: "state", token: bobReg.body.token, body: {} });
    assert.equal(bobSocialState.status, 200);
    assert.equal(bobSocialState.body.content.items.length, 1);

    // Carol is not friends with Bob, so Bob cannot share with Carol
    const forbiddenSocial = await dispatch({
      action: "social",
      token: bobReg.body.token,
      body: {
        op: "create",
        kind: "message",
        to: "carol",
        mutationId: "msg-2",
        text: "Hi Carol",
      },
    });
    assert.equal(forbiddenSocial.status, 403);

    // Invalid social op throws .status 400 and is mapped cleanly
    const badSocial = await dispatch({
      action: "social",
      token: aliceReg.body.token,
      body: { op: "unsupported_op" },
    });
    assert.equal(badSocial.status, 400);
  } else {
    const postRes = await dispatch({
      action: "social",
      token: aliceReg.body.token,
      body: { op: "post", text: "Hello friends", target: "bob" },
    });
    assert.equal(postRes.status, 200);
    assert.equal(postRes.body.entry.canShareWithTarget, true);

    const errRes = await dispatch({
      action: "social",
      token: aliceReg.body.token,
      body: { failWithStatus: 422, message: "Invalid social payload" },
    });
    assert.equal(errRes.status, 422);
    assert.equal(errRes.body.error, "mock_social_error");
  }

  // Reports: bob reports carol; bob sees his own report, carol sees 0, alice (mod) sees 1
  const repRes = await dispatch({
    action: "report",
    token: bobReg.body.token,
    body: { username: "carol", reason: "Spam test" },
  });
  assert.equal(repRes.status, 201);
  assert.equal((await dispatch({ action: "state", token: carolReg.body.token, body: {} })).body.reports.length, 0);
  assert.equal((await dispatch({ action: "state", token: bobReg.body.token, body: {} })).body.reports.length, 1);
  assert.equal((await dispatch({ action: "state", token: aliceReg.body.token, body: {} })).body.reports.length, 1);

  // Moderation: non-moderator cannot moderate; moderator suspends carol
  const nonModRes = await dispatch({
    action: "moderate",
    token: bobReg.body.token,
    body: { username: "carol", suspended: true },
  });
  assert.equal(nonModRes.status, 403);

  const modRes = await dispatch({
    action: "moderate",
    token: aliceReg.body.token,
    body: { username: "carol", suspended: true },
  });
  assert.equal(modRes.status, 200);
  assert.equal(modRes.body.user.suspended, true);

  // Carol's existing session was revoked and login is blocked
  const carolMeAfterSuspend = await dispatch({ action: "me", token: carolReg.body.token, body: {} });
  assert.equal(carolMeAfterSuspend.status, 401);
  const carolLoginSuspended = await dispatch({
    action: "login",
    body: { username: "carol", password: "carol-password-1" },
  });
  assert.equal(carolLoginSuspended.status, 403);

  // Unsuspend carol, then test account recovery
  assert.equal(
    (await dispatch({ action: "moderate", token: aliceReg.body.token, body: { username: "carol", suspended: false } })).status,
    200
  );
  const carolLoginRes = await dispatch({
    action: "login",
    body: { username: "carol", password: "carol-password-1" },
  });
  assert.equal(carolLoginRes.status, 200);
  const carolOldToken = carolLoginRes.body.token;

  const recoverRes = await dispatch({
    action: "recover",
    body: {
      username: "carol",
      recoveryCode: carolReg.body.recoveryCode,
      password: "carol-new-password-2",
    },
  });
  assert.equal(recoverRes.status, 200);
  assert.ok(recoverRes.body.recoveryCode);
  assert.notEqual(recoverRes.body.recoveryCode, carolReg.body.recoveryCode);

  // Old token & old recovery code & old password are all invalid now
  assert.equal((await dispatch({ action: "me", token: carolOldToken, body: {} })).status, 401);
  assert.equal(
    (await dispatch({
      action: "recover",
      body: { username: "carol", recoveryCode: carolReg.body.recoveryCode, password: "another-password" },
    })).status,
    401
  );
  assert.equal(
    (await dispatch({ action: "login", body: { username: "carol", password: "carol-password-1" } })).status,
    401
  );
  const carolNewLogin = await dispatch({
    action: "login",
    body: { username: "carol", password: "carol-new-password-2" },
  });
  assert.equal(carolNewLogin.status, 200);

  // Blocking & revoking
  assert.equal((await dispatch({ action: "block", token: bobReg.body.token, body: { username: "alice" } })).status, 200);
  const bobBlockedState = await dispatch({ action: "state", token: bobReg.body.token, body: {} });
  assert.equal(typeof bobBlockedState.body.blocked.alice?.username, "string");
  assert.equal(bobBlockedState.body.friends.length, 0);

  // Logout revokes token
  assert.equal((await dispatch({ action: "logout", token: carolNewLogin.body.token, body: {} })).status, 200);
  assert.equal((await dispatch({ action: "me", token: carolNewLogin.body.token, body: {} })).status, 401);

  // Persistence across restart & 0600 file permissions
  const stat = await fs.stat(path.join(dataDir, ONLINE_FILENAME));
  assert.equal(stat.mode & 0o777, 0o600);

  const restartedDispatch = createOnline({ dataDir, env, now: () => nowMs });
  const aliceAfterRestart = await restartedDispatch({ action: "state", token: aliceReg.body.token, body: {} });
  assert.equal(aliceAfterRestart.status, 200);
  assert.equal(aliceAfterRestart.body.reports.length, 1);
  assert.equal(aliceAfterRestart.body.friends.some((f) => f.username === "bob"), false);
  assert.equal(aliceAfterRestart.body.friends.some((f) => f.username === "carol"), true);
});

test("session expiry and rate limiting", async (t) => {
  const dataDir = await makeTempDataDir(t);
  let nowMs = 1_700_000_000_000;
  const { code } = await provisionInviteCode({ dataDir, role: "user" });
  const dispatch = createOnline({
    dataDir,
    env: { CHRISTOPIA_ONLINE_INVITES: "1" },
    now: () => nowMs,
    sessionTtlMs: 1000,
    rateLimits: { authWindowMs: 60_000, authMax: 3, actionWindowMs: 60_000, actionMax: 10 },
  });

  const reg = await dispatch({
    action: "register",
    body: { username: "dave", password: "password123", code },
  });
  assert.equal(reg.status, 201);

  // Session expires after TTL
  nowMs += 1500;
  const expiredRes = await dispatch({ action: "me", token: reg.body.token, body: {} });
  assert.equal(expiredRes.status, 401);

  // Rate limit on login
  for (let i = 0; i < 3; i++) {
    const res = await dispatch({ action: "login", body: { username: "dave", password: "wrong-password" } });
    assert.equal(res.status, 401);
  }
  const rateLimited = await dispatch({ action: "login", body: { username: "dave", password: "wrong-password" } });
  assert.equal(rateLimited.status, 429);
});
