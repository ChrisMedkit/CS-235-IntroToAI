# AE Security Hardening, Integrity & Recovery

Milestone AE hardens both the Christopia client site and `christopia-server` against CSP bypasses, service worker cache poisoning, credential and token leakage, cross-account state collisions, untrusted vault/payload abuse, and partial-failure state corruption.

## Client Hardening

### Content Security Policy & Lifecycle (`*.html`, `tests/security-perf.test.js`)

- All **24 HTML pages** enforce `frame-src 'self'`, disallow `'unsafe-eval'` in `script-src` (including `math/plotter.html`), and disallow `http:` / `https:` schemes in `img-src`.
- `'wasm-unsafe-eval'` is restricted solely to `math/scanner.html` for Tesseract WebAssembly OCR.
- **19 pages** enforce `connect-src 'self'` (including `tools.html`). Loopback interactive pages (`assistant.html`, `media.html`, `arcade.html`, `social/online.html`) omit wildcard `https:` from `connect-src`, reserving `https:` `connect-src` for `home.html`.
- Deprecated `unload` listeners are eliminated across `apps/`, `core/`, and `shared/` in favor of `pagehide` / `pageshow` and `christopiaClose` lifecycle hooks.

### Service Worker Integrity & Offline Boundaries (`sw.js`, `core/offline/offline.js`)

- `sw.js` `precacheAll()` fetches with `redirect: "error"`, rejects redirected responses (`!res.redirected`) and non-`basic` response types, and verifies SHA-256 digests against `PRECACHE_HASHES` (`christopia-offline-da181a5bfdbe`, 222 assets). `servePrecached()` and `serveVendoredCdn()` likewise reject redirected or non-`basic` responses, and the `message` handler requires `event.source?.url` inside `SCOPE_URL`.
- `core/offline/offline.js` excludes `input[type="password"]`, `#journal-app`, and `[data-private-vault]` from `dirtyControls` state tracking and prunes detached DOM nodes on `pagehide` and via `pruneDisconnected()`.

### Auth, Origin Isolation & Input Scrubbing

- **Token & Header Hygiene (`shared/utilities/guards.js`)**: `validateToken` rejects CR, LF, whitespace-only values, and non-strings.
- **Online Client Auth Invalidation (`core/networking/online-client.js`)**: Drops tokens, aborts sibling requests, and invokes `onAuthInvalidated` on HTTP `401` and `account_suspended` responses for authenticated calls.
- **Password Input Clearing (`apps/social/online-ui.js`, `apps/arcade/draw-view.js`, `apps/assistant/assistant-ui.js`, `apps/home/services.js`)**: Clears password/token fields immediately on submit and on `pagehide` / `401`.
- **Home Drive Disconnect & Account Isolation (`apps/home/services.js`, `core/networking/drive-sync.js`)**: `disconnect()` resets `driveOptIn` and `drivePendingRetry` and aborts active sync signals so reconnecting never uploads implicitly without re-opt-in; `SYNC_AUTH_ERROR` disconnects without scheduling retry; `buildSyncServerKey(baseUrl, accountScope)` scopes sync metadata per server and account.
- **Experiment Sync Auth vs. Revocation (`apps/experiments/experiment-sync.js`, `apps/experiments/experiments.js`)**: Separates HTTP `401` (`status: "auth_expired"`, preserving local recovery drafts) from `403`/`404` (`status: "revoked"`, clearing shared drafts), updates `pendingExpectedRevision` / `hasConflict` cleanly on `resolve("local")`, and reuses `pendingMutationId` across identical `save()` retries.
- **Social Sharing Sanitization (`apps/social/online-sharing.js`)**: Restricts `sanitizeImageSrc` to raster `data:image/(png|jpeg|jpg|gif|webp);base64,...` URLs (returning `""` otherwise, rejecting `http:`, `https:`, `javascript:`, and `data:image/svg+xml`) and bumps `clearGen` on `clear()` or username change.

### Crypto, Payload Bounds & Storage/DOM Recovery

- **Encrypted Journal Vaults (`shared/contracts/journal-vault.js`, `apps/social/journal.js`, `core/networking/online-client.js`)**: `isValidVault` rejects whitespace/invalid base64, short `salt` (`< 16 B` or `> 64 B`), non-12-byte `iv`, short `data` (`< 16 B`), and `iterations > MAX_PBKDF2_ITERATIONS` (`5_000_000`); `downloadVault` enforces `MIN_REMOTE_PBKDF2_ITERATIONS = 100_000` and `MAX_VAULT_BYTES = 5 MiB`. Decryption checks `"christopia"` sentinel validity and normalizes pages/cycles/blocks.
- **Tree & Sync Payload Bounds (`apps/social/social-lib.js`, `core/networking/drive-sync.js`)**: `buildPageTree` traverses iteratively with a `visited` `Set` to survive cyclic `parentId` graphs; `drive-sync` rejects depth `> 32` (`MAX_RECORD_DEPTH`), `> 10_000` nodes (`MAX_RECORD_NODES`), and `FORBIDDEN_TYPES` (`journal`, `forum`, `events`, `friends`, `guestbook`, `online`), and refreshes Phase 2 `localById` via `affectedItems` (`recordAppliedItems`) after sibling collision renames.
- **Storage & IndexedDB Resilience (`core/storage/drive-store.js`, `apps/media/library.js`, `apps/arcade/saves.js`, `core/storage/storage.js`)**: `drive-store.js` (`list()`, `getSyncMeta()`) and `media/library.js` (`listPhotos()`) skip single corrupted rows without failing whole reads; `media/library.js` coalesces concurrent `openMediaDb` calls, retries `InvalidStateError`, and maps quota errors to `STORAGE_QUOTA`; `arcade/saves.js` blocks wiping corrupt/future saves on `clear()` unless `{ force: true }`, rejects `FORBIDDEN_KEYS` (`__proto__`), and avoids fast-forwarding `knownRevisions` on conflicts; `storage.js` throws `TypeError` on `undefined` or non-JSON-serializable values.
- **Shell & Frame Boundaries (`core/shell/session.js`, `core/security/frame-access.js`, `apps/desktop/desktop.js`, `apps/desktop/files.js`, `apps/desktop/controls.js`)**: `parseSessionSnapshot` caps restored windows at 32; `installSession` survives a throwing `shell.open()`; `waitForFrameLoad` rejects on `error` and detached windows; desktop/shell controllers prune detached window listeners and reject `Array` / non-plain `positions` JSON.

## Server Hardening (`christopia-server/src/*.mjs`)

- **Auth & Credentials (`online.mjs`)**: `verifySecret` enforces strict `scrypt$<32-hex>$<128-hex>` formatting and performs constant-work scrypt on unknown accounts; `online.mjs` isolates `__unknown__` auth rate-limit buckets against eviction, validates control chars/newlines, enforces suspended checks on `invite`/`accept`/`recover`, caps `MAX_REPORTS_PER_REPORTER = 50`, guards `0`-byte stale lock reclamation, and avoids double rate-limit charges on `withOnlineDb` reload retry.
- **HTTP & JSON Bounds (`http.mjs`)**: Enforces streaming request byte caps (`413` on oversized chunked payloads), digit-only `Content-Length`, `415` on non-JSON request bodies, fast `404` on unknown `/online/*` routes prior to parsing/locking, iterative JSON structural limits (`MAX_JSON_DEPTH = 32`, `MAX_JSON_KEYS = 10_000`, `MAX_JSON_NODES = 20_000`, `hasForbiddenPrototypeKey`), and Home bearer auth rate limiting (`MAX_AUTH_RATE_BUCKETS = 4096`).
- **Config, Storage, Sync & AI (`config.mjs`, `store.mjs`, `experiments.mjs`, `social.mjs`, `ai.mjs`, `backup.mjs`, `server.mjs`)**: `config.mjs` rejects symlinked `CHRISTOPIA_DATA_DIR` paths via `realpathSync` and requires `MIN_TOKEN_LENGTH = 16` non-whitespace tokens; `store.mjs` enforces lock ownership (`lock_lost`) and rejects `.`/`..`/control chars; `experiments.mjs` and `social.mjs` enforce per-owner/global limits, raster-only `validateImage`, and cascade reply removal; `ai.mjs` bounds wall-clock duration and `maxResponseBytes`; `backup.mjs` verifies regular files, `64 MiB` max size, depth, and prototype safety; `server.mjs` resolves `isMain` across relative paths.

## Adversarial Tests & Verification

- Client adversarial/recovery suite: [`tests/ae-security-recovery.test.js`](../tests/ae-security-recovery.test.js)
- Tightened client CSP & lifecycle checks: [`tests/security-perf.test.js`](../tests/security-perf.test.js)
- Server AE security suite: `christopia-server/test/ae-security.test.mjs`
- Verified checks:
  - `npm run build:check`: 65 bundles (`5447.1 KiB -> 3948.6 KiB`, `-27.5%`), budgets in [`tests/performance-budget.test.js`](../tests/performance-budget.test.js) passing
  - `npm run arch:check`: [`docs/dependency-graph.md`](dependency-graph.md) (`24 HTML, 143 site modules, 12 server modules, 0 cycles, 0 layer violations`)
  - `npm run manifest:check`: `sw.js` manifest `christopia-offline-da181a5bfdbe` (`222 assets`)
  - Client `npm test`: 516 tests passing (0 failing, 0 skipped)
  - Server `cd christopia-server && npm test`: 56 tests passing (0 failing, 0 skipped)
  - Chromium browser suites: 32/32 passing (`cross-device.browser.mjs` skipped due to unavailable local WebKit runner)
  - Packaging & reproducible release: `package-site.mjs` + `--verify` and two `release.mjs` zip archives byte-identical via `cmp`
