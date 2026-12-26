import test from "node:test";
import assert from "node:assert/strict";
import {
  describeExperiment,
  escapeLatex,
  explainExperiment,
  latexReport,
} from "../apps/experiments/experiment-report.js";
import { MAX_EXCERPT_CHARS } from "../apps/assistant/assistant-core.js";

function makeTransformRecord({
  input = "2 0 0\n0 3 0\n0 0 1.5",
  seed = 4,
  index = 7,
  notes = "Scaling along all three axes.",
  extra = {},
} = {}) {
  return {
    version: 1,
    type: "experiment",
    data: {
      appId: "math-lab",
      state: {
        category: "math",
        labId: "transform",
        input,
        seed,
        index,
        notes,
        ...extra,
      },
    },
  };
}

test("describeExperiment computes determinant, volume scale, orientation, settings, and notes deterministically", () => {
  const positiveRecord = makeTransformRecord({
    input: "2 0 0\n0 3 0\n0 0 1.5",
    seed: 2,
    index: 5,
    notes: "Positive diagonal scaling",
    extra: { speed: 1.5 },
  });
  const first = describeExperiment(positiveRecord);
  const second = describeExperiment(positiveRecord);
  assert.equal(first, second);
  assert.match(first, /Determinant: 9/);
  assert.match(first, /volume scale factor: 9/i);
  assert.match(first, /orientation-preserving/i);
  assert.match(first, /Trace: 6\.5/);
  assert.match(first, /invertible: yes/i);
  assert.match(first, /seed=2/);
  assert.match(first, /index=5/);
  assert.match(first, /speed=1\.5/);
  assert.match(first, /Notes: Positive diagonal scaling/);

  const reflectionRecord = makeTransformRecord({
    input: "-1 0\n0 2",
    notes: "Reflection across y-axis",
  });
  const reflectionDesc = describeExperiment(reflectionRecord);
  assert.match(reflectionDesc, /2x2 \(rank 2\)/);
  assert.match(reflectionDesc, /Determinant: -2/);
  assert.match(reflectionDesc, /scale factor: 2/i);
  assert.match(reflectionDesc, /orientation-reversing/i);

  const singularRecord = makeTransformRecord({
    input: "1 2\n2 4",
    notes: "Rank-1 collapse",
  });
  const singularDesc = describeExperiment(singularRecord);
  assert.match(singularDesc, /2x2 \(rank 1\)/);
  assert.match(singularDesc, /Determinant: 0/);
  assert.match(singularDesc, /degenerate/i);
  assert.match(singularDesc, /invertible: no/i);
});

test("describeExperiment handles standalone matrix records and rejects invalid records", () => {
  const matrixDesc = describeExperiment({
    version: 1,
    type: "matrix",
    data: { text: "1 2 3\n4 5 6", op: "rref" },
  });
  assert.match(matrixDesc, /Matrix record \(operation: rref\)/);
  assert.match(matrixDesc, /2x3 \(rank 2\)/);

  assert.throws(() => describeExperiment(null));
  assert.throws(() => describeExperiment({ version: 99, type: "matrix", data: {} }));
});

test("explainExperiment calls askModel with only current record and question and returns AI answer string", async () => {
  const longNotes = "A".repeat(1200);
  const snapshot = {
    id: "exp-42",
    title: "Shear & Scale",
    revision: 3,
    record: makeTransformRecord({
      input: "1 1\n0 2",
      notes: longNotes,
    }),
  };

  let capturedBody = null;
  let capturedAuth = null;
  const ac = new AbortController();

  const answer = await explainExperiment(snapshot, {
    baseUrl: "http://127.0.0.1:8787",
    token: "secret-token",
    signal: ac.signal,
    fetchImpl: async (url, init) => {
      assert.equal(url, "http://127.0.0.1:8787/ai");
      assert.equal(init.signal, ac.signal);
      capturedAuth = init.headers.Authorization;
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        redirected: false,
        async json() {
          return {
            answer:
              "[Source-backed] Title: Shear & Scale | Revision: 3 Matrix dimensions: 2x2 (rank 2). Determinant: 2; area/volume scale factor: 2; orientation: orientation-preserving (det > 0). Trace: 3; invertible: yes.",
            citations: ["exp-42"],
          };
        },
      };
    },
  });

  assert.equal(capturedAuth, "Bearer secret-token");
  assert.equal(capturedBody.excerpts.length, 1);
  assert.equal(capturedBody.excerpts[0].id, "exp-42");
  assert.ok(capturedBody.excerpts[0].text.length <= MAX_EXCERPT_CHARS);
  assert.match(capturedBody.excerpts[0].text, /Revision:\s*3/);
  assert.match(capturedBody.excerpts[0].text, /Determinant:\s*2/);
  assert.match(capturedBody.excerpts[0].text, /Trace:\s*3/);
  assert.match(capturedBody.question, /Shear & Scale/);
  assert.match(capturedBody.question, /revision 3/i);
  assert.match(capturedBody.question, /determinant/i);
  assert.match(capturedBody.question, /trace/i);
  assert.match(answer, /Determinant:\s*2/);
  assert.match(answer, /Trace:\s*3/);
  assert.match(answer, /Revision:\s*3/);
});

test("explainExperiment preserves server refusal and never falls back to offline description", async () => {
  const snapshot = {
    id: "exp-99",
    title: "Rotation",
    revision: 1,
    record: makeTransformRecord({ input: "0 -1\n1 0" }),
  };

  const serverRefusal =
    "Refusal (source-backed): The provided excerpts do not contain sufficient cited support to answer this question.";

  const refusalAnswer = await explainExperiment(snapshot, {
    baseUrl: "http://127.0.0.1:8787",
    token: "tok",
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      redirected: false,
      async json() {
        return { answer: serverRefusal, citations: [] };
      },
    }),
  });
  assert.equal(refusalAnswer, serverRefusal);

  await assert.rejects(
    () =>
      explainExperiment(snapshot, {
        baseUrl: "http://127.0.0.1:8787",
        token: "tok",
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          redirected: false,
          async json() {
            return { unsupported: true, answer: "Nope", citations: [] };
          },
        }),
      }),
    /refused: unsupported/i,
  );

  await assert.rejects(
    () =>
      explainExperiment(snapshot, {
        baseUrl: "http://127.0.0.1:8787",
        token: "tok",
        fetchImpl: async () => {
          throw new Error("Network offline");
        },
      }),
    /Network offline/,
  );

  await assert.rejects(
    () =>
      explainExperiment(snapshot, {
        baseUrl: "https://example.com",
        token: "tok",
        fetchImpl: async () => {
          throw new Error("should not reach fetch");
        },
      }),
    /loopback/i,
  );
});

test("latexReport produces standalone LaTeX with matrix formula, revision, explanation, and escapes injection", () => {
  const injection =
    "\\immediate\\write18{rm -rf /} \\input{/etc/passwd} $x^2$ % comment & #1 _ ~ <tag>";
  const snapshot = {
    id: "snap_1&2",
    title: "Test {Injection} #1",
    revision: "rev_7%bad",
    record: makeTransformRecord({
      input: "2 -1\n1 3",
      notes: `Notes with ${injection}`,
    }),
  };

  const tex = latexReport(snapshot, `AI says: ${injection}`);

  assert.match(tex, /^\\documentclass\{article\}/);
  assert.match(tex, /\\usepackage\{amsmath,amssymb\}/);
  assert.match(tex, /\\begin\{document\}/);
  assert.match(tex, /\\end\{document\}\s*$/);
  assert.match(tex, /\\begin\{bmatrix\}\s*2 & -1 \\\\\s*1 & 3\s*\\end\{bmatrix\}/);
  assert.match(tex, /\\det\(A\) = 7/);
  assert.match(tex, /Revision rev\\_7\\%bad/);
  assert.match(tex, /AI says:/);

  // Ensure no unescaped injection commands or raw math/comment delimiters remain
  assert.equal(tex.includes("\\immediate"), false);
  assert.equal(tex.includes("\\write18"), false);
  assert.equal(tex.includes("\\input{"), false);
  assert.equal(tex.includes("$x^2$"), false);
  assert.ok(tex.includes("\\textbackslash{}immediate\\textbackslash{}write18\\{rm -rf /\\}"));
  assert.ok(tex.includes("\\$x\\textasciicircum{}2\\$"));
  assert.ok(tex.includes("\\% comment \\& \\#1 \\_ \\textasciitilde{}"));
  assert.ok(tex.includes("\\textless{}tag\\textgreater{}"));

  // Direct escapeLatex sanity check
  assert.equal(escapeLatex("a\\b{c}$d%e#f_g^h~i"), "a\\textbackslash{}b\\{c\\}\\$d\\%e\\#f\\_g\\textasciicircum{}h\\textasciitilde{}i");
});
