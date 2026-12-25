# Christopia 3.0 release guide

## Y • Desktop commands

On Tools, choose **Commands** beside Layouts or press **Alt + Shift + F** on the desktop or in a tool. Type one or more words. Use ↑ and ↓ to select, Enter to run and Escape to cancel. On a phone, tap a result.

- Search for `open matrix` to launch Matrix Lab.
- Search for `switch matrix` to return to an existing instance. Its desktop number appears in the result. This also restores minimized windows.
- Try `desktop 3`, `files`, `wallpaper`, `layouts` or `task manager` to go directly to a destination.

The palette uses tool metadata, desktop numbers and instance numbers. It never reads document text, Journal entries or file names. Queries are discarded on close. Ctrl/Cmd + K remains available to apps.

## Z • Prepare 3.0.0

This release brings together desktop personalization and Drive search, incremental offline updates, account and recovery controls, virtual desktops, named layouts, adaptive study plans, review history and desktop commands. Existing saved layouts and study progress keep their storage keys. The optional private server is distributed separately.

From the site directory, use Node 24, npm and the zip and unzip command-line utilities. Choose a fresh output directory for each build.

```sh
npm test
npm --prefix ../christopia-server test
npm run manifest:check
mkdir -p dist
npm run release -- dist/3.0.0
cd dist/3.0.0
shasum -a 256 -c christopia-v3.0.0.zip.sha256
unzip christopia-v3.0.0.zip -d site
```

The builder validates the public file list, archives sorted paths with normalized timestamps, extracts the ZIP and compares the result with source before writing the ZIP and checksum. Use the checksum from the same build. Keep both files outside the public site directory.

### Verify before publication

Serve the extracted site from a loopback HTTP origin. From the site directory with Playwright installed, point the tests at that origin.

```sh
export BASE_URL=http://127.0.0.1:8124/
node tests/commands.browser.mjs
node tests/workspaces.browser.mjs
node tests/study-plan.browser.mjs
node tests/release.browser.mjs
PLAYWRIGHT_BROWSER=webkit node tests/release.browser.mjs
node tests/walkthrough.browser.mjs
node tests/polish.browser.mjs
```

The walkthrough verifies an offline restart, saved documents, Journal locking and layout reset. Phone sizes are emulated. Physical devices, human collaboration, microphone hardware and live model quality remain unverified for 3.0.

### Distribution and rollback

GitHub Actions checks pull requests and pushes to main. It also supports manual runs. Download the **christopia-release** artifact from the reviewed main commit and unpack the artifact wrapper to obtain the ZIP and checksum. The workflow has read-only repository permissions. It creates no tags, public releases or deployments.

For static hosting, keep the prior verified package. Deploy only the contents of the extracted site on HTTPS at the existing path. Save open work before accepting an offline update. To roll back, restore the prior complete package including its service worker at the same path. Preserve browser storage and private server data.
