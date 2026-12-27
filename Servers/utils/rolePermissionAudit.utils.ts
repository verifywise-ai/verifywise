import type { Transaction } from "sequelize";
import { ROLE_PERMISSIONS } from "../config/rolePermissions.config";
import { appendToAuditLedger } from "./auditLedger.utils";
import { logFailure } from "./logger/logHelper";
import type { CustomRoleOnlyChange } from "./rolePermissions.utils";

/**
 * Record in the audit ledger that a role was given, or lost, a permission no
 * built-in role holds (CUSTOM_ROLE_ONLY_PERMISSIONS). Call it in the
 * transaction that changes the role, before the commit.
 *
 * A grant whose entry cannot be written throws, so the caller rolls it back. A
 * removal goes through all the same, and the missing entry is logged: a broken
 * ledger must not keep anybody's access alive. With the ledger off neither
 * leaves an entry.
 */
export async function recordCustomRoleOnlyChange(
  change: CustomRoleOnlyChange,
  context: {
    userId: number;
    eventType: "Update" | "Delete";
    functionName: string;
    fileName: string;
  },
  transaction: Transaction,
): Promise<void> {
  const { organizationId, roleId, roleName, granted, removed } = change;
  const { userId, eventType, functionName, fileName } = context;
  const append = (description: string) =>
    appendToAuditLedger(
      {
        organizationId,
        entryType: "event_log",
        userId,
        eventType,
        entityType: "role",
        entityId: roleId,
        description,
      },
      transaction,
    );

  for (const key of granted) {
    await append(`Granted "${ROLE_PERMISSIONS[key].description}" to role ${roleName}`);
  }
  for (const key of removed) {
    const description = `Removed "${ROLE_PERMISSIONS[key].description}" from role ${roleName}`;
    try {
      await append(description);
    } catch (error) {
      await logFailure({
        eventType,
        description: `${description}, but the audit ledger entry could not be written`,
        functionName,
        fileName,
        userId,
        organizationId,
        error: error as Error,
      });
    }
  }
}
