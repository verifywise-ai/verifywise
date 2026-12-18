import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { TaskStatus } from "../domain.layer/enums/task-status.enum";
import { projectVisibilitySql } from "./projectVisibility.utils";
import { insertRows } from "./insertRows.utils";

/**
 * Valid entity types for task entity links
 */
export const VALID_ENTITY_TYPES = [
  "vendor",
  "model",
  "policy",
  "incident",
  "nist_subcategory",
  "iso42001_subclause",
  "iso42001_annexcategory",
  "iso27001_subclause",
  "iso27001_annexcontrol",
  "eu_control",
  "eu_subcontrol",
] as const;

export type EntityType = (typeof VALID_ENTITY_TYPES)[number];

export interface ITaskEntityLink {
  id?: number;
  task_id: number;
  entity_id: number;
  entity_type: EntityType;
  created_at?: Date;
  updated_at?: Date;
}

export interface ITaskEntityLinkWithDetails extends ITaskEntityLink {
  entity_name?: string;
  entity_title?: string;
}

/**
 * Validate that an entity type is valid
 */
export function isValidEntityType(type: string): type is EntityType {
  return VALID_ENTITY_TYPES.includes(type as EntityType);
}

/** The table behind each entity type a task can link to. */
export const TASK_ENTITY_TABLES: Record<EntityType, string> = {
  vendor: "vendors",
  model: "model_inventories",
  policy: "policy_manager",
  incident: "ai_incident_managements",
  nist_subcategory: "nist_ai_rmf_subcategories",
  iso42001_subclause: "subclauses_iso",
  iso42001_annexcategory: "annexcategories_iso",
  iso27001_subclause: "subclauses_iso27001",
  iso27001_annexcontrol: "annexcontrols_iso27001",
  eu_control: "controls_eu",
  eu_subcontrol: "subcontrols_eu",
};

/**
 * Get the table name for an entity type
 */
function getEntityTableName(entityType: EntityType): string {
  return TASK_ENTITY_TABLES[entityType];
}

/** Task link targets that do not belong to any one use case. */
const ORGANIZATION_WIDE_LINK_TYPES: readonly EntityType[] = [
  "vendor",
  "model",
  "policy",
  "incident",
];

/** The incident columns an incident link's name is built from. */
export interface IncidentLinkSource {
  id: number;
  incident_id?: string | null;
  ai_project?: string | null;
}

/**
 * An incident's name on a task link: its visible id ("INC-12", or "INC-<id>"
 * for a row without one) and its use case, cut to 60 characters. The one
 * server rule for it: link reads and the remediation task use it.
 */
export function incidentLinkName(incident: IncidentLinkSource): string {
  const reference = incident.incident_id || `INC-${incident.id}`;
  const useCase = (incident.ai_project ?? "").slice(0, 60);
  return useCase ? `${reference} · ${useCase}` : reference;
}

/** The message, and i18n key, for linking an archived incident to a task. */
export const ARCHIVED_INCIDENT_LINK_MESSAGE = "Restore this incident before linking it to a task.";

/**
 * Linking an archived incident to a task: the task save that asked for it
 * fails (409) and its transaction is rolled back.
 */
export class ArchivedIncidentLinkError extends Error {
  constructor() {
    super(ARCHIVED_INCIDENT_LINK_MESSAGE);
    this.name = "ArchivedIncidentLinkError";
  }
}

/** Why a link may not be made: an archived incident, or no access. */
export type TaskLinkRefusal = "archived_incident" | "forbidden";

/** Task link targets that reach projects_frameworks through a parent row. */
const LINK_PARENTS: Partial<Record<EntityType, { table: string; foreignKey: string }>> = {
  eu_subcontrol: { table: "controls_eu", foreignKey: "control_id" },
};

/** How a framework requirement's table reaches projects_frameworks, aliased `e`. */
function requirementSql(entityType: EntityType) {
  const parent = LINK_PARENTS[entityType];
  return {
    source: parent
      ? `${TASK_ENTITY_TABLES[entityType]} e
           JOIN ${parent.table} parent ON parent.id = e.${parent.foreignKey}`
      : `${TASK_ENTITY_TABLES[entityType]} e`,
    frameworkKey: parent ? "parent.projects_frameworks_id" : "e.projects_frameworks_id",
    parentScope: parent ? "AND parent.organization_id = :organizationId" : "",
  };
}

/**
 * Why this user may not link a task to this entity, or null when they may.
 * A link to a framework requirement lets the task's assignees read the use
 * case, so it takes access to that use case; vendors, models, policies and
 * incidents belong to the organization (every member reads incidents). An
 * archived incident cannot be linked ("archived_incident"); links made before
 * it was archived stay. A requirement with no use case behind it is refused.
 */
export async function taskLinkRefusalQuery(
  entityId: number,
  entityType: EntityType,
  viewer: { userId: number; role: string },
  organizationId: number,
  transaction?: Transaction,
): Promise<TaskLinkRefusal | null> {
  const refusals = await taskLinkRefusalsQuery(
    [entityId],
    entityType,
    viewer,
    organizationId,
    transaction,
  );
  // null (allowed) is a value here, so no ?? fallback.
  const refusal = refusals.get(entityId);
  return refusal === undefined ? "forbidden" : refusal;
}

/**
 * taskLinkRefusalQuery for several entities of one type, in at most one query:
 * the refusal (or null) of each id. An id missing from the organization is
 * "forbidden" for incidents and requirements; vendors, models and policies are
 * never refused here (their existence is checked by existingEntityIdsQuery).
 */
export async function taskLinkRefusalsQuery(
  entityIds: number[],
  entityType: EntityType,
  viewer: { userId: number; role: string },
  organizationId: number,
  transaction?: Transaction,
): Promise<Map<number, TaskLinkRefusal | null>> {
  const ids = [...new Set(entityIds)];
  const refusals = new Map<number, TaskLinkRefusal | null>(
    ids.map((id) => [id, "forbidden" as TaskLinkRefusal | null]),
  );
  if (ids.length === 0) return refusals;

  if (entityType === "incident") {
    const rows = await sequelize.query<{ id: number; archived: boolean | null }>(
      `SELECT id, archived FROM ai_incident_managements
        WHERE organization_id = :organizationId AND id IN (:entityIds)`,
      { replacements: { organizationId, entityIds: ids }, type: QueryTypes.SELECT, transaction },
    );
    for (const row of rows) {
      refusals.set(Number(row.id), row.archived === true ? "archived_incident" : null);
    }
    return refusals;
  }
  if (ORGANIZATION_WIDE_LINK_TYPES.includes(entityType)) {
    for (const id of ids) refusals.set(id, null);
    return refusals;
  }

  const { source, frameworkKey, parentScope } = requirementSql(entityType);
  const visibility = projectVisibilitySql("p", viewer);
  const rows = await sequelize.query<{ id: number; allowed: boolean | null }>(
    `SELECT e.id, (TRUE${visibility.sql}) AS allowed
       FROM ${source}
       JOIN projects_frameworks pf ON pf.id = ${frameworkKey}
       JOIN projects p ON p.id = pf.project_id
      WHERE e.id IN (:entityIds)
        AND e.organization_id = :organizationId ${parentScope}
        AND pf.organization_id = :organizationId
        AND p.organization_id = :organizationId`,
    {
      replacements: { entityIds: ids, organizationId, ...visibility.replacements },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  // A NULL owner makes the comparison NULL, which is no access.
  for (const row of rows) {
    if (row.allowed === true) refusals.set(Number(row.id), null);
  }
  return refusals;
}

/**
 * SQL condition: the task_entity_links row `tel` points at one of the framework
 * requirements of the use case `projectIdSql`. Tasks never store a use case id;
 * the link is what ties them, so a new entity type is treated as a requirement
 * and fails here if its table has no projects_frameworks_id, rather than being
 * quietly ignored. The caller's query must bind :organizationId.
 */
export function taskLinkReachesProjectSql(projectIdSql: string): string {
  return VALID_ENTITY_TYPES.filter(
    (entityType) => !ORGANIZATION_WIDE_LINK_TYPES.includes(entityType),
  )
    .map((entityType) => {
      const { source, frameworkKey, parentScope } = requirementSql(entityType);
      return `(tel.entity_type = '${entityType}' AND tel.entity_id IN (
         SELECT e.id FROM ${source}
           JOIN projects_frameworks pf ON pf.id = ${frameworkKey}
          WHERE e.organization_id = :organizationId ${parentScope}
            AND pf.organization_id = :organizationId
            AND pf.project_id = ${projectIdSql}))`;
    })
    .join(" OR ");
}

/**
 * SQL condition: :visibilityUserId is assigned to a task linked to the use case
 * `projectIdSql`. A deleted task gives no access. The caller's query must bind
 * :organizationId and :visibilityUserId.
 */
export function taskAssigneeOfProjectSql(projectIdSql: string): string {
  const linkConditions = taskLinkReachesProjectSql(projectIdSql);

  return `EXISTS (
    SELECT 1
      FROM task_assignees ta
      JOIN tasks t ON t.id = ta.task_id AND t.organization_id = :organizationId
      JOIN task_entity_links tel ON tel.task_id = t.id AND tel.organization_id = :organizationId
     WHERE ta.organization_id = :organizationId
       AND ta.user_id = :visibilityUserId
       AND t.status <> '${TaskStatus.DELETED}'
       AND (${linkConditions}))`;
}

/**
 * Get the name/title column for an entity type
 * Note: nist_subcategory uses struct table join, so this is just a placeholder
 */
function getEntityNameColumn(entityType: EntityType): string {
  const columnMap: Record<EntityType, string> = {
    vendor: "vendor_name",
    model: "model",
    policy: "title",
    incident: "incident_id", // the name comes from incidentLinkName
    nist_subcategory: "implementation_description", // actual name comes from struct table
    iso42001_subclause: "implementation_description",
    iso42001_annexcategory: "implementation_description",
    iso27001_subclause: "implementation_description",
    iso27001_annexcontrol: "implementation_description",
    eu_control: "implementation_details",
    eu_subcontrol: "implementation_details",
  };
  return columnMap[entityType];
}

/**
 * Check if an entity exists
 */
export async function entityExistsQuery(
  entityId: number,
  entityType: EntityType,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> {
  const tableName = getEntityTableName(entityType);

  const result = await sequelize.query<{ exists: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM ${tableName} WHERE organization_id = :organizationId AND id = :entityId) as exists`,
    {
      replacements: { organizationId, entityId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  return result[0]?.exists ?? false;
}

/** The ids among `entityIds` that exist in the organization, in one query. */
export async function existingEntityIdsQuery(
  entityIds: number[],
  entityType: EntityType,
  organizationId: number,
  transaction?: Transaction,
): Promise<Set<number>> {
  if (entityIds.length === 0) return new Set();
  const tableName = getEntityTableName(entityType);
  const rows = await sequelize.query<{ id: number }>(
    `SELECT id FROM ${tableName} WHERE organization_id = :organizationId AND id IN (:entityIds)`,
    {
      replacements: { organizationId, entityIds: [...new Set(entityIds)] },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return new Set(rows.map((row) => Number(row.id)));
}

/**
 * Create a task entity link
 */
export async function createTaskEntityLinkQuery(
  link: Omit<ITaskEntityLink, "id" | "created_at" | "updated_at"> & { entity_name?: string },
  organizationId: number,
  transaction?: Transaction,
): Promise<ITaskEntityLink> {
  const result = await sequelize.query<ITaskEntityLink>(
    `INSERT INTO task_entity_links (organization_id, task_id, entity_id, entity_type, entity_name, created_at, updated_at)
     VALUES (:organization_id, :task_id, :entity_id, :entity_type, :entity_name, NOW(), NOW())
     RETURNING *`,
    {
      replacements: {
        organization_id: organizationId,
        task_id: link.task_id,
        entity_id: link.entity_id,
        entity_type: link.entity_type,
        entity_name: link.entity_name || null,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  return result[0];
}

/**
 * The display names of links that are not incidents, resolved in one query per
 * entity type: the stored name when there is one, else read from the entity's
 * table. A link whose entity row is gone resolves to `<type> #<id>`; a type
 * whose table cannot be read at all resolves to `<type> #<id> (deleted)`,
 * matching the old per-link behavior.
 */
async function resolveLinkNames(
  links: (ITaskEntityLink & { entity_name?: string })[],
  organizationId: number,
  transaction?: Transaction,
): Promise<Map<ITaskEntityLink, string>> {
  const names = new Map<ITaskEntityLink, string>();

  const byType = new Map<EntityType, (ITaskEntityLink & { entity_name?: string })[]>();
  for (const link of links) {
    if (link.entity_name) {
      names.set(link, link.entity_name);
      continue;
    }
    const bucket = byType.get(link.entity_type) ?? [];
    bucket.push(link);
    byType.set(link.entity_type, bucket);
  }

  for (const [entityType, typeLinks] of byType) {
    const entityIds = [...new Set(typeLinks.map((l) => Number(l.entity_id)))];
    try {
      if (entityType === "nist_subcategory") {
        // NIST uses struct tables in public schema - join through subcategory_meta_id
        const rows = await sequelize.query<{
          id: number;
          subcategory_id: string;
          description: string;
        }>(
          `SELECT
            s.id,
            ss.subcategory_id,
            ss.description
          FROM nist_ai_rmf_subcategories s
          JOIN nist_ai_rmf_subcategories_struct ss ON s.subcategory_meta_id = ss.id
          JOIN nist_ai_rmf_categories_struct cs ON ss.category_struct_id = cs.id
          WHERE s.organization_id = :organizationId AND s.id IN (:entityIds)`,
          {
            replacements: { organizationId, entityIds },
            type: QueryTypes.SELECT,
            transaction,
          },
        );
        const byId = new Map(rows.map((r) => [Number(r.id), r]));
        for (const link of typeLinks) {
          const row = byId.get(Number(link.entity_id));
          if (row) {
            const { subcategory_id, description } = row;
            // Build detailed name like "GV.1.1: Subcategory description"
            const descPart = description
              ? `: ${description.substring(0, 50)}${description.length > 50 ? "..." : ""}`
              : "";
            names.set(link, `${subcategory_id}${descPart}`.trim());
          } else {
            names.set(link, `${link.entity_type} #${link.entity_id}`);
          }
        }
      } else {
        // Default handling for other entity types
        const tableName = getEntityTableName(entityType);
        const nameColumn = getEntityNameColumn(entityType);
        const rows = await sequelize.query<{ id: number; name: string }>(
          `SELECT id, ${nameColumn} as name FROM ${tableName} WHERE organization_id = :organizationId AND id IN (:entityIds)`,
          {
            replacements: { organizationId, entityIds },
            type: QueryTypes.SELECT,
            transaction,
          },
        );
        const byId = new Map(rows.map((r) => [Number(r.id), r.name || null]));
        for (const link of typeLinks) {
          names.set(
            link,
            byId.get(Number(link.entity_id)) || `${link.entity_type} #${link.entity_id}`,
          );
        }
      }
    } catch {
      // If the entity's table cannot be read anymore, still include the links
      for (const link of typeLinks) {
        names.set(link, `${link.entity_type} #${link.entity_id} (deleted)`);
      }
    }
  }

  return names;
}

/**
 * The entity links of several tasks, by task id, newest first. Incident links
 * are named from the incident (incidentLinkName) with one query for all of
 * them, so the name follows the incident's use case; the stored name is the
 * fallback when the incident cannot be read.
 */
export async function getEntityLinksForTasksQuery(
  taskIds: number[],
  organizationId: number,
  transaction?: Transaction,
): Promise<Map<number, ITaskEntityLinkWithDetails[]>> {
  const byTask = new Map<number, ITaskEntityLinkWithDetails[]>();
  if (taskIds.length === 0) return byTask;

  const links = await sequelize.query<ITaskEntityLink & { entity_name?: string }>(
    `SELECT * FROM task_entity_links
     WHERE organization_id = :organizationId AND task_id IN (:taskIds)
     ORDER BY created_at DESC`,
    {
      replacements: { organizationId, taskIds },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  const incidentIds = [
    ...new Set(links.filter((l) => l.entity_type === "incident").map((l) => l.entity_id)),
  ];
  const incidentNames = new Map<number, string>();
  if (incidentIds.length > 0) {
    const incidents = await sequelize.query<IncidentLinkSource>(
      `SELECT id, incident_id, ai_project FROM ai_incident_managements
        WHERE organization_id = :organizationId AND id IN (:incidentIds)`,
      { replacements: { organizationId, incidentIds }, type: QueryTypes.SELECT, transaction },
    );
    for (const incident of incidents) {
      incidentNames.set(Number(incident.id), incidentLinkName(incident));
    }
  }

  // Non-incident link names in one query per entity type, not per link.
  const nonIncidentLinks = links.filter((l) => l.entity_type !== "incident");
  const resolvedNames = await resolveLinkNames(nonIncidentLinks, organizationId, transaction);

  for (const link of links) {
    const entityName =
      link.entity_type === "incident"
        ? incidentNames.get(Number(link.entity_id)) ||
          link.entity_name ||
          `incident #${link.entity_id}`
        : resolvedNames.get(link)!;
    const taskLinks = byTask.get(Number(link.task_id)) ?? [];
    taskLinks.push({ ...link, entity_name: entityName });
    byTask.set(Number(link.task_id), taskLinks);
  }
  return byTask;
}

/**
 * Get all entity links for a task
 */
export async function getTaskEntityLinksQuery(
  taskId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<ITaskEntityLinkWithDetails[]> {
  const byTask = await getEntityLinksForTasksQuery([taskId], organizationId, transaction);
  return byTask.get(taskId) ?? [];
}

/**
 * Delete a task entity link
 */
export async function deleteTaskEntityLinkQuery(
  linkId: number,
  taskId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> {
  const result = await sequelize.query(
    `DELETE FROM task_entity_links
     WHERE organization_id = :organizationId AND id = :linkId AND task_id = :taskId
     RETURNING *`,
    {
      replacements: { organizationId, linkId, taskId },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  return result.length > 0;
}

/**
 * Delete all entity links for a task
 */
export async function deleteAllTaskEntityLinksQuery(
  taskId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<number> {
  const result = await sequelize.query(
    `DELETE FROM task_entity_links WHERE organization_id = :organizationId AND task_id = :taskId`,
    {
      replacements: { organizationId, taskId },
      type: QueryTypes.DELETE,
      transaction,
    },
  );

  return (result as unknown as [unknown, number])[1];
}

/**
 * Persist entity links for a task inside the caller's transaction.
 *
 * Invalid entity types, nonexistent entities, entities the user may not link
 * and duplicates are skipped. One exception fails the save: a new link to an
 * archived incident throws ArchivedIncidentLinkError (the caller answers 409
 * and rolls back), as POST /tasks/:id/entities refuses it. A link the task
 * already has is never checked again, so links made before archiving stay.
 * Any other error propagates: a failed statement aborts the caller's
 * transaction, so the save cannot go on without the link.
 *
 * Runs one query for the links the task already has, one per entity type
 * asked for (existence and access together) and one insert, whatever the
 * number of links. A link given twice is made once, with the first name given.
 *
 * @returns the number of links actually inserted
 */
export async function persistTaskEntityLinks(
  taskId: number,
  entityLinks: Array<{ entity_id: number; entity_type: string; entity_name?: string }>,
  viewer: { userId: number; role: string },
  organizationId: number,
  transaction?: Transaction,
): Promise<number> {
  const key = (entityType: string, entityId: number) => `${entityType}:${entityId}`;
  const wanted = new Map<
    string,
    { entity_id: number; entity_type: EntityType; entity_name: string | null }
  >();
  for (const link of entityLinks) {
    const entityId = Number(link.entity_id);
    if (!entityId || Number.isNaN(entityId)) continue;
    if (!link.entity_type || !isValidEntityType(link.entity_type)) continue;
    const linkKey = key(link.entity_type, entityId);
    if (wanted.has(linkKey)) continue;
    wanted.set(linkKey, {
      entity_id: entityId,
      entity_type: link.entity_type,
      entity_name: link.entity_name || null,
    });
  }
  if (wanted.size === 0) return 0;

  // Links the task already has are kept as they are and never checked again.
  const existing = await sequelize.query<{ entity_type: string; entity_id: number }>(
    `SELECT entity_type, entity_id FROM task_entity_links
      WHERE organization_id = :organizationId AND task_id = :taskId
        AND entity_type IN (:entityTypes)`,
    {
      replacements: {
        organizationId,
        taskId,
        entityTypes: [...new Set([...wanted.values()].map((link) => link.entity_type))],
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  for (const row of existing) wanted.delete(key(row.entity_type, Number(row.entity_id)));
  if (wanted.size === 0) return 0;

  const idsByType = new Map<EntityType, number[]>();
  for (const link of wanted.values()) {
    const ids = idsByType.get(link.entity_type) ?? [];
    ids.push(link.entity_id);
    idsByType.set(link.entity_type, ids);
  }

  const linkable = new Set<string>();
  for (const [entityType, ids] of idsByType) {
    // Incidents and requirements: the refusal query finds only rows of the
    // organization, so an id it does not find is refused. Vendors, models and
    // policies are never refused, so only their existence is checked.
    if (entityType !== "incident" && ORGANIZATION_WIDE_LINK_TYPES.includes(entityType)) {
      const found = await existingEntityIdsQuery(ids, entityType, organizationId, transaction);
      for (const id of found) linkable.add(key(entityType, id));
      continue;
    }
    const refusals = await taskLinkRefusalsQuery(
      ids,
      entityType,
      viewer,
      organizationId,
      transaction,
    );
    for (const [id, refusal] of refusals) {
      if (refusal === "archived_incident") throw new ArchivedIncidentLinkError();
      if (refusal === null) linkable.add(key(entityType, id));
    }
  }

  const rows = [...wanted.entries()]
    .filter(([linkKey]) => linkable.has(linkKey))
    .map(([, link]) => ({
      organization_id: organizationId,
      task_id: taskId,
      entity_id: link.entity_id,
      entity_type: link.entity_type,
      entity_name: link.entity_name,
    }));
  const inserted = await insertRows("task_entity_links", rows, {
    transaction,
    returning: ["id"],
    sqlValues: { created_at: "NOW()", updated_at: "NOW()" },
  });
  return inserted.length;
}

/**
 * Check if a link already exists
 */
export async function linkExistsQuery(
  taskId: number,
  entityId: number,
  entityType: EntityType,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> {
  const result = await sequelize.query<{ exists: boolean }>(
    `SELECT EXISTS(
      SELECT 1 FROM task_entity_links
      WHERE organization_id = :organizationId AND task_id = :taskId AND entity_id = :entityId AND entity_type = :entityType
    ) as exists`,
    {
      replacements: { organizationId, taskId, entityId, entityType },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  return result[0]?.exists ?? false;
}

/**
 * Get all tasks linked to a specific entity
 */
export async function getTasksForEntityQuery(
  entityId: number,
  entityType: EntityType,
  organizationId: number,
  transaction?: Transaction,
): Promise<number[]> {
  const result = await sequelize.query<{ task_id: number }>(
    `SELECT task_id FROM task_entity_links
     WHERE organization_id = :organizationId AND entity_id = :entityId AND entity_type = :entityType`,
    {
      replacements: { organizationId, entityId, entityType },
      type: QueryTypes.SELECT,
      transaction,
    },
  );

  return result.map((r) => r.task_id);
}
