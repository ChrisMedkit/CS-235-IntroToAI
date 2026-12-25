# Named layouts and study history

## W • Save a workspace layout

Open the tools you want, arrange them across desktops and select **Layouts** in the Tools toolbar. Enter a name such as “Linear algebra” and choose **Save layout**. The saved list shows the tools and desktop numbers. Save under an existing name to replace it after confirmation.

Choose **Apply** to restore the active desktop, window placement, snap modes and minimized windows. If several windows use the same app, Christopia matches them in opening order. It opens missing tools with their usual startup state and leaves extra windows open. A disabled tool can be skipped. Phones keep their stacked layout.

Save documents to Drive separately. Layouts store no document IDs or contents. Anyone using the same browser profile can see layout names and tool choices. This browser can keep 12 layouts of up to 32 windows each under `christopia:layouts:v1`. **Delete** removes only the selected layout.

## X • Review your practice

In Assistant, expand **Progress and review history** in the Adaptive Study Plan. Each bar counts distinct problems solved at least once across the full topic bank. A repeated solution adds a history entry without increasing that count. The daily goal still counts distinct solutions for today in selected topics.

The review queue includes problems scheduled for today or earlier. Select **Practice** beside a due problem or a previous answer or hint to reopen that question in Guided Practice. Each attempt starts fresh.

History shows the latest 100 valid answers and hints, newest first. Entries contain a local calendar date, problem ID and outcome. Typed answers stay out of the log. Older study plans retain their totals and start with an empty log.

By default, history lasts until you leave or reload Assistant. **Remember study plan locally** also saves history in `christopia.studyPlan.v1`. Uncheck it to remove the saved copy. **Reset / Forget** clears the plan and history together. Coaching continues to use aggregate counts and selected topics only.

## Check the release

Run `npm test` and `npm run manifest:check` in the site directory. With Playwright installed, run `node tests/workspaces.browser.mjs` and `node tests/study-plan.browser.mjs`. Repeat with `PLAYWRIGHT_BROWSER=webkit` for WebKit.
