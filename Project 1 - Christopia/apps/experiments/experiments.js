// Collaborative Experiments Online tab controller for Christopia.
// Integrates local drafts (math-lab transform default, matrix, note), Drive storage,
// real-time sync with conflict resolution, presence, history, report UI, and friend sharing.

import { createExperimentEditor } from "./experiment-editor.js";
import { createExperimentReport } from "./experiment-report-ui.js";
import { createExperimentSync } from "./experiment-sync.js";
import { createExperimentRecovery, normalizeServerOrigin } from "./experiment-recovery.js";
import { generateMutationId } from "../../shared/utilities/guards.js";
import {
  listDriveExperiments,
  readDriveExperiment,
  saveDriveCopy,
  experimentMessage,
  validateSharedRecord,
} from "./experiment-records.js";

function createDefaultLabDraft() {
  return {
    version: 1,
    type: "experiment",
    data: {
      appId: "math-lab",
      state: {
        category: "math",
        labId: "transform",
        input: "2 0 0\n0 1 0\n0 0 1",
        seed: 0,
        index: 12,
      },
    },
  };
}

function createDefaultMatrixDraft() {
  return {
    version: 1,
    type: "matrix",
    data: {
      text: "2 0 0\n0 1 0\n0 0 1",
      op: "rref",
    },
  };
}

function createDefaultNoteDraft() {
  return {
    version: 1,
    type: "note",
    data: {
      text: "Experiment notes",
    },
  };
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(props)) {
    if (val === undefined || val === null) continue;
    if (key === "className") {
      node.className = val;
    } else if (key.startsWith("aria") || key === "role" || key === "for") {
      const attrName = key === "for" ? "for" : key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      node.setAttribute(attrName, String(val));
    } else {
      node[key] = val;
    }
  }
  for (const child of children) {
    if (child !== undefined && child !== null && child !== false) {
      node.append(child);
    }
  }
  return node;
}

function formatTimestamp(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toLocaleString();
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toLocaleString() : value;
  }
  return "";
}

/**
 * Mount the Collaborative Experiments Online tab inside `root`.
 * @param {{
 *   root: HTMLElement,
 *   client: { request: (action: string, body?: object) => Promise<any> },
 *   notify?: (message: string) => void,
 *   refresh?: () => Promise<any> | any,
 *   getBaseUrl?: () => string,
 *   recoveryStorage?: Storage | null,
 *   onAuthExpired?: (info: { error?: string }) => void,
 * }} options
 */
export function createExperiments({
  root,
  client,
  notify,
  refresh,
  getBaseUrl,
  recoveryStorage,
  onAuthExpired,
} = {}) {
  if (!root || typeof root.append !== "function") {
    throw new TypeError("createExperiments requires a valid root element.");
  }
  if (!client || typeof client.request !== "function") {
    throw new TypeError("createExperiments requires a client with a request() method.");
  }

  let destroyed = false;
  let suspended = false;
  let sessionGen = 0;
  let docGen = 0;
  let listGen = 0;
  let driveListGen = 0;
  let historyGen = 0;
  let openGen = 0;
  let editGen = 0;

  let currentUsername = "";
  let friends = [];
  let driveItems = [];
  let sharedItems = [];
  let historyItems = [];

  let mode = "draft"; // "draft" | "shared"
  let isDirty = false;
  let hadPending = false;
  let pendingSaveMeta = null;
  let activeSaveDepth = 0;
  let editBaseRevision = null;
  let lastEditorRevision = null;
  let lastEditorId = null;
  let lastReportedRevision = null;
  let lastReportedId = null;
  let lastSharedId = null;
  let pendingRecovery = null;
  let recoveryError = "";
  let lastNotifiedRecoveryError = "";

  let sync = null;
  const recovery = createExperimentRecovery({ storage: recoveryStorage });
  const listenerController = new AbortController();
  const { signal } = listenerController;

  function getServerOrigin() {
    const raw = typeof getBaseUrl === "function" ? getBaseUrl() : "";
    return normalizeServerOrigin(raw);
  }

  function safeNotify(msg) {
    if (destroyed || typeof notify !== "function") return;
    notify(msg ? String(msg) : "");
  }

  function safeRefresh() {
    if (destroyed || typeof refresh !== "function") return Promise.resolve();
    return Promise.resolve(refresh());
  }

  // ---------- Build DOM ----------
  const container = el("div", { className: "exp-root" });

  // Top Header & Title / Save / Publish Toolbar
  const headerPanel = el("section", { className: "exp-panel" });
  const heading = el("h3", { className: "exp-heading" }, "Collaborative Experiments");

  const titleInput = el("input", {
    id: "exp-title",
    type: "text",
    className: "exp-input",
    placeholder: "Experiment title",
    maxLength: 120,
    ariaLabel: "Experiment title",
  });
  const titleField = el(
    "div",
    { className: "exp-field" },
    el("label", { className: "exp-label", for: "exp-title" }, "Title"),
    titleInput,
  );

  const newLabBtn = el("button", { type: "button", className: "exp-btn" }, "New Math Lab");
  const newMatrixBtn = el("button", { type: "button", className: "exp-btn" }, "New Matrix");
  const newNoteBtn = el("button", { type: "button", className: "exp-btn" }, "New Note");
  const driveSaveBtn = el(
    "button",
    { id: "exp-drive-save", type: "button", className: "exp-btn" },
    "Save Copy to Drive",
  );
  const createSharedBtn = el(
    "button",
    { id: "exp-create", type: "button", className: "exp-btn exp-btn--primary" },
    "Publish Shared",
  );
  const saveSharedBtn = el(
    "button",
    { id: "exp-save", type: "button", className: "exp-btn exp-btn--primary" },
    "Save Shared",
  );

  const draftActions = el(
    "div",
    { className: "exp-row exp-actions" },
    newLabBtn,
    newMatrixBtn,
    newNoteBtn,
    driveSaveBtn,
    createSharedBtn,
    saveSharedBtn,
  );

  const statusTextEl = el("span", { className: "exp-status-text" }, "Local draft");
  const presenceGroup = el("div", { className: "exp-pill-group" });
  const statusBar = el(
    "div",
    { id: "exp-status", className: "exp-status-bar", role: "status", ariaLive: "polite" },
    statusTextEl,
    presenceGroup,
  );

  const recoveryCheckbox = el("input", {
    id: "exp-recovery-enable",
    type: "checkbox",
    className: "exp-checkbox",
    disabled: true,
  });
  const recoveryLabel = el(
    "label",
    { className: "exp-recovery-label", for: "exp-recovery-enable" },
    recoveryCheckbox,
    "Save unsent drafts on this device",
  );
  const recoveryPrivacyEl = el(
    "p",
    { className: "exp-muted exp-recovery-privacy" },
    "Privacy: When enabled, unsaved edits are stored unencrypted in this browser's localStorage (scoped by server, user, and experiment; no auth tokens are saved). Do not enable on shared or public browsers.",
  );
  const recoveryErrorEl = el(
    "p",
    { id: "exp-recovery-error", className: "exp-recovery-error", role: "alert", hidden: true },
    "",
  );
  const recoveryControls = el(
    "div",
    { className: "exp-recovery-controls" },
    recoveryLabel,
    recoveryPrivacyEl,
    recoveryErrorEl,
  );

  headerPanel.append(
    heading,
    el("div", { className: "exp-row" }, titleField),
    draftActions,
    statusBar,
    recoveryControls,
  );

  // Recovery Offer Banner
  const recoveryMessageEl = el("span", { className: "exp-recovery-message" }, "");
  const recoveryRestoreBtn = el(
    "button",
    { id: "exp-recovery-restore", type: "button", className: "exp-btn exp-btn--primary exp-btn--sm" },
    "Restore Draft",
  );
  const recoveryDiscardBtn = el(
    "button",
    { id: "exp-recovery-discard", type: "button", className: "exp-btn exp-btn--sm" },
    "Discard Draft",
  );
  const recoveryBanner = el(
    "div",
    { id: "exp-recovery-banner", className: "exp-recovery-banner", hidden: true },
    recoveryMessageEl,
    el("div", { className: "exp-row" }, recoveryRestoreBtn, recoveryDiscardBtn),
  );

  // Conflict Resolution Banner
  const conflictMessageEl = el(
    "span",
    {},
    "Revision conflict detected. Choose how to resolve your pending changes:",
  );
  const resolveLocalBtn = el(
    "button",
    { type: "button", className: "exp-btn exp-btn--primary exp-btn--sm" },
    "Keep Mine (Overwrite)",
  );
  const resolveRemoteBtn = el(
    "button",
    { type: "button", className: "exp-btn exp-btn--sm" },
    "Use Server Version",
  );
  const conflictBanner = el(
    "div",
    { className: "exp-conflict-banner", hidden: true },
    conflictMessageEl,
    el("div", { className: "exp-row" }, resolveLocalBtn, resolveRemoteBtn),
  );

  // Sidebar: Drive + Shared Lists
  const refreshDriveBtn = el(
    "button",
    { type: "button", className: "exp-btn exp-btn--sm" },
    "Refresh",
  );
  const driveListEl = el("ul", { className: "exp-list" });
  const driveEmptyEl = el("p", { className: "exp-muted" }, "No Drive experiments found.");
  const drivePanel = el(
    "section",
    { className: "exp-panel" },
    el(
      "div",
      { className: "exp-panel-header" },
      el("h4", { className: "exp-subheading" }, "Drive Experiments"),
      refreshDriveBtn,
    ),
    driveListEl,
    driveEmptyEl,
  );

  const refreshSharedBtn = el(
    "button",
    { type: "button", className: "exp-btn exp-btn--sm" },
    "Refresh",
  );
  const sharedListEl = el("ul", { className: "exp-list" });
  const sharedEmptyEl = el("p", { className: "exp-muted" }, "No shared experiments yet.");
  const sharedPanel = el(
    "section",
    { className: "exp-panel" },
    el(
      "div",
      { className: "exp-panel-header" },
      el("h4", { className: "exp-subheading" }, "Shared Experiments"),
      refreshSharedBtn,
    ),
    sharedListEl,
    sharedEmptyEl,
  );

  // Sharing Controls (Owner)
  const friendSelect = el("select", {
    id: "exp-friend",
    className: "exp-select",
    ariaLabel: "Select friend",
  });
  const roleSelect = el(
    "select",
    { id: "exp-role", className: "exp-select", ariaLabel: "Select role" },
    el("option", { value: "viewer" }, "Viewer"),
    el("option", { value: "editor" }, "Editor"),
  );
  const shareBtn = el(
    "button",
    { id: "exp-share", type: "button", className: "exp-btn exp-btn--primary" },
    "Share and send",
  );
  const revokeBtn = el(
    "button",
    { id: "exp-revoke", type: "button", className: "exp-btn exp-btn--danger" },
    "Revoke",
  );
  const grantsListEl = el("div", { className: "exp-pill-group" });

  const sharingPanel = el(
    "section",
    { className: "exp-panel exp-section" },
    el("h4", { className: "exp-subheading" }, "Collaborators & Sharing"),
    el(
      "div",
      { className: "exp-row" },
      el(
        "div",
        { className: "exp-field" },
        el("label", { className: "exp-label", for: "exp-friend" }, "Friend"),
        friendSelect,
      ),
      el(
        "div",
        { className: "exp-field" },
        el("label", { className: "exp-label", for: "exp-role" }, "Role"),
        roleSelect,
      ),
    ),
    el("div", { className: "exp-row exp-actions" }, shareBtn, revokeBtn),
    grantsListEl,
  );

  // Editor & Report Hosts
  const editorHost = el("div", { className: "exp-editor-host" });
  const editorPanel = el("section", { className: "exp-panel" }, editorHost);

  const reportHost = el("div", { className: "exp-report-host" });
  const reportPanel = el("section", { className: "exp-panel" }, reportHost);

  // History Panel
  const loadHistoryBtn = el(
    "button",
    { type: "button", className: "exp-btn exp-btn--sm" },
    "Load History",
  );
  const historyListEl = el("ul", { className: "exp-list" });
  const historyEmptyEl = el("p", { className: "exp-muted" }, "No revision history loaded.");
  const historyPanel = el(
    "section",
    { className: "exp-panel exp-section" },
    el(
      "div",
      { className: "exp-panel-header" },
      el("h4", { className: "exp-subheading" }, "Revision History"),
      loadHistoryBtn,
    ),
    historyListEl,
    historyEmptyEl,
  );

  const sidebar = el("div", { className: "exp-sidebar" }, drivePanel, sharedPanel, sharingPanel);
  const workspace = el(
    "div",
    { className: "exp-workspace" },
    editorPanel,
    reportPanel,
    historyPanel,
  );
  const splitGrid = el("div", { className: "exp-split" }, sidebar, workspace);

  container.append(headerPanel, recoveryBanner, conflictBanner, splitGrid);
  root.append(container);

  function reportRecoveryFailure(message) {
    recoveryError = message;
    if (lastNotifiedRecoveryError !== message) {
      lastNotifiedRecoveryError = message;
      safeNotify(message);
    }
  }

  function clearRecoveryFailure() {
    recoveryError = "";
    lastNotifiedRecoveryError = "";
  }

  function formatSaveDraftError(reason) {
    if (reason === "STORAGE_ERROR") {
      return "Local draft recovery failed: browser storage is full or unavailable. Unsent edits remain in the editor only.";
    }
    if (reason === "INVALID_TITLE") {
      return "Local draft recovery failed: title is invalid or too long. Unsent edits remain in the editor only.";
    }
    return `Local draft recovery failed (${reason || "error"}). Unsent edits remain in the editor only.`;
  }

  function persistCurrentDraft() {
    if (destroyed || !currentUsername || !isDirty) return false;
    const origin = getServerOrigin();
    if (!recovery.isOptedIn({ origin, username: currentUsername })) return false;
    let record;
    try {
      record = validateSharedRecord(editor.getRecord());
    } catch {
      return false;
    }
    let result;
    if (mode === "shared") {
      const snap = sync?.getState()?.snapshot;
      const expId = snap?.id || lastSharedId;
      if (!expId || snap?.role === "viewer") return false;
      const baseRev = editBaseRevision !== null ? editBaseRevision : snap?.revision;
      if (!Number.isSafeInteger(baseRev) || baseRev < 1) return false;
      result = recovery.saveDraft({
        origin,
        username: currentUsername,
        kind: "shared",
        experimentId: expId,
        title: titleInput.value,
        record,
        editBaseRevision: baseRev,
      });
    } else {
      result = recovery.saveDraft({
        origin,
        username: currentUsername,
        kind: "local",
        experimentId: "local",
        title: titleInput.value,
        record,
        editBaseRevision: null,
      });
    }
    if (!result?.ok) {
      reportRecoveryFailure(formatSaveDraftError(result?.reason));
      return false;
    }
    clearRecoveryFailure();
    return true;
  }

  function checkLocalRecoveryOffer() {
    pendingRecovery = null;
    if (destroyed || !currentUsername || mode !== "draft" || isDirty) return;
    const origin = getServerOrigin();
    if (!recovery.isOptedIn({ origin, username: currentUsername })) return;
    const draft = recovery.loadDraft({
      origin,
      username: currentUsername,
      kind: "local",
      experimentId: "local",
    });
    if (draft) {
      pendingRecovery = { kind: "local", experimentId: "local", draft };
    }
  }

  // ---------- Child Modules ----------
  const editor = createExperimentEditor({
    root: editorHost,
    onDirty() {
      if (destroyed) return;
      pendingRecovery = null;
      editGen += 1;
      isDirty = true;
      persistCurrentDraft();
      renderStatusAndControls();
    },
    notify: safeNotify,
  });

  const reportUi = createExperimentReport({
    root: reportHost,
    notify: safeNotify,
    getBaseUrl,
  });

  // ---------- Sync Controller ----------
  function ensureSync() {
    if (sync) return sync;
    sync = createExperimentSync({
      client,
      onChange: handleSyncChange,
    });
    if (suspended) {
      sync.suspend();
    }
    return sync;
  }

  function handleSyncChange(syncState) {
    if (destroyed) return;
    const snap = syncState?.snapshot || null;

    if (syncState.status === "auth_expired") {
      // Preserve any opted-in local recovery draft on session expiry (do NOT call recovery.clearDraft).
      docGen += 1;
      historyGen += 1;
      mode = "draft";
      isDirty = false;
      hadPending = false;
      pendingSaveMeta = null;
      pendingRecovery = null;
      editBaseRevision = null;
      lastEditorRevision = null;
      lastEditorId = null;
      lastSharedId = null;
      lastReportedRevision = null;
      lastReportedId = null;
      historyItems = [];
      titleInput.value = "";
      editor.clear();
      editor.setReadOnly(false);
      reportUi.clear();
      renderHistoryList();
      renderStatusAndControls(syncState);
      safeNotify(
        syncState.error ||
          "Session expired. Opted-in local recovery drafts were preserved — sign in again.",
      );
      if (typeof onAuthExpired === "function") {
        try {
          onAuthExpired({ error: syncState.error });
        } catch {
          // Ignore callback errors.
        }
      }
      return;
    }

    if (syncState.status === "revoked") {
      if (lastSharedId && currentUsername) {
        recovery.clearDraft({
          origin: getServerOrigin(),
          username: currentUsername,
          kind: "shared",
          experimentId: lastSharedId,
        });
      }
      docGen += 1;
      historyGen += 1;
      mode = "draft";
      isDirty = false;
      hadPending = false;
      pendingSaveMeta = null;
      pendingRecovery = null;
      editBaseRevision = null;
      lastEditorRevision = null;
      lastEditorId = null;
      lastSharedId = null;
      lastReportedRevision = null;
      lastReportedId = null;
      historyItems = [];
      titleInput.value = "";
      editor.clear();
      editor.setReadOnly(false);
      reportUi.clear();
      renderHistoryList();
      renderStatusAndControls(syncState);
      safeNotify(syncState.error || "Experiment access has been revoked.");
      return;
    }

    if (snap) {
      mode = "shared";
      lastSharedId = snap.id;
      editor.setReadOnly(snap.role === "viewer");

      // Update title if user is not actively editing dirty state or input is empty.
      if (!isDirty || !titleInput.value.trim()) {
        titleInput.value = snap.title;
      }

      // Report UI updates on saved revision only.
      if (lastReportedId !== snap.id || lastReportedRevision !== snap.revision) {
        lastReportedId = snap.id;
        lastReportedRevision = snap.revision;
        reportUi.setSnapshot(snap);
      }

      // Distinguish a successful pending flush from a validation/non-retryable rejection.
      const pendingCleared = hadPending && syncState.pending === null && syncState.status === "live";
      const pendingRejected = pendingCleared && Boolean(syncState.error);
      const pendingFlushed = pendingCleared && !syncState.error;

      if (pendingRejected) {
        pendingSaveMeta = null;
        if (activeSaveDepth === 0) {
          safeNotify(syncState.error);
        }
      } else if (pendingFlushed) {
        const matchesPendingSave = Boolean(
          pendingSaveMeta &&
            pendingSaveMeta.docGen === docGen &&
            pendingSaveMeta.experimentId === snap.id,
        );
        const hasNewerEdits = !matchesPendingSave || editGen !== pendingSaveMeta.editGen;
        pendingSaveMeta = null;

        if (matchesPendingSave) {
          editBaseRevision = snap.revision;
        }
        lastEditorId = snap.id;
        lastEditorRevision = snap.revision;

        if (!hasNewerEdits) {
          isDirty = false;
          editor.setRecord(snap.record);
          if (currentUsername) {
            recovery.clearDraft({
              origin: getServerOrigin(),
              username: currentUsername,
              kind: "shared",
              experimentId: snap.id,
            });
          }
        } else {
          persistCurrentDraft();
        }
        if (activeSaveDepth === 0) {
          safeNotify(
            hasNewerEdits
              ? `Synced revision ${snap.revision}. Unsaved newer edits preserved.`
              : `Synced revision ${snap.revision}.`,
          );
        }
      } else if (
        !isDirty &&
        syncState.pending === null &&
        syncState.status !== "conflict" &&
        !syncState.error &&
        (lastEditorId !== snap.id || lastEditorRevision !== snap.revision)
      ) {
        // Preserve dirty edits during polls; only update editor when clean.
        editBaseRevision = snap.revision;
        lastEditorId = snap.id;
        lastEditorRevision = snap.revision;
        editor.setRecord(snap.record);
      }
    }

    hadPending = Boolean(syncState.pending);
    renderStatusAndControls(syncState);
  }

  // ---------- Rendering Helpers ----------
  function renderStatusAndControls(syncState = sync ? sync.getState() : null) {
    if (destroyed) return;
    const snap = mode === "shared" ? syncState?.snapshot || null : null;
    const status = syncState?.status || "idle";

    statusTextEl.className = "exp-status-text";
    if (status === "auth_expired") {
      statusTextEl.classList.add("exp-status-text--revoked");
      statusTextEl.textContent = `Status: auth expired${syncState?.error ? ` — ${syncState.error}` : ""}`;
    } else if (status === "revoked") {
      statusTextEl.classList.add("exp-status-text--revoked");
      statusTextEl.textContent = `Status: revoked${syncState?.error ? ` — ${syncState.error}` : ""}`;
    } else if (mode === "shared" && snap) {
      const parts = [`Rev ${snap.revision}`, `Status: ${status}`, `Role: ${snap.role}`];
      if (syncState?.pending) parts.push("pending sync");
      if (isDirty) parts.push("unsaved edits");
      if (recoveryError) parts.push("recovery unavailable");
      if (syncState?.error) parts.push(syncState.error);
      statusTextEl.textContent = parts.join(" · ");
      if (status === "offline") statusTextEl.classList.add("exp-status-text--offline");
      if (status === "conflict") statusTextEl.classList.add("exp-status-text--conflict");
    } else {
      const parts = [isDirty ? "Local draft · unsaved edits" : "Local draft"];
      if (recoveryError) parts.push("recovery unavailable");
      statusTextEl.textContent = parts.join(" · ");
    }

    // Presence pills
    presenceGroup.replaceChildren();
    if (snap && Array.isArray(snap.presence) && snap.presence.length > 0) {
      for (const user of snap.presence) {
        presenceGroup.append(el("span", { className: "exp-pill" }, `Active: @${user}`));
      }
    }

    // Grants pills
    grantsListEl.replaceChildren();
    if (snap && Array.isArray(snap.grants) && snap.grants.length > 0) {
      for (const g of snap.grants) {
        grantsListEl.append(el("span", { className: "exp-pill" }, `@${g.username} (${g.role})`));
      }
    } else if (snap) {
      grantsListEl.append(el("span", { className: "exp-muted" }, "No collaborators granted yet."));
    }

    // Conflict banner
    const hasConflict = mode === "shared" && status === "conflict";
    conflictBanner.hidden = !hasConflict;
    if (hasConflict) {
      conflictMessageEl.textContent = syncState?.error
        ? `Conflict: ${syncState.error}`
        : "Revision conflict detected. Choose how to resolve your pending changes:";
    }

    // Recovery controls & offer banner
    const isSignedIn = Boolean(currentUsername);
    const optedIn = isSignedIn && recovery.isOptedIn({ origin: getServerOrigin(), username: currentUsername });
    recoveryCheckbox.disabled = !isSignedIn;
    recoveryCheckbox.checked = optedIn;
    recoveryErrorEl.textContent = recoveryError;
    recoveryErrorEl.hidden = !recoveryError;

    const showRecovery = Boolean(isSignedIn && optedIn && pendingRecovery);
    recoveryBanner.hidden = !showRecovery;
    recoveryRestoreBtn.disabled = !showRecovery;
    recoveryDiscardBtn.disabled = !showRecovery;
    if (showRecovery) {
      const when = pendingRecovery.draft.savedAt
        ? ` from ${formatTimestamp(pendingRecovery.draft.savedAt)}`
        : "";
      const baseNote =
        pendingRecovery.kind === "shared" && pendingRecovery.draft.editBaseRevision !== null
          ? ` (based on rev ${pendingRecovery.draft.editBaseRevision})`
          : "";
      recoveryMessageEl.textContent = `Unsent ${pendingRecovery.kind === "shared" ? "shared" : "local"} draft found${when}${baseNote}. Restore into editor or discard?`;
    }

    // Button states
    const isViewer = Boolean(snap && snap.role === "viewer");
    const isOwner = Boolean(snap && snap.role === "owner");
    const hasFriend = Boolean(friendSelect.value);

    createSharedBtn.disabled = !isSignedIn;
    saveSharedBtn.disabled = !isSignedIn || mode !== "shared" || !snap || isViewer || hasConflict;
    shareBtn.disabled = !isSignedIn || !isOwner || !hasFriend;
    revokeBtn.disabled = !isSignedIn || !isOwner || !hasFriend;
    loadHistoryBtn.disabled = !isSignedIn || mode !== "shared" || !snap;
    sharingPanel.hidden = mode !== "shared" || !isOwner;
    historyPanel.hidden = mode !== "shared" || !snap;
  }

  function renderFriendOptions() {
    const prev = friendSelect.value;
    friendSelect.replaceChildren();
    if (friends.length === 0) {
      friendSelect.append(el("option", { value: "" }, "No friends available"));
      friendSelect.disabled = true;
    } else {
      friendSelect.disabled = false;
      for (const f of friends) {
        friendSelect.append(el("option", { value: f.username }, `@${f.username}`));
      }
      if (prev && friends.some((f) => f.username === prev)) {
        friendSelect.value = prev;
      }
    }
  }

  function renderDriveList() {
    driveListEl.replaceChildren();
    driveEmptyEl.hidden = driveItems.length > 0;
    for (const item of driveItems) {
      const loadBtn = el(
        "button",
        { type: "button", className: "exp-btn exp-btn--sm" },
        "Load",
      );
      loadBtn.addEventListener(
        "click",
        () => {
          void handleLoadDrive(item);
        },
        { signal },
      );
      driveListEl.append(
        el(
          "li",
          { className: "exp-list-item" },
          el(
            "div",
            { className: "exp-list-main" },
            el("span", { className: "exp-list-title" }, item.name),
            el("span", { className: "exp-list-meta" }, `Drive rev ${item.revision}`),
          ),
          loadBtn,
        ),
      );
    }
  }

  function renderSharedList() {
    sharedListEl.replaceChildren();
    sharedEmptyEl.hidden = sharedItems.length > 0;
    const activeId = mode === "shared" ? sync?.getState()?.snapshot?.id : null;
    for (const item of sharedItems) {
      const openBtn = el(
        "button",
        { type: "button", className: "exp-btn exp-btn--sm" },
        "Open",
      );
      openBtn.addEventListener(
        "click",
        () => {
          void open(item.id);
        },
        { signal },
      );
      sharedListEl.append(
        el(
          "li",
          { className: `exp-list-item${activeId === item.id ? " is-active" : ""}` },
          el(
            "div",
            { className: "exp-list-main" },
            el("span", { className: "exp-list-title" }, item.title || item.id),
            el(
              "span",
              { className: "exp-list-meta" },
              `@${item.owner} · ${item.role} · rev ${item.revision}`,
            ),
          ),
          openBtn,
        ),
      );
    }
  }

  function renderHistoryList() {
    historyListEl.replaceChildren();
    historyEmptyEl.hidden = historyItems.length > 0;
    const snap = mode === "shared" ? sync?.getState()?.snapshot : null;
    const canRestore = Boolean(snap && snap.role !== "viewer");

    for (const entry of historyItems) {
      const row = el(
        "li",
        { className: "exp-list-item" },
        el(
          "div",
          { className: "exp-list-main" },
          el("span", { className: "exp-list-title" }, `Revision ${entry.revision} · @${entry.author}`),
          el("span", { className: "exp-list-meta" }, formatTimestamp(entry.updatedAt)),
        ),
      );
      if (canRestore) {
        const restoreBtn = el(
          "button",
          { type: "button", className: "exp-btn exp-btn--sm" },
          "Load into Editor",
        );
        restoreBtn.addEventListener(
          "click",
          () => {
            pendingRecovery = null;
            editor.setRecord(entry.record);
            editGen += 1;
            isDirty = true;
            persistCurrentDraft();
            renderStatusAndControls();
            safeNotify(`Loaded revision ${entry.revision} into editor. Save Shared to commit.`);
          },
          { signal },
        );
        row.append(restoreBtn);
      }
      historyListEl.append(row);
    }
  }

  // ---------- Async Operations ----------
  async function loadDriveList() {
    if (destroyed) return;
    const mySessionGen = sessionGen;
    const myGen = ++driveListGen;
    try {
      const items = await listDriveExperiments();
      if (destroyed || mySessionGen !== sessionGen || myGen !== driveListGen) return;
      driveItems = Array.isArray(items) ? items : [];
      renderDriveList();
    } catch (err) {
      if (destroyed || mySessionGen !== sessionGen || myGen !== driveListGen) return;
      safeNotify(err?.message || "Failed to list Drive experiments.");
    }
  }

  async function loadSharedList() {
    if (destroyed || !currentUsername) return;
    const mySessionGen = sessionGen;
    const myGen = ++listGen;
    try {
      const items = await ensureSync().list();
      if (destroyed || mySessionGen !== sessionGen || myGen !== listGen) return;
      sharedItems = Array.isArray(items) ? items : [];
      renderSharedList();
    } catch (err) {
      if (destroyed || mySessionGen !== sessionGen || myGen !== listGen) return;
      if (err?.code === "STALE_RESPONSE") return;
      safeNotify(err?.message || "Failed to list shared experiments.");
    }
  }

  function startNewDraft(recordFactory, defaultTitle = "") {
    if (destroyed) return;
    docGen += 1;
    openGen += 1;
    historyGen += 1;
    if (sync) {
      sync.destroy();
      sync = null;
    }
    mode = "draft";
    isDirty = false;
    hadPending = false;
    pendingSaveMeta = null;
    pendingRecovery = null;
    clearRecoveryFailure();
    editBaseRevision = null;
    lastEditorRevision = null;
    lastEditorId = null;
    lastSharedId = null;
    lastReportedRevision = null;
    lastReportedId = null;
    historyItems = [];
    titleInput.value = defaultTitle;
    editor.setReadOnly(false);
    editor.setRecord(recordFactory());
    reportUi.clear();
    renderHistoryList();
    renderSharedList();
    renderStatusAndControls();
  }

  async function handleLoadDrive(item) {
    if (destroyed || !item?.id) return;
    const mySessionGen = sessionGen;
    const myDocGen = docGen;
    try {
      const record = await readDriveExperiment(item.id);
      if (destroyed || mySessionGen !== sessionGen || myDocGen !== docGen) return;
      startNewDraft(() => record, item.name || "");
      safeNotify(`Loaded "${item.name}" from Drive as local draft.`);
    } catch (err) {
      if (destroyed || mySessionGen !== sessionGen || myDocGen !== docGen) return;
      safeNotify(err?.message || "Failed to load Drive experiment.");
    }
  }

  async function handleSaveDriveCopy() {
    if (destroyed) return;
    const title = titleInput.value.trim() || "Untitled Experiment";
    const mySessionGen = sessionGen;
    const myDocGen = docGen;
    const myEditGen = editGen;
    const wasDraft = mode === "draft";
    try {
      const record = validateSharedRecord(editor.getRecord());
      const created = await saveDriveCopy(title, record);
      if (destroyed || mySessionGen !== sessionGen) return;
      if (wasDraft && myDocGen === docGen && editGen === myEditGen && currentUsername) {
        recovery.clearDraft({
          origin: getServerOrigin(),
          username: currentUsername,
          kind: "local",
          experimentId: "local",
        });
      }
      safeNotify(`Saved copy "${created.name}" to Drive.`);
      await loadDriveList();
    } catch (err) {
      if (destroyed || mySessionGen !== sessionGen) return;
      safeNotify(err?.message || "Failed to save copy to Drive.");
    }
  }

  async function handlePublishShared() {
    if (destroyed) return;
    if (!currentUsername) {
      safeNotify("Sign in to publish a shared experiment.");
      return;
    }
    const title = titleInput.value.trim();
    if (!title) {
      safeNotify("Enter an experiment title before publishing.");
      titleInput.focus();
      return;
    }
    const mySessionGen = sessionGen;
    let myDocGen = docGen;
    try {
      const record = validateSharedRecord(editor.getRecord());
      const activeSync = ensureSync();
      if (activeSync.getState().pending !== null) {
        safeNotify("Finish or resolve pending changes before publishing a new experiment.");
        return;
      }
      myDocGen = ++docGen;
      openGen += 1;
      historyGen += 1;
      pendingSaveMeta = null;
      hadPending = false;
      const myEditGen = editGen;
      const created = await activeSync.create(title, record);
      if (destroyed || mySessionGen !== sessionGen || myDocGen !== docGen) return;
      mode = "shared";
      pendingRecovery = null;
      lastSharedId = created.id;
      if (editGen === myEditGen) {
        isDirty = false;
        recovery.clearDraft({
          origin: getServerOrigin(),
          username: currentUsername,
          kind: "local",
          experimentId: "local",
        });
      }
      editBaseRevision = created.revision;
      lastEditorId = created.id;
      lastEditorRevision = created.revision;
      lastReportedId = created.id;
      lastReportedRevision = created.revision;
      if (editGen !== myEditGen) {
        persistCurrentDraft();
      }
      editor.setReadOnly(created.role === "viewer");
      reportUi.setSnapshot(created);
      historyItems = [];
      renderHistoryList();
      renderStatusAndControls();
      safeNotify(`Published "${created.title}".`);
      await loadSharedList();
    } catch (err) {
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myDocGen !== docGen ||
        err?.code === "STALE_RESPONSE"
      ) {
        return;
      }
      safeNotify(err?.message || "Failed to publish shared experiment.");
    }
  }

  async function handleSaveShared() {
    if (destroyed || mode !== "shared") return;
    const activeSync = ensureSync();
    const currentState = activeSync.getState();
    const snap = currentState?.snapshot;
    if (!snap) {
      safeNotify("Open a shared experiment before saving.");
      return;
    }
    const mySessionGen = sessionGen;
    const myDocGen = docGen;
    const myEditGen = editGen;
    const prevPendingSaveMeta = pendingSaveMeta;
    let saveStarted = false;
    try {
      const record = validateSharedRecord(editor.getRecord());
      const baseRevision = editBaseRevision !== null ? editBaseRevision : snap.revision;
      pendingSaveMeta = {
        docGen: myDocGen,
        experimentId: snap.id,
        editGen: myEditGen,
      };
      activeSaveDepth += 1;
      saveStarted = true;
      const saved = await activeSync.save(record, baseRevision);
      if (destroyed || mySessionGen !== sessionGen || myDocGen !== docGen) return;
      const hasNewerEdits = editGen !== myEditGen;
      if (!hasNewerEdits) {
        isDirty = false;
      }
      editBaseRevision = saved.revision;
      lastEditorId = saved.id;
      lastEditorRevision = saved.revision;
      lastReportedId = saved.id;
      lastReportedRevision = saved.revision;
      if (currentUsername) {
        if (!hasNewerEdits) {
          recovery.clearDraft({
            origin: getServerOrigin(),
            username: currentUsername,
            kind: "shared",
            experimentId: saved.id,
          });
        } else {
          persistCurrentDraft();
        }
      }
      reportUi.setSnapshot(saved);
      renderStatusAndControls();
      safeNotify(
        hasNewerEdits
          ? `Saved revision ${saved.revision}. Unsaved newer edits preserved.`
          : `Saved revision ${saved.revision}.`,
      );
      await loadSharedList();
    } catch (err) {
      if (err?.code === "SAVE_IN_PROGRESS" && saveStarted) {
        pendingSaveMeta = prevPendingSaveMeta;
      } else if (
        saveStarted &&
        !destroyed &&
        mySessionGen === sessionGen &&
        myDocGen === docGen &&
        activeSync.getState().pending === null
      ) {
        pendingSaveMeta = null;
      }
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myDocGen !== docGen ||
        err?.code === "STALE_RESPONSE"
      ) {
        return;
      }
      const nextStatus = activeSync.getState().status;
      if (nextStatus === "offline") {
        safeNotify("Offline: changes queued and will sync automatically when reconnected.");
      } else if (nextStatus === "conflict") {
        safeNotify("Revision conflict: choose Keep Mine or Use Server Version.");
      } else {
        safeNotify(err?.message || "Failed to save shared experiment.");
      }
    } finally {
      if (saveStarted) {
        activeSaveDepth = Math.max(0, activeSaveDepth - 1);
      }
    }
  }

  async function handleResolveConflict(choice) {
    if (destroyed || mode !== "shared") return;
    const activeSync = ensureSync();
    const mySessionGen = sessionGen;
    const myDocGen = docGen;
    try {
      const resolved = await activeSync.resolve(choice);
      if (destroyed || mySessionGen !== sessionGen || myDocGen !== docGen) return;
      pendingSaveMeta = null;
      pendingRecovery = null;
      isDirty = false;
      editBaseRevision = resolved.revision;
      lastEditorId = resolved.id;
      lastEditorRevision = resolved.revision;
      lastSharedId = resolved.id;
      lastReportedId = resolved.id;
      lastReportedRevision = resolved.revision;
      if (currentUsername) {
        recovery.clearDraft({
          origin: getServerOrigin(),
          username: currentUsername,
          kind: "shared",
          experimentId: resolved.id,
        });
      }
      editor.setRecord(resolved.record);
      reportUi.setSnapshot(resolved);
      renderStatusAndControls();
      safeNotify(`Conflict resolved (${choice}) at revision ${resolved.revision}.`);
    } catch (err) {
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myDocGen !== docGen ||
        err?.code === "STALE_RESPONSE"
      ) {
        return;
      }
      safeNotify(err?.message || "Failed to resolve conflict.");
    }
  }

  async function handleShareAndSend() {
    if (destroyed || mode !== "shared") return;
    const activeSync = ensureSync();
    const snap = activeSync.getState().snapshot;
    if (!snap || snap.role !== "owner") {
      safeNotify("Only the owner can share this experiment.");
      return;
    }
    const targetFriend = friendSelect.value;
    const role = roleSelect.value;
    if (!targetFriend) {
      safeNotify("Select a friend to share with.");
      return;
    }
    const mySessionGen = sessionGen;
    const myDocGen = docGen;
    try {
      const updated = await activeSync.grant(targetFriend, role);
      if (destroyed || mySessionGen !== sessionGen || myDocGen !== docGen) return;
      await client.request("social", {
        op: "create",
        kind: "message",
        to: targetFriend,
        text: experimentMessage(updated.id),
        mutationId: generateMutationId(),
      });
      if (destroyed || mySessionGen !== sessionGen || myDocGen !== docGen) return;
      safeNotify(`Shared with @${targetFriend} (${role}) and sent message.`);
      await safeRefresh();
    } catch (err) {
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myDocGen !== docGen ||
        err?.code === "STALE_RESPONSE"
      ) {
        return;
      }
      safeNotify(err?.message || "Failed to share experiment.");
    }
  }

  async function handleRevoke() {
    if (destroyed || mode !== "shared") return;
    const activeSync = ensureSync();
    const snap = activeSync.getState().snapshot;
    if (!snap || snap.role !== "owner") {
      safeNotify("Only the owner can revoke access.");
      return;
    }
    const targetFriend = friendSelect.value;
    if (!targetFriend) {
      safeNotify("Select a friend to revoke.");
      return;
    }
    const mySessionGen = sessionGen;
    const myDocGen = docGen;
    try {
      await activeSync.revoke(targetFriend);
      if (destroyed || mySessionGen !== sessionGen || myDocGen !== docGen) return;
      safeNotify(`Revoked access for @${targetFriend}.`);
    } catch (err) {
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myDocGen !== docGen ||
        err?.code === "STALE_RESPONSE"
      ) {
        return;
      }
      safeNotify(err?.message || "Failed to revoke access.");
    }
  }

  async function handleLoadHistory() {
    if (destroyed || mode !== "shared") return;
    const mySessionGen = sessionGen;
    const myDocGen = docGen;
    const myGen = ++historyGen;
    try {
      const items = await ensureSync().history();
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myDocGen !== docGen ||
        myGen !== historyGen
      ) {
        return;
      }
      historyItems = Array.isArray(items) ? items : [];
      renderHistoryList();
    } catch (err) {
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myDocGen !== docGen ||
        myGen !== historyGen
      ) {
        return;
      }
      if (err?.code === "STALE_RESPONSE") return;
      safeNotify(err?.message || "Failed to load revision history.");
    }
  }

  function handleRecoveryToggle() {
    if (destroyed) return;
    if (!currentUsername) {
      recoveryCheckbox.checked = false;
      renderStatusAndControls();
      return;
    }
    const enabled = Boolean(recoveryCheckbox.checked);
    const origin = getServerOrigin();
    const ok = recovery.setOptIn({ origin, username: currentUsername, enabled });
    if (!ok) {
      const actualOptedIn = recovery.isOptedIn({ origin, username: currentUsername });
      recoveryCheckbox.checked = actualOptedIn;
      const msg = enabled
        ? "Could not enable local draft recovery: browser storage is unavailable or full. Edits remain in the editor only."
        : "Could not disable local draft recovery: browser storage is unavailable.";
      reportRecoveryFailure(msg);
      renderStatusAndControls();
      return;
    }
    clearRecoveryFailure();
    if (enabled) {
      if (isDirty) {
        persistCurrentDraft();
      }
    } else {
      pendingRecovery = null;
    }
    renderStatusAndControls();
  }

  function handleRestoreRecovery() {
    if (destroyed || !pendingRecovery || !currentUsername) return;
    const { kind, experimentId, draft } = pendingRecovery;
    if (kind === "shared") {
      const snap = sync?.getState()?.snapshot;
      if (!snap || snap.id !== experimentId) return;
      if (snap.role !== "owner" && snap.role !== "editor") return;
      editBaseRevision = draft.editBaseRevision ?? snap.revision;
    } else {
      if (mode !== "draft") return;
      editBaseRevision = null;
    }
    pendingRecovery = null;
    editGen += 1;
    isDirty = true;
    if (draft.title) {
      titleInput.value = draft.title;
    }
    editor.setRecord(draft.record);
    persistCurrentDraft();
    renderStatusAndControls();
    safeNotify("Restored unsent local draft into editor. Review and save when ready.");
  }

  function handleDiscardRecovery() {
    if (destroyed || !pendingRecovery || !currentUsername) return;
    const { kind, experimentId } = pendingRecovery;
    pendingRecovery = null;
    clearRecoveryFailure();
    recovery.clearDraft({
      origin: getServerOrigin(),
      username: currentUsername,
      kind,
      experimentId,
    });
    renderStatusAndControls();
    safeNotify("Discarded saved recovery draft.");
  }

  // ---------- Event Listeners ----------
  titleInput.addEventListener(
    "input",
    () => {
      if (destroyed) return;
      if (mode === "draft") {
        pendingRecovery = null;
        editGen += 1;
        isDirty = true;
        persistCurrentDraft();
        renderStatusAndControls();
      } else if (isDirty) {
        persistCurrentDraft();
        renderStatusAndControls();
      }
    },
    { signal },
  );
  recoveryCheckbox.addEventListener("change", handleRecoveryToggle, { signal });
  recoveryRestoreBtn.addEventListener("click", handleRestoreRecovery, { signal });
  recoveryDiscardBtn.addEventListener("click", handleDiscardRecovery, { signal });
  newLabBtn.addEventListener("click", () => startNewDraft(createDefaultLabDraft), { signal });
  newMatrixBtn.addEventListener("click", () => startNewDraft(createDefaultMatrixDraft), { signal });
  newNoteBtn.addEventListener("click", () => startNewDraft(createDefaultNoteDraft), { signal });
  driveSaveBtn.addEventListener("click", () => void handleSaveDriveCopy(), { signal });
  createSharedBtn.addEventListener("click", () => void handlePublishShared(), { signal });
  saveSharedBtn.addEventListener("click", () => void handleSaveShared(), { signal });
  resolveLocalBtn.addEventListener("click", () => void handleResolveConflict("local"), { signal });
  resolveRemoteBtn.addEventListener("click", () => void handleResolveConflict("remote"), { signal });
  refreshDriveBtn.addEventListener("click", () => void loadDriveList(), { signal });
  refreshSharedBtn.addEventListener("click", () => void loadSharedList(), { signal });
  shareBtn.addEventListener("click", () => void handleShareAndSend(), { signal });
  revokeBtn.addEventListener("click", () => void handleRevoke(), { signal });
  loadHistoryBtn.addEventListener("click", () => void handleLoadHistory(), { signal });
  friendSelect.addEventListener("change", () => renderStatusAndControls(), { signal });

  if (typeof window !== "undefined") {
    window.addEventListener(
      "online",
      () => {
        if (destroyed || suspended || !sync) return;
        const st = sync.getState();
        if (st.snapshot && (st.status === "offline" || st.pending !== null)) {
          void sync.refresh().catch(() => {});
        }
      },
      { signal },
    );
  }

  // Initialize default math-lab transform draft.
  editor.setRecord(createDefaultLabDraft());
  renderFriendOptions();
  renderDriveList();
  renderSharedList();
  renderHistoryList();
  renderStatusAndControls();

  // ---------- Public API ----------
  function render(state) {
    if (destroyed) return;
    const nextUsername =
      typeof state?.user?.username === "string" ? state.user.username.trim() : "";
    if (!nextUsername) {
      clear();
      return;
    }

    const userChanged = nextUsername !== currentUsername;
    if (userChanged) {
      clear();
      currentUsername = nextUsername;
      checkLocalRecoveryOffer();
    }

    friends = Array.isArray(state?.friends)
      ? state.friends.filter((f) => f && typeof f.username === "string" && f.username.trim())
      : [];

    renderFriendOptions();
    renderStatusAndControls();

    if (userChanged) {
      void loadDriveList();
      void loadSharedList();
    }
  }

  async function open(id) {
    if (destroyed) return null;
    const activeSync = ensureSync();
    if (activeSync.getState().pending !== null) {
      const err = new Error("Cannot switch experiments while local changes are pending.");
      err.code = "PENDING_CHANGES";
      safeNotify(err.message);
      throw err;
    }
    const mySessionGen = sessionGen;
    const myDocGen = ++docGen;
    const myOpenGen = ++openGen;
    historyGen += 1;
    pendingSaveMeta = null;
    pendingRecovery = null;
    hadPending = false;
    try {
      const snap = await activeSync.open(id);
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myDocGen !== docGen ||
        myOpenGen !== openGen
      ) {
        return null;
      }
      mode = "shared";
      isDirty = false;
      hadPending = false;
      pendingSaveMeta = null;
      pendingRecovery = null;
      clearRecoveryFailure();
      titleInput.value = snap.title;
      editBaseRevision = snap.revision;
      lastEditorId = snap.id;
      lastEditorRevision = snap.revision;
      lastSharedId = snap.id;
      lastReportedId = snap.id;
      lastReportedRevision = snap.revision;
      editor.setReadOnly(snap.role === "viewer");
      editor.setRecord(snap.record);
      reportUi.setSnapshot(snap);
      historyItems = [];
      if (currentUsername && (snap.role === "owner" || snap.role === "editor")) {
        const origin = getServerOrigin();
        if (recovery.isOptedIn({ origin, username: currentUsername })) {
          const draft = recovery.loadDraft({
            origin,
            username: currentUsername,
            kind: "shared",
            experimentId: snap.id,
          });
          if (draft) {
            pendingRecovery = { kind: "shared", experimentId: snap.id, draft };
          }
        }
      }
      renderHistoryList();
      renderSharedList();
      renderStatusAndControls();
      return snap;
    } catch (err) {
      if (
        currentUsername &&
        !destroyed &&
        mySessionGen === sessionGen &&
        myOpenGen === openGen &&
        (err?.status === 403 || err?.status === 404)
      ) {
        recovery.clearDraft({
          origin: getServerOrigin(),
          username: currentUsername,
          kind: "shared",
          experimentId: id,
        });
      }
      if (
        destroyed ||
        mySessionGen !== sessionGen ||
        myDocGen !== docGen ||
        myOpenGen !== openGen
      ) {
        return null;
      }
      if (err?.code === "STALE_RESPONSE") return null;
      safeNotify(err?.message || "Failed to open experiment.");
      throw err;
    }
  }

  function clear() {
    if (destroyed) return;
    sessionGen += 1;
    docGen += 1;
    listGen += 1;
    driveListGen += 1;
    historyGen += 1;
    openGen += 1;

    if (sync) {
      sync.destroy();
      sync = null;
    }

    currentUsername = "";
    friends = [];
    driveItems = [];
    sharedItems = [];
    historyItems = [];

    mode = "draft";
    isDirty = false;
    hadPending = false;
    pendingSaveMeta = null;
    pendingRecovery = null;
    clearRecoveryFailure();
    editBaseRevision = null;
    lastEditorRevision = null;
    lastEditorId = null;
    lastSharedId = null;
    lastReportedRevision = null;
    lastReportedId = null;

    titleInput.value = "";
    roleSelect.value = "viewer";
    renderFriendOptions();
    renderDriveList();
    renderSharedList();
    renderHistoryList();

    editor.clear();
    editor.setReadOnly(false);
    editor.setRecord(createDefaultLabDraft());
    reportUi.clear();
    renderStatusAndControls();
  }

  function suspend() {
    if (destroyed) return;
    suspended = true;
    sync?.suspend();
    editor.suspend?.();
  }

  function resume() {
    if (destroyed) return;
    suspended = false;
    sync?.resume();
    editor.resume?.();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    sessionGen += 1;
    docGen += 1;
    listGen += 1;
    driveListGen += 1;
    historyGen += 1;
    openGen += 1;
    listenerController.abort();
    sync?.destroy();
    sync = null;
    editor.destroy();
    reportUi.destroy();
    root.replaceChildren();
  }

  return {
    render,
    open,
    clear,
    destroy,
    suspend,
    resume,
  };
}
