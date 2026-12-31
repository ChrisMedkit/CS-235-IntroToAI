import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  MAX_IMPORT_BYTES,
  MAX_BUNDLE_ITEMS,
  MAX_BUNDLE_DEPTH,
  MAX_JSON_DEPTH,
  BUNDLE_KIND,
  BUNDLE_VERSION_LEGACY,
  BUNDLE_VERSION_VERIFIED,
  BUNDLE_HASH_ALGORITHM,
  BUNDLE_CANONICAL_FORMAT,
  normalizeTypedRecord,
  parseImportedPayload,
  planBundleImport,
  previewBundleImport,
  cloneBoundedJson,
  canonicalizeJson,
  canonicalBundlePayload,
  computeSha256Hex,
  createVerifiedBundle,
  verifyBundleIntegrity,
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

test("canonicalizeJson and computeSha256Hex (SubtleCrypto + pure-JS fallback) match NIST SHA-256", async () => {
  assert.equal(BUNDLE_KIND, "christopia-drive-bundle");
  assert.equal(BUNDLE_VERSION_LEGACY, 1);
  assert.equal(BUNDLE_VERSION_VERIFIED, 2);
  assert.equal(BUNDLE_HASH_ALGORITHM, "SHA-256");
  assert.equal(BUNDLE_CANONICAL_FORMAT, "christopia-drive-canonical-v1");

  // Key sorting is deterministic regardless of insertion order and normalizes -0.
  assert.equal(
    canonicalizeJson({ z: 1, a: { c: -0, b: [2, 1] } }),
    '{"a":{"b":[2,1],"c":0},"z":1}',
  );

  // Rejects forbidden keys and depth > 32.
  assert.throws(
    () => canonicalizeJson(JSON.parse('{"__proto__":{"x":1}}')),
    /forbidden property "__proto__"/i,
  );
  let deep = { leaf: 1 };
  for (let i = 0; i <= 33; i++) deep = { n: deep };
  assert.throws(() => canonicalizeJson(deep), /maximum depth/i);

  // Verify SHA-256 against node:crypto across tricky padding boundaries & UTF-8.
  const vectors = [
    "",
    "abc",
    "a".repeat(55),
    "a".repeat(56),
    "a".repeat(64),
    "a".repeat(128),
    "Christopia Drive — Σ(x²) 🚀 日本語",
  ];

  // 1. Default runtime (SubtleCrypto)
  for (const input of vectors) {
    const expected = createHash("sha256").update(input, "utf8").digest("hex");
    assert.equal(await computeSha256Hex(input), expected);
  }

  // 2. Pure-JS SHA-256 fallback (simulate non-secure/offline context without crypto.subtle)
  const cryptoDesc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", {
    value: undefined,
    configurable: true,
    writable: true,
  });
  try {
    for (const input of vectors) {
      const expected = createHash("sha256").update(input, "utf8").digest("hex");
      assert.equal(await computeSha256Hex(input), expected);
    }
  } finally {
    if (cryptoDesc) Object.defineProperty(globalThis, "crypto", cryptoDesc);
  }
});

test("verified v2 backup roundtrip, canonical stability, tamper detection, and v1 backward compat", async () => {
  const rawItems = [
    // Simulate exporting a subfolder whose parent ("outside-root") is outside the exported set.
    {
      id: "folder-1",
      parentId: "outside-root",
      name: "Coursework",
      record: null,
      trashed: false,
      revision: 3,
      createdAt: 1000,
      updatedAt: 2000,
    },
    {
      id: "doc-note",
      parentId: "folder-1",
      name: "Readme",
      record: VALID_NOTE,
      trashed: false,
      revision: 2,
      createdAt: 1001,
      updatedAt: 2001,
    },
    { id: "doc-mat", parentId: "folder-1", name: "Identity", record: VALID_MATRIX },
    { id: "doc-fn", parentId: "folder-1", name: "Sine", record: VALID_FUNCTION },
    { id: "doc-tbl", parentId: "folder-1", name: "Data", record: VALID_TABLE },
    { id: "doc-img", parentId: "folder-1", name: "Scan", record: VALID_IMAGE },
    { id: "doc-exp", parentId: "folder-1", name: "Transform Lab", record: VALID_EXPERIMENT },
  ];

  const created = await createVerifiedBundle(rawItems, {
    scope: "folder",
    scopeName: "Coursework",
    exportedAt: "2026-12-31T08:00:00.000Z",
  });
  assert.equal(created.bundle.kind, BUNDLE_KIND);
  assert.equal(created.bundle.version, 2);
  assert.deepEqual(created.bundle.meta, {
    scope: "folder",
    scopeName: "Coursework",
    itemCount: 7,
    folderCount: 1,
    fileCount: 6,
  });
  assert.equal(created.bundle.integrity.algorithm, "SHA-256");
  assert.equal(created.bundle.integrity.canonical, "christopia-drive-canonical-v1");
  assert.equal(created.bundle.integrity.digest, created.digest);
  assert.match(created.digest, /^[0-9a-f]{64}$/);
  assert.ok(created.bytes > 0 && created.bytes <= MAX_IMPORT_BYTES);
  // Out-of-set parent link was safely remapped to null while in-set child links were preserved.
  assert.equal(created.bundle.items.find((i) => i.id === "folder-1").parentId, null);
  assert.equal(created.bundle.items.find((i) => i.id === "doc-note").parentId, "folder-1");

  // Synchronous parseImportedPayload accepts v2 and exposes meta + integrity.
  const parsed = parseImportedPayload(created.json);
  assert.equal(parsed.kind, "bundle");
  assert.equal(parsed.version, 2);
  assert.equal(parsed.exportedAt, "2026-12-31T08:00:00.000Z");
  assert.deepEqual(parsed.meta, created.bundle.meta);
  assert.deepEqual(parsed.integrity, created.bundle.integrity);

  const verified = await verifyBundleIntegrity(parsed);
  assert.deepEqual(verified, {
    status: "verified",
    verified: true,
    legacy: false,
    algorithm: "SHA-256",
    expectedDigest: created.digest,
    actualDigest: created.digest,
  });

  // Reordering items and compacting JSON still verifies cleanly because hashing is canonical.
  const reordered = structuredClone(created.bundle);
  reordered.items.reverse();
  const reparsed = parseImportedPayload(JSON.stringify(reordered));
  assert.equal((await verifyBundleIntegrity(reparsed)).status, "verified");
  assert.equal(
    canonicalBundlePayload(created.bundle),
    canonicalBundlePayload(reparsed),
  );

  // Tamper detection: editing a note body breaks verification.
  const tamperedBody = structuredClone(created.bundle);
  tamperedBody.items.find((i) => i.id === "doc-note").record.data.text = "Tampered!";
  const parsedTampered = parseImportedPayload(JSON.stringify(tamperedBody));
  const tamperCheck = await verifyBundleIntegrity(parsedTampered);
  assert.equal(tamperCheck.status, "mismatch");
  assert.equal(tamperCheck.verified, false);
  assert.equal(tamperCheck.legacy, false);
  assert.equal(tamperCheck.expectedDigest, created.digest);
  assert.notEqual(tamperCheck.actualDigest, created.digest);

  // Tamper detection: editing metadata scopeName also breaks verification.
  const tamperedMeta = structuredClone(created.bundle);
  tamperedMeta.meta.scopeName = "Forged Folder";
  assert.equal(
    (await verifyBundleIntegrity(parseImportedPayload(JSON.stringify(tamperedMeta)))).status,
    "mismatch",
  );

  // Legacy v1 backward compatibility reports legacy-unverified.
  const legacyParsed = parseImportedPayload(
    JSON.stringify({
      kind: BUNDLE_KIND,
      version: 1,
      exportedAt: "2026-12-25T16:00:00.000Z",
      items: [{ id: "n1", parentId: null, name: "Legacy Note", record: VALID_NOTE }],
    }),
  );
  assert.equal(legacyParsed.version, 1);
  assert.equal(legacyParsed.meta, null);
  assert.equal(legacyParsed.integrity, null);
  assert.deepEqual(await verifyBundleIntegrity(legacyParsed), {
    status: "legacy-unverified",
    verified: false,
    legacy: true,
    algorithm: null,
    expectedDigest: null,
    actualDigest: null,
  });
});

test("negative: rejects malformed v2 envelopes and forbidden social exports", async () => {
  const valid = await createVerifiedBundle([
    { id: "f1", parentId: null, name: "Labs", record: null },
    { id: "n1", parentId: "f1", name: "Note", record: VALID_NOTE },
  ]);

  // Missing integrity or meta
  const noIntegrity = structuredClone(valid.bundle);
  delete noIntegrity.integrity;
  assert.throws(() => parseImportedPayload(JSON.stringify(noIntegrity)), /integrity/i);

  const noMeta = structuredClone(valid.bundle);
  delete noMeta.meta;
  assert.throws(() => parseImportedPayload(JSON.stringify(noMeta)), /meta/i);

  // Mismatched meta counts
  const badCounts = structuredClone(valid.bundle);
  badCounts.meta.fileCount = 99;
  assert.throws(() => parseImportedPayload(JSON.stringify(badCounts)), /counts do not match/i);

  // Bad hash algorithm / canonical format / hex digest
  const badAlgo = structuredClone(valid.bundle);
  badAlgo.integrity.algorithm = "MD5";
  assert.throws(() => parseImportedPayload(JSON.stringify(badAlgo)), /algorithm/i);

  const badCanonical = structuredClone(valid.bundle);
  badCanonical.integrity.canonical = "custom-v9";
  assert.throws(() => parseImportedPayload(JSON.stringify(badCanonical)), /canonical/i);

  const badDigest = structuredClone(valid.bundle);
  badDigest.integrity.digest = "NOT_HEX_64";
  assert.throws(() => parseImportedPayload(JSON.stringify(badDigest)), /64-character lowercase hex/i);

  // Unexpected envelope property on v2
  const extraProp = { ...structuredClone(valid.bundle), signature: "nope" };
  assert.throws(() => parseImportedPayload(JSON.stringify(extraProp)), /unexpected property/i);

  // Rejects social/forbidden records during createVerifiedBundle
  await assert.rejects(
    () =>
      createVerifiedBundle([
        {
          id: "j1",
          parentId: null,
          name: "Private",
          record: { version: 1, type: "journal", data: { text: "secret" } },
        },
      ]),
    /Unsupported record type/i,
  );
});

test("previewBundleImport handles fail, rename, skip with folder cascade, and single payloads", () => {
  const bundle = parseImportedPayload(
    JSON.stringify({
      kind: BUNDLE_KIND,
      version: 1,
      items: [
        { id: "f1", parentId: null, name: "Labs", record: null },
        { id: "f2", parentId: "f1", name: "Nested", record: null },
        { id: "n1", parentId: "f2", name: "Deep Note", record: VALID_NOTE },
        { id: "n2", parentId: null, name: "Standalone", record: VALID_MATRIX },
      ],
    }),
  );

  const existing = [
    { id: "e1", parentId: "dest", name: "Labs", record: null, trashed: false },
    { id: "e2", parentId: "dest", name: "Standalone", record: VALID_MATRIX, trashed: true },
  ];

  // Policy: fail
  const failPreview = previewBundleImport(bundle, existing, {
    targetFolderId: "dest",
    conflictPolicy: "fail",
  });
  assert.equal(failPreview.policy, "fail");
  assert.equal(failPreview.totalCount, 4);
  assert.equal(failPreview.folderCount, 2);
  assert.equal(failPreview.fileCount, 2);
  assert.deepEqual(failPreview.typeCounts, { folder: 2, note: 1, matrix: 1 });
  assert.equal(failPreview.conflictCount, 1);
  assert.equal(failPreview.conflicts.length, 1);
  assert.equal(failPreview.conflicts[0].name, "Labs");
  assert.equal(failPreview.canImport, false);

  // Policy: rename
  const renamePreview = previewBundleImport(bundle, existing, {
    targetFolderId: "dest",
    conflictPolicy: "rename",
  });
  assert.equal(renamePreview.policy, "rename");
  assert.equal(renamePreview.conflictCount, 0);
  assert.equal(renamePreview.renamedCount, 1);
  assert.equal(renamePreview.newCount, 3);
  assert.equal(renamePreview.canImport, true);
  assert.equal(renamePreview.plan.length, 4);
  assert.equal(renamePreview.plan.find((p) => p.sourceId === "f1").name, "Labs (2)");

  // Policy: skip cascades to ALL descendants of a skipped folder (zero orphans in plan!)
  const skipPreview = previewBundleImport(bundle, existing, {
    targetFolderId: "dest",
    conflictPolicy: "skip",
  });
  assert.equal(skipPreview.policy, "skip");
  assert.equal(skipPreview.conflictCount, 0);
  assert.equal(skipPreview.skippedCount, 3);
  assert.equal(skipPreview.newCount, 1);
  assert.equal(skipPreview.canImport, true);
  assert.deepEqual(
    skipPreview.plan.map((p) => p.sourceId),
    ["n2"],
  );
  const f1Entry = skipPreview.entries.find((e) => e.sourceId === "f1");
  const f2Entry = skipPreview.entries.find((e) => e.sourceId === "f2");
  const n1Entry = skipPreview.entries.find((e) => e.sourceId === "n1");
  assert.equal(f1Entry.action, "skip");
  assert.equal(f1Entry.reason, "duplicate-name");
  assert.equal(f2Entry.action, "skip");
  assert.equal(f2Entry.reason, "parent-skipped");
  assert.equal(n1Entry.action, "skip");
  assert.equal(n1Entry.reason, "parent-skipped");

  // Single-item payload support across fail/rename/skip
  const single = parseImportedPayload(JSON.stringify(VALID_NOTE), "Labs");
  const singleFail = previewBundleImport(single, existing, {
    targetFolderId: "dest",
    conflictPolicy: "fail",
  });
  assert.equal(singleFail.totalCount, 1);
  assert.equal(singleFail.conflictCount, 1);
  assert.equal(singleFail.canImport, false);

  const singleRename = previewBundleImport(single, existing, {
    targetFolderId: "dest",
    autoRename: true,
  });
  assert.equal(singleRename.policy, "rename");
  assert.equal(singleRename.renamedCount, 1);
  assert.equal(singleRename.canImport, true);
  assert.equal(singleRename.plan[0].name, "Labs (2)");

  const singleSkip = previewBundleImport(single, existing, {
    targetFolderId: "dest",
    conflictPolicy: "skip",
  });
  assert.equal(singleSkip.skippedCount, 1);
  assert.equal(singleSkip.plan.length, 0);
  assert.equal(singleSkip.canImport, false);
});
