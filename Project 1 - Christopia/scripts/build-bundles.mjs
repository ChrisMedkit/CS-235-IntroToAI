#!/usr/bin/env node
// Zero-dependency production JS/CSS bundler and safe minifier for Christopia (Node 24+ built-ins only).
// Produces deterministic bundles in bundles/pages/*.js, bundles/chunks/*.js, and bundles/styles/*.css.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SITE_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const BUNDLES_DIR = "bundles";

const SHELL_CORE_MODULES = new Set([
  "core/shell/script.js",
  "shared/components/dom.js",
  "shared/contracts/tools.js",
]);

const WORKER_ROOTS = [
  "apps/labs/worker.js",
  "apps/computer-science/regex-worker.js",
];

// CSS files that are dynamically loaded at runtime via JS and must stay unbundled on disk.
const RUNTIME_LAZY_CSS = new Set([
  "vendor/katex/katex.min.css",
  "apps/desktop/controls.css",
  "apps/media/media-tv.css",
  "apps/media/media-gallery.css",
  "apps/arcade/arcade-simulation.css",
  "apps/arcade/arcade-adventure.css",
  "apps/arcade/arcade-puzzle.css",
  "apps/arcade/arcade-draw.css",
  "apps/desktop/files.css",
  "apps/drive/drive.css",
  "apps/drive/drive-preview.css",
  "apps/universe/universe.css",
  "apps/universe/universe-scene.css",
  "apps/universe/universe-expedition.css",
  "apps/experiments/experiments.css",
  "apps/experiments/experiment-editor.css",
  "apps/experiments/experiment-report.css",
  "apps/social/online-sharing.css",
  "apps/assistant/assistant-actions.css",
  "apps/assistant/study-plan.css",
]);

const ARCADE_GROUP_REWRITES = new Map([
  ["./simulation-view.js", "apps/arcade/simulation-view.js"],
  ["./adventure-view.js", "apps/arcade/adventure-view.js"],
  ["./puzzle-view.js", "apps/arcade/puzzle-view.js"],
  ["./draw-view.js", "apps/arcade/draw-view.js"],
]);

const CHUNK_SLUGS = new Map([
  ["core/offline/offline.js", "offline"],
  ["shared/components/stickers.js", "stickers"],
  ["apps/home/services.js", "services"],
  ["apps/media/music.js", "media-music"],
  ["apps/media/tv.js", "media-tv"],
  ["apps/media/gallery.js", "media-gallery"],
  ["apps/arcade/simulation-view.js", "arcade-simulation-view"],
  ["apps/arcade/adventure-view.js", "arcade-adventure-view"],
  ["apps/arcade/puzzle-view.js", "arcade-puzzle-view"],
  ["apps/arcade/draw-view.js", "arcade-draw-view"],
  ["apps/desktop/named-layouts.js", "desktop-named-layouts"],
  ["apps/desktop/command-palette.js", "desktop-command-palette"],
  ["apps/desktop/widgets.js", "desktop-widgets"],
  ["apps/universe/universe.js", "universe"],
  ["apps/universe/universe-scene.js", "universe-scene"],
  ["apps/universe/universe-expedition.js", "universe-expedition"],
  ["core/storage/drive-store.js", "drive-store"],
  ["core/networking/drive-sync.js", "drive-sync"],
  ["apps/mathematics/math-documents.js", "math-documents"],
  ["apps/computer-science/cs-documents.js", "cs-documents"],
  ["apps/drive/drive-ui.js", "drive-ui"],
  ["apps/drive/drive-preview.js", "drive-preview"],
  ["apps/assistant/assistant-actions.js", "assistant-actions"],
  ["apps/assistant/study-plan.js", "study-plan"],
  ["apps/assistant/study-coach.js", "study-coach"],
  ["shared/contracts/records.js", "records"],
  ["apps/labs/cs-catalog.js", "labs-cs-catalog"],
  ["apps/labs/math-catalog.js", "labs-math-catalog"],
  ["apps/social/online-sharing.js", "online-sharing"],
  ["apps/experiments/experiments.js", "experiments"],
]);

const BASE_CSS = [
  "vendor/fonts/m-plus-rounded-1c/m-plus-rounded-1c.css",
  "vendor/98.css/98.css",
  "shared/styles/style.css",
];

const EMBEDDED_BASE_CSS = [...BASE_CSS, "shared/styles/embedded.css"];

const STYLE_BUNDLES = {
  base: BASE_CSS,
  home: [...BASE_CSS, "apps/home/services.css"],
  me: [...BASE_CSS, "apps/me/me.css"],
  tools: [
    ...BASE_CSS,
    "apps/desktop/windows.css",
    "apps/desktop/widgets.css",
    "apps/desktop/workspaces.css",
    "apps/desktop/controls.css",
  ],
  arcade: [...EMBEDDED_BASE_CSS, "apps/arcade/arcade.css"],
  media: [...EMBEDDED_BASE_CSS, "apps/media/media.css", "apps/media/media-music.css"],
  assistant: [...EMBEDDED_BASE_CSS, "apps/assistant/assistant.css"],
  embedded: EMBEDDED_BASE_CSS,
  "math-latex": ["vendor/katex/katex.min.css", ...EMBEDDED_BASE_CSS],
  labs: [...EMBEDDED_BASE_CSS, "apps/labs/labs.css"],
  "cs-tools": [...EMBEDDED_BASE_CSS, "apps/computer-science/cs-tools.css"],
  social: [...EMBEDDED_BASE_CSS, "apps/social/social-pages.css"],
  "social-journal": [...EMBEDDED_BASE_CSS, "apps/social/journal.css"],
  "social-online": [...EMBEDDED_BASE_CSS, "apps/social/online.css"],
};

const JS_PAGE_BUNDLES = {
  shell: { embedded: false, entries: ["core/shell/script.js"] },
  tools: {
    embedded: false,
    entries: ["core/shell/script.js", "apps/desktop/desktop.js", "apps/desktop/widgets-launcher.js"],
  },
  arcade: { embedded: true, entries: ["core/shell/script.js", "apps/arcade/shell.js"] },
  media: { embedded: true, entries: ["core/shell/script.js", "apps/media/shell.js"] },
  assistant: { embedded: true, entries: ["core/shell/script.js", "apps/assistant/assistant-ui.js"] },
  "math-plotter": { embedded: true, entries: ["core/shell/script.js", "apps/mathematics/plotter.js"] },
  "math-matrix": { embedded: true, entries: ["core/shell/script.js", "apps/mathematics/matrix.js"] },
  "math-latex": { embedded: true, entries: ["core/shell/script.js", "apps/mathematics/latex.js"] },
  "math-scanner": { embedded: true, entries: ["core/shell/script.js", "apps/mathematics/scanner.js"] },
  "math-lab": { embedded: true, entries: ["core/shell/script.js", "apps/labs/math-page.js"] },
  "cs-sorting": { embedded: true, entries: ["core/shell/script.js", "apps/computer-science/sorting.js"] },
  "cs-data-structures": {
    embedded: true,
    entries: ["core/shell/script.js", "apps/computer-science/structures.js"],
  },
  "cs-graphs": { embedded: true, entries: ["core/shell/script.js", "apps/computer-science/graphs.js"] },
  "cs-big-o": { embedded: true, entries: ["core/shell/script.js", "apps/computer-science/bigo.js"] },
  "cs-regex": { embedded: true, entries: ["core/shell/script.js", "apps/computer-science/regex.js"] },
  "cs-lab": { embedded: true, entries: ["core/shell/script.js", "apps/labs/cs-page.js"] },
  "social-forum": { embedded: true, entries: ["core/shell/script.js", "apps/social/forum.js"] },
  "social-events": { embedded: true, entries: ["core/shell/script.js", "apps/social/events.js"] },
  "social-journal": { embedded: true, entries: ["core/shell/script.js", "apps/social/journal.js"] },
  "social-friends": { embedded: true, entries: ["core/shell/script.js", "apps/social/friends-page.js"] },
  "social-online": { embedded: true, entries: ["core/shell/script.js", "apps/social/online-ui.js"] },
};

const PAGE_MANIFEST = {
  "index.html": { js: "shell", css: "base", preloadChunks: [] },
  "home.html": { js: "shell", css: "home", preloadChunks: ["services"] },
  "tools.html": { js: "tools", css: "tools", preloadChunks: [] },
  "me.html": { js: "shell", css: "me", preloadChunks: [] },
  "arcade.html": { js: "arcade", css: "arcade", preloadChunks: [] },
  "media.html": { js: "media", css: "media", preloadChunks: ["media-music"] },
  "assistant.html": { js: "assistant", css: "assistant", preloadChunks: [] },
  "math/plotter.html": { js: "math-plotter", css: "embedded", preloadChunks: [] },
  "math/matrix.html": { js: "math-matrix", css: "embedded", preloadChunks: [] },
  "math/latex.html": { js: "math-latex", css: "math-latex", preloadChunks: [] },
  "math/scanner.html": { js: "math-scanner", css: "embedded", preloadChunks: [] },
  "math/lab.html": { js: "math-lab", css: "labs", preloadChunks: [] },
  "cs/sorting.html": { js: "cs-sorting", css: "cs-tools", preloadChunks: [] },
  "cs/data-structures.html": { js: "cs-data-structures", css: "cs-tools", preloadChunks: [] },
  "cs/graphs.html": { js: "cs-graphs", css: "cs-tools", preloadChunks: [] },
  "cs/big-o.html": { js: "cs-big-o", css: "embedded", preloadChunks: [] },
  "cs/regex.html": { js: "cs-regex", css: "cs-tools", preloadChunks: [] },
  "cs/lab.html": { js: "cs-lab", css: "labs", preloadChunks: [] },
  "social/index.html": { js: "shell", css: "base", preloadChunks: [] },
  "social/forum.html": { js: "social-forum", css: "social", preloadChunks: [] },
  "social/events.html": { js: "social-events", css: "social", preloadChunks: [] },
  "social/journal.html": { js: "social-journal", css: "social-journal", preloadChunks: [] },
  "social/friends.html": { js: "social-friends", css: "social", preloadChunks: [] },
  "social/online.html": { js: "social-online", css: "social-online", preloadChunks: [] },
};

const MPLUS_ACTIVE_SUBSETS = new Set([
  "mplus-400-latin.woff2",
  "mplus-400-latin-ext.woff2",
  "mplus-400-greek.woff2",
  "mplus-700-latin.woff2",
  "mplus-700-latin-ext.woff2",
  "mplus-700-greek.woff2",
]);

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "throw",
  "case",
  "delete",
  "void",
  "typeof",
  "yield",
  "await",
  "in",
  "instanceof",
  "of",
  "new",
  "else",
  "do",
  "export",
  "default",
]);

const CTRL_PAREN_KEYWORDS = new Set(["if", "while", "for", "with"]);

const PUNCTUATORS = [
  ">>>=",
  "===",
  "!==",
  ">>>",
  "<<=",
  ">>=",
  "**=",
  "&&=",
  "||=",
  "??=",
  "...",
  "=>",
  "++",
  "--",
  "**",
  "<<",
  ">>",
  "<=",
  ">=",
  "==",
  "!=",
  "&&",
  "||",
  "??",
  "?.",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "(",
  ")",
  "{",
  "}",
  "[",
  "]",
  ";",
  ",",
  ".",
  ":",
  "?",
  "~",
  "!",
  "+",
  "-",
  "*",
  "/",
  "%",
  "&",
  "|",
  "^",
  "<",
  ">",
  "=",
];

const DROP_NL_AFTER = new Set([
  "{",
  ";",
  ",",
  "(",
  "[",
  ".",
  "?.",
  ":",
  "?",
  "=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "**=",
  "<<=",
  ">>=",
  ">>>=",
  "&=",
  "|=",
  "^=",
  "&&=",
  "||=",
  "??=",
  "&&",
  "||",
  "??",
  "==",
  "!=",
  "===",
  "!==",
  "<",
  ">",
  "<=",
  ">=",
  "<<",
  ">>",
  ">>>",
  "*",
  "/",
  "%",
  "**",
  "&",
  "|",
  "^",
  "=>",
  "...",
  "!",
  "~",
]);

const DROP_NL_BEFORE = new Set([
  "}",
  ")",
  "]",
  ";",
  ",",
  ".",
  "?.",
  ":",
  "?",
  "&&",
  "||",
  "??",
  "===",
  "!==",
  "==",
  "!=",
  "<=",
  ">=",
  "<<",
  ">>",
  ">>>",
  "*",
  "%",
  "**",
  "&",
  "|",
  "^",
  "=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "**=",
  "<<=",
  ">>=",
  ">>>=",
  "&=",
  "|=",
  "^=",
  "&&=",
  "||=",
  "??=",
]);

const CONTINUATION_AFTER_NL = new Set([
  ".",
  "?.",
  "?",
  ":",
  ",",
  ";",
  "&&",
  "||",
  "??",
  "==",
  "!=",
  "===",
  "!==",
  "<",
  ">",
  "<=",
  ">=",
  "+",
  "-",
  "*",
  "/",
  "%",
  "**",
  "&",
  "|",
  "^",
  "<<",
  ">>",
  ">>>",
  "in",
  "instanceof",
  "(",
  "[",
]);

const CONTINUATION_BEFORE_NL = new Set([
  "+",
  "-",
  "*",
  "/",
  "%",
  "**",
  "&&",
  "||",
  "??",
  "?",
  ":",
  "=",
  ",",
  ".",
  "?.",
  "=>",
  "!",
  "~",
  "typeof",
  "void",
  "await",
  "new",
  "in",
  "instanceof",
]);

const ID_START_RE = /[\p{ID_Start}$_]/u;
const ID_CONT_RE = /[\p{ID_Continue}$\u200C\u200D]/u;

function toPosix(relPath) {
  return relPath.split("\\").join("/");
}

function resolveModuleId(fromFile, spec) {
  if (!spec.startsWith("./") && !spec.startsWith("../")) {
    throw new Error(`Unsupported non-relative module specifier "${spec}" in ${fromFile}`);
  }
  return posix.normalize(posix.join(posix.dirname(fromFile), spec));
}

function unquoteJsString(tokenValue) {
  const quote = tokenValue[0];
  if (quote === '"') return JSON.parse(tokenValue);
  // Single-quoted JS string: decode escapes accurately.
  let out = "";
  for (let i = 1; i < tokenValue.length - 1; i++) {
    const ch = tokenValue[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    i++;
    const next = tokenValue[i];
    if (next === "\n") continue;
    if (next === "\r") {
      if (tokenValue[i + 1] === "\n") i++;
      continue;
    }
    switch (next) {
      case "n": out += "\n"; break;
      case "r": out += "\r"; break;
      case "t": out += "\t"; break;
      case "b": out += "\b"; break;
      case "f": out += "\f"; break;
      case "v": out += "\v"; break;
      case "0": out += "\0"; break;
      case "x": {
        out += String.fromCharCode(Number.parseInt(tokenValue.slice(i + 1, i + 3), 16));
        i += 2;
        break;
      }
      case "u": {
        if (tokenValue[i + 1] === "{") {
          const close = tokenValue.indexOf("}", i + 2);
          out += String.fromCodePoint(Number.parseInt(tokenValue.slice(i + 2, close), 16));
          i = close;
        } else {
          out += String.fromCharCode(Number.parseInt(tokenValue.slice(i + 1, i + 5), 16));
          i += 4;
        }
        break;
      }
      default:
        out += next;
    }
  }
  return out;
}

/**
 * Lexer for modern JavaScript ES modules.
 * Preserves exact spans and distinguishes regex literals from division accurately.
 */
export function tokenizeJs(source, fileId = "<input>") {
  const tokens = [];
  const len = source.length;
  let i = 0;

  let prevSig = null;
  let prevPrevSig = null;
  const parenStack = [];
  let lastClosedParenIsCtrl = false;
  const templateStack = [];

  const pushSig = (tok) => {
    tokens.push(tok);
    prevPrevSig = prevSig;
    prevSig = tok;
  };

  const canStartRegex = () => {
    if (!prevSig) return true;
    if (prevSig.type === "punct") {
      if (prevSig.value === ")") return lastClosedParenIsCtrl;
      if (prevSig.value === "]" || prevSig.value === "++" || prevSig.value === "--") return false;
      return true;
    }
    if (prevSig.type === "ident") {
      if (prevPrevSig && (prevPrevSig.value === "." || prevPrevSig.value === "?.")) return false;
      return REGEX_PRECEDING_KEYWORDS.has(prevSig.value);
    }
    if (prevSig.type === "template") {
      return prevSig.sub === "head" || prevSig.sub === "middle";
    }
    return false;
  };

  const scanTemplateChunk = (start, isHead) => {
    let j = start + 1;
    while (j < len) {
      const ch = source[j];
      if (ch === "\\") {
        j += 2;
        continue;
      }
      if (ch === "`") {
        j++;
        const tok = {
          type: "template",
          sub: isHead ? "full" : "tail",
          value: source.slice(start, j),
          start,
          end: j,
        };
        pushSig(tok);
        return j;
      }
      if (ch === "$" && source[j + 1] === "{") {
        j += 2;
        const tok = {
          type: "template",
          sub: isHead ? "head" : "middle",
          value: source.slice(start, j),
          start,
          end: j,
        };
        templateStack.push({ braceDepth: 0 });
        pushSig(tok);
        return j;
      }
      j++;
    }
    throw new Error(`Unterminated template literal in ${fileId} at offset ${start}`);
  };

  // Optional shebang at offset 0
  if (source.startsWith("#!")) {
    let j = 2;
    while (j < len && source[j] !== "\n" && source[j] !== "\r") j++;
    tokens.push({ type: "comment", value: source.slice(0, j), start: 0, end: j, hasNewline: false });
    i = j;
  }

  while (i < len) {
    const ch = source[i];

    // Newlines
    if (ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029") {
      const start = i;
      if (ch === "\r" && source[i + 1] === "\n") i += 2;
      else i += 1;
      tokens.push({ type: "nl", value: source.slice(start, i), start, end: i });
      continue;
    }

    // Horizontal whitespace
    if (ch === " " || ch === "\t" || ch === "\f" || ch === "\v" || ch === "\uFEFF" || ch === "\u00A0") {
      const start = i;
      i++;
      while (i < len) {
        const c = source[i];
        if (c === " " || c === "\t" || c === "\f" || c === "\v" || c === "\uFEFF" || c === "\u00A0") i++;
        else break;
      }
      tokens.push({ type: "ws", value: source.slice(start, i), start, end: i });
      continue;
    }

    // Line comments
    if (ch === "/" && source[i + 1] === "/") {
      const start = i;
      i += 2;
      while (i < len && source[i] !== "\n" && source[i] !== "\r" && source[i] !== "\u2028" && source[i] !== "\u2029") {
        i++;
      }
      tokens.push({ type: "comment", value: source.slice(start, i), start, end: i, hasNewline: false });
      continue;
    }

    // Block comments
    if (ch === "/" && source[i + 1] === "*") {
      const start = i;
      const close = source.indexOf("*/", i + 2);
      if (close === -1) throw new Error(`Unterminated block comment in ${fileId} at offset ${start}`);
      i = close + 2;
      const value = source.slice(start, i);
      tokens.push({
        type: "comment",
        value,
        start,
        end: i,
        hasNewline: /[\r\n\u2028\u2029]/.test(value),
      });
      continue;
    }

    // String literals
    if (ch === "'" || ch === '"') {
      const start = i;
      const quote = ch;
      i++;
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === "\\") {
          i += c === "\\" && source[i + 1] === "\r" && source[i + 2] === "\n" ? 3 : 2;
          continue;
        }
        if (c === quote) {
          i++;
          closed = true;
          break;
        }
        if (c === "\n" || c === "\r") {
          throw new Error(`Unterminated string literal in ${fileId} at offset ${start}`);
        }
        i++;
      }
      if (!closed) throw new Error(`Unterminated string literal in ${fileId} at offset ${start}`);
      pushSig({ type: "string", value: source.slice(start, i), start, end: i });
      continue;
    }

    // Template literals
    if (ch === "`") {
      i = scanTemplateChunk(i, true);
      continue;
    }

    // Closing brace: may resume an active template literal
    if (ch === "}" && templateStack.length > 0) {
      const top = templateStack[templateStack.length - 1];
      if (top.braceDepth === 0) {
        templateStack.pop();
        i = scanTemplateChunk(i, false);
        continue;
      }
      top.braceDepth--;
      pushSig({ type: "punct", value: "}", start: i, end: i + 1 });
      i++;
      continue;
    }

    // Regex literal vs division operator
    if (ch === "/" && canStartRegex()) {
      const start = i;
      i++;
      let inClass = false;
      let closed = false;
      while (i < len) {
        const c = source[i];
        if (c === "\\") {
          i += 2;
          continue;
        }
        if (c === "[") {
          inClass = true;
          i++;
          continue;
        }
        if (c === "]" && inClass) {
          inClass = false;
          i++;
          continue;
        }
        if (c === "/" && !inClass) {
          i++;
          closed = true;
          break;
        }
        if (c === "\n" || c === "\r") {
          throw new Error(`Unterminated regex literal in ${fileId} at offset ${start}`);
        }
        i++;
      }
      if (!closed) throw new Error(`Unterminated regex literal in ${fileId} at offset ${start}`);
      while (i < len && /[a-zA-Z]/.test(source[i])) i++;
      pushSig({ type: "regex", value: source.slice(start, i), start, end: i });
      continue;
    }

    // Numbers
    if (
      (ch >= "0" && ch <= "9") ||
      (ch === "." && i + 1 < len && source[i + 1] >= "0" && source[i + 1] <= "9")
    ) {
      const start = i;
      if (ch === "0" && (source[i + 1] === "x" || source[i + 1] === "X")) {
        i += 2;
        while (i < len && /[0-9a-fA-F_]/.test(source[i])) i++;
        if (source[i] === "n") i++;
      } else if (ch === "0" && (source[i + 1] === "b" || source[i + 1] === "B")) {
        i += 2;
        while (i < len && /[01_]/.test(source[i])) i++;
        if (source[i] === "n") i++;
      } else if (ch === "0" && (source[i + 1] === "o" || source[i + 1] === "O")) {
        i += 2;
        while (i < len && /[0-7_]/.test(source[i])) i++;
        if (source[i] === "n") i++;
      } else {
        while (i < len && /[0-9_]/.test(source[i])) i++;
        if (source[i] === ".") {
          i++;
          while (i < len && /[0-9_]/.test(source[i])) i++;
        }
        if (source[i] === "e" || source[i] === "E") {
          i++;
          if (source[i] === "+" || source[i] === "-") i++;
          while (i < len && /[0-9_]/.test(source[i])) i++;
        }
        if (source[i] === "n") i++;
      }
      pushSig({ type: "number", value: source.slice(start, i), start, end: i });
      continue;
    }

    // Private identifier or regular identifier / keyword
    const cp = source.codePointAt(i);
    const cpStr = String.fromCodePoint(cp);
    if (ch === "#" || ID_START_RE.test(cpStr)) {
      const start = i;
      i += cpStr.length;
      while (i < len) {
        const nextCp = source.codePointAt(i);
        const nextStr = String.fromCodePoint(nextCp);
        if (ID_CONT_RE.test(nextStr)) i += nextStr.length;
        else break;
      }
      pushSig({ type: "ident", value: source.slice(start, i), start, end: i });
      continue;
    }

    // Punctuators (longest match first)
    let matchedPunct = null;
    for (const p of PUNCTUATORS) {
      if (source.startsWith(p, i)) {
        matchedPunct = p;
        break;
      }
    }
    if (matchedPunct) {
      if (matchedPunct === "{" && templateStack.length > 0) {
        templateStack[templateStack.length - 1].braceDepth++;
      } else if (matchedPunct === "(") {
        const isCtrl =
          prevSig?.type === "ident" &&
          CTRL_PAREN_KEYWORDS.has(prevSig.value) &&
          !(prevPrevSig && (prevPrevSig.value === "." || prevPrevSig.value === "?."));
        parenStack.push(isCtrl);
      } else if (matchedPunct === ")") {
        lastClosedParenIsCtrl = parenStack.length > 0 ? parenStack.pop() : false;
      }
      pushSig({ type: "punct", value: matchedPunct, start: i, end: i + matchedPunct.length });
      i += matchedPunct.length;
      continue;
    }

    throw new Error(
      `Unexpected character ${JSON.stringify(ch)} in ${fileId} at offset ${i}: ${JSON.stringify(source.slice(Math.max(0, i - 16), i + 16))}`,
    );
  }

  return tokens;
}

function isWordLike(tok) {
  return tok.type === "ident" || tok.type === "number";
}

function needsSpaceBetween(prev, next) {
  if (!prev || !next) return false;
  if (isWordLike(prev) && isWordLike(next)) return true;
  if (prev.type === "number" && next.type === "punct" && next.value === ".") return true;
  if (prev.type === "regex" && isWordLike(next)) return true;
  if (prev.value.endsWith("+") && next.value.startsWith("+")) return true;
  if (prev.value.endsWith("-") && next.value.startsWith("-")) return true;
  if (prev.value === "/" && (next.value.startsWith("/") || next.value.startsWith("*"))) return true;
  if (prev.value === "<" && (next.value === "!" || next.value.startsWith("--"))) return true;
  return false;
}

function canDropNewline(prev, next) {
  if (!prev || !next) return true;
  if (prev.type === "punct" && DROP_NL_AFTER.has(prev.value)) return true;
  if (next.type === "punct" && DROP_NL_BEFORE.has(next.value)) return true;
  if (prev.type === "template" && (prev.sub === "head" || prev.sub === "middle")) return true;
  if (next.type === "template" && (next.sub === "middle" || next.sub === "tail")) return true;
  return false;
}

/**
 * Safely minify a JS token stream (or source string) with zero ASI corruption.
 */
export function minifyJsTokens(tokens) {
  let out = "";
  let prevSig = null;
  let sawNewline = false;

  for (const tok of tokens) {
    if (tok.type === "ws") continue;
    if (tok.type === "nl") {
      sawNewline = true;
      continue;
    }
    if (tok.type === "comment") {
      if (tok.hasNewline) sawNewline = true;
      continue;
    }
    if (prevSig) {
      if (sawNewline && !canDropNewline(prevSig, tok)) {
        out += "\n";
      } else if (needsSpaceBetween(prevSig, tok)) {
        out += " ";
      }
    }
    out += tok.value;
    prevSig = tok;
    sawNewline = false;
  }

  return out;
}

export function minifyJs(source, fileId = "<input>") {
  return minifyJsTokens(tokenizeJs(source, fileId));
}

function buildSigIndex(tokens) {
  const sig = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "ws" && t.type !== "nl" && t.type !== "comment") {
      sig.push(i);
    }
  }
  return sig;
}

function hasNewlineBetween(tokens, tokIdxA, tokIdxB) {
  for (let k = tokIdxA + 1; k < tokIdxB; k++) {
    if (tokens[k].type === "nl" || (tokens[k].type === "comment" && tokens[k].hasNewline)) {
      return true;
    }
  }
  return false;
}

function skipBalanced(tokens, sig, startPos, openVal, closeVal) {
  let depth = 0;
  let p = startPos;
  while (p < sig.length) {
    const tok = tokens[sig[p]];
    if (tok.type === "punct" && tok.value === openVal) depth++;
    else if (tok.type === "punct" && tok.value === closeVal) {
      depth--;
      if (depth === 0) return p + 1;
    } else if (openVal === "{" && tok.type === "template") {
      if (tok.sub === "head") depth++;
      else if (tok.sub === "tail") depth--;
    }
    p++;
  }
  return p;
}

function parseBindingPattern(tokens, sig, pos, outNames) {
  const tok = tokens[sig[pos]];
  if (!tok) return pos;
  if (tok.type === "ident") {
    outNames.push(tok.value);
    return pos + 1;
  }
  if (tok.type === "punct" && tok.value === "{") {
    let p = pos + 1;
    while (p < sig.length && !(tokens[sig[p]].type === "punct" && tokens[sig[p]].value === "}")) {
      const cur = tokens[sig[p]];
      if (cur.type === "punct" && cur.value === "...") {
        p = parseBindingPattern(tokens, sig, p + 1, outNames);
      } else {
        // Property key: computed [expr], ident, string, or number
        if (cur.type === "punct" && cur.value === "[") {
          p = skipBalanced(tokens, sig, p, "[", "]");
          if (tokens[sig[p]]?.value === ":") {
            p = parseBindingPattern(tokens, sig, p + 1, outNames);
          }
        } else if (tokens[sig[p + 1]]?.type === "punct" && tokens[sig[p + 1]].value === ":") {
          p = parseBindingPattern(tokens, sig, p + 2, outNames);
        } else if (cur.type === "ident") {
          outNames.push(cur.value);
          p++;
        } else {
          p++;
        }
        // Optional default value `= expr`
        if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === "=") {
          p = skipExpressionUntil(tokens, sig, p + 1, new Set([",", "}"]));
        }
      }
      if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === ",") p++;
    }
    return p + 1; // consume '}'
  }
  if (tok.type === "punct" && tok.value === "[") {
    let p = pos + 1;
    while (p < sig.length && !(tokens[sig[p]].type === "punct" && tokens[sig[p]].value === "]")) {
      const cur = tokens[sig[p]];
      if (cur.type === "punct" && cur.value === ",") {
        p++;
        continue;
      }
      if (cur.type === "punct" && cur.value === "...") {
        p = parseBindingPattern(tokens, sig, p + 1, outNames);
      } else {
        p = parseBindingPattern(tokens, sig, p, outNames);
        if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === "=") {
          p = skipExpressionUntil(tokens, sig, p + 1, new Set([",", "]"]));
        }
      }
      if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === ",") p++;
    }
    return p + 1; // consume ']'
  }
  return pos + 1;
}

function skipExpressionUntil(tokens, sig, startPos, stopPuncts, allowAsiStop = false) {
  let brace = 0;
  let paren = 0;
  let bracket = 0;
  let p = startPos;

  while (p < sig.length) {
    const tok = tokens[sig[p]];
    if (brace === 0 && paren === 0 && bracket === 0) {
      if (tok.type === "punct" && stopPuncts.has(tok.value)) return p;
      if (
        allowAsiStop &&
        p > startPos &&
        hasNewlineBetween(tokens, sig[p - 1], sig[p])
      ) {
        const prev = tokens[sig[p - 1]];
        const prevContinues =
          CONTINUATION_BEFORE_NL.has(prev.value) ||
          (prev.type === "template" && (prev.sub === "head" || prev.sub === "middle"));
        const curContinues =
          CONTINUATION_AFTER_NL.has(tok.value) ||
          (tok.type === "template" && (tok.sub === "full" || tok.sub === "head"));
        if (!prevContinues && !curContinues) {
          return p;
        }
      }
    }
    if (tok.type === "punct") {
      if (tok.value === "{") brace++;
      else if (tok.value === "}") {
        if (brace === 0) return p;
        brace--;
      } else if (tok.value === "(") paren++;
      else if (tok.value === ")") {
        if (paren === 0) return p;
        paren--;
      } else if (tok.value === "[") bracket++;
      else if (tok.value === "]") {
        if (bracket === 0) return p;
        bracket--;
      }
    } else if (tok.type === "template") {
      if (tok.sub === "head") brace++;
      else if (tok.sub === "tail") brace = Math.max(0, brace - 1);
    }
    p++;
  }
  return p;
}

function parseNamedSpecifiers(tokens, sig, openBracePos) {
  const specs = [];
  let p = openBracePos + 1;
  while (p < sig.length && !(tokens[sig[p]].type === "punct" && tokens[sig[p]].value === "}")) {
    const first = tokens[sig[p]];
    const imported = first.type === "string" ? unquoteJsString(first.value) : first.value;
    p++;
    let local = imported;
    if (tokens[sig[p]]?.type === "ident" && tokens[sig[p]].value === "as") {
      p++;
      const alias = tokens[sig[p]];
      local = alias.type === "string" ? unquoteJsString(alias.value) : alias.value;
      p++;
    }
    specs.push({ imported, local });
    if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === ",") p++;
  }
  return { specs, endPos: p + 1 }; // past '}'
}

/**
 * Analyze a module's static dependencies, dynamic import targets, and exported names.
 */
function analyzeModule(fileId, source) {
  const tokens = tokenizeJs(source, fileId);
  const sig = buildSigIndex(tokens);
  const staticDeps = new Set();
  const dynamicDeps = new Set();
  const exportNames = new Set();
  const starReExports = new Set();

  let brace = 0;
  let paren = 0;
  let bracket = 0;

  for (let s = 0; s < sig.length; s++) {
    const tok = tokens[sig[s]];
    const prev = s > 0 ? tokens[sig[s - 1]] : null;
    const isProp = prev?.type === "punct" && (prev.value === "." || prev.value === "?.");

    // Dynamic import("...") at any depth
    if (
      !isProp &&
      tok.type === "ident" &&
      tok.value === "import" &&
      tokens[sig[s + 1]]?.type === "punct" &&
      tokens[sig[s + 1]].value === "("
    ) {
      const argTok = tokens[sig[s + 2]];
      const afterArg = tokens[sig[s + 3]];
      if (
        argTok?.type === "string" &&
        afterArg?.type === "punct" &&
        (afterArg.value === ")" || afterArg.value === ",")
      ) {
        const spec = unquoteJsString(argTok.value);
        if (spec.startsWith("./") || spec.startsWith("../")) {
          dynamicDeps.add(resolveModuleId(fileId, spec));
        }
      }
    }

    // Special case: apps/arcade/shell.js ARCADE_GROUPS literal view paths
    if (fileId === "apps/arcade/shell.js" && tok.type === "string") {
      const raw = unquoteJsString(tok.value);
      if (ARCADE_GROUP_REWRITES.has(raw)) {
        dynamicDeps.add(ARCADE_GROUP_REWRITES.get(raw));
      }
    }

    // Top-level static import / export
    if (brace === 0 && paren === 0 && bracket === 0 && !isProp && tok.type === "ident") {
      if (tok.value === "import") {
        const next = tokens[sig[s + 1]];
        if (next && !(next.type === "punct" && (next.value === "(" || next.value === "."))) {
          if (next.type === "string") {
            staticDeps.add(resolveModuleId(fileId, unquoteJsString(next.value)));
          } else {
            let p = s + 1;
            while (p < sig.length) {
              if (tokens[sig[p]].type === "ident" && tokens[sig[p]].value === "from" && tokens[sig[p + 1]]?.type === "string") {
                staticDeps.add(resolveModuleId(fileId, unquoteJsString(tokens[sig[p + 1]].value)));
                s = p + 1;
                break;
              }
              p++;
            }
          }
          continue;
        }
      } else if (tok.value === "export") {
        const next = tokens[sig[s + 1]];
        if (!next) continue;
        if (next.type === "ident" && (next.value === "function" || next.value === "class")) {
          let namePos = s + 2;
          if (tokens[sig[namePos]]?.type === "punct" && tokens[sig[namePos]].value === "*") namePos++;
          if (tokens[sig[namePos]]?.type === "ident") exportNames.add(tokens[sig[namePos]].value);
        } else if (
          next.type === "ident" &&
          next.value === "async" &&
          tokens[sig[s + 2]]?.type === "ident" &&
          tokens[sig[s + 2]].value === "function"
        ) {
          let namePos = s + 3;
          if (tokens[sig[namePos]]?.type === "punct" && tokens[sig[namePos]].value === "*") namePos++;
          if (tokens[sig[namePos]]?.type === "ident") exportNames.add(tokens[sig[namePos]].value);
        } else if (next.type === "ident" && (next.value === "const" || next.value === "let" || next.value === "var")) {
          let p = s + 2;
          while (p < sig.length) {
            const names = [];
            p = parseBindingPattern(tokens, sig, p, names);
            for (const n of names) exportNames.add(n);
            if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === "=") {
              p = skipExpressionUntil(tokens, sig, p + 1, new Set([",", ";"]), true);
            }
            if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === ",") {
              p++;
              continue;
            }
            break;
          }
        } else if (next.type === "punct" && next.value === "{") {
          const { specs, endPos } = parseNamedSpecifiers(tokens, sig, s + 1);
          for (const sp of specs) exportNames.add(sp.local);
          if (tokens[sig[endPos]]?.type === "ident" && tokens[sig[endPos]].value === "from" && tokens[sig[endPos + 1]]?.type === "string") {
            staticDeps.add(resolveModuleId(fileId, unquoteJsString(tokens[sig[endPos + 1]].value)));
            s = endPos + 1;
          } else {
            s = endPos - 1;
          }
          continue;
        } else if (next.type === "punct" && next.value === "*") {
          let p = s + 2;
          let nsAlias = null;
          if (tokens[sig[p]]?.type === "ident" && tokens[sig[p]].value === "as") {
            nsAlias = tokens[sig[p + 1]].value;
            p += 2;
          }
          if (tokens[sig[p]]?.type === "ident" && tokens[sig[p]].value === "from" && tokens[sig[p + 1]]?.type === "string") {
            const dep = resolveModuleId(fileId, unquoteJsString(tokens[sig[p + 1]].value));
            staticDeps.add(dep);
            if (nsAlias) exportNames.add(nsAlias);
            else starReExports.add(dep);
            s = p + 1;
            continue;
          }
        } else if (next.type === "ident" && next.value === "default") {
          exportNames.add("default");
        }
      }
    }

    // Track nesting depth
    if (tok.type === "punct") {
      if (tok.value === "{") brace++;
      else if (tok.value === "}") brace = Math.max(0, brace - 1);
      else if (tok.value === "(") paren++;
      else if (tok.value === ")") paren = Math.max(0, paren - 1);
      else if (tok.value === "[") bracket++;
      else if (tok.value === "]") bracket = Math.max(0, bracket - 1);
    } else if (tok.type === "template") {
      if (tok.sub === "head") brace++;
      else if (tok.sub === "tail") brace = Math.max(0, brace - 1);
    }
  }

  return {
    fileId,
    source,
    tokens,
    sig,
    staticDeps: [...staticDeps],
    dynamicDeps: [...dynamicDeps],
    exportNames: [...exportNames],
    starReExports: [...starReExports],
  };
}

/**
 * Transform an ES module into a minified CommonJS-style factory body for `__cDef(id, (__exp, __cReq) => { ... })`.
 */
function transformModuleBody(analysis, chunkSlugMap) {
  const { fileId, tokens, sig } = analysis;
  // Build edits keyed by raw token index range [startTok, endTok) -> replacement string
  const replacements = [];
  const exportsMap = new Map(); // exportedName -> getterExpr
  const starForwardDeps = [];
  let usesMetaUrl = false;
  let tempCounter = 0;

  let brace = 0;
  let paren = 0;
  let bracket = 0;

  for (let s = 0; s < sig.length; s++) {
    const tok = tokens[sig[s]];
    const prev = s > 0 ? tokens[sig[s - 1]] : null;
    const isProp = prev?.type === "punct" && (prev.value === "." || prev.value === "?.");

    // Rewrite `import.meta.url` -> `__metaUrl`
    if (
      !isProp &&
      tok.type === "ident" &&
      tok.value === "import" &&
      tokens[sig[s + 1]]?.type === "punct" &&
      tokens[sig[s + 1]].value === "." &&
      tokens[sig[s + 2]]?.type === "ident" &&
      tokens[sig[s + 2]].value === "meta" &&
      tokens[sig[s + 3]]?.type === "punct" &&
      tokens[sig[s + 3]].value === "." &&
      tokens[sig[s + 4]]?.type === "ident" &&
      tokens[sig[s + 4]].value === "url"
    ) {
      usesMetaUrl = true;
      replacements.push({ startTok: sig[s], endTok: sig[s + 4] + 1, code: "__metaUrl" });
      s += 4;
      continue;
    }

    // Rewrite dynamic `import("./...")` -> `import("../chunks/<slug>.js")`
    if (
      !isProp &&
      tok.type === "ident" &&
      tok.value === "import" &&
      tokens[sig[s + 1]]?.type === "punct" &&
      tokens[sig[s + 1]].value === "("
    ) {
      const argTok = tokens[sig[s + 2]];
      const afterArg = tokens[sig[s + 3]];
      if (
        argTok?.type === "string" &&
        afterArg?.type === "punct" &&
        (afterArg.value === ")" || afterArg.value === ",")
      ) {
        const spec = unquoteJsString(argTok.value);
        if (spec.startsWith("./") || spec.startsWith("../")) {
          const target = resolveModuleId(fileId, spec);
          const slug = chunkSlugMap.get(target);
          if (!slug) throw new Error(`No chunk slug registered for dynamic import ${target} from ${fileId}`);
          replacements.push({
            startTok: sig[s + 2],
            endTok: sig[s + 2] + 1,
            code: JSON.stringify(`../chunks/${slug}.js`),
          });
        }
      }
    }

    // Rewrite arcade group literal view strings
    if (fileId === "apps/arcade/shell.js" && tok.type === "string") {
      const raw = unquoteJsString(tok.value);
      if (ARCADE_GROUP_REWRITES.has(raw)) {
        const target = ARCADE_GROUP_REWRITES.get(raw);
        const slug = chunkSlugMap.get(target);
        replacements.push({
          startTok: sig[s],
          endTok: sig[s] + 1,
          code: JSON.stringify(`../chunks/${slug}.js`),
        });
      }
    }

    // Top-level static import / export rewriting
    if (brace === 0 && paren === 0 && bracket === 0 && !isProp && tok.type === "ident") {
      if (tok.value === "import") {
        const next = tokens[sig[s + 1]];
        if (next && !(next.type === "punct" && (next.value === "(" || next.value === "."))) {
          const startTok = sig[s];
          let p = s + 1;
          let code = "";

          if (next.type === "string") {
            // import "spec";
            const dep = resolveModuleId(fileId, unquoteJsString(next.value));
            code = `__cReq(${JSON.stringify(dep)});`;
            p = s + 2;
          } else {
            let defaultBinding = null;
            let nsBinding = null;
            let namedSpecs = null;

            if (tokens[sig[p]].type === "ident") {
              defaultBinding = tokens[sig[p]].value;
              p++;
              if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === ",") p++;
            }
            if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === "*") {
              p++; // *
              p++; // as
              nsBinding = tokens[sig[p]].value;
              p++;
            } else if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === "{") {
              const parsed = parseNamedSpecifiers(tokens, sig, p);
              namedSpecs = parsed.specs;
              p = parsed.endPos;
            }
            if (tokens[sig[p]]?.type !== "ident" || tokens[sig[p]].value !== "from") {
              throw new Error(`Expected 'from' in import statement in ${fileId}`);
            }
            p++;
            const dep = resolveModuleId(fileId, unquoteJsString(tokens[sig[p]].value));
            p++;

            const reqCall = `__cReq(${JSON.stringify(dep)})`;
            if (nsBinding && !defaultBinding) {
              code = `const ${nsBinding}=${reqCall};`;
            } else if (namedSpecs && !defaultBinding) {
              if (namedSpecs.length === 0) {
                code = `${reqCall};`;
              } else {
                const destruct = namedSpecs
                  .map((sp) => (sp.imported === sp.local ? sp.imported : `${sp.imported}:${sp.local}`))
                  .join(",");
                code = `const {${destruct}}=${reqCall};`;
              }
            } else if (defaultBinding && !nsBinding && !namedSpecs) {
              code = `const ${defaultBinding}=${reqCall}.default;`;
            } else if (defaultBinding && nsBinding) {
              code = `const ${nsBinding}=${reqCall},${defaultBinding}=${nsBinding}.default;`;
            } else if (defaultBinding && namedSpecs) {
              const tmp = `__cImp${tempCounter++}`;
              const destruct = namedSpecs
                .map((sp) => (sp.imported === sp.local ? sp.imported : `${sp.imported}:${sp.local}`))
                .join(",");
              code = `const ${tmp}=${reqCall},${defaultBinding}=${tmp}.default${namedSpecs.length ? `,{${destruct}}=${tmp}` : ""};`;
            }
          }

          if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === ";") p++;
          const endTok = p < sig.length ? sig[p] : tokens.length;
          // Stop right after the last consumed token (not eating trailing whitespace/comments unnecessarily)
          const lastConsumed = sig[p - 1] + 1;
          replacements.push({ startTok, endTok: Math.min(endTok, lastConsumed), code });
          s = p - 1;
          continue;
        }
      } else if (tok.value === "export") {
        const next = tokens[sig[s + 1]];
        if (!next) continue;

        if (next.type === "ident" && (next.value === "function" || next.value === "class")) {
          let namePos = s + 2;
          if (tokens[sig[namePos]]?.type === "punct" && tokens[sig[namePos]].value === "*") namePos++;
          const name = tokens[sig[namePos]].value;
          exportsMap.set(name, name);
          replacements.push({ startTok: sig[s], endTok: sig[s] + 1, code: "" });
          continue;
        }

        if (
          next.type === "ident" &&
          next.value === "async" &&
          tokens[sig[s + 2]]?.type === "ident" &&
          tokens[sig[s + 2]].value === "function"
        ) {
          let namePos = s + 3;
          if (tokens[sig[namePos]]?.type === "punct" && tokens[sig[namePos]].value === "*") namePos++;
          const name = tokens[sig[namePos]].value;
          exportsMap.set(name, name);
          replacements.push({ startTok: sig[s], endTok: sig[s] + 1, code: "" });
          continue;
        }

        if (next.type === "ident" && (next.value === "const" || next.value === "let" || next.value === "var")) {
          let p = s + 2;
          while (p < sig.length) {
            const names = [];
            p = parseBindingPattern(tokens, sig, p, names);
            for (const n of names) exportsMap.set(n, n);
            if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === "=") {
              p = skipExpressionUntil(tokens, sig, p + 1, new Set([",", ";"]), true);
            }
            if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === ",") {
              p++;
              continue;
            }
            break;
          }
          replacements.push({ startTok: sig[s], endTok: sig[s] + 1, code: "" });
          continue;
        }

        if (next.type === "punct" && next.value === "{") {
          const startTok = sig[s];
          const { specs, endPos } = parseNamedSpecifiers(tokens, sig, s + 1);
          let p = endPos;
          let code = "";
          if (tokens[sig[p]]?.type === "ident" && tokens[sig[p]].value === "from") {
            p++;
            const dep = resolveModuleId(fileId, unquoteJsString(tokens[sig[p]].value));
            p++;
            const tmp = `__cRe${tempCounter++}`;
            code = `const ${tmp}=__cReq(${JSON.stringify(dep)});`;
            for (const sp of specs) {
              exportsMap.set(sp.local, `${tmp}.${sp.imported}`);
            }
          } else {
            for (const sp of specs) {
              exportsMap.set(sp.local, sp.imported);
            }
          }
          if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === ";") p++;
          const lastConsumed = sig[p - 1] + 1;
          replacements.push({ startTok, endTok: lastConsumed, code });
          s = p - 1;
          continue;
        }

        if (next.type === "punct" && next.value === "*") {
          const startTok = sig[s];
          let p = s + 2;
          let nsAlias = null;
          if (tokens[sig[p]]?.type === "ident" && tokens[sig[p]].value === "as") {
            nsAlias = tokens[sig[p + 1]].value;
            p += 2;
          }
          p++; // from
          const dep = resolveModuleId(fileId, unquoteJsString(tokens[sig[p]].value));
          p++;
          let code = "";
          if (nsAlias) {
            const tmp = `__cRe${tempCounter++}`;
            code = `const ${tmp}=__cReq(${JSON.stringify(dep)});`;
            exportsMap.set(nsAlias, tmp);
          } else {
            const tmp = `__cRe${tempCounter++}`;
            code = `const ${tmp}=__cReq(${JSON.stringify(dep)});`;
            starForwardDeps.push(tmp);
          }
          if (tokens[sig[p]]?.type === "punct" && tokens[sig[p]].value === ";") p++;
          replacements.push({ startTok, endTok: sig[p - 1] + 1, code });
          s = p - 1;
          continue;
        }

        if (next.type === "ident" && next.value === "default") {
          const tmp = `__cDefault${tempCounter++}`;
          exportsMap.set("default", tmp);
          replacements.push({ startTok: sig[s], endTok: sig[s + 1] + 1, code: `const ${tmp}=` });
          s++;
          continue;
        }
      }
    }

    // Track nesting depth
    if (tok.type === "punct") {
      if (tok.value === "{") brace++;
      else if (tok.value === "}") brace = Math.max(0, brace - 1);
      else if (tok.value === "(") paren++;
      else if (tok.value === ")") paren = Math.max(0, paren - 1);
      else if (tok.value === "[") bracket++;
      else if (tok.value === "]") bracket = Math.max(0, bracket - 1);
    } else if (tok.type === "template") {
      if (tok.sub === "head") brace++;
      else if (tok.sub === "tail") brace = Math.max(0, brace - 1);
    }
  }

  // Reconstruct transformed source tokens -> re-tokenize & minify cleanly
  replacements.sort((a, b) => a.startTok - b.startTok);
  const parts = [];
  let cursor = 0;
  for (const rep of replacements) {
    if (rep.startTok < cursor) {
      throw new Error(`Overlapping transform edit in ${fileId}`);
    }
    for (let k = cursor; k < rep.startTok; k++) parts.push(tokens[k].value);
    if (rep.code) parts.push(rep.code);
    cursor = rep.endTok;
  }
  for (let k = cursor; k < tokens.length; k++) parts.push(tokens[k].value);

  const prefix = usesMetaUrl
    ? `const __metaUrl=new URL(${JSON.stringify(`../../${fileId}`)},import.meta.url).href;\n`
    : "";

  const suffixParts = [];
  for (const tmp of starForwardDeps) {
    suffixParts.push(`Object.assign(__exp,${tmp});`);
  }
  if (exportsMap.size > 0) {
    const props = [...exportsMap.entries()]
      .map(([exported, expr]) => `${JSON.stringify(exported)}:{enumerable:true,get:()=>${expr}}`)
      .join(",");
    suffixParts.push(`Object.defineProperties(__exp,{${props}});`);
  }
  const suffix = suffixParts.length ? `\n${suffixParts.join("")}` : "";

  const transformedSource = `${prefix}${parts.join("")}${suffix}`;
  return minifyJs(transformedSource, fileId);
}

const RUNTIME_HEADER =
  'const __cReg=(globalThis.__christopiaModules??=Object.create(null));' +
  'const __cDef=(id,fn)=>{if(!__cReg[id])__cReg[id]={fn,exp:null};};' +
  'const __cReq=(id)=>{const m=__cReg[id];if(!m)throw new Error("Missing bundled module: "+id);if(!m.exp){m.exp=Object.create(null);m.fn(m.exp,__cReq);}return m.exp;};';

function wrapModuleDef(fileId, body) {
  return `__cDef(${JSON.stringify(fileId)},(__exp,__cReq)=>{${body}});`;
}

// ---------- CSS Transforms & Safe Minifier ----------

function transformMplusCss(css) {
  const kept = [];
  const blockRe = /@font-face\s*\{[^}]*\}/gi;
  for (const match of css.matchAll(blockRe)) {
    const block = match[0];
    const weightMatch = block.match(/font-weight\s*:\s*(\d+)/i);
    const weight = weightMatch ? weightMatch[1] : "";
    if (weight !== "400" && weight !== "700") continue;
    const urlMatch = block.match(/url\(\s*["']?([^"')]+)["']?\s*\)/i);
    const file = urlMatch ? posix.basename(urlMatch[1]) : "";
    if (!MPLUS_ACTIVE_SUBSETS.has(file)) continue;
    kept.push(block);
  }
  if (kept.length !== 6) {
    throw new Error(`Expected 6 filtered M PLUS Rounded 1c @font-face blocks, got ${kept.length}`);
  }
  return kept.join("\n");
}

function transform98Css(css) {
  return css.replace(/@font-face\s*\{([^}]*)\}/gi, (_, inner) => {
    let body = inner.replace(/src\s*:\s*url\(\s*["']?ms_sans_serif(?:_bold)?\.woff["']?\s*\)\s*format\(\s*["']woff["']\s*\)\s*;?/gi, "");
    if (!/font-display\s*:/i.test(body)) {
      body = `font-display:swap;${body}`;
    }
    return `@font-face{${body}}`;
  });
}

function transformKatexCss(css) {
  return css.replace(/@font-face\s*\{([^}]*)\}/gi, (_, inner) => {
    let body = inner.replace(/src\s*:[^;}]+/gi, (srcDecl) => {
      const woff2Match = srcDecl.match(/url\(\s*["']?[^"')]+\.woff2["']?\s*\)\s*format\(\s*["']woff2["']\s*\)/i);
      return woff2Match ? `src:${woff2Match[0]}` : srcDecl;
    });
    if (!/font-display\s*:/i.test(body)) {
      body = `font-display:swap;${body}`;
    }
    return `@font-face{${body}}`;
  });
}

function rewriteCssUrls(css, sourceRelPath, siteRoot) {
  const sourceDir = posix.dirname(sourceRelPath);
  const targetDir = `${BUNDLES_DIR}/styles`;

  // Scan outside comments and strings safely, rewriting url(...)
  let out = "";
  let i = 0;
  const len = css.length;

  while (i < len) {
    const ch = css[i];
    // Preserve comments as-is (minifier strips them later)
    if (ch === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      const end = close === -1 ? len : close + 2;
      out += css.slice(i, end);
      i = end;
      continue;
    }
    // Preserve quoted strings outside url(...)
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i++;
      while (i < len) {
        if (css[i] === "\\") {
          i += 2;
          continue;
        }
        if (css[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      out += css.slice(start, i);
      continue;
    }
    // Detect url(...)
    if (
      (ch === "u" || ch === "U") &&
      css.slice(i, i + 4).toLowerCase() === "url(" &&
      (i === 0 || !/[A-Za-z0-9_-]/.test(css[i - 1]))
    ) {
      let j = i + 4;
      while (j < len && /\s/.test(css[j])) j++;
      let quote = "";
      let rawUrl = "";
      if (css[j] === '"' || css[j] === "'") {
        quote = css[j++];
        const urlStart = j;
        while (j < len) {
          if (css[j] === "\\") {
            j += 2;
            continue;
          }
          if (css[j] === quote) break;
          j++;
        }
        rawUrl = css.slice(urlStart, j);
        if (css[j] === quote) j++;
        while (j < len && /\s/.test(css[j])) j++;
        if (css[j] === ")") j++;
      } else {
        const urlStart = j;
        while (j < len && css[j] !== ")") j++;
        rawUrl = css.slice(urlStart, j).trim();
        if (css[j] === ")") j++;
      }

      if (/^(?:data:|https?:|\/\/|#|\/)/i.test(rawUrl) || !rawUrl) {
        out += css.slice(i, j);
      } else {
        const [pathPart, suffix = ""] = rawUrl.split(/(?=[?#])/);
        const resolved = posix.normalize(posix.join(sourceDir, pathPart));
        const abs = resolve(siteRoot, resolved);
        if (!existsSync(abs) || !statSync(abs).isFile()) {
          throw new Error(`CSS url(${rawUrl}) in ${sourceRelPath} resolves to missing file ${resolved}`);
        }
        const relFromBundle = posix.relative(targetDir, resolved) + suffix;
        const wrapped = quote ? `${quote}${relFromBundle}${quote}` : relFromBundle;
        out += `url(${wrapped})`;
      }
      i = j;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

/**
 * Safe CSS minifier: preserves strings, url(...) data URIs, calc()/min()/max()/clamp() spacing,
 * and @media logical operator spacing.
 */
export function minifyCss(css) {
  // Pass 1: tokenize into strings/urls vs code chunks (stripping comments).
  const chunks = [];
  let i = 0;
  const len = css.length;
  let buf = "";

  const flushCode = () => {
    if (buf) {
      chunks.push({ kind: "code", value: buf });
      buf = "";
    }
  };

  while (i < len) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      i = close === -1 ? len : close + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      flushCode();
      const quote = ch;
      const start = i++;
      while (i < len) {
        if (css[i] === "\\") {
          i += 2;
          continue;
        }
        if (css[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      chunks.push({ kind: "literal", value: css.slice(start, i) });
      continue;
    }
    if (
      (ch === "u" || ch === "U") &&
      css.slice(i, i + 4).toLowerCase() === "url(" &&
      (i === 0 || !/[A-Za-z0-9_-]/.test(css[i - 1]))
    ) {
      flushCode();
      const start = i;
      i += 4;
      while (i < len && /\s/.test(css[i])) i++;
      if (css[i] === '"' || css[i] === "'") {
        const quote = css[i++];
        while (i < len) {
          if (css[i] === "\\") {
            i += 2;
            continue;
          }
          if (css[i] === quote) {
            i++;
            break;
          }
          i++;
        }
        while (i < len && /\s/.test(css[i])) i++;
        if (css[i] === ")") i++;
      } else {
        while (i < len && css[i] !== ")") i++;
        if (css[i] === ")") i++;
      }
      chunks.push({ kind: "literal", value: css.slice(start, i) });
      continue;
    }
    buf += ch;
    i++;
  }
  flushCode();

  // Pass 2: minify code chunks using placeholders for literals so rules work cleanly across chunk boundaries.
  const literals = [];
  const sentinel = (idx) => `\uE000${idx}\uE001`;
  let seqMerged = "";
  for (const chunk of chunks) {
    if (chunk.kind === "literal") {
      const idx = literals.length;
      literals.push(chunk.value);
      seqMerged += sentinel(idx);
    } else {
      seqMerged += chunk.value;
    }
  }

  let out = "";
  let inDecl = false;
  let blockStack = []; // "rule" | "at-nested"
  let parenDepth = 0;
  let mathFuncDepths = [];
  let inAtPrelude = false;
  let currentAtName = "";

  const collapsed = seqMerged.replace(/\s+/g, " ").trim();
  const cLen = collapsed.length;

  for (let k = 0; k < cLen; k++) {
    const c = collapsed[k];

    if (c === "\uE000") {
      const end = collapsed.indexOf("\uE001", k + 1);
      const idx = Number(collapsed.slice(k + 1, end));
      out += literals[idx];
      k = end;
      continue;
    }

    if (c === "@" && !inDecl) {
      inAtPrelude = true;
      const m = collapsed.slice(k).match(/^@([a-zA-Z-]+)/);
      currentAtName = m ? m[1].toLowerCase() : "";
      out += c;
      continue;
    }

    if (c === "{") {
      if (out.endsWith(" ")) out = out.slice(0, -1);
      out += "{";
      const isNestedAt =
        inAtPrelude &&
        (currentAtName === "media" ||
          currentAtName === "supports" ||
          currentAtName === "keyframes" ||
          currentAtName === "-webkit-keyframes" ||
          currentAtName === "layer" ||
          currentAtName === "container");
      blockStack.push(isNestedAt ? "at-nested" : "rule");
      inDecl = !isNestedAt;
      inAtPrelude = false;
      currentAtName = "";
      if (collapsed[k + 1] === " ") k++;
      continue;
    }

    if (c === "}") {
      if (out.endsWith(" ")) out = out.slice(0, -1);
      if (out.endsWith(";")) out = out.slice(0, -1);
      out += "}";
      blockStack.pop();
      inDecl = blockStack.length > 0 && blockStack[blockStack.length - 1] === "rule";
      inAtPrelude = false;
      if (collapsed[k + 1] === " ") k++;
      continue;
    }

    if (c === "(") {
      parenDepth++;
      if (/(?:calc|min|max|clamp)$/i.test(out)) {
        mathFuncDepths.push(parenDepth);
      }
      out += "(";
      if (collapsed[k + 1] === " ") k++;
      continue;
    }

    if (c === ")") {
      if (out.endsWith(" ")) out = out.slice(0, -1);
      if (mathFuncDepths.length > 0 && mathFuncDepths[mathFuncDepths.length - 1] === parenDepth) {
        mathFuncDepths.pop();
      }
      parenDepth = Math.max(0, parenDepth - 1);
      out += ")";
      continue;
    }

    if (c === ";") {
      if (out.endsWith(" ")) out = out.slice(0, -1);
      out += ";";
      inAtPrelude = false;
      if (collapsed[k + 1] === " ") k++;
      continue;
    }

    if (c === ",") {
      if (out.endsWith(" ")) out = out.slice(0, -1);
      out += ",";
      if (collapsed[k + 1] === " ") k++;
      continue;
    }

    if (c === ":" && (inDecl || inAtPrelude)) {
      if (out.endsWith(" ")) out = out.slice(0, -1);
      out += ":";
      if (collapsed[k + 1] === " ") k++;
      continue;
    }

    if (!inDecl && !inAtPrelude && (c === ">" || c === "~" || c === "+")) {
      if (out.endsWith(" ")) out = out.slice(0, -1);
      out += c;
      if (collapsed[k + 1] === " ") k++;
      continue;
    }

    if (c === " ") {
      const next = collapsed[k + 1];
      if (!next || next === "{" || next === "}" || next === ";" || next === "," || next === ")") {
        continue;
      }
      out += " ";
      continue;
    }

    out += c;
  }

  return out;
}

// ---------- Graph Collection & Bundle Construction ----------

function collectUnusedVendorFiles(siteRoot) {
  const unused = new Set([
    "vendor/98.css/ms_sans_serif.woff",
    "vendor/98.css/ms_sans_serif_bold.woff",
  ]);
  const mplusDir = resolve(siteRoot, "vendor/fonts/m-plus-rounded-1c");
  if (existsSync(mplusDir)) {
    for (const name of readdirSync(mplusDir).sort()) {
      if (!name.endsWith(".woff2")) continue;
      if (!MPLUS_ACTIVE_SUBSETS.has(name)) {
        unused.add(`vendor/fonts/m-plus-rounded-1c/${name}`);
      }
    }
  }
  return unused;
}

function buildGraph(siteRoot) {
  const cache = new Map();
  const load = (fileId) => {
    if (cache.has(fileId)) return cache.get(fileId);
    const abs = resolve(siteRoot, fileId);
    const source = readFileSync(abs, "utf8");
    const analysis = analyzeModule(fileId, source);
    cache.set(fileId, analysis);
    return analysis;
  };

  const traceStatic = (entryId, visited, order) => {
    if (visited.has(entryId)) return;
    visited.add(entryId);
    const mod = load(entryId);
    for (const dep of mod.staticDeps) {
      traceStatic(dep, visited, order);
    }
    order.push(entryId);
  };

  // Trace all page bundles and discover all dynamic chunk roots transitively
  const pageGraphs = {};
  const dynamicRoots = new Set();

  for (const [slug, cfg] of Object.entries(JS_PAGE_BUNDLES)) {
    const visited = new Set();
    const order = [];
    for (const entry of cfg.entries) {
      traceStatic(entry, visited, order);
    }
    for (const modId of order) {
      for (const dyn of load(modId).dynamicDeps) dynamicRoots.add(dyn);
    }
    pageGraphs[slug] = { ...cfg, modules: order };
  }

  const chunkQueue = [...dynamicRoots].sort();
  const chunkGraphs = {};
  const seenChunks = new Set();

  while (chunkQueue.length > 0) {
    const entryId = chunkQueue.shift();
    if (seenChunks.has(entryId)) continue;
    seenChunks.add(entryId);

    const slug = CHUNK_SLUGS.get(entryId);
    if (!slug) {
      throw new Error(`Dynamic import target ${entryId} is missing an entry in CHUNK_SLUGS`);
    }

    const visited = new Set();
    const order = [];
    traceStatic(entryId, visited, order);
    for (const modId of order) {
      for (const dyn of load(modId).dynamicDeps) {
        if (!seenChunks.has(dyn)) chunkQueue.push(dyn);
      }
    }
    chunkQueue.sort();

    // Collect full export names (including `export * from`) for chunk entry
    const resolveAllExports = (id, seen = new Set()) => {
      if (seen.has(id)) return [];
      seen.add(id);
      const m = load(id);
      const names = new Set(m.exportNames);
      for (const dep of m.starReExports) {
        for (const n of resolveAllExports(dep, seen)) {
          if (n !== "default") names.add(n);
        }
      }
      return [...names].sort();
    };

    chunkGraphs[slug] = {
      slug,
      entry: entryId,
      modules: order.filter((m) => m === entryId || !SHELL_CORE_MODULES.has(m)),
      allStaticModules: order,
      exports: resolveAllExports(entryId),
    };
  }

  // Trace worker roots (static + dynamic) so worker runtime modules are NEVER excluded from offline precaching
  const workerRuntimeSources = new Set();
  const workerQueue = [...WORKER_ROOTS];
  while (workerQueue.length > 0) {
    const modId = workerQueue.shift();
    if (workerRuntimeSources.has(modId)) continue;
    const abs = resolve(siteRoot, modId);
    if (!existsSync(abs)) continue;
    workerRuntimeSources.add(modId);
    const mod = load(modId);
    for (const dep of [...mod.staticDeps, ...mod.dynamicDeps]) {
      if (!workerRuntimeSources.has(dep)) workerQueue.push(dep);
    }
  }

  return { cache, load, pageGraphs, chunkGraphs, workerRuntimeSources };
}

/**
 * Return exact bundle coverage metadata for scripts/generate-offline-manifest.mjs and tests.
 */
export function getBundleCoverage(siteRoot = SITE_ROOT) {
  const { pageGraphs, chunkGraphs, workerRuntimeSources } = buildGraph(siteRoot);

  const bundledSources = new Set(["core/shell/embedded.js"]);
  for (const page of Object.values(pageGraphs)) {
    for (const modId of page.modules) {
      if (!workerRuntimeSources.has(modId)) bundledSources.add(modId);
    }
  }
  for (const chunk of Object.values(chunkGraphs)) {
    for (const modId of chunk.allStaticModules) {
      if (!workerRuntimeSources.has(modId)) bundledSources.add(modId);
    }
  }
  for (const files of Object.values(STYLE_BUNDLES)) {
    for (const cssFile of files) {
      if (!RUNTIME_LAZY_CSS.has(cssFile)) bundledSources.add(cssFile);
    }
  }

  const bundleFiles = [
    ...Object.keys(JS_PAGE_BUNDLES).map((slug) => `${BUNDLES_DIR}/pages/${slug}.js`),
    ...Object.keys(chunkGraphs).map((slug) => `${BUNDLES_DIR}/chunks/${slug}.js`),
    ...Object.keys(STYLE_BUNDLES).map((slug) => `${BUNDLES_DIR}/styles/${slug}.css`),
  ].sort();

  const pages = {};
  for (const [htmlPath, meta] of Object.entries(PAGE_MANIFEST)) {
    const jsInfo = pageGraphs[meta.js];
    pages[htmlPath] = {
      jsBundle: `${BUNDLES_DIR}/pages/${meta.js}.js`,
      cssBundle: `${BUNDLES_DIR}/styles/${meta.css}.css`,
      embedded: jsInfo.embedded,
      preloadChunks: meta.preloadChunks.map((slug) => `${BUNDLES_DIR}/chunks/${slug}.js`),
      entries: [...jsInfo.entries],
      staticSources: [...jsInfo.modules],
      styleSources: [...STYLE_BUNDLES[meta.css]],
    };
  }

  const chunks = {};
  for (const slug of Object.keys(chunkGraphs).sort()) {
    const c = chunkGraphs[slug];
    chunks[slug] = {
      file: `${BUNDLES_DIR}/chunks/${slug}.js`,
      entry: c.entry,
      sources: [...c.allStaticModules],
    };
  }

  return {
    bundledSources,
    bundleFiles,
    unusedVendorFiles: collectUnusedVendorFiles(siteRoot),
    workerRuntimeSources,
    pages,
    chunks,
    styles: Object.fromEntries(
      Object.entries(STYLE_BUNDLES).map(([slug, files]) => [
        slug,
        { file: `${BUNDLES_DIR}/styles/${slug}.css`, sources: [...files] },
      ]),
    ),
  };
}

function validateJsSyntax(relPath, code) {
  const res = spawnSync(process.execPath, ["--input-type=module", "--check"], {
    input: code,
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`JS syntax check failed for ${relPath}:\n${res.stderr || res.stdout}`);
  }
}

function validateCssSyntax(relPath, css) {
  let depth = 0;
  let inQuote = null;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (inQuote) {
      if (c === "\\") i++;
      else if (c === inQuote) inQuote = null;
      continue;
    }
    if (c === '"' || c === "'") inQuote = c;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth < 0) throw new Error(`Unbalanced '}' in CSS bundle ${relPath}`);
    }
  }
  if (depth !== 0) throw new Error(`Unclosed '{' (depth ${depth}) in CSS bundle ${relPath}`);
}

function collectExistingBundleFiles(siteRoot) {
  const root = resolve(siteRoot, BUNDLES_DIR);
  const existing = [];
  if (!existsSync(root)) return existing;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const abs = resolve(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) existing.push(toPosix(relative(siteRoot, abs)));
    }
  };
  walk(root);
  return existing.sort();
}

/**
 * Build (or check) all production JS and CSS bundles deterministically.
 */
export function buildBundles({ checkOnly = false, siteRoot = SITE_ROOT } = {}) {
  const { load, pageGraphs, chunkGraphs } = buildGraph(siteRoot);
  const transformedCache = new Map();
  const getTransformed = (modId) => {
    if (!transformedCache.has(modId)) {
      transformedCache.set(modId, transformModuleBody(load(modId), CHUNK_SLUGS));
    }
    return transformedCache.get(modId);
  };

  const embeddedSource = readFileSync(resolve(siteRoot, "core/shell/embedded.js"), "utf8");
  const embeddedMinified = `(()=>{${minifyJs(embeddedSource, "core/shell/embedded.js")}})();`;

  const outputs = new Map(); // relPath -> string
  const stats = {
    pages: { count: 0, rawBytes: 0, minBytes: 0 },
    chunks: { count: 0, rawBytes: 0, minBytes: 0 },
    styles: { count: 0, rawBytes: 0, minBytes: 0 },
  };

  // 1. Page JS bundles
  for (const slug of Object.keys(JS_PAGE_BUNDLES).sort()) {
    const page = pageGraphs[slug];
    let rawBytes = page.embedded ? Buffer.byteLength(embeddedSource, "utf8") : 0;
    const parts = [];
    if (page.embedded) parts.push(embeddedMinified);
    parts.push(RUNTIME_HEADER);
    for (const modId of page.modules) {
      rawBytes += Buffer.byteLength(load(modId).source, "utf8");
      parts.push(wrapModuleDef(modId, getTransformed(modId)));
    }
    for (const entry of page.entries) {
      parts.push(`__cReq(${JSON.stringify(entry)});`);
    }
    const code = `${parts.join("\n")}\n`;
    const relPath = `${BUNDLES_DIR}/pages/${slug}.js`;
    validateJsSyntax(relPath, code);
    outputs.set(relPath, code);
    stats.pages.count++;
    stats.pages.rawBytes += rawBytes;
    stats.pages.minBytes += Buffer.byteLength(code, "utf8");
  }

  // 2. Dynamic chunk JS bundles
  for (const slug of Object.keys(chunkGraphs).sort()) {
    const chunk = chunkGraphs[slug];
    let rawBytes = 0;
    const parts = [RUNTIME_HEADER];
    for (const modId of chunk.modules) {
      rawBytes += Buffer.byteLength(load(modId).source, "utf8");
      parts.push(wrapModuleDef(modId, getTransformed(modId)));
    }
    if (chunk.exports.length > 0) {
      parts.push(`const __cEntry=__cReq(${JSON.stringify(chunk.entry)});`);
      const named = chunk.exports.filter((n) => n !== "default");
      if (named.length > 0) {
        parts.push(`export const ${named.map((n) => `${n}=__cEntry.${n}`).join(",")};`);
      }
      if (chunk.exports.includes("default")) {
        parts.push("export default __cEntry.default;");
      }
    } else {
      parts.push(`__cReq(${JSON.stringify(chunk.entry)});`);
    }
    const code = `${parts.join("\n")}\n`;
    const relPath = `${BUNDLES_DIR}/chunks/${slug}.js`;
    validateJsSyntax(relPath, code);
    outputs.set(relPath, code);
    stats.chunks.count++;
    stats.chunks.rawBytes += rawBytes;
    stats.chunks.minBytes += Buffer.byteLength(code, "utf8");
  }

  // 3. Style CSS bundles
  const processedCssCache = new Map();
  const getProcessedCss = (cssFile) => {
    if (processedCssCache.has(cssFile)) return processedCssCache.get(cssFile);
    const raw = readFileSync(resolve(siteRoot, cssFile), "utf8");
    let transformed = raw;
    if (cssFile === "vendor/fonts/m-plus-rounded-1c/m-plus-rounded-1c.css") {
      transformed = transformMplusCss(transformed);
    } else if (cssFile === "vendor/98.css/98.css") {
      transformed = transform98Css(transformed);
    } else if (cssFile === "vendor/katex/katex.min.css") {
      transformed = transformKatexCss(transformed);
    }
    transformed = rewriteCssUrls(transformed, cssFile, siteRoot);
    const minified = minifyCss(transformed);
    const entry = { rawBytes: Buffer.byteLength(raw, "utf8"), minified };
    processedCssCache.set(cssFile, entry);
    return entry;
  };

  for (const slug of Object.keys(STYLE_BUNDLES).sort()) {
    const cssFiles = STYLE_BUNDLES[slug];
    let rawBytes = 0;
    const parts = [];
    for (const cssFile of cssFiles) {
      const processed = getProcessedCss(cssFile);
      rawBytes += processed.rawBytes;
      parts.push(processed.minified);
    }
    const css = `${parts.join("")}\n`;
    const relPath = `${BUNDLES_DIR}/styles/${slug}.css`;
    validateCssSyntax(relPath, css);
    outputs.set(relPath, css);
    stats.styles.count++;
    stats.styles.rawBytes += rawBytes;
    stats.styles.minBytes += Buffer.byteLength(css, "utf8");
  }

  // Compare or write
  const existingFiles = new Set(collectExistingBundleFiles(siteRoot));
  const missing = [];
  const stale = [];
  const extraneous = [];

  for (const [relPath, expected] of outputs) {
    const abs = resolve(siteRoot, relPath);
    if (!existsSync(abs)) {
      missing.push(relPath);
    } else {
      const actual = readFileSync(abs, "utf8");
      if (actual !== expected) stale.push(relPath);
    }
  }
  for (const relPath of existingFiles) {
    if (!outputs.has(relPath)) extraneous.push(relPath);
  }

  const changed = missing.length > 0 || stale.length > 0 || extraneous.length > 0;

  if (!checkOnly) {
    for (const relPath of extraneous) {
      rmSync(resolve(siteRoot, relPath), { force: true });
    }
    for (const [relPath, content] of outputs) {
      if (missing.includes(relPath) || stale.includes(relPath)) {
        const abs = resolve(siteRoot, relPath);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content, "utf8");
      }
    }
  }

  return {
    ok: !changed,
    changed,
    missing,
    stale,
    extraneous,
    fileCount: outputs.size,
    stats,
  };
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const checkOnly = process.argv.includes("--check");
  const result = buildBundles({ checkOnly });
  const { pages, chunks, styles } = result.stats;
  const totalRaw = pages.rawBytes + chunks.rawBytes + styles.rawBytes;
  const totalMin = pages.minBytes + chunks.minBytes + styles.minBytes;
  const pct = totalRaw > 0 ? (((totalRaw - totalMin) / totalRaw) * 100).toFixed(1) : "0.0";

  if (checkOnly && !result.ok) {
    if (result.missing.length) console.error("Missing bundles:", result.missing.join(", "));
    if (result.stale.length) console.error("Stale bundles:", result.stale.join(", "));
    if (result.extraneous.length) console.error("Extraneous bundles:", result.extraneous.join(", "));
    console.error("Bundles are out of date. Run: node scripts/build-bundles.mjs");
    process.exitCode = 1;
  } else {
    const verb = checkOnly ? "Verified" : result.changed ? "Built" : "Up-to-date";
    console.log(
      `${verb} ${result.fileCount} bundles ` +
        `(pages: ${pages.count} [${formatKb(pages.rawBytes)} -> ${formatKb(pages.minBytes)}], ` +
        `chunks: ${chunks.count} [${formatKb(chunks.rawBytes)} -> ${formatKb(chunks.minBytes)}], ` +
        `styles: ${styles.count} [${formatKb(styles.rawBytes)} -> ${formatKb(styles.minBytes)}], ` +
        `total: ${formatKb(totalRaw)} -> ${formatKb(totalMin)}, -${pct}%)`,
    );
  }
}
