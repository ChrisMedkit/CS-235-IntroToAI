# Personal desktop and Local Drive

## Q • Set up your desktop

From Tools, open Start and choose **Desktop Preferences**. In the dialog, select a theme swatch or wallpaper thumbnail to apply it immediately. **Reset appearance** restores Glass Blue 98 and Sky Bubbles while keeping accessibility and startup preferences.

Choose **Widgets** beside Universe. Turn on the clock, calendar or focus timer, use the arrows to change their order, then choose **Done**. The timer runs silently. **Reset defaults** in the widget picker hides all three.

The browser stores appearance preferences in `christopia:controls:v1` and widget choices in `christopia:astra-widgets:v1`. The widgets work without an account.

## R • Find and preview files

Open Local Drive from Start. Select a folder and choose **Pin folder**. The Quick Access shortcut follows the folder through renames. **Unpin folder** removes the shortcut and keeps the files. The browser stores folder IDs in `christopia:drive:pinned-folders:v1`.

Try searching for a folder name and a word in a note together. **Current folder** includes descendants. Switch to **All Drive** to search across folders. Filter by type, sort by name, modification time or type, then choose **Reveal in folder** to see a result in context. Search the Recycle Bin separately.

Search considers up to 12 terms in 200 characters. It reads limited excerpts, so a match deep in a large file can be missed. Table search considers at most 100 rows and 30 columns. Journal and social records stay outside the search index.

Select a folder, matrix, table, note, plot, experiment or local image for a preview. Previews use saved data. They do not evaluate formulas or run experiments. Open the file in its tool to work with the full document.

## Verify or roll back

Run `npm test`, `npm run manifest:check` and, with Playwright and Chromium available, `node tests/desktop-qr.browser.mjs`. The browser check uses an isolated profile. Run `node tests/release.browser.mjs` for desktop and offline regressions.

To roll back the site, serve the previous verified package at the same path and accept the worker update after saving open work. These changes require no Drive database migration. Keep browser site data intact to preserve local documents.
