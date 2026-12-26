import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { collectPrecacheAssets } from "../scripts/generate-offline-manifest.mjs";
import { getTesseractOptions, resolveTesseractAsset } from "../apps/mathematics/scanner.js";

const SITE_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

test("getTesseractOptions resolves explicit same-origin URLs for root, embedded, and encoded subpaths", (t) => {
  const prevWindow = globalThis.window;
  t.after(() => {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  });

  const cases = [
    {
      href: "http://127.0.0.1:4173/math/scanner.html",
      expectedBase: "http://127.0.0.1:4173/vendor/tesseract/",
    },
    {
      href: "http://127.0.0.1:4173/math/scanner.html?embedded=1",
      expectedBase: "http://127.0.0.1:4173/vendor/tesseract/",
    },
    {
      href: "https://example.test/Project%201%20-%20Christopia/math/scanner.html?embedded=1#scan",
      expectedBase: "https://example.test/Project%201%20-%20Christopia/vendor/tesseract/",
    },
  ];

  for (const { href, expectedBase } of cases) {
    globalThis.window = { location: { href } };
    const logger = () => {};
    const opts = getTesseractOptions(logger);

    assert.equal(opts.workerPath, `${expectedBase}worker.min.js`);
    assert.equal(opts.corePath, `${expectedBase}tesseract-core-lstm.js`);
    assert.equal(opts.langPath, `${expectedBase}lang`);
    assert.equal(opts.workerBlobURL, false);
    assert.equal(opts.logger, logger);
    assert.equal(
      resolveTesseractAsset("tesseract-core-lstm.wasm"),
      `${expectedBase}tesseract-core-lstm.wasm`,
    );
  }
});

test("scanner.js contains no CDN URLs or obsolete network-only claims", () => {
  const src = readFileSync(resolve(SITE_ROOT, "apps/mathematics/scanner.js"), "utf8");
  assert.doesNotMatch(src, /cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i);
  assert.doesNotMatch(src, /network-only|downloads language data|Check your connection/i);
});

test("collectPrecacheAssets includes .gz traineddata and excludes license files", (t) => {
  const root = mkdtempSync(join(tmpdir(), "christopia-manifest-gz-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  mkdirSync(join(root, "vendor/tesseract/lang"), { recursive: true });
  writeFileSync(join(root, "vendor/tesseract/worker.min.js"), "// worker\n");
  writeFileSync(join(root, "vendor/tesseract/tesseract-core-lstm.js"), "// core\n");
  writeFileSync(join(root, "vendor/tesseract/tesseract-core-lstm.wasm"), "wasm");
  writeFileSync(join(root, "vendor/tesseract/lang/eng.traineddata.gz"), "gz");
  writeFileSync(join(root, "vendor/tesseract/lang/LICENSE"), "MIT\n");
  writeFileSync(join(root, "vendor/tesseract/worker.min.js.LICENSE.txt"), "MIT\n");

  const assets = collectPrecacheAssets(root);
  assert.deepEqual(assets, [
    "vendor/tesseract/lang/eng.traineddata.gz",
    "vendor/tesseract/tesseract-core-lstm.js",
    "vendor/tesseract/tesseract-core-lstm.wasm",
    "vendor/tesseract/worker.min.js",
  ]);
});
