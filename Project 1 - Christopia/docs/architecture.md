# Christopia project structure

Start with the HTML page for the route you want to change. Follow its module scripts into the matching feature folder. For example, `math/matrix.html` loads `apps/mathematics/matrix.js`. The desktop opens the same page in an iframe.

| Directory | Responsibility |
| --- | --- |
| Site root, `math/`, `cs/`, `social/` | The 24 public HTML pages. Keep existing routes stable for bookmarks, embedded tools and offline clients. |
| `apps/` | Feature code and feature styles. Desktop owns window management and preferences. Drive owns its UI, previews, forms and search. Labs and Experiments each serve multiple tools. |
| `core/` | Shell lifecycle and layout, storage, frame access and import validation, networking, offline registration. |
| `shared/` | Contracts and catalogs, reusable UI components, base styles and utilities. |
| `assets/`, `images/badges/` | First-party images and fonts. Four published badge URLs stay in their original location for external embeds. |
| `vendor/` | Bundled third-party libraries, fonts, OCR data and license notices. |
| `tests/`, `scripts/` | Unit tests, browser journeys, manifest generation and packaging. |
| `docs/`, `archive/` | Current guides and release notes, then historical coursework and reports. Paths in historical material describe the original tree. |
| `../christopia-server/` | Optional private service. It consumes the site’s record and lab ID contracts. Keep this sibling outside the static deployment. |

## Dependency rules

- Keep shared modules independent of the application and core layers. Keep feature startup out of core’s static imports. The shell loads Home services dynamically on pages that need them.
- Use module-relative URLs for workers and lazy styles. Resolve page links from the public site root, including when hosted under a subdirectory.
- Keep storage keys and record formats independent of file locations. Moving modules does not require clearing browser data.
- Deploy the complete verified package together. Internal JS, CSS, font and illustration paths changed in this reorganization. Keep `sw.js` at the site root so installed clients can update in the same scope.

## Check a change

From the site directory, regenerate the offline manifest after editing runtime assets. Check the site, the sibling server and a fresh public package.

```sh
node scripts/generate-offline-manifest.mjs
npm run manifest:check
npm test
npm --prefix ../christopia-server test
out=$(mktemp -d)
node scripts/package-site.mjs "$out/site" --report "$out/report.json"
node scripts/package-site.mjs --verify "$out/site"
```

With Playwright and Chromium available, run the upgrade journey against a previous extracted site. Point both variables at directories containing `sw.js`. Without these variables the test simulates a version change using the current tree.

```sh
CHRISTOPIA_PREVIOUS_SITE=/path/to/previous-site CHRISTOPIA_CURRENT_SITE="$out/site" \
  node tests/offline-upgrade.browser.mjs
```

## Feature boundaries after AA

- Desktop uses `apps/desktop/shortcuts.js` for shortcut matching and editable-field detection. `window-chrome.js` owns title lookup, icons, window menu entries and Task Manager status text. Desktop and toolbar share the same snap modes and workspace count.
- Drive keeps record validation, destination filtering, history normalization and text previews in `apps/drive/drive-records.js`. Editor controls live in `record-fields.js`. The existing Drive UI exports remain available.
- Online Sharing delegates date calculations to `apps/social/calendar.js` and event rendering to `event-calendar.js`. The parent owns drafts, network mutations, focus restoration and listener cleanup.
- Journal uses `apps/social/journal-snapshots.js` for conflict comparison. Journal and Online use the same encrypted envelope validation in `shared/contracts/journal-vault.js`.

### Adding a simulation

1. Add the stable ID to `shared/contracts/ids.js`. Update the corresponding `cs-catalog.js` or `math-catalog.js` in `apps/labs/` with title, description and deterministic example.
2. Put the simulation in `apps/labs/<category>/<id>.js` and export a synchronous `run(input, seed)`. Keep it independent of browser UI and shared mutable state.
3. Register a literal import in `apps/labs/worker.js` and expose the same engine through the synchronous `cs.js` or `math.js` entry point. A message may select only a registered category and ID.
4. Extend the engine tests and run the checks above. CI limits each picker catalog and its static imports to 16 KiB. The page automatically starts the default example in a worker. Offline installation still caches all engines.
