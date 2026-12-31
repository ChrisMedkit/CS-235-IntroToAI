import crypto from "node:crypto";
import { CONTROL_CHAR_RE, isPlainObject, RESERVED_USERNAMES, USERNAME_RE } from "./store.mjs";

export const GRID_WIDTH = 16;
export const GRID_HEIGHT = 16;
export const GRID_SIZE = GRID_WIDTH * GRID_HEIGHT;
export const MAX_COLOR = 5;

const MAX_MUTATION_ID_LEN = 128;
const MAX_IDEMPOTENCY_PER_BOARD = 64;
const MAX_BOARDS = 500;

export class ArcadeError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   */
  constructor(status, code, message) {
    super(message);
    this.name = "ArcadeError";
    this.status = status;
    this.statusCode = status;
    this.code = code;
  }
}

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

// Deterministic, original 16x16 pixel art targets (0 = blank, 1..5 = palette colors).
const TARGETS = Object.freeze([
  // 0: Pixel Rocket
  parsePixelArt([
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
  // 1: Pixel Crown
  parsePixelArt([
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
  // 2: Pixel Cottage
  parsePixelArt([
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
  // 3: Pixel Cat
  parsePixelArt([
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
]);

function normalizeUsername(value, label) {
  if (typeof value !== "string") {
    throw new ArcadeError(400, "invalid_username", `${label} must be a valid username.`);
  }
  const normalized = value.trim().toLowerCase();
  if (!USERNAME_RE.test(normalized) || RESERVED_USERNAMES.has(normalized)) {
    throw new ArcadeError(400, "invalid_username", `${label} must be a valid username.`);
  }
  return normalized;
}

function makePairKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function selectTargetForPair(pairKey) {
  const digest = crypto.createHash("sha256").update(pairKey, "utf8").digest();
  const idx = digest.readUInt32BE(0) % TARGETS.length;
  return TARGETS[idx];
}

function assertAllowedKeys(obj, allowedKeys, label) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) {
      throw new ArcadeError(400, "unexpected_field", `Unexpected field "${key}" in ${label}.`);
    }
  }
}

function validateMutationId(value) {
  if (typeof value !== "string" || CONTROL_CHAR_RE.test(value)) {
    throw new ArcadeError(400, "invalid_field", "mutationId must be a valid non-empty string.");
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || value.length > MAX_MUTATION_ID_LEN) {
    throw new ArcadeError(400, "invalid_field", `mutationId must be 1-${MAX_MUTATION_ID_LEN} characters.`);
  }
  return value;
}

function validateExpectedRevision(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ArcadeError(400, "invalid_revision", "expectedRevision must be a non-negative safe integer.");
  }
  return value;
}

function validateIndex(value) {
  if (!Number.isInteger(value) || value < 0 || value >= GRID_SIZE) {
    throw new ArcadeError(400, "invalid_index", `index must be an integer between 0 and ${GRID_SIZE - 1}.`);
  }
  return value;
}

function validateColor(value) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_COLOR) {
    throw new ArcadeError(400, "invalid_color", `color must be an integer between 0 and ${MAX_COLOR}.`);
  }
  return value;
}

function validateContext(ctx) {
  if (!isPlainObject(ctx)) {
    throw new ArcadeError(400, "invalid_context", "ctx must be a plain object.");
  }
  if (!isPlainObject(ctx.db)) {
    throw new ArcadeError(400, "invalid_context", "ctx.db must be a plain object.");
  }
  if (ctx.db.arcade !== undefined && !isPlainObject(ctx.db.arcade)) {
    throw new ArcadeError(400, "invalid_context", "ctx.db.arcade must be a plain object.");
  }
  const username = normalizeUsername(ctx.username, "ctx.username");
  if (typeof ctx.canShare !== "function") {
    throw new ArcadeError(400, "invalid_context", "ctx.canShare must be a function.");
  }
  if (!Number.isSafeInteger(ctx.now) || ctx.now < 0) {
    throw new ArcadeError(400, "invalid_context", "ctx.now must be a non-negative safe integer.");
  }
  return {
    db: ctx.db,
    username,
    canShare: ctx.canShare,
    now: ctx.now,
  };
}

function ensureArcadeStore(db) {
  if (!db.arcade) {
    db.arcade = {};
  }
  if (!isPlainObject(db.arcade.boards)) {
    db.arcade.boards = {};
  }
  return db.arcade;
}

function evictOldestBoardIfNeeded(arcade, keepPairKey) {
  const keys = Object.keys(arcade.boards);
  if (keys.length < MAX_BOARDS) {
    return;
  }
  let oldestKey = null;
  let oldestUpdatedAt = Infinity;
  for (const key of keys) {
    if (key === keepPairKey) continue;
    const updatedAt = typeof arcade.boards[key]?.updatedAt === "number" ? arcade.boards[key].updatedAt : 0;
    if (updatedAt < oldestUpdatedAt) {
      oldestUpdatedAt = updatedAt;
      oldestKey = key;
    }
  }
  if (oldestKey !== null) {
    delete arcade.boards[oldestKey];
  }
}

function createEmptyCells() {
  return new Array(GRID_SIZE).fill(0);
}

/**
 * Compute score: correctly colored non-blank cells minus incorrect extra cells.
 * @param {number[]} cells
 * @param {readonly number[]} target
 * @returns {number}
 */
export function computeArcadeScore(cells, target) {
  let score = 0;
  for (let i = 0; i < GRID_SIZE; i++) {
    const c = cells[i];
    const t = target[i];
    if (t !== 0 && c === t) {
      score += 1;
    } else if (t === 0 && c !== 0) {
      score -= 1;
    }
  }
  return score;
}

function formatBoardResponse(revision, cells, target) {
  return {
    revision,
    cells: cells.slice(),
    score: computeArcadeScore(cells, target),
    target: target.slice(),
  };
}

function getOrCreateBoard(arcade, pairKey, now) {
  let board = arcade.boards[pairKey];
  if (!isPlainObject(board)) {
    evictOldestBoardIfNeeded(arcade, pairKey);
    board = {
      revision: 0,
      cells: createEmptyCells(),
      updatedAt: now,
      idempotency: {},
    };
    arcade.boards[pairKey] = board;
  }
  if (!Array.isArray(board.cells) || board.cells.length !== GRID_SIZE) {
    board.cells = createEmptyCells();
  }
  if (!Number.isSafeInteger(board.revision) || board.revision < 0) {
    board.revision = 0;
  }
  if (!isPlainObject(board.idempotency)) {
    board.idempotency = {};
  }
  return board;
}

function recordIdempotency(board, idemKey, fingerprint, response, now) {
  const keys = Object.keys(board.idempotency);
  while (keys.length >= MAX_IDEMPOTENCY_PER_BOARD) {
    let oldestKey = keys[0];
    let oldestAt = Infinity;
    for (const k of keys) {
      const at = typeof board.idempotency[k]?.at === "number" ? board.idempotency[k].at : 0;
      if (at < oldestAt) {
        oldestAt = at;
        oldestKey = k;
      }
    }
    delete board.idempotency[oldestKey];
    const idx = keys.indexOf(oldestKey);
    if (idx !== -1) keys.splice(idx, 1);
  }
  board.idempotency[idemKey] = {
    fingerprint,
    at: now,
    revision: response.revision,
    cells: response.cells.slice(),
  };
}

function validateAndAuthorizeTarget(ctx, rawTo) {
  const to = normalizeUsername(rawTo, "to");
  if (to === ctx.username) {
    throw new ArcadeError(400, "self_arcade_forbidden", "Cannot start an arcade match with yourself.");
  }
  if (!ctx.canShare(to)) {
    throw new ArcadeError(403, "share_forbidden", `Arcade match with "${to}" is not permitted.`);
  }
  return to;
}

function handleState(ctx, body) {
  assertAllowedKeys(body, new Set(["op", "to"]), "arcade state payload");
  const to = validateAndAuthorizeTarget(ctx, body.to);
  const pairKey = makePairKey(ctx.username, to);
  const target = selectTargetForPair(pairKey);

  const board = ctx.db.arcade?.boards?.[pairKey];
  if (!isPlainObject(board) || !Array.isArray(board.cells) || board.cells.length !== GRID_SIZE) {
    return formatBoardResponse(0, createEmptyCells(), target);
  }
  const revision = Number.isSafeInteger(board.revision) && board.revision >= 0 ? board.revision : 0;
  return formatBoardResponse(revision, board.cells, target);
}

function handleMutation(ctx, body, op) {
  const allowedKeys =
    op === "paint"
      ? new Set(["op", "to", "index", "color", "mutationId", "expectedRevision"])
      : new Set(["op", "to", "mutationId", "expectedRevision"]);
  assertAllowedKeys(body, allowedKeys, `arcade ${op} payload`);

  const to = validateAndAuthorizeTarget(ctx, body.to);
  const mutationId = validateMutationId(body.mutationId);
  const expectedRevision = validateExpectedRevision(body.expectedRevision);
  const index = op === "paint" ? validateIndex(body.index) : undefined;
  const color = op === "paint" ? validateColor(body.color) : undefined;

  const pairKey = makePairKey(ctx.username, to);
  const target = selectTargetForPair(pairKey);
  const arcade = ensureArcadeStore(ctx.db);
  const board = getOrCreateBoard(arcade, pairKey, ctx.now);

  const idemKey = `${ctx.username}:${mutationId}`;
  const fingerprint =
    op === "paint"
      ? JSON.stringify({ op, to, index, color, expectedRevision })
      : JSON.stringify({ op, to, expectedRevision });

  if (Object.hasOwn(board.idempotency, idemKey)) {
    const existing = board.idempotency[idemKey];
    if (existing.fingerprint !== fingerprint) {
      throw new ArcadeError(
        409,
        "idempotency_conflict",
        "mutationId was already used with a different payload."
      );
    }
    return formatBoardResponse(existing.revision, existing.cells, target);
  }

  if (expectedRevision !== board.revision) {
    throw new ArcadeError(
      409,
      "revision_conflict",
      `Arcade revision conflict: expected ${expectedRevision}, current ${board.revision}.`
    );
  }

  if (op === "paint") {
    board.cells[index] = color;
  } else {
    board.cells = createEmptyCells();
  }
  board.revision += 1;
  board.updatedAt = ctx.now;

  const response = formatBoardResponse(board.revision, board.cells, target);
  recordIdempotency(board, idemKey, fingerprint, response, ctx.now);
  return response;
}

/**
 * Remove any stored arcade match for a pair of users (e.g. on friendship revoke or block)
 * so an old board can never reappear if they later re-friend.
 * @param {Record<string, any>} db
 * @param {string} userA
 * @param {string} userB
 */
export function clearArcadePair(db, userA, userB) {
  if (!isPlainObject(db) || !isPlainObject(db.arcade) || !isPlainObject(db.arcade.boards)) {
    return;
  }
  if (typeof userA !== "string" || typeof userB !== "string") {
    return;
  }
  const a = userA.trim().toLowerCase();
  const b = userB.trim().toLowerCase();
  if (!USERNAME_RE.test(a) || !USERNAME_RE.test(b) || RESERVED_USERNAMES.has(a) || RESERVED_USERNAMES.has(b)) {
    return;
  }
  const pairKey = makePairKey(a, b);
  delete db.arcade.boards[pairKey];
}

/**
 * Apply an arcade operation (`state`, `paint`, or `reset`) to `ctx.db`.
 * @param {{ db: Record<string, any>, username: string, canShare: (other: string) => boolean, now: number }} ctx
 * @param {Record<string, any>} body
 */
export function applyArcade(ctx, body) {
  const validCtx = validateContext(ctx);
  if (!isPlainObject(body)) {
    throw new ArcadeError(400, "invalid_body", "body must be a plain object.");
  }

  switch (body.op) {
    case "state":
      return handleState(validCtx, body);
    case "paint":
      return handleMutation(validCtx, body, "paint");
    case "reset":
      return handleMutation(validCtx, body, "reset");
    default:
      throw new ArcadeError(400, "invalid_op", `Unsupported arcade op: ${String(body.op)}.`);
  }
}
