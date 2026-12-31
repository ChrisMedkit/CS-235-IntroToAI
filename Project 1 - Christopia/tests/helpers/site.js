import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SITE_ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));

export const ALL_PAGES = [
  "arcade.html",
  "assistant.html",
  "cs/big-o.html",
  "cs/data-structures.html",
  "cs/graphs.html",
  "cs/lab.html",
  "cs/regex.html",
  "cs/sorting.html",
  "home.html",
  "index.html",
  "math/lab.html",
  "math/latex.html",
  "math/matrix.html",
  "math/plotter.html",
  "math/scanner.html",
  "me.html",
  "media.html",
  "social/events.html",
  "social/forum.html",
  "social/friends.html",
  "social/index.html",
  "social/journal.html",
  "social/online.html",
  "tools.html",
];

export const DEFAULT_SKIP_DIRS = new Set([
  "node_modules",
  "tests",
  ".git",
  ".vscode",
  "vendor",
  "scripts",
  "docs",
  "assignment",
]);

export const SW_TEMPLATE = `// Service worker fixture
const CACHE_PREFIX = "christopia-offline-";
// BEGIN GENERATED MANIFEST (run: node scripts/generate-offline-manifest.mjs)
const CACHE_VERSION = "christopia-offline-000000000000";
const PRECACHE_ASSETS = [];
// END GENERATED MANIFEST
const CDN_ALIASES = {};
`;

/**
 * Recursively collect and sort all HTML file paths under `dir`, excluding skipped and hidden directories.
 */
export function collectHtmlFiles(dir = SITE_ROOT, { skipDirs = DEFAULT_SKIP_DIRS } = {}) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (skipDirs.has(name) || name.startsWith(".")) continue;
    const full = resolve(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...collectHtmlFiles(full, { skipDirs }));
    else if (name.endsWith(".html")) out.push(full);
  }
  return out.sort();
}

/**
 * Read a UTF-8 file relative to `SITE_ROOT`.
 */
export function readSiteFile(relPath) {
  return readFileSync(resolve(SITE_ROOT, relPath), "utf8");
}

/**
 * Create an isolated temporary directory for site fixture tests, optionally populating files
 * and registering cleanup on a node:test TestContext `t`.
 */
export function createTempSiteDir(tOrOptions = {}, maybeOptions = {}) {
  const hasTestContext =
    tOrOptions && typeof tOrOptions === "object" && typeof tOrOptions.after === "function";
  const opts = hasTestContext
    ? typeof maybeOptions === "string"
      ? { prefix: maybeOptions }
      : (maybeOptions ?? {})
    : typeof tOrOptions === "string"
      ? { prefix: tOrOptions, ...(typeof maybeOptions === "object" ? maybeOptions : {}) }
      : (tOrOptions ?? {});

  const prefix = opts.prefix ?? "christopia-site-test-";
  const dir = mkdtempSync(join(tmpdir(), prefix));
  if (hasTestContext) {
    tOrOptions.after(() => rmSync(dir, { recursive: true, force: true }));
  }

  if (opts.files && typeof opts.files === "object") {
    for (const [relPath, content] of Object.entries(opts.files)) {
      const target = join(dir, relPath);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
  }
  return dir;
}

/**
 * Strip JS block and line comments without disturbing URL protocols like `http://`.
 */
export function stripJsComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

/**
 * Extract static ES module `import` and `export ... from` specifiers from a JS file.
 */
export function extractStaticJsImports(filePath) {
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

/**
 * Resolve a local relative or root-relative HTML/CSS/JS asset reference against `root`.
 * Returns `null` for external URLs, data/blob/mailto/javascript URIs, or bare fragment links.
 */
export function resolveLocalRef(fromFile, ref, root = SITE_ROOT) {
  if (!ref || /^(https?:|data:|blob:|mailto:|javascript:|#)/i.test(ref)) return null;
  const clean = ref.split(/[?#]/)[0].trim();
  if (!clean) return null;
  return clean.startsWith("/") ? resolve(root, clean.slice(1)) : resolve(dirname(fromFile), clean);
}

/**
 * Walk the static ES module dependency graph starting from `entryFile`, adding resolved files to `visited`.
 */
export function collectJsGraph(entryFile, visited = new Set(), root = SITE_ROOT) {
  if (visited.has(entryFile) || !existsSync(entryFile) || !statSync(entryFile).isFile()) {
    return visited;
  }
  visited.add(entryFile);
  for (const spec of extractStaticJsImports(entryFile)) {
    const target = resolveLocalRef(entryFile, spec, root);
    if (target) collectJsGraph(target, visited, root);
  }
  return visited;
}

/**
 * Walk CSS `@import` dependencies starting from `entryFile`, adding resolved files to `visited`.
 */
export function collectCssGraph(entryFile, visited = new Set(), root = SITE_ROOT) {
  if (visited.has(entryFile) || !existsSync(entryFile) || !statSync(entryFile).isFile()) {
    return visited;
  }
  visited.add(entryFile);
  const css = readFileSync(entryFile, "utf8");
  const importRe = /@import\s+(?:url\()?["']?([^"')]+)["']?\)?/gi;
  let match;
  while ((match = importRe.exec(css)) !== null) {
    const target = resolveLocalRef(entryFile, match[1], root);
    if (target) collectCssGraph(target, visited, root);
  }
  return visited;
}
