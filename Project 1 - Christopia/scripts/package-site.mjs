#!/usr/bin/env node
// Dependency-free reproducible static deployment packager for Christopia.
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateOfflineManifest } from "./generate-offline-manifest.mjs";

const SITE_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

const EXCLUDED_SCAN_DIRS = new Set([
  ".claude",
  ".git",
  ".vscode",
  "assignment",
  "archive",
  "server",
  "dist",
  "docs",
  "node_modules",
  "scripts",
  "tests",
]);

const FORBIDDEN_PATH_PATTERNS = [
  /(^|\/)\./,
  /(^|\/)(tests?|__tests__|docs?|assignment|archive|server|scripts)(\/|$)/i,
  /\.(test|spec|browser)\.(m?js|ts)$/i,
  /\.(md|docx|pdf|txt)$/i,
  /(^|\/)(private|secrets?|backups?|data)(\/|$)/i,
  /(^|\/)(\.env(\..*)?|credentials\.json|secrets\.json|service-account.*\.json|private.*\.json|id_rsa.*|id_ed25519.*)$/i,
  /\.(pem|key|p12|pfx|jks|sqlite3?|db)$/i,
];

const ALLOWED_NOTICE_FILES = [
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
const ALLOWED_NOTICE_SET = new Set(ALLOWED_NOTICE_FILES);

const TEXT_EXTENSIONS = new Set([
  ".css",
  ".html",
  ".js",
  ".json",
  ".mjs",
  ".svg",
  ".webmanifest",
]);

const SECRET_CONTENT_PATTERNS = [
  /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bghp_[A-Za-z0-9]{36}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
];

function toPosix(relPath) {
  return relPath.split("\\").join("/");
}

function compareLex(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isInsideDir(parentDir, targetPath) {
  const rel = relative(parentDir, targetPath);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function sha256Hex(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/** Reject any symlinks within runtime directories of siteRoot. */
function assertNoRuntimeSymlinks(siteRoot) {
  function walk(dir) {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      compareLex(a.name, b.name),
    );
    for (const entry of entries) {
      const absPath = resolve(dir, entry.name);
      const relPath = toPosix(relative(siteRoot, absPath));
      if (entry.isDirectory() && EXCLUDED_SCAN_DIRS.has(entry.name) && dir === siteRoot) {
        continue;
      }
      const stat = lstatSync(absPath);
      if (stat.isSymbolicLink()) {
        throw new Error(`Symlink not allowed in runtime site: ${relPath}`);
      }
      if (stat.isDirectory()) {
        if (EXCLUDED_SCAN_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(absPath);
      }
    }
  }
  walk(siteRoot);
}

function assertAllowedRuntimeFile(relPath, buffer) {
  if (!ALLOWED_NOTICE_SET.has(relPath)) {
    for (const pattern of FORBIDDEN_PATH_PATTERNS) {
      if (pattern.test(relPath)) {
        throw new Error(`Disallowed non-public or sensitive file path: ${relPath}`);
      }
    }
  }
  const dotIdx = relPath.lastIndexOf(".");
  const ext = dotIdx === -1 ? "" : relPath.slice(dotIdx).toLowerCase();
  if (TEXT_EXTENSIONS.has(ext)) {
    const text = buffer.toString("utf8");
    for (const pattern of SECRET_CONTENT_PATTERNS) {
      if (pattern.test(text)) {
        throw new Error(`Potential secret detected in runtime asset: ${relPath}`);
      }
    }
  }
}

function isIgnoredReference(raw) {
  return (
    !raw ||
    raw.startsWith("#") ||
    raw.startsWith("data:") ||
    raw.startsWith("blob:") ||
    raw.startsWith("mailto:") ||
    raw.startsWith("tel:") ||
    raw.startsWith("javascript:") ||
    /^https?:\/\//i.test(raw) ||
    raw.startsWith("//")
  );
}

function resolvePackageRef(fromFile, rawRef) {
  const clean = rawRef.split(/[?#]/)[0].trim();
  if (!clean) return null;
  if (clean.startsWith("/")) {
    throw new Error(`Absolute-root reference not allowed in ${fromFile}: ${rawRef}`);
  }
  const normalized = posix.normalize(posix.join(posix.dirname(fromFile), clean));
  if (normalized === ".." || normalized.startsWith("../")) {
    throw new Error(`Reference escapes package root in ${fromFile}: ${rawRef}`);
  }
  return normalized;
}

/** Validate local HTML, CSS, JS, and sw.js references against the packaged asset set. */
export function validatePackageReferences(rootDir, packageFiles) {
  const packagedSet = new Set(packageFiles);

  for (const relPath of packageFiles) {
    const absPath = resolve(rootDir, relPath);
    if (relPath.endsWith(".html")) {
      const html = readFileSync(absPath, "utf8").replace(/<!--[\s\S]*?-->/g, "");
      for (const match of html.matchAll(/\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
        const raw = (match[1] ?? match[2] ?? "").trim();
        if (isIgnoredReference(raw)) continue;
        const target = resolvePackageRef(relPath, raw);
        if (target && !packagedSet.has(target)) {
          throw new Error(`Broken reference in ${relPath}: ${raw} (resolved: ${target})`);
        }
      }
    } else if (relPath.endsWith(".css")) {
      const css = readFileSync(absPath, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const match of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)/gi)) {
        const raw = (match[1] ?? match[2] ?? match[3] ?? "").trim();
        if (isIgnoredReference(raw)) continue;
        const target = resolvePackageRef(relPath, raw);
        if (!target || packagedSet.has(target)) continue;
        // KaTeX's bundled CSS lists .woff/.ttf fallbacks alongside vendored .woff2 fonts.
        if (
          relPath === "vendor/katex/katex.min.css" &&
          /\.(?:woff|ttf)$/i.test(target) &&
          packagedSet.has(target.replace(/\.(?:woff|ttf)$/i, ".woff2"))
        ) {
          continue;
        }
        throw new Error(`Broken CSS url() in ${relPath}: ${raw} (resolved: ${target})`);
      }
    } else if (
      !relPath.startsWith("vendor/") &&
      relPath !== "sw.js" &&
      (relPath.endsWith(".js") || relPath.endsWith(".mjs"))
    ) {
      const js = readFileSync(absPath, "utf8");
      const importRe = /(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*["'](\.[^"']+)["']|(?:^|\n)\s*import\s*["'](\.[^"']+)["']/g;
      for (const match of js.matchAll(importRe)) {
        const raw = (match[1] ?? match[2] ?? "").trim();
        const target = resolvePackageRef(relPath, raw);
        if (target && !packagedSet.has(target)) {
          throw new Error(`Broken JS module import in ${relPath}: ${raw} (resolved: ${target})`);
        }
      }
    }
  }

  const swSource = readFileSync(resolve(rootDir, "sw.js"), "utf8");
  for (const [, vendorPath] of swSource.matchAll(/vendorPath:\s*"([^"]+)"/g)) {
    if (!packagedSet.has(vendorPath)) {
      throw new Error(`sw.js CDN_ALIASES references missing packaged file: ${vendorPath}`);
    }
  }
}

function collectExpectedPackageFiles(siteRoot, manifestAssets) {
  const notices = [];
  for (const relPath of ALLOWED_NOTICE_FILES) {
    const absPath = resolve(siteRoot, relPath);
    const stat = lstatSync(absPath, { throwIfNoEntry: false });
    if (!stat) continue;
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`Runtime asset must be a regular non-symlink file: ${relPath}`);
    }
    notices.push(relPath);
  }
  return [...new Set([...manifestAssets, "sw.js", ...notices])].sort(compareLex);
}

/** Verify an existing packaged output directory matches the source site's clean runtime assets. */
export function verifyPackage({ outDir, siteRoot = SITE_ROOT, expectedFiles = null } = {}) {
  const absOutDir = resolve(outDir);
  if (!existsSync(absOutDir) || !lstatSync(absOutDir).isDirectory()) {
    throw new Error(`Packaged output directory does not exist: ${absOutDir}`);
  }

  const absSiteRoot = resolve(siteRoot);
  if (!existsSync(absSiteRoot) || !lstatSync(absSiteRoot).isDirectory()) {
    throw new Error(`Site root directory does not exist: ${absSiteRoot}`);
  }

  const actualFiles = [];
  const actualBuffers = new Map();
  function walk(dir) {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      compareLex(a.name, b.name),
    );
    for (const entry of entries) {
      const absPath = resolve(dir, entry.name);
      const relPath = toPosix(relative(absOutDir, absPath));
      const stat = lstatSync(absPath);
      if (stat.isSymbolicLink()) {
        throw new Error(`Symlink not allowed in packaged output: ${relPath}`);
      }
      if (stat.isDirectory()) {
        walk(absPath);
      } else if (stat.isFile()) {
        const buf = readFileSync(absPath);
        assertAllowedRuntimeFile(relPath, buf);
        actualFiles.push(relPath);
        actualBuffers.set(relPath, buf);
      } else {
        throw new Error(`Unsupported file type in packaged output: ${relPath}`);
      }
    }
  }
  walk(absOutDir);
  actualFiles.sort(compareLex);

  if (!actualFiles.includes("index.html") || !actualFiles.includes("sw.js")) {
    throw new Error("Packaged output must include index.html and sw.js");
  }

  const swPath = resolve(absSiteRoot, "sw.js");
  const swStat = lstatSync(swPath, { throwIfNoEntry: false });
  if (!swStat || swStat.isSymbolicLink() || !swStat.isFile()) {
    throw new Error("sw.js must exist as a regular file in site root");
  }

  const manifest = generateOfflineManifest({ checkOnly: true, siteRoot: absSiteRoot });
  if (manifest.changed) {
    throw new Error(
      `Offline manifest in sw.js is stale (${manifest.version}, ${manifest.assetCount} assets). Run: node scripts/generate-offline-manifest.mjs`,
    );
  }

  assertNoRuntimeSymlinks(absSiteRoot);

  const expectedSorted = expectedFiles
    ? [...expectedFiles].sort(compareLex)
    : collectExpectedPackageFiles(absSiteRoot, manifest.assets);

  const actualSet = new Set(actualFiles);
  const expectedSet = new Set(expectedSorted);
  const missing = expectedSorted.filter((file) => !actualSet.has(file));
  const extraneous = actualFiles.filter((file) => !expectedSet.has(file));
  if (missing.length || extraneous.length) {
    const details = [
      missing.length ? `missing: ${missing.join(", ")}` : "",
      extraneous.length ? `extraneous: ${extraneous.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("; ");
    throw new Error(`Packaged output files do not match expected runtime asset list (${details})`);
  }

  for (const relPath of expectedSorted) {
    const absSrc = resolve(absSiteRoot, relPath);
    const srcStat = lstatSync(absSrc, { throwIfNoEntry: false });
    if (!srcStat || srcStat.isSymbolicLink() || !srcStat.isFile()) {
      throw new Error(`Runtime asset must be a regular non-symlink file: ${relPath}`);
    }
    const srcBuf = readFileSync(absSrc);
    const pkgBuf = actualBuffers.get(relPath);
    if (!pkgBuf || !pkgBuf.equals(srcBuf)) {
      throw new Error(`Packaged file bytes do not match source: ${relPath}`);
    }
  }

  validatePackageReferences(absOutDir, actualFiles);
  return actualFiles;
}

/** Build a reproducible static deployment package into a new output directory. */
export function packageSite({ siteRoot = SITE_ROOT, outDir, reportPath = null } = {}) {
  if (!outDir || typeof outDir !== "string") {
    throw new Error("Output directory argument is required");
  }
  const absSiteRoot = resolve(siteRoot);
  const absOutDir = resolve(outDir);

  if (existsSync(absOutDir)) {
    throw new Error(`Output directory already exists: ${absOutDir}`);
  }
  if (isInsideDir(absOutDir, absSiteRoot)) {
    throw new Error(`Output directory cannot contain site root: ${absOutDir}`);
  }

  const absReportPath = reportPath ? resolve(reportPath) : null;
  if (absReportPath && isInsideDir(absOutDir, absReportPath)) {
    throw new Error(`Report path must be outside output directory: ${absReportPath}`);
  }
  if (absReportPath && lstatSync(absReportPath, { throwIfNoEntry: false })) {
    throw new Error(`Report path already exists: ${absReportPath}`);
  }

  const swPath = resolve(absSiteRoot, "sw.js");
  if (!existsSync(swPath) || lstatSync(swPath).isSymbolicLink()) {
    throw new Error("sw.js must exist as a regular file in site root");
  }

  const manifest = generateOfflineManifest({ checkOnly: true, siteRoot: absSiteRoot });
  if (manifest.changed) {
    throw new Error(
      `Offline manifest in sw.js is stale (${manifest.version}, ${manifest.assetCount} assets). Run: node scripts/generate-offline-manifest.mjs`,
    );
  }

  assertNoRuntimeSymlinks(absSiteRoot);

  const packageFiles = collectExpectedPackageFiles(absSiteRoot, manifest.assets);
  const fileRecords = [];
  let totalBytes = 0;

  for (const relPath of packageFiles) {
    const absSrc = resolve(absSiteRoot, relPath);
    const stat = lstatSync(absSrc);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`Runtime asset must be a regular non-symlink file: ${relPath}`);
    }
    const buffer = readFileSync(absSrc);
    assertAllowedRuntimeFile(relPath, buffer);
    fileRecords.push({
      path: relPath,
      bytes: buffer.byteLength,
      sha256: sha256Hex(buffer),
      buffer,
    });
    totalBytes += buffer.byteLength;
  }

  validatePackageReferences(absSiteRoot, packageFiles);

  mkdirSync(absOutDir, { recursive: true });
  for (const record of fileRecords) {
    const dest = resolve(absOutDir, record.path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, record.buffer, { mode: 0o644 });
  }

  verifyPackage({ outDir: absOutDir, siteRoot: absSiteRoot, expectedFiles: packageFiles });

  const pkgHash = createHash("sha256");
  for (const record of fileRecords) {
    pkgHash.update(`${record.path}\0${record.sha256}\n`);
  }

  const report = {
    version: manifest.version,
    fileCount: fileRecords.length,
    totalBytes,
    packageSha256: pkgHash.digest("hex"),
    files: fileRecords.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
  };

  if (absReportPath) {
    mkdirSync(dirname(absReportPath), { recursive: true });
    writeFileSync(absReportPath, `${JSON.stringify(report, null, 2)}\n`, {
      encoding: "utf8",
      flag: "wx",
    });
  }

  return report;
}

function parseArgs(argv) {
  let outDir = null;
  let reportPath = null;
  let siteRoot = SITE_ROOT;
  let verifyDir = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--report" || arg === "-r") {
      reportPath = argv[++i];
      if (!reportPath) throw new Error("Missing path after --report");
    } else if (arg === "--site-root") {
      siteRoot = argv[++i];
      if (!siteRoot) throw new Error("Missing path after --site-root");
    } else if (arg === "--verify") {
      verifyDir = argv[++i];
      if (!verifyDir) throw new Error("Missing path after --verify");
    } else if (arg === "--help" || arg === "-h") {
      return { help: true };
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!outDir) {
      outDir = arg;
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
  }
  return { help: false, outDir, reportPath, siteRoot, verifyDir };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log(
        "Usage: node scripts/package-site.mjs <new-output-directory> [--report <outside-path>] [--site-root <dir>]\n       node scripts/package-site.mjs --verify <existing-output-directory> [--site-root <dir>]",
      );
      process.exit(0);
    }
    if (args.verifyDir) {
      const verified = verifyPackage({ outDir: args.verifyDir, siteRoot: args.siteRoot });
      console.log(`Verified packaged output (${verified.length} files): ${resolve(args.verifyDir)}`);
      process.exit(0);
    }
    const report = packageSite({
      siteRoot: args.siteRoot,
      outDir: args.outDir,
      reportPath: args.reportPath,
    });
    if (args.reportPath) {
      console.log(
        `Packaged ${report.fileCount} files (${report.totalBytes} bytes, ${report.version}, sha256:${report.packageSha256.slice(0, 12)}) -> ${resolve(args.outDir)}`,
      );
    } else {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    }
  } catch (error) {
    console.error(`package-site failed: ${error.message}`);
    process.exitCode = 1;
  }
}
