import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { collectPrecacheAssets } from "../scripts/generate-offline-manifest.mjs";

const assets = new Set(collectPrecacheAssets());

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

test("literal module, worker and stylesheet paths resolve inside the runtime package", () => {
  for (const file of assets) {
    if (!/^(apps|core|shared)\/.*\.js$/.test(file)) continue;
    const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    const paths = /\b(from\s+|import\s*\(?\s*|new URL\(\s*)["'](\.\.?\/[^"']+\.(?:js|css))["']/g;
    for (const match of source.matchAll(paths)) {
      const [expression, prefix, path] = match;
      if (prefix.startsWith("new URL") &&
          !/^\s*,\s*import\.meta\.url/.test(source.slice(match.index + expression.length))) continue;
      const target = posix.join(posix.dirname(file), path);
      const context = file + " -> " + target;
      assert.ok(assets.has(target), context);
      if (file.startsWith("shared/")) assert.ok(target.startsWith("shared/"), context);
      if (file.startsWith("core/") && !prefix.includes("(")) {
        assert.ok(!target.startsWith("apps/"), context);
      }
    }
  }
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
