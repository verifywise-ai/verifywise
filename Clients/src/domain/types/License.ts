/**
 * License state of a deployment, from GET /api/v1/license.
 * See Servers/services/license/deploymentLicense.service.ts for what each status means.
 */
export type LicenseStatusName = "cloud" | "unlicensed" | "licensed" | "expired" | "invalid";

/**
 * Who installs and removes the license: super admins; organization admins on a
 * deployment with no super admin and one organization; nobody ("none") on a
 * deployment with no super admin and several organizations.
 */
export type LicenseManager = "super_admin" | "organization_admin" | "none";

export interface LicenseStatus {
  status: LicenseStatusName;
  licensee: string | null;
  plan: string | null;
  seats: number | null;
  expires_at: string | null;
  license_id: string | null;
  uploaded_at: string | null;
  managed_by: LicenseManager;
  /** Whether the signed-in user may install or remove the license. */
  can_manage: boolean;
  /** The VerifyWise-hosted service: its customers always get status "cloud" and never see the badge. */
  cloud: boolean;
}
