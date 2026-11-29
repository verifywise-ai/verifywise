/**
 * Issues a signed VerifyWise license file for a self-hosted customer.
 *
 *   npm run license:issue -- --licensee "Acme Corp" --plan Enterprise --days 365 \
 *     [--seats 50] [--out acme.vwlicense] [--key ~/.verifywise-license/license-signing-key.pem]
 *
 * The signing key is the Ed25519 private key whose public half is listed in
 * services/license/licenseVerifier.ts. It is read from --key, else from
 * VW_LICENSE_SIGNING_KEY_PATH. It must never be committed or shipped to a
 * deployment: whoever holds it can mint licenses.
 *
 * The output is verified with the server's own verifier before it is written,
 * so a file this script produces is one the product will accept.
 */
import { createPrivateKey, randomUUID, sign } from "crypto";
import { readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { resolve } from "path";
import {
  LICENSE_FORMAT_VERSION,
  verifyLicenseToken,
  type LicensePayload,
} from "../../services/license/licenseVerifier";

const usage = `Usage: npm run license:issue -- --licensee "<org>" --plan <plan> --days <n> [--seats <n>] [--out <file>] [--key <pem>]`;

const fail = (message: string): never => {
  console.error(`${message}\n${usage}`);
  process.exit(1);
};

const parseArgs = (argv: string[]): Record<string, string> => {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (!flag.startsWith("--")) fail(`Unexpected argument: ${flag}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) fail(`Missing value for ${flag}`);
    args[flag.slice(2)] = value;
    i += 1;
  }
  return args;
};

const expandHome = (p: string) =>
  p.startsWith("~/") ? resolve(homedir(), p.slice(2)) : resolve(p);

const args = parseArgs(process.argv.slice(2));
const licensee = args.licensee?.trim() || fail("--licensee is required");
const plan = args.plan?.trim() || fail("--plan is required");
const days = Number(args.days);
if (!Number.isInteger(days) || days < 1 || days > 3660)
  fail("--days must be a whole number from 1 to 3660");
let seats: number | null = null;
if (args.seats !== undefined) {
  seats = Number(args.seats);
  if (!Number.isInteger(seats) || seats < 1) fail("--seats must be a positive whole number");
}
const keyPath =
  args.key ??
  process.env.VW_LICENSE_SIGNING_KEY_PATH ??
  fail("Pass --key or set VW_LICENSE_SIGNING_KEY_PATH");

const issuedAt = new Date();
const payload: LicensePayload = {
  v: LICENSE_FORMAT_VERSION,
  lid: randomUUID(),
  licensee,
  plan,
  seats,
  issued_at: issuedAt.toISOString(),
  expires_at: new Date(issuedAt.getTime() + days * 24 * 60 * 60 * 1000).toISOString(),
};

const privateKey = createPrivateKey(readFileSync(expandHome(keyPath)));
const payloadSegment = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
const signature = sign(null, Buffer.from(payloadSegment, "utf8"), privateKey).toString("base64url");
const token = `${payloadSegment}.${signature}`;

const check = verifyLicenseToken(token);
if (!check.valid) {
  fail(
    `The signed license does not verify (${check.reason}). Is --key the key listed in licenseVerifier.ts?`,
  );
}

const slug =
  licensee
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "license";
const out = resolve(args.out ?? `${slug}.vwlicense`);
writeFileSync(out, `${token}\n`, { mode: 0o600 });
console.log(`License ${payload.lid} for ${licensee} (${plan}), expires ${payload.expires_at}`);
console.log(`Written to ${out}`);
