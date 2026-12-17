import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLANNED_SERVICES } from "../js/tools.js";
import {
  HOME_SERVICES,
  MAX_JOB_VALUES,
  validateServiceBaseUrl,
  parseSummaryValues,
  createServicesController,
} from "../js/services.js";

const site = new URL("../", import.meta.url);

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

test("HOME_SERVICES defines 6 matching services and leaves PLANNED_SERVICES untouched", () => {
  assert.deepEqual(
    HOME_SERVICES.map((s) => s.id),
    ["home-server", "smart-home", "drive", "online", "ai", "media"],
  );
  assert.equal(HOME_SERVICES.find((s) => s.id === "smart-home")?.kind, "read-only");
  assert.equal(HOME_SERVICES.find((s) => s.id === "drive")?.kind, "local-first");
  assert.deepEqual(
    HOME_SERVICES.filter((s) => s.kind === "reserved").map((s) => s.id),
    ["online", "ai", "media"],
  );
  assert.equal(PLANNED_SERVICES.length, 2);
  assert.deepEqual(
    PLANNED_SERVICES.map((s) => s.id),
    ["home-server", "smart-home"],
  );
});

test("home.html links css/services.css and preserves offline 6-bay fallback", () => {
  const html = readFileSync(new URL("home.html", site), "utf8");
  assert.ok(html.includes('<link rel="stylesheet" href="css/services.css" />'));
  for (const name of ["Home Server", "Smart Home", "Drive", "Online", "AI", "Media"]) {
    assert.ok(html.includes(name), `home.html fallback missing ${name}`);
  }
});

test("validateServiceBaseUrl allows exact loopback http or https only", () => {
  assert.equal(validateServiceBaseUrl("http://127.0.0.1:8787/"), "http://127.0.0.1:8787");
  assert.equal(validateServiceBaseUrl("http://localhost:8787"), "http://localhost:8787");
  assert.equal(validateServiceBaseUrl("http://[::1]:8787"), "http://[::1]:8787");
  assert.equal(validateServiceBaseUrl("https://home.example.com/api/"), "https://home.example.com/api");

  assert.throws(() => validateServiceBaseUrl(""), /non-empty/);
  assert.throws(() => validateServiceBaseUrl("http://example.com:8787"), /loopback/);
  assert.throws(() => validateServiceBaseUrl("http://192.168.1.10:8787"), /loopback/);
  assert.throws(() => validateServiceBaseUrl("http://0.0.0.0:8787"), /loopback/);
  assert.throws(() => validateServiceBaseUrl("ftp://localhost:8787"), /loopback/);
  assert.throws(() => validateServiceBaseUrl("https://user:pass@localhost:8787"), /credentials/);
  assert.throws(() => validateServiceBaseUrl("http://localhost:8787?token=abc"), /query/);
});

test("parseSummaryValues validates finite numbers up to 10,000", () => {
  assert.deepEqual(parseSummaryValues("10, 20 30\n-4.5"), [10, 20, 30, -4.5]);
  assert.throws(() => parseSummaryValues("   "), /at least one/);
  assert.throws(() => parseSummaryValues("10, NaN"), /Invalid number/);
  assert.throws(() => parseSummaryValues("10, Infinity"), /Invalid number/);
  assert.throws(() => parseSummaryValues("0x10"), /Invalid number/);

  const tooMany = Array.from({ length: MAX_JOB_VALUES + 1 }, () => "1").join(",");
  assert.throws(() => parseSummaryValues(tooMany), /10,000/);
});

test("connects, fetches health/metrics/jobs/backup, submits summary job, and enforces no-redirect + no-store", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url === "http://127.0.0.1:8787/health") {
      assert.equal(init.redirect, "error");
      assert.equal(init.cache, "no-store");
      assert.equal(init.headers?.Authorization, undefined);
      return jsonResponse({ ok: true });
    }
    if (url === "http://127.0.0.1:8787/status") {
      assert.equal(init.redirect, "error");
      assert.equal(init.cache, "no-store");
      assert.equal(init.headers.Authorization, "Bearer secret-token");
      return jsonResponse({
        metrics: [{ at: 1700000000000, files: 2, jobs: 1 }],
        jobs: [
          {
            id: "job-1",
            status: "completed",
            result: { count: 4, sum: 100, mean: 25, min: 10, max: 40, median: 25 },
          },
        ],
        lastBackupAt: 1700000005000,
      });
    }
    if (url === "http://127.0.0.1:8787/jobs") {
      assert.equal(init.method, "POST");
      assert.equal(init.redirect, "error");
      assert.equal(init.cache, "no-store");
      assert.equal(init.headers.Authorization, "Bearer secret-token");
      assert.deepEqual(JSON.parse(init.body), { values: [2, 4, 6] });
      return jsonResponse(
        {
          id: "job-2",
          status: "completed",
          result: { count: 3, sum: 12, mean: 4, min: 2, max: 6, median: 4 },
        },
        { status: 201 },
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  let syncCalled = false;
  const controller = createServicesController({
    fetchImpl,
    syncDriveImpl: async () => {
      syncCalled = true;
      return { uploaded: 0, downloaded: 0, conflicts: 0 };
    },
  });

  await controller.connect({ baseUrl: "http://127.0.0.1:8787/", token: "secret-token" });
  assert.equal(syncCalled, false, "connecting must never implicitly upload or sync Drive");

  const snap1 = controller.getSnapshot();
  assert.equal(snap1.connected, true);
  assert.equal(snap1.baseUrl, "http://127.0.0.1:8787");
  assert.equal("token" in snap1, false, "snapshot must never expose token");
  assert.equal(snap1.health.ok, true);
  assert.equal(snap1.metrics.length, 1);
  assert.equal(snap1.jobs.length, 1);
  assert.equal(snap1.lastBackupAt, 1700000005000);

  const jobOutcome = await controller.submitSummaryJob("2, 4, 6");
  assert.equal(jobOutcome.cancelled, false);
  assert.equal(jobOutcome.job.id, "job-2");
  assert.equal(controller.getSnapshot().lastJobResult.result.mean, 4);
  assert.ok(calls.some((c) => c.url.endsWith("/jobs")));
});

test("rejects redirected responses", async () => {
  const controller = createServicesController({
    fetchImpl: async () => jsonResponse({ ok: true }, { status: 200, redirected: true }),
  });
  await assert.rejects(
    () => controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "secret" }),
    /Redirects are not allowed/,
  );
  assert.equal(controller.getSnapshot().connected, false);
});

test("disconnect clears operational info and auth and cancels stale responses", async () => {
  let resolveStatus;
  let abortedSignal = null;

  const fetchImpl = async (url, init) => {
    if (url.endsWith("/health")) {
      return jsonResponse({ ok: true });
    }
    if (url.endsWith("/status")) {
      abortedSignal = init.signal;
      return new Promise((resolve) => {
        resolveStatus = () =>
          resolve(
            jsonResponse({
              metrics: [{ at: 1700000000000, files: 9, jobs: 9 }],
              jobs: [],
              lastBackupAt: 1700000005000,
            }),
          );
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const controller = createServicesController({ fetchImpl });
  const connectPromise = controller.connect({
    baseUrl: "http://127.0.0.1:8787",
    token: "secret-token",
  });

  // Wait a microtask so /health completes and /status is in flight.
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(abortedSignal, "/status should be in flight");
  assert.equal(abortedSignal.aborted, false);

  const afterDisconnect = controller.disconnect();
  assert.equal(abortedSignal.aborted, true, "disconnect must abort in-flight requests");
  assert.equal(afterDisconnect.connected, false);
  assert.equal(afterDisconnect.baseUrl, "");
  assert.equal(afterDisconnect.health, null);
  assert.deepEqual(afterDisconnect.metrics, []);
  assert.deepEqual(afterDisconnect.jobs, []);
  assert.equal(afterDisconnect.lastBackupAt, null);

  // Even if the stale /status promise resolves later, it must be ignored.
  resolveStatus();
  const outcome = await connectPromise;
  assert.equal(outcome.cancelled, true);

  const finalSnap = controller.getSnapshot();
  assert.equal(finalSnap.connected, false);
  assert.equal(finalSnap.health, null);
  assert.deepEqual(finalSnap.metrics, []);
  assert.equal(finalSnap.lastBackupAt, null);
});

test("Drive sync is opt-in and retries after reconnect only while opted in", async () => {
  const fetchImpl = async (url) => {
    if (url.endsWith("/health")) return jsonResponse({ ok: true });
    if (url.endsWith("/status")) {
      return jsonResponse({ metrics: [], jobs: [], lastBackupAt: null });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  let syncCalls = 0;
  let shouldFailSync = true;
  const syncDriveImpl = async ({ baseUrl, token }) => {
    syncCalls += 1;
    assert.equal(baseUrl, "http://127.0.0.1:8787");
    assert.equal(token, "tok-1");
    if (shouldFailSync) {
      throw new Error("Network lost");
    }
    return { uploaded: 2, downloaded: 1, conflicts: 0 };
  };

  const controller = createServicesController({ fetchImpl, syncDriveImpl });

  // Opted out: syncDriveNow throws and never calls syncDriveImpl.
  await assert.rejects(() => controller.syncDriveNow(), /opt-in/i);
  assert.equal(syncCalls, 0);

  // Connect while opted out: still no implicit sync.
  await controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-1" });
  assert.equal(syncCalls, 0);

  // Opt in and sync: fails, setting drivePendingRetry = true.
  controller.setDriveOptIn(true);
  await assert.rejects(() => controller.syncDriveNow(), /Network lost/);
  assert.equal(syncCalls, 1);
  assert.equal(controller.getSnapshot().drivePendingRetry, true);

  // Disconnect, then reconnect while still opted in -> retries syncDriveImpl!
  controller.disconnect();
  shouldFailSync = false;
  await controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-1" });
  assert.equal(syncCalls, 2);
  assert.equal(controller.getSnapshot().drivePendingRetry, false);
  assert.deepEqual(controller.getSnapshot().driveSyncResult, {
    uploaded: 2,
    downloaded: 1,
    conflicts: 0,
  });

  // Fail again, then opt out before reconnecting -> must NOT retry on reconnect.
  shouldFailSync = true;
  await assert.rejects(() => controller.syncDriveNow(), /Network lost/);
  assert.equal(syncCalls, 3);
  controller.disconnect();
  controller.setDriveOptIn(false);
  shouldFailSync = false;
  await controller.connect({ baseUrl: "http://127.0.0.1:8787", token: "tok-1" });
  assert.equal(syncCalls, 3, "must not retry after reconnect when opted out");
});
