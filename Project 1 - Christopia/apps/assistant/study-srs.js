// Spaced-repetition (SM-2) engine and topic mastery metrics for Christopia Study Plan.
// Pure leaf module: zero DOM, zero storage, zero external imports.

export const SRS_RATINGS = Object.freeze(["again", "hard", "good", "easy"]);

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function round2(n) {
  return Math.round(n * 100) / 100;
}

function isPlainRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function toBoundedInt(val, min, max, fallback = 0) {
  const n =
    typeof val === "number"
      ? val
      : typeof val === "string" && val.trim() !== ""
        ? Number(val)
        : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  const floored = Math.floor(n);
  return Math.max(min, Math.min(max, floored));
}

export function isDateKey(s) {
  if (typeof s !== "string" || !DATE_KEY_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d);
  if (!Number.isFinite(ms)) return false;
  const dt = new Date(ms);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseDateParts(dateKey) {
  if (!isDateKey(dateKey)) {
    throw new RangeError(`Invalid YYYY-MM-DD date key: "${String(dateKey)}"`);
  }
  const [y, m, d] = dateKey.split("-").map(Number);
  return { y, m, d };
}

export function addDays(dateKey, days) {
  const { y, m, d } = parseDateParts(dateKey);
  const delta = Number.isFinite(Number(days)) ? Math.trunc(Number(days)) : 0;
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const yy = String(dt.getUTCFullYear()).padStart(4, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function diffDays(fromKey, toKey) {
  const a = parseDateParts(fromKey);
  const b = parseDateParts(toKey);
  const msA = Date.UTC(a.y, a.m - 1, a.d);
  const msB = Date.UTC(b.y, b.m - 1, b.d);
  return Math.round((msB - msA) / 86400000);
}

export function createDefaultCard() {
  return {
    ease: 2.5,
    reps: 0,
    lapses: 0,
    intervalDays: 0,
    nextReviewDate: null,
    lastRating: null,
  };
}

export function sanitizeSrsCard(raw) {
  if (!isPlainRecord(raw)) {
    return createDefaultCard();
  }
  const rawEase = raw.ease;
  const ease =
    typeof rawEase === "number" && Number.isFinite(rawEase)
      ? round2(Math.max(1.3, Math.min(3.0, rawEase)))
      : 2.5;
  const reps = toBoundedInt(raw.reps, 0, 999, 0);
  const lapses = toBoundedInt(raw.lapses, 0, 999, 0);
  const intervalDays = toBoundedInt(raw.intervalDays, 0, 365, 0);
  const nextReviewDate = isDateKey(raw.nextReviewDate) ? raw.nextReviewDate : null;
  const lastRating =
    typeof raw.lastRating === "string" && SRS_RATINGS.includes(raw.lastRating)
      ? raw.lastRating
      : null;

  return {
    ease,
    reps,
    lapses,
    intervalDays,
    nextReviewDate,
    lastRating,
  };
}

export function sanitizeReviewsMap(raw, validProblemIds) {
  const clean = {};
  if (!isPlainRecord(raw)) return clean;
  const validSet =
    validProblemIds instanceof Set
      ? validProblemIds
      : new Set(Array.isArray(validProblemIds) ? validProblemIds : []);

  for (const key of Object.keys(raw)) {
    if (!validSet.has(key)) continue;
    clean[key] = sanitizeSrsCard(raw[key]);
  }
  return clean;
}

export function scheduleReview(card, rating, todayKey) {
  if (typeof rating !== "string" || !SRS_RATINGS.includes(rating)) {
    throw new RangeError(`Invalid SRS rating "${String(rating)}".`);
  }
  if (!isDateKey(todayKey)) {
    throw new RangeError(`Invalid todayKey "${String(todayKey)}".`);
  }

  const prev = sanitizeSrsCard(card);
  let reps = prev.reps;
  let lapses = prev.lapses;
  let ease = prev.ease;
  let intervalDays = prev.intervalDays;

  if (rating === "again") {
    reps = 0;
    lapses = Math.min(999, prev.lapses + 1);
    ease = Math.max(1.3, round2(prev.ease - 0.2));
    intervalDays = 1;
  } else if (rating === "hard") {
    reps = Math.max(1, prev.reps);
    lapses = prev.lapses;
    ease = Math.max(1.3, round2(prev.ease - 0.15));
    intervalDays =
      prev.reps <= 1 ? 1 : Math.min(45, Math.max(1, Math.round(prev.intervalDays * 1.2)));
  } else if (rating === "good") {
    reps = Math.min(999, prev.reps + 1);
    lapses = prev.lapses;
    ease = prev.ease;
    intervalDays =
      reps === 1
        ? 1
        : reps === 2
          ? 3
          : Math.min(60, Math.max(1, Math.round(prev.intervalDays * prev.ease)));
  } else {
    reps = Math.min(999, prev.reps + 1);
    lapses = prev.lapses;
    ease = Math.min(3.0, round2(prev.ease + 0.15));
    intervalDays =
      reps === 1
        ? 4
        : Math.min(90, Math.max(2, Math.round(prev.intervalDays * prev.ease * 1.3)));
  }

  return {
    ease,
    reps,
    lapses,
    intervalDays,
    nextReviewDate: addDays(todayKey, intervalDays),
    lastRating: rating,
  };
}

export function previewIntervals(card, todayKey) {
  return {
    again: scheduleReview(card, "again", todayKey).intervalDays,
    hard: scheduleReview(card, "hard", todayKey).intervalDays,
    good: scheduleReview(card, "good", todayKey).intervalDays,
    easy: scheduleReview(card, "easy", todayKey).intervalDays,
  };
}

export function getDueQueue(reviewsById, problemsById, problemBank, selectedTopics, todayKey) {
  if (!isDateKey(todayKey)) {
    throw new RangeError(`Invalid todayKey "${String(todayKey)}".`);
  }
  const bank = Array.isArray(problemBank) ? problemBank : [];
  const reviews = isPlainRecord(reviewsById) ? reviewsById : {};
  const problems = isPlainRecord(problemsById) ? problemsById : {};
  const hasTopics = Array.isArray(selectedTopics) && selectedTopics.length > 0;
  const topicSet = hasTopics ? new Set(selectedTopics) : null;

  const dueItems = [];
  for (let bankIndex = 0; bankIndex < bank.length; bankIndex += 1) {
    const problem = bank[bankIndex];
    if (!problem || typeof problem.id !== "string") continue;
    if (topicSet && !topicSet.has(problem.topic)) continue;

    const card = sanitizeSrsCard(reviews[problem.id]);
    const record = isPlainRecord(problems[problem.id]) ? problems[problem.id] : null;
    const reviewDue = Boolean(card.nextReviewDate && card.nextReviewDate <= todayKey);
    const recordDue = Boolean(
      record && isDateKey(record.nextReviewDate) && record.nextReviewDate <= todayKey,
    );
    const mistakes = record ? toBoundedInt(record.mistakes, 0, 100000, 0) : 0;
    const unsolvedMistake = Boolean(record && mistakes > 0 && !record.solved);

    if (!reviewDue && !recordDue && !unsolvedMistake) continue;

    const overdueCandidates = [];
    if (reviewDue) overdueCandidates.push(diffDays(card.nextReviewDate, todayKey));
    if (recordDue) overdueCandidates.push(diffDays(record.nextReviewDate, todayKey));
    const overdueDays = overdueCandidates.length > 0 ? Math.max(0, ...overdueCandidates) : 0;

    let reason;
    if (unsolvedMistake) {
      reason =
        overdueDays > 0
          ? `Needs retry (${overdueDays}d overdue)`
          : `Needs retry (${mistakes} mistake${mistakes === 1 ? "" : "s"})`;
    } else if (overdueDays > 0) {
      reason = `Overdue by ${overdueDays} day${overdueDays === 1 ? "" : "s"}`;
    } else {
      reason = "Due for review today";
    }

    dueItems.push({
      problem,
      card,
      overdueDays,
      reason,
      _unsolvedMistake: unsolvedMistake,
      _bankIndex: bankIndex,
    });
  }

  dueItems.sort(
    (a, b) =>
      Number(b._unsolvedMistake) - Number(a._unsolvedMistake) ||
      b.overdueDays - a.overdueDays ||
      a._bankIndex - b._bankIndex,
  );

  return dueItems.map(({ problem, card, overdueDays, reason }) => ({
    problem,
    card,
    overdueDays,
    reason,
  }));
}

export function computeTopicMastery(
  reviewsById,
  problemsById,
  problemBank,
  topics,
  history = [],
  todayKey = null,
) {
  const bank = Array.isArray(problemBank) ? problemBank : [];
  const reviews = isPlainRecord(reviewsById) ? reviewsById : {};
  const problems = isPlainRecord(problemsById) ? problemsById : {};
  const topicList = Array.isArray(topics) ? topics : [];
  const hist = Array.isArray(history) ? history : [];
  const refDate = isDateKey(todayKey) ? todayKey : new Date().toISOString().slice(0, 10);

  const topicByProblemId = new Map();
  for (const p of bank) {
    if (p && typeof p.id === "string" && typeof p.topic === "string") {
      topicByProblemId.set(p.id, p.topic);
    }
  }

  return topicList.map((entry) => {
    const topicId = typeof entry === "string" ? entry : entry?.id;
    const questions = bank.filter((p) => p && p.topic === topicId);
    const total = questions.length;
    let solved = 0;
    let dueCount = 0;

    for (const p of questions) {
      const rec = isPlainRecord(problems[p.id]) ? problems[p.id] : null;
      const card = isPlainRecord(reviews[p.id]) ? sanitizeSrsCard(reviews[p.id]) : null;
      if (rec?.solved) solved += 1;

      const reviewDue = Boolean(card?.nextReviewDate && card.nextReviewDate <= refDate);
      const recordDue = Boolean(
        rec && isDateKey(rec.nextReviewDate) && rec.nextReviewDate <= refDate,
      );
      const unsolvedMistake = Boolean(rec && toBoundedInt(rec.mistakes, 0, 100000, 0) > 0 && !rec.solved);
      if (reviewDue || recordDue || unsolvedMistake) {
        dueCount += 1;
      }
    }

    const graded = [];
    for (const ev of hist) {
      if (!ev || topicByProblemId.get(ev.id) !== topicId) continue;
      if (ev.outcome === "correct" || ev.outcome === "mistake") {
        graded.push(ev.outcome);
      }
    }
    const recent = graded.slice(-8);
    const rollingAccuracy =
      recent.length === 0
        ? null
        : recent.filter((o) => o === "correct").length / recent.length;

    let masteryPct = 0;
    if (total > 0) {
      const solveRatio = solved / total;
      const raw =
        rollingAccuracy === null ? solveRatio * 100 : (0.7 * solveRatio + 0.3 * rollingAccuracy) * 100;
      masteryPct = Math.max(0, Math.min(100, Math.round(raw)));
    }

    return {
      topicId,
      solved,
      total,
      dueCount,
      rollingAccuracy,
      masteryPct,
    };
  });
}
