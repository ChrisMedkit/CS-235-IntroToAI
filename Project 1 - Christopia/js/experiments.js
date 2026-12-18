// Collaborative Experiments Online tab controller for Christopia.
// Integrates local drafts (math-lab transform default, matrix, note), Drive storage,
// real-time sync with conflict resolution, presence, history, report UI, and friend sharing.

import { createExperimentEditor } from "./experiment-editor.js";
import { createExperimentReport } from "./experiment-report-ui.js";
import { createExperimentSync } from "./experiment-sync.js";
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

function generateMutationId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `exp-msg-${Date.now()}-${Math.random().toString(16).slice(2)}`;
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
 * }} options
 */
export function createExperiments({ root, client, notify, refresh, getBaseUrl } = {}) {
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

  let sync = null;
  const listenerController = new AbortController();
  const { signal } = listenerController;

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

  headerPanel.append(
    heading,
    el("div", { className: "exp-row" }, titleField),
    draftActions,
    statusBar,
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

  container.append(headerPanel, conflictBanner, splitGrid);
  root.append(container);

  // ---------- Child Modules ----------
  const editor = createExperimentEditor({
    root: editorHost,
    onDirty() {
      if (destroyed) return;
      editGen += 1;
      isDirty = true;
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

    if (syncState.status === "revoked") {
      docGen += 1;
      historyGen += 1;
      mode = "draft";
      isDirty = false;
      hadPending = false;
      pendingSaveMeta = null;
      editBaseRevision = null;
      lastEditorRevision = null;
      lastEditorId = null;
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
    if (status === "revoked") {
      statusTextEl.classList.add("exp-status-text--revoked");
      statusTextEl.textContent = `Status: revoked${syncState?.error ? ` — ${syncState.error}` : ""}`;
    } else if (mode === "shared" && snap) {
      const parts = [`Rev ${snap.revision}`, `Status: ${status}`, `Role: ${snap.role}`];
      if (syncState?.pending) parts.push("pending sync");
      if (isDirty) parts.push("unsaved edits");
      if (syncState?.error) parts.push(syncState.error);
      statusTextEl.textContent = parts.join(" · ");
      if (status === "offline") statusTextEl.classList.add("exp-status-text--offline");
      if (status === "conflict") statusTextEl.classList.add("exp-status-text--conflict");
    } else {
      statusTextEl.textContent = isDirty ? "Local draft · unsaved edits" : "Local draft";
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

    // Button states
    const isSignedIn = Boolean(currentUsername);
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
            editor.setRecord(entry.record);
            editGen += 1;
            isDirty = true;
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
    editBaseRevision = null;
    lastEditorRevision = null;
    lastEditorId = null;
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
    try {
      const record = validateSharedRecord(editor.getRecord());
      const created = await saveDriveCopy(title, record);
      if (destroyed || mySessionGen !== sessionGen) return;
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
      if (editGen === myEditGen) {
        isDirty = false;
      }
      editBaseRevision = created.revision;
      lastEditorId = created.id;
      lastEditorRevision = created.revision;
      lastReportedId = created.id;
      lastReportedRevision = created.revision;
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
      isDirty = false;
      editBaseRevision = resolved.revision;
      lastEditorId = resolved.id;
      lastEditorRevision = resolved.revision;
      lastReportedId = resolved.id;
      lastReportedRevision = resolved.revision;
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

  // ---------- Event Listeners ----------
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
    const mySessionGen = sessionGen;
    const myDocGen = ++docGen;
    const myOpenGen = ++openGen;
    historyGen += 1;
    pendingSaveMeta = null;
    hadPending = false;
    const activeSync = ensureSync();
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
      titleInput.value = snap.title;
      editBaseRevision = snap.revision;
      lastEditorId = snap.id;
      lastEditorRevision = snap.revision;
      lastReportedId = snap.id;
      lastReportedRevision = snap.revision;
      editor.setReadOnly(snap.role === "viewer");
      editor.setRecord(snap.record);
      reportUi.setSnapshot(snap);
      historyItems = [];
      renderHistoryList();
      renderSharedList();
      renderStatusAndControls();
      return snap;
    } catch (err) {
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
    editBaseRevision = null;
    lastEditorRevision = null;
    lastEditorId = null;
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
