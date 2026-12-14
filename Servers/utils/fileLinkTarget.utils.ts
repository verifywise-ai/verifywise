/**
 * The framework requirement a file link names (framework_type, entity_type and
 * entity_id, in the body of /files/attach, /files/attach-bulk and
 * /files/detach, in the path of /files/entity): which use case it belongs to,
 * and how a stored link is typed.
 */
import { Request } from "express";
import { QueryTypes } from "sequelize";
import { sequelize } from "../database/db";
import type { UseCaseOfChild } from "../middleware/projectAccess.middleware";
import { FRAMEWORK_STRUCTURES } from "../structures";
import {
  IMPORTED_FRAMEWORK_TYPE,
  LEVELS as IMPORTED_LEVELS,
} from "../extensions/framework-import/importedAssessment.service";
import { getImplContextQuery } from "./frameworkImpl.utils";
import {
  resolverFromSql,
  useCaseOfEuAnswer,
  useCaseOfEuSubcontrol,
  useCaseOfIso27001AnnexControl,
  useCaseOfIso27001Subclause,
  useCaseOfIso42001AnnexCategory,
  useCaseOfIso42001Subclause,
  useCaseOfNistSubcategory,
} from "./useCaseOfChild.utils";

/** A row of an imported framework, through its link to the use case. */
const useCaseOfImportedRow = (implTable: string): UseCaseOfChild =>
  resolverFromSql(
    `SELECT l.project_id FROM ${implTable} i
       JOIN projects_imported_frameworks l
         ON l.organization_id = i.organization_id AND l.id = i.project_imported_framework_id
      WHERE i.organization_id = :organizationId AND i.id = :id`,
  );

const targetKey = (frameworkType: string, entityType: string) => `${frameworkType}/${entityType}`;

/**
 * Every requirement the framework screens link files to. FRIA, evidence hub,
 * model and dataset links are left out: they have their own routes and rules.
 */
export const FILE_LINK_TARGETS: ReadonlyMap<string, UseCaseOfChild> = new Map<
  string,
  UseCaseOfChild
>([
  [targetKey("eu_ai_act", "subcontrol"), useCaseOfEuSubcontrol],
  [targetKey("eu_ai_act", "assessment"), useCaseOfEuAnswer],
  [targetKey("iso_42001", "subclause"), useCaseOfIso42001Subclause],
  [targetKey("iso_42001", "annex_category"), useCaseOfIso42001AnnexCategory],
  [targetKey("iso_27001", "subclause"), useCaseOfIso27001Subclause],
  [targetKey("iso_27001", "annex_control"), useCaseOfIso27001AnnexControl],
  [targetKey("nist_ai_rmf", "subcategory"), useCaseOfNistSubcategory],
  ...Object.values(IMPORTED_LEVELS).map((level): [string, UseCaseOfChild] => [
    targetKey(IMPORTED_FRAMEWORK_TYPE, level.entityType),
    useCaseOfImportedRow(level.implTable),
  ]),
  ...FRAMEWORK_STRUCTURES.flatMap(({ id: frameworkId, framework_type, entity_types }) =>
    (["l2", "l3"] as const).flatMap((level): [string, UseCaseOfChild][] => {
      const entityType = entity_types[`${level}_impl`];
      if (!entityType) return [];
      const resolve: UseCaseOfChild = async (id, organizationId) =>
        (await getImplContextQuery(frameworkId, level, id, organizationId))?.project_id ?? null;
      return [[targetKey(framework_type, entityType), resolve]];
    }),
  ),
]);

const FRAMEWORK_TYPES: ReadonlySet<string> = new Set(
  [...FILE_LINK_TARGETS.keys()].map((key) => key.split("/")[0]),
);

/** Whether links of this framework_type are framework evidence (not FRIA, evidence hub, ...). */
export const isFrameworkLinkType = (frameworkType: unknown): boolean =>
  FRAMEWORK_TYPES.has(String(frameworkType));

/** Null when the request names no requirement of the organization; the guard decides what follows. */
export const useCaseOfFileLinkTarget =
  (source: "body" | "params"): UseCaseOfChild =>
  async (id, organizationId, req: Request) => {
    const { framework_type, entity_type } = req[source];
    const resolve = FILE_LINK_TARGETS.get(targetKey(String(framework_type), String(entity_type)));
    return typeof resolve === "function" ? resolve(id, organizationId, req) : null;
  };

/** The link_type of a stored link, or null when there is no such link. */
export const getFileLinkTypeQuery = async (
  link: { fileId: number; frameworkType: string; entityType: string; entityId: number },
  organizationId: number,
): Promise<string | null> => {
  const rows = await sequelize.query<{ link_type: string }>(
    `SELECT link_type FROM file_entity_links
      WHERE organization_id = :organizationId AND file_id = :fileId
        AND framework_type = :frameworkType AND entity_type = :entityType
        AND entity_id = :entityId`,
    { replacements: { ...link, organizationId }, type: QueryTypes.SELECT },
  );
  return rows[0]?.link_type ?? null;
};
