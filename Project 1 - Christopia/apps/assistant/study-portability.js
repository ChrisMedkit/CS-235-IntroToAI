// Safe JSON export/import portability for Christopia Study Plan progress.
// Pure module: imports ONLY guards.js and study-srs.js.

import { isPlainObject } from "../../shared/utilities/guards.js";
import { sanitizeReviewsMap } from "./study-srs.js";

export const STUDY_EXPORT_SCHEMA = "christopia.studyProgress";
export const STUDY_EXPORT_VERSION = 1;
export const MAX_STUDY_EXPORT_BYTES = 64 * 1024;
export const MAX_STUDY_IMPORT_DEPTH = 6;

const OUTCOMES = new Set(["hint", "mistake", "correct"]);
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function toNonNegInt(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function projectProblems(rawProblems) {
  const clean = {};
  if (!isPlainObject(rawProblems, { rejectForbiddenKeys: true })) return clean;
  for (const [id, rec] of Object.entries(rawProblems)) {
    if (!isPlainObject(rec, { rejectForbiddenKeys: true })) continue;
    clean[id] = {
      attempts: toNonNegInt(rec.attempts),
      mistakes: toNonNegInt(rec.mistakes),
      hints: toNonNegInt(rec.hints),
      solved: Boolean(rec.solved),
      lastPracticedDate:
        typeof rec.lastPracticedDate === "string" && DATE_KEY_RE.test(rec.lastPracticedDate)
          ? rec.lastPracticedDate
          : null,
      nextReviewDate:
        typeof rec.nextReviewDate === "string" && DATE_KEY_RE.test(rec.nextReviewDate)
          ? rec.nextReviewDate
          : null,
      intervalDays: toNonNegInt(rec.intervalDays),
    };
  }
  return clean;
}

function projectHistory(rawHistory) {
  if (!Array.isArray(rawHistory)) return [];
  const clean = [];
  for (const item of rawHistory) {
    if (!isPlainObject(item, { rejectForbiddenKeys: true })) continue;
    if (
      typeof item.id !== "string" ||
      !OUTCOMES.has(item.outcome) ||
      typeof item.date !== "string" ||
      !DATE_KEY_RE.test(item.date)
    ) {
      continue;
    }
    clean.push({
      id: item.id,
      date: item.date,
      outcome: item.outcome,
    });
  }
  return clean;
}

function validateJsonTree(node, depth = 0) {
  if (depth > MAX_STUDY_IMPORT_DEPTH) {
    throw new RangeError(
      `Study progress JSON exceeds maximum nesting depth (${MAX_STUDY_IMPORT_DEPTH}).`,
    );
  }
  if (node === null) return;
  const t = typeof node;
  if (t === "string" || t === "boolean") return;
  if (t === "number") {
    if (!Number.isFinite(node)) {
      throw new RangeError("Study progress JSON contains a non-finite number.");
    }
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      validateJsonTree(node[i], depth + 1);
    }
    return;
  }
  if (!isPlainObject(node, { rejectForbiddenKeys: true })) {
    throw new Error("Study progress JSON contains forbidden keys or unsupported object types.");
  }
  for (const key of Object.keys(node)) {
    validateJsonTree(node[key], depth + 1);
  }
}

export function exportStudyProgress(state, { todayKey } = {}) {
  const topics = Array.isArray(state?.topics)
    ? state.topics.filter((t) => typeof t === "string")
    : [];
  const rawGoal = Number.parseInt(String(state?.dailyGoal ?? ""), 10);
  const dailyGoal = Number.isFinite(rawGoal) && rawGoal > 0 ? rawGoal : 3;
  const problems = projectProblems(state?.problems);
  const rawReviews = isPlainObject(state?.reviews, { rejectForbiddenKeys: true })
    ? state.reviews
    : {};
  const reviews = sanitizeReviewsMap(rawReviews, Object.keys(rawReviews));
  const history = projectHistory(state?.history);

  return {
    schema: STUDY_EXPORT_SCHEMA,
    version: STUDY_EXPORT_VERSION,
    exportedAt: typeof todayKey === "string" && DATE_KEY_RE.test(todayKey) ? todayKey : "",
    topics,
    dailyGoal,
    problems,
    reviews,
    history,
  };
}

export function parseAndValidateStudyImport(rawText, { sanitizeState, todayKey } = {}) {
  if (typeof rawText !== "string" || rawText.trim().length === 0) {
    throw new Error("Study progress import must be a non-empty JSON string.");
  }
  if (typeof sanitizeState !== "function") {
    throw new TypeError("parseAndValidateStudyImport requires a sanitizeState function.");
  }

  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > MAX_STUDY_EXPORT_BYTES) {
    throw new RangeError(
      `Study progress JSON exceeds maximum size of ${MAX_STUDY_EXPORT_BYTES} bytes.`,
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new SyntaxError("Study progress file is not valid JSON.");
  }

  if (!isPlainObject(parsed, { rejectForbiddenKeys: true })) {
    throw new Error("Study progress JSON root must be a plain object without forbidden keys.");
  }
  validateJsonTree(parsed, 0);

  if (parsed.schema !== STUDY_EXPORT_SCHEMA) {
    throw new Error(`Unsupported study progress schema "${String(parsed.schema)}".`);
  }
  if (parsed.version !== STUDY_EXPORT_VERSION) {
    throw new Error(`Unsupported study progress version "${String(parsed.version)}".`);
  }

  const cleanState = sanitizeState(
    {
      topics: parsed.topics,
      dailyGoal: parsed.dailyGoal,
      problems: parsed.problems,
      reviews: parsed.reviews,
      history: parsed.history,
      remember: false,
    },
    { todayKey },
  );

  const stats = {
    topicsCount: Array.isArray(cleanState.topics) ? cleanState.topics.length : 0,
    problemsCount: isPlainObject(cleanState.problems) ? Object.keys(cleanState.problems).length : 0,
    reviewsCount: isPlainObject(cleanState.reviews) ? Object.keys(cleanState.reviews).length : 0,
    historyCount: Array.isArray(cleanState.history) ? cleanState.history.length : 0,
  };

  return { state: cleanState, stats };
}
