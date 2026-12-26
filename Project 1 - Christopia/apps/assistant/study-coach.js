// Adaptive study coach helper for Christopia Tutor.
// Pure JS (no DOM, no storage, no Drive/file access, no secret persistence).

import { askModel } from "./assistant-core.js";
import { TUTOR_TOPICS } from "./assistant-tutor.js";

export const MIN_DAILY_GOAL = 1;
export const MAX_DAILY_GOAL = 1000;
export const MAX_STAT_COUNT = 10000;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const ALLOWED_TOPICS = new Map();
for (const entry of TUTOR_TOPICS) {
  ALLOWED_TOPICS.set(entry.id.toLowerCase(), entry.label);
  ALLOWED_TOPICS.set(entry.label.toLowerCase(), entry.label);
}
ALLOWED_TOPICS.set("mixed", "All Topics (Algorithms & Math)");

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return false;
  }
  return true;
}

function resolveAllowedTopicLabel(topic) {
  // Labels themselves contain commas. Resolve each selected ID separately.
  if (Array.isArray(topic)) {
    const choices = TUTOR_TOPICS.filter(t => t.id !== "all" && topic.includes(t.id));
    if (!choices.length || choices.length !== topic.length) {
      throw new Error("Invalid study topic selection.");
    }
    return choices.map(t => t.label).join(", ");
  }
  if (typeof topic !== "string" || topic.trim().length === 0) {
    throw new Error("topic must be a non-empty allowlisted built-in tutor topic id or label.");
  }
  const canonical = ALLOWED_TOPICS.get(topic.trim().toLowerCase());
  if (!canonical) {
    throw new Error("topic must be an allowlisted built-in tutor topic id or label.");
  }
  return canonical;
}

function validateBoundedInt(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

function buildStudyCoachPrompt({ topicLabel, dailyGoal, solved, mistakes, hints }) {
  return [
    `Provide a concise, actionable adaptive study strategy for "${topicLabel}".`,
    `Session counts: dailyGoal=${dailyGoal}, solved=${solved}, mistakes=${mistakes}, hints=${hints}.`,
    "Base your advice strictly on the topic, daily goal, and counts above.",
    "Do not assign grades or scores, do not invent learner history, and do not reference files or raw attempts.",
  ].join("\n");
}

/**
 * Request an adaptive study strategy from the local Home AI service without excerpts or raw attempts.
 * @param {{
 *   topic: string,
 *   dailyGoal: number,
 *   solved: number,
 *   mistakes: number,
 *   hints: number,
 *   baseUrl: string,
 *   token: string,
 *   signal?: AbortSignal,
 *   fetchImpl?: typeof fetch
 * }} params
 * @returns {Promise<string>}
 */
export async function requestStudyCoach(params) {
  if (!isPlainObject(params)) {
    throw new TypeError("requestStudyCoach requires a plain options object.");
  }

  const {
    topic,
    dailyGoal,
    solved,
    mistakes,
    hints,
    baseUrl,
    token,
    signal,
    fetchImpl,
  } = params;

  const topicLabel = resolveAllowedTopicLabel(topic);
  const validDailyGoal = validateBoundedInt(dailyGoal, "dailyGoal", MIN_DAILY_GOAL, MAX_DAILY_GOAL);
  const validSolved = validateBoundedInt(solved, "solved", 0, MAX_STAT_COUNT);
  const validMistakes = validateBoundedInt(mistakes, "mistakes", 0, MAX_STAT_COUNT);
  const validHints = validateBoundedInt(hints, "hints", 0, MAX_STAT_COUNT);

  const question = buildStudyCoachPrompt({
    topicLabel,
    dailyGoal: validDailyGoal,
    solved: validSolved,
    mistakes: validMistakes,
    hints: validHints,
  });

  const result = await askModel({
    baseUrl,
    token,
    question,
    excerpts: [],
    signal,
    fetchImpl,
  });

  return result.answer;
}
