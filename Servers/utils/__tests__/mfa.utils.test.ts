import { describe, it, expect } from "@jest/globals";
import {
  buildOtpAuthUrl,
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpSecret,
  getMfaPolicy,
  isAdminMfaOverdue,
  normalizeRecoveryCode,
  normalizeTotpCode,
  verifyTotpStep,
} from "../mfa.utils";

// RFC 6238 Appendix B: Base32 of ASCII "12345678901234567890".
// Public test vector, not a credential.
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // nosemgrep: generic.secrets.security.detected-generic-secret.detected-generic-secret

describe("mfa.utils", () => {
  it("verifies RFC 6238 T=59s vector (287082) and returns its timestep", () => {
    expect(verifyTotpStep(RFC_SECRET, "287082", 59_000)).toBe(1);
  });

  it("allows one step of clock drift and rejects codes outside the window", () => {
    // Step 1 code is valid at step 0, 1, and 2 (59s + 30s = 89s), not step 3 (119s).
    expect(verifyTotpStep(RFC_SECRET, "287082", 10_000)).toBe(1);
    expect(verifyTotpStep(RFC_SECRET, "287082", 89_000)).toBe(1);
    expect(verifyTotpStep(RFC_SECRET, "287082", 119_000)).toBeNull();
  });

  it("fails closed on a malformed stored secret", () => {
    expect(verifyTotpStep("not-valid-base32!", "123456", 59_000)).toBeNull();
  });

  it("generates secrets and otpauth URLs without exposing secrets in labels", () => {
    const secret = generateTotpSecret();
    expect(secret.length).toBeGreaterThanOrEqual(16);
    const url = buildOtpAuthUrl("admin@example.com", secret);
    expect(url).toContain("otpauth://totp/");
    expect(url).toContain("issuer=VerifyWise");
    expect(url).toContain(`secret=${secret}`);
  });

  it("normalizes TOTP and recovery codes", () => {
    expect(normalizeTotpCode(" 123 456 ")).toBe("123456");
    expect(normalizeTotpCode("12345")).toBeNull();
    expect(normalizeTotpCode(123456)).toBeNull();
    expect(normalizeRecoveryCode("abcd-efgh")).toBe("ABCD-EFGH");
    expect(normalizeRecoveryCode("ABCDEFG0")).toBeNull(); // ambiguous 0 excluded
  });

  it("consumes a recovery code only once", async () => {
    const { plain, hashes } = await generateRecoveryCodes(3);
    expect(plain).toHaveLength(3);
    const code = plain[1];
    const first = await consumeRecoveryCode(
      code.toLowerCase().replace("-", ""),
      JSON.stringify(hashes),
    );
    expect(first).not.toBeNull();
    expect(first!.remainingHashes).toHaveLength(2);
    const second = await consumeRecoveryCode(code, JSON.stringify(first!.remainingHashes));
    expect(second).toBeNull();
  });

  it("enforces Admin MFA only when enabled and past the grace period", () => {
    const start = new Date("2026-12-01T00:00:00Z");
    const overdueNow = start.getTime() + 8 * 24 * 60 * 60 * 1000;
    const enabled = getMfaPolicy({ MFA_ENFORCEMENT_ENABLED: "true" } as NodeJS.ProcessEnv);
    const disabled = getMfaPolicy({} as NodeJS.ProcessEnv);

    expect(isAdminMfaOverdue(true, false, start, enabled, overdueNow)).toBe(true);
    expect(isAdminMfaOverdue(true, true, start, enabled, overdueNow)).toBe(false);
    expect(isAdminMfaOverdue(false, false, start, enabled, overdueNow)).toBe(false);
    expect(isAdminMfaOverdue(true, false, null, enabled, overdueNow)).toBe(false);
    expect(isAdminMfaOverdue(true, false, start, disabled, overdueNow)).toBe(false);
  });

  it("falls back to the 7-day grace period when the setting is unset or blank", () => {
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    expect(getMfaPolicy({} as NodeJS.ProcessEnv).gracePeriodMs).toBe(sevenDays);
    expect(
      getMfaPolicy({ MFA_ENFORCEMENT_GRACE_DAYS: "" } as NodeJS.ProcessEnv).gracePeriodMs,
    ).toBe(sevenDays);
    expect(
      getMfaPolicy({ MFA_ENFORCEMENT_GRACE_DAYS: "  " } as NodeJS.ProcessEnv).gracePeriodMs,
    ).toBe(sevenDays);
    expect(
      getMfaPolicy({ MFA_ENFORCEMENT_GRACE_DAYS: "0" } as NodeJS.ProcessEnv).gracePeriodMs,
    ).toBe(0);
  });
});
