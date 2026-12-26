// Online friend-only sharing UI for Christopia Release D.
// Renders into separate `messages` and `sharing` tab mounts in the glass-blue Win98 Online window.
// Zero innerHTML for user data, preserves unsent edits on refresh, scrubs on clear/destroy,
// strips photo location metadata via canvas re-encoding, supports idempotent retries,
// and requires explicit individual preview + confirmation for localChoices() migration.

import { localChoices } from "../../core/networking/online-client.js";
import { parseExperimentMessage } from "../../apps/experiments/experiment-records.js";

const DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const HTTP_URL_RE = /^https?:\/\/\S+$/i;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const NAMED_COLOR_RE = /^[a-zA-Z]{1,20}$/;

const LIMITS = {
  messageText: 2000,
  postText: 5000,
  postTitle: 200,
  replyText: 2000,
  guestbookText: 1000,
  eventTitle: 200,
  eventDate: 64,
  eventText: 2000,
  photoAlbum: 100,
  photoTitle: 200,
  photoText: 1000,
  photoImageChars: 195_000,
  strokePoints: 1000,
  coordAbs: 100_000,
};

const BOARD_WIDTH = 480;
const BOARD_HEIGHT = 280;

const SHARING_TABS = [
  { id: "forum", label: "Forum" },
  { id: "guestbook", label: "Guestbook" },
  { id: "events", label: "Events" },
  { id: "photos", label: "Photos" },
  { id: "board", label: "Drawing Board" },
  { id: "migrate", label: "Migrate Local" },
];

const STROKE_SWATCHES = ["#0b6fa4", "#000000", "#c41e3a", "#1f7a3f", "#8a4fff", "#d97706"];

const WEEKDAY_LABELS = [
  { short: "Sun", full: "Sunday" },
  { short: "Mon", full: "Monday" },
  { short: "Tue", full: "Tuesday" },
  { short: "Wed", full: "Wednesday" },
  { short: "Thu", full: "Thursday" },
  { short: "Fri", full: "Friday" },
  { short: "Sat", full: "Saturday" },
];

const RSVP_OPTIONS = [
  { value: "going", label: "Going" },
  { value: "maybe", label: "Maybe" },
  { value: "declined", label: "Declined" },
];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatDayKey(year, monthIndex, day) {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function parseDayKey(dayKey) {
  if (typeof dayKey !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const monthIndex = Number(m[2]) - 1;
  const day = Number(m[3]);
  const check = new Date(year, monthIndex, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== monthIndex ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, monthIndex, day };
}

function getTodayDayKey() {
  const now = new Date();
  return formatDayKey(now.getFullYear(), now.getMonth(), now.getDate());
}

function normalizeEventDateValue(rawDate) {
  if (typeof rawDate !== "string") return "";
  const trimmed = rawDate.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = parseDayKey(trimmed);
    return parsed ? formatDayKey(parsed.year, parsed.monthIndex, parsed.day) : "";
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

export function toLocalDayKey(dateStr) {
  if (typeof dateStr !== "string" || !dateStr.trim()) return "";
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = parseDayKey(trimmed);
    return parsed ? formatDayKey(parsed.year, parsed.monthIndex, parsed.day) : "";
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  return formatDayKey(d.getFullYear(), d.getMonth(), d.getDate());
}

function shiftDayKey(dayKey, deltaDays) {
  const parsed = parseDayKey(dayKey);
  if (!parsed) return getTodayDayKey();
  const d = new Date(parsed.year, parsed.monthIndex, parsed.day + deltaDays);
  return formatDayKey(d.getFullYear(), d.getMonth(), d.getDate());
}

function shiftMonth(year, monthIndex, deltaMonths) {
  const d = new Date(year, monthIndex + deltaMonths, 1);
  return { year: d.getFullYear(), monthIndex: d.getMonth() };
}

function formatMonthTitle(year, monthIndex) {
  const d = new Date(year, monthIndex, 1);
  try {
    return d.toLocaleString(undefined, { month: "long", year: "numeric" });
  } catch {
    return `${year}-${pad2(monthIndex + 1)}`;
  }
}

function formatDayHeading(dayKey) {
  const parsed = parseDayKey(dayKey);
  if (!parsed) return dayKey || "";
  const d = new Date(parsed.year, parsed.monthIndex, parsed.day);
  try {
    return d.toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return dayKey;
  }
}

function buildMonthGridDays(year, monthIndex) {
  const first = new Date(year, monthIndex, 1);
  const startWeekday = first.getDay();
  const days = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(year, monthIndex, 1 - startWeekday + i);
    const y = d.getFullYear();
    const m = d.getMonth();
    const day = d.getDate();
    days.push({
      dayKey: formatDayKey(y, m, day),
      year: y,
      monthIndex: m,
      day,
      weekday: d.getDay(),
      inMonth: y === year && m === monthIndex,
    });
  }
  return days;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(props)) {
    if (val === undefined || val === null) continue;
    if (key === "className") {
      node.className = val;
    } else if (key === "dataset" && typeof val === "object") {
      for (const [dk, dv] of Object.entries(val)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (key.startsWith("aria") || key === "role" || key === "for" || key === "tabIndex") {
      const attrName = key === "for" ? "for" : key === "tabIndex" ? "tabindex" : key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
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

export function sanitizeImageSrc(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (DATA_IMAGE_RE.test(trimmed) || HTTP_URL_RE.test(trimmed)) {
    return trimmed;
  }
  return "";
}

export function sanitizeCssColor(value, fallback = "#0b6fa4") {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (HEX_COLOR_RE.test(trimmed) || NAMED_COLOR_RE.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

export function clampStrokePoints(points) {
  if (!Array.isArray(points)) return [];
  const out = [];
  for (let i = 0; i < points.length && out.length < LIMITS.strokePoints; i++) {
    const pt = points[i];
    const rawX = Array.isArray(pt) ? pt[0] : pt?.x;
    const rawY = Array.isArray(pt) ? pt[1] : pt?.y;
    if (typeof rawX !== "number" || typeof rawY !== "number") continue;
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) continue;
    const x = Math.max(-LIMITS.coordAbs, Math.min(LIMITS.coordAbs, Math.round(rawX * 10) / 10));
    const y = Math.max(-LIMITS.coordAbs, Math.min(LIMITS.coordAbs, Math.round(rawY * 10) / 10));
    out.push({ x, y });
  }
  return out;
}

export function formatTimestamp(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "";
  try {
    return new Date(ms).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return new Date(ms).toISOString();
  }
}

export function formatEventDate(dateStr) {
  if (typeof dateStr !== "string" || !dateStr.trim()) return "";
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = parseDayKey(trimmed);
    if (!parsed) return dateStr;
    const d = new Date(parsed.year, parsed.monthIndex, parsed.day);
    try {
      return d.toLocaleDateString(undefined, {
        dateStyle: "medium",
      });
    } catch {
      return formatDayKey(parsed.year, parsed.monthIndex, parsed.day);
    }
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return dateStr;
  try {
    return new Date(ms).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return dateStr;
  }
}

function generateMutationId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return `mut-${globalThis.crypto.randomUUID()}`;
  }
  return `mut-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function stablePayloadKey(payload) {
  const copy = { ...payload };
  delete copy.mutationId;
  return JSON.stringify(copy);
}

function friendDisplayLabel(friend) {
  if (!friend || typeof friend !== "object") return "";
  const dn = typeof friend.displayName === "string" ? friend.displayName.trim() : "";
  return dn && dn !== friend.username ? `${dn} (${friend.username})` : friend.username;
}

function getFriendUsernames(state) {
  const friends = Array.isArray(state?.friends) ? state.friends : [];
  return friends
    .filter((f) => f && typeof f.username === "string" && f.username.length > 0)
    .map((f) => f.username);
}

function resolveParticipantOther(item, me) {
  if (!item || !me) return "";
  return item.from === me ? item.to : item.from;
}

/**
 * Re-encode an image File onto an offscreen canvas to strip EXIF/GPS/location metadata
 * and ensure the resulting data URL fits within social.mjs bounds.
 * @param {File} file
 * @returns {Promise<{ dataUrl: string, width: number, height: number }>}
 */
export async function reencodePhotoViaCanvas(file) {
  if (!file) throw new Error("Choose an image file first.");

  let source = null;
  let objectUrl = "";
  let shouldCloseBitmap = false;

  try {
    if (typeof createImageBitmap === "function") {
      source = await createImageBitmap(file);
      shouldCloseBitmap = true;
    } else {
      if (typeof URL?.createObjectURL !== "function" || typeof Image !== "function") {
        throw new Error("Image decoding is unavailable in this environment.");
      }
      objectUrl = URL.createObjectURL(file);
      source = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Could not decode the selected image."));
        img.src = objectUrl;
      });
    }

    const srcW = source.width || source.naturalWidth || 0;
    const srcH = source.height || source.naturalHeight || 0;
    if (srcW <= 0 || srcH <= 0) {
      throw new Error("Selected image has invalid dimensions.");
    }

    const maxDims = [1024, 720, 480, 320];
    const qualities = [0.85, 0.72, 0.56, 0.42];

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const targetW = Math.max(1, Math.round(srcW * scale));
      const targetH = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Canvas 2D context is unavailable.");
      }
      // White background prevents transparent PNGs turning black in JPEG output.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(source, 0, 0, targetW, targetH);

      for (const q of qualities) {
        const dataUrl = canvas.toDataURL("image/jpeg", q);
        if (DATA_IMAGE_RE.test(dataUrl) && dataUrl.length <= LIMITS.photoImageChars) {
          return { dataUrl, width: targetW, height: targetH };
        }
      }
    }

    throw new Error("Photo is too large even after compression. Try a smaller image.");
  } finally {
    if (shouldCloseBitmap && source && typeof source.close === "function") {
      source.close();
    }
    if (objectUrl && typeof URL?.revokeObjectURL === "function") {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

function createInitialDrafts() {
  const now = new Date();
  const todayKey = formatDayKey(now.getFullYear(), now.getMonth(), now.getDate());
  return {
    activeFriend: "",
    sharingTab: "forum",
    sharingFriend: "",
    message: { text: "", mutationId: null, payloadKey: "", error: "" },
    post: { title: "", text: "", mutationId: null, payloadKey: "", error: "" },
    replies: new Map(),
    guestbook: { text: "", mutationId: null, payloadKey: "", error: "" },
    event: { title: "", date: "", text: "", mutationId: null, payloadKey: "", error: "" },
    calendar: {
      viewYear: now.getFullYear(),
      viewMonth: now.getMonth(),
      selectedDate: todayKey,
      focusedDate: todayKey,
      agendaMode: "all",
    },
    photo: {
      album: "",
      title: "",
      text: "",
      dataUrl: "",
      fileName: "",
      width: 0,
      height: 0,
      encoding: false,
      mutationId: null,
      payloadKey: "",
      error: "",
    },
    stroke: {
      color: "#0b6fa4",
      points: [],
      drawing: false,
      mutationId: null,
      payloadKey: "",
      error: "",
    },
    migration: {
      loaded: false,
      loading: false,
      choices: [],
      selectedId: "",
      confirmed: false,
      sending: false,
      mutationId: null,
      payloadKey: "",
      error: "",
    },
  };
}

/**
 * Create the Online sharing & messaging controller.
 * @param {{
 *   client: { request: (action: string, body?: object) => Promise<any>, isSignedIn?: () => boolean },
 *   messages: HTMLElement,
 *   sharing: HTMLElement,
 *   refresh?: () => Promise<void> | void,
 *   notify?: (message: string) => void,
 *   onOpenExperiment?: (id: string) => void,
 * }} options
 */
export function createSharing({ client, messages, sharing, refresh, notify, onOpenExperiment } = {}) {
  if (!client || typeof client.request !== "function") {
    throw new TypeError("createSharing requires a client with a request() method.");
  }
  if (!messages || !sharing) {
    throw new TypeError("createSharing requires both messages and sharing mount elements.");
  }

  let destroyed = false;
  let lastState = null;
  let drafts = createInitialDrafts();
  const inFlightKeys = new Set();
  const pendingRemovals = new Set();
  const pendingRsvps = new Set();
  let listenerController = new AbortController();

  function safeNotify(msg) {
    if (destroyed || typeof notify !== "function") return;
    try {
      notify(String(msg));
    } catch {
      // Ignore observer errors.
    }
  }

  async function safeRefresh() {
    if (destroyed || typeof refresh !== "function") return;
    await refresh();
  }

  function scrubDrafts() {
    drafts.replies.clear();
    drafts.migration.choices = [];
    drafts.stroke.points = [];
    drafts = createInitialDrafts();
    inFlightKeys.clear();
    pendingRemovals.clear();
    pendingRsvps.clear();
  }

  function ensureMutationId(draftObj, payload) {
    const key = stablePayloadKey(payload);
    if (!draftObj.mutationId || draftObj.payloadKey !== key) {
      draftObj.mutationId = generateMutationId();
      draftObj.payloadKey = key;
    }
    return draftObj.mutationId;
  }

  function getReplyDraft(parentId) {
    let entry = drafts.replies.get(parentId);
    if (!entry) {
      entry = { text: "", mutationId: null, payloadKey: "", error: "" };
      drafts.replies.set(parentId, entry);
    }
    return entry;
  }

  async function submitCreate({ draftObj, flightKey, payload, resetDraft, successMessage }) {
    if (destroyed || inFlightKeys.has(flightKey)) return;
    const mutationId = ensureMutationId(draftObj, payload);
    const body = { ...payload, mutationId };

    inFlightKeys.add(flightKey);
    draftObj.error = "";
    renderCurrent();

    try {
      const res = await client.request("social", body);
      if (destroyed) return;
      resetDraft();
      inFlightKeys.delete(flightKey);
      safeNotify(successMessage);
      await safeRefresh();
      return res;
    } catch (err) {
      inFlightKeys.delete(flightKey);
      if (destroyed) return;
      const msg = err?.message || "Could not send item. You can retry safely.";
      draftObj.error = msg;
      safeNotify(msg);
      renderCurrent();
      return null;
    }
  }

  async function submitRemove(item) {
    if (destroyed || !item?.id || pendingRemovals.has(item.id)) return;
    pendingRemovals.add(item.id);
    renderCurrent();

    try {
      await client.request("social", { op: "remove", id: item.id });
      if (destroyed) return;
      pendingRemovals.delete(item.id);
      safeNotify(`Removed ${item.kind || "item"}.`);
      await safeRefresh();
    } catch (err) {
      pendingRemovals.delete(item.id);
      if (destroyed) return;
      const msg = err?.message || "Could not remove item.";
      safeNotify(msg);
      renderCurrent();
    }
  }

  async function submitRsvp(item, response) {
    if (destroyed || !item?.id || pendingRsvps.has(item.id)) return;
    if (!RSVP_OPTIONS.some((opt) => opt.value === response)) return;
    pendingRsvps.add(item.id);
    renderCurrent();

    try {
      await client.request("social", { op: "rsvp", id: item.id, response });
      if (destroyed) return;
      pendingRsvps.delete(item.id);
      safeNotify(`RSVP updated: ${response}.`);
      await safeRefresh();
    } catch (err) {
      pendingRsvps.delete(item.id);
      if (destroyed) return;
      const msg = err?.message || "Could not update RSVP.";
      safeNotify(msg);
      renderCurrent();
    }
  }

  function captureFocusState() {
    const active = document.activeElement;
    if (!active) return null;
    const insideMessages = messages.contains(active);
    const insideSharing = sharing.contains(active);
    if (!insideMessages && !insideSharing) return null;
    const key = active.dataset?.draftKey;
    if (!key) return null;
    return {
      mount: insideMessages ? "messages" : "sharing",
      key,
      selectionStart: typeof active.selectionStart === "number" ? active.selectionStart : null,
      selectionEnd: typeof active.selectionEnd === "number" ? active.selectionEnd : null,
    };
  }

  function restoreFocusState(focusInfo) {
    if (!focusInfo) return;
    const root = focusInfo.mount === "messages" ? messages : sharing;
    const escapedKey =
      typeof globalThis.CSS?.escape === "function" ? globalThis.CSS.escape(focusInfo.key) : focusInfo.key;
    const target = root.querySelector(`[data-draft-key="${escapedKey}"]`);
    if (!target || typeof target.focus !== "function") return;
    target.focus({ preventScroll: true });
    if (
      focusInfo.selectionStart !== null &&
      focusInfo.selectionEnd !== null &&
      typeof target.setSelectionRange === "function"
    ) {
      try {
        target.setSelectionRange(focusInfo.selectionStart, focusInfo.selectionEnd);
      } catch {
        // Ignore non-text inputs.
      }
    }
  }

  function syncTargetSelections(state) {
    const friendNames = getFriendUsernames(state);
    if (drafts.activeFriend && !friendNames.includes(drafts.activeFriend)) {
      drafts.activeFriend = "";
    }
    if (!drafts.activeFriend && friendNames.length > 0) {
      drafts.activeFriend = friendNames[0];
    }

    if (drafts.sharingFriend && !friendNames.includes(drafts.sharingFriend)) {
      drafts.sharingFriend = "";
    }
    if (!drafts.sharingFriend && friendNames.length > 0) {
      drafts.sharingFriend = friendNames[0];
    }
  }

  function buildFriendSelect({ id, value, friends, draftKey, onChange, labelText }) {
    const select = el("select", {
      id,
      className: "os-select",
      dataset: { draftKey },
      ariaLabel: labelText,
    });

    if (friends.length === 0) {
      select.append(el("option", { value: "", textContent: "No friends yet" }));
      select.disabled = true;
    } else {
      for (const friend of friends) {
        const opt = el("option", {
          value: friend.username,
          textContent: friendDisplayLabel(friend),
        });
        if (friend.username === value) opt.selected = true;
        select.append(opt);
      }
      select.value = value || friends[0].username;
    }

    select.addEventListener(
      "change",
      () => {
        onChange(select.value);
      },
      { signal: listenerController.signal },
    );

    return select;
  }

  function buildRemoveButton(item, label = "Delete") {
    const busy = pendingRemovals.has(item.id);
    const btn = el("button", {
      type: "button",
      className: "os-btn os-btn-danger",
      textContent: busy ? "Removing..." : label,
      disabled: busy,
      ariaLabel: `${label} ${item.kind || "item"}`,
    });
    btn.addEventListener(
      "click",
      () => {
        submitRemove(item);
      },
      { signal: listenerController.signal },
    );
    return btn;
  }

  // ---------- Messages Mount ----------
  function renderMessagesMount(state) {
    messages.replaceChildren();

    const me = state?.user?.username || "";
    const friends = Array.isArray(state?.friends) ? state.friends : [];
    const items = Array.isArray(state?.content?.items) ? state.content.items : [];

    if (!me) {
      messages.append(
        el(
          "div",
          { className: "os-panel os-empty" },
          el("p", { textContent: "Sign in to send and read friend-only messages." }),
        ),
      );
      return;
    }

    const root = el("section", {
      className: "os-root os-messages-root",
      ariaLabel: "Friend Messages",
    });

    if (friends.length === 0) {
      root.append(
        el(
          "div",
          { className: "os-panel os-empty" },
          el("h3", { className: "os-heading", textContent: "Friend Messages" }),
          el("p", {
            textContent:
              "Add and accept a friend first to start private friend-only messaging.",
          }),
        ),
      );
      messages.append(root);
      return;
    }

    const layout = el("div", { className: "os-split" });

    // Friend roster column (stacks on phones)
    const roster = el("aside", { className: "os-roster os-panel", ariaLabel: "Friends list" });
    roster.append(el("h3", { className: "os-heading", textContent: "Friends" }));
    const rosterList = el("ul", { className: "os-friend-list", role: "listbox", ariaLabel: "Select friend" });

    for (const friend of friends) {
      const count = items.filter(
        (it) =>
          it.kind === "message" &&
          ((it.from === me && it.to === friend.username) ||
            (it.from === friend.username && it.to === me)),
      ).length;
      const selected = drafts.activeFriend === friend.username;
      const btn = el(
        "button",
        {
          type: "button",
          className: `os-friend-btn${selected ? " is-active" : ""}`,
          ariaSelected: selected ? "true" : "false",
          role: "option",
        },
        el("span", { className: "os-friend-name", textContent: friendDisplayLabel(friend) }),
        el("span", { className: "os-badge", textContent: String(count) }),
      );
      btn.addEventListener(
        "click",
        () => {
          drafts.activeFriend = friend.username;
          renderMessagesMount(lastState);
        },
        { signal: listenerController.signal },
      );
      rosterList.append(el("li", {}, btn));
    }
    roster.append(rosterList);

    // Conversation column
    const threadCol = el("div", { className: "os-thread-col os-panel" });
    const activeFriendObj = friends.find((f) => f.username === drafts.activeFriend);
    const activeLabel = activeFriendObj ? friendDisplayLabel(activeFriendObj) : drafts.activeFriend;

    threadCol.append(
      el(
        "div",
        { className: "os-thread-header" },
        el("h3", { className: "os-heading", textContent: `Chat with ${activeLabel}` }),
        el("span", { className: "os-muted", textContent: "Friend-only" }),
      ),
    );

    const threadItems = items
      .filter(
        (it) =>
          it.kind === "message" &&
          ((it.from === me && it.to === drafts.activeFriend) ||
            (it.from === drafts.activeFriend && it.to === me)),
      )
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    const log = el("div", {
      className: "os-message-log",
      role: "log",
      ariaLive: "polite",
      ariaLabel: `Messages with ${activeLabel}`,
    });

    if (threadItems.length === 0) {
      log.append(
        el("p", {
          className: "os-muted os-empty-inline",
          textContent: "No messages yet. Write one below.",
        }),
      );
    } else {
      for (const item of threadItems) {
        const isSelf = item.from === me;
        const expId = parseExperimentMessage(item.text);
        const bubble = el(
          "article",
          { className: `os-bubble ${isSelf ? "is-self" : "is-peer"}` },
          el(
            "div",
            { className: "os-bubble-meta" },
            el("strong", { textContent: isSelf ? "You" : item.from }),
            el("span", { className: "os-time", textContent: formatTimestamp(item.createdAt) }),
          ),
          el("p", { className: "os-bubble-text", textContent: item.text || "" }),
        );
        const actions = [];
        if (expId && typeof onOpenExperiment === "function") {
          const openBtn = el("button", {
            type: "button",
            className: "os-btn os-open-experiment",
            textContent: "Open experiment",
          });
          openBtn.addEventListener(
            "click",
            () => {
              if (!destroyed) onOpenExperiment(expId);
            },
            { signal: listenerController.signal },
          );
          actions.push(openBtn);
        }
        if (isSelf) {
          actions.push(buildRemoveButton(item, "Revoke"));
        }
        if (actions.length > 0) {
          bubble.append(el("div", { className: "os-item-actions" }, ...actions));
        }
        log.append(bubble);
      }
    }

    const msgBusy = inFlightKeys.has("message");
    const msgInput = el("textarea", {
      id: "os-message-input",
      className: "os-textarea",
      rows: 3,
      maxLength: LIMITS.messageText,
      placeholder: `Message ${activeLabel}...`,
      value: drafts.message.text,
      dataset: { draftKey: "message-text" },
    });
    msgInput.addEventListener(
      "input",
      () => {
        drafts.message.text = msgInput.value;
        drafts.message.error = "";
      },
      { signal: listenerController.signal },
    );

    const form = el(
      "form",
      { className: "os-composer" },
      el("label", { className: "os-label", for: "os-message-input", textContent: "New message" }),
      msgInput,
      drafts.message.error
        ? el("p", { className: "os-error", role: "alert", textContent: drafts.message.error })
        : null,
      el(
        "div",
        { className: "os-composer-actions" },
        el("button", {
          type: "submit",
          className: "os-btn os-btn-primary",
          textContent: msgBusy ? "Sending..." : drafts.message.error ? "Retry Send" : "Send Message",
          disabled: msgBusy,
        }),
      ),
    );

    form.addEventListener(
      "submit",
      (ev) => {
        ev.preventDefault();
        const text = drafts.message.text.trim();
        if (!text) {
          drafts.message.error = "Enter a message before sending.";
          safeNotify(drafts.message.error);
          renderMessagesMount(lastState);
          return;
        }
        if (!drafts.activeFriend) {
          drafts.message.error = "Select a friend first.";
          safeNotify(drafts.message.error);
          renderMessagesMount(lastState);
          return;
        }
        submitCreate({
          draftObj: drafts.message,
          flightKey: "message",
          payload: {
            op: "create",
            kind: "message",
            to: drafts.activeFriend,
            text: drafts.message.text,
          },
          resetDraft: () => {
            drafts.message = { text: "", mutationId: null, payloadKey: "", error: "" };
          },
          successMessage: `Sent message to ${drafts.activeFriend}.`,
        });
      },
      { signal: listenerController.signal },
    );

    threadCol.append(log, form);
    layout.append(roster, threadCol);
    root.append(layout);
    messages.append(root);
  }

  // ---------- Sharing Mount ----------
  function renderTargetFriendBar(friends) {
    const select = buildFriendSelect({
      id: "os-sharing-friend",
      value: drafts.sharingFriend,
      friends,
      draftKey: "sharing-friend",
      labelText: "Share with friend",
      onChange: (val) => {
        drafts.sharingFriend = val;
        renderSharingMount(lastState);
      },
    });

    return el(
      "div",
      { className: "os-target-bar os-panel" },
      el("label", { className: "os-label-inline", for: "os-sharing-friend", textContent: "Share with friend:" }),
      select,
    );
  }

  function renderForumSection(me, friends, items) {
    const section = el("div", { className: "os-section" });
    const postBusy = inFlightKeys.has("post");

    const titleInput = el("input", {
      id: "os-post-title",
      type: "text",
      className: "os-input",
      maxLength: LIMITS.postTitle,
      placeholder: "Optional post title",
      value: drafts.post.title,
      dataset: { draftKey: "post-title" },
    });
    titleInput.addEventListener(
      "input",
      () => {
        drafts.post.title = titleInput.value;
        drafts.post.error = "";
      },
      { signal: listenerController.signal },
    );

    const textInput = el("textarea", {
      id: "os-post-text",
      className: "os-textarea",
      rows: 3,
      maxLength: LIMITS.postText,
      placeholder: "Write a friend-only forum post...",
      value: drafts.post.text,
      dataset: { draftKey: "post-text" },
    });
    textInput.addEventListener(
      "input",
      () => {
        drafts.post.text = textInput.value;
        drafts.post.error = "";
      },
      { signal: listenerController.signal },
    );

    const form = el(
      "form",
      { className: "os-panel os-composer" },
      el("h4", { className: "os-subheading", textContent: "New Forum Post" }),
      el("label", { className: "os-label", for: "os-post-title", textContent: "Title (optional)" }),
      titleInput,
      el("label", { className: "os-label", for: "os-post-text", textContent: "Post text" }),
      textInput,
      drafts.post.error
        ? el("p", { className: "os-error", role: "alert", textContent: drafts.post.error })
        : null,
      el(
        "div",
        { className: "os-composer-actions" },
        el("button", {
          type: "submit",
          className: "os-btn os-btn-primary",
          textContent: postBusy ? "Posting..." : drafts.post.error ? "Retry Post" : "Create Post",
          disabled: postBusy || friends.length === 0,
        }),
      ),
    );

    form.addEventListener(
      "submit",
      (ev) => {
        ev.preventDefault();
        if (!drafts.sharingFriend) {
          drafts.post.error = "Select a friend first.";
          safeNotify(drafts.post.error);
          renderSharingMount(lastState);
          return;
        }
        if (!drafts.post.text.trim()) {
          drafts.post.error = "Post text cannot be empty.";
          safeNotify(drafts.post.error);
          renderSharingMount(lastState);
          return;
        }
        const payload = {
          op: "create",
          kind: "post",
          to: drafts.sharingFriend,
          text: drafts.post.text,
        };
        if (drafts.post.title.trim()) {
          payload.title = drafts.post.title;
        }
        submitCreate({
          draftObj: drafts.post,
          flightKey: "post",
          payload,
          resetDraft: () => {
            drafts.post = { title: "", text: "", mutationId: null, payloadKey: "", error: "" };
          },
          successMessage: `Shared forum post with ${drafts.sharingFriend}.`,
        });
      },
      { signal: listenerController.signal },
    );

    const posts = items
      .filter((it) => it.kind === "post")
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const repliesByParent = new Map();
    for (const it of items) {
      if (it.kind === "reply" && it.parentId) {
        const list = repliesByParent.get(it.parentId) || [];
        list.push(it);
        repliesByParent.set(it.parentId, list);
      }
    }

    const listEl = el("div", { className: "os-feed" });
    if (posts.length === 0) {
      listEl.append(el("p", { className: "os-muted os-panel", textContent: "No shared forum posts yet." }));
    } else {
      for (const post of posts) {
        const postReplies = (repliesByParent.get(post.id) || []).sort(
          (a, b) => (a.createdAt || 0) - (b.createdAt || 0),
        );
        const replyDraft = getReplyDraft(post.id);
        const replyFlightKey = `reply:${post.id}`;
        const replyBusy = inFlightKeys.has(replyFlightKey);
        const replyTarget = resolveParticipantOther(post, me);

        const card = el(
          "article",
          { className: "os-card os-panel" },
          el(
            "div",
            { className: "os-card-head" },
            el("strong", { textContent: post.title || "Untitled Post" }),
            el("span", {
              className: "os-meta",
              textContent: `${post.from} → ${post.to} · ${formatTimestamp(post.createdAt)}`,
            }),
          ),
          el("p", { className: "os-card-body", textContent: post.text || "" }),
        );

        if (post.from === me) {
          card.append(el("div", { className: "os-item-actions" }, buildRemoveButton(post, "Delete Post")));
        }

        // Replies list
        const repliesContainer = el("div", { className: "os-replies" });
        for (const reply of postReplies) {
          const replyEl = el(
            "div",
            { className: "os-reply" },
            el(
              "div",
              { className: "os-card-head" },
              el("strong", { textContent: reply.from }),
              el("span", { className: "os-meta", textContent: formatTimestamp(reply.createdAt) }),
            ),
            el("p", { className: "os-card-body", textContent: reply.text || "" }),
          );
          if (reply.from === me) {
            replyEl.append(el("div", { className: "os-item-actions" }, buildRemoveButton(reply, "Delete")));
          }
          repliesContainer.append(replyEl);
        }

        // Reply composer
        const replyInputId = `os-reply-${post.id}`;
        const replyInput = el("input", {
          id: replyInputId,
          type: "text",
          className: "os-input",
          maxLength: LIMITS.replyText,
          placeholder: `Reply to ${replyTarget}...`,
          value: replyDraft.text,
          dataset: { draftKey: `reply-${post.id}` },
        });
        replyInput.addEventListener(
          "input",
          () => {
            replyDraft.text = replyInput.value;
            replyDraft.error = "";
          },
          { signal: listenerController.signal },
        );

        const replyForm = el(
          "form",
          { className: "os-inline-form" },
          el("label", { className: "os-sr-only", for: replyInputId, textContent: "Reply text" }),
          replyInput,
          el("button", {
            type: "submit",
            className: "os-btn",
            textContent: replyBusy ? "Sending..." : replyDraft.error ? "Retry" : "Reply",
            disabled: replyBusy,
          }),
        );
        replyForm.addEventListener(
          "submit",
          (ev) => {
            ev.preventDefault();
            if (!replyDraft.text.trim()) {
              replyDraft.error = "Reply cannot be empty.";
              safeNotify(replyDraft.error);
              renderSharingMount(lastState);
              return;
            }
            submitCreate({
              draftObj: replyDraft,
              flightKey: replyFlightKey,
              payload: {
                op: "create",
                kind: "reply",
                to: replyTarget,
                parentId: post.id,
                text: replyDraft.text,
              },
              resetDraft: () => {
                drafts.replies.delete(post.id);
              },
              successMessage: `Replied to ${replyTarget}.`,
            });
          },
          { signal: listenerController.signal },
        );

        card.append(repliesContainer);
        if (replyDraft.error) {
          card.append(el("p", { className: "os-error", role: "alert", textContent: replyDraft.error }));
        }
        card.append(replyForm);
        listEl.append(card);
      }
    }

    section.append(form, listEl);
    return section;
  }

  function renderGuestbookSection(me, friends, items) {
    const section = el("div", { className: "os-section" });
    const busy = inFlightKeys.has("guestbook");

    const textInput = el("textarea", {
      id: "os-guestbook-text",
      className: "os-textarea",
      rows: 2,
      maxLength: LIMITS.guestbookText,
      placeholder: "Leave a guestbook note for your friend...",
      value: drafts.guestbook.text,
      dataset: { draftKey: "guestbook-text" },
    });
    textInput.addEventListener(
      "input",
      () => {
        drafts.guestbook.text = textInput.value;
        drafts.guestbook.error = "";
      },
      { signal: listenerController.signal },
    );

    const form = el(
      "form",
      { className: "os-panel os-composer" },
      el("h4", { className: "os-subheading", textContent: "Sign Friend's Guestbook" }),
      el("label", { className: "os-label", for: "os-guestbook-text", textContent: "Guestbook message" }),
      textInput,
      drafts.guestbook.error
        ? el("p", { className: "os-error", role: "alert", textContent: drafts.guestbook.error })
        : null,
      el(
        "div",
        { className: "os-composer-actions" },
        el("button", {
          type: "submit",
          className: "os-btn os-btn-primary",
          textContent: busy ? "Signing..." : drafts.guestbook.error ? "Retry Sign" : "Sign Guestbook",
          disabled: busy || friends.length === 0,
        }),
      ),
    );

    form.addEventListener(
      "submit",
      (ev) => {
        ev.preventDefault();
        if (!drafts.sharingFriend) {
          drafts.guestbook.error = "Select a friend first.";
          safeNotify(drafts.guestbook.error);
          renderSharingMount(lastState);
          return;
        }
        if (!drafts.guestbook.text.trim()) {
          drafts.guestbook.error = "Guestbook message cannot be empty.";
          safeNotify(drafts.guestbook.error);
          renderSharingMount(lastState);
          return;
        }
        submitCreate({
          draftObj: drafts.guestbook,
          flightKey: "guestbook",
          payload: {
            op: "create",
            kind: "guestbook",
            to: drafts.sharingFriend,
            text: drafts.guestbook.text,
          },
          resetDraft: () => {
            drafts.guestbook = { text: "", mutationId: null, payloadKey: "", error: "" };
          },
          successMessage: `Signed ${drafts.sharingFriend}'s guestbook.`,
        });
      },
      { signal: listenerController.signal },
    );

    const entries = items
      .filter((it) => it.kind === "guestbook")
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const listEl = el("div", { className: "os-feed" });
    if (entries.length === 0) {
      listEl.append(el("p", { className: "os-muted os-panel", textContent: "No guestbook entries yet." }));
    } else {
      for (const entry of entries) {
        const card = el(
          "article",
          { className: "os-card os-panel" },
          el(
            "div",
            { className: "os-card-head" },
            el("strong", { textContent: `${entry.from} → ${entry.to}` }),
            el("span", { className: "os-meta", textContent: formatTimestamp(entry.createdAt) }),
          ),
          el("p", { className: "os-card-body", textContent: entry.text || "" }),
        );
        if (entry.from === me) {
          card.append(el("div", { className: "os-item-actions" }, buildRemoveButton(entry, "Delete")));
        }
        listEl.append(card);
      }
    }

    section.append(form, listEl);
    return section;
  }

  function renderEventsSection(me, friends, items) {
    const section = el("div", { className: "os-section" });
    const busy = inFlightKeys.has("event");
    const cal = drafts.calendar;
    const todayKey = getTodayDayKey();

    function focusCalendarDay(dayKey) {
      const btn = sharing.querySelector(`[data-draft-key="cal-day-${dayKey}"]`);
      if (btn && typeof btn.focus === "function") {
        btn.focus({ preventScroll: true });
      }
    }

    function selectCalendarDay(dayKey) {
      const parsed = parseDayKey(dayKey);
      if (!parsed) return;
      cal.selectedDate = dayKey;
      cal.focusedDate = dayKey;
      cal.viewYear = parsed.year;
      cal.viewMonth = parsed.monthIndex;
      cal.agendaMode = "day";
      renderSharingMount(lastState);
      focusCalendarDay(dayKey);
    }

    function moveCalendarFocus(nextDayKey) {
      const parsed = parseDayKey(nextDayKey);
      if (!parsed) return;
      cal.focusedDate = nextDayKey;
      cal.viewYear = parsed.year;
      cal.viewMonth = parsed.monthIndex;
      renderSharingMount(lastState);
      focusCalendarDay(nextDayKey);
    }

    const titleInput = el("input", {
      id: "os-event-title",
      type: "text",
      className: "os-input",
      maxLength: LIMITS.eventTitle,
      placeholder: "Event title",
      value: drafts.event.title,
      dataset: { draftKey: "event-title" },
    });
    titleInput.addEventListener(
      "input",
      () => {
        drafts.event.title = titleInput.value;
        drafts.event.error = "";
      },
      { signal: listenerController.signal },
    );

    const dateInput = el("input", {
      id: "os-event-date",
      type: "datetime-local",
      className: "os-input",
      maxLength: LIMITS.eventDate,
      value: drafts.event.date,
      dataset: { draftKey: "event-date" },
    });
    dateInput.addEventListener(
      "input",
      () => {
        drafts.event.date = dateInput.value;
        drafts.event.error = "";
      },
      { signal: listenerController.signal },
    );

    const textInput = el("textarea", {
      id: "os-event-text",
      className: "os-textarea",
      rows: 2,
      maxLength: LIMITS.eventText,
      placeholder: "Optional details or meetup notes",
      value: drafts.event.text,
      dataset: { draftKey: "event-text" },
    });
    textInput.addEventListener(
      "input",
      () => {
        drafts.event.text = textInput.value;
        drafts.event.error = "";
      },
      { signal: listenerController.signal },
    );

    const useDateBtn = el("button", {
      id: "os-event-use-selected-date",
      type: "button",
      className: "os-btn",
      textContent: `Use ${cal.selectedDate}`,
      dataset: { draftKey: "event-use-date" },
    });
    useDateBtn.addEventListener(
      "click",
      () => {
        drafts.event.date = `${cal.selectedDate}T12:00`;
        drafts.event.error = "";
        renderSharingMount(lastState);
      },
      { signal: listenerController.signal },
    );

    const form = el(
      "form",
      { className: "os-panel os-composer" },
      el("h4", { className: "os-subheading", textContent: "Send Calendar / Event Invite" }),
      el("label", { className: "os-label", for: "os-event-title", textContent: "Event title" }),
      titleInput,
      el("label", { className: "os-label", for: "os-event-date", textContent: "Date & time" }),
      dateInput,
      el("label", { className: "os-label", for: "os-event-text", textContent: "Notes (optional)" }),
      textInput,
      drafts.event.error
        ? el("p", { className: "os-error", role: "alert", textContent: drafts.event.error })
        : null,
      el(
        "div",
        { className: "os-composer-actions" },
        useDateBtn,
        el("button", {
          id: "os-event-submit",
          type: "submit",
          className: "os-btn os-btn-primary",
          textContent: busy ? "Sending..." : drafts.event.error ? "Retry Invite" : "Send Event Invite",
          disabled: busy || friends.length === 0,
        }),
      ),
    );

    form.addEventListener(
      "submit",
      (ev) => {
        ev.preventDefault();
        if (!drafts.sharingFriend) {
          drafts.event.error = "Select a friend first.";
          safeNotify(drafts.event.error);
          renderSharingMount(lastState);
          return;
        }
        if (!drafts.event.title.trim()) {
          drafts.event.error = "Event title is required.";
          safeNotify(drafts.event.error);
          renderSharingMount(lastState);
          return;
        }
        const rawDate = drafts.event.date.trim();
        const isoDate = normalizeEventDateValue(rawDate);
        if (!isoDate) {
          drafts.event.error = "Enter a valid event date and time.";
          safeNotify(drafts.event.error);
          renderSharingMount(lastState);
          return;
        }
        const payload = {
          op: "create",
          kind: "event",
          to: drafts.sharingFriend,
          title: drafts.event.title,
          date: isoDate,
        };
        if (drafts.event.text.trim()) {
          payload.text = drafts.event.text;
        }
        submitCreate({
          draftObj: drafts.event,
          flightKey: "event",
          payload,
          resetDraft: () => {
            drafts.event = { title: "", date: "", text: "", mutationId: null, payloadKey: "", error: "" };
          },
          successMessage: `Sent event invite to ${drafts.sharingFriend}.`,
        });
      },
      { signal: listenerController.signal },
    );

    const events = items
      .filter((it) => it.kind === "event")
      .sort((a, b) => (Date.parse(a.date || "") || 0) - (Date.parse(b.date || "") || 0));

    const eventsByDay = new Map();
    for (const evItem of events) {
      const dk = toLocalDayKey(evItem.date);
      if (!dk) continue;
      const arr = eventsByDay.get(dk) || [];
      arr.push(evItem);
      eventsByDay.set(dk, arr);
    }

    const monthTitle = formatMonthTitle(cal.viewYear, cal.viewMonth);
    const prevBtn = el("button", {
      id: "os-cal-prev",
      type: "button",
      className: "os-btn os-cal-nav",
      ariaLabel: "Previous month",
      textContent: "◀ Prev",
      dataset: { draftKey: "cal-prev" },
    });
    prevBtn.addEventListener(
      "click",
      () => {
        const next = shiftMonth(cal.viewYear, cal.viewMonth, -1);
        cal.viewYear = next.year;
        cal.viewMonth = next.monthIndex;
        cal.focusedDate = formatDayKey(next.year, next.monthIndex, 1);
        renderSharingMount(lastState);
      },
      { signal: listenerController.signal },
    );

    const todayBtn = el("button", {
      id: "os-cal-today",
      type: "button",
      className: "os-btn os-cal-today",
      textContent: "Today",
      dataset: { draftKey: "cal-today" },
    });
    todayBtn.addEventListener(
      "click",
      () => {
        const nowKey = getTodayDayKey();
        const parsed = parseDayKey(nowKey);
        cal.viewYear = parsed.year;
        cal.viewMonth = parsed.monthIndex;
        cal.selectedDate = nowKey;
        cal.focusedDate = nowKey;
        cal.agendaMode = "day";
        renderSharingMount(lastState);
      },
      { signal: listenerController.signal },
    );

    const nextBtn = el("button", {
      id: "os-cal-next",
      type: "button",
      className: "os-btn os-cal-nav",
      ariaLabel: "Next month",
      textContent: "Next ▶",
      dataset: { draftKey: "cal-next" },
    });
    nextBtn.addEventListener(
      "click",
      () => {
        const next = shiftMonth(cal.viewYear, cal.viewMonth, 1);
        cal.viewYear = next.year;
        cal.viewMonth = next.monthIndex;
        cal.focusedDate = formatDayKey(next.year, next.monthIndex, 1);
        renderSharingMount(lastState);
      },
      { signal: listenerController.signal },
    );

    const monthLabelEl = el("h4", {
      id: "os-cal-month-label",
      className: "os-subheading os-cal-title",
      ariaLive: "polite",
      textContent: monthTitle,
    });

    const toolbar = el(
      "div",
      { className: "os-cal-toolbar" },
      el("div", { className: "os-cal-nav-group" }, prevBtn, todayBtn, nextBtn),
      monthLabelEl,
    );

    const gridDays = buildMonthGridDays(cal.viewYear, cal.viewMonth);
    const hasFocusedInGrid = gridDays.some((d) => d.dayKey === cal.focusedDate);
    const activeTabStopKey = hasFocusedInGrid
      ? cal.focusedDate
      : formatDayKey(cal.viewYear, cal.viewMonth, 1);

    const weekdayRow = el("div", { className: "os-cal-weekdays", role: "row" });
    for (const wd of WEEKDAY_LABELS) {
      weekdayRow.append(
        el("div", {
          className: "os-cal-weekday",
          role: "columnheader",
          ariaLabel: wd.full,
          textContent: wd.short,
        }),
      );
    }

    const gridEl = el(
      "div",
      {
        className: "os-cal-grid",
        role: "grid",
        ariaLabelledby: "os-cal-month-label",
      },
      weekdayRow,
    );

    for (let week = 0; week < 6; week++) {
      const weekRow = el("div", { className: "os-cal-week", role: "row" });
      for (let col = 0; col < 7; col++) {
        const cell = gridDays[week * 7 + col];
        const dayEvents = eventsByDay.get(cell.dayKey) || [];
        const isToday = cell.dayKey === todayKey;
        const isSelected = cell.dayKey === cal.selectedDate;
        const isTabStop = cell.dayKey === activeTabStopKey;

        const dayClasses = ["os-cal-day"];
        if (!cell.inMonth) dayClasses.push("is-outside-month");
        if (isToday) dayClasses.push("is-today");
        if (isSelected) dayClasses.push("is-selected");
        if (dayEvents.length > 0) dayClasses.push("has-events");

        const countText =
          dayEvents.length === 0
            ? "no events"
            : dayEvents.length === 1
              ? "1 event"
              : `${dayEvents.length} events`;

        const dayBtn = el(
          "button",
          {
            type: "button",
            className: dayClasses.join(" "),
            tabIndex: isTabStop ? 0 : -1,
            ariaPressed: isSelected ? "true" : "false",
            ariaCurrent: isToday ? "date" : undefined,
            ariaLabel: `${formatDayHeading(cell.dayKey)}, ${countText}`,
            dataset: {
              date: cell.dayKey,
              draftKey: `cal-day-${cell.dayKey}`,
            },
          },
          el("span", { className: "os-cal-day-num", textContent: String(cell.day) }),
          dayEvents.length > 0
            ? el("span", {
                className: "os-cal-day-count",
                ariaHidden: "true",
                textContent: String(dayEvents.length),
              })
            : null,
        );

        dayBtn.addEventListener(
          "click",
          () => {
            selectCalendarDay(cell.dayKey);
          },
          { signal: listenerController.signal },
        );

        dayBtn.addEventListener(
          "keydown",
          (ev) => {
            let nextKey = "";
            switch (ev.key) {
              case "ArrowLeft":
                nextKey = shiftDayKey(cell.dayKey, -1);
                break;
              case "ArrowRight":
                nextKey = shiftDayKey(cell.dayKey, 1);
                break;
              case "ArrowUp":
                nextKey = shiftDayKey(cell.dayKey, -7);
                break;
              case "ArrowDown":
                nextKey = shiftDayKey(cell.dayKey, 7);
                break;
              case "Home":
                nextKey = shiftDayKey(cell.dayKey, -cell.weekday);
                break;
              case "End":
                nextKey = shiftDayKey(cell.dayKey, 6 - cell.weekday);
                break;
              case "PageUp": {
                const prevM = shiftMonth(cell.year, cell.monthIndex, -1);
                nextKey = formatDayKey(prevM.year, prevM.monthIndex, 1);
                break;
              }
              case "PageDown": {
                const nextM = shiftMonth(cell.year, cell.monthIndex, 1);
                nextKey = formatDayKey(nextM.year, nextM.monthIndex, 1);
                break;
              }
              case "Enter":
              case " ":
                ev.preventDefault();
                selectCalendarDay(cell.dayKey);
                return;
              default:
                return;
            }
            if (nextKey) {
              ev.preventDefault();
              moveCalendarFocus(nextKey);
            }
          },
          { signal: listenerController.signal },
        );

        weekRow.append(el("div", { className: "os-cal-cell", role: "gridcell" }, dayBtn));
      }
      gridEl.append(weekRow);
    }

    const calendarPanel = el(
      "section",
      { className: "os-panel os-cal", ariaLabel: "Shared Monthly Calendar" },
      toolbar,
      gridEl,
    );

    const viewMonthPrefix = `${cal.viewYear}-${pad2(cal.viewMonth + 1)}-`;
    const filteredEvents = events.filter((evItem) => {
      if (cal.agendaMode === "day") {
        return toLocalDayKey(evItem.date) === cal.selectedDate;
      }
      if (cal.agendaMode === "month") {
        return toLocalDayKey(evItem.date).startsWith(viewMonthPrefix);
      }
      return true;
    });

    const agendaTitleText =
      cal.agendaMode === "day"
        ? `Agenda · ${formatDayHeading(cal.selectedDate)}`
        : cal.agendaMode === "month"
          ? `Agenda · ${monthTitle}`
          : "Agenda · All Shared Events";

    const agendaFilters = el("div", {
      className: "os-cal-agenda-filters",
      role: "group",
      ariaLabel: "Agenda view filter",
    });

    for (const mode of [
      { id: "day", label: "Day" },
      { id: "month", label: "Month" },
      { id: "all", label: "All" },
    ]) {
      const active = cal.agendaMode === mode.id;
      const modeBtn = el("button", {
        id: `os-cal-mode-${mode.id}`,
        type: "button",
        className: `os-btn os-cal-mode-btn${active ? " is-active" : ""}`,
        ariaPressed: active ? "true" : "false",
        textContent: mode.label,
        dataset: { draftKey: `cal-mode-${mode.id}` },
      });
      modeBtn.addEventListener(
        "click",
        () => {
          cal.agendaMode = mode.id;
          renderSharingMount(lastState);
        },
        { signal: listenerController.signal },
      );
      agendaFilters.append(modeBtn);
    }

    const listEl = el("div", { className: "os-feed os-cal-agenda-list" });
    if (filteredEvents.length === 0) {
      const emptyMsg =
        cal.agendaMode === "day"
          ? "No events on this day."
          : cal.agendaMode === "month"
            ? "No events this month."
            : "No calendar invites yet.";
      listEl.append(el("p", { className: "os-muted os-empty-inline", textContent: emptyMsg }));
    } else {
      for (const item of filteredEvents) {
        const currentRsvp = typeof item.rsvp === "string" ? item.rsvp.trim().toLowerCase() : "";
        const canRsvp = item.to === me || (item.from && item.from !== me);
        const rsvpBusy = pendingRsvps.has(item.id);

        const card = el(
          "article",
          { className: "os-card os-panel os-event-card", dataset: { eventId: item.id } },
          el(
            "div",
            { className: "os-card-head" },
            el("strong", { className: "os-event-title", textContent: item.title || "Event" }),
            el("span", { className: "os-badge", textContent: formatEventDate(item.date) }),
          ),
          el(
            "div",
            { className: "os-event-meta-row" },
            el("span", { className: "os-meta", textContent: `${item.from} → ${item.to}` }),
            currentRsvp
              ? el("span", {
                  className: `os-badge os-rsvp-status is-${currentRsvp}`,
                  textContent: `RSVP: ${currentRsvp}`,
                })
              : null,
          ),
          item.text ? el("p", { className: "os-card-body", textContent: item.text }) : null,
        );

        if (canRsvp) {
          const rsvpGroup = el("div", {
            className: "os-rsvp-group",
            role: "group",
            ariaLabel: `RSVP for ${item.title || "event"}`,
          });
          for (const opt of RSVP_OPTIONS) {
            const active = currentRsvp === opt.value;
            const rsvpBtn = el("button", {
              type: "button",
              className: `os-btn os-rsvp-btn${active ? " is-active" : ""}`,
              ariaPressed: active ? "true" : "false",
              disabled: rsvpBusy,
              textContent: opt.label,
              dataset: {
                rsvp: opt.value,
                eventId: item.id,
                draftKey: `rsvp-${item.id}-${opt.value}`,
              },
            });
            rsvpBtn.addEventListener(
              "click",
              () => {
                submitRsvp(item, opt.value);
              },
              { signal: listenerController.signal },
            );
            rsvpGroup.append(rsvpBtn);
          }
          card.append(rsvpGroup);
        }

        if (item.from === me) {
          card.append(el("div", { className: "os-item-actions" }, buildRemoveButton(item, "Revoke Invite")));
        }
        listEl.append(card);
      }
    }

    const agendaPanel = el(
      "section",
      { className: "os-panel os-cal-agenda", ariaLabel: "Event Agenda" },
      el(
        "div",
        { className: "os-cal-agenda-head" },
        el("h4", { className: "os-subheading os-cal-agenda-title", textContent: agendaTitleText }),
        agendaFilters,
      ),
      listEl,
    );

    section.append(form, calendarPanel, agendaPanel);
    return section;
  }

  function renderPhotosSection(me, friends, items) {
    const section = el("div", { className: "os-section" });
    const busy = inFlightKeys.has("photo");

    const fileInput = el("input", {
      id: "os-photo-file",
      type: "file",
      accept: "image/*",
      className: "os-file-input",
      dataset: { draftKey: "photo-file" },
    });

    fileInput.addEventListener(
      "change",
      async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        drafts.photo.encoding = true;
        drafts.photo.error = "";
        renderSharingMount(lastState);

        try {
          const encoded = await reencodePhotoViaCanvas(file);
          if (destroyed) return;
          drafts.photo.dataUrl = encoded.dataUrl;
          drafts.photo.width = encoded.width;
          drafts.photo.height = encoded.height;
          drafts.photo.fileName = file.name || "photo.jpg";
          drafts.photo.encoding = false;
          drafts.photo.mutationId = null;
          drafts.photo.payloadKey = "";
          safeNotify("Photo re-encoded via canvas; location metadata stripped.");
          renderSharingMount(lastState);
        } catch (err) {
          if (destroyed) return;
          drafts.photo.encoding = false;
          drafts.photo.error = err?.message || "Failed to re-encode photo.";
          safeNotify(drafts.photo.error);
          renderSharingMount(lastState);
        }
      },
      { signal: listenerController.signal },
    );

    const albumInput = el("input", {
      id: "os-photo-album",
      type: "text",
      className: "os-input",
      maxLength: LIMITS.photoAlbum,
      placeholder: "Album name (optional, e.g. Weekend)",
      value: drafts.photo.album,
      dataset: { draftKey: "photo-album" },
    });
    albumInput.addEventListener(
      "input",
      () => {
        drafts.photo.album = albumInput.value;
      },
      { signal: listenerController.signal },
    );

    const titleInput = el("input", {
      id: "os-photo-title",
      type: "text",
      className: "os-input",
      maxLength: LIMITS.photoTitle,
      placeholder: "Photo title (optional)",
      value: drafts.photo.title,
      dataset: { draftKey: "photo-title" },
    });
    titleInput.addEventListener(
      "input",
      () => {
        drafts.photo.title = titleInput.value;
      },
      { signal: listenerController.signal },
    );

    const textInput = el("input", {
      id: "os-photo-text",
      type: "text",
      className: "os-input",
      maxLength: LIMITS.photoText,
      placeholder: "Caption (optional)",
      value: drafts.photo.text,
      dataset: { draftKey: "photo-text" },
    });
    textInput.addEventListener(
      "input",
      () => {
        drafts.photo.text = textInput.value;
      },
      { signal: listenerController.signal },
    );

    const previewBox = el("div", { className: "os-photo-preview" });
    if (drafts.photo.encoding) {
      previewBox.append(el("p", { className: "os-muted", textContent: "Re-encoding photo via canvas..." }));
    } else if (drafts.photo.dataUrl) {
      const safeSrc = sanitizeImageSrc(drafts.photo.dataUrl);
      if (safeSrc) {
        previewBox.append(
          el("img", {
            src: safeSrc,
            alt: drafts.photo.title || drafts.photo.fileName || "Re-encoded photo preview",
            className: "os-preview-img",
          }),
          el("p", {
            className: "os-muted",
            textContent: `Ready (${drafts.photo.width}×${drafts.photo.height}) · EXIF & location metadata stripped via canvas`,
          }),
        );
      }
    }

    const form = el(
      "form",
      { className: "os-panel os-composer" },
      el("h4", { className: "os-subheading", textContent: "Share Photo (Canvas Metadata Strip)" }),
      el("label", { className: "os-label", for: "os-photo-file", textContent: "Select image" }),
      fileInput,
      previewBox,
      el("label", { className: "os-label", for: "os-photo-album", textContent: "Album (optional)" }),
      albumInput,
      el("label", { className: "os-label", for: "os-photo-title", textContent: "Title (optional)" }),
      titleInput,
      el("label", { className: "os-label", for: "os-photo-text", textContent: "Caption (optional)" }),
      textInput,
      drafts.photo.error
        ? el("p", { className: "os-error", role: "alert", textContent: drafts.photo.error })
        : null,
      el(
        "div",
        { className: "os-composer-actions" },
        el("button", {
          type: "submit",
          className: "os-btn os-btn-primary",
          textContent: busy ? "Uploading..." : drafts.photo.error ? "Retry Share" : "Share Photo",
          disabled: busy || drafts.photo.encoding || friends.length === 0,
        }),
      ),
    );

    form.addEventListener(
      "submit",
      (ev) => {
        ev.preventDefault();
        if (!drafts.sharingFriend) {
          drafts.photo.error = "Select a friend first.";
          safeNotify(drafts.photo.error);
          renderSharingMount(lastState);
          return;
        }
        const safeSrc = sanitizeImageSrc(drafts.photo.dataUrl);
        if (!safeSrc) {
          drafts.photo.error = "Select an image to re-encode before sharing.";
          safeNotify(drafts.photo.error);
          renderSharingMount(lastState);
          return;
        }
        const payload = {
          op: "create",
          kind: "photo",
          to: drafts.sharingFriend,
          image: safeSrc,
        };
        if (drafts.photo.album.trim()) payload.album = drafts.photo.album;
        if (drafts.photo.title.trim()) payload.title = drafts.photo.title;
        if (drafts.photo.text.trim()) payload.text = drafts.photo.text;

        submitCreate({
          draftObj: drafts.photo,
          flightKey: "photo",
          payload,
          resetDraft: () => {
            drafts.photo = {
              album: "",
              title: "",
              text: "",
              dataUrl: "",
              fileName: "",
              width: 0,
              height: 0,
              encoding: false,
              mutationId: null,
              payloadKey: "",
              error: "",
            };
          },
          successMessage: `Shared photo with ${drafts.sharingFriend}.`,
        });
      },
      { signal: listenerController.signal },
    );

    // Group shared photos by album
    const photos = items
      .filter((it) => it.kind === "photo")
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const albums = new Map();
    for (const p of photos) {
      const albumName = (typeof p.album === "string" && p.album.trim()) || "General Album";
      const list = albums.get(albumName) || [];
      list.push(p);
      albums.set(albumName, list);
    }

    const gallery = el("div", { className: "os-feed" });
    if (photos.length === 0) {
      gallery.append(el("p", { className: "os-muted os-panel", textContent: "No shared photos yet." }));
    } else {
      for (const [albumName, albumPhotos] of albums.entries()) {
        const albumBox = el(
          "section",
          { className: "os-panel os-album" },
          el("h4", { className: "os-subheading", textContent: albumName }),
        );
        const grid = el("div", { className: "os-photo-grid" });
        for (const photo of albumPhotos) {
          const safeSrc = sanitizeImageSrc(photo.image);
          const card = el("figure", { className: "os-photo-card" });
          if (safeSrc) {
            card.append(
              el("img", {
                src: safeSrc,
                alt: photo.title || photo.text || `Photo from ${photo.from}`,
                className: "os-photo-img",
                loading: "lazy",
                decoding: "async",
                referrerPolicy: "no-referrer",
              }),
            );
          } else {
            card.append(el("p", { className: "os-error", textContent: "Blocked unsafe image URL." }));
          }
          const caption = el(
            "figcaption",
            { className: "os-photo-caption" },
            photo.title ? el("strong", { textContent: photo.title }) : null,
            photo.text ? el("span", { textContent: photo.text }) : null,
            el("span", {
              className: "os-meta",
              textContent: `${photo.from} → ${photo.to} · ${formatTimestamp(photo.createdAt)}`,
            }),
          );
          card.append(caption);
          if (photo.from === me) {
            card.append(el("div", { className: "os-item-actions" }, buildRemoveButton(photo, "Delete")));
          }
          grid.append(card);
        }
        albumBox.append(grid);
        gallery.append(albumBox);
      }
    }

    section.append(form, gallery);
    return section;
  }

  function paintBoardCanvas(canvas, sharedStrokes) {
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    // Subtle Win98 graph grid
    ctx.strokeStyle = "#e6f2fa";
    ctx.lineWidth = 1;
    for (let x = 24; x < BOARD_WIDTH; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, BOARD_HEIGHT);
      ctx.stroke();
    }
    for (let y = 24; y < BOARD_HEIGHT; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(BOARD_WIDTH, y);
      ctx.stroke();
    }

    const drawStroke = (pts, color, dashed = false) => {
      if (!Array.isArray(pts) || pts.length === 0) return;
      ctx.save();
      ctx.strokeStyle = sanitizeCssColor(color);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (dashed) ctx.setLineDash([5, 3]);

      if (pts.length === 1) {
        const p = pts[0];
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();
    };

    for (const s of sharedStrokes) {
      drawStroke(clampStrokePoints(s.points), s.color);
    }
    if (drafts.stroke.points.length > 0) {
      drawStroke(drafts.stroke.points, drafts.stroke.color, true);
    }
  }

  function renderBoardSection(me, friends, items) {
    const section = el("div", { className: "os-section" });
    const busy = inFlightKeys.has("stroke");
    const sharedStrokes = items
      .filter((it) => it.kind === "stroke")
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

    const canvas = el("canvas", {
      width: BOARD_WIDTH,
      height: BOARD_HEIGHT,
      className: "os-board-canvas",
      ariaLabel: "Shared drawing board canvas",
    });

    const getCanvasPoint = (ev) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? BOARD_WIDTH / rect.width : 1;
      const scaleY = rect.height > 0 ? BOARD_HEIGHT / rect.height : 1;
      const x = Math.max(0, Math.min(BOARD_WIDTH, Math.round((ev.clientX - rect.left) * scaleX * 10) / 10));
      const y = Math.max(0, Math.min(BOARD_HEIGHT, Math.round((ev.clientY - rect.top) * scaleY * 10) / 10));
      return { x, y };
    };

    canvas.addEventListener(
      "pointerdown",
      (ev) => {
        if (busy) return;
        drafts.stroke.drawing = true;
        drafts.stroke.error = "";
        canvas.setPointerCapture?.(ev.pointerId);
        const pt = getCanvasPoint(ev);
        if (drafts.stroke.points.length < LIMITS.strokePoints) {
          drafts.stroke.points.push(pt);
          paintBoardCanvas(canvas, sharedStrokes);
        }
      },
      { signal: listenerController.signal },
    );

    canvas.addEventListener(
      "pointermove",
      (ev) => {
        if (!drafts.stroke.drawing) return;
        const pt = getCanvasPoint(ev);
        const pts = drafts.stroke.points;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 2) {
          if (pts.length < LIMITS.strokePoints) {
            pts.push(pt);
            paintBoardCanvas(canvas, sharedStrokes);
          }
        }
      },
      { signal: listenerController.signal },
    );

    const stopDrawing = () => {
      if (!drafts.stroke.drawing) return;
      drafts.stroke.drawing = false;
      renderSharingMount(lastState);
    };
    canvas.addEventListener("pointerup", stopDrawing, { signal: listenerController.signal });
    canvas.addEventListener("pointercancel", stopDrawing, { signal: listenerController.signal });

    paintBoardCanvas(canvas, sharedStrokes);

    const colorInput = el("input", {
      id: "os-stroke-color",
      type: "color",
      className: "os-color-input",
      value: sanitizeCssColor(drafts.stroke.color),
      dataset: { draftKey: "stroke-color" },
      ariaLabel: "Stroke color",
    });
    colorInput.addEventListener(
      "input",
      () => {
        drafts.stroke.color = sanitizeCssColor(colorInput.value);
        paintBoardCanvas(canvas, sharedStrokes);
      },
      { signal: listenerController.signal },
    );

    const swatchRow = el("div", { className: "os-swatches" });
    for (const hex of STROKE_SWATCHES) {
      const sw = el("button", {
        type: "button",
        className: `os-swatch${drafts.stroke.color.toLowerCase() === hex ? " is-active" : ""}`,
        ariaLabel: `Color ${hex}`,
      });
      sw.style.backgroundColor = hex;
      sw.addEventListener(
        "click",
        () => {
          drafts.stroke.color = hex;
          colorInput.value = hex;
          renderSharingMount(lastState);
        },
        { signal: listenerController.signal },
      );
      swatchRow.append(sw);
    }

    const clearDraftBtn = el("button", {
      type: "button",
      className: "os-btn",
      textContent: "Clear Draft Stroke",
      disabled: busy || drafts.stroke.points.length === 0,
    });
    clearDraftBtn.addEventListener(
      "click",
      () => {
        drafts.stroke.points = [];
        drafts.stroke.mutationId = null;
        drafts.stroke.payloadKey = "";
        drafts.stroke.error = "";
        renderSharingMount(lastState);
      },
      { signal: listenerController.signal },
    );

    const sendStrokeBtn = el("button", {
      type: "button",
      className: "os-btn os-btn-primary",
      textContent: busy ? "Sending..." : drafts.stroke.error ? "Retry Stroke" : "Send Stroke",
      disabled: busy || friends.length === 0 || drafts.stroke.points.length === 0,
    });
    sendStrokeBtn.addEventListener(
      "click",
      () => {
        if (!drafts.sharingFriend) {
          drafts.stroke.error = "Select a friend first.";
          safeNotify(drafts.stroke.error);
          renderSharingMount(lastState);
          return;
        }
        const pts = clampStrokePoints(drafts.stroke.points);
        if (pts.length === 0) {
          drafts.stroke.error = "Draw on the board before sending.";
          safeNotify(drafts.stroke.error);
          renderSharingMount(lastState);
          return;
        }
        submitCreate({
          draftObj: drafts.stroke,
          flightKey: "stroke",
          payload: {
            op: "create",
            kind: "stroke",
            to: drafts.sharingFriend,
            points: pts,
            color: sanitizeCssColor(drafts.stroke.color),
          },
          resetDraft: () => {
            drafts.stroke = {
              color: drafts.stroke.color,
              points: [],
              drawing: false,
              mutationId: null,
              payloadKey: "",
              error: "",
            };
          },
          successMessage: `Shared drawing stroke with ${drafts.sharingFriend}.`,
        });
      },
      { signal: listenerController.signal },
    );

    const boardPanel = el(
      "div",
      { className: "os-panel os-composer" },
      el("h4", { className: "os-subheading", textContent: "Shared Drawing Board" }),
      el("p", {
        className: "os-muted",
        textContent: "Draw on the board, then click Send Stroke to share. Nothing auto-sends.",
      }),
      canvas,
      el(
        "div",
        { className: "os-board-controls" },
        el("label", { className: "os-label-inline", for: "os-stroke-color", textContent: "Color:" }),
        colorInput,
        swatchRow,
      ),
      drafts.stroke.error
        ? el("p", { className: "os-error", role: "alert", textContent: drafts.stroke.error })
        : null,
      el(
        "div",
        { className: "os-composer-actions" },
        el("span", {
          className: "os-meta",
          textContent: `Draft points: ${drafts.stroke.points.length}/${LIMITS.strokePoints}`,
        }),
        clearDraftBtn,
        sendStrokeBtn,
      ),
    );

    const strokeList = el("div", { className: "os-feed" });
    if (sharedStrokes.length === 0) {
      strokeList.append(el("p", { className: "os-muted os-panel", textContent: "No shared strokes yet." }));
    } else {
      for (const s of [...sharedStrokes].reverse()) {
        const dot = el("span", { className: "os-color-dot" });
        dot.style.backgroundColor = sanitizeCssColor(s.color);
        const card = el(
          "div",
          { className: "os-card os-panel os-stroke-row" },
          el(
            "div",
            { className: "os-card-head" },
            el("span", { className: "os-stroke-info" }, dot, el("strong", { textContent: `${s.from} → ${s.to}` })),
            el("span", {
              className: "os-meta",
              textContent: `${Array.isArray(s.points) ? s.points.length : 0} pts · ${formatTimestamp(s.createdAt)}`,
            }),
          ),
        );
        if (s.from === me) {
          card.append(el("div", { className: "os-item-actions" }, buildRemoveButton(s, "Revoke Stroke")));
        }
        strokeList.append(card);
      }
    }

    section.append(boardPanel, strokeList);
    return section;
  }

  function mapChoiceToPayload(choice, targetFriend) {
    if (!choice || !targetFriend) return null;
    if (choice.kind === "forum") {
      const text = (choice.text || "").trim() || choice.title || "Forum post";
      const payload = {
        op: "create",
        kind: "post",
        to: targetFriend,
        text: text.slice(0, LIMITS.postText),
      };
      if (choice.title && choice.title.trim()) {
        payload.title = choice.title.trim().slice(0, LIMITS.postTitle);
      }
      return payload;
    }
    if (choice.kind === "guestbook") {
      const text = (choice.text || "").trim();
      if (!text) return null;
      return {
        op: "create",
        kind: "guestbook",
        to: targetFriend,
        text: text.slice(0, LIMITS.guestbookText),
      };
    }
    if (choice.kind === "events") {
      const title = (choice.title || "Event").trim().slice(0, LIMITS.eventTitle);
      const date = normalizeEventDateValue(choice.date) || new Date().toISOString();
      const payload = {
        op: "create",
        kind: "event",
        to: targetFriend,
        title,
        date,
      };
      if (choice.text && choice.text.trim()) {
        payload.text = choice.text.trim().slice(0, LIMITS.eventText);
      }
      return payload;
    }
    return null;
  }

  function renderMigrateSection(friends) {
    const section = el("div", { className: "os-section" });
    const mig = drafts.migration;
    const busy = inFlightKeys.has("migrate");

    const loadBtn = el("button", {
      type: "button",
      className: "os-btn",
      textContent: mig.loading ? "Loading..." : mig.loaded ? "Reload Local Choices" : "Load Local Choices",
      disabled: mig.loading || busy,
    });
    loadBtn.addEventListener(
      "click",
      async () => {
        if (mig.loading || destroyed) return;
        mig.loading = true;
        mig.error = "";
        renderSharingMount(lastState);
        try {
          const choices = await localChoices();
          if (destroyed) return;
          mig.choices = Array.isArray(choices) ? choices : [];
          mig.loaded = true;
          mig.loading = false;
          if (!mig.choices.some((c) => c.id === mig.selectedId)) {
            mig.selectedId = "";
            mig.confirmed = false;
          }
          safeNotify(`Loaded ${mig.choices.length} local migration choice(s). Journals untouched.`);
          renderSharingMount(lastState);
        } catch (err) {
          if (destroyed) return;
          mig.loading = false;
          mig.error = err?.message || "Could not read local choices.";
          safeNotify(mig.error);
          renderSharingMount(lastState);
        }
      },
      { signal: listenerController.signal },
    );

    const headerPanel = el(
      "div",
      { className: "os-panel os-composer" },
      el("h4", { className: "os-subheading", textContent: "Migrate Local Items (Preview & Confirm)" }),
      el("p", {
        className: "os-muted",
        textContent:
          "Read-only preview from local forum, guestbook, and events. Private journals are never touched, and nothing is sent without individual preview and confirmation.",
      }),
      el("div", { className: "os-composer-actions" }, loadBtn),
      mig.error ? el("p", { className: "os-error", role: "alert", textContent: mig.error }) : null,
    );

    section.append(headerPanel);

    if (mig.loaded) {
      if (mig.choices.length === 0) {
        section.append(
          el("p", { className: "os-muted os-panel", textContent: "No local forum, guestbook, or event items found." }),
        );
      } else {
        const listPanel = el("div", { className: "os-panel os-migrate-list" });
        listPanel.append(el("h5", { className: "os-subheading", textContent: "1. Choose an individual item to preview" }));
        const ul = el("ul", { className: "os-choice-list" });
        for (const choice of mig.choices) {
          const isSelected = mig.selectedId === choice.id;
          const btn = el("button", {
            type: "button",
            className: `os-btn os-choice-btn${isSelected ? " is-active" : ""}`,
            textContent: isSelected ? `Previewing: ${choice.label}` : `Preview: ${choice.label}`,
            ariaPressed: isSelected ? "true" : "false",
          });
          btn.addEventListener(
            "click",
            () => {
              mig.selectedId = choice.id;
              mig.confirmed = false;
              mig.mutationId = null;
              mig.payloadKey = "";
              mig.error = "";
              renderSharingMount(lastState);
            },
            { signal: listenerController.signal },
          );
          ul.append(el("li", {}, btn));
        }
        listPanel.append(ul);
        section.append(listPanel);

        const selected = mig.choices.find((c) => c.id === mig.selectedId);
        if (selected) {
          const previewPayload = mapChoiceToPayload(selected, drafts.sharingFriend);
          const confirmCheck = el("input", {
            id: "os-migrate-confirm",
            type: "checkbox",
            checked: mig.confirmed,
            dataset: { draftKey: "migrate-confirm" },
          });
          confirmCheck.addEventListener(
            "change",
            () => {
              mig.confirmed = confirmCheck.checked;
              renderSharingMount(lastState);
            },
            { signal: listenerController.signal },
          );

          const sendMigBtn = el("button", {
            type: "button",
            className: "os-btn os-btn-primary",
            textContent: busy ? "Sharing..." : mig.error ? "Retry Share" : "Confirm & Share Item",
            disabled: busy || !mig.confirmed || !previewPayload || friends.length === 0,
          });
          sendMigBtn.addEventListener(
            "click",
            () => {
              if (!mig.confirmed || !previewPayload) return;
              submitCreate({
                draftObj: mig,
                flightKey: "migrate",
                payload: previewPayload,
                resetDraft: () => {
                  mig.confirmed = false;
                  mig.selectedId = "";
                  mig.mutationId = null;
                  mig.payloadKey = "";
                  mig.error = "";
                },
                successMessage: `Migrated "${selected.label}" to ${drafts.sharingFriend}.`,
              });
            },
            { signal: listenerController.signal },
          );

          const previewPanel = el(
            "div",
            { className: "os-panel os-migrate-preview" },
            el("h5", { className: "os-subheading", textContent: "2. Individual Preview & Confirmation" }),
            el("div", { className: "os-meta", textContent: `Source: ${selected.kind} · Target: ${drafts.sharingFriend || "(select a friend)"}` }),
            selected.title ? el("p", {}, el("strong", { textContent: selected.title })) : null,
            selected.date ? el("p", { className: "os-meta", textContent: `Date: ${formatEventDate(selected.date)}` }) : null,
            el("p", { className: "os-card-body", textContent: selected.text || "(empty)" }),
            el(
              "label",
              { className: "os-checkbox-row", for: "os-migrate-confirm" },
              confirmCheck,
              el("span", {
                textContent: `I reviewed this item and confirm sharing it with ${drafts.sharingFriend || "my friend"}.`,
              }),
            ),
            el("div", { className: "os-composer-actions" }, sendMigBtn),
          );
          section.append(previewPanel);
        }
      }
    }

    return section;
  }

  function renderSharingMount(state) {
    sharing.replaceChildren();

    const me = state?.user?.username || "";
    const friends = Array.isArray(state?.friends) ? state.friends : [];
    const items = Array.isArray(state?.content?.items) ? state.content.items : [];

    if (!me) {
      sharing.append(
        el(
          "div",
          { className: "os-panel os-empty" },
          el("p", { textContent: "Sign in to share posts, guestbook notes, events, photos, and drawings." }),
        ),
      );
      return;
    }

    const root = el("section", {
      className: "os-root os-sharing-root",
      ariaLabel: "Friend Sharing",
    });

    const tabBar = el("div", {
      className: "os-subtabs",
      role: "tablist",
      ariaLabel: "Sharing features",
    });

    for (const tab of SHARING_TABS) {
      const active = drafts.sharingTab === tab.id;
      const btn = el("button", {
        type: "button",
        role: "tab",
        id: `os-tab-${tab.id}`,
        className: `os-subtab${active ? " is-active" : ""}`,
        ariaSelected: active ? "true" : "false",
        textContent: tab.label,
      });
      btn.addEventListener(
        "click",
        () => {
          drafts.sharingTab = tab.id;
          renderSharingMount(lastState);
        },
        { signal: listenerController.signal },
      );
      tabBar.append(btn);
    }

    root.append(tabBar, renderTargetFriendBar(friends));

    const panel = el("div", {
      className: "os-tabpanel",
      role: "tabpanel",
      ariaLabelledby: `os-tab-${drafts.sharingTab}`,
    });

    switch (drafts.sharingTab) {
      case "forum":
        panel.append(renderForumSection(me, friends, items));
        break;
      case "guestbook":
        panel.append(renderGuestbookSection(me, friends, items));
        break;
      case "events":
        panel.append(renderEventsSection(me, friends, items));
        break;
      case "photos":
        panel.append(renderPhotosSection(me, friends, items));
        break;
      case "board":
        panel.append(renderBoardSection(me, friends, items));
        break;
      case "migrate":
        panel.append(renderMigrateSection(friends));
        break;
      default:
        panel.append(renderForumSection(me, friends, items));
        break;
    }

    root.append(panel);
    sharing.append(root);
  }

  function renderCurrent() {
    if (destroyed || !lastState) return;
    const focusInfo = captureFocusState();
    listenerController.abort();
    listenerController = new AbortController();
    syncTargetSelections(lastState);
    renderMessagesMount(lastState);
    renderSharingMount(lastState);
    restoreFocusState(focusInfo);
  }

  function render(state) {
    if (destroyed) return;
    lastState = state || {};
    renderCurrent();
  }

  function clear() {
    listenerController.abort();
    listenerController = new AbortController();
    lastState = null;
    scrubDrafts();
    messages.replaceChildren();
    sharing.replaceChildren();
  }

  function destroy() {
    if (destroyed) return;
    clear();
    destroyed = true;
  }

  return {
    render,
    clear,
    destroy,
  };
}
