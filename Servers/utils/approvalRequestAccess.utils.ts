import { QueryTypes } from "sequelize";
import { sequelize } from "../database/db";
import { EntityType } from "../domain.layer/enums/approval-workflow.enum";
import {
  ForbiddenException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";
import type { PermissionKey } from "../config/rolePermissions.config";
import { roleHasPermission } from "./rolePermissions.utils";
import { assertOrgOwnsIds } from "./bulkAction.utils";
import { getProjectAccessQuery } from "./project.utils";
import { canUserAccessFile } from "./fileUpload.utils";
import { isRiskVisibleQuery } from "./riskVisibility.utils";
import { canUserEditTaskQuery } from "./task.utils";

/**
 * What opening an approval request on a record takes: the permission its write
 * routes use, and its table. Policies and AI actions are filed elsewhere.
 */
const ENTITY_RULES: Partial<Record<EntityType, [PermissionKey, string]>> = {
  [EntityType.USE_CASE]: ["useCase.edit", "projects"],
  [EntityType.FILE]: ["fileManager.contribute", "files"],
  [EntityType.RISK]: ["risks.edit", "risks"],
  [EntityType.VENDOR]: ["vendor.edit", "vendors"],
  [EntityType.MODEL_INVENTORY]: ["model.edit", "model_inventories"],
  [EntityType.INCIDENT]: ["incident.edit", "ai_incident_managements"],
  [EntityType.TASK]: ["task.edit", "tasks"],
  [EntityType.DATASET]: ["model.edit", "datasets"],
  [EntityType.TRAINING]: ["training.edit", "trainingregistar"],
  [EntityType.EVIDENCE]: ["file.contribute", "evidence_hub"],
  [EntityType.AUTOMATION]: ["automation.edit", "automations"],
  [EntityType.PMM_CONFIG]: ["postMarketMonitoring.edit", "post_market_monitoring_configs"],
  [EntityType.NOTE]: ["file.contribute", "notes"],
};

/**
 * Throws unless the workflow reviews this kind of record and is the one assigned
 * to it, if any (400), and the user may edit the record (403; also for one that
 * is not in the organization).
 */
export async function assertCanRequestApproval(
  workflow: { id?: number; entity_type: string },
  entityType: string | null | undefined,
  entityId: number | null | undefined,
  viewer: { userId: number; role: string },
  organizationId: number,
): Promise<void> {
  // A request about no record changes nothing when it is decided.
  if (!entityType) return;

  const rule = ENTITY_RULES[entityType as EntityType];
  if (!rule || workflow.entity_type !== entityType) {
    const message = "The selected approval workflow does not match the record type";
    throw new ValidationException(message, "workflow_id", undefined, { i18nKey: message });
  }

  const [permission, table] = rule;
  const id = entityId == null ? 0 : Number(entityId);
  // Postgres reads more strings as integers than Number() does.
  if (entityId != null && !(Number.isInteger(id) && id > 0)) {
    const message = "Invalid entity ID format";
    throw new ValidationException(message, "entity_id", entityId, { i18nKey: message });
  }
  let allowed = await roleHasPermission(organizationId, viewer.role, permission);
  if (allowed && id) {
    await assertOrgOwnsIds({ table, ids: [id], organizationId });
    if (entityType === EntityType.USE_CASE) {
      allowed = (await getProjectAccessQuery(id, viewer, organizationId)) === "allowed";
    } else if (entityType === EntityType.FILE) {
      allowed = await canUserAccessFile(id, viewer.userId, viewer.role, organizationId);
    } else if (entityType === EntityType.RISK) {
      allowed = await isRiskVisibleQuery(id, organizationId, viewer);
    } else if (entityType === EntityType.TASK) {
      allowed = await canUserEditTaskQuery(id, viewer, organizationId);
    }
  }
  if (!allowed) {
    const message = "You cannot request approval for this record";
    throw new ForbiddenException(message, "approval_request", "create", { i18nKey: message });
  }

  // A use case or a file with an assigned workflow is reviewed by that one only.
  if (id && (entityType === EntityType.USE_CASE || entityType === EntityType.FILE)) {
    const [record] = (await sequelize.query(
      `SELECT approval_workflow_id FROM ${table}
        WHERE organization_id = :organizationId AND id = :id`,
      { replacements: { organizationId, id }, type: QueryTypes.SELECT },
    )) as { approval_workflow_id: number | null }[];
    const assigned = record?.approval_workflow_id;
    if (assigned != null && Number(assigned) !== Number(workflow.id)) {
      const message = "This record has its own approval workflow. Use that workflow";
      throw new ValidationException(message, "workflow_id", undefined, { i18nKey: message });
    }
  }
}
