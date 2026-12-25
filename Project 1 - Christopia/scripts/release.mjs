// Prepare a local release only. Never publish, tag, or replace a previous build.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { packageSite, verifyPackage } from "./package-site.mjs";

if (process.argv.length !== 3) throw Error("Usage: npm run release -- <new-directory>");
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Invalid release version");
const filename = "christopia-v" + version + ".zip";
const output = resolve(process.argv[2]);
const temp = mkdtempSync(join(tmpdir(), "christopia-release-"));
try {
  const site = join(temp, "site");
  const archive = join(temp, filename);
  const extracted = join(temp, "extracted");
  const report = packageSite({outDir:site});
  const paths = report.files.map(f => f.path).sort();
  // Normalize timestamps and suppress extra fields so repeated builds match.
  for (const path of paths) utimesSync(join(site,path), 946684800, 946684800);
  const env = {...process.env, TZ:"UTC", ZIPOPT:"", UNZIP:"", UNZIPOPT:""};
  execFileSync("zip", ["-Xq",archive,...paths], {cwd:site,env});
  execFileSync("unzip", ["-q",archive,"-d",extracted], {env});
  verifyPackage({outDir:extracted});
  const bytes = readFileSync(archive);
  const digest = createHash("sha256").update(bytes).digest("hex");
  mkdirSync(output);
  writeFileSync(join(output, filename), bytes, {flag:"wx"});
  writeFileSync(join(output, filename + ".sha256"), digest + "  " + filename + "\n", {flag:"wx"});
  console.log("Verified", paths.length, "files in", join(output,filename), digest);
} finally {
  rmSync(temp, {recursive:true,force:true});
}
