# Christopia K and L

These releases build on the tree integrated by [PR #17](https://github.com/ChrisMedkit/CS-235-IntroToAI/pull/17). The website remains usable without a server.

## K • Shared calendar

Open Home → Online → Sharing → Events after signing in with an [Online account](../../christopia-server/docs/online.md). Select a friend and a day. Use the selected date in the form, check the time and send the invitation. The recipient can choose Going, Maybe or Declined. Refresh to see the latest reply. The sender can revoke the invitation.

Use the arrow keys to move by day or week, Page Up and Page Down to change months, and Enter to select. The agenda can show a day, month or all invitations. Date-only records retain their calendar date across time zones. Timed invitations display in the viewer's local time.

Each invitation goes to one friend. The server requires an active mutual friendship. The calendar does not publish an account's schedule or connect to an external calendar.

## L • Study sessions

Open Home → Assistant. Choose a practice topic, check an answer, reveal hints and move to the next problem. This works offline. Dictation fills the input for review. Speech controls require browser support for local processing and stop when the window is minimized. Devices with only remote voices or recognition can use text.

For optional model answers, start a local Ollama instance with an installed model. We tested `qwen2.5:1.5b`. Set `CHRISTOPIA_AI_MODEL` to the installed name when starting [Christopia Server](../../christopia-server/README.md). Configure the exact website origin and a private Home token. Enter the server address and Home token in Assistant, enable local AI and connect. Disconnect to clear the in-memory connection.

With no documents selected, the model provides general tutoring and can make mistakes. With selected documents, the server checks quotes against the cited excerpts and uses word overlap to reject unrelated results. This can reject relevant paraphrases. It cannot prove that a passage answers the question. Review the excerpts before relying on them.

## Reproducing the checks

Follow the [browser setup](release-a.md), then run these commands in the website directory. The live test needs the local model running. The cross-engine test needs both Chromium and WebKit.

```sh
npm test
(cd ../christopia-server && npm test)
node tests/walkthrough.browser.mjs
node tests/calendar.browser.mjs
node tests/cross-device.browser.mjs
node tests/tutor.browser.mjs
CHRISTOPIA_AI_MODEL=qwen2.5:1.5b node tests/assistant-live.browser.mjs
node scripts/generate-offline-manifest.mjs --check
```

On macOS, if Firefox cannot create its profile directory, run the browser checks with a temporary CoreFoundation home. Keep the ordinary home unchanged so Playwright can locate the installed browser.

```sh
ffhome=$(mktemp -d /tmp/christopia-firefox.XXXXXX)
mkdir -p "$ffhome/Downloads" "$ffhome/Library/Application Support/Firefox" "$ffhome/Library/Caches/Firefox"
CFFIXED_USER_HOME="$ffhome" PLAYWRIGHT_BROWSER=firefox node tests/desktop.browser.mjs
CFFIXED_USER_HOME="$ffhome" PLAYWRIGHT_BROWSER=firefox node tests/release.browser.mjs
```

The walkthrough closes Chromium and reopens the same temporary profile offline. Cross-engine checks use isolated desktop and emulated phone profiles on one computer. Physical device testing remains open. Speech tests simulate local and remote browser capabilities.

## Rollback

Revert the website, matching service worker and server changes together. Restart the optional server and reload the website after the older worker activates. No database reset is required. Earlier clients omit attendance information.

## Verification on December 18, 2026

All 369 website tests and 32 server tests passed. The 47 checks in `tests/release.browser.mjs` passed in each of Chromium, Firefox and WebKit. The first runs exposed timing assumptions around worker cancellation, resizing and the Recycle Bin count. The suite now delays worker delivery for cancellation, observes layout stability and verifies that restoration returns the document to My Drive. Firefox also passed all eight Universe navigation checks.

Chromium passed the continuous walkthrough, calendar UI, tutor, live model, offline upgrade and 16 narrow layout checks. The cross-engine journey confirmed a friend could respond to an invitation, a third account could not, and the owner could recover an encrypted journal in a clean WebKit profile.

A temporary Ollama server answered arithmetic and located the mirror diameter in a synthetic note. It initially attributed an unrelated geography answer to a study-room note. After quote validation, it declined that question. An initial incorrect graph explanation prompted the addition of a separate built-in answer key. On retest, the model correctly explained BFS. The temporary server was stopped and its model files removed after verification.
