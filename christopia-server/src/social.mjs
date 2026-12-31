import crypto from "node:crypto";
import { CONTROL_CHAR_RE, isPlainObject, RESERVED_USERNAMES, USERNAME_RE } from "./store.mjs";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const NAMED_COLOR_RE = /^[a-zA-Z]{1,20}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const ISO_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:[Zz]|[+-](\d{2}):(\d{2}))?)?$/;

const VALID_RSVP_RESPONSES = new Set(["going", "maybe", "declined"]);

const VALID_KINDS = new Set([
  "message",
  "post",
  "reply",
  "guestbook",
  "event",
  "photo",
  "stroke",
]);

const KIND_FIELDS = {
  message: { required: ["text"], optional: [] },
  post: { required: ["text"], optional: ["title"] },
  reply: { required: ["parentId", "text"], optional: [] },
  guestbook: { required: ["text"], optional: [] },
  event: { required: ["title", "date"], optional: ["text"] },
  photo: { required: ["image"], optional: ["album", "text", "title"] },
  stroke: { required: ["points"], optional: ["color"] },
};

export const SOCIAL_LIMITS = Object.freeze({
  id: 128,
  mutationId: 128,
  title: 200,
  album: 100,
  date: 64,
  color: 32,
  messageText: 2000,
  postText: 5000,
  replyText: 2000,
  guestbookText: 1000,
  eventText: 2000,
  photoText: 1000,
  image: 200_000,
  strokePoints: 1000,
  coordAbs: 100_000,
  vaultSalt: 256,
  vaultIv: 256,
  vaultCheckData: 1024,
  vaultPagesData: 2_000_000,
  maxItemsPerAuthor: 500,
  maxItems: 5000,
  maxIdempotencyPerUser: 256,
  maxRemoved: 1000,
});
const LIMITS = SOCIAL_LIMITS;

export class SocialError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   */
  constructor(status, code, message) {
    super(message);
    this.name = "SocialError";
    this.status = status;
    this.statusCode = status;
    this.code = code;
  }
}

function assertAllowedKeys(obj, allowedKeys, label) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) {
      throw new SocialError(400, "unexpected_field", `Unexpected field "${key}" in ${label}.`);
    }
  }
}

function validateUsername(value, label) {
  if (typeof value !== "string") {
    throw new SocialError(400, "invalid_username", `${label} must be a valid username.`);
  }
  const normalized = value.trim().toLowerCase();
  if (!USERNAME_RE.test(normalized) || RESERVED_USERNAMES.has(normalized)) {
    throw new SocialError(
      400,
      "invalid_username",
      `${label} must be 3-32 characters using lowercase letters, digits, '.', '_', or '-'.`
    );
  }
  return normalized;
}

function validateBoundedString(value, field, maxLen, { allowNewlines = true } = {}) {
  if (typeof value !== "string") {
    throw new SocialError(400, "invalid_field", `${field} must be a string.`);
  }
  if (!allowNewlines && CONTROL_CHAR_RE.test(value)) {
    throw new SocialError(400, "invalid_field", `${field} must not contain control characters.`);
  }
  if (allowNewlines) {
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) {
        throw new SocialError(400, "invalid_field", `${field} contains invalid control characters.`);
      }
    }
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new SocialError(400, "invalid_field", `${field} must not be empty.`);
  }
  if (value.length > maxLen) {
    throw new SocialError(400, "field_too_large", `${field} exceeds maximum length of ${maxLen}.`);
  }
  return value;
}

function validateDateString(value) {
  const str = validateBoundedString(value, "date", LIMITS.date, { allowNewlines: false });
  const match = ISO_DATE_RE.exec(str);
  if (!match) {
    throw new SocialError(400, "invalid_date", "date must be a valid ISO date or datetime string.");
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new SocialError(400, "invalid_date", "date has an out-of-range month or day.");
  }

  const calendarCheck = new Date(0);
  calendarCheck.setUTCFullYear(year, month - 1, day);
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    throw new SocialError(400, "invalid_date", "date is not a valid calendar date.");
  }

  if (match[4] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) {
      throw new SocialError(400, "invalid_date", "date has an out-of-range time component.");
    }
    if (match[7] !== undefined) {
      const tzHour = Number(match[7]);
      const tzMin = Number(match[8]);
      if (tzHour > 23 || tzMin > 59) {
        throw new SocialError(400, "invalid_date", "date has an out-of-range timezone offset.");
      }
    }
  }

  const parsed = Date.parse(str);
  if (!Number.isFinite(parsed)) {
    throw new SocialError(400, "invalid_date", "date must be a valid ISO date or datetime string.");
  }
  return str;
}

function validateImage(value) {
  const str = validateBoundedString(value, "image", LIMITS.image, { allowNewlines: false });
  const match = DATA_IMAGE_RE.exec(str);
  if (match) {
    const b64 = match[1];
    if (b64.length % 4 === 0 && Buffer.from(b64, "base64").length > 0) {
      return str;
    }
  }
  throw new SocialError(
    400,
    "invalid_image",
    "image must be a base64 raster image data URL (png/jpeg/gif/webp)."
  );
}

function validateColor(value) {
  const str = validateBoundedString(value, "color", LIMITS.color, { allowNewlines: false });
  if (!HEX_COLOR_RE.test(str) && !NAMED_COLOR_RE.test(str)) {
    throw new SocialError(400, "invalid_color", "color must be a hex color or CSS color name.");
  }
  return str;
}

function validateCoord(n, label) {
  if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > LIMITS.coordAbs) {
    throw new SocialError(400, "invalid_points", `${label} must be a finite number within [-${LIMITS.coordAbs}, ${LIMITS.coordAbs}].`);
  }
  return n;
}

function validatePoints(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > LIMITS.strokePoints) {
    throw new SocialError(
      400,
      "invalid_points",
      `points must be a non-empty array of at most ${LIMITS.strokePoints} points.`
    );
  }
  return value.map((pt, idx) => {
    if (Array.isArray(pt)) {
      if (pt.length !== 2) {
        throw new SocialError(400, "invalid_points", `points[${idx}] tuple must have length 2.`);
      }
      return [validateCoord(pt[0], `points[${idx}][0]`), validateCoord(pt[1], `points[${idx}][1]`)];
    }
    if (isPlainObject(pt)) {
      assertAllowedKeys(pt, new Set(["x", "y"]), `points[${idx}]`);
      return {
        x: validateCoord(pt.x, `points[${idx}].x`),
        y: validateCoord(pt.y, `points[${idx}].y`),
      };
    }
    throw new SocialError(400, "invalid_points", `points[${idx}] must be {x, y} or [x, y].`);
  });
}

function validateBase64String(value, field, maxLen) {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLen) {
    throw new SocialError(400, "invalid_vault", `vault.${field} must be a non-empty base64 string.`);
  }
  if (value.length % 4 !== 0 || !BASE64_RE.test(value)) {
    throw new SocialError(400, "invalid_vault", `vault.${field} must be valid base64.`);
  }
  try {
    atob(value);
  } catch {
    throw new SocialError(400, "invalid_vault", `vault.${field} must be valid base64.`);
  }
  return value;
}

function validateEncryptedBlob(blob, field, maxDataLen) {
  if (!isPlainObject(blob)) {
    throw new SocialError(400, "invalid_vault", `vault.${field} must be an encrypted {iv, data} object.`);
  }
  assertAllowedKeys(blob, new Set(["iv", "data"]), `vault.${field}`);
  return {
    iv: validateBase64String(blob.iv, `${field}.iv`, LIMITS.vaultIv),
    data: validateBase64String(blob.data, `${field}.data`, maxDataLen),
  };
}

function validateJournalVault(vault) {
  if (!isPlainObject(vault)) {
    throw new SocialError(400, "invalid_vault", "vault must be an encrypted journal vault object.");
  }
  assertAllowedKeys(vault, new Set(["salt", "iterations", "check", "pages"]), "vault");

  const normalized = {
    salt: validateBase64String(vault.salt, "salt", LIMITS.vaultSalt),
    check: validateEncryptedBlob(vault.check, "check", LIMITS.vaultCheckData),
    pages: validateEncryptedBlob(vault.pages, "pages", LIMITS.vaultPagesData),
  };

  if (vault.iterations !== undefined) {
    if (!Number.isSafeInteger(vault.iterations) || vault.iterations < 1) {
      throw new SocialError(400, "invalid_vault", "vault.iterations must be a positive safe integer.");
    }
    normalized.iterations = vault.iterations;
  }

  return normalized;
}

function validateContext(ctx, { requireNow }) {
  if (!isPlainObject(ctx)) {
    throw new SocialError(400, "invalid_context", "ctx must be a plain object.");
  }
  if (!isPlainObject(ctx.db)) {
    throw new SocialError(400, "invalid_context", "ctx.db must be a plain object.");
  }
  if (ctx.db.social !== undefined && !isPlainObject(ctx.db.social)) {
    throw new SocialError(400, "invalid_context", "ctx.db.social must be a plain object.");
  }
  const username = validateUsername(ctx.username, "ctx.username");
  if (typeof ctx.canShare !== "function") {
    throw new SocialError(400, "invalid_context", "ctx.canShare must be a function.");
  }
  if (requireNow || ctx.now !== undefined) {
    if (!Number.isSafeInteger(ctx.now) || ctx.now < 0) {
      throw new SocialError(400, "invalid_context", "ctx.now must be a non-negative safe integer.");
    }
  }
  return {
    db: ctx.db,
    username,
    canShare: ctx.canShare,
    now: ctx.now,
  };
}

function ensureSocialStore(db) {
  if (!db.social) {
    db.social = {};
  }
  const social = db.social;
  if (!Array.isArray(social.items)) {
    social.items = [];
  }
  if (!isPlainObject(social.idempotency)) {
    social.idempotency = {};
  }
  if (!isPlainObject(social.removed)) {
    social.removed = {};
  }
  if (!isPlainObject(social.journals)) {
    social.journals = {};
  }
  return social;
}

function textLimitForKind(kind) {
  switch (kind) {
    case "message":
      return LIMITS.messageText;
    case "post":
      return LIMITS.postText;
    case "reply":
      return LIMITS.replyText;
    case "guestbook":
      return LIMITS.guestbookText;
    case "event":
      return LIMITS.eventText;
    case "photo":
      return LIMITS.photoText;
    default:
      return LIMITS.messageText;
  }
}

function validateAndNormalizeCreate(body, username) {
  const { kind } = body;
  if (typeof kind !== "string" || !VALID_KINDS.has(kind)) {
    throw new SocialError(400, "invalid_kind", `Unsupported social kind: ${String(kind)}.`);
  }

  const spec = KIND_FIELDS[kind];
  const allowedKeys = new Set(["op", "kind", "to", "mutationId", ...spec.required, ...spec.optional]);
  assertAllowedKeys(body, allowedKeys, `${kind} payload`);

  const to = validateUsername(body.to, "to");
  if (to === username) {
    throw new SocialError(400, "self_share_forbidden", "Cannot share social items with yourself.");
  }

  const mutationId = validateBoundedString(body.mutationId, "mutationId", LIMITS.mutationId, {
    allowNewlines: false,
  });

  const fields = {};
  for (const reqField of spec.required) {
    if (body[reqField] === undefined) {
      throw new SocialError(400, "missing_field", `${reqField} is required for kind "${kind}".`);
    }
  }

  for (const key of [...spec.required, ...spec.optional]) {
    if (body[key] === undefined) continue;
    switch (key) {
      case "text":
        fields.text = validateBoundedString(body.text, "text", textLimitForKind(kind));
        break;
      case "title":
        fields.title = validateBoundedString(body.title, "title", LIMITS.title, { allowNewlines: false });
        break;
      case "parentId":
        fields.parentId = validateBoundedString(body.parentId, "parentId", LIMITS.id, {
          allowNewlines: false,
        });
        break;
      case "date":
        fields.date = validateDateString(body.date);
        break;
      case "album":
        fields.album = validateBoundedString(body.album, "album", LIMITS.album, { allowNewlines: false });
        break;
      case "image":
        fields.image = validateImage(body.image);
        break;
      case "points":
        fields.points = validatePoints(body.points);
        break;
      case "color":
        fields.color = validateColor(body.color);
        break;
    }
  }

  return { kind, to, mutationId, fields };
}

function collectDescendantIds(items, rootId) {
  const removeSet = new Set([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const item of items) {
      if (
        item &&
        item.kind === "reply" &&
        typeof item.id === "string" &&
        !removeSet.has(item.id) &&
        removeSet.has(item.parentId)
      ) {
        removeSet.add(item.id);
        added = true;
      }
    }
  }
  return removeSet;
}

function removeItemAndDescendants(social, rootId) {
  const removeSet = collectDescendantIds(social.items, rootId);
  social.items = social.items.filter((it) => !it || !removeSet.has(it.id));
  return removeSet;
}

function nextSequence(map) {
  let maxSeq = 0;
  for (const entry of Object.values(map)) {
    if (entry && typeof entry.seq === "number" && entry.seq > maxSeq) {
      maxSeq = entry.seq;
    }
  }
  return maxSeq + 1;
}

function pruneOldestByTimestamp(map, maxEntries, getAt) {
  const keys = Object.keys(map);
  while (keys.length >= maxEntries) {
    let oldestKey = keys[0];
    let oldestAt = Infinity;
    let oldestSeq = Infinity;
    for (const k of keys) {
      const entry = map[k];
      const at = getAt(entry);
      const seq = typeof entry?.seq === "number" ? entry.seq : 0;
      if (at < oldestAt || (at === oldestAt && seq < oldestSeq)) {
        oldestAt = at;
        oldestSeq = seq;
        oldestKey = k;
      }
    }
    delete map[oldestKey];
    const idx = keys.indexOf(oldestKey);
    if (idx !== -1) keys.splice(idx, 1);
  }
}

function enforceSocialItemBounds(social, authorUsername) {
  let authorCount = 0;
  let oldestAuthorItemId = null;
  for (const item of social.items) {
    if (item && item.from === authorUsername) {
      authorCount += 1;
      if (oldestAuthorItemId === null) {
        oldestAuthorItemId = item.id;
      }
    }
  }
  while (authorCount >= LIMITS.maxItemsPerAuthor && oldestAuthorItemId !== null) {
    removeItemAndDescendants(social, oldestAuthorItemId);
    authorCount = 0;
    oldestAuthorItemId = null;
    for (const item of social.items) {
      if (item && item.from === authorUsername) {
        authorCount += 1;
        if (oldestAuthorItemId === null) {
          oldestAuthorItemId = item.id;
        }
      }
    }
  }

  while (social.items.length >= LIMITS.maxItems) {
    const counts = new Map();
    for (const item of social.items) {
      if (item && typeof item.from === "string") {
        counts.set(item.from, (counts.get(item.from) ?? 0) + 1);
      }
    }
    let topAuthor = null;
    let topCount = -1;
    for (const [author, count] of counts) {
      if (count > topCount) {
        topCount = count;
        topAuthor = author;
      }
    }
    const targetItem =
      (topAuthor ? social.items.find((it) => it && it.from === topAuthor) : null) ?? social.items[0];
    if (!targetItem || typeof targetItem.id !== "string") {
      social.items.shift();
    } else {
      removeItemAndDescendants(social, targetItem.id);
    }
  }
}

function handleCreate(ctx, body) {
  const { kind, to, mutationId, fields } = validateAndNormalizeCreate(body, ctx.username);
  const fingerprint = JSON.stringify({ kind, to, fields });

  const social = ensureSocialStore(ctx.db);
  const userIdem = Object.hasOwn(social.idempotency, ctx.username)
    ? social.idempotency[ctx.username]
    : null;

  if (userIdem && Object.hasOwn(userIdem, mutationId)) {
    const existing = userIdem[mutationId];
    if (existing.fingerprint !== fingerprint) {
      throw new SocialError(
        409,
        "idempotency_conflict",
        "mutationId was already used with a different payload."
      );
    }
    existing.at = ctx.now;
    existing.seq = nextSequence(userIdem);
    return structuredClone(existing.response);
  }

  if (!ctx.canShare(to)) {
    throw new SocialError(403, "share_forbidden", `Sharing with "${to}" is not permitted.`);
  }

  if (kind === "reply") {
    const parent = social.items.find((it) => it.id === fields.parentId);
    if (!parent) {
      throw new SocialError(404, "parent_not_found", "Parent item for reply was not found.");
    }
    const isParticipant =
      (parent.from === ctx.username && parent.to === to) ||
      (parent.to === ctx.username && parent.from === to);
    if (!isParticipant) {
      throw new SocialError(403, "reply_forbidden", "Not authorized to reply to this item.");
    }
  }

  enforceSocialItemBounds(social, ctx.username);

  const item = {
    id: crypto.randomUUID(),
    kind,
    from: ctx.username,
    to,
    createdAt: ctx.now,
    ...fields,
  };

  social.items.push(item);

  const response = { item: structuredClone(item) };
  if (!Object.hasOwn(social.idempotency, ctx.username)) {
    social.idempotency[ctx.username] = {};
  }
  pruneOldestByTimestamp(
    social.idempotency[ctx.username],
    LIMITS.maxIdempotencyPerUser,
    (entry) => (typeof entry?.at === "number" ? entry.at : 0)
  );
  social.idempotency[ctx.username][mutationId] = {
    fingerprint,
    at: ctx.now,
    seq: nextSequence(social.idempotency[ctx.username]),
    response: structuredClone(response),
  };

  return response;
}

function handleRemove(ctx, body) {
  assertAllowedKeys(body, new Set(["op", "id"]), "remove payload");
  const id = validateBoundedString(body.id, "id", LIMITS.id, { allowNewlines: false });

  const social = ensureSocialStore(ctx.db);
  const idx = social.items.findIndex((it) => it.id === id);

  if (idx === -1) {
    if (Object.hasOwn(social.removed, id)) {
      const tombstone = social.removed[id];
      if (tombstone.by === ctx.username) {
        return { removed: true, id };
      }
      throw new SocialError(403, "remove_forbidden", "Only the author can remove this item.");
    }
    throw new SocialError(404, "not_found", "Social item not found.");
  }

  const target = social.items[idx];
  if (target.from !== ctx.username) {
    throw new SocialError(403, "remove_forbidden", "Only the author can remove this item.");
  }

  removeItemAndDescendants(social, id);
  pruneOldestByTimestamp(
    social.removed,
    LIMITS.maxRemoved,
    (entry) => (typeof entry?.at === "number" ? entry.at : 0)
  );
  social.removed[id] = { by: ctx.username, at: ctx.now, seq: nextSequence(social.removed) };

  return { removed: true, id };
}

function handleRsvp(ctx, body) {
  assertAllowedKeys(body, new Set(["op", "id", "response"]), "rsvp payload");
  const id = validateBoundedString(body.id, "id", LIMITS.id, { allowNewlines: false });
  if (typeof body.response !== "string" || !VALID_RSVP_RESPONSES.has(body.response)) {
    throw new SocialError(400, "invalid_rsvp", 'response must be "going", "maybe", or "declined".');
  }

  const social = ensureSocialStore(ctx.db);
  const item = social.items.find((it) => it.id === id);
  if (!item) {
    throw new SocialError(404, "not_found", "Social item not found.");
  }
  if (item.kind !== "event") {
    throw new SocialError(400, "invalid_rsvp_target", "RSVP is only supported for event items.");
  }
  if (item.to !== ctx.username) {
    throw new SocialError(403, "rsvp_forbidden", "Only the event recipient may RSVP to this event.");
  }
  if (!ctx.canShare(item.from)) {
    throw new SocialError(403, "rsvp_forbidden", `RSVP with "${item.from}" is not permitted.`);
  }

  if (item.rsvp !== body.response) {
    item.rsvp = body.response;
  }

  return { item: structuredClone(item) };
}

function handleJournalGet(ctx, body) {
  assertAllowedKeys(body, new Set(["op"]), "journalGet payload");
  const social = ensureSocialStore(ctx.db);

  if (!Object.hasOwn(social.journals, ctx.username)) {
    return { vault: null, revision: 0 };
  }
  const entry = social.journals[ctx.username];
  return {
    vault: structuredClone(entry.vault),
    revision: entry.revision,
  };
}

function handleJournalPut(ctx, body) {
  assertAllowedKeys(body, new Set(["op", "vault", "expectedRevision"]), "journalPut payload");

  if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0) {
    throw new SocialError(
      400,
      "invalid_revision",
      "expectedRevision must be a non-negative safe integer."
    );
  }
  const vault = validateJournalVault(body.vault);

  const social = ensureSocialStore(ctx.db);
  const current = Object.hasOwn(social.journals, ctx.username)
    ? social.journals[ctx.username]
    : { vault: null, revision: 0 };

  if (body.expectedRevision !== current.revision) {
    throw new SocialError(
      409,
      "revision_conflict",
      `Journal revision conflict: expected ${body.expectedRevision}, current ${current.revision}.`
    );
  }

  const nextRevision = current.revision + 1;
  social.journals[ctx.username] = {
    vault: structuredClone(vault),
    revision: nextRevision,
  };

  return {
    vault: structuredClone(vault),
    revision: nextRevision,
  };
}

/**
 * Synchronously apply a social or private-journal operation to `ctx.db`.
 * @param {{ db: Record<string, any>, username: string, canShare: (other: string) => boolean, now: number }} ctx
 * @param {Record<string, any>} body
 */
export function applySocial(ctx, body) {
  const validCtx = validateContext(ctx, { requireNow: true });
  if (!isPlainObject(body)) {
    throw new SocialError(400, "invalid_body", "body must be a plain object.");
  }

  switch (body.op) {
    case "create":
      return handleCreate(validCtx, body);
    case "remove":
      return handleRemove(validCtx, body);
    case "rsvp":
      return handleRsvp(validCtx, body);
    case "journalGet":
      return handleJournalGet(validCtx, body);
    case "journalPut":
      return handleJournalPut(validCtx, body);
    default:
      throw new SocialError(400, "invalid_op", `Unsupported op: ${String(body.op)}.`);
  }
}

/**
 * Synchronously read social items visible to `ctx.username`, excluding all journal data.
 * @param {{ db: Record<string, any>, username: string, canShare: (other: string) => boolean, now?: number }} ctx
 * @returns {{ items: Array<Record<string, any>> }}
 */
export function readSocial(ctx) {
  const validCtx = validateContext(ctx, { requireNow: false });
  const social = validCtx.db.social;
  if (!social || !Array.isArray(social.items)) {
    return { items: [] };
  }

  const byId = new Map();
  for (const item of social.items) {
    if (isPlainObject(item) && typeof item.id === "string") {
      byId.set(item.id, item);
    }
  }

  const visibilityCache = new Map();
  function isVisible(item, visiting = new Set()) {
    if (!item || typeof item.id !== "string") return false;
    if (visibilityCache.has(item.id)) return visibilityCache.get(item.id);
    if (visiting.has(item.id)) return false;

    const isParticipant = item.from === validCtx.username || item.to === validCtx.username;
    if (!isParticipant) {
      visibilityCache.set(item.id, false);
      return false;
    }

    const other = item.from === validCtx.username ? item.to : item.from;
    if (!validCtx.canShare(other)) {
      visibilityCache.set(item.id, false);
      return false;
    }

    if (item.kind === "reply") {
      const parent = byId.get(item.parentId);
      if (!parent) {
        visibilityCache.set(item.id, false);
        return false;
      }
      visiting.add(item.id);
      const parentVisible = isVisible(parent, visiting);
      visiting.delete(item.id);
      if (!parentVisible) {
        visibilityCache.set(item.id, false);
        return false;
      }
    }

    visibilityCache.set(item.id, true);
    return true;
  }

  const visibleItems = [];
  for (const item of social.items) {
    if (isVisible(item)) {
      visibleItems.push(structuredClone(item));
    }
  }

  return { items: visibleItems };
}
