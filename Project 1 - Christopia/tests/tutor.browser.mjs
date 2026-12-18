// Real Chromium Playwright test for offline Interactive Tutor guided practice,
// local-only voice lifecycle (synthetic mocks), and 390px phone layout.
// Uses shared helpers from tests/desktop.browser.mjs.
import assert from "node:assert/strict";
import {
  loadPlaywright,
  press,
  resolveEngine,
  withLoopbackBase,
} from "./desktop.browser.mjs";

function installRemoteOnlySpeechMock() {
  const calls = {
    speak: 0,
    cancel: 0,
    recognitionStart: 0,
  };
  window.__remoteSpeechCalls = calls;

  class MockUtterance {
    constructor(text) {
      this.text = text;
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    }
  }

  const remoteVoices = [
    {
      name: "Remote Cloud Voice",
      lang: "en-US",
      localService: false,
      voiceURI: "remote-cloud-1",
      default: true,
    },
  ];

  const synth = {
    getVoices: () => remoteVoices,
    speak: () => {
      calls.speak += 1;
    },
    cancel: () => {
      calls.cancel += 1;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  // Remote-only SpeechRecognition: intentionally omits `processLocally` on prototype.
  class RemoteOnlySpeechRecognition {
    start() {
      calls.recognitionStart += 1;
    }
    abort() {}
  }

  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    configurable: true,
    writable: true,
    value: MockUtterance,
  });
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    writable: true,
    value: synth,
  });
  Object.defineProperty(window, "SpeechRecognition", {
    configurable: true,
    writable: true,
    value: RemoteOnlySpeechRecognition,
  });
  try {
    delete window.webkitSpeechRecognition;
  } catch {
    Object.defineProperty(window, "webkitSpeechRecognition", {
      configurable: true,
      writable: true,
      value: undefined,
    });
  }
}

function installLocalSpeechMock() {
  const state = {
    speakCalls: [],
    cancelCalls: 0,
    recognitionStarts: 0,
    recognitionAborts: 0,
    activeRecognition: null,
    activeUtterance: null,
  };
  window.__speechMock = state;

  const voices = [
    // Place remote voice first to prove local-only filtering never selects voices[0].
    {
      name: "Remote Cloud Voice",
      lang: "en-US",
      localService: false,
      voiceURI: "remote-cloud-1",
      default: true,
    },
    {
      name: "Local System Voice",
      lang: "en-US",
      localService: true,
      voiceURI: "local-system-1",
      default: false,
    },
  ];

  class MockUtterance {
    constructor(text) {
      this.text = text;
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    }
  }

  const synthListeners = new Set();
  const synth = {
    getVoices: () => voices,
    speak: (utterance) => {
      state.speakCalls.push({
        text: utterance?.text ?? "",
        voiceName: utterance?.voice?.name ?? null,
        localService: utterance?.voice?.localService ?? null,
      });
      state.activeUtterance = utterance;
      utterance?.onstart?.();
    },
    cancel: () => {
      state.cancelCalls += 1;
      state.activeUtterance = null;
    },
    addEventListener: (type, fn) => {
      if (type === "voiceschanged" && typeof fn === "function") {
        synthListeners.add(fn);
      }
    },
    removeEventListener: (type, fn) => {
      if (type === "voiceschanged") {
        synthListeners.delete(fn);
      }
    },
  };

  class LocalSpeechRecognition {
    constructor() {
      this.continuous = false;
      this.interimResults = false;
      this.lang = "en-US";
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
    }
    start() {
      state.recognitionStarts += 1;
      state.activeRecognition = this;
    }
    abort() {
      state.recognitionAborts += 1;
      if (state.activeRecognition === this) {
        state.activeRecognition = null;
      }
      this.onend?.();
    }
  }
  LocalSpeechRecognition.prototype.processLocally = false;

  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    configurable: true,
    writable: true,
    value: MockUtterance,
  });
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    writable: true,
    value: synth,
  });
  Object.defineProperty(window, "SpeechRecognition", {
    configurable: true,
    writable: true,
    value: LocalSpeechRecognition,
  });
  Object.defineProperty(window, "webkitSpeechRecognition", {
    configurable: true,
    writable: true,
    value: LocalSpeechRecognition,
  });
}

async function testOfflineGuidedPracticeAndRemoteVoiceDisabled(browser, base) {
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
    const isLocal = reqUrl.startsWith(base.origin) || reqUrl.startsWith("data:") || reqUrl.startsWith("blob:");
    const isFontAsset = req.resourceType() === "font" || reqUrl.startsWith("https://fonts.gstatic.com/");
    if (!isLocal && !isFontAsset) {
      externalRequests.push(`${req.resourceType()}:${reqUrl}`);
    }
  });

  try {
    await page.addInitScript(installRemoteOnlySpeechMock);
    await page.goto(new URL("assistant.html", base).href, { waitUntil: "domcontentloaded" });

    // Offline mode active by default.
    const modeBadge = page.locator("#ai-mode-badge");
    await modeBadge.waitFor({ state: "visible" });
    assert.equal(await modeBadge.getAttribute("data-mode"), "offline");
    assert.equal((await modeBadge.textContent())?.trim(), "Offline Tutor");

    // Remote-only voice APIs must remain disabled.
    const voiceStatus = page.locator("#voice-status");
    assert.equal(await voiceStatus.getAttribute("data-state"), "unavailable");
    assert.equal((await voiceStatus.textContent())?.trim(), "Local-only voice unavailable");
    assert.equal(await page.locator("#voice-speak-btn").isDisabled(), true);
    assert.equal(await page.locator("#voice-stop-speak-btn").isDisabled(), true);
    assert.equal(await page.locator("#voice-dictate-btn").isDisabled(), true);

    // Produce an offline chat answer so lastAnswer is non-empty; remote-only TTS must still stay disabled.
    await page.locator("#chat-input").fill("What is BFS?");
    await page.locator("#chat-send-btn").click();
    await page.locator("#chat-log .chat-msg-assistant").nth(1).waitFor({ state: "visible" });
    assert.equal(await page.locator("#voice-speak-btn").isDisabled(), true);
    assert.equal(await page.locator("#voice-dictate-btn").isDisabled(), true);

    // Explain with Local AI must be blocked without explicit opt-in & connection.
    await page.locator("#tutor-explain-ai-btn").click();
    assert.match(
      (await page.locator("#assistant-error").textContent()) || "",
      /explicit opt-in/i,
    );

    // --- Interactive Guided Practice ---
    const topicSelect = page.locator("#tutor-topic-select");
    const optionValues = await topicSelect.locator("option").evaluateAll((opts) => opts.map((o) => o.value));
    assert.deepEqual(optionValues, ["all", "sorting", "graphs", "structures", "bigo", "matrices", "calculus"]);

    // 1. Select topic "graphs".
    await topicSelect.selectOption("graphs");
    assert.equal((await page.locator("#tutor-problem-counter").textContent())?.trim(), "Problem 1 of 3");
    assert.equal((await page.locator("#tutor-problem-title").textContent())?.trim(), "Unweighted Shortest Path");
    assert.equal((await page.locator("#tutor-problem-category").textContent())?.trim(), "algorithms");

    const answerInput = page.locator("#tutor-answer-input");
    const checkBtn = page.locator("#tutor-check-btn");
    const hintBtn = page.locator("#tutor-hint-btn");
    const hintsList = page.locator("#tutor-hints-list");
    const feedback = page.locator("#tutor-feedback");
    const progress = page.locator("#tutor-progress");

    // 2. Empty submit validation.
    await checkBtn.click();
    assert.equal(await feedback.isVisible(), true);
    assert.equal(await feedback.getAttribute("data-result"), "incorrect");
    assert.match((await feedback.textContent()) || "", /Please enter an answer/i);

    // 3. Wrong answer.
    await answerInput.fill("DFS");
    await checkBtn.click();
    assert.equal(await feedback.getAttribute("data-result"), "incorrect");
    assert.match((await feedback.textContent()) || "", /Not quite yet/i);
    assert.equal((await progress.textContent())?.trim(), "Solved: 0 · Streak: 0");

    // 4. Progressive hints.
    assert.equal(await hintsList.isHidden(), true);
    assert.equal((await hintBtn.textContent())?.trim(), "Hint (0/2)");
    await hintBtn.click();
    assert.equal(await hintsList.isVisible(), true);
    assert.equal(await hintsList.locator("li").count(), 1);
    assert.equal((await hintBtn.textContent())?.trim(), "Hint (1/2)");
    assert.equal(await hintBtn.isDisabled(), false);

    await hintBtn.click();
    assert.equal(await hintsList.locator("li").count(), 2);
    assert.equal((await hintBtn.textContent())?.trim(), "No More Hints");
    assert.equal(await hintBtn.isDisabled(), true);

    // 5. Correct answer.
    await answerInput.fill("BFS");
    await checkBtn.click();
    assert.equal(await feedback.getAttribute("data-result"), "correct");
    assert.match((await feedback.textContent()) || "", /Correct!/);
    assert.equal((await progress.textContent())?.trim(), "Solved: 1 · Streak: 1");

    // 6. Next problem resets input, hints, and feedback.
    await page.locator("#tutor-next-btn").click();
    assert.equal((await page.locator("#tutor-problem-counter").textContent())?.trim(), "Problem 2 of 3");
    assert.equal((await page.locator("#tutor-problem-title").textContent())?.trim(), "A* with Zero Heuristic");
    assert.equal(await answerInput.inputValue(), "");
    assert.equal(await hintsList.isHidden(), true);
    assert.equal(await feedback.isHidden(), true);
    assert.equal(await hintBtn.isDisabled(), false);
    assert.equal((await hintBtn.textContent())?.trim(), "Hint (0/2)");

    // 7. Topic switch to math ("matrices").
    await topicSelect.selectOption("matrices");
    assert.equal((await page.locator("#tutor-problem-category").textContent())?.trim(), "math");
    assert.notEqual((await page.locator("#tutor-problem-title").textContent())?.trim(), "A* with Zero Heuristic");

    const remoteCalls = await page.evaluate(() => window.__remoteSpeechCalls);
    assert.equal(remoteCalls.speak, 0, "Remote-only TTS must never be invoked");
    assert.equal(remoteCalls.recognitionStart, 0, "Remote-only STT must never be started");
    assert.deepEqual(externalRequests, [], `Unexpected external requests: ${externalRequests.join(", ")}`);
    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testLocalVoiceLifecycleAndSuspendCleanup(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);

  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  try {
    await page.addInitScript(installLocalSpeechMock);
    await page.goto(new URL("assistant.html", base).href, { waitUntil: "domcontentloaded" });

    const voiceStatus = page.locator("#voice-status");
    const speakBtn = page.locator("#voice-speak-btn");
    const stopSpeakBtn = page.locator("#voice-stop-speak-btn");
    const dictateBtn = page.locator("#voice-dictate-btn");
    const chatInput = page.locator("#chat-input");
    const chatMsgs = page.locator("#chat-log .chat-msg");

    await voiceStatus.waitFor({ state: "visible" });
    assert.equal(await voiceStatus.getAttribute("data-state"), "ready");
    assert.equal((await voiceStatus.textContent())?.trim(), "Local TTS + Dictation");
    assert.equal(await speakBtn.isDisabled(), true, "Speak stays disabled until an answer exists");
    assert.equal(await stopSpeakBtn.isDisabled(), true);
    assert.equal(await dictateBtn.isDisabled(), false);

    // Generate an offline answer so Speak Answer becomes enabled.
    await chatInput.fill("What is Dijkstra?");
    await page.locator("#chat-send-btn").click();
    await page.locator("#chat-log .chat-msg-assistant").nth(1).waitFor({ state: "visible" });
    assert.equal(await speakBtn.isDisabled(), false);

    // 1. Explicit Speak Answer -> must select localService === true voice, never remote voice.
    await speakBtn.click();
    assert.equal(await voiceStatus.getAttribute("data-state"), "speaking");
    assert.equal((await voiceStatus.textContent())?.trim(), "Speaking (local)");
    assert.equal(await stopSpeakBtn.isDisabled(), false);
    assert.equal(await speakBtn.isDisabled(), true);
    assert.equal(await dictateBtn.isDisabled(), true);

    const speakCalls = await page.evaluate(() => window.__speechMock.speakCalls);
    assert.equal(speakCalls.length, 1);
    assert.equal(speakCalls[0].voiceName, "Local System Voice");
    assert.equal(speakCalls[0].localService, true);

    // 2. Explicit Stop Speaking -> cancels synthesis and updates status.
    await stopSpeakBtn.click();
    assert.equal(await voiceStatus.getAttribute("data-state"), "stopped");
    assert.equal((await voiceStatus.textContent())?.trim(), "Stopped");
    assert.equal(await stopSpeakBtn.isDisabled(), true);
    assert.equal(await speakBtn.isDisabled(), false);
    assert.equal(await page.evaluate(() => window.__speechMock.cancelCalls), 2); // 1 pre-speak cancel + 1 stop cancel

    // 3. Dictation -> sets processLocally = true, inserts transcript into #chat-input, does NOT auto-send.
    const msgCountBeforeDictation = await chatMsgs.count();
    await dictateBtn.click();
    assert.equal(await voiceStatus.getAttribute("data-state"), "listening");
    assert.equal((await voiceStatus.textContent())?.trim(), "Listening (local)");
    assert.equal((await dictateBtn.textContent())?.trim(), "Stop Dictation");

    const recognitionProps = await page.evaluate(() => {
      const rec = window.__speechMock.activeRecognition;
      return {
        starts: window.__speechMock.recognitionStarts,
        processLocally: rec?.processLocally,
      };
    });
    assert.equal(recognitionProps.starts, 1);
    assert.equal(recognitionProps.processLocally, true);

    await page.evaluate(() => {
      const rec = window.__speechMock.activeRecognition;
      rec.onresult?.({
        results: [[{ transcript: "Explain merge sort" }]],
      });
    });

    assert.equal(await chatInput.inputValue(), "Explain merge sort");
    assert.equal(
      await chatMsgs.count(),
      msgCountBeforeDictation,
      "Dictation must populate input without auto-sending",
    );

    // 4. Suspend cleanup while listening -> aborts recognition and updates status.
    await page.evaluate(() => window.christopiaSuspend());
    assert.equal(await page.evaluate(() => window.__speechMock.recognitionAborts), 1);
    assert.equal(await voiceStatus.getAttribute("data-state"), "stopped");
    assert.equal((await voiceStatus.textContent())?.trim(), "Stopped on minimize");
    assert.equal((await dictateBtn.textContent())?.trim(), "Dictate");

    // 5. Suspend cleanup while speaking -> cancels synthesis and resets buttons.
    await speakBtn.click();
    assert.equal(await voiceStatus.getAttribute("data-state"), "speaking");
    const cancelBeforeSuspend = await page.evaluate(() => window.__speechMock.cancelCalls);
    await page.evaluate(() => window.christopiaSuspend());
    assert.equal(
      await page.evaluate(() => window.__speechMock.cancelCalls),
      cancelBeforeSuspend + 1,
    );
    assert.equal(await voiceStatus.getAttribute("data-state"), "stopped");
    assert.equal((await voiceStatus.textContent())?.trim(), "Stopped on minimize");
    assert.equal(await stopSpeakBtn.isDisabled(), true);
    assert.equal(await speakBtn.isDisabled(), false);

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function testPhone390NoOverflow(browser, base) {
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
    await page.addInitScript(installLocalSpeechMock);
    await page.goto(new URL("assistant.html", base).href, { waitUntil: "domcontentloaded" });
    await page.locator("#tutor-panel").waitFor({ state: "visible" });

    // Exercise tutor interactions with touch press() helper.
    await page.locator("#tutor-topic-select").selectOption("sorting");
    await press(page.locator("#tutor-hint-btn"), true);
    await page.locator("#tutor-answer-input").fill("O(n log n)");
    await press(page.locator("#tutor-check-btn"), true);
    assert.equal(await page.locator("#tutor-feedback").getAttribute("data-result"), "correct");
    await press(page.locator("#tutor-next-btn"), true);

    const layout = await page.evaluate(() => {
      const doc = document.documentElement;
      const tutorPanel = document.getElementById("tutor-panel")?.getBoundingClientRect();
      const voiceStatus = document.getElementById("voice-status")?.getBoundingClientRect();
      const chatWin = document.getElementById("assistant-chat")?.getBoundingClientRect();
      return {
        scrollWidth: doc.scrollWidth,
        innerWidth: window.innerWidth,
        tutorRight: tutorPanel ? tutorPanel.right : 0,
        voiceRight: voiceStatus ? voiceStatus.right : 0,
        chatRight: chatWin ? chatWin.right : 0,
      };
    });

    assert.ok(
      layout.scrollWidth <= layout.innerWidth,
      `390px horizontal overflow: scrollWidth=${layout.scrollWidth} > innerWidth=${layout.innerWidth}`,
    );
    assert.ok(layout.tutorRight <= 390.5, `#tutor-panel exceeds 390px: right=${layout.tutorRight}`);
    assert.ok(layout.voiceRight <= 390.5, `#voice-status exceeds 390px: right=${layout.voiceRight}`);
    assert.ok(layout.chatRight <= 390.5, `#assistant-chat exceeds 390px: right=${layout.chatRight}`);
    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
  } finally {
    await context.close();
  }
}

async function main() {
  const playwright = loadPlaywright();
  const engine = resolveEngine();

  await withLoopbackBase(async (base) => {
    const browser = await playwright[engine].launch();
    try {
      await testOfflineGuidedPracticeAndRemoteVoiceDisabled(browser, base);
      await testLocalVoiceLifecycleAndSuspendCleanup(browser, base);
      await testPhone390NoOverflow(browser, base);
      console.log(`tutor.browser.mjs: all ${engine} offline tutor, voice lifecycle, and 390px checks passed.`);
    } finally {
      await browser.close();
    }
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
