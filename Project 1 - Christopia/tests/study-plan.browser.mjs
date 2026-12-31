// Real Chromium Playwright test for Assistant Study Plan (#study-plan),
// offline guided practice integration, privacy opt-in persistence/reset,
// explicit Local Home AI coaching opt-in with isolated mock /ai payload,
// and 390px touch layout fit.
// Uses shared helpers from tests/desktop.browser.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getProblemsForTopic } from "../apps/assistant/assistant-tutor.js";
import {
  loadPlaywright,
  press,
  resolveEngine,
  withLoopbackBase,
} from "./desktop.browser.mjs";

const ALL_PROBLEMS = getProblemsForTopic("all");
const PROBLEMS_BY_TITLE = new Map(ALL_PROBLEMS.map((p) => [p.title.trim(), p]));

async function setStudyGoal(page, goalValue = "5") {
  const goal = page.locator("#study-goal");
  await goal.waitFor({ state: "visible" });
  const meta = await goal.evaluate((el) => ({
    tag: el.tagName.toLowerCase(),
    type: (el.getAttribute("type") || "").toLowerCase(),
  }));
  if (meta.tag === "select") {
    const options = await goal.locator("option").evaluateAll((opts) =>
      opts
        .map((o) => ({ value: o.value, disabled: o.disabled }))
        .filter((o) => !o.disabled && o.value),
    );
    const match = options.find((o) => o.value === goalValue) || options[0];
    assert.ok(match, "#study-goal select must have at least one selectable option");
    await goal.selectOption(match.value);
    return match.value;
  }
  await goal.fill(String(goalValue));
  await goal.dispatchEvent("change");
  return String(goalValue);
}

async function getCurrentCanonicalProblem(page) {
  const titleEl = page.locator("#tutor-problem-title");
  await titleEl.waitFor({ state: "visible" });
  const title = ((await titleEl.textContent()) || "").trim();
  const problem = PROBLEMS_BY_TITLE.get(title);
  assert.ok(problem, `Expected current tutor problem "${title}" to exist in assistant-tutor.js`);
  return problem;
}

async function testOfflineStudyPlanAndPrivacyPersistence(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);

  const pageErrors = [];
  const externalRequests = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("request", (req) => {
    const reqUrl = req.url();
    const isLocal =
      reqUrl.startsWith(base.origin) || reqUrl.startsWith("data:") || reqUrl.startsWith("blob:");
    const isFontAsset =
      req.resourceType() === "font" || reqUrl.startsWith("https://fonts.gstatic.com/");
    if (!isLocal && !isFontAsset) {
      externalRequests.push(`${req.resourceType()}:${reqUrl}`);
    }
  });

  try {
    await page.goto(new URL("assistant.html", base).href, { waitUntil: "domcontentloaded" });

    // Offline mode active by default.
    const modeBadge = page.locator("#ai-mode-badge");
    await modeBadge.waitFor({ state: "visible" });
    assert.equal(await modeBadge.getAttribute("data-mode"), "offline");

    // Verify all study-plan controls exist.
    const studyPlan = page.locator("#study-plan");
    const studyGoal = page.locator("#study-goal");
    const studyStart = page.locator("#study-start");
    const studyRemember = page.locator("#study-remember");
    const studyRememberLabel = page.locator('label[for="study-remember"]');
    const studyReset = page.locator("#study-reset");
    const studyProgress = page.locator("#study-progress");
    const studyPlanAi = page.locator("#study-plan-ai");

    await studyPlan.waitFor({ state: "visible" });
    await studyGoal.waitFor({ state: "visible" });
    await studyStart.waitFor({ state: "visible" });
    await studyRemember.waitFor({ state: "attached" });
    await studyRememberLabel.waitFor({ state: "visible" });
    await studyReset.waitFor({ state: "visible" });
    await studyProgress.waitFor({ state: "visible" });
    await studyPlanAi.waitFor({ state: "visible" });

    const topics = page.locator(".study-topic-item input");
    assert.equal(await topics.count(), 6);
    assert.ok(await topics.evaluateAll(nodes => nodes.every(node =>
      node.offsetWidth >= 16 && node.offsetHeight >= 16 && getComputedStyle(node).opacity === "1"
    )));
    await topics.first().uncheck();
    assert.equal(await topics.first().isChecked(), false);
    await topics.first().check();
    await setStudyGoal(page, "20");
    assert.equal(await studyGoal.inputValue(), String(getProblemsForTopic("all").length));
    await setStudyGoal(page, "3");

    // Privacy-by-default: remember opt-in starts unchecked.
    assert.equal(await studyRemember.isChecked(), false, "#study-remember must default to unchecked");

    // 1. Offline start + wrong, hint, correct via existing tutor and canonical answer.
    const initialProgressText = ((await studyProgress.textContent()) || "").trim();
    assert.ok(initialProgressText.length > 0, "#study-progress should show initial progress");

    await setStudyGoal(page, "5");
    await studyStart.click();

    const answerInput = page.locator("#tutor-answer-input");
    const checkBtn = page.locator("#tutor-check-btn");
    const hintBtn = page.locator("#tutor-hint-btn");
    const hintsList = page.locator("#tutor-hints-list");
    const feedback = page.locator("#tutor-feedback");

    // Wrong answer.
    await answerInput.fill("__definitely_wrong_answer__");
    await checkBtn.click();
    await feedback.waitFor({ state: "visible" });
    assert.equal(await feedback.getAttribute("data-result"), "incorrect");

    // Hint.
    await hintBtn.click();
    await hintsList.waitFor({ state: "visible" });
    assert.ok((await hintsList.locator("li").count()) >= 1, "Hint should reveal at least 1 item");

    // Canonical answer.
    const problem = await getCurrentCanonicalProblem(page);
    await answerInput.fill(problem.answer);
    await checkBtn.click();
    assert.equal(await feedback.getAttribute("data-result"), "correct");

    const afterSolveProgressText = ((await studyProgress.textContent()) || "").trim();
    assert.notEqual(
      afterSolveProgressText,
      initialProgressText,
      "#study-progress should update after solving a problem",
    );

    await page.locator("#study-history summary").click();
    const history = page.locator("#study-log li");
    await history.first().waitFor();
    assert.equal(await history.count(), 3);
    assert.match(await history.first().innerText(), /Correct/);
    assert.match(await history.last().innerText(), /Incorrect/);
    assert.equal(await page.locator(".study-topic-progress progress").count(), 6);

    // 2. Privacy: without #study-remember opt-in, reload must NOT persist progress.
    await page.reload({ waitUntil: "domcontentloaded" });
    await studyPlan.waitFor({ state: "visible" });
    assert.equal(await studyRemember.isChecked(), false);
    assert.equal(
      await page.evaluate(() => window.localStorage.getItem("christopia.studyPlan.v1")),
      null,
      "Nothing may be written to localStorage without #study-remember opt-in",
    );
    const afterUnrememberedReload = ((await studyProgress.textContent()) || "").trim();
    assert.equal(
      afterUnrememberedReload,
      initialProgressText,
      "Progress must not persist across reload without #study-remember opt-in",
    );

    assert.equal(await history.count(), 0);
    // 3. Opt-in persistence: check #study-remember, start & solve, reload, verify persisted.
    await studyRememberLabel.click();
    assert.equal(await studyRemember.isChecked(), true);
    await setStudyGoal(page, "5");
    await studyStart.click();

    const optedInProblem = await getCurrentCanonicalProblem(page);
    await answerInput.fill(optedInProblem.answer);
    await checkBtn.click();
    assert.equal(await feedback.getAttribute("data-result"), "correct");
    const persistedProgressText = ((await studyProgress.textContent()) || "").trim();
    assert.notEqual(persistedProgressText, initialProgressText);

    await page.reload({ waitUntil: "domcontentloaded" });
    await studyPlan.waitFor({ state: "visible" });
    assert.equal(await studyRemember.isChecked(), true, "#study-remember opt-in should persist");
    assert.equal(
      ((await studyProgress.textContent()) || "").trim(),
      persistedProgressText,
      "#study-progress should persist across reload when #study-remember is opted in",
    );

    await page.locator("#study-history summary").click();
    await history.first().waitFor();
    assert.equal(await history.count(), 1);
    await history.first().locator("button").click();
    assert.equal((await getCurrentCanonicalProblem(page)).id, optedInProblem.id);

    // 4. Reset clears progress and persisted state.
    await studyReset.click();
    assert.equal(await history.count(), 0);
    assert.equal(await studyRemember.isChecked(), false, "#study-reset should clear remember opt-in");
    assert.equal(
      await page.evaluate(() => window.localStorage.getItem("christopia.studyPlan.v1")),
      null,
      "#study-reset should remove persisted studyPlan storage",
    );
    const afterResetText = ((await studyProgress.textContent()) || "").trim();
    assert.equal(afterResetText, initialProgressText, "#study-reset should restore initial progress");

    await page.reload({ waitUntil: "domcontentloaded" });
    await studyPlan.waitFor({ state: "visible" });
    assert.equal(
      ((await studyProgress.textContent()) || "").trim(),
      initialProgressText,
      "Reset state should remain clean after reload",
    );

    assert.deepEqual(externalRequests, [], `Unexpected external requests: ${externalRequests.join(", ")}`);
    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testStudyPlanAiOptInAndIsolatedMockPayload(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);

  const pageErrors = [];
  const aiRequests = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  // Intercept any loopback /ai request with an isolated mock.
  await page.route("http://127.0.0.1:*/ai", async (route) => {
    const req = route.request();
    const headers = req.headers();
    const rawBody = req.postData() || "{}";
    let parsedBody = {};
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      parsedBody = { __parseError: rawBody };
    }
    aiRequests.push({
      method: req.method(),
      url: req.url(),
      authorization: headers.authorization || "",
      body: parsedBody,
      rawBody,
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        answer: "Study coaching: focus on BFS level-order traversal and trace small graphs by hand.",
        citations: [],
      }),
    });
  });

  try {
    await page.goto(new URL("assistant.html", base).href, { waitUntil: "domcontentloaded" });
    await page.locator("#study-plan").waitFor({ state: "visible" });

    // Seed a Drive note with a secret token to prove /ai coaching payload includes no excerpts.
    await page.evaluate(async () => {
      const { create } = await import("/core/storage/drive-store.js");
      await create({
        name: "Private Study Secret Note",
        parentId: null,
        record: {
          version: 1,
          type: "note",
          data: {
            text: "Secret excerpt STUDY-PLAN-SECRET-EXCERPT-91 must never be sent in coaching payload.",
          },
        },
      });
    });

    await setStudyGoal(page, "5");
    await page.locator("#study-start").click();

    // Submit a wrong attempt so we can also verify raw attempt text is not leaked to /ai.
    await page.locator("#tutor-answer-input").fill("__raw_attempt_secret_404__");
    await page.locator("#tutor-check-btn").click();
    assert.equal(await page.locator("#tutor-feedback").getAttribute("data-result"), "incorrect");

    const studyPlanAi = page.locator("#study-plan-ai");
    await studyPlanAi.waitFor({ state: "visible" });

    // 1. Without explicit opt-in, coaching must be blocked and make zero /ai requests.
    if (await studyPlanAi.isDisabled()) {
      assert.equal(aiRequests.length, 0, "No /ai call allowed without opt-in");
    } else {
      await studyPlanAi.click();
      const errText = await page.evaluate(() => {
        const coachErr = document.getElementById("study-coach-error")?.textContent || "";
        const appErr = document.getElementById("assistant-error")?.textContent || "";
        return `${coachErr} ${appErr}`.trim();
      });
      assert.match(errText, /opt-in|connect/i);
      assert.equal(aiRequests.length, 0, "No /ai call allowed without explicit opt-in");
    }

    // 2. Explicit opt-in & connect to isolated mock loopback Home AI.
    await page.locator("#ai-base-url").fill("http://127.0.0.1:18787");
    await page.locator("#ai-token").fill("study-plan-mock-token");
    await page.locator('label[for="ai-opt-in"]').click();
    assert.equal(await page.locator("#ai-opt-in").isChecked(), true);
    await page.locator("#ai-connect-btn").click();
    assert.equal(await page.locator("#ai-mode-badge").getAttribute("data-mode"), "online");

    // 3. Request AI coaching and verify isolated /ai payload without answers or excerpts.
    const coachOutput = page.locator("#study-coach-output");
    await studyPlanAi.click();
    await coachOutput.waitFor({ state: "visible" });

    assert.equal(aiRequests.length, 1, "Expected exactly one isolated mock /ai request");
    const captured = aiRequests[0];
    assert.equal(captured.method, "POST");
    assert.equal(captured.authorization, "Bearer study-plan-mock-token");
    assert.equal(typeof captured.body.question, "string");
    assert.ok(captured.body.question.trim().length > 0, "/ai payload question must be non-empty");
    assert.ok(
      !captured.body.excerpts ||
        (Array.isArray(captured.body.excerpts) && captured.body.excerpts.length === 0),
      `/ai coaching payload must not include excerpts, got: ${JSON.stringify(captured.body.excerpts)}`,
    );
    assert.equal(
      captured.rawBody.includes("STUDY-PLAN-SECRET-EXCERPT-91"),
      false,
      "/ai coaching payload must not leak Drive excerpt text",
    );
    assert.equal(
      captured.rawBody.includes("__raw_attempt_secret_404__"),
      false,
      "/ai coaching payload must not leak raw student attempt text",
    );
    assert.equal(
      /authoritative built-in (answer|explanation)/i.test(captured.rawBody),
      false,
      "/ai coaching payload must not include canonical tutor answers/explanations",
    );
    for (const prob of ALL_PROBLEMS) {
      assert.equal(
        captured.rawBody.includes(prob.explanation),
        false,
        `/ai coaching payload must not include tutor explanation for ${prob.id}`,
      );
      if (prob.answer.length >= 6) {
        assert.equal(
          captured.rawBody.includes(prob.answer),
          false,
          `/ai coaching payload must not include tutor answer "${prob.answer}"`,
        );
      }
    }

    assert.equal(((await page.locator("#assistant-error").textContent()) || "").trim(), "");
    assert.equal(await page.locator("#study-coach-error").isHidden(), true);
    assert.match(((await coachOutput.textContent()) || "").trim(), /Study coaching:/);

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testPhone390TouchFit(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);

  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  try {
    await page.goto(new URL("assistant.html", base).href, { waitUntil: "domcontentloaded" });
    await page.locator("#study-plan").waitFor({ state: "visible" });

    await setStudyGoal(page, "4");
    await press(page.locator("#study-start"), true);
    await press(page.locator('label[for="study-remember"]'), true);
    assert.equal(await page.locator("#study-remember").isChecked(), true);
    await press(page.locator("#tutor-hint-btn"), true);
    const problem = await getCurrentCanonicalProblem(page);
    await page.locator("#tutor-answer-input").fill(problem.answer);
    await press(page.locator("#tutor-check-btn"), true);
    assert.equal(await page.locator("#tutor-feedback").getAttribute("data-result"), "correct");
    await page.locator("#study-srs-bar").waitFor({ state: "visible" });
    const srsBarLayout = await page.evaluate(() => {
      const r = document.getElementById("study-srs-bar")?.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        left: r ? r.left : 0,
        right: r ? r.right : 0,
      };
    });
    assert.ok(srsBarLayout.scrollWidth <= srsBarLayout.innerWidth, "390px overflow with #study-srs-bar visible");
    assert.ok(srsBarLayout.left >= -0.5 && srsBarLayout.right <= 390.5, "#study-srs-bar exceeds 390px width");
    await page.locator("#study-history summary").tap();
    await page.locator("#study-log li").first().waitFor();
    assert.equal(await page.locator("#study-log li").count(), 2);
    assert.ok(await page.locator("#study-history").evaluate(el => el.scrollWidth <= el.clientWidth));
    await press(page.locator("#study-reset"), true);

    const layout = await page.evaluate(() => {
      const doc = document.documentElement;
      const targets = [
        { name: "study-plan", el: document.getElementById("study-plan") },
        { name: "study-goal", el: document.getElementById("study-goal") },
        { name: "study-start", el: document.getElementById("study-start") },
        { name: "study-due-queue", el: document.getElementById("study-due-queue") },
        { name: "study-adaptive-next", el: document.getElementById("study-adaptive-next") },
        { name: "study-export-btn", el: document.getElementById("study-export-btn") },
        { name: "study-import-btn", el: document.getElementById("study-import-btn") },
        { name: "tutor-tool-links", el: document.getElementById("tutor-tool-links") },
        {
          name: "study-remember",
          el: document.querySelector('label[for="study-remember"]') || document.getElementById("study-remember"),
        },
        { name: "study-reset", el: document.getElementById("study-reset") },
        { name: "study-progress", el: document.getElementById("study-progress") },
        { name: "study-plan-ai", el: document.getElementById("study-plan-ai") },
      ];
      const rects = targets.map(({ name, el }) => {
        const r = el?.getBoundingClientRect();
        return {
          id: name,
          exists: Boolean(el),
          left: r ? r.left : 0,
          right: r ? r.right : 0,
          width: r ? r.width : 0,
          height: r ? r.height : 0,
        };
      });
      return {
        scrollWidth: doc.scrollWidth,
        innerWidth: window.innerWidth,
        rects,
      };
    });

    assert.ok(
      layout.scrollWidth <= layout.innerWidth,
      `390px horizontal overflow: scrollWidth=${layout.scrollWidth} > innerWidth=${layout.innerWidth}`,
    );
    for (const r of layout.rects) {
      assert.ok(r.exists, `Expected #${r.id} to exist in 390px layout`);
      assert.ok(r.left >= -0.5, `#${r.id} overflows left edge: left=${r.left}`);
      assert.ok(r.right <= 390.5, `#${r.id} exceeds 390px width: right=${r.right}`);
    }

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testPhaseAiSrsHintsToolsAndPortability(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);

  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  try {
    await page.goto(new URL("assistant.html", base).href, { waitUntil: "domcontentloaded" });
    await page.locator("#study-plan").waitFor({ state: "visible" });
    await page.locator("#study-due-queue").waitFor({ state: "visible" });
    await page.locator("#tutor-tool-links").waitFor({ state: "visible" });

    // 1. Contextual tool links rendered in #tutor-tool-links (target="_blank", clean relative href)
    const toolLinks = page.locator("#tutor-tool-links .tutor-tool-link");
    assert.ok((await toolLinks.count()) >= 1, "Expected contextual tool links in #tutor-tool-links");
    const firstHref = await toolLinks.first().getAttribute("href");
    const firstTarget = await toolLinks.first().getAttribute("target");
    const firstRel = await toolLinks.first().getAttribute("rel");
    assert.equal(firstTarget, "_blank");
    assert.match(firstRel || "", /noopener/);
    assert.match(firstHref || "", /^(?:math|cs)\/[a-z0-9-]+\.html$/);

    // Offline chat contextual tool chip
    await page.locator("#chat-input").fill("How do I find RREF of a matrix?");
    await page.locator("#chat-send-btn").click();
    const chatChip = page.locator("#chat-log .chat-msg-assistant .chat-tool-chip").last();
    await chatChip.waitFor({ state: "visible" });
    assert.equal(await chatChip.getAttribute("href"), "math/matrix.html");
    assert.equal(await chatChip.getAttribute("target"), "_blank");

    // 2. Hint ladder unlocks #tutor-reveal-btn after all hints and reveals solution without marking solved
    await page.locator("#tutor-topic-select").selectOption("graphs");
    const revealBtn = page.locator("#tutor-reveal-btn");
    const hintBtn = page.locator("#tutor-hint-btn");
    const feedback = page.locator("#tutor-feedback");
    const tutorProgress = page.locator("#tutor-progress");
    const studyProgress = page.locator("#study-progress");

    assert.equal(await revealBtn.isHidden(), true, "#tutor-reveal-btn must stay hidden initially");
    await hintBtn.click();
    assert.equal(await revealBtn.isHidden(), true, "#tutor-reveal-btn stays hidden with hints remaining");
    await hintBtn.click();
    await revealBtn.waitFor({ state: "visible" });
    assert.equal(await revealBtn.isDisabled(), false);

    const progressBeforeReveal = ((await tutorProgress.textContent()) || "").trim();
    const studyBeforeReveal = ((await studyProgress.textContent()) || "").trim();
    await revealBtn.click();
    await feedback.waitFor({ state: "visible" });
    assert.equal(await feedback.getAttribute("data-result"), "revealed");
    assert.match((await feedback.textContent()) || "", /BFS/);
    assert.equal(await revealBtn.isDisabled(), true);
    assert.equal(((await tutorProgress.textContent()) || "").trim(), progressBeforeReveal);
    assert.equal(((await studyProgress.textContent()) || "").trim(), studyBeforeReveal);

    // Advancing resets reveal button; 2 wrong attempts also unlock #tutor-reveal-btn and enqueue due item
    await page.locator("#tutor-next-btn").click();
    assert.equal(await revealBtn.isHidden(), true);
    const answerInput = page.locator("#tutor-answer-input");
    const checkBtn = page.locator("#tutor-check-btn");
    await answerInput.fill("__wrong_1__");
    await checkBtn.click();
    assert.equal(await revealBtn.isHidden(), true);
    await answerInput.fill("__wrong_2__");
    await checkBtn.click();
    await revealBtn.waitFor({ state: "visible" });
    assert.match((await page.locator("#study-due-queue").textContent()) || "", /Due for spaced review: 1/);

    // 3. Solving prompts #study-srs-bar; clicking "good" schedules card & updates #study-due-queue / mastery
    const currentProblem = await getCurrentCanonicalProblem(page);
    await answerInput.fill(currentProblem.answer);
    await checkBtn.click();
    assert.equal(await feedback.getAttribute("data-result"), "correct");

    const srsBar = page.locator("#study-srs-bar");
    await srsBar.waitFor({ state: "visible" });
    const goodBtn = srsBar.locator('[data-srs-rating="good"]');
    await goodBtn.waitFor({ state: "visible" });
    await goodBtn.click();
    assert.equal(await srsBar.isHidden(), true, "#study-srs-bar should hide after rating");
    assert.match(
      (await page.locator("#study-due-queue").textContent()) || "",
      /No spaced-repetition cards due today/i,
    );

    await page.locator("#study-history summary").click();
    const badges = page.locator(".study-mastery-badge");
    await badges.first().waitFor({ state: "visible" });
    const badgeTexts = await badges.allTextContents();
    assert.ok(
      badgeTexts.some((t) => /\d+% acc · 0 due/.test(t)),
      `Expected updated mastery badge after SRS rating, got: ${badgeTexts.join(" | ")}`,
    );

    // 4. Export JSON, reject tampered import without clobbering state, then reset & import valid JSON cleanly
    const downloadPromise = page.waitForEvent("download");
    await page.locator("#study-export-btn").click();
    const download = await downloadPromise;
    const downloadPath = await download.path();
    assert.ok(downloadPath, "Expected exported study progress JSON download");
    const exportedRaw = readFileSync(downloadPath, "utf8");
    const exportedObj = JSON.parse(exportedRaw);
    assert.equal(exportedObj.schema, "christopia.studyProgress");
    assert.equal(exportedObj.version, 1);
    assert.equal("remember" in exportedObj, false);
    assert.equal(exportedObj.reviews[currentProblem.id]?.lastRating, "good");

    const historyCountBeforeBadImport = await page.locator("#study-log li").count();
    await page.locator("#study-import-file").setInputFiles({
      name: "tampered.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        '{"schema":"christopia.studyProgress","version":1,"__proto__":{"polluted":true}}',
        "utf8",
      ),
    });
    await page.waitForFunction(() =>
      /Import failed/i.test(document.getElementById("study-portability-status")?.textContent || ""),
    );
    assert.equal(
      await page.locator("#study-log li").count(),
      historyCountBeforeBadImport,
      "Failed import must leave existing state intact",
    );

    // Reset clears everything and keeps #study-remember unchecked
    await page.locator("#study-reset").click();
    assert.equal(await page.locator("#study-log li").count(), 0);
    assert.equal(await page.locator("#study-remember").isChecked(), false);

    // Valid import restores state in memory while honoring opt-in storage (localStorage remains null)
    await page.locator("#study-import-file").setInputFiles({
      name: "study-progress.json",
      mimeType: "application/json",
      buffer: Buffer.from(exportedRaw, "utf8"),
    });
    await page.waitForFunction(() =>
      /Imported .*Kept in memory/i.test(
        document.getElementById("study-portability-status")?.textContent || "",
      ),
    );
    assert.equal(
      await page.locator("#study-log li").count(),
      historyCountBeforeBadImport,
      "Valid import should restore recorded practice history",
    );
    assert.equal(
      await page.evaluate(() => window.localStorage.getItem("christopia.studyPlan.v1")),
      null,
      "Valid import must respect opt-in storage when #study-remember is unchecked",
    );

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();

  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch({ headless: true });
    try {
      await testOfflineStudyPlanAndPrivacyPersistence(browser, base);
      await testStudyPlanAiOptInAndIsolatedMockPayload(browser, base);
      await testPhaseAiSrsHintsToolsAndPortability(browser, base);
      await testPhone390TouchFit(browser, base);
      console.log(`study-plan.browser.mjs: all ${engine} study-plan checks passed.`);
    } finally {
      await browser.close();
    }
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
