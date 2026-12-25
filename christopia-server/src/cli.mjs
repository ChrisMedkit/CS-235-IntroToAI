import { createBackup, restoreBackup, verifyBackup } from "./backup.mjs";

function parseArgs(argv) {
  const args = argv.slice(2);
  const command = args[0];
  const flags = {
    out: undefined,
    in: undefined,
    dataDir: process.env.CHRISTOPIA_DATA_DIR,
    force: false,
  };

  for (let i = 1; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--out" && i + 1 < args.length) {
      flags.out = args[++i];
    } else if (arg === "--in" && i + 1 < args.length) {
      flags.in = args[++i];
    } else if (arg === "--data-dir" && i + 1 < args.length) {
      flags.dataDir = args[++i];
    } else if (arg === "--force") {
      flags.force = true;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return { command, flags };
}

function printUsage() {
  console.error(
    [
      "Usage:",
      "  node src/cli.mjs backup --out <backup-file> [--data-dir <dir>]",
      "  node src/cli.mjs verify-backup --in <backup-file>",
      "  node src/cli.mjs restore --in <backup-file> [--data-dir <dir>] [--force]",
    ].join("\n")
  );
}

async function main() {
  const { command, flags } = parseArgs(process.argv);

  if (command === "backup") {
    const result = await createBackup({
      dataDir: flags.dataDir,
      outFile: flags.out,
    });
    console.log(JSON.stringify({ ok: true, action: "backup", ...result }));
    return;
  }

  if (command === "verify-backup") {
    const result = await verifyBackup({
      inFile: flags.in,
    });
    console.log(JSON.stringify({ ok: true, action: "verify-backup", ...result }));
    return;
  }

  if (command === "restore") {
    const result = await restoreBackup({
      inFile: flags.in,
      dataDir: flags.dataDir,
      force: flags.force,
    });
    console.log(JSON.stringify({ ok: true, action: "restore", ...result }));
    return;
  }

  printUsage();
  process.exit(2);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
