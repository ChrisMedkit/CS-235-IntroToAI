import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileFastExpression, UnsupportedExpressionError } from "../shared/utilities/expr2d.js";
import { loadScriptOnce, loadStylesheetOnce } from "../core/networking/vendor-loader.js";
import { syncDrive } from "../core/networking/drive-sync.js";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const SKIP_DIRS = new Set(["node_modules", "tests", ".git", ".vscode", "vendor", "scripts", "docs", "assignment"]);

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

test("all 24 HTML files enforce referrer policy, defensive CSP, and local preloads without inline scripts", () => {
  const htmlFiles = collectHtmlFiles(SITE_ROOT);
  assert.equal(htmlFiles.length, 24);

  for (const file of htmlFiles) {
    const rel = relative(SITE_ROOT, file);
    const html = readFileSync(file, "utf8");
    assert.match(html, /<meta\s+name="referrer"\s+content="no-referrer"\s*\/>/i, `${rel}: missing no-referrer meta`);
    assert.match(
      html,
      /<meta\s+http-equiv="Content-Security-Policy"\s+content="[^"]*object-src 'none'[^"]*base-uri 'self'[^"]*form-action 'self'[^"]*"\s*\/>/i,
      `${rel}: missing defensive CSP directives`,
    );
    const cspMatch = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
    assert.ok(cspMatch, `${rel}: missing CSP content`);
    if (!["home.html", "assistant.html", "media.html", "arcade.html", "social/online.html", "tools.html"].includes(rel)) {
      assert.match(cspMatch[1], /connect-src 'self';/, rel);
    }
    const scriptSrc = cspMatch[1].match(/script-src\s+([^;]+)/i)?.[1] || "";
    assert.doesNotMatch(scriptSrc, /unsafe-inline/i, `${rel}: script-src must never allow unsafe-inline`);
    if (rel !== "math/plotter.html") {
      assert.doesNotMatch(scriptSrc, /'unsafe-eval'/i, `${rel}: script-src must not allow unsafe-eval`);
    }
    // No inline <script> blocks or inline on*= event handlers
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, `${rel}: unexpected inline <script>`);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${rel}: unexpected inline event handler`);
  }
});

test("heavy vendor scripts are deferred or lazy-loaded instead of parser-blocking", () => {
  const lazyPages = [
    ["math/plotter.html", "../vendor/plotly/plotly-2.35.2.min.js"],
    ["math/plotter.html", "../vendor/mathjs/math.min.js"],
    ["cs/big-o.html", "../vendor/plotly/plotly-2.35.2.min.js"],
    ["math/matrix.html", "../vendor/mathjs/math.min.js"],
    ["math/scanner.html", "../vendor/tesseract/tesseract.min.js"],
    ["social/journal.html", "../vendor/katex/katex.min.js"],
  ];
  for (const [rel, dep] of lazyPages) {
    const html = readFileSync(resolve(SITE_ROOT, rel), "utf8");
    assert.equal(
      html.includes(`<script src="${dep}">`),
      false,
      `${rel}: ${dep} should not be a synchronous blocking <script src>`,
    );
  }

  // Labs UI dynamically imports only the active category rather than both engines
  const labsUiSrc = readFileSync(resolve(SITE_ROOT, "apps/labs/ui.js"), "utf8");
  assert.doesNotMatch(labsUiSrc, /^\s*import\s+.*labs\/(?:math|cs)\.js/m);
  assert.doesNotMatch(labsUiSrc, /^\s*import\s+.*["']\.\/(?:math|cs)\.js["']/m);

  // Online UI lazy-loads sharing and experiments modules instead of importing them eagerly
  const onlineUiSrc = readFileSync(resolve(SITE_ROOT, "apps/social/online-ui.js"), "utf8");
  assert.doesNotMatch(onlineUiSrc, /^\s*import\s+.*online-sharing\.js/m);
  assert.doesNotMatch(onlineUiSrc, /^\s*import\s+.*experiments\.js/m);
});

test("expr2d safely compiles standard 2D/3D math expressions and delegates exotic syntax cleanly", () => {
  const f1 = compileFastExpression("y = 2x^2 + 3sin(x) - 1", "2d");
  assert.ok(Math.abs(f1(0) - -1) < 1e-12);
  assert.ok(Math.abs(f1(Math.PI / 2) - (2 * (Math.PI / 2) ** 2 + 3 - 1)) < 1e-10);

  const f2 = compileFastExpression("f(x) = (x+1)(x-1) + cos(pi)", "2d");
  assert.ok(Math.abs(f2(3) - (8 - 1)) < 1e-12);

  const f3 = compileFastExpression("z = sin(x) * cos(y)", "3d");
  assert.ok(Math.abs(f3(Math.PI / 2, 0) - 1) < 1e-12);

  assert.throws(() => compileFastExpression("sinx", "2d"), /Undefined symbol/i);
  assert.throws(() => compileFastExpression("gamma(x)", "2d"), UnsupportedExpressionError);
  assert.throws(() => compileFastExpression("x + 1; alert(1)", "2d"), UnsupportedExpressionError);
});

test("vendor-loader blocks cross-origin script and stylesheet URLs", async () => {
  const prevWin = globalThis.window;
  globalThis.window = { location: { href: "http://127.0.0.1:8124/tools.html", origin: "http://127.0.0.1:8124" } };
  try {
    await assert.rejects(() => loadScriptOnce("http://user:pass@127.0.0.1:8124/vendor.js"), /credential-bearing/);
    await assert.rejects(() => loadStylesheetOnce("blob:http://127.0.0.1:8124/styles"), /unsupported/);
    await assert.rejects(() => loadScriptOnce("https://evil.example/payload.js"), /non-same-origin/i);
    await assert.rejects(() => loadStylesheetOnce("https://evil.example/style.css"), /non-same-origin/i);
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test("media music queue escapes untrusted local filenames to prevent DOM XSS", () => {
  const musicSrc = readFileSync(resolve(SITE_ROOT, "apps/media/music.js"), "utf8");
  assert.match(musicSrc, /function escapeHtml\(/);
  assert.match(musicSrc, /escapeHtml\(item\.title\)/);
  assert.doesNotMatch(musicSrc, /\$\{item\.title\}/);
});

test("journal sanitizer uses null-prototype KEEP map and drive-sync rejects query/hash URLs", async () => {
  const journalSrc = readFileSync(resolve(SITE_ROOT, "apps/social/journal.js"), "utf8");
  assert.match(journalSrc, /Object\.create\(null\)/);
  assert.match(journalSrc, /Object\.hasOwn\(KEEP,/);

  await assert.rejects(
    () => syncDrive({ baseUrl: "http://127.0.0.1:8787/sync?leak=1", token: "tok", fetchImpl: async () => ({}) }),
    /query parameters or fragments/i,
  );
  await assert.rejects(
    () => syncDrive({ baseUrl: "http://127.0.0.1:8787/sync#frag", token: "tok", fetchImpl: async () => ({}) }),
    /query parameters or fragments/i,
  );
});
