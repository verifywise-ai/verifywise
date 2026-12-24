import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { encrypt, decrypt } from "../../utils/encryption.utils";

jest.mock("../../utils/user.utils", () => ({
  getUserByIdQuery: jest.fn(),
}));
jest.mock("../../utils/mfaRepository.utils", () => ({
  getUserMfaRecord: jest.fn(),
  setPendingTotpSecret: jest.fn(),
  activateTotp: jest.fn(),
  clearTotp: jest.fn(),
  replaceRecoveryCodes: jest.fn(),
  spendRecoveryCode: jest.fn(),
  recordTotpStep: jest.fn(),
  ensureTotpGraceStarted: jest.fn(),
}));
jest.mock("../../utils/jwt.utils", () => ({
  getTokenPayload: jest.fn(),
}));

import {
  confirmForcedMfaSetup,
  confirmTotpEnrollment,
  evaluateLoginMfa,
  startForcedMfaSetup,
  startTotpEnrollment,
  verifyMfaLogin,
} from "../mfa.service";
import {
  getUserMfaRecord,
  recordTotpStep,
  spendRecoveryCode,
  setPendingTotpSecret,
  activateTotp,
  ensureTotpGraceStarted,
} from "../../utils/mfaRepository.utils";
import { getTokenPayload } from "../../utils/jwt.utils";
import { getUserByIdQuery } from "../../utils/user.utils";
import { verifyTotpStep } from "../../utils/mfa.utils";

describe("mfa.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("stages an encrypted pending secret on enrollment and activates only after a valid code", async () => {
    (setPendingTotpSecret as jest.Mock).mockResolvedValue(undefined as never);
    const enrollment = (await startTotpEnrollment(7, "admin@example.com"))!;
    const stored = (setPendingTotpSecret as jest.Mock).mock.calls[0][1] as string;
    expect(stored).not.toContain(enrollment.secret);
    expect(decrypt(stored)).toBe(enrollment.secret);

    (getUserMfaRecord as jest.Mock).mockResolvedValue({
      totp_enabled: false,
      totp_pending_secret_encrypted: stored,
    } as never);
    (activateTotp as jest.Mock).mockResolvedValue(true as never);

    const code = "000000"; // invalid code
    expect(await confirmTotpEnrollment(7, code)).toEqual({ status: "invalid_code" });
    expect(activateTotp).not.toHaveBeenCalled();

    // A valid code activates and records its timestep, so it cannot be replayed at login.
    const validCode = (await import("otplib")).authenticator.generate(enrollment.secret);
    const result = await confirmTotpEnrollment(7, validCode);
    expect(result.status).toBe("ok");
    expect(activateTotp).toHaveBeenCalledWith(
      7,
      stored,
      expect.any(String),
      verifyTotpStep(enrollment.secret, validCode),
    );
  });

  it("rejects replay of a TOTP code when recordTotpStep reports a used step", async () => {
    // RFC 6238 Appendix B test vector, not a credential.
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // nosemgrep: generic.secrets.security.detected-generic-secret.detected-generic-secret
    const encrypted = encrypt(secret);
    const nowStep = Math.floor(Date.now() / 30000);
    // Code valid for the current timestep (±0).
    const currentCode = (await import("otplib")).authenticator.generate(secret);
    expect(verifyTotpStep(secret, currentCode)).toBe(nowStep);

    (getTokenPayload as jest.Mock).mockReturnValue({
      id: 7,
      type: "mfa_challenge",
      expire: Date.now() + 60_000,
    });
    (getUserByIdQuery as jest.Mock).mockResolvedValue({ id: 7, email: "a@b.com" });
    (getUserMfaRecord as jest.Mock).mockResolvedValue({
      totp_enabled: true,
      totp_secret_encrypted: encrypted,
      totp_recovery_codes: null,
    });
    (recordTotpStep as jest.Mock).mockResolvedValue(false);

    expect(await verifyMfaLogin("token", currentCode)).toEqual({ status: "invalid_code" });
  });

  it("consumes a single-use recovery code at login", async () => {
    const { plain, hashes } = await import("../../utils/mfa.utils").then((m) =>
      m.generateRecoveryCodes(2),
    );
    (getTokenPayload as jest.Mock).mockReturnValue({
      id: 7,
      type: "mfa_challenge",
      expire: Date.now() + 60_000,
    });
    (getUserByIdQuery as jest.Mock).mockResolvedValue({ id: 7, email: "a@b.com" });
    (getUserMfaRecord as jest.Mock).mockResolvedValue({
      totp_enabled: true,
      totp_secret_encrypted: encrypt("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
      totp_recovery_codes: JSON.stringify(hashes),
    });
    (recordTotpStep as jest.Mock).mockResolvedValue(false);
    (spendRecoveryCode as jest.Mock).mockResolvedValue(true as never);

    const result = await verifyMfaLogin("token", plain[0]);
    expect(result.status).toBe("ok");
    expect(spendRecoveryCode).toHaveBeenCalledWith(7, JSON.stringify(hashes), expect.any(String));
    const savedHashes = JSON.parse((spendRecoveryCode as jest.Mock).mock.calls[0][2] as string);
    expect(savedHashes).toHaveLength(1);
  });

  it("refuses a recovery code another request spent first", async () => {
    const { plain, hashes } = await import("../../utils/mfa.utils").then((m) =>
      m.generateRecoveryCodes(2),
    );
    (getTokenPayload as jest.Mock).mockReturnValue({
      id: 7,
      type: "mfa_challenge",
      expire: Date.now() + 60_000,
    });
    (getUserByIdQuery as jest.Mock).mockResolvedValue({ id: 7, email: "a@b.com" });
    (getUserMfaRecord as jest.Mock).mockResolvedValue({
      totp_enabled: true,
      totp_secret_encrypted: encrypt("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"),
      totp_recovery_codes: JSON.stringify(hashes),
    });
    (recordTotpStep as jest.Mock).mockResolvedValue(false);
    (spendRecoveryCode as jest.Mock).mockResolvedValue(false as never);

    expect(await verifyMfaLogin("token", plain[0])).toEqual({ status: "invalid_code" });
  });

  it("reuses an existing pending secret for forced setup and enforces Admin grace expiry", async () => {
    const pending = encrypt("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    (getTokenPayload as jest.Mock).mockReturnValue({
      id: 1,
      type: "mfa_setup",
      expire: Date.now() + 60_000,
    });
    (getUserByIdQuery as jest.Mock).mockResolvedValue({ id: 1, email: "admin@example.com" });
    (getUserMfaRecord as jest.Mock).mockResolvedValue({
      totp_enabled: false,
      totp_pending_secret_encrypted: pending,
    });
    const started = await startForcedMfaSetup("setup-token");
    expect(started.status).toBe("ok");
    expect(setPendingTotpSecret).not.toHaveBeenCalled();

    // Policy: Admin with expired grace period must set up MFA.
    (getUserMfaRecord as jest.Mock).mockResolvedValue({
      totp_enabled: false,
      totp_grace_started_at: new Date("2026-01-01T00:00:00Z"),
    });
    (ensureTotpGraceStarted as jest.Mock).mockResolvedValue(new Date("2026-01-01T00:00:00Z"));
    const decision = await evaluateLoginMfa(
      { id: 1 } as never,
      [{ role_id: 1, role_name: "Admin" }] as never,
      { adminEnforcementEnabled: true, gracePeriodMs: 1000 },
    );
    expect(decision).toEqual({ action: "setup_required" });
  });

  describe("an account that already has MFA", () => {
    // RFC 6238 Appendix B test vector, not a credential.
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // nosemgrep: generic.secrets.security.detected-generic-secret.detected-generic-secret
    const enabled = {
      totp_enabled: true,
      totp_secret_encrypted: encrypt(secret),
      totp_pending_secret_encrypted: encrypt(secret),
    };
    const validCode = async () => (await import("otplib")).authenticator.generate(secret);

    it("does not stage a new secret", async () => {
      (getUserMfaRecord as jest.Mock).mockResolvedValue(enabled as never);

      expect(await startTotpEnrollment(7, "a@b.com")).toBeNull();
      expect(setPendingTotpSecret).not.toHaveBeenCalled();
    });

    it("does not activate a pending secret, from a session or from a setup token", async () => {
      (getUserMfaRecord as jest.Mock).mockResolvedValue(enabled as never);
      (getTokenPayload as jest.Mock).mockReturnValue({
        id: 7,
        type: "mfa_setup",
        expire: Date.now() + 60_000,
      });
      (getUserByIdQuery as jest.Mock).mockResolvedValue({ id: 7, email: "a@b.com" } as never);
      const code = await validCode();

      expect(await confirmTotpEnrollment(7, code)).toEqual({ status: "already_enabled" });
      expect(await confirmForcedMfaSetup("t", code)).toEqual({ status: "already_enabled" });
      expect(activateTotp).not.toHaveBeenCalled();
    });

    it("reports it when MFA became active while confirming", async () => {
      (getUserMfaRecord as jest.Mock).mockResolvedValue({
        ...enabled,
        totp_enabled: false,
      } as never);
      (activateTotp as jest.Mock).mockResolvedValue(false as never);

      expect(await confirmTotpEnrollment(7, await validCode())).toEqual({
        status: "already_enabled",
      });
    });
  });
});
