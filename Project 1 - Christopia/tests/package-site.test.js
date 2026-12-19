import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateOfflineManifest } from "../scripts/generate-offline-manifest.mjs";
import { packageSite, verifyPackage } from "../scripts/package-site.mjs";

const SITE_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const CLI_PATH = resolve(SITE_ROOT, "scripts/package-site.mjs");

const SW_TEMPLATE = `// Service worker fixture
const CACHE_PREFIX = "christopia-offline-";
// BEGIN GENERATED MANIFEST (run: node scripts/generate-offline-manifest.mjs)
const CACHE_VERSION = "christopia-offline-000000000000";
const PRECACHE_ASSETS = [];
// END GENERATED MANIFEST
const CDN_ALIASES = {};
`;

function createTempSite(t) {
  const root = mkdtempSync(join(tmpdir(), "christopia-pkg-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const siteRoot = join(root, "site");
  mkdirSync(join(siteRoot, "css"), { recursive: true });
  mkdirSync(join(siteRoot, "js"), { recursive: true });
  mkdirSync(join(siteRoot, "docs"), { recursive: true });
  mkdirSync(join(siteRoot, "tests"), { recursive: true });
  mkdirSync(join(siteRoot, "scripts"), { recursive: true });
  mkdirSync(join(siteRoot, "assignment"), { recursive: true });
  mkdirSync(join(siteRoot, "private"), { recursive: true });
  mkdirSync(join(siteRoot, "vendor/lib"), { recursive: true });

  writeFileSync(
    join(siteRoot, "index.html"),
    '<!doctype html><html><head><link rel="stylesheet" href="css/app.css"></head><body><script type="module" src="js/main.js"></script></body></html>\n',
  );
  writeFileSync(join(siteRoot, "css/app.css"), "body { color: #111; }\n");
  writeFileSync(join(siteRoot, "js/main.js"), 'import { greet } from "./helper.js";\ngreet();\n');
  writeFileSync(join(siteRoot, "js/helper.js"), "export function greet() { return 'hi'; }\n");
  writeFileSync(join(siteRoot, "sw.js"), SW_TEMPLATE);

  // Non-public / excluded files that must never be copied into the package
  writeFileSync(join(siteRoot, "README.md"), "# Internal readme\n");
  writeFileSync(join(siteRoot, "package.json"), '{"name":"fixture"}\n');
  writeFileSync(join(siteRoot, ".env"), "SECRET_TOKEN=supersecret\n");
  writeFileSync(join(siteRoot, ".gitignore"), "dist/\n");
  writeFileSync(join(siteRoot, "docs/guide.md"), "# Docs\n");
  writeFileSync(join(siteRoot, "tests/sample.test.js"), "test('noop', () => {});\n");
  writeFileSync(join(siteRoot, "scripts/helper.mjs"), "console.log('script');\n");
  writeFileSync(join(siteRoot, "assignment/rubric.png"), "not-public");
  writeFileSync(join(siteRoot, "private/notes.txt"), "private notes\n");
  writeFileSync(join(siteRoot, "vendor/lib/LICENSE"), "MIT\n");

  generateOfflineManifest({ siteRoot });
  return { root, siteRoot };
}

test("packages reproducible public runtime assets and writes report outside output or to stdout", (t) => {
  const { root, siteRoot } = createTempSite(t);
  const out1 = join(root, "dist-one");
  const out2 = join(root, "dist-two");
  const reportFile = join(root, "reports/pkg-report.json");

  const cliOut1 = execFileSync(
    process.execPath,
    [CLI_PATH, out1, "--site-root", siteRoot, "--report", reportFile],
    { encoding: "utf8" },
  );
  assert.match(cliOut1, /Packaged 5 files/);
  assert.ok(existsSync(reportFile));

  const stdoutReportText = execFileSync(
    process.execPath,
    [CLI_PATH, out2, "--site-root", siteRoot],
    { encoding: "utf8" },
  );
  const fileReportText = readFileSync(reportFile, "utf8");
  assert.equal(stdoutReportText, fileReportText);

  const report = JSON.parse(stdoutReportText);
  assert.equal(report.fileCount, 5);
  assert.deepEqual(
    report.files.map((f) => f.path),
    ["css/app.css", "index.html", "js/helper.js", "js/main.js", "sw.js"],
  );
  assert.ok(report.totalBytes > 0);
  assert.match(report.packageSha256, /^[0-9a-f]{64}$/);

  // Excluded files must not exist in output
  for (const excluded of [
    "README.md",
    "package.json",
    ".env",
    ".gitignore",
    "docs/guide.md",
    "tests/sample.test.js",
    "scripts/helper.mjs",
    "assignment/rubric.png",
    "private/notes.txt",
    "vendor/lib/LICENSE",
  ]) {
    assert.equal(existsSync(join(out1, excluded)), false, `should exclude ${excluded}`);
  }

  // --verify succeeds on packaged output when --site-root is provided
  const verifyOut = execFileSync(
    process.execPath,
    [CLI_PATH, "--verify", out1, "--site-root", siteRoot],
    { encoding: "utf8" },
  );
  assert.match(verifyOut, /Verified packaged output \(5 files\)/);
});

test("rejects existing output directory and report path inside output directory", (t) => {
  const { root, siteRoot } = createTempSite(t);
  const existingOut = join(root, "existing");
  mkdirSync(existingOut);

  assert.throws(
    () => packageSite({ siteRoot, outDir: existingOut }),
    /Output directory already exists/,
  );

  const freshOut = join(root, "fresh");
  assert.throws(
    () => packageSite({ siteRoot, outDir: freshOut, reportPath: join(freshOut, "report.json") }),
    /Report path must be outside output directory/,
  );
});

test("rejects stale offline manifest", (t) => {
  const { root, siteRoot } = createTempSite(t);
  writeFileSync(join(siteRoot, "js/extra.js"), "export const x = 1;\n");

  assert.throws(
    () => packageSite({ siteRoot, outDir: join(root, "out") }),
    /Offline manifest in sw\.js is stale/,
  );
});

test("rejects symlinks in runtime site and in packaged output", (t) => {
  const { root, siteRoot } = createTempSite(t);
  symlinkSync(join(siteRoot, ".env"), join(siteRoot, "js/leak.js"));

  assert.throws(
    () => packageSite({ siteRoot, outDir: join(root, "out") }),
    /Symlink not allowed/,
  );

  // Also check verifyPackage catches symlinks injected into an existing package
  const { root: root2, siteRoot: siteRoot2 } = createTempSite(t);
  const out2 = join(root2, "out2");
  packageSite({ siteRoot: siteRoot2, outDir: out2 });
  symlinkSync(join(out2, "index.html"), join(out2, "alias.html"));
  assert.throws(() => verifyPackage({ outDir: out2 }), /Symlink not allowed/);
});

test("rejects secrets, private data, tests, and docs in runtime assets or packaged output", (t) => {
  const { root, siteRoot } = createTempSite(t);
  writeFileSync(
    join(siteRoot, "js/key.js"),
    'export const k = "-----BEGIN PRIVATE KEY-----\\nABC";\n',
  );
  generateOfflineManifest({ siteRoot });

  assert.throws(
    () => packageSite({ siteRoot, outDir: join(root, "out-secret") }),
    /Potential secret detected/,
  );

  const { root: root2, siteRoot: siteRoot2 } = createTempSite(t);
  mkdirSync(join(siteRoot2, "secrets"), { recursive: true });
  writeFileSync(join(siteRoot2, "secrets/token.json"), '{"t":"x"}\n');
  generateOfflineManifest({ siteRoot: siteRoot2 });

  assert.throws(
    () => packageSite({ siteRoot: siteRoot2, outDir: join(root2, "out-priv") }),
    /Disallowed non-public or sensitive file path/,
  );

  // verifyPackage rejects stray test or doc files dropped into packaged output
  const { root: root3, siteRoot: siteRoot3 } = createTempSite(t);
  const out3 = join(root3, "out3");
  packageSite({ siteRoot: siteRoot3, outDir: out3 });
  writeFileSync(join(out3, "README.md"), "# stray doc\n");
  assert.throws(() => verifyPackage({ outDir: out3 }), /Disallowed non-public/);
});

test("rejects broken HTML, CSS, JS, and escaping references", (t) => {
  // Broken HTML script src
  {
    const { root, siteRoot } = createTempSite(t);
    writeFileSync(
      join(siteRoot, "index.html"),
      '<!doctype html><html><body><script src="js/missing.js"></script></body></html>\n',
    );
    generateOfflineManifest({ siteRoot });
    assert.throws(
      () => packageSite({ siteRoot, outDir: join(root, "out") }),
      /Broken reference in index\.html/,
    );
  }

  // Broken CSS url()
  {
    const { root, siteRoot } = createTempSite(t);
    writeFileSync(
      join(siteRoot, "css/app.css"),
      'body { background: url("../images/missing.png"); }\n',
    );
    generateOfflineManifest({ siteRoot });
    assert.throws(
      () => packageSite({ siteRoot, outDir: join(root, "out") }),
      /Broken CSS url\(\) in css\/app\.css/,
    );
  }

  // Broken JS module import
  {
    const { root, siteRoot } = createTempSite(t);
    writeFileSync(join(siteRoot, "js/main.js"), 'import "./does-not-exist.js";\n');
    generateOfflineManifest({ siteRoot });
    assert.throws(
      () => packageSite({ siteRoot, outDir: join(root, "out") }),
      /Broken JS module import in js\/main\.js/,
    );
  }

  // Reference escaping package root
  {
    const { root, siteRoot } = createTempSite(t);
    writeFileSync(
      join(siteRoot, "index.html"),
      '<!doctype html><html><body><a href="../outside.html">out</a></body></html>\n',
    );
    generateOfflineManifest({ siteRoot });
    assert.throws(
      () => packageSite({ siteRoot, outDir: join(root, "out") }),
      /Reference escapes package root/,
    );
  }
});

test("includes all allowlisted vendor license and notice files while excluding others", (t) => {
  const { root, siteRoot } = createTempSite(t);
  const allowlistedNotices = [
    "vendor/98.css/LICENSE",
    "vendor/THIRD_PARTY_NOTICES.md",
    "vendor/fonts/m-plus-rounded-1c/OFL.txt",
    "vendor/katex/LICENSE",
    "vendor/mathjs/LICENSE",
    "vendor/plotly/LICENSE",
    "vendor/tesseract/LICENSE.md",
    "vendor/tesseract/lang/LICENSE",
    "vendor/tesseract/tesseract-core-LICENSE",
    "vendor/tesseract/tesseract.min.js.LICENSE.txt",
    "vendor/tesseract/worker.min.js.LICENSE.txt",
  ];
  for (const relPath of allowlistedNotices) {
    const absPath = join(siteRoot, relPath);
    mkdirSync(join(absPath, ".."), { recursive: true });
    writeFileSync(absPath, `Notice for ${relPath}\n`);
  }
  mkdirSync(join(siteRoot, "vendor/other"), { recursive: true });
  writeFileSync(join(siteRoot, "vendor/other/NOTICE.md"), "unlisted\n");
  writeFileSync(join(siteRoot, "vendor/other/extra.txt"), "unlisted\n");

  const outDir = join(root, "dist-notices");
  const report = packageSite({ siteRoot, outDir });
  assert.equal(report.fileCount, 5 + allowlistedNotices.length);

  for (const relPath of allowlistedNotices) {
    assert.equal(existsSync(join(outDir, relPath)), true, `should include ${relPath}`);
  }
  for (const excluded of ["vendor/lib/LICENSE", "vendor/other/NOTICE.md", "vendor/other/extra.txt"]) {
    assert.equal(existsSync(join(outDir, excluded)), false, `should exclude ${excluded}`);
  }

  const verifyOut = execFileSync(
    process.execPath,
    [CLI_PATH, "--verify", outDir, "--site-root", siteRoot],
    { encoding: "utf8" },
  );
  assert.match(verifyOut, new RegExp(`Verified packaged output \\(${5 + allowlistedNotices.length} files\\)`));
});

test("verify rejects extraneous, missing, or tampered files and honors --site-root", (t) => {
  const { root, siteRoot } = createTempSite(t);
  writeFileSync(join(siteRoot, "vendor/THIRD_PARTY_NOTICES.md"), "Original notice\n");
  const outDir = join(root, "dist-verify");
  packageSite({ siteRoot, outDir });

  // Tampered runtime JS file (valid JS, no broken imports)
  const helperOut = join(outDir, "js/helper.js");
  const origHelper = readFileSync(helperOut, "utf8");
  writeFileSync(helperOut, "export function greet() { return 'tampered'; }\n");
  assert.throws(() => verifyPackage({ outDir, siteRoot }), /Packaged file bytes do not match source: js\/helper\.js/);
  assert.throws(
    () => execFileSync(process.execPath, [CLI_PATH, "--verify", outDir, "--site-root", siteRoot], { stdio: "pipe" }),
    /Command failed/,
  );
  writeFileSync(helperOut, origHelper);

  // Tampered notice file
  const noticeOut = join(outDir, "vendor/THIRD_PARTY_NOTICES.md");
  const origNotice = readFileSync(noticeOut, "utf8");
  writeFileSync(noticeOut, "Tampered notice\n");
  assert.throws(
    () => verifyPackage({ outDir, siteRoot }),
    /Packaged file bytes do not match source: vendor\/THIRD_PARTY_NOTICES\.md/,
  );
  writeFileSync(noticeOut, origNotice);

  // Extraneous valid runtime file
  writeFileSync(join(outDir, "js/extraneous.js"), "export const extra = 1;\n");
  assert.throws(
    () => verifyPackage({ outDir, siteRoot }),
    /Packaged output files do not match expected runtime asset list.*extraneous: js\/extraneous\.js/,
  );
  rmSync(join(outDir, "js/extraneous.js"));

  // Missing notice file
  rmSync(noticeOut);
  assert.throws(
    () => verifyPackage({ outDir, siteRoot }),
    /Packaged output files do not match expected runtime asset list.*missing: vendor\/THIRD_PARTY_NOTICES\.md/,
  );
  writeFileSync(noticeOut, origNotice);

  // --site-root mismatch is rejected
  const { siteRoot: otherSiteRoot } = createTempSite(t);
  assert.throws(
    () => execFileSync(process.execPath, [CLI_PATH, "--verify", outDir, "--site-root", otherSiteRoot], { stdio: "pipe" }),
    /Command failed/,
  );
});

test("prevents --report from overwriting existing files or symlinks", (t) => {
  const { root, siteRoot } = createTempSite(t);

  // Existing regular file
  const existingReport = join(root, "existing-report.json");
  writeFileSync(existingReport, "keep-me\n");
  const out1 = join(root, "out-existing-report");
  assert.throws(
    () => packageSite({ siteRoot, outDir: out1, reportPath: existingReport }),
    /Report path already exists/,
  );
  assert.equal(readFileSync(existingReport, "utf8"), "keep-me\n");
  assert.equal(existsSync(out1), false);

  // Existing symlink to a file
  const targetFile = join(root, "target.json");
  writeFileSync(targetFile, "target-content\n");
  const symlinkReport = join(root, "symlink-report.json");
  symlinkSync(targetFile, symlinkReport);
  const out2 = join(root, "out-symlink-report");
  assert.throws(
    () => packageSite({ siteRoot, outDir: out2, reportPath: symlinkReport }),
    /Report path already exists/,
  );
  assert.equal(readFileSync(targetFile, "utf8"), "target-content\n");
  assert.equal(existsSync(out2), false);

  // Dangling symlink
  const danglingTarget = join(root, "dangling-target.json");
  const danglingSymlink = join(root, "dangling-report.json");
  symlinkSync(danglingTarget, danglingSymlink);
  const out3 = join(root, "out-dangling-report");
  assert.throws(
    () => packageSite({ siteRoot, outDir: out3, reportPath: danglingSymlink }),
    /Report path already exists/,
  );
  assert.equal(existsSync(danglingTarget), false);
  assert.equal(existsSync(out3), false);
});
