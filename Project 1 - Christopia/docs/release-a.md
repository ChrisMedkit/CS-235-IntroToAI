# Release A Verification & Operations Guide

Release A delivers the Astra multi-window desktop on `tools.html`, typed cross-app document exchange, local Drive storage, versioned session persistence, and offline Service Worker caching.

## 1. Test & Benchmark Invocation

All commands run from `Project 1 - Christopia/`.

### Unit & Integration Tests (Node)

```bash
npm test
```

Runs `node --test "tests/**/*.test.js"` (requires Node 18+, no external dependencies).

### Browser Verification & Benchmark (Playwright)

If Playwright is installed outside the repository (for example in a temporary directory), set `NODE_PATH`:

```bash
export NODE_PATH=/tmp/christopia-release.GWCukG/node_modules
```

- **Desktop & legacy fixture smoke journey:**
  ```bash
  npm run test:desktop
  ```
- **Full Release A verification suite (all 13 apps, touch, keyboard, zoom, reduced motion, privacy, Drive, offline):**
  ```bash
  node tests/release.browser.mjs
  ```
- **Reproducible Astra benchmark (`tests/benchmark.browser.mjs`):**
  ```bash
  node tests/benchmark.browser.mjs
  ```
  - `--smoke` (or `BENCH_SMOKE=1`): fast sanity run (1 warm load, 5 switches, 10 windows x 15 frames, 3 open/close cycles). Use full mode without concurrent load for final numbers.
  - `--json`: emit machine-readable JSON instead of the text summary.
  - Override counts with `BENCH_WARM_RUNS`, `BENCH_SWITCHES`, `BENCH_FRAMES`, `BENCH_CYCLES`.

### Environment Variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `PLAYWRIGHT_BROWSER` / `BROWSER` | Engine: `chromium`, `firefox`, or `webkit` | `chromium` |
| `BASE_URL` | Loopback HTTP(S) URL (`127.0.0.1`, `localhost`, `::1`) | Auto-starts loopback static server (or reuses `:8124`) |
| `NODE_PATH` | Path to `node_modules` containing `playwright` | Standard Node resolution |

To serve the site manually for interactive inspection:

```bash
python3 -m http.server 8124
```

---

## 2. Adding an App

1. **Register in `shared/contracts/tools.js`:** Add an entry to `TOOLS` with a unique `id`, `name`, project-relative `href`, `summary`, `category` (`"math"`, `"cs"`, or `"social"`), optional `fileTypes`, `save` (`"none"`, `"export"`, `"local"`, or `"vault"`), `launch` (`"window"` or `"page"`), and `size` (`width`, `height`, `minWidth`, `minHeight`, `maxWidth`, `maxHeight`).
   - `math` and `cs` apps default to `instancePolicy: "multiple"`; `social` apps use `"single"`.
   - Reserve unimplemented services in `PLANNED_SERVICES` rather than `TOOLS`.
2. **Add artwork:**
   - Card preview: `assets/images/<id>.svg`
   - Icon (`math` and `cs` only): `assets/images/icons/<id>.svg` (`social` reuses `assets/images/<id>.svg`)
3. **Create the page & lifecycle hooks:**
   - Add the standalone HTML page under `math/`, `cs/`, or `social/`.
   - Load `core/shell/embedded.js` so embedded windows add `.embedded` on `<html>` (hiding outer site chrome) and keep external/cross-page links from replacing the app iframe.
   - If the app creates `Worker` instances or timers (`setTimeout`/`setInterval`), attach `window.christopiaSuspend`, `window.christopiaResume`, and `window.christopiaClose` so `apps/desktop/desktop.js` pauses work when minimized and terminates workers/timers on close.
4. **Update fallback links & offline manifest:**
   - Add matching fallback anchors in `home.html` and `tools.html` (or `social/index.html`).
   - Regenerate the Service Worker precache manifest in `sw.js`:
     ```bash
     node scripts/generate-offline-manifest.mjs
     ```
5. **Optional document exchange / Drive integration:**
   - Add DOM adapters in `apps/mathematics/math-documents.js` or `apps/computer-science/cs-documents.js` and schema support in `shared/contracts/records.js` if the app exchanges typed records or saves to Drive.
6. **Verify:** Run `npm test` to catch duplicate IDs, missing assets, or broken fallback links.

---

## 3. Supported File Formats

### Typed Exchange Records (`shared/contracts/records.js`)

Exchange payloads use `RECORD_VERSION = 1` (`{ version, type, data }`) with strict size and structural bounds (`LIMITS`):

| `type` | Key limits (`LIMITS`) | Primary apps |
| --- | --- | --- |
| `matrix` | 64 KiB text, max 500x50, 2500 cells | Matrix Lab |
| `function` | Max 16 expressions (512 chars each), 2000 points | Function Plotter |
| `table` | Max 1000x50, 5000 cells | Data/table exchange |
| `note` | 64 KiB UTF-8 text | LaTeX Scratchpad, Notes Scanner |
| `image` | Raster `data:image/(png\|jpeg\|jpg\|webp\|gif\|bmp);base64,…` up to 2 MiB | Notes Scanner |
| `experiment` | 64 KiB JSON, max depth 40, 10,000 nodes | CS visualizers |

### Import & Export Formats

- **Local Drive (`apps/drive/drive-ui.js`):**
  - Individual item export: `<name>.<type>.json` (`application/json`) for `matrix`, `function`, and `note` records.
  - Folder / full Drive export: `<name>-drive-bundle.json` (`application/json`).
  - Import accepts `.json` (`application/json`) single records or Drive bundles.
- **LaTeX Scratchpad (`apps/mathematics/latex.js`):** Catalog `fileTypes: ["text/plain", "application/x-tex"]`; exports `notes.tex` (`application/x-tex`).
- **Notes Scanner (`apps/mathematics/scanner.js`):** Catalog `fileTypes: ["image/*"]`; exports `notes.txt` (`text/plain`).
- **Matrix Lab & Function Plotter:** Catalog `fileTypes` are `["matrix"]` and `["function"]` respectively.

---

## 4. Migration & Recovery

### Desktop Session (`core/shell/session.js`)

- Stored in `localStorage["christopia:session"]` with `SESSION_VERSION = 1`.
- **Legacy migration:** `parseSessionSnapshot()` automatically migrates unversioned arrays, `apps` arrays, or older version numbers (`version < SESSION_VERSION`) into the versioned `{ version, activeIndex, windows }` format.
- **Damaged data recovery:** Invalid window entries are repaired or skipped (`status: "repaired"`) with a user-facing warning, without throwing. `christopia:desktop` (folder positions), theme preferences, Drive data, social collections, and the encrypted journal vault are preserved separately.
- **Journal lock guarantee:** Restoring a session never unlocks `journal`; the vault always starts locked on reload.
- **Forward compatibility:** If a stored session has `version > SESSION_VERSION`, `parseSessionSnapshot()` returns `status: "future"` and leaves the stored snapshot untouched.

### Social & App Collections (`core/storage/storage.js`)

- Keys use `christopia:<collection>` paired with monotonic sequence counters at `christopia:__rev__:<collection>`.
- `loadRecord()` returns `{ status, data, revision, exists }` where `status` is `"ok"`, `"missing"`, `"corrupt"`, `"invalid"`, or `"blocked"`.
- Corrupt or invalid records return `revision: null` with `exists: true`, preventing callers from silently overwriting damaged data. Concurrent writes from another tab throw `StorageConflictError` (`code: "CONFLICT"`).

### Local Drive (`core/storage/drive-store.js`)

- Stored in IndexedDB database `christopia-drive` (`DRIVE_DB_VERSION = 1`) with `items` and `revisions` object stores.
- Deleting an item moves it to the Recycle Bin (`trashed: true`) for one-click recovery; prior versions are retained in `revisions` per `itemId`.
- Failed schema migrations or quota limits surface typed `DriveError` codes (`TRANSACTION_ABORTED`, `STORAGE_QUOTA`).

---

## 5. Rollback

### Code & Deployment Rollback

Because Christopia is a static site with no build step, rolling back a release requires only reverting the git tree:

- **To the pre-Release-A baseline** recorded in `tests/baseline/README.md`:
  ```bash
  git revert --no-commit <release-commits>
  # or inspect/compare against baseline commit 935581f8a0ac3def995adbeff5f91f9ca7f8c8e3
  ```
- **To the previous `main` commit:** `git revert <commit>` and push to `main` (GitHub Pages updates within 1–2 minutes).

### Offline Cache / Service Worker Rollback (`sw.js`)

- `sw.js` isolates precached assets under `christopia-offline-<hash>` (`CACHE_VERSION`).
- When rolling back `sw.js` (or after regenerating `node scripts/generate-offline-manifest.mjs`), the updated worker activates a new cache bucket and deletes superseded `christopia-offline-*` caches.
- If a browser tab remains pinned to an older worker, reload after closing all tabs on the origin or unregister the Service Worker and clear Cache Storage in browser DevTools.

### Client Storage Reset (Safe Partial Rollback)

- Removing `localStorage["christopia:session"]` resets open desktop windows and layout without touching `christopia:desktop` (folder coordinates), `christopia:journal-vault`, `christopia:forum`, `christopia:events`, `christopia:guestbook`, or the `christopia-drive` IndexedDB database.
- Before clearing `christopia-drive`, use **Export Drive** in the Drive UI to download a `-drive-bundle.json` backup.
