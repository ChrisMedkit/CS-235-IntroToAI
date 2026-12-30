# AA and AB verification

## Architecture

The [architecture guide](architecture.md) covers ownership and the procedure for adding a simulation. The seven original modules retain their public entry points. The two lab pickers now import descriptions, examples and a shared seed helper. The worker starts the default simulation and imports other engines on selection.

The CS picker dependencies went from 103,978 to 13,399 source bytes. Math went from 57,289 to 6,576. These counts exclude worker execution and offline installation. The offline package still includes all 22 simulations. Tests compare the worker results with the synchronous API and enforce a 16 KiB limit for each picker.

## Security and compatibility

- Online drops the previous in-memory credential on an authentication attempt. Older responses cannot replace the latest sign-in. A failed account switch requires signing in again.
- Journal and Online validate the same encrypted envelope. Unexpected fields on the vault or encrypted blobs cause validation to fail before upload. Keep the original browser profile and backups if a vault reports an error.
- Drive sync rejects forwarded responses. Desktop document transfers check both the declared iframe URL and its loaded route against the catalog. Social apps remain excluded.
- Pages without server features restrict connections to the site origin. The test clients for account and sync operations now run on Online and Home. Existing server features keep their endpoint validation.
- This was a focused defensive review. Physical collaboration and microphone checks remain unverified.

## Reproducing the measurements

From the site directory with Playwright Chromium available, extract the baseline to a temporary directory and compare both versions.

```sh
before=$(mktemp -d)
git archive 652b237 . | tar -x -C "$before"
node tests/perf-benchmark.browser.mjs --compare "$before" --runs 4 --out /tmp/christopia-paired.json
node tests/perf-benchmark.browser.mjs --runs 2 --slow-runs 1 --out /tmp/christopia-scenarios.json
```

The paired test alternates which build runs first on each page and round. Each page gets a fresh browser context. Mobile uses a 390 × 844 touch viewport with fourfold CPU throttling. The full scenario test also covers warm, offline and simulated Fast 3G loads plus 11 workflows. Compare runs on the same machine under similar load.

## Paired results against 652b237

Four cold runs per build and page in Chromium. Each entry below is the median of the 24 page medians, in milliseconds. Readiness includes the page-specific DOM check. The clock formats local time during idle startup and can appear briefly after the taskbar.

| Profile | Prior load | AA/AB load | Prior readiness | AA/AB readiness |
| --- | ---: | ---: | ---: | ---: |
| coldDesktop | 47.08 | 47.1 | 63.59 | 64.45 |
| coldMobile | 193.25 | 183.23 | 242.4 | 236.24 |

The 50% goal remains open. Desktop load was flat and mobile load improved by 5.2%. Earlier mobile runs showed a slowdown before deferring clock formatting. Times varied across runs. These local measurements do not establish physical phone or production performance.

### Per-page median load in milliseconds

| Page | Desktop prior | Desktop AA/AB | Mobile prior | Mobile AA/AB |
| --- | ---: | ---: | ---: | ---: |
| index.html | 25.95 | 25.75 | 142.1 | 115.85 |
| home.html | 75.85 | 76.9 | 304.35 | 294.7 |
| tools.html | 64.7 | 51.65 | 211.2 | 202.1 |
| me.html | 34.7 | 37.5 | 165.45 | 159.6 |
| arcade.html | 37.9 | 49.15 | 183.95 | 174.1 |
| media.html | 33 | 30.55 | 156.7 | 190.6 |
| assistant.html | 58.05 | 53.35 | 197 | 188.65 |
| math/plotter.html | 46.15 | 45.45 | 229.2 | 225.9 |
| math/matrix.html | 34.55 | 30.35 | 185.2 | 178 |
| math/latex.html | 59.35 | 58.65 | 216.55 | 212.75 |
| math/scanner.html | 44.7 | 39.65 | 167 | 172.75 |
| math/lab.html | 50.6 | 52.1 | 202.95 | 218.3 |
| cs/sorting.html | 48 | 42.65 | 203.25 | 168.55 |
| cs/data-structures.html | 54.35 | 21.1 | 217 | 185.05 |
| cs/graphs.html | 50.7 | 49.55 | 186.65 | 197.35 |
| cs/big-o.html | 56.75 | 53 | 181.85 | 172.95 |
| cs/regex.html | 52 | 48.75 | 189.5 | 183.15 |
| cs/lab.html | 55.2 | 59.3 | 233 | 167 |
| social/index.html | 37.9 | 55.65 | 255.55 | 196.35 |
| social/forum.html | 40.9 | 43.45 | 182.4 | 170.35 |
| social/events.html | 36.9 | 33.35 | 165.5 | 167.1 |
| social/journal.html | 63.1 | 61.4 | 199.05 | 193.2 |
| social/friends.html | 29 | 33.75 | 197 | 179.05 |
| social/online.html | 29 | 33.65 | 185.55 | 183.3 |
