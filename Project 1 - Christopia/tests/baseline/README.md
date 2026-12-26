# Astra desktop baseline (A0)

Captured on 2026-12-16 before editing the site. The development branch starts from
`935581f8a0ac3def995adbeff5f91f9ca7f8c8e3`. Comparing the old project root at
`c43236b` with the current `Project 1 - Christopia` subtree showed updated GitHub
and Pages links, documentation and re-exported prompt logs. The scripts, styles
and artwork matched. This work retains the newer links and submission files.

## Reproduction and results

- On an Apple M2 Pro running macOS 27.0.1 arm64, `npm test` with Node 26.14.0
  and npm 11.21.3 passed all 59 tests in 131 ms. No failures or skips.
- I served the project locally over HTTP on loopback and used headless Chromium
  160.0.8195.19 in fresh Playwright contexts at 1× scale. The screenshots show
  [1440 × 900 with a mouse](tools-desktop.png) and [390 × 844 with emulated touch](tools-phone.png).
  The phone check used emulation on the same Mac.
- Each context visited `tools.html` four times. The table records Navigation Timing
  `domContentLoadedEventEnd` in milliseconds, after the page's synchronous desktop
  listeners ran. Each load showed a taskbar and nine folder links. This measures
  the initial desktop, excluding the time to launch any tool.

| Viewport | First visit | Three warm visits | Warm median |
| --- | ---: | --- | ---: |
| 1440 × 900 | 245.1 | 13.7, 9.7, 9.7 | 9.7 |
| 390 × 844 | 284.7 | 7.2, 11.6, 10.5 | 10.5 |

All 18 pages below returned HTTP 200 with no page errors or failed requests.
The standalone plot drew a curve and Matrix Lab computed −2 for rows 1 2 and
3 4. The original desktop only opens folders, so there is no baseline for
switching, closing or animating multiple app windows.

## Static site inventory

Paths are relative to the project directory. Direct links must also work under
the deployed `/CS-235-IntroToAI/Project%201%20-%20Christopia/` prefix.

| Section | Pages |
| --- | --- |
| Site | `index.html`, `home.html`, `tools.html` (also `#math` and `#cs`), `me.html` |
| Math | `math/plotter.html`, `math/matrix.html`, `math/latex.html` (also `?from=scanner`), `math/scanner.html` |
| CS | `cs/sorting.html`, `cs/data-structures.html`, `cs/graphs.html`, `cs/big-o.html`, `cs/regex.html` |
| Social | `social/index.html`, `social/forum.html`, `social/events.html`, `social/journal.html`, `social/friends.html` |

- Local files include `shared/styles/style.css`, 24 JavaScript files including the regex
  worker, and four fonts (Rocket Pop regular and italic, Digit Lo-Fi, Minecraft).
  The 41 images comprise 13 preview cards, ten icons including the folder, four
  badges, six desk assets, six stickers, the hero photo and the math background.
- Shared network dependencies are 98.css 0.1.21 and its pixel font on unpkg,
  and M PLUS Rounded 1c from Google Fonts. Matrix Lab and Plotter use math.js
  13.2.0 from cdnjs. Plotter and Big-O use Plotly 2.35.2 from cdn.plot.ly.
  jsDelivr supplies KaTeX 0.16.11 for LaTeX and Journal, auto-render for LaTeX,
  and Tesseract.js 5.1.1 for Scanner. OCR also fetches worker, engine and
  language data. External profile, neighbor and repository links are ordinary
  destinations. Home Server and Smart Home remain planned services.

## Stored records and locking

All keys use the `christopia:` prefix in localStorage.

| Suffixes | Values |
| --- | --- |
| `desktop` | JSON object of folder IDs to pixel coordinates `{x, y}` |
| `hits`, `sound`, `lastScan` | Decimal counter, on/off preference and raw OCR text |
| `forum`, `forum-votes`, `forum-name` | Threads with replies, votes and remembered author |
| `events`, `rsvp-name`, `guestbook` | Event array with millisecond times and RSVPs, remembered name and visitor entries |
| `journal-vault` | Salt, iteration count, encrypted password check and encrypted pages |

The journal starts locked when a vault exists. It derives an in-memory key from
the password, schedules encrypted saves after 500 ms, and flushes when hidden.
Lock now, Ctrl/Cmd+L or ten minutes of inactivity (checked every 30 seconds) ask
it to save first. If saving fails the editor stays open with a warning. A
successful lock clears the key, pages, editor, sidebar, title and search.

[The synthetic fixture](../fixtures/legacy-storage.json) contains the four
original JSON records. In a fresh test context, seed each key with
`JSON.stringify(value)`. The test password is `fixture-only`. On the baseline
I restored both folder positions, opened the thread and reply, loaded the event,
unlocked the test vault, locked it and reloaded. The journal stayed locked and
the four stored records were unchanged. No user data was read or migrated.

A0 adds test files only. Removing these baseline artifacts has no runtime effect.
