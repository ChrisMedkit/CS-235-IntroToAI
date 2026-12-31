// Christopia Arcade: Pixel Draw ("draw")
// Offline solo pixel target matching & free drawing, plus opt-in cooperative
// friend mode via ../../core/networking/online-client.js and POST /online/arcade.
// Zero auth storage; snapshot() returns validated solo save only (null in co-op).

import {
  DEFAULT_ONLINE_BASE_URL,
  createOnlineClient,
  validateOnlineBaseUrl,
} from "../../core/networking/online-client.js";
import { isPlainObject } from "../../shared/utilities/guards.js";

export const GRID_WIDTH = 16;
export const GRID_HEIGHT = 16;
export const GRID_SIZE = GRID_WIDTH * GRID_HEIGHT;
export const MAX_COLOR = 5;
const MAX_UNDO_HISTORY = 100;
const VALID_SKINS = new Set(["blue", "amber", "mint"]);

export const PALETTE = Object.freeze([
  Object.freeze({ id: 0, name: "Blank", short: "0" }),
  Object.freeze({ id: 1, name: "Navy", short: "1" }),
  Object.freeze({ id: 2, name: "Cyan", short: "2" }),
  Object.freeze({ id: 3, name: "Gold", short: "3" }),
  Object.freeze({ id: 4, name: "Coral", short: "4" }),
  Object.freeze({ id: 5, name: "Mint", short: "5" }),
]);

function parsePixelArt(rows) {
  const out = new Array(GRID_SIZE);
  let idx = 0;
  for (const row of rows) {
    for (let c = 0; c < GRID_WIDTH; c++) {
      out[idx++] = Number(row[c]);
    }
  }
  return Object.freeze(out);
}

export const SOLO_TARGETS = Object.freeze([
  Object.freeze({
    name: "Pixel Rocket",
    cells: parsePixelArt([
      "0000000110000000",
      "0000001221000000",
      "0000012222100000",
      "0000011111100000",
      "0000111331110000",
      "0000113333110000",
      "0000113333110000",
      "0000111331110000",
      "0000111111110000",
      "0001211111121000",
      "0012211111122100",
      "0012111111112100",
      "0011001111001100",
      "0000004554000000",
      "0000045555400000",
      "0000004444000000",
    ]),
  }),
  Object.freeze({
    name: "Pixel Crown",
    cells: parsePixelArt([
      "0000000000000000",
      "0000000110000000",
      "0100001221000010",
      "1310001221000131",
      "0110012332100110",
      "0121012222101210",
      "0121122442211210",
      "0122222442222210",
      "0122222222222210",
      "0124223223224210",
      "0122222222222210",
      "0155555555555510",
      "0153555445553510",
      "0155555555555510",
      "0111111111111110",
      "0000000000000000",
    ]),
  }),
  Object.freeze({
    name: "Pixel Cottage",
    cells: parsePixelArt([
      "0000000000000000",
      "0000000110000000",
      "0000001221000000",
      "0000012222101100",
      "0000122222212100",
      "0001222222222100",
      "0012222222222210",
      "0111111111111110",
      "0013333333333100",
      "0013553333553100",
      "0013553443553100",
      "0013333443333100",
      "0013333443333100",
      "0013333443333100",
      "0011111111111100",
      "0000000000000000",
    ]),
  }),
  Object.freeze({
    name: "Pixel Cat",
    cells: parsePixelArt([
      "0000000000000000",
      "0011000000001100",
      "0013100000013100",
      "0013211111123100",
      "0012222222222100",
      "0012222222222100",
      "0122442222442210",
      "0122442222442210",
      "0122222332222210",
      "0012222222222100",
      "0001222222221000",
      "0001555555551000",
      "0001222552221000",
      "0001222222221000",
      "0000111111110000",
      "0000000000000000",
    ]),
  }),
  Object.freeze({
    name: "Pixel Gem",
    cells: parsePixelArt([
      "0000000000000000",
      "0000111111110000",
      "0001222222221000",
      "0012255225522100",
      "0122555225552210",
      "0111111111111110",
      "0122255225522210",
      "0012225225222100",
      "0001222222221000",
      "0000122222210000",
      "0000012222100000",
      "0000001221000000",
      "0000000110000000",
      "0000000000000000",
      "0000000000000000",
      "0000000000000000",
    ]),
  }),
]);

function normalizeSeed(seed) {
  const n = Number(seed);
  if (!Number.isFinite(n)) return 1;
  return (Math.trunc(n) >>> 0) || 1;
}

function normalizeSkin(skin) {
  return VALID_SKINS.has(skin) ? skin : "blue";
}

function createEmptyCells() {
  return new Array(GRID_SIZE).fill(0);
}

export function computeScore(cells, target) {
  if (!Array.isArray(cells) || !Array.isArray(target)) return 0;
  let score = 0;
  for (let i = 0; i < GRID_SIZE; i++) {
    const c = cells[i] ?? 0;
    const t = target[i] ?? 0;
    if (t !== 0 && c === t) {
      score += 1;
    } else if (t === 0 && c !== 0) {
      score -= 1;
    }
  }
  return score;
}

export function computeMaxScore(target) {
  if (!Array.isArray(target)) return 0;
  let max = 0;
  for (let i = 0; i < GRID_SIZE; i++) {
    if ((target[i] ?? 0) !== 0) max += 1;
  }
  return max;
}

export function isExactMatch(cells, target) {
  if (!Array.isArray(cells) || !Array.isArray(target)) return false;
  if (cells.length !== GRID_SIZE || target.length !== GRID_SIZE) return false;
  for (let i = 0; i < GRID_SIZE; i++) {
    if (cells[i] !== target[i]) return false;
  }
  return true;
}

export function validateSoloSave(raw) {
  if (!isPlainObject(raw)) return false;
  if (raw.version !== 1) return false;
  if (raw.id !== undefined && raw.id !== "draw") return false;
  if (!Number.isSafeInteger(raw.seed) || raw.seed < 0) return false;
  if (raw.mode !== "target" && raw.mode !== "free") return false;
  if (
    !Number.isInteger(raw.targetIndex) ||
    raw.targetIndex < 0 ||
    raw.targetIndex >= SOLO_TARGETS.length
  ) {
    return false;
  }
  if (!Number.isInteger(raw.activeColor) || raw.activeColor < 0 || raw.activeColor > MAX_COLOR) {
    return false;
  }
  if (!Array.isArray(raw.cells) || raw.cells.length !== GRID_SIZE) return false;
  for (let i = 0; i < GRID_SIZE; i++) {
    const c = raw.cells[i];
    if (!Number.isInteger(c) || c < 0 || c > MAX_COLOR) return false;
  }
  if (typeof raw.won !== "boolean") return false;
  return true;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function mount({
  root,
  id = "draw",
  seed = 1,
  initial = null,
  skin = "blue",
  notify,
  finish,
  fetchImpl,
  pollIntervalMs = 1800,
} = {}) {
  if (!root || typeof root.appendChild !== "function" || typeof root.replaceChildren !== "function") {
    throw new TypeError("mount() requires a valid DOM root element.");
  }
  if (id !== "draw") {
    throw new Error(`Unsupported arcade id "${String(id)}"; expected "draw".`);
  }

  const normalizedSeed = normalizeSeed(seed);
  const normalizedSkin = normalizeSkin(skin);
  const effectivePollMs =
    typeof pollIntervalMs === "number" && Number.isFinite(pollIntervalMs) && pollIntervalMs >= 100
      ? pollIntervalMs
      : 1800;

  let destroyed = false;
  let suspended = false;
  let viewMode = "solo"; // "solo" | "coop"
  let cursorIndex = 0;
  let isDrawing = false;
  let drawColor = 1;

  // Solo state
  const initialValid = validateSoloSave(initial);
  const soloState = initialValid
    ? {
        mode: initial.mode,
        targetIndex: initial.targetIndex,
        activeColor: initial.activeColor,
        cells: initial.cells.slice(),
        won: initial.won,
      }
    : {
        mode: "target",
        targetIndex: normalizedSeed % SOLO_TARGETS.length,
        activeColor: 1,
        cells: createEmptyCells(),
        won: false,
      };
  let soloVictoryFired = Boolean(soloState.won);
  const undoStack = [];

  // Cooperative multiplayer state (strictly memory-only, never persisted)
  const client = createOnlineClient({
    fetchImpl,
    onAuthInvalidated: (info) => {
      if (destroyed) return;
      handleAuthInvalidated(
        info?.code === "account_suspended"
          ? "Account suspended. Auth and co-op state cleared."
          : "Session expired or signed out. Auth state cleared.",
      );
    },
  });
  let sessionGen = 0;
  let matchGen = 0;
  let pollTimer = null;
  let serverUrl = DEFAULT_ONLINE_BASE_URL;
  let currentUser = null;
  let friends = [];
  let selectedFriend = null;
  let coopRevision = 0;
  let coopCells = createEmptyCells();
  let coopTarget = null;
  let coopScore = 0;
  let coopVictoryFired = false;
  let pendingMutation = null; // { payload, friend }
  let inFlightMutation = false;
  let mutationSeq = 0;

  let statusMessage =
    soloState.mode === "target"
      ? `Target: ${SOLO_TARGETS[soloState.targetIndex].name}`
      : "Free Draw mode";
  let statusKind = soloState.won ? "won" : "normal";

  function safeNotify(message) {
    const text = message === undefined || message === null ? "" : String(message);
    statusMessage = text;
    if (!destroyed && typeof notify === "function") {
      notify(text);
    }
  }

  function safeFinish(score, label) {
    if (!destroyed && typeof finish === "function") {
      finish(score, label);
    }
  }

  function nextMutationId() {
    mutationSeq += 1;
    const rand = Math.random().toString(36).slice(2, 8);
    return `draw-${mutationSeq}-${Date.now().toString(36)}-${rand}`;
  }

  // ---------------- DOM Construction ----------------
  const container = el("section", "arcade-draw");
  container.setAttribute("data-skin", normalizedSkin);
  container.setAttribute("aria-label", "Christopia Pixel Draw");

  // Header
  const header = el("header", "ad-header");
  const titleGroup = el("div", "ad-title-group");
  const titleEl = el("h2", "ad-title", "Pixel Draw");
  const modeBadge = el("span", "ad-badge", "Offline Solo");
  titleGroup.appendChild(titleEl);
  titleGroup.appendChild(modeBadge);

  const modeTabs = el("div", "ad-mode-tabs");
  const soloTabBtn = el("button", "ad-btn is-active", "Solo");
  soloTabBtn.type = "button";
  const coopTabBtn = el("button", "ad-btn", "Co-op Online");
  coopTabBtn.type = "button";
  modeTabs.appendChild(soloTabBtn);
  modeTabs.appendChild(coopTabBtn);

  header.appendChild(titleGroup);
  header.appendChild(modeTabs);

  // Status bar
  const statusBar = el("div", "ad-status-bar");
  statusBar.setAttribute("role", "status");
  statusBar.setAttribute("aria-live", "polite");
  const statusTextEl = el("span", "ad-status-text", statusMessage);
  statusBar.appendChild(statusTextEl);

  // Workspace
  const workspace = el("div", "ad-workspace");
  const canvasCard = el("div", "ad-canvas-card");
  const sideCard = el("div", "ad-side-card");

  // Interactive 16x16 grid
  const gridWrap = el("div", "ad-grid-wrap");
  const gridEl = el("div", "ad-grid");
  gridEl.tabIndex = 0;
  gridEl.setAttribute("role", "grid");
  gridEl.setAttribute("aria-label", "16 by 16 pixel canvas");
  const cellEls = [];
  for (let i = 0; i < GRID_SIZE; i++) {
    const cell = el("div", "ad-cell");
    cell.dataset.index = String(i);
    cell.dataset.color = "0";
    cell.setAttribute("role", "gridcell");
    const r = Math.floor(i / GRID_WIDTH) + 1;
    const c = (i % GRID_WIDTH) + 1;
    cell.setAttribute("aria-label", `Row ${r} Column ${c}`);
    cellEls.push(cell);
    gridEl.appendChild(cell);
  }
  gridWrap.appendChild(gridEl);

  // Palette
  const paletteEl = el("div", "ad-palette");
  paletteEl.setAttribute("role", "group");
  paletteEl.setAttribute("aria-label", "Color palette");
  const swatchEls = [];
  for (const entry of PALETTE) {
    const btn = el("button", "ad-swatch");
    btn.type = "button";
    btn.dataset.color = String(entry.id);
    btn.setAttribute("aria-label", `${entry.name} (${entry.short})`);
    const chip = el("span", "ad-swatch-chip");
    chip.dataset.color = String(entry.id);
    const label = el("span", "", `${entry.short}:${entry.name}`);
    btn.appendChild(chip);
    btn.appendChild(label);
    swatchEls.push(btn);
    paletteEl.appendChild(btn);
  }

  // Action buttons row
  const actionsRow = el("div", "ad-actions-row");
  const actionsLeft = el("div", "ad-actions-group");
  const undoBtn = el("button", "ad-btn", "Undo");
  undoBtn.type = "button";
  const resetBtn = el("button", "ad-btn ad-btn--danger", "Reset");
  resetBtn.type = "button";
  actionsLeft.appendChild(undoBtn);
  actionsLeft.appendChild(resetBtn);

  const actionsRight = el("div", "ad-actions-group");
  const soloModeToggleBtn = el("button", "ad-btn", "Free Draw");
  soloModeToggleBtn.type = "button";
  const nextTargetBtn = el("button", "ad-btn", "Next Target");
  nextTargetBtn.type = "button";
  actionsRight.appendChild(soloModeToggleBtn);
  actionsRight.appendChild(nextTargetBtn);

  actionsRow.appendChild(actionsLeft);
  actionsRow.appendChild(actionsRight);

  const helpText = el(
    "p",
    "ad-help-text",
    "Click/drag or Arrows + Space to paint. Keys 0-5 pick color. Right-click/Backspace erases.",
  );

  canvasCard.appendChild(gridWrap);
  canvasCard.appendChild(paletteEl);
  canvasCard.appendChild(actionsRow);
  canvasCard.appendChild(helpText);

  // Side card: Target Preview + Score + Co-op Online panel
  const previewHeader = el("div", "ad-preview-header");
  const previewTitleEl = el("h3", "ad-section-title", "Target Preview");
  const targetNameEl = el("span", "ad-badge ad-badge--muted", "");
  previewHeader.appendChild(previewTitleEl);
  previewHeader.appendChild(targetNameEl);

  const previewWrap = el("div", "ad-preview-wrap");
  const previewGridEl = el("div", "ad-preview-grid");
  const previewCellEls = [];
  for (let i = 0; i < GRID_SIZE; i++) {
    const pCell = el("div", "ad-preview-cell");
    pCell.dataset.color = "0";
    previewCellEls.push(pCell);
    previewGridEl.appendChild(pCell);
  }
  previewWrap.appendChild(previewGridEl);

  const scoreBox = el("div", "ad-score-box");
  const scoreLabelEl = el("span", "", "Score");
  const scoreValueEl = el("span", "", "0 / 0");
  scoreBox.appendChild(scoreLabelEl);
  scoreBox.appendChild(scoreValueEl);

  sideCard.appendChild(previewHeader);
  sideCard.appendChild(previewWrap);
  sideCard.appendChild(scoreBox);

  // Co-op Online Panel (hidden when in Solo mode)
  const coopPanel = el("div", "ad-coop-panel");
  coopPanel.hidden = true;

  const coopHeader = el("div", "ad-preview-header");
  const coopHeading = el("h3", "ad-section-title", "Co-op Online");
  const coopSessionBadge = el("span", "ad-badge ad-badge--muted", "Signed out");
  coopHeader.appendChild(coopHeading);
  coopHeader.appendChild(coopSessionBadge);
  coopPanel.appendChild(coopHeader);

  // Login Form
  const loginForm = el("form", "ad-form");
  const urlField = el("div", "ad-field");
  const urlLabel = el("label", "", "Server URL");
  const urlInput = el("input", "ad-input");
  urlInput.type = "url";
  urlInput.value = serverUrl;
  urlInput.placeholder = DEFAULT_ONLINE_BASE_URL;
  urlField.appendChild(urlLabel);
  urlField.appendChild(urlInput);

  const userField = el("div", "ad-field");
  const userLabel = el("label", "", "Username");
  const userInput = el("input", "ad-input");
  userInput.type = "text";
  userInput.autocomplete = "off";
  userInput.placeholder = "alice";
  userField.appendChild(userLabel);
  userField.appendChild(userInput);

  const passField = el("div", "ad-field");
  const passLabel = el("label", "", "Password");
  const passInput = el("input", "ad-input");
  passInput.type = "password";
  passInput.autocomplete = "off";
  passField.appendChild(passLabel);
  passField.appendChild(passInput);

  const loginBtn = el("button", "ad-btn", "Connect & Sign In");
  loginBtn.type = "submit";
  loginForm.appendChild(urlField);
  loginForm.appendChild(userField);
  loginForm.appendChild(passField);
  loginForm.appendChild(loginBtn);
  coopPanel.appendChild(loginForm);

  // Signed-in controls
  const coopControls = el("div", "ad-form");
  coopControls.hidden = true;

  const coopToolbar = el("div", "ad-actions-group");
  const reconnectBtn = el("button", "ad-btn", "Reconnect");
  reconnectBtn.type = "button";
  const refreshFriendsBtn = el("button", "ad-btn", "Refresh Friends");
  refreshFriendsBtn.type = "button";
  const logoutBtn = el("button", "ad-btn ad-btn--danger", "Logout");
  logoutBtn.type = "button";
  coopToolbar.appendChild(reconnectBtn);
  coopToolbar.appendChild(refreshFriendsBtn);
  coopToolbar.appendChild(logoutBtn);

  const pendingBox = el("div", "ad-pending-box");
  pendingBox.hidden = true;
  const pendingText = el("span", "", "Unacknowledged move ready to retry.");
  const retryBtn = el("button", "ad-btn", "Retry Move");
  retryBtn.type = "button";
  pendingBox.appendChild(pendingText);
  pendingBox.appendChild(retryBtn);

  const friendsTitle = el("h4", "ad-section-title", "Reciprocal Friends");
  const friendsEmptyEl = el("p", "ad-help-text", "No reciprocal friends yet.");
  const friendsListEl = el("ul", "ad-friends-list");

  const coopMatchInfo = el("div", "ad-actions-row");
  const coopRevText = el("span", "ad-help-text", "No friend selected");
  const revokeFriendBtn = el("button", "ad-btn ad-btn--danger", "Revoke Friend");
  revokeFriendBtn.type = "button";
  revokeFriendBtn.hidden = true;
  coopMatchInfo.appendChild(coopRevText);
  coopMatchInfo.appendChild(revokeFriendBtn);

  coopControls.appendChild(coopToolbar);
  coopControls.appendChild(pendingBox);
  coopControls.appendChild(friendsTitle);
  coopControls.appendChild(friendsEmptyEl);
  coopControls.appendChild(friendsListEl);
  coopControls.appendChild(coopMatchInfo);
  coopPanel.appendChild(coopControls);

  sideCard.appendChild(coopPanel);
  workspace.appendChild(canvasCard);
  workspace.appendChild(sideCard);

  container.appendChild(header);
  container.appendChild(statusBar);
  container.appendChild(workspace);
  root.replaceChildren(container);

  // ---------------- Rendering ----------------
  function render() {
    if (destroyed) return;

    const isCoop = viewMode === "coop";
    soloTabBtn.classList.toggle("is-active", !isCoop);
    coopTabBtn.classList.toggle("is-active", isCoop);
    modeBadge.textContent = isCoop ? "Co-op Online" : "Offline Solo";

    statusBar.classList.toggle("is-won", statusKind === "won");
    statusBar.classList.toggle("is-error", statusKind === "error");
    statusTextEl.textContent = statusMessage;

    const activeCells = isCoop ? coopCells : soloState.cells;
    for (let i = 0; i < GRID_SIZE; i++) {
      const cell = cellEls[i];
      const color = String(activeCells[i] ?? 0);
      if (cell.dataset.color !== color) {
        cell.dataset.color = color;
      }
      cell.classList.toggle("is-cursor", i === cursorIndex);
    }

    for (const sw of swatchEls) {
      sw.classList.toggle("is-selected", Number(sw.dataset.color) === soloState.activeColor);
    }

    if (!isCoop) {
      coopPanel.hidden = true;
      soloModeToggleBtn.hidden = false;
      nextTargetBtn.hidden = soloState.mode !== "target";
      undoBtn.hidden = false;
      undoBtn.disabled = undoStack.length === 0;
      resetBtn.disabled = soloState.cells.every((c) => c === 0);
      soloModeToggleBtn.textContent = soloState.mode === "target" ? "Free Draw" : "Target Match";

      if (soloState.mode === "target") {
        const targetObj = SOLO_TARGETS[soloState.targetIndex];
        previewWrap.hidden = false;
        targetNameEl.textContent = targetObj.name;
        for (let i = 0; i < GRID_SIZE; i++) {
          previewCellEls[i].dataset.color = String(targetObj.cells[i]);
        }
        const score = computeScore(soloState.cells, targetObj.cells);
        const maxScore = computeMaxScore(targetObj.cells);
        scoreLabelEl.textContent = soloState.won ? "Matched!" : "Score";
        scoreValueEl.textContent = `${score} / ${maxScore}`;
      } else {
        previewWrap.hidden = true;
        targetNameEl.textContent = "Free Draw";
        const paintedCount = soloState.cells.reduce((acc, c) => acc + (c !== 0 ? 1 : 0), 0);
        scoreLabelEl.textContent = "Painted";
        scoreValueEl.textContent = `${paintedCount} px`;
      }
    } else {
      coopPanel.hidden = false;
      soloModeToggleBtn.hidden = true;
      nextTargetBtn.hidden = true;
      undoBtn.hidden = true;
      resetBtn.disabled = !client.isSignedIn() || !selectedFriend || Boolean(pendingMutation);

      const signedIn = client.isSignedIn();
      loginForm.hidden = signedIn;
      coopControls.hidden = !signedIn;
      coopSessionBadge.textContent = signedIn && currentUser ? `@${currentUser}` : "Signed out";

      if (signedIn && selectedFriend && Array.isArray(coopTarget)) {
        previewWrap.hidden = false;
        targetNameEl.textContent = `vs @${selectedFriend}`;
        for (let i = 0; i < GRID_SIZE; i++) {
          previewCellEls[i].dataset.color = String(coopTarget[i] ?? 0);
        }
        const maxScore = computeMaxScore(coopTarget);
        const won = maxScore > 0 && isExactMatch(coopCells, coopTarget);
        scoreLabelEl.textContent = won ? "Matched!" : `Rev ${coopRevision}`;
        scoreValueEl.textContent = `${coopScore} / ${maxScore}`;
      } else {
        previewWrap.hidden = true;
        targetNameEl.textContent = signedIn ? "Pick friend" : "Sign in";
        scoreLabelEl.textContent = "Co-op";
        scoreValueEl.textContent = "--";
      }

      pendingBox.hidden = !pendingMutation;
      renderFriendsList();
    }
  }

  function renderFriendsList() {
    friendsListEl.replaceChildren();
    friendsEmptyEl.hidden = friends.length > 0;
    for (const friend of friends) {
      const uname = friend?.username;
      if (typeof uname !== "string" || !uname) continue;
      const li = el("li", "ad-friend-item");
      li.classList.toggle("is-selected", selectedFriend === uname);
      const label = el("span", "", `@${uname}`);
      const selectBtn = el("button", "ad-btn", selectedFriend === uname ? "Playing" : "Play");
      selectBtn.type = "button";
      selectBtn.disabled = selectedFriend === uname;
      selectBtn.addEventListener("click", () => {
        selectFriend(uname);
      });
      li.appendChild(label);
      li.appendChild(selectBtn);
      friendsListEl.appendChild(li);
    }

    if (selectedFriend) {
      coopRevText.textContent = `Playing with @${selectedFriend} (rev ${coopRevision})`;
      revokeFriendBtn.hidden = false;
    } else {
      coopRevText.textContent = "No friend selected";
      revokeFriendBtn.hidden = true;
    }
  }

  // ---------------- Solo Actions ----------------
  function evaluateSoloVictory() {
    if (soloState.mode !== "target") return;
    const targetObj = SOLO_TARGETS[soloState.targetIndex];
    const matched = isExactMatch(soloState.cells, targetObj.cells);
    soloState.won = matched;
    if (matched) {
      statusKind = "won";
      const score = computeScore(soloState.cells, targetObj.cells);
      if (!soloVictoryFired) {
        soloVictoryFired = true;
        safeNotify(`Victory! Completed ${targetObj.name} (Score ${score}).`);
        safeFinish(score, targetObj.name);
      }
    } else {
      statusKind = "normal";
    }
  }

  function paintSoloCell(index, color) {
    if (index < 0 || index >= GRID_SIZE) return;
    if (color < 0 || color > MAX_COLOR) return;
    const prev = soloState.cells[index];
    if (prev === color) return;

    undoStack.push({ type: "cell", index, prev, next: color });
    if (undoStack.length > MAX_UNDO_HISTORY) {
      undoStack.shift();
    }
    soloState.cells[index] = color;
    evaluateSoloVictory();
    render();
  }

  function undoSolo() {
    if (undoStack.length === 0) return;
    const entry = undoStack.pop();
    if (entry.type === "cell") {
      soloState.cells[entry.index] = entry.prev;
    } else if (entry.type === "reset") {
      soloState.cells = entry.prevCells.slice();
    }
    evaluateSoloVictory();
    safeNotify("Undid last action.");
    render();
  }

  function resetSolo() {
    if (soloState.cells.every((c) => c === 0)) return;
    undoStack.push({ type: "reset", prevCells: soloState.cells.slice() });
    if (undoStack.length > MAX_UNDO_HISTORY) {
      undoStack.shift();
    }
    soloState.cells = createEmptyCells();
    soloState.won = false;
    soloVictoryFired = false;
    statusKind = "normal";
    safeNotify("Canvas reset.");
    render();
  }

  function switchSoloTarget() {
    soloState.targetIndex = (soloState.targetIndex + 1) % SOLO_TARGETS.length;
    soloState.cells = createEmptyCells();
    soloState.won = false;
    soloVictoryFired = false;
    undoStack.length = 0;
    statusKind = "normal";
    safeNotify(`Target: ${SOLO_TARGETS[soloState.targetIndex].name}`);
    render();
  }

  function toggleSoloPlayMode() {
    soloState.mode = soloState.mode === "target" ? "free" : "target";
    statusKind = "normal";
    if (soloState.mode === "target") {
      evaluateSoloVictory();
      if (!soloState.won) {
        safeNotify(`Target: ${SOLO_TARGETS[soloState.targetIndex].name}`);
      }
    } else {
      safeNotify("Free Draw mode.");
    }
    render();
  }

  // ---------------- Co-op Online Actions ----------------
  function stopPolling() {
    if (pollTimer !== null) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function clearCoopMatchState() {
    matchGen += 1;
    stopPolling();
    selectedFriend = null;
    coopRevision = 0;
    coopCells = createEmptyCells();
    coopTarget = null;
    coopScore = 0;
    coopVictoryFired = false;
    pendingMutation = null;
    inFlightMutation = false;
  }

  function scrubAllAuthAndCoopState({ clearUser = true } = {}) {
    sessionGen += 1;
    clearCoopMatchState();
    currentUser = null;
    friends = [];
    passInput.value = "";
    if (clearUser) {
      userInput.value = "";
    }
  }

  function handleFriendshipRevoked(message = "Friendship revoked or unavailable; co-op board cleared.") {
    clearCoopMatchState();
    statusKind = "error";
    safeNotify(message);
    render();
  }

  function handleAuthInvalidated(message = "Session expired or signed out. Auth state cleared.") {
    if (destroyed) return;
    client.disconnect();
    scrubAllAuthAndCoopState();
    statusKind = "error";
    safeNotify(message);
    render();
  }

  function applyCoopBoard(res) {
    if (!res || !Array.isArray(res.cells) || res.cells.length !== GRID_SIZE) return;
    coopRevision = Number.isSafeInteger(res.revision) ? res.revision : coopRevision;
    coopCells = res.cells.slice();
    coopTarget = Array.isArray(res.target) && res.target.length === GRID_SIZE ? res.target.slice() : null;
    coopScore = typeof res.score === "number" ? res.score : computeScore(coopCells, coopTarget || []);

    if (coopTarget && isExactMatch(coopCells, coopTarget)) {
      statusKind = "won";
      if (!coopVictoryFired) {
        coopVictoryFired = true;
        safeNotify(`Co-op Victory with @${selectedFriend}! Score: ${coopScore}`);
        safeFinish(coopScore, `Co-op (${selectedFriend})`);
      }
    } else {
      if (coopCells.every((c) => c === 0)) {
        coopVictoryFired = false;
      }
      if (statusKind === "won") statusKind = "normal";
    }
  }

  async function refreshAccountState({ silent = false } = {}) {
    if (destroyed || !client.isSignedIn()) return null;
    const mySessionGen = sessionGen;
    try {
      const state = await client.request("state", {});
      if (destroyed || mySessionGen !== sessionGen || !client.isSignedIn()) return null;
      currentUser = typeof state?.user?.username === "string" ? state.user.username : currentUser;
      friends = Array.isArray(state?.friends) ? state.friends : [];

      if (selectedFriend && !friends.some((f) => f?.username === selectedFriend)) {
        handleFriendshipRevoked(`@${selectedFriend} is no longer a reciprocal friend; co-op board cleared.`);
        return state;
      }
      render();
      return state;
    } catch (err) {
      if (err?.name === "AbortError" || destroyed || mySessionGen !== sessionGen) return null;
      if (err?.status === 401 || err?.code === "account_suspended") {
        handleAuthInvalidated();
        return null;
      }
      if (!silent) {
        statusKind = "error";
        safeNotify(err?.message || "Failed to refresh online state.");
        render();
      }
      return null;
    }
  }

  async function fetchCoopState({ silent = false } = {}) {
    if (destroyed || !client.isSignedIn() || !selectedFriend) return null;
    const mySessionGen = sessionGen;
    const myMatchGen = matchGen;
    const friend = selectedFriend;
    try {
      const res = await client.request("arcade", { op: "state", to: friend });
      if (destroyed || mySessionGen !== sessionGen || myMatchGen !== matchGen) return null;
      applyCoopBoard(res);
      if (!silent && statusKind !== "won") {
        statusKind = "normal";
        safeNotify(`Synced co-op board with @${friend} (rev ${coopRevision}).`);
      }
      render();
      return res;
    } catch (err) {
      if (err?.name === "AbortError" || destroyed || mySessionGen !== sessionGen || myMatchGen !== matchGen) {
        return null;
      }
      if (err?.status === 401 || err?.code === "account_suspended") {
        handleAuthInvalidated();
        return null;
      }
      if (err?.status === 403 || err?.code === "share_forbidden") {
        handleFriendshipRevoked();
        await refreshAccountState({ silent: true });
        return null;
      }
      if (!silent) {
        statusKind = "error";
        safeNotify(err?.message || "Failed to fetch co-op board.");
        render();
      }
      return null;
    }
  }

  function schedulePoll() {
    stopPolling();
    if (
      destroyed ||
      suspended ||
      viewMode !== "coop" ||
      !client.isSignedIn() ||
      !selectedFriend
    ) {
      return;
    }
    const mySessionGen = sessionGen;
    const myMatchGen = matchGen;
    pollTimer = setTimeout(async () => {
      pollTimer = null;
      if (
        destroyed ||
        suspended ||
        mySessionGen !== sessionGen ||
        myMatchGen !== matchGen ||
        viewMode !== "coop" ||
        !client.isSignedIn() ||
        !selectedFriend
      ) {
        return;
      }
      if (pendingMutation && !inFlightMutation) {
        await sendCoopMutation(pendingMutation.payload, pendingMutation.friend, { isRetry: true });
      } else if (!inFlightMutation) {
        await fetchCoopState({ silent: true });
      }
      if (
        !destroyed &&
        !suspended &&
        mySessionGen === sessionGen &&
        myMatchGen === matchGen &&
        viewMode === "coop" &&
        client.isSignedIn() &&
        selectedFriend
      ) {
        schedulePoll();
      }
    }, effectivePollMs);
  }

  function isLostAckError(err) {
    if (!err) return false;
    if (err.code === "OFFLINE") return true;
    if (typeof err.status === "number" && err.status >= 500) return true;
    if (err.message === "Invalid JSON response from server.") return true;
    return false;
  }

  async function sendCoopMutation(payload, friend, { isRetry = false } = {}) {
    if (destroyed || !client.isSignedIn() || !friend) return null;
    if (inFlightMutation) return null;

    const mySessionGen = sessionGen;
    const myMatchGen = matchGen;
    inFlightMutation = true;

    try {
      const res = await client.request("arcade", payload);
      if (destroyed || mySessionGen !== sessionGen || myMatchGen !== matchGen) return null;
      pendingMutation = null;
      applyCoopBoard(res);
      if (statusKind !== "won") {
        statusKind = "normal";
        safeNotify(
          isRetry
            ? `Retried move succeeded (rev ${coopRevision}).`
            : payload.op === "reset"
              ? `Co-op board reset (rev ${coopRevision}).`
              : `Painted pixel (rev ${coopRevision}).`,
        );
      }
      render();
      return res;
    } catch (err) {
      if (err?.name === "AbortError" || destroyed || mySessionGen !== sessionGen || myMatchGen !== matchGen) {
        return null;
      }
      if (err?.status === 401 || err?.code === "account_suspended") {
        handleAuthInvalidated();
        return null;
      }
      if (err?.status === 403 || err?.code === "share_forbidden") {
        handleFriendshipRevoked();
        await refreshAccountState({ silent: true });
        return null;
      }
      if (err?.status === 409 && err?.code !== "idempotency_conflict") {
        // Stale expectedRevision -> drop stale mutation and refresh from server
        pendingMutation = null;
        statusKind = "normal";
        safeNotify("Board changed on server (stale revision); refreshing...");
        await fetchCoopState({ silent: true });
        render();
        return null;
      }
      if (isLostAckError(err)) {
        // Preserve exact same mutationId & expectedRevision for safe idempotent retry
        pendingMutation = { payload, friend };
        statusKind = "error";
        safeNotify("Ack lost or offline; move queued for retry with same mutationId.");
        render();
        return null;
      }
      pendingMutation = null;
      statusKind = "error";
      safeNotify(err?.message || "Co-op move failed.");
      render();
      return null;
    } finally {
      if (mySessionGen === sessionGen && myMatchGen === matchGen) {
        inFlightMutation = false;
      }
    }
  }

  async function selectFriend(username) {
    if (destroyed || !client.isSignedIn()) return;
    clearCoopMatchState();
    selectedFriend = username;
    statusKind = "normal";
    safeNotify(`Loading co-op board with @${username}...`);
    render();
    await fetchCoopState();
    schedulePoll();
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    if (destroyed) return;
    const rawUrl = urlInput.value.trim() || DEFAULT_ONLINE_BASE_URL;
    const username = userInput.value.trim();
    const password = passInput.value;
    passInput.value = "";

    try {
      serverUrl = validateOnlineBaseUrl(rawUrl);
      urlInput.value = serverUrl;
    } catch (err) {
      statusKind = "error";
      safeNotify(err?.message || "Invalid server URL.");
      render();
      return;
    }

    if (!username || !password) {
      statusKind = "error";
      safeNotify("Enter username and password.");
      render();
      return;
    }

    sessionGen += 1;
    clearCoopMatchState();
    const mySessionGen = sessionGen;

    try {
      client.connect(serverUrl);
      await client.request("login", { username, password });
      if (destroyed || mySessionGen !== sessionGen) return;

      const state = await client.request("state", {});
      if (destroyed || mySessionGen !== sessionGen) return;

      currentUser = typeof state?.user?.username === "string" ? state.user.username : username.toLowerCase();
      friends = Array.isArray(state?.friends) ? state.friends : [];
      statusKind = "normal";
      safeNotify(`Signed in as @${currentUser}. Select a reciprocal friend to play.`);
      render();
    } catch (err) {
      if (err?.name === "AbortError" || destroyed || mySessionGen !== sessionGen) return;
      client.disconnect();
      scrubAllAuthAndCoopState({ clearUser: false });
      statusKind = "error";
      safeNotify(err?.message || "Sign in failed.");
      render();
    }
  }

  async function handleLogout() {
    if (destroyed) return;
    stopPolling();
    const logoutPromise = client.request("logout", {});
    scrubAllAuthAndCoopState();
    const mySessionGen = sessionGen;
    statusKind = "normal";
    safeNotify("Signed out. Auth and co-op state cleared.");
    render();
    try {
      await logoutPromise;
    } catch {
      // online-client.js drops memory token immediately on logout.
    }
    if (destroyed || mySessionGen !== sessionGen || client.isSignedIn()) return;
    render();
  }

  async function handleReconnect() {
    if (destroyed) return;
    if (!client.isSignedIn()) {
      try {
        serverUrl = client.connect(urlInput.value.trim() || DEFAULT_ONLINE_BASE_URL);
        urlInput.value = serverUrl;
        statusKind = "normal";
        safeNotify(`Connected to ${serverUrl}. Ready to sign in.`);
      } catch (err) {
        statusKind = "error";
        safeNotify(err?.message || "Reconnect failed.");
      }
      render();
      return;
    }

    const state = await refreshAccountState();
    if (!state || destroyed) return;

    if (selectedFriend) {
      if (pendingMutation && !inFlightMutation) {
        await sendCoopMutation(pendingMutation.payload, pendingMutation.friend, { isRetry: true });
      } else {
        await fetchCoopState();
      }
      schedulePoll();
    } else {
      statusKind = "normal";
      safeNotify("Reconnected and refreshed friends.");
      render();
    }
  }

  async function handleRevokeFriend() {
    if (destroyed || !client.isSignedIn() || !selectedFriend) return;
    const friend = selectedFriend;
    const mySessionGen = sessionGen;
    try {
      await client.request("revoke", { username: friend });
      if (destroyed || mySessionGen !== sessionGen) return;
      handleFriendshipRevoked(`Revoked friendship with @${friend}; co-op board cleared.`);
      await refreshAccountState({ silent: true });
    } catch (err) {
      if (err?.name === "AbortError" || destroyed || mySessionGen !== sessionGen) return;
      statusKind = "error";
      safeNotify(err?.message || "Failed to revoke friendship.");
      render();
    }
  }

  // ---------------- Unified Paint / Reset ----------------
  function paintCell(index, color) {
    if (destroyed || index < 0 || index >= GRID_SIZE) return;
    if (viewMode === "solo") {
      paintSoloCell(index, color);
      return;
    }
    if (!client.isSignedIn() || !selectedFriend) {
      statusKind = "error";
      safeNotify("Sign in and select a reciprocal friend first.");
      render();
      return;
    }
    if (pendingMutation) {
      statusKind = "error";
      safeNotify("Pending move waiting for retry. Click Retry Move or Reconnect.");
      render();
      return;
    }
    if (inFlightMutation) return;
    if (coopCells[index] === color) return;

    const payload = {
      op: "paint",
      to: selectedFriend,
      index,
      color,
      mutationId: nextMutationId(),
      expectedRevision: coopRevision,
    };
    sendCoopMutation(payload, selectedFriend);
  }

  function handleResetClick() {
    if (destroyed) return;
    if (viewMode === "solo") {
      resetSolo();
      return;
    }
    if (!client.isSignedIn() || !selectedFriend) return;
    if (pendingMutation || inFlightMutation) return;
    const payload = {
      op: "reset",
      to: selectedFriend,
      mutationId: nextMutationId(),
      expectedRevision: coopRevision,
    };
    sendCoopMutation(payload, selectedFriend);
  }

  // ---------------- Event Wiring & Cleanup ----------------
  function setActiveColor(color) {
    if (color < 0 || color > MAX_COLOR) return;
    soloState.activeColor = color;
    render();
  }

  function cellIndexFromEvent(event) {
    if (
      typeof event.clientX === "number" &&
      typeof event.clientY === "number" &&
      typeof document.elementFromPoint === "function"
    ) {
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      if (hit && hit.dataset && hit.dataset.index !== undefined) {
        return Number(hit.dataset.index);
      }
    }
    if (event.target && event.target.dataset && event.target.dataset.index !== undefined) {
      return Number(event.target.dataset.index);
    }
    return -1;
  }

  function onGridPointerDown(event) {
    if (destroyed || suspended) return;
    if (event.button !== undefined && event.button !== 0 && event.button !== 2) return;
    const idx = cellIndexFromEvent(event);
    if (idx < 0 || idx >= GRID_SIZE) return;
    cursorIndex = idx;
    isDrawing = true;
    drawColor = event.button === 2 ? 0 : soloState.activeColor;
    if (typeof gridEl.setPointerCapture === "function" && event.pointerId !== undefined) {
      try {
        gridEl.setPointerCapture(event.pointerId);
      } catch {
        // Ignore in synthetic environments.
      }
    }
    paintCell(idx, drawColor);
  }

  function onGridPointerMove(event) {
    if (destroyed || suspended || !isDrawing) return;
    const idx = cellIndexFromEvent(event);
    if (idx < 0 || idx >= GRID_SIZE) return;
    cursorIndex = idx;
    paintCell(idx, drawColor);
  }

  function onPointerEnd() {
    isDrawing = false;
  }

  function onGridContextMenu(event) {
    event.preventDefault();
  }

  function onGridKeyDown(event) {
    if (destroyed || suspended) return;
    const row = Math.floor(cursorIndex / GRID_WIDTH);
    const col = cursorIndex % GRID_WIDTH;
    switch (event.key) {
      case "ArrowUp":
        event.preventDefault();
        cursorIndex = ((row - 1 + GRID_HEIGHT) % GRID_HEIGHT) * GRID_WIDTH + col;
        render();
        break;
      case "ArrowDown":
        event.preventDefault();
        cursorIndex = ((row + 1) % GRID_HEIGHT) * GRID_WIDTH + col;
        render();
        break;
      case "ArrowLeft":
        event.preventDefault();
        cursorIndex = row * GRID_WIDTH + ((col - 1 + GRID_WIDTH) % GRID_WIDTH);
        render();
        break;
      case "ArrowRight":
        event.preventDefault();
        cursorIndex = row * GRID_WIDTH + ((col + 1) % GRID_WIDTH);
        render();
        break;
      case " ":
      case "Enter":
        event.preventDefault();
        paintCell(cursorIndex, soloState.activeColor);
        break;
      case "Backspace":
      case "Delete":
        event.preventDefault();
        paintCell(cursorIndex, 0);
        break;
      default:
        break;
    }
  }

  function onContainerKeyDown(event) {
    if (destroyed || suspended) return;
    const tag = event.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (event.key >= "0" && event.key <= "5") {
      setActiveColor(Number(event.key));
      return;
    }
    if (viewMode === "solo" && ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z")) {
      event.preventDefault();
      undoSolo();
    }
  }

  function onSoloTabClick() {
    if (viewMode === "solo") return;
    viewMode = "solo";
    stopPolling();
    statusKind = soloState.won ? "won" : "normal";
    safeNotify(
      soloState.mode === "target"
        ? `Offline Solo: ${SOLO_TARGETS[soloState.targetIndex].name}`
        : "Offline Solo: Free Draw",
    );
    render();
  }

  function onCoopTabClick() {
    if (viewMode === "coop") return;
    viewMode = "coop";
    statusKind = "normal";
    if (client.isSignedIn() && selectedFriend) {
      safeNotify(`Co-op Online with @${selectedFriend}`);
      schedulePoll();
    } else {
      safeNotify("Co-op Online: sign in and pick a reciprocal friend.");
    }
    render();
  }

  gridEl.addEventListener("pointerdown", onGridPointerDown);
  gridEl.addEventListener("pointermove", onGridPointerMove);
  gridEl.addEventListener("pointerup", onPointerEnd);
  gridEl.addEventListener("pointercancel", onPointerEnd);
  gridEl.addEventListener("contextmenu", onGridContextMenu);
  gridEl.addEventListener("keydown", onGridKeyDown);
  container.addEventListener("keydown", onContainerKeyDown);

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
  }

  for (const sw of swatchEls) {
    sw.addEventListener("click", () => {
      setActiveColor(Number(sw.dataset.color));
    });
  }

  soloTabBtn.addEventListener("click", onSoloTabClick);
  coopTabBtn.addEventListener("click", onCoopTabClick);
  undoBtn.addEventListener("click", undoSolo);
  resetBtn.addEventListener("click", handleResetClick);
  soloModeToggleBtn.addEventListener("click", toggleSoloPlayMode);
  nextTargetBtn.addEventListener("click", switchSoloTarget);

  loginForm.addEventListener("submit", handleLoginSubmit);
  logoutBtn.addEventListener("click", handleLogout);
  reconnectBtn.addEventListener("click", handleReconnect);
  refreshFriendsBtn.addEventListener("click", () => refreshAccountState());
  retryBtn.addEventListener("click", () => {
    if (pendingMutation && !inFlightMutation) {
      sendCoopMutation(pendingMutation.payload, pendingMutation.friend, { isRetry: true });
    }
  });
  revokeFriendBtn.addEventListener("click", handleRevokeFriend);

  render();

  return {
    snapshot() {
      if (destroyed || viewMode !== "solo") return null;
      const save = {
        version: 1,
        id: "draw",
        seed: normalizedSeed,
        mode: soloState.mode,
        targetIndex: soloState.targetIndex,
        activeColor: soloState.activeColor,
        cells: soloState.cells.slice(),
        won: Boolean(soloState.won),
      };
      return validateSoloSave(save) ? save : null;
    },

    suspend() {
      if (destroyed) return;
      suspended = true;
      isDrawing = false;
      stopPolling();
    },

    resume() {
      if (destroyed) return;
      suspended = false;
      if (viewMode === "coop" && client.isSignedIn() && selectedFriend) {
        fetchCoopState({ silent: true });
        schedulePoll();
      }
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      suspended = true;
      isDrawing = false;
      stopPolling();
      client.disconnect();
      scrubAllAuthAndCoopState();

      gridEl.removeEventListener("pointerdown", onGridPointerDown);
      gridEl.removeEventListener("pointermove", onGridPointerMove);
      gridEl.removeEventListener("pointerup", onPointerEnd);
      gridEl.removeEventListener("pointercancel", onPointerEnd);
      gridEl.removeEventListener("contextmenu", onGridContextMenu);
      gridEl.removeEventListener("keydown", onGridKeyDown);
      container.removeEventListener("keydown", onContainerKeyDown);

      if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
        window.removeEventListener("pointerup", onPointerEnd);
        window.removeEventListener("pointercancel", onPointerEnd);
      }

      root.replaceChildren();
    },
  };
}
