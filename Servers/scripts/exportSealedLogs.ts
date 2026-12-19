/**
 * Step 1 of the nightly locked log copy: export sealed AI
 * Gateway logs and the audit ledger that are not copied yet.
 *
 *   node dist/scripts/exportSealedLogs.js --out <dir>
 *
 * LOG_EXPORT_MAX_SEALS caps the seals per run (default 20000) and
 * LOG_EXPORT_MAX_LEDGER_ENTRIES the audit ledger entries per run (default
 * 200000), so a first backfill spreads over several nights. Prints the manifest path (relative to
 * <dir>) on success. Exits non-zero with a short message on failure; nothing
 * is marked copied until recordLogExport runs after the upload.
 */
import { resolve } from "path";
import { sequelize } from "../database/db";
import {
  DEFAULT_MAX_LEDGER_ENTRIES,
  exportSealedLogs,
} from "../services/logExport/exportSealedLogs.service";
import { manifestObjectName, shortError } from "../services/logExport/format";

const DEFAULT_MAX_SEALS = 20000;

/** Reads a per-run limit from the environment; empty means the default. */
export function parseRunLimit(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new Error(`${name} must be a positive whole number`);
  }
  return n;
}

function argValue(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function main(): Promise<number> {
  const out = argValue(process.argv.slice(2), "--out");
  if (!out) {
    process.stderr.write("usage: exportSealedLogs --out <dir>\n");
    return 2;
  }
  let maxSeals: number;
  let maxLedgerEntries: number;
  try {
    maxSeals = parseRunLimit(
      "LOG_EXPORT_MAX_SEALS",
      process.env.LOG_EXPORT_MAX_SEALS,
      DEFAULT_MAX_SEALS,
    );
    maxLedgerEntries = parseRunLimit(
      "LOG_EXPORT_MAX_LEDGER_ENTRIES",
      process.env.LOG_EXPORT_MAX_LEDGER_ENTRIES,
      DEFAULT_MAX_LEDGER_ENTRIES,
    );
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    return 2;
  }
  try {
    const now = new Date();
    const manifest = await exportSealedLogs({
      outDir: resolve(out),
      maxSeals,
      maxLedgerEntries,
      now,
    });
    process.stdout.write(
      `exported ${manifest.files.length} files for ${manifest.ranges.length} ranges\n` +
        `${manifestObjectName(now)}\n`,
    );
    return 0;
  } catch (err) {
    process.stderr.write(`${shortError("export failed", err)}\n`);
    return 1;
  } finally {
    await sequelize.close().catch(() => undefined);
  }
}

if (require.main === module) {
  main().then((code) => process.exit(code));
}
