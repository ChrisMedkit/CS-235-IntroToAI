import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SITE_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const SKIP_DIRS = new Set(["node_modules", "tests", ".git", ".vscode"]);

function collectHtmlFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry) || entry.startsWith(".")) continue;
    const full = resolve(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectHtmlFiles(full));
    } else if (entry.endsWith(".html")) {
      results.push(full);
    }
  }
  return results.sort();
}

function extractAttrValues(html, tagPattern, attrName) {
  const values = [];
  const tagRegex = new RegExp(`<${tagPattern}\\b[^>]*>`, "gi");
  const attrRegex = new RegExp(`\\b${attrName}\\s*=\\s*"([^"]+)"`, "i");
  for (const match of html.matchAll(tagRegex)) {
    const tag = match[0];
    const attrMatch = tag.match(attrRegex);
    if (attrMatch) values.push({ tag, value: attrMatch[1] });
  }
  return values;
}

test("all site HTML files use local vendor stylesheets/scripts with existing files and no CDN preconnects", () => {
  const htmlFiles = collectHtmlFiles(SITE_ROOT);
  assert.ok(htmlFiles.length >= 24, `Expected at least 24 site HTML files, found ${htmlFiles.length}`);

  for (const filePath of htmlFiles) {
    const relFile = relative(SITE_ROOT, filePath);
    const html = readFileSync(filePath, "utf8");
    const isSubpath = relFile.includes("/");
    const prefix = isSubpath ? "../" : "";

    const links = extractAttrValues(html, "link", "href");
    for (const { tag, value } of links) {
      assert.ok(
        !/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(value),
        `${relFile}: unexpected Google Fonts link/preconnect (${value})`,
      );
      if (/\brel\s*=\s*"stylesheet"/i.test(tag)) {
        assert.ok(
          !/^https?:\/\//i.test(value),
          `${relFile}: stylesheet must be local, found ${value}`,
        );
        const resolved = resolve(dirname(filePath), value.split(/[?#]/)[0]);
        assert.ok(existsSync(resolved), `${relFile}: missing stylesheet ${value}`);
      }
    }

    const scripts = extractAttrValues(html, "script", "src");
    for (const { value } of scripts) {
      assert.ok(
        !/^https?:\/\//i.test(value),
        `${relFile}: script must be local, found ${value}`,
      );
      const resolved = resolve(dirname(filePath), value.split(/[?#]/)[0]);
      assert.ok(existsSync(resolved), `${relFile}: missing script ${value}`);
    }

    const stylesheetHrefs = links
      .filter(({ tag }) => /\brel\s*=\s*"stylesheet"/i.test(tag))
      .map(({ value }) => value);

    assert.ok(
      stylesheetHrefs.includes(`${prefix}vendor/fonts/m-plus-rounded-1c/m-plus-rounded-1c.css`),
      `${relFile}: missing local m-plus-rounded-1c.css`,
    );
    assert.ok(
      stylesheetHrefs.includes(`${prefix}vendor/98.css/98.css`),
      `${relFile}: missing local 98.css`,
    );
  }
});

test("tool and social pages reference expected bundled vendor libraries", () => {
  const expected = {
    "cs/big-o.html": ["../vendor/plotly/plotly-2.35.2.min.js"],
    "math/plotter.html": [
      "../vendor/mathjs/math.min.js",
      "../vendor/plotly/plotly-2.35.2.min.js",
    ],
    "math/matrix.html": ["../vendor/mathjs/math.min.js"],
    "math/latex.html": [
      "../vendor/katex/katex.min.css",
      "../vendor/katex/katex.min.js",
      "../vendor/katex/contrib/auto-render.min.js",
    ],
    "social/journal.html": [
      "../vendor/katex/katex.min.css",
      "../vendor/katex/katex.min.js",
    ],
    // Tesseract core is bundled locally; OCR worker, WASM, and traineddata remain network-only.
    "math/scanner.html": ["../vendor/tesseract/tesseract.min.js"],
  };

  for (const [relFile, deps] of Object.entries(expected)) {
    const html = readFileSync(resolve(SITE_ROOT, relFile), "utf8");
    for (const dep of deps) {
      assert.ok(html.includes(`"${dep}"`), `${relFile}: expected local dependency ${dep}`);
      assert.ok(
        existsSync(resolve(dirname(resolve(SITE_ROOT, relFile)), dep)),
        `${relFile}: missing bundled dependency file ${dep}`,
      );
    }
  }
});

test("bundled 98.css and KaTeX stylesheets resolve their relative font files locally", () => {
  const ninetyEightPath = resolve(SITE_ROOT, "vendor/98.css/98.css");
  const ninetyEightCss = readFileSync(ninetyEightPath, "utf8");
  const ninetyEightUrls = [...ninetyEightCss.matchAll(/url\(([^)]+)\)/g)]
    .map((m) => m[1].replace(/^["']|["']$/g, ""))
    .filter((u) => !u.startsWith("data:"));

  assert.ok(ninetyEightUrls.length >= 4, "98.css should reference local font files");
  for (const fontUrl of ninetyEightUrls) {
    assert.ok(!/^https?:\/\//i.test(fontUrl), `98.css font URL should be relative: ${fontUrl}`);
    assert.ok(
      existsSync(resolve(dirname(ninetyEightPath), fontUrl)),
      `98.css missing font file: ${fontUrl}`,
    );
  }

  const katexPath = resolve(SITE_ROOT, "vendor/katex/katex.min.css");
  const katexCss = readFileSync(katexPath, "utf8");
  const katexWoff2Urls = [...katexCss.matchAll(/url\(([^)]+\.woff2)\)/g)].map((m) =>
    m[1].replace(/^["']|["']$/g, ""),
  );

  assert.ok(katexWoff2Urls.length >= 20, "katex.min.css should reference bundled woff2 fonts");
  for (const fontUrl of katexWoff2Urls) {
    assert.ok(!/^https?:\/\//i.test(fontUrl), `KaTeX font URL should be relative: ${fontUrl}`);
    assert.ok(
      existsSync(resolve(dirname(katexPath), fontUrl)),
      `KaTeX missing font file: ${fontUrl}`,
    );
  }
});
