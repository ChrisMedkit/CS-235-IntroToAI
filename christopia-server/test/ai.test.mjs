import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AiError, OLLAMA_CHAT_URL } from "../src/ai.mjs";
import { loadConfig } from "../src/config.mjs";
import { createAppServer } from "../src/http.mjs";
import { startServer } from "../src/server.mjs";
import { Store } from "../src/store.mjs";

const TEST_TOKEN = "synthetic-home-bearer-token-0123456789";
const ALLOWED_ORIGIN = "http://127.0.0.1:4173";

async function makeTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function startCustomServer(dataDir, httpOptions = {}, configOverrides = {}) {
  const config = loadConfig(
    {},
    {
      host: "127.0.0.1",
      port: 0,
      token: TEST_TOKEN,
      allowedOrigins: [ALLOWED_ORIGIN],
      dataDir,
      ...configOverrides,
    }
  );
  const store = new Store(config.dataDir, config.limits);
  await store.init();
  const server = createAppServer(config, store, httpOptions);

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, config.host, resolve);
  });

  const address = server.address();
  const port = typeof address === "object" && address ? address.port : config.port;

  return {
    config,
    store,
    server,
    url: `http://${config.host}:${port}`,
    async close() {
      try {
        await new Promise((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      } finally {
        await store.close();
      }
    },
  };
}

test("POST /ai denies unauthenticated, wrong-origin, and malformed requests", async (t) => {
  const dataDir = await makeTempDir("christopia-ai-deny-");
  const srv = await startCustomServer(
    dataDir,
    {
      aiModel: "llama3.2",
      aiTransport: async () => ({
        message: { role: "assistant", content: JSON.stringify({ answer: "ok", citations: [] }) },
      }),
    },
    {
      limits: { maxBodyBytes: 4096 },
    }
  );
  t.after(async () => {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  // Unauthenticated
  const unauthRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "Hello?" }),
  });
  assert.equal(unauthRes.status, 401);

  // Disallowed origin
  const badOriginRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TEST_TOKEN}`,
      Origin: "https://evil.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ question: "Hello?" }),
  });
  assert.equal(badOriginRes.status, 403);

  const authHeaders = {
    Authorization: `Bearer ${TEST_TOKEN}`,
    Origin: ALLOWED_ORIGIN,
    "Content-Type": "application/json",
  };

  // Unknown top-level field
  const extraFieldRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ question: "Hi", extra: true }),
  });
  assert.equal(extraFieldRes.status, 400);

  // Empty question
  const emptyQuestionRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ question: "   " }),
  });
  assert.equal(emptyQuestionRes.status, 400);

  // More than 6 excerpts
  const tooManyExcerpts = Array.from({ length: 7 }, (_, i) => ({
    id: `ex-${i}`,
    text: "content",
  }));
  const tooManyRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ question: "Summarize", excerpts: tooManyExcerpts }),
  });
  assert.equal(tooManyRes.status, 400);

  // Unknown excerpt field
  const badExcerptFieldRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "Summarize",
      excerpts: [{ id: "ex-1", text: "abc", secret: "nope" }],
    }),
  });
  assert.equal(badExcerptFieldRes.status, 400);

  // Duplicate excerpt IDs
  const dupIdRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "Summarize",
      excerpts: [
        { id: "ex-1", text: "a" },
        { id: "ex-1", text: "b" },
      ],
    }),
  });
  assert.equal(dupIdRes.status, 400);

  // Body exceeds limit -> 413
  const oversizedRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ question: "x".repeat(5000) }),
  });
  assert.equal(oversizedRes.status, 413);
});

test("POST /ai returns 503 when CHRISTOPIA_AI_MODEL is unset or local transport is offline", async (t) => {
  const dataDir = await makeTempDir("christopia-ai-offline-");
  const prevModel = process.env.CHRISTOPIA_AI_MODEL;
  delete process.env.CHRISTOPIA_AI_MODEL;
  t.after(async () => {
    if (prevModel === undefined) delete process.env.CHRISTOPIA_AI_MODEL;
    else process.env.CHRISTOPIA_AI_MODEL = prevModel;
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  // 1. Unconfigured model via startServer -> 503
  const srvUnconfigured = await startServer({
    host: "127.0.0.1",
    port: 0,
    token: TEST_TOKEN,
    allowedOrigins: [ALLOWED_ORIGIN],
    dataDir,
  });

  try {
    const res = await fetch(`${srvUnconfigured.url}/ai`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TEST_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ question: "What is 2 + 2?" }),
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error, "ai_offline");
  } finally {
    await srvUnconfigured.close();
  }

  // 2. Configured model with offline transport -> 503
  const srvOffline = await startCustomServer(dataDir, {
    aiModel: "llama3.2",
    aiTransport: async () => {
      throw new AiError(503, "ai_offline", "Local AI service is offline or unreachable.");
    },
  });

  try {
    const res = await fetch(`${srvOffline.url}/ai`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TEST_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ question: "What is 2 + 2?" }),
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error, "ai_offline");
  } finally {
    await srvOffline.close();
  }

  assert.equal(OLLAMA_CHAT_URL, "http://127.0.0.1:11434/api/chat");
});

test("POST /ai distinguishes source-backed vs general tutoring, rejects invalid citations, and refuses unsupported claims", async (t) => {
  const dataDir = await makeTempDir("christopia-ai-mock-");
  const capturedPayloads = [];
  let nextResponse = null;

  const srv = await startCustomServer(dataDir, {
    aiModel: "llama3.2",
    aiTransport: async (payload) => {
      capturedPayloads.push(payload);
      return {
        message: {
          role: "assistant",
          content: JSON.stringify(nextResponse),
        },
      };
    },
  });

  t.after(async () => {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  // Put a private file in store to verify it is never sent to AI context
  await fetch(`${srv.url}/files/private-doc`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${TEST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "m-secret",
      item: { secretNote: "TOP_SECRET_STORE_DATA" },
    }),
  });

  const authHeaders = {
    Authorization: `Bearer ${TEST_TOKEN}`,
    Origin: ALLOWED_ORIGIN,
    "Content-Type": "application/json",
  };

  // 1. Source-backed answer with valid citation
  nextResponse = {
    answer: "Photosynthesis converts light energy into chemical energy.",
    citations: ["ex-1", "ex-1"],
  };
  const groundedRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "What does photosynthesis do?",
      excerpts: [
        { id: "ex-1", text: "Photosynthesis converts light energy into chemical energy." },
        { id: "ex-2", text: "Cellular respiration releases energy from glucose." },
      ],
    }),
  });
  assert.equal(groundedRes.status, 200);
  const groundedBody = await groundedRes.json();
  assert.match(groundedBody.answer, /^\[Source-backed\] /);
  assert.deepEqual(groundedBody.citations, ["ex-1"]);

  // Verify transport payload isolation (no tools, no secrets, no store data)
  const sent = capturedPayloads.at(-1);
  assert.equal(sent.model, "llama3.2");
  assert.equal(sent.stream, false);
  assert.equal("tools" in sent, false);
  const serializedSent = JSON.stringify(sent);
  assert.equal(serializedSent.includes(TEST_TOKEN), false);
  assert.equal(serializedSent.includes("TOP_SECRET_STORE_DATA"), false);

  // 2. General tutoring (no excerpts)
  nextResponse = {
    answer: "A derivative measures the instantaneous rate of change.",
    citations: [],
  };
  const tutorRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ question: "What is a derivative?" }),
  });
  assert.equal(tutorRes.status, 200);
  const tutorBody = await tutorRes.json();
  assert.match(tutorBody.answer, /^\[General tutoring\] /);
  assert.deepEqual(tutorBody.citations, []);

  // 3. Reject citation IDs outside provided excerpts
  nextResponse = {
    answer: "Claimed from a nonexistent source.",
    citations: ["ex-999"],
  };
  const badCiteRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "What does ex-999 say?",
      excerpts: [{ id: "ex-1", text: "Only excerpt 1 exists." }],
    }),
  });
  assert.equal(badCiteRes.status, 502);
  const badCiteBody = await badCiteRes.json();
  assert.equal(badCiteBody.error, "invalid_citations");

  // 4. Reject citation IDs when no excerpts were provided
  nextResponse = {
    answer: "Claimed with a fake citation.",
    citations: ["ex-1"],
  };
  const badTutorCiteRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({ question: "Explain mitosis" }),
  });
  assert.equal(badTutorCiteRes.status, 502);

  // 5. Refuse unsupported grounded claims without citations
  nextResponse = {
    answer: "Unsupported claim that ignores the excerpts.",
    citations: [],
  };
  const refusalRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "What is the capital of Mars?",
      excerpts: [{ id: "ex-1", text: "Mars is the fourth planet from the Sun." }],
    }),
  });
  assert.equal(refusalRes.status, 200);
  const refusalBody = await refusalRes.json();
  assert.match(refusalBody.answer, /^Refusal/i);
  assert.equal(refusalBody.answer.includes("Unsupported claim"), false);
  assert.deepEqual(refusalBody.citations, []);
});

test("POST /ai grounded mode enforces structured verbatim extraction and query relevance gating", async (t) => {
  const dataDir = await makeTempDir("christopia-ai-grounded-");
  const capturedPayloads = [];
  let nextResponse = null;

  const srv = await startCustomServer(dataDir, {
    aiModel: "qwen2.5:1.5b",
    aiTransport: async (payload) => {
      capturedPayloads.push(payload);
      return {
        message: {
          role: "assistant",
          content: JSON.stringify(nextResponse),
        },
      };
    },
  });

  t.after(async () => {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const authHeaders = {
    Authorization: `Bearer ${TEST_TOKEN}`,
    Origin: ALLOWED_ORIGIN,
    "Content-Type": "application/json",
  };

  // 1. Mismatch: model hallucinates outside knowledge ("Paris") citing a valid excerpt ID
  nextResponse = {
    supported: true,
    citations: ["note-321"],
    quotes: ["Paris"],
  };
  const mismatchRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "What is the capital of France?",
      excerpts: [{ id: "note-321", text: "The study room number is 8642." }],
    }),
  });
  assert.equal(mismatchRes.status, 200);
  const mismatchBody = await mismatchRes.json();
  assert.match(mismatchBody.answer, /^Refusal \(source-backed\):/);
  assert.deepEqual(mismatchBody.citations, []);

  // Verify grounded request uses structured JSON schema with citation enum and temperature 0
  const groundedPayload = capturedPayloads.at(-1);
  assert.equal(typeof groundedPayload.format, "object");
  assert.equal(groundedPayload.format.type, "object");
  assert.deepEqual(groundedPayload.format.required, ["supported", "citations", "quotes"]);
  assert.deepEqual(groundedPayload.format.properties?.citations?.items?.enum, ["note-321"]);
  assert.equal(groundedPayload.options?.temperature, 0);

  // 2. No matching words: model quotes verbatim text from cited ID, but zero query relevance
  nextResponse = {
    supported: true,
    citations: ["note-321"],
    quotes: ["The study room number is 8642."],
  };
  const noMatchRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "What is the capital of France?",
      excerpts: [{ id: "note-321", text: "The study room number is 8642." }],
    }),
  });
  assert.equal(noMatchRes.status, 200);
  const noMatchBody = await noMatchRes.json();
  assert.match(noMatchBody.answer, /^Refusal \(source-backed\):/);
  assert.deepEqual(noMatchBody.citations, []);

  // 3. Unsupported answer with valid ID (supported: false or empty quotes)
  nextResponse = {
    supported: false,
    citations: ["note-321"],
    quotes: ["The study room number is 8642."],
  };
  const unsupportedValidIdRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "What is the study room number?",
      excerpts: [{ id: "note-321", text: "The study room number is 8642." }],
    }),
  });
  assert.equal(unsupportedValidIdRes.status, 200);
  const unsupportedValidIdBody = await unsupportedValidIdRes.json();
  assert.match(unsupportedValidIdBody.answer, /^Refusal \(source-backed\):/);
  assert.deepEqual(unsupportedValidIdBody.citations, []);

  // 4. Genuine support: structured verbatim quote from relevant cited excerpt
  nextResponse = {
    supported: true,
    citations: ["note-321"],
    quotes: ["The study room number is 8642."],
  };
  const genuineRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "What is the study room number?",
      excerpts: [
        { id: "note-321", text: "The study room number is 8642." },
        { id: "note-999", text: "Unrelated cafeteria menu." },
      ],
    }),
  });
  assert.equal(genuineRes.status, 200);
  const genuineBody = await genuineRes.json();
  assert.equal(genuineBody.answer, "[Source-backed] The study room number is 8642.");
  assert.deepEqual(genuineBody.citations, ["note-321"]);

  // 5. Missing quotes when supported: true (and no answer field) refuses cleanly without TypeError
  nextResponse = {
    supported: true,
    citations: ["note-321"],
  };
  const missingQuotesRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "What is the study room number?",
      excerpts: [{ id: "note-321", text: "The study room number is 8642." }],
    }),
  });
  assert.equal(missingQuotesRes.status, 200);
  const missingQuotesBody = await missingQuotesRes.json();
  assert.match(missingQuotesBody.answer, /^Refusal \(source-backed\):/);
  assert.deepEqual(missingQuotesBody.citations, []);

  // 6. Framing/title words in question with UUID excerpt ID still accept verbatim sentence answer
  const uuidId = "550e8400-e29b-41d4-a716-446655440000";
  nextResponse = {
    supported: true,
    citations: [uuidId],
    quotes: ["The primary telescope mirror diameter is 427 centimeters and its backup coolant is Neon-Q4."],
  };
  const framedRes = await fetch(`${srv.url}/ai`, {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      question: "According to the Meridian-7 Observatory Record note, what is the primary telescope mirror diameter?",
      excerpts: [
        {
          id: uuidId,
          text: "Meridian-7 Observatory Record: The primary telescope mirror diameter is 427 centimeters and its backup coolant is Neon-Q4.",
        },
      ],
    }),
  });
  assert.equal(framedRes.status, 200);
  const framedBody = await framedRes.json();
  assert.equal(
    framedBody.answer,
    "[Source-backed] The primary telescope mirror diameter is 427 centimeters and its backup coolant is Neon-Q4."
  );
  assert.deepEqual(framedBody.citations, [uuidId]);
  assert.deepEqual(capturedPayloads.at(-1).format.properties?.citations?.items?.enum, [uuidId]);
});

test("POST /online/<action> enforces exact-origin CORS before Home bearer gate and isolates failures", async (t) => {
  const dataDir = await makeTempDir("christopia-online-");
  const srv = await startCustomServer(dataDir);
  t.after(async () => {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  // Disallowed origin rejected with 403 before Home bearer gate
  const badOriginRes = await fetch(`${srv.url}/online/ping`, {
    method: "POST",
    headers: {
      Origin: "https://evil.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ hello: "world" }),
  });
  assert.equal(badOriginRes.status, 403);

  // Allowed origin passes CORS and dispatches to online.mjs without Home bearer gate
  const onlineRes = await fetch(`${srv.url}/online/ping`, {
    method: "POST",
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: "Bearer account-token-only",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ hello: "world" }),
  });
  assert.equal(onlineRes.headers.get("access-control-allow-origin"), ALLOWED_ORIGIN);
  assert.equal(onlineRes.headers.get("www-authenticate"), null);
  assert.ok(onlineRes.status >= 200 && onlineRes.status < 500);

  // Account token never grants Home APIs
  for (const [method, route] of [
    ["GET", "/status"],
    ["GET", "/files"],
    ["POST", "/ai"],
  ]) {
    const res = await fetch(`${srv.url}${route}`, {
      method,
      headers: {
        Authorization: "Bearer account-token-only",
        "Content-Type": "application/json",
      },
      body: method === "POST" ? JSON.stringify({ question: "hi" }) : undefined,
    });
    assert.equal(res.status, 401, `${method} ${route} must reject account token`);
  }

  // Invalid online action path -> 400
  const badPathRes = await fetch(`${srv.url}/online/a/b`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(badPathRes.status, 400);

  // Isolated failure when online module fails to load or dispatch throws
  const dataDirIsolated = await makeTempDir("christopia-online-isolated-");
  const srvIsolated = await startCustomServer(dataDirIsolated, {
    onlineLoader: async () => {
      throw new Error("boom");
    },
  });
  try {
    const failLoadRes = await fetch(`${srvIsolated.url}/online/ping`, {
      method: "POST",
      headers: { Origin: ALLOWED_ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(failLoadRes.status, 503);
    assert.deepEqual(await failLoadRes.json(), { error: "online_unavailable" });

    // Home APIs remain unaffected
    const healthRes = await fetch(`${srvIsolated.url}/health`);
    assert.equal(healthRes.status, 200);
    const statusRes = await fetch(`${srvIsolated.url}/status`, {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    assert.equal(statusRes.status, 200);
  } finally {
    await srvIsolated.close();
    await fs.rm(dataDirIsolated, { recursive: true, force: true });
  }
});
