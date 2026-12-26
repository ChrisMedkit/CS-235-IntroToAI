import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_IMPORT_BYTES,
  MAX_BUNDLE_ITEMS,
  MAX_BUNDLE_DEPTH,
  MAX_JSON_DEPTH,
  normalizeTypedRecord,
  parseImportedPayload,
  planBundleImport,
  cloneBoundedJson,
} from "../core/security/drive-import.js";

const VALID_NOTE = {
  version: 1,
  type: "note",
  data: { text: "\\section{Intro}\nHello Christopia." },
};

const VALID_MATRIX = {
  version: 1,
  type: "matrix",
  data: { text: "1 0\n0 1", op: "rref" },
};

const VALID_FUNCTION = {
  version: 1,
  type: "function",
  data: {
    expressions: ["sin(x)"],
    mode: "2d",
    ranges: [-10, 10, -10, 10],
    points: [[0, 0], [1, 1]],
  },
};

const VALID_TABLE = {
  version: 1,
  type: "table",
  data: { rows: [[1, 2], [3, 4]] },
};

const VALID_IMAGE = {
  version: 1,
  type: "image",
  data: { src: "data:image/png;base64,iVBORw0KGgo=" },
};

const VALID_EXPERIMENT = {
  version: 1,
  type: "experiment",
  data: {
    appId: "math-lab",
    state: { category: "math", labId: "transform", seed: 0, input: "1 0\n0 1" },
  },
};

test("roundtrip: legitimate exported Drive bundle with nested folders and all record types", () => {
  const exportedBundle = {
    kind: "christopia-drive-bundle",
    version: 1,
    exportedAt: "2026-12-25T16:00:00.000Z",
    // Intentionally place children before parents to verify topological ordering.
    items: [
      { id: "doc-exp", parentId: "sub-1", name: "Transform Lab", record: VALID_EXPERIMENT },
      { id: "doc-img", parentId: "sub-1", name: "Scan", record: VALID_IMAGE },
      { id: "sub-1", parentId: "root-1", name: "Labs", record: null },
      { id: "doc-fn", parentId: "root-1", name: "Sine", record: VALID_FUNCTION },
      { id: "doc-tbl", parentId: "root-1", name: "Data", record: VALID_TABLE },
      { id: "doc-mat", parentId: null, name: "Identity", record: VALID_MATRIX },
      { id: "doc-note", parentId: null, name: "Readme", record: VALID_NOTE },
      { id: "root-1", parentId: null, name: "Coursework", record: null },
    ],
  };

  const parsed = parseImportedPayload(JSON.stringify(exportedBundle));
  assert.equal(parsed.kind, "bundle");
  assert.equal(parsed.items.length, 8);

  const plan = planBundleImport(parsed, [], { targetFolderId: null, autoRename: false });
  assert.equal(plan.length, 8);

  // Verify every parent appears before its children in the execution plan.
  const seen = new Set();
  for (const step of plan) {
    if (step.sourceParentId !== null) {
      assert.ok(seen.has(step.sourceParentId), `Parent ${step.sourceParentId} must precede ${step.sourceId}`);
    }
    seen.add(step.sourceId);
  }

  // Simulate creating items and re-exporting to verify full roundtrip fidelity.
  const idMap = new Map();
  let seq = 1;
  const created = plan.map((step) => {
    const id = `drive-${seq++}`;
    idMap.set(step.sourceId, id);
    return {
      id,
      parentId: step.sourceParentId ? idMap.get(step.sourceParentId) : null,
      name: step.name,
      record: step.record,
    };
  });

  const reExported = {
    kind: "christopia-drive-bundle",
    version: 1,
    exportedAt: new Date().toISOString(),
    items: created,
  };
  const reparsed = parseImportedPayload(JSON.stringify(reExported));
  assert.equal(reparsed.kind, "bundle");
  assert.equal(reparsed.items.length, 8);
  const byName = new Map(reparsed.items.map((item) => [item.name, item]));
  assert.deepEqual(byName.get("Transform Lab").record, VALID_EXPERIMENT);
  assert.deepEqual(byName.get("Sine").record, VALID_FUNCTION);
  assert.deepEqual(byName.get("Identity").record, VALID_MATRIX);
  assert.deepEqual(byName.get("Readme").record, VALID_NOTE);
  assert.deepEqual(byName.get("Data").record, VALID_TABLE);
  assert.deepEqual(byName.get("Scan").record, VALID_IMAGE);
});

test("roundtrip: single record and wrapped record preserve data", () => {
  const bare = parseImportedPayload(JSON.stringify(VALID_MATRIX), "Matrix A");
  assert.equal(bare.kind, "single");
  assert.equal(bare.name, "Matrix A");
  assert.deepEqual(bare.record, VALID_MATRIX);

  const wrapped = parseImportedPayload(
    JSON.stringify({ version: 1, name: "Wrapped Note", record: VALID_NOTE }),
  );
  assert.equal(wrapped.kind, "single");
  assert.equal(wrapped.name, "Wrapped Note");
  assert.deepEqual(wrapped.record, VALID_NOTE);
});

test("negative: rejects oversized, deeply nested, and prototype-polluting JSON", () => {
  const oversized = JSON.stringify({
    version: 1,
    type: "note",
    data: { text: "a".repeat(MAX_IMPORT_BYTES + 100) },
  });
  assert.throws(() => parseImportedPayload(oversized), /512 KB/i);

  // Build JSON deeper than MAX_JSON_DEPTH.
  let deep = { a: 1 };
  for (let i = 0; i <= MAX_JSON_DEPTH + 2; i++) {
    deep = { nested: deep };
  }
  assert.throws(() => cloneBoundedJson(deep), /maximum depth/i);
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          version: 1,
          type: "experiment",
          data: { appId: "math-lab", state: deep },
        }),
      ),
    /maximum depth/i,
  );

  // Explicit __proto__ / constructor / prototype keys must be rejected, not stripped.
  assert.throws(
    () =>
      parseImportedPayload(
        '{"kind":"christopia-drive-bundle","version":1,"items":[{"id":"1","parentId":null,"name":"N","record":null}],"__proto__":{"polluted":true}}',
      ),
    /forbidden property "__proto__"/i,
  );
  assert.throws(
    () =>
      normalizeTypedRecord(
        JSON.parse('{"version":1,"type":"note","data":{"text":"ok","constructor":{"x":1}}}'),
      ),
    /forbidden property|unexpected property/i,
  );
  assert.throws(
    () => normalizeTypedRecord({ version: 1, type: "note", data: { text: "ok" }, extra: 1 }),
    /unexpected property/i,
  );
});

test("negative: rejects malformed bundle envelopes and graph/tree violations", () => {
  // Wrong kind or missing kind when items is present
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "social-vault",
          version: 1,
          items: [{ id: "1", parentId: null, name: "A", record: null }],
        }),
      ),
    /Unsupported bundle kind/i,
  );
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          version: 1,
          items: [{ id: "1", parentId: null, name: "A", record: null }],
        }),
      ),
    /Unsupported bundle kind/i,
  );

  // Too many items
  const tooMany = Array.from({ length: MAX_BUNDLE_ITEMS + 1 }, (_, i) => ({
    id: `n-${i}`,
    parentId: null,
    name: `Note ${i}`,
    record: VALID_NOTE,
  }));
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({ kind: "christopia-drive-bundle", version: 1, items: tooMany }),
      ),
    /200-item limit/i,
  );

  // Duplicate IDs
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "christopia-drive-bundle",
          version: 1,
          items: [
            { id: "dup", parentId: null, name: "One", record: null },
            { id: "dup", parentId: null, name: "Two", record: VALID_NOTE },
          ],
        }),
      ),
    /duplicate item id/i,
  );

  // Dangling parentId
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "christopia-drive-bundle",
          version: 1,
          items: [{ id: "n1", parentId: "missing-folder", name: "Orphan", record: VALID_NOTE }],
        }),
      ),
    /missing parentId/i,
  );

  // Parent is a document, not a folder
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "christopia-drive-bundle",
          version: 1,
          items: [
            { id: "doc1", parentId: null, name: "Doc", record: VALID_NOTE },
            { id: "doc2", parentId: "doc1", name: "Child", record: VALID_NOTE },
          ],
        }),
      ),
    /must reference a folder/i,
  );

  // Self-cycle and 2-node cycle (including disconnected cycle alongside a valid root)
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "christopia-drive-bundle",
          version: 1,
          items: [{ id: "f1", parentId: "f1", name: "Self", record: null }],
        }),
      ),
    /circular folder reference/i,
  );
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "christopia-drive-bundle",
          version: 1,
          items: [
            { id: "root", parentId: null, name: "Root", record: null },
            { id: "a", parentId: "b", name: "A", record: null },
            { id: "b", parentId: "a", name: "B", record: null },
          ],
        }),
      ),
    /circular folder reference/i,
  );

  // Folder depth > MAX_BUNDLE_DEPTH
  const deepFolders = [];
  for (let i = 0; i <= MAX_BUNDLE_DEPTH; i++) {
    deepFolders.push({
      id: `f-${i}`,
      parentId: i === 0 ? null : `f-${i - 1}`,
      name: `Level ${i}`,
      record: null,
    });
  }
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({ kind: "christopia-drive-bundle", version: 1, items: deepFolders }),
      ),
    /depth exceeds/i,
  );
});

test("negative: prevents private/social data and malformed records in bundles", () => {
  for (const forbidden of ["social", "journal", "forum", "events", "friends", "vault"]) {
    assert.throws(
      () =>
        parseImportedPayload(
          JSON.stringify({
            kind: "christopia-drive-bundle",
            version: 1,
            items: [
              {
                id: "bad",
                parentId: null,
                name: "Private",
                record: { version: 1, type: forbidden, data: { secret: "x" } },
              },
            ],
          }),
        ),
      /Unsupported record type/i,
    );
  }

  // Social category/appId smuggled inside experiment state
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "christopia-drive-bundle",
          version: 1,
          items: [
            {
              id: "bad-exp",
              parentId: null,
              name: "Smuggled",
              record: {
                version: 1,
                type: "experiment",
                data: { appId: "math-lab", state: { category: "social", entries: ["secret"] } },
              },
            },
          ],
        }),
      ),
    /Social or private app state/i,
  );

  // Unexpected key on bundle entry (e.g. trashed/vault metadata)
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "christopia-drive-bundle",
          version: 1,
          items: [
            {
              id: "x",
              parentId: null,
              name: "Extra",
              record: VALID_NOTE,
              vault: { encrypted: true },
            },
          ],
        }),
      ),
    /unexpected property/i,
  );

  // Malformed record (undefined record or bad image data URL)
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "christopia-drive-bundle",
          version: 1,
          items: [{ id: "x", parentId: null, name: "MissingRec" }],
        }),
      ),
    /typed JSON object/i,
  );
  assert.throws(
    () =>
      parseImportedPayload(
        JSON.stringify({
          kind: "christopia-drive-bundle",
          version: 1,
          items: [
            {
              id: "img",
              parentId: null,
              name: "SVG",
              record: {
                version: 1,
                type: "image",
                data: { src: "data:image/svg+xml;base64,PHN2Zz4=" },
              },
            },
          ],
        }),
      ),
    /safe base64 raster/i,
  );
});

test("planBundleImport rejects conflicts before any writes and resolves autoRename deterministically", () => {
  const bundle = parseImportedPayload(
    JSON.stringify({
      kind: "christopia-drive-bundle",
      version: 1,
      items: [
        { id: "f1", parentId: null, name: "Labs", record: null },
        { id: "n1", parentId: "f1", name: "Notes", record: VALID_NOTE },
        { id: "n2", parentId: "f1", name: "notes", record: VALID_NOTE },
      ],
    }),
  );

  // Intra-bundle case-insensitive sibling conflict rejected before writes
  assert.throws(
    () => planBundleImport(bundle, [], { targetFolderId: null, autoRename: false }),
    /Duplicate name/i,
  );

  // Conflict with existing active item in destination folder rejected before writes
  const existing = [
    { id: "existing-1", parentId: "dest", name: "Labs", record: null, trashed: false },
    { id: "trashed-1", parentId: "dest", name: "Old", record: null, trashed: true },
  ];
  assert.throws(
    () => planBundleImport(bundle, existing, { targetFolderId: "dest", autoRename: false }),
    /Duplicate name "Labs"/i,
  );

  // With autoRename: true, both existing and intra-bundle collisions are resolved cleanly
  const plan = planBundleImport(bundle, existing, { targetFolderId: "dest", autoRename: true });
  assert.deepEqual(
    plan.map((p) => p.name),
    ["Labs (2)", "Notes", "notes (2)"],
  );
});
