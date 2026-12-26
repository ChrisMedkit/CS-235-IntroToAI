import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AiError } from "../../christopia-server/src/ai.mjs";
import { loadConfig } from "../../christopia-server/src/config.mjs";
import { createAppServer } from "../../christopia-server/src/http.mjs";
import { Store } from "../../christopia-server/src/store.mjs";
import { explainExperiment, latexReport } from "../apps/experiments/experiment-report.js";

const TEST_TOKEN = "synthetic-experiment-ai-token-0123456789";
const ALLOWED_ORIGIN = "http://127.0.0.1:4173";

async function makeTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

function makeTransformSnapshot(overrides = {}) {
  const defaultSnapshot = {
    id: "exp-transform-1",
    title: "3D Scaling Transform",
    revision: 3,
    record: {
      version: 1,
      type: "experiment",
      data: {
        appId: "math-lab",
        state: {
          category: "math",
          labId: "transform",
          input: "2 0 0\n0 3 0\n0 0 4",
          seed: 0,
          index: 12,
        },
      },
    },
  };
  return {
    ...defaultSnapshot,
    ...overrides,
    record: overrides.record ?? defaultSnapshot.record,
  };
}

async function startLoopbackServer(dataDir, httpOptions = {}, configOverrides = {}) {
  const config = loadConfig(
    {},
    {
      host: "127.0.0.1",
      port: 0,
      token: TEST_TOKEN,
      allowedOrigins: [ALLOWED_ORIGIN],
      dataDir,
      ...configOverrides,
    },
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

function parseTransportUserPayload(payload) {
  const userMessage = payload?.messages?.find((msg) => msg.role === "user");
  return userMessage ? JSON.parse(userMessage.content) : null;
}

test("explainExperiment sends selected transform snapshot data, uses grounded citations, and excludes store secrets", async (t) => {
  const dataDir = await makeTempDir("christopia-exp-ai-ok-");
  const capturedPayloads = [];

  const srv = await startLoopbackServer(dataDir, {
    aiModel: "llama3.2",
    aiTransport: async (payload) => {
      capturedPayloads.push(payload);
      const userPayload = parseTransportUserPayload(payload);
      const firstExcerpt = userPayload?.excerpts?.[0];
      const quotes = firstExcerpt
        ? firstExcerpt.text
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => /^(Title:|Matrix dimensions:|Determinant:|Trace:)/.test(line))
        : [];
      return {
        message: {
          role: "assistant",
          content: JSON.stringify({
            supported: quotes.length > 0,
            citations: firstExcerpt?.id && quotes.length > 0 ? [firstExcerpt.id] : [],
            quotes,
          }),
        },
      };
    },
  });

  t.after(async () => {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  // Store unrelated private data to verify it is never forwarded to the AI model.
  const putRes = await fetch(`${srv.url}/files/private-secret`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${TEST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expectedRevision: 0,
      mutationId: "mut-private-secret",
      item: { secretNote: "TOP_SECRET_STORE_DATA_DO_NOT_LEAK" },
    }),
  });
  assert.equal(putRes.status, 200);

  const snapshot = makeTransformSnapshot();
  const explanation = await explainExperiment(snapshot, {
    baseUrl: srv.url,
    token: TEST_TOKEN,
  });

  assert.equal(typeof explanation, "string");
  assert.ok(explanation.trim().length > 0);
  assert.match(explanation, /\[Source-backed\]/);
  assert.match(explanation, /Determinant:\s*24/);
  assert.match(explanation, /Trace:\s*9/);
  assert.match(explanation, /Revision:\s*3/);

  assert.equal(capturedPayloads.length, 1);
  const sent = capturedPayloads[0];
  assert.equal(sent.model, "llama3.2");
  assert.equal(sent.stream, false);
  assert.equal("tools" in sent, false);

  const userPayload = parseTransportUserPayload(sent);
  assert.equal(userPayload.mode, "source_backed");
  assert.ok(Array.isArray(userPayload.excerpts));
  assert.ok(userPayload.excerpts.length >= 1 && userPayload.excerpts.length <= 6);

  const serializedSent = JSON.stringify(sent);
  assert.equal(serializedSent.includes(TEST_TOKEN), false);
  assert.equal(serializedSent.includes("TOP_SECRET_STORE_DATA_DO_NOT_LEAK"), false);
  assert.ok(
    serializedSent.includes("transform") || serializedSent.includes("3D Scaling Transform"),
    "expected selected transform snapshot metadata in AI payload",
  );
});

test("explainExperiment enforces citation grounding (rejects invalid citations, returns refusal on empty citations)", async (t) => {
  const dataDir = await makeTempDir("christopia-exp-ai-cite-");
  let nextResponse = null;

  const srv = await startLoopbackServer(dataDir, {
    aiModel: "llama3.2",
    aiTransport: async () => ({
      message: {
        role: "assistant",
        content: JSON.stringify(nextResponse),
      },
    }),
  });

  t.after(async () => {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const snapshot = makeTransformSnapshot();

  // 1. Out-of-scope citation ID -> server 502 invalid_citations -> rejects.
  nextResponse = {
    answer: "Claimed from an unknown source.",
    citations: ["nonexistent-excerpt-id"],
  };
  await assert.rejects(() =>
    explainExperiment(snapshot, {
      baseUrl: srv.url,
      token: TEST_TOKEN,
    }),
  );

  // 2. Empty citations on source-backed request -> server returns Refusal.
  nextResponse = {
    answer: "Unsupported claim that ignores excerpts.",
    citations: [],
  };
  const refusal = await explainExperiment(snapshot, {
    baseUrl: srv.url,
    token: TEST_TOKEN,
  });
  assert.equal(typeof refusal, "string");
  assert.match(refusal, /^Refusal/i);
  assert.equal(refusal.includes("Unsupported claim"), false);
});

test("latexReport exports a compilable LaTeX string and neutralizes unsafe LaTeX sequences", () => {
  const snapshot = makeTransformSnapshot();
  const explanation =
    "This 3D scaling transform scales x by 2, y by 3, and z by 4, giving determinant 24.";
  const tex = latexReport(snapshot, explanation);

  assert.equal(typeof tex, "string");
  assert.match(tex, /\\documentclass/);
  assert.match(tex, /\\begin\{document\}/);
  assert.match(tex, /\\end\{document\}/);
  assert.ok(tex.includes("3D Scaling Transform") || tex.includes("exp-transform-1"));
  assert.ok(tex.includes("determinant 24"));

  // Safe export: special characters and LaTeX command injections must be escaped/neutralized.
  const unsafeSnapshot = makeTransformSnapshot({
    title: "Shear & Scale 100% #1_test $x$ \\write18{rm -rf /}",
    record: {
      version: 1,
      type: "experiment",
      data: {
        appId: "math-lab",
        state: {
          category: "math",
          labId: "transform",
          input: "1 0 0\n0 1 0\n0 0 1",
          seed: 0,
          index: 0,
        },
      },
    },
  });
  const unsafeExplanation =
    "Check \\input{/etc/passwd} & ^tilde~ {braces} #hash 50% $math$ _sub.";
  const safeTex = latexReport(unsafeSnapshot, unsafeExplanation);

  assert.equal(typeof safeTex, "string");
  assert.match(safeTex, /\\documentclass/);
  assert.match(safeTex, /\\begin\{document\}/);
  assert.match(safeTex, /\\end\{document\}/);
  assert.equal(safeTex.includes("\\write18{"), false);
  assert.equal(safeTex.includes("\\input{"), false);
});

test("explainExperiment denies unauthenticated requests, non-loopback baseUrl, and invalid snapshots", async (t) => {
  const dataDir = await makeTempDir("christopia-exp-ai-deny-");
  let transportCalls = 0;

  const srv = await startLoopbackServer(dataDir, {
    aiModel: "llama3.2",
    aiTransport: async () => {
      transportCalls += 1;
      return {
        message: {
          role: "assistant",
          content: JSON.stringify({ answer: "ok", citations: [] }),
        },
      };
    },
  });

  t.after(async () => {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const snapshot = makeTransformSnapshot();

  // Wrong bearer token -> 401 from server.
  await assert.rejects(() =>
    explainExperiment(snapshot, {
      baseUrl: srv.url,
      token: "wrong-bearer-token",
    }),
  );

  // Empty bearer token -> rejected.
  await assert.rejects(() =>
    explainExperiment(snapshot, {
      baseUrl: srv.url,
      token: "",
    }),
  );

  // Non-loopback URLs must be rejected client-side.
  await assert.rejects(() =>
    explainExperiment(snapshot, {
      baseUrl: "https://example.com",
      token: TEST_TOKEN,
    }),
  );
  await assert.rejects(() =>
    explainExperiment(snapshot, {
      baseUrl: "http://192.168.1.50:8787",
      token: TEST_TOKEN,
    }),
  );

  // Invalid snapshots must be rejected.
  await assert.rejects(() =>
    explainExperiment(null, {
      baseUrl: srv.url,
      token: TEST_TOKEN,
    }),
  );
  await assert.rejects(() =>
    explainExperiment(
      { id: "exp-bad", title: "Missing record", revision: 0 },
      { baseUrl: srv.url, token: TEST_TOKEN },
    ),
  );

  assert.equal(transportCalls, 0);
});

test("explainExperiment handles offline AI (503), unreachable loopback server, and AbortSignal", async (t) => {
  const dataDir = await makeTempDir("christopia-exp-ai-offline-");
  const prevModel = process.env.CHRISTOPIA_AI_MODEL;
  delete process.env.CHRISTOPIA_AI_MODEL;
  t.after(async () => {
    if (prevModel === undefined) delete process.env.CHRISTOPIA_AI_MODEL;
    else process.env.CHRISTOPIA_AI_MODEL = prevModel;
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const snapshot = makeTransformSnapshot();

  // 1. Server without aiModel configured -> 503 ai_offline.
  const srvUnconfigured = await startLoopbackServer(dataDir);
  try {
    await assert.rejects(() =>
      explainExperiment(snapshot, {
        baseUrl: srvUnconfigured.url,
        token: TEST_TOKEN,
      }),
    );
  } finally {
    await srvUnconfigured.close();
  }

  // 2. Server with aiTransport throwing AiError(503, "ai_offline") -> rejects.
  const srvOfflineAi = await startLoopbackServer(dataDir, {
    aiModel: "llama3.2",
    aiTransport: async () => {
      throw new AiError(503, "ai_offline", "Local AI service is offline.");
    },
  });
  try {
    await assert.rejects(() =>
      explainExperiment(snapshot, {
        baseUrl: srvOfflineAi.url,
        token: TEST_TOKEN,
      }),
    );
  } finally {
    await srvOfflineAi.close();
  }

  // 3. Unreachable loopback port (server closed before request).
  const unreachableUrl = srvOfflineAi.url;
  await assert.rejects(() =>
    explainExperiment(snapshot, {
      baseUrl: unreachableUrl,
      token: TEST_TOKEN,
    }),
  );

  // 4. Pre-aborted and in-flight AbortSignal.
  let releaseTransport;
  const transportGate = new Promise((resolve) => {
    releaseTransport = resolve;
  });
  const srvSlow = await startLoopbackServer(dataDir, {
    aiModel: "llama3.2",
    aiTransport: async (payload) => {
      await transportGate;
      const userPayload = parseTransportUserPayload(payload);
      const firstId = userPayload?.excerpts?.[0]?.id;
      return {
        message: {
          role: "assistant",
          content: JSON.stringify({
            answer: "Delayed response.",
            citations: firstId ? [firstId] : [],
          }),
        },
      };
    },
  });

  try {
    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(() =>
      explainExperiment(snapshot, {
        baseUrl: srvSlow.url,
        token: TEST_TOKEN,
        signal: preAborted.signal,
      }),
    );

    const inFlightController = new AbortController();
    const pending = explainExperiment(snapshot, {
      baseUrl: srvSlow.url,
      token: TEST_TOKEN,
      signal: inFlightController.signal,
    });
    inFlightController.abort();
    await assert.rejects(() => pending);
  } finally {
    releaseTransport();
    await srvSlow.close();
  }
});
