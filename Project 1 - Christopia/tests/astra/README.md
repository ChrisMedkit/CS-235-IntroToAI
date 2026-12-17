# Astra desktop checks

The [A0 baseline](../baseline/README.md) includes the original URLs, storage
inventory and screenshots. All checks use fresh browser contexts and synthetic
records. These notes cover the first ticket through A2.

## Repeat the checks

Run `npm test` from the project folder. To run the optional browser checks,
serve the site locally with `python3 -m http.server 8124 --bind 127.0.0.1`.
In a second terminal in the project folder, run the following commands.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium webkit
npm run test:desktop
BROWSER=webkit npm run test:desktop
```

Set `BASE_URL` if the server uses a different port or project subdirectory.
Playwright is only needed for browser checks. The site still loads its existing
math, graphing and styling dependencies from the network.

## A1 · Shared catalog

The change starts at `f1405f1`. Start, the galleries and folders use the same
13 live entries. The two planned Home services remain separate. Friends now
appears in both static fallback galleries.

All 62 Node tests passed at A1. Chromium verified Home, Social and Tools links
with scripts enabled and disabled, then the 18 standalone pages. I reviewed
the generated links against the original directory structure. The catalog
reserves a single desktop identity for Journal. It does not coordinate
standalone tabs.

## A2 · Two matrices and a plot

The change starts at `7e75bbb`. A normal launch from Tools opens one same-origin
frame per instance. The launchers keep their original destinations. Embedded
tools skip duplicate navigation, stickers, taskbars, clock timers and visit
counts. Only folder positions use the existing desktop storage key.

[Desktop with three windows](tools-desktop.png) · [Phone with the plot active](tools-phone.png)

- All 64 Node tests passed with no skips. Chromium 160.0.8195.19 and WebKit 27.2
  passed both the 1440 × 900 mouse and 390 × 844 emulated touch journeys, plus
  the unavailable-shell and delayed-start checks. Both ran locally under the
  project’s encoded Pages subpath.
- The browser journey computes determinants −2 and 10 in separate matrices,
  changes a sine curve to a cosine, closes the first matrix, verifies the
  other result and plot, then launches a third matrix from Start. It checks
  keyboard launch, dragging, frame focus, standalone navigation, phone stacking,
  folder bookmarks, the visitor counter and all four original fixture records.
- I inspected the window layouts and checked resizing from 1280 to 900, 320,
  1024 and 1440 pixels with edits in place. The result and curve survived.
  All 18 direct pages loaded again. The test journal reopened locked.
- Early tests found a premature form submit, a WebKit folder measurement issue
  and a covered CS bookmark. After the fixes, the delayed Compute check,
  saved-position check and in-page navigation all passed.
- Firefox 162 could not find its temporary profile. A separate Firefox 144
  build stalled before navigation. Neither counts as a pass. No physical
  phone was used.

Using the A0 Mac, browser and timing method, the first desktop load took
298.3 ms and warm visits took 11.2, 9.8 and 11.9 ms. Emulated phone loads
took 215.7 ms on first visit and 6.8, 16.6 and 7.0 ms warm. These are local
desktop startup measurements with no apps open. The full Release A benchmark
and subsequent milestones remain outstanding.

## Limits and rollback

A new tab opens the standalone tool with its defaults. Closing a window or
leaving Tools discards that window's edits. Save documents elsewhere before
closing a session. No saved data is migrated. Reverting A2 restores direct
navigation. Revert A1 next to restore the previous catalog. Removing A0 only
removes test artifacts.
