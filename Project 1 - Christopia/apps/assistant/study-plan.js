// Adaptive 7-day Study Plan engine & UI for Christopia Assistant.
// Offline-first, spaced review prioritizing mistakes/hinted solves,
// opt-in sanitized localStorage persistence, and optional guarded Local Home AI coaching.

import { cleanHistory, renderHistory, HISTORY_LIMIT } from "./study-history.js";
import { listTutorTopics, getProblemsForTopic } from "./assistant-tutor.js";
import {
  SRS_RATINGS,
  createDefaultCard,
  sanitizeReviewsMap,
  scheduleReview,
  previewIntervals,
  getDueQueue,
} from "./study-srs.js";
import {
  computeTopicStats,
  recommendNextAdaptiveProblem,
  getHintLadderInfo,
  getProblemDifficulty,
  DIFFICULTY_LABELS,
} from "./study-adaptive.js";
import { getContextualToolsForTopic, getContextualToolForQuery } from "./study-tools.js";
import {
  MAX_STUDY_EXPORT_BYTES,
  exportStudyProgress,
  parseAndValidateStudyImport,
} from "./study-portability.js";

export const STUDY_PLAN_STORAGE_KEY = "christopia.studyPlan.v1";
export const DEFAULT_DAILY_GOAL = 3;
export const MIN_DAILY_GOAL = 1;
export const MAX_DAILY_GOAL = 20;

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getLocalDateKey(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysToDateKey(dateKey, days) {
  if (!DATE_KEY_RE.test(String(dateKey || ""))) return getLocalDateKey();
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d + Number(days || 0));
  return getLocalDateKey(dt);
}

function clampGoal(raw) {
  const n = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n)) return DEFAULT_DAILY_GOAL;
  return Math.max(MIN_DAILY_GOAL, Math.min(MAX_DAILY_GOAL, n));
}

function toNonNegInt(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function getSelectableTopics() {
  return listTutorTopics().filter((t) => t.id !== "all");
}

function getProblemBank() {
  return getProblemsForTopic("all");
}

export function createDefaultStudyPlanState({
  validTopicIds = getSelectableTopics().map((t) => t.id),
  todayKey = getLocalDateKey(),
} = {}) {
  return {
    version: 1,
    remember: false,
    topics: [...validTopicIds],
    dailyGoal: DEFAULT_DAILY_GOAL,
    todayDate: todayKey,
    solvedTodayIds: [],
    problems: {},
    reviews: {},
    history: [],
  };
}

/**
 * Sanitize persisted or untrusted study plan data.
 * Only allows known topic IDs, known problem IDs, aggregate counts, dates, and settings.
 * Never retains attempt text, tokens, URLs, or arbitrary keys.
 */
export function sanitizeStudyPlanState(
  raw,
  validTopicIds = getSelectableTopics().map((t) => t.id),
  validProblemIds = getProblemBank().map((p) => p.id),
  todayKey = getLocalDateKey(),
) {
  const defaults = createDefaultStudyPlanState({ validTopicIds, todayKey });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return defaults;
  }

  const topicSet = new Set(validTopicIds);
  const problemSet = new Set(validProblemIds);

  const rawTopics = Array.isArray(raw.topics) ? raw.topics : raw.settings?.topics;
  const cleanTopics = Array.isArray(rawTopics)
    ? Array.from(new Set(rawTopics.filter((id) => typeof id === "string" && topicSet.has(id))))
    : [];

  const rawGoal = raw.dailyGoal ?? raw.settings?.dailyGoal;
  const dailyGoal = clampGoal(rawGoal);

  const savedToday = typeof raw.todayDate === "string" && DATE_KEY_RE.test(raw.todayDate)
    ? raw.todayDate
    : todayKey;
  const isSameDay = savedToday === todayKey;

  const solvedTodayIds = isSameDay && Array.isArray(raw.solvedTodayIds)
    ? Array.from(
        new Set(raw.solvedTodayIds.filter((id) => typeof id === "string" && problemSet.has(id))),
      )
    : [];

  const problems = {};
  if (raw.problems && typeof raw.problems === "object" && !Array.isArray(raw.problems)) {
    for (const [id, rec] of Object.entries(raw.problems)) {
      if (!problemSet.has(id) || !rec || typeof rec !== "object" || Array.isArray(rec)) continue;
      problems[id] = {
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
  }

  const reviews = sanitizeReviewsMap(raw.reviews, problemSet);

  return {
    version: 1,
    history: cleanHistory(raw.history, problemSet),
    remember: raw.remember === true,
    topics: cleanTopics.length > 0 ? cleanTopics : defaults.topics,
    dailyGoal,
    todayDate: todayKey,
    solvedTodayIds,
    problems,
    reviews,
  };
}

function resolveStorage(explicitStorage) {
  if (explicitStorage !== undefined) return explicitStorage;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadStudyPlanState({
  storage,
  todayKey = getLocalDateKey(),
  validTopicIds = getSelectableTopics().map((t) => t.id),
  validProblemIds = getProblemBank().map((p) => p.id),
} = {}) {
  const store = resolveStorage(storage);
  if (!store) {
    return createDefaultStudyPlanState({ validTopicIds, todayKey });
  }
  try {
    const rawText = store.getItem(STUDY_PLAN_STORAGE_KEY);
    if (!rawText) {
      return createDefaultStudyPlanState({ validTopicIds, todayKey });
    }
    const parsed = JSON.parse(rawText);
    if (!parsed || parsed.remember !== true) {
      return createDefaultStudyPlanState({ validTopicIds, todayKey });
    }
    return sanitizeStudyPlanState(parsed, validTopicIds, validProblemIds, todayKey);
  } catch {
    return createDefaultStudyPlanState({ validTopicIds, todayKey });
  }
}

export function saveStudyPlanState(state, { storage, todayKey = getLocalDateKey() } = {}) {
  if (!state || state.remember !== true) return false;
  const store = resolveStorage(storage);
  if (!store) return false;

  const clean = sanitizeStudyPlanState(state, undefined, undefined, todayKey);
  const payload = {
    version: 1,
    remember: true,
    settings: {
      topics: clean.topics,
      dailyGoal: clean.dailyGoal,
    },
    todayDate: clean.todayDate,
    solvedTodayIds: clean.solvedTodayIds,
    problems: clean.problems,
    reviews: clean.reviews,
    history: clean.history,
  };

  try {
    store.setItem(STUDY_PLAN_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearStudyPlanState({ storage } = {}) {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.removeItem(STUDY_PLAN_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function classifyProblem(problem, rec, todayKey) {
  const r = rec || {
    attempts: 0,
    mistakes: 0,
    hints: 0,
    solved: false,
    lastPracticedDate: null,
    nextReviewDate: null,
    intervalDays: 0,
  };

  const hasMistakes = r.mistakes > 0;
  const hasHints = r.hints > 0;
  const isDueToday = Boolean(r.nextReviewDate && r.nextReviewDate <= todayKey);

  // Unsolved with mistakes -> highest priority for Today.
  if (!r.solved && hasMistakes) {
    return {
      priority: "review-mistake",
      score: 1000 + r.mistakes * 25 + r.hints * 5,
      dueDayOffset: 0,
      reason: `Needs retry (${r.mistakes} mistake${r.mistakes === 1 ? "" : "s"})`,
    };
  }

  // Due for spaced review today (mistake or hinted solve).
  if (isDueToday && (hasMistakes || hasHints)) {
    return {
      priority: hasMistakes ? "review-mistake" : "review-hint",
      score: 850 + r.mistakes * 20 + r.hints * 10,
      dueDayOffset: 0,
      reason: hasMistakes
        ? `Spaced review (${r.mistakes} prior mistake${r.mistakes === 1 ? "" : "s"})`
        : `Spaced review (${r.hints} hint${r.hints === 1 ? "" : "s"} used)`,
    };
  }

  // Scheduled for future spaced review within the 7-day window.
  if (r.nextReviewDate && r.nextReviewDate > todayKey) {
    for (let offset = 1; offset < 7; offset += 1) {
      if (addDaysToDateKey(todayKey, offset) === r.nextReviewDate) {
        return {
          priority: hasMistakes ? "review-mistake" : hasHints ? "review-hint" : "due-review",
          score: 700 + r.mistakes * 15 + r.hints * 8,
          dueDayOffset: offset,
          reason: hasMistakes
            ? "Spaced review (mistakes)"
            : hasHints
              ? "Spaced review (hinted)"
              : "Spaced review",
        };
      }
    }
  }

  // Unsolved / unseen problem.
  if (!r.solved) {
    return {
      priority: "new",
      score: 500 + (hasHints ? 40 : 0),
      dueDayOffset: 0,
      reason: hasHints ? "Continue (hint viewed)" : "New practice",
    };
  }

  // Cleanly solved -> reinforcement later in the week if needed.
  return {
    priority: "reinforce",
    score: 100,
    dueDayOffset: 3,
    reason: "Reinforcement",
  };
}

/**
 * Build an actionable 7-day study plan prioritizing mistakes and hinted solves via spaced review.
 */
export function buildSevenDayPlan({
  topics,
  dailyGoal = DEFAULT_DAILY_GOAL,
  problemsById = {},
  problemBank = getProblemBank(),
  todayKey = getLocalDateKey(),
  solvedTodayIds = [],
} = {}) {
  const goal = clampGoal(dailyGoal);
  const topicSet = new Set(Array.isArray(topics) && topics.length > 0 ? topics : []);
  const candidates = problemBank.filter((p) => topicSet.has(p.topic));
  const solvedTodaySet = new Set(solvedTodayIds);

  const days = Array.from({ length: 7 }, (_, dayIndex) => ({
    dayIndex,
    date: addDaysToDateKey(todayKey, dayIndex),
    label: dayIndex === 0 ? "Day 1 (Today)" : `Day ${dayIndex + 1}`,
    items: [],
    goal,
  }));

  if (candidates.length === 0) {
    return days;
  }

  const classified = candidates.map((p, bankIndex) => {
    const meta = classifyProblem(p, problemsById[p.id], todayKey);
    return {
      problemId: p.id,
      topic: p.topic,
      title: p.title,
      bankIndex,
      ...meta,
    };
  });

  // Sort by highest score first, preserving deterministic bank order on ties.
  classified.sort((a, b) => b.score - a.score || a.bankIndex - b.bankIndex);

  const assigned = new Set();

  // Pass 1: place items with explicit future spaced-review dates (dueDayOffset 1..6).
  for (const item of classified) {
    if (item.dueDayOffset > 0 && item.dueDayOffset < 7) {
      const day = days[item.dueDayOffset];
      if (day.items.length < goal) {
        day.items.push(item);
        assigned.add(item.problemId);
      }
    }
  }

  // Pass 2: fill Days 0..6 up to dailyGoal with remaining prioritized items.
  for (const day of days) {
    for (const item of classified) {
      if (day.items.length >= goal) break;
      if (assigned.has(item.problemId)) continue;
      if (item.dueDayOffset > day.dayIndex && item.priority === "reinforce") continue;
      day.items.push(item);
      assigned.add(item.problemId);
    }
  }

  // Pass 3: if fewer unique problems than 7 * goal, schedule spaced reinforcement in remaining slots.
  let rrIdx = 0;
  for (const day of days) {
    const usedToday = new Set(day.items.map((it) => it.problemId));
    let attempts = 0;
    while (day.items.length < goal && attempts < classified.length * 2) {
      const candidate = classified[rrIdx % classified.length];
      rrIdx += 1;
      attempts += 1;
      if (usedToday.has(candidate.problemId)) continue;
      day.items.push({
        ...candidate,
        reason: day.dayIndex === 0 ? candidate.reason : "Spaced reinforcement",
      });
      usedToday.add(candidate.problemId);
    }
  }

  // Annotate Today items with whether they were solved today.
  days[0].items = days[0].items.map((item) => ({
    ...item,
    solvedToday: solvedTodaySet.has(item.problemId),
  }));

  return days;
}

export function getNextRecommendedProblem({
  plan,
  solvedTodayIds = [],
  problemBank = getProblemBank(),
  selectedTopics = [],
} = {}) {
  const solvedTodaySet = new Set(solvedTodayIds);
  const dayOne = Array.isArray(plan) && plan.length > 0 ? plan[0] : null;

  if (dayOne && Array.isArray(dayOne.items) && dayOne.items.length > 0) {
    const nextUnsolved = dayOne.items.find((item) => !solvedTodaySet.has(item.problemId));
    if (nextUnsolved) return nextUnsolved;
    return dayOne.items[0];
  }

  const topicSet = new Set(selectedTopics);
  const fallback = problemBank.find((p) => topicSet.has(p.topic));
  return fallback ? { problemId: fallback.id, topic: fallback.topic, title: fallback.title } : null;
}

export function getHumanReadableTopicLabel(selectedTopics, allTopics = getSelectableTopics()) {
  const valid = allTopics.filter((t) => selectedTopics.includes(t.id));
  if (valid.length === 0) return "No topics selected";
  if (valid.length < allTopics.length) return valid.map(t => t.label).join(", ");
  return "All Topics (Algorithms & Math)";
}

export function computeAggregateCounts({
  selectedTopics,
  problemBank = getProblemBank(),
  problemsById = {},
  solvedTodayIds = [],
} = {}) {
  const topicSet = new Set(selectedTopics);
  const selectedIds = new Set(problemBank.filter((p) => topicSet.has(p.topic)).map((p) => p.id));

  let mistakes = 0;
  let hints = 0;
  for (const id of selectedIds) {
    const rec = problemsById[id];
    if (!rec) continue;
    mistakes += toNonNegInt(rec.mistakes);
    hints += toNonNegInt(rec.hints);
  }

  const solved = solvedTodayIds.filter((id) => selectedIds.has(id)).length;
  return { solved, mistakes, hints };
}

/**
 * Mount the Adaptive Study Plan UI into #study-plan.
 */
export function initStudyPlan({
  root = typeof document !== "undefined" ? document.getElementById("study-plan") : null,
  progressEl = typeof document !== "undefined" ? document.getElementById("study-progress") : null,
  tutorSession,
  onNavigateToProblem,
  getHomeAIConfig,
  loadStudyCoach = () => import("./study-coach.js"),
  fetchImpl = typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null,
  storage,
  now = () => new Date(),
} = {}) {
  if (!root) return null;

  const allTopics = getSelectableTopics();
  const validTopicIds = allTopics.map((t) => t.id);
  const problemBank = getProblemBank();
  const validProblemIds = problemBank.map((p) => p.id);
  const problemsByIdMeta = new Map(problemBank.map((p) => [p.id, p]));

  const currentToday = () => getLocalDateKey(now());
  let state = loadStudyPlanState({
    storage,
    todayKey: currentToday(),
    validTopicIds,
    validProblemIds,
  });

  // In-flight AI coaching cancellation & stale-result protection.
  let coachGen = 0;
  let coachAc = null;
  let coachBusy = false;
  let coachResultText = "";
  let coachErrorText = "";
  let statusMessage = "";
  let portabilityMessage = "";
  let srsPromptProblemId = null;
  let destroyed = false;

  const mountTarget = root.querySelector("#study-plan-root") || root;
  mountTarget.replaceChildren();

  // Build accessible Win98 controls.
  const controls = document.createElement("div");
  controls.className = "study-plan-controls";

  // Goal field
  const goalWrap = document.createElement("div");
  goalWrap.className = "field-row-stacked study-goal-field";
  const goalLabel = document.createElement("label");
  goalLabel.setAttribute("for", "study-goal");
  goalLabel.textContent = "Daily Goal (questions)";
  const goalInput = document.createElement("input");
  goalInput.id = "study-goal";
  goalInput.type = "number";
  goalInput.min = String(MIN_DAILY_GOAL);
  goalInput.max = String(MAX_DAILY_GOAL);
  goalInput.step = "1";
  goalInput.value = String(state.dailyGoal);
  goalWrap.append(goalLabel, goalInput);

  // Action buttons
  const actionRow = document.createElement("div");
  actionRow.className = "button-row study-plan-actions";
  const startBtn = document.createElement("button");
  startBtn.id = "study-start";
  startBtn.type = "button";
  startBtn.textContent = "Start Next Recommended";

  const aiBtn = document.createElement("button");
  aiBtn.id = "study-plan-ai";
  aiBtn.type = "button";
  aiBtn.textContent = "Coach with Local AI";

  const resetBtn = document.createElement("button");
  resetBtn.id = "study-reset";
  resetBtn.type = "button";
  resetBtn.textContent = "Reset / Forget";

  actionRow.append(startBtn, aiBtn, resetBtn);
  controls.append(goalWrap, actionRow);

  // Due Review & Adaptive Next strip
  const dueQueueEl = document.createElement("div");
  dueQueueEl.id = "study-due-queue";
  dueQueueEl.className = "study-due-queue";
  const dueSummaryEl = document.createElement("span");
  dueSummaryEl.className = "study-due-summary meta";
  const dueListEl = document.createElement("div");
  dueListEl.className = "study-due-list";
  dueQueueEl.append(dueSummaryEl, dueListEl);

  const adaptiveRow = document.createElement("div");
  adaptiveRow.className = "study-adaptive-row";
  const adaptiveNextBtn = document.createElement("button");
  adaptiveNextBtn.id = "study-adaptive-next";
  adaptiveNextBtn.type = "button";
  adaptiveNextBtn.textContent = "Adaptive Next";
  const adaptiveReasonEl = document.createElement("span");
  adaptiveReasonEl.id = "study-adaptive-reason";
  adaptiveReasonEl.className = "study-adaptive-reason meta";
  adaptiveRow.append(adaptiveNextBtn, adaptiveReasonEl);

  // Spaced-Repetition Rating Bar (hidden until promptReviewRating)
  const srsBar = document.createElement("div");
  srsBar.id = "study-srs-bar";
  srsBar.className = "study-srs-bar";
  srsBar.hidden = true;
  srsBar.setAttribute("role", "group");
  srsBar.setAttribute("aria-label", "Rate recall for spaced repetition");
  const srsPromptEl = document.createElement("span");
  srsPromptEl.id = "study-srs-prompt";
  srsPromptEl.className = "study-srs-prompt";
  const srsButtonsWrap = document.createElement("div");
  srsButtonsWrap.className = "study-srs-buttons";
  const srsButtons = new Map();
  const srsLabels = {
    again: "Again",
    hard: "Hard",
    good: "Good",
    easy: "Easy",
  };
  for (const rating of SRS_RATINGS) {
    const btn = document.createElement("button");
    btn.id = `study-srs-${rating}`;
    btn.type = "button";
    btn.className = "study-srs-btn";
    btn.setAttribute("data-srs-rating", rating);
    btn.textContent = srsLabels[rating];
    srsButtonsWrap.append(btn);
    srsButtons.set(rating, btn);
  }
  srsBar.append(srsPromptEl, srsButtonsWrap);

  // Topic checkboxes fieldset
  const topicsFieldset = document.createElement("fieldset");
  topicsFieldset.className = "study-topics-fieldset";
  const topicsLegend = document.createElement("legend");
  topicsLegend.textContent = "Topics from Tutor Bank";
  topicsFieldset.append(topicsLegend);

  const topicsGrid = document.createElement("div");
  topicsGrid.className = "study-topics-grid";
  const topicCheckboxes = new Map();
  for (const topic of allTopics) {
    const label = document.createElement("label");
    label.className = "study-topic-item";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = topic.id;
    cb.checked = state.topics.includes(topic.id);
    const span = document.createElement("span");
    span.textContent = topic.label;
    label.append(cb, span);
    topicsGrid.append(label);
    topicCheckboxes.set(topic.id, cb);
  }
  topicsFieldset.append(topicsGrid);

  // Remember opt-in row
  const rememberRow = document.createElement("div");
  rememberRow.className = "field-row study-remember-row";
  const rememberCb = document.createElement("input");
  rememberCb.id = "study-remember";
  rememberCb.type = "checkbox";
  rememberCb.checked = state.remember;
  const rememberLabel = document.createElement("label");
  rememberLabel.setAttribute("for", "study-remember");
  rememberLabel.textContent =
    "Remember study plan locally (opt-in: problem IDs, outcomes, counts, dates & settings; never attempt text or tokens)";
  rememberRow.append(rememberCb, rememberLabel);

  // Progress bar
  const progressBarWrap = document.createElement("div");
  progressBarWrap.className = "study-progress-bar";
  progressBarWrap.setAttribute("role", "progressbar");
  progressBarWrap.setAttribute("aria-valuemin", "0");
  progressBarWrap.setAttribute("aria-valuemax", String(state.dailyGoal));
  progressBarWrap.setAttribute("aria-valuenow", "0");
  const progressFill = document.createElement("div");
  progressFill.className = "study-progress-fill";
  progressBarWrap.append(progressFill);

  // Status / error line
  const statusEl = document.createElement("p");
  statusEl.className = "study-plan-status meta";
  statusEl.setAttribute("aria-live", "polite");
  statusEl.hidden = true;

  // 7-day plan list
  const planList = document.createElement("ol");
  planList.className = "study-days-list";
  planList.setAttribute("aria-label", "7-day adaptive study plan");

  // AI coaching preview & output
  const coachBox = document.createElement("div");
  coachBox.className = "study-coach-box";
  const coachPreviewEl = document.createElement("p");
  coachPreviewEl.id = "study-coach-preview";
  coachPreviewEl.className = "study-coach-preview meta";

  const coachErrorEl = document.createElement("p");
  coachErrorEl.id = "study-coach-error";
  coachErrorEl.className = "error";
  coachErrorEl.setAttribute("role", "alert");
  coachErrorEl.hidden = true;

  const coachOutputEl = document.createElement("div");
  coachOutputEl.id = "study-coach-output";
  coachOutputEl.className = "study-coach-output";
  coachOutputEl.setAttribute("aria-live", "polite");
  coachOutputEl.hidden = true;

  coachBox.append(coachPreviewEl, coachErrorEl, coachOutputEl);

  // Progress portability row (Export / Import JSON)
  const portabilityRow = document.createElement("div");
  portabilityRow.className = "study-portability-row";
  const exportBtn = document.createElement("button");
  exportBtn.id = "study-export-btn";
  exportBtn.type = "button";
  exportBtn.textContent = "Export JSON";

  const importBtn = document.createElement("button");
  importBtn.id = "study-import-btn";
  importBtn.type = "button";
  importBtn.textContent = "Import JSON";

  const importFileInput = document.createElement("input");
  importFileInput.id = "study-import-file";
  importFileInput.type = "file";
  importFileInput.accept = "application/json,.json";
  importFileInput.hidden = true;

  const portabilityStatusEl = document.createElement("p");
  portabilityStatusEl.id = "study-portability-status";
  portabilityStatusEl.className = "study-portability-status meta";
  portabilityStatusEl.setAttribute("aria-live", "polite");
  portabilityStatusEl.hidden = true;

  portabilityRow.append(exportBtn, importBtn, importFileInput, portabilityStatusEl);

  const historyPanel = document.createElement("details");
  historyPanel.id = "study-history";
  const summary = document.createElement("summary");
  summary.textContent = "Progress and review history";
  const historyBody = document.createElement("div");
  historyPanel.append(summary, historyBody);
  mountTarget.append(
    controls,
    progressBarWrap,
    dueQueueEl,
    adaptiveRow,
    srsBar,
    topicsFieldset,
    rememberRow,
    portabilityRow,
    statusEl,
    historyPanel,
    planList,
    coachBox,
  );

  function limitGoalToAvailableProblems() {
    const available = problemBank.filter(p => state.topics.includes(p.topic)).length;
    goalInput.disabled = !available;
    if (!available) return;
    const max = Math.min(MAX_DAILY_GOAL, available);
    goalInput.max = String(max);
    state.dailyGoal = Math.min(state.dailyGoal, max);
  }

  function persistIfRemembered() {
    limitGoalToAvailableProblems();
    if (!state.remember) return true;
    const ok = saveStudyPlanState(state, { storage, todayKey: currentToday() });
    if (!ok) {
      statusMessage = "Local storage is unavailable; keeping study plan in memory only.";
    }
    return ok;
  }

  function rolloverDayIfNeeded() {
    const todayKey = currentToday();
    if (state.todayDate !== todayKey) {
      state = {
        ...state,
        todayDate: todayKey,
        solvedTodayIds: [],
      };
    }
  }

  function render() {
    limitGoalToAvailableProblems();
    rolloverDayIfNeeded();
    const plan = buildSevenDayPlan({
      topics: state.topics,
      dailyGoal: state.dailyGoal,
      problemsById: state.problems,
      problemBank,
      todayKey: state.todayDate,
      solvedTodayIds: state.solvedTodayIds,
    });

    const counts = computeAggregateCounts({
      selectedTopics: state.topics,
      problemBank,
      problemsById: state.problems,
      solvedTodayIds: state.solvedTodayIds,
    });

    if (historyPanel.open) {
      renderHistory(historyBody, state, problemBank, allTopics, p =>
        practiceProblem({ problemId: p.id, topic: p.topic }));
    } else {
      historyBody.replaceChildren();
    }
    const pct = Math.min(100, Math.round((counts.solved / state.dailyGoal) * 100));
    if (progressEl) {
      progressEl.textContent = `Today: ${counts.solved}/${state.dailyGoal} · ${pct}%`;
    }
    progressBarWrap.setAttribute("aria-valuemax", String(state.dailyGoal));
    progressBarWrap.setAttribute("aria-valuenow", String(Math.min(counts.solved, state.dailyGoal)));
    progressFill.style.width = `${pct}%`;

    goalInput.value = String(state.dailyGoal);
    rememberCb.checked = state.remember;
    for (const [tid, cb] of topicCheckboxes.entries()) {
      cb.checked = state.topics.includes(tid);
    }

    startBtn.disabled = state.topics.length === 0;
    aiBtn.disabled = coachBusy || state.topics.length === 0;
    aiBtn.textContent = coachBusy ? "Coaching..." : "Coach with Local AI";

    // Due queue & adaptive recommendation strip
    dueListEl.replaceChildren();
    if (state.topics.length === 0) {
      dueSummaryEl.textContent = "Select at least one topic to see due reviews.";
      adaptiveNextBtn.disabled = true;
      adaptiveReasonEl.textContent = "Select at least one topic for adaptive practice.";
    } else {
      const dueItems = getDueQueue(
        state.reviews,
        state.problems,
        problemBank,
        state.topics,
        state.todayDate,
      );
      dueSummaryEl.textContent =
        dueItems.length > 0
          ? `Due for spaced review: ${dueItems.length}`
          : "No spaced-repetition cards due today.";
      for (const item of dueItems.slice(0, 6)) {
        const dueBtn = document.createElement("button");
        dueBtn.type = "button";
        dueBtn.className = "study-due-btn";
        dueBtn.textContent = `${item.problem.title} (${item.reason})`;
        dueBtn.addEventListener("click", () => {
          practiceProblem({ problemId: item.problem.id, topic: item.problem.topic });
        });
        dueListEl.append(dueBtn);
      }
      const adaptiveRec = getAdaptiveRecommendation();
      adaptiveNextBtn.disabled = !adaptiveRec;
      adaptiveReasonEl.textContent = adaptiveRec
        ? `Next: ${adaptiveRec.problem.title} [${adaptiveRec.difficultyLabel}] - ${adaptiveRec.reason}`
        : "No adaptive recommendation available.";
    }

    // Spaced-repetition rating bar
    if (srsPromptProblemId && problemsByIdMeta.has(srsPromptProblemId)) {
      const targetProblem = problemsByIdMeta.get(srsPromptProblemId);
      const intervals = previewIntervals(
        state.reviews[srsPromptProblemId] || createDefaultCard(),
        state.todayDate,
      );
      srsPromptEl.textContent = `Rate recall for "${targetProblem.title}":`;
      for (const rating of SRS_RATINGS) {
        const btn = srsButtons.get(rating);
        if (btn) {
          const days = intervals[rating];
          btn.textContent = `${srsLabels[rating]} (${days}d)`;
        }
      }
      srsBar.hidden = false;
    } else {
      srsBar.hidden = true;
    }

    if (portabilityMessage) {
      portabilityStatusEl.textContent = portabilityMessage;
      portabilityStatusEl.hidden = false;
    } else {
      portabilityStatusEl.textContent = "";
      portabilityStatusEl.hidden = true;
    }

    if (statusMessage) {
      statusEl.textContent = statusMessage;
      statusEl.hidden = false;
    } else {
      statusEl.textContent = "";
      statusEl.hidden = true;
    }

    // Render 7-day plan
    planList.replaceChildren();
    if (state.topics.length === 0) {
      const li = document.createElement("li");
      li.className = "study-day-empty";
      li.textContent = "Select at least one topic to generate your 7-day plan.";
      planList.append(li);
    } else {
      for (const day of plan) {
        const li = document.createElement("li");
        li.className = "study-day-card";

        const head = document.createElement("div");
        head.className = "study-day-head";
        const title = document.createElement("strong");
        title.textContent = `${day.label} (${day.date})`;
        const meta = document.createElement("span");
        meta.className = "meta";
        const doneCount = day.dayIndex === 0 ? counts.solved : 0;
        meta.textContent =
          day.dayIndex === 0 ? `${doneCount}/${day.goal} solved` : `${day.items.length} planned`;
        head.append(title, meta);

        const itemsUl = document.createElement("ul");
        itemsUl.className = "study-day-items";
        for (const item of day.items) {
          const itemLi = document.createElement("li");
          itemLi.className = `study-day-item${item.solvedToday ? " is-done" : ""}`;
          const nameSpan = document.createElement("span");
          nameSpan.textContent = `${item.solvedToday ? "[Done] " : ""}${item.title}`;
          const reasonSpan = document.createElement("span");
          reasonSpan.className = "study-item-reason";
          reasonSpan.textContent = item.reason;
          itemLi.append(nameSpan, reasonSpan);
          itemsUl.append(itemLi);
        }

        li.append(head, itemsUl);
        planList.append(li);
      }
    }

    // Preview exact aggregate counts sent to Local AI coaching (no Drive, no attempt text)
    const topicLabel = getHumanReadableTopicLabel(state.topics, allTopics);
    coachPreviewEl.textContent =
      `AI Coach sends only counts (no Drive, no attempt text): Topic: ${topicLabel} · Goal: ${state.dailyGoal} · Solved: ${counts.solved} · Mistakes: ${counts.mistakes} · Hints: ${counts.hints}`;

    if (coachErrorText) {
      coachErrorEl.textContent = coachErrorText;
      coachErrorEl.hidden = false;
    } else {
      coachErrorEl.textContent = "";
      coachErrorEl.hidden = true;
    }

    if (coachResultText) {
      coachOutputEl.textContent = coachResultText;
      coachOutputEl.hidden = false;
    } else {
      coachOutputEl.textContent = "";
      coachOutputEl.hidden = true;
    }
  }

  function ensureProblemRecord(problemId) {
    if (!state.problems[problemId]) {
      state.problems[problemId] = {
        attempts: 0,
        mistakes: 0,
        hints: 0,
        solved: false,
        lastPracticedDate: null,
        nextReviewDate: null,
        intervalDays: 0,
      };
    }
    return state.problems[problemId];
  }

  function logPractice(id, outcome) {
    state.history.push({id, outcome, date: state.todayDate});
    if (state.history.length > HISTORY_LIMIT) state.history.shift();
  }

  function recordHint(problemId) {
    if (destroyed || !problemsByIdMeta.has(problemId)) return;
    rolloverDayIfNeeded();
    const rec = ensureProblemRecord(problemId);
    logPractice(problemId, "hint");
    rec.hints += 1;
    rec.lastPracticedDate = state.todayDate;
    persistIfRemembered();
    render();
  }

  function promptReviewRating(problemId) {
    if (destroyed || !problemsByIdMeta.has(problemId)) {
      srsPromptProblemId = null;
      if (!destroyed) render();
      return false;
    }
    rolloverDayIfNeeded();
    srsPromptProblemId = problemId;
    render();
    return true;
  }

  function rateProblemReview(problemId, rating) {
    if (destroyed || !problemsByIdMeta.has(problemId)) return null;
    rolloverDayIfNeeded();
    const prevCard = state.reviews[problemId] || createDefaultCard();
    const nextCard = scheduleReview(prevCard, rating, state.todayDate);
    state = {
      ...state,
      reviews: {
        ...state.reviews,
        [problemId]: nextCard,
      },
    };
    const rec = ensureProblemRecord(problemId);
    rec.intervalDays = nextCard.intervalDays;
    rec.nextReviewDate = nextCard.nextReviewDate;
    srsPromptProblemId = null;
    const meta = problemsByIdMeta.get(problemId);
    statusMessage = `Scheduled "${meta.title}" review in ${nextCard.intervalDays} day${
      nextCard.intervalDays === 1 ? "" : "s"
    } (${rating}).`;
    persistIfRemembered();
    render();
    return nextCard;
  }

  function getAdaptiveRecommendation(currentProblemId = null) {
    if (destroyed || state.topics.length === 0) return null;
    rolloverDayIfNeeded();
    const topicStats = computeTopicStats(state.history, problemBank);
    return recommendNextAdaptiveProblem({
      topicStats,
      problemsById: state.problems,
      reviewsById: state.reviews,
      problemBank,
      selectedTopics: state.topics,
      todayKey: state.todayDate,
      currentProblemId,
    });
  }

  function getDifficultyInfo(problemId) {
    const tier = getProblemDifficulty(problemId);
    return {
      tier,
      label: DIFFICULTY_LABELS[tier],
    };
  }

  function exportProgress() {
    rolloverDayIfNeeded();
    return exportStudyProgress(state, { todayKey: state.todayDate });
  }

  function importProgressText(rawText) {
    if (destroyed) {
      return { ok: false, stats: null, error: "Study plan controller is destroyed." };
    }
    try {
      const todayKey = currentToday();
      const { state: importedState, stats } = parseAndValidateStudyImport(rawText, {
        sanitizeState: (raw, opts) =>
          sanitizeStudyPlanState(raw, validTopicIds, validProblemIds, opts?.todayKey || todayKey),
        todayKey,
      });
      const keepRemember = state.remember === true;
      cancelAI({ clearOutput: true });
      srsPromptProblemId = null;
      state = {
        ...importedState,
        remember: keepRemember,
      };
      portabilityMessage = `Imported ${stats.problemsCount} problem(s), ${stats.reviewsCount} card(s), ${stats.historyCount} event(s).${
        keepRemember ? " Saved locally." : " Kept in memory (opt-in off)."
      }`;
      persistIfRemembered();
      render();
      return { ok: true, stats, error: null };
    } catch (err) {
      portabilityMessage = `Import failed: ${err?.message || "Invalid study progress JSON."}`;
      render();
      return { ok: false, stats: null, error: err?.message || "Invalid study progress JSON." };
    }
  }

  function recordAttempt(problemId, { valid = true, correct = false } = {}) {
    if (destroyed || !valid || !problemsByIdMeta.has(problemId)) return;
    rolloverDayIfNeeded();
    const rec = ensureProblemRecord(problemId);
    logPractice(problemId, correct ? "correct" : "mistake");
    rec.attempts += 1;
    rec.lastPracticedDate = state.todayDate;

    if (correct) {
      rec.solved = true;
      const hadFriction = rec.mistakes > 0 || rec.hints > 0;
      const nextInterval = hadFriction
        ? rec.intervalDays > 0
          ? Math.min(6, rec.intervalDays * 2)
          : 1
        : rec.intervalDays > 0
          ? Math.min(7, rec.intervalDays * 2)
          : 3;
      rec.intervalDays = nextInterval;
      rec.nextReviewDate = addDaysToDateKey(state.todayDate, nextInterval);

      if (!state.solvedTodayIds.includes(problemId)) {
        state.solvedTodayIds = [...state.solvedTodayIds, problemId];
      }
    } else {
      rec.mistakes += 1;
      rec.intervalDays = 1;
      rec.nextReviewDate = addDaysToDateKey(state.todayDate, 1);
    }

    persistIfRemembered();
    render();
  }

  function startRecommendedProblem() {
    if (destroyed || !tutorSession || state.topics.length === 0) return null;
    rolloverDayIfNeeded();
    const plan = buildSevenDayPlan({
      topics: state.topics,
      dailyGoal: state.dailyGoal,
      problemsById: state.problems,
      problemBank,
      todayKey: state.todayDate,
      solvedTodayIds: state.solvedTodayIds,
    });
    const rec = getNextRecommendedProblem({
      plan,
      solvedTodayIds: state.solvedTodayIds,
      problemBank,
      selectedTopics: state.topics,
    });
    if (!rec) return null;

    return practiceProblem(rec);
  }

  function practiceProblem(rec) {
    if (!tutorSession || destroyed) return null;
    const targetTopic = state.topics.length === allTopics.length ? "all" : rec.topic;
    tutorSession.setTopic(targetTopic);
    const maxSteps = problemBank.length + 1;
    let steps = 0;
    while (tutorSession.getState().problem.id !== rec.problemId && steps < maxSteps) {
      tutorSession.nextProblem();
      steps += 1;
    }

    const nextState = tutorSession.getState();
    statusMessage = `Started practice: ${nextState.problem.title}`;
    onNavigateToProblem?.(nextState);
    render();
    return nextState;
  }

  function cancelAI({ clearOutput = false } = {}) {
    coachGen += 1;
    if (coachAc) {
      try {
        coachAc.abort();
      } catch {
        // Ignore abort errors on settled controllers.
      }
      coachAc = null;
    }
    coachBusy = false;
    if (clearOutput) {
      coachResultText = "";
      coachErrorText = "";
    }
    if (!destroyed) render();
  }

  function onHomeAIDisconnect() {
    cancelAI({ clearOutput: true });
  }

  function reset() {
    cancelAI({ clearOutput: true });
    srsPromptProblemId = null;
    portabilityMessage = "";
    const cleared = clearStudyPlanState({ storage });
    state = createDefaultStudyPlanState({ validTopicIds, todayKey: currentToday() });
    statusMessage = cleared ? "Study plan reset and local storage cleared." : "Plan reset in memory. Could not clear browser storage.";
    render();
  }

  async function handleCoachClick() {
    if (destroyed) return;
    coachErrorText = "";

    const cfg = typeof getHomeAIConfig === "function" ? getHomeAIConfig() : null;
    if (!cfg || !cfg.connected || !cfg.optedIn || !cfg.baseUrl || !cfg.token) {
      coachErrorText =
        "Connect Local Home AI with explicit opt-in first to request study coaching.";
      render();
      return;
    }

    cancelAI({ clearOutput: false });
    const controller = new AbortController();
    coachAc = controller;
    const localGen = ++coachGen;
    coachBusy = true;
    render();

    try {
      const mod = await loadStudyCoach();
      if (destroyed || localGen !== coachGen || controller.signal.aborted) return;
      if (typeof mod?.requestStudyCoach !== "function") {
        throw new Error("Study coach module is unavailable.");
      }

      const counts = computeAggregateCounts({
        selectedTopics: state.topics,
        problemBank,
        problemsById: state.problems,
        solvedTodayIds: state.solvedTodayIds,
      });
      const topic = state.topics.length === allTopics.length ? getHumanReadableTopicLabel(state.topics) : state.topics.slice();

      const responseText = await mod.requestStudyCoach({
        topic,
        dailyGoal: state.dailyGoal,
        solved: counts.solved,
        mistakes: counts.mistakes,
        hints: counts.hints,
        baseUrl: cfg.baseUrl,
        token: cfg.token,
        signal: controller.signal,
        fetchImpl,
      });

      if (destroyed || localGen !== coachGen || controller.signal.aborted) return;
      coachResultText = typeof responseText === "string" ? responseText.trim() : "";
      if (!coachResultText) {
        coachErrorText = "Study coach returned an empty response.";
      }
    } catch (err) {
      if (
        destroyed ||
        localGen !== coachGen ||
        controller.signal.aborted ||
        err?.name === "AbortError"
      ) {
        return;
      }
      coachErrorText = err?.message || "Study coach request failed.";
    } finally {
      if (localGen === coachGen) {
        coachAc = null;
        coachBusy = false;
        if (!destroyed) render();
      }
    }
  }

  // Event listeners
  const ac = new AbortController();
  const opts = { signal: ac.signal };

  historyPanel.addEventListener("toggle", render, opts);

  goalInput.addEventListener(
    "change",
    () => {
      state = { ...state, dailyGoal: clampGoal(goalInput.value) };
      cancelAI({ clearOutput: true });
      persistIfRemembered();
      render();
    },
    opts,
  );

  for (const [tid, cb] of topicCheckboxes.entries()) {
    cb.addEventListener(
      "change",
      () => {
        const nextTopics = validTopicIds.filter((id) =>
          id === tid ? cb.checked : state.topics.includes(id),
        );
        state = { ...state, topics: nextTopics };
        cancelAI({ clearOutput: true });
        statusMessage = "";
        persistIfRemembered();
        render();
      },
      opts,
    );
  }

  rememberCb.addEventListener(
    "change",
    () => {
      if (rememberCb.checked) {
        state = { ...state, remember: true };
        const ok = saveStudyPlanState(state, { storage, todayKey: currentToday() });
        if (!ok) state.remember = false;
        statusMessage = ok
          ? "Study plan saved locally (including review history)."
          : "Local storage is unavailable; keeping study plan in memory only.";
      } else {
        state = { ...state, remember: false };
        statusMessage = clearStudyPlanState({ storage })
          ? "Saved progress cleared. This plan will stay in memory."
          : "Saving stopped. Could not clear previously saved progress.";
      }
      render();
    },
    opts,
  );

  startBtn.addEventListener("click", () => startRecommendedProblem(), opts);
  adaptiveNextBtn.addEventListener(
    "click",
    () => {
      const currentId = tutorSession?.getState?.()?.problem?.id ?? null;
      const rec = getAdaptiveRecommendation(currentId);
      if (rec) {
        practiceProblem({ problemId: rec.problem.id, topic: rec.problem.topic });
      }
    },
    opts,
  );
  for (const [rating, btn] of srsButtons.entries()) {
    btn.addEventListener(
      "click",
      () => {
        if (srsPromptProblemId) {
          rateProblemReview(srsPromptProblemId, rating);
        }
      },
      opts,
    );
  }
  exportBtn.addEventListener(
    "click",
    () => {
      const payload = exportProgress();
      const json = JSON.stringify(payload, null, 2);
      try {
        if (typeof Blob !== "undefined" && typeof URL?.createObjectURL === "function") {
          const blob = new Blob([json], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `christopia-study-progress-${state.todayDate}.json`;
          a.click?.();
          setTimeout(() => URL.revokeObjectURL?.(url), 1000);
        }
      } catch {
        // Ignore download trigger issues in non-browser environments.
      }
      portabilityMessage = `Exported ${Object.keys(payload.problems).length} problem(s), ${
        Object.keys(payload.reviews).length
      } card(s), ${payload.history.length} event(s).`;
      render();
    },
    opts,
  );
  importBtn.addEventListener(
    "click",
    () => {
      importFileInput.value = "";
      importFileInput.click?.();
    },
    opts,
  );
  importFileInput.addEventListener(
    "change",
    async () => {
      const file = importFileInput.files?.[0];
      if (!file) return;
      if (typeof file.size === "number" && file.size > MAX_STUDY_EXPORT_BYTES) {
        portabilityMessage = `Import failed: file exceeds ${MAX_STUDY_EXPORT_BYTES} byte limit.`;
        render();
        return;
      }
      try {
        const rawText =
          typeof file.text === "function"
            ? await file.text()
            : await new Response(file).text();
        importProgressText(rawText);
      } catch (err) {
        portabilityMessage = `Import failed: ${err?.message || "Could not read selected file."}`;
        render();
      }
    },
    opts,
  );
  resetBtn.addEventListener("click", () => reset(), opts);
  aiBtn.addEventListener("click", () => void handleCoachClick(), opts);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    srsPromptProblemId = null;
    cancelAI({ clearOutput: true });
    ac.abort();
  }

  render();

  return {
    recordHint,
    recordAttempt,
    rateProblemReview,
    promptReviewRating,
    getAdaptiveRecommendation,
    getContextualTools: (topicId, problemId = null) =>
      getContextualToolsForTopic(topicId, problemId),
    getContextualToolForQuery: (text) => getContextualToolForQuery(text),
    getHintLadderInfo: (problem, hintsRevealed, attempts) =>
      getHintLadderInfo(problem, hintsRevealed, attempts),
    getDifficultyInfo,
    exportProgress,
    importProgressText,
    startRecommendedProblem,
    onHomeAIDisconnect,
    cancelAI,
    reset,
    destroy,
    getState: () => ({
      ...state,
      topics: [...state.topics],
      solvedTodayIds: [...state.solvedTodayIds],
      problems: structuredClone(state.problems),
      reviews: structuredClone(state.reviews),
      history: structuredClone(state.history),
    }),
  };
}
