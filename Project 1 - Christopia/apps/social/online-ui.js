import {
  DEFAULT_ONLINE_BASE_URL,
  createOnlineClient,
  downloadVault,
  uploadVault,
  validateOnlineBaseUrl,
} from "../../core/networking/online-client.js";
import { loadStylesheetOnce } from "../../core/networking/vendor-loader.js";

const SHARING_CSS_URL = new URL("./online-sharing.css", import.meta.url).href;
const EXPERIMENTS_CSS_URLS = [
  new URL("../experiments/experiments.css", import.meta.url).href,
  new URL("../experiments/experiment-editor.css", import.meta.url).href,
  new URL("../experiments/experiment-report.css", import.meta.url).href,
];

const PRESENCE_LABELS = {
  online: "Online",
  away: "Away",
  offline: "Offline",
  hidden: "Hidden",
  suspended: "Suspended",
};

const DECORATION_PRESETS = new Set(["", "★ Starlight", "❄ Frost 98", "☁ Cloud Glass", "✦ Cyber Mint"]);

function $(id) {
  return document.getElementById(id);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatDecoration(decoration) {
  if (typeof decoration === "string") return decoration.trim();
  if (decoration && typeof decoration === "object") {
    try {
      return JSON.stringify(decoration);
    } catch {
      return "";
    }
  }
  return "";
}

function formatTimestamp(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return "";
  }
}

export function initOnlineUi() {
  let sessionGen = 0;
  let stateSeq = 0;
  let currentState = null;
  let pendingJournalAction = null;
  let knownRemoteVaultRevision = null;
  let destroyed = false;
  const client = createOnlineClient({
    onAuthInvalidated: (info) => handleAuthInvalidated(info),
  });

  // DOM references
  const connectForm = $("online-connect-form");
  const serverUrlInput = $("online-server-url");
  const refreshBtn = $("online-refresh-btn");
  const reconnectBtn = $("online-reconnect-btn");
  const logoutBtn = $("online-logout-btn");
  const logoutAllBtn = $("online-logout-all-btn");
  const logoutAllConfirmBox = $("online-logout-all-confirm");
  const logoutAllConfirmYes = $("online-logout-all-confirm-yes");
  const logoutAllConfirmNo = $("online-logout-all-confirm-no");
  const sessionBadge = $("online-session-badge");
  const statusEl = $("online-status");
  const errorEl = $("online-error");

  const recoveryBanner = $("online-recovery-banner");
  const recoveryValueEl = $("online-recovery-value");
  const copyRecoveryBtn = $("online-copy-recovery-btn");
  const dismissRecoveryBtn = $("online-dismiss-recovery-btn");

  const tabs = Array.from(document.querySelectorAll('[role="tab"].online-tab'));
  const panels = Array.from(document.querySelectorAll('[role="tabpanel"].online-tabpanel'));

  const friendsGuestNotice = $("online-friends-guest");
  const friendsContent = $("online-friends-content");
  const inviteForm = $("online-invite-form");
  const inviteUsernameInput = $("online-invite-username");
  const incomingList = $("online-incoming-list");
  const incomingEmpty = $("online-incoming-empty");
  const outgoingList = $("online-outgoing-list");
  const outgoingEmpty = $("online-outgoing-empty");
  const friendsList = $("online-friends-list");
  const friendsEmpty = $("online-friends-empty");
  const blockedList = $("online-blocked-list");
  const blockedEmpty = $("online-blocked-empty");
  const reportForm = $("online-report-form");
  const reportUsernameInput = $("online-report-username");
  const reportReasonInput = $("online-report-reason");
  const reportsList = $("online-reports-list");
  const reportsEmpty = $("online-reports-empty");
  const modPanel = $("online-mod-panel");
  const moderateForm = $("online-moderate-form");
  const modUsernameInput = $("online-mod-username");
  const suspendBtn = $("online-suspend-btn");
  const unsuspendBtn = $("online-unsuspend-btn");

  const messagesRoot = $("online-messages-root");
  const sharingRoot = $("online-sharing-root");
  const experimentsTab = $("tab-experiments");
  const experimentsRoot = $("online-experiments-root");

  const authViews = $("online-auth-views");
  const accountView = $("online-account-view");
  const loginForm = $("online-login-form");
  const loginUsernameInput = $("online-login-username");
  const loginPasswordInput = $("online-login-password");
  const registerForm = $("online-register-form");
  const regUsernameInput = $("online-reg-username");
  const regPasswordInput = $("online-reg-password");
  const regCodeInput = $("online-reg-code");
  const recoverForm = $("online-recover-form");
  const recUsernameInput = $("online-rec-username");
  const recCodeInput = $("online-rec-code");
  const recPasswordInput = $("online-rec-password");

  const selfSummaryEl = $("online-self-summary");
  const profileForm = $("online-profile-form");
  const profDisplayNameInput = $("online-prof-displayname");
  const profPrivacySelect = $("online-prof-privacy");
  const profBioInput = $("online-prof-bio");
  const profDecorationPreset = $("online-prof-decoration-preset");
  const profDecorationInput = $("online-prof-decoration");
  const profAwayCheckbox = $("online-prof-away");
  const profAwayMessageInput = $("online-prof-away-message");

  const journalOptIn = $("online-journal-optin");
  const journalControls = $("online-journal-controls");
  const journalCheckBtn = $("online-journal-check-btn");
  const journalUploadBtn = $("online-journal-upload-btn");
  const journalDownloadBtn = $("online-journal-download-btn");
  const journalStatusEl = $("online-journal-status");
  const journalConfirmBox = $("online-journal-confirm");
  const journalConfirmText = $("online-journal-confirm-text");
  const journalConfirmYes = $("online-journal-confirm-yes");
  const journalConfirmNo = $("online-journal-confirm-no");

  function notify(message) {
    if (destroyed) return;
    statusEl.textContent = message ? String(message) : "";
  }

  function showError(errOrMessage) {
    if (destroyed) return;
    const msg =
      typeof errOrMessage === "string"
        ? errOrMessage
        : errOrMessage?.message || "An unexpected error occurred.";
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
  }

  function clearError() {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }

  function hideRecoveryBanner() {
    recoveryValueEl.textContent = "";
    recoveryBanner.hidden = true;
  }

  function showRecoveryBanner(code) {
    if (!code) return;
    recoveryValueEl.textContent = String(code);
    recoveryBanner.hidden = false;
  }

  function clearList(listEl, emptyEl) {
    listEl.replaceChildren();
    if (emptyEl) emptyEl.hidden = false;
  }

  function closeJournalConfirm() {
    pendingJournalAction = null;
    journalConfirmText.textContent = "";
    journalConfirmBox.hidden = true;
  }

  function closeLogoutAllConfirm() {
    if (logoutAllConfirmBox) logoutAllConfirmBox.hidden = true;
  }

  let windowSuspended = false;
  let experimentsSuspended = false;

  function isExperimentsTabActive() {
    return Boolean(experimentsTab && experimentsTab.getAttribute("aria-selected") === "true");
  }

  function syncExperimentsLifecycle() {
    if (destroyed || !experimentsCtrl) return;
    const docHidden = typeof document !== "undefined" && Boolean(document.hidden);
    const shouldRun = !windowSuspended && !docHidden && isExperimentsTabActive();
    if (shouldRun && experimentsSuspended) {
      experimentsSuspended = false;
      experimentsCtrl.resume?.();
    } else if (!shouldRun && !experimentsSuspended) {
      experimentsSuspended = true;
      experimentsCtrl.suspend?.();
    }
  }

  let experimentsCtrl = null;
  let experimentsLoadPromise = null;
  let sharingCtrl = null;
  let sharingLoadPromise = null;

  function ensureSharing() {
    if (destroyed) return Promise.resolve(null);
    if (sharingCtrl) return Promise.resolve(sharingCtrl);
    if (!sharingLoadPromise) {
      sharingLoadPromise = Promise.all([
        loadStylesheetOnce(SHARING_CSS_URL),
        import("./online-sharing.js"),
      ])
        .then(([, mod]) => {
          if (destroyed) return null;
          sharingCtrl = mod.createSharing({
            client,
            messages: messagesRoot,
            sharing: sharingRoot,
            refresh,
            notify,
            onOpenExperiment(id) {
              if (destroyed || !id || !client.isSignedIn()) return;
              const myGen = sessionGen;
              if (experimentsTab) {
                activateTab(experimentsTab);
              }
              void ensureExperiments().then((ctrl) => {
                if (!destroyed && myGen === sessionGen && client.isSignedIn()) {
                  ctrl?.open?.(id);
                }
              });
            },
          });
          if (currentState) sharingCtrl.render?.(currentState);
          else sharingCtrl.clear?.();
          return sharingCtrl;
        })
        .catch((err) => {
          sharingLoadPromise = null;
          if (!destroyed) showError(err);
          return null;
        });
    }
    return sharingLoadPromise;
  }

  function ensureExperiments() {
    if (destroyed || !experimentsRoot) return Promise.resolve(null);
    if (experimentsCtrl) return Promise.resolve(experimentsCtrl);
    if (!experimentsLoadPromise) {
      experimentsLoadPromise = Promise.all([
        ...EXPERIMENTS_CSS_URLS.map((u) => loadStylesheetOnce(u)),
        import("../experiments/experiments.js"),
      ])
        .then((results) => {
          if (destroyed) return null;
          const mod = results[results.length - 1];
          experimentsCtrl = mod.createExperiments({
            root: experimentsRoot,
            client,
            notify,
            refresh,
            getBaseUrl: () => client.getBaseUrl(),
            onAuthExpired(info) {
              if (destroyed) return;
              if (client.isSignedIn()) {
                client.disconnect();
                handleAuthInvalidated(info);
              }
            },
          });
          if (currentState) experimentsCtrl.render?.(currentState);
          else experimentsCtrl.clear?.();
          syncExperimentsLifecycle();
          return experimentsCtrl;
        })
        .catch((err) => {
          experimentsLoadPromise = null;
          if (!destroyed) showError(err);
          return null;
        });
    }
    return experimentsLoadPromise;
  }

  function activateTab(targetTab, { focus = false } = {}) {
    for (const tab of tabs) {
      const selected = tab === targetTab;
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.tabIndex = selected ? 0 : -1;
      const panelId = tab.getAttribute("aria-controls");
      const panel = panelId ? $(panelId) : null;
      if (panel) panel.hidden = !selected;
    }
    if (focus) targetTab.focus();
    const tabId = targetTab?.id || "";
    if (tabId === "tab-messages" || tabId === "tab-sharing") {
      void ensureSharing();
    } else if (tabId === "tab-experiments") {
      void ensureExperiments();
    }
    syncExperimentsLifecycle();
  }

  function scrubPrivateState({ preserveRecovery = false } = {}) {
    currentState = null;
    pendingJournalAction = null;
    knownRemoteVaultRevision = null;

    if (!preserveRecovery) {
      hideRecoveryBanner();
    }

    clearList(incomingList, incomingEmpty);
    clearList(outgoingList, outgoingEmpty);
    clearList(friendsList, friendsEmpty);
    clearList(blockedList, blockedEmpty);
    clearList(reportsList, reportsEmpty);
    selfSummaryEl.replaceChildren();

    modPanel.hidden = true;
    modUsernameInput.value = "";
    inviteUsernameInput.value = "";
    reportUsernameInput.value = "";
    reportReasonInput.value = "";

    loginUsernameInput.value = "";
    loginPasswordInput.value = "";
    regUsernameInput.value = "";
    regPasswordInput.value = "";
    regCodeInput.value = "";
    recUsernameInput.value = "";
    recCodeInput.value = "";
    recPasswordInput.value = "";

    profDisplayNameInput.value = "";
    profBioInput.value = "";
    profDecorationPreset.value = "";
    profDecorationInput.value = "";
    profPrivacySelect.value = "public";
    profAwayCheckbox.checked = false;
    profAwayMessageInput.value = "";

    journalOptIn.checked = false;
    journalControls.hidden = true;
    journalStatusEl.textContent = "";
    closeJournalConfirm();

    sessionBadge.textContent = "Signed out";
    sessionBadge.className = "online-pill online-pill--muted";
    logoutBtn.hidden = true;
    if (logoutAllBtn) logoutAllBtn.hidden = true;
    closeLogoutAllConfirm();
    refreshBtn.disabled = true;

    friendsGuestNotice.hidden = false;
    friendsContent.hidden = true;
    authViews.hidden = false;
    accountView.hidden = true;

    sharingCtrl?.clear?.();
    experimentsCtrl?.clear?.();
  }

  function handleAuthInvalidated(info = {}) {
    if (destroyed) return;
    sessionGen += 1;
    stateSeq += 1;
    scrubPrivateState();
    const accountTab = $("tab-account");
    if (accountTab && tabs.includes(accountTab)) {
      activateTab(accountTab);
    }
    const msg =
      info?.code === "account_suspended"
        ? "Your account has been suspended. Private state was cleared — sign in or contact a moderator."
        : "Your session expired or was revoked. Private state was cleared — sign in again to continue.";
    showError(msg);
    notify(msg);
  }

  function renderProfileSummary(user) {
    selfSummaryEl.replaceChildren();
    if (!user) return;

    const presence = user.presence || (user.away ? "away" : "online");
    const dot = el("span", `online-presence-dot online-presence-dot--${presence}`);
    dot.setAttribute("aria-hidden", "true");
    selfSummaryEl.appendChild(dot);

    const nameStrong = el("strong", "", `${user.displayName || user.username} (@${user.username})`);
    selfSummaryEl.appendChild(nameStrong);

    const presenceLabel = PRESENCE_LABELS[presence] || presence;
    selfSummaryEl.appendChild(
      el("span", `online-pill ${user.away ? "online-pill--away" : "online-pill--muted"}`, presenceLabel),
    );

    const deco = formatDecoration(user.decoration);
    if (deco) {
      selfSummaryEl.appendChild(el("span", "online-decoration", deco));
    }

    if (Array.isArray(user.badges)) {
      for (const badge of user.badges) {
        selfSummaryEl.appendChild(el("span", "online-pill online-pill--badge", String(badge)));
      }
    }
  }

  function populateProfileForm(user) {
    if (!user) return;
    profDisplayNameInput.value = user.displayName || user.username || "";
    profBioInput.value = user.bio || "";
    profPrivacySelect.value = user.privacy || "public";
    profAwayCheckbox.checked = Boolean(user.away);
    profAwayMessageInput.value = typeof user.awayMessage === "string" ? user.awayMessage : "";

    const deco = formatDecoration(user.decoration);
    profDecorationInput.value = deco;
    profDecorationPreset.value = DECORATION_PRESETS.has(deco) ? deco : "__custom__";
  }

  function renderInvites(listEl, emptyEl, mapObj, type) {
    listEl.replaceChildren();
    const entries = Object.keys(mapObj || {});
    emptyEl.hidden = entries.length > 0;

    for (const username of entries) {
      const li = el("li", "online-item");
      const main = el("div", "online-item-main");
      main.appendChild(el("strong", "", `@${username}`));
      const created = mapObj[username]?.createdAt;
      if (created) {
        main.appendChild(el("span", "meta", `Sent ${formatTimestamp(created)}`));
      }
      li.appendChild(main);

      const actions = el("div", "online-item-actions");
      if (type === "incoming") {
        const acceptBtn = el("button", "", "Accept");
        acceptBtn.type = "button";
        acceptBtn.addEventListener("click", () => handleFriendAction("accept", { username }, `Accepted @${username}.`));
        actions.appendChild(acceptBtn);

        const declineBtn = el("button", "", "Decline");
        declineBtn.type = "button";
        declineBtn.addEventListener("click", () => handleFriendAction("revoke", { username }, `Declined @${username}.`));
        actions.appendChild(declineBtn);
      } else {
        const revokeBtn = el("button", "", "Revoke");
        revokeBtn.type = "button";
        revokeBtn.addEventListener("click", () => handleFriendAction("revoke", { username }, `Revoked invite to @${username}.`));
        actions.appendChild(revokeBtn);
      }
      li.appendChild(actions);
      listEl.appendChild(li);
    }
  }

  function renderFriends(friends) {
    friendsList.replaceChildren();
    const list = Array.isArray(friends) ? friends : [];
    friendsEmpty.hidden = list.length > 0;

    for (const friend of list) {
      const li = el("li", "online-item");
      const main = el("div", "online-item-main");
      const header = el("div", "online-item-header");

      const presence = friend.presence || "offline";
      const dot = el("span", `online-presence-dot online-presence-dot--${presence}`);
      dot.setAttribute("aria-hidden", "true");
      header.appendChild(dot);

      header.appendChild(
        el("strong", "", `${friend.displayName || friend.username} (@${friend.username})`),
      );

      header.appendChild(
        el(
          "span",
          `online-pill ${friend.suspended ? "online-pill--suspended" : friend.away ? "online-pill--away" : "online-pill--muted"}`,
          PRESENCE_LABELS[presence] || presence,
        ),
      );

      const deco = formatDecoration(friend.decoration);
      if (deco) {
        header.appendChild(el("span", "online-decoration", deco));
      }

      if (Array.isArray(friend.badges)) {
        for (const badge of friend.badges) {
          header.appendChild(el("span", "online-pill online-pill--badge", String(badge)));
        }
      }

      main.appendChild(header);
      if (friend.away && friend.awayMessage) {
        main.appendChild(el("p", "meta online-away-message", `Away: ${friend.awayMessage}`));
      }
      if (friend.bio) {
        main.appendChild(el("p", "meta", friend.bio));
      }
      li.appendChild(main);

      const actions = el("div", "online-item-actions");
      const removeBtn = el("button", "", "Remove");
      removeBtn.type = "button";
      removeBtn.addEventListener("click", () =>
        handleFriendAction("revoke", { username: friend.username }, `Removed @${friend.username}.`),
      );
      actions.appendChild(removeBtn);

      const blockBtn = el("button", "", "Block");
      blockBtn.type = "button";
      blockBtn.addEventListener("click", () =>
        handleFriendAction("block", { username: friend.username }, `Blocked @${friend.username}.`),
      );
      actions.appendChild(blockBtn);

      const reportBtn = el("button", "", "Report");
      reportBtn.type = "button";
      reportBtn.addEventListener("click", () => {
        reportUsernameInput.value = friend.username;
        reportReasonInput.focus();
        notify(`Ready to report @${friend.username}. Enter an optional reason and submit.`);
      });
      actions.appendChild(reportBtn);

      li.appendChild(actions);
      friendsList.appendChild(li);
    }
  }

  function renderBlocked(blockedMap) {
    blockedList.replaceChildren();
    const entries = Object.keys(blockedMap || {});
    blockedEmpty.hidden = entries.length > 0;

    for (const username of entries) {
      const li = el("li", "online-item");
      const main = el("div", "online-item-main");
      main.appendChild(el("strong", "", `@${username}`));
      li.appendChild(main);

      const actions = el("div", "online-item-actions");
      const unblockBtn = el("button", "", "Unblock");
      unblockBtn.type = "button";
      unblockBtn.addEventListener("click", () =>
        handleFriendAction("unblock", { username }, `Unblocked @${username}.`),
      );
      actions.appendChild(unblockBtn);

      li.appendChild(actions);
      blockedList.appendChild(li);
    }
  }

  function renderReports(reports, isModerator) {
    reportsList.replaceChildren();
    const list = Array.isArray(reports) ? reports : [];
    reportsEmpty.hidden = list.length > 0;

    for (const rep of list) {
      const li = el("li", "online-item");
      const main = el("div", "online-item-main");
      const heading = isModerator
        ? `@${rep.reporter} reported @${rep.target}`
        : `Reported @${rep.target}`;
      main.appendChild(el("strong", "", heading));
      if (rep.reason) main.appendChild(el("span", "", rep.reason));
      if (rep.createdAt) main.appendChild(el("span", "meta", formatTimestamp(rep.createdAt)));
      li.appendChild(main);

      if (isModerator) {
        const actions = el("div", "online-item-actions");
        const fillModBtn = el("button", "", "Moderate");
        fillModBtn.type = "button";
        fillModBtn.addEventListener("click", () => {
          modUsernameInput.value = rep.target;
          modUsernameInput.focus();
        });
        actions.appendChild(fillModBtn);
        li.appendChild(actions);
      }

      reportsList.appendChild(li);
    }
  }

  function renderState(state) {
    if (destroyed || !state || !state.user) return;
    currentState = state;
    const user = state.user;
    const isMod = user.role === "moderator";

    const presence = user.presence || (user.away ? "away" : "online");
    sessionBadge.textContent = `@${user.username} (${PRESENCE_LABELS[presence] || presence})`;
    sessionBadge.className = `online-pill ${user.away ? "online-pill--away" : ""}`;
    logoutBtn.hidden = false;
    if (logoutAllBtn) logoutAllBtn.hidden = false;
    refreshBtn.disabled = false;

    friendsGuestNotice.hidden = true;
    friendsContent.hidden = false;
    authViews.hidden = true;
    accountView.hidden = false;
    modPanel.hidden = !isMod;

    renderProfileSummary(user);
    populateProfileForm(user);
    renderInvites(incomingList, incomingEmpty, state.incoming, "incoming");
    renderInvites(outgoingList, outgoingEmpty, state.outgoing, "outgoing");
    renderFriends(state.friends);
    renderBlocked(state.blocked);
    renderReports(state.reports, isMod);

    if (sharingCtrl) sharingCtrl.render?.(state);
    else void ensureSharing();
    if (experimentsCtrl) experimentsCtrl.render?.(state);
    else if (isExperimentsTabActive()) void ensureExperiments();
  }

  async function refresh() {
    if (destroyed || !client.isSignedIn()) return null;
    const myGen = sessionGen;
    const mySeq = ++stateSeq;
    clearError();
    try {
      const nextState = await client.request("state", {});
      if (destroyed || myGen !== sessionGen || mySeq !== stateSeq || !client.isSignedIn()) {
        return null;
      }
      renderState(nextState);
      return nextState;
    } catch (err) {
      if (err?.name === "AbortError" || myGen !== sessionGen) return null;
      if (err?.status === 401 || err?.code === "account_suspended") {
        sessionGen += 1;
        client.disconnect();
        scrubPrivateState();
      }
      showError(err);
      return null;
    }
  }

  async function handleFriendAction(action, payload, successMessage) {
    if (!client.isSignedIn()) return;
    const myGen = sessionGen;
    clearError();
    try {
      await client.request(action, payload);
      if (destroyed || myGen !== sessionGen) return;
      notify(successMessage);
      await refresh();
    } catch (err) {
      if (err?.name === "AbortError" || myGen !== sessionGen) return;
      showError(err);
    }
  }

  function connectToServer(rawUrl) {
    clearError();
    try {
      const normalized = validateOnlineBaseUrl(rawUrl);
      sessionGen += 1;
      stateSeq += 1;
      client.connect(normalized);
      serverUrlInput.value = normalized;
      scrubPrivateState();
      notify(`Connected to ${normalized}. Sign in or register in the Account tab.`);
    } catch (err) {
      showError(err);
    }
  }

  // Event listeners
  connectForm.addEventListener("submit", (event) => {
    event.preventDefault();
    connectToServer(serverUrlInput.value);
  });

  refreshBtn.addEventListener("click", async () => {
    const state = await refresh();
    if (state) notify("Online state refreshed.");
  });

  reconnectBtn.addEventListener("click", async () => {
    if (client.isSignedIn()) {
      const state = await refresh();
      if (state) notify("Reconnected and refreshed state.");
    } else {
      connectToServer(serverUrlInput.value || DEFAULT_ONLINE_BASE_URL);
    }
  });

  logoutBtn.addEventListener("click", async () => {
    sessionGen += 1;
    stateSeq += 1;
    const myGen = sessionGen;
    clearError();
    const logoutPromise = client.request("logout", {});
    scrubPrivateState();
    try {
      await logoutPromise;
    } catch {
      // Memory token is already dropped by online-client.js on logout.
    }
    if (destroyed || myGen !== sessionGen || client.isSignedIn()) return;
    notify("Signed out. Memory session and private state cleared.");
  });

  if (logoutAllBtn && logoutAllConfirmBox && logoutAllConfirmYes && logoutAllConfirmNo) {
    logoutAllBtn.addEventListener("click", () => {
      if (!client.isSignedIn()) return;
      clearError();
      logoutAllConfirmBox.hidden = false;
      logoutAllConfirmNo.focus?.();
    });

    logoutAllConfirmNo.addEventListener("click", () => {
      closeLogoutAllConfirm();
      notify("Sign out everywhere cancelled.");
      if (!logoutAllBtn.hidden) logoutAllBtn.focus?.();
    });

    logoutAllConfirmYes.addEventListener("click", async () => {
      closeLogoutAllConfirm();
      if (!client.isSignedIn()) return;
      sessionGen += 1;
      stateSeq += 1;
      const myGen = sessionGen;
      clearError();
      const logoutAllPromise = client.request("logoutAll", {});
      scrubPrivateState();
      let logoutAllErr = null;
      try {
        await logoutAllPromise;
      } catch (err) {
        logoutAllErr = err;
      }
      if (destroyed || myGen !== sessionGen || client.isSignedIn()) return;
      if (logoutAllErr) {
        showError(
          logoutAllErr?.message
            ? `Sign out everywhere failed: ${logoutAllErr.message}`
            : "Sign out everywhere failed.",
        );
        notify("Local session and private state cleared, but sign out everywhere failed.");
      } else {
        notify("Signed out everywhere. All sessions revoked and local private state cleared.");
      }
    });
  }

  copyRecoveryBtn.addEventListener("click", async () => {
    const code = recoveryValueEl.textContent;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      notify("Recovery code copied to clipboard.");
    } catch {
      notify("Select and copy the recovery code manually.");
    }
  });

  dismissRecoveryBtn.addEventListener("click", () => {
    hideRecoveryBanner();
    notify("Recovery code dismissed from screen.");
  });

  // Accessible tablist interaction
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => activateTab(tab));
    tab.addEventListener("keydown", (event) => {
      let nextIdx = -1;
      if (event.key === "ArrowRight") nextIdx = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") nextIdx = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") nextIdx = 0;
      else if (event.key === "End") nextIdx = tabs.length - 1;
      if (nextIdx >= 0) {
        event.preventDefault();
        activateTab(tabs[nextIdx], { focus: true });
      }
    });
  });

  // Auth forms
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    sessionGen += 1;
    stateSeq += 1;
    const myGen = sessionGen;
    clearError();
    hideRecoveryBanner();
    const username = loginUsernameInput.value.trim();
    const password = loginPasswordInput.value;
    loginPasswordInput.value = "";
    try {
      await client.request("login", { username, password });
      if (destroyed || myGen !== sessionGen) return;
      notify(`Signed in as @${username}.`);
      await refresh();
    } catch (err) {
      if (err?.name === "AbortError" || myGen !== sessionGen) return;
      showError(err);
    }
  });

  registerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    sessionGen += 1;
    stateSeq += 1;
    const myGen = sessionGen;
    clearError();
    hideRecoveryBanner();
    const username = regUsernameInput.value.trim();
    const password = regPasswordInput.value;
    const code = regCodeInput.value.trim();
    regPasswordInput.value = "";
    regCodeInput.value = "";
    try {
      const res = await client.request("register", { username, password, code });
      if (destroyed || myGen !== sessionGen) return;
      if (res?.recoveryCode) {
        showRecoveryBanner(res.recoveryCode);
      }
      notify(`Registered @${res?.user?.username || username}. Save your one-time recovery code.`);
      await refresh();
    } catch (err) {
      if (err?.name === "AbortError" || myGen !== sessionGen) return;
      showError(err);
    }
  });

  recoverForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    sessionGen += 1;
    stateSeq += 1;
    const myGen = sessionGen;
    clearError();
    const username = recUsernameInput.value.trim();
    const recoveryCode = recCodeInput.value.trim();
    const password = recPasswordInput.value;
    recCodeInput.value = "";
    recPasswordInput.value = "";
    try {
      const res = await client.request("recover", { username, recoveryCode, password });
      if (destroyed || myGen !== sessionGen) return;
      if (res?.recoveryCode) {
        showRecoveryBanner(res.recoveryCode);
      }
      notify("Password reset and all prior sessions revoked. Sign in with your new password.");
    } catch (err) {
      if (err?.name === "AbortError" || myGen !== sessionGen) return;
      showError(err);
    }
  });

  // Profile editor
  profDecorationPreset.addEventListener("change", () => {
    const val = profDecorationPreset.value;
    if (val !== "__custom__") {
      profDecorationInput.value = val;
    } else {
      profDecorationInput.focus();
    }
  });

  profDecorationInput.addEventListener("input", () => {
    const val = profDecorationInput.value;
    profDecorationPreset.value = DECORATION_PRESETS.has(val) ? val : "__custom__";
  });

  profileForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!client.isSignedIn()) return;
    const myGen = sessionGen;
    clearError();
    try {
      await client.request("profile", {
        displayName: profDisplayNameInput.value.trim(),
        bio: profBioInput.value,
        decoration: profDecorationInput.value,
        privacy: profPrivacySelect.value,
        away: profAwayCheckbox.checked,
        awayMessage: profAwayMessageInput.value.trim(),
      });
      if (destroyed || myGen !== sessionGen) return;
      notify("Profile updated.");
      await refresh();
    } catch (err) {
      if (err?.name === "AbortError" || myGen !== sessionGen) return;
      showError(err);
    }
  });

  // Friends, invites, reports, moderation
  inviteForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = inviteUsernameInput.value.trim();
    if (!username) return;
    await handleFriendAction("invite", { username }, `Invitation sent to @${username}.`);
    if (client.isSignedIn()) inviteUsernameInput.value = "";
  });

  reportForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = reportUsernameInput.value.trim();
    const reason = reportReasonInput.value.trim();
    if (!username) return;
    await handleFriendAction(
      "report",
      reason ? { username, reason } : { username },
      `Submitted report for @${username}.`,
    );
    if (client.isSignedIn()) {
      reportUsernameInput.value = "";
      reportReasonInput.value = "";
    }
  });

  moderateForm.addEventListener("submit", (event) => event.preventDefault());

  suspendBtn.addEventListener("click", async () => {
    const username = modUsernameInput.value.trim();
    if (!username) return;
    await handleFriendAction("moderate", { username, suspended: true }, `Suspended @${username}.`);
  });

  unsuspendBtn.addEventListener("click", async () => {
    const username = modUsernameInput.value.trim();
    if (!username) return;
    await handleFriendAction(
      "moderate",
      { username, suspended: false },
      `Unsuspended @${username}.`,
    );
  });

  // Explicit opt-in encrypted journal vault sync
  journalOptIn.addEventListener("change", () => {
    journalControls.hidden = !journalOptIn.checked;
    if (!journalOptIn.checked) {
      closeJournalConfirm();
      journalStatusEl.textContent = "";
    }
  });

  async function checkRemoteJournalStatus() {
    const myGen = sessionGen;
    clearError();
    const remote = await client.request("social", { op: "journalGet" });
    if (destroyed || myGen !== sessionGen) return null;
    const rev = Number.isSafeInteger(remote?.revision) ? remote.revision : 0;
    knownRemoteVaultRevision = rev;
    journalStatusEl.textContent = remote?.vault
      ? `Remote encrypted vault present (revision ${rev}).`
      : `No remote encrypted vault stored yet (revision ${rev}).`;
    return rev;
  }

  journalCheckBtn.addEventListener("click", async () => {
    if (!client.isSignedIn() || !journalOptIn.checked) return;
    const myGen = sessionGen;
    try {
      await checkRemoteJournalStatus();
    } catch (err) {
      if (err?.name === "AbortError" || destroyed || myGen !== sessionGen) return;
      showError(err);
    }
  });

  journalUploadBtn.addEventListener("click", async () => {
    if (!client.isSignedIn() || !journalOptIn.checked) return;
    const myGen = sessionGen;
    clearError();
    try {
      const rev = await checkRemoteJournalStatus();
      if (rev === null || destroyed || myGen !== sessionGen) return;
      pendingJournalAction = { type: "upload", expectedRevision: rev };
      journalConfirmText.textContent =
        rev > 0
          ? `Confirm upload: overwrite remote encrypted vault at revision ${rev}? Only ciphertext is sent.`
          : "Confirm initial upload of your encrypted local journal vault (revision 0)? Only ciphertext is sent.";
      journalConfirmBox.hidden = false;
    } catch (err) {
      if (err?.name === "AbortError" || destroyed || myGen !== sessionGen) return;
      showError(err);
    }
  });

  journalDownloadBtn.addEventListener("click", () => {
    if (!client.isSignedIn() || !journalOptIn.checked) return;
    clearError();
    pendingJournalAction = { type: "download" };
    journalConfirmText.textContent =
      "Confirm download: restore remote encrypted journal vault into this browser if no divergent local vault exists?";
    journalConfirmBox.hidden = false;
  });

  journalConfirmNo.addEventListener("click", () => {
    closeJournalConfirm();
    notify("Encrypted journal sync action cancelled.");
  });

  journalConfirmYes.addEventListener("click", async () => {
    if (!pendingJournalAction || !client.isSignedIn() || !journalOptIn.checked) {
      closeJournalConfirm();
      return;
    }
    const action = pendingJournalAction;
    const myGen = sessionGen;
    closeJournalConfirm();
    clearError();

    try {
      if (action.type === "upload") {
        const res = await uploadVault(client, action.expectedRevision);
        if (destroyed || myGen !== sessionGen) return;
        knownRemoteVaultRevision = res.revision;
        journalStatusEl.textContent = `Uploaded encrypted vault (revision ${res.revision}).`;
        notify(`Encrypted journal vault uploaded (revision ${res.revision}).`);
      } else if (action.type === "download") {
        const res = await downloadVault(client);
        if (destroyed || myGen !== sessionGen) return;
        knownRemoteVaultRevision = res.revision;
        if (res.alreadyInSync) {
          journalStatusEl.textContent = `Local and remote encrypted vaults are already in sync (revision ${res.revision}).`;
          notify("Encrypted journal vault is already in sync.");
        } else {
          journalStatusEl.textContent = `Restored encrypted vault to local storage (revision ${res.revision}).`;
          notify("Encrypted journal vault restored to local storage.");
        }
      }
    } catch (err) {
      if (err?.name === "AbortError" || myGen !== sessionGen) return;
      showError(err);
    }
  });

  function christopiaSuspend() {
    if (destroyed) return true;
    windowSuspended = true;
    syncExperimentsLifecycle();
    return true;
  }

  function christopiaResume() {
    if (destroyed) return true;
    windowSuspended = false;
    syncExperimentsLifecycle();
    return true;
  }

  function handlePageHide() {
    if (destroyed) return;
    sessionGen += 1;
    stateSeq += 1;
    client.disconnect();
    scrubPrivateState();
  }

  function christopiaClose() {
    destroyed = true;
    sessionGen += 1;
    stateSeq += 1;
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", syncExperimentsLifecycle);
    }
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("pagehide", handlePageHide);
    }
    client.disconnect();
    scrubPrivateState();
    sharingCtrl?.destroy?.();
    experimentsCtrl?.destroy?.();
    return true;
  }

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", syncExperimentsLifecycle);
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", handlePageHide);
  }

  // Initialize default server URL cleanly
  try {
    client.connect(serverUrlInput.value || DEFAULT_ONLINE_BASE_URL);
  } catch {
    client.connect(DEFAULT_ONLINE_BASE_URL);
  }
  scrubPrivateState();
  syncExperimentsLifecycle();
  notify("Ready. Connect to your local Christopia server and sign in.");

  return {
    christopiaClose,
    christopiaSuspend,
    christopiaResume,
    client,
    refresh,
  };
}

let instance = null;
if (typeof document !== "undefined" && document.getElementById("online-app")) {
  instance = initOnlineUi();
}

export function christopiaClose() {
  if (instance) {
    return instance.christopiaClose();
  }
  return true;
}

export function christopiaSuspend() {
  if (instance) {
    return instance.christopiaSuspend();
  }
  return true;
}

export function christopiaResume() {
  if (instance) {
    return instance.christopiaResume();
  }
  return true;
}

if (typeof window !== "undefined") {
  window.christopiaClose = christopiaClose;
  window.christopiaSuspend = christopiaSuspend;
  window.christopiaResume = christopiaResume;
}
