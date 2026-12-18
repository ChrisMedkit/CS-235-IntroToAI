// Real Playwright browser regression for Media Center:
// - Home Media Center launcher (home.html -> embedded media.html window)
// - Music original track playback, seek, mute, pause, and cleanup on tab switch and minimize/close
// - Retro TV distinct channels and reduced motion
// - Gallery synthetic file import, album filter, travel map pin, and museum access
// - 390px phone viewport fit (no horizontal overflow)
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import {
  loadPlaywright,
  resolveEngine,
  waitForEmbeddedFrame,
  withLoopbackBase,
} from "./desktop.browser.mjs";

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/** Generate a valid 16x16 RGBA PNG buffer in memory for synthetic file import. */
function makeSyntheticPng(width = 16, height = 16) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < width; x += 1) {
      const px = rowStart + 1 + x * 4;
      raw[px] = (x * 16) & 0xff;
      raw[px + 1] = (y * 16) & 0xff;
      raw[px + 2] = 180;
      raw[px + 3] = 255;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function attachErrorListeners(page, errors) {
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
}

async function getMusicState(frame) {
  return frame.locator(".music-deck").evaluate((deck) => {
    const status = deck.querySelector('[data-role="status"]')?.textContent?.trim() ?? "";
    const time = deck.querySelector('[data-role="time"]')?.textContent?.trim() ?? "";
    const title = deck.querySelector('[data-role="title"]')?.textContent?.trim() ?? "";
    const muteBtn = deck.querySelector('[data-action="mute"]');
    const playBtn = deck.querySelector('[data-action="play-pause"]');
    const seek = deck.querySelector('[data-role="seek"]');
    return {
      status,
      time,
      title,
      mutePressed: muteBtn?.getAttribute("aria-pressed") ?? null,
      playLabel: playBtn?.getAttribute("aria-label") ?? null,
      seekMax: seek ? Number(seek.max) : 0,
      seekValue: seek ? Number(seek.value) : 0,
    };
  });
}

async function waitForMusicPlaying(frame, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const st = await getMusicState(frame);
    if (st.status === "PLAYING" && st.playLabel === "Pause" && st.seekMax > 0) {
      return st;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const last = await getMusicState(frame);
  throw new Error(`Timed out waiting for Music playback: ${JSON.stringify(last)}`);
}

async function testHomeLauncherAndMusicLifecycle(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  attachErrorListeners(page, errors);

  try {
    await page.goto(new URL("home.html", base).href, { waitUntil: "domcontentloaded" });

    // Launch Media Center from Home rack unit
    const mediaUnit = page.locator('[data-service-id="media"]');
    await mediaUnit.waitFor({ state: "visible" });
    const launchBtn = mediaUnit.getByRole("button", { name: "Open Media Center" });
    await launchBtn.click();

    const win = page.locator('#desktop .app-window[data-service-id="media-center"]');
    await win.waitFor({ state: "visible" });
    const frame = await waitForEmbeddedFrame(page, win, "Media Center");

    // Verify Music tab is active and original Virtual CDs are present
    await frame.locator("#media-tab-music[aria-selected='true']").waitFor();
    await frame.locator(".music-deck").waitFor({ state: "visible" });
    const cdCount = await frame.locator("[data-select-cd]").count();
    assert.ok(cdCount >= 1, `Expected at least 1 Virtual CD, got ${cdCount}`);

    // Start playback of original track
    await frame.locator('[data-action="play-pause"]').click();
    const playingState = await waitForMusicPlaying(frame);
    assert.ok(playingState.seekMax > 5, `Expected track duration > 5s, got ${playingState.seekMax}`);
    assert.notEqual(playingState.title, "No track selected", "Track title should update on play");

    // Let playback advance briefly and verify seekValue moves
    const t0 = playingState.seekValue;
    await page.waitForTimeout(450);
    const t1 = (await getMusicState(frame)).seekValue;
    assert.ok(t1 > t0, `Expected playback position to advance (${t0} -> ${t1})`);

    // Seek to 20 seconds via the seek range input
    const seekInput = frame.locator('[data-role="seek"]');
    await seekInput.evaluate((el) => {
      el.value = "20";
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForTimeout(150);
    const afterSeek = await getMusicState(frame);
    assert.ok(
      afterSeek.seekValue >= 19.5,
      `Expected seek to ~20s, got seekValue=${afterSeek.seekValue} (time=${afterSeek.time})`,
    );

    // Mute and unmute
    const muteBtn = frame.locator('[data-action="mute"]');
    await muteBtn.click();
    const afterMute = await getMusicState(frame);
    assert.equal(afterMute.mutePressed, "true", "Mute button should set aria-pressed=true");

    await muteBtn.click();
    const afterUnmute = await getMusicState(frame);
    assert.equal(afterUnmute.mutePressed, "false", "Mute button should toggle back to false");

    // Pause and verify state
    await frame.locator('[data-action="play-pause"]').click();
    const afterPause = await getMusicState(frame);
    assert.equal(afterPause.status, "PAUSED", "Status should be PAUSED after clicking Pause");
    assert.equal(afterPause.playLabel, "Play", "Play/Pause button should show Play when paused");

    // Resume playback, then switch to Retro TV tab -> Music must pause/cleanup
    await frame.locator('[data-action="play-pause"]').click();
    await waitForMusicPlaying(frame);
    await frame.locator("#media-tab-tv").click();
    await frame.locator(".tv-shell").waitFor({ state: "visible" });

    const afterTabSwitch = await getMusicState(frame);
    assert.equal(afterTabSwitch.status, "PAUSED", "Music status must be PAUSED on tab switch");
    assert.equal(afterTabSwitch.playLabel, "Play", "Music play button must reset to Play on tab switch");

    // Switch back to Music -> must NOT auto-resume
    await frame.locator("#media-tab-music").click();
    const afterReturn = await getMusicState(frame);
    assert.equal(afterReturn.status, "PAUSED", "Music must not auto-resume when returning to Music tab");

    // Play again, then minimize the Home Media Center window -> must pause
    await frame.locator('[data-action="play-pause"]').click();
    await waitForMusicPlaying(frame);

    await win.locator(".app-minimize").click();
    assert.equal(await win.evaluate((el) => el.hidden), true, "Minimized window must be hidden");
    const afterMinimize = await getMusicState(frame);
    assert.equal(afterMinimize.status, "PAUSED", "Music must pause when window is minimized");

    // Restore via dock button -> must stay paused (no auto-restart)
    const dockBtn = page.locator(".svc-dock-btn", { hasText: "Media Center" });
    await dockBtn.click();
    await win.waitFor({ state: "visible" });
    const afterRestore = await getMusicState(frame);
    assert.equal(afterRestore.status, "PAUSED", "Music must not auto-restart when window is restored");

    // Play again, then close the Home Media Center window -> window removed cleanly
    await frame.locator('[data-action="play-pause"]').click();
    await waitForMusicPlaying(frame);
    await win.locator(".app-close").click();
    await win.waitFor({ state: "detached" });
    assert.equal(
      await page.locator('#desktop .app-window[data-service-id="media-center"]').count(),
      0,
      "Closed Media Center window must be removed from #desktop",
    );

    assert.deepEqual(errors, [], `Unexpected errors in Home launcher/Music test: ${errors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testRetroTvChannelsAndReducedMotion(browser, base) {
  // 1. Standard motion: test distinct channels
  {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    attachErrorListeners(page, errors);

    try {
      await page.goto(new URL("media.html", base).href, { waitUntil: "domcontentloaded" });
      await page.locator("#media-tab-tv").click();
      await page.locator(".tv-shell").waitFor({ state: "visible" });

      const proceduralIds = ["train", "ocean", "astro"];
      const snapshots = new Map();
      for (const chId of proceduralIds) {
        const btn = page.locator(`.tv-channel-btn[data-channel="${chId}"]`);
        await btn.click();
        assert.equal(
          await btn.getAttribute("aria-pressed"),
          "true",
          `Channel ${chId} button must have aria-pressed="true"`,
        );
        await page.waitForTimeout(150);
        const dataUrl = await page.locator("canvas.tv-canvas").evaluate((c) => c.toDataURL());
        snapshots.set(chId, dataUrl);
      }

      assert.notEqual(
        snapshots.get("train"),
        snapshots.get("ocean"),
        "Train and Ocean channels must render distinct frames",
      );
      assert.notEqual(
        snapshots.get("ocean"),
        snapshots.get("astro"),
        "Ocean and Astro channels must render distinct frames",
      );
      assert.notEqual(
        snapshots.get("train"),
        snapshots.get("astro"),
        "Train and Astro channels must render distinct frames",
      );

      // Channel 04 (local tape) shows empty tape prompt instead of procedural canvas
      await page.locator('.tv-channel-btn[data-channel="local"]').click();
      await page.locator(".tv-tape-empty").waitFor({ state: "visible" });

      // Shell reduced motion toggle updates data-reduced-motion attribute
      const motionBtn = page.locator("#media-motion-toggle");
      await motionBtn.click();
      assert.equal(
        await page.locator("#media-shell").getAttribute("data-reduced-motion"),
        "true",
        "Motion toggle must set data-reduced-motion='true'",
      );
      assert.equal(await motionBtn.getAttribute("aria-pressed"), "true");

      assert.deepEqual(errors, [], `Unexpected errors in Retro TV test: ${errors.join("; ")}`);
    } finally {
      await context.close();
    }
  }

  // 2. OS/Browser prefers-reduced-motion: reduce -> TV starts static/paused
  {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    attachErrorListeners(page, errors);

    try {
      await page.goto(new URL("media.html", base).href, { waitUntil: "domcontentloaded" });
      assert.equal(
        await page.locator("#media-shell").getAttribute("data-reduced-motion"),
        "true",
        "prefers-reduced-motion: reduce must initialize shell with data-reduced-motion='true'",
      );
      await page.locator("#media-tab-tv").click();
      await page.locator(".tv-shell").waitFor({ state: "visible" });

      const osdFlags = await page.locator(".tv-osd-flags").textContent();
      assert.ok(
        osdFlags?.includes("STATIC"),
        `Expected OSD flags to include STATIC under reduced motion, got "${osdFlags}"`,
      );
      const playBtnText = await page
        .locator(".tv-transport-row button")
        .first()
        .textContent();
      assert.equal(
        playBtnText?.trim(),
        "Play",
        "Retro TV must default to paused (Play button) under prefers-reduced-motion: reduce",
      );

      assert.deepEqual(errors, [], `Unexpected errors in reduced-motion TV test: ${errors.join("; ")}`);
    } finally {
      await context.close();
    }
  }
}

async function testGalleryImportAlbumMapAndMuseum(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  attachErrorListeners(page, errors);

  try {
    await page.goto(new URL("media.html", base).href, { waitUntil: "domcontentloaded" });
    await page.locator("#media-tab-gallery").click();
    await page.locator("#mg-import-file").waitFor({ state: "visible" });

    // Synthetic PNG import with album, place, and featured flag
    const pngBuffer = makeSyntheticPng(24, 24);
    await page.locator("#mg-import-file").setInputFiles({
      name: "harbor-sunset.png",
      mimeType: "image/png",
      buffer: pngBuffer,
    });
    await page.locator("#mg-import-title").fill("Harbor Sunset");
    await page.locator("#mg-import-album").fill("Summer Trip");
    await page.locator("#mg-import-place").fill("Kyoto, Japan");
    await page.locator('label[for="mg-import-featured"]').click();
    assert.equal(
      await page.locator("#mg-import-featured").isChecked(),
      true,
      "Feature in Personal Museum checkbox should be checked after clicking its label",
    );
    await page.getByRole("button", { name: "Import Locally" }).click();

    // Verify photo card appears in Library and album filter works
    const card = page.locator(".mg-photo-grid .mg-card").filter({ hasText: "Harbor Sunset" });
    await card.waitFor({ state: "visible" });
    assert.ok(
      (await card.textContent())?.includes("Summer Trip"),
      "Photo card must display album name",
    );

    const albumSelect = page.locator("#mg-album-filter");
    await albumSelect.selectOption("Summer Trip");
    assert.equal(await page.locator(".mg-photo-grid .mg-card").count(), 1);
    await albumSelect.selectOption("");

    // Travel Map: place manual pin and verify pin + legend
    await page.locator("#mg-tab-map").click();
    await page.locator(".mg-map-stage").waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Place Pin on Map" }).click();

    const mapStage = page.locator(".mg-map-stage");
    const box = await mapStage.boundingBox();
    assert.ok(box && box.width > 50 && box.height > 50, "Map stage must have non-zero size");
    await page.mouse.click(box.x + box.width * 0.42, box.y + box.height * 0.38);

    const pin = page.locator(".mg-map-stage .mg-pin");
    await pin.waitFor({ state: "visible" });
    const legendText = await page.locator(".mg-map-legend").textContent();
    assert.ok(legendText?.includes("1 pinned"), `Expected legend to show 1 pinned, got "${legendText}"`);

    // Museum access: verify featured exhibit renders with title, album, place, and map coords
    await page.locator("#mg-tab-museum").click();
    const exhibit = page.locator(".mg-museum-grid .mg-exhibit").filter({ hasText: "Harbor Sunset" });
    await exhibit.waitFor({ state: "visible" });
    const placardText = await exhibit.locator(".mg-placard").textContent();
    assert.ok(placardText?.includes("Kyoto, Japan"), `Museum placard missing place: ${placardText}`);
    assert.ok(placardText?.includes("Summer Trip"), `Museum placard missing album: ${placardText}`);
    assert.ok(placardText?.includes("Map ("), `Museum placard missing map coords: ${placardText}`);
    await exhibit.getByRole("button", { name: "Unfeature" }).waitFor({ state: "visible" });

    assert.deepEqual(errors, [], `Unexpected errors in Gallery test: ${errors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testPhone390pxFit(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  attachErrorListeners(page, errors);

  async function assertNoHorizontalOverflow(label) {
    const dims = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(
      dims.scrollWidth <= dims.innerWidth,
      `390px phone overflow on ${label}: scrollWidth=${dims.scrollWidth} > innerWidth=${dims.innerWidth}`,
    );
  }

  try {
    // Standalone Media Center across all 3 tabs at 390px
    await page.goto(new URL("media.html", base).href, { waitUntil: "domcontentloaded" });
    await page.locator(".music-deck").waitFor({ state: "visible" });
    await assertNoHorizontalOverflow("media.html (Music)");

    await page.locator("#media-tab-tv").click();
    await page.locator(".tv-shell").waitFor({ state: "visible" });
    await assertNoHorizontalOverflow("media.html (Retro TV)");

    await page.locator("#media-tab-gallery").click();
    await page.locator("#mg-import-file").waitFor({ state: "visible" });
    await assertNoHorizontalOverflow("media.html (Gallery)");

    // Home page + Media Center launcher at 390px
    await page.goto(new URL("home.html", base).href, { waitUntil: "domcontentloaded" });
    await assertNoHorizontalOverflow("home.html (before launch)");
    await page.locator('[data-service-id="media"]').getByRole("button", { name: "Open Media Center" }).click();
    const win = page.locator('#desktop .app-window[data-service-id="media-center"]');
    await win.waitFor({ state: "visible" });
    const frame = await waitForEmbeddedFrame(page, win, "Media Center");
    await assertNoHorizontalOverflow("home.html (with Media Center window)");

    const innerOverflow = await frame.locator("html").evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    assert.ok(
      innerOverflow.scrollWidth <= innerOverflow.clientWidth,
      `390px embedded Media Center overflow: scrollWidth=${innerOverflow.scrollWidth} > clientWidth=${innerOverflow.clientWidth}`,
    );

    assert.deepEqual(errors, [], `Unexpected errors in 390px phone fit test: ${errors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();
  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch({ headless: true });
    const failures = [];
    const suites = [
      ["Home launcher + Music playback/seek/mute/pause/cleanup", testHomeLauncherAndMusicLifecycle],
      ["Retro TV distinct channels + reduced motion", testRetroTvChannelsAndReducedMotion],
      ["Gallery import/album/travel-map/museum", testGalleryImportAlbumMapAndMuseum],
      ["390px phone fit", testPhone390pxFit],
    ];
    try {
      for (const [label, fn] of suites) {
        try {
          await fn(browser, base);
          console.log(`Passed ${engine} ${label}`);
        } catch (err) {
          console.error(`FAILED ${engine} ${label}: ${err.message}`);
          failures.push(`${label}: ${err.message}`);
        }
      }
      if (failures.length > 0) {
        process.exitCode = 1;
      }
    } finally {
      await browser.close();
    }
  });
}

const isMain =
  process.argv[1] &&
  pathToFileURL(realpathSync(process.argv[1])).href ===
    pathToFileURL(realpathSync(fileURLToPath(import.meta.url))).href;
if (isMain) {
  await main();
}
