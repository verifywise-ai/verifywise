jest.setTimeout(60000);

import { authenticator } from "otplib";
import { activateTotp, getUserMfaRecord } from "../../utils/mfaRepository.utils";
import { encrypt } from "../../utils/encryption.utils";
import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import { createTestApp, testRequest } from "./setup";

const PASSWORD = "Password123!";

async function signedIn() {
  const orgId = await createTestOrganization();
  const userId = await createTestUser(orgId, 1, `mfa-${Date.now()}@test.com`, PASSWORD);
  const app = await createTestApp({
    bypassAuth: true,
    mockUser: { userId, organizationId: orgId, role: "Admin" },
  });
  return { userId, request: testRequest(app) };
}

async function enable(request: Awaited<ReturnType<typeof signedIn>>["request"]) {
  const enroll = await request.post("/api/users/mfa/enroll");
  expect(enroll.status).toBe(200);
  const secret = enroll.body.data.secret as string;
  const verify = await request
    .post("/api/users/mfa/verify")
    .send({ code: authenticator.generate(secret) });
  expect(verify.status).toBe(200);
  return verify.body.data.recoveryCodes as string[];
}

describe("Enrolling again in MFA", () => {
  afterEach(async () => {
    await cleanupDatabase();
  });

  it("leaves the secret and recovery codes unchanged with only a session", async () => {
    const { userId, request } = await signedIn();
    await enable(request);
    const before = await getUserMfaRecord(userId);

    const enroll = await request.post("/api/users/mfa/enroll");
    expect(enroll.status).toBe(400);
    expect(await getUserMfaRecord(userId)).toEqual(before);

    // A secret left pending on an enabled account cannot be confirmed either.
    const secret = authenticator.generateSecret();
    await sequelize.query(
      `UPDATE users SET totp_pending_secret_encrypted = :pending WHERE id = :userId`,
      { replacements: { userId, pending: encrypt(secret) } },
    );
    const verify = await request
      .post("/api/users/mfa/verify")
      .send({ code: authenticator.generate(secret) });
    expect(verify.status).toBe(400);
    // Nor by a confirmation that read the account before MFA was enabled.
    expect(await activateTotp(userId, encrypt(secret), "[]", 1)).toBe(false);

    const after = await getUserMfaRecord(userId);
    expect(after?.totp_secret_encrypted).toBe(before?.totp_secret_encrypted);
    expect(after?.totp_recovery_codes).toBe(before?.totp_recovery_codes);
  });

  it("still allows disable and then enable", async () => {
    const { userId, request } = await signedIn();
    const [recoveryCode] = await enable(request);
    const before = await getUserMfaRecord(userId);

    const disable = await request
      .post("/api/users/mfa/disable")
      .send({ password: PASSWORD, code: recoveryCode });
    expect(disable.status).toBe(200);

    await enable(request);
    const after = await getUserMfaRecord(userId);
    expect(after?.totp_enabled).toBe(true);
    expect(after?.totp_secret_encrypted).not.toBe(before?.totp_secret_encrypted);
  });
});
