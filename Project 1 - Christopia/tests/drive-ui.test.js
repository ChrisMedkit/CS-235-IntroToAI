import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeTypedRecord,
  safeDestinations,
  isRecordValid,
  formatRecordPreview,
  parseImportedPayload,
} from "../apps/drive/drive-ui.js";

const MATH_LAB_EXPERIMENT = {
  version: 1,
  type: "experiment",
  data: {
    appId: "math-lab",
    state: {
      labId: "transform",
      seed: 0,
      input: "2 0 0\n0 3 0\n0 0 4",
    },
  },
};

const CS_LAB_EXPERIMENT = {
  version: 1,
  type: "experiment",
  data: {
    appId: "cs-lab",
    state: {
      labId: "finite-automata",
      seed: 0,
      input: "abab",
    },
  },
};

test("normalizeTypedRecord accepts valid math-lab and cs-lab experiment records", () => {
  const mathRec = normalizeTypedRecord(MATH_LAB_EXPERIMENT);
  assert.equal(mathRec.type, "experiment");
  assert.equal(mathRec.data.appId, "math-lab");
  assert.equal(mathRec.data.state.labId, "transform");

  const csRec = normalizeTypedRecord(CS_LAB_EXPERIMENT);
  assert.equal(csRec.type, "experiment");
  assert.equal(csRec.data.appId, "cs-lab");
  assert.equal(csRec.data.state.labId, "finite-automata");
});

test("normalizeTypedRecord accepts matrix, function, table, note, and image records", () => {
  assert.equal(
    normalizeTypedRecord({
      version: 1,
      type: "matrix",
      data: { text: "1 0\n0 1", op: "rref" },
    }).type,
    "matrix",
  );
  assert.equal(
    normalizeTypedRecord({
      version: 1,
      type: "table",
      data: { rows: [[1, 2], [3, 4]] },
    }).type,
    "table",
  );
  assert.equal(
    normalizeTypedRecord({
      version: 1,
      type: "image",
      data: {
        src: "data:image/png;base64,iVBORw0KGgo=",
      },
    }).type,
    "image",
  );
});

test("normalizeTypedRecord rejects journal, social, and invalid experiment records", () => {
  for (const forbidden of ["social", "journal", "forum", "events", "friends", "vault"]) {
    assert.throws(
      () => normalizeTypedRecord({ version: 1, type: forbidden, data: {} }),
      /Unsupported record type/i,
    );
    assert.throws(
      () =>
        normalizeTypedRecord({
          version: 1,
          type: "experiment",
          data: { appId: forbidden, state: { secret: "x" } },
        }),
      /Unsupported experiment app|not allowed|not a supported/i,
    );
  }

  assert.throws(
    () =>
      normalizeTypedRecord({
        version: 1,
        type: "experiment",
        data: { appId: "unknown-app", state: {} },
      }),
    /not a supported experiment tool/i,
  );
  assert.throws(
    () =>
      normalizeTypedRecord({
        version: 1,
        type: "experiment",
        data: { appId: "math-lab", state: { bad: Number.NaN } },
      }),
    /NaN or Infinity/i,
  );
});

test("safeDestinations returns math-lab and cs-lab for valid experiments and blocks social", () => {
  assert.deepEqual(safeDestinations(MATH_LAB_EXPERIMENT), ["math-lab"]);
  assert.deepEqual(safeDestinations(CS_LAB_EXPERIMENT), ["cs-lab"]);
  assert.deepEqual(
    safeDestinations({
      version: 1,
      type: "matrix",
      data: { text: "2 0 0\n0 3 0\n0 0 4", op: "rref" },
    }),
    ["matrix", "math-lab"],
  );
  assert.deepEqual(
    safeDestinations({
      version: 1,
      type: "experiment",
      data: { appId: "journal", state: {} },
    }),
    [],
  );
  assert.deepEqual(safeDestinations({ version: 1, type: "journal", data: {} }), []);
});

test("isRecordValid validates experiments and rejects social/invalid records", () => {
  assert.equal(isRecordValid(MATH_LAB_EXPERIMENT), true);
  assert.equal(isRecordValid(CS_LAB_EXPERIMENT), true);
  assert.equal(
    isRecordValid({
      version: 1,
      type: "experiment",
      data: { appId: "journal", state: {} },
    }),
    false,
  );
  assert.equal(isRecordValid({ version: 1, type: "social", data: {} }), false);
});

test("formatRecordPreview formats experiments safely and never leaks invalid/social records", () => {
  const mathPreview = formatRecordPreview(MATH_LAB_EXPERIMENT);
  assert.match(mathPreview, /App: Math Lab/);
  assert.match(mathPreview, /Lab: transform/);

  const csPreview = formatRecordPreview(CS_LAB_EXPERIMENT);
  assert.match(csPreview, /App: CS Lab/);
  assert.match(csPreview, /Lab: finite-automata/);

  const socialExpPreview = formatRecordPreview({
    version: 1,
    type: "experiment",
    data: { appId: "journal", state: { secret: "must-not-appear" } },
  });
  assert.equal(socialExpPreview, "Record failed validation.");
  assert.doesNotMatch(socialExpPreview, /must-not-appear/);

  assert.equal(
    formatRecordPreview({ version: 1, type: "journal", data: { text: "secret" } }),
    "Unsupported record type.",
  );
});

test("parseImportedPayload imports valid experiment JSON and bundles while rejecting social", () => {
  const single = parseImportedPayload(JSON.stringify(MATH_LAB_EXPERIMENT), "My Math Exp");
  assert.equal(single.kind, "single");
  assert.equal(single.name, "My Math Exp");
  assert.equal(single.record.type, "experiment");
  assert.equal(single.record.data.appId, "math-lab");

  const bundle = parseImportedPayload(
    JSON.stringify({
      kind: "christopia-drive-bundle",
      version: 1,
      items: [
        { id: "f1", parentId: null, name: "Labs", record: null },
        { id: "e1", parentId: "f1", name: "Automata", record: CS_LAB_EXPERIMENT },
      ],
    }),
  );
  assert.equal(bundle.kind, "bundle");
  assert.equal(bundle.items.length, 2);
  assert.equal(bundle.items[1].record.data.appId, "cs-lab");

  assert.throws(() =>
    parseImportedPayload(
      JSON.stringify({
        version: 1,
        type: "experiment",
        data: { appId: "journal", state: {} },
      }),
    ),
  );
});
