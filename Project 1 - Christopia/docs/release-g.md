# Release G • Shared experiments

[PR #13](https://github.com/ChrisMedkit/CS-235-IntroToAI/pull/13) starts from `519cbcb`. The baseline passed 292 website tests and 24 server tests.

## Try it with two accounts

Use the [local server](../../christopia-server/README.md) with the [Online account setup](../../christopia-server/docs/online.md). Keep the server and site directories together because the server imports the site's record validators and lab catalogs. For local testing, open two browser profiles on the same computer, sign in separately and accept a friend invitation. The server listens on loopback. Public hosting of the static site alone does not connect users on different computers.

1. Open Online from Home and select Experiments. Try a 3D transformation with the following input. The cube should double in width and triple in height. Its volume increases by a factor of six.

   ```text
   2 0 0
   0 3 0
   0 0 1
   ```

2. Save a copy to Drive. Publish the shared experiment, choose the friend as an editor and send the reference. Drive keeps an independent local copy.
3. In the other profile, refresh Messages and open the experiment. Change the last diagonal entry to 2 and save. Check that both accounts show the new revision and a volume factor of twelve.
4. Take the editor offline and save another change. Keep the tab open. Reconnect and check that both accounts reach the same revision. Repeat with an intervening owner save to test conflict resolution. Compare both versions before choosing which one to keep.
5. Request an explanation for the saved revision using the optional [local AI service](../../christopia-server/docs/ai.md) and its separate Home token. The request includes the title, revision and one excerpt of up to 800 characters. The computed summary and LaTeX export work without a model.
6. Revoke the editor's access. Check that the experiment disappears on refresh and that opening the old message cannot restore access.

## Data and limits

The server stores shared matrices, notes and Math Lab or CS Lab settings in `online.json`. Messenger carries an ID. The server checks friendship and role on access. Viewers can read the experiment and its history. Editors can save revisions. Only the owner manages grants. Removing a friendship clears grants. Revocation stops future access but cannot erase previous downloads, Drive copies or information already displayed offline.

The active client polls every two seconds. Presence can linger for up to five minutes after the last heartbeat. The server retains up to 50 revisions per experiment and supports up to 500 experiments. Offline saves are queued in memory. Closing or reloading the page can lose unsent changes. Save a Drive copy before leaving if you need to preserve a draft.

## Verification and rollback

Run `npm test` in both project directories. With Playwright and Chromium installed, run `node tests/experiments.browser.mjs` from the site directory for the synthetic account, permission and reconnect checks. The AI integration test uses a controlled model response through the real HTTP handler. It checks the data boundary and report generation without evaluating live model quality.

For rollback, stop the server and preserve its private data directory outside the repository. Revert the Release G changes together in the site and server. Restore the prior service worker with the site and close old tabs before reopening. Retain the original online data for recovery. The older interface cannot access shared experiments.

## December 18 verification

All 330 website tests and 29 server tests passed. Chromium completed the two-account walkthrough in `node tests/experiments-ui.browser.mjs`. The downloaded LaTeX contained the final matrix and the test model's explanation. The phone check in `node tests/experiments-phone.browser.mjs` passed in Chromium and WebKit at 390 × 844 with touch emulation. It covered keyboard and touch navigation, stacked controls, minimize and restore, and clearing private content on logout. Both engines also downloaded a sample matrix report. Physical phones, live inference and LaTeX compilation were outside this run.
