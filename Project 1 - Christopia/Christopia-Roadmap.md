# Christopia 2.0 • Delivery plan

**Start with the Astra desktop challenge.** Its release combines milestones 1–3. Keep the CD-ROM splash, Windows 98 styling, stickers, personal desk, existing links and static deployment. The final demonstration connects two friends, a shared mathematical experiment and an optional home server.

Planning baseline is CS-235 Project 1, main at c43236b in the local Git backup. Before implementation, compare with the active repository and reconcile newer work. Keep the class submission recoverable. Use a separate development branch and synthetic test data. Do not publish personal records or change production while testing.

## Release A • The first Astra challenge

Work in the order below. Each checkbox represents a separately testable change. Prove the desktop with two tools before migrating the rest.

### 1 • A working desktop

- [x] **A0. Record the baseline.** Run npm test in a working checkout. Record failures, take desktop and phone screenshots, and inventory standalone URLs, assets, remote dependencies, storage keys and journal lock behavior. Create regression fixtures for existing folder positions, forum posts, events and a locked test journal. Record device, browser, viewport and timing for the benchmark.
- [x] **A1. Define the application contract.** Extend shared/contracts/tools.js as the single catalog for Start, Home, folders and launches. Keep planned services separate. Specify app ID, instance ID, URL, icon, supported file types, size bounds, instance policy and launch, suspend, resume, save and close behavior. Test duplicate IDs and missing assets. Preserve ordinary links when the shell is unavailable.
- [x] **A2. Build the smallest complete workflow.** Launch Matrix Lab and Function Plotter from Tools. Start with same-origin embedded standalone pages to isolate existing IDs and styles. Add a compact embedded view, retain direct navigation and provide a way to open a standalone tab. Run two independent matrices alongside a plot. Close one matrix without resetting the others.
- [x] **A3. Complete window management.** Extend apps/desktop/desktop.js. Implement focus order, drag, resize, snap, minimize, maximize, restore, close, taskbar buttons, Start, tray and show desktop. Restore focus to the launcher. Keep title bars reachable after resizing. Offer keyboard window controls and a stacked phone layout without drag requirements. Test focus crossing embedded pages.
- [x] **A4. Finish desktop controls.** Add shortcuts, wallpaper, themes, high contrast, reduced motion, optional startup and shutdown sequences, notifications and settings. Build a catalog for enabling bundled apps and a Task Manager showing running instances, elapsed time and measurable activity. Label unavailable metrics honestly. Warn about unsaved work before ending an app.

**Milestone 1 passes** when someone can launch three windows, edit both matrices independently, switch by keyboard, snap, minimize, restore and close them on desktop, then complete the same work by touch on a phone. No lost input, trapped focus or unreachable controls.

### 2 • All existing tools working together

- [x] **A5. Add typed data exchange.** Define versioned records for matrices, functions, tables, notes, images and experiment settings. Add Copy, Paste and Open With. Validate origin, sending instance, schema and size. Show compatible destinations and explain rejected inputs. Demonstrate plotting a two-column matrix as points. Provide a menu equivalent for drag and drop.
- [x] **A6. Migrate by group.** For each row, test direct URL, shell launch, minimize and resume, close and reopen, keyboard and narrow layout. Verify simultaneous instances where supported. Clean up workers, timers, media and listeners on close.

| Group | Required checks |
| --- | --- |
| Math | Plotter redraws after resize. Matrix Lab preserves edits. LaTeX Scratchpad renders. Notes Scanner handles import and denied camera access. |
| CS | Sorting can pause and resume. Data Structures preserves operations. Graphs retains walls and weights. Big-O redraws. Regex cancels long jobs. |
| Social | Forum posts persist. Events retain dates and duration. Friends and guestbook retain entries. Private Journal locks without losing drafts. |

- [x] **A7. Protect shared state.** Give independent documents separate IDs. Detect conflicting edits to shared records. Keep the journal single-instance and locked on restore. Never put decrypted entries in session snapshots, previews, clipboard history, notifications or search. Test with synthetic private text.

**Milestone 2 passes** when all 13 live catalog entries pass the launch matrix, original bookmarks still work, and a matrix reaches the plotter without retyping or overwriting another document.

### 3 • Files, sessions and offline use

- [x] **A8. Build local Drive.** Add a versioned browser database for files, folders, metadata and revisions. Implement New, Open, Save As, rename, move, import, export, search, Recycle Bin and restore. Cover duplicate names, invalid imports, storage limits and interrupted writes. Preserve originals until migration has been verified.
- [x] **A9. Restore sessions.** Import existing christopia:desktop positions. Store layout, theme, active instance and document references separately from private content. Restore valid windows within the current viewport. Offer a layout reset that leaves documents untouched. Test old, damaged and future-version snapshots.
- [x] **A10. Support offline operation.** Cache versioned static assets under the project subpath after first load. Bundle required dependencies where permitted. Make network-only actions explicit. Test an offline reload, a saved edit, reconnect and an upgrade with an open draft.
- [x] **A11. Verify and package.** Run existing and new unit tests, integration tests for app messages and persistence, and end-to-end journeys in Chromium, Firefox and WebKit. Check phone touch, keyboard-only use, zoom and reduced motion. Document how to add an app, supported file formats, migration recovery and rollback.

**Release A demonstration** — Open two matrices, send points to Plotter, save both documents, change theme, close the browser, reopen offline, restore the session and recover a deleted file. Open the original standalone URLs. Verify the journal stays locked. Repeat after clearing the layout.

**Proposed Astra benchmark** — Record actual results against A0 on the same hardware. Target a usable desktop within 2 seconds on a warm local load, window switching within 100 ms at the 95th percentile over 50 switches, and no remaining app workers or timers after 30 open/close cycles. Record animation frame times with ten windows, device details, failures, retries and unresolved issues. Require all critical journeys to pass and zero data-loss regressions. Never count a skipped test as passed.

**Parallel work during implementation** — After A1, one agent owns the shell, one owns app adapters and one owns regression tests. The lead owns shared interfaces, integration and release decisions. Merge the two-app demonstration first. Run an independent review of persistence and journal privacy before release.

## Releases B–H • Expand from the desktop

Each release inherits the desktop regression suite. Ship useful local features even when the server is disconnected. The numbers below preserve the original milestone order.

### B • 4. Mathematics and CS laboratories

- [x] Build shared playback, pause, step, rewind, speed controls, seeded examples and saved experiments. Move expensive computation off the interface thread and support cancellation.
- [x] Start with 3D graphing and animated linear transformations. Follow with calculus, differential equations, Fourier audio, complex mappings, fractals and L-systems, proofs, statistics and chaotic systems.
- [x] Add finite automata, pushdown machines and Turing machines, then compiler stages, CPU and OS simulations, SQL, Git, neural networks, algorithm debugging and editable data structures.
- [x] Verify every lab against known examples, numerical tolerances or expected execution traces. Replay a saved transformation from Matrix Lab in 3D and reproduce the same result after rewind. Check that each simulation can stop promptly.

### C • 5. Home server and service panel

- [x] Preserve the existing Home Server and Smart Home reservations. Use the four empty bays for Drive, Online, AI and Media. Put compute jobs under Home Server. Keep Smart Home read-only until devices and permissions are defined.
- [x] Add service health, historical metrics, authenticated storage, job status and backups. Keep administration separate from the public site. Use the existing asynchronous storage boundary for opt-in sync.
- [x] Prove a backup restores into a clean environment. Disconnect the server during a save, reconnect and reconcile edits without duplicates. Verify guest access cannot expose private files or operational details.

### D • 6. Christopia Online

- [x] Introduce accounts, recovery, profiles, friends, privacy controls, blocking, reporting and moderation before opening invitations. Migrate local content only with explicit selection.
- [x] Connect forum, replies, guestbooks, presence, away messages, instant messaging, invitations, shared calendars, albums, profile decorations, badges and a shared drawing board. Keep journals local by default. Make encrypted journal sync a separate opt-in feature.
- [ ] Test with two friends and a third excluded account. Verify invitations, reconnect, blocking, revocation and private journal isolation across devices.

### E • 7. Personal AI assistant

- [x] Connect a local model through the AI service. Add an original optional mascot, voice controls, algorithm tutoring, mathematical explanations and cited search over selected documents.
- [x] Expose a small set of app actions with previews and confirmation for changes or sharing. Keep journals excluded. Provide normal controls when inference is offline.
- [x] Compare Dijkstra and A* using recorded runs, open a copy with a different heuristic and verify the original is unchanged. Test unsupported claims and denied document access.

### F • 8. Arcade and Media Center

- [x] Start with an orbital sandbox and a music player. Add an original pixel RPG, drawing game, dungeon crawler, artificial life, math puzzles, programming challenges, arcade cabinets, hidden games, saves, achievements and leaderboards.
- [x] Add player skins, spectrum visualization, radio, virtual CDs, retro TV, VHS effects, photo albums, travel map and personal museum. Use approved media and strip private location metadata by default.
- [x] Check saved-game compatibility, multiplayer reconnect, audio controls, reduced motion and playback cleanup. Verify private media remains inaccessible after sharing is revoked.

### G • 9. Real-time collaboration

- [x] Introduce shared experiment IDs, viewer and editor roles, presence, revision history, conflict handling and offline reconciliation. Start with matrices and 3D scenes, then extend to notes and simulation settings.
- [x] Run the flagship demonstration with two accounts. Transform a 3D object, save to Drive, send through Messenger, edit together, request an AI explanation and export a LaTeX report. Disconnect one editor, reconnect and verify both converge. Revoke access and verify further edits stop.

### H • 10. Optional Universe navigation

- [x] Generate destinations from the same catalog as Start. Map departments to planets and experiments to satellites. Add orbit controls, transitions, secrets and optional achievements.
- [x] Maintain direct links, keyboard navigation, reduced motion and a lightweight desktop fallback. Test low graphics capability, phone controls and switching views without losing open work.

## Tracking and sequencing

Start with A0–A2 as the first implementation ticket. Finish A3–A11 before treating the desktop as released. B and C can proceed independently after A. D and E depend on C. Local arcade and media work can begin after A, with shared features following D. G integrates B–F. H can use the stable catalog after A and ships last.

For each ticket record the baseline commit, changed behavior, automated and manual results, performance measurements where relevant, known limitations and rollback procedure. Mark a milestone complete only after its demonstration succeeds. No implementation or benchmark result is implied by this plan.

### A0–A2 • December 16, 2026

The first ticket is implemented and verified on `christopia/astra-desktop` at `69f9715`. The three PRs below are now part of the merged baseline.

1. [A0 · Baseline and synthetic fixtures](https://github.com/ChrisMedkit/CS-235-IntroToAI/pull/1) starts from `935581f`. See the [baseline measurements](tests/baseline/README.md).
2. [A1 · App catalog](https://github.com/ChrisMedkit/CS-235-IntroToAI/pull/2) starts from `f1405f1`.
3. [A2 · Two Matrix Labs and a live plot](https://github.com/ChrisMedkit/CS-235-IntroToAI/pull/3) starts from `7e75bbb`. See the [checks, screenshots, limitations and rollback steps](tests/astra/README.md).

All 64 Node tests passed. Chromium and WebKit passed the desktop and emulated touch journeys. Firefox failed to start and remains unverified. Milestone 1 and Release A were open at that checkpoint.

### G • December 18, 2026

[PR #13](https://github.com/ChrisMedkit/CS-235-IntroToAI/pull/13) starts from `519cbcb`. Online now includes shared experiments with two-second polling, explicit conflict resolution and revision history. See [the demonstration and rollback guide](docs/release-g.md).

Chromium automation verified two friends transforming a cube, saving a Drive copy, sending an experiment through Messenger, editing in both directions, reconnecting, requesting an explanation, downloading LaTeX and revoking access. A third account was denied in the permissions test. The AI endpoint used a deterministic test response. Live model quality and a manual two-person session remain unverified. Offline edits survive a network interruption only while the page stays open.

### H • December 18, 2026

[PR #14](https://github.com/ChrisMedkit/CS-235-IntroToAI/pull/14) adds optional Universe navigation to Tools from baseline `84d774a`. All 343 website tests and 47 desktop release checks passed. Chromium and WebKit verified switching views without losing unsaved work, keyboard access, standalone links, reduced motion and phone layout. Chromium also verified the rendered solar system, satellite launch, optional discoveries, teardown and WebGL fallback. See the [verification notes and rollback guide](docs/release-h.md).

### I • December 18, 2026

The [roadmap audit](docs/roadmap-audit.md) maps the merged baseline at `5578b57` to its tests. All 24 pages now load bundled styles and scripts on first visit. Session and offline upgrade checks cover recovery of saved work.

The remaining checks are Firefox for A11, shared calendar coverage and physical device isolation for D, and a configured local model for E. The full Release A demonstration still needs a continuous walkthrough.

### J • December 18, 2026

The visual pass starts from Phase I at `31c7d30`. Home keeps its existing gallery and now has 15 original SVG illustrations. The desktop, service windows, Labs, Arcade and Media Center have updated spacing, keyboard focus and touch controls. At widths up to 520 px the Universe toolbar sits below the 3D viewport.

Run `node tests/polish.browser.mjs` using the [Playwright setup](docs/release-a.md). Chromium passed 16 checks at 320 and 390 px, including visible focus, page overflow, selected control sizes and planet clearance. The first pass caught a 32 px Arcade name field. It now measures at least 36 px. The 15-tool mobile catalog test and all four WebGL checks also passed. WebKit passed the desktop, Universe navigation and Experiments phone checks. These are emulated phone sizes.

To roll back, revert Phase J including the matching generated service worker. Existing sessions and documents need no migration.

### K • Browser compatibility and shared calendar

The [K and L guide](docs/release-kl.md) covers the merged Release J tree at `ec9ec19`, installation, checks and rollback. Online now has a monthly calendar with a keyboard-accessible agenda, invitations and recipient attendance. Tests cover four time zones, revocation, reconnect and a third excluded account. The full Release A walkthrough passed in a persistent Chromium profile, including an offline restart.

The desktop and Universe checks passed in Firefox 162 with an isolated macOS profile. Firefox uses the monospace fallback for the digital counter because it rejects a table in the bundled font. Journal transfer was verified across Chromium and WebKit profiles on the same computer. A physical second device remains unverified.

### L • Local tutor and voice

Guided practice covers six topics, checks answers locally and offers progressive hints. The live Assistant test used Ollama with `qwen2.5:1.5b` for general tutoring and a selected Drive note. Source-backed answers now use verified quotations. Practice explanations without Drive sources include a separate built-in solution. Browser tests simulated local and remote speech capabilities. Actual recording and playback with device hardware remain unverified.

### M • Planet expeditions

Open Tools → Universe → Explore Surface from either List or 3D. The three walkable maps connect to all 15 desktop tools. Each has a hidden location. Motion settings apply to landings and ambient animation. Discovery tracking remains optional.

### N • Release and recovery

The [M and N guide](docs/release-mn.md) covers startup measurements, verification, static packaging and private server recovery. The public package includes vendor notices. The server now backs up Home and Online together, and each site path maintains its own offline cache.

### O • Deployment and privacy verification

On December 19, 2026, all 245 live runtime files including the worker matched the merged M/N baseline at `f542898`. Synthetic profiles verified live editing, offline reconnect, report export, friendship revocation and encrypted Journal transfer between Chromium and WebKit. WebKit started and stopped a local speech voice. Device audio, microphone transcription, a physical second machine and a human pair session remain unverified. The experiment server address now follows the active connection even while the address field is being edited.

### P • Christopia 2.0.0

The [installation and recovery guide](docs/release-op.md) covers offline English scanning, opt-in experiment recovery, server setup, the two-person rehearsal and rollback. The release workflow targets the verified merge commit. Local recovery stores unsent edits on the device and requires an explicit restore before publication.

## Christopia 3.0

### Q • Personal desktop

Choose a palette and wallpaper in Desktop Preferences. Add an optional clock, calendar or silent focus timer from Widgets on Tools. New profiles keep the original desktop with widgets off.

### R • Local Drive

Pin folders to Quick Access, search by path and content, narrow results by type or folder, and preview files before opening them. See the [desktop and Drive guide](docs/release-qr.md) for storage details and verification.

### S • Startup and offline updates

Measure all 24 pages in five conditions. Check startup resource budgets in CI, load Universe on demand and suspend background work when hidden. Reuse matching files during offline updates. The [S and T guide](docs/release-st.md) includes measurements and reproduction steps.

### T • Account access and recovery

Sign out of all Online sessions, validate Drive bundles before importing and check backup integrity without touching the active database. See the [server guide](../christopia-server/README.md) for CLI commands.

### U • Virtual desktops and corner snapping

Organize tools across four desktops, move open windows between them and snap windows to halves or quarters. Restore the layout on the next visit.

### V • Adaptive study plans

Build a seven-day plan from guided practice, review difficult problems sooner and optionally remember progress or request coaching. See the [workspaces and study plans guide](docs/release-uv.md).

### W • Named workspace layouts

Save and reapply named arrangements across four desktops. Reuse open windows, launch missing tools and preserve unrelated work.

### X • Study progress and review history

See distinct problems solved per topic, revisit due questions and practice from a local history of answers and hints. See the [layouts and history guide](docs/release-wx.md) for storage and verification.

### Y • Desktop command palette

Find tools, windows across desktops, Drive and desktop controls with **Commands** or **Alt + Shift + F**. Search uses catalog labels and window numbers without inspecting documents.

### Z • Christopia 3.0.0 release preparation

Build and verify a public site ZIP and SHA-256 checksum. See the [release guide](docs/release-yz.md) for checks, distribution and rollback. Publication remains a separate decision.
