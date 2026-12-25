// Reproducible latency benchmark for christopia-server.
// Usage: node test/perf-benchmark.mjs [--out /tmp/server-before.json] [--iters 25]
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { writeFileSync } from "node:fs";
import { startServer } from "../src/server.mjs";
import { provisionInviteCode } from "../src/online-admin.mjs";

function parseCli(argv) {
  let iters = 12;
  let outPath = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--iters" && argv[i + 1]) iters = Math.max(3, Number(argv[++i]) || 12);
    else if (argv[i] === "--out" && argv[i + 1]) outPath = argv[++i];
  }
  return { iters, outPath };
}

function summarize(samples) {
  const s = [...samples].sort((a, b) => a - b);
  const sum = s.reduce((a, b) => a + b, 0);
  const p = (q) => s[Math.min(s.length - 1, Math.max(0, Math.ceil((q / 100) * s.length) - 1))];
  return {
    count: s.length,
    minMs: Number(s[0].toFixed(3)),
    p50Ms: Number(p(50).toFixed(3)),
    meanMs: Number((sum / s.length).toFixed(3)),
    p95Ms: Number(p(95).toFixed(3)),
    maxMs: Number(s[s.length - 1].toFixed(3)),
  };
}

async function bench(iters, fn) {
  const samples = [];
  for (let i = 0; i < iters; i++) {
    const t0 = performance.now();
    await fn(i);
    samples.push(performance.now() - t0);
  }
  return summarize(samples);
}

async function main() {
  const { iters, outPath } = parseCli(process.argv.slice(2));
  const prevInvites = process.env.CHRISTOPIA_ONLINE_INVITES;
  process.env.CHRISTOPIA_ONLINE_INVITES = "1";
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "christopia-srv-bench-"));
  const token = "bench-home-secret-token-123456";
  const origin = "http://127.0.0.1:8124";
  const srv = await startServer({
    host: "127.0.0.1",
    port: 0,
    token,
    allowedOrigins: [origin],
    dataDir: tmpDir,
  });

  const api = async (pathname, { method = "GET", auth = token, body = undefined, acceptEncoding = "gzip" } = {}) => {
    const headers = { Origin: origin };
    if (auth) headers.Authorization = `Bearer ${auth}`;
    if (acceptEncoding) headers["Accept-Encoding"] = acceptEncoding;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(`${srv.url}${pathname}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`${method} ${pathname} -> ${res.status}: ${JSON.stringify(data)}`);
    return data;
  };

  try {
    // Seed 30 Drive files for realistic GET /files payload
    for (let i = 0; i < 30; i++) {
      await api(`/files/doc-${i}`, {
        method: "PUT",
        body: {
          expectedRevision: 0,
          mutationId: `seed-${i}`,
          item: { title: `Document ${i}`, payload: "x".repeat(2048), index: i },
        },
      });
    }

    // Seed two Online users & friendship + social items + experiment
    const codeA = await provisionInviteCode({ dataDir: tmpDir, role: "user" });
    const codeB = await provisionInviteCode({ dataDir: tmpDir, role: "user" });

    const tColdOnline0 = performance.now();
    const regA = await api("/online/register", {
      method: "POST",
      auth: null,
      body: { username: "alice", password: "password123", code: codeA.code },
    });
    const coldOnlineInitMs = Number((performance.now() - tColdOnline0).toFixed(2));

    const regB = await api("/online/register", {
      method: "POST",
      auth: null,
      body: { username: "bob", password: "password123", code: codeB.code },
    });
    const tokA = regA.token;
    const tokB = regB.token;

    await api("/online/invite", { method: "POST", auth: tokA, body: { username: "bob" } });
    await api("/online/accept", { method: "POST", auth: tokB, body: { username: "alice" } });
    for (let i = 0; i < 15; i++) {
      await api("/online/social", {
        method: "POST",
        auth: tokA,
        body: { op: "create", kind: "message", to: "bob", text: `Hello message ${i}`, mutationId: `m-${i}` },
      });
    }
    const exp = await api("/online/experiments", {
      method: "POST",
      auth: tokA,
      body: {
        op: "create",
        title: "Bench Exp",
        mutationId: "exp-seed",
        record: { version: 1, type: "note", data: { text: "Benchmark experiment content" } },
      },
    });

    const values1000 = Array.from({ length: 1000 }, (_, i) => ((i * 37) % 1000) / 10);

    const results = {
      meta: {
        timestamp: new Date().toISOString(),
        node: process.version,
        platform: `${os.platform()} ${os.release()} ${os.arch()}`,
        iters,
      },
      coldOnlineInitMs,
      endpoints: {
        "GET /health": await bench(iters, () => api("/health", { auth: null })),
        "GET /status": await bench(iters, () => api("/status")),
        "GET /files (30 docs)": await bench(iters, () => api("/files")),
        "PUT /files/:id": await bench(iters, (i) =>
          api("/files/bench-mut", {
            method: "PUT",
            body: {
              expectedRevision: i,
              mutationId: `put-${i}`,
              item: { title: "Bench", rev: i, body: "payload".repeat(64) },
            },
          }),
        ),
        "POST /jobs (1000 vals)": await bench(iters, () =>
          api("/jobs", { method: "POST", body: { values: values1000 } }),
        ),
        "POST /online/me": await bench(iters, () => api("/online/me", { method: "POST", auth: tokA, body: {} })),
        "POST /online/state": await bench(iters, () =>
          api("/online/state", { method: "POST", auth: tokA, body: {} }),
        ),
        "POST /online/arcade(state)": await bench(iters, () =>
          api("/online/arcade", { method: "POST", auth: tokA, body: { op: "state", to: "bob" } }),
        ),
        "POST /online/arcade(paint)": await bench(iters, (i) =>
          api("/online/arcade", {
            method: "POST",
            auth: tokA,
            body: { op: "paint", to: "bob", index: i % 256, color: (i % 5) + 1, expectedRevision: i, mutationId: `p-${i}` },
          }),
        ),
        "POST /online/experiments(list)": await bench(iters, () =>
          api("/online/experiments", { method: "POST", auth: tokA, body: { op: "list" } }),
        ),
        "POST /online/experiments(history)": await bench(iters, () =>
          api("/online/experiments", { method: "POST", auth: tokA, body: { op: "history", id: exp.id } }),
        ),
        "POST /online/social(journalGet)": await bench(iters, () =>
          api("/online/social", { method: "POST", auth: tokA, body: { op: "journalGet" } }),
        ),
      },
    };

    if (outPath) {
      writeFileSync(outPath, JSON.stringify(results, null, 2) + "\n", "utf8");
    }

    console.log(`=== christopia-server Latency Benchmark (${iters} iters) ===`);
    console.log(`Cold online init + register: ${coldOnlineInitMs} ms`);
    for (const [name, s] of Object.entries(results.endpoints)) {
      console.log(
        `  ${name.padEnd(36)} p50=${String(s.p50Ms).padStart(7)}ms  mean=${String(s.meanMs).padStart(7)}ms  p95=${String(s.p95Ms).padStart(7)}ms`,
      );
    }
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
    if (prevInvites === undefined) delete process.env.CHRISTOPIA_ONLINE_INVITES;
    else process.env.CHRISTOPIA_ONLINE_INVITES = prevInvites;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
