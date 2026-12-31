# AC and AD verification

## AC — Developer experience

- **Naming conventions and documentation**: Added canonical naming and directory rules to [architecture.md](architecture.md), fixed stale post-reorganization comments and doc paths (`apps/`, `core/`, `me.html`, `README.md`, `christopia-server/docs/social.md`), and aligned `math/lab.html` and `cs/lab.html` title-bar icons with `math-lab.svg` and `cs-lab.svg`.
- **Automated dependency diagrams**: Added the zero-dependency generator [generate-architecture-docs.mjs](../scripts/generate-architecture-docs.mjs) (`npm run arch:generate` / `npm run arch:check`) producing deterministic Mermaid diagrams and invariant tables in [dependency-graph.md](dependency-graph.md) (24 HTML routes, 143 site modules, 12 server modules, 0 cycles, 0 layer violations, 0 unreachable modules).
- **Test utility consolidation**: Extracted shared zero-dependency test helpers under `tests/helpers/` (`site.js`, `static-server.mjs`, `playwright.mjs`, `online-browser.mjs`, `fake-storage.js`, `fake-idb.js`, `fake-dom.js`) and `christopia-server/test/helpers/server-test.mjs`, deduplicating 60 unit, browser, and server test files (-5,399 duplicated lines across refactored suites).
- **Dead code, guard consolidation, and unused assets**: Consolidated duplicated runtime guards (`isPlainObject`, `FORBIDDEN_KEYS`, `isLoopbackHostname`, `validateToken`, `generateMutationId`) into `shared/utilities/guards.js`, removed dead exports (`TILE_SIZE`, `positionApps`, 3 unused `controls.js` re-exports), and deleted unused sticker SVGs (`new-burst.svg`, `under-construction.svg`, `under-construction-still.svg`) and legacy `.png`/`.jpg` raster fallbacks (`real-analysis-bg.png`, `hero.jpg`, `me.jpg`).

## AD — Production bundling, asset optimization, and startup performance

- **Zero-dependency Node 24 bundler and minifier**: Added [build-bundles.mjs](../scripts/build-bundles.mjs) (`npm run build` / `npm run build:check`), wired into CI alongside `arch:check` and `manifest:check`. Generates 65 deterministic bundles in `bundles/` (`21` depth-1 page JS bundles with shared `globalThis.__christopiaModules` singleton registry and `embedded.js` merged, `30` lazy dynamic-import chunks, and `14` deduplicated minified CSS bundles; `5,361.4 KiB -> 3,882.7 KiB`, `-27.6%`). Source ES modules stay modular in `apps/`, `core/`, and `shared/` for `npm test` and `../christopia-server`.
- **Fonts, images, SVGs, and Service Worker**:
  - Converted all 4 custom fonts in `assets/fonts/` to `.woff2` (`51.4 KB -> 25.1 KB`, `-51.2%`; `minecraft.woff2` `-81.7%`; stripped broken `hdmx` table from `digit-lo-fi` for Firefox compatibility).
  - Resized `hero.webp` (`28.2 KB -> 14.9 KB`, `-47.2%`) and `me.webp` (`9.3 KB -> 5.3 KB`, `-43.0%`); added page-matched `<link rel="preload" as="font" type="font/woff2" crossorigin>` and inline SVG favicons across all 24 pages.
  - Filtered unused CJK `sub-*` and weight-800 `m-plus-rounded-1c` slices plus dead `98.css` `.woff` fallbacks out of CSS bundles and `sw.js`, and injected `font-display: swap` into `98.css` and `katex.min.css`.
  - Minified all 40 active SVGs (`-9.9%`) and replaced missing-glyph Unicode characters (`★`, `✦`, `✓`, `Σ`, `π`, superscripts/subscripts, arrows, emojis) across SVGs and HTML with pure-ASCII / vector shapes to eliminate OS `FontCache::FallbackFontForCharacter` scans.
  - Shrunk `sw.js` from `64.6 KB -> 37.9 KB` (`-41.4%`) and precached assets from `314 -> 222` (`-29.3%`) by deduplicating `PRECACHE_ASSETS = Object.keys(PRECACHE_HASHES)` and excluding bundled sources and unused vendor fonts.
- **Runtime startup optimizations**: Eliminated startup forced layouts in `journal.js`, `chart2d.js`/`plotter.js`/`bigo.js`, `desktop.js` (in-place `renderFolders()` reuse, batched `layout()`, iframe reveal guard), `arcade/shell.js` (rAF cabinet draw), and `labs/ui.js` (inlined page catalog + rAF worker launch); lazily built `#start-menu` `siteTree()`; extracted `apps/computer-science/cs-bridge.js` (`-33.7 KB` on all 5 CS tool pages); lazy-loaded `drive-store.js` + `records.js` in `assistant-core.js` (`-65.9 KB` on `assistant.html`) and `media-tv.css` / `media-gallery.css` in `apps/media/shell.js`; merged `controls.css` into `bundles/styles/tools.css`.

## Reproducing the measurements

From `Project 1 - Christopia` with Playwright Chromium available:

```sh
before=$(mktemp -d)
git archive 8b20dba:"Project 1 - Christopia" | tar -x -C "$before"
node tests/perf-benchmark.browser.mjs --compare "$before" --runs 4 --out /tmp/christopia-ac-ad-paired.json
node tests/perf-benchmark.browser.mjs --runs 2 --slow-runs 1 --out /tmp/christopia-ac-ad-full.json
```

## Paired results against `8b20dba` (merged AA/AB baseline)

Four cold interleaved runs per build and page in Chromium (`160.0.8195.19`). Mobile uses a `390 x 844` touch viewport with 4x CPU throttling.

| Profile | Metric | Baseline (`8b20dba`) | AC/AD | Change |
| --- | --- | ---: | ---: | ---: |
| `coldDesktop` | Median load | 45.97 ms | **20.85 ms** | **-54.6%** |
| `coldDesktop` | Mean load | 44.35 ms | **21.11 ms** | **-52.4%** |
| `coldDesktop` | Mean DCL | 32.65 ms | **17.13 ms** | **-47.5%** |
| `coldDesktop` | Median readiness (`usableMs`) | 61.84 ms | **38.41 ms** | **-37.9%** |
| `coldDesktop` | Mean requests | 25.13 | **14.85** | **-40.9%** |
| `coldMobile` | Median load | 172.20 ms | **55.05 ms** | **-68.0%** |
| `coldMobile` | Mean load | 174.09 ms | **60.38 ms** | **-65.3%** |
| `coldMobile` | Mean DCL | 102.34 ms | **40.10 ms** | **-60.8%** |
| `coldMobile` | Median readiness (`usableMs`) | 222.82 ms | **130.13 ms** | **-41.6%** |
| `coldMobile` | Mean requests | 25.06 | **14.71** | **-41.3%** |

The **50% load-time reduction target is exceeded** on both Cold Desktop (**-54.6%** median / **-52.4%** mean) and Cold Mobile (**-68.0%** median / **-65.3%** mean), with all 24 pages faster on both profiles. (Playwright `usableMs` includes a fixed ~17 ms desktop / ~47 ms 4x-mobile browser-IPC floor.)

### Full 5-scenario summary (24 pages)

| Scenario | Baseline mean load | AC/AD mean load | Change | Baseline mean DCL | AC/AD mean DCL |
| --- | ---: | ---: | ---: | ---: | ---: |
| `coldDesktop` | 48.96 ms | **21.81 ms** | **-55.5%** | 35.40 ms | **18.34 ms** |
| `warmDesktop` | 38.47 ms | **15.49 ms** | **-59.7%** | 29.21 ms | **10.75 ms** |
| `offlineDesktop` | 38.65 ms | **14.37 ms** | **-62.8%** | 31.71 ms | **9.40 ms** |
| `coldMobile` | 197.39 ms | **60.51 ms** | **-69.3%** | 107.60 ms | **39.59 ms** |
| `slowNetwork` (Fast 3G) | 1,998.42 ms | **1,440.10 ms** | **-27.9%** | 1,632.89 ms | **1,374.60 ms** |

### Per-page paired median load in milliseconds

| Page | Desktop prior | Desktop AC/AD | Delta | Mobile prior | Mobile AC/AD | Delta | Requests |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `index.html` | 26.60 | 14.90 | -44.0% | 109.10 | 34.90 | -68.0% | 13 -> 10 |
| `home.html` | 71.80 | 14.65 | -79.6% | 224.90 | 55.90 | -75.1% | 29 -> 23 |
| `tools.html` | 51.50 | 35.95 | -30.2% | 191.70 | 112.25 | -41.4% | 47 -> 24 |
| `me.html` | 32.10 | 13.20 | -58.9% | 152.40 | 35.70 | -76.6% | 24 -> 19 |
| `arcade.html` | 49.60 | 17.20 | -65.3% | 170.10 | 73.15 | -57.0% | 25 -> 14 |
| `media.html` | 29.30 | 20.25 | -30.9% | 185.05 | 49.90 | -73.0% | 24 -> 13 |
| `assistant.html` | 53.05 | 27.00 | -49.1% | 177.40 | 82.10 | -53.7% | 36 -> 20 |
| `math/plotter.html` | 42.95 | 20.40 | -52.5% | 154.25 | 53.90 | -65.1% | 24 -> 14 |
| `math/matrix.html` | 25.70 | 13.90 | -45.9% | 192.55 | 40.70 | -78.9% | 23 -> 14 |
| `math/latex.html` | 59.30 | 34.05 | -42.6% | 198.55 | 86.70 | -56.3% | 26 -> 18 |
| `math/scanner.html` | 40.35 | 21.30 | -47.2% | 146.55 | 70.75 | -51.7% | 22 -> 14 |
| `math/lab.html` | 51.50 | 23.60 | -54.2% | 180.55 | 78.75 | -56.4% | 27 -> 15 |
| `cs/sorting.html` | 44.55 | 21.85 | -51.0% | 151.20 | 68.80 | -54.5% | 24 -> 13 |
| `cs/data-structures.html` | 41.50 | 21.90 | -47.2% | 184.65 | 43.40 | -76.5% | 25 -> 14 |
| `cs/graphs.html` | 47.85 | 24.05 | -49.7% | 159.05 | 77.15 | -51.5% | 23 -> 13 |
| `cs/big-o.html` | 47.40 | 22.70 | -52.1% | 166.25 | 72.65 | -56.3% | 24 -> 14 |
| `cs/regex.html` | 51.40 | 24.35 | -52.6% | 174.30 | 82.20 | -52.8% | 27 -> 16 |
| `cs/lab.html` | 57.80 | 24.40 | -57.8% | 213.40 | 76.05 | -64.4% | 26 -> 14 |
| `social/index.html` | 40.80 | 12.55 | -69.2% | 235.20 | 33.90 | -85.6% | 20 -> 12.5 |
| `social/forum.html` | 47.75 | 18.40 | -61.5% | 137.30 | 54.20 | -60.5% | 21 -> 12 |
| `social/events.html` | 27.35 | 22.95 | -16.1% | 157.85 | 50.00 | -68.3% | 22 -> 13 |
| `social/journal.html` | 64.90 | 18.40 | -71.6% | 183.40 | 40.45 | -77.9% | 24 -> 12 |
| `social/friends.html` | 33.45 | 19.40 | -42.0% | 163.00 | 37.15 | -77.2% | 23 -> 13 |
| `social/online.html` | 25.90 | 19.25 | -25.7% | 169.50 | 38.55 | -77.3% | 24 -> 12 |

These local Chromium measurements do not replace real physical-device or production CDN measurements.
