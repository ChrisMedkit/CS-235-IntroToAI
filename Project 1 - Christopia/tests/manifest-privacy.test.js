import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  collectPrecacheAssets,
  generateOfflineManifest,
} from "../scripts/generate-offline-manifest.mjs";

const SW_TEMPLATE = `// Service worker fixture
const CACHE_PREFIX = "christopia-offline-";
// BEGIN GENERATED MANIFEST (run: node scripts/generate-offline-manifest.mjs)
const CACHE_VERSION = "christopia-offline-000000000000";
const PRECACHE_ASSETS = [];
// END GENERATED MANIFEST
const CDN_ALIASES = {};
`;

function createTempSite(t) {
  const root = mkdtempSync(join(tmpdir(), "christopia-manifest-privacy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  mkdirSync(join(root, "vendor/tesseract/lang"), { recursive: true });
  mkdirSync(join(root, "backups"), { recursive: true });
  mkdirSync(join(root, "data"), { recursive: true });

  writeFileSync(join(root, "index.html"), "<!doctype html><html></html>\n");
  writeFileSync(join(root, "sw.js"), SW_TEMPLATE);
  writeFileSync(join(root, "vendor/tesseract/lang/eng.traineddata.gz"), "eng-data");

  // Non-allowlisted .gz files that must never enter deployment/precache
  writeFileSync(join(root, "site-backup.gz"), "secret-backup");
  writeFileSync(join(root, "backups/db.sql.gz"), "db-dump");
  writeFileSync(join(root, "data/export.tar.gz"), "user-export");
  writeFileSync(join(root, "vendor/tesseract/lang/fra.traineddata.gz"), "fra-data");
  writeFileSync(join(root, "vendor/tesseract/eng.traineddata.gz"), "wrong-dir");

  return root;
}

test("collectPrecacheAssets allows only vendor/tesseract/lang/eng.traineddata.gz among .gz files", (t) => {
  const siteRoot = createTempSite(t);
  const assets = collectPrecacheAssets(siteRoot);

  assert.ok(assets.includes("index.html"));
  assert.ok(assets.includes("vendor/tesseract/lang/eng.traineddata.gz"));

  const gzAssets = assets.filter((asset) => asset.toLowerCase().endsWith(".gz"));
  assert.deepEqual(gzAssets, ["vendor/tesseract/lang/eng.traineddata.gz"]);
});

test("generateOfflineManifest excludes non-allowlisted .gz backups from sw.js precache manifest", (t) => {
  const siteRoot = createTempSite(t);
  const result = generateOfflineManifest({ siteRoot });

  assert.equal(result.changed, true);
  assert.deepEqual(result.assets, [
    "index.html",
    "vendor/tesseract/lang/eng.traineddata.gz",
  ]);

  const swContent = readFileSync(join(siteRoot, "sw.js"), "utf8");
  assert.match(swContent, /"vendor\/tesseract\/lang\/eng\.traineddata\.gz"/);
  assert.doesNotMatch(swContent, /site-backup\.gz/);
  assert.doesNotMatch(swContent, /db\.sql\.gz/);
  assert.doesNotMatch(swContent, /export\.tar\.gz/);
  assert.doesNotMatch(swContent, /fra\.traineddata\.gz/);
});
