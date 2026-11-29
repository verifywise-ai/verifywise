import type { Request } from "express";
import { countSuperAdmins } from "../../utils/superAdmin.utils";
import { requestHasPermission } from "../../utils/rolePermissions.utils";

/**
 * Who may install or remove the deployment license.
 *
 * - super_admin: the normal case. Every install method seeds a super admin on
 *   a fresh database (SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD), and a license
 *   covers the whole deployment, so it is theirs to manage.
 * - organization_admin: the deployment has no super admin. That happens on
 *   installs that already had organizations when they upgraded past the
 *   2026-03-26 super admin migration without SUPERADMIN_* set: the migration
 *   only requires them on an empty database, and a super admin cannot be
 *   granted afterwards without one. Holders of organization.admin manage the
 *   license there instead, so those deployments can still be licensed.
 */
export type LicenseManager = "super_admin" | "organization_admin";

export async function getLicenseManager(): Promise<LicenseManager> {
  return (await countSuperAdmins()) > 0 ? "super_admin" : "organization_admin";
}

/** Whether the signed-in user may install or remove the license. */
export async function canManageLicense(req: Request, manager?: LicenseManager): Promise<boolean> {
  if (req.isSuperAdmin) return true;
  if (!req.role || !req.organizationId) return false;
  if ((manager ?? (await getLicenseManager())) !== "organization_admin") return false;
  return requestHasPermission(req, "organization.admin");
}
