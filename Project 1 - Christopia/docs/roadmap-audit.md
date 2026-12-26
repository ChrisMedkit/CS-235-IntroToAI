# Christopia 2.1 • Roadmap audit

Baseline `5578b57` includes the merged Universe release. The original roadmap still described several merged tickets as pending. The checklist records evidence by requirement. Open items below identify gaps in verification or functionality.

## Reproducing the audit

Run `npm test` from this project and from the sibling `christopia-server` directory. The baseline passed 343 website tests and 29 server tests. Use the [browser setup](release-a.md) to run each named browser script from `tests/` with Node. Integration tests use temporary loopback servers, synthetic records and isolated accounts. No live data or deployed service is needed.

| Scope | Evidence | What to check |
| --- | --- | --- |
| A0–A2 | [Baseline](../tests/baseline/README.md), [desktop demonstration](../tests/astra/README.md), desktop.browser.mjs | Standalone fallback, separate matrix frames, plot and state after closing a sibling |
| A3–A4 | desktop.browser.mjs, release.browser.mjs, benchmark.browser.mjs | Window bounds, taskbar, keyboard focus, touch, Show Desktop, Settings, Task Manager, dirty close warning and cleanup |
| A5 | records.test.js, release.browser.mjs, apps/desktop/files.js | Typed conversions, origin and instance checks, Copy, Paste, Open With and two-column plotting |
| A6 | release.browser.mjs, tools.test.js | Fifteen standalone and embedded launches, app-specific state, pause, resume and close |
| A7 | journal-recovery.test.js, social-pages.test.js, storage.test.js, release.browser.mjs | Conflict recovery, locked restore, synthetic private content checks |
| A8–A9 | drive-store.test.js, drive-ui.test.js, release.browser.mjs | Revision conflicts, failed writes, imports, trash, layout reset and saved documents |
| A10–A11 | scripts/generate-offline-manifest.mjs --check, release.browser.mjs, [release guide](release-a.md) | Cached reload, accessibility and browser coverage |
| B | labs-math.test.js, labs-cs.test.js, labs-playback.test.js, labs.browser.mjs | Eleven math and eleven CS simulations, reference outputs, seeded replay, worker cancellation, Drive save and reopen |
| C | services.test.js, drive-sync.test.js, drive-sync.browser.mjs, server.test.mjs | Six Home bays, read-only Smart Home, server jobs and metrics, guest denial, reconnect, duplicate prevention and clean restore of the server store |
| D | online.browser.mjs, online-ui.browser.mjs, online-sharing.test.js, online.test.mjs, social.test.mjs | Friend and third-account isolation, selected migration, invitation controls, recovery, moderation, sharing and encrypted vault transfer |
| E | assistant-core.test.js, assistant-graphs.test.js, assistant-actions.test.js, experiment-ai.test.js | Selected excerpts, graph copies, confirmations, denial and unsupported citations |
| F | arcade*.test.js, media*.test.js, arcade.browser.mjs, arcade-online.browser.mjs, media-center.browser.mjs, media-privacy.browser.mjs | Nine cabinets, old saves, reconnect, audio, motion, playback cleanup, album metadata and revocation |
| G | [Collaboration](release-g.md), experiments.browser.mjs, experiments-ui.browser.mjs, experiments-phone.browser.mjs | Two-way edits, roles, pending drafts, history, conflict resolution, revoke and report download |
| H | [Universe](release-h.md), universe.browser.mjs, universe-3d.browser.mjs | Shared catalog, orbital controls, secrets, opt-in achievements, low graphics fallback and frame preservation |

## Limits at the Phase I checkpoint

See the [K and L follow-up](release-kl.md) for subsequent Firefox, calendar, live model and offline walkthrough results.

- Firefox exited before running the desktop journey with “Could not find profile folder.” Retrying with temporary directories under both the home folder and /private/tmp produced the same error. A11 stays open. Touch checks use browser emulation.
- The AI route has a deterministic test transport. Live local inference and platform-specific voice support still require a configured machine. Keep E's first item open until verified. The collaboration walkthrough checks downloaded LaTeX source, without compiling it.
- Online tests use isolated browser profiles on one computer. Server sync requires the optional loopback service. Local Drive files, online account data and private media have separate storage. The server backup test covers the Home server store only.
- No human walkthrough of the entire desktop demonstration in a single session was recorded in this pass. Automated checks exercise its component workflows.

## Recovery

Revert the audit changes together with their matching service worker manifest. Close old tabs and reload after the prior worker activates. Keep existing browser storage and private server data intact.

## Phase I verification

The first visit previously depended on external libraries before the service worker could intercept requests. All 24 pages now reference bundled styles, fonts and scripts directly. A cold Chromium visit with external requests blocked and service workers disabled loaded the controls and math libraries. OCR still needs network access for the worker, WebAssembly and language data.

- `vendor.test.js` checks local paths and font references. `session.test.js` covers migration, invalid snapshots, locked Journal restore, reset, stale tabs and failed Drive loads.
- `offline-upgrade.browser.mjs` serves a temporary subpath, updates the cache with a draft open, checks both dismissal and acceptance, saves offline and verifies the file after reconnecting.
- `catalog-mobile.browser.mjs` exercises all 15 tools at 390 × 844 with keyboard focus, touch, restore, reopen and concurrent instances where supported.
- D supports sharing individual events. A shared calendar workflow and isolation on separate physical devices remain unverified.

### Desktop benchmark

On an Apple M2 Pro with Chromium 160.0.8195.19 at 1440 × 900, three warm visits reached a usable desktop in a median of 73 ms. The median DOMContentLoaded time was 44.2 ms, compared with 9.7 ms in the [A0 baseline](../tests/baseline/README.md). A0 measured a smaller desktop and did not time usability separately.

Over 50 switches, the median was 49.91 ms and the 95th percentile was 50.88 ms. With ten windows, the 95th percentile frame interval was 16.7 ms over 60 frames. After 30 open and close cycles, all 15 observed workers had terminated and no tracked intervals or timeouts remained.

### Results

The audit passed 355 website tests and 29 server tests. Chromium passed all 47 release checks and the narrow catalog and offline upgrade journeys. Chromium and WebKit passed the desktop, touch and fallback checks.

The Assistant browser test exposed an early frame load that could consume the graph copy handler before the graph was ready. The fix sets the destination before inserting the frame and ignores the blank document. The corrected test verifies the copy uses the selected heuristic, the source stays unchanged and revoked documents are excluded. Session restore now preserves future patch versions such as `1.0.1` through a save.
