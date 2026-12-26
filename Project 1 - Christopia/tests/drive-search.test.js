import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_QUERY_LENGTH,
  MAX_QUERY_TOKENS,
  MAX_INDEXED_CHARS,
  MAX_TABLE_ROWS,
  isIndexableDriveItem,
  tokenizeQuery,
  buildItemSearchText,
  sortDriveItems,
  filterAndSearchItems,
} from "../apps/drive/drive-search.js";

const SAMPLE_ITEMS = [
  {
    id: "f-math",
    name: "Linear Algebra",
    parentId: null,
    record: null,
    trashed: false,
    createdAt: 100,
    updatedAt: 200,
  },
  {
    id: "f-sub",
    name: "Week 3",
    parentId: "f-math",
    record: null,
    trashed: false,
    createdAt: 110,
    updatedAt: 210,
  },
  {
    id: "doc-matrix",
    name: "Homework 1",
    parentId: "f-sub",
    record: { version: 1, type: "matrix", data: { text: "1 2\n3 4", op: "rref" } },
    trashed: false,
    createdAt: 120,
    updatedAt: 500,
  },
  {
    id: "doc-table",
    name: "Lab Measurements",
    parentId: "f-math",
    record: {
      version: 1,
      type: "table",
      data: {
        rows: [
          [10, 20.5],
          [30, 42.25],
        ],
      },
    },
    trashed: false,
    createdAt: 130,
    updatedAt: 300,
  },
  {
    id: "doc-note",
    name: "Study Plan",
    parentId: null,
    record: { version: 1, type: "note", data: { text: "Review eigenvalues before Friday" } },
    trashed: false,
    createdAt: 140,
    updatedAt: 400,
  },
  {
    id: "doc-exp",
    name: "Automata Run",
    parentId: null,
    record: {
      version: 1,
      type: "experiment",
      data: {
        appId: "cs-lab",
        state: {
          labId: "finite-automata",
          input: "abba",
          apiKey: "should-never-be-indexed",
          password: "secret-password-xyz",
          token: "bearer-12345",
        },
      },
    },
    trashed: false,
    createdAt: 150,
    updatedAt: 450,
  },
  {
    id: "doc-img",
    name: "Plot Snapshot",
    parentId: null,
    record: {
      version: 1,
      type: "image",
      data: { src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB" },
    },
    trashed: false,
    createdAt: 160,
    updatedAt: 350,
  },
  {
    id: "doc-trashed",
    name: "Old Matrix",
    parentId: "f-math",
    record: { version: 1, type: "matrix", data: { text: "9 9\n9 9", op: "det" } },
    trashed: true,
    createdAt: 50,
    updatedAt: 50,
  },
];

test("multiword search matches across folder path, name, and content", () => {
  const results = filterAndSearchItems(SAMPLE_ITEMS, {
    query: "algebra week rref",
    scope: "all",
  });
  assert.deepEqual(
    results.map((item) => item.id),
    ["doc-matrix"],
  );
});

test("table search indexes numeric and header cells up to bounded limits", () => {
  const hits = filterAndSearchItems(SAMPLE_ITEMS, {
    query: "algebra 42.25",
    scope: "all",
  });
  assert.deepEqual(
    hits.map((item) => item.id),
    ["doc-table"],
  );

  // Bounded table indexing stops after MAX_TABLE_ROWS
  const bigRows = Array.from({ length: MAX_TABLE_ROWS + 25 }, (_, i) => [i, i === MAX_TABLE_ROWS + 10 ? 999999 : 1]);
  const bigTableItem = {
    id: "big-table",
    name: "Big Table",
    parentId: null,
    record: { version: 1, type: "table", data: { rows: bigRows } },
    trashed: false,
  };
  const indexed = buildItemSearchText(bigTableItem);
  assert.equal(indexed.includes("999999"), false);
  assert.ok(indexed.length <= MAX_INDEXED_CHARS);
});

test("search bounds query length and token count", () => {
  const longQuery = `${"word ".repeat(MAX_QUERY_TOKENS + 5)}extra`;
  const tokens = tokenizeQuery(longQuery);
  assert.equal(tokens.length, MAX_QUERY_TOKENS);

  const hugeQuery = "a".repeat(MAX_QUERY_LENGTH + 100);
  const hugeTokens = tokenizeQuery(hugeQuery);
  assert.equal(hugeTokens[0].length, MAX_QUERY_LENGTH);
});

test("never indexes credentials, Journal, social, unsupported types, or image base64 payloads", () => {
  const expText = buildItemSearchText(SAMPLE_ITEMS.find((i) => i.id === "doc-exp"));
  assert.match(expText, /finite-automata/);
  assert.match(expText, /abba/);
  assert.doesNotMatch(expText, /should-never-be-indexed/);
  assert.doesNotMatch(expText, /secret-password-xyz/);
  assert.doesNotMatch(expText, /bearer-12345/);

  const imgText = buildItemSearchText(SAMPLE_ITEMS.find((i) => i.id === "doc-img"));
  assert.match(imgText, /image\/png/);
  assert.doesNotMatch(imgText, /ivborw0kggo/);

  for (const badType of ["journal", "social", "forum", "events", "friends", "vault", "unknown"]) {
    const badItem = {
      id: `bad-${badType}`,
      name: `Secret ${badType}`,
      parentId: null,
      record: { version: 1, type: badType, data: { text: "private-diary-entry" } },
      trashed: false,
    };
    assert.equal(isIndexableDriveItem(badItem), false);
    assert.equal(buildItemSearchText(badItem), "");
  }

  const badExp = {
    id: "bad-exp",
    name: "Journal Exp",
    parentId: null,
    record: { version: 1, type: "experiment", data: { appId: "journal", state: { entry: "private" } } },
    trashed: false,
  };
  assert.equal(isIndexableDriveItem(badExp), false);
  assert.equal(buildItemSearchText(badExp), "");
});

test("scope filter separates all Drive vs current subtree and preserves Recycle Bin separation", () => {
  const allScope = filterAndSearchItems(SAMPLE_ITEMS, {
    query: "e",
    scope: "all",
    currentFolderId: "f-math",
    recycleBin: false,
  });
  assert.ok(allScope.some((i) => i.id === "doc-note"));
  assert.equal(allScope.some((i) => i.id === "doc-trashed"), false);

  const subtreeScope = filterAndSearchItems(SAMPLE_ITEMS, {
    query: "homework",
    scope: "subtree",
    currentFolderId: "f-math",
    recycleBin: false,
  });
  assert.deepEqual(
    subtreeScope.map((i) => i.id),
    ["doc-matrix"],
  );

  const outsideSubtree = filterAndSearchItems(SAMPLE_ITEMS, {
    query: "eigenvalues",
    scope: "subtree",
    currentFolderId: "f-math",
    recycleBin: false,
  });
  assert.deepEqual(outsideSubtree, []);

  const binResults = filterAndSearchItems(SAMPLE_ITEMS, {
    query: "matrix",
    recycleBin: true,
  });
  assert.deepEqual(
    binResults.map((i) => i.id),
    ["doc-trashed"],
  );
});

test("type filter and sorting work for name, modified, and type", () => {
  const onlyMatrices = filterAndSearchItems(SAMPLE_ITEMS, {
    typeFilter: "matrix",
    scope: "all",
    recycleBin: false,
  });
  assert.deepEqual(
    onlyMatrices.map((i) => i.id),
    ["doc-matrix"],
  );

  const byModifiedDesc = sortDriveItems(
    SAMPLE_ITEMS.filter((i) => !i.trashed),
    { sortBy: "modified", sortDir: "desc" },
  );
  assert.equal(byModifiedDesc[0].id, "doc-matrix");
  assert.equal(byModifiedDesc[byModifiedDesc.length - 1].id, "f-math");

  const byTypeAsc = sortDriveItems(
    SAMPLE_ITEMS.filter((i) => !i.trashed),
    { sortBy: "type", sortDir: "asc" },
  );
  assert.equal(byTypeAsc[0].record, null);
  const nonFolders = byTypeAsc.filter((i) => i.record !== null).map((i) => i.record.type);
  assert.deepEqual(nonFolders, ["experiment", "image", "matrix", "note", "table"]);
});
