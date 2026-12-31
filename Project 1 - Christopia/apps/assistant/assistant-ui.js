// Christopia Assistant UI controller.
// Standalone & embedded (iframe) compatible, offline-first, memory-only Home token,
// rechecks selected Drive sources on every submission, no stale responses after deselect/disconnect,
// local-only voice controls with explicit activation, and action preview integration.

import { listSources, searchSources, offlineTutor, askModel } from "./assistant-core.js";
import { loadStylesheetOnce } from "../../core/networking/vendor-loader.js";
import { isLoopbackHostname, validateToken } from "../../shared/utilities/guards.js";
import {
  listTutorTopics,
  createTutorSession,
  buildTutorExplanationPrompt,
  buildTutorDriveQuery,
  getCanonicalTutorSolution,
} from "./assistant-tutor.js";

const ASSISTANT_ACTIONS_CSS_URL = new URL("./assistant-actions.css", import.meta.url).href;
const STUDY_PLAN_CSS_URL = new URL("./study-plan.css", import.meta.url).href;

function validateLoopbackUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new Error("Home Server URL must be a non-empty loopback URL.");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Home Server URL is not a valid URL.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Home Server URL must not contain embedded credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("Home Server URL must not contain query parameters or fragments.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Home Server URL must use http:// or https://.");
  }
  if (!isLoopbackHostname(parsed.hostname)) {
    throw new Error("Home Server URL must use a loopback host (localhost, 127.x.y.z, or [::1]).");
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export function initAssistantUI() {
  const mascotToggleBtn = document.getElementById("toggle-mascot");
  const mascotStage = document.getElementById("mascot-stage");
  const mascotCaption = document.getElementById("mascot-caption");

  const aiConnectForm = document.getElementById("ai-connect-form");
  const aiBaseUrlInput = document.getElementById("ai-base-url");
  const aiTokenInput = document.getElementById("ai-token");
  const aiOptInCheckbox = document.getElementById("ai-opt-in");
  const aiConnectBtn = document.getElementById("ai-connect-btn");
  const aiDisconnectBtn = document.getElementById("ai-disconnect-btn");
  const aiModeBadge = document.getElementById("ai-mode-badge");

  const refreshSourcesBtn = document.getElementById("refresh-sources-btn");
  const clearSourcesBtn = document.getElementById("clear-sources-btn");
  const sourcesSummary = document.getElementById("sources-summary");
  const sourcesList = document.getElementById("sources-list");

  const voiceStatusEl = document.getElementById("voice-status");
  const voiceSpeakBtn = document.getElementById("voice-speak-btn");
  const voiceStopSpeakBtn = document.getElementById("voice-stop-speak-btn");
  const voiceDictateBtn = document.getElementById("voice-dictate-btn");

  const actionsRoot = document.getElementById("assistant-actions-root");
  const studyPlanRoot = document.getElementById("study-plan");
  const studyProgressEl = document.getElementById("study-progress");

  const notifyEl = document.getElementById("assistant-notify");
  const errorEl = document.getElementById("assistant-error");
  const chatLog = document.getElementById("chat-log");
  const citedExcerptsEl = document.getElementById("cited-excerpts");
  const excerptsCountEl = document.getElementById("excerpts-count");
  const chatForm = document.getElementById("chat-form");
  const chatInput = document.getElementById("chat-input");
  const chatSendBtn = document.getElementById("chat-send-btn");
  const chatCancelBtn = document.getElementById("chat-cancel-btn");
  const chatClearBtn = document.getElementById("chat-clear-btn");

  const statusModeEl = document.getElementById("status-mode");
  const statusSourcesEl = document.getElementById("status-sources");
  const statusVoiceEl = document.getElementById("status-voice");

  const tutorTopicSelect = document.getElementById("tutor-topic-select");
  const tutorProgressEl = document.getElementById("tutor-progress");
  const tutorCounterEl = document.getElementById("tutor-problem-counter");
  const tutorTitleEl = document.getElementById("tutor-problem-title");
  const tutorDifficultyEl = document.getElementById("tutor-problem-difficulty");
  const tutorCategoryEl = document.getElementById("tutor-problem-category");
  const tutorPromptEl = document.getElementById("tutor-problem-prompt");
  const tutorHintsList = document.getElementById("tutor-hints-list");
  const tutorForm = document.getElementById("tutor-form");
  const tutorAnswerInput = document.getElementById("tutor-answer-input");
  const tutorCheckBtn = document.getElementById("tutor-check-btn");
  const tutorHintBtn = document.getElementById("tutor-hint-btn");
  const tutorRevealBtn = document.getElementById("tutor-reveal-btn");
  const tutorNextBtn = document.getElementById("tutor-next-btn");
  const tutorExplainAiBtn = document.getElementById("tutor-explain-ai-btn");
  const tutorFeedbackEl = document.getElementById("tutor-feedback");
  const tutorToolLinksEl = document.getElementById("tutor-tool-links");

  if (!chatForm || !chatLog || !sourcesList) return null;

  const lifecycleAc = new AbortController();
  const listenerOpts = { signal: lifecycleAc.signal };

  // Memory-only Home AI session state (never persisted).
  let homeConnected = false;
  let homeBaseUrl = "";
  let homeToken = "";

  // Request & state generation to prevent stale async updates after deselect/disconnect.
  let requestGen = 0;
  let activeRequestAc = null;
  let isBusy = false;
  let cleanedUp = false;

  // Source & answer state.
  let availableSources = [];
  const selectedIds = new Set();
  let lastAnswer = "";

  // Voice state (local-only, explicit activation, no remote fallback).
  let localVoices = [];
  let activeRecognition = null;
  let isListening = false;
  let isSpeaking = false;
  let voiceStopReason = "";
  let actionsHandle = null;
  let studyPlanHandle = null;
  let revealedSolution = null;
  const tutorSession = tutorForm ? createTutorSession({ topic: "all" }) : null;

  function createToolAnchor(className, tool, prefix) {
    if (!tool || typeof tool.name !== "string" || !tool.name) return null;
    if (typeof tool.href !== "string" || !/^[a-z0-9][a-z0-9/_.-]*\.html(?:[?#][a-z0-9=&_%+-]*)?$/i.test(tool.href)) {
      return null;
    }
    const a = document.createElement("a");
    a.className = className;
    a.href = tool.href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = `${prefix} ${tool.name}`;
    if (tool.summary) a.title = tool.summary;
    return a;
  }

  function notify(message) {
    if (!notifyEl) return;
    const text = typeof message === "string" ? message.trim() : "";
    if (!text) {
      notifyEl.textContent = "";
      notifyEl.hidden = true;
      return;
    }
    notifyEl.textContent = text;
    notifyEl.hidden = false;
  }

  function setError(message) {
    if (!errorEl) return;
    errorEl.textContent = message ? String(message) : "";
  }

  function getSelectedIds() {
    return Array.from(selectedIds);
  }

  function getLastAnswer() {
    return lastAnswer;
  }

  function invalidateInFlight() {
    requestGen += 1;
    if (activeRequestAc) {
      try {
        activeRequestAc.abort();
      } catch {
        // Ignore abort errors on settled controllers.
      }
      activeRequestAc = null;
    }
    setBusy(false);
  }

  function setBusy(busy) {
    isBusy = busy;
    if (chatSendBtn) chatSendBtn.disabled = busy;
    if (chatCancelBtn) chatCancelBtn.disabled = !busy;
    if (tutorExplainAiBtn) tutorExplainAiBtn.disabled = busy;
  }

  function updateModeUI() {
    const modeLabel = homeConnected ? "Local Home AI" : "Offline Tutor";
    if (aiModeBadge) {
      aiModeBadge.textContent = modeLabel;
      aiModeBadge.dataset.mode = homeConnected ? "online" : "offline";
    }
    if (aiDisconnectBtn) aiDisconnectBtn.disabled = !homeConnected;
    if (aiConnectBtn) aiConnectBtn.textContent = homeConnected ? "Reconnect" : "Connect";
    if (statusModeEl) statusModeEl.textContent = `Mode: ${modeLabel}`;
    if (mascotCaption) {
      mascotCaption.textContent = homeConnected
        ? "Connected to Local Home AI (memory token only)."
        : "Ready for offline math & CS tutoring or cited Drive search.";
    }
  }

  function updateSourcesSummary() {
    const count = selectedIds.size;
    const label = count === 1 ? "1 source selected" : `${count} sources selected`;
    if (sourcesSummary) sourcesSummary.textContent = label;
    if (statusSourcesEl) statusSourcesEl.textContent = `Sources: ${count} selected`;
    if (clearSourcesBtn) clearSourcesBtn.disabled = count === 0;
  }

  function renderCitedExcerpts(excerpts) {
    if (!citedExcerptsEl) return;
    citedExcerptsEl.replaceChildren();

    if (!Array.isArray(excerpts) || excerpts.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "No cited excerpts for the current answer.";
      citedExcerptsEl.append(empty);
      if (excerptsCountEl) excerptsCountEl.textContent = "None";
      return;
    }

    if (excerptsCountEl) {
      excerptsCountEl.textContent = `${excerpts.length} excerpt${excerpts.length === 1 ? "" : "s"}`;
    }

    for (const ex of excerpts) {
      const card = document.createElement("article");
      card.className = "excerpt-card";

      const head = document.createElement("header");
      head.className = "excerpt-card-head";

      const title = document.createElement("strong");
      title.textContent = ex.name || ex.id;

      const citeTag = document.createElement("span");
      citeTag.textContent = `cite:${ex.id}`;

      const body = document.createElement("pre");
      body.className = "excerpt-card-body";
      body.textContent = ex.text;

      head.append(title, citeTag);
      card.append(head, body);
      citedExcerptsEl.append(card);
    }
  }

  function appendChatMessage({ role, badge, text, citations = [], isRefusal = false, tool = null }) {
    const article = document.createElement("article");
    article.className = `chat-msg ${role === "user" ? "chat-msg-user" : "chat-msg-assistant"}${
      isRefusal ? " chat-msg-refusal" : ""
    }`;

    const meta = document.createElement("header");
    meta.className = "chat-msg-meta";

    const who = document.createElement("strong");
    who.textContent = role === "user" ? "You" : "Assistant";

    const tag = document.createElement("span");
    tag.textContent = badge || "";

    meta.append(who, tag);

    const body = document.createElement("p");
    body.className = "chat-msg-text";
    body.textContent = text;

    article.append(meta, body);

    if (Array.isArray(citations) && citations.length > 0) {
      const citeRow = document.createElement("div");
      citeRow.className = "chat-msg-citations";
      for (const cid of citations) {
        const chip = document.createElement("span");
        chip.className = "citation-chip";
        chip.textContent = `cite:${cid}`;
        citeRow.append(chip);
      }
      article.append(citeRow);
    }

    const chip = createToolAnchor("chat-tool-chip", tool, "Try in");
    if (chip) article.append(chip);

    chatLog.append(article);
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function clearStaleGroundedState() {
    lastAnswer = "";
    renderCitedExcerpts([]);
    updateVoiceControls();
  }

  function renderSourcesList() {
    sourcesList.replaceChildren();
    if (availableSources.length === 0) {
      const li = document.createElement("li");
      li.className = "empty-state";
      li.textContent = "No eligible Drive documents found. Create notes or lab records in Drive.";
      sourcesList.append(li);
      updateSourcesSummary();
      return;
    }

    for (const src of availableSources) {
      const li = document.createElement("li");
      li.className = "source-item";

      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = src.id;
      checkbox.checked = selectedIds.has(src.id);

      checkbox.addEventListener(
        "change",
        () => {
          invalidateInFlight();
          if (checkbox.checked) {
            selectedIds.add(src.id);
          } else {
            selectedIds.delete(src.id);
            clearStaleGroundedState();
            notify(`Deselected "${src.name}". Previous cited excerpts cleared.`);
          }
          updateSourcesSummary();
        },
        listenerOpts,
      );

      const nameSpan = document.createElement("span");
      nameSpan.className = "source-item-name";
      nameSpan.textContent = src.name;
      nameSpan.title = src.name;

      const typeTag = document.createElement("span");
      typeTag.className = "source-type-tag";
      typeTag.textContent = src.type;

      label.append(checkbox, nameSpan);
      li.append(label, typeTag);
      sourcesList.append(li);
    }

    updateSourcesSummary();
  }

  let sourcesGen = 0;

  async function refreshSources() {
    const gen = requestGen;
    const sGen = ++sourcesGen;
    try {
      const list = await listSources();
      if (cleanedUp || gen !== requestGen || sGen !== sourcesGen) return;
      availableSources = list;
      const validSet = new Set(list.map((s) => s.id));
      let removedAny = false;
      for (const id of Array.from(selectedIds)) {
        if (!validSet.has(id)) {
          selectedIds.delete(id);
          removedAny = true;
        }
      }
      if (removedAny) {
        clearStaleGroundedState();
      }
      renderSourcesList();
    } catch (err) {
      if (cleanedUp || gen !== requestGen || sGen !== sourcesGen) return;
      setError(err?.message || "Failed to load Drive sources.");
    }
  }

  function disconnectHomeAI({ silent = false } = {}) {
    invalidateInFlight();
    homeConnected = false;
    homeBaseUrl = "";
    homeToken = "";
    if (aiTokenInput) aiTokenInput.value = "";
    if (aiOptInCheckbox) aiOptInCheckbox.checked = false;
    studyPlanHandle?.onHomeAIDisconnect?.();
    clearStaleGroundedState();
    updateModeUI();
    if (!silent) {
      notify("Disconnected from Local Home AI. Memory token cleared.");
    }
  }

  function connectHomeAI(event) {
    event.preventDefault();
    setError("");
    const rawToken = aiTokenInput?.value ?? "";
    if (aiTokenInput) aiTokenInput.value = "";
    try {
      if (!aiOptInCheckbox?.checked) {
        throw new Error("Please check the explicit opt-in box to enable Local Home AI.");
      }
      const normalizedUrl = validateLoopbackUrl(aiBaseUrlInput?.value ?? "");
      if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
        throw new Error("Bearer token is required (stored in memory only).");
      }
      const cleanToken = validateToken(rawToken);
      invalidateInFlight();
      studyPlanHandle?.onHomeAIDisconnect?.();
      homeBaseUrl = normalizedUrl;
      homeToken = cleanToken;
      homeConnected = true;
      updateModeUI();
      notify(`Connected to Local Home AI at ${homeBaseUrl} (memory token only).`);
    } catch (err) {
      invalidateInFlight();
      homeConnected = false;
      homeBaseUrl = "";
      homeToken = "";
      studyPlanHandle?.onHomeAIDisconnect?.();
      clearStaleGroundedState();
      updateModeUI();
      setError(err?.message || "Could not connect to Local Home AI.");
    }
  }

  async function handleChatSubmit(event) {
    event.preventDefault();
    setError("");
    notify("");

    const question = chatInput?.value.trim() ?? "";
    if (!question) {
      setError("Please enter a question.");
      chatInput?.focus();
      return;
    }

    invalidateInFlight();
    const controller = new AbortController();
    activeRequestAc = controller;
    const gen = ++requestGen;
    const submittedIds = getSelectedIds();

    appendChatMessage({
      role: "user",
      badge: submittedIds.length > 0 ? `${submittedIds.length} source(s)` : "General",
      text: question,
    });
    if (chatInput) chatInput.value = "";
    renderCitedExcerpts([]);
    setBusy(true);

    try {
      let excerpts = [];

      // Always recheck selected Drive sources fresh on submission.
      if (submittedIds.length > 0) {
        try {
          excerpts = await searchSources(question, submittedIds);
        } catch (err) {
          if (cleanedUp || gen !== requestGen || controller.signal.aborted) return;
          lastAnswer = "";
          renderCitedExcerpts([]);
          updateVoiceControls();
          setError(err?.message || "Selected Drive source check failed.");
          await refreshSources();
          return;
        }

        if (cleanedUp || gen !== requestGen || controller.signal.aborted) return;

        // No answer when selected sources have no match.
        if (excerpts.length === 0) {
          lastAnswer = "";
          renderCitedExcerpts([]);
          updateVoiceControls();
          appendChatMessage({
            role: "assistant",
            badge: "No Source Match",
            text: "No matching excerpts were found in the selected Drive sources for your question. No answer was generated.",
            isRefusal: true,
          });
          return;
        }
      }

      if (homeConnected) {
        const result = await askModel({
          baseUrl: homeBaseUrl,
          token: homeToken,
          question,
          excerpts,
          signal: controller.signal,
        });

        if (cleanedUp || gen !== requestGen || controller.signal.aborted) return;

        const isGroundedRefusal = submittedIds.length > 0 && result.citations.length === 0;
        if (isGroundedRefusal) {
          lastAnswer = "";
          renderCitedExcerpts([]);
          appendChatMessage({
            role: "assistant",
            badge: "Local Home AI (Refusal)",
            text: result.answer,
            isRefusal: true,
          });
        } else {
          lastAnswer = result.answer;
          const citedSet = new Set(result.citations);
          const citedExcerpts =
            citedSet.size > 0 ? excerpts.filter((ex) => citedSet.has(ex.id)) : [];
          renderCitedExcerpts(citedExcerpts);
          appendChatMessage({
            role: "assistant",
            badge: "Local Home AI",
            text: result.answer,
            citations: result.citations,
          });
        }
      } else if (submittedIds.length > 0) {
        const summaryLines = excerpts.map(
          (ex) => `• ${ex.name} (cite:${ex.id}): ${ex.text.slice(0, 180)}${ex.text.length > 180 ? "…" : ""}`,
        );
        const answer = `Found ${excerpts.length} matching Drive excerpt${excerpts.length === 1 ? "" : "s"} (Offline Tutor mode — connect Local Home AI for synthesis):\n\n${summaryLines.join("\n")}`;
        lastAnswer = answer;
        renderCitedExcerpts(excerpts);
        appendChatMessage({
          role: "assistant",
          badge: "Offline Drive Excerpts",
          text: answer,
          citations: excerpts.map((ex) => ex.id),
        });
      } else {
        const answer = offlineTutor(question);
        lastAnswer = answer;
        renderCitedExcerpts([]);
        appendChatMessage({
          role: "assistant",
          badge: "Offline Tutor",
          text: answer,
          tool: studyPlanHandle?.getContextualToolForQuery?.(question) || null,
        });
      }

      updateVoiceControls();
    } catch (err) {
      if (cleanedUp || gen !== requestGen || controller.signal.aborted || err?.name === "AbortError") {
        return;
      }
      if (err?.status === 401) {
        disconnectHomeAI({ silent: true });
        setError("Local Home AI authentication failed (401 Unauthorized). Disconnected and cleared memory token.");
        return;
      }
      lastAnswer = "";
      renderCitedExcerpts([]);
      updateVoiceControls();
      setError(err?.message || "Assistant request failed.");
    } finally {
      if (gen === requestGen) {
        activeRequestAc = null;
        setBusy(false);
      }
    }
  }

  // ---------- Interactive Tutor (100% local practice, guarded AI explanation) ----------
  function renderTutorToolLinks(problem) {
    if (!tutorToolLinksEl) return;
    tutorToolLinksEl.replaceChildren();
    const tools = studyPlanHandle?.getContextualTools?.(problem.topic, problem.id);
    if (!Array.isArray(tools) || tools.length === 0) {
      tutorToolLinksEl.hidden = true;
      return;
    }
    for (const tool of tools) {
      const link = createToolAnchor("tutor-tool-link", tool, "Open in");
      if (!link) continue;
      tutorToolLinksEl.append(link);
      const copyPayload = tool.copyText || tool.workedExample || "";
      if (copyPayload) {
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "tutor-copy-btn";
        copyBtn.textContent = "Copy example";
        copyBtn.dataset.copyText = copyPayload;
        copyBtn.dataset.toolName = tool.name;
        tutorToolLinksEl.append(copyBtn);
      }
    }
    tutorToolLinksEl.hidden = tutorToolLinksEl.children.length === 0;
  }

  function renderTutorState() {
    if (!tutorSession) return;
    const state = tutorSession.getState();
    if (!state.solutionRevealed || (revealedSolution && revealedSolution.id !== state.problem.id)) {
      revealedSolution = null;
    }

    if (tutorProgressEl) {
      tutorProgressEl.textContent = `Solved: ${state.solvedCount} · Streak: ${state.streak}`;
    }
    if (tutorCounterEl) {
      tutorCounterEl.textContent = `Problem ${state.problemIndex + 1} of ${state.problemCount}`;
    }
    if (tutorTitleEl) tutorTitleEl.textContent = state.problem.title;
    if (tutorDifficultyEl) {
      const diff = studyPlanHandle?.getDifficultyInfo?.(state.problem.id);
      if (diff?.label) {
        tutorDifficultyEl.textContent = diff.label;
        tutorDifficultyEl.dataset.tier = String(diff.tier || "");
        tutorDifficultyEl.hidden = false;
      } else {
        tutorDifficultyEl.textContent = "";
        delete tutorDifficultyEl.dataset.tier;
        tutorDifficultyEl.hidden = true;
      }
    }
    if (tutorCategoryEl) tutorCategoryEl.textContent = state.problem.category;
    if (tutorPromptEl) tutorPromptEl.textContent = state.problem.prompt;
    if (tutorAnswerInput) {
      tutorAnswerInput.placeholder = state.problem.placeholder || "Enter your answer...";
    }

    if (tutorHintsList) {
      tutorHintsList.replaceChildren();
      if (state.hints.length > 0) {
        for (const hintText of state.hints) {
          const li = document.createElement("li");
          li.textContent = hintText;
          tutorHintsList.append(li);
        }
        tutorHintsList.hidden = false;
      } else {
        tutorHintsList.hidden = true;
      }
    }

    if (tutorHintBtn) {
      tutorHintBtn.disabled = !state.hasMoreHints;
      tutorHintBtn.textContent = state.hasMoreHints
        ? `Hint (${state.hintsRevealed}/${state.problem.totalHints})`
        : "No More Hints";
    }

    if (tutorRevealBtn) {
      const ladder = studyPlanHandle?.getHintLadderInfo?.(
        state.problem,
        state.hintsRevealed,
        state.attempts,
      );
      const fallbackCanReveal =
        state.hintsRevealed >= state.problem.totalHints || (!state.solved && state.attempts >= 2);
      const canReveal =
        ladder && ladder.totalHints === state.problem.totalHints
          ? Boolean(ladder.canRevealSolution)
          : fallbackCanReveal;

      if (state.solved) {
        tutorRevealBtn.hidden = true;
        tutorRevealBtn.disabled = true;
      } else if (state.solutionRevealed) {
        tutorRevealBtn.hidden = false;
        tutorRevealBtn.disabled = true;
        tutorRevealBtn.textContent = "Solution Revealed";
      } else if (canReveal) {
        tutorRevealBtn.hidden = false;
        tutorRevealBtn.disabled = false;
        tutorRevealBtn.textContent = "Reveal Solution";
      } else {
        tutorRevealBtn.hidden = true;
        tutorRevealBtn.disabled = true;
        tutorRevealBtn.textContent = "Reveal Solution";
      }
    }

    if (tutorFeedbackEl) {
      if (state.lastResult === "correct" && state.lastFeedback) {
        tutorFeedbackEl.textContent = state.lastFeedback;
        tutorFeedbackEl.dataset.result = "correct";
        tutorFeedbackEl.hidden = false;
      } else if (revealedSolution) {
        tutorFeedbackEl.textContent = `Worked Solution: ${revealedSolution.answer} — ${revealedSolution.explanation}`;
        tutorFeedbackEl.dataset.result = "revealed";
        tutorFeedbackEl.hidden = false;
      } else if (state.lastFeedback) {
        tutorFeedbackEl.textContent = state.lastFeedback;
        tutorFeedbackEl.dataset.result = state.lastResult || "";
        tutorFeedbackEl.hidden = false;
      } else {
        tutorFeedbackEl.textContent = "";
        delete tutorFeedbackEl.dataset.result;
        tutorFeedbackEl.hidden = true;
      }
    }

    renderTutorToolLinks(state.problem);
  }

  function populateTutorTopics() {
    if (!tutorTopicSelect) return;
    tutorTopicSelect.replaceChildren();
    for (const topic of listTutorTopics()) {
      const opt = document.createElement("option");
      opt.value = topic.id;
      opt.textContent = topic.label;
      tutorTopicSelect.append(opt);
    }
  }

  async function explainTutorWithAI() {
    if (!tutorSession) return;
    setError("");
    notify("");

    if (!homeConnected || !aiOptInCheckbox?.checked) {
      setError(
        "Connect Local Home AI with explicit opt-in first to request an AI explanation.",
      );
      return;
    }

    const state = tutorSession.getState();

    invalidateInFlight();
    const controller = new AbortController();
    activeRequestAc = controller;
    const gen = ++requestGen;
    const submittedIds = getSelectedIds();

    appendChatMessage({
      role: "user",
      badge: `Tutor Explain${submittedIds.length > 0 ? ` · ${submittedIds.length} source(s)` : ""}`,
      text: `Explain: ${state.problem.title} — ${state.problem.prompt}`,
    });
    renderCitedExcerpts([]);
    setBusy(true);

    try {
      let excerpts = [];
      let modelQuestion = "";
      if (submittedIds.length > 0) {
        modelQuestion = buildTutorDriveQuery(state.problem);
        try {
          excerpts = await searchSources(modelQuestion, submittedIds);
        } catch (err) {
          if (cleanedUp || gen !== requestGen || controller.signal.aborted) return;
          lastAnswer = "";
          renderCitedExcerpts([]);
          updateVoiceControls();
          setError(err?.message || "Selected Drive source check failed.");
          await refreshSources();
          return;
        }

        if (cleanedUp || gen !== requestGen || controller.signal.aborted) return;

        if (excerpts.length === 0) {
          lastAnswer = "";
          renderCitedExcerpts([]);
          updateVoiceControls();
          appendChatMessage({
            role: "assistant",
            badge: "No Source Match",
            text: "No matching excerpts were found in the selected Drive sources for this tutor explanation. No answer was generated.",
            isRefusal: true,
          });
          return;
        }
      } else {
        modelQuestion = buildTutorExplanationPrompt(state.problem, {
          userAnswer: tutorAnswerInput?.value ?? "",
          hintsRevealed: state.hintsRevealed,
          solved: state.solved,
        });
      }

      const result = await askModel({
        baseUrl: homeBaseUrl,
        token: homeToken,
        question: modelQuestion,
        excerpts,
        signal: controller.signal,
      });

      if (cleanedUp || gen !== requestGen || controller.signal.aborted) return;

      const isGroundedRefusal = submittedIds.length > 0 && result.citations.length === 0;
      if (isGroundedRefusal) {
        lastAnswer = "";
        renderCitedExcerpts([]);
        appendChatMessage({
          role: "assistant",
          badge: "Local Home AI (Refusal)",
          text: result.answer,
          isRefusal: true,
        });
      } else {
        lastAnswer = result.answer;
        const citedSet = new Set(result.citations);
        const citedExcerpts =
          citedSet.size > 0 ? excerpts.filter((ex) => citedSet.has(ex.id)) : [];
        renderCitedExcerpts(citedExcerpts);
        appendChatMessage({
          role: "assistant",
          badge: "Local Home AI · Tutor Explanation",
          text: result.answer,
          citations: result.citations,
        });
        if (submittedIds.length === 0) {
          const authoritative = getCanonicalTutorSolution(state.problem.id);
          if (authoritative) {
            appendChatMessage({
              role: "assistant",
              badge: "Authoritative Local Solution",
              text: `Answer: ${authoritative.answer}\n${authoritative.explanation}`,
            });
          }
        }
      }
      updateVoiceControls();
    } catch (err) {
      if (cleanedUp || gen !== requestGen || controller.signal.aborted || err?.name === "AbortError") {
        return;
      }
      if (err?.status === 401) {
        disconnectHomeAI({ silent: true });
        setError("Local Home AI authentication failed (401 Unauthorized). Disconnected and cleared memory token.");
        return;
      }
      lastAnswer = "";
      renderCitedExcerpts([]);
      updateVoiceControls();
      setError(err?.message || "Tutor AI explanation request failed.");
    } finally {
      if (gen === requestGen) {
        activeRequestAc = null;
        setBusy(false);
      }
    }
  }

  // ---------- Local-only voice controls (explicit activation, no remote fallback) ----------
  function refreshLocalVoices() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      localVoices = [];
      return;
    }
    try {
      const voices = window.speechSynthesis.getVoices() || [];
      localVoices = voices.filter((v) => v && v.localService === true);
    } catch {
      localVoices = [];
    }
  }

  function hasLocalRecognition() {
    if (typeof window === "undefined") return false;
    const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (typeof RecognitionCtor !== "function") return false;
    // Refuse remote-only speech recognition fallback: require local processing support.
    return Boolean(
      RecognitionCtor.prototype && "processLocally" in RecognitionCtor.prototype,
    );
  }

  function updateVoiceControls() {
    refreshLocalVoices();
    const ttsReady = localVoices.length > 0 && typeof window.SpeechSynthesisUtterance === "function";
    const sttReady = hasLocalRecognition();

    if (voiceSpeakBtn) {
      voiceSpeakBtn.disabled = !ttsReady || !lastAnswer || isSpeaking || isListening;
    }
    if (voiceStopSpeakBtn) {
      voiceStopSpeakBtn.disabled = !isSpeaking;
    }
    if (voiceDictateBtn) {
      voiceDictateBtn.disabled = !sttReady || isSpeaking;
      voiceDictateBtn.textContent = isListening ? "Stop Dictation" : "Dictate";
    }

    let state = "unavailable";
    let summary = "Local-only voice unavailable";
    if (isSpeaking) {
      state = "speaking";
      summary = "Speaking (local)";
    } else if (isListening) {
      state = "listening";
      summary = "Listening (local)";
    } else if (voiceStopReason) {
      state = "stopped";
      summary = voiceStopReason;
    } else if (ttsReady && sttReady) {
      state = "ready";
      summary = "Local TTS + Dictation";
    } else if (ttsReady) {
      state = "ready";
      summary = "Local TTS ready";
    } else if (sttReady) {
      state = "ready";
      summary = "Local Dictation ready";
    }

    if (voiceStatusEl) {
      voiceStatusEl.textContent = summary;
      voiceStatusEl.dataset.state = state;
    }
    if (statusVoiceEl) statusVoiceEl.textContent = `Voice: ${summary}`;
  }

  function speakLastAnswer() {
    if (!lastAnswer) return;
    refreshLocalVoices();
    if (
      localVoices.length === 0 ||
      localVoices[0]?.localService !== true ||
      typeof window.SpeechSynthesisUtterance !== "function"
    ) {
      setError("No local-only speech synthesis voice is available on this device.");
      updateVoiceControls();
      return;
    }
    if (isListening) {
      stopDictation({ silent: true });
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(lastAnswer);
      utterance.voice = localVoices[0];
      utterance.onstart = () => {
        isSpeaking = true;
        voiceStopReason = "";
        updateVoiceControls();
      };
      utterance.onend = () => {
        isSpeaking = false;
        updateVoiceControls();
      };
      utterance.onerror = () => {
        isSpeaking = false;
        updateVoiceControls();
      };
      isSpeaking = true;
      voiceStopReason = "";
      updateVoiceControls();
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      isSpeaking = false;
      updateVoiceControls();
      setError(err?.message || "Local speech synthesis failed.");
    }
  }

  function stopSpeaking({ reason = "Stopped", silent = false } = {}) {
    const wasSpeaking = isSpeaking;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors.
      }
    }
    isSpeaking = false;
    if (!silent && wasSpeaking && reason) {
      voiceStopReason = reason;
    }
    updateVoiceControls();
  }

  function stopDictation({ reason = "Stopped", silent = false } = {}) {
    const wasListening = isListening || Boolean(activeRecognition);
    if (activeRecognition) {
      try {
        activeRecognition.abort();
      } catch {
        // Ignore abort errors.
      }
      activeRecognition = null;
    }
    isListening = false;
    if (!silent && wasListening && reason) {
      voiceStopReason = reason;
    }
    updateVoiceControls();
  }

  function stopAllVoice(reason = "Stopped") {
    stopSpeaking({ reason, silent: !isSpeaking });
    stopDictation({ reason, silent: !isListening });
  }

  function toggleDictation() {
    if (isListening) {
      stopDictation({ reason: "Stopped" });
      return;
    }
    if (!hasLocalRecognition()) {
      setError(
        "Local-only speech recognition is not supported in this browser (no remote fallback). Type your question normally.",
      );
      updateVoiceControls();
      return;
    }
    const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;

    try {
      const recognition = new RecognitionCtor();
      if (!("processLocally" in recognition)) {
        setError("Local-only speech recognition is unavailable; remote fallback is disabled.");
        updateVoiceControls();
        return;
      }
      recognition.processLocally = true;
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = document.documentElement.lang || "en-US";

      recognition.onresult = (ev) => {
        const transcript = ev?.results?.[0]?.[0]?.transcript?.trim();
        if (transcript && chatInput) {
          chatInput.value = chatInput.value
            ? `${chatInput.value.trimEnd()} ${transcript}`
            : transcript;
          chatInput.focus();
        }
      };
      recognition.onerror = (ev) => {
        if (ev?.error && ev.error !== "aborted") {
          setError(`Voice dictation stopped (${ev.error}). Normal text chat remains available.`);
        }
      };
      recognition.onend = () => {
        activeRecognition = null;
        isListening = false;
        updateVoiceControls();
      };

      activeRecognition = recognition;
      isListening = true;
      voiceStopReason = "";
      updateVoiceControls();
      recognition.start();
    } catch (err) {
      activeRecognition = null;
      isListening = false;
      updateVoiceControls();
      setError(err?.message || "Could not start local dictation. Use text input instead.");
    }
  }

  // ---------- Event wiring ----------
  mascotToggleBtn?.addEventListener(
    "click",
    () => {
      if (!mascotStage) return;
      const nextHidden = !mascotStage.hidden;
      mascotStage.hidden = nextHidden;
      mascotToggleBtn.setAttribute("aria-expanded", String(!nextHidden));
      mascotToggleBtn.textContent = nextHidden ? "Show Mascot" : "Hide Mascot";
    },
    listenerOpts,
  );

  aiConnectForm?.addEventListener("submit", connectHomeAI, listenerOpts);
  aiDisconnectBtn?.addEventListener("click", () => disconnectHomeAI(), listenerOpts);
  aiOptInCheckbox?.addEventListener(
    "change",
    () => {
      if (!aiOptInCheckbox.checked && homeConnected) {
        disconnectHomeAI();
      }
    },
    listenerOpts,
  );

  refreshSourcesBtn?.addEventListener("click", () => void refreshSources(), listenerOpts);
  clearSourcesBtn?.addEventListener(
    "click",
    () => {
      if (selectedIds.size === 0) return;
      invalidateInFlight();
      selectedIds.clear();
      clearStaleGroundedState();
      renderSourcesList();
      notify("Cleared selected Drive sources and previous cited excerpts.");
    },
    listenerOpts,
  );

  chatForm.addEventListener("submit", (ev) => void handleChatSubmit(ev), listenerOpts);
  chatInput?.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        chatForm.requestSubmit();
      }
    },
    listenerOpts,
  );

  chatCancelBtn?.addEventListener(
    "click",
    () => {
      invalidateInFlight();
      notify("Request cancelled.");
    },
    listenerOpts,
  );

  chatClearBtn?.addEventListener(
    "click",
    () => {
      invalidateInFlight();
      lastAnswer = "";
      renderCitedExcerpts([]);
      chatLog.replaceChildren();
      appendChatMessage({
        role: "assistant",
        badge: homeConnected ? "Local Home AI" : "Offline Tutor",
        text: "Chat cleared. Ask a question or select Drive sources to begin.",
      });
      updateVoiceControls();
    },
    listenerOpts,
  );

  voiceSpeakBtn?.addEventListener("click", speakLastAnswer, listenerOpts);
  voiceStopSpeakBtn?.addEventListener("click", () => stopSpeaking({ reason: "Stopped" }), listenerOpts);
  voiceDictateBtn?.addEventListener("click", toggleDictation, listenerOpts);

  if (tutorSession) {
    populateTutorTopics();
    renderTutorState();

    tutorTopicSelect?.addEventListener(
      "change",
      () => {
        tutorSession.setTopic(tutorTopicSelect.value);
        if (tutorAnswerInput) tutorAnswerInput.value = "";
        renderTutorState();
      },
      listenerOpts,
    );

    tutorHintBtn?.addEventListener(
      "click",
      () => {
        const before = tutorSession.getState();
        const hintRes = tutorSession.nextHint();
        if (hintRes?.hint && !before.solved) {
          studyPlanHandle?.recordHint?.(before.problem.id);
        }
        renderTutorState();
      },
      listenerOpts,
    );

    tutorRevealBtn?.addEventListener(
      "click",
      () => {
        const before = tutorSession.getState();
        if (before.solved || before.solutionRevealed) return;
        const revealed = tutorSession.revealSolution?.();
        if (!revealed?.ok) return;
        revealedSolution = revealed;
        studyPlanHandle?.recordHint?.(before.problem.id);
        renderTutorState();
      },
      listenerOpts,
    );

    tutorToolLinksEl?.addEventListener(
      "click",
      (ev) => {
        const btn = ev.target?.closest?.(".tutor-copy-btn");
        if (!btn) return;
        const text = btn.dataset.copyText || "";
        const name = btn.dataset.toolName || "tool";
        if (!text) return;
        const done = () => {
          btn.textContent = "Copied!";
          notify(`Copied worked example for ${name}.`);
        };
        if (typeof navigator.clipboard?.writeText === "function") {
          void navigator.clipboard.writeText(text).then(done, () => notify(`Example: ${text}`));
        } else {
          notify(`Example: ${text}`);
        }
      },
      listenerOpts,
    );

    tutorForm?.addEventListener(
      "submit",
      (ev) => {
        ev.preventDefault();
        const before = tutorSession.getState();
        const result = tutorSession.submitAnswer(tutorAnswerInput?.value ?? "");
        if (result.valid) {
          revealedSolution = null;
        }
        if (result.valid && !before.solved) {
          studyPlanHandle?.recordAttempt?.(before.problem.id, {
            valid: result.valid,
            correct: result.correct,
          });
        }
        if (result.valid && result.correct) {
          studyPlanHandle?.promptReviewRating?.(before.problem.id);
        }
        renderTutorState();
        if (!result.valid && tutorFeedbackEl) {
          tutorFeedbackEl.textContent = result.feedback;
          tutorFeedbackEl.dataset.result = "incorrect";
          tutorFeedbackEl.hidden = false;
          tutorAnswerInput?.focus();
        }
      },
      listenerOpts,
    );

    tutorNextBtn?.addEventListener(
      "click",
      () => {
        tutorSession.nextProblem();
        if (tutorAnswerInput) tutorAnswerInput.value = "";
        renderTutorState();
        tutorAnswerInput?.focus();
      },
      listenerOpts,
    );

    tutorExplainAiBtn?.addEventListener(
      "click",
      () => void explainTutorWithAI(),
      listenerOpts,
    );
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.addEventListener("voiceschanged", updateVoiceControls, listenerOpts);
  }

  if (typeof document !== "undefined") {
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) {
          stopAllVoice("Stopped on minimize");
        }
      },
      listenerOpts,
    );
  }

  // Defer action preview bundle + stylesheet until after initial paint so startup stays light.
  if (actionsRoot) {
    const mountActions = () => {
      if (cleanedUp) return;
      void Promise.all([
        loadStylesheetOnce(ASSISTANT_ACTIONS_CSS_URL),
        import("./assistant-actions.js"),
      ])
        .then(([, mod]) => {
          if (cleanedUp || !actionsRoot.isConnected) return;
          actionsHandle = mod.initAssistantActions({
            root: actionsRoot,
            notify,
            getSelectedIds,
            getLastAnswer,
          });
        })
        .catch(() => {
          // Keep core Assistant chat & tutor operational if action preview fails to load.
        });
    };
    if (typeof window !== "undefined" && document.readyState !== "complete") {
      window.addEventListener("load", () => setTimeout(mountActions, 0), { once: true, ...listenerOpts });
    } else {
      setTimeout(mountActions, 0);
    }
  }

  // Defer study plan bundle + stylesheet until after initial paint so startup stays light.
  if (studyPlanRoot && tutorSession) {
    const mountStudyPlan = () => {
      if (cleanedUp) return;
      void Promise.all([
        loadStylesheetOnce(STUDY_PLAN_CSS_URL),
        import("./study-plan.js"),
      ])
        .then(([, mod]) => {
          if (cleanedUp || !studyPlanRoot.isConnected) return;
          studyPlanHandle = mod.initStudyPlan({
            root: studyPlanRoot,
            progressEl: studyProgressEl,
            tutorSession,
            onNavigateToProblem: (state) => {
              if (tutorTopicSelect) tutorTopicSelect.value = state.topic;
              if (tutorAnswerInput) tutorAnswerInput.value = "";
              renderTutorState();
              tutorAnswerInput?.focus();
            },
            getHomeAIConfig: () => ({
              connected: homeConnected,
              optedIn: Boolean(aiOptInCheckbox?.checked),
              baseUrl: homeBaseUrl,
              token: homeToken,
            }),
          });
          renderTutorState();
        })
        .catch(() => {
          // Keep core Assistant chat & tutor operational if study plan fails to load.
        });
    };
    if (typeof window !== "undefined" && document.readyState !== "complete") {
      window.addEventListener("load", () => setTimeout(mountStudyPlan, 0), {
        once: true,
        ...listenerOpts,
      });
    } else {
      setTimeout(mountStudyPlan, 0);
    }
  }

  function suspend() {
    invalidateInFlight();
    studyPlanHandle?.cancelAI?.();
    stopAllVoice("Stopped on minimize");
    return true;
  }

  function cleanup() {
    if (cleanedUp) return true;
    cleanedUp = true;
    invalidateInFlight();
    homeConnected = false;
    homeBaseUrl = "";
    homeToken = "";
    if (aiTokenInput) aiTokenInput.value = "";
    stopAllVoice("Stopped on close");
    try {
      actionsHandle?.destroy?.();
    } catch {
      // Ignore action cleanup errors.
    }
    actionsHandle = null;
    try {
      studyPlanHandle?.destroy?.();
    } catch {
      // Ignore study plan cleanup errors.
    }
    studyPlanHandle = null;
    lifecycleAc.abort();
    return true;
  }

  if (typeof window !== "undefined") {
    window.christopiaSuspend = suspend;
    window.christopiaClose = cleanup;
    window.addEventListener(
      "pagehide",
      (e) => {
        if (e?.persisted) {
          disconnectHomeAI({ silent: true });
          stopAllVoice("Stopped on page hide");
        } else {
          cleanup();
        }
      },
      listenerOpts,
    );
    window.addEventListener(
      "pageshow",
      (e) => {
        if (!e?.persisted || cleanedUp) return;
        if (homeConnected || homeToken) {
          disconnectHomeAI({ silent: true });
        } else if (aiTokenInput) {
          aiTokenInput.value = "";
        }
        updateModeUI();
        updateVoiceControls();
        void refreshSources();
      },
      listenerOpts,
    );
  }

  updateModeUI();
  updateSourcesSummary();
  updateVoiceControls();

  // Defer initial IndexedDB + drive-store hydration until after first paint so tutor/chat mount stays instant.
  const scheduleInitialSources = () => {
    if (cleanedUp) return;
    void refreshSources();
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      if (!cleanedUp) setTimeout(scheduleInitialSources, 0);
    });
  } else {
    setTimeout(scheduleInitialSources, 0);
  }

  return { cleanup };
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initAssistantUI(), { once: true });
  } else {
    initAssistantUI();
  }
}
