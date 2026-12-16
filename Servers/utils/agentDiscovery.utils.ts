import { sequelize } from "../database/db";
import { QueryTypes, Transaction } from "sequelize";
import { INSERT_ROWS_CHUNK } from "./insertRows.utils";

export interface AgentPrimitive {
  id: number;
  source_system: string;
  primitive_type: string;
  external_id: string;
  display_name: string;
  owner_id: string | null;
  permissions: any[];
  permission_categories: string[];
  last_activity: string | null;
  metadata: Record<string, any>;
  review_status: string;
  reviewed_by: number | null;
  reviewed_at: string | null;
  linked_model_inventory_id: number | null;
  linked_project_id: number | null;
  /** Title of the linked use case; set by the list and detail reads only. */
  linked_project_title?: string | null;
  description: string | null;
  is_stale: boolean;
  is_manual: boolean;
  created_at: string;
  updated_at: string;
}

export interface AgentPrimitiveFilters {
  review_status?: string;
  source_system?: string;
  primitive_type?: string;
  is_stale?: boolean;
  search?: string;
}

export interface SyncLogEntry {
  id?: number;
  source_system: string;
  status: string;
  primitives_found: number;
  primitives_created: number;
  primitives_updated: number;
  primitives_stale_flagged: number;
  error_message?: string;
  started_at?: string;
  completed_at?: string;
  triggered_by: string;
}

// ─── Agent Primitives ────────────────────────────────────────────

/** An agent row plus the title of its linked use case (same organization). */
const AGENT_COLUMNS = "ap.*, p.project_title AS linked_project_title";
const AGENT_FROM = `agent_primitives ap
  LEFT JOIN projects p ON p.id = ap.linked_project_id AND p.organization_id = ap.organization_id`;

/**
 * List the organization's agent primitives. Pass `includeOwners` to also attach
 * each agent's owner set as `owner_ids` (one extra grouped query); callers that
 * only read the rows' own columns leave it off.
 */
export const getAllAgentPrimitivesQuery = async (
  organizationId: number,
  filters: AgentPrimitiveFilters = {},
  options: { includeOwners?: boolean } = {},
): Promise<AgentPrimitive[]> => {
  const conditions: string[] = ["ap.organization_id = :organizationId"];
  const replacements: Record<string, any> = { organizationId };

  if (filters.review_status) {
    conditions.push("ap.review_status = :review_status");
    replacements.review_status = filters.review_status;
  }
  if (filters.source_system) {
    conditions.push("ap.source_system = :source_system");
    replacements.source_system = filters.source_system;
  }
  if (filters.primitive_type) {
    conditions.push("ap.primitive_type = :primitive_type");
    replacements.primitive_type = filters.primitive_type;
  }
  if (filters.is_stale !== undefined) {
    conditions.push("ap.is_stale = :is_stale");
    replacements.is_stale = filters.is_stale;
  }
  if (filters.search) {
    conditions.push(
      "(ap.display_name ILIKE :search OR ap.external_id ILIKE :search OR ap.owner_id ILIKE :search)",
    );
    replacements.search = `%${filters.search}%`;
  }

  const whereClause = `WHERE ${conditions.join(" AND ")}`;

  const results = (await sequelize.query(
    `SELECT ${AGENT_COLUMNS} FROM ${AGENT_FROM} ${whereClause} ORDER BY ap.created_at DESC, ap.id ASC`,
    { replacements, type: QueryTypes.SELECT },
  )) as AgentPrimitive[];

  // Attach the full owner set to each row in a single grouped query, so a
  // multi-owner agent surfaces all its owners without N+1 lookups.
  if (options.includeOwners && results.length > 0) {
    const ids = results.map((r) => (r as any).id);
    const ownerRows = (await sequelize.query(
      `SELECT agent_primitive_id, user_id FROM agent_primitive_owners
       WHERE organization_id = :organizationId AND agent_primitive_id IN (:ids)
       ORDER BY id ASC`,
      { replacements: { organizationId, ids }, type: QueryTypes.SELECT },
    )) as { agent_primitive_id: number; user_id: number }[];
    const byAgent = new Map<number, number[]>();
    ownerRows.forEach((row) => {
      const list = byAgent.get(row.agent_primitive_id) || [];
      list.push(row.user_id);
      byAgent.set(row.agent_primitive_id, list);
    });
    results.forEach((r) => {
      (r as any).owner_ids = byAgent.get((r as any).id) || [];
    });
  }

  return results;
};

/**
 * Load one agent primitive. Pass `includeOwners` to also attach its owner set as
 * `owner_ids` (one extra query); callers that only check existence or read the
 * row's own columns leave it off.
 */
export const getAgentPrimitiveByIdQuery = async (
  id: number,
  organizationId: number,
  options: { includeOwners?: boolean } = {},
): Promise<AgentPrimitive | null> => {
  const results = await sequelize.query(
    `SELECT ${AGENT_COLUMNS} FROM ${AGENT_FROM} WHERE ap.organization_id = :organizationId AND ap.id = :id`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT },
  );
  const agent = (results as AgentPrimitive[])[0] || null;
  if (agent && options.includeOwners) {
    (agent as any).owner_ids = await getAgentOwnersQuery(id, organizationId);
  }
  return agent;
};

/**
 * Return the user ids that own an agent primitive (all owners, including the
 * primary). Scoped to the tenant.
 */
export const getAgentOwnersQuery = async (
  agentId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<number[]> => {
  const rows = (await sequelize.query(
    `SELECT user_id FROM agent_primitive_owners
     WHERE organization_id = :organizationId AND agent_primitive_id = :agentId
     ORDER BY id ASC`,
    { replacements: { organizationId, agentId }, type: QueryTypes.SELECT, transaction },
  )) as { user_id: number }[];
  return rows.map((r) => r.user_id);
};

/**
 * Return the subset of `userIds` that are users of the given organization.
 * Used to reject owner ids that point at another tenant's users.
 */
export const getUserIdsInOrganizationQuery = async (
  userIds: number[],
  organizationId: number,
  transaction?: Transaction,
): Promise<number[]> => {
  if (userIds.length === 0) return [];
  const rows = (await sequelize.query(
    `SELECT user_id AS id FROM organization_members WHERE organization_id = :organizationId AND user_id IN (:ids)`,
    { replacements: { organizationId, ids: userIds }, type: QueryTypes.SELECT, transaction },
  )) as { id: number }[];
  return rows.map((r) => Number(r.id));
};

/** True when `modelId` is a model in the organization's inventory. */
export const modelInOrganizationQuery = async (
  modelId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> => {
  const rows = await sequelize.query(
    `SELECT 1 FROM model_inventories WHERE organization_id = :organizationId AND id = :modelId`,
    { replacements: { organizationId, modelId }, type: QueryTypes.SELECT, transaction },
  );
  return rows.length > 0;
};

/**
 * True when `projectId` is a use case of the organization (a project that is
 * not an organizational framework project).
 */
export const useCaseInOrganizationQuery = async (
  projectId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> => {
  const rows = await sequelize.query(
    `SELECT 1 FROM projects
     WHERE organization_id = :organizationId AND id = :projectId AND is_organizational IS NOT TRUE`,
    { replacements: { organizationId, projectId }, type: QueryTypes.SELECT, transaction },
  );
  return rows.length > 0;
};

/** The fields of a locked agent row that an update audits against. */
export interface LockedAgentPrimitive {
  owner_id: string | null;
  display_name: string;
  primitive_type: string;
  metadata: Record<string, any>;
  description: string | null;
  linked_model_inventory_id: number | null;
  linked_project_id: number | null;
}

/**
 * Lock an agent primitive row for the rest of the transaction and return the
 * values an update audits against (primary owner, name, type, metadata,
 * description and links), as of the lock. Serializes concurrent edits.
 */
export const lockAgentPrimitiveQuery = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
): Promise<LockedAgentPrimitive | null> => {
  const rows = (await sequelize.query(
    `SELECT owner_id, display_name, primitive_type, metadata, description,
            linked_model_inventory_id, linked_project_id
     FROM agent_primitives
     WHERE organization_id = :organizationId AND id = :id
     FOR UPDATE`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  )) as LockedAgentPrimitive[];
  return rows[0] || null;
};

/**
 * Keep agent_primitives.owner_id consistent when users are deleted: every
 * manual agent in the organization whose primary owner is one of `userIds`
 * gets the first remaining owner from agent_primitive_owners (by id order,
 * excluding the deleted users), or NULL when none is left. Synced agents are
 * never touched: their owner_id is text reported by the source system, not a
 * VerifyWise user id. Run inside the user-deletion transaction, before the
 * users rows are deleted.
 */
export const reassignAgentOwnersOfDeletedUsersQuery = async (
  userIds: number[],
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  if (userIds.length === 0) return;
  await sequelize.query(
    `UPDATE agent_primitives ap
     SET owner_id = (
           SELECT apo.user_id::text FROM agent_primitive_owners apo
           WHERE apo.organization_id = ap.organization_id
             AND apo.agent_primitive_id = ap.id
             AND apo.user_id NOT IN (:userIds)
           ORDER BY apo.id ASC
           LIMIT 1
         ),
         updated_at = NOW()
     WHERE ap.organization_id = :organizationId
       AND ap.is_manual = true
       AND ap.owner_id IN (:userIdTexts)`,
    {
      replacements: { organizationId, userIds, userIdTexts: userIds.map(String) },
      transaction,
    },
  );
};

/**
 * Replace the full owner set for an agent primitive in the junction table.
 * Callers are responsible for writing the primary owner (the first id) to
 * agent_primitives.owner_id, and should run this inside the same transaction
 * as that write.
 */
export const setAgentOwnersQuery = async (
  agentId: number,
  userIds: number[],
  organizationId: number,
  transaction?: Transaction,
): Promise<void> => {
  await sequelize.query(
    `DELETE FROM agent_primitive_owners
     WHERE organization_id = :organizationId AND agent_primitive_id = :agentId`,
    { replacements: { organizationId, agentId }, transaction },
  );

  if (userIds.length === 0) return;

  const replacements: Record<string, number> = { organizationId, agentId };
  const values = userIds.map((userId, i) => {
    replacements[`userId${i}`] = userId;
    return `(:organizationId, :agentId, :userId${i}, NOW())`;
  });
  await sequelize.query(
    `INSERT INTO agent_primitive_owners (organization_id, agent_primitive_id, user_id, created_at)
     VALUES ${values.join(", ")}
     ON CONFLICT (organization_id, agent_primitive_id, user_id) DO NOTHING`,
    { replacements, transaction },
  );
};

export const createAgentPrimitiveQuery = async (
  data: {
    source_system: string;
    primitive_type: string;
    external_id: string;
    display_name: string;
    owner_id?: string;
    permissions?: any[];
    permission_categories?: string[];
    metadata?: Record<string, any>;
    is_manual?: boolean;
    description?: string | null;
    linked_model_inventory_id?: number | null;
    linked_project_id?: number | null;
  },
  organizationId: number,
  transaction?: Transaction,
): Promise<AgentPrimitive> => {
  const externalId = data.external_id || `manual_${Date.now()}`;
  const [results] = await sequelize.query(
    `INSERT INTO agent_primitives (
      organization_id, source_system, primitive_type, external_id, display_name,
      owner_id, permissions, permission_categories, metadata, is_manual,
      description, linked_model_inventory_id, linked_project_id,
      created_at, updated_at
    ) VALUES (
      :organizationId, :source_system, :primitive_type, :external_id, :display_name,
      :owner_id, :permissions, :permission_categories, :metadata, :is_manual,
      :description, :linked_model_inventory_id, :linked_project_id,
      NOW(), NOW()
    ) RETURNING *`,
    {
      replacements: {
        organizationId,
        source_system: data.source_system || "manual",
        primitive_type: data.primitive_type,
        external_id: externalId,
        display_name: data.display_name,
        owner_id: data.owner_id || null,
        permissions: JSON.stringify(data.permissions || []),
        permission_categories: JSON.stringify(data.permission_categories || []),
        metadata: JSON.stringify(data.metadata || {}),
        is_manual: data.is_manual ?? true,
        description: data.description ?? null,
        linked_model_inventory_id: data.linked_model_inventory_id ?? null,
        linked_project_id: data.linked_project_id ?? null,
      },
      transaction,
    },
  );
  return (results as AgentPrimitive[])[0];
};

export const updateAgentPrimitiveQuery = async (
  id: number,
  data: {
    display_name?: string;
    primitive_type?: string;
    owner_id?: string | null;
    metadata?: Record<string, any>;
    description?: string | null;
    linked_model_inventory_id?: number | null;
    linked_project_id?: number | null;
  },
  organizationId: number,
  transaction?: Transaction,
): Promise<AgentPrimitive | null> => {
  const sets: string[] = [];
  const replacements: Record<string, any> = { organizationId, id };

  if (data.display_name !== undefined) {
    sets.push("display_name = :display_name");
    replacements.display_name = data.display_name;
  }
  if (data.primitive_type !== undefined) {
    sets.push("primitive_type = :primitive_type");
    replacements.primitive_type = data.primitive_type;
  }
  if (data.owner_id !== undefined) {
    sets.push("owner_id = :owner_id");
    replacements.owner_id = data.owner_id;
  }
  if (data.metadata !== undefined) {
    sets.push("metadata = :metadata");
    replacements.metadata = JSON.stringify(data.metadata);
  }
  for (const column of ["description", "linked_model_inventory_id", "linked_project_id"] as const) {
    if (data[column] !== undefined) {
      sets.push(`${column} = :${column}`);
      replacements[column] = data[column];
    }
  }

  sets.push("updated_at = NOW()");

  const [results] = await sequelize.query(
    `UPDATE agent_primitives SET ${sets.join(", ")} WHERE organization_id = :organizationId AND id = :id RETURNING *`,
    { replacements, transaction },
  );
  return (results as AgentPrimitive[])[0] || null;
};

export const deleteAgentPrimitiveByIdQuery = async (
  id: number,
  organizationId: number,
): Promise<boolean> => {
  const [, meta] = await sequelize.query(
    `DELETE FROM agent_primitives WHERE organization_id = :organizationId AND id = :id`,
    { replacements: { organizationId, id } },
  );
  return ((meta as any)?.rowCount ?? 0) > 0;
};

export const updateReviewStatusQuery = async (
  id: number,
  status: string,
  userId: number,
  organizationId: number,
): Promise<AgentPrimitive | null> => {
  const [results] = await sequelize.query(
    `UPDATE agent_primitives
     SET review_status = :status, reviewed_by = :userId, reviewed_at = NOW(), updated_at = NOW()
     WHERE organization_id = :organizationId AND id = :id
     RETURNING *`,
    { replacements: { organizationId, id, status, userId } },
  );
  return (results as AgentPrimitive[])[0] || null;
};

/** The agent_primitives columns that link an agent to another record. */
export type AgentLinkColumn = "linked_model_inventory_id" | "linked_project_id";

// One fixed statement per column, so no identifier is ever interpolated.
const SET_AGENT_LINK_SQL: Record<AgentLinkColumn, string> = {
  linked_model_inventory_id: `UPDATE agent_primitives
     SET linked_model_inventory_id = :value, updated_at = NOW()
     WHERE organization_id = :organizationId AND id = :id
     RETURNING *`,
  linked_project_id: `UPDATE agent_primitives
     SET linked_project_id = :value, updated_at = NOW()
     WHERE organization_id = :organizationId AND id = :id
     RETURNING *`,
};

/** Set one link column (a model or a use case), or clear it when `value` is null. */
export const setAgentLinkQuery = async (
  id: number,
  column: AgentLinkColumn,
  value: number | null,
  organizationId: number,
  transaction?: Transaction,
): Promise<AgentPrimitive | null> => {
  const [results] = await sequelize.query(SET_AGENT_LINK_SQL[column], {
    replacements: { organizationId, id, value },
    transaction,
  });
  return (results as AgentPrimitive[])[0] || null;
};

export const upsertAgentPrimitivesQuery = async (
  primitives: Array<{
    source_system: string;
    primitive_type: string;
    external_id: string;
    display_name: string;
    owner_id?: string;
    permissions?: any[];
    permission_categories?: string[];
    last_activity?: string;
    metadata?: Record<string, any>;
  }>,
  organizationId: number,
): Promise<{ created: number; updated: number }> => {
  // One row per agent: a later report of the same agent replaces an earlier
  // one, as the row-by-row upsert did. Each extra report was counted as an
  // update, so it still is.
  const latest = new Map<string, (typeof primitives)[number]>();
  for (const p of primitives) latest.set(JSON.stringify([p.source_system, p.external_id]), p);
  let created = 0;
  let updated = primitives.length - latest.size;

  const rows = [...latest.values()].map((p) => ({
    source_system: p.source_system,
    primitive_type: p.primitive_type,
    external_id: p.external_id,
    display_name: p.display_name,
    owner_id: p.owner_id || null,
    permissions: p.permissions || [],
    permission_categories: p.permission_categories || [],
    last_activity: p.last_activity || null,
    metadata: p.metadata || {},
  }));

  for (let i = 0; i < rows.length; i += INSERT_ROWS_CHUNK) {
    // Synced agents cannot be edited, so they never have owners assigned in
    // VerifyWise: the owner reported by the source system always wins.
    const [results] = await sequelize.query(
      `INSERT INTO agent_primitives (
        organization_id, source_system, primitive_type, external_id, display_name,
        owner_id, permissions, permission_categories, last_activity, metadata,
        created_at, updated_at
      )
      SELECT :organizationId, r.source_system, r.primitive_type, r.external_id, r.display_name,
             r.owner_id, r.permissions, r.permission_categories, r.last_activity, r.metadata,
             NOW(), NOW()
        FROM jsonb_array_elements(CAST(:rows AS jsonb)) WITH ORDINALITY AS e(value, ord)
       CROSS JOIN LATERAL jsonb_to_record(e.value) AS r(
          source_system text, primitive_type text, external_id text, display_name text,
          owner_id text, permissions jsonb, permission_categories jsonb,
          last_activity timestamptz, metadata jsonb
        )
       ORDER BY e.ord
      ON CONFLICT (organization_id, source_system, external_id) DO UPDATE SET
        display_name = EXCLUDED.display_name,
        primitive_type = EXCLUDED.primitive_type,
        owner_id = EXCLUDED.owner_id,
        permissions = EXCLUDED.permissions,
        permission_categories = EXCLUDED.permission_categories,
        last_activity = EXCLUDED.last_activity,
        metadata = EXCLUDED.metadata,
        is_stale = false,
        updated_at = NOW()
      RETURNING (xmax = 0) AS is_insert`,
      {
        replacements: {
          organizationId,
          rows: JSON.stringify(rows.slice(i, i + INSERT_ROWS_CHUNK)),
        },
      },
    );
    for (const row of results as { is_insert: boolean }[]) {
      if (row.is_insert) created++;
      else updated++;
    }
  }

  return { created, updated };
};

export const flagStaleAgentsQuery = async (
  source: string,
  organizationId: number,
): Promise<number> => {
  const [, meta] = await sequelize.query(
    `UPDATE agent_primitives
     SET is_stale = true, updated_at = NOW()
     WHERE organization_id = :organizationId
       AND source_system = :source
       AND last_activity IS NOT NULL
       AND last_activity < NOW() - INTERVAL '30 days'
       AND is_stale = false`,
    { replacements: { organizationId, source } },
  );
  return (meta as any)?.rowCount ?? 0;
};

export const getAgentStatsQuery = async (
  organizationId: number,
): Promise<{
  total: number;
  unreviewed: number;
  confirmed: number;
  rejected: number;
  stale: number;
}> => {
  const results = await sequelize.query(
    `SELECT
       COUNT(*) AS total,
       COUNT(*) FILTER (WHERE review_status = 'unreviewed') AS unreviewed,
       COUNT(*) FILTER (WHERE review_status = 'confirmed') AS confirmed,
       COUNT(*) FILTER (WHERE review_status = 'rejected') AS rejected,
       COUNT(*) FILTER (WHERE is_stale = true) AS stale
     FROM agent_primitives
     WHERE organization_id = :organizationId`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  );
  const row = (results as any[])[0];
  return {
    total: parseInt(row.total, 10),
    unreviewed: parseInt(row.unreviewed, 10),
    confirmed: parseInt(row.confirmed, 10),
    rejected: parseInt(row.rejected, 10),
    stale: parseInt(row.stale, 10),
  };
};

// ─── Sync Logs ───────────────────────────────────────────────────

export const createSyncLogQuery = async (
  data: { source_system: string; triggered_by: string },
  organizationId: number,
): Promise<SyncLogEntry> => {
  const [results] = await sequelize.query(
    `INSERT INTO agent_discovery_sync_log (organization_id, source_system, status, triggered_by, started_at)
     VALUES (:organizationId, :source_system, 'running', :triggered_by, NOW())
     RETURNING *`,
    {
      replacements: {
        organizationId,
        source_system: data.source_system,
        triggered_by: data.triggered_by,
      },
    },
  );
  return (results as SyncLogEntry[])[0];
};

export const updateSyncLogQuery = async (
  id: number,
  data: Partial<SyncLogEntry>,
  organizationId: number,
): Promise<SyncLogEntry | null> => {
  const sets: string[] = [];
  const replacements: Record<string, any> = { organizationId, id };

  if (data.status !== undefined) {
    sets.push("status = :status");
    replacements.status = data.status;
  }
  if (data.primitives_found !== undefined) {
    sets.push("primitives_found = :primitives_found");
    replacements.primitives_found = data.primitives_found;
  }
  if (data.primitives_created !== undefined) {
    sets.push("primitives_created = :primitives_created");
    replacements.primitives_created = data.primitives_created;
  }
  if (data.primitives_updated !== undefined) {
    sets.push("primitives_updated = :primitives_updated");
    replacements.primitives_updated = data.primitives_updated;
  }
  if (data.primitives_stale_flagged !== undefined) {
    sets.push("primitives_stale_flagged = :primitives_stale_flagged");
    replacements.primitives_stale_flagged = data.primitives_stale_flagged;
  }
  if (data.error_message !== undefined) {
    sets.push("error_message = :error_message");
    replacements.error_message = data.error_message;
  }
  if (data.completed_at !== undefined) {
    sets.push("completed_at = :completed_at");
    replacements.completed_at = data.completed_at;
  } else if (data.status === "success" || data.status === "failed") {
    sets.push("completed_at = NOW()");
  }

  if (sets.length === 0) return null;

  const [results] = await sequelize.query(
    `UPDATE agent_discovery_sync_log SET ${sets.join(", ")} WHERE organization_id = :organizationId AND id = :id RETURNING *`,
    { replacements },
  );
  return (results as SyncLogEntry[])[0] || null;
};

export const getSyncLogsQuery = async (organizationId: number): Promise<SyncLogEntry[]> => {
  const results = await sequelize.query(
    `SELECT * FROM agent_discovery_sync_log WHERE organization_id = :organizationId ORDER BY started_at DESC LIMIT 50`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  );
  return results as SyncLogEntry[];
};

export const getLatestSyncStatusQuery = async (
  organizationId: number,
): Promise<SyncLogEntry | null> => {
  const results = await sequelize.query(
    `SELECT * FROM agent_discovery_sync_log WHERE organization_id = :organizationId ORDER BY started_at DESC LIMIT 1`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  );
  return (results as SyncLogEntry[])[0] || null;
};

// ─── Audit Log ────────────────────────────────────────────────────

export interface AuditLogEntry {
  id?: number;
  agent_primitive_id: number;
  action: string;
  field_changed?: string;
  old_value?: string;
  new_value?: string;
  performed_by?: number;
  created_at?: string;
}

export const createAuditLogQuery = async (
  data: {
    agent_primitive_id: number;
    action: string;
    field_changed?: string | null;
    old_value?: string | null;
    new_value?: string | null;
    performed_by?: number;
  },
  organizationId: number,
  transaction?: Transaction,
): Promise<AuditLogEntry> => {
  const [results] = await sequelize.query(
    `INSERT INTO agent_audit_log
     (organization_id, agent_primitive_id, action, field_changed, old_value, new_value, performed_by, created_at)
     VALUES (:organizationId, :agent_primitive_id, :action, :field_changed, :old_value, :new_value, :performed_by, NOW())
     RETURNING *`,
    {
      replacements: {
        organizationId,
        agent_primitive_id: data.agent_primitive_id,
        action: data.action,
        field_changed: data.field_changed || null,
        old_value: data.old_value || null,
        new_value: data.new_value || null,
        performed_by: data.performed_by || null,
      },
      transaction,
    },
  );
  return (results as AuditLogEntry[])[0];
};

export const getAuditLogsForAgentQuery = async (
  agentId: number,
  organizationId: number,
): Promise<AuditLogEntry[]> => {
  const results = await sequelize.query(
    `SELECT * FROM agent_audit_log
     WHERE organization_id = :organizationId AND agent_primitive_id = :agentId
     ORDER BY created_at DESC
     LIMIT 100`,
    { replacements: { organizationId, agentId }, type: QueryTypes.SELECT },
  );
  return results as AuditLogEntry[];
};
