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
    // Tesseract entry, worker, portable LSTM WASM core, and English data are bundled locally.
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

test("bundled Tesseract 5.1.1 offline assets and licenses exist without obsolete network-only claims", () => {
  const requiredFiles = [
    "vendor/tesseract/tesseract.min.js",
    "vendor/tesseract/tesseract.min.js.LICENSE.txt",
    "vendor/tesseract/worker.min.js",
    "vendor/tesseract/worker.min.js.LICENSE.txt",
    "vendor/tesseract/LICENSE.md",
    "vendor/tesseract/tesseract-core-lstm.js",
    "vendor/tesseract/tesseract-core-lstm.wasm",
    "vendor/tesseract/tesseract-core-LICENSE",
    "vendor/tesseract/lang/eng.traineddata.gz",
    "vendor/tesseract/lang/LICENSE",
  ];
  for (const relPath of requiredFiles) {
    assert.ok(existsSync(resolve(SITE_ROOT, relPath)), `Missing bundled Tesseract asset: ${relPath}`);
  }

  const scannerHtml = readFileSync(resolve(SITE_ROOT, "math/scanner.html"), "utf8");
  assert.doesNotMatch(scannerHtml, /network-only/i);

  const notices = readFileSync(resolve(SITE_ROOT, "vendor/THIRD_PARTY_NOTICES.md"), "utf8");
  assert.doesNotMatch(notices, /network-only/i);
  assert.match(notices, /tesseract-core-lstm\.js/);
  assert.match(notices, /eng\.traineddata\.gz/);
});

test("bundled m-plus-rounded-1c.css uses only local relative woff2 font srcs and all files exist", () => {
  const mplusPath = resolve(SITE_ROOT, "vendor/fonts/m-plus-rounded-1c/m-plus-rounded-1c.css");
  const mplusCss = readFileSync(mplusPath, "utf8");
  const mplusUrls = [...mplusCss.matchAll(/url\(([^)]+)\)/g)].map((m) =>
    m[1].replace(/^["']|["']$/g, ""),
  );

  assert.equal(mplusUrls.length, 27, "m-plus-rounded-1c.css should reference all 27 woff2 fonts");
  for (const fontUrl of mplusUrls) {
    assert.ok(!/^https?:\/\//i.test(fontUrl), `m-plus-rounded-1c.css font URL should be local: ${fontUrl}`);
    assert.ok(
      !/fonts\.gstatic\.com|fonts\.googleapis\.com/i.test(fontUrl),
      `m-plus-rounded-1c.css should not reference Google Fonts: ${fontUrl}`,
    );
    assert.ok(
      existsSync(resolve(dirname(mplusPath), fontUrl)),
      `m-plus-rounded-1c.css missing font file: ${fontUrl}`,
    );
  }
});
