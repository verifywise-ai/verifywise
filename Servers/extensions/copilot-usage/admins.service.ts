import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { getRoleById } from "../../utils/roleMap";
import { roleInfoHasPermission } from "../../utils/rolePermissions.utils";

/**
 * The people who may open the Copilot usage pages: current members whose role holds
 * organization.admin. Only they can own a sensitive use or be notified about findings.
 */

export interface CopilotAdmin {
  id: number;
  name: string;
  surname: string;
  email: string;
}

/**
 * The roles in use here that hold organization.admin, custom ones included. Read before a
 * transaction is opened: the role caches load over a connection of their own.
 */
export async function readAdminRoleIds(orgId: number): Promise<number[]> {
  const rows = await sequelize.query<{ role_id: number }>(
    `SELECT DISTINCT role_id FROM organization_members WHERE organization_id = :orgId;`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );
  const ids: number[] = [];
  for (const { role_id: id } of rows) {
    const role = await getRoleById(id);
    if (role && (await roleInfoHasPermission(orgId, role, "organization.admin"))) ids.push(id);
  }
  return ids;
}

/** Whether the member `m` is one of them. Takes the answer of readAdminRoleIds. */
export const IS_ADMIN = `m.role_id = ANY(ARRAY[:adminRoleIds]::int[])`;

/** `adminRoleIds`: the answer of readAdminRoleIds, if the caller has it already. */
export function listAdmins(orgId: number, adminRoleIds?: number[]): Promise<CopilotAdmin[]> {
  return inOrganizationQueryScope(orgId, async () =>
    sequelize.query<CopilotAdmin>(
      `SELECT u.id, u.name, u.surname, u.email
         FROM organization_members m
         JOIN users u ON u.id = m.user_id
        WHERE m.organization_id = :orgId AND ${IS_ADMIN}
        ORDER BY u.name, u.surname, u.id;`,
      {
        replacements: { orgId, adminRoleIds: adminRoleIds ?? (await readAdminRoleIds(orgId)) },
        type: QueryTypes.SELECT,
      },
    ),
  );
}
