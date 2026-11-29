import type { Request } from "express";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { countSuperAdmins } from "../../utils/superAdmin.utils";
import { requestHasPermission } from "../../utils/rolePermissions.utils";
import { isCloudDeployment } from "./deploymentLicense.service";

/**
 * Who may install or remove the deployment license.
 *
 * - super_admin: the normal case. Every install method seeds a super admin on
 *   a fresh database (SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD), and a license
 *   covers the whole deployment, so it is theirs to manage.
 * - organization_admin: no super admin and exactly one organization. That is
 *   an install that already had its organization when it upgraded past the
 *   2026-03-26 super admin migration without SUPERADMIN_* set: the migration
 *   only requires them on an empty database, and a super admin cannot be
 *   granted afterwards without one. Before that date the multi-tenancy gate
 *   allowed one organization per self-hosted install, so this covers nearly
 *   all of them. With one organization, its admins act for the whole
 *   deployment, so holders of organization.admin manage the license.
 * - none: no super admin and several organizations (or none). An organization
 *   admin there would change the license for every other organization, so
 *   nobody can manage it from the app; a super admin has to be set up first.
 *
 * On the hosted service (VERIFYWISE_CLOUD=true) only super admins manage it:
 * the organizations there are customers, and none may touch the license that
 * covers all of them, even if the service ever ran with a single organization.
 */
export type LicenseManager = "super_admin" | "organization_admin" | "none";

const countOrganizations = async (): Promise<number> => {
  const [row] = await sequelize.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM organizations`,
    { type: QueryTypes.SELECT },
  );
  return parseInt(row?.count ?? "0", 10);
};

export async function getLicenseManager(): Promise<LicenseManager> {
  if ((await countSuperAdmins()) > 0) return "super_admin";
  if (isCloudDeployment()) return "none";
  return (await countOrganizations()) === 1 ? "organization_admin" : "none";
}

/** Whether the signed-in user may install or remove the license. */
export async function canManageLicense(req: Request, manager?: LicenseManager): Promise<boolean> {
  if (req.isSuperAdmin) return true;
  if (!req.role || !req.organizationId) return false;
  if ((manager ?? (await getLicenseManager())) !== "organization_admin") return false;
  return requestHasPermission(req, "organization.admin");
}
