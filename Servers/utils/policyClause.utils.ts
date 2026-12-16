/**
 * Policy clause queries (policy_clauses) and the reads of the items a clause
 * links to. Every query is filtered by organization_id.
 *
 * The AI Gateway tables (ai_gateway_guardrails, ai_gateway_guardrail_logs,
 * ai_gateway_mcp_agent_keys) are created by the gateway's own migrations in
 * the same database, so a deployment or test database may not have them, or
 * may have an older version of them. Their reads check the table with
 * to_regclass first (as utils/dataRetention.utils.ts does) and run in a
 * savepoint when a request transaction is open, so a failed read never aborts
 * the caller's transaction: the item then reads as not found ("Written only").
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { asyncLocalStorage } from "./context/context";
import { runInSavepoint } from "../config/changeHistory.config";
import logger from "./logger/fileLogger";
import {
  GuardrailActivity,
  PolicyClauseLinkTarget,
  PolicyClauseLinkType,
  POLICY_CLAUSE_LINK_TYPES,
} from "./policyClauseStatus.utils";

export interface PolicyClauseRow {
  id: number;
  organization_id: number;
  policy_id: number;
  text: string;
  link_type: PolicyClauseLinkType | null;
  link_id: number | null;
  position: number;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

/** Upper bound on picker options per type. */
export const POLICY_CLAUSE_OPTIONS_LIMIT = 500;

const GATEWAY_TABLES: Partial<Record<PolicyClauseLinkType, string>> = {
  ai_gateway_guardrail: "ai_gateway_guardrails",
  agent_control_key: "ai_gateway_mcp_agent_keys",
};
const GUARDRAIL_LOGS_TABLE = "ai_gateway_guardrail_logs";

/**
 * Columns read per type. An Agent Control key counts as on only while it is
 * active, not revoked and not expired.
 */
const TARGET_SELECTS: Record<PolicyClauseLinkType, string> = {
  ai_gateway_guardrail: `SELECT id, name, is_active, action, guardrail_type
     FROM ai_gateway_guardrails WHERE organization_id = :organizationId`,
  agent_control_key: `SELECT id, name, enforcement_mode,
       (is_active AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())) AS is_active
     FROM ai_gateway_mcp_agent_keys WHERE organization_id = :organizationId`,
  shadow_ai_rule: `SELECT id, name, is_active
     FROM shadow_ai_rules WHERE organization_id = :organizationId`,
  approval_workflow: `SELECT id, workflow_title AS name, is_active
     FROM approval_workflows WHERE organization_id = :organizationId`,
  training: `SELECT id, training_name AS name
     FROM trainingregistar WHERE organization_id = :organizationId`,
};

/** Whether a table exists in this database (resolved through search_path). */
export async function tableExists(table: string, transaction?: Transaction): Promise<boolean> {
  const rows = (await sequelize.query(`SELECT to_regclass(:table) AS reg`, {
    replacements: { table },
    type: QueryTypes.SELECT,
    transaction,
  })) as { reg: string | null }[];
  return Boolean(rows[0]?.reg);
}

/**
 * Runs a SELECT on a table this service does not own. Returns null when the
 * table does not exist or the read fails (an older table without a column,
 * no privilege). It runs in `transaction` when given (a write's own
 * transaction, which holds the policy lock), else in the request's
 * transaction when one is open, and then in a savepoint, so a failed read
 * never aborts that transaction.
 */
export async function selectFromOptionalTable<T>(
  table: string,
  sql: string,
  replacements: Record<string, unknown>,
  explicitTransaction?: Transaction,
): Promise<T[] | null> {
  const transaction =
    explicitTransaction ?? (asyncLocalStorage.getStore()?.transaction as Transaction | undefined);
  if (!(await tableExists(table, transaction))) return null;
  try {
    return await runInSavepoint(
      async () =>
        (await sequelize.query(sql, {
          replacements,
          type: QueryTypes.SELECT,
          transaction,
        })) as T[],
      transaction,
      "optional_table_read",
    );
  } catch (error) {
    logger.warn(`[policy_clauses] could not read ${table}: ${(error as Error).message}`);
    return null;
  }
}

const toTarget = (row: Record<string, unknown>): PolicyClauseLinkTarget => ({
  id: Number(row.id),
  name: String(row.name ?? ""),
  is_active: row.is_active === undefined ? undefined : Boolean(row.is_active),
  action: (row.action as string | null | undefined) ?? undefined,
  guardrail_type: (row.guardrail_type as string | null | undefined) ?? undefined,
  enforcement_mode: (row.enforcement_mode as string | null | undefined) ?? undefined,
});

/**
 * The items of one type, by id or (ids null) the first options by name.
 * null when the type's table cannot be read. `transaction` is passed by a
 * write that holds the policy lock, so the read uses that connection.
 */
async function selectTargets(
  linkType: PolicyClauseLinkType,
  organizationId: number,
  ids: number[] | null,
  transaction?: Transaction,
): Promise<PolicyClauseLinkTarget[] | null> {
  const filter = ids ? " AND id IN (:ids)" : "";
  const order = ids ? "" : ` ORDER BY name, id LIMIT ${POLICY_CLAUSE_OPTIONS_LIMIT}`;
  const sql = `SELECT * FROM (${TARGET_SELECTS[linkType]}${filter}) t${order}`;
  const replacements = ids ? { organizationId, ids } : { organizationId };
  const gatewayTable = GATEWAY_TABLES[linkType];
  const rows = gatewayTable
    ? await selectFromOptionalTable<Record<string, unknown>>(
        gatewayTable,
        sql,
        replacements,
        transaction,
      )
    : ((await sequelize.query(sql, {
        replacements,
        type: QueryTypes.SELECT,
        transaction,
      })) as Record<string, unknown>[]);
  return rows ? rows.map(toTarget) : null;
}

/** Key of a link in the maps below. */
export const linkKey = (linkType: string, linkId: number): string => `${linkType}:${linkId}`;

export interface PolicyClauseTargets {
  /** The linked items that exist in the organization, keyed by linkKey. */
  found: Map<string, PolicyClauseLinkTarget>;
  /** Types whose table could not be read: their links are unknown, not gone. */
  unavailable: Set<PolicyClauseLinkType>;
}

/**
 * The linked items of these links. A link whose item is missing has no entry
 * in `found`; a link whose table cannot be read has its type in `unavailable`.
 */
export async function getPolicyClauseTargetsQuery(
  organizationId: number,
  links: Array<{ link_type: string | null; link_id: number | null }>,
): Promise<PolicyClauseTargets> {
  const idsByType = new Map<PolicyClauseLinkType, Set<number>>();
  for (const { link_type, link_id } of links) {
    if (!link_type || link_id == null) continue;
    if (!(POLICY_CLAUSE_LINK_TYPES as readonly string[]).includes(link_type)) continue;
    const type = link_type as PolicyClauseLinkType;
    if (!idsByType.has(type)) idsByType.set(type, new Set());
    idsByType.get(type)!.add(Number(link_id));
  }

  const found = new Map<string, PolicyClauseLinkTarget>();
  const unavailable = new Set<PolicyClauseLinkType>();
  for (const [type, ids] of idsByType) {
    const targets = await selectTargets(type, organizationId, [...ids]);
    if (targets === null) unavailable.add(type);
    for (const target of targets ?? []) found.set(linkKey(type, target.id), target);
  }
  return { found, unavailable };
}

/**
 * One linked item in the organization, or null. A write that holds the
 * policy lock passes its transaction so the read does not wait on a second
 * pool connection.
 */
export async function getPolicyClauseTargetQuery(
  organizationId: number,
  linkType: PolicyClauseLinkType,
  linkId: number,
  transaction?: Transaction,
): Promise<PolicyClauseLinkTarget | null> {
  const targets = await selectTargets(linkType, organizationId, [linkId], transaction);
  return targets?.[0] ?? null;
}

/**
 * Picker options for one type: the organization's items, by name. null when
 * the type's table cannot be read in this deployment.
 */
export async function getPolicyClauseLinkOptionsQuery(
  organizationId: number,
  linkType: PolicyClauseLinkType,
): Promise<PolicyClauseLinkTarget[] | null> {
  return selectTargets(linkType, organizationId, null);
}

/**
 * Masked and blocked detections per guardrail in the last 30 days, from the
 * gateway's guardrail logs (action_taken 'masked' / 'blocked', as the
 * gateway's own guardrail stats count them). null when the logs cannot be read.
 */
export async function getGuardrailActivityQuery(
  organizationId: number,
  guardrailIds: number[],
): Promise<Map<number, GuardrailActivity> | null> {
  if (guardrailIds.length === 0) return new Map();
  const rows = await selectFromOptionalTable<{
    guardrail_id: number;
    masked: string | number;
    blocked: string | number;
  }>(
    GUARDRAIL_LOGS_TABLE,
    `SELECT guardrail_id,
            COUNT(*) FILTER (WHERE action_taken = 'masked') AS masked,
            COUNT(*) FILTER (WHERE action_taken = 'blocked') AS blocked
       FROM ai_gateway_guardrail_logs
      WHERE organization_id = :organizationId
        AND guardrail_id IN (:guardrailIds)
        AND created_at >= NOW() - INTERVAL '30 days'
      GROUP BY guardrail_id`,
    { organizationId, guardrailIds },
  );
  if (!rows) return null;
  const activity = new Map<number, GuardrailActivity>();
  for (const id of guardrailIds) activity.set(id, { masked: 0, blocked: 0 });
  for (const row of rows) {
    activity.set(Number(row.guardrail_id), {
      masked: Number(row.masked),
      blocked: Number(row.blocked),
    });
  }
  return activity;
}

const CLAUSE_COLUMNS = `id, organization_id, policy_id, text, link_type, link_id, position,
  created_by, created_at, updated_at`;

export async function getPolicyClausesQuery(
  organizationId: number,
  policyId: number,
  transaction?: Transaction,
): Promise<PolicyClauseRow[]> {
  return (await sequelize.query(
    `SELECT ${CLAUSE_COLUMNS} FROM policy_clauses
      WHERE organization_id = :organizationId AND policy_id = :policyId
      ORDER BY position, id`,
    { replacements: { organizationId, policyId }, type: QueryTypes.SELECT, transaction },
  )) as PolicyClauseRow[];
}

/** Every clause link in the organization, for the policy list counts. */
export async function getOrganizationClauseLinksQuery(
  organizationId: number,
): Promise<
  Array<{ policy_id: number; link_type: PolicyClauseLinkType | null; link_id: number | null }>
> {
  return (await sequelize.query(
    `SELECT pc.policy_id, pc.link_type, pc.link_id
       FROM policy_clauses pc
       JOIN policy_manager pm
         ON pm.id = pc.policy_id AND pm.organization_id = pc.organization_id
      WHERE pc.organization_id = :organizationId`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  )) as Array<{
    policy_id: number;
    link_type: PolicyClauseLinkType | null;
    link_id: number | null;
  }>;
}

export async function getPolicyClauseByIdQuery(
  organizationId: number,
  policyId: number,
  clauseId: number,
  transaction?: Transaction,
): Promise<PolicyClauseRow | null> {
  const rows = (await sequelize.query(
    `SELECT ${CLAUSE_COLUMNS} FROM policy_clauses
      WHERE organization_id = :organizationId AND policy_id = :policyId AND id = :clauseId`,
    {
      replacements: { organizationId, policyId, clauseId },
      type: QueryTypes.SELECT,
      transaction,
    },
  )) as PolicyClauseRow[];
  return rows[0] ?? null;
}

export async function countPolicyClausesQuery(
  organizationId: number,
  policyId: number,
  transaction?: Transaction,
): Promise<number> {
  const rows = (await sequelize.query(
    `SELECT COUNT(*)::int AS count FROM policy_clauses
      WHERE organization_id = :organizationId AND policy_id = :policyId`,
    { replacements: { organizationId, policyId }, type: QueryTypes.SELECT, transaction },
  )) as { count: number }[];
  return Number(rows[0]?.count ?? 0);
}

export async function insertPolicyClauseQuery(
  params: {
    organizationId: number;
    policyId: number;
    text: string;
    linkType: PolicyClauseLinkType | null;
    linkId: number | null;
    createdBy: number;
  },
  transaction: Transaction,
): Promise<PolicyClauseRow> {
  const rows = (await sequelize.query(
    `INSERT INTO policy_clauses
       (organization_id, policy_id, text, link_type, link_id, position, created_by)
     VALUES (
       :organizationId, :policyId, :text, :linkType, :linkId,
       COALESCE((SELECT MAX(position) + 1 FROM policy_clauses
                  WHERE organization_id = :organizationId AND policy_id = :policyId), 0),
       :createdBy
     )
     RETURNING ${CLAUSE_COLUMNS}`,
    { replacements: params, type: QueryTypes.SELECT, transaction },
  )) as PolicyClauseRow[];
  return rows[0];
}

export async function updatePolicyClauseQuery(
  params: {
    organizationId: number;
    policyId: number;
    clauseId: number;
    text: string;
    linkType: PolicyClauseLinkType | null;
    linkId: number | null;
  },
  transaction: Transaction,
): Promise<PolicyClauseRow | null> {
  const rows = (await sequelize.query(
    `UPDATE policy_clauses
        SET text = :text, link_type = :linkType, link_id = :linkId, updated_at = NOW()
      WHERE organization_id = :organizationId AND policy_id = :policyId AND id = :clauseId
      RETURNING ${CLAUSE_COLUMNS}`,
    { replacements: params, type: QueryTypes.SELECT, transaction },
  )) as PolicyClauseRow[];
  return rows[0] ?? null;
}

export async function deletePolicyClauseQuery(
  organizationId: number,
  policyId: number,
  clauseId: number,
  transaction: Transaction,
): Promise<boolean> {
  const rows = (await sequelize.query(
    `DELETE FROM policy_clauses
      WHERE organization_id = :organizationId AND policy_id = :policyId AND id = :clauseId
      RETURNING id`,
    { replacements: { organizationId, policyId, clauseId }, type: QueryTypes.SELECT, transaction },
  )) as { id: number }[];
  return rows.length > 0;
}
