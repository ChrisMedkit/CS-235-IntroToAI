# Christopia 2.1 • Roadmap audit

Baseline `5578b57` includes the merged Universe release. The original roadmap still described several merged tickets as pending. The checklist records evidence by requirement. Open items below identify gaps in verification or functionality.

## Reproducing the audit

Run `npm test` from this project and from the sibling `christopia-server` directory. The baseline passed 343 website tests and 29 server tests. Use the [browser setup](release-a.md) to run each named browser script from `tests/` with Node. Integration tests use temporary loopback servers, synthetic records and isolated accounts. No live data or deployed service is needed.

| Scope | Evidence | What to check |
| --- | --- | --- |
| A0–A2 | [Baseline](../tests/baseline/README.md), [desktop demonstration](../tests/astra/README.md), desktop.browser.mjs | Standalone fallback, separate matrix frames, plot and state after closing a sibling |
| A3–A4 | desktop.browser.mjs, release.browser.mjs, benchmark.browser.mjs | Window bounds, taskbar, keyboard focus, touch, Show Desktop, Settings, Task Manager, dirty close warning and cleanup |
| A5 | records.test.js, release.browser.mjs, js/files.js | Typed conversions, origin and instance checks, Copy, Paste, Open With and two-column plotting |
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

## Limits and follow-up

- Firefox exited before running the desktop journey with “Could not find profile folder.” Retrying with temporary directories under both the home folder and /private/tmp produced the same error. A11 stays open. Touch checks use browser emulation.
- The AI route has a deterministic test transport. Live local inference and platform-specific voice support still require a configured machine. Keep E's first item open until verified. The collaboration walkthrough checks downloaded LaTeX source, without compiling it.
- Online tests use isolated browser profiles on one computer. Server sync requires the optional loopback service. Local Drive files, online account data and private media have separate storage. The server backup test covers the Home server store only.
- No human walkthrough of the entire desktop demonstration in a single session was recorded in this pass. Automated checks exercise its component workflows.

## Recovery

Revert the audit changes together with their matching service worker manifest. Close old tabs and reload after the prior worker activates. Keep existing browser storage and private server data intact.
