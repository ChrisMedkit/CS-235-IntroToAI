// Opt-in real Playwright browser integration test for Assistant UI
// against an ephemeral loopback christopia-server and real local Ollama model.
// Requires CHRISTOPIA_AI_MODEL (e.g. qwen2.5:1.5b) and a running Ollama instance on 127.0.0.1:11434.
// No mocks and no model downloading.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { loadPlaywright, resolveEngine, withLoopbackBase } from "./desktop.browser.mjs";
import { startServer } from "../../christopia-server/src/server.mjs";

const OLLAMA_TAGS_URL = "http://127.0.0.1:11434/api/tags";

async function assertOllamaReady(model) {
  let res;
  try {
    res = await fetch(OLLAMA_TAGS_URL, {
      method: "GET",
      signal: AbortSignal.timeout(3000),
    });
  } catch (err) {
    throw new Error(
      `Ollama is not reachable at ${OLLAMA_TAGS_URL}. Start Ollama locally before running this test.`,
      { cause: err },
    );
  }
  if (!res.ok) {
    throw new Error(`Ollama readiness check failed with HTTP ${res.status} at ${OLLAMA_TAGS_URL}.`);
  }
  const payload = await res.json();
  const available = Array.isArray(payload?.models)
    ? payload.models.map((entry) => entry?.name || entry?.model).filter(Boolean)
    : [];
  const candidates = model.includes(":") ? [model] : [model, `${model}:latest`];
  if (!candidates.some((candidate) => available.includes(candidate))) {
    throw new Error(
      `Configured CHRISTOPIA_AI_MODEL="${model}" is not installed in Ollama (found: ${
        available.join(", ") || "none"
      }). Install it locally first; this test never downloads models.`,
    );
  }
}

async function main() {
  const model = (process.env.CHRISTOPIA_AI_MODEL ?? "").trim();
  if (!model) {
    throw new Error(
      "CHRISTOPIA_AI_MODEL must be set to an installed local Ollama model (e.g. CHRISTOPIA_AI_MODEL=qwen2.5:1.5b).",
    );
  }

  await assertOllamaReady(model);

  const playwright = loadPlaywright();
  const engine = resolveEngine();

  await withLoopbackBase(async (base) => {
    const tempDataDir = mkdtempSync(join(os.tmpdir(), "christopia-assistant-live-"));
    const token = randomBytes(24).toString("hex");
    const server = await startServer({
      host: "127.0.0.1",
      port: 0,
      token,
      allowedOrigins: [base.origin],
      dataDir: tempDataDir,
    });

    const browser = await playwright[engine].launch({ headless: true });
    const pageErrors = [];

    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.goto(new URL("assistant.html", base).href, { waitUntil: "domcontentloaded" });

      const modeBadge = page.locator("#ai-mode-badge");
      const statusMode = page.locator("#status-mode");
      const connectBtn = page.locator("#ai-connect-btn");
      const disconnectBtn = page.locator("#ai-disconnect-btn");
      const errorEl = page.locator("#assistant-error");
      const notifyEl = page.locator("#assistant-notify");
      const chatInput = page.locator("#chat-input");
      const chatSendBtn = page.locator("#chat-send-btn");
      const assistantMsgs = page.locator("#chat-log article.chat-msg-assistant");

      // Initial state: Offline Tutor
      await modeBadge.waitFor({ state: "visible" });
      assert.equal(await modeBadge.getAttribute("data-mode"), "offline");
      assert.equal((await modeBadge.textContent())?.trim(), "Offline Tutor");
      assert.equal(await disconnectBtn.isDisabled(), true);

      // Connect to ephemeral loopback christopia-server via Assistant UI
      await page.locator("#ai-base-url").fill(server.url);
      await page.locator("#ai-token").fill(token);
      await page.locator('label[for="ai-opt-in"]').click();
      assert.equal(await page.locator("#ai-opt-in").isChecked(), true);
      await connectBtn.click();

      assert.equal(await modeBadge.getAttribute("data-mode"), "online");
      assert.equal((await modeBadge.textContent())?.trim(), "Local Home AI");
      assert.equal((await statusMode.textContent())?.trim(), "Mode: Local Home AI");
      assert.equal(await disconnectBtn.isDisabled(), false);
      assert.equal((await errorEl.textContent())?.trim(), "");

      // 1. General 2+3 question (no Drive sources selected)
      const countBeforeGeneral = await assistantMsgs.count();
      await chatInput.fill("What is 2+3? Reply with the sum.");
      await chatSendBtn.click();

      await page.waitForFunction(
        (expected) => document.querySelectorAll("#chat-log article.chat-msg-assistant").length >= expected,
        countBeforeGeneral + 1,
        { timeout: 20_000 },
      );
      await page.waitForFunction(
        () => !document.getElementById("chat-send-btn")?.disabled,
        undefined,
        { timeout: 20_000 },
      );

      assert.equal((await errorEl.textContent())?.trim(), "", "General 2+3 request must not error");
      const generalMsg = assistantMsgs.nth(countBeforeGeneral);
      const generalClass = (await generalMsg.getAttribute("class")) || "";
      assert.equal(generalClass.includes("chat-msg-refusal"), false, "General 2+3 must not refuse");
      assert.equal((await generalMsg.locator(".chat-msg-meta span").textContent())?.trim(), "Local Home AI");
      const generalText = (await generalMsg.locator(".chat-msg-text").textContent()) || "";
      assert.match(generalText, /\b5\b/, `Expected general 2+3 answer to contain 5, got: ${generalText}`);
      assert.equal((await page.locator("#excerpts-count").textContent())?.trim(), "None");

      // 2. Selected synthetic Drive note containing unique fact with grounded citation
      const syntheticNote = await page.evaluate(async () => {
        const { create } = await import("/core/storage/drive-store.js");
        const created = await create({
          name: "meridian-observatory-note.txt",
          record: {
            version: 1,
            type: "note",
            data: {
              text: "Meridian-7 Observatory Record: The primary telescope mirror diameter is 427 centimeters and its backup coolant is Neon-Q4.",
            },
          },
        });
        return { id: created.id, name: created.name };
      });

      await page.locator("#refresh-sources-btn").click();
      const noteItem = page.locator("#sources-list li.source-item", {
        hasText: syntheticNote.name,
      });
      await noteItem.waitFor({ state: "visible" });
      await noteItem.locator("label").click();
      assert.equal(await noteItem.locator('input[type="checkbox"]').isChecked(), true);

      assert.equal((await page.locator("#sources-summary").textContent())?.trim(), "1 source selected");
      assert.equal((await page.locator("#status-sources").textContent())?.trim(), "Sources: 1 selected");

      const countBeforeGrounded = await assistantMsgs.count();
      await chatInput.fill(
        "According to the Meridian-7 Observatory Record note, what is the primary telescope mirror diameter?",
      );
      await chatSendBtn.click();

      await page.waitForFunction(
        (expected) => document.querySelectorAll("#chat-log article.chat-msg-assistant").length >= expected,
        countBeforeGrounded + 1,
        { timeout: 20_000 },
      );
      await page.waitForFunction(
        () => !document.getElementById("chat-send-btn")?.disabled,
        undefined,
        { timeout: 20_000 },
      );

      assert.equal((await errorEl.textContent())?.trim(), "", "Grounded note request must not error");
      const groundedMsg = assistantMsgs.nth(countBeforeGrounded);
      const groundedClass = (await groundedMsg.getAttribute("class")) || "";
      assert.equal(
        groundedClass.includes("chat-msg-refusal"),
        false,
        "Grounded note question with matching unique fact must not refuse",
      );
      const groundedText = (await groundedMsg.locator(".chat-msg-text").textContent()) || "";
      assert.match(
        groundedText,
        /\b427\b/,
        `Expected grounded answer to contain unique fact 427, got: ${groundedText}`,
      );

      const expectedCite = `cite:${syntheticNote.id}`;
      const citationChips = await groundedMsg.locator(".chat-msg-citations .citation-chip").allTextContents();
      assert.ok(
        citationChips.some((chip) => chip.trim() === expectedCite),
        `Expected citation chip "${expectedCite}", got: ${JSON.stringify(citationChips)}`,
      );

      const excerptCard = page.locator("#cited-excerpts article.excerpt-card", {
        hasText: expectedCite,
      });
      await excerptCard.waitFor({ state: "visible" });
      const excerptBody = (await excerptCard.locator(".excerpt-card-body").textContent()) || "";
      assert.match(excerptBody, /427 centimeters/);

      // 3. Disconnect and verify memory token & grounded state are cleared
      await disconnectBtn.click();

      assert.equal(await modeBadge.getAttribute("data-mode"), "offline");
      assert.equal((await modeBadge.textContent())?.trim(), "Offline Tutor");
      assert.equal((await statusMode.textContent())?.trim(), "Mode: Offline Tutor");
      assert.equal(await disconnectBtn.isDisabled(), true);
      assert.equal(await page.locator("#ai-token").inputValue(), "");
      assert.equal(await page.locator("#ai-opt-in").isChecked(), false);
      assert.equal((await page.locator("#excerpts-count").textContent())?.trim(), "None");
      assert.match(
        (await notifyEl.textContent()) || "",
        /Disconnected from Local Home AI/i,
      );

      // Verify post-disconnect chat runs locally in offline mode without hitting the server
      const countAfterDisconnect = await assistantMsgs.count();
      await page.locator("#clear-sources-btn").click();
      await chatInput.fill("What is Dijkstra vs A*?");
      await chatSendBtn.click();

      await page.waitForFunction(
        (expected) => document.querySelectorAll("#chat-log article.chat-msg-assistant").length >= expected,
        countAfterDisconnect + 1,
        { timeout: 5_000 },
      );
      const offlineMsg = assistantMsgs.nth(countAfterDisconnect);
      assert.equal((await offlineMsg.locator(".chat-msg-meta span").textContent())?.trim(), "Offline Tutor");

      assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);
      console.log(`Passed ${engine} live Assistant UI integration with model=${model}`);
    } finally {
      await browser.close();
      await server.close();
      rmSync(tempDataDir, { recursive: true, force: true });
    }
  });
}

await main();
