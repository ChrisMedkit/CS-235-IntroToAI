import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
let full = false;
let blockedRead = false;
const accessedKeys = [];

globalThis.localStorage = {
  getItem: (key) => {
    accessedKeys.push({ op: "get", key });
    if (blockedRead) throw new Error("SecurityError");
    return store.has(key) ? store.get(key) : null;
  },
  setItem: (key, value) => {
    accessedKeys.push({ op: "set", key });
    if (full || blockedRead) throw new Error(blockedRead ? "SecurityError" : "QuotaExceededError");
    store.set(key, String(value));
  },
};

const {
  DEFAULT_ONLINE_BASE_URL,
  validateOnlineBaseUrl,
  isValidVault,
  createOnlineClient,
  uploadVault,
  downloadVault,
  localChoices,
} = await import("../js/online-client.js");
const { save } = await import("../js/storage.js");

function jsonResponse(body, { status = 200, redirected = false } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected,
    async json() {
      return body;
    },
  };
}

function makeVault(tag = "1") {
  return {
    salt: btoa(`salt-${tag}`),
    iterations: 100000,
    check: { iv: btoa(`civ-${tag}`), data: btoa(`cdata-${tag}`) },
    pages: { iv: btoa(`piv-${tag}`), data: btoa(`pdata-${tag}`) },
  };
}

beforeEach(() => {
  store.clear();
  accessedKeys.length = 0;
  full = false;
  blockedRead = false;
});

test("validateOnlineBaseUrl allows loopback http/https only and defaults to 127.0.0.1:8787", () => {
  assert.equal(DEFAULT_ONLINE_BASE_URL, "http://127.0.0.1:8787");
  assert.equal(validateOnlineBaseUrl(), "http://127.0.0.1:8787");
  assert.equal(validateOnlineBaseUrl("http://127.0.0.1:8787/"), "http://127.0.0.1:8787");
  assert.equal(validateOnlineBaseUrl("https://localhost:8443/"), "https://localhost:8443");
  assert.equal(validateOnlineBaseUrl("http://[::1]:8787"), "http://[::1]:8787");
  assert.equal(validateOnlineBaseUrl("https://127.0.0.2:9000"), "https://127.0.0.2:9000");

  assert.throws(() => validateOnlineBaseUrl(""), /non-empty/);
  assert.throws(() => validateOnlineBaseUrl("http://example.com:8787"), /loopback/);
  assert.throws(() => validateOnlineBaseUrl("https://example.com"), /loopback/);
  assert.throws(() => validateOnlineBaseUrl("http://192.168.1.50:8787"), /loopback/);
  assert.throws(() => validateOnlineBaseUrl("http://0.0.0.0:8787"), /loopback/);
  assert.throws(() => validateOnlineBaseUrl("ftp://localhost:8787"), /http/);
  assert.throws(() => validateOnlineBaseUrl("http://user:pass@127.0.0.1:8787"), /credentials/);
  assert.throws(() => validateOnlineBaseUrl("http://127.0.0.1:8787?x=1"), /query/);
  assert.throws(() => validateOnlineBaseUrl("http://127.0.0.1:8787#frag"), /fragments/);
});

test("createOnlineClient POSTs JSON to /online/<action>, sets memory bearer on login/register, and persists no secrets", async () => {
  const calls = [];
  const client = createOnlineClient({
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith("/online/register")) {
        return jsonResponse({ token: "reg-secret-token", user: { id: "u1" } });
      }
      if (url.endsWith("/online/login")) {
        return jsonResponse({ token: "login-secret-token", user: { id: "u1" } });
      }
      return jsonResponse({ ok: true });
    },
  });

  assert.equal(client.isSignedIn(), false);
  assert.equal(client.connect(), "http://127.0.0.1:8787");

  await client.request("register", { username: "ada", password: "pw" });
  assert.equal(client.isSignedIn(), true);

  await client.request("social", { op: "ping" });
  assert.equal(calls[1].url, "http://127.0.0.1:8787/online/social");
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[1].init.redirect, "error");
  assert.equal(calls[1].init.cache, "no-store");
  assert.equal(calls[1].init.credentials, "omit");
  assert.equal(calls[1].init.headers["Content-Type"], "application/json");
  assert.equal(calls[1].init.headers.Authorization, "Bearer reg-secret-token");
  assert.equal(calls[1].init.body, JSON.stringify({ op: "ping" }));

  await client.request("login", { username: "ada", password: "pw" });
  await client.request("social", { op: "ping2" });
  assert.equal(calls[3].init.headers.Authorization, "Bearer login-secret-token");

  // No secrets or tokens ever persisted to localStorage.
  assert.equal(store.size, 0);
  assert.equal(accessedKeys.length, 0);
});

test("rejects invalid action names, redirects, denial statuses, and offline failures", async () => {
  let mode = "redirect";
  const client = createOnlineClient({
    fetchImpl: async () => {
      if (mode === "redirect") return jsonResponse({ ok: true }, { status: 200, redirected: true });
      if (mode === "status302") return jsonResponse({}, { status: 302 });
      if (mode === "denied") return jsonResponse({ error: "forbidden", message: "Access denied." }, { status: 403 });
      throw new TypeError("fetch failed");
    },
  });

  await assert.rejects(() => client.request("../evil"), /Action name/);
  await assert.rejects(() => client.request("foo/bar"), /Action name/);

  await assert.rejects(() => client.request("social"), /Redirects are not allowed/);
  mode = "status302";
  await assert.rejects(() => client.request("social"), /Redirects are not allowed/);

  mode = "denied";
  await assert.rejects(
    () => client.request("social", { op: "ping" }),
    (err) => err.status === 403 && err.code === "forbidden" && /Access denied/.test(err.message),
  );

  mode = "offline";
  await assert.rejects(
    () => client.request("social", { op: "ping" }),
    (err) => err.code === "OFFLINE" && /Offline/.test(err.message),
  );
});

test("disconnect and logout abort in-flight requests and ignore stale responses", async () => {
  let resolveSlow;
  let abortedCount = 0;

  const client = createOnlineClient({
    fetchImpl: (url, init) => {
      init.signal?.addEventListener("abort", () => {
        abortedCount += 1;
      });
      if (url.endsWith("/online/login")) {
        // Simulates a slow login that resolves even if abort wasn't respected by transport.
        return new Promise((resolve) => {
          resolveSlow = () => resolve(jsonResponse({ token: "stale-token" }));
        });
      }
      if (url.endsWith("/online/logout")) {
        assert.equal(init.headers.Authorization, "Bearer fresh-token");
        return Promise.resolve(jsonResponse({ ok: true }));
      }
      return Promise.resolve(jsonResponse({ ok: true }));
    },
  });

  // Case 1: disconnect() during in-flight login ignores stale token.
  const pendingLogin = client.request("login", { username: "ada" });
  client.disconnect();
  resolveSlow();
  await assert.rejects(pendingLogin, (err) => err.name === "AbortError");
  assert.equal(abortedCount, 1);
  assert.equal(client.isSignedIn(), false);

  // Case 2: logout aborts prior in-flight request and clears bearer.
  const client2 = createOnlineClient({
    fetchImpl: (url, init) => {
      init.signal?.addEventListener("abort", () => {
        abortedCount += 1;
      });
      if (url.endsWith("/online/login")) {
        return Promise.resolve(jsonResponse({ token: "fresh-token" }));
      }
      if (url.endsWith("/online/social")) {
        return new Promise((resolve) => {
          resolveSlow = () => resolve(jsonResponse({ stale: true }));
        });
      }
      if (url.endsWith("/online/logout")) {
        assert.equal(init.headers.Authorization, "Bearer fresh-token");
        return Promise.resolve(jsonResponse({ ok: true }));
      }
      return Promise.resolve(jsonResponse({ ok: true }));
    },
  });

  await client2.request("login", { username: "ada" });
  assert.equal(client2.isSignedIn(), true);

  const pendingSocial = client2.request("social", { op: "ping" });
  const logoutPromise = client2.request("logout");
  assert.equal(client2.isSignedIn(), false);
  await logoutPromise;

  resolveSlow();
  await assert.rejects(pendingSocial, (err) => err.name === "AbortError");
  assert.equal(abortedCount, 2);
});

test("uploadVault requires auth, expectedRevision, and valid local vault; never accesses conflict-store", async () => {
  const requests = [];
  const client = createOnlineClient({
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push({ url, body, auth: init.headers.Authorization });
      if (url.endsWith("/online/login")) return jsonResponse({ token: "tok-1" });
      return jsonResponse({ vault: body.vault, revision: 2 });
    },
  });

  await assert.rejects(() => uploadVault(client, 0), (err) => err.code === "UNAUTHENTICATED");

  await client.request("login", { username: "ada" });
  await assert.rejects(() => uploadVault(client), TypeError);
  await assert.rejects(() => uploadVault(client, 0), (err) => err.code === "VAULT_MISSING");

  // Corrupt local vault is refused.
  store.set("christopia:journal-vault", "{bad-json");
  await assert.rejects(() => uploadVault(client, 0), (err) => err.code === "VAULT_DAMAGED");

  // Valid encrypted vault uploads cleanly.
  const vault = makeVault("upload");
  await save("journal-vault", vault);
  accessedKeys.length = 0;

  const result = await uploadVault(client, 1);
  assert.deepEqual(result, { vault, revision: 2 });
  assert.equal(requests.at(-1).body.op, "journalPut");
  assert.equal(requests.at(-1).body.expectedRevision, 1);
  assert.deepEqual(requests.at(-1).body.vault, vault);
  assert.ok(accessedKeys.every((k) => !k.key.includes("conflict")));
});

test("downloadVault restores clean device while locked and protects divergent local vault", async () => {
  const remoteVault = makeVault("remote");
  const client = createOnlineClient({
    fetchImpl: async (url) => {
      if (url.endsWith("/online/login")) return jsonResponse({ token: "tok-2" });
      return jsonResponse({ vault: remoteVault, revision: 5 });
    },
  });

  await assert.rejects(() => downloadVault(client), (err) => err.code === "UNAUTHENTICATED");
  await client.request("login", { username: "ada" });

  // Clean device (no local vault, locked): restores encrypted vault.
  const restored = await downloadVault(client);
  assert.equal(restored.restored, true);
  assert.equal(restored.revision, 5);
  assert.deepEqual(JSON.parse(store.get("christopia:journal-vault")), remoteVault);
  assert.ok(isValidVault(restored.vault));

  // Identical local vault: safe no-op without overwrite error.
  const same = await downloadVault(client);
  assert.equal(same.restored, false);
  assert.equal(same.alreadyInSync, true);

  // Divergent local vault: protected from overwrite.
  const localDivergent = makeVault("local-divergent");
  await save("journal-vault", localDivergent);
  await assert.rejects(
    () => downloadVault(client),
    (err) => err.code === "DIVERGENT_LOCAL_VAULT",
  );
  assert.deepEqual(JSON.parse(store.get("christopia:journal-vault")), localDivergent);
});

test("downloadVault rejects missing or invalid remote vault and blocked/damaged local storage", async () => {
  let remotePayload = { vault: null, revision: 0 };
  const client = createOnlineClient({
    fetchImpl: async (url) => {
      if (url.endsWith("/online/login")) return jsonResponse({ token: "tok-3" });
      return jsonResponse(remotePayload);
    },
  });
  await client.request("login", { username: "ada" });

  await assert.rejects(() => downloadVault(client), (err) => err.code === "REMOTE_VAULT_MISSING");

  remotePayload = { vault: { salt: "not-valid-vault" }, revision: 1 };
  await assert.rejects(() => downloadVault(client), (err) => err.code === "INVALID_REMOTE_VAULT");

  remotePayload = { vault: makeVault("ok"), revision: 2 };
  blockedRead = true;
  await assert.rejects(() => downloadVault(client), (err) => err.code === "STORAGE_BLOCKED");
});

test("localChoices returns migration previews from forum, guestbook, events without touching journal or network", async () => {
  let fetchCalled = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("Should never bulk send");
  };

  try {
    await save("forum", [
      {
        id: "t1",
        title: "Study group",
        body: "Meet at 5pm",
        author: "Ada",
        createdAt: 1700000000000,
        score: 1,
        replies: [],
      },
    ]);
    await save("guestbook", [
      {
        name: "Sam",
        message: "Cool site!",
        createdAt: 1700000100000,
      },
    ]);
    await save("events", [
      {
        id: "e1",
        title: "Hack night",
        start: 1700000200000,
        location: "Lab 204",
        description: "Bring laptops",
        rsvps: {},
      },
    ]);
    // Put a vault and conflict entry in storage to verify localChoices never reads them.
    await save("journal-vault", makeVault("secret"));
    store.set("christopia:journal-conflicts", JSON.stringify([{ id: "c1" }]));
    accessedKeys.length = 0;

    const choices = await localChoices();
    assert.equal(fetchCalled, false);
    assert.deepEqual(choices, [
      {
        id: "forum:t1",
        label: "Forum: Study group",
        kind: "forum",
        text: "Meet at 5pm",
        title: "Study group",
        date: new Date(1700000000000).toISOString(),
      },
      {
        id: "guestbook:0",
        label: "Guestbook: Sam",
        kind: "guestbook",
        text: "Cool site!",
        date: new Date(1700000100000).toISOString(),
      },
      {
        id: "events:e1",
        label: "Event: Hack night",
        kind: "events",
        text: "Bring laptops\nLocation: Lab 204",
        title: "Hack night",
        date: new Date(1700000200000).toISOString(),
      },
    ]);
    assert.ok(accessedKeys.every((k) => !k.key.includes("journal")));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("client.getBaseUrl() exposes connected normalized baseUrl across normalization, failed changes, and disconnect", async () => {
  const client = createOnlineClient({
    fetchImpl: async () => jsonResponse({ token: "tok-1" }),
  });

  // Defaults to DEFAULT_ONLINE_BASE_URL before explicit connect().
  assert.equal(client.getBaseUrl(), DEFAULT_ONLINE_BASE_URL);
  assert.equal("setBaseUrl" in client, false);

  // Normalizes trailing slashes / casing on connect().
  const normalized = client.connect("https://LOCALHOST:8443/");
  assert.equal(normalized, "https://localhost:8443");
  assert.equal(client.getBaseUrl(), "https://localhost:8443");

  await client.request("login", { username: "ada", password: "pw" });
  assert.equal(client.isSignedIn(), true);

  // Failed connect() preserves previous connected baseUrl and session.
  assert.throws(() => client.connect("http://example.com:8787"), /loopback/);
  assert.throws(() => client.connect(""), /non-empty/);
  assert.equal(client.getBaseUrl(), "https://localhost:8443");
  assert.equal(client.isSignedIn(), true);

  // Another valid connect() updates normalized baseUrl and clears auth.
  assert.equal(client.connect("http://127.0.0.1:9001/"), "http://127.0.0.1:9001");
  assert.equal(client.getBaseUrl(), "http://127.0.0.1:9001");
  assert.equal(client.isSignedIn(), false);

  // disconnect() resets baseUrl back to DEFAULT_ONLINE_BASE_URL.
  client.disconnect();
  assert.equal(client.getBaseUrl(), DEFAULT_ONLINE_BASE_URL);
});
