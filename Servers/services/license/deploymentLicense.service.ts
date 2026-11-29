import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { verifyLicenseToken, type LicenseVerification } from "./licenseVerifier";

/**
 * The license state of this deployment, as shown to every signed-in user.
 *
 * - cloud: what users who cannot manage the license see on the VerifyWise-hosted
 *   service (VERIFYWISE_CLOUD=true). The hosted service has its own license,
 *   uploaded by its super admin, but its customers never see a license warning,
 *   whatever that license's state (see the controller's statusFor).
 * - unlicensed: self-hosted with no license uploaded; evaluation use only (VCEL §4).
 * - licensed: a valid, unexpired license is installed.
 * - expired: the installed license verified but its expiry has passed.
 * - invalid: the stored token no longer verifies (key rotated, row edited, unknown version).
 */
export type LicenseStatusName = "cloud" | "unlicensed" | "licensed" | "expired" | "invalid";

export interface LicenseStatus {
  status: LicenseStatusName;
  licensee: string | null;
  plan: string | null;
  seats: number | null;
  expires_at: string | null;
  license_id: string | null;
  uploaded_at: string | null;
}

interface StoredLicense {
  license_token: string;
  uploaded_at: string;
}

export const EMPTY_LICENSE_DETAILS = {
  licensee: null,
  plan: null,
  seats: null,
  expires_at: null,
  license_id: null,
  uploaded_at: null,
} as const;

/** True on the VerifyWise-hosted service, whose customers never see the license badge. */
export const isCloudDeployment = (): boolean =>
  (process.env.VERIFYWISE_CLOUD ?? "").trim().toLowerCase() === "true";

const readStoredLicense = async (): Promise<StoredLicense | null> => {
  try {
    const rows = await sequelize.query<StoredLicense>(
      `SELECT license_token, uploaded_at FROM deployment_license WHERE id = 1`,
      { type: QueryTypes.SELECT },
    );
    return rows[0] ?? null;
  } catch (error) {
    // 42P01: the table is missing because migrations have not run yet. Treat
    // that as unlicensed so the app still starts; rethrow anything else.
    if ((error as { original?: { code?: string } })?.original?.code === "42P01") return null;
    throw error;
  }
};

/** Turns a verification result into the status the API returns. */
export const toLicenseStatus = (
  verification: LicenseVerification,
  uploadedAt: string | null,
): LicenseStatus => {
  const payload = verification.payload;
  const details = payload
    ? {
        licensee: payload.licensee,
        plan: payload.plan,
        seats: payload.seats,
        expires_at: payload.expires_at,
        license_id: payload.lid,
        uploaded_at: uploadedAt,
      }
    : { ...EMPTY_LICENSE_DETAILS, uploaded_at: uploadedAt };

  if (verification.valid) return { status: "licensed", ...details };
  if (verification.reason === "expired") return { status: "expired", ...details };
  return { status: "invalid", ...details };
};

export async function getLicenseStatus(now: Date = new Date()): Promise<LicenseStatus> {
  const stored = await readStoredLicense();
  if (!stored) return { status: "unlicensed", ...EMPTY_LICENSE_DETAILS };
  return toLicenseStatus(verifyLicenseToken(stored.license_token, { now }), stored.uploaded_at);
}

/**
 * Verifies and stores a license, replacing any installed one. Only a valid,
 * unexpired license is stored; the verification is returned either way so the
 * caller can say why a file was refused.
 */
export async function installLicense(
  token: string,
  uploadedBy: number | null,
  now: Date = new Date(),
): Promise<LicenseVerification> {
  const verification = verifyLicenseToken(token, { now });
  if (!verification.valid) return verification;
  await sequelize.query(
    `INSERT INTO deployment_license (id, license_token, uploaded_by, uploaded_at)
     VALUES (1, :token, :uploadedBy, NOW())
     ON CONFLICT (id) DO UPDATE SET
       license_token = EXCLUDED.license_token,
       uploaded_by = EXCLUDED.uploaded_by,
       uploaded_at = NOW()`,
    { replacements: { token: token.trim(), uploadedBy }, type: QueryTypes.INSERT },
  );
  return verification;
}

export async function removeLicense(): Promise<void> {
  await sequelize.query(`DELETE FROM deployment_license WHERE id = 1`, {
    type: QueryTypes.DELETE,
  });
}
