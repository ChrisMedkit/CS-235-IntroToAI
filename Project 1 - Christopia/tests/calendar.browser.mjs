// Real Chromium Playwright UI test for social/online.html Shared Calendar & Events
// against an isolated synthetic ephemeral christopia-server.
import assert from "node:assert/strict";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { once } from "node:events";
import { createRequire } from "node:module";
import os from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { provisionInviteCode } from "../../christopia-server/src/online-admin.mjs";
import { startServer } from "../../christopia-server/src/server.mjs";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const MOBILE_VIEWPORT = { width: 390, height: 844 };
const MIME = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

function loadPlaywright() {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch (err) {
    throw new Error(
      "Playwright is not resolvable. Set NODE_PATH (e.g. NODE_PATH=/tmp/christopia-release.GWCukG/node_modules).",
      { cause: err },
    );
  }
}

async function startStaticSiteServer() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const target = resolve(SITE_ROOT, rel);
    if (target !== SITE_ROOT && !target.startsWith(`${SITE_ROOT}/`)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const finalPath =
      existsSync(target) && statSync(target).isDirectory() ? join(target, "index.html") : target;
    if (!existsSync(finalPath) || !statSync(finalPath).isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const type = MIME[extname(finalPath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    createReadStream(finalPath).pipe(res);
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${port}`,
    async close() {
      await new Promise((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    },
  };
}

async function createPage(browser, url, pageErrors, contextOptions = {}) {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  page.on("pageerror", (err) => pageErrors.push(err.message));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return { context, page };
}

async function connectAndLoginUi(page, serverUrl, creds) {
  await page.fill("#online-server-url", serverUrl);
  await page.click("#online-connect-btn");
  await page.waitForFunction(() => {
    const status = document.getElementById("online-status")?.textContent || "";
    return status.toLowerCase().includes("connected") || status.toLowerCase().includes("server");
  });
  assert.equal(await page.locator("#online-error").isHidden(), true);

  await page.click("#tab-account");
  await page.fill("#online-login-username", creds.username);
  await page.fill("#online-login-password", creds.password);
  await page.click('#online-login-form button[type="submit"]');

  await page.waitForFunction(
    (username) => (document.getElementById("online-session-badge")?.textContent || "").includes(`@${username}`),
    creds.username,
  );
}

async function openCalendarTab(page) {
  await page.click("#tab-sharing");
  await page.locator("#os-tab-events").waitFor({ state: "visible" });
  await page.click("#os-tab-events");
  await page.locator(".os-cal-grid").waitFor({ state: "visible" });
}

async function assertNo390Overflow(page, label) {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const cal = document.querySelector(".os-cal");
    const grid = document.querySelector(".os-cal-grid");
    return {
      docScrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth,
      calScrollWidth: cal ? cal.scrollWidth : 0,
      calClientWidth: cal ? cal.clientWidth : 0,
      gridScrollWidth: grid ? grid.scrollWidth : 0,
      gridClientWidth: grid ? grid.clientWidth : 0,
    };
  });
  assert.ok(
    metrics.docScrollWidth <= metrics.innerWidth,
    `390px horizontal overflow (${label}): scrollWidth=${metrics.docScrollWidth} > innerWidth=${metrics.innerWidth}`,
  );
  assert.ok(
    metrics.calScrollWidth <= metrics.calClientWidth,
    `390px .os-cal overflow (${label}): scrollWidth=${metrics.calScrollWidth} > clientWidth=${metrics.calClientWidth}`,
  );
  assert.ok(
    metrics.gridScrollWidth <= metrics.gridClientWidth,
    `390px .os-cal-grid overflow (${label}): scrollWidth=${metrics.gridScrollWidth} > clientWidth=${metrics.gridClientWidth}`,
  );
}

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-calendar-browser-"));
  const adminToken = "synthetic-calendar-ui-token-0123456789";

  const prevInvitesEnv = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";

  const staticServer = await startStaticSiteServer();
  const onlineServer = await startServer({
    host: "127.0.0.1",
    port: 0,
    token: adminToken,
    allowedOrigins: [staticServer.origin],
    dataDir: tempDataDir,
  });

  assert.notEqual(
    staticServer.origin,
    onlineServer.url,
    "Static site origin and christopia-server URL must be cross-origin",
  );

  const browser = await chromium.launch({ headless: true });
  const pageErrors = [];

  try {
    const inviteAlice = await provisionInviteCode({ dataDir: tempDataDir, note: "cal-alice" });
    const inviteBob = await provisionInviteCode({ dataDir: tempDataDir, note: "cal-bob" });

    const aliceCreds = { username: "alice_cal", password: "synth-pass-alice-123", code: inviteAlice.code };
    const bobCreds = { username: "bob_cal", password: "synth-pass-bob-123", code: inviteBob.code };

    // 1. Pre-provision Alice and Bob as friends via online-client.
    const aliceApi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);
    const bobApi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);

    for (const [ctx, creds] of [
      [aliceApi, aliceCreds],
      [bobApi, bobCreds],
    ]) {
      const reg = await ctx.page.evaluate(
        async ({ serverUrl, username, password, code }) => {
          const { createOnlineClient } = await import("/core/networking/online-client.js");
          const client = createOnlineClient();
          client.connect(serverUrl);
          const res = await client.request("register", { username, password, code });
          window.__onlineClient = client;
          return { signedIn: client.isSignedIn(), username: res.user?.username };
        },
        { serverUrl: onlineServer.url, ...creds },
      );
      assert.equal(reg.signedIn, true);
      assert.equal(reg.username, creds.username);
    }

    await aliceApi.page.evaluate(async (target) => {
      await window.__onlineClient.request("invite", { username: target });
    }, bobCreds.username);

    const bobAccepted = await bobApi.page.evaluate(async (requester) => {
      const res = await window.__onlineClient.request("accept", { username: requester });
      const state = await window.__onlineClient.request("state");
      return { ok: res.ok, friends: state.friends.map((f) => f.username) };
    }, aliceCreds.username);
    assert.equal(bobAccepted.ok, true);
    assert.deepEqual(bobAccepted.friends, [aliceCreds.username]);

    await aliceApi.context.close();
    await bobApi.context.close();

    // 2. Open Alice's UI and Bob's 390px touch UI on social/online.html.
    const aliceUi = await createPage(browser, `${staticServer.origin}/social/online.html`, pageErrors);
    const bobUi = await createPage(
      browser,
      `${staticServer.origin}/social/online.html`,
      pageErrors,
      { viewport: MOBILE_VIEWPORT, hasTouch: true },
    );

    const alicePage = aliceUi.page;
    const bobPage = bobUi.page;

    await connectAndLoginUi(alicePage, onlineServer.url, aliceCreds);
    await connectAndLoginUi(bobPage, onlineServer.url, bobCreds);

    await openCalendarTab(alicePage);
    await openCalendarTab(bobPage);

    // 3. Verify month navigation in Alice's calendar UI.
    const initialMonthLabel = (await alicePage.locator("#os-cal-month-label").textContent())?.trim();
    assert.ok(initialMonthLabel, "Month label must be populated");

    await alicePage.click("#os-cal-next");
    await alicePage.waitForFunction(
      (prev) => (document.getElementById("os-cal-month-label")?.textContent || "").trim() !== prev,
      initialMonthLabel,
    );
    const nextMonthLabel = (await alicePage.locator("#os-cal-month-label").textContent())?.trim();
    assert.notEqual(nextMonthLabel, initialMonthLabel);

    await alicePage.click("#os-cal-prev");
    await alicePage.waitForFunction(
      (expected) => (document.getElementById("os-cal-month-label")?.textContent || "").trim() === expected,
      initialMonthLabel,
    );

    await alicePage.click("#os-cal-prev");
    await alicePage.waitForFunction(
      (prev) => (document.getElementById("os-cal-month-label")?.textContent || "").trim() !== prev,
      initialMonthLabel,
    );

    await alicePage.click("#os-cal-today");
    await alicePage.waitForFunction(
      (expected) => (document.getElementById("os-cal-month-label")?.textContent || "").trim() === expected,
      initialMonthLabel,
    );

    // Move to next month for deterministic keyboard date selection (day 1 -> day 2 -> day 9).
    await alicePage.click("#os-cal-next");
    await alicePage.waitForFunction(
      (expected) => (document.getElementById("os-cal-month-label")?.textContent || "").trim() === expected,
      nextMonthLabel,
    );

    // 4. Verify keyboard date selection (ArrowRight, ArrowDown, Enter).
    const firstTabStop = alicePage.locator('.os-cal-day[tabindex="0"]');
    await firstTabStop.focus();
    const day1Date = await firstTabStop.getAttribute("data-date");
    assert.ok(day1Date && day1Date.endsWith("-01"), `Expected 1st of next month to be tab stop, got ${day1Date}`);

    await alicePage.keyboard.press("ArrowRight");
    await alicePage.waitForFunction(() => document.activeElement?.getAttribute("data-date")?.endsWith("-02"));

    await alicePage.keyboard.press("ArrowDown");
    await alicePage.waitForFunction(() => document.activeElement?.getAttribute("data-date")?.endsWith("-09"));

    const targetDate = await alicePage.evaluate(() => document.activeElement?.getAttribute("data-date") || "");
    assert.ok(targetDate.endsWith("-09"), `Expected ArrowDown from -02 to reach -09, got ${targetDate}`);

    await alicePage.keyboard.press("Enter");
    const selectedDayBtn = alicePage.locator(`.os-cal-day[data-date="${targetDate}"]`);
    await alicePage.waitForFunction(
      (date) =>
        document.querySelector(`.os-cal-day[data-date="${date}"]`)?.getAttribute("aria-pressed") === "true",
      targetDate,
    );
    assert.equal(await selectedDayBtn.getAttribute("aria-pressed"), "true");
    assert.ok((await selectedDayBtn.getAttribute("class"))?.includes("is-selected"));

    // 5. Alice shares a real calendar event with Bob using the selected date.
    const useDateBtn = alicePage.locator("#os-event-use-selected-date");
    assert.equal((await useDateBtn.textContent())?.trim(), `Use ${targetDate}`);
    await useDateBtn.click();
    assert.equal(await alicePage.locator("#os-event-date").inputValue(), `${targetDate}T12:00`);

    const eventTitle = "Synth Study Meetup";
    const eventNotes = "Bring notebooks for calendar test";
    await alicePage.fill("#os-event-title", eventTitle);
    await alicePage.fill("#os-event-text", eventNotes);
    await alicePage.click("#os-event-submit");

    const aliceEventCard = alicePage.locator(".os-event-card", { hasText: eventTitle });
    await aliceEventCard.waitFor({ state: "visible" });
    assert.ok((await selectedDayBtn.getAttribute("class"))?.includes("has-events"));
    assert.equal((await selectedDayBtn.locator(".os-cal-day-count").textContent())?.trim(), "1");

    // 6. Bob sees the shared event in his 390px touch UI and RSVPs via UI.
    await bobPage.click("#online-refresh-btn");
    await bobPage.click("#os-cal-mode-all");
    const bobEventCard = bobPage.locator(".os-event-card", { hasText: eventTitle });
    await bobEventCard.waitFor({ state: "visible" });

    const goingBtn = bobEventCard.locator('.os-rsvp-btn[data-rsvp="going"]');
    await goingBtn.click();
    await bobEventCard.locator(".os-rsvp-status", { hasText: "RSVP: going" }).waitFor({ state: "visible" });
    assert.equal(await goingBtn.getAttribute("aria-pressed"), "true");

    // 7. Alice refreshes and sees Bob's RSVP response.
    await alicePage.click("#online-refresh-btn");
    await aliceEventCard.locator(".os-rsvp-status", { hasText: "RSVP: going" }).waitFor({ state: "visible" });

    // 8. Alice removes/revokes the event invite, and Bob sees it removed after refresh.
    await aliceEventCard.getByRole("button", { name: "Revoke Invite" }).click();
    await aliceEventCard.waitFor({ state: "detached" });

    await bobPage.click("#online-refresh-btn");
    await bobEventCard.waitFor({ state: "detached" });

    // 9. Verify 390px touch viewport has no horizontal overflow on document or calendar grid.
    await assertNo390Overflow(bobPage, "390px touch calendar");

    assert.deepEqual(pageErrors, [], `Unexpected pageerror(s): ${pageErrors.join("; ")}`);

    console.log(
      `PASS: Chromium social/online.html Calendar (${staticServer.origin} <-> ${onlineServer.url}): two-friend sharing, month nav, keyboard date selection, RSVP + author refresh, removal, 390px touch fit & 0 pageerrors verified.`,
    );
  } finally {
    await browser.close();
    await onlineServer.close();
    await staticServer.close();
    if (prevInvitesEnv === undefined) {
      delete process.env.CHRISTOPIA_ONLINE_INVITES;
    } else {
      process.env.CHRISTOPIA_ONLINE_INVITES = prevInvitesEnv;
    }
    rmSync(tempDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
