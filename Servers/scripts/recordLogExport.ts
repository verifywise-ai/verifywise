/**
 * Step 3 of the nightly locked log copy (RFI gap B4b), run only after the
 * upload succeeded:
 *
 *   node dist/scripts/recordLogExport.js --manifest <path>
 *
 * advances ai_gateway_log_exports from the run's manifest. When a step
 * failed instead:
 *
 *   node dist/scripts/recordLogExport.js --failed <step>
 *
 * with <step> one of export, upload, verify_upload, record, records the
 * attempt and that step's fixed message (any other value: "The copy failed")
 * on every organization and log type, without moving progress. Exits non-zero with a short message on failure.
 */
import { sequelize } from "../database/db";
import { recordLogExport } from "../services/logExport/recordLogExport.service";
import { shortError } from "../services/logExport/format";

function argValue(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const manifestPath = argValue(argv, "--manifest") ?? "";
  const failed = argv.includes("--failed") ? (argValue(argv, "--failed") ?? "") : undefined;
  if (!manifestPath && failed === undefined) {
    process.stderr.write(
      "usage: recordLogExport --manifest <path> | --failed <export|upload|verify_upload|record>\n",
    );
    return 2;
  }
  try {
    await recordLogExport({ manifestPath, error: failed });
    process.stdout.write(failed === undefined ? "recorded the copy\n" : "recorded the failure\n");
    return 0;
  } catch (err) {
    // Our own checks (manifest unreadable or invalid) carry safe messages;
    // anything else (database errors) is named by class only.
    const message =
      err instanceof Error && err.message.startsWith("manifest")
        ? `record failed: ${err.message}`
        : shortError("record failed", err);
    process.stderr.write(`${message}\n`);
    return 1;
  } finally {
    await sequelize.close().catch(() => undefined);
  }
}

if (require.main === module) {
  main().then((code) => process.exit(code));
}
