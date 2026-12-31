import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/fake-storage.js";

const storage = createMemoryStorage();
const store = storage.map;
const accessedKeys = storage.calls;
globalThis.localStorage = storage;

const {
  DEFAULT_ONLINE_BASE_URL,
  validateOnlineBaseUrl,
  isValidVault,
  createOnlineClient,
  uploadVault,
  downloadVault,
  localChoices,
} = await import("../core/networking/online-client.js");
const { save } = await import("../core/storage/storage.js");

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
  const fit = (label, len) => `${label}-${tag}`.padEnd(len, "_").slice(-len);
  return {
    salt: btoa(fit("salt", 16)),
    iterations: 100_000,
    check: { iv: btoa(fit("civ", 12)), data: btoa(`cdata-${tag}`.padEnd(20, "_")) },
    pages: { iv: btoa(fit("piv", 12)), data: btoa(`pdata-${tag}`.padEnd(20, "_")) },
  };
}

beforeEach(() => {
  storage.reset();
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

  // Short-byte or downgraded PBKDF2 remote vaults must also be rejected.
  remotePayload = {
    vault: {
      salt: btoa("short"),
      iterations: 100_000,
      check: { iv: btoa("123456789012"), data: btoa("1234567890123456") },
      pages: { iv: btoa("123456789012"), data: btoa("1234567890123456") },
    },
    revision: 1,
  };
  await assert.rejects(() => downloadVault(client), (err) => err.code === "INVALID_REMOTE_VAULT");

  remotePayload = { vault: { ...makeVault("downgraded"), iterations: 1000 }, revision: 1 };
  await assert.rejects(() => downloadVault(client), (err) => err.code === "INVALID_REMOTE_VAULT");

  remotePayload = { vault: makeVault("ok"), revision: 2 };
  storage.blockedRead = true;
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

test("logoutAll sends authenticated logoutAll action, drops bearer, and aborts stale requests", async () => {
  let resolveSlow;
  let abortedCount = 0;
  const requests = [];

  const client = createOnlineClient({
    fetchImpl: (url, init) => {
      requests.push({ url, auth: init.headers.Authorization });
      init.signal?.addEventListener("abort", () => {
        abortedCount += 1;
      });
      if (url.endsWith("/online/login")) {
        return Promise.resolve(jsonResponse({ token: "tok-all-1" }));
      }
      if (url.endsWith("/online/social")) {
        return new Promise((resolve) => {
          resolveSlow = () => resolve(jsonResponse({ stale: true }));
        });
      }
      if (url.endsWith("/online/logoutAll")) {
        assert.equal(init.headers.Authorization, "Bearer tok-all-1");
        return Promise.resolve(jsonResponse({ ok: true }));
      }
      return Promise.resolve(jsonResponse({ ok: true }));
    },
  });

  await client.request("login", { username: "ada" });
  assert.equal(client.isSignedIn(), true);

  const pendingSocial = client.request("social", { op: "ping" });
  const logoutAllPromise = client.request("logoutAll");
  // Memory bearer is dropped immediately and prior in-flight requests are aborted.
  assert.equal(client.isSignedIn(), false);
  await logoutAllPromise;

  resolveSlow();
  await assert.rejects(pendingSocial, (err) => err.name === "AbortError");
  assert.equal(abortedCount, 1);
  assert.equal(requests.at(-1).url, "http://127.0.0.1:8787/online/logoutAll");

  // Failed logoutAll still drops bearer and aborts prior in-flight requests, while rejecting.
  let resolveSlow2;
  const failClient = createOnlineClient({
    fetchImpl: (url, init) => {
      init.signal?.addEventListener("abort", () => {
        abortedCount += 1;
      });
      if (url.endsWith("/online/login")) {
        return Promise.resolve(jsonResponse({ token: "tok-all-2" }));
      }
      if (url.endsWith("/online/social")) {
        return new Promise((resolve) => {
          resolveSlow2 = () => resolve(jsonResponse({ stale: true }));
        });
      }
      if (url.endsWith("/online/logoutAll")) {
        assert.equal(init.headers.Authorization, "Bearer tok-all-2");
        return Promise.resolve(
          jsonResponse({ error: "server_error", message: "Database unavailable." }, { status: 500 }),
        );
      }
      return Promise.resolve(jsonResponse({ ok: true }));
    },
  });

  await failClient.request("login", { username: "ada" });
  const pendingSocial2 = failClient.request("social", { op: "ping" });
  await assert.rejects(
    () => failClient.request("logoutAll"),
    (err) => err.status === 500 && /Database unavailable/.test(err.message),
  );
  assert.equal(failClient.isSignedIn(), false);
  resolveSlow2();
  await assert.rejects(pendingSocial2, (err) => err.name === "AbortError");
  assert.equal(abortedCount, 2);
});

test("online.html and online-ui.js provide confirmed Sign out everywhere alongside normal logout", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../social/online.html", import.meta.url), "utf8");
  assert.match(html, /id="online-logout-btn"[^>]*>Log out<\/button>/);
  assert.match(html, /id="online-logout-all-btn"[^>]*>Sign out everywhere<\/button>/);
  assert.match(html, /id="online-logout-all-confirm"/);
  assert.match(html, /id="online-logout-all-confirm-yes"/);
  assert.match(html, /id="online-logout-all-confirm-no"/);

  function makeMockEl(id = "") {
    const listeners = new Map();
    const el = {
      id,
      value: "",
      textContent: "",
      className: "",
      hidden: false,
      disabled: false,
      checked: false,
      tabIndex: 0,
      children: [],
      attributes: new Map(),
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      async trigger(type, event = {}) {
        const ev = { preventDefault() {}, ...event };
        for (const fn of listeners.get(type) || []) {
          await fn(ev);
        }
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      append(...nodes) {
        this.children.push(...nodes);
      },
      querySelectorAll() {
        return [];
      },
      replaceChildren(...nodes) {
        this.children = [...nodes];
      },
      setAttribute(name, val) {
        this.attributes.set(name, String(val));
      },
      getAttribute(name) {
        return this.attributes.get(name) ?? null;
      },
      focus() {},
    };
    return el;
  }

  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeMockEl(id));
    return elements.get(id);
  };
  // Pre-seed defaults matching online.html
  getEl("online-server-url").value = "http://127.0.0.1:8787";
  getEl("online-logout-btn").hidden = true;
  getEl("online-logout-all-btn").hidden = true;
  getEl("online-logout-all-confirm").hidden = true;
  getEl("online-error").hidden = true;

  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origFetch = globalThis.fetch;

  let mode = "ok";
  let resolveSlowState = null;
  let resolveSlowLogout = null;
  let resolveSlowLogoutAll = null;
  const actions = [];

  globalThis.document = {
    hidden: false,
    head: makeMockEl("head"),
    getElementById: (id) => (id === "online-app" ? null : getEl(id)),
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: (tag) => makeMockEl(tag),
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.window = {};
  globalThis.fetch = async (url, init) => {
    const action = url.split("/online/")[1];
    actions.push({ action, auth: init.headers.Authorization });
    if (action === "login") {
      return jsonResponse({ token: "ui-tok-1" });
    }
    if (action === "state") {
      if (mode === "slowState") {
        return new Promise((resolve) => {
          resolveSlowState = () =>
            resolve(
              jsonResponse({
                user: { username: "ada", displayName: "Ada", presence: "online" },
                friends: [],
                incoming: [],
                outgoing: [],
                blocked: [],
                reports: [],
              }),
            );
        });
      }
      return jsonResponse({
        user: { username: "ada", displayName: "Ada", presence: "online" },
        friends: [],
        incoming: [],
        outgoing: [],
        blocked: [],
        reports: [],
      });
    }
    if (action === "logoutAll") {
      if (mode === "slowLogoutAll") {
        return new Promise((resolve) => {
          resolveSlowLogoutAll = (res = jsonResponse({ ok: true })) => resolve(res);
        });
      }
      if (mode === "failLogoutAll") {
        return jsonResponse({ error: "server_error", message: "Revoke failed." }, { status: 500 });
      }
      return jsonResponse({ ok: true });
    }
    if (action === "logout") {
      if (mode === "slowLogout") {
        return new Promise((resolve) => {
          resolveSlowLogout = (res = jsonResponse({ ok: true })) => resolve(res);
        });
      }
      return jsonResponse({ ok: true });
    }
    return jsonResponse({ ok: true });
  };

  try {
    const { initOnlineUi } = await import("../apps/social/online-ui.js");
    const ui = initOnlineUi();

    const signIn = async () => {
      getEl("online-login-username").value = "ada";
      getEl("online-login-password").value = "secret";
      await getEl("online-login-form").trigger("submit");
    };

    // 1. Sign in -> both logout and Sign out everywhere buttons are visible; confirm box hidden.
    await signIn();
    assert.equal(ui.client.isSignedIn(), true);
    assert.equal(getEl("online-logout-btn").hidden, false);
    assert.equal(getEl("online-logout-all-btn").hidden, false);
    assert.equal(getEl("online-logout-all-confirm").hidden, true);

    // 2. Clicking Sign out everywhere requires confirmation; cancelling keeps session intact.
    await getEl("online-logout-all-btn").trigger("click");
    assert.equal(getEl("online-logout-all-confirm").hidden, false);
    assert.equal(actions.some((a) => a.action === "logoutAll"), false);
    await getEl("online-logout-all-confirm-no").trigger("click");
    assert.equal(getEl("online-logout-all-confirm").hidden, true);
    assert.equal(ui.client.isSignedIn(), true);

    // 3. Confirming Sign out everywhere aborts stale state request, sends logoutAll, and scrubs state.
    mode = "slowState";
    const pendingRefresh = ui.refresh();
    await getEl("online-logout-all-btn").trigger("click");
    await getEl("online-logout-all-confirm-yes").trigger("click");
    resolveSlowState();
    assert.equal(await pendingRefresh, null);

    const logoutAllCall = actions.find((a) => a.action === "logoutAll");
    assert.ok(logoutAllCall);
    assert.equal(logoutAllCall.auth, "Bearer ui-tok-1");
    assert.equal(ui.client.isSignedIn(), false);
    assert.equal(getEl("online-logout-btn").hidden, true);
    assert.equal(getEl("online-logout-all-btn").hidden, true);
    assert.equal(getEl("online-logout-all-confirm").hidden, true);
    assert.equal(getEl("online-session-badge").textContent, "Signed out");
    assert.equal(getEl("online-error").hidden, true);
    assert.match(getEl("online-status").textContent, /Signed out everywhere/);

    // 4. Failed logoutAll still scrubs local state and reports failure honestly.
    mode = "ok";
    actions.length = 0;
    await signIn();
    mode = "failLogoutAll";
    await getEl("online-logout-all-btn").trigger("click");
    await getEl("online-logout-all-confirm-yes").trigger("click");
    assert.equal(ui.client.isSignedIn(), false);
    assert.equal(getEl("online-logout-btn").hidden, true);
    assert.equal(getEl("online-logout-all-btn").hidden, true);
    assert.equal(getEl("online-session-badge").textContent, "Signed out");
    assert.equal(getEl("online-error").hidden, false);
    assert.match(getEl("online-error").textContent, /Revoke failed/);
    assert.match(getEl("online-status").textContent, /sign out everywhere failed/i);

    // 5. Normal logout still works immediately without confirmation.
    mode = "ok";
    actions.length = 0;
    await signIn();
    await getEl("online-logout-btn").trigger("click");
    assert.ok(actions.some((a) => a.action === "logout" && a.auth === "Bearer ui-tok-1"));
    assert.equal(ui.client.isSignedIn(), false);
    assert.equal(getEl("online-logout-btn").hidden, true);
    assert.equal(getEl("online-logout-all-btn").hidden, true);
    assert.equal(getEl("online-session-badge").textContent, "Signed out");
    assert.equal(getEl("online-error").hidden, true);

    // 6. Delayed normal logout scrubs private DOM immediately before network settles,
    //    and a stale completion never scrubs or notifies a newer session.
    mode = "ok";
    actions.length = 0;
    await signIn();
    mode = "slowLogout";
    const pendingSlowLogout = getEl("online-logout-btn").trigger("click");
    assert.equal(ui.client.isSignedIn(), false);
    assert.equal(getEl("online-logout-btn").hidden, true);
    assert.equal(getEl("online-logout-all-btn").hidden, true);
    assert.equal(getEl("online-account-view").hidden, true);
    assert.equal(getEl("online-auth-views").hidden, false);
    assert.equal(getEl("online-friends-content").hidden, true);
    assert.equal(getEl("online-friends-guest").hidden, false);
    assert.equal(getEl("online-session-badge").textContent, "Signed out");

    mode = "ok";
    await signIn();
    const statusAfterRelogin = getEl("online-status").textContent;
    assert.equal(ui.client.isSignedIn(), true);
    assert.equal(getEl("online-account-view").hidden, false);
    assert.equal(getEl("online-logout-btn").hidden, false);

    resolveSlowLogout();
    await pendingSlowLogout;
    assert.equal(ui.client.isSignedIn(), true);
    assert.equal(getEl("online-account-view").hidden, false);
    assert.equal(getEl("online-auth-views").hidden, true);
    assert.equal(getEl("online-friends-content").hidden, false);
    assert.equal(getEl("online-logout-btn").hidden, false);
    assert.equal(getEl("online-session-badge").textContent, "@ada (Online)");
    assert.equal(getEl("online-status").textContent, statusAfterRelogin);
    assert.equal(getEl("online-error").hidden, true);

    // 7. Delayed logoutAll scrubs private DOM immediately before network settles,
    //    and a stale failed completion never scrubs, errors, or notifies a newer session.
    mode = "slowLogoutAll";
    await getEl("online-logout-all-btn").trigger("click");
    const pendingSlowLogoutAll = getEl("online-logout-all-confirm-yes").trigger("click");
    assert.equal(ui.client.isSignedIn(), false);
    assert.equal(getEl("online-logout-btn").hidden, true);
    assert.equal(getEl("online-logout-all-btn").hidden, true);
    assert.equal(getEl("online-logout-all-confirm").hidden, true);
    assert.equal(getEl("online-account-view").hidden, true);
    assert.equal(getEl("online-auth-views").hidden, false);
    assert.equal(getEl("online-friends-content").hidden, true);
    assert.equal(getEl("online-friends-guest").hidden, false);
    assert.equal(getEl("online-session-badge").textContent, "Signed out");

    mode = "ok";
    await signIn();
    const statusAfterRelogin2 = getEl("online-status").textContent;
    assert.equal(ui.client.isSignedIn(), true);
    assert.equal(getEl("online-account-view").hidden, false);
    assert.equal(getEl("online-logout-all-btn").hidden, false);

    resolveSlowLogoutAll(
      jsonResponse({ error: "server_error", message: "Delayed revoke failure." }, { status: 500 }),
    );
    await pendingSlowLogoutAll;
    assert.equal(ui.client.isSignedIn(), true);
    assert.equal(getEl("online-account-view").hidden, false);
    assert.equal(getEl("online-auth-views").hidden, true);
    assert.equal(getEl("online-friends-content").hidden, false);
    assert.equal(getEl("online-logout-btn").hidden, false);
    assert.equal(getEl("online-logout-all-btn").hidden, false);
    assert.equal(getEl("online-session-badge").textContent, "@ada (Online)");
    assert.equal(getEl("online-status").textContent, statusAfterRelogin2);
    assert.equal(getEl("online-error").hidden, true);

    ui.christopiaClose();
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.fetch = origFetch;
  }
});

test("overlapping sign-ins cannot resurrect the earlier account", async () => {
  let release;
  const client = createOnlineClient({ fetchImpl: async (url, init) => {
    if (url.endsWith("/login")) {
      assert.equal(init.headers.Authorization, undefined);
      if (JSON.parse(init.body).username === "first") {
        await new Promise(resolve => { release = resolve; });
        return jsonResponse({ token: "earlier" });
      }
      return jsonResponse({ token: "latest" });
    }
    assert.equal(init.headers.Authorization, "Bearer latest");
    return jsonResponse({ ok: true });
  } });
  const pending = client.request("login", { username: "first" });
  await client.request("login", { username: "second" });
  release();
  await assert.rejects(pending, { name: "AbortError" });
  await client.request("state");
  await client.request("login", { username: "second" });
});

test("unexpected journal fields are rejected before encrypted sync", async () => {
  const client = createOnlineClient({ fetchImpl: async () => jsonResponse({ token: "test" }) });
  await client.request("login");
  const vault = makeVault();
  for (const value of [
    { ...vault, draft: "private" },
    { ...vault, pages: { ...vault.pages, text: "private" } },
    { ...vault, check: { ...vault.check, password: "private" } },
  ]) {
    await save("journal-vault", value);
    await assert.rejects(uploadVault(client, 0), { code: "VAULT_DAMAGED" });
  }
});

test("malformed sign-in responses cannot retain a previous session", async () => {
  let token = "valid";
  const client = createOnlineClient({ fetchImpl: async () => jsonResponse({ token }) });
  await client.request("login");
  assert.ok(client.isSignedIn());
  for (token of [null, "", " ", "a\nb"]) {
    await assert.rejects(client.request("login"), /Invalid session/);
    assert.equal(client.isSignedIn(), false);
  }
});
