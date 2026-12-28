import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../database/db";
import { FrameworkModel } from "../domain.layer/models/frameworks/frameworks.model";
import { ProjectFrameworksModel } from "../domain.layer/models/projectFrameworks/projectFrameworks.model";
import {
  frameworkAdditionMap,
  frameworkDeletionMap,
  frameworkFilesDeletionSourceMap,
} from "../types/framework.type";
import { deleteObjectOnCommit } from "../services/storage/transactionRegistry";
import { StorageObjectRef } from "../services/storage/types";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";
import { EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID, getStructureById } from "../structures";
import { EU_AI_ACT_FRAMEWORK_ID } from "./validations/projectValidation.utils";
import {
  assertEuAiActOrganizationRemovableQuery,
  ensureEuAiActOrganizationFrameworkQuery,
} from "./euAiActOrganization.utils";
import { outermostTransaction } from "./transaction.utils";
import {
  lockUseCaseForFrameworkChange,
  recordUseCaseFrameworksChanged,
} from "./useCaseFrameworkHistory.utils";

/** Response keys the four core frameworks have always been reported under. */
const CORE_FRAMEWORK_RESULT_KEYS: Record<number, string> = {
  1: "eu",
  2: "iso42001",
  3: "iso27001",
  4: "nist_ai_rmf",
};

/**
 * The builders by framework id, as a Map so a request-supplied id can only
 * reach a builder, never another property of the object.
 */
const FRAMEWORK_BUILDERS = new Map(
  Object.entries(frameworkAdditionMap).map(([id, build]) => [Number(id), build] as const),
);

/** Whether a framework id has a builder that sets up its controls for a project. */
export const hasFrameworkBuilder = (frameworkId: number): boolean =>
  FRAMEWORK_BUILDERS.has(frameworkId);

/**
 * The key a built framework is reported under: the historical key for the core
 * frameworks, the structure key (soc2, hipaa, ...) for the bundled ones.
 */
export const frameworkResultKey = (frameworkId: number): string =>
  CORE_FRAMEWORK_RESULT_KEYS[frameworkId] ??
  getStructureById(frameworkId)?.key ??
  `framework_${frameworkId}`;

/**
 * Refuse a framework list holding an id that has no builder. Such a framework
 * would be attached to the use case with nothing set up behind it, and could
 * then not be added again because it is already attached.
 */
export const assertFrameworksBuildable = (frameworkIds: number[]): void => {
  const unknown = frameworkIds.find((id) => !hasFrameworkBuilder(id));
  if (unknown !== undefined) {
    throw new ValidationException("Framework not found", "framework", unknown, {
      i18nKey: "Framework not found",
    });
  }
};

/**
 * Set up a framework's controls, clauses and assessments on a project whose
 * projects_frameworks row already exists. Every framework, core or bundled,
 * goes through frameworkAdditionMap, so creation, approval and "add framework"
 * build the same thing. EU AI Act also attaches EU AI Act (organization) to the
 * organizational project, and reports whether it did as
 * organization_framework_added.
 */
export const buildProjectFrameworkQuery = async (
  frameworkId: number,
  projectId: number,
  enableAiDataInsertion: boolean,
  organizationId: number,
  transaction: Transaction,
  /** Who enabled the framework; null for automatic approval. */
  actorUserId: number | null,
  /** Runs once the framework is built, before EU AI Act (organization) is attached. */
  onBuilt?: () => Promise<void>,
): Promise<object> => {
  const build = FRAMEWORK_BUILDERS.get(frameworkId);
  if (typeof build !== "function") {
    throw new ValidationException("Framework not found", "framework", frameworkId, {
      i18nKey: "Framework not found",
    });
  }
  const built = await build(projectId, enableAiDataInsertion, organizationId, transaction);
  await onBuilt?.();
  if (frameworkId !== EU_AI_ACT_FRAMEWORK_ID) return built;
  const organizationFrameworkAdded = await ensureEuAiActOrganizationFrameworkQuery(
    projectId,
    organizationId,
    actorUserId,
    transaction,
  );
  return { ...built, organization_framework_added: organizationFrameworkAdded };
};

export const getAllFrameworksQuery = async (organizationId: number): Promise<FrameworkModel[]> => {
  const frameworks = await sequelize.query(
    `SELECT * FROM frameworks ORDER BY created_at DESC, id ASC;`,
    {
      mapToModel: true,
      model: FrameworkModel,
    },
  );
  // One org-scoped read of every pairing, grouped per framework, instead of one
  // query per framework. `projects` is not serialized by FrameworkModel.toJSON
  // but in-process callers (advisor framework analytics) read it.
  const frameworkProjects =
    frameworks.length > 0
      ? await sequelize.query(
          `SELECT * FROM projects_frameworks WHERE organization_id = :organizationId ORDER BY id ASC`,
          {
            replacements: { organizationId },
            mapToModel: true,
            model: ProjectFrameworksModel,
          },
        )
      : [];
  const projectsByFramework = new Map<number, ProjectFrameworksModel[]>();
  for (const pf of frameworkProjects) {
    const key = Number(pf.framework_id);
    const bucket = projectsByFramework.get(key);
    if (bucket) bucket.push(pf);
    else projectsByFramework.set(key, [pf]);
  }
  for (const framework of frameworks) {
    (framework as any).projects = projectsByFramework.get(Number(framework.id)) ?? [];
  }
  return frameworks;
};

export const getAllFrameworkByIdQuery = async (
  id: number,
  organizationId: number,
): Promise<FrameworkModel | null> => {
  const result = await sequelize.query(
    `SELECT * FROM frameworks WHERE id = :id ORDER BY created_at DESC, id ASC`,
    {
      replacements: { id },
      mapToModel: true,
      model: FrameworkModel,
    },
  );
  const framework = result[0];
  if (!framework) return null;
  const frameworkProjects = await sequelize.query(
    `SELECT * FROM projects_frameworks WHERE organization_id = :organizationId AND framework_id = :frameworkId`,
    {
      replacements: { frameworkId: framework.id, organizationId },
      mapToModel: true,
      model: ProjectFrameworksModel,
    },
  );
  (framework as any).projects = frameworkProjects;
  return framework;
};

const checkFrameworkExistsQuery = async (
  frameworkId: number,
  projectId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const [[{ exists }]] = (await sequelize.query(
    `SELECT EXISTS (SELECT 1 FROM projects_frameworks WHERE organization_id = :organizationId AND project_id = :projectId AND framework_id = :frameworkId) AS exists;`,
    { replacements: { projectId, frameworkId, organizationId }, transaction },
  )) as [[{ exists: boolean }], number];
  return exists;
};

const canRemoveFrameworkFromProjectQuery = async (
  frameworkId: number,
  projectId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const exists = await checkFrameworkExistsQuery(
    frameworkId,
    projectId,
    organizationId,
    transaction,
  );
  if (!exists) {
    return false; // Framework not found in the project
  }

  // Allow removing the framework as long as it is assigned to the project.
  // The "at least one framework must remain" guard was removed so users can
  // delete the last framework from a use case from the AI Frameworks modal.
  const [[{ can_remove }]] = (await sequelize.query(
    `SELECT EXISTS (
      SELECT 1 FROM projects_frameworks
      WHERE organization_id = :organizationId AND project_id = :projectId AND framework_id = :frameworkId
    ) AS can_remove;`,
    { replacements: { projectId, frameworkId, organizationId }, transaction },
  )) as [[{ can_remove: boolean }], number];
  return can_remove;
};

export const canAddFrameworkToProjectQuery = async (
  frameworkId: number,
  projectId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const exists = await checkFrameworkExistsQuery(
    frameworkId,
    projectId,
    organizationId,
    transaction,
  );
  if (exists) {
    return false; // Framework already added
  }

  const frameworkRows = (await sequelize.query(
    `SELECT is_organizational AS is_framework_organizational FROM frameworks WHERE id = :frameworkId;`,
    { replacements: { frameworkId }, transaction },
  )) as [{ is_framework_organizational: boolean }[], number];
  const projectRows = (await sequelize.query(
    `SELECT is_organizational AS is_project_organizational FROM projects WHERE organization_id = :organizationId AND id = :projectId;`,
    { replacements: { projectId, organizationId }, transaction },
  )) as [{ is_project_organizational: boolean }[], number];

  const is_framework_organizational = frameworkRows[0]?.[0]?.is_framework_organizational;
  const is_project_organizational = projectRows[0]?.[0]?.is_project_organizational;

  if (
    is_framework_organizational === undefined ||
    is_project_organizational === undefined ||
    is_framework_organizational !== is_project_organizational
  ) {
    return false; // Framework or project not found, or organizational mismatch
  }

  return true; // Framework can be added
};

/**
 * Adds a framework to a use case and records it in the use case's history,
 * unless `recordHistory` is false: for a caller that writes its own entry.
 */
export const addFrameworkToProjectQuery = async (
  frameworkId: number,
  projectId: number,
  organizationId: number,
  transaction: Transaction,
  actorUserId: number | null,
  { recordHistory = true }: { recordHistory?: boolean } = {},
): Promise<false | { organization_framework_added: boolean }> => {
  if (frameworkId === EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID) {
    throw new ValidationException(
      "EU AI Act (organization) is added automatically when a use case has EU AI Act",
      "framework",
      frameworkId,
      { i18nKey: "EU AI Act (organization) is added automatically when a use case has EU AI Act" },
    );
  }

  await lockUseCaseForFrameworkChange(projectId, organizationId, transaction);
  const canAdd = await canAddFrameworkToProjectQuery(
    frameworkId,
    projectId,
    organizationId,
    transaction,
  );
  if (!canAdd) {
    return false;
  }

  if (!hasFrameworkBuilder(frameworkId)) {
    return false;
  }

  // Tag the link row the way the project is tagged, so a framework added to a
  // demo project is demo throughout — the seeders derive is_demo from the project.
  const result = (await sequelize.query(
    `INSERT INTO projects_frameworks (organization_id, project_id, framework_id, is_demo)
     SELECT :organizationId, :projectId, :frameworkId, p.is_demo
       FROM projects p
      WHERE p.id = :projectId AND p.organization_id = :organizationId
     RETURNING *;`,
    { replacements: { projectId, frameworkId, organizationId }, transaction },
  )) as [ProjectFrameworksModel[], number];
  if (!result[0]?.length) {
    return false;
  }

  // Attaching EU AI Act (organization) registers hooks on the outermost
  // transaction, which stay when a caller rolls back only its savepoint. So
  // this entry, which can fail, is written before that, and its ledger append
  // is registered after, when nothing can fail any more.
  const ledgerAppends: Array<() => void> = [];
  const built = await buildProjectFrameworkQuery(
    frameworkId,
    projectId,
    false,
    organizationId,
    transaction,
    actorUserId,
    async () => {
      if (!recordHistory) return;
      await recordUseCaseFrameworksChanged(
        { projectId, added: [frameworkId], actorUserId, organizationId },
        transaction,
        (append) => ledgerAppends.push(append),
      );
    },
  );
  for (const append of ledgerAppends) {
    outermostTransaction(transaction).afterCommit(() => append());
  }
  return {
    organization_framework_added:
      (built as { organization_framework_added?: boolean }).organization_framework_added === true,
  };
};

// file_entity_links.framework_type of the frameworks whose evidence files are deleted by source.
const EVIDENCE_LINK_TYPE: Record<number, string> = {
  1: "eu_ai_act",
  2: "iso_42001",
  3: "iso_27001",
  4: "nist_ai_rmf",
  29: "eu_ai_act",
};

const deleteFrameworkEvidenceFiles = async (
  frameworkId: number,
  projectId: number,
  source: string[],
  organizationId: number,
  transaction: Transaction,
): Promise<void> => {
  if (source.length === 0) return;

  // A file also linked to something of another kind stays. NIST uploads share ISO 27001's
  // "Main clauses group" label, so such a file goes only when ISO 27001 links it.
  const ids = (
    await sequelize.query<{ id: number }>(
      `SELECT f.id FROM files f
        WHERE f.organization_id = :organizationId AND f.project_id = :project_id
          AND f.source IN (:source)
          AND NOT EXISTS (SELECT 1 FROM file_entity_links l
                           WHERE l.organization_id = :organizationId AND l.file_id = f.id
                             AND l.framework_type <> :linkType)
          AND (f.source <> 'Main clauses group'
               OR EXISTS (SELECT 1 FROM file_entity_links l
                           WHERE l.organization_id = :organizationId AND l.file_id = f.id
                             AND l.framework_type = :linkType))`,
      {
        replacements: {
          project_id: projectId,
          source,
          organizationId,
          linkType: EVIDENCE_LINK_TYPE[frameworkId] ?? "",
        },
        transaction,
        type: QueryTypes.SELECT,
      },
    )
  ).map((row) => row.id);
  if (ids.length === 0) return;

  // First clean up any virtual folder mappings for these files
  await sequelize.query(
    `DELETE FROM file_folder_mappings
     WHERE organization_id = :organizationId AND file_id IN (:ids)`,
    { replacements: { ids, organizationId }, transaction },
  );

  const deletedFiles = (await sequelize.query(
    `DELETE FROM files WHERE organization_id = :organizationId AND id IN (:ids)
     RETURNING storage_provider, storage_key`,
    {
      replacements: { ids, organizationId },
      transaction,
      type: QueryTypes.SELECT,
    },
  )) as unknown as { storage_provider: string | null; storage_key: string | null }[];

  // Externally stored bytes are removed only after the row deletes commit.
  for (const row of deletedFiles) {
    if (row.storage_key) {
      deleteObjectOnCommit(transaction, {
        provider: row.storage_provider as StorageObjectRef["provider"],
        key: row.storage_key,
      });
    }
  }
};

export const deleteFrameworkFromProjectQuery = async (
  frameworkId: number,
  projectId: number,
  organizationId: number,
  transaction: Transaction,
  /** Who removed the framework; null for the system. */
  actorUserId: number | null,
): Promise<boolean> => {
  await lockUseCaseForFrameworkChange(projectId, organizationId, transaction);
  const canRemove = await canRemoveFrameworkFromProjectQuery(
    frameworkId,
    projectId,
    organizationId,
    transaction,
  );
  if (!canRemove) {
    return false;
  }

  if (frameworkId === EU_AI_ACT_ORGANIZATION_FRAMEWORK_ID) {
    await assertEuAiActOrganizationRemovableQuery(organizationId, transaction);
  }

  const frameworkFilesDeletionSource = frameworkFilesDeletionSourceMap[frameworkId];
  if (!frameworkFilesDeletionSource) {
    return false;
  }
  await deleteFrameworkEvidenceFiles(
    frameworkId,
    projectId,
    frameworkFilesDeletionSource,
    organizationId,
    transaction,
  );

  const frameworkDeletionFunction = frameworkDeletionMap[frameworkId];
  if (!frameworkDeletionFunction) {
    return false;
  }
  const deleted = await frameworkDeletionFunction(projectId, organizationId, transaction);
  // False means it was not fully removed, and the caller rolls back.
  if (!deleted) return false;
  await recordUseCaseFrameworksChanged(
    { projectId, removed: [frameworkId], actorUserId, organizationId },
    transaction,
  );
  return true;
};
