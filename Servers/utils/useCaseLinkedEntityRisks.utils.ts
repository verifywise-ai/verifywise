import { QueryTypes } from "sequelize";
import { sequelize } from "../database/db";
import { riskVisibilitySql, type RiskViewer } from "./riskVisibility.utils";

/**
 * A risk of a model or vendor linked to a use case, as the use case's risk tab
 * lists it under its own risks.
 */
export interface UseCaseLinkedEntityRisk {
  origin_type: "model" | "vendor";
  /** The model inventory or vendor id. */
  origin_id: number;
  origin_name: string;
  risk_id: number;
  risk_name: string;
  /** The entity's own scale: Low to Critical for a model, "… risk" labels for a vendor. */
  risk_level: string | null;
  owner_id: number | null;
  /** The risks of this use case that have this risk as their confirmed parent. */
  linked_risks: { id: number; risk_name: string }[];
}

type Row = Partial<UseCaseLinkedEntityRisk> & { project_id: number; risk_id: number | null };

/**
 * The risks of this use case that inherit from the model or vendor risk in
 * `targetColumn`, as a JSON array. Only confirmed parent links count, and only
 * children the viewer can see: use case read access is wider than risk
 * visibility (a task assignee reads the use case but not its risks).
 */
function linkedRisksSql(targetColumn: string, parentId: string, visibilitySql: string): string {
  return `(SELECT COALESCE(
                    json_agg(json_build_object('id', child.id, 'risk_name', child.risk_name)
                             ORDER BY child.risk_name, child.id),
                    '[]'::json)
             FROM risk_links l
             JOIN risks child
               ON child.id = l.source_risk_id
              AND child.organization_id = :organizationId
              AND child.is_deleted = false
            WHERE l.organization_id = :organizationId
              AND l.${targetColumn} = ${parentId}
              AND l.relation_type = 'inherits_from'
              AND l.status = 'confirmed'
              AND EXISTS (
                SELECT 1 FROM projects_risks here
                 WHERE here.risk_id = child.id AND here.project_id = p.id)${visibilitySql})`;
}

/**
 * The active risks of the models and vendors linked to a use case: models
 * through their direct use case link (framework links do not count, as on the
 * Linked models tab), vendors through vendors_projects. Null when the use case
 * is not in the organization.
 *
 * The links are tested with EXISTS, so a model linked by two rows lists its
 * risks once: the link table's unique constraint never fires while
 * framework_id is NULL.
 *
 * Model and vendor risks are visible to everyone in the organization, so only
 * the use case itself (the caller's route gate) and the child risks named in
 * `linked_risks` are access-scoped.
 */
export async function getUseCaseLinkedEntityRisksQuery(
  projectId: number,
  organizationId: number,
  viewer: RiskViewer,
): Promise<UseCaseLinkedEntityRisk[] | null> {
  const visibility = riskVisibilitySql("child", viewer);
  const rows = await sequelize.query<Row>(
    `SELECT p.id AS project_id, er.*
       FROM projects p
       LEFT JOIN LATERAL (
         SELECT 'model'::text AS origin_type,
                mi.id AS origin_id,
                mi.model::text AS origin_name,
                mr.id AS risk_id,
                COALESCE(NULLIF(mr.risk_name, ''), 'Untitled model risk') AS risk_name,
                mr.risk_level::text AS risk_level,
                mr.owner AS owner_id,
                ${linkedRisksSql("target_model_risk_id", "mr.id", visibility.sql)} AS linked_risks
           FROM model_inventories mi
           JOIN model_risks mr
             ON mr.model_id = mi.id
            AND mr.organization_id = :organizationId
            AND mr.is_deleted = false
          WHERE mi.organization_id = :organizationId
            AND EXISTS (
              SELECT 1 FROM model_inventories_projects_frameworks mp
               WHERE mp.model_inventory_id = mi.id
                 AND mp.project_id = p.id
                 AND mp.framework_id IS NULL
                 AND mp.organization_id = :organizationId)

         UNION ALL

         SELECT 'vendor'::text,
                v.id,
                v.vendor_name::text,
                vr.id,
                COALESCE(NULLIF(vr.risk_description, ''), 'Untitled vendor risk'),
                vr.risk_level::text,
                vr.action_owner,
                ${linkedRisksSql("target_vendor_risk_id", "vr.id", visibility.sql)}
           FROM vendors v
           JOIN vendorrisks vr
             ON vr.vendor_id = v.id
            AND vr.organization_id = :organizationId
            AND vr.is_deleted = false
          WHERE v.organization_id = :organizationId
            AND EXISTS (
              SELECT 1 FROM vendors_projects vp
               WHERE vp.vendor_id = v.id
                 AND vp.project_id = p.id
                 AND vp.organization_id = :organizationId)
       ) er ON true
      WHERE p.id = :projectId AND p.organization_id = :organizationId
      ORDER BY er.origin_type, er.origin_name, er.origin_id, er.risk_name, er.risk_id`,
    {
      replacements: { projectId, organizationId, ...visibility.replacements },
      type: QueryTypes.SELECT,
    },
  );
  if (rows.length === 0) return null;
  return rows
    .filter((row) => row.risk_id !== null)
    .map((row) => ({
      origin_type: row.origin_type as "model" | "vendor",
      origin_id: Number(row.origin_id),
      origin_name: row.origin_name ?? "",
      risk_id: Number(row.risk_id),
      risk_name: row.risk_name ?? "",
      risk_level: row.risk_level ?? null,
      owner_id: row.owner_id == null ? null : Number(row.owner_id),
      linked_risks: (row.linked_risks ?? []).map((risk) => ({
        id: Number(risk.id),
        risk_name: risk.risk_name,
      })),
    }));
}
