# Performance, account access and recovery

## Online sessions

Update the optional server along with the site. **Log out** ends this session. **Sign out everywhere** asks for confirmation and ends all Online sessions for the signed-in account. Other browsers lose access on their next authenticated request. A new login keeps up to ten sessions per account, dropping the oldest first.

If the server is unreachable, the current browser drops its in-memory token. Sign in again when connected and retry **Sign out everywhere** to revoke other sessions. Local Drive documents, saved recovery drafts and downloaded files stay on their devices.

## Importing files

Drive checks pasted and uploaded JSON before writing. Imports accept up to 512 KiB, 200 bundle entries and 32 levels. Unsupported or private record types, repeated IDs, broken folder links and cycles are rejected. If names conflict, choose automatic renaming or resolve the conflict before importing. Bundle files and revision history are written in a single IndexedDB transaction. A write error rolls back the entire import. Keep the original export until you have checked the imported files.

## Backups

From the server directory, run the following command against an existing backup. It reads the file without opening the live database.

```sh
node src/cli.mjs verify-backup --in /path/to/christopia-backup.json
```

Verification checks structure and checksum. It cannot establish who created the file. Use a trusted backup and rehearse restoration in a new directory before replacing live data. Each new backup needs an unused filename outside the repository and data directory, on a filesystem supporting hard links. See the [server instructions](../../christopia-server/README.md) for recovery commands.

## Performance checks

Run `npm test` in the site directory for startup size and resource-count budgets. With Chromium and Playwright installed, run these checks from the same directory.

```sh
node tests/perf-benchmark.browser.mjs --runs 2 --slow-runs 1 --out /tmp/christopia-performance.json
node tests/cache-refresh.browser.mjs
node tests/offline-upgrade.browser.mjs
node tests/offline-scopes.browser.mjs
```

The offline worker checks cached files against the new manifest before reusing them within the same deployment path. In the upgrade fixture it reused 263 of 266 assets and fetched three files, one changed, one missing and one corrupted. A first install still downloads the full offline set. These counts measure network requests during updates. Page timings are measured separately.

Universe loads on pointer entry, focus or activation. Hidden tabs pause the clock, widgets and decorative motion. The timer recalculates remaining time when the tab becomes visible.

## Load measurements

Local Chromium 160 on an Apple M2 Pro, using the same benchmark script on the Q/R merge (`eec28de`) and the S/T candidate. All five profiles cover 24 pages. The desktop figures use three visits per page, mobile uses two with 4× CPU throttling and Fast 3G uses one simulated visit. The table gives mean browser load times across per-page medians, in milliseconds. Negative changes indicate faster loads.

| Profile | Q/R | S/T | Change | Pages at least 50% faster |
|---|---:|---:|---:|---:|
| Desktop, cold | 49.55 | 49.40 | -0.3% | 0/24 |
| Desktop, warm | 42.93 | 43.29 | +0.8% | 0/24 |
| Desktop, offline | 43.55 | 43.04 | -1.2% | 0/24 |
| Mobile, cold | 207.12 | 208.31 | +0.6% | 0/24 |
| Fast 3G | 2016.48 | 2022.56 | +0.3% | 0/24 |

The 50% target remains open. The desktop and mobile runs were sequential. The candidate used the packaged files, with the previous worker version label during the local run. The final worker manifest was regenerated and verified separately. Fast 3G ran separately alongside other local checks. These short samples include scheduling noise and do not establish production performance. Browser load does not include all work needed for interaction. The benchmark separately checks page readiness and 11 launch workflows. I dropped experimental preload hints because the candidate without them reached the readiness check sooner in all four sequential profiles.

### Page load detail

Each cell gives Q/R → S/T in milliseconds.

| Page | Cold | Warm | Offline | Mobile | Fast 3G |
|---|---:|---:|---:|---:|---:|
| `index.html` | 30.4 → 18.3 | 24 → 31 | 23.9 → 24.3 | 132.8 → 150.2 | 1317.2 → 1302.7 |
| `home.html` | 78.7 → 77.3 | 71 → 69.8 | 71.1 → 70.4 | 310.1 → 316.2 | 2010.9 → 1967.7 |
| `tools.html` | 59 → 59.7 | 54.4 → 51.9 | 51.2 → 52.1 | 213.4 → 219.9 | 3377.4 → 3406.6 |
| `me.html` | 33.9 → 34.8 | 33.8 → 33 | 34.4 → 32.7 | 207.8 → 179.6 | 1582.9 → 1574.6 |
| `arcade.html` | 52.3 → 51.7 | 42.3 → 45.6 | 46.7 → 39 | 206.3 → 212.9 | 2411 → 2417.7 |
| `media.html` | 33.4 → 32.1 | 30.3 → 30.4 | 32 → 31 | 193.8 → 212.9 | 1847 → 1839.7 |
| `assistant.html` | 53.2 → 56.9 | 50.1 → 49.7 | 49.7 → 49.5 | 211.4 → 196.6 | 2650.2 → 2649.5 |
| `math/plotter.html` | 48.6 → 48.4 | 42.1 → 42.9 | 42.8 → 43.4 | 210.1 → 189.7 | 1796.7 → 1804.2 |
| `math/matrix.html` | 36.5 → 42.7 | 32.3 → 32.7 | 32.6 → 31.7 | 179.5 → 215.2 | 1847 → 1846.3 |
| `math/latex.html` | 65.2 → 60.2 | 42 → 38.8 | 55.9 → 42.1 | 242.4 → 225.1 | 3377.1 → 3391.2 |
| `math/scanner.html` | 42.6 → 43 | 39.8 → 40.8 | 40.9 → 41.4 | 187.1 → 173.9 | 1747.5 → 1768.4 |
| `math/lab.html` | 46.4 → 47 | 41.6 → 43.6 | 42.3 → 43.6 | 223.6 → 216.3 | 1989.1 → 1990 |
| `cs/sorting.html` | 48.5 → 47.6 | 45.7 → 42.9 | 43.3 → 42.7 | 230.8 → 197.8 | 1875.9 → 1896.7 |
| `cs/data-structures.html` | 51.4 → 46.7 | 42.6 → 42.8 | 42.5 → 44.2 | 197.3 → 199.4 | 2368.8 → 2383.5 |
| `cs/graphs.html` | 54.6 → 52.5 | 47.9 → 46.7 | 46.2 → 48.7 | 223.2 → 213.1 | 1955.8 → 1948.8 |
| `cs/big-o.html` | 58.5 → 58.7 | 46.6 → 47.1 | 46.4 → 47.9 | 193.4 → 189.6 | 1925.8 → 1949 |
| `cs/regex.html` | 53.6 → 51.9 | 46.2 → 47.8 | 45.3 → 48 | 197.8 → 198.3 | 2040.1 → 2032.1 |
| `cs/lab.html` | 44.8 → 47.2 | 43.9 → 42.1 | 42.6 → 42.3 | 183.5 → 223.1 | 1917.6 → 1902.8 |
| `social/index.html` | 68.3 → 70.4 | 59.5 → 60.1 | 65.5 → 62.1 | 258.6 → 262.4 | 1539.2 → 1575.5 |
| `social/forum.html` | 48.6 → 42.8 | 37.3 → 38.9 | 44.8 → 39.6 | 185.8 → 211.4 | 1624.4 → 1646.5 |
| `social/events.html` | 38 → 52.2 | 32.4 → 34.1 | 34.1 → 34.3 | 204.5 → 221.2 | 1668.2 → 1668.1 |
| `social/journal.html` | 60.6 → 62.3 | 58.6 → 61.4 | 62.2 → 58 | 220.7 → 195.2 | 1842.9 → 1858.8 |
| `social/friends.html` | 36.3 → 36.1 | 30.9 → 31.5 | 16.4 → 31.5 | 189.1 → 186.8 | 1638.5 → 1647.2 |
| `social/online.html` | 45.8 → 45 | 34.9 → 33.4 | 32.4 → 32.5 | 167.8 → 192.6 | 2044.4 → 2073.8 |
