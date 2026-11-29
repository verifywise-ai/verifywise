/**
 * SQL for the super admin activity log (table super_admin_activity).
 *
 * The table is deployment-wide and has no organization_id: only super admins
 * read it, through GET /api/v1/super-admin/activity. target_organization_id is
 * the organization an action touched, kept for display; it is not tenancy.
 * See docs/technical/security/tenant-isolation.md §2.3.
 */

import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";

export type ActivityChannel = "console" | "mcp" | "api_token";

export interface InsertActivityRow {
  actorUserId: number | null;
  action: string;
  targetType: string;
  targetId: number | null;
  targetLabel: string | null;
  organizationId: number | null;
  /** When null, the current name of organizationId is looked up and stored. */
  organizationName: string | null;
  details: Record<string, unknown>;
  channel: ActivityChannel;
}

/**
 * Insert one row. The actor's email and name are copied from users in the same
 * statement, so the row keeps them after the account is deleted.
 */
export async function insertSuperAdminActivityQuery(
  row: InsertActivityRow,
  transaction?: Transaction,
): Promise<void> {
  await sequelize.query(
    `INSERT INTO super_admin_activity (
       actor_user_id, actor_email, actor_name, action, target_type, target_id,
       target_label, target_organization_id, target_organization_name, details, channel
     )
     SELECT :actorUserId, u.email, NULLIF(TRIM(CONCAT(u.name, ' ', u.surname)), ''),
            :action, :targetType, :targetId, :targetLabel, :organizationId,
            COALESCE(CAST(:organizationName AS VARCHAR),
                     (SELECT o.name FROM organizations o WHERE o.id = :organizationId)),
            CAST(:details AS JSONB), :channel
       FROM (SELECT 1) AS one
       LEFT JOIN users u ON u.id = :actorUserId`,
    {
      replacements: {
        actorUserId: row.actorUserId,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        targetLabel: row.targetLabel,
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        details: JSON.stringify(row.details),
        channel: row.channel,
      },
      ...(transaction ? { transaction } : {}),
    },
  );
}

export interface ActivityRow {
  id: string;
  created_at: string;
  actor_user_id: number | null;
  actor_email: string | null;
  actor_name: string | null;
  action: string;
  target_type: string;
  target_id: number | null;
  target_label: string | null;
  target_organization_id: number | null;
  target_organization_name: string | null;
  details: Record<string, unknown>;
  channel: ActivityChannel;
}

export interface ListActivityFilters {
  action?: string;
  actorUserId?: number;
  limit: number;
  offset: number;
}

function whereClause(filters: ListActivityFilters): string {
  const conditions: string[] = [];
  if (filters.action !== undefined) conditions.push("action = :action");
  if (filters.actorUserId !== undefined) conditions.push("actor_user_id = :actorUserId");
  return conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
}

/** One page, newest first, and the total that matches the filters. */
export async function listSuperAdminActivityQuery(
  filters: ListActivityFilters,
): Promise<{ rows: ActivityRow[]; total: number }> {
  const where = whereClause(filters);
  const replacements = {
    action: filters.action ?? null,
    actorUserId: filters.actorUserId ?? null,
    limit: filters.limit,
    offset: filters.offset,
  };

  const rows = await sequelize.query<ActivityRow>(
    `SELECT id, created_at, actor_user_id, actor_email, actor_name, action, target_type,
            target_id, target_label, target_organization_id, target_organization_name,
            details, channel
       FROM super_admin_activity
       ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT :limit OFFSET :offset`,
    { replacements, type: QueryTypes.SELECT },
  );
  const [count] = await sequelize.query<{ total: string }>(
    `SELECT COUNT(*) AS total FROM super_admin_activity ${where}`,
    { replacements, type: QueryTypes.SELECT },
  );

  return { rows, total: Number(count?.total ?? 0) };
}

export interface ActivityActorRow {
  actor_user_id: number;
  actor_email: string | null;
  actor_name: string | null;
}

/** Everyone who has an entry, with the latest name and email recorded for them. */
export async function listSuperAdminActivityActorsQuery(): Promise<ActivityActorRow[]> {
  return sequelize.query<ActivityActorRow>(
    `SELECT actor_user_id, actor_email, actor_name
       FROM (
         SELECT DISTINCT ON (actor_user_id) actor_user_id, actor_email, actor_name
           FROM super_admin_activity
          WHERE actor_user_id IS NOT NULL
          ORDER BY actor_user_id, created_at DESC, id DESC
       ) latest
      ORDER BY COALESCE(actor_name, actor_email), actor_user_id`,
    { type: QueryTypes.SELECT },
  );
}
