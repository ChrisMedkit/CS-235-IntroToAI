import { test } from "node:test";
import assert from "node:assert/strict";
import { diffRevisions } from "../apps/drive/drive-diff.js";
import { normalizeHistoryEntry } from "../apps/drive/drive-records.js";

test("diffRevisions summarizes rev-1 creation and unchanged snapshots", () => {
  const rev1Note = {
    revision: 1,
    name: "Lecture 1",
    parentId: null,
    trashed: false,
    record: { version: 1, type: "note", data: { text: "Line 1\nLine 2" } },
  };

  const created = diffRevisions(null, rev1Note);
  assert.equal(created.hasChanges, true);
  assert.deepEqual(created.badges, ["Created"]);
  assert.equal(created.summary, "Created");
  assert.deepEqual(created.metaChanges, []);
  assert.equal(created.contentDiff.kind, "lines");
  assert.equal(created.contentDiff.added, 2);
  assert.equal(created.contentDiff.removed, 0);
  assert.equal(created.contentDiff.unchanged, 0);
  assert.equal(created.contentDiff.truncated, false);
  assert.deepEqual(created.contentDiff.hunks, [
    { type: "add", text: "Line 1" },
    { type: "add", text: "Line 2" },
  ]);

  const createdFolder = diffRevisions(null, {
    revision: 1,
    name: "Math",
    parentId: null,
    trashed: false,
    record: null,
  });
  assert.equal(createdFolder.hasChanges, true);
  assert.deepEqual(createdFolder.badges, ["Created"]);
  assert.deepEqual(createdFolder.contentDiff, { kind: "none" });

  const same = diffRevisions(rev1Note, structuredClone(rev1Note));
  assert.equal(same.hasChanges, false);
  assert.deepEqual(same.badges, ["No changes"]);
  assert.equal(same.summary, "No changes");
  assert.deepEqual(same.metaChanges, []);
  assert.deepEqual(same.contentDiff, { kind: "none" });

  const bothNull = diffRevisions(null, null);
  assert.equal(bothNull.hasChanges, false);
  assert.equal(bothNull.summary, "No changes");
});

test("diffRevisions tracks metadata rename, location with folderLabels, and trashed state", () => {
  const folderLabels = new Map([
    ["f1", "Algebra"],
    ["f2", "Calculus"],
  ]);

  const older = normalizeHistoryEntry(
    {
      revision: 1,
      name: "Draft",
      parentId: "f1",
      trashed: false,
      record: null,
      updatedAt: 100,
    },
    0,
    { name: "Draft" },
  );
  const newer = normalizeHistoryEntry(
    {
      revision: 2,
      name: "Final",
      parentId: "f2",
      trashed: true,
      record: null,
      updatedAt: 200,
    },
    1,
    { name: "Final" },
  );
  assert.equal(older.trashed, false);
  assert.equal(newer.trashed, true);

  const diff = diffRevisions(older, newer, { folderLabels });
  assert.equal(diff.hasChanges, true);
  assert.deepEqual(diff.badges, ["Renamed", "Moved", "Trashed"]);
  assert.equal(diff.summary, "Renamed · Moved · Trashed");
  assert.deepEqual(diff.metaChanges, [
    { field: "name", before: "Draft", after: "Final" },
    { field: "location", before: "Algebra", after: "Calculus" },
    { field: "trashed", before: false, after: true },
  ]);
  assert.deepEqual(diff.contentDiff, { kind: "none" });

  // Restoring from Trash back to root produces "Restored from Trash" and "My Drive".
  const restored = diffRevisions(
    newer,
    { ...newer, parentId: null, trashed: false },
    { folderLabels: { f2: "Calculus" } },
  );
  assert.deepEqual(restored.badges, ["Moved", "Restored from Trash"]);
  assert.equal(restored.metaChanges[0].after, "My Drive");
});

test("diffRevisions computes bounded LCS diffs for notes including >200-line cap", () => {
  const older = {
    name: "Notes",
    parentId: null,
    trashed: false,
    record: { version: 1, type: "note", data: { text: "alpha\nbeta\ngamma" } },
  };
  const newer = {
    name: "Notes Revised",
    parentId: null,
    trashed: false,
    record: { version: 1, type: "note", data: { text: "alpha\nbeta updated\ngamma\ndelta" } },
  };

  const diff = diffRevisions(older, newer);
  assert.equal(diff.hasChanges, true);
  assert.deepEqual(diff.badges, ["Renamed", "+2 / -1 lines"]);
  assert.equal(diff.summary, "Renamed · +2 / -1 lines");
  assert.equal(diff.contentDiff.kind, "lines");
  assert.equal(diff.contentDiff.added, 2);
  assert.equal(diff.contentDiff.removed, 1);
  assert.equal(diff.contentDiff.unchanged, 2);
  assert.equal(diff.contentDiff.truncated, false);
  assert.ok(diff.contentDiff.hunks.some((h) => h.type === "del" && h.text === "beta"));
  assert.ok(diff.contentDiff.hunks.some((h) => h.type === "add" && h.text === "beta updated"));
  assert.ok(diff.contentDiff.hunks.some((h) => h.type === "add" && h.text === "delta"));

  // >200 lines: hunks remain bounded to <= 400 entries, truncated === true, and tail edits are detected.
  const longOld = Array.from({ length: 240 }, (_, i) => `Line ${i + 1}`);
  const longNew = longOld.slice();
  longNew[225] = "Line 226 edited";
  longNew.push("Line 241 added");

  const longDiff = diffRevisions(
    { name: "Long", parentId: null, trashed: false, record: { version: 1, type: "note", data: { text: longOld.join("\n") } } },
    { name: "Long", parentId: null, trashed: false, record: { version: 1, type: "note", data: { text: longNew.join("\n") } } },
  );
  assert.equal(longDiff.hasChanges, true);
  assert.equal(longDiff.contentDiff.kind, "lines");
  assert.equal(longDiff.contentDiff.truncated, true);
  assert.ok(longDiff.contentDiff.hunks.length <= 200);
  assert.equal(longDiff.contentDiff.added, 2);
  assert.equal(longDiff.contentDiff.removed, 1);
});

test("diffRevisions handles matrix, table, function, and image (without dumping raw base64)", () => {
  // Matrix
  const matDiff = diffRevisions(
    {
      name: "M",
      parentId: null,
      record: { version: 1, type: "matrix", data: { text: "1 0\n0 1", op: "rref" } },
    },
    {
      name: "M",
      parentId: null,
      record: { version: 1, type: "matrix", data: { text: "2 0 1\n0 3 0\n0 0 4", op: "det" } },
    },
  );
  assert.equal(matDiff.hasChanges, true);
  assert.equal(matDiff.contentDiff.kind, "fields");
  assert.ok(matDiff.contentDiff.changes.some((c) => c.label === "Operation" && c.before === "rref" && c.after === "det"));
  assert.ok(matDiff.contentDiff.changes.some((c) => c.label === "Dimensions" && c.before === "2×2" && c.after === "3×3"));

  // Table
  const tblDiff = diffRevisions(
    {
      name: "T",
      parentId: null,
      record: { version: 1, type: "table", data: { rows: [[1, 2], [3, 4]] } },
    },
    {
      name: "T",
      parentId: null,
      record: { version: 1, type: "table", data: { rows: [[1, 2], [3, 9], [5, 6]] } },
    },
  );
  assert.equal(tblDiff.hasChanges, true);
  assert.equal(tblDiff.contentDiff.kind, "fields");
  assert.ok(tblDiff.contentDiff.changes.some((c) => c.label === "Row 2" && c.after === "3 | 9"));
  assert.ok(tblDiff.contentDiff.changes.some((c) => c.label === "Row 3" && c.before === "—" && c.after === "5 | 6"));

  // Function (mixed fields + expression lines)
  const fnDiff = diffRevisions(
    {
      name: "Plot",
      parentId: null,
      record: {
        version: 1,
        type: "function",
        data: { mode: "2d", ranges: [-10, 10, -10, 10], expressions: ["sin(x)", "cos(x)"] },
      },
    },
    {
      name: "Plot",
      parentId: null,
      record: {
        version: 1,
        type: "function",
        data: { mode: "3d", ranges: [-5, 5, -5, 5], expressions: ["sin(x)", "tan(x)", "x^2"] },
      },
    },
  );
  assert.equal(fnDiff.hasChanges, true);
  assert.equal(fnDiff.contentDiff.kind, "mixed");
  assert.ok(fnDiff.contentDiff.fields.some((f) => f.label === "Mode" && f.before === "2D" && f.after === "3D"));
  assert.ok(fnDiff.contentDiff.fields.some((f) => f.label === "Window"));
  assert.equal(fnDiff.contentDiff.lines.added, 2);
  assert.equal(fnDiff.contentDiff.lines.removed, 1);

  // Image: must NEVER dump raw base64 data!
  const b64Old = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const b64New = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";
  const imgDiff = diffRevisions(
    { name: "Scan", parentId: null, record: { version: 1, type: "image", data: { src: `data:image/png;base64,${b64Old}` } } },
    { name: "Scan", parentId: null, record: { version: 1, type: "image", data: { src: `data:image/jpeg;base64,${b64New}` } } },
  );
  assert.equal(imgDiff.hasChanges, true);
  assert.equal(imgDiff.contentDiff.kind, "fields");
  assert.ok(imgDiff.contentDiff.changes.some((c) => c.label === "Format" && c.before === "image/png" && c.after === "image/jpeg"));
  const serializedImgDiff = JSON.stringify(imgDiff);
  assert.equal(serializedImgDiff.includes("iVBORw0KGgo"), false);
  assert.equal(serializedImgDiff.includes("/9j/4AAQ"), false);
  assert.equal(serializedImgDiff.includes("base64,"), false);
});

test("diffRevisions redacts credential-like experiment keys and blocks forbidden/social types", () => {
  const expOld = {
    name: "Lab",
    parentId: null,
    record: {
      version: 1,
      type: "experiment",
      data: {
        appId: "math-lab",
        state: {
          labId: "transform",
          seed: 1,
          authToken: "SUPER-SECRET-OLD-TOKEN",
          nested: {
            api_key: "OLD-API-KEY-123",
            password: "old-password",
            sessionCookie: "cookie=old",
            step: 1,
          },
          items: [{ passphrase: "old-passphrase", label: "A" }],
        },
      },
    },
  };
  const expNew = {
    name: "Lab",
    parentId: null,
    record: {
      version: 1,
      type: "experiment",
      data: {
        appId: "math-lab",
        state: {
          labId: "transform",
          seed: 2,
          authToken: "SUPER-SECRET-NEW-TOKEN",
          clientSecret: "BRAND-NEW-SECRET",
          nested: {
            api_key: "NEW-API-KEY-456",
            password: "new-password",
            sessionCookie: "cookie=new",
            step: 2,
          },
          items: [{ passphrase: "new-passphrase", label: "B" }],
        },
      },
    },
  };

  const diff = diffRevisions(expOld, expNew);
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.contentDiff.kind, "fields");
  assert.ok(diff.contentDiff.changes.some((c) => c.label === "seed" && c.before === "1" && c.after === "2"));
  assert.ok(diff.contentDiff.changes.some((c) => c.label === "authToken" && c.before === "[redacted]"));
  assert.ok(diff.contentDiff.changes.some((c) => c.label === "clientSecret" && c.after === "[redacted]"));
  assert.ok(diff.contentDiff.changes.some((c) => c.label === "nested.api_key" && c.before === "[redacted]"));

  const dumped = JSON.stringify(diff);
  for (const secret of [
    "SUPER-SECRET-OLD-TOKEN",
    "SUPER-SECRET-NEW-TOKEN",
    "BRAND-NEW-SECRET",
    "OLD-API-KEY-123",
    "NEW-API-KEY-456",
    "old-password",
    "new-password",
    "cookie=old",
    "cookie=new",
    "old-passphrase",
    "new-passphrase",
  ]) {
    assert.equal(dumped.includes(secret), false, `Secret leaked into diff output: ${secret}`);
  }

  // Strictly excludes social/forbidden record types and smuggled social experiment states.
  for (const forbidden of ["social", "journal", "forum", "events", "friends", "vault"]) {
    const blocked = diffRevisions(
      { name: "Private", parentId: null, record: { version: 1, type: forbidden, data: { diary: "TOP-SECRET-1" } } },
      { name: "Private", parentId: null, record: { version: 1, type: forbidden, data: { diary: "TOP-SECRET-2" } } },
    );
    assert.equal(blocked.hasChanges, false);
    assert.deepEqual(blocked.contentDiff, { kind: "none" });
    assert.equal(JSON.stringify(blocked).includes("TOP-SECRET"), false);
  }

  const smuggled = diffRevisions(null, {
    name: "Smuggled",
    parentId: null,
    record: {
      version: 1,
      type: "experiment",
      data: { appId: "math-lab", state: { category: "social", secretPost: "PRIVATE-DIARY" } },
    },
  });
  assert.equal(smuggled.hasChanges, false);
  assert.deepEqual(smuggled.contentDiff, { kind: "none" });
  assert.equal(JSON.stringify(smuggled).includes("PRIVATE-DIARY"), false);
});
