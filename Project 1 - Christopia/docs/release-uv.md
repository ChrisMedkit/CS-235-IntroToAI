# Workspaces and study plans

## U • Arrange tools across four desktops

On Tools, choose a numbered workspace above the desktop. The count beside each number includes minimized windows. To move a tool, focus its window and choose a destination in the Move menu. Switch to that desktop to continue. Task Manager lists windows across all desktops and can take you directly to one.

The taskbar, window cycling and Show Desktop act on the current desktop. Moving or switching keeps the same open document in memory. **Save edits to Drive before reloading.** Session restore remembers workspace assignments, the selected desktop, window positions and saved file references. It does not save unsaved text. Older sessions open on Desktop 1. Private Journal reopens locked.

On a wide screen with a mouse or trackpad, use the six snap buttons or drag a title bar to a side or corner. For a four-pane layout, place one window in each corner. The contents scroll within smaller panes. On phones, switch and move windows using the same toolbar while windows stack vertically.

## V • Plan a week of practice

In Assistant, find Adaptive Study Plan below Guided Practice. Select topics, set a daily goal and choose **Start Next Recommended**. The goal is limited to the number of available problems. Each distinct correct solution counts once per local day. Mistakes and hints bring problems back sooner for review. The next seven days update as you practice.

Practice works offline after the site finishes caching. Progress stays in memory by default. **Remember study plan locally** stores topic and problem IDs, settings, dates and counts in this browser under `christopia.studyPlan.v1`. Anyone using the same browser profile can see saved progress. Uncheck the option to remove the saved copy or use **Reset / Forget** to also clear the current plan.

Optional coaching requires a connected, opted-in Local Home AI server. Review the summary and choose **Coach with Local AI** to send the selected topic labels, goal, today's solved count and accumulated mistake and hint counts. The request excludes student responses, answer keys and Drive excerpts. The local tutor still checks answers.

## Verification

Run `npm test` and `npm run manifest:check` from the site directory. With Playwright and its browsers installed, run `node tests/workspaces.browser.mjs` and `node tests/study-plan.browser.mjs`. Set `PLAYWRIGHT_BROWSER=webkit` to repeat on WebKit. The coaching browser test uses a simulated endpoint to inspect request contents without a model or real account.
