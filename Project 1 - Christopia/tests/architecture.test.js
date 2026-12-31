import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, relative, resolve } from "node:path";
import { collectPrecacheAssets } from "../scripts/generate-offline-manifest.mjs";
import { buildBundles, getBundleCoverage } from "../scripts/build-bundles.mjs";
import { generateArchitectureDocs } from "../scripts/generate-architecture-docs.mjs";
import { SITE_ROOT } from "./helpers/site.js";

const assets = new Set(collectPrecacheAssets());

function walkLayerJs(dirRel) {
  const out = [];
  const root = resolve(SITE_ROOT, dirRel);
  if (!existsSync(root)) return out;
  function visit(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const abs = resolve(dir, entry.name);
      if (entry.isDirectory()) visit(abs);
      else if (entry.isFile() && /\.m?js$/i.test(entry.name)) {
        out.push(relative(SITE_ROOT, abs).replaceAll("\\", "/"));
      }
    }
  }
  visit(root);
  return out.sort();
}

test("published pages and embeddable badges remain available offline", () => {
  const routes = `
    arcade.html assistant.html home.html index.html me.html media.html tools.html
    cs/big-o.html cs/data-structures.html cs/graphs.html cs/lab.html cs/regex.html cs/sorting.html
    math/lab.html math/latex.html math/matrix.html math/plotter.html math/scanner.html
    social/events.html social/forum.html social/friends.html social/index.html social/journal.html social/online.html
    images/badges/any-browser.svg images/badges/christopia.svg
    images/badges/made-with-claude.svg images/badges/math-inside.svg
  `;
  for (const route of routes.trim().split(/\s+/)) assert.ok(assets.has(route), route);
});

test("production bundles are up to date and precached", () => {
  const buildCheck = buildBundles({ checkOnly: true });
  assert.equal(buildCheck.ok, true, "Production bundles are out of date");
  const { bundleFiles } = getBundleCoverage();
  assert.ok(bundleFiles.length > 0, "Expected production bundle files");
  for (const bundleFile of bundleFiles) {
    assert.ok(assets.has(bundleFile), `Bundle missing from precache manifest: ${bundleFile}`);
  }
});

test("literal module, worker and stylesheet paths resolve inside the source tree and respect layer invariants", () => {
  const sourceFiles = ["apps", "core", "shared"].flatMap((dir) => walkLayerJs(dir));
  assert.ok(sourceFiles.length > 0, "Expected first-party source modules");
  for (const file of sourceFiles) {
    const source = readFileSync(resolve(SITE_ROOT, file), "utf8");
    const paths = /\b(from\s+|import\s*\(?\s*|new URL\(\s*)["'](\.\.?\/[^"']+\.(?:js|css))["']/g;
    for (const match of source.matchAll(paths)) {
      const [expression, prefix, relPath] = match;
      if (prefix.startsWith("new URL") &&
          !/^\s*,\s*import\.meta\.url/.test(source.slice(match.index + expression.length))) continue;
      const target = posix.normalize(posix.join(posix.dirname(file), relPath));
      const context = file + " -> " + target;
      assert.ok(existsSync(resolve(SITE_ROOT, target)), context);
      if (file.startsWith("shared/")) assert.ok(target.startsWith("shared/"), context);
      if (file.startsWith("core/") && !prefix.includes("(")) {
        assert.ok(!target.startsWith("apps/"), context);
      }
    }
  }
});

test("architecture dependency graph passes with zero cycles, layer violations, missing targets, or unreachable modules", () => {
  const result = generateArchitectureDocs({ checkOnly: true });
  const { metrics } = result.analysis;
  assert.equal(metrics.staticCycleCount, 0, "Expected 0 static dependency cycles");
  assert.equal(metrics.combinedCycleCount, 0, "Expected 0 combined dependency cycles");
  assert.equal(metrics.layerViolationCount, 0, "Expected 0 layer violations");
  assert.equal(metrics.missingTargetCount, 0, "Expected 0 missing targets");
  assert.equal(metrics.orphanCount, 0, "Expected 0 unreachable site modules");
  assert.equal(result.hasViolations, false);
  assert.equal(result.ok, true, "docs/dependency-graph.md is out of date");
});

test("coursework, server files and local build outputs stay out of the manifest", t => {
  const root = mkdtempSync(join(tmpdir(), "christopia-boundaries-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ["archive", "docs", "server", "dist", "scripts", "tests", "apps"]) {
    mkdirSync(join(root, dir));
    writeFileSync(join(root, dir, "example.js"), "");
  }
  assert.deepEqual(collectPrecacheAssets(root), ["apps/example.js"]);
});
