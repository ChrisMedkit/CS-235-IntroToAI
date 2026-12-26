# Release H • Universe navigation

The baseline for [PR #14](https://github.com/ChrisMedkit/CS-235-IntroToAI/pull/14) is `84d774a`. All 330 website tests and the Chromium desktop, touch and fallback checks passed before integration. A Chromium smoke run at 1440 × 900 on an Apple M2 Pro measured 176 ms to a usable warm desktop and 52 ms for the 95th percentile of five window switches. These short runs are sensitive to machine load.

## Destinations and progress

Tools opens on the desktop. Universe uses the same live tool catalog as Start. Mathematics, Computer Science and Social are the planets. Their satellites link to individual tools. Adding a tool to an existing department in `shared/contracts/tools.js` adds it to Universe. The service bays on Home remain separate.

Use the directory to open tools directly. A normal activation uses the desktop window manager. A modified click keeps the browser's usual behavior for opening links. Standalone tool URLs and the desktop folder links still work without the 3D renderer.

Achievements are optional. When enabled, the browser stores tool IDs and discoveries under `christopia:universe-discoveries`. Disabling achievements clears that progress. If storage is blocked, progress may last only for the current visit. This record contains no document contents or account credentials.

## Verification and rollback

Run `npm test` from the website directory. With Playwright and the browser installed, run `node tests/universe.browser.mjs` for the list and desktop checks, `node tests/universe-3d.browser.mjs` for the 3D checks and `node tests/benchmark.browser.mjs --smoke` for the desktop benchmark.

To roll back, revert the Release H changes together with the corresponding service worker manifest and reload after closing older tabs. Existing documents and desktop sessions use their original storage. No data migration is needed.

## December 18 results

Select **Universe** on Tools and choose a planet to reveal its satellites. Drag the sky to rotate, use the zoom controls, or select **Overview** to reset. The directory provides a stationary alternative to moving targets. Escape returns to the desktop. Data saver, low memory and narrow screens favor the list. You can try 3D explicitly. When WebGL is unavailable, the list remains usable.

- All 343 website tests and all 47 release checks passed. The offline manifest includes 239 assets.
- Chromium and WebKit passed all eight navigation checks each. The browser tests confirmed that an unsaved matrix and its original iframe survived switching views and launching a second tool.
- Chromium passed four additional WebGL checks using software rendering. I also inspected the rendered overview and Mathematics view and exercised touch selection, reset and the list at 390 × 844. On small screens the controls can overlap a background planet during close-up views. The directory remains available. Physical phones and hardware GPU performance were not measured.
- The final Chromium smoke run measured a 55 ms warm launch and 50 ms p95 switching over five switches. No workers, intervals or timers remained after three cleanup cycles. The sample is too small to infer a speed improvement.
