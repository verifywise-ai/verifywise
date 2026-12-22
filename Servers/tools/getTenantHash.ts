/**
 * On the CodeQL `js/insufficient-password-hash` alert on `getTenantHash`:
 * -----------------------------------------------------------------------
 * CodeQL's SensitiveNode heuristic classifies the entire return value of
 * `loginWithPassword` as password data. In `user.ctrl.ts`, the login result's
 * `organization.organization_id` (an integer database primary key) flows
 * through `completeOrganizationLogin` -> `generateUserTokens` into
 * `getTenantHash`, where CodeQL reports it as a password hashed with a fast
 * algorithm. No password ever reaches this function: passwords are bcrypt-
 * hashed in the User model, and this hash only derives the public, non-secret
 * trust-center tenant identifier embedded in JWTs.
 *
 * This file is excluded from CodeQL analysis via the `paths-ignore:` block in
 * `.github/workflows/codeql.yml` (see the matching justification comment
 * there). The exclusion can be removed once the shared-schema migration
 * allows this deprecated module to be deleted.
 */
import { createHash } from "crypto";
import { sequelize } from "../database/db";

/**
 * Generates a tenant hash from organization ID
 *
 * @deprecated This function is deprecated for shared-schema multi-tenancy.
 * With the new architecture, use organizationId directly in queries:
 *   - WHERE organization_id = :organizationId
 *   - Instead of: "${getTenantHash(orgId)}".tablename
 *
 * This function is kept temporarily for backward compatibility during migration.
 * It will be removed once all queries are migrated to use organization_id directly.
 *
 * @param organizationId - The organization ID
 * @returns A 10-character alphanumeric hash
 */
export const getTenantHash = (organizationId: number): string => {
  const hash = createHash("sha256").update(organizationId.toString()).digest("base64");
  return hash.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10);
};

/**
 * Reverse lookup: find organization ID from tenant hash.
 * Used by batch jobs that iterate over tenant schemas.
 *
 * @param tenantHash - The tenant hash (10-character alphanumeric)
 * @returns The organization ID, or null if not found
 */
export const getOrganizationIdFromTenantHash = async (
  tenantHash: string,
): Promise<number | null> => {
  const [rows] = await sequelize.query(`SELECT id FROM organizations ORDER BY id`);

  for (const row of rows as { id: number }[]) {
    if (getTenantHash(row.id) === tenantHash) {
      return row.id;
    }
  }

  return null;
};
