/**
 * License state of a deployment, from GET /api/v1/license.
 * See Servers/services/license/deploymentLicense.service.ts for what each status means.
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
