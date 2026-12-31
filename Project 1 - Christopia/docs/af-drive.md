# AF Drive Version History, Verified Backups, and Storage Recovery

Milestone AF extends Christopia's Local Drive dialog with revision diffing and safe rollback, SHA-256 verified portable bundles with live dry-run import previews, and a Storage Health & Recovery inspector — without increasing startup load on any page.

## Version History Diff & Atomic Restore

- **Structured and line-level diffs (`apps/drive/drive-diff.js`)**: `diffRevisions(olderEntry, newerEntry, { folderLabels })` compares consecutive revisions (or any older snapshot against the current item) across metadata (`name`, parent folder, `trashed` state) and typed record payloads (`note`, `matrix`, `function`, `table`, `experiment`, `image`).
- **Accessible revision list & Win98 diff tabs (`apps/drive/drive-ui.js`, `apps/drive/drive.css`)**:
  - Each row in **Revisions** renders compact change badges (`Created`, `Renamed`, `Moved`, `Trashed`, `+N / -M lines`, etc.) computed against its predecessor.
  - Below the list, three Win98 tabs switch between **Diff vs Current** (default when inspecting an older revision), **Diff vs Previous**, and **Snapshot Preview** (using `apps/drive/drive-preview.js` when loaded, with `formatRecordPreview` fallback).
  - `.drive-diff-box` pairs `+` / `-` / ` ` line prefixes and `label: before -> after` metadata rows with distinct visual styling, high-contrast rules, and `@media (forced-colors: active)` support so diffs never rely on color alone.
- **Monotonic rollback & copy recovery (`core/storage/drive-store.js`)**:
  - **Restore rev** executes `restoreRevision(id, expectedRevision, targetRevision, { restoreName: true })` in a single IndexedDB transaction, creating a new monotonically increasing revision rather than erasing history.
  - If restoring a historical name collides with an active sibling (`DUPLICATE_NAME`), the inspector opens an inline recovery prompt offering **Restore content only (keep current name)** (`restoreName: false`) or **Restore as copy**.
  - **Restore as copy** (for non-folder items) invokes `restoreRevisionAsCopy(id, targetRevision)` to branch a historical snapshot into a fresh active item at revision `1`.

## Verified v2 Portable Backups & Dry-Run Import

- **SHA-256 verified v2 bundle export (`core/security/drive-import.js`, `apps/drive/drive-ui.js`)**:
  - **Export Drive** / **Export folder** calls `createVerifiedBundle()` to emit a `christopia-drive-bundle` (`version: 2`) JSON envelope carrying a canonical SHA-256 `integrity.digest`, bounded to 512 KB and 200 items.
  - Non-sensitive export metadata (`{ exportedAt, scope, scopeName, itemCount, digestPrefix }`) is stored under `localStorage["christopia:drive:backup-meta:v1"]`; file contents and secrets are never persisted in `localStorage`.
- **Live dry-run verification & conflict policies**:
  - **Import** preserves `#drive-import-file`, `#drive-import-name`, `#drive-import-json`, and 1-click `<button type="submit">Import</button>`, adding `<select id="drive-import-policy">` (`fail`, `rename`, `skip`) and an inline `aria-live="polite"` **Dry-Run Verification Panel** (`.drive-import-preview`).
  - Asynchronous `verifyBundleIntegrity()` checks are guarded by a monotonic `previewGen` counter so stale promises cannot overwrite newer edits.
  - Bundles display `SHA-256 verified`, `Legacy v1 (no checksum)`, or `Checksum mismatch - blocked`, alongside exact `New / Renamed / Skipped / Conflicts` counts and a collapsible `<details>` list of planned actions.
  - On submit, `verifyBundleIntegrity()` re-runs before planning or writing: tampered `version: 2` bundles (`status === "mismatch"`) are blocked with `[role="alert"]`, `skip` with zero remaining entries reports a non-mutating status message, and non-empty plans commit atomically via `createBundle()` (rolling back cleanly on late IndexedDB collisions).

## Storage Health & Recovery Inspector

- Open via the **Recovery** toolbar button (`data-drive-action="recovery"`) or `showDrive({ mode: "recovery" })`, backed by `inspectHealth()` with a monotonic `healthGen` counter and dialog-closed guard:
  - **Storage Health**: displays active folders/files, Recycle Bin items, revision snapshots, approximate byte usage (`KiB`), and quarantined/corrupt or orphaned rows (`Healthy (0)` or a warning callout with inline confirmed **Clean corrupt rows** via `purgeCorruptRows()`).
  - **Portable Backup Status**: compares `christopia:drive:backup-meta:v1` against `health.latestUpdatedAt` and a 7-day staleness threshold (`No verified backup yet`, `Changes since last backup`, `Backup older than 7 days`, or `Backup up to date · sha256:<prefix>`) with a 1-click **Export verified backup** button.
  - **Recycle Bin Recovery**: provides **Open Recycle Bin**, **Restore all** (restoring top-level trashed items while reporting name conflicts clearly), and **Empty Recycle Bin...** opening an inline Win98 confirmation box backed by `purgeTrashed()` to permanently delete trashed items and their revisions.

## Zero-Startup-Impact Lazy Chunking

- `apps/drive/drive-ui.js` (and its `./drive-diff.js` dependency) is dynamically imported by `apps/desktop/files.js` only when the user opens Drive and packaged into the lazy `bundles/chunks/drive-ui.js` chunk (`scripts/build-bundles.mjs`).
- `apps/drive/drive.css` is injected into `<head>` on demand when Drive opens, and `apps/drive/drive-preview.js` remains a separate lazy chunk (`bundles/chunks/drive-preview.js`).
- Initial page loads on `tools.html` and all other public routes pull zero bytes of Drive diff, backup verification, or recovery UI code at startup.

## Verification

- Unit tests: [`tests/drive-ui.test.js`](../tests/drive-ui.test.js), [`tests/drive-store.test.js`](../tests/drive-store.test.js), [`tests/drive-import.test.js`](../tests/drive-import.test.js)
- Browser journeys: [`tests/drive-recovery.browser.mjs`](../tests/drive-recovery.browser.mjs), [`tests/drive-atomic.browser.mjs`](../tests/drive-atomic.browser.mjs), [`tests/desktop-qr.browser.mjs`](../tests/desktop-qr.browser.mjs), [`tests/release.browser.mjs`](../tests/release.browser.mjs)
- Build, manifest, and architecture checks: `npm run build:check`, `npm run manifest:check`, `npm run arch:check`
