# Christopia M and N

## Explore a planet

Open **Tools → Universe**. Choose a destination under **Explore Surface** in either List or 3D. The surface maps work without WebGL. Walk with the arrow keys or WASD, tap the terrain, or use the directional buttons. Activate a landmark to open its tool. The directory remains available alongside the map. A modified click opens the standalone page using the browser's usual behavior.

Visit the Geometric Island Observatory, Amber Circuit City and Violet Lunar Garden. Look for a cave or beacon on each surface. Complete the interaction in the hidden location to discover a comet or signal. The two beacons share the signal award. Turn on visit tracking in Achievements to keep progress in this browser. Turning it off clears saved discovery progress.

Use **Back to Orbit** or Escape to leave the surface. Closing Universe returns to the existing desktop. The browser or Astra reduced-motion setting suppresses animated transitions.

## Startup and offline behavior

At baseline `a711f71`, Tools fetched both lab engines and the Home service controller during startup. It now reads lightweight catalogs. Home loads the service controller when the rack is present and loads Drive sync on demand. The full offline installation still downloads the runtime assets.

In Chromium 160 on an M2 Pro, the decoded JavaScript total for Tools fell from 756,863 to 529,013 bytes. We summed Resource Timing entries ending in `.js` 600 ms after DOMContentLoaded on a fresh page with service workers blocked. These are local measurements. Network compression, the first offline installation and the optional 3D scene are outside that count.

The desktop benchmark measured a 72.77 ms median warm launch and 51.99 ms p95 window switch time. All 15 workers terminated over 30 open and close cycles. Run `node tests/benchmark.browser.mjs` on the target machine for a local comparison.

The service worker scopes cache names to the deployment path. Activation removes older versions for that path only. Older unscoped caches can remain because their ownership is ambiguous. Local storage and IndexedDB still belong to the origin. Use separate origins for independent accounts or test data.

## Build and check a public package

Use Node 24 from the repository root. The commands use a new temporary location each time.

```sh
(cd christopia-server && npm test)
cd 'Project 1 - Christopia'
npm test
npm run manifest:check
stage=$(mktemp -d)
node scripts/package-site.mjs "$stage/site" --report "$stage/report.json"
node scripts/package-site.mjs --verify "$stage/site"
```

After editing runtime files, run `node scripts/generate-offline-manifest.mjs` and include the matching service worker with the change. Verification compares the exact file list and contents against the source checkout. Keep the report with the release record. The pull request workflow runs the unit tests and packaging checks and uploads the static site artifact. It has read-only repository permissions.

For browser verification, use the [Playwright setup](release-a.md). Run these from the site directory.

```sh
node tests/expedition.browser.mjs
node tests/universe-3d.browser.mjs
node tests/release.browser.mjs
node tests/walkthrough.browser.mjs
node tests/offline-scopes.browser.mjs
node tests/offline-upgrade.browser.mjs
node tests/drive-sync.browser.mjs
```

For a static host, publish only the contents of the verified site directory. Preserve relative paths and serve over HTTPS. Keep the private server, backups and credentials outside the public tree. Confirm Tools, a planet launch, a saved document and offline reload under the actual deployment path. The checks workflow does not change the existing Pages configuration.

For rollback, retain the previous verified artifact and restore the whole directory including its matching worker. On a branch-based deployment, revert the release through the normal merge process. Save open work before accepting the worker update. Clearing site data can destroy local documents.

## Recover the private server

Stop the server and follow the [local backup and restore instructions](../../christopia-server/README.md#local-cli-backup--restore). Keep a dated backup outside both the repository and the server data directory. Treat it as private account data. The checksum detects accidental changes. The backup itself is unencrypted.

Restore to a new directory first. Start the server against that directory on loopback, sign in again, check a known synced file and an Online record, then stop the test instance. Keep the original directory until recovery is confirmed. A v2 restore drops active sessions and unredeemed invite codes. Issue new invitations as needed. A forced v2 restore with no Online snapshot removes existing Online data. Legacy v1 restores leave Online data untouched.

The server cannot recover unsynced browser files, device-only photos, arcade progress or a forgotten Journal passphrase. The v2 restore rolls back handled write failures, but a machine interruption between the two file writes can still require a fresh restore.
