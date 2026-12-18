// Reusable helpers for validating, listing, reading, saving, and referencing
// shareable Christopia experiment records (matrix, note, math-lab, cs-lab).
// Pure JS (no DOM, no user computation, no tokens or records embedded in messages).

import {
  list as listDriveItems,
  get as getDriveItem,
  create as createDriveItem,
} from "./drive-store.js";
import { validateRecord, LIMITS } from "./records.js";
import { labs as mathLabs } from "./labs/math.js";
import { labs as csLabs } from "./labs/cs.js";

const SUPPORTED_SHARED_TYPES = new Set(["matrix", "note", "experiment"]);
const SUPPORTED_EXPERIMENT_APPS = Object.freeze({
  "math-lab": "math",
  "cs-lab": "cs",
});
const LAB_IDS_BY_CATEGORY = Object.freeze({
  math: new Set(mathLabs.map((lab) => lab.id)),
  cs: new Set(csLabs.map((lab) => lab.id)),
});
const LAB_STATE_KEYS = new Set(["category", "labId", "input", "seed", "index"]);
// Control characters other than tab, LF, CR.
const CONTROL_CHAR_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

const EXPERIMENT_MESSAGE_PREFIX = "Christopia experiment: ";
const SAFE_EXPERIMENT_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function validateLabExperimentState(appId, state) {
  const expectedCategory = SUPPORTED_EXPERIMENT_APPS[appId];
  if (!expectedCategory) {
    throw new Error(
      `Unsupported shared experiment appId "${String(appId)}"; expected "math-lab" or "cs-lab".`,
    );
  }

  for (const key of Object.getOwnPropertyNames(state)) {
    if (!LAB_STATE_KEYS.has(key)) {
      throw new Error(`Experiment state contains unexpected property "${key}".`);
    }
  }

  if (state.category !== expectedCategory) {
    throw new Error(
      `Experiment state category must be "${expectedCategory}" for "${appId}", got "${String(state.category)}".`,
    );
  }

  const knownLabs = LAB_IDS_BY_CATEGORY[expectedCategory];
  if (typeof state.labId !== "string" || !knownLabs.has(state.labId)) {
    throw new Error(`Unknown ${expectedCategory} labId "${String(state.labId)}".`);
  }

  if (typeof state.seed !== "number" || !Number.isSafeInteger(state.seed) || state.seed < 0) {
    throw new Error("Experiment state seed must be a non-negative safe integer.");
  }

  if (typeof state.index !== "number" || !Number.isSafeInteger(state.index) || state.index < 0) {
    throw new Error("Experiment state index must be a non-negative safe integer.");
  }

  if (typeof state.input !== "string") {
    throw new Error("Experiment state input must be a string.");
  }
  if (CONTROL_CHAR_RE.test(state.input)) {
    throw new Error("Experiment state input contains disallowed control characters.");
  }
  if (state.input.length > LIMITS.maxExperimentBytes) {
    throw new Error(
      `Experiment state input exceeds ${LIMITS.maxExperimentBytes} characters.`,
    );
  }
}

/**
 * Validate a shareable Christopia record (matrix, note, math-lab, or cs-lab experiment).
 * @template T
 * @param {T} record
 * @returns {T}
 */
export function validateSharedRecord(record) {
  validateRecord(record);
  if (!SUPPORTED_SHARED_TYPES.has(record.type)) {
    throw new Error(
      `Unsupported shared record type "${record.type}"; expected matrix, note, or experiment.`,
    );
  }
  if (record.type === "experiment") {
    validateLabExperimentState(record.data.appId, record.data.state);
  }
  return record;
}

/**
 * List eligible non-trashed Drive experiments as `{ id, name, revision }`.
 * @returns {Promise<Array<{id: string, name: string, revision: number}>>}
 */
export async function listDriveExperiments() {
  const items = await listDriveItems();
  const eligible = [];
  for (const item of items) {
    if (!item || item.trashed || !item.record) continue;
    try {
      validateSharedRecord(item.record);
    } catch {
      continue;
    }
    eligible.push({
      id: item.id,
      name: item.name,
      revision: item.revision,
    });
  }
  return eligible;
}

/**
 * Read a Drive item by ID and return its freshly validated shared record, or throw.
 * @param {string} id
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readDriveExperiment(id) {
  if (typeof id !== "string" || id.length === 0) {
    throw new Error("Drive experiment id must be a non-empty string.");
  }
  const item = await getDriveItem(id);
  if (!item) {
    throw new Error(`Drive experiment "${id}" was not found.`);
  }
  if (item.trashed) {
    throw new Error(`Drive experiment "${id}" is trashed.`);
  }
  if (!item.record) {
    throw new Error(`Drive item "${id}" does not contain a record.`);
  }
  return validateSharedRecord(item.record);
}

/**
 * Save a new Drive file copy without overwriting existing files, adding a numeric suffix on duplicate names.
 * @param {string} title
 * @param {Record<string, unknown>} record
 * @returns {Promise<import("./drive-store.js").DriveItem>}
 */
export async function saveDriveCopy(title, record) {
  const validated = validateSharedRecord(record);
  if (typeof title !== "string") {
    throw new Error("Experiment title must be a non-empty string.");
  }
  const baseTitle = title.trim();
  if (!baseTitle || baseTitle.includes("\0")) {
    throw new Error("Experiment title must be a non-empty valid string.");
  }

  const items = await listDriveItems();
  const activeRootNames = new Set(
    items
      .filter(
        (item) =>
          item && !item.trashed && item.parentId === null && typeof item.name === "string",
      )
      .map((item) => item.name.trim().toLowerCase()),
  );

  let suffix = 1;
  let candidate = baseTitle;
  while (activeRootNames.has(candidate.trim().toLowerCase())) {
    suffix += 1;
    candidate = `${baseTitle} (${suffix})`;
  }

  for (let attempt = 0; attempt < 1000; attempt += 1) {
    try {
      return await createDriveItem({
        name: candidate,
        parentId: null,
        record: validated,
      });
    } catch (err) {
      if (err && typeof err === "object" && err.code === "DUPLICATE_NAME") {
        suffix += 1;
        candidate = `${baseTitle} (${suffix})`;
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Unable to allocate a unique Drive name for "${baseTitle}".`);
}

/**
 * Format a safe experiment reference message without embedding tokens or record payloads.
 * @param {string} id
 * @returns {string}
 */
export function experimentMessage(id) {
  if (typeof id !== "string" || !SAFE_EXPERIMENT_ID_RE.test(id)) {
    throw new Error("Experiment id must be 1 to 128 characters matching [A-Za-z0-9_-].");
  }
  return `${EXPERIMENT_MESSAGE_PREFIX}${id}`;
}

/**
 * Parse a safe experiment reference message and return its bounded ID, or null if invalid.
 * @param {unknown} text
 * @returns {string | null}
 */
export function parseExperimentMessage(text) {
  if (typeof text !== "string" || !text.startsWith(EXPERIMENT_MESSAGE_PREFIX)) {
    return null;
  }
  const id = text.slice(EXPERIMENT_MESSAGE_PREFIX.length);
  return SAFE_EXPERIMENT_ID_RE.test(id) ? id : null;
}
