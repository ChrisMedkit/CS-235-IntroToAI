import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const SKIP_DIRS = new Set(["node_modules", "tests", ".git", ".vscode", "vendor", "scripts", "docs", "assignment"]);

const KB = 1024;
const DEFAULT_PAGE_BUDGET = {
  maxBytes: 280 * KB,
  maxResources: 20,
};

// Explicit per-page overrides for pages that legitimately load more startup assets
// (with ~20% headroom above measured baselines to avoid brittle failures on small edits).
const PAGE_BUDGET_OVERRIDES = {
  "assistant.html": { maxBytes: 340 * KB, maxResources: 22 },
  "tools.html": { maxBytes: 470 * KB, maxResources: 35 },
  "math/latex.html": { maxBytes: 490 * KB, maxResources: 20 },
};

const FORBIDDEN_STARTUP_VENDORS = [
  { name: "plotly", pattern: /(?:^|\/)vendor\/plotly\//i },
  { name: "mathjs", pattern: /(?:^|\/)vendor\/mathjs\//i },
  { name: "tesseract", pattern: /(?:^|\/)vendor\/tesseract\//i },
  { name: "three", pattern: /(?:^|\/)vendor\/three\//i },
];

function collectHtmlFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
    const full = resolve(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...collectHtmlFiles(full));
    else if (name.endsWith(".html")) out.push(full);
  }
  return out.sort();
}

function stripJsComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

function extractStaticJsImports(filePath) {
  const src = stripJsComments(readFileSync(filePath, "utf8"));
  const specs = [];
  const importRe = /(?:^|[\s;{}()])import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/gm;
  const reexportRe = /(?:^|[\s;{}()])export\s+[\s\S]*?\s+from\s+["']([^"']+)["']/gm;
  for (const re of [importRe, reexportRe]) {
    let match;
    while ((match = re.exec(src)) !== null) {
      specs.push(match[1]);
    }
  }
  return specs;
}

function resolveLocalRef(fromFile, ref) {
  if (!ref || /^(https?:|data:|blob:|mailto:|javascript:|#)/i.test(ref)) return null;
  const clean = ref.split(/[?#]/)[0].trim();
  if (!clean) return null;
  return clean.startsWith("/") ? resolve(SITE_ROOT, clean.slice(1)) : resolve(dirname(fromFile), clean);
}

function collectJsGraph(entryFile, visited) {
  if (visited.has(entryFile) || !existsSync(entryFile) || !statSync(entryFile).isFile()) return;
  visited.add(entryFile);
  for (const spec of extractStaticJsImports(entryFile)) {
    const target = resolveLocalRef(entryFile, spec);
    if (target) collectJsGraph(target, visited);
  }
}

function collectCssGraph(entryFile, visited) {
  if (visited.has(entryFile) || !existsSync(entryFile) || !statSync(entryFile).isFile()) return;
  visited.add(entryFile);
  const css = readFileSync(entryFile, "utf8");
  const importRe = /@import\s+(?:url\()?["']?([^"')]+)["']?\)?/gi;
  let match;
  while ((match = importRe.exec(css)) !== null) {
    const target = resolveLocalRef(entryFile, match[1]);
    if (target) collectCssGraph(target, visited);
  }
}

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
  for (const category of ["cs", "math"]) {
    const page = analyzePageStartup(resolve(SITE_ROOT, category, "lab.html"));
    const catalog = `apps/labs/${category}-catalog.js`;
    assert.ok(page.resources.includes(catalog), catalog);
    const modules = new Set();
    collectJsGraph(resolve(SITE_ROOT, catalog), modules);
    let bytes = 0;
    for (const file of modules) bytes += statSync(file).size;
    assert.ok(bytes <= 16 * KB, `${category} picker dependencies reached ${bytes} bytes`);
    for (const path of page.resources) {
      assert.doesNotMatch(path, /^apps\/labs\/(?:cs|math)(?:\/|\.js$)/, path);
    }
  }
});
