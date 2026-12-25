> Historical guide for 2.0. The one-time publisher has been retired. See the [3.0 release guide](release-yz.md) for the current workflow.

# Christopia 2.0.0 • Installation and recovery

## Run the static site

The [hosted site](https://chrismedkit.github.io/CS-235-IntroToAI/Project%201%20-%20Christopia/) needs no installation. For a local copy, use the **christopia-v2.0.0.zip** asset from [GitHub Releases](https://github.com/ChrisMedkit/CS-235-IntroToAI/releases) once published. Download its matching checksum into the same folder. The release asset contains the public site only. The optional private server is in the source repository.

On macOS or Linux with Python 3, run these commands in the download folder. On Linux, `sha256sum -c` also works for the first step. Stop if the checksum fails.

```sh
shasum -a 256 -c christopia-v2.0.0.zip.sha256
unzip christopia-v2.0.0.zip -d christopia-2
cd christopia-2
python3 -m http.server 8124 --bind 127.0.0.1
```

Open [local Home](http://127.0.0.1:8124/home.html). Keep the same browser profile, hostname and port to retain access to local data. Use HTTP on loopback or HTTPS on a static host. Opening an HTML file directly skips service worker support.

## Scan without a connection

Open Tools once while connected and allow the offline installation to finish. Reload Tools offline to confirm readiness. Open Notes Scanner, select an image with printed English text and scan. The browser runs the bundled Tesseract worker, WebAssembly engine and English model locally. Review OCR output before saving or exporting it. Handwriting and equations can produce errors. If offline startup fails, reconnect, allow storage for this site, reload and accept any pending update after saving your work.

## Recover an experiment

1. On a private device, sign in through Home → Online → Experiments. Check **Save unsent drafts on this device** before editing. This is off by default.
2. Reopen the same browser profile after an interruption. Reconnect to the same server and sign in with the same username. For shared work, reopen the experiment so the server can verify owner or editor rights.
3. Choose **Restore** to review your local edits or **Discard** to remove the recovery copy. Restoring does not publish anything. Save explicitly when ready.
4. If somebody saved a newer revision, save a Drive copy first if you want both versions. Choose the server version or deliberately overwrite it with your own.

Recovery stores valid edits in unencrypted browser storage, including one local draft slot and a separate slot per shared experiment. Signing out leaves opted-in drafts on the device. Turn recovery off to remove this account's copies on this browser and server. Do not enable it on shared computers. Access checks in the app cannot protect against a person with access to the browser's storage. Revocation cannot remotely erase data on a disconnected device. For important work, keep a separate export. Clearing site data, private browsing, incomplete input or a full disk can prevent recovery.

## Optional server and two-person rehearsal

Follow the [server setup](../../christopia-server/README.md) from the source checkout. For the local site above, use the exact allowed origin `http://127.0.0.1:8124`. Keep the server on loopback. Use a temporary private data directory outside the repository. Enable invitations only for the rehearsal and provision two single-use codes following the [Online guide](../../christopia-server/docs/online.md). Keep the Home bearer token private.

Use two separate browser profiles on the server machine. Each participant registers their own test account. One invites the other and the recipient accepts. The owner publishes a transform in Experiments, grants Editor and sends the reference. The editor opens it in Messenger. Change a scale factor, save and confirm the other profile sees the new revision. Repeat in reverse. Try the recovery steps above while the owner advances the revision. Export LaTeX and check the matrix. Revoke access and verify the editor can no longer open the experiment. Disable invitations after the session.

A second computer's loopback address points to itself. Testing from a second machine requires a separately authorized private connection to the same server. Keep the existing network restrictions in place. For voice checks, use a browser with installed local speech support. Speak a synthetic sentence into Dictate, verify it appears without sending, and check that Stop and minimize end speech. Unsupported devices can use text.

## Back up and roll back

Use the [server recovery guide](release-mn.md#recover-the-private-server) for synced files and Online accounts. Back up before changing the server. Restore to a clean directory and verify with a test sign-in before switching data directories. Browser-only drafts, local photos and unsynced work are outside the server backup.

To roll back a static deployment, save drafts and export important files, then restore the previous verified package at the same URL including its matching service worker. Close older tabs and reload after activation. Keep browser data intact. A previous version may be unable to read new recovery drafts.

## Release process

The pull request workflow checks site and server tests, verifies the offline manifest and compares the public package with source files. Merging the same-repository branch `christopia/release-2` into `main` triggers a fresh check of the merge commit. After success a separate job targets that commit for tag `v2.0.0` and publishes the site ZIP and SHA-256 checksum. It skips existing tags and releases. Check the merged workflow run and release assets before announcing availability. The static deployment and the optional server remain separate.
