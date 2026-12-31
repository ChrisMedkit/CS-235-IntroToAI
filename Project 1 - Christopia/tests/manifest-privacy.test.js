import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  collectPrecacheAssets,
  generateOfflineManifest,
} from "../scripts/generate-offline-manifest.mjs";
import { createTempSiteDir, SW_TEMPLATE } from "./helpers/site.js";

function createTempSite(t) {
  return createTempSiteDir(t, {
    prefix: "christopia-manifest-privacy-",
    files: {
      "index.html": "<!doctype html><html></html>\n",
      "sw.js": SW_TEMPLATE,
      "vendor/tesseract/lang/eng.traineddata.gz": "eng-data",
      // Non-allowlisted .gz files that must never enter deployment/precache
      "site-backup.gz": "secret-backup",
      "backups/db.sql.gz": "db-dump",
      "data/export.tar.gz": "user-export",
      "vendor/tesseract/lang/fra.traineddata.gz": "fra-data",
      "vendor/tesseract/eng.traineddata.gz": "wrong-dir",
    },
  });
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
