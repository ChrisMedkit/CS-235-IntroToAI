# Release H • Universe navigation

The baseline for [PR #14](https://github.com/ChrisMedkit/CS-235-IntroToAI/pull/14) is `84d774a`. All 330 website tests and the Chromium desktop, touch and fallback checks passed before integration. A Chromium smoke run at 1440 × 900 on an Apple M2 Pro measured 176 ms to a usable warm desktop and 52 ms for the 95th percentile of five window switches. These short runs are sensitive to machine load.

## Destinations and progress

Tools opens on the desktop. Universe uses the same live tool catalog as Start. Mathematics, Computer Science and Social are the planets. Their satellites link to individual tools. Adding a tool to an existing department in `js/tools.js` adds it to Universe. The service bays on Home remain separate.

Use the directory to open tools directly. A normal activation uses the desktop window manager. A modified click keeps the browser's usual behavior for opening links. Standalone tool URLs and the desktop folder links still work without the 3D renderer.

Achievements are optional. When enabled, the browser stores tool IDs and discoveries under `christopia:universe-discoveries`. Disabling achievements clears that progress. If storage is blocked, progress may last only for the current visit. This record contains no document contents or account credentials.

## Verification and rollback

Run `npm test` from the website directory. With Playwright and the browser installed, run `node tests/universe.browser.mjs` for the list and desktop checks, `node tests/universe-3d.browser.mjs` for the 3D checks and `node tests/benchmark.browser.mjs --smoke` for the desktop benchmark.

To roll back, revert the Release H changes together with the corresponding service worker manifest and reload after closing older tabs. Existing documents and desktop sessions use their original storage. No data migration is needed.
