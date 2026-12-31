import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import {
  SITE_ROOT,
  collectCssGraph,
  collectHtmlFiles,
  collectJsGraph,
  resolveLocalRef,
} from "./helpers/site.js";
import { getBundleCoverage } from "../scripts/build-bundles.mjs";

const KB = 1024;
const DEFAULT_PAGE_BUDGET = {
  maxBytes: 270 * KB,
  maxResources: 14,
};

// Explicit per-page overrides for pages that legitimately load more startup assets
// (with ~15-20% headroom above measured bundled baselines so regressions fail CI immediately).
const PAGE_BUDGET_OVERRIDES = {
  "assistant.html": { maxBytes: 280 * KB, maxResources: 12 },
  "tools.html": { maxBytes: 490 * KB, maxResources: 24 },
  "math/latex.html": { maxBytes: 570 * KB, maxResources: 16 },
};

const FORBIDDEN_STARTUP_VENDORS = [
  { name: "plotly", pattern: /(?:^|\/)vendor\/plotly\//i },
  { name: "mathjs", pattern: /(?:^|\/)vendor\/mathjs\//i },
  { name: "tesseract", pattern: /(?:^|\/)vendor\/tesseract\//i },
  { name: "three", pattern: /(?:^|\/)vendor\/three\//i },
];

function analyzePageStartup(htmlPath) {
  const html = readFileSync(htmlPath, "utf8");
  const resources = new Set();
  const jsModules = new Set();
  const cssFiles = new Set();

  for (const match of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    const target = resolveLocalRef(htmlPath, match[1]);
    if (!target) continue;
    resources.add(target);
    if (/\btype=["']module["']/i.test(match[0]) || target.endsWith(".mjs")) {
      collectJsGraph(target, jsModules);
    }
  }

  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel = tag.match(/\brel=["']([^"']+)["']/i)?.[1]?.toLowerCase() || "";
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    const target = resolveLocalRef(htmlPath, href);
    if (!target) continue;
    if (rel === "stylesheet") {
      collectCssGraph(target, cssFiles);
    } else if (rel === "modulepreload") {
      collectJsGraph(target, jsModules);
    } else if (rel === "preload") {
      resources.add(target);
    }
  }

  for (const match of html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    if (/\bloading=["']lazy["']/i.test(match[0])) continue;
    const target = resolveLocalRef(htmlPath, match[1]);
    if (target) resources.add(target);
  }

  for (const file of jsModules) resources.add(file);
  for (const file of cssFiles) resources.add(file);

  const missing = [];
  let resourceBytes = 0;
  for (const resPath of resources) {
    if (!existsSync(resPath) || !statSync(resPath).isFile()) {
      missing.push(relative(SITE_ROOT, resPath));
    } else {
      resourceBytes += statSync(resPath).size;
    }
  }

  const htmlBytes = statSync(htmlPath).size;
  return {
    relPath: relative(SITE_ROOT, htmlPath).replaceAll("\\", "/"),
    htmlBytes,
    resourceBytes,
    totalBytes: htmlBytes + resourceBytes,
    resourceCount: resources.size,
    jsModuleCount: jsModules.size,
    resources: [...resources].map((r) => relative(SITE_ROOT, r).replaceAll("\\", "/")).sort(),
    missing,
  };
}

test("all 24 pages stay within startup byte and resource-count budgets (including transitive static JS imports)", () => {
  const htmlFiles = collectHtmlFiles(SITE_ROOT);
  assert.equal(htmlFiles.length, 24, `Expected 24 HTML pages, found ${htmlFiles.length}`);

  const failures = [];
  for (const htmlFile of htmlFiles) {
    const info = analyzePageStartup(htmlFile);
    assert.deepEqual(info.missing, [], `${info.relPath}: missing startup resources: ${info.missing.join(", ")}`);

    const budget = PAGE_BUDGET_OVERRIDES[info.relPath] ?? DEFAULT_PAGE_BUDGET;
    if (info.totalBytes > budget.maxBytes) {
      failures.push(
        `${info.relPath}: startup bytes ${(info.totalBytes / KB).toFixed(1)}KB exceeds budget ${(budget.maxBytes / KB).toFixed(1)}KB`,
      );
    }
    if (info.resourceCount > budget.maxResources) {
      failures.push(
        `${info.relPath}: startup resource count ${info.resourceCount} exceeds budget ${budget.maxResources}`,
      );
    }
  }

  assert.deepEqual(failures, [], `Startup budget exceeded:\n${failures.join("\n")}`);
});

test("no page pulls heavy lazy-loaded vendor libraries into its startup dependency graph", () => {
  const htmlFiles = collectHtmlFiles(SITE_ROOT);
  const violations = [];

  for (const htmlFile of htmlFiles) {
    const info = analyzePageStartup(htmlFile);
    for (const res of info.resources) {
      for (const vendor of FORBIDDEN_STARTUP_VENDORS) {
        if (vendor.pattern.test(res)) {
          violations.push(`${info.relPath}: forbidden startup vendor ${vendor.name} (${res})`);
        }
      }
      if (/(?:^|\/)vendor\/katex\//i.test(res) && info.relPath !== "math/latex.html") {
        violations.push(`${info.relPath}: KaTeX must be lazy-loaded outside math/latex.html (${res})`);
      }
    }
  }

  assert.deepEqual(violations, [], `Heavy vendor startup regressions:\n${violations.join("\n")}`);
});

test("lab catalogs fit a 16 KiB budget each and keep simulation code out of the page", () => {
  const coverage = getBundleCoverage();
  for (const category of ["cs", "math"]) {
    const htmlRel = `${category}/lab.html`;
    const pageMeta = coverage.pages[htmlRel];
    const page = analyzePageStartup(resolve(SITE_ROOT, htmlRel));
    const catalog = `apps/labs/${category}-catalog.js`;
    assert.ok(pageMeta?.staticSources.includes(catalog), `${htmlRel}: ${catalog} missing from bundle coverage`);
    assert.ok(page.resources.includes(pageMeta.jsBundle), `${htmlRel}: missing ${pageMeta.jsBundle}`);

    const modules = new Set();
    collectJsGraph(resolve(SITE_ROOT, catalog), modules);
    let bytes = 0;
    for (const file of modules) bytes += statSync(file).size;
    assert.ok(bytes <= 16 * KB, `${category} picker dependencies reached ${bytes} bytes`);

    const bundleCode = readFileSync(resolve(SITE_ROOT, pageMeta.jsBundle), "utf8");
    const engineDirPattern = new RegExp(`apps/labs/${category}/|apps/labs/${category}\\.js`);
    assert.doesNotMatch(bundleCode, engineDirPattern, `${pageMeta.jsBundle} must not bundle simulation engines`);
    for (const srcMod of pageMeta.staticSources) {
      assert.doesNotMatch(srcMod, /^apps\/labs\/(?:cs|math)(?:\/|\.js$)/, srcMod);
    }
  }
});
