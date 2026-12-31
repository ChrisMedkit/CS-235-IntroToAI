#!/usr/bin/env node
// Generate the deterministic precache manifest and content-hashed CACHE_VERSION in sw.js.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { extname, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getBundleCoverage } from "./build-bundles.mjs";

const SITE_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SW_PATH = resolve(SITE_ROOT, "sw.js");
const BEGIN_MARKER = "// BEGIN GENERATED MANIFEST (run: node scripts/generate-offline-manifest.mjs)";
const END_MARKER = "// END GENERATED MANIFEST";
const CACHE_PREFIX = "christopia-offline-";

const EXCLUDED_DIRS = new Set([
  ".claude",
  ".git",
  ".vscode",
  "assignment",
  "archive",
  "dist",
  "docs",
  "server",
  "node_modules",
  "scripts",
  "tests",
]);

const EXCLUDED_FILES = new Set([
  ".DS_Store",
  ".gitkeep",
  ".gitignore",
  ".prettierrc",
  "LICENSE",
  "LICENSE.md",
  "OFL.txt",
  "package-lock.json",
  "package.json",
  "sw.js",
]);

const RUNTIME_EXTENSIONS = new Set([
  ".css",
  ".gif",
  ".html",
  ".ico",
  ".jpeg",
  ".jpg",
  ".js",
  ".json",
  ".mjs",
  ".otf",
  ".png",
  ".svg",
  ".ttf",
  ".wasm",
  ".webmanifest",
  ".webp",
  ".woff",
  ".woff2",
]);

const ALLOWED_EXACT_PATHS = new Set([
  "vendor/tesseract/lang/eng.traineddata.gz",
]);

function toPosix(relPath) {
  return relPath.split("\\").join("/");
}

/** Collect all runtime static assets relative to SITE_ROOT in deterministic sorted order. */
export function collectPrecacheAssets(siteRoot = SITE_ROOT) {
  const assets = [];
  let excludedCoverage = null;
  if (existsSync(resolve(siteRoot, "bundles"))) {
    const { bundledSources, unusedVendorFiles } = getBundleCoverage(siteRoot);
    excludedCoverage = new Set([...bundledSources, ...unusedVendorFiles]);
  }

  function walk(dir) {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const absPath = resolve(dir, entry.name);
      const relPath = toPosix(relative(siteRoot, absPath));
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(absPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (EXCLUDED_FILES.has(entry.name) || entry.name.startsWith(".")) continue;
      if (/\.(?:md|docx|pdf)$/i.test(entry.name)) continue;
      const normalizedRelPath = posix.normalize(relPath);
      if (excludedCoverage?.has(normalizedRelPath)) continue;
      const ext = extname(entry.name).toLowerCase();
      if (!ALLOWED_EXACT_PATHS.has(normalizedRelPath) && !RUNTIME_EXTENSIONS.has(ext)) continue;
      assets.push(normalizedRelPath);
    }
  }

  walk(siteRoot);
  return assets.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Extract all vendored relative paths mapped in sw.js CDN_ALIASES and verify they exist. */
function verifyCdnAliases(swSource, assetsSet, siteRoot = SITE_ROOT) {
  const missing = [];
  const uncached = [];
  const matches = swSource.matchAll(/vendorPath:\s*"([^"]+)"/g);
  for (const [, vendorPath] of matches) {
    const absPath = resolve(siteRoot, vendorPath);
    if (!existsSync(absPath) || !statSync(absPath).isFile()) {
      missing.push(vendorPath);
    } else if (!assetsSet.has(vendorPath)) {
      uncached.push(vendorPath);
    }
  }
  if (missing.length) {
    throw new Error(`CDN_ALIASES references missing vendor files: ${missing.join(", ")}`);
  }
  if (uncached.length) {
    throw new Error(`CDN_ALIASES files omitted from PRECACHE_ASSETS: ${uncached.join(", ")}`);
  }
}

/** Replace the manifest marker block with normalized placeholder to hash surrounding SW code. */
function splitSwMarkers(swSource) {
  const startIdx = swSource.indexOf(BEGIN_MARKER);
  const endIdx = swSource.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`Could not find manifest markers in ${SW_PATH}`);
  }
  const before = swSource.slice(0, startIdx + BEGIN_MARKER.length);
  const after = swSource.slice(endIdx);
  return { before, after };
}

function computeManifestData(assets, before, after, siteRoot = SITE_ROOT) {
  const hash = createHash("sha256");
  const assetHashes = {};
  hash.update("sw-template:\n");
  hash.update(before.replace(/\r\n/g, "\n"));
  hash.update("\n--MANIFEST--\n");
  hash.update(after.replace(/\r\n/g, "\n"));
  hash.update("\nassets:\n");
  for (const relPath of assets) {
    const content = readFileSync(resolve(siteRoot, relPath));
    assetHashes[relPath] = createHash("sha256").update(content).digest("hex");
    hash.update(relPath);
    hash.update("\0");
    hash.update(content);
    hash.update("\0");
  }
  return {
    version: `${CACHE_PREFIX}${hash.digest("hex").slice(0, 12)}`,
    assetHashes,
  };
}

function formatManifestBlock(version, assets, assetHashes) {
  const lines = [
    "",
    `const CACHE_VERSION = ${JSON.stringify(version)};`,
    "const PRECACHE_HASHES = {",
    ...assets.map((asset) => `  ${JSON.stringify(asset)}: ${JSON.stringify(assetHashes[asset])},`),
    "};",
    "const PRECACHE_ASSETS = Object.keys(PRECACHE_HASHES);",
    "",
  ];
  return lines.join("\n");
}

export function generateOfflineManifest({ checkOnly = false, siteRoot = SITE_ROOT } = {}) {
  const swPath = resolve(siteRoot, "sw.js");
  const swSource = readFileSync(swPath, "utf8");
  const assets = collectPrecacheAssets(siteRoot);
  if (!assets.length) {
    throw new Error("No precacheable assets found");
  }
  if (assets.includes("sw.js")) {
    throw new Error("sw.js must not be included in PRECACHE_ASSETS");
  }
  verifyCdnAliases(swSource, new Set(assets), siteRoot);

  const { before, after } = splitSwMarkers(swSource);
  const { version, assetHashes } = computeManifestData(assets, before, after, siteRoot);
  const nextSource = `${before}${formatManifestBlock(version, assets, assetHashes)}${after}`;
  const changed = nextSource !== swSource;

  if (!checkOnly && changed) {
    writeFileSync(swPath, nextSource, "utf8");
  }
  return { version, assetCount: assets.length, changed, assets };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const checkOnly = process.argv.includes("--check");
  const result = generateOfflineManifest({ checkOnly });
  if (checkOnly && result.changed) {
    console.error(
      `Offline manifest out of date (${result.version}, ${result.assetCount} assets). Run: node scripts/generate-offline-manifest.mjs`,
    );
    process.exitCode = 1;
  } else {
    console.log(
      `${checkOnly ? "Verified" : result.changed ? "Updated" : "Unchanged"} sw.js manifest: ${result.version} (${result.assetCount} assets)`,
    );
  }
}
