// Real Chromium Playwright UI test for social/online.html Shared Calendar & Events
// against an isolated synthetic ephemeral christopia-server.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { provisionInviteCode } from "../../christopia-server/src/online-admin.mjs";
import { startServer } from "../../christopia-server/src/server.mjs";
import { loginViaOnlineUi } from "./helpers/online-browser.mjs";
import {
  assertNoHorizontalOverflow,
  createTrackedPage,
  loadPlaywright,
} from "./helpers/playwright.mjs";
import { startStaticServer } from "./helpers/static-server.mjs";

const MOBILE_VIEWPORT = { width: 390, height: 844 };

async function openCalendarTab(page) {
  await page.click("#tab-sharing");
  await page.locator("#os-tab-events").waitFor({ state: "visible" });
  await page.click("#os-tab-events");
  await page.locator(".os-cal-grid").waitFor({ state: "visible" });
}

async function main() {
  const { chromium } = loadPlaywright();
  const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-calendar-browser-"));
  const adminToken = "synthetic-calendar-ui-token-0123456789";

  const prevInvitesEnv = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";

  const staticServer = await startStaticServer();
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
    const aliceApi = await createTrackedPage(browser, {
      url: `${staticServer.origin}/social/online.html`,
      pageErrors,
    });
    const bobApi = await createTrackedPage(browser, {
      url: `${staticServer.origin}/social/online.html`,
      pageErrors,
    });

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
    const aliceUi = await createTrackedPage(browser, {
      url: `${staticServer.origin}/social/online.html`,
      pageErrors,
    });
    const bobUi = await createTrackedPage(browser, {
      url: `${staticServer.origin}/social/online.html`,
      pageErrors,
      viewport: MOBILE_VIEWPORT,
      hasTouch: true,
    });

    const alicePage = aliceUi.page;
    const bobPage = bobUi.page;

    await loginViaOnlineUi(alicePage, onlineServer.url, aliceCreds, pageErrors);
    await loginViaOnlineUi(bobPage, onlineServer.url, bobCreds, pageErrors);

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
    await assertNoHorizontalOverflow(bobPage, "390px touch calendar", {
      selectors: [".os-cal", ".os-cal-grid"],
    });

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
