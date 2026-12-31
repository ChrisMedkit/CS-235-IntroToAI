#!/usr/bin/env node
// Deterministic architecture analyzer and Mermaid dependency graph generator for Christopia.
// Zero external dependencies (Node 24 built-ins only: node:fs, node:path, node:url).
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, isAbsolute, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getBundleCoverage } from "./build-bundles.mjs";

const SITE_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const HTML_SCAN_DIRS = ["", "math", "cs", "social"];
const SITE_MODULE_DIRS = ["apps", "core", "shared"];
const HUB_LIMIT = 12;
const MAX_ENUMERATED_CYCLES = 100;

const REGEX_PREV_KEYWORDS = new Set([
  "await",
  "case",
  "delete",
  "do",
  "else",
  "in",
  "instanceof",
  "new",
  "of",
  "return",
  "throw",
  "typeof",
  "void",
  "yield",
]);
const NON_REGEX_PREV_PUNCTS = new Set([")", "]", "++", "--"]);
const MULTI_CHAR_PUNCTS = new Set([
  "=>",
  "++",
  "--",
  "==",
  "!=",
  "<=",
  ">=",
  "&&",
  "||",
  "??",
]);

function compareLex(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toPosix(relPath) {
  return relPath.split("\\").join("/");
}

function isInsideDir(parentDir, targetPath) {
  const rel = relative(parentDir, targetPath);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function formatKiB(bytes) {
  return (bytes / 1024).toFixed(2);
}

/**
 * Strip JS line comments (`//`) and block comments (`/* ... *\/`) while preserving
 * string literals, template literals (including `${...}` expressions), and regex literals.
 */
export function stripJsComments(source) {
  const n = source.length;
  let i = 0;
  let out = "";
  const tplBraceStack = [];
  let lastSigType = "start";
  let lastSigValue = "";

  if (source.startsWith("#!")) {
    const nl = source.indexOf("\n");
    if (nl === -1) return "";
    out += "\n";
    i = nl + 1;
  }

  const prevAllowsRegex = () => {
    if (lastSigType === "start") return true;
    if (lastSigType === "punct") return !NON_REGEX_PREV_PUNCTS.has(lastSigValue);
    if (lastSigType === "ident") return REGEX_PREV_KEYWORDS.has(lastSigValue);
    return false;
  };

  function readTemplateTail() {
    while (i < n) {
      const ch = source[i];
      if (ch === "\\" && i + 1 < n) {
        out += ch + source[i + 1];
        i += 2;
        continue;
      }
      if (ch === "`") {
        out += ch;
        i += 1;
        lastSigType = "template";
        lastSigValue = "`";
        return;
      }
      if (ch === "$" && source[i + 1] === "{") {
        out += "${";
        i += 2;
        tplBraceStack.push(0);
        lastSigType = "punct";
        lastSigValue = "${";
        return;
      }
      out += ch;
      i += 1;
    }
  }

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch <= " ") {
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      out += " ";
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out += "\n";
        i += 1;
      }
      i += 2;
      continue;
    }

    if (ch === "/" && prevAllowsRegex()) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n && source[j] !== "\n" && source[j] !== "\r") {
        const rc = source[j];
        if (rc === "\\" && j + 1 < n) {
          j += 2;
          continue;
        }
        if (rc === "[") inClass = true;
        else if (rc === "]") inClass = false;
        else if (rc === "/" && !inClass) {
          j += 1;
          closed = true;
          break;
        }
        j += 1;
      }
      if (closed) {
        while (j < n && /[a-z]/i.test(source[j])) j += 1;
        out += source.slice(i, j);
        i = j;
        lastSigType = "regex";
        lastSigValue = "/";
        continue;
      }
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < n && source[i] !== quote) {
        if (source[i] === "\\" && i + 1 < n) {
          out += source[i] + source[i + 1];
          i += 2;
          continue;
        }
        out += source[i];
        i += 1;
      }
      if (i < n) {
        out += source[i];
        i += 1;
      }
      lastSigType = "string";
      lastSigValue = quote;
      continue;
    }

    if (ch === "`") {
      out += ch;
      i += 1;
      readTemplateTail();
      continue;
    }

    if (ch === "{" && tplBraceStack.length > 0) {
      tplBraceStack[tplBraceStack.length - 1] += 1;
      out += ch;
      i += 1;
      lastSigType = "punct";
      lastSigValue = "{";
      continue;
    }

    if (ch === "}" && tplBraceStack.length > 0) {
      if (tplBraceStack[tplBraceStack.length - 1] === 0) {
        tplBraceStack.pop();
        out += ch;
        i += 1;
        readTemplateTail();
        continue;
      }
      tplBraceStack[tplBraceStack.length - 1] -= 1;
      out += ch;
      i += 1;
      lastSigType = "punct";
      lastSigValue = "}";
      continue;
    }

    if (/[A-Za-z_$]/.test(ch) || (ch.charCodeAt(0) > 127 && /\p{ID_Start}/u.test(ch))) {
      const start = i;
      i += 1;
      while (
        i < n &&
        (/[A-Za-z0-9_$]/.test(source[i]) ||
          (source.charCodeAt(i) > 127 && /\p{ID_Continue}/u.test(source[i])))
      ) {
        i += 1;
      }
      const word = source.slice(start, i);
      out += word;
      lastSigType = "ident";
      lastSigValue = word;
      continue;
    }

    if (/[0-9]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < n && /[0-9a-zA-Z_.]/.test(source[i])) i += 1;
      const num = source.slice(start, i);
      out += num;
      lastSigType = "number";
      lastSigValue = num;
      continue;
    }

    const two = source.slice(i, i + 2);
    if (MULTI_CHAR_PUNCTS.has(two)) {
      out += two;
      i += 2;
      lastSigType = "punct";
      lastSigValue = two;
      continue;
    }

    out += ch;
    i += 1;
    lastSigType = "punct";
    lastSigValue = ch;
  }

  return out;
}

/** Tokenize comment-stripped JavaScript into a stream of lexical tokens. */
function tokenizeJs(source) {
  const clean = stripJsComments(source);
  const tokens = [];
  const n = clean.length;
  let i = 0;
  const tplBraceStack = [];

  const prevAllowsRegex = () => {
    if (tokens.length === 0) return true;
    const prev = tokens[tokens.length - 1];
    if (prev.type === "punct") return !NON_REGEX_PREV_PUNCTS.has(prev.value);
    if (prev.type === "ident") return REGEX_PREV_KEYWORDS.has(prev.value);
    return false;
  };

  function readTemplateTail() {
    let val = "";
    while (i < n) {
      const ch = clean[i];
      if (ch === "\\" && i + 1 < n) {
        val += ch + clean[i + 1];
        i += 2;
        continue;
      }
      if (ch === "`") {
        i += 1;
        tokens.push({ type: "template", value: val });
        return;
      }
      if (ch === "$" && clean[i + 1] === "{") {
        i += 2;
        tokens.push({ type: "template", value: val });
        tokens.push({ type: "punct", value: "${" });
        tplBraceStack.push(0);
        return;
      }
      val += ch;
      i += 1;
    }
  }

  while (i < n) {
    const ch = clean[i];
    if (ch <= " ") {
      i += 1;
      continue;
    }

    if (ch === "/" && prevAllowsRegex()) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n && clean[j] !== "\n" && clean[j] !== "\r") {
        const rc = clean[j];
        if (rc === "\\" && j + 1 < n) {
          j += 2;
          continue;
        }
        if (rc === "[") inClass = true;
        else if (rc === "]") inClass = false;
        else if (rc === "/" && !inClass) {
          j += 1;
          closed = true;
          break;
        }
        j += 1;
      }
      if (closed) {
        while (j < n && /[a-z]/i.test(clean[j])) j += 1;
        tokens.push({ type: "regex", value: clean.slice(i, j) });
        i = j;
        continue;
      }
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      let val = "";
      while (i < n && clean[i] !== quote) {
        if (clean[i] === "\\" && i + 1 < n) {
          val += clean[i + 1];
          i += 2;
          continue;
        }
        val += clean[i];
        i += 1;
      }
      if (i < n) i += 1;
      tokens.push({ type: "string", value: val });
      continue;
    }

    if (ch === "`") {
      i += 1;
      readTemplateTail();
      continue;
    }

    if (ch === "{" && tplBraceStack.length > 0) {
      tplBraceStack[tplBraceStack.length - 1] += 1;
      tokens.push({ type: "punct", value: "{" });
      i += 1;
      continue;
    }

    if (ch === "}" && tplBraceStack.length > 0) {
      if (tplBraceStack[tplBraceStack.length - 1] === 0) {
        tplBraceStack.pop();
        tokens.push({ type: "punct", value: "}" });
        i += 1;
        readTemplateTail();
        continue;
      }
      tplBraceStack[tplBraceStack.length - 1] -= 1;
      tokens.push({ type: "punct", value: "}" });
      i += 1;
      continue;
    }

    if (/[A-Za-z_$]/.test(ch) || (ch.charCodeAt(0) > 127 && /\p{ID_Start}/u.test(ch))) {
      const start = i;
      i += 1;
      while (
        i < n &&
        (/[A-Za-z0-9_$]/.test(clean[i]) ||
          (clean.charCodeAt(i) > 127 && /\p{ID_Continue}/u.test(clean[i])))
      ) {
        i += 1;
      }
      tokens.push({ type: "ident", value: clean.slice(start, i) });
      continue;
    }

    if (/[0-9]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < n && /[0-9a-zA-Z_.]/.test(clean[i])) i += 1;
      tokens.push({ type: "number", value: clean.slice(start, i) });
      continue;
    }

    const two = clean.slice(i, i + 2);
    if (MULTI_CHAR_PUNCTS.has(two)) {
      tokens.push({ type: "punct", value: two });
      i += 2;
      continue;
    }

    tokens.push({ type: "punct", value: ch });
    i += 1;
  }

  return tokens;
}

function isRelativeSpecifier(specifier) {
  return typeof specifier === "string" && (specifier.startsWith("./") || specifier.startsWith("../"));
}

function isTok(token, type, value) {
  return Boolean(token && token.type === type && (value === undefined || token.value === value));
}

function matchNewUrlImportMeta(tokens, startIdx) {
  // Matches: new URL("<specifier>", import.meta.url[,])
  if (
    !isTok(tokens[startIdx], "ident", "new") ||
    !isTok(tokens[startIdx + 1], "ident", "URL") ||
    !isTok(tokens[startIdx + 2], "punct", "(") ||
    !isTok(tokens[startIdx + 3], "string") ||
    !isTok(tokens[startIdx + 4], "punct", ",") ||
    !isTok(tokens[startIdx + 5], "ident", "import") ||
    !isTok(tokens[startIdx + 6], "punct", ".") ||
    !isTok(tokens[startIdx + 7], "ident", "meta") ||
    !isTok(tokens[startIdx + 8], "punct", ".") ||
    !isTok(tokens[startIdx + 9], "ident", "url")
  ) {
    return null;
  }
  if (isTok(tokens[startIdx + 10], "punct", ")")) {
    return { specifier: tokens[startIdx + 3].value, endIdx: startIdx + 10 };
  }
  if (isTok(tokens[startIdx + 10], "punct", ",") && isTok(tokens[startIdx + 11], "punct", ")")) {
    return { specifier: tokens[startIdx + 3].value, endIdx: startIdx + 11 };
  }
  return null;
}

/**
 * Extract all relative module/worker/URL references from a JS/MJS source string.
 * Recognizes static `import ... from`, side-effect `import "..."`, `export ... from`,
 * dynamic `import("...")`, `new Worker(new URL("...", import.meta.url))`,
 * `new URL("...css/js", import.meta.url)`, and dynamic module-map entries (such as
 * `ARCADE_GROUPS` in `apps/arcade/shell.js`).
 */
export function extractJsReferences(source) {
  const tokens = tokenizeJs(source);
  const refs = [];
  let hasVariableDynamicImport = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const prev = i > 0 ? tokens[i - 1] : null;
    const tok = tokens[i];

    // 1. Static import / dynamic import(...)
    if (isTok(tok, "ident", "import") && !isTok(prev, "punct", ".")) {
      const next = tokens[i + 1];

      // Side-effect static import: import "./foo.js";
      if (isTok(next, "string")) {
        if (isRelativeSpecifier(next.value)) {
          refs.push({ kind: "static", specifier: next.value });
        }
        i += 1;
        continue;
      }

      // Dynamic import(...)
      if (isTok(next, "punct", "(")) {
        const arg = tokens[i + 2];
        const afterArg = tokens[i + 3];
        if (
          isTok(arg, "string") &&
          (isTok(afterArg, "punct", ")") || isTok(afterArg, "punct", ","))
        ) {
          if (isRelativeSpecifier(arg.value)) {
            refs.push({ kind: "dynamic", specifier: arg.value });
          }
          i += 3;
          continue;
        }
        hasVariableDynamicImport = true;
        continue;
      }

      // Skip import.meta
      if (isTok(next, "punct", ".")) {
        continue;
      }

      // Static import clause: import ... from "..."
      let j = i + 1;
      let braceDepth = 0;
      while (j < tokens.length) {
        const cur = tokens[j];
        if (braceDepth === 0 && isTok(cur, "ident", "from") && isTok(tokens[j + 1], "string")) {
          if (isRelativeSpecifier(tokens[j + 1].value)) {
            refs.push({ kind: "static", specifier: tokens[j + 1].value });
          }
          i = j + 1;
          break;
        }
        if (isTok(cur, "punct", "{")) {
          braceDepth += 1;
          j += 1;
          continue;
        }
        if (isTok(cur, "punct", "}")) {
          if (braceDepth === 0) break;
          braceDepth -= 1;
          j += 1;
          continue;
        }
        if (
          cur.type === "ident" ||
          cur.type === "string" ||
          isTok(cur, "punct", ",") ||
          isTok(cur, "punct", "*")
        ) {
          j += 1;
          continue;
        }
        break;
      }
      continue;
    }

    // 2. Static re-exports: export * from "...", export * as ns from "...", export { ... } from "..."
    if (isTok(tok, "ident", "export") && !isTok(prev, "punct", ".")) {
      const next = tokens[i + 1];
      if (isTok(next, "punct", "*")) {
        let j = i + 2;
        if (isTok(tokens[j], "ident", "as") && tokens[j + 1]?.type === "ident") {
          j += 2;
        }
        if (isTok(tokens[j], "ident", "from") && isTok(tokens[j + 1], "string")) {
          if (isRelativeSpecifier(tokens[j + 1].value)) {
            refs.push({ kind: "static", specifier: tokens[j + 1].value });
          }
          i = j + 1;
        }
        continue;
      }
      if (isTok(next, "punct", "{")) {
        let j = i + 2;
        let depth = 1;
        while (j < tokens.length && depth > 0) {
          if (isTok(tokens[j], "punct", "{")) depth += 1;
          else if (isTok(tokens[j], "punct", "}")) depth -= 1;
          j += 1;
        }
        if (depth === 0 && isTok(tokens[j], "ident", "from") && isTok(tokens[j + 1], "string")) {
          if (isRelativeSpecifier(tokens[j + 1].value)) {
            refs.push({ kind: "static", specifier: tokens[j + 1].value });
          }
          i = j + 1;
        }
        continue;
      }
    }

    // 3. Worker: new Worker(new URL("...", import.meta.url), ...)
    if (
      isTok(tok, "ident", "new") &&
      isTok(tokens[i + 1], "ident", "Worker") &&
      isTok(tokens[i + 2], "punct", "(")
    ) {
      const urlMatch = matchNewUrlImportMeta(tokens, i + 3);
      if (urlMatch) {
        if (isRelativeSpecifier(urlMatch.specifier)) {
          refs.push({ kind: "worker", specifier: urlMatch.specifier });
        }
        i = urlMatch.endIdx;
        continue;
      }
    }

    // 4. Module-relative asset/script URL: new URL("...css/js", import.meta.url)
    if (isTok(tok, "ident", "new") && isTok(tokens[i + 1], "ident", "URL")) {
      const urlMatch = matchNewUrlImportMeta(tokens, i);
      if (urlMatch) {
        if (
          isRelativeSpecifier(urlMatch.specifier) &&
          /\.(?:css|m?js)(?:[?#].*)?$/i.test(urlMatch.specifier)
        ) {
          refs.push({ kind: "url", specifier: urlMatch.specifier });
        }
        i = urlMatch.endIdx;
        continue;
      }
    }
  }

  // 5. Dynamic dispatch module map entries (e.g. ARCADE_GROUPS in apps/arcade/shell.js)
  if (hasVariableDynamicImport) {
    for (let i = 0; i + 2 < tokens.length; i += 1) {
      if (
        isTok(tokens[i], "ident", "module") &&
        isTok(tokens[i + 1], "punct", ":") &&
        isTok(tokens[i + 2], "string") &&
        isRelativeSpecifier(tokens[i + 2].value) &&
        /\.m?js(?:[?#].*)?$/i.test(tokens[i + 2].value)
      ) {
        refs.push({ kind: "dynamic", specifier: tokens[i + 2].value, via: "module-map" });
      }
    }
  }

  return refs;
}

function walkFiles(dir, baseDir, predicate) {
  const out = [];
  if (!existsSync(dir)) return out;
  const rootStat = lstatSync(dir, { throwIfNoEntry: false });
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return out;

  function visit(currentDir) {
    const entries = readdirSync(currentDir, { withFileTypes: true }).sort((a, b) =>
      compareLex(a.name, b.name),
    );
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (entry.isSymbolicLink()) continue;
      const absPath = resolve(currentDir, entry.name);
      if (entry.isDirectory()) {
        visit(absPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const relPath = posix.normalize(toPosix(relative(baseDir, absPath)));
      if (!predicate || predicate(relPath, entry.name, absPath)) {
        out.push(relPath);
      }
    }
  }

  visit(dir);
  return out.sort(compareLex);
}

function collectHtmlEntries(absSiteRoot) {
  const entries = [];
  for (const dirRel of HTML_SCAN_DIRS) {
    const absDir = dirRel ? resolve(absSiteRoot, dirRel) : absSiteRoot;
    if (!existsSync(absDir)) continue;
    const dirStat = lstatSync(absDir, { throwIfNoEntry: false });
    if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue;

    const dirEntries = readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
      compareLex(a.name, b.name),
    );
    for (const entry of dirEntries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink() || !entry.isFile()) continue;
      if (!entry.name.endsWith(".html")) continue;
      entries.push(dirRel ? `${dirRel}/${entry.name}` : entry.name);
    }
  }
  return entries.sort(compareLex);
}

function extractHtmlScriptRefs(htmlSource) {
  const clean = htmlSource.replace(/<!--[\s\S]*?-->/g, "");
  const refs = [];
  for (const match of clean.matchAll(/<script\b([\s\S]*?)>/gi)) {
    const attrs = match[1];
    const srcMatch = attrs.match(/(?<![-\w])src\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    if (!srcMatch) continue;
    const raw = (srcMatch[1] ?? srcMatch[2] ?? "").trim();
    if (!raw || /^(?:https?:|data:|blob:|javascript:)?\/\//i.test(raw) || /^[a-z]+:/i.test(raw)) {
      continue;
    }
    refs.push(raw);
  }
  return refs;
}

function getLayer(nodeId) {
  if (nodeId.endsWith(".html")) return "html";
  if (nodeId.startsWith("apps/")) return "apps";
  if (nodeId.startsWith("core/")) return "core";
  if (nodeId.startsWith("shared/")) return "shared";
  if (nodeId.startsWith("bundles/")) return "bundles";
  if (nodeId.startsWith("vendor/")) return "vendor";
  if (nodeId.startsWith("christopia-server/")) return "server";
  return "other";
}

function getDomain(nodeId) {
  if (nodeId.endsWith(".html")) return "html";
  if (nodeId.startsWith("christopia-server/src/")) return "christopia-server/src";
  if (nodeId.startsWith("bundles/")) return "bundles";
  if (nodeId.startsWith("vendor/")) return "vendor";
  const parts = nodeId.split("/");
  if (parts.length >= 2 && (parts[0] === "apps" || parts[0] === "core" || parts[0] === "shared")) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0] || "other";
}

function normalizeCycle(nodes) {
  if (nodes.length === 0) return [];
  let minIdx = 0;
  for (let i = 1; i < nodes.length; i += 1) {
    if (compareLex(nodes[i], nodes[minIdx]) < 0) minIdx = i;
  }
  const rotated = [...nodes.slice(minIdx), ...nodes.slice(0, minIdx)];
  rotated.push(rotated[0]);
  return rotated;
}

/**
 * Detect directed cycles deterministically using Tarjan's strongly connected components
 * followed by canonical elementary-cycle extraction within each cyclic SCC.
 */
function findCycles(nodes, edges) {
  const sortedNodes = [...nodes].sort(compareLex);
  const nodeSet = new Set(sortedNodes);
  const adj = new Map(sortedNodes.map((n) => [n, new Set()]));
  for (const edge of edges) {
    if (nodeSet.has(edge.from) && nodeSet.has(edge.to)) {
      adj.get(edge.from).add(edge.to);
    }
  }
  const sortedAdj = new Map(
    sortedNodes.map((n) => [n, [...adj.get(n)].sort(compareLex)]),
  );

  // Tarjan's SCC algorithm
  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const cyclicSccs = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of sortedAdj.get(v) || []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc = [];
      while (true) {
        const w = stack.pop();
        onStack.delete(w);
        scc.push(w);
        if (w === v) break;
      }
      scc.sort(compareLex);
      if (scc.length > 1 || (scc.length === 1 && sortedAdj.get(scc[0])?.includes(scc[0]))) {
        cyclicSccs.push(scc);
      }
    }
  }

  for (const v of sortedNodes) {
    if (!indices.has(v)) strongConnect(v);
  }

  cyclicSccs.sort((a, b) => compareLex(a[0], b[0]));

  const seenKeys = new Set();
  const cycles = [];

  for (const scc of cyclicSccs) {
    const sccSet = new Set(scc);
    for (let sIdx = 0; sIdx < scc.length && cycles.length < MAX_ENUMERATED_CYCLES; sIdx += 1) {
      const start = scc[sIdx];
      const allowed = new Set(scc.slice(sIdx));
      const path = [start];
      const inPath = new Set([start]);

      function dfs(u) {
        if (cycles.length >= MAX_ENUMERATED_CYCLES) return;
        for (const w of sortedAdj.get(u) || []) {
          if (!sccSet.has(w) || !allowed.has(w)) continue;
          if (w === start) {
            const canonical = normalizeCycle(path);
            const key = canonical.join(" -> ");
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              cycles.push(canonical);
            }
          } else if (!inPath.has(w)) {
            inPath.add(w);
            path.push(w);
            dfs(w);
            path.pop();
            inPath.delete(w);
          }
        }
      }

      dfs(start);
    }
  }

  cycles.sort((a, b) => compareLex(a.join(" -> "), b.join(" -> ")));
  return cycles;
}

function scanBundles(absSiteRoot) {
  const bundlesDir = resolve(absSiteRoot, "bundles");
  if (!existsSync(bundlesDir)) return null;
  const dirStat = lstatSync(bundlesDir, { throwIfNoEntry: false });
  if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) return null;

  const relFiles = walkFiles(bundlesDir, absSiteRoot);
  const files = relFiles.map((relPath) => {
    const absPath = resolve(absSiteRoot, relPath);
    const bytes = statSync(absPath).size;
    return {
      path: relPath,
      ext: extname(relPath).toLowerCase() || "(none)",
      bytes,
    };
  });

  let totalBytes = 0;
  let jsCount = 0;
  let cssCount = 0;
  for (const file of files) {
    totalBytes += file.bytes;
    if (file.ext === ".js" || file.ext === ".mjs") jsCount += 1;
    else if (file.ext === ".css") cssCount += 1;
  }

  return {
    dir: "bundles",
    files,
    fileCount: files.length,
    jsCount,
    cssCount,
    totalBytes,
  };
}

/**
 * Analyze the Christopia site (and optional sibling `christopia-server/src/` and `bundles/`)
 * module graph, layer invariants, cycles, hubs, and domain matrices.
 * @param {string} [siteRoot]
 */
export function analyzeArchitecture(siteRoot = SITE_ROOT) {
  const absSiteRoot = resolve(siteRoot);
  const absServerRoot = resolve(absSiteRoot, "..", "christopia-server");
  const absServerSrc = resolve(absServerRoot, "src");
  const hasServer =
    existsSync(absServerSrc) &&
    !lstatSync(absServerSrc).isSymbolicLink() &&
    statSync(absServerSrc).isDirectory();

  const htmlEntries = collectHtmlEntries(absSiteRoot);
  const siteModules = SITE_MODULE_DIRS.flatMap((dir) =>
    walkFiles(resolve(absSiteRoot, dir), absSiteRoot, (rel) => /\.m?js$/i.test(rel)),
  ).sort(compareLex);

  const serverModules = hasServer
    ? walkFiles(absServerSrc, absServerRoot, (rel) => /\.m?js$/i.test(rel))
        .map((rel) => `christopia-server/${rel}`)
        .sort(compareLex)
    : [];

  const bundles = scanBundles(absSiteRoot);
  const bundleJsModules = bundles
    ? bundles.files.filter((f) => f.ext === ".js" || f.ext === ".mjs").map((f) => f.path)
    : [];
  const bundleCoverage =
    bundles && existsSync(resolve(absSiteRoot, "core", "shell", "script.js"))
      ? getBundleCoverage(absSiteRoot)
      : null;

  const siteModuleSet = new Set(siteModules);
  const serverModuleSet = new Set(serverModules);
  const bundleJsSet = new Set(bundleJsModules);
  const allModules = [...siteModules, ...serverModules].sort(compareLex);
  const allModuleSet = new Set(allModules);

  const edgeMap = new Map();
  const assetEdgeMap = new Map();
  const missingTargetMap = new Map();

  function addUniqueEdge(map, edge) {
    const key = `${edge.from}\0${edge.to}\0${edge.kind}`;
    if (!map.has(key)) {
      map.set(key, edge);
    }
  }

  function resolveRelativeTarget(absFromFile, specifier) {
    const clean = specifier.split(/[?#]/)[0].trim();
    const absTarget = resolve(dirname(absFromFile), clean);
    let targetId;
    if (isInsideDir(absSiteRoot, absTarget)) {
      targetId = posix.normalize(toPosix(relative(absSiteRoot, absTarget)));
    } else if (hasServer && isInsideDir(absServerRoot, absTarget)) {
      targetId = `christopia-server/${posix.normalize(toPosix(relative(absServerRoot, absTarget)))}`;
    } else {
      targetId = posix.normalize(toPosix(relative(absSiteRoot, absTarget)));
    }
    const targetStat = lstatSync(absTarget, { throwIfNoEntry: false });
    const exists = Boolean(targetStat && !targetStat.isSymbolicLink() && targetStat.isFile());
    return { targetId, absTarget, exists };
  }

  // 1. Scan HTML entry points
  for (const htmlPath of htmlEntries) {
    const absHtml = resolve(absSiteRoot, htmlPath);
    const htmlSource = readFileSync(absHtml, "utf8");
    const scriptRefs = extractHtmlScriptRefs(htmlSource);
    for (const rawSrc of scriptRefs) {
      const { targetId, exists } = resolveRelativeTarget(absHtml, rawSrc);
      if (!exists) {
        addUniqueEdge(missingTargetMap, {
          from: htmlPath,
          to: targetId,
          kind: "html-script",
          specifier: rawSrc,
        });
        continue;
      }
      if (siteModuleSet.has(targetId) || bundleJsSet.has(targetId)) {
        addUniqueEdge(edgeMap, {
          from: htmlPath,
          to: targetId,
          kind: "html-script",
          specifier: rawSrc,
        });
        const pageMeta = bundleCoverage?.pages?.[htmlPath];
        if (pageMeta && pageMeta.jsBundle === targetId) {
          const entryModules = [
            ...(pageMeta.embedded ? ["core/shell/embedded.js"] : []),
            ...pageMeta.entries,
          ];
          for (const modId of entryModules) {
            if (siteModuleSet.has(modId)) {
              addUniqueEdge(edgeMap, {
                from: targetId,
                to: modId,
                kind: "bundle-entry",
                specifier: modId,
              });
            }
          }
        }
      }
    }
  }

  // 2. Scan JS/MJS modules (site + sibling server)
  const moduleSources = [
    ...siteModules.map((id) => ({ id, abs: resolve(absSiteRoot, id) })),
    ...serverModules.map((id) => ({
      id,
      abs: resolve(absServerRoot, id.slice("christopia-server/".length)),
    })),
  ];

  for (const mod of moduleSources) {
    const source = readFileSync(mod.abs, "utf8");
    const refs = extractJsReferences(source);
    for (const ref of refs) {
      const { targetId, exists } = resolveRelativeTarget(mod.abs, ref.specifier);
      const edgeRecord = {
        from: mod.id,
        to: targetId,
        kind: ref.kind,
        specifier: ref.specifier,
        ...(ref.via ? { via: ref.via } : {}),
      };
      if (!exists) {
        addUniqueEdge(missingTargetMap, edgeRecord);
      }
      if (ref.kind === "url") {
        if (allModuleSet.has(targetId)) {
          addUniqueEdge(edgeMap, edgeRecord);
        } else {
          addUniqueEdge(assetEdgeMap, edgeRecord);
        }
      } else {
        addUniqueEdge(edgeMap, edgeRecord);
      }
    }
  }

  const compareEdges = (a, b) =>
    compareLex(a.from, b.from) || compareLex(a.to, b.to) || compareLex(a.kind, b.kind);

  const edges = [...edgeMap.values()].sort(compareEdges);
  const assetEdges = [...assetEdgeMap.values()].sort(compareEdges);
  const missingTargets = [...missingTargetMap.values()].sort(compareEdges);

  // 3. Cycle detection (static & combined across all JS/MJS modules)
  const staticModuleEdges = edges.filter(
    (e) => e.kind === "static" && allModuleSet.has(e.from) && allModuleSet.has(e.to),
  );
  const combinedModuleEdges = edges.filter(
    (e) => e.kind !== "html-script" && allModuleSet.has(e.from) && allModuleSet.has(e.to),
  );

  const staticCycles = findCycles(allModules, staticModuleEdges);
  const combinedCycles = findCycles(allModules, combinedModuleEdges);

  // 4. Layer invariant verification
  const layerViolations = [];
  for (const edge of [...edges, ...assetEdges]) {
    const fromLayer = getLayer(edge.from);
    const toLayer = getLayer(edge.to);

    if (fromLayer === "shared" && toLayer !== "shared") {
      layerViolations.push({
        rule: "shared-to-non-shared",
        from: edge.from,
        to: edge.to,
        kind: edge.kind,
        message: `shared module "${edge.from}" must not depend on non-shared target "${edge.to}" (${edge.kind})`,
      });
    }

    if (fromLayer === "core" && toLayer === "apps" && edge.kind === "static") {
      layerViolations.push({
        rule: "core-static-to-apps",
        from: edge.from,
        to: edge.to,
        kind: edge.kind,
        message: `core module "${edge.from}" must not statically import app module "${edge.to}"`,
      });
    }

    if (
      fromLayer === "server" &&
      toLayer !== "server" &&
      !edge.to.startsWith("shared/contracts/")
    ) {
      layerViolations.push({
        rule: "server-to-non-contract",
        from: edge.from,
        to: edge.to,
        kind: edge.kind,
        message: `server module "${edge.from}" may only import server modules or shared/contracts/*, found "${edge.to}" (${edge.kind})`,
      });
    }
  }
  layerViolations.sort(
    (a, b) =>
      compareLex(a.rule, b.rule) || compareLex(a.from, b.from) || compareLex(a.to, b.to),
  );

  // 5. Fan-in / Fan-out & orphan detection
  const inboundStats = new Map(
    allModules.map((id) => [id, { module: id, total: 0, static: 0, dynamic: 0, worker: 0, html: 0 }]),
  );
  const outboundStats = new Map(
    allModules.map((id) => [id, { module: id, total: 0, static: 0, dynamic: 0, worker: 0 }]),
  );

  for (const edge of edges) {
    if (inboundStats.has(edge.to)) {
      const target = inboundStats.get(edge.to);
      target.total += 1;
      if (edge.kind === "html-script") target.html += 1;
      else if (edge.kind === "static" || edge.kind === "bundle-entry") target.static += 1;
      else if (edge.kind === "worker") target.worker += 1;
      else target.dynamic += 1;
    }
    if (outboundStats.has(edge.from) && allModuleSet.has(edge.to)) {
      const source = outboundStats.get(edge.from);
      source.total += 1;
      if (edge.kind === "static") source.static += 1;
      else if (edge.kind === "worker") source.worker += 1;
      else source.dynamic += 1;
    }
  }

  const orphans = siteModules
    .filter((id) => (inboundStats.get(id)?.total ?? 0) === 0)
    .sort(compareLex);

  const fanInHubs = [...inboundStats.values()]
    .filter((item) => item.total > 0)
    .sort((a, b) => b.total - a.total || b.static - a.static || compareLex(a.module, b.module))
    .slice(0, HUB_LIMIT);

  const fanOutHubs = [...outboundStats.values()]
    .filter((item) => item.total > 0)
    .sort((a, b) => b.total - a.total || b.static - a.static || compareLex(a.module, b.module))
    .slice(0, HUB_LIMIT);

  // 6. Domain summaries & domain edge matrix
  const domainMap = new Map();
  function ensureDomain(domain) {
    if (!domainMap.has(domain)) {
      domainMap.set(domain, {
        domain,
        layer: getLayer(`${domain}/x`),
        moduleCount: 0,
        staticOut: 0,
        dynamicOut: 0,
        workerOut: 0,
        urlOut: 0,
        inboundTotal: 0,
      });
    }
    return domainMap.get(domain);
  }

  for (const modId of allModules) {
    const dom = ensureDomain(getDomain(modId));
    dom.layer = getLayer(modId);
    dom.moduleCount += 1;
    dom.inboundTotal += inboundStats.get(modId)?.total ?? 0;
  }

  const domainEdgeMap = new Map();
  function addDomainEdge(fromDomain, toDomain, kind) {
    const key = `${fromDomain}\0${toDomain}`;
    if (!domainEdgeMap.has(key)) {
      domainEdgeMap.set(key, {
        fromDomain,
        toDomain,
        staticCount: 0,
        dynamicCount: 0,
        workerCount: 0,
        urlCount: 0,
        total: 0,
      });
    }
    const row = domainEdgeMap.get(key);
    if (kind === "static" || kind === "html-script" || kind === "bundle-entry") row.staticCount += 1;
    else if (kind === "worker") row.workerCount += 1;
    else if (kind === "url") row.urlCount += 1;
    else row.dynamicCount += 1;
    row.total += 1;
  }

  for (const edge of edges) {
    const fromDomain = getDomain(edge.from);
    const toDomain = getDomain(edge.to);
    if (domainMap.has(fromDomain)) {
      const dom = domainMap.get(fromDomain);
      if (edge.kind === "static") dom.staticOut += 1;
      else if (edge.kind === "worker") dom.workerOut += 1;
      else if (edge.kind === "dynamic") dom.dynamicOut += 1;
    }
    if (fromDomain !== "html" && fromDomain !== "bundles" && toDomain !== "vendor" && toDomain !== "bundles") {
      addDomainEdge(fromDomain, toDomain, edge.kind);
    }
  }

  for (const edge of assetEdges) {
    const fromDomain = getDomain(edge.from);
    const toDomain = getDomain(edge.to);
    if (domainMap.has(fromDomain)) {
      domainMap.get(fromDomain).urlOut += 1;
    }
    if (toDomain !== "vendor" && toDomain !== "other") {
      addDomainEdge(fromDomain, toDomain, "url");
    }
  }

  const domains = [...domainMap.values()].sort((a, b) => compareLex(a.domain, b.domain));
  const domainEdges = [...domainEdgeMap.values()].sort(
    (a, b) => compareLex(a.fromDomain, b.fromDomain) || compareLex(a.toDomain, b.toDomain),
  );

  // 7. Cross-app edges
  const crossAppStaticEdges = edges
    .filter(
      (e) =>
        e.kind === "static" &&
        getLayer(e.from) === "apps" &&
        getLayer(e.to) === "apps" &&
        getDomain(e.from) !== getDomain(e.to),
    )
    .map((e) => ({
      from: e.from,
      to: e.to,
      fromDomain: getDomain(e.from),
      toDomain: getDomain(e.to),
      kind: e.kind,
    }))
    .sort((a, b) => compareLex(a.from, b.from) || compareLex(a.to, b.to));

  const crossAppDynamicEdges = [...edges, ...assetEdges]
    .filter(
      (e) =>
        e.kind !== "static" &&
        e.kind !== "html-script" &&
        getLayer(e.from) === "apps" &&
        getLayer(e.to) === "apps" &&
        getDomain(e.from) !== getDomain(e.to),
    )
    .map((e) => ({
      from: e.from,
      to: e.to,
      fromDomain: getDomain(e.from),
      toDomain: getDomain(e.to),
      kind: e.kind,
    }))
    .sort(
      (a, b) =>
        compareLex(a.from, b.from) || compareLex(a.to, b.to) || compareLex(a.kind, b.kind),
    );

  // 8. Layer-to-layer summary
  const layerEdgeMap = new Map();
  function addLayerEdge(fromLayer, toLayer, kind) {
    if (toLayer === "vendor" || toLayer === "other") return;
    const key = `${fromLayer}\0${toLayer}`;
    if (!layerEdgeMap.has(key)) {
      layerEdgeMap.set(key, {
        fromLayer,
        toLayer,
        staticCount: 0,
        dynamicCount: 0,
        workerCount: 0,
        urlCount: 0,
      });
    }
    const row = layerEdgeMap.get(key);
    if (kind === "static" || kind === "html-script" || kind === "bundle-entry") row.staticCount += 1;
    else if (kind === "worker") row.workerCount += 1;
    else if (kind === "url") row.urlCount += 1;
    else row.dynamicCount += 1;
  }

  for (const edge of edges) {
    addLayerEdge(getLayer(edge.from), getLayer(edge.to), edge.kind);
  }
  for (const edge of assetEdges) {
    addLayerEdge(getLayer(edge.from), getLayer(edge.to), "url");
  }

  const layerEdges = [...layerEdgeMap.values()].sort(
    (a, b) => compareLex(a.fromLayer, b.fromLayer) || compareLex(a.toLayer, b.toLayer),
  );

  // 9. Aggregate metrics
  const appModuleCount = siteModules.filter((m) => m.startsWith("apps/")).length;
  const coreModuleCount = siteModules.filter((m) => m.startsWith("core/")).length;
  const sharedModuleCount = siteModules.filter((m) => m.startsWith("shared/")).length;

  const htmlScriptEdgeCount = edges.filter((e) => e.kind === "html-script").length;
  const siteStaticEdgeCount = edges.filter(
    (e) => e.kind === "static" && siteModuleSet.has(e.from),
  ).length;
  const siteDynamicEdgeCount = edges.filter(
    (e) => e.kind === "dynamic" && siteModuleSet.has(e.from),
  ).length;
  const workerEdgeCount = edges.filter((e) => e.kind === "worker").length;
  const serverStaticEdgeCount = edges.filter(
    (e) => e.kind === "static" && serverModuleSet.has(e.from),
  ).length;
  const serverDynamicEdgeCount = edges.filter(
    (e) => e.kind === "dynamic" && serverModuleSet.has(e.from),
  ).length;
  const serverCrossPackageEdgeCount = edges.filter(
    (e) => serverModuleSet.has(e.from) && siteModuleSet.has(e.to),
  ).length;

  const sharedToNonSharedViolationCount = layerViolations.filter(
    (v) => v.rule === "shared-to-non-shared",
  ).length;
  const coreStaticToAppsViolationCount = layerViolations.filter(
    (v) => v.rule === "core-static-to-apps",
  ).length;
  const serverToNonContractViolationCount = layerViolations.filter(
    (v) => v.rule === "server-to-non-contract",
  ).length;

  return {
    siteRoot: absSiteRoot,
    htmlEntries,
    siteModules,
    serverModules,
    modules: allModules,
    edges,
    assetEdges,
    missingTargets,
    cycles: {
      static: staticCycles,
      combined: combinedCycles,
    },
    layerViolations,
    orphans,
    crossAppStaticEdges,
    crossAppDynamicEdges,
    domains,
    domainEdges,
    layerEdges,
    hubs: {
      fanIn: fanInHubs,
      fanOut: fanOutHubs,
    },
    bundles,
    metrics: {
      htmlEntryCount: htmlEntries.length,
      siteModuleCount: siteModules.length,
      appModuleCount,
      coreModuleCount,
      sharedModuleCount,
      serverModuleCount: serverModules.length,
      totalModuleCount: allModules.length,
      htmlScriptEdgeCount,
      staticEdgeCount: siteStaticEdgeCount + serverStaticEdgeCount,
      siteStaticEdgeCount,
      dynamicEdgeCount: siteDynamicEdgeCount + serverDynamicEdgeCount,
      siteDynamicEdgeCount,
      workerEdgeCount,
      assetUrlEdgeCount: assetEdges.length,
      serverStaticEdgeCount,
      serverDynamicEdgeCount,
      serverCrossPackageEdgeCount,
      staticCycleCount: staticCycles.length,
      combinedCycleCount: combinedCycles.length,
      layerViolationCount: layerViolations.length,
      sharedToNonSharedViolationCount,
      coreStaticToAppsViolationCount,
      serverToNonContractViolationCount,
      missingTargetCount: missingTargets.length,
      orphanCount: orphans.length,
      crossAppStaticEdgeCount: crossAppStaticEdges.length,
      crossAppDynamicEdgeCount: crossAppDynamicEdges.length,
    },
  };
}

function mermaidId(prefix, raw) {
  return `${prefix}_${raw.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "")}`;
}

function mermaidLabel(text) {
  const safe = String(text)
    .replace(/[<>]/g, "")
    .replace(/"/g, "'");
  return `"${safe}"`;
}

function renderLayerDiagram(analysis) {
  const { metrics, layerEdges, bundles } = analysis;
  const lines = ["```mermaid", "flowchart LR"];

  const htmlRefersBundles = layerEdges.some(
    (e) => e.fromLayer === "html" && e.toLayer === "bundles",
  );

  lines.push(
    `  layer_html[${mermaidLabel(`HTML Entry Points (${metrics.htmlEntryCount} pages)`)}]`,
  );
  if (bundles && htmlRefersBundles) {
    lines.push(
      `  layer_bundles[${mermaidLabel(`bundles/* (${bundles.fileCount} files)`)}]`,
    );
  }
  lines.push(
    `  layer_apps[${mermaidLabel(`apps/* (${metrics.appModuleCount} modules)`)}]`,
  );
  lines.push(
    `  layer_core[${mermaidLabel(`core/* (${metrics.coreModuleCount} modules)`)}]`,
  );
  lines.push(
    `  layer_shared[${mermaidLabel(`shared/* (${metrics.sharedModuleCount} modules)`)}]`,
  );
  if (metrics.serverModuleCount > 0) {
    lines.push(
      `  layer_server[${mermaidLabel(`christopia-server/src (${metrics.serverModuleCount} modules)`)}]`,
    );
  }

  const nodeIdByLayer = {
    html: "layer_html",
    bundles: "layer_bundles",
    apps: "layer_apps",
    core: "layer_core",
    shared: "layer_shared",
    server: "layer_server",
  };

  for (const row of layerEdges) {
    if (row.fromLayer === row.toLayer) continue;
    if (row.toLayer === "bundles" && !(bundles && htmlRefersBundles)) continue;
    const fromNode = nodeIdByLayer[row.fromLayer];
    const toNode = nodeIdByLayer[row.toLayer];
    if (!fromNode || !toNode) continue;

    if (row.staticCount > 0) {
      const label = row.fromLayer === "html"
        ? `${row.staticCount} scripts`
        : row.fromLayer === "bundles"
          ? `${row.staticCount} entries`
          : `${row.staticCount} static`;
      lines.push(`  ${fromNode} -->|${mermaidLabel(label)}| ${toNode}`);
    }

    const lazyParts = [];
    if (row.dynamicCount > 0) lazyParts.push(`${row.dynamicCount} dynamic`);
    if (row.workerCount > 0) lazyParts.push(`${row.workerCount} worker`);
    if (row.urlCount > 0) lazyParts.push(`${row.urlCount} lazy URL`);
    if (lazyParts.length > 0) {
      lines.push(`  ${fromNode} -.->|${mermaidLabel(lazyParts.join(", "))}| ${toNode}`);
    }
  }

  lines.push("```");
  return lines.join("\n");
}

function renderAppDomainDiagram(analysis) {
  const appDomains = analysis.domains.filter((d) => d.layer === "apps");
  if (appDomains.length === 0) {
    return "_No `apps/*` domains found._";
  }

  const crossAppDomainEdges = analysis.domainEdges.filter(
    (e) =>
      e.fromDomain.startsWith("apps/") &&
      e.toDomain.startsWith("apps/") &&
      e.fromDomain !== e.toDomain,
  );

  const connectedSet = new Set();
  for (const edge of crossAppDomainEdges) {
    connectedSet.add(edge.fromDomain);
    connectedSet.add(edge.toDomain);
  }

  const connectedDomains = appDomains.filter((d) => connectedSet.has(d.domain));
  const isolatedDomains = appDomains.filter((d) => !connectedSet.has(d.domain));

  const lines = ["```mermaid", "flowchart LR"];

  if (connectedDomains.length > 0) {
    lines.push(`  subgraph sg_cross_app[${mermaidLabel("Cross-App Connected Domains")}]`);
    for (const dom of connectedDomains) {
      const id = mermaidId("app", dom.domain.replace(/^apps\//, ""));
      lines.push(`    ${id}[${mermaidLabel(`${dom.domain} (${dom.moduleCount})`)}]`);
    }
    lines.push("  end");
  }

  if (isolatedDomains.length > 0) {
    lines.push(`  subgraph sg_self_contained[${mermaidLabel("Self-Contained App Domains")}]`);
    for (const dom of isolatedDomains) {
      const id = mermaidId("app", dom.domain.replace(/^apps\//, ""));
      lines.push(`    ${id}[${mermaidLabel(`${dom.domain} (${dom.moduleCount})`)}]`);
    }
    lines.push("  end");
  }

  for (const edge of crossAppDomainEdges) {
    const fromId = mermaidId("app", edge.fromDomain.replace(/^apps\//, ""));
    const toId = mermaidId("app", edge.toDomain.replace(/^apps\//, ""));
    if (edge.staticCount > 0) {
      lines.push(`  ${fromId} -->|${mermaidLabel(`${edge.staticCount} static`)}| ${toId}`);
    }
    const lazyParts = [];
    if (edge.dynamicCount > 0) lazyParts.push(`${edge.dynamicCount} dynamic`);
    if (edge.workerCount > 0) lazyParts.push(`${edge.workerCount} worker`);
    if (edge.urlCount > 0) lazyParts.push(`${edge.urlCount} CSS`);
    if (lazyParts.length > 0) {
      lines.push(`  ${fromId} -.->|${mermaidLabel(lazyParts.join(", "))}| ${toId}`);
    }
  }

  lines.push("```");
  return lines.join("\n");
}

function renderServerDiagram(analysis) {
  const { serverModules, edges } = analysis;
  if (serverModules.length === 0) {
    return "_No sibling `christopia-server/src/` modules found._";
  }

  const serverSet = new Set(serverModules);
  const serverEdges = edges.filter((e) => serverSet.has(e.from));
  const sharedContracts = [
    ...new Set(
      serverEdges
        .filter((e) => !serverSet.has(e.to))
        .map((e) => e.to),
    ),
  ].sort(compareLex);

  const lines = ["```mermaid", "flowchart LR"];
  lines.push(`  subgraph sg_server[${mermaidLabel("christopia-server/src")}]`);
  for (const mod of serverModules) {
    const shortName = mod.slice("christopia-server/src/".length);
    lines.push(`    ${mermaidId("srv", shortName)}[${mermaidLabel(shortName)}]`);
  }
  lines.push("  end");

  if (sharedContracts.length > 0) {
    lines.push(`  subgraph sg_contracts[${mermaidLabel("Site Shared Contracts (shared/contracts)")}]`);
    for (const target of sharedContracts) {
      lines.push(`    ${mermaidId("shared", target.replace(/^shared\//, ""))}[${mermaidLabel(target)}]`);
    }
    lines.push("  end");
  }

  for (const edge of serverEdges) {
    const fromShort = edge.from.slice("christopia-server/src/".length);
    const fromId = mermaidId("srv", fromShort);
    const toId = serverSet.has(edge.to)
      ? mermaidId("srv", edge.to.slice("christopia-server/src/".length))
      : mermaidId("shared", edge.to.replace(/^shared\//, ""));
    if (edge.kind === "static") {
      lines.push(`  ${fromId} --> ${toId}`);
    } else {
      lines.push(`  ${fromId} -.->|${mermaidLabel(edge.kind)}| ${toId}`);
    }
  }

  lines.push("```");
  return lines.join("\n");
}

/** Render the deterministic Markdown report for an architecture analysis result. */
export function renderDependencyGraphMarkdown(analysis) {
  const {
    metrics,
    domains,
    domainEdges,
    crossAppStaticEdges,
    crossAppDynamicEdges,
    hubs,
    cycles,
    layerViolations,
    missingTargets,
    orphans,
    bundles,
  } = analysis;

  const lines = [
    "# Christopia Architecture & Dependency Graph",
    "",
    "> Generated deterministically by `node scripts/generate-architecture-docs.mjs`.",
    "> Verify freshness and architectural invariants with `npm run arch:check` (or `node scripts/generate-architecture-docs.mjs --check`).",
    "> Solid arrows (`-->`) denote static module/script dependencies; dashed arrows (`-.->`) denote dynamic imports, module-map dispatch, web workers, or lazy module-relative URLs.",
    "",
    "## High-Level Layer & Cross-Package Architecture",
    "",
    renderLayerDiagram(analysis),
    "",
    "## Application Domain & Cross-App Dependencies",
    "",
    renderAppDomainDiagram(analysis),
    "",
    "## Server Module Graph (`christopia-server/src/`)",
    "",
    renderServerDiagram(analysis),
    "",
    "## Architecture Metrics & Boundary Verification",
    "",
    "### Boundary Verification & Invariants",
    "",
    "| Check / Metric | Count | Status |",
    "| --- | ---: | --- |",
    `| HTML entry points | ${metrics.htmlEntryCount} | Info |`,
    `| Site JS modules (\`apps/\` + \`core/\` + \`shared/\`) | ${metrics.siteModuleCount} | Info |`,
    `| Server modules (\`christopia-server/src/\`) | ${metrics.serverModuleCount} | Info |`,
    `| HTML script edges (first-party) | ${metrics.htmlScriptEdgeCount} | Info |`,
    `| Static JS/MJS edges (site / server) | ${metrics.staticEdgeCount} (${metrics.siteStaticEdgeCount} / ${metrics.serverStaticEdgeCount}) | Info |`,
    `| Dynamic JS/MJS edges (site / server) | ${metrics.dynamicEdgeCount} (${metrics.siteDynamicEdgeCount} / ${metrics.serverDynamicEdgeCount}) | Info |`,
    `| Web Worker edges | ${metrics.workerEdgeCount} | Info |`,
    `| Module-relative CSS/vendor URL edges | ${metrics.assetUrlEdgeCount} | Info |`,
    `| Server cross-package contract imports | ${metrics.serverCrossPackageEdgeCount} | Info |`,
    `| Static dependency cycles | ${metrics.staticCycleCount} | ${metrics.staticCycleCount === 0 ? "PASS" : "FAIL"} |`,
    `| Combined dependency cycles (static + dynamic + worker) | ${metrics.combinedCycleCount} | ${metrics.combinedCycleCount === 0 ? "PASS" : "FAIL"} |`,
    `| Layer invariant: \`shared -> non-shared\` | ${metrics.sharedToNonSharedViolationCount} | ${metrics.sharedToNonSharedViolationCount === 0 ? "PASS" : "FAIL"} |`,
    `| Layer invariant: \`core static -> apps\` | ${metrics.coreStaticToAppsViolationCount} | ${metrics.coreStaticToAppsViolationCount === 0 ? "PASS" : "FAIL"} |`,
    `| Layer invariant: \`server -> non-contract\` | ${metrics.serverToNonContractViolationCount} | ${metrics.serverToNonContractViolationCount === 0 ? "PASS" : "FAIL"} |`,
    `| Total layer violations | ${metrics.layerViolationCount} | ${metrics.layerViolationCount === 0 ? "PASS" : "FAIL"} |`,
    `| Broken/missing local targets | ${metrics.missingTargetCount} | ${metrics.missingTargetCount === 0 ? "PASS" : "FAIL"} |`,
    `| Unreachable (zero-inbound) site JS modules | ${metrics.orphanCount} | ${metrics.orphanCount === 0 ? "PASS" : "WARN"} |`,
    "",
  ];

  if (cycles.static.length > 0 || cycles.combined.length > 0) {
    lines.push("### Detected Cycles", "");
    lines.push("| Graph | Cycle Path |");
    lines.push("| --- | --- |");
    for (const cycle of cycles.static) {
      lines.push(`| static | \`${cycle.join(" -> ")}\` |`);
    }
    for (const cycle of cycles.combined) {
      lines.push(`| combined | \`${cycle.join(" -> ")}\` |`);
    }
    lines.push("");
  }

  if (layerViolations.length > 0) {
    lines.push("### Layer Violations", "");
    lines.push("| Rule | From | To | Kind |");
    lines.push("| --- | --- | --- | --- |");
    for (const v of layerViolations) {
      lines.push(`| \`${v.rule}\` | \`${v.from}\` | \`${v.to}\` | ${v.kind} |`);
    }
    lines.push("");
  }

  if (missingTargets.length > 0) {
    lines.push("### Missing Targets", "");
    lines.push("| From | Target | Kind | Specifier |");
    lines.push("| --- | --- | --- | --- |");
    for (const m of missingTargets) {
      lines.push(`| \`${m.from}\` | \`${m.to}\` | ${m.kind} | \`${m.specifier}\` |`);
    }
    lines.push("");
  }

  if (orphans.length > 0) {
    lines.push("### Unreachable Site Modules", "");
    for (const orphan of orphans) {
      lines.push(`- \`${orphan}\``);
    }
    lines.push("");
  }

  // Domain summary table
  lines.push(
    "### Module & Edge Counts by Domain",
    "",
    "| Domain | Layer | Modules | Out Static | Out Dynamic | Out Worker | Out URL | Inbound Edges |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const dom of domains) {
    lines.push(
      `| \`${dom.domain}\` | ${dom.layer} | ${dom.moduleCount} | ${dom.staticOut} | ${dom.dynamicOut} | ${dom.workerOut} | ${dom.urlOut} | ${dom.inboundTotal} |`,
    );
  }
  lines.push("");

  // Cross-app static edges
  lines.push("### Cross-App Static Edges", "");
  if (crossAppStaticEdges.length === 0) {
    lines.push("_None._", "");
  } else {
    lines.push(
      "| From Module | From Domain | To Module | To Domain |",
      "| --- | --- | --- | --- |",
    );
    for (const edge of crossAppStaticEdges) {
      lines.push(
        `| \`${edge.from}\` | \`${edge.fromDomain}\` | \`${edge.to}\` | \`${edge.toDomain}\` |`,
      );
    }
    lines.push("");
  }

  // Cross-app dynamic/lazy boundaries
  lines.push("### Cross-App Dynamic & Lazy Boundaries", "");
  if (crossAppDynamicEdges.length === 0) {
    lines.push("_None._", "");
  } else {
    lines.push(
      "| From Module | To Target | Kind | Boundary |",
      "| --- | --- | --- | --- |",
    );
    for (const edge of crossAppDynamicEdges) {
      lines.push(
        `| \`${edge.from}\` | \`${edge.to}\` | ${edge.kind} | \`${edge.fromDomain}\` -> \`${edge.toDomain}\` |`,
      );
    }
    lines.push("");
  }

  // Domain-to-domain matrix (cross-domain edges)
  const crossDomainRows = domainEdges.filter((e) => e.fromDomain !== e.toDomain);
  lines.push("### Domain-to-Domain Edge Summary", "");
  if (crossDomainRows.length === 0) {
    lines.push("_No cross-domain edges._", "");
  } else {
    lines.push(
      "| From Domain | To Domain | Static | Dynamic | Worker | Lazy URL | Total |",
      "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    );
    for (const row of crossDomainRows) {
      lines.push(
        `| \`${row.fromDomain}\` | \`${row.toDomain}\` | ${row.staticCount} | ${row.dynamicCount} | ${row.workerCount} | ${row.urlCount} | ${row.total} |`,
      );
    }
    lines.push("");
  }

  // Top fan-in hubs
  lines.push(
    "### Top Fan-In Hubs",
    "",
    "| Module | Total In | Static In | Dynamic In | Worker In | HTML Script In |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const hub of hubs.fanIn) {
    lines.push(
      `| \`${hub.module}\` | ${hub.total} | ${hub.static} | ${hub.dynamic} | ${hub.worker} | ${hub.html} |`,
    );
  }
  lines.push("");

  // Top fan-out hubs
  lines.push(
    "### Top Fan-Out Hubs",
    "",
    "| Module | Total Out | Static Out | Dynamic Out | Worker Out |",
    "| --- | ---: | ---: | ---: | ---: |",
  );
  for (const hub of hubs.fanOut) {
    lines.push(
      `| \`${hub.module}\` | ${hub.total} | ${hub.static} | ${hub.dynamic} | ${hub.worker} |`,
    );
  }
  lines.push("");

  // Optional Production Bundles summary when bundles/ exists on disk
  if (bundles) {
    lines.push(
      "### Production Bundles (`bundles/`)",
      "",
      `Detected ${bundles.fileCount} bundle file(s) (${bundles.jsCount} JS, ${bundles.cssCount} CSS, ${bundles.totalBytes} bytes / ${formatKiB(bundles.totalBytes)} KiB total).`,
      "",
    );
    if (bundles.files.length > 0) {
      lines.push("| Bundle File | Type | Bytes | KiB |");
      lines.push("| --- | --- | ---: | ---: |");
      for (const file of bundles.files) {
        lines.push(
          `| \`${file.path}\` | \`${file.ext}\` | ${file.bytes} | ${formatKiB(file.bytes)} |`,
        );
      }
      lines.push("");
    }
  }

  return `${lines.join("\n").replace(/\r\n/g, "\n")}`;
}

/**
 * Generate or verify `docs/dependency-graph.md` for `siteRoot`.
 * @param {{ checkOnly?: boolean, siteRoot?: string, outputPath?: string }} [options]
 */
export function generateArchitectureDocs({
  checkOnly = false,
  siteRoot = SITE_ROOT,
  outputPath,
} = {}) {
  const absSiteRoot = resolve(siteRoot);
  const absOutputPath = outputPath
    ? resolve(outputPath)
    : resolve(absSiteRoot, "docs", "dependency-graph.md");

  const analysis = analyzeArchitecture(absSiteRoot);
  const markdown = renderDependencyGraphMarkdown(analysis);

  const existing = existsSync(absOutputPath)
    ? readFileSync(absOutputPath, "utf8").replace(/\r\n/g, "\n")
    : null;
  const changed = existing !== markdown;

  if (!checkOnly && changed) {
    mkdirSync(dirname(absOutputPath), { recursive: true });
    writeFileSync(absOutputPath, markdown, "utf8");
  }

  const hasViolations =
    analysis.metrics.staticCycleCount > 0 ||
    analysis.metrics.combinedCycleCount > 0 ||
    analysis.metrics.layerViolationCount > 0;

  const ok = !hasViolations && (!checkOnly || !changed);

  return {
    ok,
    changed,
    hasViolations,
    outputPath: absOutputPath,
    markdown,
    analysis,
  };
}

function parseCliArgs(argv) {
  let checkOnly = false;
  let siteRoot = SITE_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") {
      checkOnly = true;
    } else if (arg === "--site-root") {
      siteRoot = argv[++i];
      if (!siteRoot) throw new Error("Missing path after --site-root");
    } else if (arg === "--help" || arg === "-h") {
      return { help: true, checkOnly, siteRoot };
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return { help: false, checkOnly, siteRoot };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const args = parseCliArgs(process.argv.slice(2));
    if (args.help) {
      console.log(
        "Usage: node scripts/generate-architecture-docs.mjs [--check] [--site-root <dir>]",
      );
      process.exit(0);
    }
    const result = generateArchitectureDocs({
      checkOnly: args.checkOnly,
      siteRoot: args.siteRoot,
    });
    const { metrics } = result.analysis;

    if (result.hasViolations) {
      console.error(
        `Architecture check failed: staticCycles=${metrics.staticCycleCount}, combinedCycles=${metrics.combinedCycleCount}, layerViolations=${metrics.layerViolationCount}.`,
      );
      for (const v of result.analysis.layerViolations) {
        console.error(`  [layer] ${v.message}`);
      }
      for (const c of result.analysis.cycles.static) {
        console.error(`  [static-cycle] ${c.join(" -> ")}`);
      }
      for (const c of result.analysis.cycles.combined) {
        console.error(`  [combined-cycle] ${c.join(" -> ")}`);
      }
      process.exitCode = 1;
    } else if (args.checkOnly && result.changed) {
      console.error(
        "Architecture dependency graph out of date (docs/dependency-graph.md). Run: node scripts/generate-architecture-docs.mjs",
      );
      process.exitCode = 1;
    } else {
      const action = args.checkOnly ? "Verified" : result.changed ? "Updated" : "Unchanged";
      console.log(
        `${action} docs/dependency-graph.md (${metrics.htmlEntryCount} HTML, ${metrics.siteModuleCount} site modules, ${metrics.serverModuleCount} server modules, 0 cycles, 0 layer violations)`,
      );
    }
  } catch (error) {
    console.error(`generate-architecture-docs failed: ${error.message}`);
    process.exitCode = 1;
  }
}
