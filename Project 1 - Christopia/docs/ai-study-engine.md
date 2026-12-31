# AI Personalized Study Engine, Spaced-Repetition Flashcards & Contextual Tool Handoffs

Milestone AI upgrades the offline-first Assistant (`assistant.html`) with an SM-2 spaced-repetition scheduler, adaptive difficulty and prerequisite routing, a progressive hint ladder with worked-solution reveal, contextual Math/CS tool handoffs, and safe JSON progress portability—without adding any static startup dependencies or violating the `assistant.html` 280 KB / 12-resource budget.

## Spaced-Repetition Scheduler (SM-2)

- **Pure engine (`apps/assistant/study-srs.js`)**:
  - Tracks per-problem SM-2 cards in `state.reviews[problemId]` (`{ ease, reps, lapses, intervalDays, nextReviewDate, lastRating }`) while preserving the exact 7-key `state.problems[problemId]` shape for backward compatibility.
  - Supports four self-assessment ratings via `SRS_RATINGS = ["again", "hard", "good", "easy"]`:
    - `again`: resets `reps` to `0`, increments `lapses`, lowers `ease` by `0.20` (clamped to `[1.3, 3.0]`), and schedules review for tomorrow (`1d`).
    - `hard`: keeps `reps >= 1`, lowers `ease` by `0.15`, and scales `intervalDays` by `1.2x` (capped at `45d`; `1d` on early reps).
    - `good`: increments `reps`, keeps `ease` steady, and schedules `1d -> 3d -> round(interval * ease)` (capped at `60d`).
    - `easy`: increments `reps`, raises `ease` by `0.15` (capped at `3.0`), and schedules `4d -> round(interval * ease * 1.3)` (capped at `90d`).
  - `previewIntervals(card, todayKey)` previews the exact next interval for all four rating buttons in `#study-srs-bar` right after a student solves a problem.
  - `getDueQueue(...)` builds a deterministic `#study-due-queue` ordered by unsolved mistakes first, then most overdue days, then bank order.
  - `computeTopicMastery(...)` blends topic solve coverage (70%) and rolling accuracy over the last 8 graded attempts (30%) for per-topic mastery meters and due-count badges.

## Adaptive Difficulty & Prerequisite Routing

- **Pure recommendation engine (`apps/assistant/study-adaptive.js`)**:
  - Assigns every tutor problem in `PROBLEM_DIFFICULTY` a tier (`1` Foundational, `2` Standard, `3` Challenge) via `DIFFICULTY_LABELS`, displayed as a compact `.tutor-difficulty-pill` in the tutor header.
  - Encodes topic dependencies in `TOPIC_PREREQUISITES` (`sorting -> [bigo]`, `structures -> [bigo]`, `graphs -> [structures, bigo]`).
  - `recommendNextAdaptiveProblem(...)` powers `#study-adaptive-next` with a clear priority ladder:
    1. Due spaced-repetition reviews from `getDueQueue(...)`.
    2. Unmastered prerequisite routing when a topic's rolling accuracy falls below `50%` with at least `2` recent mistakes.
    3. Difficulty step-up to tier `3` (Challenge) when rolling accuracy is `>= 80%` and at least `2` Foundational/Standard problems in that topic are solved.
    4. Next unsolved problem (stepping down to tier `1` Foundational if the topic has `>= 2` recent mistakes), falling back to reinforcement practice once all selected problems are solved.

## Progressive Hint Ladder & Worked Solution Reveal

- **Session safety (`apps/assistant/assistant-tutor.js`, `apps/assistant/assistant-ui.js`)**:
  - `createTutorSession().getState().problem` never exposes `answer` or `explanation`.
  - `getHintLadderInfo(problem, hintsRevealed, attempts)` unlocks `#tutor-reveal-btn` once all hints have been viewed or after `>= 2` incorrect attempts.
  - Clicking **Reveal Solution** calls `tutorSession.revealSolution()`, renders the canonical worked solution/explanation via `textContent` into `#tutor-feedback`, disables the button for that problem, and logs a `"hint"` outcome—never counting a reveal as solved.

## Contextual Math & CS Tool Handoffs

- **Canonical catalog links (`apps/assistant/study-tools.js`, `apps/assistant/assistant-ui.js`)**:
  - Maps every tutor topic and problem ID to real entries in `shared/contracts/tools.js` (`TOOLS`) with problem-tailored worked examples and copyable inputs.
  - Renders safe relative `<a target="_blank" rel="noopener noreferrer">` links and **Copy example** buttons inside `#tutor-tool-links`, and appends compact `.chat-tool-chip` handoffs to offline tutor chat answers matched by `getContextualToolForQuery(text)`.

## Portable JSON Export & Import (Privacy-First)

- **Validated portability (`apps/assistant/study-portability.js`, `apps/assistant/study-plan.js`)**:
  - **Export JSON** (`#study-export-btn`) emits `{ schema: "christopia.studyProgress", version: 1, exportedAt, topics, dailyGoal, problems, reviews, history }`—stripping `remember`, auth tokens, raw attempt text, and unknown fields.
  - **Import JSON** (`#study-import-btn` / `#study-import-file`) enforces a `64 KiB` UTF-8 size limit (`MAX_STUDY_EXPORT_BYTES`), max nesting depth `6` (`MAX_STUDY_IMPORT_DEPTH`), strict plain-object checks rejecting `__proto__`, `constructor`, and `prototype` keys, schema/version validation, and full allowlist sanitization via `sanitizeStudyPlanState`.
  - Importing progress strictly respects opt-in storage: when `#study-remember` is unchecked, imported state stays in memory only and never writes to `localStorage`.

## Verification

- Unit tests: [`tests/study-srs.test.js`](../tests/study-srs.test.js), [`tests/study-plan.test.js`](../tests/study-plan.test.js), [`tests/assistant-tutor.test.js`](../tests/assistant-tutor.test.js)
- Real browser Playwright journey: [`tests/study-plan.browser.mjs`](../tests/study-plan.browser.mjs)
