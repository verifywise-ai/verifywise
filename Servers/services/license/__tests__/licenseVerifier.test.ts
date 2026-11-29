import { generateKeyPairSync, sign, type KeyObject } from "crypto";
import {
  LICENSE_FORMAT_VERSION,
  verifyLicenseToken,
  type LicensePayload,
} from "../licenseVerifier";
import { toLicenseStatus } from "../deploymentLicense.service";

jest.mock("../../../database/db", () => ({ sequelize: { query: jest.fn() } }));

const NOW = new Date("2026-11-28T12:00:00Z");

const keyPair = () => generateKeyPairSync("ed25519");
const { privateKey, publicKey } = keyPair();

const basePayload = (overrides: Partial<LicensePayload> = {}): LicensePayload => ({
  v: LICENSE_FORMAT_VERSION,
  lid: "4f1c8d2e-0000-4000-8000-000000000001",
  licensee: "Acme Corp",
  plan: "Enterprise",
  seats: 50,
  issued_at: "2026-11-01T00:00:00.000Z",
  expires_at: "2027-11-01T00:00:00.000Z",
  ...overrides,
});

const signToken = (payload: unknown, key: KeyObject = privateKey): string => {
  const segment = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = sign(null, Buffer.from(segment, "utf8"), key).toString("base64url");
  return `${segment}.${signature}`;
};

const verify = (token: string) => verifyLicenseToken(token, { now: NOW, keys: [publicKey] });

describe("verifyLicenseToken", () => {
  it("accepts a license signed by a trusted key", () => {
    const result = verify(signToken(basePayload()));
    expect(result).toEqual({ valid: true, payload: basePayload() });
  });

  it("accepts the token with surrounding whitespace, as read from a file", () => {
    expect(verify(`\n  ${signToken(basePayload())}\n`).valid).toBe(true);
  });

  it("accepts unlimited seats", () => {
    expect(verify(signToken(basePayload({ seats: null }))).valid).toBe(true);
  });

  it("refuses a license signed by another key", () => {
    const other = keyPair();
    expect(verify(signToken(basePayload(), other.privateKey))).toEqual({
      valid: false,
      reason: "bad_signature",
    });
  });

  it("refuses a token whose payload was edited after signing", () => {
    const [, signature] = signToken(basePayload()).split(".");
    const forged = Buffer.from(
      JSON.stringify(basePayload({ expires_at: "2099-01-01T00:00:00.000Z" })),
    ).toString("base64url");
    expect(verify(`${forged}.${signature}`)).toEqual({ valid: false, reason: "bad_signature" });
  });

  it("trusts only the compiled-in key when no keys are passed", () => {
    expect(verifyLicenseToken(signToken(basePayload()), { now: NOW }).valid).toBe(false);
  });

  it("reports an expired license with its payload", () => {
    const payload = basePayload({ expires_at: "2026-11-28T11:59:59.000Z" });
    expect(verify(signToken(payload))).toEqual({ valid: false, reason: "expired", payload });
  });

  it("reports an unknown format version", () => {
    const payload = basePayload({ v: 2 });
    expect(verify(signToken(payload))).toEqual({
      valid: false,
      reason: "unsupported_version",
      payload,
    });
  });

  it.each([
    ["empty", ""],
    ["no separator", "abc"],
    ["three parts", "a.b.c"],
    ["short signature", `${Buffer.from("{}").toString("base64url")}.AAAA`],
    ["oversized", "a".repeat(9000)],
  ])("refuses a malformed token (%s)", (_label, token) => {
    expect(verify(token)).toEqual({ valid: false, reason: "malformed" });
  });

  it.each([
    ["missing licensee", { licensee: "" }],
    ["bad expiry", { expires_at: "not a date" }],
    ["zero seats", { seats: 0 }],
    ["fractional seats", { seats: 1.5 }],
  ])("refuses a signed payload with invalid fields (%s)", (_label, overrides) => {
    const payload = { ...basePayload(), ...overrides };
    expect(verify(signToken(payload))).toEqual({ valid: false, reason: "malformed" });
  });

  it("refuses a signed payload that is not JSON", () => {
    const segment = Buffer.from("not json").toString("base64url");
    const signature = sign(null, Buffer.from(segment, "utf8"), privateKey).toString("base64url");
    expect(verify(`${segment}.${signature}`)).toEqual({ valid: false, reason: "malformed" });
  });
});

describe("toLicenseStatus", () => {
  const uploadedAt = "2026-11-28T10:00:00.000Z";

  it("maps a valid license to licensed with its details", () => {
    expect(toLicenseStatus({ valid: true, payload: basePayload() }, uploadedAt)).toEqual({
      status: "licensed",
      licensee: "Acme Corp",
      plan: "Enterprise",
      seats: 50,
      expires_at: "2027-11-01T00:00:00.000Z",
      license_id: "4f1c8d2e-0000-4000-8000-000000000001",
      uploaded_at: uploadedAt,
    });
  });

  it("maps an expired license to expired, keeping its details", () => {
    const status = toLicenseStatus(
      { valid: false, reason: "expired", payload: basePayload() },
      uploadedAt,
    );
    expect(status.status).toBe("expired");
    expect(status.licensee).toBe("Acme Corp");
  });

  it("maps a stored token that no longer verifies to invalid, without details", () => {
    expect(toLicenseStatus({ valid: false, reason: "bad_signature" }, uploadedAt)).toEqual({
      status: "invalid",
      licensee: null,
      plan: null,
      seats: null,
      expires_at: null,
      license_id: null,
      uploaded_at: uploadedAt,
    });
  });
});
